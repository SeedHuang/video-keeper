import test from 'node:test'
import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { ProviderError, type SubtitleProvider } from '../src/subtitle/provider.ts'
import { AssrtProvider } from '../src/subtitle/providers/assrt.ts'
import {
  QUOTA_REMAINING_KEY,
  QUOTA_RESET_AT_KEY,
  Quota,
  QuotaExceededError,
} from '../src/subtitle/quota.ts'
import { startHarness } from './support.ts'

const TOKEN = 'assrt-token-9f3c2b'

function metaNumber(db: DatabaseSync, key: string): number {
  const row = db.prepare('SELECT value FROM crawl_meta WHERE key = ?').get(key) as { value: string } | undefined
  assert.ok(row !== undefined, `crawl_meta 缺少 ${key}`)
  return Number(row.value)
}

function setMeta(db: DatabaseSync, key: string, value: number): void {
  db.prepare(
    `INSERT INTO crawl_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, String(value))
}

function seedQueuedJob(db: DatabaseSync, id: string): void {
  db.prepare(
    `INSERT INTO subtitle_job (id, ip_id, provider, query, state, attempts, error, created_at)
     VALUES (?, 'ip-1', 'assrt', '流浪地球 2019', 'queued', 0, NULL, 1)`,
  ).run(id)
}

function subJob(db: DatabaseSync, id: string): Record<string, unknown> {
  return db.prepare('SELECT * FROM subtitle_job WHERE id = ?').get(id) as unknown as Record<string, unknown>
}

test('P5 TC-B3-07 five requests succeed, quota counts to crawl_meta', async () => {
  const h = await startHarness()
  try {
    const now = 1_700_000_000_000
    const quota = new Quota({ db: h.db, now: () => now })

    let fetchCalls = 0
    let inFlight = 0
    let peak = 0
    const kinds: string[] = []
    const runOne = (kind: string) => () =>
      quota.run(async () => {
        fetchCalls += 1
        inFlight += 1
        peak = Math.max(peak, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 2))
        inFlight -= 1
        kinds.push(kind)
      })

    // 三次 search + 一次 detail + 一次 download：共用一个桶，不是每类各 5 次
    await Promise.all([
      runOne('search')(),
      runOne('search')(),
      runOne('search')(),
      runOne('detail')(),
      runOne('download')(),
    ])

    assert.equal(fetchCalls, 5, '5 次都放行')
    assert.equal(peak, 1, '并发峰值 1')
    assert.deepEqual(kinds.slice().sort(), ['detail', 'download', 'search', 'search', 'search'])

    assert.equal(metaNumber(h.db, QUOTA_REMAINING_KEY), 0, 'quota counts to crawl_meta：remaining 递减到 0')
    const resetAt = metaNumber(h.db, QUOTA_RESET_AT_KEY)
    assert.ok(resetAt > now, 'assrt.quota.resetAt 是未来时间戳')
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-08 sixth request rejected locally with 429', async () => {
  const h = await startHarness()
  try {
    const now = 1_700_000_000_000
    const quota = new Quota({ db: h.db, now: () => now })
    seedQueuedJob(h.db, 'sj-1')

    let fetchCalls = 0
    const take = () =>
      quota.run(async () => {
        fetchCalls += 1
      })
    for (let i = 0; i < 5; i += 1) await take()
    assert.equal(fetchCalls, 5)

    await assert.rejects(
      () => take(),
      (err: unknown) =>
        err instanceof QuotaExceededError &&
        err.code === 'E_QUOTA_EXCEEDED' &&
        err.status === 429 &&
        !/30900/.test(err.message),
      'sixth request rejected：429 E_QUOTA_EXCEEDED，文案不暴露上游码',
    )
    assert.equal(fetchCalls, 5, '第六次没有真的发出去')

    const row = subJob(h.db, 'sj-1')
    assert.equal(row.state, 'queued', '配额拒不是 failed：任务回 queued')
    assert.equal(row.attempts, 0, 'attempts 不变')
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-10 window reset restores five, 30900 keeps attempts', async () => {
  const h = await startHarness()
  try {
    let now = 1_700_000_000_000
    const quota = new Quota({ db: h.db, now: () => now })
    const take = () =>
      quota.run(async () => {
        return 'ok'
      })
    for (let i = 0; i < 5; i += 1) await take()
    assert.equal(quota.snapshot().remaining, 0)

    const resetAt = metaNumber(h.db, QUOTA_RESET_AT_KEY)
    // 恰好等于 resetAt 时按新窗口处理（不出现「永远是 0」）
    now = resetAt
    assert.equal(quota.snapshot().remaining, 5, 'window reset restores five')
    await take()
    assert.equal(quota.snapshot().remaining, 4, 'resetAt 到点后第 6 次又能请求')

    // 重启读回旧账本，不重新开窗
    const before = quota.snapshot()
    const restarted = new Quota({ db: h.db, now: () => now })
    assert.equal(restarted.snapshot().remaining, before.remaining, '重启后续算，remaining 相同')
    assert.equal(restarted.snapshot().resetAt, before.resetAt, '重启不重新开窗')

    // 上游 30900：回 queued、attempts 不变、不是 failed
    seedQueuedJob(h.db, 'sj-30900')
    setMeta(h.db, QUOTA_REMAINING_KEY, 5)
    setMeta(h.db, QUOTA_RESET_AT_KEY, now + 60000)
    const fakeFetch = async () => ({
      status: 200,
      text: async () => JSON.stringify({ status: 30900, errmsg: 'exceeding request limits' }),
    })
    const provider: SubtitleProvider = new AssrtProvider({ token: TOKEN, fetch: fakeFetch })
    await assert.rejects(
      () => restarted.run(() => provider.search({ title: '流浪地球', year: 2019 })),
      (err: unknown) =>
        err instanceof ProviderError && err.kind === 'quota' && err.upstreamCode === '30900',
      '30900 → quota 分类',
    )
    const row = subJob(h.db, 'sj-30900')
    assert.equal(row.state, 'queued', '30900 keeps attempts：state 回 queued，不是 failed')
    assert.equal(row.attempts, 0, '30900 keeps attempts：attempts 前后相同')
  } finally {
    await h.close()
  }
})
