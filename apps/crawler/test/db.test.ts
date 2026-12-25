import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../../pc/src/main/db/migrate.ts'

const SIX_TABLES = ['crawl_source', 'crawl_job', 'crawl_result', 'subtitle_job', 'subtitle_result', 'crawl_meta']
const FOUR_INDEXES = ['idx_job_state', 'idx_result_job', 'idx_sjob_state', 'idx_sres_job']

function makeRoot(): string {
  return mkdtempSync(join(tmpdir(), 'keeper-crawler-db-'))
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

function tables(root: string): string[] {
  const db = openCrawler(root)
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]
  db.close()
  return rows.map((r) => r.name)
}

test('P5 TC-B0-01 空库建出六表且 user_version = 3（six tables exist / user_version = 3）', () => {
  const root = makeRoot()
  ensureDatabases(root)

  const names = tables(root)
  for (const t of SIX_TABLES) assert.ok(names.includes(t), `缺表 ${t}`)
  const dup = names.filter((n) => /_(v2|new|old)$/.test(n))
  assert.deepEqual(dup, [], `出现重复前缀表 ${dup.join(',')}`)
  assert.equal(userVersion(root), 3, 'user_version = 3')
})

test('P5 TC-B0-02 列名 / 状态值域 / 四索引（state domain / index count = 4）', () => {
  const root = makeRoot()
  ensureDatabases(root)
  const db = openCrawler(root)

  const cols = (t: string): string[] =>
    (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name)
  for (const c of ['source_version', 'checkpoint_json', 'error', 'total_items', 'done_items']) {
    assert.ok(cols('crawl_job').includes(c), `crawl_job 缺列 ${c}`)
  }

  const jobState = "INSERT INTO crawl_job (id, source_id, source_version, state, entry_url, created_at) VALUES (?, 's', 1, ?, 'https://x.test', 1)"
  for (const s of ['queued', 'running', 'paused', 'done', 'failed', 'interrupted', 'canceled']) {
    assert.doesNotThrow(() => db.prepare(jobState).run(`ok-${s}`, s))
  }
  assert.throws(() => db.prepare(jobState).run('bad-job', 'running2'), /CHECK|constraint/i)

  const resultState =
    "INSERT INTO crawl_result (id, job_id, source_url, payload_json, match_status, created_at) VALUES (?, 'j', 'https://x.test', '{}', ?, 1)"
  for (const s of ['pending', 'matched', 'confirmed', 'rejected']) {
    assert.doesNotThrow(() => db.prepare(resultState).run(`r-${s}`, s))
  }
  assert.throws(() => db.prepare(resultState).run('bad-result', 'running2'), /CHECK|constraint/i)

  const subResultState =
    "INSERT INTO subtitle_result (id, job_id, provider_sub_id, state, created_at) VALUES (?, 'j', 'p', ?, 1)"
  for (const s of ['candidate', 'downloaded', 'bound', 'rejected']) {
    assert.doesNotThrow(() => db.prepare(subResultState).run(`sr-${s}`, s))
  }
  assert.throws(() => db.prepare(subResultState).run('bad-sr', 'running2'), /CHECK|constraint/i)

  const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as { name: string }[])
    .map((r) => r.name)
    .filter((n) => FOUR_INDEXES.includes(n))
  assert.equal(indexes.length, 4, 'index count = 4')
  assert.deepEqual([...indexes].sort(), [...FOUR_INDEXES].sort())

  const ddl = (t: string): string =>
    (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name = ?").get(t) as { sql: string }).sql
  assert.ok(!cols('crawl_result').includes('confidence'), 'crawl_result 无 confidence 列')
  assert.match(ddl('crawl_result'), /matched_ip_id TEXT/)
  assert.doesNotMatch(ddl('crawl_result'), /REFERENCES/i)
  assert.match(ddl('subtitle_job'), /ip_id TEXT/)
  assert.doesNotMatch(ddl('subtitle_job'), /REFERENCES/i)
  db.close()
})

test('P5 TC-B0-03 v1 老库升级保行、二次启动幂等、删库可重建（idempotent open keeps version）', () => {
  const root = makeRoot()
  const legacy = openCrawler(root)
  legacy.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);')
  legacy.exec("INSERT INTO meta (key, value) VALUES ('schemaVersion', '1');")
  legacy.exec('PRAGMA user_version = 1')
  legacy.close()

  ensureDatabases(root)
  const db = openCrawler(root)
  const kept = db.prepare("SELECT value FROM meta WHERE key = 'schemaVersion'").get() as { value: string } | undefined
  assert.equal(kept?.value, '1', 'v1 旧行被保留')
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
  for (const t of SIX_TABLES) assert.ok(names.some((n) => n.name === t), `缺表 ${t}`)
  db.close()
  assert.equal(userVersion(root), 3)

  const before = tables(root).length
  ensureDatabases(root)
  assert.equal(userVersion(root), 3, 'idempotent open keeps version')
  assert.equal(tables(root).length, before)

  rmSync(join(root, 'crawler.db'))
  ensureDatabases(root)
  assert.equal(userVersion(root), 3)
})
