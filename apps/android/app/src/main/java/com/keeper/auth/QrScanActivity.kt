package com.keeper.auth

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.keeper.ui.components.KeeperButton
import com.keeper.ui.components.KeeperButtonStyle
import com.keeper.ui.components.KeeperCard
import com.keeper.ui.components.KeeperField
import com.keeper.ui.components.KeeperTopBar
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperIcons
import com.keeper.ui.theme.KeeperShape
import com.keeper.ui.theme.KeeperSpace
import com.keeper.ui.theme.KeeperTheme
import com.keeper.ui.theme.KeeperType

/** 扫描 PC 屏上的登录二维码（授权电脑登录 / 配置管理入口）；取到原文即回传。 */
class QrScanActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            KeeperTheme {
                QrScanScreen(
                    onCancel = {
                        setResult(RESULT_CANCELED)
                        finish()
                    },
                    onDecoded = { payload ->
                        setResult(RESULT_OK, Intent().putExtra(EXTRA_PAYLOAD, payload))
                        finish()
                    },
                )
            }
        }
    }

    companion object {
        const val EXTRA_PAYLOAD = "qr_payload"
    }
}

@Composable
private fun QrScanScreen(onCancel: () -> Unit, onDecoded: (String) -> Unit) {
    val context = LocalContext.current
    var granted by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED,
        )
    }
    var torch by remember { mutableStateOf(false) }
    var lastDecodeAt by remember { mutableStateOf(0L) }
    var manual by remember { mutableStateOf("") }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        granted = ok
    }
    LaunchedEffect(Unit) {
        if (!granted) permissionLauncher.launch(Manifest.permission.CAMERA)
    }

    Column(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        KeeperTopBar(title = "扫码授权电脑", onBack = onCancel)
        Column(
            modifier = Modifier.fillMaxSize().padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S3),
            verticalArrangement = Arrangement.spacedBy(KeeperSpace.S3),
        ) {
            Text(
                "对准电脑屏幕上的登录二维码；授权的是这台电脑的登录，不是登录本机。",
                style = KeeperType.Secondary,
            )
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .clip(KeeperShape.Small)
                    .background(KeeperColors.Container)
                    .border(1.dp, KeeperColors.Line, KeeperShape.Small),
            ) {
                if (granted) {
                    QrCameraPreview(
                        modifier = Modifier.fillMaxSize(),
                        torchOn = torch,
                        onDecoded = { text ->
                            val now = System.currentTimeMillis()
                            if (now - lastDecodeAt > 2500) {
                                lastDecodeAt = now
                                onDecoded(text)
                            }
                        },
                    )
                    ViewfinderFrame(modifier = Modifier.align(Alignment.Center).size(210.dp))
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(10.dp)
                            .size(44.dp)
                            .clip(KeeperShape.Small)
                            .background(KeeperColors.Elevated.copy(alpha = 0.9f))
                            .border(1.dp, KeeperColors.Line, KeeperShape.Small)
                            .clickable { torch = !torch },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            KeeperIcons.Flashlight,
                            contentDescription = "手电筒",
                            tint = if (torch) KeeperColors.Cyan else KeeperColors.Text2,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                    Text(
                        "未识别到二维码 · 可打开手电筒",
                        style = KeeperType.Tiny,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 12.dp),
                    )
                } else {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(24.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text("需要相机权限才能扫码", style = KeeperType.CardTitle)
                        Spacer(Modifier.height(12.dp))
                        KeeperButton(
                            text = "授予相机权限",
                            onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                            style = KeeperButtonStyle.PRIMARY,
                        )
                    }
                }
            }
            KeeperCard(padding = androidx.compose.foundation.layout.PaddingValues(12.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    KeeperField(
                        value = manual,
                        onValueChange = { manual = it },
                        label = "无法扫码？手动粘贴二维码内容",
                        placeholder = "{\"grantId\":\"...\",\"checkCode\":\"..\"}",
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        KeeperButton(
                            text = "使用这段内容",
                            onClick = { onDecoded(manual.trim()) },
                            enabled = manual.isNotBlank(),
                            style = KeeperButtonStyle.PRIMARY,
                            modifier = Modifier.weight(1f),
                        )
                        KeeperButton(
                            text = "取消",
                            onClick = onCancel,
                            style = KeeperButtonStyle.GHOST,
                            modifier = Modifier.width(96.dp),
                        )
                    }
                }
            }
        }
    }
}

/** 取景框四角 + 扫描线（design/login 04） */
@Composable
internal fun ViewfinderFrame(modifier: Modifier = Modifier) {
    Box(modifier = modifier) {
        val corner = 22.dp
        val stroke = 2.dp
        val cyan = KeeperColors.Cyan
        Box(modifier = Modifier.align(Alignment.TopStart).size(corner)) {
            Box(modifier = Modifier.align(Alignment.TopStart).fillMaxWidth().height(stroke).background(cyan))
            Box(modifier = Modifier.align(Alignment.TopStart).width(stroke).fillMaxHeight().background(cyan))
        }
        Box(modifier = Modifier.align(Alignment.TopEnd).size(corner)) {
            Box(modifier = Modifier.align(Alignment.TopEnd).fillMaxWidth().height(stroke).background(cyan))
            Box(modifier = Modifier.align(Alignment.TopEnd).width(stroke).fillMaxHeight().background(cyan))
        }
        Box(modifier = Modifier.align(Alignment.BottomStart).size(corner)) {
            Box(modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth().height(stroke).background(cyan))
            Box(modifier = Modifier.align(Alignment.BottomStart).width(stroke).fillMaxHeight().background(cyan))
        }
        Box(modifier = Modifier.align(Alignment.BottomEnd).size(corner)) {
            Box(modifier = Modifier.align(Alignment.BottomEnd).fillMaxWidth().height(stroke).background(cyan))
            Box(modifier = Modifier.align(Alignment.BottomEnd).width(stroke).fillMaxHeight().background(cyan))
        }
        Box(
            modifier = Modifier
                .align(Alignment.Center)
                .fillMaxWidth()
                .padding(horizontal = 6.dp)
                .height(1.dp)
                .background(cyan.copy(alpha = 0.55f)),
        )
    }
}
