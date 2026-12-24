package com.keeper.ui.pages.soundHome

import com.keeper.library.CardVM
import com.keeper.library.CarouselVM
import com.keeper.library.LibraryService
import com.keeper.library.PageQuery
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore
import com.keeper.ui.pages.PageTexts

/** 音频首页：四 Tab + 排行榜两段（歌曲 / 有声书） */
data class SoundHomeData(
    val carousel: CarouselVM,
    val items: List<CardVM>,
    val total: Int,
)

class SoundHomeViewModel(
    private val library: LibraryService,
    private val tab: String = "music",
) {
    val store = PageStore<SoundHomeData>()
    val state: PageState<SoundHomeData> get() = store.state

    suspend fun load() {
        store.loading()
        try {
            val carousel = library.getCarousel("sound")
            val page = library.browse("sound", tab, "recent", PageQuery())
            if (carousel.items.isEmpty() && page.items.isEmpty()) {
                store.empty(PageTexts.SOUND_HOME_EMPTY)
            } else {
                store.success(SoundHomeData(carousel, page.items, page.total))
            }
        } catch (_: Exception) {
            store.failure()
        }
    }
}
