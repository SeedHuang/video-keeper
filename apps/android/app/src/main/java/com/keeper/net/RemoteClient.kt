package com.keeper.net

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

sealed interface LoginOutcome {
    data class Success(val token: String, val expiresAt: Long) : LoginOutcome
    data class BadCredential(val code: String) : LoginOutcome
    data class Locked(val remainSeconds: Long) : LoginOutcome
    data class Failed(val message: String) : LoginOutcome
}

sealed interface SimpleOutcome {
    data class Ok(val body: String = "") : SimpleOutcome
    data class Rejected(val code: String, val message: String) : SimpleOutcome
    data class Failed(val message: String) : SimpleOutcome
}

/** 扫码换取的首次登录许可结果（15 分钟、绑 deviceId）。 */
sealed interface GrantOutcome {
    data class Success(val grant: String, val expiresAt: Long) : GrantOutcome
    data class Rejected(val code: String) : GrantOutcome
    data class Locked(val remainSeconds: Long) : GrantOutcome
    data class Failed(val message: String) : GrantOutcome
}

/**
 * 与 PC 侧 Fastify 服务通信的最小客户端（P2 登录/扫码授权/绑定，P4 复用其 HTTP 能力）。
 * 凭据头为 `x-keeper-token`，与 PC `routes/guard.ts` 一致。
 */
class RemoteClient {
    data class HttpResult(val status: Int, val body: String)

    fun normalizeBase(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        return if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) trimmed else "http://$trimmed"
    }

    fun request(
        method: String,
        base: String,
        path: String,
        body: String? = null,
        token: String? = null,
        connectTimeoutMs: Int = 5_000,
        readTimeoutMs: Int = 30_000,
    ): HttpResult {
        val normalized = normalizeBase(base)
        require(normalized.isNotEmpty()) { "服务器地址不能为空" }
        val conn = (URL(normalized + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            instanceFollowRedirects = false
            if (token != null) setRequestProperty("x-keeper-token", token)
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
        }
        try {
            if (body != null) {
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            return HttpResult(status, text)
        } finally {
            conn.disconnect()
        }
    }

    /** 首次登录许可（与 PC POST /api/auth/grant 对齐）；账号密码登录可附带许可与 deviceId。 */
    fun login(
        base: String,
        username: String,
        password: String,
        grant: String? = null,
        deviceId: String? = null,
    ): LoginOutcome {
        val body = JSONObject().put("username", username).put("password", password)
        if (grant != null) body.put("grant", grant)
        if (deviceId != null) body.put("deviceId", deviceId)
        return try {
            val res = request("POST", base, "/api/auth/login", body.toString())
            val json = parseJson(res.body)
            when (res.status) {
                200 -> {
                    val token = json?.optString("token", "").orEmpty()
                    if (token.isEmpty()) LoginOutcome.Failed("电脑返回的登录结果缺少 token")
                    else LoginOutcome.Success(token, json?.optLong("expiresAt", 0L) ?: 0L)
                }
                423 -> LoginOutcome.Locked(json?.optLong("remainSeconds", 0L) ?: 0L)
                401 -> LoginOutcome.BadCredential(json?.optString("error", "E_BAD_CREDENTIAL") ?: "E_BAD_CREDENTIAL")
                else -> LoginOutcome.Failed("登录失败（HTTP ${res.status}）")
            }
        } catch (e: Exception) {
            LoginOutcome.Failed(networkMessage(e))
        }
    }

    fun requestLoginGrant(base: String, grantId: String, checkCode: String, deviceId: String): GrantOutcome {
        val payload = JSONObject()
            .put("grantId", grantId)
            .put("checkCode", checkCode)
            .put("deviceId", deviceId)
            .toString()
        return try {
            val res = request("POST", base, "/api/auth/grant", payload)
            val json = parseJson(res.body)
            when (res.status) {
                200 -> {
                    val grant = json?.optString("grant", "").orEmpty()
                    if (grant.isEmpty()) GrantOutcome.Failed("电脑返回的许可缺少 grant")
                    else GrantOutcome.Success(grant, json?.optLong("expiresAt", 0L) ?: 0L)
                }
                423 -> GrantOutcome.Locked(json?.optLong("remainSeconds", 0L) ?: 0L)
                400, 401 -> GrantOutcome.Rejected(json?.optString("error", "E_QR_EXPIRED") ?: "E_QR_EXPIRED")
                else -> GrantOutcome.Failed("换取登录许可失败（HTTP ${res.status}）")
            }
        } catch (e: Exception) {
            GrantOutcome.Failed(networkMessage(e))
        }
    }

    fun authorizePcLogin(base: String, grantId: String, checkCode: String): SimpleOutcome {
        val payload = JSONObject().put("grantId", grantId).put("checkCode", checkCode).toString()
        return try {
            val res = request("POST", base, "/api/pc-login/authorize", payload)
            when (res.status) {
                200 -> SimpleOutcome.Ok(res.body)
                else -> rejectFrom(res.status, res.body)
            }
        } catch (e: Exception) {
            SimpleOutcome.Failed(networkMessage(e))
        }
    }

    fun bindDevice(base: String, pairCode: String, deviceId: String, deviceName: String): SimpleOutcome {
        val payload = JSONObject()
            .put("pairCode", pairCode)
            .put("deviceId", deviceId)
            .put("deviceName", deviceName)
            .toString()
        return try {
            val res = request("POST", base, "/api/devices/bind", payload)
            when (res.status) {
                200 -> SimpleOutcome.Ok(res.body)
                else -> rejectFrom(res.status, res.body)
            }
        } catch (e: Exception) {
            SimpleOutcome.Failed(networkMessage(e))
        }
    }

    fun checkSession(base: String, token: String): SimpleOutcome {
        return try {
            val res = request("GET", base, "/api/auth/session", token = token)
            when (res.status) {
                200 -> SimpleOutcome.Ok(res.body)
                401 -> SimpleOutcome.Rejected("E_NOT_LOGGED_IN", "会话已失效，请重新登录")
                else -> rejectFrom(res.status, res.body)
            }
        } catch (e: Exception) {
            SimpleOutcome.Failed(networkMessage(e))
        }
    }

    private fun rejectFrom(status: Int, body: String): SimpleOutcome {
        val json = parseJson(body)
        val code = json?.optString("error", "").orEmpty().ifEmpty { "HTTP_$status" }
        val message = when {
            status == 423 -> {
                val remain = json?.optLong("remainSeconds", 0L) ?: 0L
                "已锁定，请 ${formatSeconds(remain)}后重试"
            }
            code == "E_QR_EXPIRED" -> "二维码已过期，请在电脑上重新生成"
            code == "E_GRANT_USED" -> "二维码已使用过，请在电脑上重新生成"
            code == "E_GRANT_EXPIRED" -> "核对码不一致或二维码已失效"
            code == "E_DEVICE_LIMIT" -> "这台手机已绑定 5 台电脑，无法继续绑定"
            code == "E_NOT_BOUND" -> "未找到绑定记录"
            code == "E_BAD_CREDENTIAL" -> "用户名或密码错误"
            else -> json?.optString("message", "").orEmpty().ifEmpty { "操作失败（HTTP $status）" }
        }
        return SimpleOutcome.Rejected(code, message)
    }

    fun parseJson(body: String?): JSONObject? {
        if (body.isNullOrBlank()) return null
        return try {
            JSONObject(body)
        } catch (_: Exception) {
            null
        }
    }

    private fun networkMessage(e: Exception): String = when (e) {
        is java.net.UnknownHostException -> "找不到电脑地址，请确认与电脑在同一 Wi-Fi"
        is java.net.SocketTimeoutException -> "连接电脑超时，请确认电脑端服务已启动"
        is java.net.ConnectException -> "无法连接电脑，请确认电脑端服务已启动且防火墙放行"
        is IOException -> "网络连接失败：${e.message ?: e.javaClass.simpleName}"
        else -> "请求失败：${e.message ?: e.javaClass.simpleName}"
    }

    fun formatSeconds(seconds: Long): String {
        val safe = seconds.coerceAtLeast(0)
        val m = safe / 60
        val s = safe % 60
        return if (m > 0) "${m} 分 ${s} 秒" else "${s} 秒"
    }
}
