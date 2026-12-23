import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { bindDevice } from '../src/main/auth/bind.ts'
import { createPairCode, verifyPairCode } from '../src/main/auth/paircode.ts'
import { consumeGrant, createGrant } from '../src/main/auth/qr.ts'
import { fixedClock } from '../src/main/clock.ts'

function db() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  return new DatabaseSync(join(root, 'user.db'))
}

test('TC-B2-01 二维码 2 分钟内可消费', () => {
  const d = db()
  const g = createGrant(d, fixedClock(1_000), 'qr')
  assert.deepEqual(consumeGrant(d, g.grantId, g.checkCode, fixedClock(1_000 + 119_000)), { ok: true })
  d.close()
})

test('TC-B2-10 过期消费返回 E_QR_EXPIRED', () => {
  const d = db()
  const g = createGrant(d, fixedClock(1_000), 'qr')
  assert.deepEqual(consumeGrant(d, g.grantId, g.checkCode, fixedClock(1_000 + 121_000)), { error: 'E_QR_EXPIRED' })
  d.close()
})

test('TC-B2-02 TC-B2-14 同一码第二次消费返回 E_GRANT_USED', () => {
  const d = db()
  const g = createGrant(d, fixedClock(1_000), 'qr')
  consumeGrant(d, g.grantId, g.checkCode, fixedClock(1_001))
  assert.deepEqual(consumeGrant(d, g.grantId, g.checkCode, fixedClock(1_002)), { error: 'E_GRANT_USED' })
  d.close()
})

test('TC-B2-03 TC-B2-12 载荷只含四项且核对码 2 位', () => {
  const d = db()
  const g = createGrant(d, fixedClock(1_000), 'qr')
  assert.deepEqual(Object.keys(g.payload).sort(), ['checkCode', 'expiresAt', 'grantId', 'nonce'])
  assert.match(g.checkCode, /^\d{2}$/)
  assert.ok(!JSON.stringify(g.payload).includes('token'))
  d.close()
})

test('TC-B2-04 配对码 6 位且 5 分钟内可用', () => {
  const d = db()
  const p = createPairCode(d, fixedClock(1_000))
  assert.match(p.code, /^\d{6}$/)
  assert.deepEqual(verifyPairCode(d, p.code, fixedClock(1_000 + 299_000)), { ok: true })
  d.close()
})

test('TC-B2-11 配对码超过 5 分钟失效', () => {
  const d = db()
  const p = createPairCode(d, fixedClock(1_000))
  assert.deepEqual(verifyPairCode(d, p.code, fixedClock(1_000 + 301_000)), { error: 'E_GRANT_EXPIRED' })
  d.close()
})

test('TC-B2-05 连错 5 次后正确码也作废', () => {
  const d = db()
  const p = createPairCode(d, fixedClock(1_000))
  for (let i = 0; i < 5; i++) verifyPairCode(d, '000000', fixedClock(1_000 + i))
  assert.deepEqual(verifyPairCode(d, p.code, fixedClock(1_001)), { error: 'E_GRANT_EXPIRED' })
  d.close()
})

test('TC-B2-06 TC-B2-13 第 6 台绑定返回 E_DEVICE_LIMIT', () => {
  const d = db()
  for (let i = 0; i < 5; i++) {
    const r = bindDevice(d, { accountId: 'acc-1', deviceId: `phone-${i}`, deviceName: `手机${i}`, publicKey: 'pk' }, fixedClock(1_000))
    assert.deepEqual(r, { ok: true })
  }
  const sixth = bindDevice(d, { accountId: 'acc-1', deviceId: 'phone-5', deviceName: '手机5', publicKey: 'pk' }, fixedClock(1_000))
  assert.deepEqual(sixth, { error: 'E_DEVICE_LIMIT' })
  d.close()
})
