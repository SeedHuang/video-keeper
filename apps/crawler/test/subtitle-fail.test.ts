import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { ProviderError, type SubtitleCandidate, type SubtitleDetail, type SubtitlePayload, type SubtitleProvider } from '../src/subtitle/provider.ts'
import { Quota } from '../src/subtitle/quota.ts'
import { SubtitleQueue } from '../src/subtitle/queue.ts'
import { startHarness, type Harness } from './support.ts'

const SRT = '1\n00:00:01,000 --> 00:00:03,000\n流浪地球\n'

function seedIp(db: DatabaseSync, id: string, title: string, year: number | null): void {
  db.prepare(
    'INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, ?, NULL, ?, ?, ?, 1)',
  ).run(id, 'movie', title, year, '')
}

function seedVideo(db: DatabaseSync, id: string, ipId: string, path: string): void {
  db.prepare(
    `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, probe_state, probe_json, state, created_at, updated_at)
     VALUES (?, ?, 'video', 'mkv', 1, 1, 'ok', NULL, 'usable', 1, 1)`,
  ).run(id, path)
  db.prepare('INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, ?, 0)').run(id, ipId, 'primary')
}

let jobSeq = 0

function seedJob(db: DatabaseSync, ipId: string, attempts = 0, createdAt = 1): string {
  jobSeq += 1
  const id = `sj-${jobSeq}`
  db.prepare(
    `INSERT INTO subtitle_job (id, ip_id, provider, query, state, attempts, error, created_at)
     VALUES (?, ?, 'assrt', '流浪地球 2019', 'queued', ?, NULL, ?)`,
  ).run(id, ipId, attempts, createdAt)
  return id
}

function job(db: DatabaseSync, id: string): Record<string, unknown> {
  return db.prepare('SELECT * FROM subtitle_job WHERE id = ?').get(id) as unknown as Record<string, unknown>
}

function stubProvider(over: {
  search?: () => Promise<SubtitleCandidate[]>
  detail?: () => Promise<SubtitleDetail>
  download?: () => Promise<SubtitlePayload>
}): SubtitleProvider {
  return {
    needsToken: true,
    limitPerMin: 5,
    quota: { limitPerMin: 5, windowMs: 60000 },
    languages: ['zh'],
    search: over.search ?? (async () => []),
    detail:
      over.detail ??
      (async () => ({
        providerSubId: 'sub-1',
        title: '流浪地球',
        lang: 'zh',
        release: 'The.Wandering.Earth.2019.1080p.BluRay',
        fileName: null,
        hash: null,
        downloadUrl: 'https://example.com/v1/sub/download?fileid=9001',
      })),
    download: over.download ?? (async () => ({ bytes: new Uint8Array(Buffer.from(SRT, 'utf8')), fileName: null })),
  }
}

function boundCandidate(): SubtitleCandidate {
  return {
    providerSubId: 'sub-1',
    title: '流浪地球',
    lang: 'zh',
    release: 'The.Wandering.Earth.2019.1080p.BluRay',
    fileName: null,
    hash: null,
    downloadUrl: null,
  }
}

function makeQueue(h: Harness, provider: SubtitleProvider, clock: () => number, extra: { writeFile?: (p: string, b: Uint8Array) => void } = {}): SubtitleQueue {
  return new SubtitleQueue({
    db: h.db,
    libraryDb: h.libraryDb,
    resourceRoot: join(h.root, 'resources'),
    provider,
    quota: new Quota({ db: h.db, now: clock }),
    now: clock,
    writeFile: extra.writeFile,
  })
}

test('P5 TC-B3-17 no auto retry on no_match, manual retry does it', async () => {
  const h = await startHarness()
  let clock = 1_700_000_000_000
  try {
    seedIp(h.libraryDb, 'ip-nm', '流浪地球', 2019)
    seedVideo(h.libraryDb, 'v-nm', 'ip-nm', 'media/movies/ip-nm/流浪地球.2019.mkv')
    const jobId = seedJob(h.db, 'ip-nm')

    let searches = 0
    const provider = stubProvider({
      search: async () => {
        searches += 1
        return []
      },
    })
    const queue = makeQueue(h, provider, () => clock)

    const first = await queue.runOnce()
    assert.equal(first?.state, 'no_match', 'no auto retry on no_match')
    const row = job(h.db, jobId)
    assert.equal(row.state, 'no_match')
    assert.equal(row.attempts, 1)
    assert.equal(/失败/.test(String(row.error)), false, 'no_match 只记原因，不写「失败」')
    assert.match(String(row.error), /没有搜到字幕/)

    const firstRoundSearches = searches
    assert.ok(firstRoundSearches >= 1, '首次执行会尝试检索')
    clock += 24 * 60 * 60 * 1000
    assert.equal(await queue.runOnce(), null, '24 小时后也不自动重试')
    assert.equal(searches, firstRoundSearches, 'no auto retry on no_match')

    const retried = queue.retry(jobId)
    assert.equal(retried.ok, true)
    assert.equal(retried.state, 'queued')
    assert.equal(retried.attempts, 2, '手工 retry 才 attempts + 1')

    await queue.runOnce()
    assert.ok(searches > firstRoundSearches, '手动 retry 才重新请求')
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-18 stops after three attempts, auth pauses queue', async () => {
  const h = await startHarness()
  let clock = 1_700_000_000_000
  try {
    seedIp(h.libraryDb, 'ip-net', '流浪地球', 2019)
    seedVideo(h.libraryDb, 'v-net', 'ip-net', 'media/movies/ip-net/流浪地球.2019.mkv')
    const netJob = seedJob(h.db, 'ip-net')

    let calls = 0
    const failing = stubProvider({
      search: async () => {
        calls += 1
        throw new Error('socket hang up')
      },
    })
    const queue = makeQueue(h, failing, () => clock)

    await queue.runOnce()
    assert.equal(job(h.db, netJob).state, 'queued', '第一次失败还回 queued')
    assert.equal(job(h.db, netJob).attempts, 1)

    clock += 31_000
    await queue.runOnce()
    assert.equal(job(h.db, netJob).attempts, 2)

    clock += 61_000
    await queue.runOnce()
    assert.equal(job(h.db, netJob).state, 'failed', 'stops after three attempts')
    assert.equal(job(h.db, netJob).attempts, 3, 'attempts 到 3 后不再增')

    clock += 24 * 60 * 60 * 1000
    assert.equal(await queue.runOnce(), null)
    assert.equal(calls, 3, '第 3 次之后调用计数冻结')

    // 401 → 整队暂停，同批其它任务不再发请求
    seedIp(h.libraryDb, 'ip-auth-1', '沙丘', 2021)
    seedVideo(h.libraryDb, 'v-auth-1', 'ip-auth-1', 'media/movies/ip-auth-1/沙丘.2021.mkv')
    seedIp(h.libraryDb, 'ip-auth-2', '星际穿越', 2014)
    seedVideo(h.libraryDb, 'v-auth-2', 'ip-auth-2', 'media/movies/ip-auth-2/星际穿越.2014.mkv')
    const authJob = seedJob(h.db, 'ip-auth-1', 0, 10)
    const otherJob = seedJob(h.db, 'ip-auth-2', 0, 11)

    let authCalls = 0
    const authProvider = stubProvider({
      search: async () => {
        authCalls += 1
        throw new ProviderError('auth', 'assrt search 凭证无效（401）', { status: 401 })
      },
    })
    const authQueue = makeQueue(h, authProvider, () => clock)
    const outcome = await authQueue.runOnce()
    assert.equal(outcome?.state, 'failed')
    assert.equal(authQueue.isPaused(), true, 'auth pauses queue')
    assert.match(String(job(h.db, authJob).error), /token/, '文案给「去配置 token」')
    assert.equal(/401/.test(String(job(h.db, authJob).error)), false, '不回上游原文')

    assert.equal(await authQueue.runOnce(), null)
    assert.equal(job(h.db, otherJob).state, 'queued', '同批其它任务不再发请求')
    assert.equal(authCalls, 1)
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-19 disk failure stops queue and keeps the error', async () => {
  const h = await startHarness()
  const clock = () => 1_700_000_000_000
  try {
    seedIp(h.libraryDb, 'ip-disk', '流浪地球', 2019)
    seedVideo(h.libraryDb, 'v-disk', 'ip-disk', 'media/movies/ip-disk/The.Wandering.Earth.2019.1080p.BluRay.mkv')
    seedIp(h.libraryDb, 'ip-disk-2', '沙丘', 2021)
    seedVideo(h.libraryDb, 'v-disk-2', 'ip-disk-2', 'media/movies/ip-disk-2/沙丘.2021.mkv')

    const diskJob = seedJob(h.db, 'ip-disk', 0, 1)
    const nextJob = seedJob(h.db, 'ip-disk-2', 0, 2)

    let searches = 0
    const provider = stubProvider({
      search: async () => {
        searches += 1
        return [boundCandidate()]
      },
    })
    const queue = makeQueue(h, provider, clock, {
      writeFile: () => {
        throw new Error('ENOSPC: no space left on device')
      },
    })

    const outcome = await queue.runOnce()
    assert.equal(outcome?.state, 'failed', 'disk failure stops queue')
    const row = job(h.db, diskJob)
    assert.equal(row.state, 'failed')
    assert.match(String(row.error), /磁盘|空间/, 'error 含磁盘 / 空间字样')
    assert.notEqual(row.state, 'no_match', '不把磁盘失败记成 no_match')
    assert.equal(queue.isPaused(), true, '磁盘失败停队列')

    assert.equal(await queue.runOnce(), null)
    assert.equal(job(h.db, nextJob).state, 'queued', '同批后续任务不进入 running')
    assert.equal(searches, 1, '不无限重试')
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-20 retry boundary and resume', async () => {
  const h = await startHarness()
  let clock = 1_700_000_000_000
  try {
    seedIp(h.libraryDb, 'ip-2', '流浪地球', 2019)
    seedVideo(h.libraryDb, 'v-2', 'ip-2', 'media/movies/ip-2/流浪地球.2019.mkv')
    const twoAttempts = seedJob(h.db, 'ip-2', 2, 1)

    let calls = 0
    const failing = stubProvider({
      search: async () => {
        calls += 1
        throw new Error('socket hang up')
      },
    })
    const queue = makeQueue(h, failing, () => clock)
    await queue.runOnce()
    assert.equal(calls, 1, 'retry boundary and resume：attempts = 2 仍会再试')
    assert.equal(job(h.db, twoAttempts).state, 'failed')
    assert.equal(job(h.db, twoAttempts).attempts, 3)

    // attempts = 3 后调度器跳过
    seedIp(h.libraryDb, 'ip-3', '沙丘', 2021)
    seedVideo(h.libraryDb, 'v-3', 'ip-3', 'media/movies/ip-3/沙丘.2021.mkv')
    const exhausted = seedJob(h.db, 'ip-3', 3, 2)
    assert.equal(await queue.runOnce(), null, 'attempts = 3 后调度器跳过')
    assert.equal(job(h.db, exhausted).state, 'queued')
    assert.equal(calls, 1)

    // 成功一次后 attempts 归零
    seedIp(h.libraryDb, 'ip-4', '流浪地球', 2019)
    seedVideo(h.libraryDb, 'v-4', 'ip-4', 'media/movies/ip-4/The.Wandering.Earth.2019.1080p.BluRay.mkv')
    const successJob = seedJob(h.db, 'ip-4', 2, 3)
    const boundProvider = stubProvider({ search: async () => [boundCandidate()] })
    const okQueue = makeQueue(h, boundProvider, () => clock)
    const done = await okQueue.runOnce()
    assert.equal(done?.state, 'done', '绑定成功')
    assert.equal(job(h.db, successJob).attempts, 0, '成功一次后 attempts 归零')

    // auth 暂停 → 换好 token 手动恢复，按原顺位继续
    // ip-5 换个片名：避开 ip-4 的搜索缓存，保证真的发一次网络请求
    seedIp(h.libraryDb, 'ip-5', '沙丘', 2021)
    seedVideo(h.libraryDb, 'v-5', 'ip-5', 'media/movies/ip-5/沙丘.2021.mkv')
    seedIp(h.libraryDb, 'ip-6', '流浪地球', 2019)
    seedVideo(h.libraryDb, 'v-6', 'ip-6', 'media/movies/ip-6/The.Wandering.Earth.2019.1080p.BluRay.mkv')
    seedJob(h.db, 'ip-5', 0, 10)
    const resumeJob = seedJob(h.db, 'ip-6', 0, 11)

    let authFirst = true
    const flaky = stubProvider({
      search: async () => {
        if (authFirst) {
          authFirst = false
          throw new ProviderError('auth', 'assrt search 凭证无效（401）', { status: 401 })
        }
        return [boundCandidate()]
      },
    })
    // 配额窗口先翻篇，保证 auth 分支拿到的是 401 而不是本地配额拒
    clock += 120_000
    const authQueue = makeQueue(h, flaky, () => clock)
    const authOutcome = await authQueue.runOnce()
    assert.equal(authQueue.isPaused(), true, `auth 后队列应暂停：${JSON.stringify(authOutcome)}`)
    // 一条绑定流程要 3 枚（search / detail / download），等配额窗口翻篇再恢复
    clock += 120_000
    authQueue.resume()
    assert.equal(authQueue.isPaused(), false)
    const resumed = await authQueue.runOnce()
    assert.equal(resumed?.state, 'done', `恢复后按原顺位继续：${JSON.stringify(resumed)}`)
    assert.equal(job(h.db, resumeJob).state, 'done')
  } finally {
    await h.close()
  }
})
