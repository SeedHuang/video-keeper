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

    // TC-B1-11 季无子项返回空页；无季剧以真实 season(num=1) 节点出现且查询层不合成
    @Test
    fun tc_b1_11_emptySeasonAndVirtualSeason() = runBlocking {
        simpleNode("season-empty", "season", "空季", null, 1, 1_000L)

        val empty = service.getAlbumGroup("season-empty")
        assertNotNull(empty)
        assertEquals(0, empty!!.items.size)
        assertTrue("无子项要给整页提示", empty.empty)

        // series-x：5 集，PC 按 Q-2 已落真实 season(num=1) 节点
        simpleNode("series-x", "tvseries", "无季剧", "tvseries", null, 2_000L)
        simpleNode("season-x-1", "season", "无季剧", null, 1, 2_050L)
        db.importDao().insertEdges(listOf(IpEdgeEntity("series-x", "season-x-1", "series_season", 1)))
        repeat(5) { index ->
            val epId = "x-ep-${index + 1}"
            simpleNode(epId, "episode", "无季剧", "episode", index + 1, 2_100L + index)
            attachMaterial(epId, "mat-$epId", "media/video/$epId.mp4", "synced")
            db.importDao().insertEdges(
                listOf(
                    IpEdgeEntity("series-x", epId, "season_episode", index + 1),
                    IpEdgeEntity("season-x-1", epId, "season_episode", index + 1),
                ),
            )
        }

        val seasonRowsBefore = countSeasons()
        val group = service.getAlbumGroup("series-x")
        assertNotNull(group)
        assertEquals(5, group!!.items.size)
        assertEquals(listOf("第 1 集", "第 2 集", "第 3 集", "第 4 集", "第 5 集"), group.items.map { it.title })

        val tv = service.browse("tvseries", null, "recent", PageQuery())
        assertTrue("无季剧以第 1 季出现：${tv.items.map { it.title }}", tv.items.any { it.title.contains("第 1 季") })
        assertEquals("查询层不新增季节点", seasonRowsBefore, countSeasons())
        val source = java.io.File("src/main/java/com/keeper/library/LibraryService.kt").readText() +
            java.io.File("src/main/java/com/keeper/library/db/LibraryDao.kt").readText()
        assertFalse("查询层不得再合成虚拟季", source.contains("virtualSeason"))
    }

    // TC-048 本集信息：简介 / 年份 / 播出日期 / 导演 / 出演五类都有输出
    @Test
    fun tc_048_episodeInfoFiveFields() = runBlocking {
        db.libraryDao().upsertIp(
            IpNodeEntity("ep-info", "episode", "episode", "张启山出场", "Nine Gates", "p.jpg", 1, 0, 1L, 1L, 2024, "本集简介", "2024-05-01"),
        )
        simpleNode("per-a", "person", "甲", null, null, 1L)
        simpleNode("char-a", "person", "张启山", null, null, 1L)
        simpleNode("per-d", "person", "柏杉", null, null, 1L)
        db.openHelper.writableDatabase.execSQL(
            "INSERT INTO cast_pair (id, ip_id, character_id, actor_id, role, ord) VALUES ('cp-a','ep-info','char-a','per-a','lead',1)",
        )
        db.importDao().insertEdges(listOf(IpEdgeEntity("ep-info", "per-d", "ip_director", 1)))

        val detail = service.getDetail("ep-info")
        assertNotNull(detail)
        assertEquals("本集简介", detail!!.overview)
        assertEquals(2024, detail.year)
        assertEquals("2024-05-01", detail.airDate)
        assertEquals(listOf("柏杉"), detail.directors)
        assertEquals(1, detail.cast.size)
        assertEquals("张启山 - 甲", detail.cast[0].line())
        assertEquals("lead", detail.cast[0].role)
        assertEquals(1, detail.cast[0].ord)
        assertTrue("本集信息：sections 仍含 credits", detail.sections.any { it.kind == "credits" })
        assertTrue("本集信息：credits 行非空", detail.sections.first { it.kind == "credits" }.rows.isNotEmpty())
    }

    // TC-050 季页人物回退 TVSeries；两者都无则 sections 不含 credits
    @Test
    fun tc_050_seasonFallsBackToSeries() = runBlocking {
        simpleNode("series-f", "tvseries", "权力的游戏", "tvseries", null, 1L)
        simpleNode("season-f", "season", "权力的游戏", null, 7, 2L)
        db.importDao().insertEdges(listOf(IpEdgeEntity("series-f", "season-f", "series_season", 7)))
        simpleNode("per-f", "person", "艾米莉亚", null, null, 1L)
        simpleNode("char-f", "person", "丹妮莉丝", null, null, 1L)
        simpleNode("dir-f", "person", "大卫", null, null, 1L)
        db.openHelper.writableDatabase.execSQL(
            "INSERT INTO cast_pair (id, ip_id, character_id, actor_id, role, ord) VALUES ('cp-f','series-f','char-f','per-f','lead',1)",
        )
        db.importDao().insertEdges(listOf(IpEdgeEntity("series-f", "dir-f", "ip_director", 1)))

        val inherited = service.getDetail("season-f")
        assertNotNull(inherited)
        assertEquals("季人物回退 TVSeries 导演", listOf("大卫"), inherited!!.directors)
        assertEquals("丹妮莉丝 - 艾米莉亚", inherited.cast.firstOrNull()?.line())
        assertTrue("回退后仍渲染 credits", inherited.sections.any { it.kind == "credits" })

        simpleNode("series-g", "tvseries", "无人剧", "tvseries", null, 1L)
        simpleNode("season-g", "season", "无人剧", null, 1, 2L)
        db.importDao().insertEdges(listOf(IpEdgeEntity("series-g", "season-g", "series_season", 1)))
        val none = service.getDetail("season-g")
        assertNotNull(none)
        assertTrue("两者都无则不渲染 credits", none!!.sections.none { it.kind == "credits" })
        assertTrue(none.directors.isEmpty() && none.cast.isEmpty())
    }

    // TC-051 缺失字段不渲染 null 字面量、不出现前导 / 悬空分隔符
    @Test
    fun tc_051_missingFieldsNoNullLiteral() = runBlocking {
        simpleNode("mv-plain", "movie", "无信息电影", "movie", null, 1L)
        val detail = service.getDetail("mv-plain")
        assertNotNull(detail)
        assertNull(detail!!.overview)
        assertNull(detail.year)
        assertNull(detail.airDate)
        assertEquals("", detail.metaLine)
        val texts = listOf(
            detail.metaLine,
            detail.overview.orEmpty(),
            detail.directors.joinToString(" / "),
            detail.cast.joinToString(" / ") { it.line() },
        )
        for (text in texts) {
            assertFalse("no null literal: $text", text.contains("null"))
            assertFalse("no dangling separator: $text", text.startsWith("·") || text.endsWith("·"))
        }

        db.libraryDao().upsertIp(IpNodeEntity("mv-year", "movie", "movie", "只有年份", null, null, null, 0, 1L, 1L, 2020))
        val yearOnly = service.getDetail("mv-year")
        assertEquals("2020", yearOnly!!.metaLine)
        assertFalse(yearOnly.metaLine.endsWith("·"))
    }

    // TC-052 单集标题兜底「第 N 集」；air_date 有值按 YYYY-MM-DD 输出、无值不渲染
    @Test
    fun tc_052_episodeFallbackTitleAndAirDate() = runBlocking {
        db.libraryDao().upsertIp(
            IpNodeEntity("ep-blank", "episode", "episode", "", null, null, 3, 0, 1L, 1L, 2024, null, "2024-05-01"),
        )
        val dated = service.getDetail("ep-blank")
        assertNotNull(dated)
        assertEquals("第 3 集", dated!!.hero.title)
        assertTrue("有 air_date 要输出 YYYY-MM-DD", dated.metaLine.contains("2024-05-01"))
        assertEquals("2024-05-01", dated.airDate)

        db.libraryDao().upsertIp(IpNodeEntity("ep-nodate", "episode", "episode", "", null, null, 4, 0, 1L, 1L, null, null, null))
        val noDate = service.getDetail("ep-nodate")
        assertNull(noDate!!.airDate)
        assertFalse("无 air_date 不渲染", noDate.metaLine.contains("null") || noDate.metaLine.contains("·"))
        assertEquals("第 4 集", noDate.hero.title)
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
