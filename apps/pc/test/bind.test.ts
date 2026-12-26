import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { reconcile } from '../src/main/library/reconcile.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { computeGroupId, computeIpId, normalizeTitle, parseMediaName, shouldKeepOldId } from '../src/main/library/identity.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-bind-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

const put = (root: string, rel: string) => writeFileSync(join(root, ...rel.split('/')), Buffer.alloc(1024))

const bindingOf = (db: DatabaseSync, path: string) =>
  db
    .prepare(
      `SELECT b.ip_id, b.role, f.state, f.lang
       FROM library_file f LEFT JOIN library_binding b ON b.material_id = f.id
       WHERE f.path = ?`,
    )
    .get(path) as { ip_id: string | null; role: string | null; state: string; lang: string | null } | undefined

test('TC-B1-16 ip_ 稳定且有规范化：大小写/全角/空格不影响，拼音不参与', () => {
  const a = computeIpId({ kind: 'movie', title: 'The Matrix', year: 1999 })
  const b = computeIpId({ kind: 'movie', title: ' the  MATRIX ', year: 1999 })
  const c = computeIpId({ kind: 'movie', title: 'ＴＨＥ　ＭＡＴＲＩＸ', year: 1999 })
  assert.equal(a, b)
  assert.equal(a, c, '全角与空格不影响 id')

  const e1 = computeIpId({ kind: 'episode', title: 'The Matrix', year: 1999, season: 1, episode: 1 })
  const e2 = computeIpId({ kind: 'episode', title: 'The Matrix', year: 1999, season: 1, episode: 2 })
  assert.notEqual(e1, e2, '集号不同 id 不同')

  const zh = computeIpId({ kind: 'movie', title: '矩阵', year: 1999 })
  assert.notEqual(zh, a, '不做翻译')
})

test('TC-B1-17 字幕按同名/同前缀自动绑定，.lrc 绑音频', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/Movie.mp4')
  put(root, 'media/video/Movie.zh.srt')
  put(root, 'media/video/Movie.en.ass')
  put(root, 'media/audio/Song.mp3')
  put(root, 'media/audio/Song.lrc')
  scanAll(db, root)
  bindAll(db, Date.now())

  const video = bindingOf(db, 'media/video/Movie.mp4')
  const zh = bindingOf(db, 'media/video/Movie.zh.srt')
  const en = bindingOf(db, 'media/video/Movie.en.ass')
  const song = bindingOf(db, 'media/audio/Song.mp3')
  const lrc = bindingOf(db, 'media/audio/Song.lrc')

  assert.equal(video?.role, 'primary')
  assert.equal(zh?.role, 'subtitle')
  assert.equal(zh?.ip_id, video?.ip_id, '字幕挂到视频 IP')
  assert.equal(zh?.lang, 'zh')
  assert.equal(en?.role, 'subtitle')
  assert.equal(en?.lang, 'en')
  assert.notEqual(zh?.state, 'orphan')
  assert.equal(lrc?.role, 'lyric')
  assert.equal(lrc?.ip_id, song?.ip_id, '歌词挂到音频 IP')
  db.close()
})

test('TC-B1-18 无主字幕标 orphan 且无绑定', () => {
  const { root, db } = makeRoot()
  put(root, 'media/subtitles/Orphan.zh.srt')
  scanAll(db, root)
  const r = bindAll(db, Date.now())

  const row = bindingOf(db, 'media/subtitles/Orphan.zh.srt')
  assert.equal(row?.state, 'orphan')
  assert.equal(row?.ip_id, null, '孤立物料不绑 IP')
  assert.equal(r.orphan, 1)
  assert.ok(row, '行仍在，等用户手动指定或删除')
  db.close()
})

test('TC-B1-19 语言后缀取不到标 und；同语言重名保留 srt', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/Film.mp4')
  put(root, 'media/video/Film.sub')
  put(root, 'media/video/Film.zh.srt')
  put(root, 'media/video/Film.zh.ass')
  scanAll(db, root)
  bindAll(db, Date.now())

  const und = bindingOf(db, 'media/video/Film.sub')
  const srt = bindingOf(db, 'media/video/Film.zh.srt')
  const ass = bindingOf(db, 'media/video/Film.zh.ass')

  assert.equal(und?.lang, 'und', '取不到语言不猜')
  assert.equal(srt?.role, 'subtitle', '同语言保留 srt')
  assert.equal(ass?.role, null, 'ass 不绑定')
  assert.equal(ass?.state, 'rejected', 'ass 标 rejected 但文件不删')
  db.close()
})

test('TC-B1-20 移动目录 = 旧删新增，mat_ 变而 ip_ 不变', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/Movie.mp4')
  scanAll(db, root)
  bindAll(db, Date.now())

  const before = db.prepare("SELECT id FROM library_file WHERE path = 'media/video/Movie.mp4'").get() as { id: string }
  const ipBefore = bindingOf(db, 'media/video/Movie.mp4')?.ip_id

  mkdirSync(join(root, 'media', 'video', 'sub'), { recursive: true })
  renameSync(join(root, 'media', 'video', 'Movie.mp4'), join(root, 'media', 'video', 'sub', 'Movie.mp4'))

  reconcile(db, root)
  bindAll(db, Date.now())

  const after = db.prepare("SELECT id FROM library_file WHERE path = 'media/video/sub/Movie.mp4'").get() as { id: string }
  const oldRow = db.prepare("SELECT state FROM library_file WHERE path = 'media/video/Movie.mp4'").get() as
    | { state: string }
    | undefined

  assert.notEqual(after.id, before.id, '路径即身份，mat_ 必变')
  assert.equal(oldRow?.state, 'missing', '旧路径标缺失而不是被猜成同一条')
  const ipAfter = bindingOf(db, 'media/video/sub/Movie.mp4')?.ip_id
  assert.equal(ipAfter, ipBefore, '标题年份未变，ip_ 不变')
  db.close()
})

const countKind = (db: DatabaseSync, kind: string): number =>
  (db.prepare('SELECT COUNT(*) AS c FROM library_ip WHERE kind = ?').get(kind) as { c: number }).c

test('TC-012 parseMediaName normalizes S01E01 / E01 / 第1集', () => {
  const { root, db } = makeRoot()
  for (const name of ['九门.S01E01.mkv', '九门 E01.mkv', '九门 第1集.mkv']) put(root, `media/video/${name}`)
  scanAll(db, root)
  bindAll(db, Date.now())
  const ids = ['九门.S01E01.mkv', '九门 E01.mkv', '九门 第1集.mkv'].map(
    (name) => bindingOf(db, `media/video/${name}`)?.ip_id,
  )
  assert.ok(ids[0], 'id 非空')
  assert.equal(ids[0], ids[1], 'S01E01 与 E01 归一为同一 id')
  assert.equal(ids[0], ids[2], '第1集 归一为同一 id')
  const parsed = (name: string) => {
    const p = parseMediaName(name)
    return { title: p.title, season: p.season, episode: p.episode }
  }
  assert.deepEqual(parsed('九门.S01E01.mkv'), { title: '九门', season: 1, episode: 1 })
  assert.deepEqual(parsed('九门 E01.mkv'), { title: '九门', season: 1, episode: 1 })
  assert.deepEqual(parsed('九门 第1集.mkv'), { title: '九门', season: 1, episode: 1 })
  assert.deepEqual(parsed('九门 第 01 集.mkv'), { title: '九门', season: 1, episode: 1 }, '第 01 集 含空格前导零')
  const idOf = (name: string) => {
    const p = parseMediaName(name)
    return computeIpId({ kind: 'episode', title: p.title, year: p.year, season: p.season, episode: p.episode })
  }
  assert.equal(idOf('九门.S01E01.mkv'), idOf('九门 E01.mkv'), 'computeIpId 三写法相等')
  assert.equal(idOf('九门.S01E01.mkv'), idOf('九门 第1集.mkv'), 'computeIpId 三写法相等')
  db.close()
})

test('TC-013 bindAll generates tvseries/season/episode nodes and edges', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/九门.S01E01.mkv')
  scanAll(db, root)
  bindAll(db, Date.now())
  const kinds = (db.prepare('SELECT kind FROM library_ip ORDER BY kind').all() as { kind: string }[]).map((r) => r.kind)
  assert.deepEqual(kinds, ['episode', 'season', 'tvseries'], 'tvseries / season / episode 节点')
  const edges = (db.prepare('SELECT relation FROM library_edge ORDER BY relation').all() as { relation: string }[]).map(
    (r) => r.relation,
  )
  assert.deepEqual(edges, ['season_episode', 'series_season'], '两条层级边')
  const bind = bindingOf(db, 'media/video/九门.S01E01.mkv')
  const episode = db.prepare("SELECT id FROM library_ip WHERE kind = 'episode'").get() as { id: string }
  assert.equal(bind?.ip_id, episode.id, '绑定指向 episode')
  db.close()
})

test('TC-014 virtual season 1 node is real and id stable', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/九门 E01.mkv')
  scanAll(db, root)
  bindAll(db, Date.now())
  const season = db.prepare("SELECT id, num FROM library_ip WHERE kind = 'season'").get() as { id: string; num: number }
  assert.equal(season.num, 1, 'virtual season 1: 虚拟第 1 季真实落库 num=1')
  const series = db.prepare("SELECT id FROM library_ip WHERE kind = 'tvseries'").get() as { id: string }
  assert.equal(season.id, computeGroupId('season', series.id, '1'), 'season id 由 computeGroupId(season, seriesId, "1") 算出')
  const edge = db.prepare("SELECT COUNT(*) AS c FROM library_edge WHERE relation = 'season_episode'").get() as { c: number }
  assert.equal(edge.c, 1, 'episode 挂到虚拟第 1 季')
  db.close()
})

test('TC-017 same title different spellings land on one set of nodes, no duplicate nodes', () => {
  const { root, db } = makeRoot()
  for (const name of ['九门 S01E01.mkv', '九门 第1集.mkv']) put(root, `media/video/${name}`)
  scanAll(db, root)
  bindAll(db, Date.now())
  const ids1 = (db.prepare('SELECT id FROM library_ip ORDER BY id').all() as { id: string }[]).map((r) => r.id)
  assert.equal(countKind(db, 'tvseries'), 1, 'no duplicate nodes: tvseries')
  assert.equal(countKind(db, 'season'), 1, 'no duplicate nodes: season')
  assert.equal(countKind(db, 'episode'), 1, 'no duplicate nodes: episode')
  const edgeRows = db.prepare('SELECT relation, COUNT(*) AS c FROM library_edge GROUP BY relation').all() as {
    relation: string
    c: number
  }[]
  const edgeMap = Object.fromEntries(edgeRows.map((r) => [r.relation, r.c]))
  assert.equal(edgeMap.series_season, 1, 'no duplicate nodes: series_season')
  assert.equal(edgeMap.season_episode, 1, 'no duplicate nodes: season_episode')
  assert.equal(bindingOf(db, 'media/video/九门 S01E01.mkv')?.ip_id, bindingOf(db, 'media/video/九门 第1集.mkv')?.ip_id, '同 episode')
  bindAll(db, Date.now())
  const ids2 = (db.prepare('SELECT id FROM library_ip ORDER BY id').all() as { id: string }[]).map((r) => r.id)
  assert.deepEqual(ids2, ids1, 'no duplicate nodes: 重跑幂等')
  const season = db.prepare("SELECT num FROM library_ip WHERE kind = 'season'").get() as { num: number }
  assert.equal(season.num, 1, 'season.num = 1')
  const series = db.prepare("SELECT title FROM library_ip WHERE kind = 'tvseries'").get() as { title: string }
  assert.equal(series.title, '九门', 'tvseries 标题为 九门')
  db.close()
})

test('TC-018 正常旧绑定保留旧 id：电影旧 IP 不被重算，也不新建重复 IP', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/Old.Movie.1999.mkv')
  scanAll(db, root)
  const file = db.prepare("SELECT id FROM library_file WHERE path = 'media/video/Old.Movie.1999.mkv'").get() as {
    id: string
  }
  const oldId = computeIpId({ kind: 'movie', title: '旧电影', year: 1999 })
  db.prepare(
    "INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'movie', NULL, '旧电影', 1999, '', 1)",
  ).run(oldId)
  db.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'primary', 0)").run(file.id, oldId)

  const r = bindAll(db, Date.now())

  assert.equal(r.repaired, 0, '正常旧电影绑定不触发修复')
  assert.equal(bindingOf(db, 'media/video/Old.Movie.1999.mkv')?.ip_id, oldId, 'old id untouched')
  const oldRow = db.prepare('SELECT kind, title FROM library_ip WHERE id = ?').get(oldId) as {
    kind: string
    title: string
  }
  assert.equal(oldRow.kind, 'movie')
  assert.equal(oldRow.title, '旧电影', '旧电影 IP 不被新解析标题覆盖')
  assert.equal(countKind(db, 'movie'), 1, '不新建重复 movie')
  db.close()
})

test('TC-019 group id stable: S01E01 and E02 share season 1', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/九门.S01E01.mkv')
  put(root, 'media/video/九门 E02.mkv')
  scanAll(db, root)
  bindAll(db, Date.now())
  const groupIds1 = (
    db.prepare("SELECT id FROM library_ip WHERE kind IN ('tvseries','season') ORDER BY id").all() as { id: string }[]
  ).map((r) => r.id)
  const season = db.prepare("SELECT id, num FROM library_ip WHERE kind = 'season'").all() as { id: string; num: number }[]
  assert.equal(season.length, 1, 'group id stable: season 节点数 = 1')
  assert.equal(season[0].num, 1, 'group id stable: num = 1')
  assert.equal(countKind(db, 'episode'), 2, 'group id stable: 挂两个 episode')
  bindAll(db, Date.now())
  const groupIds2 = (
    db.prepare("SELECT id FROM library_ip WHERE kind IN ('tvseries','season') ORDER BY id").all() as { id: string }[]
  ).map((r) => r.id)
  assert.deepEqual(groupIds2, groupIds1, 'group id stable: 重扫前后一致')
  db.close()
})

test('TC-056 movie and episode ids differ and old id never recalculated', () => {
  const movie = computeIpId({ kind: 'movie', title: '九门', year: null })
  const episode = computeIpId({ kind: 'episode', title: '九门', year: null, season: 1, episode: 1 })
  assert.notEqual(movie, episode, 'movie 与 episode 的 id 必不相等')
  assert.equal(shouldKeepOldId(true), true, '已绑定物料保留旧 id')
  const { root, db } = makeRoot()
  put(root, 'media/video/Old.mkv')
  scanAll(db, root)
  bindAll(db, Date.now())
  const before = bindingOf(db, 'media/video/Old.mkv')?.ip_id
  bindAll(db, Date.now())
  assert.equal(bindingOf(db, 'media/video/Old.mkv')?.ip_id, before, 'old id untouched')
  db.close()
})

test('TC-NAME-B1 中文季集与混合命名入库归为同一部剧的层级', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/九门_第一季_第三集.mp4')
  put(root, 'media/video/九门_第一季_第四集.mp4')
  put(root, 'media/video/九门.S01E01.mkv')
  scanAll(db, root)
  bindAll(db, Date.now())

  assert.equal(countKind(db, 'tvseries'), 1, '同一部剧只有一个 tvseries 根')
  assert.equal(countKind(db, 'season'), 1, '只有第 1 季')
  assert.equal(countKind(db, 'episode'), 3, '三集各一个 episode')
  assert.equal(countKind(db, 'movie'), 0, '不再被误绑成 movie')

  const series = db.prepare("SELECT title FROM library_ip WHERE kind = 'tvseries'").get() as { title: string }
  assert.equal(series.title, '九门')
  const season = db.prepare("SELECT season FROM library_ip WHERE kind = 'season'").get() as { season: number }
  assert.equal(season.season, 1)
  const episodes = db
    .prepare("SELECT episode FROM library_ip WHERE kind = 'episode' ORDER BY episode")
    .all() as unknown as Array<{ episode: number }>
  assert.deepEqual(episodes.map((e) => e.episode), [1, 3, 4])
  const edges = db
    .prepare('SELECT relation, COUNT(*) AS c FROM library_edge GROUP BY relation')
    .all() as unknown as Array<{ relation: string; c: number }>
  assert.deepEqual(Object.fromEntries(edges.map((e) => [e.relation, e.c])), { series_season: 1, season_episode: 3 })

  const ep3 = db
    .prepare("SELECT id FROM library_ip WHERE kind = 'episode' AND episode = 3")
    .get() as { id: string }
  assert.equal(bindingOf(db, 'media/video/九门_第一季_第三集.mp4')?.ip_id, ep3.id, '第三集文件绑到 S01E03')
  db.close()
})

test('TC-NAME-B2 父目录提供剧名/季号：九门/第一季/第03集.mp4', () => {
  const { root, db } = makeRoot()
  mkdirSync(join(root, 'media', 'video', '九门', '第一季'), { recursive: true })
  put(root, 'media/video/九门/第一季/第03集.mp4')
  scanAll(db, root)
  bindAll(db, Date.now())

  assert.equal(countKind(db, 'tvseries'), 1)
  assert.equal(countKind(db, 'season'), 1)
  assert.equal(countKind(db, 'episode'), 1)
  const series = db.prepare("SELECT title FROM library_ip WHERE kind = 'tvseries'").get() as { title: string }
  assert.equal(series.title, '九门')
  const ep = db.prepare("SELECT season, episode FROM library_ip WHERE kind = 'episode'").get() as {
    season: number
    episode: number
  }
  assert.equal(ep.season, 1)
  assert.equal(ep.episode, 3)
  db.close()
})

test('TC-NAME-B3 动漫「第1话」按名称解析器识别为单集', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/九门 第1话.mkv')
  scanAll(db, root)
  bindAll(db, Date.now())

  assert.equal(countKind(db, 'tvseries'), 1)
  assert.equal(countKind(db, 'episode'), 1)
  const ep = db.prepare("SELECT season, episode FROM library_ip WHERE kind = 'episode'").get() as {
    season: number
    episode: number
  }
  assert.equal(ep.season, 1)
  assert.equal(ep.episode, 1)
  db.close()
})

test('TC-NAME-B4 同目录多集字幕按季集坐标分别绑定到对应单集', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/九门_第一季_第三集.mp4')
  put(root, 'media/video/九门_第一季_第四集.mp4')
  put(root, 'media/video/九门_第一季_第三集.zh.srt')
  put(root, 'media/video/九门_第一季_第四集.zh.srt')
  scanAll(db, root)
  bindAll(db, Date.now())

  const ep3 = bindingOf(db, 'media/video/九门_第一季_第三集.mp4')?.ip_id
  const ep4 = bindingOf(db, 'media/video/九门_第一季_第四集.mp4')?.ip_id
  assert.ok(ep3 && ep4 && ep3 !== ep4, '两集各自独立 episode')
  assert.equal(bindingOf(db, 'media/video/九门_第一季_第三集.zh.srt')?.ip_id, ep3, '第三集字幕挂第三集')
  assert.equal(bindingOf(db, 'media/video/九门_第一季_第四集.zh.srt')?.ip_id, ep4, '第四集字幕挂第四集')
  assert.equal(countKind(db, 'episode'), 2)
  db.close()
})

test('TC-NAME-REPAIR1 旧规则误绑 movie 的单集文件重绑为单集并清理旧 IP 数据', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/九门_第一季_第三集.mp4')
  put(root, 'media/video/九门_第一季_第三集.zh.srt')
  scanAll(db, root)
  const video = db.prepare("SELECT id FROM library_file WHERE path = 'media/video/九门_第一季_第三集.mp4'").get() as {
    id: string
  }
  const sub = db
    .prepare("SELECT id FROM library_file WHERE path = 'media/video/九门_第一季_第三集.zh.srt'")
    .get() as { id: string }
  const oldId = computeIpId({ kind: 'movie', title: '九门 第一季 第三集', year: null })
  db.prepare(
    "INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'movie', NULL, '九门 第一季 第三集', NULL, '', 1)",
  ).run(oldId)
  db.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'primary', 0)").run(
    video.id,
    oldId,
  )
  db.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'subtitle', 0)").run(
    sub.id,
    oldId,
  )
  // 旧错误 IP 的附属数据：覆盖记录 / 同步记录 / 人物 / 标签
  db.prepare('INSERT INTO library_meta (key, value) VALUES (?, ?)').run(
    `mergeOverride:${oldId}`,
    JSON.stringify({ title: '九门 第一季 第三集', year: null, at: 1 }),
  )
  db.prepare(
    "INSERT INTO library_deepseek_sync (key, ip_id, kind, status, updated_at) VALUES ('root|九门 第一季 第三集|', ?, 'movie', 'success', 1)",
  ).run(oldId)
  db.prepare(
    "INSERT INTO library_person (id, name, is_character, updated_at) VALUES ('per_x', '演员甲', 0, 1)",
  ).run()
  db.prepare("INSERT INTO library_credit (ip_id, person_id, role, ord) VALUES (?, 'per_x', 'actor', 1)").run(oldId)
  db.prepare("INSERT INTO library_tag (id, zh_name, foreign_name) VALUES ('tag_x', '悬疑', NULL)").run()
  db.prepare("INSERT INTO library_ip_tag (ip_id, tag_id, ord) VALUES (?, 'tag_x', 1)").run(oldId)

  const r = bindAll(db, Date.now())

  assert.equal(r.repaired, 1, '修正 1 条误绑')
  const ep3 = db.prepare("SELECT id FROM library_ip WHERE kind = 'episode' AND season = 1 AND episode = 3").get() as {
    id: string
  }
  assert.equal(bindingOf(db, 'media/video/九门_第一季_第三集.mp4')?.ip_id, ep3.id, '视频重绑到 S01E03')
  assert.equal(bindingOf(db, 'media/video/九门_第一季_第三集.zh.srt')?.ip_id, ep3.id, '旧字幕迁移到新单集')
  assert.equal(countKind(db, 'movie'), 0, '旧错误 movie 已清理')
  const count = (sql: string, ...params: (string | number)[]) =>
    (db.prepare(sql).get(...params) as { c: number }).c
  assert.equal(count('SELECT COUNT(*) AS c FROM library_ip WHERE id = ?', oldId), 0)
  assert.equal(count('SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ?', oldId), 0, '旧人物关系清理')
  assert.equal(count('SELECT COUNT(*) AS c FROM library_ip_tag WHERE ip_id = ?', oldId), 0, '旧标签清理')
  assert.equal(count('SELECT COUNT(*) AS c FROM library_deepseek_sync WHERE ip_id = ?', oldId), 0, '旧同步行清理')
  assert.equal(count('SELECT COUNT(*) AS c FROM library_meta WHERE key = ?', `mergeOverride:${oldId}`), 0, '旧覆盖记录清理')

  const r2 = bindAll(db, Date.now())
  assert.equal(r2.repaired, 0, '再次绑定幂等')
  assert.equal(bindingOf(db, 'media/video/九门_第一季_第三集.mp4')?.ip_id, ep3.id)
  db.close()
})

test('TC-NAME-REPAIR2 旧规则绑错季/剧根的单集重绑到正确剧根并清理旧层级', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/九门_第二季_第3集.mp4')
  put(root, 'media/video/九门_第一季_第3集.mp4')
  scanAll(db, root)

  // 模拟旧规则：中文季没识别、季号强制落 1，旧标题带着「第二季 / 第一季」
  const seedOldEpisode = (path: string, oldTitle: string): void => {
    const file = db.prepare('SELECT id FROM library_file WHERE path = ?').get(path) as { id: string }
    const seriesId = computeGroupId('tvseries', '', normalizeTitle(oldTitle))
    const seasonId = computeGroupId('season', seriesId, '1')
    const epId = computeIpId({ kind: 'episode', title: oldTitle, year: null, season: 1, episode: 3 })
    db.prepare(
      "INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'tvseries', NULL, ?, NULL, '', 1)",
    ).run(seriesId, oldTitle)
    db.prepare(
      "INSERT INTO library_ip (id, kind, content_type, title, year, num, season, shard, updated_at) VALUES (?, 'season', NULL, ?, NULL, 1, 1, '', 1)",
    ).run(seasonId, oldTitle)
    db.prepare(
      "INSERT INTO library_ip (id, kind, content_type, title, year, num, season, episode, shard, updated_at) VALUES (?, 'episode', 'episode', ?, NULL, 3, 1, 3, '', 1)",
    ).run(epId, oldTitle)
    db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'series_season', 1)").run(
      seriesId,
      seasonId,
    )
    db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'season_episode', 3)").run(
      seasonId,
      epId,
    )
    db.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'primary', 0)").run(
      file.id,
      epId,
    )
  }
  seedOldEpisode('media/video/九门_第二季_第3集.mp4', '九门 第二季')
  seedOldEpisode('media/video/九门_第一季_第3集.mp4', '九门 第一季')

  const r = bindAll(db, Date.now())

  assert.equal(r.repaired, 2, '两条误绑都被修正')
  assert.equal(countKind(db, 'tvseries'), 1, '只保留正确剧根')
  assert.equal(countKind(db, 'season'), 2, '两个真实季节点')
  assert.equal(countKind(db, 'episode'), 2)
  const series = db.prepare("SELECT title FROM library_ip WHERE kind = 'tvseries'").get() as { title: string }
  assert.equal(series.title, '九门')
  const seasonNums = (
    db.prepare("SELECT season FROM library_ip WHERE kind = 'season' ORDER BY season").all() as unknown as {
      season: number
    }[]
  ).map((row) => row.season)
  assert.deepEqual(seasonNums, [1, 2])
  const bindSeason = (path: string): number | undefined =>
    (
      db
        .prepare(
          `SELECT i.season FROM library_file f
           JOIN library_binding b ON b.material_id = f.id
           JOIN library_ip i ON i.id = b.ip_id
           WHERE f.path = ?`,
        )
        .get(path) as { season: number } | undefined
    )?.season
  assert.equal(bindSeason('media/video/九门_第二季_第3集.mp4'), 2, '第二季文件归第二季')
  assert.equal(bindSeason('media/video/九门_第一季_第3集.mp4'), 1, '第一季文件归第一季')
  db.close()
})

test('TC-NAME-REPAIR3 正常旧绑定不被重算：官方标题不同也不触发误绑修复', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/Old.Movie.1999.mkv')
  put(root, 'media/video/九门.S01E01.mkv')
  scanAll(db, root)

  // 旧电影：标题是同步后的官方译名，与新解析标题不同
  const movieFile = db
    .prepare("SELECT id FROM library_file WHERE path = 'media/video/Old.Movie.1999.mkv'")
    .get() as { id: string }
  const oldMovie = computeIpId({ kind: 'movie', title: '旧电影', year: 1999 })
  db.prepare(
    "INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'movie', NULL, '旧电影', 1999, '', 1)",
  ).run(oldMovie)
  db.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'primary', 0)").run(
    movieFile.id,
    oldMovie,
  )

  // 旧单集：同季同集，旧标题为同步后的官方剧名「老九门」
  const epFile = db
    .prepare("SELECT id FROM library_file WHERE path = 'media/video/九门.S01E01.mkv'")
    .get() as { id: string }
  const oldSeries = computeGroupId('tvseries', '', normalizeTitle('老九门'))
  const oldSeason = computeGroupId('season', oldSeries, '1')
  const oldEp = computeIpId({ kind: 'episode', title: '老九门', year: 2016, season: 1, episode: 1 })
  db.prepare(
    "INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'tvseries', NULL, '老九门', 2016, '', 1)",
  ).run(oldSeries)
  db.prepare(
    "INSERT INTO library_ip (id, kind, content_type, title, year, num, season, shard, updated_at) VALUES (?, 'season', NULL, '老九门', 2016, 1, 1, '', 1)",
  ).run(oldSeason)
  db.prepare(
    "INSERT INTO library_ip (id, kind, content_type, title, year, num, season, episode, shard, updated_at) VALUES (?, 'episode', 'episode', '老九门', 2016, 1, 1, 1, '', 1)",
  ).run(oldEp)
  db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'series_season', 1)").run(
    oldSeries,
    oldSeason,
  )
  db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'season_episode', 1)").run(
    oldSeason,
    oldEp,
  )
  db.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'primary', 0)").run(
    epFile.id,
    oldEp,
  )

  const r = bindAll(db, Date.now())

  assert.equal(r.repaired, 0, '正常旧绑定不触发误绑修复')
  assert.equal(bindingOf(db, 'media/video/Old.Movie.1999.mkv')?.ip_id, oldMovie, '旧电影 IP 保留')
  assert.equal(bindingOf(db, 'media/video/九门.S01E01.mkv')?.ip_id, oldEp, '同季同集的旧单集 IP 保留')
  assert.equal(countKind(db, 'movie'), 1)
  assert.equal(countKind(db, 'tvseries'), 1, '不新建「九门」剧根')
  const series = db.prepare('SELECT title FROM library_ip WHERE id = ?').get(oldSeries) as { title: string }
  assert.equal(series.title, '老九门')
  db.close()
})
