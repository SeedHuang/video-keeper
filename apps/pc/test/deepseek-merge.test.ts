import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { MERGE_OVERRIDE_PREFIX, readMergeOverride } from '../src/main/library/merge.ts'
import {
  albumIdOf,
  applyDetailResult,
  ensureEpisodeIp,
  ensureLeafIp,
  originIdOf,
} from '../src/main/library/deepseek-sync/merge.ts'

function fresh(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-dsmerge-'))
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

test('TC-DS-M1 电影写入：标量覆盖 + 人物/出演/标签/原著/override', () => {
  const { db } = fresh()
  const ipId = ensureLeafIp(db, { kind: 'movie', title: '九门', year: 2026, now: 1 })
  applyDetailResult(db, {
    ipId,
    kind: 'movie',
    now: 100,
    data: {
      zhName: '九门 电影',
      foreignName: 'Nine Gates',
      year: 2026,
      overview: '简介',
      poster: 'p.jpg',
      directors: ['导演甲'],
      cast: [{ actor: '张三', character: '李四', role: 'lead', ord: 1 }],
      tags: ['悬疑', '奇幻'],
      originWork: { zhName: '九门小说', year: 2010, author: [{ name: '作者甲' }] },
    },
  })

  const ip = db.prepare('SELECT title, year, overview, poster, foreign_name, content_type FROM library_ip WHERE id = ?').get(ipId) as Record<string, unknown>
  assert.equal(ip.title, '九门 电影')
  assert.equal(ip.content_type, 'movie')
  assert.equal(ip.poster, 'p.jpg')

  const credits = db
    .prepare("SELECT p.name, c.role, c.cast_role AS castRole FROM library_credit c JOIN library_person p ON p.id = c.person_id WHERE c.ip_id = ? ORDER BY c.role, p.name")
    .all(ipId) as { name: string; role: string; castRole: string | null }[]
  assert.ok(credits.some((c) => c.name === '导演甲' && c.role === 'director'))
  assert.ok(credits.some((c) => c.name === '张三' && c.role === 'actor' && c.castRole === 'lead'))
  assert.ok(credits.some((c) => c.name === '李四' && c.role === 'character'))
  // node:sqlite 返回 null 原型行，转成普通对象再比
  const pairs = (
    db.prepare('SELECT role, ord FROM library_cast_pair WHERE ip_id = ?').all(ipId) as { role: string; ord: number }[]
  ).map((row) => ({ role: row.role, ord: row.ord }))
  assert.deepEqual(pairs, [{ role: 'lead', ord: 1 }])

  const tags = db.prepare('SELECT t.zh_name AS name FROM library_ip_tag it JOIN library_tag t ON t.id = it.tag_id WHERE it.ip_id = ? ORDER BY it.ord').all(ipId) as { name: string }[]
  assert.deepEqual(tags.map((t) => t.name), ['悬疑', '奇幻'])

  const originId = originIdOf('九门小说', 2010)
  const origin = db.prepare('SELECT kind, content_type, title, year FROM library_ip WHERE id = ?').get(originId) as Record<string, unknown>
  assert.equal(origin.kind, 'origin')
  assert.equal(origin.content_type, null)
  const edge = db.prepare("SELECT 1 AS x FROM library_edge WHERE parent_id = ? AND child_id = ? AND relation = 'ip_origin'").get(ipId, originId)
  assert.ok(edge !== undefined)
  const authors = db.prepare("SELECT p.name FROM library_credit c JOIN library_person p ON p.id = c.person_id WHERE c.ip_id = ? AND c.role = 'author'").all(originId) as { name: string }[]
  assert.deepEqual(authors.map((a) => a.name), ['作者甲'])

  const raw = db.prepare('SELECT value FROM library_meta WHERE key = ?').get(`${MERGE_OVERRIDE_PREFIX}${ipId}`) as { value: string }
  const override = JSON.parse(raw.value) as { title: string; poster: string; source: string }
  assert.equal(override.title, '九门 电影')
  assert.equal(override.poster, 'p.jpg')
  assert.equal(override.source, 'deepseek')
  db.close()
})

test('TC-DS-M2 写回后跑 bindAll 值保持；空值不清空旧值', () => {
  const { root, db } = fresh()
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  writeFileSync(join(root, 'media', 'video', '九门.2026.mp4'), Buffer.alloc(512))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)
  const row = db.prepare("SELECT id FROM library_ip WHERE kind = 'movie'").get() as { id: string }
  applyDetailResult(db, {
    ipId: row.id,
    kind: 'movie',
    now: 100,
    data: { zhName: '九门 电影', year: 2026, overview: '简介', poster: 'p.jpg', tags: ['悬疑'], directors: ['导演甲'] },
  })

  bindAll(db, 200)
  const kept = db.prepare('SELECT title, year, overview, poster FROM library_ip WHERE id = ?').get(row.id) as Record<string, unknown>
  assert.equal(kept.title, '九门 电影')
  assert.equal(kept.year, 2026)
  assert.equal(kept.overview, '简介')
  assert.equal(kept.poster, 'p.jpg')

  applyDetailResult(db, { ipId: row.id, kind: 'movie', now: 300, data: {} })
  const after = db.prepare('SELECT title, overview, poster FROM library_ip WHERE id = ?').get(row.id) as Record<string, unknown>
  assert.equal(after.title, '九门 电影')
  assert.equal(after.overview, '简介')
  assert.equal(after.poster, 'p.jpg')
  const tagCount = (db.prepare('SELECT COUNT(*) AS c FROM library_ip_tag WHERE ip_id = ?').get(row.id) as { c: number }).c
  assert.equal(tagCount, 1, '空数组不替换已有标签')
  db.close()
})

test('TC-DS-M3 剧集：TVSeries 不存标签、根 tags 落叶子、各集导演不同', () => {
  const { db } = fresh()
  const ep1 = ensureEpisodeIp(db, { seriesTitle: '权游', seriesYear: 2020, season: 7, episode: 1, now: 1 })
  const ep2 = ensureEpisodeIp(db, { seriesTitle: '权游', seriesYear: 2020, season: 7, episode: 2, now: 1 })
  const series = db.prepare("SELECT id FROM library_ip WHERE kind = 'tvseries'").get() as { id: string }

  applyDetailResult(db, {
    ipId: series.id,
    kind: 'tvseries',
    now: 100,
    data: { zhName: '权游', overview: '剧集简介', tags: ['奇幻'], originWork: { zhName: '原著', author: [{ name: '马丁' }] } },
  })
  applyDetailResult(db, { ipId: ep1, kind: 'episode', now: 101, data: { zhName: '第一集', directors: ['导演甲'], cast: [{ actor: '演员甲', role: 'guest', ord: 2 }] } })
  applyDetailResult(db, { ipId: ep2, kind: 'episode', now: 102, data: { zhName: '第二集', directors: ['导演乙'] } })

  const seriesTags = (db.prepare('SELECT COUNT(*) AS c FROM library_ip_tag WHERE ip_id = ?').get(series.id) as { c: number }).c
  assert.equal(seriesTags, 0, 'TVSeries 本身不存标签')
  for (const id of [ep1, ep2]) {
    const names = (db.prepare('SELECT t.zh_name AS name FROM library_ip_tag it JOIN library_tag t ON t.id = it.tag_id WHERE it.ip_id = ?').all(id) as { name: string }[]).map((t) => t.name)
    assert.deepEqual(names, ['奇幻'], '根 tags 落到每集')
  }
  const dirOf = (ipId: string) =>
    (db.prepare("SELECT p.name FROM library_credit c JOIN library_person p ON p.id = c.person_id WHERE c.ip_id = ? AND c.role = 'director'").all(ipId) as { name: string }[]).map((d) => d.name)
  assert.deepEqual(dirOf(ep1), ['导演甲'])
  assert.deepEqual(dirOf(ep2), ['导演乙'])
  db.close()
})

test('TC-DS-M4 音乐专辑持有歌手与原著；原著替换清理孤儿', () => {
  const { db } = fresh()
  const song = ensureLeafIp(db, { kind: 'music', title: '歌', year: 2021, now: 1 })
  applyDetailResult(db, {
    ipId: song,
    kind: 'music',
    now: 100,
    data: { zhName: '歌', voicers: ['歌手甲'], album: { zhName: '专辑', year: 2020 }, originWork: { zhName: '原曲', author: [{ name: '作者甲' }] } },
  })
  const albumId = albumIdOf('专辑', 2020)
  const album = db.prepare('SELECT kind, content_type, title FROM library_ip WHERE id = ?').get(albumId) as Record<string, unknown>
  assert.equal(album.kind, 'album')
  assert.equal(album.content_type, null)
  const edge = db.prepare("SELECT 1 AS x FROM library_edge WHERE parent_id = ? AND child_id = ? AND relation = 'album_item'").get(albumId, song)
  assert.ok(edge !== undefined)
  const voicer = db.prepare("SELECT 1 AS x FROM library_credit WHERE ip_id = ? AND role = 'voicer'").get(albumId)
  assert.ok(voicer !== undefined, '歌手写在专辑上')
  const oldOrigin = originIdOf('原曲', null)
  assert.ok(db.prepare('SELECT 1 AS x FROM library_ip WHERE id = ?').get(oldOrigin) !== undefined)

  applyDetailResult(db, { ipId: song, kind: 'music', now: 200, data: { originWork: { zhName: '另一首原曲' } } })
  assert.equal(db.prepare('SELECT 1 AS x FROM library_ip WHERE id = ?').get(oldOrigin), undefined, '孤儿原著被清理')
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ?').get(oldOrigin) as { c: number }).c, 0)
  db.close()
})

test('TC-DS-M5 同一原著再写入：author 为空数组或缺省时既有署名保留', () => {
  const { db } = fresh()
  const ipId = ensureLeafIp(db, { kind: 'movie', title: '九门', year: 2026, now: 1 })
  applyDetailResult(db, {
    ipId,
    kind: 'movie',
    now: 100,
    data: { originWork: { zhName: '九门小说', year: 2010, author: [{ name: '作者甲' }] } },
  })
  const originId = originIdOf('九门小说', 2010)
  const authorNames = () =>
    (
      db
        .prepare(
          `SELECT p.name AS name FROM library_credit c JOIN library_person p ON p.id = c.person_id
           WHERE c.ip_id = ? AND c.role = 'author' ORDER BY c.ord`,
        )
        .all(originId) as { name: string }[]
    ).map((row) => row.name)
  assert.deepEqual(authorNames(), ['作者甲'])

  applyDetailResult(db, {
    ipId,
    kind: 'movie',
    now: 200,
    data: { originWork: { zhName: '九门小说', year: 2010, author: [] } },
  })
  assert.deepEqual(authorNames(), ['作者甲'], '空数组不清空既有作者')

  applyDetailResult(db, {
    ipId,
    kind: 'movie',
    now: 300,
    data: { originWork: { zhName: '九门小说', year: 2010 } },
  })
  assert.deepEqual(authorNames(), ['作者甲'], '缺省 author 不清空既有作者')
  db.close()
})

test('TC-DS-M6 有声书写 album 节点与 album_item 边，歌手/出演/原著挂专辑', () => {
  const { db } = fresh()
  const book = ensureLeafIp(db, { kind: 'audiobook', title: '书', year: 2022, now: 1 })
  applyDetailResult(db, {
    ipId: book,
    kind: 'audiobook',
    now: 100,
    data: {
      zhName: '书',
      voicers: ['演播甲'],
      cast: [{ actor: '演播甲', character: '角色乙', role: 'narrator', ord: 1 }],
      album: { zhName: '有声专辑', year: 2021 },
      originWork: { zhName: '原著书', author: [{ name: '作者甲' }] },
    },
  })
  const albumId = albumIdOf('有声专辑', 2021)
  const album = db.prepare('SELECT kind, content_type, title FROM library_ip WHERE id = ?').get(albumId) as Record<string, unknown>
  assert.equal(album.kind, 'album')
  assert.equal(album.content_type, null)
  assert.equal(album.title, '有声专辑')
  assert.ok(
    db.prepare("SELECT 1 AS x FROM library_edge WHERE parent_id = ? AND child_id = ? AND relation = 'album_item'").get(albumId, book) !== undefined,
    '有声书写 album_item 边',
  )
  const creditsOf = (ipId: string) =>
    db
      .prepare("SELECT p.name, c.role FROM library_credit c JOIN library_person p ON p.id = c.person_id WHERE c.ip_id = ?")
      .all(ipId) as { name: string; role: string }[]
  assert.ok(creditsOf(albumId).some((c) => c.name === '演播甲' && c.role === 'voicer'), '演播者挂专辑')
  assert.ok(creditsOf(albumId).some((c) => c.name === '演播甲' && c.role === 'actor'), '出演挂专辑')
  assert.ok(creditsOf(albumId).some((c) => c.name === '角色乙' && c.role === 'character'), '角色挂专辑')
  assert.equal(creditsOf(book).length, 0, '有声书叶子自身不挂这些关系')
  const originId = originIdOf('原著书', null)
  assert.ok(
    db.prepare("SELECT 1 AS x FROM library_edge WHERE parent_id = ? AND child_id = ? AND relation = 'ip_origin'").get(albumId, originId) !== undefined,
    '原著挂专辑',
  )
  db.close()
})

test('TC-DS-M7 剧集根 tags 只给无标签的集写基线，不覆盖单集自身 tags；override 持久化基线', () => {
  const { db } = fresh()
  const ep1 = ensureEpisodeIp(db, { seriesTitle: '权游', seriesYear: 2020, season: 7, episode: 1, now: 1 })
  const ep2 = ensureEpisodeIp(db, { seriesTitle: '权游', seriesYear: 2020, season: 7, episode: 2, now: 1 })
  const series = db.prepare("SELECT id FROM library_ip WHERE kind = 'tvseries'").get() as { id: string }

  // 同一轮先写单集自身 tags，再写剧集根 tags
  applyDetailResult(db, { ipId: ep1, kind: 'episode', now: 100, data: { zhName: '第一集', tags: ['季终'] } })
  applyDetailResult(db, { ipId: series.id, kind: 'tvseries', now: 101, data: { zhName: '权游', tags: ['奇幻'] } })

  const tagsOf = (ipId: string) =>
    (
      db
        .prepare('SELECT t.zh_name AS name FROM library_ip_tag it JOIN library_tag t ON t.id = it.tag_id WHERE it.ip_id = ? ORDER BY it.ord')
        .all(ipId) as { name: string }[]
    ).map((row) => row.name)
  assert.deepEqual(tagsOf(ep1), ['季终'], '已有自身标签的集不被根基线覆盖')
  assert.deepEqual(tagsOf(ep2), ['奇幻'], '无标签的集得到根基线')
  assert.deepEqual(tagsOf(series.id), [], 'TVSeries 本身不存标签')
  assert.deepEqual(readMergeOverride(db, series.id)?.tags, ['奇幻'], '根 tags 基线写入 override')
  db.close()
})

test('TC-DS-M8 增量新增集自身无标签时沿用剧集根 override 基线；旧格式 override 兼容', () => {
  const { db } = fresh()
  const ep1 = ensureEpisodeIp(db, { seriesTitle: '权游', seriesYear: 2020, season: 7, episode: 1, now: 1 })
  const series = db.prepare("SELECT id FROM library_ip WHERE kind = 'tvseries'").get() as { id: string }
  applyDetailResult(db, { ipId: series.id, kind: 'tvseries', now: 100, data: { zhName: '权游', tags: ['奇幻'] } })
  applyDetailResult(db, { ipId: ep1, kind: 'episode', now: 101, data: { tags: ['季终'] } })

  // 增量新增一集，自身无 tags：从剧集根 override 得到基线
  const ep3 = ensureEpisodeIp(db, { seriesTitle: '权游', seriesYear: 2020, season: 7, episode: 3, now: 200 })
  applyDetailResult(db, { ipId: ep3, kind: 'episode', now: 201, data: { zhName: '第三集' } })
  const tagsOf = (ipId: string) =>
    (
      db
        .prepare('SELECT t.zh_name AS name FROM library_ip_tag it JOIN library_tag t ON t.id = it.tag_id WHERE it.ip_id = ? ORDER BY it.ord')
        .all(ipId) as { name: string }[]
    ).map((row) => row.name)
  assert.deepEqual(tagsOf(ep3), ['奇幻'], '新增集得到根基线')

  // 旧格式 override（只有 title/year）可读、tags 为空，不报错
  db.prepare('INSERT INTO library_meta (key, value) VALUES (?, ?)').run(
    `${MERGE_OVERRIDE_PREFIX}legacy_ip`,
    JSON.stringify({ title: '旧覆盖', year: 2000, at: 1 }),
  )
  const legacy = readMergeOverride(db, 'legacy_ip')
  assert.equal(legacy?.title, '旧覆盖')
  assert.equal(legacy?.tags, undefined)
  db.close()
})
