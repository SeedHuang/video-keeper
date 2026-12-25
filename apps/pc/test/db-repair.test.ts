import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { LIBRARY_CHAIN } from '../src/main/db/migrations/library.ts'

const OLD_LIBRARY_V1 = `
CREATE TABLE IF NOT EXISTS library_file (
  id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, format TEXT NOT NULL,
  size_bytes INTEGER NOT NULL, mtime INTEGER NOT NULL, hash TEXT,
  probe_state TEXT NOT NULL DEFAULT 'pending', probe_json TEXT,
  state TEXT NOT NULL DEFAULT 'usable', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS library_ip (id TEXT PRIMARY KEY, kind TEXT NOT NULL, content_type TEXT, title TEXT NOT NULL, year INTEGER, shard TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS library_binding (material_id TEXT PRIMARY KEY, ip_id TEXT NOT NULL, role TEXT NOT NULL, ord INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS library_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

test('TC-B3-18 老库版本号已到 2 但缺 lang / probe_error 时启动补齐', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-db-repair-'))
  const old = new DatabaseSync(join(root, 'library.db'))
  old.exec(OLD_LIBRARY_V1)
  old.exec('PRAGMA user_version = 2')
  old.close()

  ensureDatabases(root)

  const db = new DatabaseSync(join(root, 'library.db'))
  try {
    const columns = (db.prepare('PRAGMA table_info(library_file)').all() as { name: string }[]).map((c) => c.name)
    assert.ok(columns.includes('lang'), '补齐 lang 列')
    assert.ok(columns.includes('probe_error'), '补齐 probe_error 列')
    const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    assert.equal(version, LIBRARY_CHAIN.target, '版本号升到当前迁移目标，补列本身不额外跳版本')
  } finally {
    db.close()
  }
})

test('TC-B3-19 crawler.db 版本号已到 2 却没有抓取表时启动补齐', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-db-repair-crawler-'))
  const old = new DatabaseSync(join(root, 'crawler.db'))
  // 模拟被写成了别的库的形状：只有账号表，没有 crawl_*
  old.exec('CREATE TABLE IF NOT EXISTS accounts (account_id TEXT PRIMARY KEY);')
  old.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);")
  old.exec('PRAGMA user_version = 2')
  old.close()

  ensureDatabases(root)

  const db = new DatabaseSync(join(root, 'crawler.db'))
  try {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (row) => row.name,
    )
    for (const table of ['crawl_source', 'crawl_job', 'crawl_result', 'subtitle_job', 'subtitle_result', 'crawl_meta']) {
      assert.ok(tables.includes(table), `补齐抓取表 ${table}`)
    }
    const cols = (db.prepare('PRAGMA table_info(crawl_result)').all() as { name: string }[]).map((c) => c.name)
    assert.ok(!cols.includes('confidence'), '补出的 crawl_result 无 confidence 列')
    const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    assert.equal(version, 3, '补表不跳版本，仍由迁移链管版本号')
  } finally {
    db.close()
  }
})
