import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const MAX_DEVICES_PER_PHONE = 5

export function bindDevice(
  db: DatabaseSync,
  d: { accountId: string; deviceId: string; deviceName: string; publicKey: string },
  clock: Clock,
) {
  const existing = db.prepare('SELECT count(*) AS n FROM binds WHERE account_id = ? AND device_id = ?')
    .get(d.accountId, d.deviceId) as { n: number }
  const total = db.prepare('SELECT count(*) AS n FROM binds WHERE account_id = ?').get(d.accountId) as { n: number }
  if (existing.n === 0 && total.n >= MAX_DEVICES_PER_PHONE) return { error: 'E_DEVICE_LIMIT' as const }
  db.prepare(`INSERT INTO binds (bind_id, account_id, device_id, device_name, public_key, bound_at)
              VALUES (?,?,?,?,?,?)
              ON CONFLICT(account_id, device_id) DO NOTHING`)
    .run(randomUUID(), d.accountId, d.deviceId, d.deviceName, d.publicKey, clock.now())
  return { ok: true as const }
}

export function unbindDevice(db: DatabaseSync, accountId: string, deviceId: string) {
  const r = db.prepare('DELETE FROM binds WHERE account_id = ? AND device_id = ?').run(accountId, deviceId)
  return r.changes > 0 ? { ok: true as const } : { error: 'E_NOT_BOUND' as const }
}

export function listDevices(db: DatabaseSync, accountId: string) {
  return db.prepare('SELECT device_id, device_name, public_key, bound_at, paused FROM binds WHERE account_id = ? ORDER BY bound_at')
    .all(accountId) as { device_id: string; device_name: string; public_key: string; bound_at: number; paused: number }[]
}
