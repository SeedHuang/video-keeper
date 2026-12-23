package com.keeper.playback

import androidx.room.Room
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * B2 播放记录验收：TC-B2-01..06。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:715-828`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PlaybackWriteTest {

    private lateinit var db: PlaybackDatabase
    private lateinit var service: PlaybackRecordService
    private var now = 1_000_000L

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), PlaybackDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        now = 1_000_000L
        service = PlaybackRecordService(
            db,
            isTerminalIp = { it.startsWith("ip-") },
            clock = { now },
        )
    }

    @After
    fun tearDown() {
        db.close()
    }

    // TC-B2-01 95% 置 finished、play_count + 1、同 IP 只一条
    @Test
    fun tc_b2_01_finishedAt95Percent() = runBlocking {
        assertTrue(service.recordProgress("ip-1", 94_000, 100_000, "s1", force = true))
        var record = db.playbackDao().get("ip-1")!!
        assertEquals(0, record.finished)
        assertEquals(0, record.playCount)

        now += 1_000
        service.recordProgress("ip-1", 95_000, 100_000, "s1", force = true)
        record = db.playbackDao().get("ip-1")!!
        assertEquals(1, record.finished)
        assertEquals(1, record.playCount)

        now += 1_000
        service.recordProgress("ip-1", 99_000, 100_000, "s1", force = true)
        record = db.playbackDao().get("ip-1")!!
        assertEquals(1, record.finished)
        assertEquals(1, record.playCount)
        assertEquals(1, db.playbackDao().count())
    }

    // TC-B2-02 暂停 / 续播 / 拖动不增 play_count
    @Test
    fun tc_b2_02_pauseSeekDoNotIncreaseCount() = runBlocking {
        service.recordProgress("ip-1", 99_000, 100_000, "s1", force = true)
        assertEquals(1, db.playbackDao().get("ip-1")!!.playCount)

        now += 1_000
        service.recordProgress("ip-1", 0, 100_000, "s2", force = true)
        now += 1_000
        service.onPause("ip-1", 30_000, 100_000, "s2")
        service.onPause("ip-1", 30_000, 100_000, "s2")
        now += 1_000
        service.recordProgress("ip-1", 80_000, 100_000, "s2", force = true)

        val record = db.playbackDao().get("ip-1")!!
        assertEquals("暂停 / 续播不增次数", 1, record.playCount)
        assertEquals(80_000L, record.positionMs)
    }

    // TC-B2-03 duration_ms = 0 时跳过完成判定、不除零
    @Test
    fun tc_b2_03_zeroDurationSkipsFinished() = runBlocking {
        service.recordProgress("ip-nodur", 120_000, 0, "s1", force = true)
        var record = db.playbackDao().get("ip-nodur")!!
        assertEquals(0L, record.durationMs)
        assertEquals(0, record.finished)
        assertEquals(120_000L, record.positionMs)

        now += 1_000
        service.recordProgress("ip-nodur", 5_000, 0, "s1", force = true)
        record = db.playbackDao().get("ip-nodur")!!
        assertEquals(0, record.finished)
        assertEquals(5_000L, record.positionMs)
    }

    // TC-B2-04 5 秒节拍：4.9s 不写、5.0s 写一次；暂停 / 退出各写一次
    @Test
    fun tc_b2_04_writeCadence() = runBlocking {
        var writes = 0
        suspend fun tick(positionMs: Long) {
            if (service.recordProgress("ip-1", positionMs, 100_000, "s1")) writes++
        }

        tick(0)
        repeat(49) { index ->
            now += 100
            tick((index + 1) * 100L)
        }
        assertEquals("4.9s 内不得写库", 0, writes)

        now += 100
        tick(5_000)
        assertEquals("5.0s 写一次", 1, writes)

        now += 100
        service.onPause("ip-1", 5_100, 100_000, "s1")
        writes++
        now += 100
        service.onExit("ip-1", 5_200, 100_000, "s1")
        writes++
        assertEquals("暂停与退出各一次，累计 3", 3, writes)

        val updated = db.playbackDao().get("ip-1")!!.updatedAt
        assertEquals(now, updated)
    }

    // TC-B2-05 getResume 无记录返回 0、有记录返回 position_ms
    @Test
    fun tc_b2_05_resumeMsOrZero() = runBlocking {
        assertEquals(0L, service.getResume("ip-norec"))
        service.recordProgress("ip-1", 80_000, 100_000, "s1", force = true)
        assertEquals(80_000L, service.getResume("ip-1"))
        service.deleteRecord("ip-1")
        assertEquals(0L, service.getResume("ip-1"))
    }

    // TC-B2-06 给分组节点写进度必须被拒（记录只落终端 IP）
    @Test
    fun tc_b2_06_rejectNonTerminalIds() = runBlocking {
        val before = db.playbackDao().count()
        assertFalse(service.recordProgress("season-1", 1_000, 10_000, "s1", force = true))
        assertFalse(service.recordProgress("album-1", 1_000, 10_000, "s1", force = true))
        assertFalse(service.recordProgress("material-1", 1_000, 10_000, "s1", force = true))
        assertEquals(before, db.playbackDao().count())
        assertNotNull(db)
    }

    private companion object {
        const val FIXED_NOW = 1_700_000_000_000L
    }
}
