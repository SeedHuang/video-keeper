package com.keeper.library

/** 分页入参：`offset` 从 0 起，`limit` 缺省 20（`types/ui.md:22`） */
data class PageQuery(val offset: Int = 0, val limit: Int = DEFAULT_PAGE_LIMIT) {
    companion object {
        const val DEFAULT_PAGE_LIMIT = 20
    }
}

data class PageResult<T>(val items: List<T>, val total: Int, val hasMore: Boolean)

/** 列表 / 轮播用的最小卡片视图：标题与封面来自 `ip_node`，不拼副行 */
data class CardVM(
    val id: String,
    val title: String,
    val poster: String?,
    val kind: String,
    val highlights: List<HighlightRange> = emptyList(),
)

/** 高亮区间按 UTF-16 下标，只标标题字段 */
data class HighlightRange(val start: Int, val end: Int)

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

data class TabVM(val key: String, val label: String)

data class SectionVM(val kind: String, val title: String, val rows: List<CardVM>)

data class MaterialVM(val id: String, val kind: String, val path: String, val lang: String?, val name: String)

/** 出演关系行：角色 - 演员成对，缺失一侧才单边显示（TC-048） */
data class CastVM(
    val character: String?,
    val actor: String?,
    val role: String?,
    val ord: Int?,
) {
    fun line(): String = when {
        !character.isNullOrBlank() && !actor.isNullOrBlank() -> "$character - $actor"
        !actor.isNullOrBlank() -> actor.orEmpty()
        !character.isNullOrBlank() -> character.orEmpty()
        else -> ""
    }
}

/** 详情页：剧集两条 Tab（选集默认 / 本集信息），电影与短视频 tabs 为空 */
data class DetailPageData(
    val id: String,
    val hero: CardVM,
    val tabs: List<TabVM>,
    val activeTab: String?,
    val list: List<CardVM>,
    val sections: List<SectionVM>,
    val materials: List<MaterialVM>,
    /** 简介（ip_node.overview），缺省 null 不渲染（TC-048 / TC-051） */
    val overview: String? = null,
    /** 年份（ip_node.year），缺省 null 不渲染 */
    val year: Int? = null,
    /** 播出日期 YYYY-MM-DD，缺省 null 不渲染（TC-052） */
    val airDate: String? = null,
    /** 导演（ip_edge.ip_director 回表 person） */
    val directors: List<String> = emptyList(),
    /** 出演 / 角色（cast_pair 回表） */
    val cast: List<CastVM> = emptyList(),
    /** 副行：年份 · 播出日期，缺值跳过，不出现 null 或前导分隔符（TC-051） */
    val metaLine: String = "",
)

/** 聚合页：`empty = true` 表示无子项整页提示；无效 id 一律返回 null，不返回半成品 */
data class AlbumPageData(
    val id: String,
    val hero: CardVM,
    val items: List<CardVM>,
    val empty: Boolean,
    /** 条数 ≥ 51 才出现的分段栏（`1-50` / `51-51`），否则为空 */
    val segments: List<TabVM> = emptyList(),
)

/** 首页播放记录组：季 / 专辑回卷成一组，`lastIpId` 取组内最近一条 */
data class PlaybackGroupVM(
    val id: String,
    val kind: String,
    val lastIpId: String,
    val items: List<CardVM>,
    val rollupLabel: String?,
)
