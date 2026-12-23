import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const MAX_ATTEMPTS = 5
const LOCK_MS = 5 * 60_000

export function recordFailure(db: DatabaseSync, scopeKey: string, clock: Clock) {
  const now = clock.now()
  const row = db.prepare('SELECT fail_count FROM login_failures WHERE scope_key = ?')
    .get(scopeKey) as { fail_count: number } | undefined
  const failCount = (row?.fail_count ?? 0) + 1
  const lockedUntil = failCount >= MAX_ATTEMPTS ? now + LOCK_MS : null
  db.prepare(`INSERT INTO login_failures (scope_key, fail_count, locked_until) VALUES (?,?,?)
              ON CONFLICT(scope_key) DO UPDATE SET fail_count = excluded.fail_count, locked_until = excluded.locked_until`)
    .run(scopeKey, failCount, lockedUntil)
  return lockedUntil
    ? { locked: true, remainSeconds: Math.ceil((lockedUntil - now) / 1000) }
    : { locked: false, remainSeconds: 0 }
}

export function isLocked(db: DatabaseSync, scopeKey: string, clock: Clock) {
  const row = db.prepare('SELECT locked_until FROM login_failures WHERE scope_key = ?')
    .get(scopeKey) as { locked_until: number | null } | undefined
  const until = row?.locked_until ?? null
  if (!until || until <= clock.now()) return { locked: false, remainSeconds: 0 }
  return { locked: true, remainSeconds: Math.ceil((until - clock.now()) / 1000) }
}

export function clearFailures(db: DatabaseSync, scopeKey: string) {
  db.prepare('UPDATE login_failures SET fail_count = 0, locked_until = NULL WHERE scope_key = ?').run(scopeKey)
}

export function guardLocked(db: DatabaseSync, scopeKey: string, clock: Clock) {
  const s = isLocked(db, scopeKey, clock)
  return s.locked ? { error: 'E_LOCKED' as const, remainSeconds: s.remainSeconds } : null
}

export function formatLockMessage(remainSeconds: number): string {
  const m = Math.floor(remainSeconds / 60)
  const s = remainSeconds % 60
  return `已锁定，还需 ${m} 分 ${s} 秒`
}
