import test from 'node:test'
import assert from 'node:assert/strict'
import errors from '../src/errors.json' with { type: 'json' }

const REQUIRED = [
  'E_BAD_CREDENTIAL', 'E_LOCKED', 'E_GRANT_EXPIRED', 'E_GRANT_USED', 'E_QR_EXPIRED',
  'E_ACCOUNT_MISMATCH', 'E_DEVICE_LIMIT', 'E_TOKEN_EXPIRED', 'E_SESSION_REPLACED',
  'E_NOT_BOUND', 'E_NOT_SAME_NETWORK', 'E_VERSION_MISMATCH', 'E_NOT_LOGGED_IN',
  'E_SOURCE_EXISTS', 'E_SOURCE_STALE', 'E_RECIPE_INVALID', 'E_SIDECAR_DOWN',
  'E_PROVIDER_AUTH', 'E_QUOTA_EXCEEDED', 'E_JOB_NOT_FOUND', 'E_UNSUPPORTED',
]

const P5_CODES: Record<string, number> = {
  E_SOURCE_EXISTS: 3001,
  E_SOURCE_STALE: 3002,
  E_RECIPE_INVALID: 3003,
  E_SIDECAR_DOWN: 3004,
  E_PROVIDER_AUTH: 3005,
  E_QUOTA_EXCEEDED: 3006,
  E_JOB_NOT_FOUND: 3007,
  E_UNSUPPORTED: 3008,
}

const table = errors as Record<string, { code: number; message: string }>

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

test('P5 TC-B0-11 八个抓取码进协议包且可被程序读到（8 codes present）', () => {
  for (const [name, code] of Object.entries(P5_CODES)) {
    const row = table[name]
    assert.ok(row, `缺 ${name}`)
    assert.equal(row.code, code, `${name} 的码值`)
    assert.equal(typeof row.message, 'string', `${name} 的 message`)
    assert.ok(row.message.trim().length > 0, `${name} 的 message 非空`)
  }
})

test('P5 TC-B0-12 码值不冲突、旧键不删不改名（code unique / legacy keys intact）', () => {
  const codes = Object.values(table).map((v) => v.code)
  assert.equal(new Set(codes).size, codes.length, 'code unique')

  assert.equal(table.E_BAD_CREDENTIAL.code, 1001, 'legacy keys intact')
  assert.equal(table.E_REJECTED.code, 2001, 'legacy keys intact')
  assert.equal(table.E_INTERNAL.code, 9000, 'legacy keys intact')

  const keys = Object.keys(table)
  for (const gone of ['E_QUOTA_LIMIT', 'E_RECIPE_PARSE_ERROR', 'E_AUTH_FAILED']) {
    assert.ok(!keys.includes(gone), `旧名/错名 ${gone} 不应存在`)
  }
})

test('P5 TC-B0-13 干跑失败不是错误码（validate failure is not an error code）', () => {
  const keys = Object.keys(table)
  for (const bad of ['E_VALIDATE_FAILED', 'E_DRY_RUN_FAILED', 'E_VALIDATION_FAILED']) {
    assert.ok(!keys.includes(bad), `${bad} 不应成为错误码`)
  }
  assert.equal(keys.length, 27, '键总数 19 + 8 = 27')
})
