package com.keeper.auth

import org.json.JSONObject

/** PC 登录二维码载荷：`{ grantId, nonce, checkCode, expiresAt }`，不含密码与 token。 */
data class QrPayload(
    val grantId: String,
    val checkCode: String,
    val expiresAt: Long,
) {
    companion object {
        fun parse(raw: String?): QrPayload? {
            val text = raw?.trim().orEmpty()
            if (text.isEmpty()) return null
            return try {
                val json = JSONObject(text)
                val grantId = json.optString("grantId", "")
                val checkCode = json.optString("checkCode", "")
                if (grantId.isBlank() || checkCode.isBlank()) return null
                QrPayload(grantId, checkCode, json.optLong("expiresAt", 0L))
            } catch (_: Exception) {
                null
            }
        }
    }
}
