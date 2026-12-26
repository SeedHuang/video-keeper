package com.keeper.ui.pages

import android.app.Activity
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.keeper.auth.AccountPanel
import com.keeper.auth.AndroidSessionStore
import com.keeper.auth.ConnectionPrefs
import com.keeper.auth.LoginActivity
import com.keeper.auth.runBiometricPrompt
import com.keeper.net.RemoteClient

/** 「设置」页签区域：账号与安全（原账号面板收进一级页签，底部导航保持不动）。 */
@Composable
fun SettingsTab() {
    val context = LocalContext.current
    val store = remember { AndroidSessionStore(context.applicationContext) }
    val conn = remember { ConnectionPrefs(context.applicationContext) }
    val client = remember { RemoteClient() }
    val owner = LocalLifecycleOwner.current
    var sessionTick by remember { mutableIntStateOf(0) }

    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) sessionTick++
        }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }

    AccountPanel(
        store = store,
        conn = conn,
        client = client,
        onBiometric = { onSuccess, onError -> runBiometricPrompt(context, onSuccess, onError) },
        onOpenHome = { AppNavigator.switchTab(NavTab.HOME) },
        onOpenSync = { AppNavigator.switchTab(NavTab.SYNC) },
        onBack = null,
        onSwitchAccount = {
            context.startActivity(
                Intent(context, LoginActivity::class.java).putExtra(LoginActivity.EXTRA_FROM, LoginActivity.FROM_SETTINGS),
            )
        },
        onLoggedOut = {
            context.startActivity(Intent(context, LoginActivity::class.java))
            (context as? Activity)?.finish()
        },
        onResetIdentity = {
            context.startActivity(Intent(context, LoginActivity::class.java))
            (context as? Activity)?.finish()
        },
        asTab = true,
        sessionTick = sessionTick,
    )
}
