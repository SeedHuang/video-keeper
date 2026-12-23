package com.keeper.playback

import androidx.room.Room
import com.keeper.sync.ProgressSyncAdapter
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * B2 同步闭环验收：TC-B2-08..11。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:850-930`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PlaybackSyncTest {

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

    // TC-B2-08 写入置 dirty=1；ackPending 清 0 且写 uploaded_at；取走不清
    @Test
    fun tc_b2_08_dirtyThenAck() = runBlocking {
        assertTrue(service.recordProgress("ip-1", 5_000, 10_000, "s1", force = true))
        val written = db.playbackDao().get("ip-1")!!
        assertEquals("写入置 dirty = 1", 1, written.dirty)
        assertNull("未回执时 uploaded_at 为空", written.uploadedAt)

        val batch = service.exportPending(200)
        assertTrue("批次含 ip-1", batch.any { it.ipId == "ip-1" })
        assertTrue("批次条数不超过上限", batch.size <= 200)
        assertEquals("取走不清 dirty（失败要保持 1）", 1, db.playbackDao().get("ip-1")!!.dirty)

        val uploadedAt = now
        assertEquals(1, service.ackPending(listOf("ip-1")))

        val acked = db.playbackDao().get("ip-1")!!
        assertEquals("回执清 dirty", 0, acked.dirty)
        assertTrue("回执写 uploaded_at", acked.uploadedAt != null && acked.uploadedAt!! >= uploadedAt)
        assertFalse("已回执的不再出现在下一批", service.exportPending(200).any { it.ipId == "ip-1" })
    }

    // TC-B2-09 上传失败不 ack，dirty 保持 1，下次导出取最新值且同 IP 不重复占名额
    @Test
    fun tc_b2_09_failedUploadStaysPending() = runBlocking {
        assertTrue(service.recordProgress("ip-2", 1_000, 10_000, "s1", force = true))
        val taken = service.exportPending(200)
        assertEquals(1, taken.size)

        now += 6_000
        assertTrue(service.recordProgress("ip-2", 9_000, 10_000, "s1"))
        assertEquals("没回执就一直待上传", 1, db.playbackDao().get("ip-2")!!.dirty)

        val again = service.exportPending(200)
        assertEquals("同 IP 不重复占两个名额", 1, again.size)
        assertEquals("重传取最新值", 9_000L, again.first().positionMs)
    }

    // TC-B2-10 applyRemote：更早忽略、同时间取本地、更晚覆盖且计数取大、不回流出境
    @Test
    fun tc_b2_10_applyRemoteLastWins() = runBlocking {
        db.playbackDao().upsert(
            PlaybackRecordEntity(
                ipId = "ip-1",
                positionMs = 5_000,
                durationMs = 100_000,
                finished = 0,
                playCount = 1,
                dirty = 1,
                uploadedAt = null,
                updatedAt = 1_000,
                deviceId = null,
                origin = "local",
            ),
        )

        service.applyRemote(listOf(RemoteProgress("ip-1", 7_000, 900, playCount = 9)))
        var record = db.playbackDao().get("ip-1")!!
        assertEquals("更早的远端忽略", 5_000L, record.positionMs)
        assertEquals(1, record.playCount)

        service.applyRemote(listOf(RemoteProgress("ip-1", 8_000, 1_000, playCount = 9)))
        record = db.playbackDao().get("ip-1")!!
        assertEquals("同时间取本地", 5_000L, record.positionMs)
        assertEquals(1_000L, record.updatedAt)
        assertEquals("local", record.origin)

        service.applyRemote(listOf(RemoteProgress("ip-1", 9_000, 2_000, playCount = 9, durationMs = 100_000)))
        record = db.playbackDao().get("ip-1")!!
        assertEquals("晚者胜", 9_000L, record.positionMs)
        assertEquals("计数取大", 9, record.playCount)
        assertEquals(2_000L, record.updatedAt)
        assertEquals("remote", record.origin)
        assertEquals("远端进来的不回流出境", 0, record.dirty)
        assertFalse("不进待上传队列", service.exportPending(200).any { it.ipId == "ip-1" })
    }

    // TC-B2-11 单批上限 200 且稳定分批；同步内核只调服务接口
    @Test
    fun tc_b2_11_batchLimitAndStableOrder() = runBlocking {
        repeat(250) { index ->
            db.playbackDao().upsert(
                PlaybackRecordEntity(
                    ipId = "ip-bulk-$index",
                    positionMs = index.toLong(),
                    durationMs = 10_000,
                    finished = 0,
                    playCount = 0,
                    dirty = 1,
                    uploadedAt = null,
                    updatedAt = 1_000L + index,
                    deviceId = null,
                    origin = "local",
                ),
            )
        }

        val first = service.exportPending(200)
        val second = service.exportPending(1_000)
        val viaSync = ProgressSyncAdapter(service).takeBatch(1_000)

        assertEquals("200 上限夹住", 200, first.size)
        assertEquals("传 1000 也只取 200", 200, second.size)
        assertEquals("同步内核取批走同一夹取", 200, viaSync.size)
        assertEquals("按 updated_at 分批稳定", first.map { it.ipId }, second.map { it.ipId })

        assertEquals(250, db.playbackDao().count())
    }
}
