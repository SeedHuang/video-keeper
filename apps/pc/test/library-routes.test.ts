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

test('TC-B3-16 资源页按作品：作品为主体，0 物料的孤立作品也列出', async () => {
  const { server, db, libraryDb, base, token } = await setup(true)
  try {
    const lib = libraryDb as DatabaseSync
    lib
      .prepare(
        "INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip_empty','movie',NULL,'空作品',NULL,'',1)",
      )
      .run()

    const list = (await (
      await fetch(`${base}/api/library/ips?pageSize=200`, { headers: { 'x-keeper-token': token } })
    ).json()) as {
      total: number
      items: { id: string; title: string; material_count: number; size_bytes: number }[]
    }
    assert.equal(list.total, 3, '作品列表以 library_ip 为准：2 个有物料 + 1 个孤立')
    const empty = list.items.find((row) => row.id === 'ip_empty')
    assert.ok(empty !== undefined, '孤立作品也要出现在列表里')
    assert.equal(empty.material_count, 0)
    assert.equal(empty.size_bytes, 0)

    const withMaterials = list.items.filter((row) => row.material_count > 0)
    assert.equal(withMaterials.length, 2)
    assert.ok(withMaterials.every((row) => row.size_bytes > 0), '物料数与占用由绑定与文件算出')

    const filtered = (await (
      await fetch(`${base}/api/library/ips?kind=subtitle`, { headers: { 'x-keeper-token': token } })
    ).json()) as { total: number }
    assert.equal(filtered.total, 0, '字幕 chip 不产出作品')
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B3-18 按作品只列可播放 IP 叶子，剧集展示名为 标题 第N季 第N集', async () => {
  const { server, db, libraryDb, base, token } = await setup(true)
  try {
    const lib = libraryDb as DatabaseSync
    lib
      .prepare(
        `INSERT INTO library_ip (id, kind, content_type, title, year, season, episode, shard, updated_at)
         VALUES ('ip_series','tvseries',NULL,'九门',NULL,NULL,NULL,'',1),
                ('ip_season','season',NULL,'九门',NULL,1,NULL,'',1),
                ('ip_ep','episode',NULL,'九门',NULL,1,1,'',1)`,
      )
      .run()
    const list = (await (
      await fetch(`${base}/api/library/ips?pageSize=200`, { headers: { 'x-keeper-token': token } })
    ).json()) as {
      items: { id: string; kind: string; title: string }[]
    }
    const ids = list.items.map((row) => row.id)
    assert.equal(ids.includes('ip_series'), false, 'tvseries 容器不进入按作品列表')
    assert.equal(ids.includes('ip_season'), false, 'season 容器不进入按作品列表')
    const ep = list.items.find((row) => row.id === 'ip_ep')
    assert.ok(ep !== undefined, 'episode 叶子要进入按作品列表')
    assert.equal(ep.title, '九门 第一季 第一集')

    const summary = (await (
      await fetch(`${base}/api/library/summary`, { headers: { 'x-keeper-token': token } })
    ).json()) as { ipCount: number }
    assert.equal(summary.ipCount, 3, '作品数只统计可播放 IP 叶子（2 电影 + 1 集），不统计 tvseries / season 容器')

    lib.prepare('UPDATE library_file SET probe_json = ? WHERE path = ?').run(
      JSON.stringify({ durationSeconds: 125.4 }),
      'media/video/a.mp4',
    )
    const withDuration = (await (
      await fetch(`${base}/api/library/ips?pageSize=200`, { headers: { 'x-keeper-token': token } })
    ).json()) as { items: { id: string; kind: string; title: string; duration_seconds?: number }[] }
    const movie = withDuration.items.find((row) => row.kind === 'movie' && row.title === 'a')
    assert.ok(movie !== undefined, '电影叶子存在')
    assert.equal(movie.duration_seconds, 125.4, '按作品时长来自绑定文件的 probe_json.durationSeconds')
    const files = (await (
      await fetch(`${base}/api/library/files?pageSize=200`, { headers: { 'x-keeper-token': token } })
    ).json()) as { items: { path: string; duration_seconds: number | null }[] }
    const fileA = files.items.find((row) => row.path.endsWith('a.mp4'))
    assert.equal(fileA?.duration_seconds, 125.4, '按文件行返回 duration_seconds')
  } finally {
    await server.close()
    db.close()
  }
})

test('TC-B3-17 人物维度接口：写入 / 按身份查 / 作品详情带人物 / 移除', async () => {
  const { server, db, base, token } = await setup(true)
  const auth = { 'x-keeper-token': token }
  try {
    const ips = (await (await fetch(`${base}/api/library/ips`, { headers: auth })).json()) as {
      items: { id: string }[]
    }
    const ipId = ips.items[0].id

    const saved = await fetch(`${base}/api/library/credits`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ ipId, name: '张三', role: 'actor' }),
    })
    assert.equal(saved.status, 200)
    const savedBody = (await saved.json()) as { ok: boolean; personId: string }
    assert.equal(savedBody.ok, true)

    const invalid = await fetch(`${base}/api/library/credits`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ ipId, name: '某人', role: 'alien' }),
    })
    assert.equal(invalid.status, 400, '未知身份被拒')

    const missingIp = await fetch(`${base}/api/library/credits`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ ipId: 'ip-nope', name: '某人', role: 'actor' }),
    })
    assert.equal(missingIp.status, 404, '作品不存在时 404')

    const people = (await (
      await fetch(`${base}/api/library/people?role=actor`, { headers: auth })
    ).json()) as { total: number; items: { id: string; name: string; work_count: number }[]; roleCounts: Record<string, number> }
    assert.equal(people.total, 1)
    assert.equal(people.items[0].name, '张三')
    assert.equal(people.items[0].work_count, 1)
    assert.equal(people.roleCounts.actor, 1)

    const person = (await (
      await fetch(`${base}/api/library/people/${people.items[0].id}`, { headers: auth })
    ).json()) as { person: { name: string } | null; works: { id: string }[] }
    assert.equal(person.person?.name, '张三')
    assert.equal(person.works[0].id, ipId)

    const ipDetail = (await (
      await fetch(`${base}/api/library/ip/${ipId}`, { headers: auth })
    ).json()) as { credits: { name: string; role: string }[] }
    assert.equal(ipDetail.credits.length, 1)
    assert.equal(ipDetail.credits[0].role, 'actor')

    const removed = await fetch(
      `${base}/api/library/credits?ipId=${ipId}&personId=${savedBody.personId}&role=actor`,
      { method: 'DELETE', headers: auth },
    )
    assert.equal(removed.status, 200)
    const after = (await (await fetch(`${base}/api/library/people`, { headers: auth })).json()) as {
      total: number
    }
    assert.equal(after.total, 0, '移除后不再出现在人物列表')
  } finally {
    await server.close()
    db.close()
  }
})
