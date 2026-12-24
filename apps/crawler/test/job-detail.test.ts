import test from 'node:test'
import assert from 'node:assert/strict'
import type { RenderOutcome } from '../src/engine/browser.ts'
import { client, jobById, startHarness, waitFor, type Harness, type Reply } from './support.ts'

const v2Yaml = `id: douban-subject
name: 豆瓣详情
engine: { type: "browser", wait: { selector: "#info", timeoutMs: 20000 } }
entry:
  detail: { url: "{{url}}" }
fields:
  title: { from: "css", selector: "h1 span" }
  directors: { from: "css", selector: "d", list: true, unique: true }
  cast: { from: "css", selector: "a.actor", list: true }
  characters: { from: "css", selector: "a.actor", list: true }
normalize:
  target: auto
rate: { concurrency: 2, delayMs: 800 }
`

const movieRaw = {
  title: ['肖申克的救赎'],
  year: ['1994'],
  directors: ['弗兰克·德拉邦特'],
  cast: ['蒂姆·罗宾斯', '摩根·弗里曼', '鲍勃·冈顿', '威廉·赛德勒', '克兰西·布朗'],
  characters: ['安迪·杜佛兰', '瑞德', '老布', '典狱长', '海伍德'],
}

/**
 * 连续失败计数的键是 `sourceId:entryUrl`、活在模块作用域里跨用例共享，
 * 所以每条失败用例各自用一个入口 URL，避免上一条用例的计数污染下一条。
 */
const URL_MOVIE = 'https://movie.example.test/subject/1292052/'
const URL_TIMEOUT = 'https://movie.example.test/subject/1292720/'
const URL_SERIES = 'https://movie.example.test/subject/26811535/'
const URL_EMPTY_TITLE = 'https://movie.example.test/subject/1291546/'
const URL_FIVE = 'https://movie.example.test/subject/1292063/'
const URL_MIXED = 'https://movie.example.test/subject/1295644/'
const URL_BLOCKED = 'https://movie.example.test/subject/1292001/'
const URL_CANCEL = 'https://movie.example.test/subject/1291843/'
const URL_CANCEL_SUCCESS = 'https://movie.example.test/subject/1291844/'
const URL_RESULTS_VM = 'https://movie.example.test/subject/1291931/'
const URL_FAILED_ROW = 'https://movie.example.test/subject/1291932/'

type Call = (method: string, path: string, body?: unknown) => Promise<Reply>

const TERMINAL = ['done', 'paused', 'failed', 'canceled']

async function settled(h: Harness, jobId: string): Promise<void> {
  assert.equal(
    await waitFor(() => TERMINAL.includes(String(jobById(h.db, jobId)?.state))),
    true,
    '任务到终态后才断言（避免关库竞态）',
  )
}

async function newSource(post: Call): Promise<void> {
  const created = await post('POST', '/sources', { yaml: v2Yaml, name: '豆瓣详情' })
  assert.equal(created.status, 200, 'v2 详情配方可落库')
}

async function dryRun(post: Call, url: string): Promise<string> {
  const dry = await post('POST', '/sources/validate', { sourceId: 'douban-subject', url })
  assert.equal(dry.status, 200, '干跑 200')
  return String(dry.body.draftId)
}

async function createJob(h: Harness, post: Call, url: string): Promise<string> {
  const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url, draftId: await dryRun(post, url) })
  assert.equal(job.status, 200, '建任务 200')
  const jobId = job.body.id as string
  await settled(h, jobId)
  return jobId
}

function payloadOf(h: Harness, jobId: string): Record<string, unknown> {
  const row = h.db.prepare('SELECT payload_json FROM crawl_result WHERE job_id = ?').get(jobId) as
    | { payload_json: string }
    | undefined
  assert.ok(row !== undefined, '结果已落库')
  return JSON.parse((row as { payload_json: string }).payload_json) as Record<string, unknown>
}

function resultCount(h: Harness, jobId: string): number {
  return (h.db.prepare('SELECT count(*) AS n FROM crawl_result WHERE job_id = ?').get(jobId) as { n: number }).n
}

test('P5.1 TC-B3-01 detail job total items one', async () => {
  const h = await startHarness({
    render: async () => ({ ok: true, raw: movieRaw, finalUrl: URL_MOVIE, durationMs: 900 }),
  })
  try {
    const post = client(h)
    await newSource(post)
    const jobId = await createJob(h, post, URL_MOVIE)

    const row = jobById(h.db, jobId) as { total_items: number; done_items: number; state: string }
    assert.equal(row.total_items, 1, 'detail job total items one')
    assert.equal(row.done_items, 1, '详情任务 1 个 URL 就是 1 条完成')
    assert.equal(row.state, 'done')
    assert.equal(resultCount(h, jobId), 1, '详情任务只产出 1 条结果')

    const payload = payloadOf(h, jobId)
    assert.equal(typeof payload, 'object', 'payload 是对象不是字符串套壳')
    assert.equal((payload.directors as unknown[]).length, 1, 'payload is full normalized')
    assert.equal((payload.directors as { name: string }[])[0].name, '弗兰克·德拉邦特')
    assert.equal((payload.cast as unknown[]).length, 5)
    assert.equal((payload.characters as Record<string, string>)['蒂姆·罗宾斯'], '安迪·杜佛兰')
    assert.equal(payload.title, '肖申克的救赎', '旧 title 键仍在')
    assert.equal(payload.year, 1994, '旧 year 键仍在')
    assert.equal(payload.target, 'Movie')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B3-05 timeout result stays pending', async () => {
  let renders = 0
  const h = await startHarness({
    render: async () => {
      renders += 1
      return { ok: false as const, code: 'E_RENDER_TIMEOUT', message: '等待 #info 超时' }
    },
  })
  try {
    const post = client(h)
    await newSource(post)
    const draftId = await dryRun(post, URL_TIMEOUT)
    const base = renders
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: URL_TIMEOUT, draftId })
    const jobId = job.body.id as string
    await settled(h, jobId)

    const result = h.db.prepare('SELECT match_status, payload_json FROM crawl_result WHERE job_id = ?').get(jobId) as
      | { match_status: string; payload_json: string }
      | undefined
    assert.ok(result !== undefined, '超时也留一条结果')
    assert.equal((result as { match_status: string }).match_status, 'pending', 'timeout result stays pending')
    assert.equal((result as { payload_json: string }).payload_json.includes('E_RENDER_TIMEOUT'), true, '原因写进 payload')
    const payload = payloadOf(h, jobId)
    assert.equal(payload.failed, true, '失败行带 failed 标记供 /results 过滤')
    const jobRow = jobById(h.db, jobId) as { state: string; error: string | null; done_items: number }
    assert.notEqual(jobRow.state, 'failed', '不写 failed')
    assert.equal(jobRow.state, 'done', '未达阈值任务收尾 done')
    assert.equal(jobRow.done_items, 1, '失败占位行也算 1 条完成（1/1，不是 0/1）')
    assert.match(String(jobRow.error), /E_RENDER_TIMEOUT/, '任务行也留可读原因')
    assert.equal(renders - base, 1, 'no retry on render failure')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B3-05 empty required field stays pending with reason', async () => {
  const h = await startHarness({
    render: async () => ({
      ok: true as const,
      raw: { title: [], directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯'] },
      finalUrl: URL_EMPTY_TITLE,
      durationMs: 500,
    }),
  })
  try {
    const post = client(h)
    await newSource(post)
    const jobId = await createJob(h, post, URL_EMPTY_TITLE)

    const jobRow = jobById(h.db, jobId) as { state: string; error: string | null; done_items: number }
    assert.notEqual(jobRow.state, 'failed', '渲染成功但字段空不写 failed')
    assert.equal(jobRow.done_items, 1, '失败占位行也算 1 条完成（1/1）')
    assert.equal(resultCount(h, jobId), 1, '仍产出 1 条结果')
    const result = h.db.prepare('SELECT match_status FROM crawl_result WHERE job_id = ?').get(jobId) as {
      match_status: string
    }
    assert.equal(result.match_status, 'pending', 'empty required field stays pending')
    const payload = payloadOf(h, jobId)
    assert.equal(payload.title, '')
    assert.equal(payload.failed, true, '失败行带 failed 标记供 /results 过滤')
    assert.equal(payload.error, 'E_FIELD_EMPTY')
    assert.match(String(payload.message), /必填字段为空：title/, 'empty required field keeps readable reason')
    assert.match(String(jobRow.error), /必填字段为空/, '任务行也留可读原因')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B3-06 series payload keeps episodes', async () => {
  const seriesRaw = {
    title: ['九门'],
    year: ['2026'],
    episodes: ['30'],
    directors: ['柏杉', '司元甲'],
    cast: ['甲', '乙', '丙', '丁', '戊'],
    characters: ['1', '2', '3', '4', '5'],
  }
  const h = await startHarness({
    render: async () => ({ ok: true, raw: seriesRaw, finalUrl: URL_SERIES, durationMs: 800 }),
  })
  try {
    const post = client(h)
    await newSource(post)
    const jobId = await createJob(h, post, URL_SERIES)

    const payload = payloadOf(h, jobId)
    assert.equal(payload.episodes, 30, 'series payload keeps episodes')
    assert.equal((payload.directors as unknown[]).length, 2)
    assert.equal((payload.cast as unknown[]).length, 5)
    assert.equal(payload.title, '九门')
    assert.equal(payload.year, 2026)
    assert.equal(payload.target, 'TVSeries', 'target 只落仓内大写枚举')

    const row = jobById(h.db, jobId) as { total_items: number }
    assert.equal(row.total_items, 1, '剧集也按详情跑：total_items 仍 1')
    assert.equal(resultCount(h, jobId), 1, '剧集也只得 1 条结果')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-07 five timeouts turn paused', async () => {
  let mode: 'ok' | 'timeout' = 'ok'
  const h = await startHarness({
    render: async () =>
      mode === 'timeout'
        ? { ok: false as const, code: 'E_RENDER_TIMEOUT', message: '等待 #info 超时' }
        : { ok: true as const, raw: movieRaw, finalUrl: URL_FIVE, durationMs: 10 },
  })
  try {
    const post = client(h)
    await newSource(post)
    const jobs: string[] = []
    for (let i = 0; i < 5; i += 1) {
      mode = 'ok'
      const draftId = await dryRun(post, URL_FIVE)
      mode = 'timeout'
      const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: URL_FIVE, draftId })
      const jobId = job.body.id as string
      jobs.push(jobId)
      await settled(h, jobId)
    }

    const fourth = jobById(h.db, jobs[3]) as { state: string }
    assert.notEqual(fourth.state, 'paused', '第 4 次仍不暂停（阈值是常量 5）')
    const fifth = jobById(h.db, jobs[4]) as { state: string; error: string | null; done_items: number }
    assert.equal(fifth.state, 'paused', 'five timeouts turn paused')
    assert.equal(fifth.done_items, 1, '转 paused 的那条也把 done_items 置 1')
    assert.match(String(fifth.error), /连续失败 5 次/, '暂停原因含次数')
    assert.match(String(fifth.error), /E_RENDER_TIMEOUT/, '暂停原因含失败码')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-07 five failures and timeouts share one counter', async () => {
  // 3 次超时 + 2 次渲染失败 = 5 次：两个码必须并入同一个计数器（S-15）
  const codes = ['E_RENDER_TIMEOUT', 'E_RENDER_TIMEOUT', 'E_RENDER_TIMEOUT', 'E_RENDER_FAILED', 'E_RENDER_FAILED']
  let failCode: string | null = null
  const h = await startHarness({
    render: async () =>
      failCode === null
        ? { ok: true as const, raw: movieRaw, finalUrl: URL_MIXED, durationMs: 10 }
        : { ok: false as const, code: failCode, message: `${failCode} 样本` },
  })
  try {
    const post = client(h)
    await newSource(post)
    const jobs: string[] = []
    for (let i = 0; i < 5; i += 1) {
      failCode = null
      const draftId = await dryRun(post, URL_MIXED)
      failCode = codes[i]
      const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: URL_MIXED, draftId })
      const jobId = job.body.id as string
      jobs.push(jobId)
      await settled(h, jobId)
    }

    const fourth = jobById(h.db, jobs[3]) as { state: string }
    assert.notEqual(fourth.state, 'paused', '3 次超时 + 1 次失败仍不暂停')
    const fifth = jobById(h.db, jobs[4]) as { state: string; error: string | null }
    assert.equal(fifth.state, 'paused', 'timeout 与 failed 共用一个计数器')
    assert.match(String(fifth.error), /连续失败 5 次/)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-07 blocked stops without counting', async () => {
  let mode: 'ok' | 'blocked' | 'timeout' = 'ok'
  let renders = 0
  const h = await startHarness({
    render: async () => {
      renders += 1
      if (mode === 'blocked') return { ok: false as const, code: 'E_RENDER_BLOCKED', message: '站点要求人工验证' }
      if (mode === 'timeout') return { ok: false as const, code: 'E_RENDER_TIMEOUT', message: '等待 #info 超时' }
      return { ok: true as const, raw: movieRaw, finalUrl: URL_BLOCKED, durationMs: 10 }
    },
  })
  try {
    const post = client(h)
    await newSource(post)

    const draftId = await dryRun(post, URL_BLOCKED)
    const base = renders
    mode = 'blocked'
    const blocked = await post('POST', '/jobs', { sourceId: 'douban-subject', url: URL_BLOCKED, draftId })
    const blockedId = blocked.body.id as string
    await settled(h, blockedId)

    const blockedRow = jobById(h.db, blockedId) as { state: string; error: string | null; done_items: number }
    assert.equal(blockedRow.state, 'paused', 'blocked 立即停任务')
    assert.equal(blockedRow.done_items, 1, '挑战页那条也算 1 条完成（1/1）')
    assert.match(String(blockedRow.error), /站点要求人工验证/, '任务行给可读文案')
    assert.equal(renders - base, 1, 'no retry on blocked')
    const blockedResult = h.db.prepare('SELECT match_status, payload_json FROM crawl_result WHERE job_id = ?').get(blockedId) as {
      match_status: string
      payload_json: string
    }
    assert.equal(blockedResult.match_status, 'pending', '挑战页那条结果留 pending')
    assert.equal(blockedResult.payload_json.includes('E_RENDER_BLOCKED'), true, '挑战页那条结果带原因')
    assert.equal((JSON.parse(blockedResult.payload_json) as { failed?: boolean }).failed, true, '挑战页那条带 failed 标记')

    const jobs: string[] = []
    for (let i = 0; i < 4; i += 1) {
      mode = 'ok'
      const nextDraft = await dryRun(post, URL_BLOCKED)
      mode = 'timeout'
      const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: URL_BLOCKED, draftId: nextDraft })
      const jobId = job.body.id as string
      jobs.push(jobId)
      await settled(h, jobId)
    }
    const fourth = jobById(h.db, jobs[3]) as { state: string }
    assert.equal(fourth.state, 'done', 'blocked 没进计数：随后 4 次超时仍不暂停')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-05 canceled job is not flipped to paused by a render failure', async () => {
  // 渲染 20s 窗口内用户取消：失败收尾的 UPDATE 必须带 `AND state = 'running'` 守卫，
  // 守卫挡下时也不许补结果行（否则已取消任务会多一条 1/1 的结果）
  let hold = false
  let release: (outcome: RenderOutcome) => void = () => {}
  let started: () => void = () => {}
  const renderStarted = new Promise<void>((resolve) => {
    started = resolve
  })
  const h = await startHarness({
    render: async () => {
      if (!hold) return { ok: true, raw: movieRaw, finalUrl: URL_CANCEL, durationMs: 10 }
      started()
      return new Promise<RenderOutcome>((resolve) => {
        release = resolve
      })
    },
  })
  try {
    const post = client(h)
    await newSource(post)
    const draftId = await dryRun(post, URL_CANCEL)
    hold = true
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: URL_CANCEL, draftId })
    const jobId = job.body.id as string
    await renderStarted

    const canceled = await post('POST', `/jobs/${jobId}/cancel`)
    assert.equal(canceled.status, 200, '运行中可取消')
    release({ ok: false, code: 'E_RENDER_BLOCKED', message: '站点要求人工验证' })
    await new Promise((resolve) => setTimeout(resolve, 50))

    const row = jobById(h.db, jobId) as { state: string; done_items: number }
    assert.equal(row.state, 'canceled', 'canceled 不被失败收尾翻成 paused')
    assert.equal(resultCount(h, jobId), 0, '被守卫挡下时不补结果行')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-05 canceled job keeps no result on success', async () => {
  // 渲染在途时用户取消、渲染恰好成功：成功面也必须先查状态，非 running 就不写结果、不改计数
  let hold = false
  let release: (outcome: RenderOutcome) => void = () => {}
  let started: () => void = () => {}
  const renderStarted = new Promise<void>((resolve) => {
    started = resolve
  })
  const h = await startHarness({
    render: async () => {
      if (!hold) return { ok: true, raw: movieRaw, finalUrl: URL_CANCEL_SUCCESS, durationMs: 10 }
      started()
      return new Promise<RenderOutcome>((resolve) => {
        release = resolve
      })
    },
  })
  try {
    const post = client(h)
    await newSource(post)
    const draftId = await dryRun(post, URL_CANCEL_SUCCESS)
    hold = true
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: URL_CANCEL_SUCCESS, draftId })
    const jobId = job.body.id as string
    await renderStarted

    const canceled = await post('POST', `/jobs/${jobId}/cancel`)
    assert.equal(canceled.status, 200, '运行中可取消')
    release({ ok: true, raw: movieRaw, finalUrl: URL_CANCEL_SUCCESS, durationMs: 10 })
    await new Promise((resolve) => setTimeout(resolve, 50))

    const row = jobById(h.db, jobId) as { state: string; done_items: number }
    assert.equal(row.state, 'canceled', 'canceled job keeps no result on success')
    assert.equal(resultCount(h, jobId), 0, '成功面被守卫挡下时不补结果行')
    assert.equal(row.done_items, 0, '成功面被守卫挡下时不加 done_items')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-05 dry run surfaces render code', async () => {
  const h = await startHarness({ render: async () => ({ ok: false, code: 'E_RENDER_BLOCKED', message: '站点要求人工验证' }) })
  try {
    const before = (h.db.prepare('SELECT count(*) AS n FROM crawl_result').get() as { n: number }).n
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: URL_MOVIE })
    assert.equal(res.status, 200)
    assert.equal(JSON.stringify(res.body).includes('E_RENDER_BLOCKED'), true, 'dry run surfaces render code')
    assert.equal(JSON.stringify(res.body).includes('E_UNSUPPORTED'), false)
    assert.equal((h.db.prepare('SELECT count(*) AS n FROM crawl_result').get() as { n: number }).n, before, 'dry run writes nothing on failure')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B3-02 results vm has directors and cast', async () => {
  const h = await startHarness({
    render: async () => ({ ok: true, raw: movieRaw, finalUrl: URL_RESULTS_VM, durationMs: 900 }),
  })
  try {
    const post = client(h)
    await newSource(post)
    await createJob(h, post, URL_RESULTS_VM)

    const res = await post('GET', '/results')
    const item = (res.body.items as Record<string, unknown>[])[0]
    assert.equal(Array.isArray(item.directors) && (item.directors as unknown[]).length, 1, 'results vm has directors and cast')
    assert.equal((item.cast as unknown[]).length, 5)
    assert.deepEqual(item.willOverwrite, ['title', 'year'])
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B3-05 failed result vm carries error and empty arrays', async () => {
  const h = await startHarness({
    render: async () => ({ ok: false as const, code: 'E_RENDER_TIMEOUT', message: '等待 #info 超时' }),
  })
  try {
    const post = client(h)
    await newSource(post)
    const draftId = await dryRun(post, URL_FAILED_ROW)
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: URL_FAILED_ROW, draftId })
    const jobId = job.body.id as string
    await settled(h, jobId)

    const res = await post('GET', `/results?jobId=${jobId}`)
    const item = (res.body.items as Record<string, unknown>[])[0]
    assert.equal(item.failed, true, 'failed row is visible in default filter')
    assert.equal(item.error, 'E_RENDER_TIMEOUT')
    assert.equal(item.matchStatus, 'pending')
    assert.deepEqual(item.directors, [], '失败行没有导演数组也回空数组')
    assert.deepEqual(item.cast, [])
  } finally {
    await h.close()
  }
})
