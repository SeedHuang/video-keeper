package com.keeper.ui.pages

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.keeper.library.TabVM
import com.keeper.ui.components.KeeperCard
import com.keeper.ui.components.KeeperTopBar
import com.keeper.ui.pages.home.HomeViewModel
import com.keeper.ui.pages.soundHome.SoundHomeViewModel
import com.keeper.ui.pages.videoHome.VideoHomeViewModel
import com.keeper.ui.sync.SyncCenterActivity
import com.keeper.ui.sync.SyncRuntime
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperIcons
import com.keeper.ui.theme.KeeperShape
import com.keeper.ui.theme.KeeperSpace
import com.keeper.ui.theme.KeeperType
import com.keeper.ui.wiring.KeeperAppGraph
import kotlinx.coroutines.launch

@Composable
fun HomeScreen(graph: KeeperAppGraph, route: PageRoute) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val syncRunning by SyncRuntime.running.collectAsState()
    val vm = remember { HomeViewModel(graph.library, graph.playback, syncTaskRunning = false) }
    var tick by remember { mutableIntStateOf(0) }
    var hasTask by remember { mutableStateOf(false) }
    var pendingCount by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        vm.load()
        tick++
        hasTask = graph.hasSyncTask()
        pendingCount = graph.pendingCount()
    }
    LaunchedEffect(syncRunning) {
        if (syncRunning) hasTask = true
    }
    val state = run {
        tick
        vm.state
    }

    Column(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        KeeperTopBar(
            title = "首页",
            right = {
                Box(
                    modifier = Modifier.size(44.dp).clip(KeeperShape.Small)
                        .clickable { PageNav.open(context, PageRoute.SEARCH, scope = "all") },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(KeeperIcons.Search, contentDescription = "搜索", tint = KeeperColors.Text2, modifier = Modifier.size(20.dp))
                }
            },
        )
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
            verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
        ) {
            if (hasTask || pendingCount > 0) {
                KeeperCard(
                    modifier = Modifier.fillMaxWidth().clickable {
                        context.startActivity(Intent(context, SyncCenterActivity::class.java))
                    },
                    padding = androidx.compose.foundation.layout.PaddingValues(11.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.size(8.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(50)).background(if (syncRunning) KeeperColors.Cyan else KeeperColors.Yellow))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                if (syncRunning) "同步中…" else if (pendingCount > 0) "同步中心 · $pendingCount 项待确认" else "同步中心",
                                style = KeeperType.CardTitle.copy(fontSize = 13.sp),
                            )
                            Text("点此查看进度与待确认", style = KeeperType.Tiny)
                        }
                        Icon(KeeperIcons.ChevronRight, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(16.dp))
                    }
                }
            }
            PageStateBox(
                state = state,
                onRetry = {
                    scope.launch {
                        vm.load()
                        tick++
                    }
                },
                onGoSync = { context.startActivity(Intent(context, SyncCenterActivity::class.java)) },
            ) { data ->
                Column(verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3)) {
                    KeeperCard(modifier = Modifier.fillMaxWidth(), padding = androidx.compose.foundation.layout.PaddingValues(horizontal = 4.dp, vertical = 8.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            data.entries.forEach { entry ->
                                QuickEntryItem(entry) {
                                    PageNav.open(context, PageRoute.SEARCH_RESULT, scope = entry.scope, query = "")
                                }
                            }
                        }
                    }
                    for (group in data.groups) {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            SectionTitle(
                                text = group.rollupLabel ?: kindLabel(group.kind),
                                trailing = {
                                    Text(
                                        "更多",
                                        color = KeeperColors.Cyan,
                                        fontSize = 11.5.sp,
                                        modifier = Modifier.clickable { PageNav.open(context, PageRoute.RECORDS) }.padding(4.dp),
                                    )
                                },
                            )
                            for (card in group.items.take(2)) {
                                MediaRowCard(
                                    card = card,
                                    onClick = { PageNav.openCard(context, card) },
                                    subtitle = kindLabel(card.kind),
                                )
                            }
                        }
                    }
                }
            }
        }
        PageBottomBar(route, syncRunning)
    }
}

@Composable
fun VideoHomeScreen(graph: KeeperAppGraph, route: PageRoute) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val syncRunning by SyncRuntime.running.collectAsState()
    val tabs = remember { listOf(TabVM("movie", "电影"), TabVM("tvseries", "剧集"), TabVM("shortVideo", "短视频")) }
    var tab by remember { mutableStateOf("movie") }
    val vm = remember(tab) { VideoHomeViewModel(graph.library, tab) }
    var tick by remember(tab) { mutableIntStateOf(0) }
    LaunchedEffect(tab) {
        vm.load()
        tick++
    }
    val state = run {
        tick
        vm.state
    }

    Column(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        KeeperTopBar(
            title = "视频",
            right = {
                Box(
                    modifier = Modifier.size(44.dp).clip(KeeperShape.Small)
                        .clickable { PageNav.open(context, PageRoute.SEARCH, scope = "video") },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(KeeperIcons.Search, contentDescription = "搜索视频", tint = KeeperColors.Text2, modifier = Modifier.size(20.dp))
                }
            },
        )
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
            verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
        ) {
            KeeperTabs(tabs = tabs, selected = tab, onSelect = { tab = it })
            PageStateBox(
                state = state,
                onRetry = {
                    scope.launch {
                        vm.load()
                        tick++
                    }
                },
                onGoSync = { context.startActivity(Intent(context, SyncCenterActivity::class.java)) },
            ) { data ->
                Column(verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3)) {
                    CarouselBlock(carousel = data.carousel, onOpen = { PageNav.openCard(context, it) })
                    if (data.items.isEmpty()) {
                        EmptyHintCard("这个分类下还没有内容")
                    } else {
                        for (card in data.items) {
                            MediaRowCard(card = card, onClick = { PageNav.openCard(context, card) }, subtitle = kindLabel(card.kind))
                        }
                    }
                    if (data.total > data.items.size) {
                        Text("共 ${data.total} 项，已显示前 ${data.items.size} 项", style = KeeperType.Tiny)
                    }
                }
            }
        }
        PageBottomBar(route, syncRunning)
    }
}

@Composable
fun SoundHomeScreen(graph: KeeperAppGraph, route: PageRoute) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val syncRunning by SyncRuntime.running.collectAsState()
    val tabs = remember {
        listOf(
            TabVM("music", "音乐"),
            TabVM("album", "专辑"),
            TabVM("audiobook", "有声书"),
            TabVM("ranking", "排行榜"),
        )
    }
    var tab by remember { mutableStateOf("music") }
    val vm = remember(tab) { SoundHomeViewModel(graph.library, tab) }
    var tick by remember(tab) { mutableIntStateOf(0) }
    LaunchedEffect(tab) {
        vm.load()
        tick++
    }
    val state = run {
        tick
        vm.state
    }

    Column(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        KeeperTopBar(
            title = "音频",
            right = {
                Box(
                    modifier = Modifier.size(44.dp).clip(KeeperShape.Small)
                        .clickable { PageNav.open(context, PageRoute.SEARCH, scope = "sound") },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(KeeperIcons.Search, contentDescription = "搜索音频", tint = KeeperColors.Text2, modifier = Modifier.size(20.dp))
                }
            },
        )
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
            verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
        ) {
            KeeperTabs(tabs = tabs, selected = tab, onSelect = { tab = it })
            PageStateBox(
                state = state,
                onRetry = {
                    scope.launch {
                        vm.load()
                        tick++
                    }
                },
                onGoSync = { context.startActivity(Intent(context, SyncCenterActivity::class.java)) },
            ) { data ->
                Column(verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3)) {
                    if (tab == "ranking") {
                        val songs = data.items.filter { it.kind == "music" }
                        val books = data.items.filter { it.kind == "audiobook" }
                        if (songs.isEmpty() && books.isEmpty()) {
                            EmptyHintCard("排行榜按本机播放次数生成，播过才会出现")
                        } else {
                            if (songs.isNotEmpty()) {
                                SectionTitle("歌曲榜")
                                for (card in songs) {
                                    MediaRowCard(card, onClick = { PageNav.openCard(context, card) }, subtitle = "音乐")
                                }
                            }
                            if (books.isNotEmpty()) {
                                SectionTitle("有声书榜")
                                for (card in books) {
                                    MediaRowCard(card, onClick = { PageNav.openCard(context, card) }, subtitle = "有声书")
                                }
                            }
                        }
                    } else {
                        CarouselBlock(carousel = data.carousel, onOpen = { PageNav.openCard(context, it) })
                        if (data.items.isEmpty()) {
                            EmptyHintCard("这个分类下还没有内容")
                        } else {
                            for (card in data.items) {
                                MediaRowCard(card = card, onClick = { PageNav.openCard(context, card) }, subtitle = kindLabel(card.kind))
                            }
                        }
                        if (data.total > data.items.size) {
                            Text("共 ${data.total} 项，已显示前 ${data.items.size} 项", style = KeeperType.Tiny)
                        }
                    }
                }
            }
        }
        PageBottomBar(route, syncRunning)
    }
}
