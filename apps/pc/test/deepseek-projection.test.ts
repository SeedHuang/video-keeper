import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { collectShardPayload, SHARD_SCHEMA_VERSION } from '../src/main/library/shards.ts'
import { getIpDetail, listIps } from '../src/main/library/query.ts'
import { getEffectiveCredits } from '../src/main/library/people.ts'
import { applyDetailResult, ensureEpisodeIp, ensureLeafIp } from '../src/main/library/deepseek-sync/merge.ts'

function withEpisodes(): { db: DatabaseSync; seriesId: string; ep1: string; ep2: string } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-proj-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  writeFileSync(join(root, 'media', 'video', '权游.S07E01.mkv'), Buffer.alloc(256))
  writeFileSync(join(root, 'media', 'video', '权游.S07E02.mkv'), Buffer.alloc(256))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)
  const series = db.prepare("SELECT id FROM library_ip WHERE kind = 'tvseries'").get() as { id: string }
  const eps = db.prepare("SELECT id, episode FROM library_ip WHERE kind = 'episode' ORDER BY episode").all() as {
    id: string
    episode: number
  }[]
  return { db, seriesId: series.id, ep1: eps[0].id, ep2: eps[1].id }
}

test('TC-DS-PRJ1 分片投影：person/origin 节点、导演/原著边、季节回退、cast 回退', () => {
  const { db, seriesId, ep1, ep2 } = withEpisodes()
  applyDetailResult(db, {
    ipId: seriesId,
    kind: 'tvseries',
    now: 100,
    data: {
      zhName: '权游',
      overview: '剧集简介',
      poster: 'p.jpg',
      foreignName: 'GoT',
      year: 2020,
      directors: ['总导演'],
      cast: [{ actor: '张三', character: '李四', role: 'lead', ord: 1 }],
      tags: ['奇幻'],
      originWork: { zhName: '原著小说', year: 1996, author: [{ name: '马丁' }] },
    },
  })
  applyDetailResult(db, { ipId: ep1, kind: 'episode', now: 101, data: { zhName: '第一集', overview: '第一集简介', directors: ['单集导演'] } })

  const payload = collectShardPayload(db)
  assert.equal(SHARD_SCHEMA_VERSION, '2')
  const nodes = payload.ip_node as unknown as Array<Record<string, unknown>>
  const origin = nodes.find((n) => n.kind === 'origin')
  assert.equal(origin?.zh_name, '原著小说')
  const person = nodes.find((n) => n.kind === 'person' && n.zh_name === '马丁')
  assert.ok(person !== undefined, '作者投影为 person 节点')
  assert.equal(person?.content_type, null)

  const edges = payload.ip_edge as Array<Record<string, unknown>>
  assert.ok(edges.some((e) => e.parent_id === seriesId && e.relation === 'ip_origin'))
  assert.ok(edges.some((e) => e.parent_id === seriesId && e.relation === 'ip_director'))
  assert.ok(edges.some((e) => e.parent_id === ep1 && e.relation === 'ip_director' && e.child_id !== undefined), 'ep1 自身导演边')

  const ep2Node = nodes.find((n) => n.id === ep2) as Record<string, unknown>
  assert.equal(ep2Node.overview, '剧集简介', 'ep2 缺简介回退剧集')
  assert.equal(ep2Node.poster, 'p.jpg')
  assert.equal(ep2Node.foreign_name, 'GoT')
  assert.equal(ep2Node.year, 2020)
  const ep1Node = nodes.find((n) => n.id === ep1) as Record<string, unknown>
  assert.equal(ep1Node.overview, '第一集简介', 'ep1 自身值优先')

  const pairs = payload.cast_pair as Array<Record<string, unknown>>
  assert.ok(pairs.some((p) => p.ip_id === seriesId), '剧集自身 cast')
  assert.ok(pairs.some((p) => p.ip_id === ep2), 'ep2 缺自身 cast 时继承剧集')
  assert.ok(pairs.some((p) => p.ip_id === ep1), 'ep1 缺自身 cast 时继承剧集')

  // ep1 只有自身导演、尚无自身演员：导演用自身，演员回退剧集
  const ep1Credits = getEffectiveCredits(db, ep1)
  assert.ok(ep1Credits.some((c) => c.role === 'director' && c.name === '单集导演'))
  assert.ok(!ep1Credits.some((c) => c.role === 'director' && c.name === '总导演'), '自身有导演不回退')
  assert.ok(ep1Credits.some((c) => c.role === 'actor' && c.name === '张三'), '缺演员时回退剧集')

  applyDetailResult(db, { ipId: ep1, kind: 'episode', now: 102, data: { cast: [{ actor: '客串甲', role: 'guest', ord: 1 }] } })
  const pairsAfter = collectShardPayload(db).cast_pair as Array<Record<string, unknown>>
  assert.ok(pairsAfter.some((p) => p.ip_id === ep1 && p.actor_id !== undefined), 'ep1 有自身 cast 后用自身')
  assert.equal((pairsAfter.filter((p) => p.ip_id === ep1) as unknown[]).length, 1, 'ep1 有自身 cast 时不继承剧集')

  const detail = getIpDetail(db, ep2)
  assert.equal(detail.origin?.title, '原著小说')
  assert.deepEqual(detail.origin?.authors, ['马丁'])
  assert.equal(detail.ip?.overview, '剧集简介')

  // ep1 有自身演员后用自身，不再回退剧集演员
  const ep1CreditsAfter = getEffectiveCredits(db, ep1)
  assert.ok(ep1CreditsAfter.some((c) => c.role === 'actor' && c.name === '客串甲'), '自身有演员用自身')
  assert.ok(!ep1CreditsAfter.some((c) => c.role === 'actor' && c.name === '张三'), '自身有演员不回退剧集')
  const ep2Credits = getEffectiveCredits(db, ep2)
  assert.ok(ep2Credits.some((c) => c.role === 'director' && c.name === '总导演'))
  db.close()
})

test('TC-DS-PRJ2 专辑投影与可播放白名单不含 origin/person/album', () => {
  const { db } = withEpisodes()
  const song = ensureLeafIp(db, { kind: 'music', title: '歌', year: 2021, now: 1 })
  applyDetailResult(db, {
    ipId: song,
    kind: 'music',
    now: 100,
    data: { zhName: '歌', voicers: ['歌手甲'], album: { zhName: '专辑', year: 2020 }, originWork: { zhName: '原曲', author: [{ name: '作者甲' }] } },
  })
  const payload = collectShardPayload(db)
  const nodes = payload.ip_node as unknown as Array<Record<string, unknown>>
  const album = nodes.find((n) => n.kind === 'album')
  assert.equal(album?.zh_name, '专辑')
  assert.equal(album?.content_type, null)
  const edges = payload.ip_edge as Array<Record<string, unknown>>
  assert.ok(edges.some((e) => e.relation === 'album_item' && e.child_id === song))
  assert.ok(edges.some((e) => e.relation === 'ip_voicer'), '歌手投影为 ip_voicer 边')
  const list = listIps(db, { pageSize: 200 })
  const ids = list.items.map((i) => i.id)
  assert.ok(ids.includes(song))
  assert.ok(!(list.items as Array<{ kind: string }>).some((i) => ['origin', 'album', 'person'].includes(i.kind)))
  db.close()
})
