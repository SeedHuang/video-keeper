package com.keeper.ui.sync

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import com.keeper.sync.PendingItem
import com.keeper.sync.PendingKind
import com.keeper.sync.SyncSummary

/**
 * 同步中心宿主：本轮只把 `SyncUiState` 渲染出来，状态由同步服务推送。
 * 页面不写六表——只有 `SyncEngine` 能写。
 */
class SyncCenterActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                SyncCenterScreen(
                    state = sampleState,
                    onStart = { },
                    onPause = { },
                    onResume = { },
                    onResolvePending = { _ -> },
                )
            }
        }
    }

    private companion object {
        // 未接内核时的占位态：明确写「未连接」，不假装在同步
        val sampleState = SyncUiState(
            connected = false,
            phase = "未开始",
            state = "idle",
            pending = listOf(PendingItem("media/video/示例.mp4", PendingKind.PC_DELETED)),
            summary = SyncSummary(added = 0, updated = 0, skipped = 0, conflict = 0, keptLocal = 0, failed = emptyList()),
        )
    }
}
