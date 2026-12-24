package com.keeper.ui.pages

import androidx.room.Room
import com.keeper.library.LibraryService
import com.keeper.library.SearchService
import com.keeper.library.db.IpNodeEntity
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.library.db.MaterialBindingEntity
import com.keeper.library.db.MaterialEntity
import com.keeper.playback.PlaybackDatabase
import com.keeper.playback.PlaybackRecordService
import com.keeper.ui.pages.album.AlbumViewModel
import com.keeper.ui.pages.records.RecordsViewModel
import com.keeper.ui.pages.search.SearchViewModel
import com.keeper.ui.pages.searchResult.SearchResultData
import com.keeper.ui.pages.searchResult.SearchResultViewModel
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
 * B4 页面接线验收：TC-B4-03（角标）、TC-B4-05（专辑两态）、TC-B4-06（分段栏）、
 * TC-B4-07（搜索占位与历史池）、TC-B4-08（结果页 chip / 计数）、TC-B4-10（记录页两态）。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:1311-1474`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PageWiringTest {

    private lateinit var db: KeeperLibraryDatabase
    private lateinit var playbackDb: PlaybackDatabase
    private lateinit var library: LibraryService
    private lateinit var search: SearchService
    private lateinit var playback: PlaybackRecordService
    private var now = 1_000_000L

    @Before
    fun setUp() {
        val context = RuntimeEnvironment.getApplication()
        db = Room.inMemoryDatabaseBuilder(context, KeeperLibraryDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        playbackDb = Room.inMemoryDatabaseBuilder(context, PlaybackDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        now = 1_000_000L
        library = LibraryService(db, files = { true }, clock = { now })
        search = SearchService(db, clock = { now }, playable = { library.isPlayable(it) })
        playback = PlaybackRecordService(playbackDb, clock = { now })
    }

    @After
    fun tearDown() {
        db.close()
        playbackDb.close()
    }

    // TC-B4-03 角标：0 不显示、>99 显示 99+、切到即清零且只清被切那一个
    @Test
    fun tc_b4_03_tabBadgeAndSeenIsolation() = runBlocking {
        repeat(3) { index -> movie("mv-${index + 1}", "电影${index + 1}", 10L + index) }
        assertEquals("3 条新增给 3", "3", library.tabBadge("movie"))

        now += 1_000
        library.markTabSeen("movie")
        assertNull("切到即清零", library.tabBadge("movie"))

        repeat(120) { index -> movie("bulk-$index", "新片$index", now + 1 + index) }
        assertEquals("超过 99 显示 99+", "99+", library.tabBadge("movie"))

        repeat(1) { track("mu-1", "歌曲1", now + 500) }
        assertEquals("另一个 Tab 各自计数", "1", library.tabBadge("music"))
        now += 1_000
        library.markTabSeen("music")
        assertNull(library.tabBadge("music"))
        assertEquals("只清被切的那一个", "99+", library.tabBadge("movie"))

        assertEquals("0 不显示角标", null, library.badgeText(0))
        assertEquals("99+", library.badgeText(120))
        assertEquals("7", library.badgeText(7))
    }

    // TC-B4-05 无效 id 整页提示；空专辑保留介绍区 + 列表空态
    @Test
    fun tc_b4_05_albumInvalidAndEmpty() = runBlocking {
        assertNull("无效 id 返回 null，不给半成品", library.getAlbumGroup("not-exist"))
        assertNull(library.getAlbumGroup(""))

        season("season-empty", "空季", 1, 1_000L)
        val emptyPage = library.getAlbumGroup("season-empty")
        assertTrue("空季 empty = true", emptyPage!!.empty)
        assertTrue("空季无子项", emptyPage.items.isEmpty())
        assertTrue("空页也有 hero", emptyPage.hero.title == "空季")

        val missing = AlbumViewModel(library, "not-exist")
        missing.load()
        assertEquals(PageTexts.ALBUM_MISSING, (missing.state as PageState.Empty).message)

        val empty = AlbumViewModel(library, "season-empty")
        empty.load()
        assertEquals(PageTexts.ALBUM_EMPTY, (empty.state as PageState.Empty).message)
    }

    // TC-B4-06 分段栏：50 条不出、51 条两段、120 条三段
    @Test
    fun tc_b4_06_segmentTabs() {
        assertTrue("恰好 50 条不出分段栏", library.segmentTabs(50).isEmpty())
        assertEquals(
            listOf("1-50", "51-51"),
            library.segmentTabs(51).map { it.label },
        )
        val long = library.segmentTabs(120)
        assertEquals(3, long.size)
        assertEquals(listOf("1-50", "51-100", "101-120"), long.map { it.label })
    }

    // TC-B4-07 占位随 scope 变；历史按 scope 分池；建议 ≤5
    @Test
    fun tc_b4_07_searchPlaceholderAndHistoryPools() = runBlocking {
        assertTrue(SearchViewModel(search, "all").placeholder.contains("音乐"))
        assertTrue(SearchViewModel(search, "video").placeholder.contains("短视频"))
        assertTrue(SearchViewModel(search, "sound").placeholder.contains("有声书"))
        assertEquals(300L, SearchViewModel.DEBOUNCE_MS)

        search.addHistory("沙丘", "video")
        search.addHistory("沙丘", "sound")
        search.addHistory("星际穿越", "video")

        val videoHistory = search.getHistory("video")
        val soundHistory = search.getHistory("sound")
        assertEquals(2, videoHistory.size)
        assertEquals(1, soundHistory.size)
        assertTrue(videoHistory.contains("沙丘"))
        assertTrue(soundHistory.contains("沙丘"))

        repeat(8) { index -> movie("hit-$index", "沙${index + 1}号", 2_000L + index) }
        val suggestions = search.suggest("沙", "all", 99)
        assertEquals("建议夹到 5 条", 5, suggestions.size)
    }

    // TC-B4-08 计数按 IP 去重、chip 只列有结果的类型、pending 不带出
    @Test
    fun tc_b4_08_resultChipsAndCounts() = runBlocking {
        movie("mv-1", "沙丘", 1_000L)
        movie("mv-2", "沙丘 2", 2_000L)
        movie("mv-pending", "沙丘前传", 3_000L, syncState = "pending")
        track("mu-1", "沙漠之歌", 4_000L)

        val vm = SearchResultViewModel(search, scope = "all")
        vm.search("沙丘")

        val data = (vm.state as PageState.Content).data
        assertTrue("只列可播的，不含 pending", data.items.none { it.id == "mv-pending" })
        assertEquals("计数与列表条数一致", data.items.size, data.total)
        assertTrue(data.showCount)
        assertEquals(setOf("movie"), data.chips.map { it.kind }.toSet())
        assertEquals("范围：全部", data.scopeLabel)

        val none = SearchResultViewModel(search)
        none.search("完全没有的词")
        assertTrue("0 结果走空态，计数行自然不出现", none.state is PageState.Empty)

        val missing = SearchResultData(
            keyword = "x",
            scopeLabel = "范围：视频",
            items = emptyList(),
            total = 0,
            hasMore = false,
            tips = emptyList(),
        )
        assertFalse("total = 0 时计数行隐藏", missing.showCount)
        assertTrue("chip 只列有结果的类型", missing.chips.isEmpty())
    }

    // TC-B4-10 记录页：0 条是空态，有数据但到底给「没有更多」
    @Test
    fun tc_b4_10_recordsEmptyVsEnd() = runBlocking {
        repeat(25) { index ->
            playback.recordProgress("ip-${index + 1}", 1_000L * (index + 1), 100_000L, "s1", force = true)
        }
        val page = RecordsViewModel(playback, limit = 20)
        page.load()
        val data = (page.state as PageState.Content).data
        assertEquals("首页 20 条", 20, data.items.size)
        assertTrue("还有更多", data.hasMore)
        assertNull("有更多时不显示到底文案", data.footer)

        playback.clearAll()
        page.load()
        assertEquals(PageTexts.RECORDS_EMPTY, (page.state as PageState.Empty).message)
        assertTrue(PageTexts.RECORDS_END != PageTexts.RECORDS_EMPTY)
        assertTrue(RecordsViewModel.DELETE_TOAST.contains("已删除"))
        assertTrue(RecordsViewModel.CLEAR_CONFIRM.contains("只删记录"))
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

    private suspend fun track(id: String, name: String, createdAt: Long) {
        db.libraryDao().upsertIp(node(id, "music", name, "music", null, createdAt))
        attachMaterial(id, "mat-$id", "media/audio/$id.flac", "synced", createdAt)
    }

    private suspend fun season(id: String, name: String, num: Int, createdAt: Long) {
        db.libraryDao().upsertIp(node(id, "season", name, null, num, createdAt))
        attachMaterial(id, "mat-$id", "media/video/$id.mp4", "synced", createdAt)
    }

    private suspend fun attachMaterial(
        ipId: String,
        materialId: String,
        path: String,
        syncState: String,
        createdAt: Long,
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
        db.importDao().insertBindings(
            listOf(MaterialBindingEntity(materialId = materialId, ipId = ipId, role = "primary", ord = 0)),
        )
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
}
