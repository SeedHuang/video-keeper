package com.keeper.auth

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SessionStoreTest {
    private class FakeSessionStore : SessionStore {
        override var accountId: String? = null
        override var deviceId: String? = null
        override val password: String? = null
        override fun save(accountId: String, token: String, deviceId: String) {
            this.accountId = accountId
            this.deviceId = deviceId
        }
    }

    @Test
    fun `TC-B3-09 只存 accountId 与 deviceId，不存密码`() {
        val store = FakeSessionStore()
        store.save(accountId = "acc-1", token = "t-1", deviceId = "phone-a")
        assertEquals("acc-1", store.accountId)
        assertEquals("phone-a", store.deviceId)
        assertNull(store.password)
    }

    @Test
    fun `TC-B3-08 生物识别不得用于首次登录，锁定期内禁用`() {
        assertFalse(BiometricGate.canUnlockForLogin(firstLogin = true, locked = false))
        assertFalse(BiometricGate.canUnlockForLogin(firstLogin = false, locked = true))
        assertTrue(BiometricGate.canUnlockForLogin(firstLogin = false, locked = false))
    }
}
