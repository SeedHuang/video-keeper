package com.keeper.library

/** 分页入参：`offset` 从 0 起，`limit` 缺省 20（`types/ui.md:22`） */
data class PageQuery(val offset: Int = 0, val limit: Int = DEFAULT_PAGE_LIMIT) {
    companion object {
        const val DEFAULT_PAGE_LIMIT = 20
    }
}

data class PageResult<T>(val items: List<T>, val total: Int, val hasMore: Boolean)

/** 列表 / 轮播用的最小卡片视图：标题与封面来自 `ip_node`，不拼副行 */
data class CardVM(val id: String, val title: String, val poster: String?, val kind: String)

/** 首页六类快捷入口：`count = 0` 时置灰且不给角标 */
data class IconButtonVM(
    val scope: String,
    val label: String,
    val count: Int,
    val enabled: Boolean,
    val badgeText: String?,
)

data class CarouselVM(val items: List<CardVM>, val autoPlayMs: Long)

/** 可播判定四值：三条口径缺一即不是 Playable（`servcies/android/library/index.md:47`） */
sealed interface PlayableDecision {
    data object Playable : PlayableDecision
    data object NotSynced : PlayableDecision
    data object FileMissing : PlayableDecision
    data object NoMaterial : PlayableDecision
}
