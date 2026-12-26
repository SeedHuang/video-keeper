import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { SubtitleCandidate, SubtitleDetail, SubtitlePayload, SubtitleProvider } from '../src/subtitle/provider.ts'
import { Quota } from '../src/subtitle/quota.ts'
import { SubtitleQueue } from '../src/subtitle/queue.ts'
import { client, startHarness, type Harness } from './support.ts'

const SRT = '1\n00:00:01,000 --> 00:00:03,000\n神龙教\n'

function seedIp(
  db: DatabaseSync,
  id: string,
  title: string,
  year: number | null,
  extra: { kind?: string; foreignName?: string; season?: number; episode?: number } = {},
): void {
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at, foreign_name, season, episode)
     VALUES (?, ?, NULL, ?, ?, ?, 1, ?, ?, ?)`,
  ).run(
    id,
    extra.kind ?? 'movie',
    title,
    year,
    '',
    extra.foreignName ?? null,
    extra.season ?? null,
    extra.episode ?? null,
  )
}

function seedVideo(db: DatabaseSync, id: string, ipId: string, path: string): void {
  db.prepare(
    `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, probe_state, probe_json, state, created_at, updated_at)
     VALUES (?, ?, 'video', 'mkv', 1, 1, 'ok', NULL, 'usable', 1, 1)`,
  ).run(id, path)
  db.prepare('INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, ?, 0)').run(id, ipId, 'primary')
}

function seedJob(db: DatabaseSync, id: string, ipId: string, createdAt: number): void {
  db.prepare(
    `INSERT INTO subtitle_job (id, ip_id, provider, query, state, attempts, error, created_at)
     VALUES (?, ?, 'assrt', 'query', 'queued', 0, NULL, ?)`,
  ).run(id, ipId, createdAt)
}

function providerWithTitle(title: string): SubtitleProvider {
  const candidate: SubtitleCandidate = {
    providerSubId: 'sub-c',
    title,
    lang: 'chs',
    release: null,
    fileName: null,
    hash: null,
    downloadUrl: null,
  }
  return {
    needsToken: true,
    limitPerMin: 5,
    quota: { limitPerMin: 5, windowMs: 60000 },
    languages: ['chs'],
    search: async () => [candidate],
    detail: async (): Promise<SubtitleDetail> => ({ ...candidate, downloadUrl: 'https://example.test/download' }),
    download: async (): Promise<SubtitlePayload> => ({ bytes: new Uint8Array(Buffer.from(SRT, 'utf8')), fileName: null }),
  }
}

function queueFor(h: Harness, provider: SubtitleProvider, clock: () => number, acceptCandidate: boolean): SubtitleQueue {
  return new SubtitleQueue({
    db: h.db,
    libraryDb: h.libraryDb,
    resourceRoot: join(h.root, 'resources'),
    provider,
    quota: new Quota({ db: h.db, now: clock }),
    now: clock,
    acceptCandidate,
  })
}

test('手动下载：标题匹配 40 分候选即下载绑定；自动口径仍停在 candidate', async () => {
  const h = await startHarness()
  let clock = 1_700_000_000_000
  try {
    seedIp(h.libraryDb, 'ip-strict', '神龙教', 1992)
    seedVideo(h.libraryDb, 'v-strict', 'ip-strict', 'media/movies/ip-strict/神龙教.1992.mp4')
    seedJob(h.db, 'sj-strict', 'ip-strict', 1)

    const strictProvider = providerWithTitle('神龙教')
    const strict = await queueFor(h, strictProvider, () => clock, false).runOnce()
    assert.equal(strict?.verdict, 'candidate', '自动口径下 40 分仍是候选')
    assert.equal(
      existsSync(join(h.root, 'resources', 'media', 'subtitles', 'ip-strict', 'chs.srt')),
      false,
      '候选不落盘',
    )

    seedIp(h.libraryDb, 'ip-manual', '神龙教', 1992)
    seedVideo(h.libraryDb, 'v-manual', 'ip-manual', 'media/movies/ip-manual/神龙教.1992.mp4')
    seedJob(h.db, 'sj-manual', 'ip-manual', 2)

    const manual = await queueFor(h, providerWithTitle('神龙教'), () => clock, true).runOnce()
    assert.equal(manual?.verdict, 'bound', '手动触发时 40 分候选直接下载绑定')
    const target = join(h.root, 'resources', 'media', 'subtitles', 'ip-manual', 'chs.srt')
    assert.equal(existsSync(target), true, '字幕落盘')
    const binding = h.libraryDb
      .prepare(
        `SELECT b.role, f.kind, f.lang, f.path FROM library_binding b JOIN library_file f ON f.id = b.material_id
         WHERE b.ip_id = ? AND b.role = 'subtitle'`,
      )
      .get('ip-manual') as { role: string; kind: string; lang: string; path: string } | undefined
    assert.deepEqual(binding === undefined ? undefined : { ...binding }, {
      role: 'subtitle',
      kind: 'subtitle',
      lang: 'chs',
      path: 'media/subtitles/ip-manual/chs.srt',
    })
  } finally {
    await h.close()
  }
})

test('单集字幕检索：用所属剧名而非集标题，候选按剧名匹配并下载绑定', async () => {
  const h = await startHarness()
  let clock = 1_700_000_000_000
  try {
    seedIp(h.libraryDb, 'ip-series', '幻视任务', 2026, { kind: 'tvseries', foreignName: 'VisionQuest' })
    seedIp(h.libraryDb, 'ip-season', 'VisionQuest', 2026, { kind: 'season', season: 1 })
    seedIp(h.libraryDb, 'ip-ep', 'Immolation', 2026, { kind: 'episode', season: 1, episode: 7 })
    h.libraryDb
      .prepare("INSERT INTO library_edge (parent_id, child_id, relation, ord) VALUES ('ip-series', 'ip-season', 'series_season', 0)")
      .run()
    h.libraryDb
      .prepare("INSERT INTO library_edge (parent_id, child_id, relation, ord) VALUES ('ip-season', 'ip-ep', 'season_episode', 0)")
      .run()
    seedVideo(
      h.libraryDb,
      'v-ep',
      'ip-ep',
      'media/video/ip-ep/VisionQuest.S01E07.2160p.DSNP.WEB-DL.mp4',
    )
    seedJob(h.db, 'sj-ep', 'ip-ep', 1)

    const seen: string[] = []
    const wrongEpisode: SubtitleCandidate = {
      providerSubId: 'ep-06',
      title: '幻视任务',
      lang: 'chs',
      // 第 6 集：release 与视频更像（web-dl），旧逻辑会误选它
      release: 'VisionQuest S01E06 Deadlock 1080p DSNP WEB-DL',
      fileName: null,
      hash: null,
      downloadUrl: null,
    }
    const rightEpisode: SubtitleCandidate = {
      providerSubId: 'ep-07',
      title: 'VisionQuest S01E07/幻视任务',
      lang: 'chs',
      release: 'VisionQuest.S01E07.1080p.WEB.h264-ETHEL',
      fileName: null,
      hash: null,
      downloadUrl: null,
    }
    let detailId = ''
    const provider: SubtitleProvider = {
      needsToken: true,
      limitPerMin: 5,
      quota: { limitPerMin: 5, windowMs: 60000 },
      languages: ['chs'],
      search: async (query) => {
        seen.push(`${query.title}|${query.year ?? ''}`)
        return seen.length === 1 ? [wrongEpisode, rightEpisode] : []
      },
      detail: async (id): Promise<SubtitleDetail> => {
        detailId = id
        return { ...(id === 'ep-07' ? rightEpisode : wrongEpisode), downloadUrl: 'https://example.test/ep' }
      },
      download: async (): Promise<SubtitlePayload> => ({ bytes: new Uint8Array(Buffer.from(SRT, 'utf8')), fileName: null }),
    }

    const result = await queueFor(h, provider, () => clock, true).runOnce()
    assert.equal(result?.verdict, 'bound', '集标题 Immolation 不再作为唯一检索词')
    assert.equal(seen[0], '幻视任务|2026', '首个检索词是剧名+年份')
    assert.equal(detailId, 'ep-07', '第 7 集只选 E07 候选，E06 分数再高也被淘汰')
    const target = join(h.root, 'resources', 'media', 'subtitles', 'ip-ep', 'chs.srt')
    assert.equal(existsSync(target), true)
  } finally {
    await h.close()
  }
})

test('电影字幕检索：罗马数字标题首查无果时，用「鹿鼎记2：神龙教」数字变体兜底', async () => {
  const h = await startHarness()
  let clock = 1_700_000_000_000
  try {
    seedIp(h.libraryDb, 'ip-tramp', '鹿鼎记Ⅱ：神龙教', 1992, { foreignName: 'Royal Tramp II' })
    seedVideo(h.libraryDb, 'v-tramp', 'ip-tramp', 'media/movies/ip-tramp/鹿鼎记Ⅱ：神龙教.1992.mp4')
    seedJob(h.db, 'sj-tramp', 'ip-tramp', 1)

    const seen: string[] = []
    const candidate: SubtitleCandidate = {
      providerSubId: 'tramp-zh',
      title: '鹿鼎记2：神龙教',
      lang: 'chs',
      release: null,
      fileName: null,
      hash: null,
      downloadUrl: null,
    }
    const provider: SubtitleProvider = {
      needsToken: true,
      limitPerMin: 5,
      quota: { limitPerMin: 5, windowMs: 60000 },
      languages: ['chs'],
      search: async (query) => {
        seen.push(`${query.title}|${query.year ?? ''}`)
        return query.title === '鹿鼎记2：神龙教' ? [candidate] : []
      },
      detail: async (): Promise<SubtitleDetail> => ({ ...candidate, downloadUrl: 'https://example.test/tramp' }),
      download: async (): Promise<SubtitlePayload> => ({ bytes: new Uint8Array(Buffer.from(SRT, 'utf8')), fileName: null }),
    }

    const result = await queueFor(h, provider, () => clock, true).runOnce()
    assert.equal(result?.verdict, 'bound')
    assert.deepEqual(seen, ['鹿鼎记Ⅱ：神龙教|1992', '鹿鼎记2：神龙教|1992'])
    assert.equal(existsSync(join(h.root, 'resources', 'media', 'subtitles', 'ip-tramp', 'chs.srt')), true)
  } finally {
    await h.close()
  }
})

test('离线模拟源：KEEPER_SUBTITLE_MOCK 模式无需 token 可跑通 HTTP 路由下载并绑定', async () => {
  const h = await startHarness({ subtitleMock: true })
  try {
    seedIp(h.libraryDb, 'ip-mock', '九门', 2026)
    const call = client(h)
    const res = await call('POST', '/subtitle-jobs', {
      ipIds: ['ip-mock'],
      token: '',
      resourceRoot: join(h.root, 'resources'),
    })
    assert.equal(res.status, 200)
    assert.equal(res.body.created, 1)
    const outcomes = res.body.outcomes as Array<Record<string, unknown>>
    assert.equal(outcomes[0]?.verdict, 'bound', '模拟源应直接下载绑定')
    const target = join(h.root, 'resources', 'media', 'subtitles', 'ip-mock', 'chs.srt')
    assert.equal(existsSync(target), true, '模拟字幕落盘')
    const binding = h.libraryDb
      .prepare(
        `SELECT b.role, f.kind, f.path FROM library_binding b JOIN library_file f ON f.id = b.material_id
         WHERE b.ip_id = ? AND b.role = 'subtitle'`,
      )
      .get('ip-mock') as { role: string; kind: string; path: string } | undefined
    assert.deepEqual(binding === undefined ? undefined : { ...binding }, {
      role: 'subtitle',
      kind: 'subtitle',
      path: 'media/subtitles/ip-mock/chs.srt',
    })
    const job = h.db.prepare("SELECT state FROM subtitle_job WHERE ip_id = 'ip-mock'").get() as
      | { state: string }
      | undefined
    assert.equal(job?.state, 'done')
  } finally {
    await h.close()
  }
})
