import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { BASE_META } from '../src/main/db/migrations/base.ts'
import { CHAINS } from '../src/main/db/migrations/index.ts'

const tables = (db: DatabaseSync) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name)

const version = (db: DatabaseSync) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version

test('TC-B0-01 四库分链：library.db 有资源表，user.db 查不到 library_file', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p3-'))
  ensureDatabases(root)

  const lib = new DatabaseSync(join(root, 'library.db'))
  for (const t of ['library_file', 'library_ip', 'library_binding', 'library_meta']) {
    assert.ok(tables(lib).includes(t), `library.db 缺表 ${t}`)
  }
  lib.close()

  const user = new DatabaseSync(join(root, 'user.db'))
  const names = tables(user)
  assert.ok(names.includes('accounts'), 'user.db 应有 accounts')
  assert.ok(!names.includes('library_file'), 'user.db 不该有 library_file')
  user.close()
})

test('TC-B0-02 library.db 四表列齐，library_meta 存版本键；user.db 保留 meta', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p3-'))
  ensureDatabases(root)

  const lib = new DatabaseSync(join(root, 'library.db'))
  const cols = (t: string) => (lib.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name)
  for (const c of ['probe_state', 'probe_json', 'state', 'size_bytes', 'mtime']) assert.ok(cols('library_file').includes(c), c)
  for (const c of ['shard', 'title', 'kind']) assert.ok(cols('library_ip').includes(c), c)
  for (const c of ['ip_id', 'role', 'ord']) assert.ok(cols('library_binding').includes(c), c)
  assert.deepEqual(cols('library_meta').sort(), ['key', 'value'])

  lib.prepare('INSERT OR REPLACE INTO library_meta (key, value) VALUES (?, ?)').run('schemaVersion', '1')
  const row = lib.prepare("SELECT value FROM library_meta WHERE key = 'schemaVersion'").get() as { value: string }
  assert.equal(row.value, '1')
  lib.close()

  const user = new DatabaseSync(join(root, 'user.db'))
  const names = tables(user)
  assert.ok(names.includes('meta'), 'user.db 应保留 meta')
  assert.ok(!names.includes('library_meta') && !names.includes('auth_meta'), 'user.db 不该有 library_meta / auth_meta')
  user.close()
})

test('TC-B0-03 迁移幂等、四库版本各自递进、迁移前备份只留 3 份', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p3-'))
  // 造一个 v1 的 user.db，触发 1→2 的迁移与备份
  const seed = new DatabaseSync(join(root, 'user.db'))
  seed.exec(BASE_META)
  seed.exec('PRAGMA user_version = 1')
  seed.close()
  // 预置 4 份旧备份，验证裁剪到 3 份
  mkdirSync(join(root, 'backup'), { recursive: true })
  for (let i = 1; i <= 4; i += 1) {
    writeFileSync(join(root, 'backup', `user.db-v1-2020-01-0${i}.db`), 'old')
  }

  ensureDatabases(root)
  ensureDatabases(root)

  const want = Object.fromEntries(Object.entries(CHAINS).map(([file, chain]) => [file, chain.target]))
  for (const [file, v] of Object.entries(want)) {
    const db = new DatabaseSync(join(root, file))
    assert.equal(version(db), v, `${file} 版本应为 ${v}`)
    db.close()
  }

  const backups = readdirSync(join(root, 'backup')).filter((f) => f.startsWith('user.db-v'))
  assert.equal(backups.length, 3, `备份应只留 3 份，实得 ${backups.length}`)

  // 幂等：再跑一次，表数不变
  const db = new DatabaseSync(join(root, 'user.db'))
  const before = tables(db).length
  db.close()
  ensureDatabases(root)
  const again = new DatabaseSync(join(root, 'user.db'))
  assert.equal(tables(again).length, before)
  again.close()
})

test('TC-B0-04 库版本高于程序支持时拒绝打开', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p3-'))
  const db = new DatabaseSync(join(root, 'library.db'))
  db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`)
  db.exec('PRAGMA user_version = 99')
  db.close()

  assert.throws(() => ensureDatabases(root), /高于程序支持/)
})

const colsOf = (db: DatabaseSync, table: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)

function makeV3Fixture(root: string): DatabaseSync {
  const db = new DatabaseSync(join(root, 'library.db'))
  db.exec(`
CREATE TABLE library_file (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, format TEXT NOT NULL, size_bytes INTEGER NOT NULL, mtime INTEGER NOT NULL, hash TEXT, probe_state TEXT NOT NULL DEFAULT 'pending', probe_json TEXT, state TEXT NOT NULL DEFAULT 'usable', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE library_ip (id TEXT PRIMARY KEY, kind TEXT NOT NULL, content_type TEXT, title TEXT NOT NULL, year INTEGER, shard TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE library_binding (material_id TEXT PRIMARY KEY, ip_id TEXT NOT NULL, role TEXT NOT NULL, ord INTEGER NOT NULL DEFAULT 0);
CREATE TABLE library_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO library_meta (key, value) VALUES ('schemaVersion', '3');
CREATE TABLE library_person (id TEXT PRIMARY KEY, name TEXT NOT NULL, is_character INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE TABLE library_credit (ip_id TEXT NOT NULL, person_id TEXT NOT NULL, role TEXT NOT NULL, ord INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (ip_id, person_id, role));
INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-old-1','movie',NULL,'旧片一',2001,'',10);
INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-old-2','movie',NULL,'旧片二',2002,'',20);
INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, created_at, updated_at) VALUES ('mat-1','media/video/a.mp4','video','MP4',10,1,1,1);
INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES ('mat-1','ip-old-1','primary',0);
INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES ('mat-2','ip-old-2','primary',0);
INSERT INTO library_person (id, name, is_character, updated_at) VALUES ('per-1','旧导演',0,1);
INSERT INTO library_credit (ip_id, person_id, role, ord) VALUES ('ip-old-1','per-1','director',1);
PRAGMA user_version = 3;
`)
  return db
}

test('TC-006 migration v4 adds columns and tables', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v4-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  assert.equal(version(db), 5, 'user_version = 5')
  assert.deepEqual(
    colsOf(db, 'library_ip').sort(),
    ['content_type', 'id', 'kind', 'shard', 'title', 'updated_at', 'year'].concat([
      'overview', 'air_date', 'num', 'is_character', 'foreign_name', 'poster', 'season', 'episode',
    ]).sort(),
    'column set exact',
  )
  const names = tables(db)
  for (const t of ['library_edge', 'library_cast_pair', 'library_tag', 'library_ip_tag']) {
    assert.ok(names.includes(t), `缺表 ${t}`)
  }
  const meta = db.prepare("SELECT value FROM library_meta WHERE key = 'schemaVersion'").get() as { value: string }
  assert.equal(meta.value, '5', 'library_meta.schemaVersion 与 user_version 一致')
  db.close()
})

test('TC-007 v3 -> v4 upgrade keeps rows', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v4-up-'))
  makeV3Fixture(root).close()
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  assert.equal(version(db), 5)
  const ids = (db.prepare('SELECT id FROM library_ip ORDER BY id').all() as { id: string }[]).map((r) => r.id)
  assert.deepEqual(ids, ['ip-old-1', 'ip-old-2'], 'no rows lost')
  assert.equal(
    (db.prepare('SELECT COUNT(*) AS c FROM library_credit').get() as { c: number }).c,
    1,
    '旧 library_credit 行未被清空',
  )
  assert.ok(readdirSync(join(root, 'backup')).some((f) => f.startsWith('library.db-v3-')), '生成 v3 备份')
  const row = db.prepare('SELECT * FROM library_ip WHERE id = ?').get('ip-old-1') as Record<string, unknown>
  assert.equal(row.title, '旧片一')
  assert.equal(row.year, 2001)
  for (const col of ['overview', 'air_date', 'num', 'is_character', 'foreign_name', 'poster', 'season', 'episode']) {
    assert.equal(row[col], null, `new cols null after upgrade: ${col}`)
  }
  db.close()
})

test('TC-008 no rows lost and column set exact on upgrade', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v4-exact-'))
  makeV3Fixture(root).close()
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  assert.equal(colsOf(db, 'library_ip').length, 15, 'column set exact: 15 列')
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM library_ip').get() as { c: number }).c, 2, 'no rows lost')
  db.close()
})

test('TC-009 edge columns / castpair columns / TC-059 single authority', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v4-iso-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  assert.deepEqual(colsOf(db, 'library_edge').sort(), ['child_id', 'ord', 'parent_id', 'relation'], 'edge columns')
  assert.deepEqual(
    colsOf(db, 'library_cast_pair').sort(),
    ['actor_id', 'character_id', 'id', 'ip_id', 'ord', 'role'],
    'castpair columns',
  )
  db.prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-1','episode','episode','九门',2024,'',1)").run()
  db.prepare("INSERT INTO library_person (id, name, is_character, updated_at) VALUES ('per-a','甲',0,1)").run()
  db.prepare("INSERT INTO library_credit (ip_id, person_id, role, ord) VALUES ('ip-1','per-a','actor',1)").run()
  db.prepare("INSERT INTO library_cast_pair (id, ip_id, character_id, actor_id, role, ord) VALUES ('cp-1','ip-1',NULL,'per-a','lead',1)").run()
  const creditActors = (db.prepare("SELECT COUNT(*) AS c FROM library_credit WHERE role = 'actor'").get() as { c: number }).c
  const derived = (db.prepare('SELECT COUNT(*) AS c FROM library_cast_pair').get() as { c: number }).c
  assert.equal(derived, creditActors, 'single authority: cast_pair 与 credit(actor) 派生一致')
  db.close()
})

test('TC-054 upgrade keeps bound ip id', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v4-bind-'))
  makeV3Fixture(root).close()
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  const bind = db.prepare("SELECT ip_id FROM library_binding WHERE material_id = 'mat-1'").get() as { ip_id: string }
  assert.equal(bind.ip_id, 'ip-old-1', 'bound ip id kept')
  const ipRow = db.prepare("SELECT id FROM library_ip WHERE id = 'ip-old-1'").get() as { id: string } | undefined
  assert.equal(ipRow?.id, 'ip-old-1', 'bound ip id kept: 行仍在')
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM library_file').get() as { c: number }).c, 1, '旧文件行不丢')
  db.close()
})

test('TC-058 upgrade does not backfill crawl_result', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v4-nobf-'))
  makeV3Fixture(root).close()
  ensureDatabases(root)
  const crawler = new DatabaseSync(join(root, 'crawler.db'))
  const cols = (crawler.prepare('PRAGMA table_info(crawl_result)').all() as { name: string }[]).map((c) => c.name)
  assert.ok(!cols.includes('overview'), 'no backfill of crawl_result')
  const rows = crawler.prepare('SELECT COUNT(*) AS c FROM crawl_result').get() as { c: number }
  assert.equal(rows.c, 0, '历史 crawl_result 不回填')
  crawler.close()
  const db = new DatabaseSync(join(root, 'library.db'))
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM library_meta WHERE key LIKE '%backfill%'").get() as { c: number }).c, 0)
  db.close()
})

test('TC-010 idempotent open / backup keep 3 / version above target rejects', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-v4-idem-'))
  ensureDatabases(root)
  const db1 = new DatabaseSync(join(root, 'library.db'))
  const v1 = version(db1)
  const t1 = tables(db1).length
  db1.close()
  ensureDatabases(root)
  const db2 = new DatabaseSync(join(root, 'library.db'))
  assert.equal(v1, 5, 'idempotent open: 版本 = 5')
  assert.equal(version(db2), 5, 'idempotent open: 再打开仍是 5')
  assert.equal(tables(db2).length, t1, 'idempotent open: 表数不变')
  db2.close()

  // backup keep 3：造 4 份旧备份，再触发一次迁移
  const up = mkdtempSync(join(tmpdir(), 'keeper-v4-bak-'))
  makeV3Fixture(up).close()
  mkdirSync(join(up, 'backup'), { recursive: true })
  for (let i = 1; i <= 4; i += 1) writeFileSync(join(up, 'backup', `library.db-v1-2020-01-0${i}.db`), 'old')
  ensureDatabases(up)
  assert.ok(readdirSync(join(up, 'backup')).filter((f) => f.startsWith('library.db-v')).length <= 3, 'backup keep 3')

  // version above target rejects：含库路径与目标版本号
  const high = mkdtempSync(join(tmpdir(), 'keeper-v4-high-'))
  const seed = new DatabaseSync(join(high, 'library.db'))
  seed.exec('PRAGMA user_version = 6')
  seed.close()
  assert.throws(() => ensureDatabases(high), /library\.db.*6.*5|6.*5/, 'version above target rejects')
})
