import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount, checkLogin } from '../src/main/account/store.ts'
import { issueSession, refreshSession, verifySession } from '../src/main/auth/session.ts'
import { fixedClock } from '../src/main/clock.ts'

const DAY = 86_400_000

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  createAccount(db, 'admin', 'Passw0rd!', 1_000)
  return db
}

test('TC-B1-01 签发后 sessions 增 1 行且可校验', () => {
  const db = setup()
  const clock = fixedClock(2_000)
  const s = issueSession(db, 'acc-1', clock)
  assert.equal((db.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }).n, 1)
  assert.ok(verifySession(db, s.token, clock))
  assert.equal(s.expiresAt, 2_000 + 30 * DAY)
})

test('TC-B1-02 refresh 使 expires_at 后移 30 天', () => {
  const db = setup()
  const s = issueSession(db, 'acc-1', fixedClock(2_000))
  const r = refreshSession(db, s.token, fixedClock(2_000 + 5 * DAY))
  assert.equal('expiresAt' in r ? r.expiresAt : 0, 2_000 + 5 * DAY + 30 * DAY)
})

test('TC-B1-03 库里只有 token_hash', () => {
  const db = setup()
  const s = issueSession(db, 'acc-1', fixedClock(2_000))
  const row = db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string }
  assert.match(row.token_hash, /^[0-9a-f]{64}$/)
  assert.ok(!row.token_hash.includes(s.token))
})

test('TC-B1-04 错密码不签发会话', () => {
  const db = setup()
  assert.equal(checkLogin(db, 'admin', 'WrongPass1'), null)
  assert.equal((db.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }).n, 0)
})

test('TC-B1-11 过期会话 refresh 返回 E_TOKEN_EXPIRED', () => {
  const db = setup()
  const s = issueSession(db, 'acc-1', fixedClock(2_000))
  const r = refreshSession(db, s.token, fixedClock(2_000 + 31 * DAY))
  assert.deepEqual(r, { error: 'E_TOKEN_EXPIRED' })
})
