package com.keeper.ui.pages

import android.app.Activity
import android.content.Intent
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.keeper.library.CardVM
import com.keeper.library.PageQuery
import com.keeper.playback.PlaybackRecordEntity
import com.keeper.ui.components.KeeperCard
import com.keeper.ui.components.KeeperChip
import com.keeper.ui.components.KeeperDialog
import com.keeper.ui.components.KeeperSection
import com.keeper.ui.components.KeeperToastHost
import com.keeper.ui.components.KeeperToastKind
import com.keeper.ui.components.KeeperTopBar
import com.keeper.ui.components.rememberToastHost
import com.keeper.ui.pages.records.RecordsViewModel
import com.keeper.ui.pages.search.SearchData
import com.keeper.ui.pages.search.SearchViewModel
import com.keeper.ui.pages.searchResult.SearchResultViewModel
import com.keeper.ui.sync.SyncCenterActivity
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperIcons
import com.keeper.ui.theme.KeeperShape
import com.keeper.ui.theme.KeeperSpace
import com.keeper.ui.theme.KeeperType
import com.keeper.ui.wiring.KeeperAppGraph
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
private fun BackIcon() {
    val context = LocalContext.current
    // closePage 仅在本文件复用一个局部实现
}

private fun closeSearchPage(context: android.content.Context) {
    if (context is Activity) {
        if (context.isTaskRoot) PageNav.open(context, PageRoute.HOME) else context.finish()
    }
}

@Composable
private fun SearchInputRow(
    keyword: String,
    placeholder: String,
    onKeywordChange: (String) -> Unit,
    onSubmit: () -> Unit,
    onBack: () -> Unit,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = KeeperSpace.Page, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            modifier = Modifier.size(40.dp).clip(KeeperShape.Small).clickable(onClick = onBack),
            contentAlignment = Alignment.Center,
        ) {
            Icon(KeeperIcons.Back, contentDescription = "返回", tint = KeeperColors.Text2, modifier = Modifier.size(21.dp))
        }
        Row(
            modifier = Modifier
                .weight(1f)
                .height(42.dp)
                .clip(KeeperShape.Small)
                .background(KeeperColors.Elevated)
                .border(1.dp, KeeperColors.Line, KeeperShape.Small)
                .padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(KeeperIcons.Search, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(16.dp))
            Box(modifier = Modifier.weight(1f)) {
                if (keyword.isEmpty()) {
                    Text(placeholder, style = KeeperType.Caption, color = KeeperColors.Text3, maxLines = 1)
                }
                BasicTextField(
                    value = keyword,
                    onValueChange = onKeywordChange,
                    singleLine = true,
                    textStyle = KeeperType.Body.copy(color = KeeperColors.Text, fontSize = 13.sp),
                    cursorBrush = SolidColor(KeeperColors.Cyan),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { onSubmit() }),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (keyword.isNotEmpty()) {
                Box(
                    modifier = Modifier.size(28.dp).clip(KeeperShape.Small).clickable { onKeywordChange("") },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(KeeperIcons.Close, contentDescription = "清空", tint = KeeperColors.Text3, modifier = Modifier.size(15.dp))
                }
            }
        }
        if (trailing != null) trailing()
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SearchScreen(graph: KeeperAppGraph, scopeParam: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val vm = remember(scopeParam) { SearchViewModel(graph.search, scopeParam) }
    var tick by remember(scopeParam) { mutableIntStateOf(0) }
    var keyword by remember { mutableStateOf("") }
    var showClearConfirm by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        vm.load()
        tick++
    }
    LaunchedEffect(keyword) {
        delay(SearchViewModel.DEBOUNCE_MS)
        vm.onQueryChanged(keyword)
        tick++
    }
    val state = run {
        tick
        vm.state
    }

    fun submit(word: String = keyword) {
        val w = word.trim()
        if (w.isEmpty()) return
        scope.launch {
            vm.remember(w)
            PageNav.open(context, PageRoute.SEARCH_RESULT, query = w, scope = scopeParam)
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        SearchInputRow(
            keyword = keyword,
            placeholder = vm.placeholder,
            onKeywordChange = { keyword = it },
            onSubmit = { submit() },
            onBack = { closeSearchPage(context) },
        )
        Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(KeeperColors.Line))
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
            verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
        ) {
            when (val s = state) {
                is PageState.Loading -> PageSkeleton()
                is PageState.Error -> PageStateBox(state = s, onRetry = {
                    scope.launch {
                        vm.load()
                        tick++
                    }
                }) {}
                is PageState.Content -> {
                    val data: SearchData = s.data
                    if (keyword.isBlank()) {
                        if (data.history.isEmpty()) {
                            EmptyHintCard("输入作品名、演员或拼音首字母开始搜索；搜索只在已同步的内容里找。")
                        } else {
                            KeeperSection("搜索历史")
                            FlowRow(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                for (word in data.history) {
                                    Row(
                                        modifier = Modifier
                                            .clip(KeeperShape.Small)
                                            .background(KeeperColors.Elevated)
                                            .border(1.dp, KeeperColors.Line, KeeperShape.Small)
                                            .clickable { submit(word) }
                                            .padding(start = 9.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        Text(word, style = KeeperType.Secondary, maxLines = 1)
                                        Box(
                                            modifier = Modifier.size(22.dp).clickable {
                                                scope.launch {
                                                    vm.removeHistory(word)
                                                    tick++
                                                }
                                            },
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Icon(KeeperIcons.Close, contentDescription = "删除历史", tint = KeeperColors.Text3, modifier = Modifier.size(13.dp))
                                        }
                                    }
                                }
                            }
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                Text(
                                    "清空历史",
                                    color = KeeperColors.Text3,
                                    fontSize = 11.sp,
                                    modifier = Modifier.clickable { showClearConfirm = true }.padding(4.dp),
                                )
                            }
                        }
                    } else {
                        if (data.suggestions.isNotEmpty()) {
                            KeeperSection("搜索建议 · 最多 5 条")
                            for (card in data.suggestions) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(KeeperShape.Small)
                                        .background(KeeperColors.Elevated)
                                        .border(1.dp, KeeperColors.Line, KeeperShape.Small)
                                        .clickable { submit(card.title) }
                                        .padding(horizontal = 10.dp, vertical = 9.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Icon(KeeperIcons.Search, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(15.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(card.title, style = KeeperType.CardTitle.copy(fontSize = 13.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(kindLabel(card.kind), style = KeeperType.Tiny)
                                    }
                                    Icon(KeeperIcons.ChevronRight, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(15.dp))
                                }
                            }
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(KeeperShape.Small)
                                .background(KeeperColors.CyanSoft)
                                .border(1.dp, KeeperColors.LineCyan, KeeperShape.Small)
                                .clickable { submit() }
                                .padding(horizontal = 10.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("搜索「${keyword.trim()}」", color = KeeperColors.Cyan, fontSize = 12.5.sp, modifier = Modifier.weight(1f))
                            Icon(KeeperIcons.ChevronRight, contentDescription = null, tint = KeeperColors.Cyan, modifier = Modifier.size(16.dp))
                        }
                    }
                }
                is PageState.Empty -> EmptyHintCard(s.message)
            }
        }
    }

    KeeperDialog(
        visible = showClearConfirm,
        title = "清空搜索历史？",
        body = "只清空${PageTexts.scopeLabel(scopeParam)}下的搜索历史，不影响媒体库与播放记录。",
        confirmText = "清空",
        cancelText = "取消",
        danger = true,
        onDismiss = { showClearConfirm = false },
        onConfirm = {
            showClearConfirm = false
            scope.launch {
                vm.clearHistory()
                tick++
            }
        },
    )
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun SearchResultScreen(graph: KeeperAppGraph, queryParam: String, scopeParam: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val toastHost = rememberToastHost()
    val vm = remember { SearchResultViewModel(graph.search, scopeParam) }
    var keyword by remember { mutableStateOf(queryParam) }
    var tick by remember { mutableIntStateOf(0) }
    var selectedChip by remember { mutableStateOf<String?>(null) }
    var showSortSheet by remember { mutableStateOf(false) }
    var sortMode by remember { mutableStateOf("relevance") }
    var browseState by remember {
        mutableStateOf<PageState<Pair<List<CardVM>, Int>>>(PageState.Loading)
    }

    suspend fun loadBrowse() {
        browseState = PageState.Loading
        try {
            val page = graph.library.browse(scopeParam, null, "recent", PageQuery(limit = 100))
            browseState = PageState.Content(page.items to page.total)
        } catch (_: Exception) {
            browseState = PageState.Error(PageTexts.ERROR_HINT)
        }
    }

    LaunchedEffect(Unit) {
        if (keyword.isBlank()) loadBrowse() else vm.search(keyword)
        tick++
    }
    val state = run {
        tick
        vm.state
    }

    fun runSearch(word: String) {
        val w = word.trim()
        if (w.isEmpty()) return
        keyword = w
        selectedChip = null
        scope.launch {
            vm.remember(w)
            vm.search(w)
            tick++
        }
    }

    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
    Column(modifier = Modifier.fillMaxSize()) {
        SearchInputRow(
            keyword = keyword,
            placeholder = if (scopeParam == "video") "搜索电影、剧集、短视频…" else if (scopeParam == "sound") "搜索音乐、专辑、有声书…" else "搜索电影、剧集、音乐…",
            onKeywordChange = { keyword = it },
            onSubmit = { runSearch(keyword) },
            onBack = { closeSearchPage(context) },
            trailing = {
                Box(
                    modifier = Modifier.size(40.dp).clip(KeeperShape.Small).clickable { showSortSheet = true },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(KeeperIcons.Sort, contentDescription = "排序", tint = KeeperColors.Text2, modifier = Modifier.size(20.dp))
                }
            },
        )
        Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(KeeperColors.Line))
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
            verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
        ) {
            if (keyword.isBlank()) {
                PageStateBox(
                    state = browseState,
                    onRetry = { scope.launch { loadBrowse() } },
                    onGoSync = { context.startActivity(Intent(context, SyncCenterActivity::class.java)) },
                ) { (items, total) ->
                    Column(verticalArrangement = Arrangement.spacedBy(KeeperSpace.S2)) {
                        Text(
                            "${PageTexts.scopeLabel(scopeParam)} · 共 $total 项",
                            style = KeeperType.Tiny,
                        )
                        val sorted = sortItems(items, sortMode)
                        for (card in sorted) {
                            ResultCard(card = card, keyword = "") { PageNav.openCard(context, card) }
                        }
                    }
                }
                return@Column
            }
            when (val s = state) {
                is PageState.Loading -> PageSkeleton()
                is PageState.Empty -> Column(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 28.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(s.message, style = KeeperType.CardTitle.copy(fontSize = 14.sp))
                    for (tip in PageTexts.SEARCH_RESULT_TIPS) {
                        Text("· $tip", style = KeeperType.Caption)
                    }
                }
                is PageState.Error -> Column(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(s.message, style = KeeperType.Secondary)
                    KeeperButtonRetry {
                        scope.launch {
                            vm.retry()
                            tick++
                        }
                    }
                }
                is PageState.Content -> {
                    val data = s.data
                    if (data.showCount) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                "找到 ${data.total} 个结果 · ${data.scopeLabel}",
                                style = KeeperType.Caption,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                sortLabel(sortMode),
                                style = KeeperType.Tiny,
                                color = KeeperColors.Cyan,
                                modifier = Modifier.clickable { showSortSheet = true }.padding(4.dp),
                            )
                        }
                        if (data.chips.isNotEmpty()) {
                            Row(
                                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                KeeperChip(
                                    text = "全部 ${data.items.size}",
                                    selected = selectedChip == null,
                                    onClick = { selectedChip = null },
                                )
                                for (chip in data.chips) {
                                    KeeperChip(
                                        text = "${kindLabel(chip.kind)} ${chip.count}",
                                        selected = selectedChip == chip.kind,
                                        onClick = { selectedChip = chip.kind },
                                    )
                                }
                            }
                        }
                    }
                    val visible = sortItems(data.items.filter { selectedChip == null || it.kind == selectedChip }, sortMode)
                    Column(verticalArrangement = Arrangement.spacedBy(KeeperSpace.S2)) {
                        for (card in visible) {
                            ResultCard(card = card, keyword = data.keyword) { PageNav.openCard(context, card) }
                        }
                    }
                    if (data.hasMore) {
                        KeeperButtonRetry(text = "加载更多") {
                            scope.launch {
                                vm.search(data.keyword, PageQuery(offset = data.items.size))
                                tick++
                            }
                        }
                    }
                }
            }
        }
    }

    KeeperToastHost(
        state = toastHost,
        modifier = Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 6.dp),
    )
    KeeperDialog(
        visible = showSortSheet,
        title = "排序方式",
        body = "当前：${sortLabel(sortMode)}\n相关度保留搜索原始顺序；名称按标题排序；最近添加使用默认入库顺序。",
        confirmText = "按名称",
        cancelText = "相关度",
        onDismiss = {
            showSortSheet = false
            sortMode = "relevance"
        },
        onConfirm = {
            showSortSheet = false
            sortMode = "name"
        },
    )
    }
}

@Composable
private fun KeeperButtonRetry(text: String = PageTexts.RETRY, onClick: () -> Unit) {
    com.keeper.ui.components.KeeperButton(
        text = text,
        onClick = onClick,
        style = com.keeper.ui.components.KeeperButtonStyle.OUTLINE,
        height = 40.dp,
    )
}

private fun sortLabel(mode: String): String = when (mode) {
    "name" -> "按名称"
    else -> "按相关度"
}

private fun sortItems(items: List<CardVM>, mode: String): List<CardVM> =
    if (mode == "name") items.sortedBy { it.title } else items

@Composable
private fun ResultCard(card: CardVM, keyword: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(KeeperShape.Small)
            .background(KeeperColors.Elevated)
            .border(1.dp, KeeperColors.Line, KeeperShape.Small)
            .clickable(onClick = onClick)
            .padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        PosterBox(title = card.title, modifier = Modifier.size(width = 96.dp, height = 54.dp), shape = KeeperShape.Small)
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(highlightTitle(card, keyword), style = KeeperType.CardTitle.copy(fontSize = 13.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(kindLabel(card.kind), style = KeeperType.Tiny)
        }
        Icon(KeeperIcons.ChevronRight, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(16.dp))
    }
}

private fun highlightTitle(card: CardVM, keyword: String): AnnotatedString {
    val title = card.title
    if (card.highlights.isEmpty()) {
        val idx = title.indexOf(keyword, ignoreCase = true)
        return if (keyword.isNotBlank() && idx >= 0) {
            buildAnnotatedString {
                append(title)
                addStyle(SpanStyle(color = KeeperColors.Cyan, fontWeight = FontWeight.Bold), idx, idx + keyword.length)
            }
        } else {
            AnnotatedString(title)
        }
    }
    return buildAnnotatedString {
        append(title)
        for (range in card.highlights) {
            val start = range.start.coerceIn(0, title.length)
            val end = range.end.coerceIn(start, title.length)
            addStyle(SpanStyle(color = KeeperColors.Cyan, fontWeight = FontWeight.Bold), start, end)
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun RecordsScreen(graph: KeeperAppGraph) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val toastHost = rememberToastHost()
    val vm = remember { RecordsViewModel(graph.playback, scope = "all") }
    var tick by remember { mutableIntStateOf(0) }
    var filter by remember { mutableStateOf("all") }
    var cards by remember { mutableStateOf<Map<String, CardVM?>>(emptyMap()) }
    var showClearConfirm by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        vm.load()
        tick++
    }
    val state = run {
        tick
        vm.state
    }
    LaunchedEffect(state) {
        if (state is PageState.Content) {
            val items = state.data.items.filter { it.ipId !in cards }
            if (items.isNotEmpty()) {
                val resolved = items.associate { it.ipId to graph.library.ipCard(it.ipId) }
                cards = cards + resolved
            }
        }
    }

    fun closeRecordPage() {
        closeSearchPage(context)
    }

    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        Column(modifier = Modifier.fillMaxSize()) {
            KeeperTopBar(
                title = "播放记录",
                onBack = { closeRecordPage() },
                right = {
                    val hasData = state is PageState.Content
                    Text(
                        "清空全部",
                        color = if (hasData) KeeperColors.Red else KeeperColors.Text3.copy(alpha = 0.4f),
                        fontSize = 12.sp,
                        modifier = Modifier
                            .clickable(enabled = hasData) { showClearConfirm = true }
                            .padding(horizontal = 6.dp, vertical = 8.dp),
                    )
                },
            )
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
                    onGoSync = { context.startActivity(Intent(context, SyncCenterActivity::class.java)) },
                ) { data ->
                    Column(verticalArrangement = Arrangement.spacedBy(KeeperSpace.S2)) {
                        val kinds = listOf("all", "movie", "episode", "shortVideo", "music", "audiobook", "album")
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            for (kind in kinds) {
                                KeeperChip(
                                    text = if (kind == "all") "全部" else kindLabel(kind),
                                    selected = filter == kind,
                                    onClick = { filter = kind },
                                )
                            }
                        }
                        Text("长按某条记录可删除（只删记录，不动文件）", style = KeeperType.Tiny)
                        val visible = data.items.filter { row ->
                            filter == "all" || cards[row.ipId]?.kind == filter
                        }
                        if (visible.isEmpty()) {
                            EmptyHintCard("这个分类下还没有播放记录")
                        } else {
                            for (row in visible) {
                                RecordRow(
                                    row = row,
                                    card = cards[row.ipId],
                                    onClick = {
                                        val card = cards[row.ipId]
                                        if (card != null) PageNav.openCard(context, card)
                                    },
                                    onLongClick = {
                                        scope.launch {
                                            vm.delete(row.ipId)
                                            tick++
                                            toastHost.show(RecordsViewModel.DELETE_TOAST, KeeperToastKind.SUCCESS)
                                        }
                                    },
                                )
                            }
                        }
                        data.footer?.let { footer ->
                            Text(footer, style = KeeperType.Tiny, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
                        }
                    }
                }
            }
        }
        KeeperToastHost(state = toastHost, modifier = Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 6.dp))
        KeeperDialog(
            visible = showClearConfirm,
            title = "清空全部播放记录？",
            body = "只删除本机播放记录，不删除媒体文件；清空后首页的播放记录区也会消失。",
            confirmText = "清空",
            cancelText = "取消",
            danger = true,
            onDismiss = { showClearConfirm = false },
            onConfirm = {
                showClearConfirm = false
                scope.launch {
                    vm.clearAll()
                    tick++
                    toastHost.show("已清空全部播放记录", KeeperToastKind.SUCCESS)
                }
            },
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun RecordRow(
    row: PlaybackRecordEntity,
    card: CardVM?,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
) {
    val title = card?.title ?: row.ipId
    val fraction = if (row.durationMs > 0) (row.positionMs.toFloat() / row.durationMs).coerceIn(0f, 1f) else 0f
    val progressText = when {
        row.finished == 1 -> "已看完"
        row.durationMs > 0 -> "看到 ${(fraction * 100).toInt()}%"
        else -> "上次看到 ${formatPlayTime(row.positionMs)}"
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(KeeperShape.Small)
            .background(KeeperColors.Elevated)
            .border(1.dp, KeeperColors.Line, KeeperShape.Small)
            .combinedClickable(onClick = onClick, onLongClick = onLongClick)
            .padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(modifier = Modifier.size(width = 96.dp, height = 54.dp)) {
            PosterBox(title = title, modifier = Modifier.fillMaxSize(), shape = KeeperShape.Small)
            if (row.durationMs > 0) {
                Box(
                    modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color(0x4DFFFFFF)),
                ) {
                    Box(modifier = Modifier.fillMaxWidth(fraction).height(3.dp).background(KeeperColors.Cyan))
                }
            }
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, style = KeeperType.CardTitle.copy(fontSize = 13.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                "${kindLabel(card?.kind ?: "")} · $progressText",
                style = KeeperType.Tiny,
                color = if (row.finished == 1) KeeperColors.Green.copy(alpha = 0.85f) else KeeperColors.Text3,
            )
        }
        Icon(KeeperIcons.ChevronRight, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(16.dp))
    }
}
