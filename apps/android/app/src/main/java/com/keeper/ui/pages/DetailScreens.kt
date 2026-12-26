package com.keeper.ui.pages

import android.app.Activity
import android.content.Intent
import android.content.pm.ActivityInfo
import android.view.SurfaceView
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.keeper.library.CardVM
import com.keeper.library.CastVM
import com.keeper.library.DetailPageData
import com.keeper.player.BlockReason
import com.keeper.player.OpenResult
import com.keeper.player.PlayerUiState
import com.keeper.ui.components.KeeperBanner
import com.keeper.ui.components.KeeperButton
import com.keeper.ui.components.KeeperButtonStyle
import com.keeper.ui.components.KeeperCard
import com.keeper.ui.components.KeeperChip
import com.keeper.ui.components.KeeperDialog
import com.keeper.ui.components.KeeperProgressBar
import com.keeper.ui.components.KeeperSection
import com.keeper.ui.components.KeeperTopBar
import com.keeper.ui.components.KeeperToastHost
import com.keeper.ui.components.KeeperToastKind
import com.keeper.ui.components.rememberToastHost
import com.keeper.ui.pages.album.AlbumViewModel
import com.keeper.ui.pages.soundDetail.SoundDetailViewModel
import com.keeper.ui.pages.videoDetail.VideoDetailViewModel
import com.keeper.ui.sync.SyncCenterActivity
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperIcons
import com.keeper.ui.theme.KeeperShape
import com.keeper.ui.theme.KeeperSpace
import com.keeper.ui.theme.KeeperType
import com.keeper.ui.wiring.KeeperAppGraph
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private fun closePage(context: android.content.Context) {
    if (context is Activity) {
        if (context.isTaskRoot) PageNav.open(context, PageRoute.HOME) else context.finish()
    }
}

@Composable
private fun VideoDetailScreen(graph: KeeperAppGraph, ipId: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val toastHost = rememberToastHost()
    val vm = remember(ipId) {
        VideoDetailViewModel(graph.library, graph.player, ipId, uriForPath = graph::mediaUri)
    }
    var tick by remember(ipId) { mutableIntStateOf(0) }
    var blocked by remember { mutableStateOf<BlockReason?>(null) }
    var fullscreen by remember { mutableStateOf(false) }
    var frame by remember { mutableIntStateOf(0) }
    var showSubtitleHint by remember { mutableStateOf(false) }
    var mobileDataHint by remember { mutableStateOf(false) }

    LaunchedEffect(ipId) {
        graph.player.attachVideoSurface(null)
        vm.load()
        tick++
        if (vm.store.lastData == null) return@LaunchedEffect
        when (val res = vm.play()) {
            is OpenResult.Blocked -> blocked = res.reason
            else -> Unit
        }
    }
    LaunchedEffect(ipId) {
        while (true) {
            delay(1000)
            val dur = graph.player.durationMs
            if (dur > 0) graph.playback.recordProgress(ipId, graph.player.positionMs, dur, ipId)
        }
    }
    DisposableEffect(ipId) {
        onDispose {
            val dur = graph.player.durationMs
            if (dur > 0) {
                kotlinx.coroutines.runBlocking { graph.playback.onExit(ipId, graph.player.positionMs, dur, ipId) }
            }
            graph.player.attachVideoSurface(null)
        }
    }
    LaunchedEffect(Unit) {
        while (true) {
            delay(300)
            frame++
        }
    }
    val state = run {
        tick
        frame
        vm.state
    }

    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        Column(modifier = Modifier.fillMaxSize()) {
            KeeperTopBar(title = "视频详情", onBack = { closePage(context) })
            Column(
                modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(16f / 9f)
                        .background(Color.Black),
                ) {
                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { ctx ->
                            SurfaceView(ctx).also { graph.player.attachVideoSurface(it) }
                        },
                    )
                    VideoControlsOverlay(
                        graph = graph,
                        playing = graph.player.isPlaying,
                        positionMs = graph.player.positionMs,
                        durationMs = graph.player.durationMs,
                        state = graph.player.state,
                        fullscreen = fullscreen,
                        onRetry = { scope.launch { graph.player.retry() } },
                        onToggleFullscreen = {
                            fullscreen = !fullscreen
                            (context as? Activity)?.requestedOrientation =
                                if (fullscreen) ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                        },
                        onOpenSubtitle = { showSubtitleHint = true },
                    )
                }
                Column(
                    modifier = Modifier.padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
                    verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
                ) {
                    PageStateBox(
                        state = state,
                        onRetry = {
                            scope.launch {
                                vm.load()
                                tick++
                            }
                        },
                    ) { detail ->
                        DetailInfoBody(graph = graph, detail = detail, currentId = ipId, isVideo = true)
                    }
                }
            }
        }
        KeeperToastHost(
            state = toastHost,
            modifier = Modifier.align(Alignment.TopCenter).padding(top = 52.dp),
        )
        KeeperDialog(
            visible = blocked != null,
            title = "无法播放",
            body = blocked?.message ?: "当前无法播放这个视频",
            confirmText = "去同步",
            cancelText = "返回",
            onDismiss = { blocked = null },
            onConfirm = {
                blocked = null
                context.startActivity(Intent(context, SyncCenterActivity::class.java))
            },
        )
        KeeperDialog(
            visible = showSubtitleHint,
            title = "字幕",
            body = "本片暂无可选字幕轨；后续同步到字幕文件后可在此切换外挂字幕。",
            confirmText = "知道了",
            onConfirm = { showSubtitleHint = false },
        )
    }
}

@Composable
private fun VideoControlsOverlay(
    graph: KeeperAppGraph,
    playing: Boolean,
    positionMs: Long,
    durationMs: Long,
    state: PlayerUiState,
    fullscreen: Boolean,
    onRetry: () -> Unit,
    onToggleFullscreen: () -> Unit,
    onOpenSubtitle: () -> Unit,
) {
    val fraction = if (durationMs > 0) (positionMs.toFloat() / durationMs).coerceIn(0f, 1f) else 0f
    Box(modifier = Modifier.fillMaxSize()) {
        when (state) {
            is PlayerUiState.Preparing -> Text(
                "加载中…",
                color = Color.White.copy(alpha = 0.75f),
                fontSize = 12.sp,
                modifier = Modifier.align(Alignment.Center),
            )
            is PlayerUiState.Failed -> Column(
                modifier = Modifier.align(Alignment.Center),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("播放失败", color = KeeperColors.Red, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                Text("文件可能已删除本地副本或尚未同步，去同步中心恢复后再试", color = Color.White.copy(alpha = 0.7f), fontSize = 11.sp, maxLines = 2)
                KeeperButton("重试", onClick = onRetry, style = KeeperButtonStyle.OUTLINE, height = 36.dp)
            }
            else -> Unit
        }
        Column(
            modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            BoxWithConstraints(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(18.dp)
                    .pointerInput(durationMs) {
                        detectTapGestures { offset ->
                            if (durationMs > 0 && size.width > 0) {
                                graph.player.seekTo((offset.x / size.width * durationMs).toLong())
                            }
                        }
                    },
                contentAlignment = Alignment.Center,
            ) {
                Box(modifier = Modifier.fillMaxWidth().height(3.dp).background(Color(0x66FFFFFF))) {
                    Box(modifier = Modifier.fillMaxWidth(fraction).height(3.dp).background(KeeperColors.Cyan))
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(formatPlayTime(positionMs), color = Color.White, fontSize = 10.5.sp)
                Text("/", color = Color.White.copy(alpha = 0.5f), fontSize = 10.5.sp)
                Text(formatPlayTime(durationMs), color = Color.White.copy(alpha = 0.7f), fontSize = 10.5.sp)
                Spacer(Modifier.weight(1f))
                IconControl(KeeperIcons.Subtitle, "字幕", onOpenSubtitle)
                IconControl(
                    if (playing) KeeperIcons.Pause else KeeperIcons.Play,
                    if (playing) "暂停" else "播放",
                ) {
                    if (playing) graph.player.pause() else graph.player.resume()
                }
                IconControl(
                    if (fullscreen) KeeperIcons.Close else KeeperIcons.Fullscreen,
                    if (fullscreen) "退出全屏" else "全屏",
                    onToggleFullscreen,
                )
            }
        }
    }
}

@Composable
private fun IconControl(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .size(34.dp)
            .clip(KeeperShape.Small)
            .background(Color(0x66000000))
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = label, tint = Color.White, modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun DetailInfoBody(graph: KeeperAppGraph, detail: DetailPageData, currentId: String, isVideo: Boolean) {
    val context = LocalContext.current
    var activeTab by remember(detail.id) { mutableStateOf(detail.tabs.firstOrNull()?.key ?: "") }
    Column(verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3)) {
        Text(detail.hero.title, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = KeeperColors.Text)
        Text(
            listOfNotNull(kindLabel(detail.hero.kind), detail.metaLine.takeIf { it.isNotBlank() }).joinToString(" · "),
            style = KeeperType.Secondary,
        )
        detail.overview?.let { overview ->
            Text(overview, style = KeeperType.Body2, lineHeight = 20.sp)
        }
        if (detail.tabs.isNotEmpty()) {
            KeeperTabs(tabs = detail.tabs, selected = activeTab, onSelect = { activeTab = it })
            if (activeTab == detail.tabs.first().key) {
                if (detail.list.isEmpty()) {
                    EmptyHintCard("还没有可播放的分集")
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        detail.list.forEachIndexed { index, card ->
                            val current = card.id == currentId
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(KeeperShape.Small)
                                    .background(if (current) KeeperColors.CyanSoft else KeeperColors.Elevated)
                                    .border(1.dp, if (current) KeeperColors.LineCyan else KeeperColors.Line, KeeperShape.Small)
                                    .clickable(enabled = !current) {
                                        if (isVideo) PageNav.open(context, PageRoute.VIDEO_DETAIL, ipId = card.id)
                                        else PageNav.openCard(context, card)
                                    }
                                    .padding(horizontal = 10.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text(
                                    "%02d".format(index + 1),
                                    color = if (current) KeeperColors.Cyan else KeeperColors.Text3,
                                    fontSize = 11.5.sp,
                                )
                                Text(
                                    card.title,
                                    style = KeeperType.CardTitle.copy(fontSize = 12.5.sp, color = if (current) KeeperColors.Cyan else KeeperColors.Text),
                                    modifier = Modifier.weight(1f),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (current) Text(if (graph.player.isPlaying) "正在播放" else "当前", color = KeeperColors.Cyan, fontSize = 10.5.sp)
                            }
                        }
                    }
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (detail.directors.isNotEmpty()) {
                        KeeperSection("导演")
                        Text(detail.directors.joinToString(" / "), style = KeeperType.Body2)
                    }
                    if (detail.cast.isNotEmpty()) {
                        KeeperSection("出演")
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            for (cast in detail.cast) {
                                val line = cast.line()
                                if (line.isNotBlank()) Text(line, style = KeeperType.Body2)
                            }
                        }
                    }
                    if (detail.directors.isEmpty() && detail.cast.isEmpty()) {
                        EmptyHintCard("暂无更多本集信息")
                    }
                }
            }
        }
        for (section in detail.sections) {
            KeeperSection(section.title)
            for (card in section.rows) {
                MediaRowCard(card = card, onClick = { PageNav.openCard(context, card) }, subtitle = kindLabel(card.kind))
            }
        }
        if (detail.directors.isNotEmpty() && detail.tabs.isEmpty()) {
            KeeperSection("导演")
            Text(detail.directors.joinToString(" / "), style = KeeperType.Body2)
        }
        if (detail.cast.isNotEmpty() && detail.tabs.isEmpty()) {
            KeeperSection("出演")
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                for (cast in detail.cast) {
                    val line = cast.line()
                    if (line.isNotBlank()) Text(line, style = KeeperType.Body2)
                }
            }
        }
        Spacer(Modifier.height(KeeperSpace.S4))
    }
}

@Composable
private fun SoundDetailScreen(graph: KeeperAppGraph, ipId: String, audiobookHint: Boolean) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val vm = remember(ipId) {
        SoundDetailViewModel(
            library = graph.library,
            player = graph.player,
            ipId = ipId,
            audiobook = audiobookHint,
            uriForPath = graph::mediaUri,
        )
    }
    var tick by remember(ipId) { mutableIntStateOf(0) }
    var blocked by remember { mutableStateOf<BlockReason?>(null) }
    var frame by remember { mutableIntStateOf(0) }
    var showLyrics by remember { mutableStateOf(false) }

    LaunchedEffect(ipId) {
        graph.player.attachVideoSurface(null)
        vm.load()
        tick++
        if (vm.store.lastData == null) return@LaunchedEffect
        when (val res = vm.play()) {
            is OpenResult.Blocked -> blocked = res.reason
            else -> Unit
        }
    }
    LaunchedEffect(ipId) {
        while (true) {
            delay(1000)
            val dur = graph.player.durationMs
            if (dur > 0) graph.playback.recordProgress(ipId, graph.player.positionMs, dur, ipId)
        }
    }
    DisposableEffect(ipId) {
        onDispose {
            val dur = graph.player.durationMs
            if (dur > 0) {
                kotlinx.coroutines.runBlocking { graph.playback.onExit(ipId, graph.player.positionMs, dur, ipId) }
            }
        }
    }
    LaunchedEffect(Unit) {
        while (true) {
            delay(300)
            frame++
        }
    }
    val state = run {
        tick
        frame
        vm.state
    }
    val playing = graph.player.isPlaying
    val positionMs = graph.player.positionMs
    val durationMs = graph.player.durationMs
    val fraction = if (durationMs > 0) (positionMs.toFloat() / durationMs).coerceIn(0f, 1f) else 0f

    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        Column(modifier = Modifier.fillMaxSize()) {
            KeeperTopBar(title = "正在播放", onBack = { closePage(context) })
            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S4),
                verticalArrangement = Arrangement.spacedBy(KeeperSpace.S4),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                PageStateBox(
                    state = state,
                    onRetry = {
                        scope.launch {
                            vm.load()
                            tick++
                        }
                    },
                ) { detail ->
                    val audiobook = audiobookHint || detail.hero.kind == "audiobook"
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
                    ) {
                        val transition = if (!audiobook && playing) {
                            androidx.compose.animation.core.rememberInfiniteTransition(label = "coverSpin")
                        } else {
                            null
                        }
                        val angle = if (transition != null) {
                            val value by transition.animateFloat(
                                initialValue = 0f,
                                targetValue = 360f,
                                animationSpec = androidx.compose.animation.core.infiniteRepeatable(
                                    animation = androidx.compose.animation.core.tween(12000, easing = androidx.compose.animation.core.LinearEasing),
                                    repeatMode = androidx.compose.animation.core.RepeatMode.Restart,
                                ),
                                label = "coverAngle",
                            )
                            value
                        } else {
                            0f
                        }
                        PosterBox(
                            title = detail.hero.title,
                            modifier = Modifier
                                .size(230.dp)
                                .graphicsLayer { rotationZ = angle },
                            shape = KeeperShape.Medium,
                        )
                        Text(
                            detail.hero.title,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = KeeperColors.Text,
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.clickable { showLyrics = !showLyrics },
                        )
                        Text(
                            listOfNotNull(kindLabel(detail.hero.kind), detail.metaLine.takeIf { it.isNotBlank() }).joinToString(" · "),
                            style = KeeperType.Secondary,
                        )
                        if (showLyrics) {
                            EmptyHintCard("暂无歌词")
                        }
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            BoxWithConstraints(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(22.dp)
                                    .pointerInput(durationMs) {
                                        detectTapGestures { offset ->
                                            if (durationMs > 0 && size.width > 0) {
                                                graph.player.seekTo((offset.x / size.width * durationMs).toLong())
                                            }
                                        }
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                Box(modifier = Modifier.fillMaxWidth().height(4.dp).background(Color(0x14FFFFFF))) {
                                    Box(modifier = Modifier.fillMaxWidth(fraction).height(4.dp).background(KeeperColors.Cyan))
                                }
                            }
                            Row(modifier = Modifier.fillMaxWidth()) {
                                Text(formatPlayTime(positionMs), style = KeeperType.Tiny)
                                Spacer(Modifier.weight(1f))
                                Text(formatPlayTime(durationMs), style = KeeperType.Tiny)
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceEvenly,
                        ) {
                            IconControl(KeeperIcons.Rewind10, "后退 10 秒") {
                                graph.player.seekTo(positionMs - 10_000)
                            }
                            Box(
                                modifier = Modifier
                                    .size(58.dp)
                                    .clip(KeeperShape.Small)
                                    .background(KeeperColors.Red)
                                    .clickable { if (playing) graph.player.pause() else graph.player.resume() },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    if (playing) KeeperIcons.Pause else KeeperIcons.Play,
                                    contentDescription = if (playing) "暂停" else "继续",
                                    tint = Color.White,
                                    modifier = Modifier.size(28.dp),
                                )
                            }
                            IconControl(KeeperIcons.Forward10, "前进 10 秒") {
                                graph.player.seekTo(positionMs + 10_000)
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center,
                        ) {
                            if (audiobook) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    for (level in com.keeper.player.SpeedState.AUDIOBOOK_LEVELS) {
                                        val active = kotlin.math.abs(graph.player.speed - level) < 0.01f
                                        KeeperChip(
                                            text = levelLabel(level),
                                            selected = active,
                                            onClick = { vm.selectSpeed(level); frame++ },
                                        )
                                    }
                                }
                            } else {
                                KeeperChip(
                                    text = "倍速 ${levelLabel(graph.player.speed)}",
                                    selected = false,
                                    onClick = {
                                        val next = vm.screen.speed.next()
                                        vm.selectSpeed(next)
                                        frame++
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
        KeeperDialog(
            visible = blocked != null,
            title = "无法播放",
            body = blocked?.message ?: "当前无法播放这个音频",
            confirmText = "去同步",
            cancelText = "返回",
            onDismiss = { blocked = null },
            onConfirm = {
                blocked = null
                context.startActivity(Intent(context, SyncCenterActivity::class.java))
            },
        )
    }
}

private fun levelLabel(level: Float): String {
    val v = level * 100
    return if (v % 10f == 0f) "${level.toInt()}×" else "${"%.2f".format(level).trimEnd('0').trimEnd('.')}×"
}

@Composable
private fun AlbumScreen(graph: KeeperAppGraph, albumId: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val vm = remember(albumId) { AlbumViewModel(graph.library, albumId) }
    var tick by remember(albumId) { mutableIntStateOf(0) }
    var segment by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(albumId) {
        vm.load()
        tick++
    }
    val state = run {
        tick
        vm.state
    }

    Column(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        KeeperTopBar(title = "专辑", onBack = { closePage(context) })
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
            verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
        ) {
            PageStateBox(
                state = state,
                onRetry = {
                    scope.launch {
                        vm.load()
                        tick++
                    }
                },
            ) { data ->
                Column(verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        PosterBox(title = data.hero.title, modifier = Modifier.size(112.dp), shape = KeeperShape.Medium)
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(data.hero.title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = KeeperColors.Text)
                            Text("${kindLabel(data.hero.kind)} · ${data.items.size} 项", style = KeeperType.Secondary)
                            Text("点下方条目播放", style = KeeperType.Tiny)
                        }
                    }
                    if (data.segments.isNotEmpty()) {
                        val activeSegment = segment ?: data.segments.first().key
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (tab in data.segments) {
                                KeeperChip(text = tab.label, selected = tab.key == activeSegment, onClick = { segment = tab.key })
                            }
                        }
                    }
                    val activeSegment = segment ?: data.segments.firstOrNull()?.key
                    val visibleItems: List<CardVM> = if (activeSegment == null) {
                        data.items
                    } else {
                        val start = activeSegment.substringAfter("segment:").toIntOrNull() ?: 1
                        data.items.drop(start - 1).take(50)
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        visibleItems.forEachIndexed { index, card ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(KeeperShape.Small)
                                    .background(KeeperColors.Elevated)
                                    .border(1.dp, KeeperColors.Line, KeeperShape.Small)
                                    .clickable { PageNav.openCard(context, card) }
                                    .padding(horizontal = 10.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text(
                                    "%02d".format(index + 1 + ((activeSegment?.substringAfter("segment:")?.toIntOrNull() ?: 1) - 1)),
                                    color = KeeperColors.Text3,
                                    fontSize = 11.5.sp,
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        card.title,
                                        style = KeeperType.CardTitle.copy(fontSize = 12.5.sp),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(kindLabel(card.kind), style = KeeperType.Tiny)
                                }
                                Icon(KeeperIcons.ChevronRight, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(15.dp))
                            }
                        }
                    }
                    if (data.segments.isNotEmpty()) {
                        Text("共 ${data.items.size} 项，每段最多 50 项", style = KeeperType.Tiny)
                    }
                }
            }
        }
    }
}

@Composable
fun SoundDetailRoute(graph: KeeperAppGraph, ipId: String, audiobook: Boolean) {
    SoundDetailScreen(graph = graph, ipId = ipId, audiobookHint = audiobook)
}

@Composable
fun VideoDetailRoute(graph: KeeperAppGraph, ipId: String) {
    VideoDetailScreen(graph = graph, ipId = ipId)
}

@Composable
fun AlbumRoute(graph: KeeperAppGraph, albumId: String) {
    AlbumScreen(graph = graph, albumId = albumId)
}
