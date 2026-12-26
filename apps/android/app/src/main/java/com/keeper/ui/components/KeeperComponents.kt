package com.keeper.ui.components

import android.provider.Settings
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CutCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.keeper.ui.pages.NavTab
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperIcons
import com.keeper.ui.theme.KeeperMotion
import com.keeper.ui.theme.KeeperShape
import com.keeper.ui.theme.KeeperSpace
import com.keeper.ui.theme.KeeperType
import kotlinx.coroutines.delay

val KeeperEaseOut = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
val KeeperEaseIn = CubicBezierEasing(0.4f, 0f, 1f, 1f)

/** 按住 0.94、松开 240ms 回弹（layout「按住 / 松开」） */
@Composable
fun Modifier.pressScale(interaction: MutableInteractionSource, enabled: Boolean = true): Modifier {
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && enabled) 0.94f else 1f,
        animationSpec = tween(if (pressed) KeeperMotion.Dur90 else KeeperMotion.Dur240, easing = KeeperEaseOut),
        label = "pressScale",
    )
    return this.graphicsLayer { scaleX = scale; scaleY = scale }
}

@Composable
fun rememberReducedMotion(): Boolean {
    val context = LocalContext.current
    return remember {
        runCatching {
            Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        }.getOrDefault(false)
    }
}

/** 设计稿统一卡片：elevated 底 + 1dp 描边 + 切角 12dp（小卡用 6dp） */
@Composable
fun KeeperCard(
    modifier: Modifier = Modifier,
    padding: PaddingValues = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
    shape: CutCornerShape = KeeperShape.Medium,
    background: Color = KeeperColors.Elevated,
    borderColor: Color = KeeperColors.Line,
    content: @Composable () -> Unit,
) {
    Box(
        modifier = modifier
            .clip(shape)
            .background(background)
            .border(1.dp, borderColor, shape)
            .padding(padding),
    ) {
        content()
    }
}

enum class KeeperButtonStyle { PRIMARY, CYAN, GHOST, OUTLINE, LOCK, DANGER }

@Composable
fun KeeperButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    style: KeeperButtonStyle = KeeperButtonStyle.PRIMARY,
    icon: ImageVector? = null,
    height: Dp = 48.dp,
) {
    val interaction = remember { MutableInteractionSource() }
    val (bg, border, fg) = when (style) {
        KeeperButtonStyle.PRIMARY -> Triple(KeeperColors.Red, KeeperColors.Red, Color.White)
        KeeperButtonStyle.CYAN -> Triple(KeeperColors.Cyan, KeeperColors.Cyan, KeeperColors.TextInverse)
        KeeperButtonStyle.DANGER -> Triple(KeeperColors.Red, KeeperColors.Red, Color.White)
        KeeperButtonStyle.GHOST -> Triple(Color.Transparent, KeeperColors.Line, KeeperColors.Text2)
        KeeperButtonStyle.OUTLINE -> Triple(Color(0x0AFFFFFF), KeeperColors.Line, KeeperColors.Text2)
        KeeperButtonStyle.LOCK -> Triple(Color.Transparent, Color(0x73F0B537), KeeperColors.Yellow)
    }
    val disabledBg = Color(0x0FFFFFFF)
    val finalBg = if (!enabled && style != KeeperButtonStyle.LOCK) disabledBg else bg
    val finalBorder = if (!enabled && style != KeeperButtonStyle.LOCK) KeeperColors.Line else border
    val finalFg = if (!enabled && style != KeeperButtonStyle.LOCK) KeeperColors.Text3 else fg
    Box(
        modifier = modifier
            .heightIn(min = KeeperSpace.TouchMin)
            .height(height)
            .pressScale(interaction, enabled)
            .clip(KeeperShape.Small)
            .background(finalBg)
            .border(1.dp, finalBorder, KeeperShape.Small)
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                onClick = onClick,
            )
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            if (icon != null) {
                Icon(icon, contentDescription = null, tint = finalFg, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(5.dp))
            }
            Text(
                text = text,
                color = finalFg,
                fontSize = 14.sp,
                fontWeight = if (style == KeeperButtonStyle.GHOST || style == KeeperButtonStyle.LOCK) FontWeight.Medium else FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** 输入框：标签在上、切角 6dp、1dp 描边、错误红边、禁用 40% 透明 */
@Composable
fun KeeperField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    enabled: Boolean = true,
    error: Boolean = false,
    password: Boolean = false,
    keyboardType: KeyboardType = KeyboardType.Text,
    trailing: (@Composable () -> Unit)? = null,
) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = KeeperType.Label)
        val borderColor = when {
            error -> Color(0x8CF75049)
            else -> KeeperColors.Line
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 46.dp)
                .clip(KeeperShape.Small)
                .background(KeeperColors.Elevated)
                .border(1.dp, borderColor, KeeperShape.Small)
                .padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(modifier = Modifier.weight(1f)) {
                if (value.isEmpty() && placeholder.isNotEmpty()) {
                    Text(
                        placeholder,
                        color = KeeperColors.Text3,
                        fontSize = 13.5.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    enabled = enabled,
                    singleLine = true,
                    textStyle = KeeperType.Body.copy(
                        color = if (enabled) KeeperColors.Text else KeeperColors.Text3,
                    ),
                    cursorBrush = SolidColor(KeeperColors.Cyan),
                    visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
                    keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else keyboardType),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (trailing != null) trailing()
        }
    }
}

/** 登录方式卡：30dp 图标框 + 标题 / 说明 + 箭头 */
@Composable
fun MethodCard(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    trailingText: String? = null,
) {
    val interaction = remember { MutableInteractionSource() }
    Row(
        modifier = modifier
            .fillMaxWidth()
            .pressScale(interaction, enabled)
            .clip(KeeperShape.Small)
            .background(KeeperColors.Elevated)
            .border(1.dp, KeeperColors.Line, KeeperShape.Small)
            .clickable(interactionSource = interaction, indication = null, enabled = enabled, onClick = onClick)
            .padding(horizontal = 11.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(KeeperShape.Small)
                .background(KeeperColors.CyanSoft)
                .border(1.dp, KeeperColors.LineCyan, KeeperShape.Small),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = if (enabled) KeeperColors.Cyan else KeeperColors.IconDisabled, modifier = Modifier.size(18.dp))
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = KeeperType.CardTitle.copy(color = if (enabled) KeeperColors.Text else KeeperColors.Text3))
            if (subtitle.isNotEmpty()) {
                Text(subtitle, style = KeeperType.Tiny, modifier = Modifier.padding(top = 2.dp))
            }
        }
        if (trailingText != null) {
            Text(trailingText, style = KeeperType.Tiny, color = KeeperColors.Text2, modifier = Modifier.padding(end = 4.dp))
        } else {
            Icon(KeeperIcons.ChevronRight, contentDescription = null, tint = KeeperColors.Text3, modifier = Modifier.size(16.dp))
        }
    }
}

/** 顶部提示条：reason / 锁定提示（黄）或成功（绿）或错误（红） */
@Composable
fun KeeperBanner(
    text: String,
    color: Color,
    modifier: Modifier = Modifier,
    leftBar: Boolean = true,
    background: Color = color.copy(alpha = 0.08f),
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(KeeperShape.Small)
            .background(background)
            .border(1.dp, color.copy(alpha = 0.25f), KeeperShape.Small),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (leftBar) {
            Box(
                modifier = Modifier
                    .width(2.dp)
                    .heightIn(min = 34.dp)
                    .background(color),
            )
        }
        Text(
            text = text,
            color = color,
            fontSize = 12.sp,
            lineHeight = 18.sp,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 8.dp),
        )
    }
}

@Composable
fun KeeperTopBar(
    title: String,
    modifier: Modifier = Modifier,
    onBack: (() -> Unit)? = null,
    right: (@Composable () -> Unit)? = null,
    showDivider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth().background(KeeperColors.Bg).statusBarsPadding()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(54.dp)
                .padding(horizontal = KeeperSpace.Page),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (onBack != null) {
                Box(
                    modifier = Modifier
                        .size(KeeperSpace.TouchMin)
                        .clip(KeeperShape.Small)
                        .clickable(onClick = onBack),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(KeeperIcons.Back, contentDescription = "返回", tint = KeeperColors.Text2, modifier = Modifier.size(22.dp))
                }
            }
            Text(title, style = KeeperType.Title, modifier = Modifier.weight(1f))
            if (right != null) right()
        }
        if (showDivider) {
            Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(KeeperColors.Line))
        }
    }
}

@Composable
fun KeeperProgressBar(progress: Float, modifier: Modifier = Modifier, color: Color = KeeperColors.Cyan) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(4.dp)
            .background(Color(0x14FFFFFF)),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(progress.coerceIn(0f, 1f))
                .height(4.dp)
                .background(color),
        )
    }
}

@Composable
fun KeeperSection(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = KeeperType.Tiny.copy(letterSpacing = 0.6.sp),
        color = KeeperColors.Text3,
        modifier = modifier.padding(horizontal = 2.dp),
    )
}

@Composable
fun KeeperChip(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Box(
        modifier = modifier
            .clip(KeeperShape.Small)
            .background(if (selected) KeeperColors.Cyan else Color(0x0AFFFFFF))
            .border(1.dp, if (selected) KeeperColors.Cyan else Color(0x2EFFFFFF), KeeperShape.Small)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 5.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            color = when {
                selected -> KeeperColors.TextInverse
                !enabled -> KeeperColors.Text3.copy(alpha = 0.45f)
                else -> KeeperColors.Text3
            },
            fontSize = 11.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
            maxLines = 1,
        )
    }
}

// ---------------------------------------------------------------- 反馈（Toast / alert / confirm）

enum class KeeperToastKind(val color: Color, val icon: ImageVector, val durationMs: Long) {
    SUCCESS(KeeperColors.ToastSuccessBg, KeeperIcons.ToastSuccess, 2000),
    WARNING(KeeperColors.ToastWarningBg, KeeperIcons.ToastWarning, 3000),
    ERROR(KeeperColors.ToastErrorBg, KeeperIcons.ToastError, 4000),
    INFO(KeeperColors.ToastInfoBg, KeeperIcons.ToastInfo, 2400),
}

data class KeeperToast(val id: Long, val text: String, val kind: KeeperToastKind)

class ToastHostState {
    var current by mutableStateOf<KeeperToast?>(null)
    private var seq = 0L

    fun show(text: String, kind: KeeperToastKind = KeeperToastKind.INFO) {
        seq += 1
        current = KeeperToast(seq, text, kind)
    }

    fun dismiss() {
        current = null
    }
}

@Composable
fun rememberToastHost(): ToastHostState = remember { ToastHostState() }

@Composable
fun KeeperToastHost(state: ToastHostState, modifier: Modifier = Modifier) {
    val toast = state.current
    LaunchedEffect(toast?.id) {
        if (toast != null) {
            delay(toast.kind.durationMs)
            if (state.current?.id == toast.id) state.current = null
        }
    }
    Box(modifier = modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        AnimatedVisibility(
            visible = toast != null,
            enter = slideInVertically(tween(KeeperMotion.Dur200, easing = KeeperEaseOut)) { -it } + fadeIn(tween(KeeperMotion.Dur200)),
            exit = slideOutVertically(tween(KeeperMotion.Dur160, easing = KeeperEaseIn)) { -it } + fadeOut(tween(KeeperMotion.Dur160)),
        ) {
            if (toast != null) {
                Row(
                    modifier = Modifier
                        .padding(horizontal = KeeperSpace.Page)
                        .widthIn(max = 520.dp)
                        .clip(KeeperShape.Medium)
                        .background(toast.kind.color)
                        .clickable { if (toast.kind == KeeperToastKind.ERROR) state.dismiss() }
                        .padding(horizontal = 12.dp, vertical = 11.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(toast.kind.icon, contentDescription = null, tint = KeeperColors.TextInverse, modifier = Modifier.size(16.dp))
                    Text(
                        toast.text,
                        color = KeeperColors.TextInverse,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.weight(1f),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (toast.kind == KeeperToastKind.ERROR) {
                        Icon(KeeperIcons.Close, contentDescription = "关闭", tint = KeeperColors.TextInverse, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
    }
}

/** 吸底弹层外壳：蒙层不可关；confirm 左「取消」右主按钮，危险操作右按钮红色 */
@Composable
fun KeeperDialog(
    visible: Boolean,
    title: String,
    body: String,
    confirmText: String,
    onConfirm: () -> Unit,
    onDismiss: (() -> Unit)? = null,
    cancelText: String? = null,
    danger: Boolean = false,
) {
    if (!visible) return
    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Overlay)) {
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .clip(KeeperShape.Sheet)
                .background(KeeperColors.Elevated)
                .border(1.dp, KeeperColors.Line, KeeperShape.Sheet)
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 16.dp),
        ) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterHorizontally)
                    .width(34.dp)
                    .height(3.dp)
                    .background(Color(0x2EFFFFFF)),
            )
            Spacer(Modifier.height(12.dp))
            Text(title, style = KeeperType.CardTitle.copy(fontSize = 15.sp))
            Spacer(Modifier.height(6.dp))
            Text(body, style = KeeperType.Secondary.copy(lineHeight = 20.sp))
            Spacer(Modifier.height(16.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (cancelText != null && onDismiss != null) {
                    KeeperButton(
                        text = cancelText,
                        onClick = onDismiss,
                        style = KeeperButtonStyle.GHOST,
                        modifier = Modifier.weight(1f),
                    )
                }
                KeeperButton(
                    text = confirmText,
                    onClick = onConfirm,
                    style = if (danger) KeeperButtonStyle.DANGER else KeeperButtonStyle.CYAN,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

// ---------------------------------------------------------------- 底部导航（五项）

@Composable
fun KeeperBottomNav(
    selected: NavTab,
    syncRunning: Boolean,
    onSelect: (NavTab) -> Unit,
    modifier: Modifier = Modifier,
) {
    val reduced = rememberReducedMotion()
    val items = listOf(
        NavTab.HOME to KeeperIcons.Home,
        NavTab.VIDEO to KeeperIcons.Video,
        NavTab.SOUND to KeeperIcons.Audio,
        NavTab.SYNC to KeeperIcons.Sync,
        NavTab.SETTINGS to KeeperIcons.Settings,
    )
    Column(modifier = modifier.fillMaxWidth().background(Color(0xFA161616)).navigationBarsPadding()) {
        Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(KeeperColors.Line))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(62.dp)
                .padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceAround,
        ) {
            for ((tab, icon) in items) {
                val active = tab == selected
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .padding(horizontal = 2.dp)
                        .clip(KeeperShape.Small)
                        .background(if (active) Color(0xE6F75049) else Color.Transparent)
                        .clickable { onSelect(tab) }
                        .padding(vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Box(contentAlignment = Alignment.TopEnd) {
                        if (tab == NavTab.SYNC && syncRunning && !reduced) {
                            val transition = rememberInfiniteTransition(label = "syncSpin")
                            val angle by transition.animateFloat(
                                initialValue = 0f,
                                targetValue = 360f,
                                animationSpec = infiniteRepeatable(
                                    animation = tween(KeeperMotion.SpinNavMs, easing = LinearEasing),
                                    repeatMode = RepeatMode.Restart,
                                ),
                                label = "syncAngle",
                            )
                            Icon(
                                icon,
                                contentDescription = tab.label,
                                tint = if (active) Color.White else KeeperColors.Text3,
                                modifier = Modifier.size(21.dp).graphicsLayer { rotationZ = angle },
                            )
                        } else {
                            Icon(
                                icon,
                                contentDescription = tab.label,
                                tint = if (active) Color.White else KeeperColors.Text3,
                                modifier = Modifier.size(21.dp),
                            )
                        }
                        if (tab == NavTab.SYNC && syncRunning && reduced) {
                            Box(
                                modifier = Modifier
                                    .size(6.dp)
                                    .clip(CutCornerShape(3.dp))
                                    .background(KeeperColors.Cyan),
                            )
                        }
                    }
                    Text(
                        tab.label,
                        color = if (active) Color.White else KeeperColors.Text3,
                        fontSize = 10.5.sp,
                        letterSpacing = 0.4.sp,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
    }
}
