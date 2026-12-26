package com.keeper.auth

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class QrPayloadTest {
    @Test
    fun `解析 PC 登录二维码载荷并带出两位核对码`() {
        val payload = QrPayload.parse("""{"grantId":"g-1","nonce":"n-1","checkCode":"42","expiresAt":123}""")
        assertEquals("g-1", payload?.grantId)
        assertEquals("42", payload?.checkCode)
        assertEquals(123L, payload?.expiresAt)
    }

    @Test
    fun `缺少必要字段或非 JSON 一律判无效`() {
        assertNull(QrPayload.parse(null))
        assertNull(QrPayload.parse(""))
        assertNull(QrPayload.parse("not-json"))
        assertNull(QrPayload.parse("""{"grantId":"g-1"}"""))
        assertNull(QrPayload.parse("""{"checkCode":"42"}"""))
    }
}
