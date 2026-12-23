package com.keeper.auth

/**
 * 生物识别门锁：只允许解锁「已保存的会话」。
 * 首次登录与「授权 PC 登录」必须先走密码，锁定期内一律禁用。
 */
object BiometricGate {
    fun canUnlockForLogin(firstLogin: Boolean, locked: Boolean): Boolean = !firstLogin && !locked
}
