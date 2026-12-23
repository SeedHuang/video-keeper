import type { DatabaseSync } from 'node:sqlite'

export function getMeta(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function setMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value,
  )
}

export function deleteMeta(db: DatabaseSync, key: string): void {
  db.prepare('DELETE FROM meta WHERE key = ?').run(key)
}

/** 手机上传过的路径才记来源；PC 自己放进 resource 的不写，读为 null */
export function setOrigin(db: DatabaseSync, relPath: string, deviceId: string): void {
  setMeta(db, `origin:${relPath}`, deviceId)
}

export function getOrigin(db: DatabaseSync, relPath: string): string | null {
  return getMeta(db, `origin:${relPath}`)
}

export function clearOrigin(db: DatabaseSync, relPath: string): void {
  deleteMeta(db, `origin:${relPath}`)
}
