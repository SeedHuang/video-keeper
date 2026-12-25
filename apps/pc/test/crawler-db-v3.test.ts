import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'

const SIX_TABLES = ['crawl_source', 'crawl_job', 'crawl_result', 'subtitle_job', 'subtitle_result', 'crawl_meta']

// v2 建表语句字面量：不从生产常量引用，避免生产改了测试跟着改
const V2_SCHEMA = `
CREATE TABLE IF NOT EXISTS crawl_source (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, recipe_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS crawl_job (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, source_version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','paused','done','failed','interrupted','canceled')),
  entry_url TEXT NOT NULL, total_items INTEGER, done_items INTEGER NOT NULL DEFAULT 0,
  checkpoint_json TEXT, error TEXT, created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_job_state ON crawl_job(state, created_at);
CREATE TABLE IF NOT EXISTS crawl_result (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, source_url TEXT NOT NULL, payload_json TEXT NOT NULL, confidence REAL,
  match_status TEXT NOT NULL CHECK (match_status IN ('pending','matched','confirmed','rejected')),
  matched_ip_id TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_result_job ON crawl_result(job_id, match_status);
CREATE TABLE IF NOT EXISTS subtitle_job (
  id TEXT PRIMARY KEY, ip_id TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'assrt', query TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','no_match','done','failed','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL, finished_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_sjob_state ON subtitle_job(state, created_at);
CREATE TABLE IF NOT EXISTS subtitle_result (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, provider_sub_id TEXT NOT NULL, lang TEXT, title TEXT,
  score REAL, state TEXT NOT NULL CHECK (state IN ('candidate','downloaded','bound','rejected')),
  local_path TEXT, source_url TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sres_job ON subtitle_result(job_id, state);
CREATE TABLE IF NOT EXISTS crawl_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

interface ResultRow {
  id: string
  job_id: string
  source_url: string
  payload_json: string
  match_status: string
  matched_ip_id: string | null
  created_at: number
}

function makeRoot(): string {
  return mkdtempSync(join(tmpdir(), 'keeper-crawler-v3-'))
}

function openCrawler(root: string): DatabaseSync {
  return new DatabaseSync(join(root, 'crawler.db'))
}

function userVersion(root: string): number {
  const db = openCrawler(root)
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
  db.close()
  return row.user_version
}

function columns(root: string, table: string, file = 'crawler.db'): string[] {
  const db = new DatabaseSync(join(root, file))
  try {
    return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
  } finally {
    db.close()
  }
}

function tableNames(root: string): string[] {
  const db = openCrawler(root)
  try {
    return (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (r) => r.name,
    )
  } finally {
    db.close()
  }
}

function backups(root: string): string[] {
  const dir = join(root, 'backup')
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((f) => f.startsWith('crawler.db-'))
}

test('TC-DB-01 v2 实库升级到 v3：crawl_result 无 confidence 列且既有行保留', () => {
  const root = makeRoot()
  const rows: ResultRow[] = [
    {
      id: 'r-1',
      job_id: 'j-1',
      source_url: 'https://x.test/a',
      payload_json: '{"title":"流浪地球","year":2019}',
      match_status: 'matched',
      matched_ip_id: 'ip-1',
      created_at: 1000,
    },
    {
      id: 'r-2',
      job_id: 'j-1',
      source_url: 'https://x.test/b',
      payload_json: '{"title":"未知"}',
      match_status: 'pending',
      matched_ip_id: null,
      created_at: 2000,
    },
  ]
  const old = openCrawler(root)
  old.exec(V2_SCHEMA)
  old.exec('PRAGMA user_version = 2')
  old.exec(
    "INSERT INTO crawl_job (id, source_id, source_version, state, entry_url, created_at) VALUES ('j-1', 's-1', 1, 'done', 'https://x.test', 500)",
  )
  const insertResult =
    'INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, matched_ip_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  for (const r of rows) {
    old.prepare(insertResult).run(r.id, r.job_id, r.source_url, r.payload_json, 0.9, r.match_status, r.matched_ip_id, r.created_at)
  }
  old.close()

  ensureDatabases(root)

  assert.equal(userVersion(root), 3, 'user_version 升到 3')
  const cols = columns(root, 'crawl_result')
  assert.ok(!cols.includes('confidence'), 'crawl_result 不再有 confidence 列')

  const db = openCrawler(root)
  try {
    const kept = db
      .prepare(
        'SELECT id, job_id, source_url, payload_json, match_status, matched_ip_id, created_at FROM crawl_result ORDER BY id',
      )
      .all() as unknown as ResultRow[]
    assert.equal(kept.length, 2, 'crawl_result 两行都保留')
    assert.deepEqual(kept.map((row) => ({ ...row })), rows, '既有行逐列保留')
    const jobs = db.prepare('SELECT count(*) AS n FROM crawl_job').get() as { n: number }
    assert.equal(jobs.n, 1, 'crawl_job 行保留')
  } finally {
    db.close()
  }

  const files = backups(root).filter((f) => f.startsWith('crawler.db-v2-'))
  assert.equal(files.length, 1, '生成 1 份升级前 v2 备份')
  assert.ok(columns(root, 'crawl_result', join('backup', files[0])).includes('confidence'), '备份保留 confidence 列')
})

test('TC-DB-02 空库直接建出 v3：六表齐、无 confidence、不产生备份', () => {
  const root = makeRoot()
  ensureDatabases(root)

  assert.equal(userVersion(root), 3, 'user_version = 3')
  const names = tableNames(root)
  for (const t of SIX_TABLES) assert.ok(names.includes(t), `缺表 ${t}`)
  assert.ok(!columns(root, 'crawl_result').includes('confidence'), 'crawl_result 无 confidence 列')
  const dir = join(root, 'backup')
  assert.ok(!existsSync(dir) || readdirSync(dir).length === 0, '新库不产生备份')
})

test('TC-DB-03 version=2 但无 crawl_* 表的老库升级不抛错，修复补出无 confidence 的表', () => {
  const root = makeRoot()
  const old = openCrawler(root)
  old.exec('CREATE TABLE accounts (account_id TEXT PRIMARY KEY);')
  old.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);')
  old.exec("INSERT INTO accounts (account_id) VALUES ('acc-1');")
  old.exec("INSERT INTO meta (key, value) VALUES ('k', 'v');")
  old.exec('PRAGMA user_version = 2')
  old.close()

  assert.doesNotThrow(() => ensureDatabases(root), '缺 crawl_* 表不抛 no such table')

  assert.equal(userVersion(root), 3, 'user_version 升到 3')
  const names = tableNames(root)
  for (const t of SIX_TABLES) assert.ok(names.includes(t), `修复补出 ${t}`)
  assert.ok(!columns(root, 'crawl_result').includes('confidence'), '补出的 crawl_result 无 confidence 列')
  for (const t of ['accounts', 'meta']) assert.ok(names.includes(t), `原表 ${t} 保留`)

  const db = openCrawler(root)
  try {
    assert.equal((db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number }).n, 1, 'accounts 行保留')
    const metaRows = db.prepare('SELECT key, value FROM meta').all() as { key: string; value: string }[]
    assert.ok(metaRows.some((r) => r.key === 'k' && r.value === 'v'), 'meta 原行保留')
  } finally {
    db.close()
  }
})

test('TC-DB-05 备份只留最近 3 份，二次打开不跳版本且不新增备份', () => {
  const root = makeRoot()
  const backupDir = join(root, 'backup')
  mkdirSync(backupDir, { recursive: true })
  for (const stamp of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']) {
    writeFileSync(join(backupDir, `crawler.db-v2-${stamp}.db`), '')
  }
  const old = openCrawler(root)
  old.exec(V2_SCHEMA)
  old.exec('PRAGMA user_version = 2')
  old.close()

  ensureDatabases(root)
  const afterUpgrade = backups(root)
  assert.ok(afterUpgrade.length > 0 && afterUpgrade.length <= 3, `备份保留 ≤3 份，实际 ${afterUpgrade.length}`)
  assert.equal(userVersion(root), 3)

  ensureDatabases(root)
  assert.equal(userVersion(root), 3, '二次打开版本仍 3')
  assert.deepEqual(backups(root).sort(), [...afterUpgrade].sort(), '二次打开不新增备份')
})

test('TC-DB-06 版本高于 target 拒开、v3 再打开不动、v1 老库升到 v3', () => {
  const futureRoot = makeRoot()
  const future = openCrawler(futureRoot)
  future.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);')
  future.exec('PRAGMA user_version = 4')
  future.close()
  assert.throws(() => ensureDatabases(futureRoot), /请升级程序/)
  assert.equal(userVersion(futureRoot), 4, '拒开后库版本仍 4')

  const v1Root = makeRoot()
  const legacy = openCrawler(v1Root)
  legacy.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);')
  legacy.exec("INSERT INTO meta (key, value) VALUES ('schemaVersion', '1');")
  legacy.exec('PRAGMA user_version = 1')
  legacy.close()
  ensureDatabases(v1Root)
  assert.equal(userVersion(v1Root), 3, 'v1 老库升到 3')
  const v1Db = openCrawler(v1Root)
  try {
    const kept = v1Db.prepare("SELECT value FROM meta WHERE key = 'schemaVersion'").get() as { value: string } | undefined
    assert.equal(kept?.value, '1', 'v1 旧行保留')
  } finally {
    v1Db.close()
  }
  const names = tableNames(v1Root)
  for (const t of SIX_TABLES) assert.ok(names.includes(t), `v1 升级后缺表 ${t}`)
  assert.ok(!columns(v1Root, 'crawl_result').includes('confidence'), 'v1 升级后 crawl_result 无 confidence 列')

  const v3Root = makeRoot()
  ensureDatabases(v3Root)
  const before = backups(v3Root).length
  ensureDatabases(v3Root)
  assert.equal(userVersion(v3Root), 3, 'v3 库再打开不动')
  assert.equal(backups(v3Root).length, before, 'v3 库再打开不产生备份')
})
