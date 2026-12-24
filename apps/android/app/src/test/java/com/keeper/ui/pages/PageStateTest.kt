package com.keeper.ui.pages

import androidx.room.Room
import com.keeper.library.LibraryService
import com.keeper.library.SearchService
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.playback.PlaybackDatabase
import com.keeper.playback.PlaybackRecordService
import com.keeper.ui.pages.home.HomeViewModel
import com.keeper.ui.pages.records.RecordsViewModel
import com.keeper.ui.pages.searchResult.SearchResultViewModel
import com.keeper.ui.pages.soundHome.SoundHomeViewModel
import com.keeper.ui.pages.videoHome.VideoHomeViewModel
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
 * B4 页面骨架验收：TC-B4-02（空库文案）、TC-B4-09（0 结果与失败保留旧数据）、TC-B4-10（二级页无底部导航）。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:1290-1329`、`1433-1474`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PageStateTest {

    private lateinit var libraryDb: KeeperLibraryDatabase
    private lateinit var playbackDb: PlaybackDatabase
    private lateinit var library: LibraryService
    private lateinit var search: SearchService
    private lateinit var playback: PlaybackRecordService

    @Before
    fun setUp() {
        val context = RuntimeEnvironment.getApplication()
        libraryDb = Room.inMemoryDatabaseBuilder(context, KeeperLibraryDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        playbackDb = Room.inMemoryDatabaseBuilder(context, PlaybackDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        library = LibraryService(libraryDb)
        search = SearchService(libraryDb)
        playback = PlaybackRecordService(playbackDb)
    }

    @After
    fun tearDown() {
        libraryDb.close()
        playbackDb.close()
    }

    // TC-B4-02 全空库：首页 / 视频首页 / 音频首页 / 记录页都给明确文案，不空白
    @Test
    fun tc_b4_02_emptyStatesHaveText() = runBlocking {
        val home = HomeViewModel(library, playback)
        home.load()
        val homeState = home.state
        assertTrue("空库给空态而不是内容", homeState is PageState.Empty)
        assertEquals(PageTexts.HOME_EMPTY, (homeState as PageState.Empty).message)
        assertFalse("空库不渲染同步卡", home.showSyncCard)

        val video = VideoHomeViewModel(library)
        video.load()
        assertEquals(PageTexts.VIDEO_HOME_EMPTY, (video.state as PageState.Empty).message)

        val sound = SoundHomeViewModel(library)
        sound.load()
        assertEquals(PageTexts.SOUND_HOME_EMPTY, (sound.state as PageState.Empty).message)

        val records = RecordsViewModel(playback)
        records.load()
        assertEquals(PageTexts.RECORDS_EMPTY, (records.state as PageState.Empty).message)

        val texts = listOf(
            PageTexts.HOME_EMPTY,
            PageTexts.VIDEO_HOME_EMPTY,
            PageTexts.SOUND_HOME_EMPTY,
            PageTexts.RECORDS_EMPTY,
            PageTexts.ALBUM_MISSING,
            PageTexts.ALBUM_EMPTY,
            PageTexts.ERROR_HINT,
            PageTexts.RETRY,
        )
        assertTrue("每条文案都非空", texts.all { it.isNotBlank() })
        assertEquals("四页空态文案互不相同", texts.take(4).toSet().size, 4)
    }

    // TC-B4-09 0 结果显示「没有找到」，失败态保留上一次结果且可重试
    @Test
    fun tc_b4_09_zeroResultAndErrorKeepsPrevious() = runBlocking {
        val result = SearchResultViewModel(search, scope = "sound")
        result.search("不存在的片名")

        val state = result.state
        assertTrue("0 结果给空态", state is PageState.Empty)
        assertTrue(
            "文案含关键词",
            (state as PageState.Empty).message.contains("不存在的片名"),
        )
        assertEquals(3, PageTexts.SEARCH_RESULT_TIPS.size)
        assertEquals("范围：音频", PageTexts.scopeLabel("sound"))

        val store = PageStore<List<String>>()
        store.success(listOf("旧结果"))
        store.failure("查询失败")
        val errorState = store.state
        assertTrue(errorState is PageState.Error)
        assertEquals("查询失败", (errorState as PageState.Error).message)
        assertTrue("错误态可重试", errorState.retryable)
        assertEquals("保留上一次结果", listOf("旧结果"), store.lastData)
        assertNotNull(PageTexts.RETRY)
    }

    // TC-B4-10 二级页无底部导航；一级三页有
    @Test
    fun tc_b4_10_bottomNavOnlyOnTopLevel() {
        assertEquals(5, PageScaffold.BOTTOM_TABS.size)
        assertEquals(
            listOf("首页", "视频", "音频", "同步", "设置"),
            PageScaffold.BOTTOM_TABS.map { it.label },
        )
        assertTrue(PageScaffold.showsBottomNav(PageRoute.HOME))
        assertTrue(PageScaffold.showsBottomNav(PageRoute.VIDEO_HOME))
        assertTrue(PageScaffold.showsBottomNav(PageRoute.SOUND_HOME))

        val secondary = listOf(
            PageRoute.VIDEO_DETAIL,
            PageRoute.SOUND_DETAIL,
            PageRoute.ALBUM,
            PageRoute.SEARCH,
            PageRoute.SEARCH_RESULT,
            PageRoute.RECORDS,
        )
        assertTrue("二级页一律不渲染底部导航", secondary.none { PageScaffold.showsBottomNav(it) })
        assertNull("二级页不高亮任何一级 Tab", PageScaffold.selectedTab(PageRoute.RECORDS))

        assertFalse("同步暂停时静止", PageScaffold.syncTabSpinning(false))
        assertTrue("同步跑时旋转", PageScaffold.syncTabSpinning(true))
        assertEquals("尚未有独立路由", null, PageScaffold.routeOf(NavTab.SYNC))
    }

    // 三态互斥：loading / empty / error / content 同一时刻只有一个
    @Test
    fun tc_b4_02_statesAreMutuallyExclusive() {
        val store = PageStore<String>()
        assertTrue(store.state is PageState.Loading)
        store.success("data")
        assertTrue(store.state is PageState.Content)
        store.empty("空")
        assertTrue(store.state is PageState.Empty)
        store.failure()
        assertTrue(store.state is PageState.Error)
        assertEquals("失败不清掉上一次内容", "data", store.lastData)
    }
}
