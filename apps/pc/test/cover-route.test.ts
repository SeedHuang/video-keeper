import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { startTestServer } from './helpers/server.ts'

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])

test('TC-COVER-R1 封面路由：登录校验、按 IP 读取本地缓存、缺失/非法 id 404', async () => {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-cover-route-'))
  ensureDatabases(dataRoot)
  const db = new DatabaseSync(join(dataRoot, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const session = issueSession(db, findAccount(db, 'admin')!.account_id, systemClock)
  const libraryDb = new DatabaseSync(join(dataRoot, 'library.db'))
  const coversDir = join(dataRoot, 'cache', 'covers')
  mkdirSync(coversDir, { recursive: true })
  writeFileSync(join(coversDir, 'ip_cover1.jpg'), JPEG)
  const server = await startTestServer({ root: dataRoot, db, libraryDb })
  const base = `http://127.0.0.1:${server.port}`
  try {
    const noAuth = await fetch(`${base}/api/library/cover/ip_cover1`)
    assert.equal(noAuth.status, 401)

    const ok = await fetch(`${base}/api/library/cover/ip_cover1`, {
      headers: { 'x-keeper-token': session.token as string },
    })
    assert.equal(ok.status, 200)
    assert.match(ok.headers.get('content-type') ?? '', /^image\/jpeg/)
    const bytes = Buffer.from(await ok.arrayBuffer())
    assert.deepEqual(bytes, JPEG)

    const missing = await fetch(`${base}/api/library/cover/ip_missing`, {
      headers: { 'x-keeper-token': session.token as string },
    })
    assert.equal(missing.status, 404)

    const bad = await fetch(`${base}/api/library/cover/${encodeURIComponent('../secret')}`, {
      headers: { 'x-keeper-token': session.token as string },
    })
    assert.equal(bad.status, 404)
  } finally {
    await server.close()
  }
})
