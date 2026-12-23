import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'
import { newToken, sha256Hex } from './token.ts'

export const SESSION_TTL = 30 * 86_400_000

export type SessionError = 'E_TOKEN_EXPIRED' | 'E_SESSION_REPLACED'

export function issueSession(db: DatabaseSync, accountId: string, clock: Clock, deviceId?: string) {
  const token = newToken()
  const now = clock.now()
  const expiresAt = now + SESSION_TTL
  db.prepare(`INSERT INTO sessions (session_id, account_id, device_id, token_hash, issued_at, expires_at)
              VALUES (?,?,?,?,?,?)`)
    .run(randomUUID(), accountId, deviceId ?? null, sha256Hex(token), now, expiresAt)
  return { token, expiresAt }
}

export function verifySession(db: DatabaseSync, token: string, clock: Clock) {
  const row = db.prepare(`SELECT session_id, account_id, expires_at, revoked_at, replaced_at
                          FROM sessions WHERE token_hash = ?`).get(sha256Hex(token)) as
    | { session_id: string; account_id: string; expires_at: number; revoked_at: number | null; replaced_at: number | null }
    | undefined
  if (!row) return { error: 'E_TOKEN_EXPIRED' as const }
  if (row.replaced_at) return { error: 'E_SESSION_REPLACED' as const }
  if (row.revoked_at || row.expires_at <= clock.now()) return { error: 'E_TOKEN_EXPIRED' as const }
  return { accountId: row.account_id, sessionId: row.session_id, expiresAt: row.expires_at }
}

export function refreshSession(db: DatabaseSync, token: string, clock: Clock) {
  const v = verifySession(db, token, clock)
  if ('error' in v) return v
  const expiresAt = clock.now() + SESSION_TTL
  db.prepare('UPDATE sessions SET expires_at = ? WHERE session_id = ?').run(expiresAt, v.sessionId)
  return { token, expiresAt }
}

export function hasActiveSession(db: DatabaseSync, clock: Clock): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS x FROM sessions
       WHERE revoked_at IS NULL AND replaced_at IS NULL AND expires_at > ? LIMIT 1`,
    )
    .get(clock.now())
  return row !== undefined
}

export function revokeOtherSessions(db: DatabaseSync, accountId: string, keepToken: string, clock: Clock) {
  db.prepare(`UPDATE sessions SET revoked_at = ?
              WHERE account_id = ? AND token_hash <> ? AND revoked_at IS NULL AND replaced_at IS NULL`)
    .run(clock.now(), accountId, sha256Hex(keepToken))
}

export function purgeExpired(db: DatabaseSync, clock: Clock) {
  const cutoff = clock.now() - SESSION_TTL
  db.prepare(`DELETE FROM sessions
              WHERE (revoked_at IS NOT NULL OR replaced_at IS NOT NULL) AND COALESCE(revoked_at, replaced_at) < ?`)
    .run(cutoff)
}

export function issueDeviceSession(db: DatabaseSync, accountId: string, deviceId: string, clock: Clock) {
  db.prepare(`UPDATE sessions SET replaced_at = ?
              WHERE account_id = ? AND device_id IS NOT NULL AND revoked_at IS NULL AND replaced_at IS NULL`)
    .run(clock.now(), accountId)
  return issueSession(db, accountId, clock, deviceId)
}
