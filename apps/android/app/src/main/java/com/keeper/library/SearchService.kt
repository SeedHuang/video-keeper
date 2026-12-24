package com.keeper.library

import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.library.db.SearchHistoryEntity
import com.keeper.library.db.SearchRow

/**
 * 搜索唯一入口：标题 LIKE + FTS（拼音 / 首字母 / 外文名）+ 人物标签回表，四档相关性排序。
 * 中文 token 不入 FTS4 索引（实测），中文一律走主表 LIKE。
 */
class SearchService(
    private val db: KeeperLibraryDatabase,
    private val clock: () -> Long = System::currentTimeMillis,
    private val romanizer: (String) -> String = { "" },
    /** 搜索与可播同一口径：注入 `LibraryService::isPlayable`，未同步 / 文件缺失的条目不出结果 */
    private val playable: suspend (String) -> Boolean = { true },
) {
    private val dao get() = db.libraryDao()

    suspend fun search(query: String, scope: String?, sort: String, page: PageQuery): PageResult<CardVM> {
        val word = query.trim()
        if (word.isEmpty() || isDirty(word)) return PageResult(emptyList(), 0, false)
        val ranked = rank(word, scope)
        val limit = if (page.limit <= 0) PageQuery.DEFAULT_PAGE_LIMIT else page.limit
        val offset = if (page.offset < 0) 0 else page.offset
        if (offset >= ranked.size) return PageResult(emptyList(), ranked.size, false)
        val items = ranked.drop(offset).take(limit).map { it.toCard(word) }
        return PageResult(items, ranked.size, offset + items.size < ranked.size)
    }

    /** 建议最多 5 条，只取标题 / 拼音命中（前两档） */
    suspend fun suggest(keyword: String, scope: String?, limit: Int = 5): List<CardVM> {
        val word = keyword.trim()
        if (word.isEmpty() || isDirty(word)) return emptyList()
        return rank(word, scope)
            .filter { it.rank <= 2 }
            .take(SUGGEST_LIMIT)
            .map { it.toCard(word).copy(highlights = emptyList()) }
    }

    suspend fun getHistory(scope: String): List<String> = dao.history(normalizeHistoryScope(scope))

    suspend fun addHistory(word: String, scope: String) {
        val trimmed = word.trim()
        if (trimmed.isEmpty()) return
        val normalized = normalizeHistoryScope(scope)
        dao.putHistory(SearchHistoryEntity(trimmed, normalized, clock()))
        dao.trimHistory(normalized)
    }

    suspend fun removeHistory(word: String, scope: String) = dao.removeHistory(word, normalizeHistoryScope(scope))

    suspend fun clearHistory(scope: String) = dao.clearHistory(normalizeHistoryScope(scope))

    private suspend fun rank(word: String, scope: String?): List<Ranked> {
        val (scopeClass, scopeType) = scopeFilter(scope)
        val merged = linkedMapOf<String, Ranked>()

        dao.likeCandidates(scopeClass, scopeType, word).forEach { row ->
            val rank = if (row.title.startsWith(word)) RANK_PREFIX else RANK_CONTAINS
            merged[row.id] = Ranked(row, rank)
        }
        ftsIds(word).let { ids ->
            if (ids.isNotEmpty()) {
                dao.idCandidates(scopeClass, scopeType, ids).forEach { row ->
                    if (merged[row.id] == null) merged[row.id] = Ranked(row, RANK_PINYIN)
                }
            }
        }
        dao.otherFieldCandidates(scopeClass, scopeType, word).forEach { row ->
            if (merged[row.id] == null) merged[row.id] = Ranked(row, RANK_OTHER)
        }

        return merged.values.sortedWith(compareBy({ it.rank }, { -it.row.createdAt }))
            .filter { playable(it.row.id) }
    }

    private suspend fun ftsIds(word: String): List<String> {
        val queries = linkedSetOf<String>()
        if (word.all { it.code < 128 && it.isLetterOrDigit() }) queries += word
        romanizer(word).takeIf { it.isNotBlank() }?.let { queries += it }
        val ids = mutableListOf<String>()
        queries.forEach { query ->
            val match = buildMatch(query) ?: return@forEach
            try {
                ids += db.searchDao().matchIpIds(match)
            } catch (e: Exception) {
                // 非法 MATCH 语法一律吞成空结果，不抛给页面
            }
        }
        return ids.distinct()
    }

    private fun buildMatch(query: String): String? {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.any { it == '"' || it == '*' }) return null
        val upper = trimmed.uppercase()
        if (upper == "AND" || upper == "OR" || upper == "NOT" || upper.endsWith(" NOT")) return null
        return "\"" + trimmed + "\"*"
    }

    private fun isDirty(word: String): Boolean {
        if (word == "\"" || word == "*") return true
        if (word.uppercase() in setOf("AND", "OR", "NOT")) return true
        return word.endsWith(" NOT")
    }

    private fun scopeFilter(scope: String?): Pair<String?, String?> = when (scope) {
        "video", "sound" -> scope to null
        "movie", "tvseries", "shortVideo", "music", "album", "audiobook" -> null to scope
        else -> null to null
    }

    private fun normalizeHistoryScope(scope: String): String =
        if (scope.isBlank()) "all" else scope

    private fun Ranked.toCard(word: String): CardVM {
        val highlights = when (rank) {
            RANK_PREFIX, RANK_CONTAINS -> {
                val index = row.title.indexOf(word)
                if (index >= 0) listOf(HighlightRange(index, index + word.length)) else emptyList()
            }
            RANK_PINYIN -> listOf(HighlightRange(0, row.title.length))
            else -> emptyList()
        }
        return CardVM(row.id, row.title, row.poster, row.kind, highlights)
    }

    private data class Ranked(val row: SearchRow, val rank: Int)

    companion object {
        const val SUGGEST_LIMIT = 5
        const val HISTORY_LIMIT = 10
        private const val RANK_PREFIX = 0
        private const val RANK_CONTAINS = 1
        private const val RANK_PINYIN = 2
        private const val RANK_OTHER = 3
    }
}
