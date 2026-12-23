import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { bindDevice } from '../src/main/auth/bind.ts'
import { issueDeviceSession, verifySession } from '../src/main/auth/session.ts'
import { fixedClock } from '../src/main/clock.ts'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  bindDevice(db, { accountId: 'acc-1', deviceId: 'phone-a', deviceName: '旧手机', publicKey: 'pk' }, fixedClock(1_000))
  bindDevice(db, { accountId: 'acc-1', deviceId: 'phone-b', deviceName: '新手机', publicKey: 'pk' }, fixedClock(1_000))
  return db
}

test('TC-B2-07 旧手机请求返回 E_SESSION_REPLACED', () => {
  const db = setup()
  const old = issueDeviceSession(db, 'acc-1', 'phone-a', fixedClock(2_000))
  issueDeviceSession(db, 'acc-1', 'phone-b', fixedClock(3_000))
  assert.deepEqual(verifySession(db, old.token, fixedClock(3_100)), { error: 'E_SESSION_REPLACED' })
  db.close()
})

test('TC-B2-08 顶下线不动 binds 行', () => {
  const db = setup()
  issueDeviceSession(db, 'acc-1', 'phone-a', fixedClock(2_000))
  issueDeviceSession(db, 'acc-1', 'phone-b', fixedClock(3_000))
  assert.equal((db.prepare('SELECT count(*) AS n FROM binds').get() as { n: number }).n, 2)
  db.close()
})

test('TC-B2-09 同账号同时只有 1 条有效手机会话', () => {
  const db = setup()
  issueDeviceSession(db, 'acc-1', 'phone-a', fixedClock(2_000))
  issueDeviceSession(db, 'acc-1', 'phone-b', fixedClock(3_000))
  const alive = db.prepare(`SELECT count(*) AS n FROM sessions
                            WHERE device_id IS NOT NULL AND revoked_at IS NULL AND replaced_at IS NULL`)
    .get() as { n: number }
  assert.equal(alive.n, 1)
  db.close()
})
