package com.keeper.ui.pages.home

import com.keeper.library.IconButtonVM
import com.keeper.library.LibraryService
import com.keeper.library.PlaybackGroupVM
import com.keeper.playback.PlaybackRecordService
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore
import com.keeper.ui.pages.PageTexts

/** 首页三块：同步卡（显隐）→ 六入口 → 播放记录（每组 ≤2） */
data class HomeData(
    val entries: List<IconButtonVM>,
    val groups: List<PlaybackGroupVM>,
)

class HomeViewModel(
    private val library: LibraryService,
    private val playback: PlaybackRecordService,
    private val syncTaskRunning: Boolean = false,
) {
    val store = PageStore<HomeData>()
    val state: PageState<HomeData> get() = store.state

    /** 同步卡只做显隐，卡内进度归 P4 */
    val showSyncCard: Boolean get() = syncTaskRunning

    /** 首页三块定序：同步卡 → 六入口 → 播放记录 */
    val sections: List<String> get() = SECTIONS

    suspend fun load() {
        store.loading()
        try {
            val entries = library.getQuickEntries()
            val groups = library.rollup(playback.listRecent(LibraryService.HOME_RECORD_LIMIT), perGroup = 2)
            if (entries.all { it.count == 0 } && groups.isEmpty()) {
                store.empty(PageTexts.HOME_EMPTY)
            } else {
                store.success(HomeData(entries, groups))
            }
        } catch (_: Exception) {
            store.failure()
        }
    }

    private companion object {
        val SECTIONS = listOf("syncCard", "quickEntries", "plays")
    }
}
