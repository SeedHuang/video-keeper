import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { MERGE_OVERRIDE_PREFIX, mergeConfirmed, reapplyMergeOverrides, type MergeItem } from '../src/main/library/merge.ts'
import type { CrawlerSidecar } from '../src/main/server/routes/crawler.ts'
import { startTestServer } from './helpers/server.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-merge-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

function seed(root: string, db: DatabaseSync): void {
  writeFileSync(join(root, 'media', 'video', 'Movie.mp4'), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())
}

interface IpRow {
  id: string
  kind: string
  content_type: string | null
  title: string
  year: number | null
  shard: string
  updated_at: number
}

function ipRow(db: DatabaseSync): IpRow {
  const row = db.prepare('SELECT * FROM library_ip ORDER BY id LIMIT 1').get() as IpRow | undefined
  assert.ok(row, '预置 IP 存在')
  return row
}

function metaValue(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM library_meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

const dataVersion = (db: DatabaseSync): number => Number(metaValue(db, 'dataVersion:library') ?? '0')
const shardFile = (root: string) => join(root, 'ipinfo', 'data', 'library.json')
const shardMeta = (root: string) => join(root, 'ipinfo', 'data', 'meta.json')

function item(ipId: string, over: Partial<MergeItem> = {}): MergeItem {
  return { resultId: 'r-1', matchStatus: 'confirmed', ipId, title: '流浪地球', year: 2019, ...over }
}

test('P5 TC-B2-08b merge writes overview and relations', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const before = ipRow(db)
  const columnsBefore = (db.prepare('PRAGMA table_info(library_ip)').all() as unknown[]).length
  assert.equal(columnsBefore, 15, 'library_ip 已扩到 v4 列')

  const outcome = mergeConfirmed(db, root, { items: [item(before.id)], now: 1000 })
  assert.equal(outcome.ok, true, '合并成功')

  const after = ipRow(db)
  assert.equal(after.title, '流浪地球', 'merge updates title')
  assert.equal(after.year, 2019, 'year 按 payload 更新')
  assert.equal(after.kind, before.kind, 'kind 不变')
  assert.equal(after.content_type, before.content_type, 'content_type 不变')
  assert.equal(after.shard, before.shard, 'shard 不变')
  assert.equal((db.prepare('PRAGMA table_info(library_ip)').all() as unknown[]).length, 15, '列数不变')

  assert.equal(dataVersion(db), 1, 'dataVersion +1')
  assert.ok(metaValue(db, `${MERGE_OVERRIDE_PREFIX}${before.id}`), '写了 mergeOverride:<ipId>')

  const payload = JSON.parse(readFileSync(shardFile(root), 'utf8')) as { ip_node: Record<string, unknown>[] }
  const node = payload.ip_node.find((row) => row.id === before.id)
  assert.ok(node, '分片里有该 IP')
  assert.equal((node as Record<string, unknown>).zh_name, '流浪地球')
  assert.ok('overview' in (node as object), 'ip_node 含 overview 列')

  // bindAll 之后重放 mergeOverride：文件名解析值不得把抓取标题冲回去
  writeFileSync(join(root, 'media', 'video', 'Other.mp4'), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())
  const afterBind = db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(before.id) as {
    title: string
    year: number | null
  }
  assert.equal(afterBind.title, '流浪地球', 'bindAll 之后标题仍是抓取值')
  assert.equal(afterBind.year, 2019)
  db.close()
})

test('P5 TC-B2-09 failed merge rolls status back', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const before = ipRow(db)
  const versionBefore = dataVersion(db)

  const failed = mergeConfirmed(db, root, {
    items: [item(before.id)],
    now: 2000,
    write: () => {
      throw new Error('disk full')
    },
  })
  assert.equal(failed.ok, false, 'failed merge rolls status back')
  assert.match((failed as { reason: string }).reason, /分片写入失败/)
  assert.deepEqual((failed as { reverted: string[] }).reverted, ['r-1'], '失败结果交给 sidecar 回 pending')

  const after = ipRow(db)
  assert.equal(after.title, before.title, '失败后 title 不变（整事务回滚）')
  assert.equal(after.year, before.year)
  assert.equal(dataVersion(db), versionBefore, '失败不推进 dataVersion')

  const retry = mergeConfirmed(db, root, { items: [item(before.id)], now: 3000 })
  assert.equal(retry.ok, true, '修好写入后重跑成功')
  assert.equal(dataVersion(db), versionBefore + 1, '只加 1，不跳号')
  assert.equal(ipRow(db).title, '流浪地球')
  db.close()
})

test('P5 TC-B2-10 only confirmed reach shards', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const before = ipRow(db)
  const versionBefore = dataVersion(db)

  for (const status of ['pending', 'matched', 'rejected']) {
    const outcome = mergeConfirmed(db, root, {
      items: [item(before.id, { matchStatus: status, title: `污染-${status}` })],
      now: 4000,
    })
    assert.equal(outcome.ok, true)
    assert.equal((outcome as { changed: boolean }).changed, false, `${status} 不进分片`)
    assert.equal(dataVersion(db), versionBefore, `${status} 不推 dataVersion`)
    assert.equal(ipRow(db).title, before.title, `${status} 不改 library_ip.title`)
  }

  const confirmed = mergeConfirmed(db, root, { items: [item(before.id, { title: '只有确认才换' })], now: 5000 })
  assert.equal(confirmed.ok, true)
  assert.equal((confirmed as { changed: boolean }).changed, true, 'confirmed 才进分片')
  assert.equal(dataVersion(db), versionBefore + 1)
  assert.equal(ipRow(db).title, '只有确认才换')
  db.close()
})

test('P5 TC-B2-11 idempotent merge keeps version', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const ip = ipRow(db)

  const first = mergeConfirmed(db, root, { items: [item(ip.id)], now: 6000 })
  assert.equal(first.ok, true)
  const version = dataVersion(db)
  assert.equal(version, 1)
  const bytes = readFileSync(shardFile(root), 'utf8')
  const metaBefore = JSON.parse(readFileSync(shardMeta(root), 'utf8')) as { hash: string; dataVersion: number }

  const second = mergeConfirmed(db, root, { items: [item(ip.id)], now: 7000 })
  assert.equal(second.ok, true, '二次合并不失败、不回退')
  assert.equal((second as { changed: boolean }).changed, false)
  assert.equal(dataVersion(db), version, 'idempotent merge keeps version')
  assert.equal(readFileSync(shardFile(root), 'utf8'), bytes, 'library.json 字节不变')
  const metaAfter = JSON.parse(readFileSync(shardMeta(root), 'utf8')) as { hash: string; dataVersion: number }
  assert.equal(metaAfter.hash, metaBefore.hash, 'meta.json hash 不变')
  assert.equal(metaAfter.dataVersion, metaBefore.dataVersion)

  const changed = mergeConfirmed(db, root, { items: [item(ip.id, { title: '改过的标题' })], now: 8000 })
  assert.equal((changed as { changed: boolean }).changed, true, '内容真有变化才 +1')
  assert.equal(dataVersion(db), version + 1)
  db.close()
})

function seedEpisode(root: string, db: DatabaseSync): string {
  writeFileSync(join(root, 'media', 'video', '九门.S01E01.mkv'), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())
  const row = db.prepare("SELECT id FROM library_ip WHERE kind = 'episode' LIMIT 1").get() as { id: string }
  return row.id
}

const countOf = (db: DatabaseSync, table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c

test('TC-030 merge writes overview and cast pair rows', () => {
  const { root, db } = makeRoot()
  const episodeId = seedEpisode(root, db)
  const outcome = mergeConfirmed(db, root, {
    items: [
      {
        resultId: 'r-30',
        matchStatus: 'confirmed',
        ipId: episodeId,
        title: '九门',
        year: 2024,
        overview: '本集简介文本',
        airDate: '2024-05-01',
        foreignName: 'Nine Gates',
        season: 1,
        episode: 1,
        directors: ['柏杉', '司元甲'],
        cast: [
          { actor: '甲', character: '张启山', role: 'lead', ord: 1 },
          { actor: '乙', character: '二月红', role: 'supporting', ord: 2 },
        ],
        tags: ['悬疑', '民国'],
        sourceUrl: 'https://example.com/ep1',
      },
    ],
    now: 1000,
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.applied, 1)
  const row = db.prepare('SELECT title, year, overview, air_date, foreign_name FROM library_ip WHERE id = ?').get(episodeId) as Record<string, unknown>
  assert.deepEqual(
    { title: row.title, year: row.year, overview: row.overview, air_date: row.air_date, foreign_name: row.foreign_name },
    { title: '九门', year: 2024, overview: '本集简介文本', air_date: '2024-05-01', foreign_name: 'Nine Gates' },
    'merge writes overview',
  )
  const pairs = db.prepare('SELECT role, ord FROM library_cast_pair WHERE ip_id = ? ORDER BY ord').all(episodeId) as {
    role: string
    ord: number
  }[]
  assert.equal(pairs.length, 2, 'cast pair rows')
  for (const pair of pairs) {
    assert.ok(['lead', 'supporting', 'guest', 'cameo', 'self', 'narrator'].includes(pair.role), 'role 在枚举内')
    assert.ok(pair.ord >= 1, 'ord 从 1 起')
  }
  const directors = db.prepare("SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ? AND role = 'director'").get(episodeId) as {
    c: number
  }
  assert.equal(directors.c, 2, '导演写入 library_credit')
  const edges = db.prepare("SELECT COUNT(*) AS c FROM library_edge WHERE child_id = ? AND relation = 'season_episode'").get(episodeId) as {
    c: number
  }
  assert.ok(edges.c > 0, 'library_edge 有 season_episode')
  const tags = db.prepare('SELECT COUNT(*) AS c FROM library_tag').get() as { c: number }
  assert.equal(tags.c, 2)
  db.close()
})

test('TC-029 TC-PC-03 导演列表差异进 conflicts，确认项仍写入 title / year 与非空扩展字段', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const ip = ipRow(db)
  const first = mergeConfirmed(db, root, {
    items: [item(ip.id, { overview: '本地简介', directors: ['柏杉'], sourceUrl: 'https://example.com/a' })],
    now: 1000,
  })
  assert.equal(first.ok, true)
  const versionBefore = dataVersion(db)

  const outcome = mergeConfirmed(db, root, {
    items: [
      item(ip.id, {
        title: '流浪地球2',
        year: 2023,
        overview: '抓取简介',
        directors: ['司元甲'],
        sourceUrl: 'https://example.com/b',
      }),
    ],
    now: 2000,
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.applied, 1, '确认项照常写入')
  assert.ok(Array.isArray(outcome.conflicts), 'conflicts 为数组结构')
  assert.ok(outcome.conflicts.includes('r-1'), '导演差异进 conflicts')
  const conflict = metaValue(db, `mergeConflict:${ip.id}`)
  assert.ok(conflict, '冲突记录落库')
  assert.equal((JSON.parse(conflict) as { field: string }).field, 'directors', '冲突字段为 directors')
  assert.equal(ipRow(db).title, '流浪地球2', '确认覆盖 title')
  assert.equal(ipRow(db).year, 2023, '确认覆盖 year')
  const row = db.prepare('SELECT overview FROM library_ip WHERE id = ?').get(ip.id) as { overview: string }
  assert.equal(row.overview, '抓取简介', '非空扩展字段写入')
  assert.equal(dataVersion(db), versionBefore + 1, 'dataVersion +1')
  db.close()
})

test('TC-PC-01 TC-PC-04 无置信度字段仍正常写入：覆盖 title / year、写入非空扩展字段、dataVersion +1', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const ip = ipRow(db)
  db.prepare("UPDATE library_ip SET title = '旧标题', year = 2000, overview = '本地简介' WHERE id = ?").run(ip.id)
  const versionBefore = dataVersion(db)
  const outcome = mergeConfirmed(db, root, {
    items: [
      item(ip.id, {
        overview: '抓取简介',
        airDate: '2019-02-05',
        foreignName: 'The Wandering Earth',
        poster: '/poster.jpg',
      }),
    ],
    now: 2000,
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.applied, 1, '确认项照常写入')
  assert.deepEqual(outcome.conflicts, [], '无字段差异不产生冲突')
  const row = db.prepare('SELECT title, year, overview, air_date, foreign_name, poster FROM library_ip WHERE id = ?').get(ip.id) as Record<
    string,
    unknown
  >
  assert.deepEqual(
    {
      title: row.title,
      year: row.year,
      overview: row.overview,
      air_date: row.air_date,
      foreign_name: row.foreign_name,
      poster: row.poster,
    },
    {
      title: '流浪地球',
      year: 2019,
      overview: '抓取简介',
      air_date: '2019-02-05',
      foreign_name: 'The Wandering Earth',
      poster: '/poster.jpg',
    },
    '确认覆盖 title / year，非空扩展字段写入',
  )
  assert.ok(metaValue(db, `${MERGE_OVERRIDE_PREFIX}${ip.id}`), 'mergeOverride 落库')
  assert.equal(dataVersion(db), versionBefore + 1, 'dataVersion +1')
  db.close()
})

test('TC-031 idempotent confirm keeps rows and version', () => {
  const { root, db } = makeRoot()
  const episodeId = seedEpisode(root, db)
  const payload: MergeItem = {
    resultId: 'r-31',
    matchStatus: 'confirmed',
    ipId: episodeId,
    title: '九门',
    year: 2024,
    overview: '简介',
    airDate: '2024-05-01',
    season: 1,
    episode: 1,
    directors: ['柏杉'],
    cast: [{ actor: '甲', character: '张启山', role: 'lead', ord: 1 }],
    sourceUrl: 'https://example.com/same',
  }
  const first = mergeConfirmed(db, root, { items: [payload], now: 1000 })
  assert.equal(first.ok, true)
  const v1 = dataVersion(db)
  const tables = ['library_person', 'library_credit', 'library_cast_pair', 'library_edge']
  const c1 = Object.fromEntries(tables.map((t) => [t, countOf(db, t)]))
  const castRows1 = countOf(db, 'library_cast_pair')

  const second = mergeConfirmed(db, root, { items: [payload], now: 2000 })
  assert.equal(second.ok, true)
  assert.equal((second as { changed: boolean }).changed, false, 'idempotent confirm: 无内容变化')
  assert.equal(dataVersion(db), v1, 'idempotent confirm: dataVersion 不涨')
  for (const t of tables) assert.equal(countOf(db, t), c1[t], `idempotent confirm: ${t} 行数不变`)
  assert.equal(countOf(db, 'library_cast_pair'), castRows1, 'no duplicate cast rows')
  db.close()
})

test('TC-032 repeat confirm no duplicate cast rows', () => {
  const { root, db } = makeRoot()
  const episodeId = seedEpisode(root, db)
  const payload: MergeItem = {
    resultId: 'r-32',
    matchStatus: 'confirmed',
    ipId: episodeId,
    title: '九门',
    year: 2024,
    directors: ['柏杉', '司元甲'],
    cast: [
      { actor: '甲', character: '张启山', role: 'lead', ord: 1 },
      { actor: '乙', character: '二月红', role: 'supporting', ord: 2 },
    ],
    sourceUrl: 'https://example.com/dup',
  }
  mergeConfirmed(db, root, { items: [payload], now: 1000 })
  const cast1 = countOf(db, 'library_cast_pair')
  const credit1 = countOf(db, 'library_credit')
  mergeConfirmed(db, root, { items: [payload], now: 2000 })
  assert.equal(countOf(db, 'library_cast_pair'), cast1, 'no duplicate cast rows')
  assert.equal(countOf(db, 'library_credit'), credit1, 'no duplicate cast rows: credit')
  db.close()
})

test('TC-033 rollback all on shard failure', () => {
  const { root, db } = makeRoot()
  const episodeId = seedEpisode(root, db)
  const overridesBefore = (db.prepare("SELECT COUNT(*) AS c FROM library_meta WHERE key LIKE 'mergeOverride:%'").get() as { c: number }).c
  const castBefore = countOf(db, 'library_cast_pair')
  const edgeBefore = countOf(db, 'library_edge')
  const rowBefore = db.prepare('SELECT title, overview FROM library_ip WHERE id = ?').get(episodeId)
  const failed = mergeConfirmed(db, root, {
    items: [
      {
        resultId: 'r-33',
        matchStatus: 'confirmed',
        ipId: episodeId,
        title: '改过的标题',
        year: 2024,
        overview: '不应落库',
        season: 1,
        episode: 1,
        directors: ['柏杉'],
        cast: [{ actor: '甲', character: '张启山', role: 'lead', ord: 1 }],
      },
    ],
    now: 1000,
    write: () => {
      throw new Error('disk full')
    },
  })
  assert.equal(failed.ok, false)
  assert.match((failed as { reason: string }).reason, /分片写入失败/)
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS c FROM library_meta WHERE key LIKE 'mergeOverride:%'").get() as { c: number }).c,
    overridesBefore,
    'rollback all: override 不写',
  )
  assert.equal(dataVersion(db), 0, 'rollback all: dataVersion 不前移')
  assert.equal(countOf(db, 'library_cast_pair'), castBefore, 'rollback all: cast_pair 无新行')
  assert.equal(countOf(db, 'library_edge'), edgeBefore, 'rollback all: edge 无新行')
  assert.deepEqual(db.prepare('SELECT title, overview FROM library_ip WHERE id = ?').get(episodeId), rowBefore)
  db.close()
})

test('TC-034 source2 keeps old and conflict recorded', () => {
  const { root, db } = makeRoot()
  const episodeId = seedEpisode(root, db)
  mergeConfirmed(db, root, {
    items: [
      {
        resultId: 'r-src-a',
        matchStatus: 'confirmed',
        ipId: episodeId,
        title: '九门',
        year: 2024,
        directors: ['柏杉', '司元甲'],
        sourceUrl: 'https://example.com/a',
      },
    ],
    now: 1000,
  })
  const second = mergeConfirmed(db, root, {
    items: [
      {
        resultId: 'r-src-b',
        matchStatus: 'confirmed',
        ipId: episodeId,
        title: '九门',
        year: 2024,
        directors: ['柏杉'],
        sourceUrl: 'https://example.com/b',
      },
    ],
    now: 2000,
  })
  assert.equal(second.ok, true)
  const directorCount = db.prepare("SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ? AND role = 'director'").get(episodeId) as {
    c: number
  }
  assert.equal(directorCount.c, 2, 'source2 keeps old')
  const conflict = metaValue(db, `mergeConflict:${episodeId}`)
  assert.ok(conflict && conflict.includes('directors'), '冲突记录可查')
  assert.ok(second.conflicts.includes('r-src-b'), 'conflicts 标记该结果')
  db.close()
})

test('TC-035 override survives rebind', () => {
  const { root, db } = makeRoot()
  const episodeId = seedEpisode(root, db)
  mergeConfirmed(db, root, {
    items: [
      {
        resultId: 'r-35',
        matchStatus: 'confirmed',
        ipId: episodeId,
        title: '九门 第一季',
        year: 2024,
        overview: '抓取简介',
        airDate: '2024-05-01',
        foreignName: 'Nine Gates',
        directors: ['柏杉'],
        cast: [{ actor: '甲', character: '张启山', role: 'lead', ord: 1 }],
      },
    ],
    now: 1000,
  })
  const before = db.prepare('SELECT overview, air_date, foreign_name FROM library_ip WHERE id = ?').get(episodeId)
  const creditBefore = countOf(db, 'library_credit')
  writeFileSync(join(root, 'media', 'video', 'Other.mp4'), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())
  assert.deepEqual(
    db.prepare('SELECT overview, air_date, foreign_name FROM library_ip WHERE id = ?').get(episodeId),
    before,
    'override survives rebind',
  )
  assert.equal(countOf(db, 'library_credit'), creditBefore, 'override survives rebind: 关系表不变')

  // 旧格式 override（只有 title / year）可读，不抛错
  db.prepare("INSERT INTO library_meta (key, value) VALUES (?, ?)").run(
    `${MERGE_OVERRIDE_PREFIX}${episodeId}-legacy`,
    JSON.stringify({ title: '旧格式', year: 2020, at: 1 }),
  )
  assert.doesNotThrow(() => {
    reapplyMergeOverrides(db)
  })
  db.close()
})

test('TC-039 only confirmed reaches shards', () => {
  const { root, db } = makeRoot()
  const episodeId = seedEpisode(root, db)
  const base = { ipId: episodeId, title: '九门', year: 2024 }
  const outcome = mergeConfirmed(db, root, {
    items: [
      { ...base, resultId: 'r-pending', matchStatus: 'pending', overview: 'pending 污染' },
      { ...base, resultId: 'r-matched', matchStatus: 'matched', overview: 'matched 污染' },
      { ...base, resultId: 'r-confirmed', matchStatus: 'confirmed', overview: '确认简介' },
    ],
    now: 1000,
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.applied, 1, '只有 confirmed 进合并')
  assert.deepEqual(outcome.merged, ['r-confirmed'])
  const payload = JSON.parse(readFileSync(shardFile(root), 'utf8')) as { ip_node: Record<string, unknown>[] }
  const node = payload.ip_node.find((row) => row.id === episodeId)
  assert.equal(node?.overview, '确认简介', 'only confirmed reaches shards')
  db.close()
})

test('TC-055 missing fields are null', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const ip = ipRow(db)
  mergeConfirmed(db, root, { items: [item(ip.id)], now: 1000 })
  const row = db
    .prepare('SELECT overview IS NULL AS o, air_date IS NULL AS a, foreign_name IS NULL AS f FROM library_ip WHERE id = ?')
    .get(ip.id) as { o: number; a: number; f: number }
  assert.deepEqual({ o: row.o, a: row.a, f: row.f }, { o: 1, a: 1, f: 1 }, 'missing fields are null')
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM library_ip WHERE overview = ''").get() as { c: number }).c, 0)
  db.close()
})

test('TC-057 repeat confirm no new rows', () => {
  const { root, db } = makeRoot()
  const episodeId = seedEpisode(root, db)
  const payload: MergeItem = {
    resultId: 'r-57',
    matchStatus: 'confirmed',
    ipId: episodeId,
    title: '九门',
    year: 2024,
    overview: '简介',
    season: 1,
    episode: 1,
    directors: ['柏杉'],
    cast: [{ actor: '甲', character: '张启山', role: 'lead', ord: 1 }],
    sourceUrl: 'https://example.com/57',
  }
  mergeConfirmed(db, root, { items: [payload], now: 1000 })
  const tables = ['library_person', 'library_credit', 'library_cast_pair', 'library_edge']
  const first = Object.fromEntries(tables.map((t) => [t, countOf(db, t)]))
  mergeConfirmed(db, root, { items: [payload], now: 2000 })
  for (const t of tables) assert.equal(countOf(db, t), first[t], `repeat confirm no new rows: ${t}`)
  db.close()
})

function userDbWithSession(root: string): { userDb: DatabaseSync; token: string } {
  const userDb = new DatabaseSync(join(root, 'user.db'))
  createAccount(userDb, 'admin', 'Keeper2026pw', Date.now())
  const session = issueSession(userDb, findAccount(userDb, 'admin')!.account_id, systemClock)
  return { userDb, token: session.token as string }
}

test('P5 TC-B2-10 sidecar down returns 503 not zero counts', async () => {
  const { root, db } = makeRoot()
  const { userDb, token } = userDbWithSession(root)
  const down: CrawlerSidecar = {
    isUp: () => false,
    proxy: async () => {
      throw new Error('E_SIDECAR_DOWN')
    },
    request: async () => {
      throw new Error('E_SIDECAR_DOWN')
    },
  }
  const server = await startTestServer({ root, db: userDb, libraryDb: db, crawlerSidecar: down })
  const base = `http://127.0.0.1:${server.port}`
  const headers = { 'x-keeper-token': token }
  try {
    const overview = await fetch(`${base}/api/crawler/overview`, { headers })
    const body = (await overview.json()) as Record<string, unknown>
    assert.equal(overview.status, 503, 'sidecar 未握手回 503')
    assert.equal(body.error, 'E_SIDECAR_DOWN')
    assert.equal(body.jobs, undefined, '不返回「0 个任务」的假计数')

    const merge = await fetch(`${base}/api/crawler/merge`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(merge.status, 503)
    assert.equal(((await merge.json()) as Record<string, unknown>).error, 'E_SIDECAR_DOWN')

    const anonymous = await fetch(`${base}/api/crawler/overview`)
    assert.equal(anonymous.status, 401, '未登录一律 401')
  } finally {
    await server.close()
    userDb.close()
    db.close()
  }
})

test('TC-PC-01 P5 TC-B2-10 merge route writes title only for confirmed', async () => {
  const { root, db } = makeRoot()
  seed(root, db)
  writeFileSync(join(root, 'config.json'), JSON.stringify({ resourcePath: root }), 'utf8')
  const ip = ipRow(db)
  const { userDb, token } = userDbWithSession(root)

  const calls: string[] = []
  const sidecar: CrawlerSidecar = {
    isUp: () => true,
    proxy: async () => ({ status: 200, body: {} }),
    request: async <T,>(path: string): Promise<T> => {
      calls.push(path)
      if (path.startsWith('/results?status=confirmed')) {
        return {
          items: [
            {
              id: 'r-1',
              title: '流浪地球',
              year: 2019,
              matchStatus: 'confirmed',
              matchedIpId: ip.id,
              overview: '抓取简介',
              airDate: '2019-02-05',
              foreignName: 'The Wandering Earth',
              poster: '/poster.jpg',
              directors: ['郭帆'],
              cast: [{ actor: '吴京', character: '刘培强', role: 'lead', ord: 1 }],
              tags: ['科幻'],
              sourceUrl: 'https://example.com/1',
            },
            { id: 'r-2', title: '不该进分片', year: 2020, matchStatus: 'pending', matchedIpId: ip.id },
          ],
        } as T
      }
      return {} as T
    },
  }
  const server = await startTestServer({ root, db: userDb, libraryDb: db, crawlerSidecar: sidecar })
  try {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/crawler/merge`, {
      method: 'POST',
      headers: { 'x-keeper-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    const body = (await res.json()) as Record<string, unknown>
    assert.equal(res.status, 200)
    assert.equal(body.ok, true)
    assert.equal(body.applied, 1, '只有 confirmed 一条被合并')
    assert.equal(body.dataVersion, 1)
    assert.equal(ipRow(db).title, '流浪地球')
    const row = db
      .prepare('SELECT title, year, overview, air_date, foreign_name, poster FROM library_ip WHERE id = ?')
      .get(ip.id) as Record<string, unknown>
    assert.deepEqual(
      {
        title: row.title,
        year: row.year,
        overview: row.overview,
        air_date: row.air_date,
        foreign_name: row.foreign_name,
        poster: row.poster,
      },
      {
        title: '流浪地球',
        year: 2019,
        overview: '抓取简介',
        air_date: '2019-02-05',
        foreign_name: 'The Wandering Earth',
        poster: '/poster.jpg',
      },
      '转发字段（title / year / 扩展列）全部写入',
    )
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ? AND role = 'director'").get(ip.id) as { c: number }).c,
      1,
      '转发 directors 写入',
    )
    assert.equal(countOf(db, 'library_cast_pair'), 1, '转发 cast 写入')
    assert.equal(countOf(db, 'library_tag'), 1, '转发 tags 写入')
    assert.ok(calls.includes('/results/r-1/ack-merged'), '成功后 ack-merged 只记日志')
    assert.ok(!calls.some((p) => p.includes('r-2')), 'pending 那条不进入合并流程')
  } finally {
    await server.close()
    userDb.close()
    db.close()
  }
})

test('TC-PC-05 merge route failed batch returns 409 with all reverted ids and no conflicts key', async () => {
  const { root, db } = makeRoot()
  seed(root, db)
  writeFileSync(join(root, 'config.json'), JSON.stringify({ resourcePath: root }), 'utf8')
  const ip = ipRow(db)
  const { userDb, token } = userDbWithSession(root)

  const calls: string[] = []
  const sidecar: CrawlerSidecar = {
    isUp: () => true,
    proxy: async () => ({ status: 200, body: {} }),
    request: async <T,>(path: string): Promise<T> => {
      calls.push(path)
      if (path.startsWith('/results?status=confirmed')) {
        return {
          items: [
            { id: 'r-good', title: '流浪地球', year: 2019, matchStatus: 'confirmed', matchedIpId: ip.id },
            { id: 'r-bad', title: '不存在的目标', year: 2020, matchStatus: 'confirmed', matchedIpId: 'ip-missing' },
          ],
        } as T
      }
      return {} as T
    },
  }
  const server = await startTestServer({ root, db: userDb, libraryDb: db, crawlerSidecar: sidecar })
  try {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/crawler/merge`, {
      method: 'POST',
      headers: { 'x-keeper-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    const body = (await res.json()) as Record<string, unknown>
    assert.equal(res.status, 409)
    assert.equal(body.ok, false)
    assert.match(String(body.reason), /目标已删除/)
    assert.deepEqual(body.reverted, ['r-good', 'r-bad'], '整批回退：两条 confirmed 全部 reverted')
    assert.ok(!('conflicts' in body), '失败分支不带 conflicts 键')
    const reverts = calls.filter((p) => p.endsWith('/revert'))
    assert.deepEqual(
      reverts,
      ['/results/r-good/revert', '/results/r-bad/revert'],
      '路由对全部 reverted 逐条调 /results/<id>/revert',
    )
    assert.ok(!calls.some((p) => p.endsWith('/ack-merged')), '失败不 ack-merged')
    assert.equal(ipRow(db).title, ip.title, '整批回滚，好条目也未改库')
  } finally {
    await server.close()
    userDb.close()
    db.close()
  }
})
