import { randomInt, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const PAIR_TTL = 5 * 60_000
const MAX_WRONG = 5

export function createPairCode(db: DatabaseSync, clock: Clock) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const expiresAt = clock.now() + PAIR_TTL
  db.prepare('INSERT INTO grants (grant_id, kind, code, nonce, check_code, expires_at) VALUES (?,?,?,?,?,?)')
    .run(randomUUID(), 'pair', code, randomUUID(), '00', expiresAt)
  return { code, expiresAt }
}

export function verifyPairCode(db: DatabaseSync, code: string, clock: Clock) {
  const row = db.prepare(`SELECT grant_id, code, expires_at, used_at, voided_at, fail_count
                          FROM grants WHERE kind = 'pair' AND used_at IS NULL AND voided_at IS NULL
                          ORDER BY expires_at DESC LIMIT 1`)
    .get() as
    | { grant_id: string; code: string; expires_at: number; used_at: number | null; voided_at: number | null; fail_count: number }
    | undefined
  if (!row || row.expires_at <= clock.now()) return { error: 'E_GRANT_EXPIRED' as const }
  if (row.code !== code) {
    const failCount = row.fail_count + 1
    const voidedAt = failCount >= MAX_WRONG ? clock.now() : null
    db.prepare('UPDATE grants SET fail_count = ?, voided_at = ? WHERE grant_id = ?')
      .run(failCount, voidedAt, row.grant_id)
    return { error: 'E_GRANT_EXPIRED' as const }
  }
  db.prepare('UPDATE grants SET used_at = ? WHERE grant_id = ?').run(clock.now(), row.grant_id)
  return { ok: true as const }
}
