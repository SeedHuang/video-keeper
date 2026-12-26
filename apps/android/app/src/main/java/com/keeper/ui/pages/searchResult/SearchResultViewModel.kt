package com.keeper.ui.pages.searchResult

import com.keeper.library.CardVM
import com.keeper.library.PageQuery
import com.keeper.library.SearchService
import com.keeper.ui.pages.PageState
import com.keeper.ui.pages.PageStore
import com.keeper.ui.pages.PageTexts

data class ResultChip(val kind: String, val count: Int)

/** 结果页：0 结果给完整文案；查询失败内嵌重试，保留上一次结果 */
data class SearchResultData(
    val keyword: String,
    val scopeLabel: String,
    val items: List<CardVM>,
    val total: Int,
    val hasMore: Boolean,
    val tips: List<String>,
) {
    /** 计数行 0 时不显示 */
    val showCount: Boolean get() = total > 0

    /** chip 只列有结果的类型 */
    val chips: List<ResultChip>
        get() = items.groupBy { it.kind }.map { (kind, list) -> ResultChip(kind, list.size) }
}

class SearchResultViewModel(
    private val search: SearchService,
    private val scope: String = "all",
) {
    val store = PageStore<SearchResultData>()
    val state: PageState<SearchResultData> get() = store.state

    var keyword: String = ""
        private set

    suspend fun search(keyword: String, page: PageQuery = PageQuery()) {
        this.keyword = keyword
        store.loading()
        try {
            val result = search.search(keyword, scope, "relevance", page)
            if (result.items.isEmpty()) {
                store.empty(PageTexts.searchResultEmpty(keyword))
            } else {
                store.success(
                    SearchResultData(
                        keyword = keyword,
                        scopeLabel = PageTexts.scopeLabel(scope),
                        items = result.items,
                        total = result.total,
                        hasMore = result.hasMore,
                        tips = PageTexts.SEARCH_RESULT_TIPS,
                    ),
                )
            }
        } catch (_: Exception) {
            store.failure()
        }
    }

    /** 结果页内再次搜索时写入历史（与搜索页同口径） */
    suspend fun remember(word: String) {
        search.addHistory(word, scope)
    }

    /** 重试：沿用同一个关键词与 scope */
    suspend fun retry(page: PageQuery = PageQuery()) = search(keyword, page)
}
