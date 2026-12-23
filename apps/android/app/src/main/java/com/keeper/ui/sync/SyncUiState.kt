package com.keeper.ui.sync

import com.keeper.sync.PendingItem
import com.keeper.sync.SyncSummary

/** 同步中心的可渲染状态：页面只读它，不碰六表、不自己插值 */
data class SyncUiState(
    val connected: Boolean = false,
    val phase: String = "未开始",
    val state: String = "idle",
    val totalBytes: Long = 0,
    val doneBytes: Long = 0,
    val okCount: Int = 0,
    val skipCount: Int = 0,
    val failCount: Int = 0,
    val failures: List<String> = emptyList(),
    val nonSynced: List<String> = emptyList(),
    val pending: List<PendingItem> = emptyList(),
    val summary: SyncSummary? = null,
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
