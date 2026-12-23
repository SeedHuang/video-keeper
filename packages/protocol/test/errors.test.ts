import test from 'node:test'
import assert from 'node:assert/strict'
import errors from '../src/errors.json' with { type: 'json' }

const REQUIRED = [
  'E_BAD_CREDENTIAL', 'E_LOCKED', 'E_GRANT_EXPIRED', 'E_GRANT_USED', 'E_QR_EXPIRED',
  'E_ACCOUNT_MISMATCH', 'E_DEVICE_LIMIT', 'E_TOKEN_EXPIRED', 'E_SESSION_REPLACED',
  'E_NOT_BOUND', 'E_NOT_SAME_NETWORK', 'E_VERSION_MISMATCH', 'E_NOT_LOGGED_IN',
]

test('TC-B0-07 错误码表 >= 16 行且结构完整', () => {
  const keys = Object.keys(errors)
  assert.ok(keys.length >= 16, `只有 ${keys.length} 条`)
  for (const [k, v] of Object.entries(errors)) {
    assert.equal(typeof (v as { code: number }).code, 'number', k)
    assert.equal(typeof (v as { message: string }).message, 'string', k)
  }
})

test('TC-B0-08 十三个错误码名齐全且无旧名', () => {
  const keys = new Set(Object.keys(errors))
  for (const k of REQUIRED) assert.ok(keys.has(k), `缺 ${k}`)
  assert.ok(![...keys].some(k => k.startsWith('E_AUTH_')))
})
