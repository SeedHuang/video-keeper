package com.keeper.ui.sync

import com.keeper.library.db.StorageFileRow

/** 存储管理快照：物料列表只含已同步物料；容量来自设备 StatFs */
data class StorageData(
    val files: List<StorageFileRow> = emptyList(),
    val totalCapacityBytes: Long = 0,
    val availableBytes: Long = 0,
    val materialBytes: Long = 0,
    val videoBytes: Long = 0,
    val audioBytes: Long = 0,
    val subtitleBytes: Long = 0,
) {
    val usedDeviceBytes: Long get() = (totalCapacityBytes - availableBytes).coerceAtLeast(0)
    val hasData: Boolean get() = files.isNotEmpty()
}

enum class StorageCategory(val key: String, val label: String) {
    ALL("all", "全部"),
    VIDEO("video", "视频"),
    AUDIO("audio", "音频"),
    SUBTITLE("subtitle", "字幕"),
}

/** 一个聚合行 = 一个可播 IP（按 IPInfo 绑定关系聚合，不按扩展名猜） */
data class StorageIpGroup(
    val ipId: String,
    val ipTitle: String,
    val ipKind: String,
    val contentType: String?,
    val foreignName: String?,
    val files: List<StorageFileRow>,
) {
    val sizeBytes: Long get() = files.sumOf { it.sizeBytes }
}

/** 物料归类：字幕看 kind/扩展名；音频看 kind/role；其余归视频 */
fun classifyMaterial(row: StorageFileRow): StorageCategory {
    val k = row.kind.lowercase()
    val f = row.format.lowercase()
    val r = row.role.lowercase()
    return when {
        k.contains("sub") || f in SUBTITLE_FORMATS -> StorageCategory.SUBTITLE
        k.contains("audio") || k.contains("track") || k.contains("sound") ||
            k.contains("music") || k.contains("audiobook") ||
            r.contains("audio") || r.contains("track") || r.contains("sound") -> StorageCategory.AUDIO
        else -> StorageCategory.VIDEO
    }
}

private val SUBTITLE_FORMATS = setOf("srt", "ass", "ssa", "vtt", "lrc", "sub", "idx", "sup")

/** 分类标签（副行用：视频 / 音轨 / 字幕） */
fun materialKindLabel(row: StorageFileRow): String {
    val k = row.kind.lowercase()
    val r = row.role.lowercase()
    return when {
        classifyMaterial(row) == StorageCategory.SUBTITLE -> "字幕"
        k.contains("track") || r.contains("track") || r.contains("audio") -> "音轨"
        classifyMaterial(row) == StorageCategory.AUDIO -> "音频"
        else -> "视频"
    }
}

/** IP 类型中文名 */
fun ipKindLabel(ipKind: String, contentType: String?): String = when (contentType) {
    "movie" -> "电影"
    "episode" -> "剧集"
    "shortVideo" -> "短视频"
    "music" -> "音乐"
    "audiobook" -> "有声书"
    else -> when (ipKind) {
        "movie" -> "电影"
        "episode" -> "剧集"
        "tvseries" -> "剧集"
        "shortVideo" -> "短视频"
        "album" -> "专辑"
        else -> "作品"
    }
}

fun formatDuration(ms: Long?): String {
    if (ms == null || ms <= 0) return ""
    val totalSeconds = ms / 1000
    val h = totalSeconds / 3600
    val m = (totalSeconds % 3600) / 60
    val s = totalSeconds % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

/** 文件名取末段 */
fun fileName(path: String): String = path.substringAfterLast('/')

/** 搜索词按空格拆成 AND 条件（大小写不敏感） */
fun searchTokens(keyword: String): List<String> =
    keyword.trim().lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
