import test from 'node:test'
import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { cachedSearch, SEARCH_CACHE_TTL_MS, SearchCache } from '../src/subtitle/cache.ts'
import { enqueueSubtitleJobs } from '../src/subtitle/enqueue.ts'
import type { SubtitleCandidate, SubtitleProvider } from '../src/subtitle/provider.ts'
import { QUOTA_REMAINING_KEY, Quota } from '../src/subtitle/quota.ts'
import { startHarness, type Harness } from './support.ts'

function seedIp(db: DatabaseSync, id: string, kind: string, title: string, year: number | null): void {
  db.prepare(
    'INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, ?, NULL, ?, ?, ?, 1)',
  ).run(id, kind, title, year, '')
}

interface ProbeSeed {
  probe_state?: string
  probe_json?: string | null
  lang?: string | null
}

function seedFile(db: DatabaseSync, id: string, path: string, kind: string, probe: ProbeSeed = {}): void {
  db.prepare(
    `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, probe_state, probe_json, state, created_at, updated_at)
     VALUES (?, ?, ?, 'srt', 1, 1, ?, ?, 'usable', 1, 1)`,
  ).run(id, path, kind, probe.probe_state ?? 'ok', probe.probe_json ?? null)
  if (probe.lang !== undefined) db.prepare('UPDATE library_file SET lang = ? WHERE id = ?').run(probe.lang, id)
}

function seedBinding(db: DatabaseSync, materialId: string, ipId: string, role: string): void {
  db.prepare('INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, ?, 0)').run(
    materialId,
    ipId,
    role,
  )
}

function jobRows(db: DatabaseSync): Record<string, unknown>[] {
  return db.prepare('SELECT * FROM subtitle_job ORDER BY ip_id').all() as unknown as Record<string, unknown>[]
}

function countingProvider(
  results: SubtitleCandidate[] = [],
): { provider: SubtitleProvider; calls: { search: number; detail: number; download: number } } {
  const calls = { search: 0, detail: 0, download: 0 }
  const provider: SubtitleProvider = {
    needsToken: true,
    limitPerMin: 5,
    quota: { limitPerMin: 5, windowMs: 60000 },
    languages: ['zh'],
    search: async () => {
      calls.search += 1
      return results
    },
    detail: async () => {
      calls.detail += 1
      return {
        providerSubId: 'x',
        title: 'x',
        lang: 'zh',
        release: null,
        fileName: null,
        hash: null,
        downloadUrl: 'https://example.com/x.zip',
      }
    },
    download: async () => {
      calls.download += 1
      return { bytes: new Uint8Array([1]), fileName: null }
    },
  }
  return { provider, calls }
}

/** 队列要到 Task 16 才成型：这里只消费 `queued` 行，用来证明 `skipped` 行不会被发请求 */
async function drainQueued(h: Harness, provider: SubtitleProvider): Promise<void> {
  const rows = h.db.prepare("SELECT query FROM subtitle_job WHERE state = 'queued'").all() as unknown as {
    query: string
  }[]
  const cache = new SearchCache(h.db, () => 1)
  for (const row of rows) await cachedSearch(cache, provider, { title: row.query })
}

test('P5 TC-B3-01 local subtitle is skipped without provider call', async () => {
  const h = await startHarness()
  const { provider, calls } = countingProvider()
  try {
    // 1) 同目录中文字幕
    seedIp(h.libraryDb, 'ip-zh', 'movie', '流浪地球', 2019)
    seedFile(h.libraryDb, 'v-zh', 'media/movies/ip-zh/流浪地球.2019.mp4', 'video')
    seedBinding(h.libraryDb, 'v-zh', 'ip-zh', 'primary')
    seedFile(h.libraryDb, 's-zh', 'media/movies/ip-zh/流浪地球.2019.zh.srt', 'subtitle', { lang: 'zh' })

    // 2) 已绑定字幕物料（抓取落盘目录）
    seedIp(h.libraryDb, 'ip-bound', 'movie', '沙丘', 2021)
    seedFile(h.libraryDb, 'v-bound', 'media/movies/ip-bound/沙丘.2021.mkv', 'video')
    seedBinding(h.libraryDb, 'v-bound', 'ip-bound', 'primary')
    seedFile(h.libraryDb, 's-bound', 'media/subtitles/ip-bound/zh.srt', 'subtitle', { lang: 'zh' })
    seedBinding(h.libraryDb, 's-bound', 'ip-bound', 'subtitle')

    // 3) 内嵌字幕轨
    seedIp(h.libraryDb, 'ip-embed', 'movie', '星际穿越', 2014)
    seedFile(h.libraryDb, 'v-embed', 'media/movies/ip-embed/星际穿越.2014.mkv', 'video', {
      probe_json: JSON.stringify({ streams: [{ codec_type: 'video' }, { codec_type: 'subtitle' }] }),
    })
    seedBinding(h.libraryDb, 'v-embed', 'ip-embed', 'primary')

    // 4) 探测字段缺失 → 按「不判内嵌、继续抓」降级
    seedIp(h.libraryDb, 'ip-pending', 'movie', '盗梦空间', 2010)
    seedFile(h.libraryDb, 'v-pending', 'media/movies/ip-pending/盗梦空间.2010.mkv', 'video', {
      probe_state: 'pending',
      probe_json: JSON.stringify({ streams: [{ codec_type: 'subtitle' }] }),
    })
    seedBinding(h.libraryDb, 'v-pending', 'ip-pending', 'primary')

    const out = enqueueSubtitleJobs(['ip-zh', 'ip-bound', 'ip-embed', 'ip-pending'], {
      db: h.db,
      libraryDb: h.libraryDb,
      now: () => 1000,
    })
    assert.equal(out.created, 1, '只有探测缺失那条入队')
    assert.equal(out.skipped, 3)

    const rows = jobRows(h.db)
    assert.equal(rows.length, 4)
    const byIp = new Map(rows.map((row) => [row.ip_id as string, row]))
    assert.equal(byIp.get('ip-zh')?.state, 'skipped', 'skipped without provider call')
    assert.equal(byIp.get('ip-bound')?.state, 'skipped', '已绑定字幕同样 skipped')
    assert.equal(byIp.get('ip-embed')?.state, 'skipped', '内嵌轨存在不入队')
    assert.equal(byIp.get('ip-pending')?.state, 'queued', '判定字段缺失时降级继续抓')
    for (const id of ['ip-zh', 'ip-bound', 'ip-embed']) {
      assert.equal(byIp.get(id)?.attempts, 0, 'skipped 仍计 attempts = 0')
    }

    await drainQueued(h, provider)
    assert.equal(calls.search, 1, 'skipped without provider call：只有 queued 行被消费')
    assert.equal(calls.detail, 0)
    assert.equal(calls.download, 0)
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-02 no request when local exists, attempts and quota untouched', async () => {
  const h = await startHarness()
  const { provider, calls } = countingProvider()
  try {
    const quota = new Quota({ db: h.db, now: () => 1000 })
    const before = quota.snapshot()
    assert.equal(before.remaining, 5)

    seedIp(h.libraryDb, 'ip-zh', 'movie', '流浪地球', 2019)
    seedFile(h.libraryDb, 'v-zh', 'media/movies/ip-zh/流浪地球.2019.mp4', 'video')
    seedBinding(h.libraryDb, 'v-zh', 'ip-zh', 'primary')
    seedFile(h.libraryDb, 's-zh', 'media/movies/ip-zh/流浪地球.2019.chs.srt', 'subtitle', { lang: 'chs' })

    // 对照组：只有英文字幕不跳过
    seedIp(h.libraryDb, 'ip-eng', 'movie', '沙丘', 2021)
    seedFile(h.libraryDb, 'v-eng', 'media/movies/ip-eng/沙丘.2021.mkv', 'video')
    seedBinding(h.libraryDb, 'v-eng', 'ip-eng', 'primary')
    seedFile(h.libraryDb, 's-eng', 'media/movies/ip-eng/沙丘.2021.eng.srt', 'subtitle', { lang: 'en' })

    const out = enqueueSubtitleJobs(['ip-zh', 'ip-eng'], { db: h.db, libraryDb: h.libraryDb, now: () => 1000 })
    assert.equal(out.created, 1, '只有英文时仍入队')
    assert.equal(out.skipped, 1)

    const rows = jobRows(h.db)
    const byIp = new Map(rows.map((row) => [row.ip_id as string, row]))
    assert.equal(byIp.get('ip-zh')?.state, 'skipped')
    assert.equal(byIp.get('ip-zh')?.attempts, 0, '跳过不算一次尝试')
    assert.equal(byIp.get('ip-eng')?.state, 'queued')

    await drainQueued(h, provider)
    assert.equal(calls.search, 1, 'no request when local exists：本地中文字幕那条零请求')

    const after = quota.snapshot()
    assert.equal(after.remaining, before.remaining, 'assrt.quota.remaining 在跳过前后不变')
    const stored = h.db.prepare('SELECT value FROM crawl_meta WHERE key = ?').get(QUOTA_REMAINING_KEY) as {
      value: string
    }
    assert.equal(Number(stored.value), 5)
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-03 cache window seven days and batch stays serial', async () => {
  const h = await startHarness()
  // 只有非空结果才进缓存（空结果不缓存，否则 no_match 手工重试永远吃缓存）
  const { provider, calls } = countingProvider([
    {
      providerSubId: 'sub-cache',
      title: '流浪地球',
      lang: 'zh',
      release: null,
      fileName: null,
      hash: null,
      downloadUrl: null,
    },
  ])
  try {
    let now = 1_700_000_000_000
    const cache = new SearchCache(h.db, () => now)
    await cachedSearch(cache, provider, { title: '流浪地球', year: 2019 })
    assert.equal(calls.search, 1)

    now += SEARCH_CACHE_TTL_MS - 60 * 60 * 1000 // 6 天 23 小时
    await cachedSearch(cache, provider, { title: '流浪地球', year: 2019 })
    assert.equal(calls.search, 1, 'cache window seven days：6 天 23 小时仍命中')

    now += 2 * 60 * 60 * 1000 // 7 天 1 小时
    await cachedSearch(cache, provider, { title: '流浪地球', year: 2019 })
    assert.equal(calls.search, 2, 'cache window seven days：7 天 1 小时重查')

    // 批量 3 个 IP → 3 行，请求仍串行
    for (const index of [1, 2, 3]) {
      seedIp(h.libraryDb, `ip-batch-${index}`, 'movie', `批量影片${index}`, 2000 + index)
      const vid = `v-batch-${index}`
      seedFile(h.libraryDb, vid, `media/movies/批量影片${index}.mp4`, 'video')
      seedBinding(h.libraryDb, vid, `ip-batch-${index}`, 'primary')
    }
    const out = enqueueSubtitleJobs(['ip-batch-1', 'ip-batch-2', 'ip-batch-3'], {
      db: h.db,
      libraryDb: h.libraryDb,
      now: () => now,
    })
    assert.equal(out.created, 3, '批量入队建 3 行')
    assert.equal(jobRows(h.db).length, 3)

    const quota = new Quota({ db: h.db, now: () => now })
    let inFlight = 0
    let peak = 0
    const runOne = () =>
      quota.run(async () => {
        inFlight += 1
        peak = Math.max(peak, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 3))
        inFlight -= 1
      })
    await Promise.all([runOne(), runOne(), runOne()])
    assert.equal(peak, 1, '批量仍逐条限速：并发峰值 1')

    // 音频类不入队
    seedIp(h.libraryDb, 'ip-audio', 'music', '某张专辑', 2004)
    const audio = enqueueSubtitleJobs(['ip-audio'], { db: h.db, libraryDb: h.libraryDb, now: () => now })
    assert.equal(audio.created, 0)
    assert.equal(audio.skipped, 1)
    const audioRows = h.db.prepare("SELECT count(*) AS n FROM subtitle_job WHERE ip_id = 'ip-audio'").get() as {
      n: number
    }
    assert.equal(audioRows.n, 0, '音频类 subtitle_job 不新增')
  } finally {
    await h.close()
  }
})
