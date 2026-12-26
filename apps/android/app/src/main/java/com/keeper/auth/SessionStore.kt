package com.keeper.auth

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * 手机侧凭据存放约定：只存 accountId / token / deviceId / 私钥。
 * 不存明文密码，也不存密码哈希。
 */
interface SessionStore {
    val accountId: String?
    val token: String? get() = null
    val deviceId: String?
    val password: String?
    fun save(accountId: String, token: String, deviceId: String)
    fun clear() {}
}

/** 内存实现，供单测使用。 */
class EncryptedSessionStore(private val prefs: Map<String, String> = emptyMap()) : SessionStore {
    private val values = prefs.toMutableMap()
    override val accountId: String? get() = values["accountId"]
    override val token: String? get() = values["token"]
    override val deviceId: String? get() = values["deviceId"]
    override val password: String? get() = null
    override fun save(accountId: String, token: String, deviceId: String) {
        values["accountId"] = accountId
        values["token"] = token
        values["deviceId"] = deviceId
    }
}

/**
 * 生产实现：EncryptedSharedPreferences（密钥由 Android Keystore 托管）。
 * 只允许写会话相关键，不写任何口令。
 */
class AndroidSessionStore(context: Context) : SessionStore {
    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context.applicationContext,
        FILE_NAME,
        MasterKey.Builder(context.applicationContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )

    override val accountId: String? get() = prefs.getString(KEY_ACCOUNT_ID, null)
    override val token: String? get() = prefs.getString(KEY_TOKEN, null)
    override val deviceId: String? get() = prefs.getString(KEY_DEVICE_ID, null)
    override val password: String? get() = null

    override fun save(accountId: String, token: String, deviceId: String) {
        prefs.edit()
            .putString(KEY_ACCOUNT_ID, accountId)
            .putString(KEY_TOKEN, token)
            .putString(KEY_DEVICE_ID, deviceId)
            .apply()
    }

    override fun clear() {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val FILE_NAME = "keeper_session"
        private const val KEY_ACCOUNT_ID = "accountId"
        private const val KEY_TOKEN = "token"
        private const val KEY_DEVICE_ID = "deviceId"
        private const val KEY_PRIVATE_KEY = "privateKey"
    }
}

/** 非凭据连接配置：PC 地址与设备名（普通 SharedPreferences） */
class ConnectionPrefs(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("keeper_conn", Context.MODE_PRIVATE)

    var serverUrl: String
        get() = prefs.getString("serverUrl", DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL
        set(value) = prefs.edit().putString("serverUrl", value.trim().trimEnd('/')).apply()

    var deviceName: String
        get() = prefs.getString("deviceName", DEFAULT_DEVICE_NAME) ?: DEFAULT_DEVICE_NAME
        set(value) = prefs.edit().putString("deviceName", value.trim().ifEmpty { DEFAULT_DEVICE_NAME }).apply()

    var lockUntilMs: Long
        get() = prefs.getLong("lockUntilMs", 0L)
        set(value) = prefs.edit().putLong("lockUntilMs", value).apply()

    companion object {
        const val DEFAULT_SERVER_URL = "http://192.168.5.106:7311"
        const val DEFAULT_DEVICE_NAME = "Android 手机"
    }
}
