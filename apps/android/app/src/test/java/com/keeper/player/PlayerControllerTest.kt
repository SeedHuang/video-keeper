package com.keeper.player

import com.keeper.library.PlayableDecision
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * B3 播放器验收：TC-B3-01..03、TC-B3-15..17。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:932-987`、`1206-1268`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PlayerControllerTest {

    /** fake 内核：记录每个控制调用，用来断言「是否构造播放器 / 是否 seek」 */
    private class FakeEngine(val duration: Long = 600_000L) : PlayerEngine {
        var listener: PlayerEngine.Listener? = null
        val mediaUris = mutableListOf<String>()
        val seeks = mutableListOf<Long>()
        var prepareCalls = 0
        var playCalls = 0
        var pauseCalls = 0
        var releaseCalls = 0
        var speedApplied: Float? = null

        override val currentPositionMs: Long get() = seeks.lastOrNull() ?: 0L
        override val durationMs: Long get() = duration

        override fun setMedia(uri: String, title: String?) {
            mediaUris += uri
        }

        override fun prepare() {
            prepareCalls++
        }

        override fun play() {
            playCalls++
        }

        override fun pause() {
            pauseCalls++
        }

        override fun seekTo(positionMs: Long) {
            seeks += positionMs
        }

        override fun setSpeed(speed: Float) {
            speedApplied = speed
        }

        override fun selectAudioTrack(trackId: String) {
            audioTrack = trackId
        }

        var audioTrack: String? = null

        override fun release() {
            releaseCalls++
        }

        override fun addListener(listener: PlayerEngine.Listener) {
            this.listener = listener
        }

        fun ready() = listener?.onReady()
    }

    private fun controller(
        resume: Long = 0L,
        decision: PlayableDecision = PlayableDecision.Playable,
        engine: FakeEngine = FakeEngine(),
    ): Pair<PlayerController, FakeEngine> {
        val created = engine
        val ctrl = PlayerController(
            playableDecision = { decision },
            resumePosition = { resume },
            engineFactory = { created },
        )
        return ctrl to created
    }

    // TC-B3-01 视频与音频走同一控制入口、同一实例、进入即播
    @Test
    fun tc_b3_01_singleControllerForVideoAndAudio() = runBlocking {
        val (ctrl, engine) = controller()

        assertEquals(OpenResult.Playing, ctrl.open("ip-1", "/media/movie.mp4"))
        engine.ready()
        assertEquals(OpenResult.Playing, ctrl.open("ip-music-1", "/media/song.mp3"))

        assertEquals("同一实例，不重建播放器", 1, ctrl.engineCreations)
        assertEquals("只换 MediaItem", listOf("/media/movie.mp4", "/media/song.mp3"), engine.mediaUris)
        assertTrue("进入即 prepare", engine.prepareCalls >= 2)
        assertEquals("进入即播", 2, engine.playCalls)
    }

    // TC-B3-02 文件缺失不初始化播放器、不崩
    @Test
    fun tc_b3_02_fileMissingDoesNotCreatePlayer() = runBlocking {
        val (ctrl, engine) = controller(decision = PlayableDecision.FileMissing)

        val result = ctrl.open("ip-broken", "/media/gone.mp4")

        assertEquals(OpenResult.Blocked(BlockReason.FILE_MISSING), result)
        assertEquals("不得构造播放器", 0, ctrl.engineCreations)
        assertEquals(0, engine.mediaUris.size)
        assertEquals(0, engine.playCalls)
        assertTrue(ctrl.state is PlayerUiState.Blocked)
    }

    // TC-B3-03 有恢复点在 READY 之后 seek，无恢复点不 seek
    @Test
    fun tc_b3_03_seekAfterReadyOnly() = runBlocking {
        val (ctrl, engine) = controller(resume = 80_000L)
        ctrl.open("ip-1", "/media/movie.mp4")
        assertEquals("READY 之前不 seek（早调会被忽略）", 0, engine.seeks.size)

        engine.ready()
        assertEquals(1, engine.seeks.size)
        assertTrue("续播参数落在 [79000, 81000]", engine.seeks.single() in 79_000L..81_000L)

        val (fresh, freshEngine) = controller(resume = 0L)
        fresh.open("ip-2", "/media/other.mp4")
        freshEngine.ready()
        assertEquals("无记录不 seek", 0, freshEngine.seeks.size)
    }

    // TC-B3-15 「未同步」与「文件缺失」两段文案逐字不同，且都不构造播放器
    @Test
    fun tc_b3_15_twoBlockTextsDiffer() = runBlocking {
        val (notSyncedCtrl, notSyncedEngine) = controller(decision = PlayableDecision.NotSynced)
        val (missingCtrl, missingEngine) = controller(decision = PlayableDecision.FileMissing)

        notSyncedCtrl.open("ip-pending", "/media/tmp.mp4")
        missingCtrl.open("ip-missing", "/media/gone.mp4")

        val notSyncedText = BlockReason.NOT_SYNCED.message
        val missingText = BlockReason.FILE_MISSING.message
        assertTrue("未同步文案含「未同步」", notSyncedText.contains("未同步"))
        assertFalse("未同步文案不含「文件缺失」", notSyncedText.contains("文件缺失"))
        assertTrue("缺失文案含「文件缺失」", missingText.contains("文件缺失"))
        assertNotEquals("两段文案不相等", notSyncedText, missingText)
        assertEquals(0, notSyncedCtrl.engineCreations)
        assertEquals(0, missingCtrl.engineCreations)
        assertEquals(0, notSyncedEngine.playCalls + missingEngine.playCalls)
    }

    // TC-B3-16 synced 但文件被删 → 给「文件缺失」，不启动播放器
    @Test
    fun tc_b3_16_syncedButFileGone() = runBlocking {
        val (ctrl, engine) = controller(decision = PlayableDecision.FileMissing)

        val first = ctrl.open("ip-x", "/media/x.mp4")
        val second = ctrl.open("ip-x", "/media/x.mp4")

        assertEquals(first, second)
        assertEquals(BlockReason.FILE_MISSING.message, (second as OpenResult.Blocked).reason.message)
        assertEquals(0, ctrl.engineCreations)
        assertEquals(0, engine.seeks.size)
    }

    // TC-B3-17 真值表只 A 可播；无物料不抛异常
    @Test
    fun tc_b3_17_onlyFullyPlayableOpens() = runBlocking {
        val cases = mapOf(
            PlayableDecision.Playable to true,
            PlayableDecision.NotSynced to false,
            PlayableDecision.FileMissing to false,
            PlayableDecision.NoMaterial to false,
        )
        for ((decision, playable) in cases) {
            val (ctrl, engine) = controller(decision = decision)
            val opened = ctrl.open("ip-case", "/media/case.mp4") == OpenResult.Playing
            assertEquals("组合 $decision", playable, opened)
            assertEquals(if (playable) 1 else 0, ctrl.engineCreations)
            assertEquals(0, engine.releaseCalls)
        }
    }
}
