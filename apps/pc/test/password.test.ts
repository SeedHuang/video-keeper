import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { hashPassword, validatePassword, verifyPassword } from '../src/main/account/password.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { fixedClock, systemClock } from '../src/main/clock.ts'

test('TC-B0-03 哈希串含算法与参数且可校验', () => {
  const h = hashPassword('Passw0rd!')
  assert.match(h, /^scrypt\$N=16384,r=8,p=1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/)
  assert.equal(verifyPassword('Passw0rd!', h), true)
  assert.equal(verifyPassword('Passw0rd?', h), false)
})

test('TC-B0-05 密码规则三条与失败原因', () => {
  assert.equal(validatePassword('admin', 'short1').ok, false)
  assert.equal(validatePassword('admin', 'onlyletters').ok, false)
  assert.equal(validatePassword('admin', 'admin').ok, false)
  assert.equal(validatePassword('admin', 'Passw0rd').ok, true)
})

test('TC-B0-05 不合规密码不落库', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  assert.equal(createAccount(db, 'admin', 'short', 1_000).ok, false)
  assert.equal((db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number }).n, 0)
  db.close()
})

test('TC-B0-03 建号后库里只存哈希串', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  createAccount(db, 'admin', 'Passw0rd!', 1_000)
  const row = findAccount(db, 'admin')
  assert.ok(row)
  assert.match(row.password_hash, /^scrypt\$/)
  assert.ok(!row.password_hash.includes('Passw0rd!'))
  db.close()
})

test('TC-B1-09 固定时钟与系统时钟都满足 Clock 契约', () => {
  assert.equal(fixedClock(1000).now(), 1000)
  assert.ok(systemClock.now() > 0)
})
