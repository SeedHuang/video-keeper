package com.keeper.ui.pages.videoHome

import com.keeper.library.CardVM
import com.keeper.library.CarouselVM
import com.keeper.library.LibraryService
import com.keeper.library.PageQuery
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore
import com.keeper.ui.pages.PageTexts

/** 视频首页：轮播 3 张 + Tab 三层（电影 → 剧集 → 短视频） */
data class VideoHomeData(
    val carousel: CarouselVM,
    val items: List<CardVM>,
    val total: Int,
)

class VideoHomeViewModel(
    private val library: LibraryService,
    private val tab: String = "movie",
) {
    val store = PageStore<VideoHomeData>()
    val state: PageState<VideoHomeData> get() = store.state

    suspend fun load() {
        store.loading()
        try {
            val carousel = library.getCarousel("video")
            val page = library.browse("video", tab, "recent", PageQuery())
            if (carousel.items.isEmpty() && page.items.isEmpty()) {
                store.empty(PageTexts.VIDEO_HOME_EMPTY)
            } else {
                store.success(VideoHomeData(carousel, page.items, page.total))
            }
        } catch (_: Exception) {
            store.failure()
        }
    }
}
