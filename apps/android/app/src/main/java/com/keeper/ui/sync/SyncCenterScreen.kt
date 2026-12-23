package com.keeper.ui.sync

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/**
 * 同步中心：单一状态源是 `SyncUiState`；本页不写 `sync_task` 等六表，也不做进度插值。
 */
@Composable
fun SyncCenterScreen(
    state: SyncUiState,
    onStart: () -> Unit,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onResolvePending: (path: String) -> Unit,
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Text(
                text = if (state.connected) "已连接电脑 · ${state.phase}" else "未连接",
                style = MaterialTheme.typography.titleMedium,
            )
        }

        item {
            when (state.state) {
                "running", "connecting" -> Button(onClick = onPause) { Text("暂停") }
                "paused" -> Button(onClick = onResume) { Text("继续") }
                "failed" -> Button(onClick = onStart) { Text("重试") }
                else -> Button(onClick = onStart) { Text("开始同步") }
            }
        }

        if (state.state == "running" || state.state == "paused") {
            item {
                Column {
                    LinearProgressIndicator(
                        progress = { progressPercent(state.doneBytes, state.totalBytes) / 100f },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        text = "${formatBytes(state.doneBytes)} / ${formatBytes(state.totalBytes)} · " +
                            "${progressPercent(state.doneBytes, state.totalBytes)}%",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Text(text = countsLine(state), style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        if (state.failures.isNotEmpty()) {
            item { Text("失败", style = MaterialTheme.typography.titleSmall) }
            items(failuresView(state)) { line -> Text(line, style = MaterialTheme.typography.bodySmall) }
        }

        if (state.pending.isNotEmpty()) {
            item { Text("待确认", style = MaterialTheme.typography.titleSmall) }
            items(state.pending) { item ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text(item.path, style = MaterialTheme.typography.bodyMedium)
                        Text(
                            text = if (item.kind.name == "PC_DELETED") "电脑上已删除" else "电脑拒收了这个文件",
                            style = MaterialTheme.typography.bodySmall,
                        )
                        Button(onClick = { onResolvePending(item.path) }) { Text("处理") }
                    }
                }
            }
        }

        if (state.nonSynced.isNotEmpty()) {
            item { Text("未同步", style = MaterialTheme.typography.titleSmall) }
            items(state.nonSynced) { line -> Text(line, style = MaterialTheme.typography.bodySmall) }
        }

        state.summary?.let { summary ->
            item {
                Column {
                    Text("完成", style = MaterialTheme.typography.titleSmall)
                    summaryLines(summary).forEach { line ->
                        Text(line, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}
