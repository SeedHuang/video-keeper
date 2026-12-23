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
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { startTestServer } from './helpers/server.ts'

async function setup(withRoot: boolean) {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-libroute-'))
  ensureDatabases(dataRoot)
  const db = new DatabaseSync(join(dataRoot, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const session = issueSession(db, findAccount(db, 'admin')!.account_id, systemClock)

  let mediaRoot = ''
  let libraryDb: DatabaseSync | undefined
  if (withRoot) {
    mediaRoot = join(dataRoot, 'media-root')
    for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
      mkdirSync(join(mediaRoot, ...d.split('/')), { recursive: true })
    }
    writeFileSync(join(mediaRoot, 'media', 'video', 'a.mp4'), Buffer.alloc(1024))
    writeFileSync(join(mediaRoot, 'media', 'video', 'b.mp4'), Buffer.alloc(2048))
    const lib = new DatabaseSync(join(dataRoot, 'library.db'))
    scanAll(lib, mediaRoot)
    lib.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
    bindAll(lib, Date.now())
    libraryDb = lib
    writeFileSync(join(dataRoot, 'config.json'), JSON.stringify({ resourcePath: mediaRoot }), 'utf8')
  }

  const server = await startTestServer({ root: dataRoot, db, libraryDb })
  return { server, db, libraryDb, base: `http://127.0.0.1:${server.port}`, token: session.token as string }
}

test('TC-B0-08 未设置目录：/api/library/stats 回 409 且不含统计数字', async () => {
  const { server, db, base, token } = await setup(false)
  try {
    const res = await fetch(`${base}/api/library/stats`, { headers: { 'x-keeper-token': token } })
    assert.equal(res.status, 409)
    const body = (await res.json()) as Record<string, unknown>
    assert.equal(body.error, 'E_NO_RESOURCE')
    assert.ok(!('ipCount' in body), '不返回任何统计数字')
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B3-01/02 概览数据源：统计与最近入库只含已探测成功', async () => {
  const { server, db, base, token } = await setup(true)
  try {
    const stats = (await (await fetch(`${base}/api/library/stats`, { headers: { 'x-keeper-token': token } })).json()) as {
      ipCount: number
      fileCount: number
      usedBytes: number
    }
    assert.equal(stats.fileCount, 2)
    assert.equal(stats.usedBytes, 3072)
    assert.equal(stats.ipCount, 2)

    const recent = (await (
      await fetch(`${base}/api/library/files?onlyProbed=1&sort=updated&pageSize=10`, {
        headers: { 'x-keeper-token': token },
      })
    ).json()) as { items: unknown[]; total: number }
    assert.equal(recent.total, 2)
    assert.equal(recent.items.length, 2)
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B3-05 资源页数据源：分类计数与关键字过滤', async () => {
  const { server, db, base, token } = await setup(true)
  try {
    const all = (await (
      await fetch(`${base}/api/library/files?kind=all&pageSize=200`, { headers: { 'x-keeper-token': token } })
    ).json()) as { counts: Record<string, number>; total: number }
    assert.equal(all.total, 2)
    assert.equal(all.counts.video, 2)
    assert.equal(all.counts.all, 2)

    const filtered = (await (
      await fetch(`${base}/api/library/files?keyword=a.mp4`, { headers: { 'x-keeper-token': token } })
    ).json()) as { total: number; items: { path: string }[] }
    assert.equal(filtered.total, 1)
    assert.match(filtered.items[0].path, /a\.mp4$/)
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B3-12 登录态以服务端会话为准：/api/auth/session', async () => {
  const { server, db, base, token } = await setup(false)
  try {
    const ok = (await (await fetch(`${base}/api/auth/session`, { headers: { 'x-keeper-token': token } })).json()) as {
      authenticated: boolean
    }
    assert.equal(ok.authenticated, true)

    const anon = await fetch(`${base}/api/auth/session`)
    assert.equal(anon.status, 401)
    const body = (await anon.json()) as { authenticated: boolean }
    assert.equal(body.authenticated, false)
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B3-15 资源目录内列表：不把 ipinfo 当成素材', async () => {
  const { server, db, base, token } = await setup(true)
  try {
    const list = (await (
      await fetch(`${base}/api/library/files?pageSize=200`, { headers: { 'x-keeper-token': token } })
    ).json()) as { items: { path: string }[] }
    assert.ok(list.items.every((i) => !i.path.startsWith('ipinfo/')))
  } finally {
    await server.close()
    db.close()
  }
})
