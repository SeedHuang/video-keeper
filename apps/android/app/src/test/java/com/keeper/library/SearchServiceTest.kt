package com.keeper.library

import androidx.room.Room
import com.keeper.library.db.IpFtsEntity
import com.keeper.library.db.IpNodeEntity
import com.keeper.library.db.KeeperLibraryDatabase
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * B1 搜索验收：TC-B1-12..15。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:634-713`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SearchServiceTest {

    private lateinit var db: KeeperLibraryDatabase
    private lateinit var service: SearchService
    private var tick = 0L

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), KeeperLibraryDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        tick = 0L
        service = SearchService(db, clock = { tick++ }, romanizer = { word -> if (word == "沙丘") "sha qiu" else "" })
    }

    @After
    fun tearDown() {
        db.close()
    }

    // TC-B1-12 四档相关性排序 + 同档 created_at 降序
    @Test
    fun tc_b1_12_relevanceOrder() = runBlocking {
        ip("ip-a", "沙丘", "movie", 100L)
        ip("ip-b", "沙丘之子", "movie", 200L)
        ip("ip-c", "重返沙丘", "movie", 300L)
        ip("ip-d", "星轨", "movie", 400L)
        ip("ip-e", "异星", "movie", 500L)
        ip("person-1", "沙丘演员", "person", 600L)
        db.searchDao().insertAll(listOf(IpFtsEntity(ipId = "ip-d", zhName = "星 轨", foreignName = null, pinyin = "sha qiu", initials = "xg")))
        db.openHelper.writableDatabase.execSQL(
            "INSERT INTO cast_pair (id, ip_id, character_id, actor_id) VALUES ('cp-1','ip-e',NULL,'person-1')",
        )

        val result = service.search("沙丘", "all", "relevance", PageQuery())
        assertEquals(listOf("ip-b", "ip-a", "ip-c", "ip-d", "ip-e"), result.items.map { it.id })
        val ids = result.items.map { it.id }
        assertTrue("同档 created_at 降序", ids.indexOf("ip-b") < ids.indexOf("ip-a"))
        assertEquals("ip-e", result.items.last().id)
    }

    // TC-B1-13 scope 硬边界：范围外搜不到、非法值按 all
    @Test
    fun tc_b1_13_scopeIsHardBoundary() = runBlocking {
        ip("mv-1", "沙丘", "movie", 100L)
        ip("mu-1", "沙丘之歌", "music", 200L)

        val video = service.search("沙丘", "video", "relevance", PageQuery())
        assertTrue("video 范围不得出现音乐", video.items.none { it.id == "mu-1" })
        assertEquals(listOf("mv-1"), video.items.map { it.id })

        val sound = service.search("沙丘", "sound", "relevance", PageQuery())
        assertTrue("sound 范围不得出现电影", sound.items.none { it.id == "mv-1" })
        assertEquals(listOf("mu-1"), sound.items.map { it.id })

        val all = service.search("沙丘", "all", "relevance", PageQuery()).items.map { it.id }
        assertEquals(all, service.search("沙丘", "bogus", "relevance", PageQuery()).items.map { it.id })
        assertEquals(all, service.search("沙丘", null, "relevance", PageQuery()).items.map { it.id })
        assertEquals(2, all.size)
    }

    // TC-B1-14 高亮只标标题、拼音命中高亮原文
    @Test
    fun tc_b1_14_highlightsOnTitleOnly() = runBlocking {
        ip("ip-c", "重返沙丘", "movie", 100L)
        ip("ip-d", "星轨", "movie", 200L)
        db.searchDao().insertAll(listOf(IpFtsEntity(ipId = "ip-d", zhName = "星 轨", foreignName = null, pinyin = "shaqiu", initials = "xg")))

        val pinyinHit = service.search("shaqiu", "all", "relevance", PageQuery()).items.first { it.id == "ip-d" }
        assertEquals(listOf(HighlightRange(0, 2)), pinyinHit.highlights)

        val titleHit = service.search("沙丘", "all", "relevance", PageQuery()).items.first { it.id == "ip-c" }
        val range = titleHit.highlights.single()
        assertEquals("重返沙丘".substring(range.start, range.end), "沙丘")
        assertEquals(2, range.start)

        val suggestion = service.suggest("沙", "all").firstOrNull()
        assertTrue("建议不带高亮", suggestion == null || suggestion.highlights.isEmpty())
    }

    // TC-B1-15 建议 ≤5 条、历史第 11 条淘汰最旧、不同 scope 互不影响
    @Test
    fun tc_b1_15_suggestCapAndHistoryPerScope() = runBlocking {
        repeat(7) { index -> ip("sh-$index", "沙${index}", "movie", 100L + index) }

        assertEquals(5, service.suggest("沙", "all", 5).size)
        assertEquals("limit=99 也夹到 5", 5, service.suggest("沙", "all", 99).size)

        repeat(11) { index -> service.addHistory("词$index", "video") }
        val videoHistory = service.getHistory("video")
        assertEquals(10, videoHistory.size)
        assertFalse("最旧一条已淘汰", videoHistory.contains("词0"))

        service.addHistory("沙丘", "sound")
        service.addHistory("沙丘", "video")
        assertEquals(1, service.getHistory("sound").count { it == "沙丘" })
        assertEquals(1, service.getHistory("video").count { it == "沙丘" })
        assertEquals(1, service.getHistory("sound").size)
    }

    private suspend fun ip(id: String, name: String, contentType: String, createdAt: Long) {
        val kind = when (contentType) {
            "music" -> "music"
            "person" -> "person"
            else -> "movie"
        }
        val storedType = if (contentType == "person") null else contentType
        db.libraryDao().upsertIp(
            IpNodeEntity(id, kind, storedType, name, null, null, null, 0, createdAt, createdAt),
        )
    }

    private companion object {
        const val FIXED_NOW = 1_700_000_000_000L
    }
}
