import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DB_FILES, resolveDataRoot } from '../src/main/db/paths.ts'
import { ensureDatabases } from '../src/main/db/migrate.ts'

test('TC-B2-01 空目录首次启动建出四库', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  const r = ensureDatabases(root)
  assert.deepEqual([...r.created].sort(), [...DB_FILES].sort())
  assert.equal(readdirSync(root).filter(f => f.endsWith('.db')).length, 4)
})

test('TC-B2-02 四库 user_version 可读且 >= 1', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  for (const f of DB_FILES) {
    const d = new DatabaseSync(join(root, f))
    const v = d.prepare('PRAGMA user_version').get() as { user_version: number }
    assert.ok(v.user_version >= 1, `${f} user_version=${v.user_version}`)
    d.close()
  }
})

test('TC-B2-03 迁移可重复执行且表数不变', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  const count = () => {
    const d = new DatabaseSync(join(root, 'user.db'))
    const r = d.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get() as { n: number }
    d.close()
    return r.n
  }
  const before = count()
  ensureDatabases(root)
  assert.equal(count(), before)
})

test('TC-B2-11 数据根不可写时报错含路径', () => {
  assert.throws(() => ensureDatabases('Z:\\keeper-not-exists\\x'), /Z:\\/)
})

test('TC-B2-12 缺一个库时只补建该库', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  rmSync(join(root, 'sync.db'))
  const r = ensureDatabases(root)
  assert.deepEqual(r.created, ['sync.db'])
  assert.equal(r.skipped.length, 3)
})

test('TC-B2-08 库被独占占用时不静默成功', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  const holder = new DatabaseSync(join(root, 'library.db'))
  holder.exec('BEGIN EXCLUSIVE')
  try {
    assert.throws(() => ensureDatabases(root))
  } finally {
    holder.exec('ROLLBACK')
    holder.close()
  }
})

test('TC-B2-09 库只读时不静默成功', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  chmodSync(join(root, 'user.db'), 0o444)
  try {
    assert.throws(() => ensureDatabases(root), /迁移失败|打开库失败/)
  } finally {
    chmodSync(join(root, 'user.db'), 0o666)
  }
})

test('TC-B2-11 数据根解析：KEEPER_DATA_DIR 覆盖默认值', () => {
  assert.equal(resolveDataRoot({ KEEPER_DATA_DIR: 'D:\\keeper-data' }), 'D:\\keeper-data')
  assert.match(resolveDataRoot({}), /\.video-keeper$/)
})
