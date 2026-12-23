package com.keeper.player

import com.keeper.library.PlayableDecision
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * B3 手势与倍速验收：TC-B3-04..07、TC-B3-10。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:989-1123`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PlayerGestureTest {

    private class FakeEngine : PlayerEngine {
        var listener: PlayerEngine.Listener? = null
        val mediaUris = mutableListOf<String>()
        val tracks = mutableListOf<String>()
        var prepareCalls = 0

        override val currentPositionMs: Long get() = 0L
        override val durationMs: Long get() = 600_000L

        override fun setMedia(uri: String, title: String?) {
            mediaUris += uri
        }

        override fun prepare() {
            prepareCalls++
        }

        override fun play() = Unit
        override fun pause() = Unit
        override fun seekTo(positionMs: Long) = Unit
        override fun setSpeed(speed: Float) = Unit

        override fun selectAudioTrack(trackId: String) {
            tracks += trackId
        }

        override fun release() = Unit

        override fun addListener(listener: PlayerEngine.Listener) {
            this.listener = listener
        }
    }

    private fun input(
        startX: Float = SCREEN_WIDTH / 2f,
        dx: Float = 0f,
        dy: Float = 0f,
        basePositionMs: Long = 10_000L,
        baseLevelPercent: Int = 50,
        durationMs: Long = 100_000L,
    ) = GestureInput(
        startXPx = startX,
        dx = dx,
        dy = dy,
        basePositionMs = basePositionMs,
        baseLevelPercent = baseLevelPercent,
        durationMs = durationMs,
        screenWidthPx = SCREEN_WIDTH,
        viewHeightPx = VIEW_HEIGHT,
    )

    // TC-B3-04 横滑进度（拖动出气泡、松手才 seek）、左右半屏分流、倍速与全屏
    @Test
    fun tc_b3_04_progressBrightnessVolumeSpeedFullscreen() {
        val dragging = PlayerGestures.resolve(input(dx = 100f, dy = 10f), commit = false)
        assertEquals(GestureAxis.PROGRESS, dragging.axis)
        assertEquals("整屏宽度 = 整段时长", 20_000L, dragging.seekPreviewMs)
        assertFalse("拖动中不提交", dragging.commit)
        assertNull(dragging.levelPercent)

        val released = PlayerGestures.resolve(input(dx = 100f, dy = 10f), commit = true)
        assertTrue("松手才 seek", released.commit)
        assertEquals(20_000L, released.seekPreviewMs)

        val brightness = PlayerGestures.resolve(input(startX = 100f, dx = 5f, dy = -300f), commit = false)
        assertEquals("左半屏竖滑 = 亮度", GestureAxis.BRIGHTNESS, brightness.axis)
        assertEquals("上滑 15% 后 65%", 65, brightness.levelPercent)
        assertNull(brightness.seekPreviewMs)

        val volume = PlayerGestures.resolve(input(startX = 900f, dx = 5f, dy = 400f), commit = false)
        assertEquals("右半屏竖滑 = 音量", GestureAxis.VOLUME, volume.axis)
        assertEquals("下滑 20% 后 30%", 30, volume.levelPercent)

        val state = PlayerScreenState()
        assertEquals(1.0f, state.speed.current)
        assertEquals("1.0× 上一档是 1.25×", 1.25f, state.speed.next())
        assertEquals(1.5f, state.speed.next())
        assertEquals(2.0f, state.speed.next())
        assertEquals("六档循环回最低档", 0.5f, state.speed.next())
        assertEquals(0.75f, state.speed.next())
        assertEquals(1.0f, state.speed.next())
        assertEquals(0.5f, state.speed.select(0.6f))
        assertEquals(2.0f, state.speed.select(3.0f))

        assertFalse(state.landscape)
        assertTrue("全屏按钮转横屏", state.toggleFullscreen())
        assertFalse("返回回竖屏", state.onBack())
    }

    // TC-B3-05 页面存活期间倍速不被自动重置；退出重建才回 1.0×
    @Test
    fun tc_b3_05_speedPersistsUntilExit() {
        val state = PlayerScreenState()
        state.speed.select(1.5f)
        assertEquals("存活期间不自动重置", 1.5f, state.speed.current)
        assertEquals(1.5f, state.speed.current)
        assertEquals("退出重建才回 1.0×", 1.0f, state.speed.reset())
    }

    // TC-B3-06 平局按起始半屏分流；越界夹到 [0, duration]
    @Test
    fun tc_b3_06_tieAndOutOfRange() {
        assertEquals(
            "dx = dy 平局走亮度（起始左半屏）",
            GestureAxis.BRIGHTNESS,
            PlayerGestures.axisOf(input(startX = 100f, dx = 100f, dy = 100f)),
        )
        assertEquals(
            "dx = dy 平局走音量（起始右半屏）",
            GestureAxis.VOLUME,
            PlayerGestures.axisOf(input(startX = 900f, dx = 100f, dy = 100f)),
        )
        assertEquals(
            "dx 99 < dy 100 不算进度",
            GestureAxis.BRIGHTNESS,
            PlayerGestures.axisOf(input(startX = 100f, dx = 99f, dy = 100f)),
        )

        val over = PlayerGestures.resolve(input(dx = 5_000f, dy = 0f, basePositionMs = 90_000L), commit = true)
        assertEquals("右越界夹到时长", 100_000L, over.seekPreviewMs)
        val under = PlayerGestures.resolve(input(dx = -5_000f, dy = 0f, basePositionMs = 10_000L), commit = true)
        assertEquals("左越界夹到 0", 0L, under.seekPreviewMs)

        val levelHigh = PlayerGestures.resolve(input(startX = 100f, dy = -5_000f, baseLevelPercent = 50), commit = true)
        assertEquals("亮度上限 100", 100, levelHigh.levelPercent)
        val levelLow = PlayerGestures.resolve(input(startX = 900f, dy = 5_000f, baseLevelPercent = 50), commit = true)
        assertEquals("音量下限 0", 0, levelLow.levelPercent)
    }

    // TC-B3-07 切音轨不重建播放器、不重设 MediaItem
    @Test
    fun tc_b3_07_audioTrackSwitchWithoutRebuild() = runBlocking {
        val engine = FakeEngine()
        val controller = PlayerController(
            playableDecision = { PlayableDecision.Playable },
            resumePosition = { 0L },
            engineFactory = { engine },
        )
        controller.open("ip-multi", "/media/multi.mkv")
        engine.listener?.onReady()

        controller.selectAudioTrack("en")

        assertEquals("只换轨，不重建", 1, controller.engineCreations)
        assertEquals("不重设 MediaItem", 1, engine.mediaUris.size)
        assertEquals(1, engine.prepareCalls)
        assertEquals(listOf("en"), engine.tracks)
        assertEquals("en", controller.selectedAudioTrackId)

        controller.selectSubtitle("srt-1")
        assertEquals("srt-1", controller.selectedSubtitleId)
        assertEquals(1, controller.engineCreations)
    }

    // TC-B3-10 无音轨给「无」、无字幕只剩「关闭」
    @Test
    fun tc_b3_10_emptyTrackMenus() {
        val audio = TrackMenus.audioOptions(emptyList())
        assertEquals("音轨弹层至少 1 项", 1, audio.size)
        assertEquals(TrackMenus.NONE_LABEL, audio.single().label)
        assertNull(audio.single().id)

        val subtitle = TrackMenus.subtitleOptions(emptyList())
        assertEquals("无字幕时只剩「关闭」", 1, subtitle.size)
        assertEquals(TrackMenus.OFF_LABEL, subtitle.single().label)

        val withTracks = TrackMenus.audioOptions(listOf(TrackOption("zh", "国语"), TrackOption("en", "英语")))
        assertEquals(2, withTracks.size)
        val withSubs = TrackMenus.subtitleOptions(listOf(TrackOption("srt", "SRT"), TrackOption("vtt", "VTT")))
        assertEquals(3, withSubs.size)
        assertEquals(TrackMenus.OFF_LABEL, withSubs.first().label)
    }

    private companion object {
        const val SCREEN_WIDTH = 1_000f
        const val VIEW_HEIGHT = 2_000f
    }
}
