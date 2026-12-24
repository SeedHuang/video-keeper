package com.keeper.ui.pages.videoDetail

import com.keeper.library.DetailPageData
import com.keeper.library.LibraryService
import com.keeper.player.OpenResult
import com.keeper.player.PlayerController
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore
import com.keeper.ui.pages.PageTexts

/** 视频详情：播放器在上、信息区在下；剧集两栏 Tab，电影与短视频无 Tab 栏 */
class VideoDetailViewModel(
    private val library: LibraryService,
    private val player: PlayerController,
    private val ipId: String,
    private val filePath: String,
) {
    val store = PageStore<DetailPageData>()
    val state: PageState<DetailPageData> get() = store.state

    suspend fun load() {
        store.loading()
        try {
            val detail = library.getDetail(ipId)
            if (detail == null) store.empty(PageTexts.HOME_EMPTY) else store.success(detail)
        } catch (_: Exception) {
            store.failure()
        }
    }

    /** 进入即播：可播判定与断点续播都在 `PlayerController` 内，页面不各自解释 */
    suspend fun play(): OpenResult? {
        val detail = store.lastData ?: return null
        return player.open(ipId, filePath, detail.hero.title)
    }
}
