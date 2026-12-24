package com.keeper.ui.pages

/**
 * 页面三态 + 错误态：加载给骨架（不用整页 spinner）、空态给明确文案、
 * 失败内嵌一句说明 + 「重试」，**保留上一次已加载的内容**（不走 toast、不清屏）。
 */
sealed interface PageState<out T> {
    data object Loading : PageState<Nothing>
    data class Empty(val message: String) : PageState<Nothing>
    data class Content<T>(val data: T) : PageState<T>
    data class Error(val message: String, val retryable: Boolean = true) : PageState<Nothing>
}

/** 页面状态机：失败时 `lastData` 不清，重试成功后回到 `Content` */
class PageStore<T> {

    var state: PageState<T> = PageState.Loading
        private set

    var lastData: T? = null
        private set

    fun loading() {
        state = PageState.Loading
    }

    fun success(data: T) {
        lastData = data
        state = PageState.Content(data)
    }

    fun empty(message: String) {
        state = PageState.Empty(message)
    }

    fun failure(message: String = PageTexts.ERROR_HINT) {
        state = PageState.Error(message)
    }
}

/** 九页的固定文案：空态与失败面都必须有字，不出现空白页 */
object PageTexts {
    const val HOME_EMPTY = "还没有内容 · 去 PC 端同步"
    const val VIDEO_HOME_EMPTY = "还没有视频内容 · 去 PC 端同步"
    const val SOUND_HOME_EMPTY = "还没有音频内容 · 去 PC 端同步"
    const val RECORDS_EMPTY = "还没有播放记录"
    const val RECORDS_END = "没有更多"
    const val ALBUM_MISSING = "找不到这个专辑"
    const val ALBUM_EMPTY = "这个专辑下还没有可播放的内容"
    const val ERROR_HINT = "加载失败，请重试"
    const val RETRY = "重试"

    fun searchResultEmpty(keyword: String): String = "没有找到「$keyword」"

    fun scopeLabel(scope: String): String = when (scope) {
        "video" -> "范围：视频"
        "sound" -> "范围：音频"
        else -> "范围：全部"
    }

    val SEARCH_RESULT_TIPS = listOf("换个更短的关键词", "检查有没有错别字", "去 PC 端同步新内容")
}
