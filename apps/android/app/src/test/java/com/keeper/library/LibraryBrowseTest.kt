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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * B1 读侧验收：TC-B1-05..08 与 TC-B3-17（可播三条）。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:495-575`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LibraryBrowseTest {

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

    // TC-B1-05 browse 分页：limit=20、第 2 页 offset=20、total 按 IP 去重
    @Test
    fun tc_b1_05_browsePagingAndDistinctTotal() = runBlocking {
        repeat(25) { index ->
            val id = "mv-${index + 1}"
            movie(id, "电影${index + 1}", createdAt = 1_000L + index)
        }
        // ip-7 额外挂一份 1080p 物料，total 仍按 IP 算 25
        attachMaterial("mv-7", "mat-mv-7b", "media/video/mv-7b.mp4")

        val first = service.browse("movie", null, "recent", PageQuery())
        assertEquals("默认 limit 必须是 20", 20, first.items.size)
        assertEquals(25, first.total)
        assertTrue(first.hasMore)

        val second = service.browse("movie", null, "recent", PageQuery(offset = 20))
        assertEquals(5, second.items.size)
        assertFalse(second.hasMore)
        assertEquals(25, second.total)

        val overlap = first.items.map { it.id }.toSet() intersect second.items.map { it.id }.toSet()
        assertEquals("两页不得重叠", 0, overlap.size)
    }

    // TC-B1-06 scope 出条口径：tvseries 按季、music 按曲、album 与 audiobook 按专辑且不重复
    @Test
    fun tc_b1_06_scopeGranularity() = runBlocking {
        season("season-1", "太空堡垒", 1, 3_000L)
        season("season-2", "太空堡垒", 2, 2_000L)
        repeat(12) { index -> track("mu-${index + 1}", "歌曲${index + 1}", 1_000L + index) }
        album("album-1", "星际原声", childType = "music")
        album("audio-1", "三体有声书", childType = "audiobook")

        val series = service.browse("tvseries", null, "recent", PageQuery())
        assertEquals(2, series.items.size)
        assertTrue("季必须进标题：${series.items.map { it.title }}", series.items.any { it.title.contains("第 1 季") })
        assertTrue(series.items.any { it.title.contains("第 2 季") })

        assertEquals(12, service.browse("music", null, "recent", PageQuery()).items.size)

        val albums = service.browse("album", null, "recent", PageQuery())
        assertEquals(1, albums.items.size)
        assertEquals("album-1", albums.items.first().id)

        val audiobooks = service.browse("audiobook", null, "recent", PageQuery())
        assertEquals(1, audiobooks.items.size)
        assertEquals("audio-1", audiobooks.items.first().id)
    }

    // TC-B1-07 offset 越界返回空页、limit 异常值不崩
    @Test
    fun tc_b1_07_invalidPagingIsSafe() = runBlocking {
        repeat(25) { index -> movie("mv-${index + 1}", "电影${index + 1}", 1_000L + index) }

        val beyond = service.browse("movie", null, "recent", PageQuery(offset = 1000))
        assertEquals(emptyList<CardVM>(), beyond.items)
        assertFalse(beyond.hasMore)
        assertEquals(25, beyond.total)

        assertEquals(20, service.browse("movie", null, "recent", PageQuery(limit = 0)).items.size)
        assertEquals(20, service.browse("movie", null, "recent", PageQuery(limit = -5)).items.size)

        val negativeOffset = service.browse("movie", null, "recent", PageQuery(offset = -1))
        assertEquals(20, negativeOffset.items.size)
        assertEquals(
            service.browse("movie", null, "recent", PageQuery(limit = 0)).items.first().id,
            negativeOffset.items.first().id,
        )
    }

    // TC-B1-08 六类计数 0 值置灰 + 轮播上限 3 张
    @Test
    fun tc_b1_08_quickEntriesAndCarouselLimit() = runBlocking {
        repeat(7) { index -> movie("mv-${index + 1}", "电影${index + 1}", 1_000L + index) }
        season("season-1", "太空堡垒", 1, 3_000L)
        season("season-2", "太空堡垒", 2, 2_000L)

        val entries = service.getQuickEntries()
        assertEquals(
            listOf("movie", "tvseries", "shortVideo", "music", "album", "audiobook"),
            entries.map { it.scope },
        )
        assertEquals(7, entries.first { it.scope == "movie" }.count)
        val music = entries.first { it.scope == "music" }
        assertEquals(0, music.count)
        assertFalse(music.enabled)
        assertNull("0 值不给角标", music.badgeText)
        val shortVideo = entries.first { it.scope == "shortVideo" }
        assertFalse(shortVideo.enabled)
        assertNull(shortVideo.badgeText)

        val carousel = service.getCarousel("video")
        assertEquals("轮播上限固定 3 张（Q-7 裁 A）", 3, carousel.items.size)
        assertEquals(5_000L, carousel.autoPlayMs)

        album("album-1", "星际原声", childType = "music")
        val single = service.getCarousel("sound")
        assertEquals(1, single.items.size)
        assertEquals("只 1 张不自动播", 0L, single.autoPlayMs)
    }

    // TC-B3-17 可播三条：物料存在 + 文件存在 + sync_state 字面量 synced
    @Test
    fun tc_b3_17_playableRequiresThreeConditions() = runBlocking {
        movie("mv-ok", "可播", 1_000L)
        movie("mv-pending", "未同步", 2_000L, syncState = "pending")
        movie("mv-missing", "文件缺失", 3_000L)

        val strict = LibraryService(db, files = { it != "media/video/mv-missing.mp4" }, clock = { FIXED_NOW })
        assertTrue(strict.isPlayable("mv-ok"))
        assertEquals(PlayableDecision.NotSynced, strict.playableDecision("mv-pending"))
        assertEquals(PlayableDecision.FileMissing, strict.playableDecision("mv-missing"))
        assertEquals(PlayableDecision.NoMaterial, strict.playableDecision("mv-nonexistent"))

        val uppercase = "SYNCED"
        movie("mv-upper", "大写状态", 4_000L, syncState = uppercase)
        assertEquals("大小写变体不算可播", PlayableDecision.NotSynced, strict.playableDecision("mv-upper"))
    }

    private suspend fun movie(
        id: String,
        name: String,
        createdAt: Long,
        syncState: String = "synced",
    ) {
        db.libraryDao().upsertIp(node(id, "movie", name, "movie", null, createdAt))
        attachMaterial(id, "mat-$id", "media/video/$id.mp4", syncState, createdAt)
    }

    private suspend fun season(id: String, seriesName: String, num: Int, createdAt: Long) {
        db.libraryDao().upsertIp(node(id, "season", seriesName, null, num, createdAt))
        attachMaterial(id, "mat-$id", "media/video/$id.mp4", "synced", createdAt)
    }

    private suspend fun track(id: String, name: String, createdAt: Long) {
        db.libraryDao().upsertIp(node(id, "music", name, "music", num = null, createdAt = createdAt))
        attachMaterial(id, "mat-$id", "media/audio/$id.flac", "synced", createdAt)
    }

    private suspend fun album(id: String, name: String, childType: String) {
        db.libraryDao().upsertIp(node(id, "album", name, null, null, 5_000L))
        attachMaterial(id, "mat-$id", "media/audio/$id.flac", "synced", 5_000L)
        val childId = "$id-child"
        // 子项只用于 collection 类型判定，不单独计可播（否则 music 会把专辑曲重复计数）
        db.libraryDao().upsertIp(node(childId, if (childType == "audiobook") "audiobook" else "music", "$name-1", childType, 1, 5_000L))
        db.importDao().insertEdges(listOf(IpEdgeEntity(parentId = id, childId = childId, relation = "album_item", ord = 0)))
    }

    private suspend fun attachMaterial(
        ipId: String,
        materialId: String,
        path: String,
        syncState: String = "synced",
        createdAt: Long = 1_000L,
    ) {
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
                    createdAt = createdAt,
                    updatedAt = createdAt,
                ),
            ),
        )
        db.importDao().insertBindings(listOf(MaterialBindingEntity(materialId = materialId, ipId = ipId, role = "primary", ord = 0)))
    }

    private fun node(
        id: String,
        kind: String,
        name: String,
        contentType: String?,
        num: Int?,
        createdAt: Long,
    ) = IpNodeEntity(
        id = id,
        kind = kind,
        contentType = contentType,
        zhName = name,
        foreignName = null,
        poster = null,
        num = num,
        isCharacter = 0,
        createdAt = createdAt,
        updatedAt = createdAt,
    )

    private companion object {
        const val FIXED_NOW = 1_700_000_000_000L
    }
}
