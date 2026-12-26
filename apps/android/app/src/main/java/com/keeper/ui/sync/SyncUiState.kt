package com.keeper.ui.sync

import com.keeper.sync.ExcludedItem
import com.keeper.sync.PendingItem
import com.keeper.sync.SyncSummary

/** 同步中心的可渲染状态：页面只读它，不碰六表、不自己插值 */
data class SyncUiState(
    val connected: Boolean = false,
    val connecting: Boolean = false,
    val loggedIn: Boolean = true,
    val phase: String = "未开始",
    val state: String = "idle",
    val totalBytes: Long = 0,
    val doneBytes: Long = 0,
    val added: Int = 0,
    val updated: Int = 0,
    val okCount: Int = 0,
    val skipCount: Int = 0,
    val failCount: Int = 0,
    val failures: List<String> = emptyList(),
    val nonSynced: List<String> = emptyList(),
    val excluded: List<ExcludedItem> = emptyList(),
    val pending: List<PendingItem> = emptyList(),
    val summary: SyncSummary? = null,
    val error: String? = null,
    val pauseReason: String? = null,
    val currentFile: String? = null,
    val totalFiles: Int = 0,
    val doneFiles: Int = 0,
    val speedBps: Long = 0,
    val remainingMs: Long = -1,
    val lastSyncedAt: Long? = null,
    /** 空闲预览：有差异时「有 N 项待同步」 */
    val previewCount: Int = 0,
    val previewAdded: Int = 0,
    val previewUpdated: Int = 0,
    val previewBytes: Long = 0,
    val conflictCount: Int = 0,
    val keptLocalCount: Int = 0,
    val serverUrl: String = "",
)

fun formatBytes(bytes: Long): String {
    if (bytes <= 0) return "0 B"
    val units = listOf("B", "KB", "MB", "GB", "TB")
    var value = bytes.toDouble()
    var index = 0
    while (value >= 1024 && index < units.lastIndex) {
        value /= 1024
        index += 1
    }
    return if (index == 0) "${value.toLong()} ${units[index]}" else String.format("%.1f %s", value, units[index])
}

fun formatSpeed(bytesPerSecond: Long): String {
    if (bytesPerSecond <= 0) return ""
    return "${formatBytes(bytesPerSecond)}/s"
}

fun formatRemaining(ms: Long): String {
    if (ms < 0) return ""
    val totalSeconds = (ms + 999) / 1000
    val m = totalSeconds / 60
    val s = totalSeconds % 60
    return when {
        m >= 60 -> "${m / 60} 小时 ${m % 60} 分"
        m > 0 -> "剩余约 $m 分 $s 秒"
        else -> "剩余约 $s 秒"
    }
}

fun formatDateTime(ms: Long): String {
    if (ms <= 0) return ""
    val fmt = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", java.util.Locale.getDefault())
    return fmt.format(java.util.Date(ms))
}

fun formatShortDateTime(ms: Long): String {
    if (ms <= 0) return ""
    val fmt = java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.getDefault())
    return fmt.format(java.util.Date(ms))
}

/** 失败行形如「path：reason」或整体一句；拆成文件名与原因供列表展示 */
fun splitFailure(line: String): Pair<String, String> {
    val idx = line.indexOf("：")
    if (idx <= 0) return line to ""
    val name = line.substring(0, idx).substringAfterLast('/')
    return name to line.substring(idx + 1)
}

/** 进度按字节算：大文件不会卡在 99%；没有总量时给 0，不编造 */
fun progressPercent(doneBytes: Long, totalBytes: Long): Int {
    if (totalBytes <= 0) return 0
    val pct = (doneBytes.toDouble() / totalBytes * 100).toInt()
    return pct.coerceIn(0, 100)
}

fun countsLine(state: SyncUiState): String = "成功 ${state.okCount} · 跳过 ${state.skipCount} · 失败 ${state.failCount}"

/** 摘要四项分开写：accepted 只含新增+更新，不得把 conflict 或失败混进去 */
fun summaryLines(summary: SyncSummary): List<String> = listOf(
    "已接受 ${summary.accepted}（新增 ${summary.added} · 更新 ${summary.updated}）",
    "跳过 ${summary.skipped}",
    "冲突 ${summary.conflict}",
    "保留本地 ${summary.keptLocal}",
    "失败 ${summary.failed.size}",
)

/** 待确认不进失败列表，也不参与计数 */
fun failuresView(state: SyncUiState): List<String> = state.failures

fun pendingView(state: SyncUiState): List<String> = state.pending.map { "${it.path}（${it.kind}）" }

/**
 * 自动了结两条：PC 已解除拒收、或 manifest 里又出现了同一路径。
 * 返回可以静默清掉 `pcMissing` 的路径。
 */
fun autoResolvedPaths(pending: List<PendingItem>, manifestPaths: Set<String>, rejectedPaths: Set<String>): List<String> =
    pending
        .filter { item ->
            (item.kind.name == "UPLOAD_REJECTED" && !rejectedPaths.contains(item.path)) ||
                (item.kind.name == "PC_DELETED" && manifestPaths.contains(item.path))
        }
        .map { it.path }
