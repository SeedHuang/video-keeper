package com.keeper.ui.pages

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CutCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.keeper.library.CardVM
import com.keeper.library.CarouselVM
import com.keeper.library.IconButtonVM
import com.keeper.library.TabVM
import com.keeper.ui.components.KeeperBottomNav
import com.keeper.ui.components.KeeperButton
import com.keeper.ui.components.KeeperButtonStyle
import com.keeper.ui.components.KeeperCard
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperIcons
import com.keeper.ui.theme.KeeperShape
import com.keeper.ui.theme.KeeperSpace
import com.keeper.ui.theme.KeeperType
import kotlinx.coroutines.delay

private val POSTER_PALETTES = listOf(
    listOf(Color(0xFF1B3A4B), Color(0xFF0E1B2A)),
    listOf(Color(0xFF3A1E2B), Color(0xFF1A0F18)),
    listOf(Color(0xFF2C2340), Color(0xFF120E1E)),
    listOf(Color(0xFF1E3326), Color(0xFF0D1712)),
    listOf(Color(0xFF3A2D1A), Color(0xFF1B140B)),
)

/** 封面占位：不依赖图片加载库，按标题稳定配色 + 首字，离线也能看 */
@Composable
fun PosterBox(
    title: String,
    modifier: Modifier = Modifier,
    shape: CutCornerShape = KeeperShape.Small,
    showLetter: Boolean = true,
) {
    val palette = remember(title) { POSTER_PALETTES[(title.hashCode() and 0x7fffffff) % POSTER_PALETTES.size] }
    Box(
        modifier = modifier
            .clip(shape)
            .background(Brush.linearGradient(palette)),
        contentAlignment = Alignment.Center,
    ) {
        if (showLetter) {
            Text(
                title.take(1),
                color = Color.White.copy(alpha = 0.22f),
                fontSize = 26.sp,
                fontWeight = FontWeight.Bold,
            )
        }
    }
}

@Composable
fun PageSkeleton(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxWidth().padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(modifier = Modifier.fillMaxWidth().height(150.dp).clip(KeeperShape.Medium).background(Color(0x12FFFFFF)))
        repeat(3) {
            Row(
                modifier = Modifier.fillMaxWidth().clip(KeeperShape.Small).background(Color(0x0CFFFFFF)).padding(8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(modifier = Modifier.size(width = 96.dp, height = 54.dp).clip(KeeperShape.Small).background(Color(0x14FFFFFF)))
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(modifier = Modifier.fillMaxWidth().height(13.dp).clip(KeeperShape.Small).background(Color(0x14FFFFFF)))
                    Box(modifier = Modifier.fillMaxWidth(0.6f).height(10.dp).clip(KeeperShape.Small).background(Color(0x0EFFFFFF)))
                }
            }
        }
    }
}

@Composable
fun <T> PageStateBox(
    state: PageState<T>,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    onGoSync: (() -> Unit)? = null,
    content: @Composable (T) -> Unit,
) {
    when (state) {
        is PageState.Loading -> PageSkeleton(modifier)
        is PageState.Empty -> Column(
            modifier = modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(KeeperIcons.Group, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(30.dp))
            Text(state.message, style = KeeperType.Secondary, textAlign = TextAlign.Center)
            if (onGoSync != null) {
                KeeperButton("去同步", onClick = onGoSync, style = KeeperButtonStyle.OUTLINE, height = 40.dp)
            }
        }
        is PageState.Error -> Column(
            modifier = modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 40.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(state.message, style = KeeperType.Secondary, textAlign = TextAlign.Center)
            if (state.retryable) {
                KeeperButton(PageTexts.RETRY, onClick = onRetry, style = KeeperButtonStyle.OUTLINE, height = 40.dp)
            }
        }
        is PageState.Content -> content(state.data)
    }
}

@Composable
fun KeeperTabs(tabs: List<TabVM>, selected: String, onSelect: (String) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier = modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        for (tab in tabs) {
            val active = tab.key == selected
            Column(
                modifier = Modifier.clickable { onSelect(tab.key) }.padding(vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    tab.label,
                    color = if (active) KeeperColors.Text else KeeperColors.Text3,
                    fontSize = 12.5.sp,
                    fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                )
                Spacer(Modifier.height(4.dp))
                Box(
                    modifier = Modifier
                        .width(18.dp)
                        .height(2.dp)
                        .background(if (active) KeeperColors.Cyan else Color.Transparent),
                )
            }
        }
    }
}

@Composable
fun RowScope.QuickEntryItem(entry: IconButtonVM, onClick: () -> Unit) {
    val icon = quickIcon(entry.scope)
    Column(
        modifier = Modifier
            .weight(1f)
            .clip(KeeperShape.Small)
            .clickable(enabled = entry.enabled, onClick = onClick)
            .padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Box(contentAlignment = Alignment.TopEnd) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(KeeperShape.Small)
                    .background(if (entry.enabled) KeeperColors.CyanSoft else Color(0x0AFFFFFF))
                    .border(1.dp, if (entry.enabled) KeeperColors.LineCyan else KeeperColors.Line, KeeperShape.Small),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    icon,
                    contentDescription = entry.label,
                    tint = if (entry.enabled) KeeperColors.Cyan else KeeperColors.IconDisabled,
                    modifier = Modifier.size(19.dp),
                )
            }
            if (entry.badgeText != null) {
                Box(
                    modifier = Modifier
                        .clip(KeeperShape.Small)
                        .background(KeeperColors.Red)
                        .padding(horizontal = 3.dp, vertical = 1.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(entry.badgeText, color = Color.White, fontSize = 8.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                }
            }
        }
        Text(
            entry.label,
            color = if (entry.enabled) KeeperColors.Text2 else KeeperColors.Text3.copy(alpha = 0.5f),
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

fun quickIcon(scope: String): ImageVector {
    val s = scope.lowercase()
    return when {
        s.contains("movie") || s.contains("film") -> KeeperIcons.Movie
        s.contains("episode") || s.contains("series") || s.contains("tv") || s.contains("drama") -> KeeperIcons.Series
        s.contains("short") -> KeeperIcons.Short
        s.contains("album") -> KeeperIcons.Album
        s.contains("audiobook") -> KeeperIcons.Audiobook
        s.contains("music") || s.contains("song") -> KeeperIcons.Music
        s.contains("video") -> KeeperIcons.Video
        else -> KeeperIcons.Group
    }
}

fun kindIcon(kind: String): ImageVector = when (kind) {
    "movie" -> KeeperIcons.Movie
    "episode", "season", "tvseries" -> KeeperIcons.Series
    "shortVideo" -> KeeperIcons.Short
    "music" -> KeeperIcons.Music
    "audiobook" -> KeeperIcons.Audiobook
    "album" -> KeeperIcons.Album
    else -> KeeperIcons.Video
}

fun kindLabel(kind: String): String = when (kind) {
    "movie" -> "电影"
    "episode" -> "剧集"
    "season" -> "剧集"
    "shortVideo" -> "短视频"
    "music" -> "音乐"
    "audiobook" -> "有声书"
    "album" -> "专辑"
    else -> "作品"
}

@Composable
fun CarouselBlock(carousel: CarouselVM, onOpen: (CardVM) -> Unit, modifier: Modifier = Modifier) {
    if (carousel.items.isEmpty()) return
    var index by remember(carousel.items) { mutableIntStateOf(0) }
    if (carousel.autoPlayMs > 0 && carousel.items.size > 1) {
        LaunchedEffect(carousel.items) {
            while (true) {
                delay(carousel.autoPlayMs)
                index = (index + 1) % carousel.items.size
            }
        }
    }
    val card = carousel.items[index.coerceIn(0, carousel.items.lastIndex)]
    Box(
        modifier = modifier
            .fillMaxWidth()
            .aspectRatio(16f / 9f)
            .clip(KeeperShape.Medium)
            .border(1.dp, KeeperColors.Line, KeeperShape.Medium)
            .clickable { onOpen(card) },
    ) {
        PosterBox(title = card.title, modifier = Modifier.fillMaxSize(), shape = KeeperShape.Medium, showLetter = true)
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC06060C)))),
        )
        Column(
            modifier = Modifier.align(Alignment.BottomStart).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Text(card.title, color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(kindLabel(card.kind), color = Color.White.copy(alpha = 0.7f), fontSize = 11.sp)
        }
        if (carousel.items.size > 1) {
            Row(
                modifier = Modifier.align(Alignment.BottomEnd).padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                carousel.items.indices.forEach { i ->
                    Box(
                        modifier = Modifier
                            .size(width = if (i == index) 14.dp else 5.dp, height = 5.dp)
                            .clip(CutCornerShape(3.dp))
                            .background(if (i == index) KeeperColors.Cyan else Color(0x66FFFFFF)),
                    )
                }
            }
        }
    }
}

@Composable
fun MediaRowCard(
    card: CardVM,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    progress: Float? = null,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(KeeperShape.Small)
            .background(KeeperColors.Elevated)
            .border(1.dp, KeeperColors.Line, KeeperShape.Small)
            .clickable(onClick = onClick)
            .padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(modifier = Modifier.size(width = 96.dp, height = 54.dp)) {
            PosterBox(title = card.title, modifier = Modifier.fillMaxSize(), shape = KeeperShape.Small)
            if (progress != null) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth()
                        .height(3.dp)
                        .background(Color(0x4DFFFFFF)),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(progress.coerceIn(0f, 1f))
                            .height(3.dp)
                            .background(KeeperColors.Cyan),
                    )
                }
            }
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(card.title, style = KeeperType.CardTitle.copy(fontSize = 13.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle ?: kindLabel(card.kind), style = KeeperType.Tiny, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Icon(KeeperIcons.ChevronRight, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(16.dp))
    }
}

/** 一级页底部导航：选中当前页签，点击其它页签走 PageNav */
@Composable
fun PageBottomBar(route: PageRoute, syncRunning: Boolean) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val selected = PageScaffold.selectedTab(route) ?: return
    KeeperBottomNav(
        selected = selected,
        syncRunning = syncRunning,
        onSelect = { tab -> if (tab != selected) PageNav.switchTab(context, tab) },
    )
}

/** 页内错误提示条（内嵌重试，不清掉已有内容） */
@Composable
fun InlineErrorBar(message: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(KeeperShape.Small)
            .background(KeeperColors.Red.copy(alpha = 0.1f))
            .border(1.dp, KeeperColors.LineRed, KeeperShape.Small)
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(message, color = KeeperColors.Red, fontSize = 11.5.sp, modifier = Modifier.weight(1f))
        KeeperButton("重试", onClick = onRetry, style = KeeperButtonStyle.OUTLINE, height = 32.dp)
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier, trailing: (@Composable () -> Unit)? = null) {
    Row(
        modifier = modifier.fillMaxWidth().padding(horizontal = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, style = KeeperType.CardTitle.copy(fontSize = 13.5.sp), modifier = Modifier.weight(1f))
        if (trailing != null) trailing()
    }
}

fun formatPlayTime(ms: Long): String {
    val safe = ms.coerceAtLeast(0L)
    val totalSec = safe / 1000
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%02d:%02d".format(m, s)
}

@Composable
fun EmptyHintCard(text: String, modifier: Modifier = Modifier, padded: PaddingValues = PaddingValues(12.dp)) {
    KeeperCard(modifier = modifier.fillMaxWidth(), padding = padded) {
        Text(text, style = KeeperType.Caption, lineHeight = 18.sp)
    }
}
