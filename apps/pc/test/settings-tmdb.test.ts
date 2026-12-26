import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { TmdbConfig, TmdbValidationError, TMDB_FILE } from '../src/main/config/tmdb.ts'
import type { SafeStorageLike } from '../src/main/crawler/secrets.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { startTestServer } from './helpers/server.ts'

function fakeCipher(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText) => Buffer.from(`enc:${plainText}`, 'utf8'),
    decryptString: (encrypted) => encrypted.toString('utf8').slice(4),
  }
}

test('TC-TMDB-CFG TMDB 令牌加密保存、仅内存回退与校验', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-tmdb-cfg-'))
  const tmdb = new TmdbConfig({ dir, cipher: fakeCipher() })
  assert.deepEqual(tmdb.getStatus(), { configured: false, persisted: false })
  assert.equal(tmdb.getToken(), null)

  // 校验非法入参
  assert.throws(() => tmdb.update({ token: '' }), (err: unknown) => err instanceof TmdbValidationError)
  assert.throws(() => tmdb.update({ token: 123 }), (err: unknown) => err instanceof TmdbValidationError)
  assert.throws(() => tmdb.update({}), (err: unknown) => err instanceof TmdbValidationError)

  const status = tmdb.update({ token: '  tmdb-read-token-123  ' })
  assert.deepEqual(status, { configured: true, persisted: true })
  assert.equal(tmdb.getToken(), 'tmdb-read-token-123')
  const raw = readFileSync(join(dir, TMDB_FILE), 'utf8')
  assert.ok(!raw.includes('tmdb-read-token-123'), '落盘文件不能包含明文令牌')
  const parsed = JSON.parse(raw) as { token?: { encoding?: string; value?: string } }
  assert.equal(parsed.token?.encoding, 'safeStorage')

  const reloaded = new TmdbConfig({ dir, cipher: fakeCipher() })
  assert.deepEqual(reloaded.getStatus(), { configured: true, persisted: true })
  assert.equal(reloaded.getToken(), 'tmdb-read-token-123')
  assert.deepEqual(reloaded.clearKey(), { configured: false, persisted: false })
  assert.equal(reloaded.getToken(), null)

  // 系统加密不可用：仅本次会话生效
  const memDir = mkdtempSync(join(tmpdir(), 'keeper-tmdb-mem-'))
  const mem = new TmdbConfig({ dir: memDir, cipher: null })
  assert.deepEqual(mem.update({ token: 'only-memory' }), { configured: true, persisted: false })
  assert.equal(mem.getToken(), 'only-memory')

  // 损坏文件：回退默认并把原文件留作 .bak
  const badDir = mkdtempSync(join(tmpdir(), 'keeper-tmdb-bad-'))
  writeFileSync(join(badDir, TMDB_FILE), '{broken')
  const bad = new TmdbConfig({ dir: badDir, cipher: fakeCipher() })
  assert.deepEqual(bad.getStatus(), { configured: false, persisted: false })
  assert.ok(existsSync(join(badDir, `${TMDB_FILE}.bak`)))
})

test('TC-TMDB-R1 TMDB 设置路由：鉴权、GET 不泄露令牌、PUT 保存、DELETE 清除', async () => {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-tmdb-route-'))
  ensureDatabases(dataRoot)
  const db = new DatabaseSync(join(dataRoot, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const session = issueSession(db, findAccount(db, 'admin')!.account_id, systemClock)
  const libraryDb = new DatabaseSync(join(dataRoot, 'library.db'))
  const tmdbDir = mkdtempSync(join(tmpdir(), 'keeper-tmdb-rt-'))
  const tmdb = new TmdbConfig({ dir: tmdbDir, cipher: fakeCipher() })
  const server = await startTestServer({ root: dataRoot, db, libraryDb, tmdb })
  const base = `http://127.0.0.1:${server.port}`
  const authHeaders = { 'x-keeper-token': session.token as string }
  const jsonHeaders = { ...authHeaders, 'content-type': 'application/json' }
  try {
    const noAuth = await fetch(`${base}/api/settings/tmdb`)
    assert.equal(noAuth.status, 401)

    const initial = await fetch(`${base}/api/settings/tmdb`, { headers: authHeaders })
    assert.equal(initial.status, 200)
    assert.deepEqual(await initial.json(), { configured: false, persisted: false })

    const bad = await fetch(`${base}/api/settings/tmdb`, {
      method: 'PUT',
      headers: jsonHeaders,
      body: JSON.stringify({ token: '   ' }),
    })
    assert.equal(bad.status, 400)
    assert.equal(((await bad.json()) as { error: string }).error, 'bad_request')

    const saved = await fetch(`${base}/api/settings/tmdb`, {
      method: 'PUT',
      headers: jsonHeaders,
      body: JSON.stringify({ token: 'tmdb-secret-token-999' }),
    })
    assert.equal(saved.status, 200)
    const savedText = await saved.text()
    assert.ok(!savedText.includes('tmdb-secret-token-999'), 'PUT 响应不能回显明文令牌')
    assert.deepEqual(JSON.parse(savedText), { configured: true, persisted: true })

    const got = await fetch(`${base}/api/settings/tmdb`, { headers: authHeaders })
    const gotText = await got.text()
    assert.ok(!gotText.includes('tmdb-secret-token-999'), 'GET 响应不能回显明文令牌')
    assert.deepEqual(JSON.parse(gotText), { configured: true, persisted: true })

    const cleared = await fetch(`${base}/api/settings/tmdb/key`, { method: 'DELETE', headers: authHeaders })
    assert.equal(cleared.status, 200)
    assert.deepEqual(await cleared.json(), { configured: false, persisted: false })
  } finally {
    await server.close()
  }
})
