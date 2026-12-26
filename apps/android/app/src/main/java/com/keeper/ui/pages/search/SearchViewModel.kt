package com.keeper.ui.pages.search

import com.keeper.library.CardVM
import com.keeper.library.SearchService
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore

/** 搜索页：本页只出历史与建议，不出结果；300ms 防抖只刷建议 */
data class SearchData(
    val scope: String,
    val placeholder: String,
    val history: List<String>,
    val suggestions: List<CardVM>,
)

class SearchViewModel(
    private val search: SearchService,
    private val scope: String = "all",
) {
    val store = PageStore<SearchData>()
    val state: PageState<SearchData> get() = store.state

    private var history: List<String> = emptyList()

    val placeholder: String
        get() = when (scope) {
            "video" -> "搜索电影、剧集、短视频…"
            "sound" -> "搜索音乐、专辑、有声书…"
            else -> "搜索电影、剧集、音乐…"
        }

    suspend fun load() {
        store.loading()
        try {
            history = search.getHistory(scope)
            store.success(SearchData(scope, placeholder, history, emptyList()))
        } catch (_: Exception) {
            store.failure()
        }
    }

    /** 输入变化只刷建议（≤5 条），历史不动 */
    suspend fun onQueryChanged(keyword: String) {
        try {
            val suggestions = search.suggest(keyword, scope, SearchService.SUGGEST_LIMIT)
            store.success(SearchData(scope, placeholder, history, suggestions))
        } catch (_: Exception) {
            store.failure()
        }
    }

    suspend fun remember(keyword: String) {
        search.addHistory(keyword, scope)
        history = search.getHistory(scope)
    }

    suspend fun removeHistory(word: String) {
        search.removeHistory(word, scope)
        history = search.getHistory(scope)
        if (store.state is PageState.Content) {
            val data = (store.state as PageState.Content<SearchData>).data
            store.success(data.copy(history = history))
        }
    }

    suspend fun clearHistory() {
        search.clearHistory(scope)
        history = emptyList()
        if (store.state is PageState.Content) {
            val data = (store.state as PageState.Content<SearchData>).data
            store.success(data.copy(history = history))
        }
    }

    companion object {
        const val DEBOUNCE_MS = 300L
    }
}
