package com.keeper.player

import android.content.ComponentName
import android.content.pm.ServiceInfo
import androidx.room.Room
import com.keeper.library.PlayableDecision
import com.keeper.playback.PlaybackDatabase
import com.keeper.playback.PlaybackRecordService
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * B3 后台播放验收：TC-B3-11..13。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:1125-1184`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PlaybackServiceTest {

    private lateinit var db: PlaybackDatabase
    private var now = 1_000_000L

    private class FakeEngine : PlayerEngine {
        var listener: PlayerEngine.Listener? = null
        val seeks = mutableListOf<Long>()
        var released = 0

        override val currentPositionMs: Long get() = seeks.lastOrNull() ?: 0L
        override val durationMs: Long get() = 600_000L

        override fun setMedia(uri: String, title: String?) = Unit
        override fun prepare() = Unit
        override fun play() = Unit
        override fun pause() = Unit

        override fun seekTo(positionMs: Long) {
            seeks += positionMs
        }

        override fun setSpeed(speed: Float) = Unit
        override fun selectAudioTrack(trackId: String) = Unit

        override fun release() {
            released++
        }

        override fun addListener(listener: PlayerEngine.Listener) {
            this.listener = listener
        }
    }

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), PlaybackDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        now = 1_000_000L
        PlaybackSessions.detach(PlaybackSessions.player ?: return)
    }

    @After
    fun tearDown() {
        db.close()
    }

    // TC-B3-11 会话元数据带曲名、通知动作 ≥ 3、服务声明为 mediaPlayback 前台服务
    @Test
    fun tc_b3_11_sessionMetadataAndActions() {
        val track = PlaybackTrack("ip-music-1", "星际穿越 主题曲", "/covers/ip-music-1.jpg")
        val spec = PlaybackNotification.build(track)

        assertEquals("通知标题即曲名", track.title, spec.title)
        assertTrue("动作至少 3 个", spec.actions.size >= 3)
        val keys = spec.actions.map { it.key }
        assertTrue(keys.contains(PlaybackNotification.ACTION_PAUSE))
        assertTrue(keys.contains(PlaybackNotification.ACTION_RESUME))
        assertTrue(keys.contains(PlaybackNotification.ACTION_NEXT))
        assertTrue(spec.actions.map { it.title }.contains("暂停"))
        assertTrue(spec.actions.map { it.title }.contains("继续"))
        assertTrue(spec.actions.map { it.title }.contains("下一首"))

        val extras = PlaybackSessions.metadataExtras(track)
        assertEquals("元数据含曲名", track.title, extras.getString(PlaybackSessions.KEY_TITLE))
        assertEquals(track.ipId, extras.getString(PlaybackSessions.KEY_IP_ID))

        val context = RuntimeEnvironment.getApplication()
        val info = context.packageManager.getServiceInfo(
            ComponentName(context, PlaybackService::class.java),
            0,
        )
        assertEquals(
            "前台服务类型必须是 mediaPlayback",
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
            info.foregroundServiceType and ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
        )
    }

    // TC-B3-12 通知权限被拒不崩，只降级并给明确说明
    @Test
    fun tc_b3_12_deniedPermissionDegrades() {
        assertFalse(
            "SecurityException 被吞掉，不 FATAL",
            ForegroundStartGuard.start { throw SecurityException("POST_NOTIFICATIONS denied") },
        )
        assertFalse(
            "ForegroundServiceStartNotAllowed 被吞掉",
            ForegroundStartGuard.start { throw IllegalStateException("ForegroundServiceStartNotAllowedException") },
        )
        assertTrue("正常路径返回 true", ForegroundStartGuard.start { })

        val hint = PlaybackNotification.NOTIFICATION_DENIED_HINT
        assertTrue("说明含「通知已关闭」", hint.contains("通知已关闭"))
        assertTrue("说明含「锁屏」", hint.contains("锁屏"))

        // 没有内核实例时服务也要能起来（不自己 new 播放器，不崩）
        Robolectric.buildService(PlaybackService::class.java).create()
    }

    // TC-B3-13 进程被杀后按上次落盘位置恢复（±5s 写入节拍）
    @Test
    fun tc_b3_13_resumeAfterProcessKill() = runBlocking {
        val writer = PlaybackRecordService(db, clock = { now })
        writer.recordProgress("ip-music-1", 60_000, 600_000, "s1", force = true)

        // 模拟进程被杀后重进：新的服务实例只读落盘记录
        val reader = PlaybackRecordService(db, clock = { now + 60_000 })
        val restored = reader.getResume("ip-music-1")
        assertEquals("落盘位置仍是 60s", 60_000L, restored)

        val engine = FakeEngine()
        val controller = PlayerController(
            playableDecision = { PlayableDecision.Playable },
            resumePosition = { reader.getResume(it) },
            engineFactory = { engine },
        )
        controller.open("ip-music-1", "/media/song.mp3", "主题曲")
        engine.listener?.onReady()

        assertTrue("恢复到 [55000, 65000]", engine.seeks.single() in 55_000L..65_000L)
    }
}
