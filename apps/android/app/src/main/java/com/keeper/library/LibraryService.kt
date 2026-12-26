package com.keeper.library

import com.keeper.library.db.BrowseRow
import com.keeper.library.db.ChildRow
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.library.db.LibraryMetaEntity

/**
 * 媒体库唯一读入口：可播判定单点、六类入口、轮播与分页。
 * 页面只调本类，不碰 DAO 与内容表（plan Global Constraints）。
 */
class LibraryService(
    private val db: KeeperLibraryDatabase,
    private val files: (relativePath: String) -> Boolean = { false },
    private val clock: () -> Long = System::currentTimeMillis,
    private val playback: (suspend (Int) -> List<com.keeper.playback.PlaybackRecordEntity>)? = null,
) {
    private val dao get() = db.libraryDao()

    suspend fun isPlayable(ipId: String): Boolean = playableDecision(ipId) is PlayableDecision.Playable

    /** 可播三条：物料行存在 + 文件存在 + `sync_state` 字面量等于 `'synced'`，缺一不算 */
    suspend fun playableDecision(ipId: String): PlayableDecision {
        val rows = dao.playableRows(ipId)
        if (rows.isEmpty()) return PlayableDecision.NoMaterial
        val synced = rows.filter { it.syncState == SYNCED }
        if (synced.isEmpty()) return PlayableDecision.NotSynced
        return if (synced.any { files(it.path) }) PlayableDecision.Playable else PlayableDecision.FileMissing
    }

    suspend fun getQuickEntries(): List<IconButtonVM> = QUICK_ENTRIES.map { (scope, label) ->
        val filter = scopeFilter(scope)
        val count = dao.countBrowse(filter.kind, filter.type, filter.collection)
        IconButtonVM(
            scope = scope,
            label = label,
            count = count,
            enabled = count > 0,
            badgeText = if (count > 0) count.toString() else null,
        )
    }

    /** 轮播上限固定 3 张（Q-7 裁 A）；1 张不自动播，0 张整块不渲染 */
    suspend fun getCarousel(scope: String): CarouselVM {
        val candidates = when (normalizeScope(scope)) {
            "sound" -> query(ScopeFilter("album", null, null), "recent", CAROUSEL_LIMIT, 0)
            else -> query(ScopeFilter("movie", null, null), "recent", CAROUSEL_LIMIT, 0) +
                query(ScopeFilter("season", null, null), "recent", CAROUSEL_LIMIT, 0)
        }
        val items = candidates.take(CAROUSEL_LIMIT).map { it.toCard() }
        return CarouselVM(items, if (items.size > 1) AUTO_PLAY_MS else 0L)
    }

    suspend fun browse(scope: String?, tab: String?, sort: String, page: PageQuery): PageResult<CardVM> {
        // 有合法 tab 时按 tab 收窄范围（视频首页 电影/剧集/短视频、音频首页 音乐/专辑/有声书）
        val filter = if (tab != null && normalizeScope(tab) != "all") scopeFilter(tab) else scopeFilter(scope)
        val limit = if (page.limit <= 0) PageQuery.DEFAULT_PAGE_LIMIT else page.limit
        val offset = if (page.offset < 0) 0 else page.offset
        // 无季剧集的虚拟第 1 季已由 PC 落为真实 season 节点（Q-2），查询层不再合成
        val total = dao.countBrowse(filter.kind, filter.type, filter.collection)
        if (offset >= total) return PageResult(emptyList(), total, false)
        val real = query(filter, if (sort == "name") "name" else "recent", limit, offset)
        val items = real.map { it.toCard() }
        return PageResult(items, total, offset + items.size < total)
    }

    suspend fun getDetail(ipId: String): DetailPageData? {
        val node = dao.getIp(ipId) ?: return null
        val isEpisode = node.contentType == "episode"
        val tabs = if (isEpisode) {
            listOf(TabVM("episodes", "选集"), TabVM("info", "本集信息"))
        } else {
            emptyList()
        }
        val episodes = if (isEpisode) {
            val seasonId = dao.seasonOfEpisode(ipId)
            val rows = if (seasonId != null) {
                dao.childRows(seasonId, "season_episode")
            } else {
                dao.childRows(ipId, "season_episode")
            }
            rows.map { it.toCard() }
        } else {
            emptyList()
        }
        // 人物：先取当前节点；季自身没有则回退所属 TVSeries；两者都无则季页不打 credits 段（TC-050）
        var peopleOwner = ipId
        var directors = dao.directorNames(ipId)
        var castRows = dao.castRows(ipId)
        if (node.kind == "season" && directors.isEmpty() && castRows.isEmpty()) {
            val seriesId = dao.seriesOfSeason(ipId)
            if (seriesId != null) {
                peopleOwner = seriesId
                directors = dao.directorNames(seriesId)
                castRows = dao.castRows(seriesId)
            }
        }
        val cast = castRows.map { CastVM(it.characterName, it.actorName, it.role, it.ord) }
        val credits = dao.creditsRows(peopleOwner).map { it.toCard() }
        val sections = if (node.kind == "season" && directors.isEmpty() && cast.isEmpty() && credits.isEmpty()) {
            emptyList()
        } else {
            listOf(SectionVM("credits", "演职人员", credits))
        }
        val metaLine = listOfNotNull(node.year?.toString(), node.airDate?.takeIf { it.isNotBlank() }).joinToString(" · ")
        return DetailPageData(
            id = node.id,
            hero = CardVM(node.id, episodeDisplayTitle(node), node.poster, node.kind),
            tabs = tabs,
            activeTab = if (isEpisode) "episodes" else null,
            list = episodes,
            sections = sections,
            materials = playableMaterials(ipId),
            overview = node.overview?.takeIf { it.isNotBlank() },
            year = node.year,
            airDate = node.airDate?.takeIf { it.isNotBlank() },
            directors = directors,
            cast = cast,
            metaLine = metaLine,
        )
    }

    /** 单集标题兜底：zh_name 缺失时展示「第 N 集」（TC-052） */
    fun episodeDisplayTitle(node: com.keeper.library.db.IpNodeEntity): String =
        if (node.zhName.isBlank() && node.kind == "episode" && node.num != null) "第 ${node.num} 集" else node.zhName

    suspend fun getAlbumGroup(nodeId: String): AlbumPageData? {
        if (nodeId.isBlank()) return null
        val node = dao.getIp(nodeId) ?: return null
        val children = dao.childRows(nodeId, "season_episode").ifEmpty { dao.childRows(nodeId, "album_item") }
        val items = children.map { it.toCard() }
        return AlbumPageData(
            id = node.id,
            hero = CardVM(node.id, node.zhName, node.poster, node.kind),
            items = items,
            empty = items.isEmpty(),
            segments = segmentTabs(items.size),
        )
    }

    /** 分段栏：条数 ≥ 51 才出现，每段 50 条（50 条只有一段，不出分段栏） */
    fun segmentTabs(total: Int): List<TabVM> {
        if (total < SEGMENT_THRESHOLD) return emptyList()
        val tabs = mutableListOf<TabVM>()
        var start = 1
        while (start <= total) {
            val end = minOf(start + SEGMENT_SIZE - 1, total)
            tabs += TabVM("segment:$start", "$start-$end")
            start = end + 1
        }
        return tabs
    }

    /** Tab 角标：0 不显示、>99 显示 `99+`，切到即清零且只清被切的那一个 */
    suspend fun tabBadge(scope: String): String? {
        val filter = scopeFilter(scope)
        val since = dao.getMeta(seenKey(scope))?.toLongOrNull() ?: 0L
        val count = dao.countNewSince(filter.kind, filter.type, filter.collection, since)
        return badgeText(count)
    }

    suspend fun markTabSeen(scope: String) {
        dao.putMeta(LibraryMetaEntity(seenKey(scope), clock().toString()))
    }

    fun badgeText(count: Int): String? = when {
        count <= 0 -> null
        count > 99 -> "99+"
        else -> count.toString()
    }

    private fun seenKey(scope: String): String = "tabSeenAt:$scope"

    suspend fun getMaterials(ipId: String): List<MaterialVM> = playableMaterials(ipId)

    /** 播放记录页 / 首页卡片补标题：只回表一个节点 */
    suspend fun ipCard(ipId: String): CardVM? = dao.getIp(ipId)?.let {
        CardVM(id = it.id, title = episodeDisplayTitle(it), poster = it.poster, kind = it.kind)
    }

    /** 首页播放记录：每组最多 `perGroup` 张（默认 2） */
    suspend fun getHomePlayback(perGroup: Int = 2): List<PlaybackGroupVM> {
        val loader = playback ?: return emptyList()
        return rollup(loader(HOME_RECORD_LIMIT), perGroup)
    }

    /** 回卷：季 / 专辑按父组归并，取组内 `updatedAt` 最大的一条为 `lastIpId` */
    suspend fun rollup(records: List<com.keeper.playback.PlaybackRecordEntity>, perGroup: Int = 2): List<PlaybackGroupVM> {
        if (records.isEmpty()) return emptyList()
        val buckets = linkedMapOf<String, MutableList<com.keeper.playback.PlaybackRecordEntity>>()
        val kinds = mutableMapOf<String, String>()
        records.forEach { record ->
            val group = dao.groupOf(record.ipId)
            val key = group?.parentId ?: record.ipId
            kinds[key] = group?.kind ?: "single"
            buckets.getOrPut(key) { mutableListOf() } += record
        }
        return buckets.map { (key, list) ->
            val ordered = list.sortedByDescending { it.updatedAt }
            val items = ordered.take(perGroup).mapNotNull { record ->
                dao.getIp(record.ipId)?.let { CardVM(it.id, it.zhName, it.poster, it.kind) }
            }
            val label = if (kinds[key] == "album") {
                "已听 ${list.size} / ${dao.albumItemCount(key)} 首"
            } else {
                null
            }
            PlaybackGroupVM(key, kinds[key] ?: "single", ordered.first().ipId, items, label)
        }
    }

    private suspend fun playableMaterials(ipId: String): List<MaterialVM> =
        dao.syncedMaterials(ipId)
            .filter { files(it.path) }
            .map { MaterialVM(id = it.id, kind = it.kind, path = it.path, lang = it.lang, name = it.name) }

    private suspend fun query(filter: ScopeFilter, sort: String, limit: Int, offset: Int): List<BrowseRow> =
        dao.browseRows(filter.kind, filter.type, filter.collection, sort, limit, offset)

    private fun BrowseRow.toCard(): CardVM {
        val title = if (kind == "season" && num != null) "$title 第 $num 季" else title
        return CardVM(id = id, title = title, poster = poster, kind = kind)
    }

    private fun ChildRow.toCard(): CardVM {
        val title = if (kind == "episode" && num != null && num > 0) "第 $num 集" else title
        return CardVM(id = id, title = title, poster = poster, kind = kind)
    }

    private data class ScopeFilter(val kind: String?, val type: String?, val collection: String?)

    private fun scopeFilter(scope: String?): ScopeFilter = when (normalizeScope(scope)) {
        "tvseries" -> ScopeFilter("season", null, null)
        "album" -> ScopeFilter("album", null, "music")
        "audiobook" -> ScopeFilter("album", null, "audiobook")
        "movie", "shortVideo", "music" -> ScopeFilter(null, normalizeScope(scope), null)
        else -> ScopeFilter(null, null, null)
    }

    /** 非法 scope 与 null 一律归一为 `all`，不报错 */
    private fun normalizeScope(scope: String?): String = when (scope) {
        "all", "video", "sound", "movie", "tvseries", "shortVideo", "music", "album", "audiobook" -> scope
        else -> "all"
    }

    companion object {
        const val CAROUSEL_LIMIT = 3
        const val AUTO_PLAY_MS = 5_000L
        const val HOME_RECORD_LIMIT = 200
        const val SEGMENT_SIZE = 50
        const val SEGMENT_THRESHOLD = 51
        private const val SYNCED = "synced"

        private val QUICK_ENTRIES = listOf(
            "movie" to "电影",
            "tvseries" to "电视剧",
            "shortVideo" to "短视频",
            "music" to "音乐",
            "album" to "专辑",
            "audiobook" to "有声书",
        )
    }
}
