package com.keeper.ui.theme

import androidx.compose.foundation.shape.CutCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Begin Android 设计稿的唯一令牌源（docs/prds/20261220220000_Begin/ui/android/designtoken/index.md）。
 * 页面与组件只引用这里的令牌，不另写十六进制或毫秒值。
 */
object KeeperColors {
    val Bg = Color(0xFF0E0E17)
    val Container = Color(0xFF161616)
    val Elevated = Color(0xFF1A1A26)
    val Overlay = Color(0xB806060C) // rgba(6,6,12,.72)
    val Line = Color(0x14FFFFFF) // rgba(255,255,255,.08)
    val LineCyan = Color(0x4D5EF6FF) // rgba(94,246,255,.3)
    val LineRed = Color(0x80F75049) // rgba(247,80,73,.5)
    val CyanSoft = Color(0x1A5EF6FF) // rgba(94,246,255,.1)

    val Red = Color(0xFFF75049)
    val Cyan = Color(0xFF5EF6FF)
    val Green = Color(0xFF1DED83)
    val Yellow = Color(0xFFF0B537)

    val Text = Color(0xFFF2F2F5)
    val Text2 = Color(0xB8FFFFFF) // rgba(255,255,255,.72)
    val Icon = Color(0x99FFFFFF) // rgba(255,255,255,.60)
    val IconDisabled = Color(0x66FFFFFF) // rgba(255,255,255,.40)
    val Text3 = Color(0x6BFFFFFF) // rgba(255,255,255,.42)
    val TextInverse = Color(0xFF0B0B12)

    val DangerFill = Color(0xFF8E100C) // 弹层危险按钮底
    val ToastSuccessBg = Color(0xFF19AF65)
    val ToastWarningBg = Color(0xFFB1862E)
    val ToastErrorBg = Color(0xFFDB4843)
    val ToastInfoBg = Color(0xFF48B5BE)
}

object KeeperSpace {
    val S1 = 4.dp
    val S2 = 8.dp
    val S3 = 10.dp
    val S4 = 12.dp
    val S5 = 16.dp
    val Page = 12.dp
    val TouchMin = 44.dp
}

object KeeperShape {
    /** 小切角：左上 + 右下 6dp（按钮、标签、输入框） */
    val Small = CutCornerShape(topStart = 6.dp, bottomEnd = 6.dp)
    /** 大切角：左上 + 右下 12dp（卡片、弹窗、提示条） */
    val Medium = CutCornerShape(topStart = 12.dp, bottomEnd = 12.dp)
    /** 吸底弹层：只切左上 12dp */
    val Sheet = CutCornerShape(topStart = 12.dp)
}

object KeeperMotion {
    const val Dur90 = 90
    const val Dur160 = 160
    const val Dur200 = 200
    const val Dur240 = 240
    const val Dur300 = 300
    const val SpinNavMs = 1400
}

object KeeperType {
    val Title = TextStyle(fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = KeeperColors.Text, letterSpacing = 0.3.sp)
    val Brand = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.Bold, color = KeeperColors.Text, letterSpacing = 0.6.sp)
    val CardTitle = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = KeeperColors.Text)
    val Body = TextStyle(fontSize = 13.5.sp, color = KeeperColors.Text)
    val Body2 = TextStyle(fontSize = 13.sp, color = KeeperColors.Text2)
    val Secondary = TextStyle(fontSize = 12.sp, color = KeeperColors.Text2)
    val Caption = TextStyle(fontSize = 11.5.sp, color = KeeperColors.Text3)
    val Tiny = TextStyle(fontSize = 10.5.sp, color = KeeperColors.Text3)
    val Timer = TextStyle(fontSize = 12.sp, color = KeeperColors.Yellow, fontWeight = FontWeight.Medium)
    val Label = TextStyle(fontSize = 12.sp, color = KeeperColors.Text3, letterSpacing = 0.4.sp)
}

private val KeeperColorScheme = darkColorScheme(
    primary = KeeperColors.Cyan,
    onPrimary = KeeperColors.TextInverse,
    secondary = KeeperColors.Red,
    background = KeeperColors.Bg,
    surface = KeeperColors.Container,
    onSurface = KeeperColors.Text,
    onBackground = KeeperColors.Text,
    surfaceVariant = KeeperColors.Elevated,
    onSurfaceVariant = KeeperColors.Text2,
    outline = KeeperColors.Line,
    error = KeeperColors.Red,
)

@Composable
fun KeeperTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = KeeperColorScheme,
        typography = Typography(
            titleMedium = KeeperType.Title,
            bodyMedium = KeeperType.Body,
            bodySmall = KeeperType.Caption,
        ),
        content = content,
    )
}
