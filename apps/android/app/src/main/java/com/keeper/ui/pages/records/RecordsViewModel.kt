package com.keeper.ui.pages.records

import com.keeper.playback.PlaybackRecordEntity
import com.keeper.playback.PlaybackRecordService
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore
import com.keeper.ui.pages.PageTexts

/** 记录页：空态（0 条）与「没有更多」（有数据但到底）是两种形态 */
data class RecordsData(
    val items: List<PlaybackRecordEntity>,
    val hasMore: Boolean,
) {
    val footer: String? get() = if (hasMore) null else PageTexts.RECORDS_END
}

class RecordsViewModel(
    private val playback: PlaybackRecordService,
    private val scope: String = "all",
    private val limit: Int = PAGE_LIMIT,
) {
    val store = PageStore<RecordsData>()
    val state: PageState<RecordsData> get() = store.state

    suspend fun load() {
        store.loading()
        try {
            val items = playback.listRecent(limit + 1)
            if (items.isEmpty()) {
                store.empty(PageTexts.RECORDS_EMPTY)
            } else {
                store.success(RecordsData(items.take(limit), hasMore = items.size > limit))
            }
        } catch (_: Exception) {
            store.failure()
        }
    }

    /** 单条删除只删记录不动文件，也不弹确认 */
    suspend fun delete(ipId: String) {
        playback.deleteRecord(ipId)
        load()
    }

    suspend fun clearAll() {
        playback.clearAll()
        load()
    }

    companion object {
        const val PAGE_LIMIT = 20
        const val DELETE_TOAST = "已删除 1 条记录"
        const val CLEAR_CONFIRM = "清空记录只删记录，不动本地文件，确定清空？"
    }
}
