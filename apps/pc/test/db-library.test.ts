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
