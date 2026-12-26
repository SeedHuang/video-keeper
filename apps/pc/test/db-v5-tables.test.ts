import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { LIBRARY_CHAIN } from '../src/main/db/migrations/library.ts'

const tables = (db: DatabaseSync): string[] =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map(
    (r) => r.name,
  )

test('TC-DSV5-01 新库 user_version=6、schemaVersion=6、同步表与重封装列/索引存在', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v5-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  try {
    assert.equal(LIBRARY_CHAIN.target, 6)
    assert.equal((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 6)
    const meta = db.prepare("SELECT value FROM library_meta WHERE key = 'schemaVersion'").get() as { value: string }
    assert.equal(meta.value, '6')
    const names = tables(db)
    for (const t of ['library_deepseek_sync', 'library_sync_run', 'library_sync_item']) {
      assert.ok(names.includes(t), `缺表 ${t}`)
    }
    const idx = (db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as { name: string }[]).map(
      (r) => r.name,
    )
    assert.ok(idx.includes('idx_ldsync_ip'))
    assert.ok(idx.includes('idx_lsync_item_run'))
    const cols = (db.prepare('PRAGMA table_info(library_deepseek_sync)').all() as { name: string }[]).map((c) => c.name)
    for (const c of ['key', 'ip_id', 'kind', 'status', 'synced_at', 'model', 'schema_version', 'candidates_json', 'error', 'fail_count', 'updated_at']) {
      assert.ok(cols.includes(c), `缺列 ${c}`)
    }
    const runCols = (db.prepare('PRAGMA table_info(library_sync_run)').all() as { name: string }[]).map((c) => c.name)
    for (const c of ['cancelled', 'ambiguous', 'skipped', 'error', 'started_at', 'finished_at']) {
      assert.ok(runCols.includes(c), `library_sync_run 缺列 ${c}`)
    }
    const fileCols = (db.prepare('PRAGMA table_info(library_file)').all() as { name: string }[]).map((c) => c.name)
    for (const c of ['origin_hash', 'pack_state', 'pack_error']) {
      assert.ok(fileCols.includes(c), `library_file 缺列 ${c}`)
    }
    assert.ok(idx.includes('idx_lfile_pack'))
    assert.ok(idx.includes('idx_lfile_origin_hash'))
  } finally {
    db.close()
  }
})

test('TC-DSV5-02 v4 旧库升级到当前版本：旧行保留、新表/新列补齐，可重复启动', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v5-up-'))
  const path = join(root, 'library.db')
  const old = new DatabaseSync(path)
  old.exec(LIBRARY_CHAIN.steps[1] as string)
  old.exec('PRAGMA user_version = 1')
  for (const v of [2, 3, 4]) old.exec(LIBRARY_CHAIN.steps[v] as string)
  old.exec('PRAGMA user_version = 4')
  old.prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip_old','movie',NULL,'旧片',2020,'',1)").run()
  old.close()

  ensureDatabases(root)
  ensureDatabases(root)
  const db = new DatabaseSync(path)
  try {
    assert.equal((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 6)
    assert.equal((db.prepare("SELECT value FROM library_meta WHERE key = 'schemaVersion'").get() as { value: string }).value, '6')
    const kept = db.prepare("SELECT title FROM library_ip WHERE id = 'ip_old'").get() as { title: string } | undefined
    assert.equal(kept?.title, '旧片')
    for (const t of ['library_deepseek_sync', 'library_sync_run', 'library_sync_item']) {
      assert.ok(tables(db).includes(t), `升级后缺表 ${t}`)
    }
  } finally {
    db.close()
  }
})

test('TC-DSV5-03 db-repair 对版本已到 5 但缺表的库补齐（OPTIONAL_TABLES）', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v5-repair-'))
  ensureDatabases(root)
  const path = join(root, 'library.db')
  const db = new DatabaseSync(path)
  db.exec('DROP TABLE library_deepseek_sync')
  db.close()
  ensureDatabases(root)
  const db2 = new DatabaseSync(path)
  try {
    assert.ok(tables(db2).includes('library_deepseek_sync'))
  } finally {
    db2.close()
  }
})
