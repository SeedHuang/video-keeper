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

const SIZE = 4096

async function setup() {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-range-'))
  const mediaRoot = join(dataRoot, 'media-root')
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(mediaRoot, ...d.split('/')), { recursive: true })
  }
  const bytes = Buffer.alloc(SIZE)
  for (let i = 0; i < SIZE; i += 1) bytes[i] = i % 256
  writeFileSync(join(mediaRoot, 'media', 'video', 'sample.mp4'), bytes)

  ensureDatabases(dataRoot)
  const db = new DatabaseSync(join(dataRoot, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const account = findAccount(db, 'admin')!
  const session = issueSession(db, account.account_id, systemClock)

  writeFileSync(join(dataRoot, 'config.json'), JSON.stringify({ resourcePath: mediaRoot }), 'utf8')
  const server = await startTestServer({ root: dataRoot, db })
  const base = `http://127.0.0.1:${server.port}`
  return { server, db, base, token: session.token as string }
}

test('TC-B2-11 Range 请求回 206 与精确 Content-Range', async () => {
  const { server, db, base, token } = await setup()
  try {
    const res = await fetch(`${base}/api/media/file?path=media/video/sample.mp4`, {
      headers: { 'x-keeper-token': token, range: 'bytes=0-1023' },
    })
    assert.equal(res.status, 206)
    assert.equal(res.headers.get('content-range'), `bytes 0-1023/${SIZE}`)
    assert.equal(res.headers.get('accept-ranges'), 'bytes')
    const body = Buffer.from(await res.arrayBuffer())
    assert.equal(body.length, 1024)

    // 头与查询参数两种凭据写法等价
    const viaQuery = await fetch(`${base}/api/media/file?path=media/video/sample.mp4&token=${token}`, {
      headers: { range: 'bytes=0-1023' },
    })
    assert.equal(viaQuery.status, 206)
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B2-12 越界 Range 回 416，不返回全量', async () => {
  const { server, db, base, token } = await setup()
  try {
    const res = await fetch(`${base}/api/media/file?path=media/video/sample.mp4`, {
      headers: { 'x-keeper-token': token, range: `bytes=${SIZE}-` },
    })
    assert.equal(res.status, 416)
    assert.equal(res.headers.get('content-range'), `bytes */${SIZE}`)
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B2-13 无 Range 回 200 且带 Accept-Ranges；无 token 回 401', async () => {
  const { server, db, base, token } = await setup()
  try {
    const full = await fetch(`${base}/api/media/file?path=media/video/sample.mp4`, {
      headers: { 'x-keeper-token': token },
    })
    assert.equal(full.status, 200)
    assert.equal(full.headers.get('accept-ranges'), 'bytes')
    assert.equal(Buffer.from(await full.arrayBuffer()).length, SIZE)

    const anon = await fetch(`${base}/api/media/file?path=media/video/sample.mp4`)
    assert.equal(anon.status, 401)

    const badToken = await fetch(`${base}/api/media/file?path=media/video/sample.mp4&token=deadbeef`)
    assert.equal(badToken.status, 401)
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B2-14 suffix range 与开放式 range 两种写法', async () => {
  const { server, db, base, token } = await setup()
  try {
    const suffix = await fetch(`${base}/api/media/file?path=media/video/sample.mp4`, {
      headers: { 'x-keeper-token': token, range: 'bytes=-1024' },
    })
    assert.equal(suffix.status, 206)
    assert.equal(suffix.headers.get('content-range'), `bytes ${SIZE - 1024}-${SIZE - 1}/${SIZE}`)
    assert.equal(Buffer.from(await suffix.arrayBuffer()).length, 1024)

    const open = await fetch(`${base}/api/media/file?path=media/video/sample.mp4`, {
      headers: { 'x-keeper-token': token, range: 'bytes=1024-' },
    })
    assert.equal(open.status, 206)
    assert.equal(open.headers.get('content-range'), `bytes 1024-${SIZE - 1}/${SIZE}`)
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B2-15 路径穿越被拒，只服务 resource 内文件', async () => {
  const { server, db, base, token } = await setup()
  try {
    for (const bad of ['../../Windows/win.ini', 'C:\\Windows\\win.ini']) {
      const res = await fetch(`${base}/api/media/file?path=${encodeURIComponent(bad)}`, {
        headers: { 'x-keeper-token': token },
      })
      assert.equal(res.status, 403, `${bad} 应被拒`)
    }

    // 二次编码后不会穿越出去：要么被拒，要么按「根内不存在」处理，绝不能 200
    const encoded = await fetch(`${base}/api/media/file?path=..%2F..%2FWindows%2Fwin.ini`, {
      headers: { 'x-keeper-token': token },
    })
    assert.ok([403, 404].includes(encoded.status), `二次编码不得读到根外文件，实得 ${encoded.status}`)
  } finally {
    await server.close()
    db.close()
  }
})
