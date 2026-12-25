package com.keeper.library

import androidx.room.Room
import com.keeper.library.db.IpEdgeEntity
import com.keeper.library.db.IpNodeEntity
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.playback.PlaybackRecordEntity
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * B2 回卷验收：TC-B2-07。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:830-849`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LibraryRollupTest {

    private lateinit var db: KeeperLibraryDatabase
    private lateinit var records: MutableList<PlaybackRecordEntity>
    private lateinit var service: LibraryService

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), KeeperLibraryDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        records = mutableListOf()
        service = LibraryService(db, files = { true }, clock = { FIXED_NOW }, playback = { records.toList() })
    }

    @After
    fun tearDown() {
        db.close()
    }

    // TC-B2-07 回卷取组内最近一条、首页每组 ≤2
    @Test
    fun tc_b2_07_rollupPicksLatestPerGroup() = runBlocking {
        node("season-1", "season", "太空堡垒", null)
        listOf("ep-1" to 100L, "ep-2" to 300L, "ep-3" to 200L).forEach { (id, updatedAt) ->
            node(id, "episode", id, "episode")
            db.importDao().insertEdges(listOf(IpEdgeEntity("season-1", id, "season_episode", 1)))
            records += record(id, updatedAt)
        }

        node("album-1", "album", "星际原声", null)
        repeat(12) { index ->
            val id = "mu-${index + 1}"
            node(id, "music", id, "music")
            db.importDao().insertEdges(listOf(IpEdgeEntity("album-1", id, "album_item", index)))
        }
        records += record("mu-1", 100L)
        records += record("mu-2", 200L)
        records += record("mu-3", 300L)

        node("ip-solo", "movie", "单车", "movie")
        records += record("ip-solo", 400L)

        assertEquals(7, records.size)

        val groups = service.getHomePlayback(perGroup = 2)
        assertEquals(3, groups.size)

        val seasonGroup = groups.first { it.kind == "season" }
        assertEquals("组内取最近一条", "ep-2", seasonGroup.lastIpId)
        assertTrue("每组最多 2 张", seasonGroup.items.size <= 2)

        val albumGroup = groups.first { it.kind == "album" }
        assertEquals("已听 3 / 12 首", albumGroup.rollupLabel)
        assertTrue(albumGroup.items.size <= 2)

        val solo = groups.first { it.id == "ip-solo" }
        assertEquals("single", solo.kind)
        assertEquals("ip-solo", solo.lastIpId)
    }

    // TC-049 / TC-053 季列表每季一条、虚拟第 1 季真实落表不重复
    @Test
    fun tc_049_tc_053_seasonRollupOnePerSeason() = runBlocking {
        node("series-got", "tvseries", "权力的游戏", null)
        db.libraryDao().upsertIp(IpNodeEntity("season-1", "season", null, "权力的游戏", null, null, 1, 0, 1L, 1L))
        db.libraryDao().upsertIp(IpNodeEntity("season-2", "season", null, "权力的游戏", null, null, 2, 0, 1L, 1L))
        db.importDao().insertEdges(
            listOf(
                IpEdgeEntity("series-got", "season-1", "series_season", 1),
                IpEdgeEntity("series-got", "season-2", "series_season", 2),
            ),
        )
        // 每季至少一集可播物料（浏览只展示可播内容）
        for (season in listOf("season-1" to 1, "season-2" to 2)) {
            val epId = "ep-${season.second}"
            db.libraryDao().upsertIp(
                IpNodeEntity(epId, "episode", "episode", "权力的游戏 第${season.second}集", null, null, 1, 0, 1L, 1L),
            )
            db.importDao().insertEdges(listOf(IpEdgeEntity(season.first, epId, "season_episode", 1)))
            db.libraryDao().insertMaterials(
                listOf(
                    com.keeper.library.db.MaterialEntity(
                        id = "mat-$epId",
                        kind = "video",
                        format = "MP4",
                        name = "$epId.mp4",
                        path = "media/video/$epId.mp4",
                        sizeBytes = 1_024L,
                        durationMs = 1_000L,
                        hash = "h-$epId",
                        lang = null,
                        isDirector = 0,
                        syncState = "synced",
                        createdAt = 1L,
                        updatedAt = 1L,
                    ),
                ),
            )
            db.importDao().insertBindings(
                listOf(com.keeper.library.db.MaterialBindingEntity("mat-$epId", epId, "primary", 0)),
            )
        }
        val page = service.browse("tvseries", null, "recent", PageQuery(limit = 50))
        val titles = page.items.map { it.title }
        assertEquals("TC-049 每季一条", 2, page.items.size)
        assertEquals("TC-049 虚拟第 1 季出现一次", 1, titles.count { it == "权力的游戏 第 1 季" })
        assertEquals("TC-053 有季与虚拟季并存不重复", 1, titles.count { it == "权力的游戏 第 2 季" })
        assertEquals("TC-053 无重复条目", titles.size, titles.toSet().size)
    }

    private suspend fun node(id: String, kind: String, name: String, contentType: String?) {
        db.libraryDao().upsertIp(IpNodeEntity(id, kind, contentType, name, null, null, null, 0, 1_000L, 1_000L))
    }

    private fun record(ipId: String, updatedAt: Long) = PlaybackRecordEntity(
        ipId = ipId,
        positionMs = 1_000L,
        durationMs = 10_000L,
        finished = 0,
        playCount = 0,
        dirty = 0,
        uploadedAt = null,
        updatedAt = updatedAt,
        deviceId = null,
        origin = "local",
    )

    private companion object {
        const val FIXED_NOW = 1_700_000_000_000L
    }
}
