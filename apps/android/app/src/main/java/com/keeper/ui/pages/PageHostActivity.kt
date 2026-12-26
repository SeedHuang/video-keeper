package com.keeper.ui.pages

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import com.keeper.ui.components.KeeperBottomNav
import com.keeper.ui.sync.SyncCenterController
import com.keeper.ui.sync.SyncCenterTab
import com.keeper.ui.sync.SyncRuntime
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperTheme
import com.keeper.ui.wiring.KeeperAppGraph

/**
 * 单页多区域宿主：底部五个页签是同一页面的五个区域（点击只切内容，不换页面），
 * 二级页（详情 / 专辑 / 搜索 / 结果 / 记录）覆盖在内容区上，返回即弹栈。
 */
class PageHostActivity : AppCompatActivity() {
    private lateinit var graph: KeeperAppGraph
    private var syncController: SyncCenterController? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        graph = KeeperAppGraph(applicationContext)
        if (savedInstanceState == null) applyIntent(intent)
        setContent {
            KeeperTheme {
                AppHost(graph) { controller -> syncController = controller }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (AppNavigator.tab.value == NavTab.SYNC) syncController?.connect()
    }

    override fun onDestroy() {
        if (::graph.isInitialized) graph.close()
        super.onDestroy()
    }

    private fun applyIntent(intent: Intent?) {
        if (intent == null) return
        val tabName = intent.getStringExtra(EXTRA_TAB)
        if (tabName != null) {
            AppNavigator.resetTo(NavTab.entries.firstOrNull { it.name == tabName } ?: NavTab.HOME)
            return
        }
        when (routeFrom(intent.getStringExtra(EXTRA_ROUTE))) {
            PageRoute.HOME -> AppNavigator.resetTo(NavTab.HOME)
            PageRoute.VIDEO_HOME -> AppNavigator.resetTo(NavTab.VIDEO)
            PageRoute.SOUND_HOME -> AppNavigator.resetTo(NavTab.SOUND)
            else -> {
                val route = routeFrom(intent.getStringExtra(EXTRA_ROUTE))
                AppNavigator.resetTo(NavTab.HOME)
                AppNavigator.push(
                    SecondaryPage(
                        route = route,
                        ipId = intent.getStringExtra(EXTRA_IP_ID).orEmpty(),
                        albumId = intent.getStringExtra(EXTRA_ALBUM_ID).orEmpty(),
                        query = intent.getStringExtra(EXTRA_QUERY).orEmpty(),
                        scope = intent.getStringExtra(EXTRA_SCOPE) ?: "all",
                        audiobook = intent.getBooleanExtra(EXTRA_AUDIOBOOK, false),
                    ),
                )
            }
        }
    }

    companion object {
        const val EXTRA_ROUTE = "keeper.route"
        const val EXTRA_TAB = "keeper.tab"
        const val EXTRA_IP_ID = "keeper.ipId"
        const val EXTRA_ALBUM_ID = "keeper.albumId"
        const val EXTRA_QUERY = "keeper.query"
        const val EXTRA_SCOPE = "keeper.scope"
        const val EXTRA_AUDIOBOOK = "keeper.audiobook"

        fun routeFrom(name: String?): PageRoute =
            PageRoute.entries.firstOrNull { it.name == name } ?: PageRoute.HOME
    }
}

private sealed interface HostTarget {
    data class Root(val tab: NavTab) : HostTarget
    data class Overlay(val page: SecondaryPage) : HostTarget
}

@Composable
private fun AppHost(graph: KeeperAppGraph, onSyncController: (SyncCenterController) -> Unit) {
    val context = LocalContext.current
    val tab by AppNavigator.tab.collectAsState()
    val stack by AppNavigator.stack.collectAsState()
    val syncRunning by SyncRuntime.running.collectAsState()
    val syncController = remember { SyncCenterController(context.applicationContext).also(onSyncController) }
    DisposableEffect(Unit) { onDispose { syncController.close() } }

    val current = stack.lastOrNull()
    val target: HostTarget = current?.let { HostTarget.Overlay(it) } ?: HostTarget.Root(tab)
    val density = LocalDensity.current
    val shift24 = with(density) { 24.dp.roundToPx() }
    val shift12 = with(density) { 12.dp.roundToPx() }

    BackHandler(enabled = current != null || tab != NavTab.HOME) {
        if (current != null) {
            AppNavigator.pop()
        } else {
            AppNavigator.switchTab(NavTab.HOME)
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            AnimatedContent(
                targetState = target,
                transitionSpec = {
                    val fromRoot = initialState is HostTarget.Root
                    val toRoot = targetState is HostTarget.Root
                    when {
                        // 页签之间：fade through（旧 90ms 淡出、新 200ms 淡入）
                        fromRoot && toRoot ->
                            fadeIn(tween(200, easing = FastOutSlowInEasing)) togetherWith fadeOut(tween(90))
                        // 进入二级页：共享轴 X，右进左出
                        targetState is HostTarget.Overlay ->
                            (slideInHorizontally(tween(240, easing = FastOutSlowInEasing)) { shift24 } + fadeIn(tween(240, easing = FastOutSlowInEasing))) togetherWith
                                (slideOutHorizontally(tween(200)) { -shift12 } + fadeOut(tween(200)))
                        // 返回：同一组参数反向播放
                        else ->
                            (slideInHorizontally(tween(240, easing = FastOutSlowInEasing)) { -shift12 } + fadeIn(tween(240, easing = FastOutSlowInEasing))) togetherWith
                                (slideOutHorizontally(tween(200)) { shift24 } + fadeOut(tween(200)))
                    }.using(SizeTransform(clip = false))
                },
                label = "hostTarget",
            ) { state ->
                when (state) {
                    is HostTarget.Root -> Box(modifier = Modifier.fillMaxSize()) {
                        when (state.tab) {
                            NavTab.HOME -> HomeScreen(graph, PageRoute.HOME)
                            NavTab.VIDEO -> VideoHomeScreen(graph, PageRoute.VIDEO_HOME)
                            NavTab.SOUND -> SoundHomeScreen(graph, PageRoute.SOUND_HOME)
                            NavTab.SYNC -> SyncCenterTab(syncController)
                            NavTab.SETTINGS -> SettingsTab()
                        }
                    }
                    is HostTarget.Overlay -> {
                        val page = state.page
                        Box(modifier = Modifier.fillMaxSize()) {
                            when (page.route) {
                                PageRoute.VIDEO_DETAIL -> VideoDetailRoute(graph, page.ipId)
                                PageRoute.SOUND_DETAIL -> SoundDetailRoute(graph, page.ipId, page.audiobook)
                                PageRoute.ALBUM -> AlbumRoute(graph, page.albumId)
                                PageRoute.SEARCH -> SearchScreen(graph, page.scope)
                                PageRoute.SEARCH_RESULT -> SearchResultScreen(graph, page.query, page.scope)
                                PageRoute.RECORDS -> RecordsScreen(graph)
                                else -> HomeScreen(graph, PageRoute.HOME)
                            }
                        }
                    }
                }
            }
        }
        if (current == null) {
            KeeperBottomNav(
                selected = tab,
                syncRunning = syncRunning,
                onSelect = { AppNavigator.switchTab(it) },
            )
        }
    }
}
