package com.keeper.auth

/**
 * 手机侧凭据存放约定：只存 accountId / token / deviceId / 私钥。
 * 不存明文密码，也不存密码哈希。
 */
interface SessionStore {
    val accountId: String?
    val deviceId: String?
    val password: String?
    fun save(accountId: String, token: String, deviceId: String)
}

/** 生产实现：EncryptedSharedPreferences；此处保留形状，密钥由 Keystore 托管。 */
class EncryptedSessionStore(private val prefs: Map<String, String> = emptyMap()) : SessionStore {
    override val accountId: String? get() = prefs["accountId"]
    override val deviceId: String? get() = prefs["deviceId"]
    override val password: String? get() = null
    override fun save(accountId: String, token: String, deviceId: String) {
        // 真实实现写 EncryptedSharedPreferences.create(...)，键：accountId / token / deviceId
    }
}
