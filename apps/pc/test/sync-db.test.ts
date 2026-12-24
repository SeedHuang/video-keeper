import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import errors from '../../../packages/protocol/src/errors.json' with { type: 'json' }

const columns = (db: DatabaseSync, table: string): string[] =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
const tables = (db: DatabaseSync): string[] =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map(
    (t) => t.name,
  )

test('TC-B0-01 sync.db 迁到 v2 并建三张业务表', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-sync-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'sync.db'))

  assert.equal(
    (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    2,
    'sync.db 版本应为 2',
  )
  for (const t of ['meta', 'sync_deletion', 'sync_rejected', 'sync_hashcache']) {
    assert.ok(tables(db).includes(t), `缺表 ${t}`)
  }
  db.close()
})

test('TC-B0-02 三表列集与设计稿一致（含 origin_device_id 可空）', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-sync-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'sync.db'))

  assert.deepEqual(columns(db, 'sync_deletion').sort(), [
    'deleted_at',
    'device_id',
    'id',
    'origin_device_id',
    'path',
    'size_bytes',
  ])
  assert.deepEqual(columns(db, 'sync_rejected').sort(), [
    'origin_device_id',
    'path',
    'rejected_at',
    'resolved_at',
    'size_bytes',
  ])
  assert.deepEqual(columns(db, 'sync_hashcache').sort(), ['computed_at', 'hash', 'mtime', 'path', 'size_bytes'])

  // origin_device_id 可空：PC 自己放入的文件为 NULL
  db.prepare(
    "INSERT INTO sync_deletion (id, path, deleted_at, device_id, origin_device_id, size_bytes) VALUES ('d1','media/video/a.mp4',1,'pc',NULL,10)",
  ).run()
  const row = db.prepare("SELECT origin_device_id FROM sync_deletion WHERE id='d1'").get() as {
    origin_device_id: string | null
  }
  assert.equal(row.origin_device_id, null)
  db.close()
})

test('TC-B0-03 三表只落 sync.db，library.db 一张都不长', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-sync-'))
  ensureDatabases(root)
  const sync = new DatabaseSync(join(root, 'sync.db'))
  const library = new DatabaseSync(join(root, 'library.db'))

  assert.equal(tables(library).filter((t) => t.startsWith('sync_')).length, 0, 'library.db 不许出现 sync_*')
  assert.equal(tables(sync).filter((t) => t.startsWith('sync_')).length, 3)
  sync.close()
  library.close()

  // 备份恢复后版本仍然对：把库拷出来再开一次
  const copy = mkdtempSync(join(tmpdir(), 'keeper-sync-copy-'))
  cpSync(root, copy, { recursive: true })
  const again = new DatabaseSync(join(copy, 'sync.db'))
  assert.equal((again.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 2)
  again.close()
})

test('TC-B0-04 错误码收敛：删两个漂移名，加三个同步码，P5 补 8 抓取码后终态 27 键', () => {
  const keys = Object.keys(errors)
  assert.equal(keys.length, 27, `终态应为 27 键（P5 补 8 抓取码），实得 ${keys.length}`)
  for (const k of ['E_SOURCE_EXISTS', 'E_RECIPE_INVALID', 'E_SIDECAR_DOWN', 'E_UNSUPPORTED']) {
    assert.ok(keys.includes(k), `缺 P5 抓取码 ${k}`)
  }
  for (const k of ['E_OFFSET', 'E_HASH_MISMATCH', 'E_REJECTED']) {
    assert.ok(keys.includes(k), `缺 ${k}`)
  }
  for (const k of ['E_SYNC_BUSY', 'E_SYNC_REJECTED']) {
    assert.ok(!keys.includes(k), `漂移名 ${k} 应已删除`)
  }
  assert.equal((errors as Record<string, { code: number }>).E_REJECTED.code, 2001)
  assert.equal((errors as Record<string, { code: number }>).E_OFFSET.code, 2002)
  assert.equal((errors as Record<string, { code: number }>).E_HASH_MISMATCH.code, 2003)
})
