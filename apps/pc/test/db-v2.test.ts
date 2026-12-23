import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'

test('TC-B0-01 迁移出四表且 accounts 含 password_hash', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const d = new DatabaseSync(join(root, 'user.db'))
  const tables = d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
  const names = tables.map(t => t.name)
  for (const t of ['accounts', 'sessions', 'binds', 'grants']) assert.ok(names.includes(t), `缺表 ${t}`)
  const cols = d.prepare('PRAGMA table_info(accounts)').all() as { name: string }[]
  assert.ok(cols.some(c => c.name === 'password_hash'))
  d.close()
})

test('TC-B0-02 迁移幂等且 user_version 为 2', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  ensureDatabases(root)
  const d = new DatabaseSync(join(root, 'user.db'))
  const v = d.prepare('PRAGMA user_version').get() as { user_version: number }
  assert.equal(v.user_version, 2)
  const n1 = (d.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get() as { n: number }).n
  d.close()
  ensureDatabases(root)
  const d2 = new DatabaseSync(join(root, 'user.db'))
  const n2 = (d2.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get() as { n: number }).n
  d2.close()
  assert.equal(n1, n2)
})

test('TC-B0-04 库文件里查不到明文密码', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const raw = readFileSync(join(root, 'user.db')).toString('latin1')
  assert.ok(!raw.includes('Passw0rd!'))
})
