package com.keeper.auth

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity

/** 最小登录壳：只承载「密码登录 / 扫码授权」两种入口，业务页面留 P6。 */
class LoginActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val firstLogin = false
        val locked = false
        if (BiometricGate.canUnlockForLogin(firstLogin, locked)) {
            // 走生物识别解锁已保存会话
        } else {
            // 走密码 / 扫码授权
        }
    }
}
