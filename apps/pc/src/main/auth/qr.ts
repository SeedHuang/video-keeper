import { randomInt, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const QR_TTL = 2 * 60_000
const LOGIN_GRANT_TTL = 15 * 60_000

export function createGrant(db: DatabaseSync, clock: Clock, kind: 'qr' | 'pair' = 'qr') {
  const grantId = randomUUID()
  const nonce = randomUUID()
  const checkCode = String(randomInt(10, 100))
  const expiresAt = clock.now() + QR_TTL
  db.prepare('INSERT INTO grants (grant_id, kind, nonce, check_code, expires_at) VALUES (?,?,?,?,?)')
    .run(grantId, kind, nonce, checkCode, expiresAt)
  return { grantId, checkCode, payload: { grantId, nonce, checkCode, expiresAt } }
}

export function consumeGrant(db: DatabaseSync, grantId: string, checkCode: string, clock: Clock) {
  const row = db.prepare('SELECT kind, check_code, expires_at, used_at FROM grants WHERE grant_id = ?')
    .get(grantId) as { kind: string; check_code: string; expires_at: number; used_at: number | null } | undefined
  if (!row) return { error: 'E_QR_EXPIRED' as const }
  if (row.used_at) return { error: 'E_GRANT_USED' as const }
  if (row.expires_at <= clock.now()) return { error: 'E_QR_EXPIRED' as const }
  if (row.check_code !== checkCode) return { error: 'E_GRANT_EXPIRED' as const }
  db.prepare('UPDATE grants SET used_at = ? WHERE grant_id = ?').run(clock.now(), grantId)
  return { ok: true as const }
}

/**
 * 扫「添加手机」二维码后换取首次登录一次性许可：15 分钟、绑 deviceId。
 * 许可复用 grants 表（kind=login），code 存绑定的 deviceId，nonce 记录来源二维码 grantId。
 */
export function createLoginGrant(db: DatabaseSync, sourceGrantId: string, deviceId: string, clock: Clock) {
  const grantId = randomUUID()
  const expiresAt = clock.now() + LOGIN_GRANT_TTL
  db.prepare('INSERT INTO grants (grant_id, kind, code, nonce, check_code, expires_at) VALUES (?,?,?,?,?,?)')
    .run(grantId, 'login', deviceId, sourceGrantId, '', expiresAt)
  return { grantId, expiresAt }
}

export function verifyLoginGrant(db: DatabaseSync, grantId: string, deviceId: string | undefined, clock: Clock) {
  const row = db.prepare("SELECT code, expires_at, used_at FROM grants WHERE grant_id = ? AND kind = 'login'")
    .get(grantId) as { code: string | null; expires_at: number; used_at: number | null } | undefined
  if (!row) return { error: 'E_GRANT_EXPIRED' as const }
  if (row.used_at) return { error: 'E_GRANT_USED' as const }
  if (row.expires_at <= clock.now()) return { error: 'E_GRANT_EXPIRED' as const }
  if (row.code && deviceId && row.code !== deviceId) return { error: 'E_GRANT_EXPIRED' as const }
  return { ok: true as const, deviceId: row.code ?? deviceId }
}

export function markLoginGrantUsed(db: DatabaseSync, grantId: string, clock: Clock) {
  db.prepare('UPDATE grants SET used_at = ? WHERE grant_id = ?').run(clock.now(), grantId)
}
