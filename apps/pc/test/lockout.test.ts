import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { clearFailures, formatLockMessage, guardLocked, isLocked, recordFailure } from '../src/main/auth/lockout.ts'
import { fixedClock } from '../src/main/clock.ts'

function db() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  return new DatabaseSync(join(root, 'user.db'))
}

test('TC-B1-05 连续 5 次失败后第 6 次返回锁定与剩余秒', () => {
  const d = db()
  const clock = fixedClock(10_000)
  for (let i = 0; i < 5; i++) recordFailure(d, 'account:admin', clock)
  const r = recordFailure(d, 'account:admin', clock)
  assert.equal(r.locked, true)
  assert.ok(r.remainSeconds > 0 && r.remainSeconds <= 300)
  d.close()
})

test('TC-B1-08 5 分钟后自动解锁，成功登录清零', () => {
  const d = db()
  const clock = fixedClock(10_000)
  for (let i = 0; i < 6; i++) recordFailure(d, 'account:admin', clock)
  assert.equal(isLocked(d, 'account:admin', fixedClock(10_000 + 299_000)).locked, true)
  assert.equal(isLocked(d, 'account:admin', fixedClock(10_000 + 301_000)).locked, false)
  clearFailures(d, 'account:admin')
  assert.equal(isLocked(d, 'account:admin', clock).locked, false)
  d.close()
})

test('TC-B1-06 锁定期的守卫返回 E_LOCKED 与剩余秒', () => {
  const d = db()
  const clock = fixedClock(10_000)
  for (let i = 0; i < 6; i++) recordFailure(d, 'account:admin', clock)
  assert.deepEqual(guardLocked(d, 'account:admin', clock), { error: 'E_LOCKED', remainSeconds: 300 })
  d.close()
})

test('TC-B1-07 锁定文案包含分与秒', () => {
  assert.equal(formatLockMessage(300), '已锁定，还需 5 分 0 秒')
  assert.equal(formatLockMessage(61), '已锁定，还需 1 分 1 秒')
})
