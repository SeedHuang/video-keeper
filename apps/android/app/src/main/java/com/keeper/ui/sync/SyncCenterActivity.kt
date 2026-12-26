package com.keeper.ui.sync

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.keeper.auth.LoginActivity
import com.keeper.library.db.StorageFileRow
import com.keeper.sync.ExcludedItem
import com.keeper.sync.PendingChoice
import com.keeper.sync.PendingItem
import com.keeper.sync.PendingKind
import com.keeper.ui.components.KeeperBanner
import com.keeper.ui.components.KeeperBottomNav
import com.keeper.ui.components.KeeperButton
import com.keeper.ui.components.KeeperButtonStyle
import com.keeper.ui.components.KeeperCard
import com.keeper.ui.components.KeeperChip
import com.keeper.ui.components.KeeperDialog
import com.keeper.ui.components.KeeperProgressBar
import com.keeper.ui.components.KeeperSection
import com.keeper.ui.components.KeeperToastHost
import com.keeper.ui.components.KeeperToastKind
import com.keeper.ui.components.KeeperTopBar
import com.keeper.ui.components.rememberToastHost
import com.keeper.ui.pages.NavTab
import com.keeper.ui.pages.PageHostActivity
import com.keeper.ui.pages.PageRoute
import com.keeper.ui.pages.PageScaffold
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperIcons
import com.keeper.ui.theme.KeeperShape
import com.keeper.ui.theme.KeeperSpace
import com.keeper.ui.theme.KeeperTheme
import com.keeper.ui.theme.KeeperType

/** 同步中心（docs/prds/20261220220000_Begin/ui/android/pages/syncCenter）：一级页，有底部导航。 */
class SyncCenterActivity : AppCompatActivity() {
    private var controller: SyncCenterController? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val ctrl = SyncCenterController(applicationContext)
        controller = ctrl
        setContent {
            KeeperTheme { SyncCenterRoot(ctrl) }
        }
    }

    override fun onResume() {
        super.onResume()
        controller?.connect()
    }

    override fun onDestroy() {
        controller?.close()
        super.onDestroy()
    }
}

private enum class SyncView { MAIN, STORAGE }

@Composable
private fun SyncCenterRoot(controller: SyncCenterController) {
    val state by controller.state.collectAsState()
    val storage by controller.storage.collectAsState()
    val notice by controller.notice.collectAsState()
    val context = LocalContext.current
    val toastHost = rememberToastHost()
    var view by remember { mutableStateOf(SyncView.MAIN) }
    val syncRunning = state.state == "running" || state.state == "connecting"

    BackHandler {
        if (view == SyncView.STORAGE) {
            view = SyncView.MAIN
        } else {
            context.startActivity(
                Intent(context, PageHostActivity::class.java).putExtra(PageHostActivity.EXTRA_ROUTE, PageRoute.HOME.name),
            )
            (context as? Activity)?.finish()
        }
    }

    LaunchedEffect(notice) {
        val text = notice ?: return@LaunchedEffect
        val kind = when {
            text.contains("失败") || text.contains("尚未登录") -> KeeperToastKind.ERROR
            text.startsWith("已删除") || text.startsWith("已保留") || text.startsWith("已恢复") ||
                text.startsWith("已重新上传") || text.startsWith("已清除") -> KeeperToastKind.SUCCESS
            text.contains("已删除") -> KeeperToastKind.WARNING
            else -> KeeperToastKind.INFO
        }
        toastHost.show(text, kind)
        controller.clearNotice()
    }

    fun navigateTab(tab: NavTab) {
        when (tab) {
            NavTab.SYNC -> if (view == SyncView.STORAGE) view = SyncView.MAIN
            NavTab.SETTINGS -> context.startActivity(
                Intent(context, LoginActivity::class.java).putExtra(LoginActivity.EXTRA_FROM, LoginActivity.FROM_SETTINGS),
            )
            else -> {
                val route = PageScaffold.routeOf(tab) ?: PageRoute.HOME
                context.startActivity(
                    Intent(context, PageHostActivity::class.java).putExtra(PageHostActivity.EXTRA_ROUTE, route.name),
                )
                (context as? Activity)?.finish()
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        when (view) {
            SyncView.MAIN -> SyncMainContent(
                state = state,
                storage = storage,
                syncRunning = syncRunning,
                controller = controller,
                onNavigateTab = { tab -> navigateTab(tab) },
                onOpenStorage = { view = SyncView.STORAGE },
            )
            SyncView.STORAGE -> StorageContent(
                state = state,
                storage = storage,
                syncRunning = syncRunning,
                controller = controller,
                onBack = { view = SyncView.MAIN },
                onNavigateTab = { tab -> navigateTab(tab) },
            )
        }
        KeeperToastHost(
            state = toastHost,
            modifier = Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 6.dp),
        )
    }
}

// ---------------------------------------------------------------- 同步中心主视图

@Composable
private fun SyncMainContent(
    state: SyncUiState,
    storage: StorageData,
    syncRunning: Boolean,
    controller: SyncCenterController,
    onNavigateTab: (NavTab) -> Unit,
    onOpenStorage: () -> Unit,
) {
    val context = LocalContext.current
    var showSignInAlert by remember { mutableStateOf(false) }
    var showNotConnectedAlert by remember { mutableStateOf(false) }
    var showCancelConfirm by remember { mutableStateOf(false) }
    var showClearFailuresConfirm by remember { mutableStateOf(false) }
    var pendingDelete by remember { mutableStateOf<List<PendingItem>>(emptyList()) }
    var restoreTargets by remember { mutableStateOf<List<ExcludedItem>>(emptyList()) }
    var selectedPending by remember { mutableStateOf(setOf<String>()) }

    LaunchedEffect(state.loggedIn, state.connecting) {
        if (!state.loggedIn && !state.connecting) showSignInAlert = true
    }
    LaunchedEffect(state.pending) {
        val alive = state.pending.map { it.path }.toSet()
        selectedPending = selectedPending.intersect(alive)
    }

    fun runSyncOrExplain() {
        if (!state.connected && !state.connecting) {
            showNotConnectedAlert = true
        } else if (!state.loggedIn) {
            showSignInAlert = true
        } else {
            controller.startSync()
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize()) {
            KeeperTopBar(title = "同步中心")
            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
                verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
            ) {
                ConnectionCard(
                    state = state,
                    onConnect = {
                        if (state.loggedIn) controller.connect() else showSignInAlert = true
                    },
                )

                val running = state.state == "running" || state.state == "connecting"
                val paused = state.state == "paused"
                val hasCounts = state.added > 0 || state.updated > 0 || state.skipCount > 0 || state.failCount > 0

                when {
                    running || paused -> ProgressCard(
                        state = state,
                        paused = paused,
                        onPause = { controller.pause() },
                        onContinue = { controller.continueSync() },
                        onCancel = { showCancelConfirm = true },
                    )
                    state.state == "failed" || (state.state == "done" && state.failures.isNotEmpty()) -> {
                        FailedCard(
                            state = state,
                            onRetryAll = { controller.retryFailed() },
                            onClearRecords = { showClearFailuresConfirm = true },
                        )
                    }
                    state.state == "done" -> DoneCard(state = state, onSyncAgain = { runSyncOrExplain() })
                    state.state == "canceled" -> CanceledCard(
                        state = state,
                        onRestart = { runSyncOrExplain() },
                    )
                    else -> {
                        // idle
                        when {
                            state.connected && state.previewCount > 0 -> IdlePendingCard(
                                state = state,
                                onStart = { controller.startSync() },
                            )
                            !state.connected && !state.connecting -> DisconnectedCard(
                                error = state.error,
                                onConnect = {
                                    if (state.loggedIn) controller.connect() else showSignInAlert = true
                                },
                            )
                            else -> UpToDateCard(state = state)
                        }
                    }
                }

                if (state.state != "idle" && hasCounts) {
                    CountsRow(state)
                }
                if (state.error != null && state.state != "failed" && state.connected) {
                    KeeperBanner(state.error!!, KeeperColors.Red)
                }
                if (state.failures.isNotEmpty()) {
                    FailuresSection(
                        failures = state.failures,
                        onRetryOne = { controller.retryFailed() },
                        onRetryAll = { controller.retryFailed() },
                        onClear = { showClearFailuresConfirm = true },
                    )
                }
                if (state.pending.isNotEmpty()) {
                    PendingSection(
                        pending = state.pending,
                        selected = selectedPending,
                        onToggleSelect = { path ->
                            selectedPending = if (selectedPending.contains(path)) selectedPending - path else selectedPending + path
                        },
                        onToggleAll = {
                            selectedPending = if (selectedPending.size == state.pending.size) emptySet()
                            else state.pending.map { it.path }.toSet()
                        },
                        onResolve = { item, choice -> controller.resolvePending(item, choice) },
                        onRequestDelete = { item -> pendingDelete = listOf(item) },
                        onBatchDelete = { items -> pendingDelete = items },
                        onBatchKeep = { items ->
                            val choices = items.map { item ->
                                item to if (item.kind == PendingKind.PC_DELETED) PendingChoice.KEEP_COPY else PendingChoice.KEEP_NO_UPLOAD
                            }
                            // 逐项按 kind 处理：PC_DELETED 保留电脑版只能走 KEEP_COPY；UPLOAD_REJECTED 不再上传走 KEEP_NO_UPLOAD
                            choices.forEach { (item, choice) -> controller.resolvePending(item, choice) }
                            selectedPending = emptySet()
                        },
                    )
                }
                if (state.excluded.isNotEmpty()) {
                    NonSyncedSection(
                        excluded = state.excluded,
                        onRestore = { items -> restoreTargets = items },
                    )
                }
                StorageOverview(storage = storage, onOpen = onOpenStorage)
                LastSyncCard(state = state)
                Spacer(Modifier.height(KeeperSpace.S5))
            }
            KeeperBottomNav(
                selected = NavTab.SYNC,
                syncRunning = syncRunning,
                onSelect = onNavigateTab,
            )
        }

        // ---------------------------------------------------------------- 弹层

        KeeperDialog(
            visible = showSignInAlert,
            title = "登录已失效，请重新登录",
            body = "手机端尚未登录或会话已失效；请用扫码首次登录或账号密码重新登录后再同步。",
            confirmText = "去登录",
            cancelText = "稍后",
            onDismiss = { showSignInAlert = false },
            onConfirm = {
                showSignInAlert = false
                context.startActivity(
                    Intent(context, LoginActivity::class.java)
                        .putExtra(LoginActivity.EXTRA_FROM, LoginActivity.FROM_SYNC)
                        .putExtra(LoginActivity.EXTRA_REASON, LoginActivity.REASON_NEED_LOGIN),
                )
            },
        )

        KeeperDialog(
            visible = showNotConnectedAlert,
            title = "未发现电脑",
            body = "请确认手机与电脑在同一 Wi-Fi，且电脑端守藏已启动。",
            confirmText = "去连接",
            cancelText = "取消",
            onDismiss = { showNotConnectedAlert = false },
            onConfirm = {
                showNotConnectedAlert = false
                controller.connect()
            },
        )

        KeeperDialog(
            visible = showCancelConfirm,
            title = "取消这次同步？",
            body = "已完成的文件不会回滚，进度会停在当前文件；之后只能重新开始。",
            confirmText = "取消同步",
            cancelText = "继续同步",
            danger = true,
            onDismiss = { showCancelConfirm = false },
            onConfirm = {
                showCancelConfirm = false
                controller.cancel()
            },
        )

        KeeperDialog(
            visible = showClearFailuresConfirm,
            title = "清除失败记录？",
            body = "只清除失败记录；已接受的同步不受影响，下次同步仍会重新尝试未完成的文件。",
            confirmText = "清除记录",
            cancelText = "取消",
            onDismiss = { showClearFailuresConfirm = false },
            onConfirm = {
                showClearFailuresConfirm = false
                controller.clearFailureRecords()
            },
        )

        val deleteSum = pendingDelete.sumOf { it.sizeBytes }
        KeeperDialog(
            visible = pendingDelete.isNotEmpty(),
            title = if (pendingDelete.size == 1) "删除本机副本？" else "删除选中的 ${pendingDelete.size} 项？",
            body = "将释放 ${formatBytes(deleteSum)}，删除本机副本并写入排除清单，不删除电脑上的文件。此操作不可撤销。",
            confirmText = "删除",
            cancelText = "取消",
            danger = true,
            onDismiss = { pendingDelete = emptyList() },
            onConfirm = {
                val targets = pendingDelete
                pendingDelete = emptyList()
                if (targets.size == 1) controller.resolvePending(targets.first(), PendingChoice.DELETE_COPY)
                else controller.resolvePendingBatch(targets, PendingChoice.DELETE_COPY)
                selectedPending = selectedPending - targets.map { it.path }.toSet()
            },
        )

        val restoreSize = restoreTargets.sumOf { it.sizeBytes }
        KeeperDialog(
            visible = restoreTargets.isNotEmpty(),
            title = "恢复同步？",
            body = if (restoreTargets.size == 1) {
                "将重新从电脑拉取并占用 ${formatBytes(restoreSize)} 空间。"
            } else {
                "将恢复 ${restoreTargets.size} 项，重新从电脑拉取共占用 ${formatBytes(restoreSize)} 空间。"
            },
            confirmText = "恢复同步",
            cancelText = "取消",
            onDismiss = { restoreTargets = emptyList() },
            onConfirm = {
                val paths = restoreTargets.map { it.path }
                restoreTargets = emptyList()
                controller.restoreExcluded(paths)
            },
        )
    }
}

@Composable
private fun ConnectionCard(state: SyncUiState, onConnect: () -> Unit) {
    val dotColor = when {
        state.connecting -> KeeperColors.Yellow
        state.connected -> KeeperColors.Green
        else -> KeeperColors.Red
    }
    val statusText = when {
        state.connecting -> "连接中…"
        state.connected -> "已连接"
        else -> "未连接"
    }
    val host = state.serverUrl.removePrefix("http://").removePrefix("https://").trimEnd('/')
    val (rightText, rightColor) = when {
        state.state == "running" || state.state == "connecting" -> formatSpeed(state.speedBps) to KeeperColors.Cyan
        state.state == "paused" -> "已暂停" to KeeperColors.Yellow
        state.failCount > 0 -> "${state.failCount} 项失败" to KeeperColors.Red
        state.connected && state.state == "idle" && state.previewCount == 0 -> "已是最新" to KeeperColors.Text3
        else -> "" to KeeperColors.Text3
    }
    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(modifier = Modifier.size(8.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(50)).background(dotColor))
                Spacer(Modifier.width(6.dp))
                Text(statusText, color = dotColor, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.weight(1f))
                if (rightText.isNotEmpty()) {
                    Text(rightText, color = rightColor, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                }
            }
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("电脑", style = KeeperType.CardTitle.copy(fontSize = 13.5.sp))
                Text(" · $host", style = KeeperType.Secondary, modifier = Modifier.weight(1f))
                if (!state.connected && !state.connecting) {
                    KeeperButton(
                        text = "去连接",
                        onClick = onConnect,
                        style = KeeperButtonStyle.OUTLINE,
                        height = 36.dp,
                    )
                }
            }
        }
    }
}

@Composable
private fun ProgressCard(
    state: SyncUiState,
    paused: Boolean,
    onPause: () -> Unit,
    onContinue: () -> Unit,
    onCancel: () -> Unit,
) {
    val pct = progressPercent(state.doneBytes, state.totalBytes)
    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                if (paused) {
                    Text("已暂停", color = KeeperColors.Yellow, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                } else {
                    Text("同步中", style = KeeperType.CardTitle.copy(fontSize = 13.5.sp))
                    Text(" · $pct%", color = KeeperColors.Text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
                Spacer(Modifier.weight(1f))
                val remain = formatRemaining(state.remainingMs)
                if (!paused && remain.isNotEmpty()) {
                    Text(remain, style = KeeperType.Caption)
                }
            }
            KeeperProgressBar(
                progress = if (state.totalBytes > 0) state.doneBytes.toFloat() / state.totalBytes else 0f,
                color = if (paused) KeeperColors.Yellow else KeeperColors.Cyan,
            )
            Row(modifier = Modifier.fillMaxWidth()) {
                val phaseLabel = state.phase
                val left = if (state.totalBytes > 0) {
                    "$phaseLabel · 已传 ${formatBytes(state.doneBytes)} / 共 ${formatBytes(state.totalBytes)}"
                } else {
                    phaseLabel
                }
                Text(left, style = KeeperType.Tiny, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (state.totalFiles > 0) {
                    Text("${state.totalFiles} 项", style = KeeperType.Tiny)
                }
            }
            state.currentFile?.let { file ->
                Text(
                    "正在传：${fileName(file)}",
                    style = KeeperType.Tiny,
                    color = KeeperColors.Text2,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (paused && !state.pauseReason.isNullOrBlank()) {
                KeeperBanner(state.pauseReason!!, KeeperColors.Yellow)
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (paused) {
                    KeeperButton(
                        text = "继续",
                        onClick = onContinue,
                        style = KeeperButtonStyle.PRIMARY,
                        icon = KeeperIcons.Play,
                        modifier = Modifier.weight(1f),
                        height = 42.dp,
                    )
                } else {
                    KeeperButton(
                        text = "暂停",
                        onClick = onPause,
                        style = KeeperButtonStyle.OUTLINE,
                        icon = KeeperIcons.Pause,
                        modifier = Modifier.weight(1f),
                        height = 42.dp,
                    )
                }
                KeeperButton(
                    text = "取消",
                    onClick = onCancel,
                    style = KeeperButtonStyle.GHOST,
                    modifier = Modifier.weight(1f),
                    height = 42.dp,
                )
            }
        }
    }
}

@Composable
private fun IdlePendingCard(state: SyncUiState, onStart: () -> Unit) {
    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("有 ", style = KeeperType.CardTitle.copy(fontSize = 13.5.sp))
                Text("${state.previewCount}", style = KeeperType.CardTitle.copy(fontSize = 15.sp))
                Text(" 项待同步", style = KeeperType.CardTitle.copy(fontSize = 13.5.sp))
            }
            Text("新增 ${state.previewAdded} · 更新 ${state.previewUpdated}", style = KeeperType.Secondary)
            if (state.previewBytes > 0) {
                Text("共 ${formatBytes(state.previewBytes)}", style = KeeperType.Caption)
            }
            KeeperButton(
                text = "开始同步",
                onClick = onStart,
                style = KeeperButtonStyle.PRIMARY,
                icon = KeeperIcons.Sync,
                modifier = Modifier.fillMaxWidth(),
                height = 44.dp,
            )
        }
    }
}

@Composable
private fun UpToDateCard(state: SyncUiState) {
    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("已是最新", style = KeeperType.CardTitle.copy(fontSize = 13.5.sp))
            Text(
                if (state.lastSyncedAt != null) "上次同步 ${formatDateTime(state.lastSyncedAt)}" else "尚未同步",
                style = KeeperType.Caption,
            )
        }
    }
}

@Composable
private fun DisconnectedCard(error: String?, onConnect: () -> Unit) {
    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("未连接电脑", style = KeeperType.CardTitle.copy(fontSize = 13.5.sp))
            Text(error ?: "请确认手机与电脑在同一 Wi-Fi，且电脑端守藏已启动。", style = KeeperType.Caption, lineHeight = 18.sp)
            KeeperButton(
                text = "去连接",
                onClick = onConnect,
                style = KeeperButtonStyle.PRIMARY,
                modifier = Modifier.fillMaxWidth(),
                height = 44.dp,
            )
        }
    }
}

@Composable
private fun DoneCard(state: SyncUiState, onSyncAgain: () -> Unit) {
    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("同步完成", color = KeeperColors.Green, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
            Text(
                "已接受 ${state.added + state.updated}（新增 ${state.added} · 更新 ${state.updated}）· 跳过 ${state.skipCount}",
                style = KeeperType.Caption,
            )
            KeeperButton(
                text = "重新同步",
                onClick = onSyncAgain,
                style = KeeperButtonStyle.OUTLINE,
                modifier = Modifier.fillMaxWidth(),
                height = 42.dp,
            )
        }
    }
}

@Composable
private fun CanceledCard(state: SyncUiState, onRestart: () -> Unit) {
    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("已取消", color = KeeperColors.Yellow, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
            Text("已完成的文件不会回滚；重新同步会从断点与基线继续。", style = KeeperType.Caption)
            Text(
                "新增 ${state.added} · 更新 ${state.updated} · 跳过 ${state.skipCount} · 失败 ${state.failCount}",
                style = KeeperType.Caption,
            )
            KeeperButton(
                text = "重新同步",
                onClick = onRestart,
                style = KeeperButtonStyle.PRIMARY,
                icon = KeeperIcons.Sync,
                modifier = Modifier.fillMaxWidth(),
                height = 44.dp,
            )
        }
    }
}

@Composable
private fun FailedCard(state: SyncUiState, onRetryAll: () -> Unit, onClearRecords: () -> Unit) {
    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("同步失败", color = KeeperColors.Red, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
            Text(
                if (state.error != null) state.error!! else "有 ${state.failCount} 项未完成；失败在下一次同步只重试失败项。",
                style = KeeperType.Caption,
                lineHeight = 18.sp,
            )
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                KeeperButton(
                    text = "全部重试",
                    onClick = onRetryAll,
                    style = KeeperButtonStyle.PRIMARY,
                    icon = KeeperIcons.Refresh,
                    modifier = Modifier.weight(1f),
                    height = 42.dp,
                )
                KeeperButton(
                    text = "清除记录",
                    onClick = onClearRecords,
                    style = KeeperButtonStyle.GHOST,
                    modifier = Modifier.weight(1f),
                    height = 42.dp,
                )
            }
        }
    }
}

@Composable
private fun CountsRow(state: SyncUiState) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(KeeperShape.Small)
            .background(Color(0x08FFFFFF))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("新增 ${state.added}", color = KeeperColors.Green, fontSize = 11.5.sp)
        Text("更新 ${state.updated}", color = KeeperColors.Cyan, fontSize = 11.5.sp)
        Text("跳过 ${state.skipCount}", color = KeeperColors.Text3, fontSize = 11.5.sp)
        Text("失败 ${state.failCount}", color = if (state.failCount > 0) KeeperColors.Red else KeeperColors.Text3, fontSize = 11.5.sp)
        if (state.conflictCount > 0) {
            Text("冲突 ${state.conflictCount}", color = KeeperColors.Yellow, fontSize = 11.5.sp)
        }
        if (state.keptLocalCount > 0) {
            Text("保留本地 ${state.keptLocalCount}", color = KeeperColors.Text2, fontSize = 11.5.sp)
        }
    }
}

@Composable
private fun FailuresSection(
    failures: List<String>,
    onRetryOne: () -> Unit,
    onRetryAll: () -> Unit,
    onClear: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        KeeperSection("失败项 · ${failures.size}")
        for (line in failures) {
            val (name, reason) = splitFailure(line)
            KeeperCard(
                modifier = Modifier.fillMaxWidth(),
                padding = PaddingValues(horizontal = 10.dp, vertical = 9.dp),
                shape = KeeperShape.Small,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(name, style = KeeperType.CardTitle.copy(fontSize = 12.5.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (reason.isNotEmpty()) {
                            Text(reason, color = KeeperColors.Red, fontSize = 11.sp, lineHeight = 16.sp)
                        }
                    }
                    KeeperButton(
                        text = "重试",
                        onClick = onRetryOne,
                        style = KeeperButtonStyle.OUTLINE,
                        height = 36.dp,
                    )
                }
            }
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            KeeperButton(
                text = "全部重试",
                onClick = onRetryAll,
                style = KeeperButtonStyle.PRIMARY,
                icon = KeeperIcons.Refresh,
                modifier = Modifier.weight(1f),
                height = 40.dp,
            )
            KeeperButton(
                text = "清除记录",
                onClick = onClear,
                style = KeeperButtonStyle.GHOST,
                modifier = Modifier.weight(1f),
                height = 40.dp,
            )
        }
    }
}

@Composable
private fun PendingSection(
    pending: List<PendingItem>,
    selected: Set<String>,
    onToggleSelect: (String) -> Unit,
    onToggleAll: () -> Unit,
    onResolve: (PendingItem, PendingChoice) -> Unit,
    onRequestDelete: (PendingItem) -> Unit,
    onBatchDelete: (List<PendingItem>) -> Unit,
    onBatchKeep: (List<PendingItem>) -> Unit,
) {
    val selectedItems = pending.filter { it.path in selected }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            KeeperSection("待确认 · ${pending.size} 项")
            Spacer(Modifier.width(8.dp))
            Text("不处理不影响其它文件同步", style = KeeperType.Tiny, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            SelectBox(checked = selected.isNotEmpty() && selected.size == pending.size, onClick = onToggleAll)
            Text("全选", style = KeeperType.Tiny, modifier = Modifier.padding(start = 4.dp).clickable(onClick = onToggleAll))
        }
        for (item in pending) {
            val isDeleted = item.kind == PendingKind.PC_DELETED
            val tagText = if (isDeleted) "电脑已删除" else "电脑拒收"
            val tagColor = if (isDeleted) KeeperColors.Red else KeeperColors.Yellow
            KeeperCard(
                modifier = Modifier.fillMaxWidth(),
                padding = PaddingValues(10.dp),
                shape = KeeperShape.Small,
                borderColor = if (item.path in selected) KeeperColors.LineRed else KeeperColors.Line,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        TagLabel(tagText, tagColor)
                        Spacer(Modifier.weight(1f))
                        SelectBox(checked = item.path in selected, onClick = { onToggleSelect(item.path) })
                    }
                    Text(fileName(item.path), style = KeeperType.CardTitle.copy(fontSize = 13.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        "${if (isDeleted) "电影 · 电脑端已删除" else "视频 · 电脑拒收了该文件"} · ${formatBytes(item.sizeBytes)} · ${formatShortDateTime(item.eventAt)}",
                        style = KeeperType.Tiny,
                    )
                    if (isDeleted) {
                        Text("原件仍在手机；不处理会继续保留，下次同步继续提示。", style = KeeperType.Tiny, color = KeeperColors.Text2)
                    } else {
                        Text("原件仍在手机；重新上传前会先解除电脑端拒收。", style = KeeperType.Tiny, color = KeeperColors.Text2)
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (isDeleted) {
                            KeeperButton(
                                "保留",
                                onClick = { onResolve(item, PendingChoice.KEEP_COPY) },
                                style = KeeperButtonStyle.OUTLINE,
                                modifier = Modifier.weight(1f),
                                height = 36.dp,
                            )
                            KeeperButton(
                                "删除副本",
                                onClick = { onRequestDelete(item) },
                                style = KeeperButtonStyle.GHOST,
                                modifier = Modifier.weight(1f),
                                height = 36.dp,
                            )
                            KeeperButton(
                                "传回电脑",
                                onClick = { onResolve(item, PendingChoice.SEND_BACK) },
                                style = KeeperButtonStyle.CYAN,
                                modifier = Modifier.weight(1f),
                                height = 36.dp,
                            )
                        } else {
                            KeeperButton(
                                "不再上传",
                                onClick = { onResolve(item, PendingChoice.KEEP_NO_UPLOAD) },
                                style = KeeperButtonStyle.OUTLINE,
                                modifier = Modifier.weight(1f),
                                height = 36.dp,
                            )
                            KeeperButton(
                                "删除副本",
                                onClick = { onRequestDelete(item) },
                                style = KeeperButtonStyle.GHOST,
                                modifier = Modifier.weight(1f),
                                height = 36.dp,
                            )
                            KeeperButton(
                                "重新上传",
                                onClick = { onResolve(item, PendingChoice.REUPLOAD) },
                                style = KeeperButtonStyle.CYAN,
                                modifier = Modifier.weight(1f),
                                height = 36.dp,
                            )
                        }
                    }
                }
            }
        }
        if (pending.size > 1 && selectedItems.isNotEmpty()) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                KeeperButton(
                    "批量保留（${selectedItems.size}）",
                    onClick = { onBatchKeep(selectedItems) },
                    style = KeeperButtonStyle.OUTLINE,
                    modifier = Modifier.weight(1f),
                    height = 40.dp,
                )
                KeeperButton(
                    "批量删除（${selectedItems.size}）",
                    onClick = { onBatchDelete(selectedItems) },
                    style = KeeperButtonStyle.DANGER,
                    modifier = Modifier.weight(1f),
                    height = 40.dp,
                )
            }
        }
        Text("未处理：不下载也不上传，下次同步继续提示。", style = KeeperType.Tiny)
    }
}

@Composable
private fun NonSyncedSection(excluded: List<ExcludedItem>, onRestore: (List<ExcludedItem>) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            KeeperSection("非同步列表 · ${excluded.size} 项")
            Spacer(Modifier.width(8.dp))
            Text(
                "已释放 ${formatBytes(excluded.sumOf { it.sizeBytes })} · 不参与后续同步",
                style = KeeperType.Tiny,
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        for (item in excluded) {
            val sourceLabel = if (item.source.equals("pc", ignoreCase = true)) "PC 删" else "手机删"
            KeeperCard(
                modifier = Modifier.fillMaxWidth(),
                padding = PaddingValues(horizontal = 10.dp, vertical = 9.dp),
                shape = KeeperShape.Small,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(fileName(item.path), style = KeeperType.CardTitle.copy(fontSize = 12.5.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            "${formatBytes(item.sizeBytes)} · 删除于 ${formatShortDateTime(item.deletedAt)}",
                            style = KeeperType.Tiny,
                        )
                    }
                    TagLabel(sourceLabel, KeeperColors.Text2)
                    KeeperButton(
                        "恢复同步",
                        onClick = { onRestore(listOf(item)) },
                        style = KeeperButtonStyle.OUTLINE,
                        height = 36.dp,
                    )
                }
            }
        }
        if (excluded.size > 1) {
            KeeperButton(
                "批量恢复（${excluded.size}）",
                onClick = { onRestore(excluded) },
                style = KeeperButtonStyle.GHOST,
                modifier = Modifier.fillMaxWidth(),
                height = 38.dp,
            )
        }
    }
}

@Composable
private fun StorageOverview(storage: StorageData, onOpen: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        KeeperSection("存储概览")
        KeeperCard(
            modifier = Modifier.fillMaxWidth().clickable(onClick = onOpen),
            padding = PaddingValues(12.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "本机已用 ${formatBytes(storage.usedDeviceBytes)} / 总容量 ${formatBytes(storage.totalCapacityBytes)}",
                        style = KeeperType.Secondary,
                        modifier = Modifier.weight(1f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text("存储管理 ›", color = KeeperColors.Cyan, fontSize = 11.5.sp)
                }
                KeeperProgressBar(
                    progress = if (storage.totalCapacityBytes > 0) storage.usedDeviceBytes.toFloat() / storage.totalCapacityBytes else 0f,
                    color = KeeperColors.Cyan,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("视频 ${formatBytes(storage.videoBytes)}", style = KeeperType.Tiny)
                    Text("音频 ${formatBytes(storage.audioBytes)}", style = KeeperType.Tiny)
                    Text("字幕 ${formatBytes(storage.subtitleBytes)}", style = KeeperType.Tiny)
                }
                Text(
                    "物料 ${formatBytes(storage.materialBytes)} · 可释放 ${formatBytes(storage.materialBytes)}（只算物料，不含缓存）",
                    style = KeeperType.Tiny,
                )
            }
        }
    }
}

@Composable
private fun LastSyncCard(state: SyncUiState) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        KeeperSection("上次同步")
        KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    if (state.lastSyncedAt != null) formatDateTime(state.lastSyncedAt) else "尚未同步",
                    style = KeeperType.Secondary,
                    modifier = Modifier.weight(1f),
                )
                Text("双向 · 增量", style = KeeperType.Tiny)
            }
        }
    }
}

// ---------------------------------------------------------------- 存储管理

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun StorageContent(
    state: SyncUiState,
    storage: StorageData,
    syncRunning: Boolean,
    controller: SyncCenterController,
    onBack: () -> Unit,
    onNavigateTab: (NavTab) -> Unit,
) {
    var keyword by remember { mutableStateOf("") }
    var category by remember { mutableStateOf(StorageCategory.ALL) }
    var viewMode by remember { mutableStateOf("ip") } // 按作品 / 按文件，默认按作品
    var expanded by remember { mutableStateOf(setOf<String>()) }
    var selected by remember { mutableStateOf(setOf<String>()) }
    var pendingDelete by remember { mutableStateOf<List<StorageFileRow>>(emptyList()) }

    val tokens = searchTokens(keyword)
    val searched = storage.files.filter { row ->
        if (tokens.isEmpty()) return@filter true
        when (viewMode) {
            "file" -> tokens.all { row.name.lowercase().contains(it) }
            else -> tokens.all { token ->
                row.name.lowercase().contains(token) ||
                    row.ipTitle.lowercase().contains(token) ||
                    (row.foreignName?.lowercase()?.contains(token) ?: false)
            }
        }
    }
    val fileModeCounts = StorageCategory.entries.associateWith { cat ->
        searched.count { cat == StorageCategory.ALL || classifyMaterial(it) == cat }
    }
    val allGroups = searched.groupBy { it.ipId }
        .map { (_, files) ->
            val first = files.first()
            StorageIpGroup(
                ipId = first.ipId,
                ipTitle = first.ipTitle,
                ipKind = first.ipKind,
                contentType = first.contentType,
                foreignName = first.foreignName,
                files = files,
            )
        }
        .sortedByDescending { it.sizeBytes }
    val groupModeCounts = StorageCategory.entries.associateWith { cat ->
        allGroups.count { group -> cat == StorageCategory.ALL || group.files.any { classifyMaterial(it) == cat } }
    }
    val counts = if (viewMode == "file") fileModeCounts else groupModeCounts

    val visibleFiles = searched.filter { category == StorageCategory.ALL || classifyMaterial(it) == category }
    val visibleGroups = allGroups.mapNotNull { group ->
        val files = group.files.filter { category == StorageCategory.ALL || classifyMaterial(it) == category }
        if (files.isEmpty()) null else group.copy(files = files)
    }
    val selectedRows = storage.files.filter { it.path in selected }
    val selectedSize = selectedRows.sumOf { it.sizeBytes }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize()) {
            KeeperTopBar(title = "存储管理", onBack = onBack)
            if (!storage.hasData) {
                Box(modifier = Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Text("还没有已同步的媒体", style = KeeperType.Secondary)
                }
            } else {
                LazyColumn(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    item("summary") {
                        Column(
                            modifier = Modifier.padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
                            verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
                        ) {
                            KeeperCard(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(12.dp)) {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            "本机已用 ${formatBytes(storage.usedDeviceBytes)} / 总容量 ${formatBytes(storage.totalCapacityBytes)}",
                                            style = KeeperType.CardTitle.copy(fontSize = 13.sp),
                                            modifier = Modifier.weight(1f),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                    KeeperProgressBar(
                                        progress = if (storage.totalCapacityBytes > 0) storage.usedDeviceBytes.toFloat() / storage.totalCapacityBytes else 0f,
                                        color = KeeperColors.Cyan,
                                    )
                                    Row(modifier = Modifier.fillMaxWidth()) {
                                        Text("物料 ${formatBytes(storage.materialBytes)}", style = KeeperType.Caption, modifier = Modifier.weight(1f))
                                        Text("可释放 ${formatBytes(storage.materialBytes)}", color = KeeperColors.Cyan, fontSize = 11.5.sp)
                                    }
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text("视频 ${formatBytes(storage.videoBytes)}", style = KeeperType.Tiny)
                                Text("音频 ${formatBytes(storage.audioBytes)}", style = KeeperType.Tiny)
                                Text("字幕与海报 ${formatBytes(storage.subtitleBytes)}", style = KeeperType.Tiny)
                            }
                        }
                    }
                    stickyHeader(key = "filters") {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(KeeperColors.Bg)
                                .padding(horizontal = KeeperSpace.Page, vertical = 6.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(44.dp)
                                    .clip(KeeperShape.Small)
                                    .background(KeeperColors.Elevated)
                                    .border(1.dp, KeeperColors.Line, KeeperShape.Small)
                                    .padding(horizontal = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(KeeperIcons.Search, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(17.dp))
                                Box(modifier = Modifier.weight(1f)) {
                                    if (keyword.isEmpty()) {
                                        Text("搜索作品、文件名", style = KeeperType.Caption, color = KeeperColors.Text3)
                                    }
                                    BasicTextField(
                                        value = keyword,
                                        onValueChange = { keyword = it },
                                        singleLine = true,
                                        textStyle = KeeperType.Body.copy(color = KeeperColors.Text, fontSize = 13.sp),
                                        cursorBrush = SolidColor(KeeperColors.Cyan),
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                                if (keyword.isNotEmpty()) {
                                    Box(
                                        modifier = Modifier.size(32.dp).clickable { keyword = "" },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Icon(KeeperIcons.Close, contentDescription = "清空搜索", tint = KeeperColors.Text3, modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                for (cat in StorageCategory.entries) {
                                    KeeperChip(
                                        text = "${cat.label} ${counts[cat] ?: 0}",
                                        selected = category == cat,
                                        onClick = { category = cat },
                                    )
                                }
                            }
                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                val resultCount = if (viewMode == "file") visibleFiles.size else visibleGroups.size
                                val resultBytes = if (viewMode == "file") visibleFiles.sumOf { it.sizeBytes } else visibleGroups.sumOf { it.sizeBytes }
                                Text(
                                    "共 $resultCount 项 · ${formatBytes(resultBytes)}",
                                    style = KeeperType.Tiny,
                                    modifier = Modifier.weight(1f),
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    KeeperChip(text = "按作品", selected = viewMode == "ip", onClick = { viewMode = "ip" })
                                    KeeperChip(text = "按文件", selected = viewMode == "file", onClick = { viewMode = "file" })
                                }
                            }
                        }
                    }
                    if (visibleFiles.isEmpty()) {
                        item("empty") {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = KeeperSpace.Page, vertical = 40.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    if (keyword.isNotBlank()) "没有找到「${keyword.trim()}」" else "这个分类下还没有内容",
                                    style = KeeperType.Secondary,
                                )
                                Text("换个更短的关键词，或去 PC 端同步新内容", style = KeeperType.Tiny)
                            }
                        }
                    } else if (viewMode == "file") {
                        items(visibleFiles, key = { it.id }) { row ->
                            FileRowCard(
                                row = row,
                                checked = row.path in selected,
                                showIp = true,
                                onToggle = {
                                    selected = if (row.path in selected) selected - row.path else selected + row.path
                                },
                            )
                        }
                    } else {
                        items(visibleGroups, key = { it.ipId }) { group ->
                            val groupPaths = group.files.map { it.path }
                            val allChecked = groupPaths.isNotEmpty() && groupPaths.all { it in selected }
                            val expandedNow = group.ipId in expanded
                            IpGroupCard(
                                group = group,
                                expanded = expandedNow,
                                allChecked = allChecked,
                                selected = selected,
                                onToggleExpand = {
                                    expanded = if (expandedNow) expanded - group.ipId else expanded + group.ipId
                                },
                                onToggleGroup = {
                                    selected = if (allChecked) selected - groupPaths.toSet() else selected + groupPaths
                                },
                                onToggleFile = { path ->
                                    selected = if (path in selected) selected - path else selected + path
                                },
                            )
                        }
                    }
                    item("bottomSpace") {
                        Spacer(Modifier.height(if (selected.isEmpty()) 12.dp else 76.dp))
                    }
                }
                if (selected.isNotEmpty()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(KeeperColors.Elevated)
                            .padding(horizontal = KeeperSpace.Page, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("已选 ${selected.size} 项", style = KeeperType.CardTitle.copy(fontSize = 12.5.sp))
                            Text("释放 ${formatBytes(selectedSize)}", color = KeeperColors.Cyan, fontSize = 11.sp)
                        }
                        KeeperButton(
                            "取消",
                            onClick = { selected = emptySet() },
                            style = KeeperButtonStyle.GHOST,
                            height = 38.dp,
                        )
                        KeeperButton(
                            "删除",
                            onClick = { pendingDelete = selectedRows },
                            style = KeeperButtonStyle.DANGER,
                            height = 38.dp,
                        )
                    }
                }
            }
            KeeperBottomNav(
                selected = NavTab.SYNC,
                syncRunning = syncRunning,
                onSelect = { tab ->
                    if (tab == NavTab.SYNC) onBack() else onNavigateTab(tab)
                },
            )
        }

        val deleteSum = pendingDelete.sumOf { it.sizeBytes }
        KeeperDialog(
            visible = pendingDelete.isNotEmpty(),
            title = "删除选中的 ${pendingDelete.size} 项？",
            body = "将释放 ${formatBytes(deleteSum)}，删除本机副本；这些物料在本机变为文件缺失，不删除电脑上的文件。此操作不可撤销。",
            confirmText = "删除",
            cancelText = "取消",
            danger = true,
            onDismiss = { pendingDelete = emptyList() },
            onConfirm = {
                val entries = pendingDelete.map { it.path to it.sizeBytes }
                pendingDelete = emptyList()
                selected = emptySet()
                controller.deleteLocal(entries)
            },
        )
    }
}

@Composable
private fun FileRowCard(
    row: StorageFileRow,
    checked: Boolean,
    showIp: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    KeeperCard(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = KeeperSpace.Page, vertical = 4.dp)
            .clickable(onClick = onToggle),
        padding = PaddingValues(horizontal = 10.dp, vertical = 9.dp),
        shape = KeeperShape.Small,
        borderColor = if (checked) KeeperColors.LineRed else KeeperColors.Line,
        background = if (checked) Color(0x0DF75049) else KeeperColors.Elevated,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            KindIconBox(classifyMaterial(row))
            Column(modifier = Modifier.weight(1f)) {
                Text(row.name, style = KeeperType.CardTitle.copy(fontSize = 12.5.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                val meta = buildString {
                    if (showIp) append(row.ipTitle).append(" · ")
                    append(materialKindLabel(row)).append(" · ").append(formatBytes(row.sizeBytes))
                    val dur = formatDuration(row.durationMs)
                    if (dur.isNotEmpty()) append(" · ").append(dur)
                }
                Text(meta, style = KeeperType.Tiny, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            SelectBox(checked = checked, onClick = onToggle)
        }
    }
}

@Composable
private fun IpGroupCard(
    group: StorageIpGroup,
    expanded: Boolean,
    allChecked: Boolean,
    selected: Set<String>,
    onToggleExpand: () -> Unit,
    onToggleGroup: () -> Unit,
    onToggleFile: (String) -> Unit,
) {
    val primaryCategory = classifyMaterial(group.files.first())
    KeeperCard(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = KeeperSpace.Page, vertical = 4.dp),
        padding = PaddingValues(10.dp),
        shape = KeeperShape.Small,
        borderColor = if (allChecked) KeeperColors.LineRed else KeeperColors.Line,
        background = if (allChecked) Color(0x0DF75049) else KeeperColors.Elevated,
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                KindIconBox(primaryCategory)
                Column(
                    modifier = Modifier.weight(1f).clickable(onClick = onToggleExpand),
                ) {
                    Text(group.ipTitle, style = KeeperType.CardTitle.copy(fontSize = 13.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        "${ipKindLabel(group.ipKind, group.contentType)} · ${group.files.size} 个文件",
                        style = KeeperType.Tiny,
                    )
                }
                Text(formatBytes(group.sizeBytes), style = KeeperType.Secondary.copy(fontSize = 11.5.sp))
                Box(
                    modifier = Modifier.size(30.dp).clip(KeeperShape.Small).clickable(onClick = onToggleExpand),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        KeeperIcons.ChevronRight,
                        contentDescription = if (expanded) "收起" else "展开",
                        tint = KeeperColors.Text3,
                        modifier = Modifier.size(16.dp).graphicsLayer { rotationZ = if (expanded) 90f else 0f },
                    )
                }
                SelectBox(checked = allChecked, onClick = onToggleGroup)
            }
            if (expanded) {
                for (file in group.files) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(KeeperShape.Small)
                            .background(Color(0x0AFFFFFF))
                            .clickable { onToggleFile(file.path) }
                            .padding(horizontal = 8.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(file.name, style = KeeperType.CardTitle.copy(fontSize = 12.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            val meta = buildString {
                                append(materialKindLabel(file)).append(" · ").append(formatBytes(file.sizeBytes))
                                val dur = formatDuration(file.durationMs)
                                if (dur.isNotEmpty()) append(" · ").append(dur)
                                append(" · 被 1 个条目使用")
                            }
                            Text(meta, style = KeeperType.Tiny, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        SelectBox(checked = file.path in selected, onClick = { onToggleFile(file.path) })
                    }
                }
            }
        }
    }
}

@Composable
private fun KindIconBox(category: StorageCategory) {
    val icon = when (category) {
        StorageCategory.VIDEO -> KeeperIcons.Movie
        StorageCategory.AUDIO -> KeeperIcons.Music
        StorageCategory.SUBTITLE -> KeeperIcons.Subtitle
        StorageCategory.ALL -> KeeperIcons.Group
    }
    Box(
        modifier = Modifier
            .size(34.dp)
            .clip(KeeperShape.Small)
            .background(KeeperColors.CyanSoft)
            .border(1.dp, KeeperColors.LineCyan, KeeperShape.Small),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = null, tint = KeeperColors.Cyan, modifier = Modifier.size(16.dp))
    }
}

@Composable
private fun TagLabel(text: String, color: Color) {
    Box(
        modifier = Modifier
            .clip(KeeperShape.Small)
            .background(color.copy(alpha = 0.12f))
            .border(1.dp, color.copy(alpha = 0.35f), KeeperShape.Small)
            .padding(horizontal = 6.dp, vertical = 2.dp),
    ) {
        Text(text, color = color, fontSize = 10.sp, fontWeight = FontWeight.Medium, maxLines = 1)
    }
}

@Composable
private fun SelectBox(checked: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .size(26.dp)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(18.dp)
                .clip(KeeperShape.Small)
                .background(if (checked) KeeperColors.Cyan else Color(0x0DFFFFFF))
                .border(1.dp, if (checked) KeeperColors.Cyan else Color(0x59FFFFFF), KeeperShape.Small),
            contentAlignment = Alignment.Center,
        ) {
            if (checked) {
                Icon(KeeperIcons.Check, contentDescription = "已选", tint = KeeperColors.TextInverse, modifier = Modifier.size(13.dp))
            }
        }
    }
}
