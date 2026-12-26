package com.keeper.auth

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.keeper.net.GrantOutcome
import com.keeper.net.LoginOutcome
import com.keeper.net.RemoteClient
import com.keeper.net.SimpleOutcome
import com.keeper.ui.components.KeeperBanner
import com.keeper.ui.components.KeeperButton
import com.keeper.ui.components.KeeperButtonStyle
import com.keeper.ui.components.KeeperCard
import com.keeper.ui.components.KeeperDialog
import com.keeper.ui.components.KeeperField
import com.keeper.ui.components.KeeperSection
import com.keeper.ui.components.KeeperTopBar
import com.keeper.ui.components.KeeperToastHost
import com.keeper.ui.components.KeeperToastKind
import com.keeper.ui.components.MethodCard
import com.keeper.ui.components.rememberToastHost
import com.keeper.ui.pages.AppNavigator
import com.keeper.ui.pages.NavTab
import com.keeper.ui.pages.PageHostActivity
import com.keeper.ui.pages.PageRoute
import com.keeper.ui.theme.KeeperColors
import com.keeper.ui.theme.KeeperIcons
import com.keeper.ui.theme.KeeperShape
import com.keeper.ui.theme.KeeperSpace
import com.keeper.ui.theme.KeeperTheme
import com.keeper.ui.theme.KeeperType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

/**
 * 登录页（docs/prds/20261220220000_Begin/ui/android/pages/login）：
 * 全屏二级页、无底部导航；未登录时两种方式同屏，扫码首次登录 = 扫 PC「添加手机」码 → 15 分钟许可 → 账号密码。
 * 已登录且从设置进入时显示账号与安全面板（扫码授权电脑 / 配对码绑定等原 P2 能力收在这里）。
 */
class LoginActivity : AppCompatActivity() {
    private lateinit var store: AndroidSessionStore
    private lateinit var conn: ConnectionPrefs
    private val client = RemoteClient()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = AndroidSessionStore(applicationContext)
        conn = ConnectionPrefs(applicationContext)
        val from = intent.getStringExtra(EXTRA_FROM) ?: FROM_LAUNCH
        val reason = intent.getStringExtra(EXTRA_REASON)

        val signedIn = !store.token.isNullOrBlank() && !store.accountId.isNullOrBlank()
        val locked = conn.lockUntilMs > System.currentTimeMillis()
        if (signedIn && from != FROM_SETTINGS && !locked) {
            openPage(PageRoute.HOME)
            finish()
            return
        }

        setContent {
            KeeperTheme {
                LoginRoot(
                    store = store,
                    conn = conn,
                    client = client,
                    from = from,
                    initialReason = reason,
                    onBiometric = { onSuccess, onError -> showBiometric(onSuccess, onError) },
                    onOpenHome = {
                        when (from) {
                            FROM_SYNC -> {
                                AppNavigator.resetTo(NavTab.SYNC)
                                finish()
                            }
                            FROM_SETTINGS -> finish()
                            else -> {
                                openPage(PageRoute.HOME)
                                finish()
                            }
                        }
                    },
                    onFinish = { finish() },
                )
            }
        }
    }

    private fun openPage(route: PageRoute) {
        if (route == PageRoute.HOME) AppNavigator.resetTo(NavTab.HOME)
        startActivity(
            Intent(this, PageHostActivity::class.java).putExtra(PageHostActivity.EXTRA_ROUTE, route.name),
        )
    }

    private fun showBiometric(onSuccess: () -> Unit, onError: (String) -> Unit) {
        runBiometricPrompt(this, onSuccess, onError)
    }

    companion object {
        const val EXTRA_FROM = "keeper.login.from"
        const val EXTRA_REASON = "keeper.login.reason"
        const val FROM_LAUNCH = "launch"
        const val FROM_SETTINGS = "settings"
        const val FROM_SYNC = "sync"
        const val REASON_SESSION_REPLACED = "sessionReplaced"
        const val REASON_NEED_LOGIN = "needLogin"
    }
}

private enum class LoginMethod { PASSWORD, SCAN }

private data class LoginPermit(val grant: String, val expiresAtMs: Long)

private data class KeeperAlertSpec(
    val title: String,
    val body: String,
    val confirmText: String = "知道了",
    val openSettings: Boolean = false,
)

@Composable
private fun LoginRoot(
    store: SessionStore,
    conn: ConnectionPrefs,
    client: RemoteClient,
    from: String,
    initialReason: String?,
    onBiometric: (onSuccess: () -> Unit, onError: (String) -> Unit) -> Unit,
    onOpenHome: () -> Unit,
    onFinish: () -> Unit,
) {
    var signedIn by remember { mutableStateOf(!store.token.isNullOrBlank() && !store.accountId.isNullOrBlank()) }
    var reason by remember { mutableStateOf(initialReason) }

    BackHandler {
        onOpenHome()
    }

    LoginScreen(
        store = store,
        conn = conn,
        client = client,
        hasLocalSession = signedIn,
        initialReason = reason,
        onBiometric = onBiometric,
        onOpenHome = onOpenHome,
        onLoggedIn = {
            signedIn = true
            onOpenHome()
        },
        onResetIdentity = {
            signedIn = false
            reason = null
        },
        onBack = onOpenHome,
    )
}

@Composable
private fun LoginScreen(
    store: SessionStore,
    conn: ConnectionPrefs,
    client: RemoteClient,
    hasLocalSession: Boolean,
    initialReason: String?,
    onBiometric: (onSuccess: () -> Unit, onError: (String) -> Unit) -> Unit,
    onOpenHome: () -> Unit,
    onLoggedIn: () -> Unit,
    onResetIdentity: () -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val toastHost = rememberToastHost()

    var serverUrl by remember { mutableStateOf(conn.serverUrl) }
    val deviceId = remember { store.deviceId ?: UUID.randomUUID().toString() }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var passwordError by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var method by remember {
        mutableStateOf<LoginMethod?>(
            if (initialReason == LoginActivity.REASON_SESSION_REPLACED) LoginMethod.PASSWORD else null,
        )
    }
    var alert by remember { mutableStateOf<KeeperAlertSpec?>(null) }
    var showResetConfirm by remember { mutableStateOf(false) }
    var showServerEdit by remember { mutableStateOf(false) }
    var serverDraft by remember { mutableStateOf(serverUrl) }

    var lockUntil by remember { mutableLongStateOf(conn.lockUntilMs.coerceAtLeast(0L)) }
    var lockRemain by remember { mutableLongStateOf(lockRemainSeconds(lockUntil)) }
    val locked = lockRemain > 0

    var permit by remember { mutableStateOf<LoginPermit?>(null) }
    var permitRemain by remember { mutableLongStateOf(0L) }

    var torch by remember { mutableStateOf(false) }
    var exchanging by remember { mutableStateOf(false) }
    var lastDecodeAt by remember { mutableLongStateOf(0L) }
    var cameraGranted by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED,
        )
    }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        cameraGranted = ok
        if (!ok) {
            alert = KeeperAlertSpec(
                title = "需要相机权限",
                body = "扫码首次登录需要使用相机扫描电脑上的二维码；请到系统设置中允许守藏使用相机。",
                confirmText = "去设置",
                openSettings = true,
            )
        }
    }

    LaunchedEffect(method) {
        if (method == LoginMethod.SCAN && !cameraGranted && !locked) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    LaunchedEffect(lockUntil) {
        while (true) {
            val remain = lockRemainSeconds(lockUntil)
            lockRemain = remain
            if (remain <= 0L) {
                if (lockUntil != 0L) conn.lockUntilMs = 0L
                break
            }
            delay(250)
        }
    }

    LaunchedEffect(permit?.grant) {
        val p = permit ?: return@LaunchedEffect
        while (true) {
            val remainMs = p.expiresAtMs - System.currentTimeMillis()
            val remain = ((remainMs + 999) / 1000).coerceAtLeast(0L)
            permitRemain = remain
            if (remainMs <= 0L) {
                permit = null
                password = ""
                passwordError = false
                alert = KeeperAlertSpec("许可已失效", "许可已过期，请重新扫描电脑上的二维码。", "重新扫码")
                break
            }
            delay(250)
        }
    }

    fun applyLock(remainSeconds: Long) {
        val until = System.currentTimeMillis() + remainSeconds * 1000
        lockUntil = until
        lockRemain = remainSeconds
        conn.lockUntilMs = until
        password = ""
        passwordError = false
    }

    fun completeLogin(token: String, normalizedUrl: String, accountFallback: String) {
        scope.launch {
            val session = withContext(Dispatchers.IO) { client.checkSession(normalizedUrl, token) }
            val account = if (session is SimpleOutcome.Ok) {
                client.parseJson(session.body)?.optString("accountId", "").orEmpty()
            } else {
                ""
            }
            val finalAccount = account.ifBlank { accountFallback }
            conn.serverUrl = normalizedUrl
            serverUrl = normalizedUrl
            store.save(finalAccount, token, deviceId)
            password = ""
            permit = null
            busy = false
            toastHost.show("已登录", KeeperToastKind.SUCCESS)
            delay(650)
            onLoggedIn()
        }
    }

    fun submitPasswordLogin() {
        if (busy || locked) return
        val normalized = client.normalizeBase(serverUrl)
        if (normalized.isEmpty()) {
            toastHost.show("请先填写电脑地址", KeeperToastKind.ERROR)
            return
        }
        val grant = permit?.grant
        busy = true
        passwordError = false
        scope.launch {
            val result = withContext(Dispatchers.IO) {
                client.login(
                    base = normalized,
                    username = username.trim(),
                    password = password,
                    grant = grant,
                    deviceId = if (grant != null) deviceId else null,
                )
            }
            when (result) {
                is LoginOutcome.Success -> completeLogin(result.token, normalized, username.trim())
                is LoginOutcome.Locked -> {
                    busy = false
                    applyLock(result.remainSeconds)
                    if (grant != null) {
                        permit = null
                        alert = KeeperAlertSpec("账号已锁定", "密码错误次数过多，请 ${formatMmSs(result.remainSeconds)} 后重试。")
                    }
                }
                is LoginOutcome.BadCredential -> {
                    busy = false
                    if (grant != null && (result.code == "E_GRANT_EXPIRED" || result.code == "E_GRANT_USED")) {
                        permit = null
                        password = ""
                        alert = KeeperAlertSpec("许可已失效", "许可已过期或已使用，请重新扫描电脑上的二维码。", "重新扫码")
                    } else {
                        passwordError = true
                        password = ""
                    }
                }
                is LoginOutcome.Failed -> {
                    busy = false
                    toastHost.show(result.message, KeeperToastKind.ERROR)
                }
            }
        }
    }

    fun handleDecoded(raw: String) {
        val now = System.currentTimeMillis()
        if (now - lastDecodeAt < 2000 || exchanging || locked || permit != null) return
        lastDecodeAt = now
        val payload = QrPayload.parse(raw)
        if (payload == null) {
            toastHost.show("无法识别这段二维码内容，请让电脑刷新登录二维码后重试", KeeperToastKind.ERROR)
            return
        }
        val normalized = client.normalizeBase(serverUrl)
        if (normalized.isEmpty()) {
            toastHost.show("请先填写电脑地址", KeeperToastKind.ERROR)
            return
        }
        exchanging = true
        scope.launch {
            val out = withContext(Dispatchers.IO) {
                client.requestLoginGrant(normalized, payload.grantId, payload.checkCode, deviceId)
            }
            exchanging = false
            when (out) {
                is GrantOutcome.Success -> {
                    conn.serverUrl = normalized
                    serverUrl = normalized
                    val expiresAt = if (out.expiresAt > 0) out.expiresAt else System.currentTimeMillis() + 15 * 60_000
                    permit = LoginPermit(out.grant, expiresAt)
                    username = ""
                    password = ""
                    passwordError = false
                    lastDecodeAt = System.currentTimeMillis()
                }
                is GrantOutcome.Rejected -> {
                    alert = when (out.code) {
                        "E_QR_EXPIRED" -> KeeperAlertSpec("二维码已过期", "请让电脑刷新「添加手机」二维码后重新扫描。", "重新扫码")
                        "E_GRANT_USED" -> KeeperAlertSpec("二维码已使用", "这段二维码已经用过一次，请让电脑重新生成二维码。", "重新扫码")
                        else -> KeeperAlertSpec("二维码已失效", "核对码不一致或二维码已失效，请让电脑重新生成后重试。", "重新扫码")
                    }
                    lastDecodeAt = System.currentTimeMillis()
                }
                is GrantOutcome.Locked -> {
                    applyLock(out.remainSeconds)
                    lastDecodeAt = System.currentTimeMillis()
                }
                is GrantOutcome.Failed -> {
                    toastHost.show(out.message, KeeperToastKind.ERROR)
                }
            }
        }
    }

    val reasonText = when (initialReason) {
        LoginActivity.REASON_SESSION_REPLACED ->
            "账号已在另一台手机登录，本机已退出同步；本地文件与记录保留。"
        "expired", "sessionExpired" -> "会话已失效，请重新登录。"
        LoginActivity.REASON_NEED_LOGIN -> "登录后可在这台手机上同步。"
        "logout" -> "已退出登录，请重新登录。"
        else -> null
    }

    val appBarTitle = when {
        method == LoginMethod.SCAN && permit != null -> "完成首次登录"
        method == LoginMethod.SCAN -> "扫码首次登录"
        else -> "登录"
    }

    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        Column(modifier = Modifier.fillMaxSize()) {
            KeeperTopBar(
                title = appBarTitle,
                onBack = onBack,
                right = {
                    if (locked) {
                        Text(formatMmSs(lockRemain), style = KeeperType.Timer, fontSize = 13.sp)
                    } else if (permit != null) {
                        Text(formatMmSs(permitRemain), style = KeeperType.Timer, fontSize = 13.sp)
                    }
                },
            )
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S4),
                verticalArrangement = Arrangement.spacedBy(KeeperSpace.S4),
            ) {
                if (method == null) {
                    BrandBlock(serverUrl = serverUrl, onEditServer = {
                        serverDraft = serverUrl
                        showServerEdit = true
                    })
                    reasonText?.let { KeeperBanner(it, KeeperColors.Yellow) }
                    if (locked) {
                        KeeperBanner("密码错误次数过多，已临时锁定；解锁前不能使用指纹或面容。", KeeperColors.Yellow)
                    }
                    if (hasLocalSession) {
                        val bioEnabled = BiometricGate.canUnlockForLogin(firstLogin = false, locked = locked)
                        MethodCard(
                            icon = KeeperIcons.Fingerprint,
                            title = "指纹解锁",
                            subtitle = if (locked) "锁定期禁用，避免绕过密码锁定" else "只解锁本机已保存的会话",
                            enabled = bioEnabled,
                            onClick = {
                                onBiometric(
                                    {
                                        toastHost.show("已解锁本机会话", KeeperToastKind.SUCCESS)
                                        onLoggedIn()
                                    },
                                    { msg -> toastHost.show(msg, KeeperToastKind.ERROR) },
                                )
                            },
                        )
                    }
                    MethodCard(
                        icon = KeeperIcons.Audio,
                        title = "账号密码登录",
                        subtitle = "已注册账号直接登录",
                        onClick = {
                            method = LoginMethod.PASSWORD
                            passwordError = false
                        },
                    )
                    MethodCard(
                        icon = KeeperIcons.Video,
                        title = "扫码首次登录",
                        subtitle = "扫电脑上的「添加手机」二维码",
                        onClick = { method = LoginMethod.SCAN },
                    )
                    if (hasLocalSession) {
                        KeeperSection("会话被锁定时，解锁前不能使用指纹或面容")
                    } else {
                        Text(
                            "手机不提供注册；新账号在电脑端注册后，用这里扫码完成首次登录。",
                            style = KeeperType.Caption,
                            lineHeight = 18.sp,
                        )
                    }
                    Spacer(Modifier.height(KeeperSpace.S5))
                    ResetIdentityFooter(onClick = { showResetConfirm = true })
                } else if (method == LoginMethod.PASSWORD) {
                    reasonText?.let { KeeperBanner(it, KeeperColors.Yellow) }
                    if (locked) {
                        KeeperBanner("密码错误次数过多，已临时锁定；解锁前不能使用指纹或面容。", KeeperColors.Yellow)
                    }
                    KeeperField(
                        value = username,
                        onValueChange = { username = it; passwordError = false },
                        label = "用户名",
                        enabled = !locked && !busy,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    KeeperField(
                        value = password,
                        onValueChange = { password = it; passwordError = false },
                        label = "密码",
                        placeholder = if (locked) "锁定期不能输入" else "",
                        enabled = !locked && !busy,
                        error = passwordError && !locked,
                        password = !showPassword,
                        modifier = Modifier.fillMaxWidth(),
                        trailing = {
                            Box(
                                modifier = Modifier
                                    .size(40.dp)
                                    .clip(KeeperShape.Small)
                                    .clickable(enabled = !locked) { showPassword = !showPassword },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    KeeperIcons.Eye,
                                    contentDescription = "显示或隐藏密码",
                                    tint = if (locked) KeeperColors.IconDisabled else KeeperColors.Text3,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        },
                    )
                    if (passwordError && !locked) {
                        Text("账号或密码不对", color = KeeperColors.Red, fontSize = 12.sp)
                    }
                    if (locked) {
                        KeeperButton(
                            text = "${formatMmSs(lockRemain)} 后可重试",
                            onClick = {},
                            enabled = false,
                            style = KeeperButtonStyle.LOCK,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        KeeperButton(
                            text = if (initialReason == LoginActivity.REASON_SESSION_REPLACED) "重新登录" else "登录",
                            onClick = { submitPasswordLogin() },
                            enabled = !busy && username.isNotBlank() && password.isNotEmpty(),
                            style = KeeperButtonStyle.PRIMARY,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    SwitchMethodLink(
                        prefix = "换一种方式：",
                        target = "扫码首次登录",
                        onClick = {
                            method = LoginMethod.SCAN
                            passwordError = false
                        },
                    )
                    if (initialReason == LoginActivity.REASON_SESSION_REPLACED) {
                        Text(
                            "重新登录会把另一台手机顶下线",
                            style = KeeperType.Caption,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth().padding(top = KeeperSpace.S5),
                        )
                    } else {
                        Text(
                            "连续输错 5 次锁 1 分钟，10 次锁 5 分钟",
                            style = KeeperType.Caption,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth().padding(top = KeeperSpace.S5),
                        )
                    }
                    if (hasLocalSession) {
                        val bioEnabled = BiometricGate.canUnlockForLogin(firstLogin = false, locked = locked)
                        MethodCard(
                            icon = KeeperIcons.Fingerprint,
                            title = "指纹解锁",
                            subtitle = if (locked) "锁定期禁用，避免绕过密码锁定" else "只解锁本机已保存的会话",
                            enabled = bioEnabled,
                            onClick = {
                                onBiometric(
                                    {
                                        toastHost.show("已解锁本机会话", KeeperToastKind.SUCCESS)
                                        onLoggedIn()
                                    },
                                    { msg -> toastHost.show(msg, KeeperToastKind.ERROR) },
                                )
                            },
                        )
                    }
                    ResetIdentityFooter(onClick = { showResetConfirm = true })
                } else {
                    // 扫码首次登录
                    if (permit == null) {
                        if (locked) {
                            KeeperBanner("密码错误次数过多，已临时锁定；解锁前不能扫码登录。", KeeperColors.Yellow)
                        }
                        Text(
                            "把电脑上的「添加手机」二维码放进框内，二维码 2 分钟内有效。",
                            style = KeeperType.Caption,
                            lineHeight = 18.sp,
                        )
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(330.dp)
                                .clip(KeeperShape.Small)
                                .background(Color(0xFF0A0A12))
                                .border(1.dp, KeeperColors.Line, KeeperShape.Small),
                        ) {
                            if (cameraGranted && !locked) {
                                QrCameraPreview(
                                    modifier = Modifier.fillMaxSize(),
                                    torchOn = torch,
                                    onDecoded = { raw -> handleDecoded(raw) },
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
                                    if (exchanging) "正在换取登录许可…" else "未识别到二维码 · 可打开手电筒",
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
                                    Text(
                                        if (locked) "锁定期内不能扫码登录" else "需要相机权限才能扫码",
                                        style = KeeperType.CardTitle,
                                    )
                                    Spacer(Modifier.height(12.dp))
                                    if (!locked) {
                                        KeeperButton(
                                            text = "授予相机权限",
                                            onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                                            style = KeeperButtonStyle.PRIMARY,
                                        )
                                    }
                                }
                            }
                        }
                        SwitchMethodLink(
                            prefix = "换一种方式：",
                            target = "账号密码登录",
                            onClick = { method = LoginMethod.PASSWORD },
                        )
                        ResetIdentityFooter(onClick = { showResetConfirm = true })
                    } else {
                        if (locked) {
                            KeeperBanner("密码错误次数过多，已临时锁定；解锁前不能完成登录。", KeeperColors.Yellow)
                        }
                        PermitBanner(remaining = permitRemain)
                        KeeperField(
                            value = username,
                            onValueChange = { username = it; passwordError = false },
                            label = "用户名",
                            placeholder = "电脑端注册的用户名",
                            enabled = !locked && !busy,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        KeeperField(
                            value = password,
                            onValueChange = { password = it; passwordError = false },
                            label = "密码",
                            placeholder = if (locked) "锁定期不能输入" else "密码",
                            enabled = !locked && !busy,
                            error = passwordError && !locked,
                            password = !showPassword,
                            modifier = Modifier.fillMaxWidth(),
                            trailing = {
                                Box(
                                    modifier = Modifier
                                        .size(40.dp)
                                        .clip(KeeperShape.Small)
                                        .clickable(enabled = !locked) { showPassword = !showPassword },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        KeeperIcons.Eye,
                                        contentDescription = "显示或隐藏密码",
                                        tint = if (locked) KeeperColors.IconDisabled else KeeperColors.Text3,
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                            },
                        )
                        if (passwordError && !locked) {
                            Text("账号或密码不对", color = KeeperColors.Red, fontSize = 12.sp)
                        }
                        if (locked) {
                            KeeperButton(
                                text = "${formatMmSs(lockRemain)} 后可重试",
                                onClick = {},
                                enabled = false,
                                style = KeeperButtonStyle.LOCK,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        } else {
                            KeeperButton(
                                text = "完成登录",
                                onClick = { submitPasswordLogin() },
                                enabled = !busy && username.isNotBlank() && password.isNotEmpty(),
                                style = KeeperButtonStyle.PRIMARY,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        Text(
                            "许可过期或已用过会回扫码页并提示；登录成功后仍要去配置管理「添加电脑」。",
                            style = KeeperType.Caption,
                            lineHeight = 18.sp,
                            modifier = Modifier.padding(top = KeeperSpace.S5),
                        )
                    }
                }
            }
        }

        KeeperToastHost(
            state = toastHost,
            modifier = Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 6.dp),
        )

        alert?.let { spec ->
            KeeperDialog(
                visible = true,
                title = spec.title,
                body = spec.body,
                confirmText = spec.confirmText,
                onConfirm = {
                    alert = null
                    if (spec.openSettings) {
                        runCatching {
                            context.startActivity(
                                Intent(
                                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                    Uri.parse("package:${context.packageName}"),
                                ),
                            )
                        }
                    }
                },
                cancelText = if (spec.openSettings) "取消" else null,
                onDismiss = if (spec.openSettings) ({ alert = null }) else null,
            )
        }

        KeeperDialog(
            visible = showResetConfirm,
            title = "重置身份？",
            body = "将清除本机账号、与所有电脑的绑定和同步基线；本机媒体与播放记录保留。此操作不可撤销，之后需重新用电脑扫码登录。",
            confirmText = "重置",
            cancelText = "取消",
            danger = true,
            onDismiss = { showResetConfirm = false },
            onConfirm = {
                showResetConfirm = false
                resetIdentity(context, store, conn)
                permit = null
                method = null
                username = ""
                password = ""
                passwordError = false
                lockUntil = 0L
                lockRemain = 0L
                onResetIdentity()
                toastHost.show("身份已重置", KeeperToastKind.INFO)
            },
        )

        if (showServerEdit) {
            ServerEditSheet(
                draft = serverDraft,
                onDraftChange = { serverDraft = it },
                onDismiss = { showServerEdit = false },
                onConfirm = {
                    val normalized = client.normalizeBase(serverDraft)
                    if (normalized.isNotEmpty()) {
                        conn.serverUrl = normalized
                        serverUrl = normalized
                    }
                    showServerEdit = false
                },
            )
        }
    }
}

@Composable
private fun BrandBlock(serverUrl: String, onEditServer: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth().padding(top = KeeperSpace.S3, bottom = KeeperSpace.S2),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(KeeperSpace.S2),
    ) {
        Box(
            modifier = Modifier
                .size(60.dp)
                .clip(KeeperShape.Small)
                .background(KeeperColors.Red.copy(alpha = 0.1f))
                .border(1.dp, KeeperColors.LineRed, KeeperShape.Small),
            contentAlignment = Alignment.Center,
        ) {
            Icon(KeeperIcons.Home, contentDescription = null, tint = KeeperColors.Red, modifier = Modifier.size(28.dp))
        }
        Text("守藏", style = KeeperType.Brand)
        Text("登录后可在这台手机上同步", style = KeeperType.Caption)
        Text(
            "电脑地址：$serverUrl · 修改",
            style = KeeperType.Tiny,
            color = KeeperColors.Text3,
            textDecoration = TextDecoration.Underline,
            modifier = Modifier.clickable(onClick = onEditServer).padding(4.dp),
        )
    }
}

@Composable
private fun PermitBanner(remaining: Long) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(KeeperShape.Small)
            .background(KeeperColors.Green.copy(alpha = 0.07f))
            .border(1.dp, KeeperColors.Green.copy(alpha = 0.22f), KeeperShape.Small)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("许可有效", color = KeeperColors.Green, fontSize = 12.sp)
        Text(
            formatMmSs(remaining),
            color = KeeperColors.Green,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
        )
        Spacer(Modifier.weight(1f))
        Text("仅本机 deviceId 可用", color = KeeperColors.Green.copy(alpha = 0.75f), fontSize = 10.5.sp)
    }
}

@Composable
private fun SwitchMethodLink(prefix: String, target: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(prefix, style = KeeperType.Caption)
        Text(
            target,
            color = KeeperColors.Cyan,
            fontSize = 11.5.sp,
            modifier = Modifier.clickable(onClick = onClick).padding(horizontal = 2.dp, vertical = 4.dp),
        )
    }
}

@Composable
private fun ResetIdentityFooter(onClick: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = KeeperSpace.S5, bottom = KeeperSpace.S4),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("无法登录？", style = KeeperType.Caption)
        Text(
            "重置身份",
            style = KeeperType.Caption.copy(textDecoration = TextDecoration.Underline),
            modifier = Modifier.clickable(onClick = onClick).padding(4.dp),
        )
    }
}

@Composable
private fun ServerEditSheet(
    draft: String,
    onDraftChange: (String) -> Unit,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Overlay)) {
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .clip(KeeperShape.Sheet)
                .background(KeeperColors.Elevated)
                .border(1.dp, KeeperColors.Line, KeeperShape.Sheet)
                .imePadding()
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
            Text("电脑地址", style = KeeperType.CardTitle.copy(fontSize = 15.sp))
            Spacer(Modifier.height(10.dp))
            KeeperField(
                value = draft,
                onValueChange = onDraftChange,
                label = "IP:端口",
                placeholder = "例如 192.168.1.10:7311",
                keyboardType = KeyboardType.Uri,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(14.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                KeeperButton("取消", onDismiss, Modifier.weight(1f), style = KeeperButtonStyle.GHOST)
                KeeperButton("保存", onConfirm, Modifier.weight(1f), style = KeeperButtonStyle.CYAN, enabled = draft.isNotBlank())
            }
        }
    }
}

// ---------------------------------------------------------------- 账号与安全面板（设置 tab 进入）

@Composable
internal fun AccountPanel(
    store: SessionStore,
    conn: ConnectionPrefs,
    client: RemoteClient,
    onBiometric: (onSuccess: () -> Unit, onError: (String) -> Unit) -> Unit,
    onOpenHome: () -> Unit,
    onOpenSync: () -> Unit,
    onBack: (() -> Unit)? = null,
    onSwitchAccount: () -> Unit,
    onLoggedOut: () -> Unit,
    onResetIdentity: () -> Unit,
    asTab: Boolean = false,
    sessionTick: Int = 0,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val toastHost = rememberToastHost()
    var serverUrl by remember { mutableStateOf(conn.serverUrl) }
    val accountId = remember(sessionTick) { store.accountId.orEmpty() }
    val deviceId = remember { store.deviceId ?: UUID.randomUUID().toString() }
    var lockUntil by remember { mutableLongStateOf(conn.lockUntilMs.coerceAtLeast(0L)) }
    var lockRemain by remember { mutableLongStateOf(lockRemainSeconds(lockUntil)) }
    val locked = lockRemain > 0
    var busy by remember { mutableStateOf(false) }
    var expandBind by remember { mutableStateOf(false) }
    var pairCode by remember { mutableStateOf("") }
    var pendingQr by remember { mutableStateOf<QrPayload?>(null) }
    var showResetConfirm by remember { mutableStateOf(false) }
    var showServerEdit by remember { mutableStateOf(false) }
    var serverDraft by remember { mutableStateOf(serverUrl) }
    var alert by remember { mutableStateOf<KeeperAlertSpec?>(null) }

    LaunchedEffect(lockUntil) {
        while (true) {
            val remain = lockRemainSeconds(lockUntil)
            lockRemain = remain
            if (remain <= 0L) {
                if (lockUntil != 0L) conn.lockUntilMs = 0L
                break
            }
            delay(250)
        }
    }

    val qrLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == android.app.Activity.RESULT_OK) {
            val raw = result.data?.getStringExtra(QrScanActivity.EXTRA_PAYLOAD)
            val payload = QrPayload.parse(raw)
            if (payload == null) {
                toastHost.show("无法识别这段二维码内容，请让电脑刷新登录二维码后重试", KeeperToastKind.ERROR)
            } else {
                pendingQr = payload
            }
        }
    }

    fun applyLock(remain: Long) {
        val until = System.currentTimeMillis() + remain * 1000
        lockUntil = until
        lockRemain = remain
        conn.lockUntilMs = until
    }

    Box(modifier = Modifier.fillMaxSize().background(KeeperColors.Bg)) {
        Column(modifier = Modifier.fillMaxSize()) {
            KeeperTopBar(title = if (asTab) "设置" else "账号与安全", onBack = onBack)
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = KeeperSpace.Page, vertical = KeeperSpace.S4),
                verticalArrangement = Arrangement.spacedBy(KeeperSpace.S4),
            ) {
                if (locked) {
                    KeeperBanner("密码错误次数过多，已临时锁定；解锁前不能使用指纹或面容。", KeeperColors.Yellow)
                }
                KeeperCard(padding = PaddingValues(12.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("已登录", color = KeeperColors.Green, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            Spacer(Modifier.weight(1f))
                            Text(accountId.take(16), style = KeeperType.Caption)
                        }
                        Text("电脑：$serverUrl", style = KeeperType.Secondary)
                        Text("本机设备：${deviceId.take(8)}", style = KeeperType.Caption)
                        Text("凭据只保存在本机会话存储中，会话 30 天内滑动有效。", style = KeeperType.Caption)
                    }
                }
                if (!asTab) {
                    KeeperButton("进入守藏", onOpenHome, Modifier.fillMaxWidth(), style = KeeperButtonStyle.PRIMARY)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        KeeperButton("同步中心", onOpenSync, Modifier.weight(1f), style = KeeperButtonStyle.OUTLINE)
                        KeeperButton(
                            "扫码授权电脑",
                            enabled = !busy && !locked,
                            style = KeeperButtonStyle.OUTLINE,
                            modifier = Modifier.weight(1f),
                            onClick = { qrLauncher.launch(Intent(context, QrScanActivity::class.java)) },
                        )
                    }
                } else {
                    KeeperButton(
                        "扫码授权电脑",
                        enabled = !busy && !locked,
                        style = KeeperButtonStyle.OUTLINE,
                        modifier = Modifier.fillMaxWidth(),
                        onClick = { qrLauncher.launch(Intent(context, QrScanActivity::class.java)) },
                    )
                }
                KeeperButton(
                    if (expandBind) "收起配对码绑定" else "输入配对码绑定这台手机",
                    onClick = { expandBind = !expandBind },
                    modifier = Modifier.fillMaxWidth(),
                    style = KeeperButtonStyle.OUTLINE,
                )
                if (expandBind) {
                    KeeperCard(padding = PaddingValues(12.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("在电脑端「同步」页生成 6 位配对码，输入后完成绑定（5 分钟内有效）。", style = KeeperType.Caption, lineHeight = 18.sp)
                            KeeperField(
                                value = pairCode,
                                onValueChange = { pairCode = it.filter { ch -> ch.isDigit() }.take(6) },
                                label = "6 位配对码",
                                keyboardType = KeyboardType.Number,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            KeeperButton(
                                "确认绑定",
                                enabled = pairCode.length == 6 && !busy && !locked,
                                style = KeeperButtonStyle.PRIMARY,
                                modifier = Modifier.fillMaxWidth(),
                                onClick = {
                                    val token = store.token ?: return@KeeperButton
                                    store.save(accountId, token, deviceId)
                                    busy = true
                                    scope.launch {
                                        val result = withContext(Dispatchers.IO) {
                                            client.bindDevice(serverUrl, pairCode, deviceId, conn.deviceName)
                                        }
                                        busy = false
                                        when (result) {
                                            is SimpleOutcome.Ok -> {
                                                pairCode = ""
                                                expandBind = false
                                                toastHost.show("已绑定这台手机到电脑", KeeperToastKind.SUCCESS)
                                            }
                                            is SimpleOutcome.Rejected -> {
                                                if (result.code == "E_LOCKED") applyLock(300L)
                                                toastHost.show(result.message, KeeperToastKind.ERROR)
                                            }
                                            is SimpleOutcome.Failed -> toastHost.show(result.message, KeeperToastKind.ERROR)
                                        }
                                    }
                                },
                            )
                        }
                    }
                }
                val bioEnabled = BiometricGate.canUnlockForLogin(firstLogin = false, locked = locked)
                MethodCard(
                    icon = KeeperIcons.Fingerprint,
                    title = "指纹解锁已保存会话",
                    subtitle = if (locked) "锁定期禁用，避免绕过密码锁定" else "只能解锁本机已保存的会话，不能替代登录或扫码授权",
                    enabled = bioEnabled,
                    onClick = {
                        onBiometric(
                            { toastHost.show("已通过生物识别解锁本机会话", KeeperToastKind.SUCCESS) },
                            { msg -> toastHost.show(msg, KeeperToastKind.ERROR) },
                        )
                    },
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("电脑地址：$serverUrl", style = KeeperType.Caption, modifier = Modifier.weight(1f))
                    KeeperButton(
                        "修改",
                        onClick = {
                            serverDraft = serverUrl
                            showServerEdit = true
                        },
                        style = KeeperButtonStyle.GHOST,
                        height = 40.dp,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    KeeperButton(
                        "切换账号",
                        onClick = onSwitchAccount,
                        style = KeeperButtonStyle.GHOST,
                        modifier = Modifier.weight(1f),
                    )
                    KeeperButton(
                        "退出登录",
                        onClick = {
                            store.clear()
                            toastHost.show("已退出登录，本机仅清除会话凭据，不删除本地媒体文件", KeeperToastKind.INFO)
                            onLoggedOut()
                        },
                        style = KeeperButtonStyle.GHOST,
                        modifier = Modifier.weight(1f),
                    )
                }
                ResetIdentityFooter(onClick = { showResetConfirm = true })
            }
        }

        KeeperToastHost(
            state = toastHost,
            modifier = Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 6.dp),
        )

        pendingQr?.let { payload ->
            KeeperDialog(
                visible = true,
                title = "授权这台电脑登录？",
                body = "核对码：${payload.checkCode}\n请确认手机上的 2 位核对码与电脑屏幕上显示的完全一致。二维码 2 分钟内有效且只能使用一次。",
                confirmText = "授权这台电脑",
                cancelText = "取消",
                onDismiss = { pendingQr = null },
                onConfirm = {
                    val target = payload
                    pendingQr = null
                    busy = true
                    scope.launch {
                        val result = withContext(Dispatchers.IO) {
                            client.authorizePcLogin(serverUrl, target.grantId, target.checkCode)
                        }
                        busy = false
                        when (result) {
                            is SimpleOutcome.Ok -> toastHost.show("已授权这台电脑登录", KeeperToastKind.SUCCESS)
                            is SimpleOutcome.Rejected -> {
                                if (result.code == "E_LOCKED") applyLock(300L)
                                alert = KeeperAlertSpec("授权失败", result.message)
                            }
                            is SimpleOutcome.Failed -> alert = KeeperAlertSpec("授权失败", result.message)
                        }
                    }
                },
            )
        }

        alert?.let { spec ->
            KeeperDialog(
                visible = true,
                title = spec.title,
                body = spec.body,
                confirmText = spec.confirmText,
                onConfirm = { alert = null },
            )
        }

        KeeperDialog(
            visible = showResetConfirm,
            title = "重置身份？",
            body = "将清除本机账号、与所有电脑的绑定和同步基线；本机媒体与播放记录保留。此操作不可撤销，之后需重新用电脑扫码登录。",
            confirmText = "重置",
            cancelText = "取消",
            danger = true,
            onDismiss = { showResetConfirm = false },
            onConfirm = {
                showResetConfirm = false
                resetIdentity(context, store, conn)
                onResetIdentity()
            },
        )

        if (showServerEdit) {
            ServerEditSheet(
                draft = serverDraft,
                onDraftChange = { serverDraft = it },
                onDismiss = { showServerEdit = false },
                onConfirm = {
                    val normalized = client.normalizeBase(serverDraft)
                    if (normalized.isNotEmpty()) {
                        conn.serverUrl = normalized
                        serverUrl = normalized
                    }
                    showServerEdit = false
                },
            )
        }
    }
}

/** 指纹/面容解锁：仅用于解锁本机已保存会话，设置页与登录页共用。 */
internal fun runBiometricPrompt(context: android.content.Context, onSuccess: () -> Unit, onError: (String) -> Unit) {
    val activity = context as? androidx.fragment.app.FragmentActivity
    if (activity == null) {
        onError("当前界面不支持生物识别")
        return
    }
    val executor = ContextCompat.getMainExecutor(activity)
    val prompt = BiometricPrompt(
        activity,
        executor,
        object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = onSuccess()
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = onError(errString.toString())
        },
    )
    val info = BiometricPrompt.PromptInfo.Builder()
        .setTitle("解锁已保存的会话")
        .setSubtitle("指纹只用于解锁本机已保存的登录会话")
        .setNegativeButtonText("取消")
        .build()
    try {
        prompt.authenticate(info)
    } catch (e: Exception) {
        onError("当前设备不支持生物识别：${e.message ?: "不可用"}")
    }
}

private fun lockRemainSeconds(lockUntilMs: Long): Long {
    val diff = lockUntilMs - System.currentTimeMillis()
    return if (diff <= 0) 0 else (diff + 999) / 1000
}

private fun formatMmSs(seconds: Long): String {
    val safe = seconds.coerceAtLeast(0)
    val m = safe / 60
    val s = safe % 60
    return "%02d:%02d".format(m, s)
}

/** 重置身份：清本机账号/会话/锁定与同步基线；媒体（library）与播放记录（playback）保留。 */
private fun resetIdentity(context: android.content.Context, store: SessionStore, conn: ConnectionPrefs) {
    store.clear()
    conn.lockUntilMs = 0L
    val dbDir = context.getDatabasePath("keeper-sync.db").parentFile
    if (dbDir != null) {
        listOf("keeper-sync.db", "keeper-sync.db-wal", "keeper-sync.db-shm", "keeper-sync.db-journal").forEach { name ->
            runCatching { File(dbDir, name).delete() }
        }
    }
}
