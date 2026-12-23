package com.keeper.library

import androidx.room.Room
import com.keeper.library.db.IpEdgeEntity
import com.keeper.library.db.IpNodeEntity
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.library.db.MaterialBindingEntity
import com.keeper.library.db.MaterialEntity
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * B1 详情与聚合页验收：TC-B1-09..11。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:577-632`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LibraryDetailTest {

    private lateinit var db: KeeperLibraryDatabase
    private lateinit var service: LibraryService

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), KeeperLibraryDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        service = LibraryService(db, files = { true }, clock = { FIXED_NOW })
    }

    @After
    fun tearDown() {
        db.close()
    }

    // TC-B1-09 getDetail 返回可播物料 + 选集 + 信息区；电影 / 短视频 tabs 缺省
    @Test
    fun tc_b1_09_detailTabsAndPlayableMaterials() = runBlocking {
        seasonWithEpisodes("season-1", "太空堡垒", 1, episodeCount = 5)
        movieWithTwoMaterials()
        simpleNode("sv-1", "shortVideo", "短视频", "shortVideo", null, 3_000L)
        attachMaterial("sv-1", "mat-sv-1", "media/video/sv-1.mp4", "synced")
        db.openHelper.writableDatabase.execSQL(
            "INSERT INTO cast_pair (id, ip_id, character_id, actor_id) VALUES ('cp-1','mv-1','char-1','person-1')",
        )
        db.libraryDao().upsertIp(IpNodeEntity("person-1", "person", null, "张演员", null, null, null, 0, 4_000L, 4_000L))

        val episode = service.getDetail("ep-3")
        assertNotNull(episode)
        assertEquals(2, episode!!.tabs.size)
        assertEquals("episodes", episode.activeTab)
        assertEquals(5, episode.list.size)
        assertTrue("必须含演职人员区", episode.sections.any { it.kind == "credits" })

        val movie = service.getDetail("mv-1")
        assertNotNull(movie)
        assertEquals("电影无 Tab", 0, movie!!.tabs.size)
        assertNull(movie.activeTab)
        assertEquals("pending 物料不得进详情", 1, movie.materials.size)
        assertTrue("演职人员行要有内容", movie.sections.first { it.kind == "credits" }.rows.isNotEmpty())

        val shortVideo = service.getDetail("sv-1")
        assertNotNull(shortVideo)
        assertEquals(0, shortVideo!!.tabs.size)
    }

    // TC-B1-10 无效 albumId 整页提示、不渲染半屏空壳
    @Test
    fun tc_b1_10_invalidAlbumIdConsistentShape() = runBlocking {
        seasonWithEpisodes("season-1", "太空堡垒", 1, episodeCount = 2)

        assertNull(service.getAlbumGroup("not-exist"))
        assertNull(service.getAlbumGroup(""))

        db.openHelper.writableDatabase.execSQL("DELETE FROM ip_edge WHERE parent_id = 'season-1'")
        db.openHelper.writableDatabase.execSQL("DELETE FROM ip_node WHERE id = 'season-1'")
        assertNull("已删 id 与无效 id 同形态", service.getAlbumGroup("season-1"))
    }

    // TC-B1-11 季无子项返回空页；无季剧合成虚拟第 1 季且不落表
    @Test
    fun tc_b1_11_emptySeasonAndVirtualSeason() = runBlocking {
        simpleNode("season-empty", "season", "空季", null, 1, 1_000L)

        val empty = service.getAlbumGroup("season-empty")
        assertNotNull(empty)
        assertEquals(0, empty!!.items.size)
        assertTrue("无子项要给整页提示", empty.empty)

        // series-x：5 集但没有任何 season 节点
        simpleNode("series-x", "tvseries", "无季剧", "tvseries", null, 2_000L)
        repeat(5) { index ->
            val epId = "x-ep-${index + 1}"
            simpleNode(epId, "episode", "无季剧", "episode", index + 1, 2_100L + index)
            attachMaterial(epId, "mat-$epId", "media/video/$epId.mp4", "synced")
            db.importDao().insertEdges(listOf(IpEdgeEntity("series-x", epId, "season_episode", index + 1)))
        }

        val seasonRowsBefore = countSeasons()
        val group = service.getAlbumGroup("series-x")
        assertNotNull(group)
        assertEquals(5, group!!.items.size)
        assertEquals(listOf("第 1 集", "第 2 集", "第 3 集", "第 4 集", "第 5 集"), group.items.map { it.title })

        val tv = service.browse("tvseries", null, "recent", PageQuery())
        assertTrue("无季剧要以虚拟第 1 季出现：${tv.items.map { it.title }}", tv.items.any { it.title.contains("第 1 季") })
        assertEquals("虚拟季不得落表", seasonRowsBefore, countSeasons())
    }

    private fun countSeasons(): Int {
        db.openHelper.readableDatabase.query("SELECT COUNT(*) FROM ip_node WHERE kind='season'").use { c ->
            c.moveToNext()
            return c.getInt(0)
        }
    }

    private suspend fun seasonWithEpisodes(seasonId: String, seriesName: String, num: Int, episodeCount: Int) {
        simpleNode(seasonId, "season", seriesName, null, num, 1_000L)
        attachMaterial(seasonId, "mat-$seasonId", "media/video/$seasonId.mp4", "synced")
        repeat(episodeCount) { index ->
            val epId = "ep-${index + 1}"
            simpleNode(epId, "episode", "$seriesName 第${index + 1}集", "episode", index + 1, 1_100L + index)
            attachMaterial(epId, "mat-$epId", "media/video/$epId.mp4", "synced")
            db.importDao().insertEdges(listOf(IpEdgeEntity(seasonId, epId, "season_episode", index + 1)))
        }
    }

    private suspend fun movieWithTwoMaterials() {
        simpleNode("mv-1", "movie", "沙丘", "movie", null, 2_000L)
        attachMaterial("mv-1", "mat-mv-1", "media/video/mv-1.mp4", "synced")
        attachMaterial("mv-1", "mat-mv-1b", "media/video/mv-1b.mp4", "pending")
    }

    private suspend fun simpleNode(
        id: String,
        kind: String,
        name: String,
        contentType: String?,
        num: Int?,
        createdAt: Long,
    ) {
        db.libraryDao().upsertIp(
            IpNodeEntity(id, kind, contentType, name, null, null, num, 0, createdAt, createdAt),
        )
    }

    private suspend fun attachMaterial(ipId: String, materialId: String, path: String, syncState: String) {
        db.libraryDao().insertMaterials(
            listOf(
                MaterialEntity(
                    id = materialId,
                    kind = if (path.endsWith(".flac")) "audio" else "video",
                    format = if (path.endsWith(".flac")) "FLAC" else "MP4",
                    name = path.substringAfterLast('/'),
                    path = path,
                    sizeBytes = 1_024L,
                    durationMs = 1_000L,
                    hash = "h-$materialId",
                    lang = null,
                    isDirector = 0,
                    syncState = syncState,
                    createdAt = 1_000L,
                    updatedAt = 1_000L,
                ),
            ),
        )
        db.importDao().insertBindings(listOf(MaterialBindingEntity(materialId, ipId, "primary", 0)))
    }

    private companion object {
        const val FIXED_NOW = 1_700_000_000_000L
    }
}
