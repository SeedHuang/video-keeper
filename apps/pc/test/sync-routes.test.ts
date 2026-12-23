import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { fileHash } from '../src/main/sync/hash.ts'
import {
  SyncError,
  listDeletions,
  listRejected,
  mergeExclude,
  mergeProgress,
  pruneDeletions,
  pruneRejected,
  recordDeletion,
  recordRejection,
  resolveRejected,
  writeChunk,
} from '../src/main/sync/service.ts'
import { startTestServer } from './helpers/server.ts'

async function setup() {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-sync-route-'))
  const mediaRoot = join(dataRoot, 'media-root')
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(mediaRoot, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(dataRoot)

  const userDb = new DatabaseSync(join(dataRoot, 'user.db'))
  createAccount(userDb, 'admin', 'Keeper2026pw', Date.now())
  const token = issueSession(userDb, findAccount(userDb, 'admin')!.account_id, systemClock).token as string

  const libraryDb = new DatabaseSync(join(dataRoot, 'library.db'))
  const syncDb = new DatabaseSync(join(dataRoot, 'sync.db'))
  writeFileSync(join(dataRoot, 'config.json'), JSON.stringify({ resourcePath: mediaRoot }), 'utf8')

  const server = await startTestServer({ root: dataRoot, db: userDb, libraryDb, syncDb })
  const base = `http://127.0.0.1:${server.port}`
  const auth = { 'x-keeper-token': token }
  return { dataRoot, mediaRoot, userDb, libraryDb, syncDb, server, base, auth }
}

const put = (file: string, size = 1024) => writeFileSync(file, Buffer.alloc(size, 9))

test('TC-B1-01 hash 缓存命中：多轮 manifest 只算一次', async () => {
  const s = await setup()
  try {
    put(join(s.mediaRoot, 'media', 'video', 'a.mp4'), 2048)
    scanAll(s.libraryDb, s.mediaRoot)

    const first = (await (await fetch(`${s.base}/sync/manifest?includeHash=1`, { headers: s.auth })).json()) as {
      items: { path: string; hash?: string }[]
    }
    const stamp = (s.syncDb.prepare("SELECT computed_at FROM sync_hashcache WHERE path='media/video/a.mp4'").get() as {
      computed_at: number
    }).computed_at

    const second = (await (await fetch(`${s.base}/sync/manifest?includeHash=1`, { headers: s.auth })).json()) as {
      items: { path: string; hash?: string }[]
    }
    const stamp2 = (s.syncDb.prepare("SELECT computed_at FROM sync_hashcache WHERE path='media/video/a.mp4'").get() as {
      computed_at: number
    }).computed_at

    assert.equal(first.items[0].hash, second.items[0].hash)
    assert.equal(stamp, stamp2, '第二轮命中缓存，computed_at 不变')
    assert.match(first.items[0].hash ?? '', /^[0-9a-f]{64}$/)
  } finally {
    await s.server.close()
  }
})

test('TC-B1-02/03 manifest 字段齐、dataVersion 与分片配套、默认不给 hash', async () => {
  const s = await setup()
  try {
    put(join(s.mediaRoot, 'media', 'video', 'b.mp4'))
    scanAll(s.libraryDb, s.mediaRoot)
    s.libraryDb.prepare("INSERT INTO library_meta (key, value) VALUES ('dataVersion:library','7') ON CONFLICT(key) DO UPDATE SET value='7'").run()

    const body = (await (await fetch(`${s.base}/sync/manifest`, { headers: s.auth })).json()) as {
      dataVersion: number
      generatedAt: number
      total: number
      items: { path: string; size: number; mtime: number; kind: string; hash?: string }[]
    }
    assert.equal(body.dataVersion, 7)
    assert.equal(body.total, 1)
    const item = body.items[0]
    assert.equal(item.path, 'media/video/b.mp4')
    assert.equal(item.size, 1024)
    assert.equal(typeof item.mtime, 'number')
    assert.equal(item.kind, 'video')
    assert.equal(item.hash, undefined, '默认不带 hash')
  } finally {
    await s.server.close()
  }
})

test('TC-B1-04 无 token / 伪 token 一律 401 且不吐清单', async () => {
  const s = await setup()
  try {
    const anon = await fetch(`${s.base}/sync/manifest`)
    assert.equal(anon.status, 401)
    const fake = await fetch(`${s.base}/sync/manifest`, { headers: { 'x-keeper-token': 'deadbeef' } })
    assert.equal(fake.status, 401)
    assert.ok(!JSON.stringify(await fake.json()).includes('media/'))
  } finally {
    await s.server.close()
  }
})

test('TC-B1-05 manifest 不含 .part 与非白名单目录；空 resource 给空清单', async () => {
  const s = await setup()
  try {
    put(join(s.mediaRoot, 'media', 'video', 'ok.mp4'))
    writeFileSync(join(s.mediaRoot, 'media', 'video', 'x.mp4.part'), Buffer.alloc(10))
    mkdirSync(join(s.mediaRoot, 'ipinfo', 'data'), { recursive: true })
    writeFileSync(join(s.mediaRoot, 'ipinfo', 'data', 'library.json'), '{}')
    scanAll(s.libraryDb, s.mediaRoot)

    const body = (await (await fetch(`${s.base}/sync/manifest`, { headers: s.auth })).json()) as { items: { path: string }[] }
    assert.deepEqual(body.items.map((i) => i.path), ['media/video/ok.mp4'])
  } finally {
    await s.server.close()
  }
})

test('TC-B1-06/07/08 同步端点 Range：206 / 200 / 416', async () => {
  const s = await setup()
  try {
    put(join(s.mediaRoot, 'media', 'video', 'r.mp4'), 4096)
    const url = `${s.base}/sync/file?path=media/video/r.mp4`

    const partial = await fetch(url, { headers: { ...s.auth, range: 'bytes=0-1023' } })
    assert.equal(partial.status, 206)
    assert.equal(partial.headers.get('content-range'), 'bytes 0-1023/4096')
    assert.equal(Buffer.from(await partial.arrayBuffer()).length, 1024)

    const full = await fetch(url, { headers: s.auth })
    assert.equal(full.status, 200)
    assert.equal(full.headers.get('accept-ranges'), 'bytes')

    const bad = await fetch(url, { headers: { ...s.auth, range: 'bytes=4096-' } })
    assert.equal(bad.status, 416)
    assert.equal(bad.headers.get('content-range'), 'bytes */4096')
  } finally {
    await s.server.close()
  }
})

test('TC-B1-09 非白名单路径与穿越被拒', async () => {
  const s = await setup()
  try {
    for (const p of ['config/exclude.json', '../secret.txt']) {
      const res = await fetch(`${s.base}/sync/file?path=${encodeURIComponent(p)}`, { headers: s.auth })
      assert.equal(res.status, 400, `${p} 应 400`)
    }
  } finally {
    await s.server.close()
  }
})

test('TC-B2-01 两段 PUT 拼接 .part 并返回已落盘长度', async () => {
  const s = await setup()
  try {
    const url = `${s.base}/sync/file?path=media/video/up.mp4`
    const first = await fetch(`${url}&offset=0`, {
      method: 'PUT',
      headers: { ...s.auth, 'content-type': 'application/octet-stream' },
      body: Buffer.alloc(1024, 1),
    })
    assert.equal(first.status, 200)
    assert.equal(((await first.json()) as { received: number }).received, 1024)

    const second = await fetch(`${url}&offset=1024`, {
      method: 'PUT',
      headers: { ...s.auth, 'content-type': 'application/octet-stream' },
      body: Buffer.alloc(512, 2),
    })
    assert.equal(((await second.json()) as { received: number }).received, 1536)
    assert.equal(statSync(join(s.mediaRoot, '.part', 'media', 'video', 'up.mp4.part')).size, 1536)
  } finally {
    await s.server.close()
  }
})

test('TC-B2-03 offset 不符回 E_OFFSET 并带回实际长度', async () => {
  const s = await setup()
  try {
    await fetch(`${s.base}/sync/file?path=media/video/off.mp4&offset=0`, {
      method: 'PUT',
      headers: { ...s.auth, 'content-type': 'application/octet-stream' },
      body: Buffer.alloc(100, 3),
    })
    const res = await fetch(`${s.base}/sync/file?path=media/video/off.mp4&offset=50`, {
      method: 'PUT',
      headers: { ...s.auth, 'content-type': 'application/octet-stream' },
      body: Buffer.alloc(10, 4),
    })
    assert.equal(res.status, 409)
    const body = (await res.json()) as { error: string; expected: number }
    assert.equal(body.error, 'E_OFFSET')
    assert.equal(body.expected, 100)
  } finally {
    await s.server.close()
  }
})

test('TC-B2-05/06 commit：好 hash 落盘并入库；坏 hash 不动正式文件', async () => {
  const s = await setup()
  try {
    const payload = Buffer.alloc(2048, 5)
    const partUrl = `${s.base}/sync/file?path=media/video/cm.mp4&offset=0`
    await fetch(partUrl, {
      method: 'PUT',
      headers: { ...s.auth, 'content-type': 'application/octet-stream' },
      body: payload,
    })
    const good = await fetch(`${s.base}/sync/commit`, {
      method: 'POST',
      headers: { ...s.auth, 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'media/video/cm.mp4', hash: await fileHash(join(s.mediaRoot, '.part', 'media', 'video', 'cm.mp4.part')) }),
    })
    assert.equal(good.status, 200)
    assert.ok(existsSync(join(s.mediaRoot, 'media', 'video', 'cm.mp4')), '正式文件出现')
    assert.ok(!existsSync(join(s.mediaRoot, '.part', 'media', 'video', 'cm.mp4.part')), '.part 移走')
    assert.equal(
      (s.libraryDb.prepare("SELECT COUNT(*) c FROM library_file WHERE path='media/video/cm.mp4'").get() as { c: number }).c,
      1,
    )

    // 坏 hash：正式文件已存在且内容不变
    const before = readFileSync(join(s.mediaRoot, 'media', 'video', 'cm.mp4'))
    await fetch(`${s.base}/sync/file?path=media/video/cm.mp4&offset=0`, {
      method: 'PUT',
      headers: { ...s.auth, 'content-type': 'application/octet-stream' },
      body: Buffer.alloc(4096, 6),
    })
    const bad = await fetch(`${s.base}/sync/commit`, {
      method: 'POST',
      headers: { ...s.auth, 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'media/video/cm.mp4', hash: 'f'.repeat(64) }),
    })
    assert.equal(bad.status, 422)
    assert.equal(((await bad.json()) as { error: string }).error, 'E_HASH_MISMATCH')
    assert.deepEqual(readFileSync(join(s.mediaRoot, 'media', 'video', 'cm.mp4')), before, '正式文件一字未动')
    assert.ok(!existsSync(join(s.mediaRoot, '.part', 'media', 'video', 'cm.mp4.part')), '坏 .part 被删')
  } finally {
    await s.server.close()
  }
})

test('TC-B2-08 无 .part 直接 commit 回 404', async () => {
  const s = await setup()
  try {
    const res = await fetch(`${s.base}/sync/commit`, {
      method: 'POST',
      headers: { ...s.auth, 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'media/video/none.mp4', hash: 'a'.repeat(64) }),
    })
    assert.equal(res.status, 404)
  } finally {
    await s.server.close()
  }
})

test('TC-B2-09/10/11/12 拒收：写拦截、PUT 挡、解除放行、记录留', async () => {
  const s = await setup()
  try {
    recordRejection(s.syncDb, { path: 'media/video/rej.mp4', sizeBytes: 10, originDeviceId: 'dev-1', now: 1000 })
    assert.equal(listRejected(s.syncDb).length, 1)

    const blocked = await fetch(`${s.base}/sync/file?path=media/video/rej.mp4&offset=0`, {
      method: 'PUT',
      headers: { ...s.auth, 'content-type': 'application/octet-stream' },
      body: Buffer.alloc(10),
    })
    assert.equal(blocked.status, 409)
    assert.equal(((await blocked.json()) as { error: string }).error, 'E_REJECTED')
    assert.ok(!existsSync(join(s.mediaRoot, '.part', 'media', 'video', 'rej.mp4.part')), '拒收不创建 .part')

    const resolved = await fetch(`${s.base}/sync/rejected?path=media/video/rej.mp4`, { method: 'DELETE', headers: s.auth })
    assert.equal(((await resolved.json()) as { resolved: boolean }).resolved, true)

    const allowed = await fetch(`${s.base}/sync/file?path=media/video/rej.mp4&offset=0`, {
      method: 'PUT',
      headers: { ...s.auth, 'content-type': 'application/octet-stream' },
      body: Buffer.alloc(10),
    })
    assert.equal(allowed.status, 200)

    // 记录仍在（resolved_at 非空），30 天内不清
    const row = s.syncDb.prepare("SELECT resolved_at FROM sync_rejected WHERE path='media/video/rej.mp4'").get() as {
      resolved_at: number | null
    }
    assert.equal(typeof row.resolved_at, 'number')
    const day = 24 * 3600 * 1000
    assert.equal(pruneRejected(s.syncDb, Date.now() + 29 * day), 0, '29 天不清')
    assert.equal(pruneRejected(s.syncDb, Date.now() + 31 * day), 1, '31 天清')
  } finally {
    await s.server.close()
  }
})

test('TC-B2-13/14/16 删除事件：五字段、游标幂等、30 天清理', async () => {
  const s = await setup()
  try {
    const deletedAt = Date.now() - 1000
    recordDeletion(s.syncDb, {
      path: 'media/video/gone.mp4',
      sizeBytes: 99,
      deviceId: 'pc-1',
      originDeviceId: 'dev-1',
      deletedAt,
    })
    const first = (await (await fetch(`${s.base}/sync/deletions?since=0`, { headers: s.auth })).json()) as {
      items: { path: string; deletedAt: number; deviceId: string; originDeviceId: string | null; sizeBytes: number }[]
      cursor: number
    }
    assert.equal(first.items.length, 1)
    assert.deepEqual(Object.keys(first.items[0]).sort(), ['deletedAt', 'deviceId', 'originDeviceId', 'path', 'sizeBytes'])
    assert.equal(first.cursor, deletedAt)

    const again = (await (await fetch(`${s.base}/sync/deletions?since=${deletedAt}`, { headers: s.auth })).json()) as {
      items: unknown[]
      cursor: number
    }
    assert.equal(again.items.length, 0, '同一游标不重复给')
    assert.equal(again.cursor, deletedAt)

    assert.equal(listDeletions(s.syncDb, 0).items.length, 1, '30 天内不清理')
    const day = 24 * 3600 * 1000
    assert.equal(pruneDeletions(s.syncDb, Date.now() + 29 * day), 0)
    assert.equal(pruneDeletions(s.syncDb, Date.now() + 31 * day), 1)
  } finally {
    await s.server.close()
  }
})

test('TC-B2-17/19 排除清单：晚者胜、偏差超 2 分钟按接收时间', async () => {
  const now = 1_000_000
  const merged = mergeExclude(
    [{ path: 'a.mp4', excluded: true, updatedAt: 900_000, scope: 'phone' }],
    [
      { path: 'a.mp4', excluded: false, updatedAt: 950_000, scope: 'phone' },
      { path: 'b.mp4', excluded: true, updatedAt: 10, scope: 'phone' },
    ],
    now,
  )
  assert.equal(merged.find((e) => e.path === 'a.mp4')?.excluded, false, '晚者胜')
  assert.equal(merged.find((e) => e.path === 'b.mp4')?.updatedAt, now, '偏差超 2 分钟按接收时间')

  const older = mergeExclude([{ path: 'a.mp4', excluded: true, updatedAt: now, scope: 'phone' }], [{ path: 'a.mp4', excluded: false, updatedAt: now - 10_000, scope: 'phone' }], now)
  assert.equal(older.find((e) => e.path === 'a.mp4')?.excluded, true, '早者不覆盖')
})

test('TC-B2-20 播放进度：ipId 为键、计数取大、同时间不倒退', () => {
  const now = 1_000_000
  const merged = mergeProgress(
    [{ ipId: 'ip_1', positionMs: 5000, count: 3, updatedAt: 900_000 }],
    [
      { ipId: 'ip_1', positionMs: 9000, count: 2, updatedAt: 950_000 },
      { ipId: 'ip_2', positionMs: 1000, count: 1, updatedAt: 950_000 },
    ],
    now,
  )
  const ip1 = merged.find((p) => p.ipId === 'ip_1')!
  assert.equal(ip1.positionMs, 9000, '晚者胜')
  assert.equal(ip1.count, 3, '计数取大')
  assert.equal(merged.find((p) => p.ipId === 'ip_2')?.positionMs, 1000)
})

test('TC-B2-18/15 PC 只回读不新增；非 media 路径不进删除事件', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-sync-u-'))
  ensureDatabases(root)
  const s = new DatabaseSync(join(root, 'sync.db'))
  assert.throws(
    () => writeChunk(s, root, 'config/exclude.json', 0, Buffer.alloc(1)),
    (err: unknown) => err instanceof SyncError && (err as SyncError).code === 'E_PATH_NOT_ALLOWED',
  )
  assert.equal(listRejected(s).length, 0)
  assert.equal(listDeletions(s, 0).items.length, 0)
  s.close()
})
