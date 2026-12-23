import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { issueSession, purgeExpired, revokeOtherSessions } from '../src/main/auth/session.ts'
import { fixedClock } from '../src/main/clock.ts'

const DAY = 86_400_000

test('TC-B1-10 改密只保当前会话，吊销行 30 天后才清', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  const clock = fixedClock(1_000)
  issueSession(db, 'acc-1', clock)
  const b = issueSession(db, 'acc-1', clock)
  revokeOtherSessions(db, 'acc-1', b.token, clock)
  const rows = db.prepare('SELECT revoked_at FROM sessions').all() as { revoked_at: number | null }[]
  assert.equal(rows.filter(r => r.revoked_at !== null).length, 1)
  purgeExpired(db, fixedClock(1_000 + 29 * DAY))
  assert.equal((db.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }).n, 2)
  purgeExpired(db, fixedClock(1_000 + 31 * DAY))
  assert.equal((db.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }).n, 1)
  db.close()
})
