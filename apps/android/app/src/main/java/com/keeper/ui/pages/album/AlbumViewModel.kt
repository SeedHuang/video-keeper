package com.keeper.ui.pages.album

import com.keeper.library.AlbumPageData
import com.keeper.library.LibraryService
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore
import com.keeper.ui.pages.PageTexts

/** 聚合页：无效 id 整页「找不到这个专辑」；有 id 无子项保留介绍区 + 列表空态 */
class AlbumViewModel(
    private val library: LibraryService,
    private val albumId: String,
) {
    val store = PageStore<AlbumPageData>()
    val state: PageState<AlbumPageData> get() = store.state

    suspend fun load() {
        store.loading()
        try {
            val page = library.getAlbumGroup(albumId)
            when {
                page == null -> store.empty(PageTexts.ALBUM_MISSING)
                page.empty -> store.empty(PageTexts.ALBUM_EMPTY)
                else -> store.success(page)
            }
        } catch (_: Exception) {
            store.failure()
        }
    }
}
