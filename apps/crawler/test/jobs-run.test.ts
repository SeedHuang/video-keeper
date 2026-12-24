import test from 'node:test'
import assert from 'node:assert/strict'
import { client, countRows, jobById, ok, pageHtml, manyItems, startHarness, validRecipeYaml, waitFor, type Harness, type Reply } from './support.ts'

type Call = (method: string, path: string, body?: unknown) => Promise<Reply>

const ENTRY = 'https://example.com/list?page=1'

function pageOf(url: string): number {
  return Number(/page=(\d+)/.exec(url)?.[1] ?? '1')
}

async function createJob(h: Harness, call: Call, max: number): Promise<{ id: string; baseline: number }> {
  const created = await call('POST', '/sources', { yaml: validRecipeYaml({ max }) })
  assert.equal(created.status, 200)
  const draft = await call('POST', '/sources/validate', { sourceId: 'probe-site', url: ENTRY })
  const baseline = h.requests.length // 干跑吃掉的那一次
  const job = await call('POST', '/jobs', { sourceId: 'probe-site', url: ENTRY, draftId: draft.body.draftId })
  assert.equal(job.status, 200)
  return { id: job.body.id as string, baseline }
}

test('P5 TC-B1-12 第 5 页暂停后 resume，总请求数 = 10（resume continues from checkpoint）', async () => {
  let hRef: Harness | undefined
  const h = await startHarness({
    handler: async (url) => {
      if (pageOf(url) === 5 && hRef) {
        hRef.db.prepare("UPDATE crawl_job SET state = 'paused' WHERE id = (SELECT id FROM crawl_job ORDER BY created_at DESC LIMIT 1)").run()
      }
      return ok(pageHtml(manyItems(2)))
    },
  })
  hRef = h
  const call = client(h)
  try {
    const { id, baseline } = await createJob(h, call, 10)
    assert.equal(await waitFor(() => jobById(h.db, id)?.state === 'paused'), true, '跑到第 5 页后暂停')
    assert.equal(h.requests.length - baseline, 5)
    const paused = jobById(h.db, id)
    assert.equal(paused?.done_items, 5, 'done_items 停在 5')
    assert.ok(typeof paused?.checkpoint_json === 'string' && (paused.checkpoint_json as string).includes('nextPage'), 'checkpoint 有下一页游标')

    const resumed = await call('POST', `/jobs/${id}/resume`)
    assert.equal(resumed.status, 200)
    assert.equal(await waitFor(() => jobById(h.db, id)?.state === 'done'), true)

    assert.equal(h.requests.length - baseline, 10, 'resume continues from checkpoint：总请求 10')
    const page5 = h.requests.slice(baseline).filter((u) => pageOf(u) === 5).length
    assert.equal(page5, 1, '第 5 页只请求 1 次')
    const done = jobById(h.db, id)
    assert.equal(done?.total_items, 10)
    assert.equal(done?.done_items, 10)
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-13 连续 5 条失败自动 paused（pauses after 5 consecutive failures）', async () => {
  const failing = await startHarness({
    handler: async () => {
      throw new Error('网络断开')
    },
  })
  const failingCall = client(failing)
  try {
    const { id, baseline } = await createJob(failing, failingCall, 10)
    assert.equal(await waitFor(() => jobById(failing.db, id)?.state === 'paused'), true)
    const job = jobById(failing.db, id)
    assert.match(String(job?.error), /连续失败 5 次/, '暂停原因含「连续失败 5 次」')
    assert.equal(failing.requests.length - baseline, 5, '第 5 条失败后停下')
    assert.notEqual(job?.state, 'failed', 'paused 不是 failed')
  } finally {
    await failing.close()
  }

  const mixed = await startHarness({
    handler: async (url) => {
      if (pageOf(url) <= 4) throw new Error('网络断开')
      return ok(pageHtml(manyItems(1)))
    },
  })
  const mixedCall = client(mixed)
  try {
    const { id } = await createJob(mixed, mixedCall, 10)
    assert.equal(await waitFor(() => jobById(mixed.db, id)?.state === 'done'), true, '4 次连续失败仍 running')
    assert.equal(jobById(mixed.db, id)?.state, 'done')
  } finally {
    await mixed.close()
  }
})

test('P5 TC-B1-14 并发峰值 ≤ 2、同域串行、delayMs 生效（concurrency never exceeds 2）', async () => {
  let active = 0
  let peak = 0
  const h = await startHarness({
    handler: async () => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 1))
      active -= 1
      return ok(pageHtml(manyItems(1)))
    },
  })
  const call = client(h)
  try {
    const { id } = await createJob(h, call, 5)
    await waitFor(() => jobById(h.db, id)?.state === 'done')
    assert.ok(peak <= 2, 'concurrency never exceeds 2')
    assert.equal(peak, 1, '同一域名同时进行中的请求恒为 1')
  } finally {
    await h.close()
  }

  let clock = 0
  const stamps: number[] = []
  const timed = await startHarness({
    now: () => clock,
    sleep: async (ms) => {
      clock += ms
    },
    handler: async () => {
      stamps.push(clock)
      return ok(pageHtml(manyItems(1)))
    },
  })
  const timedCall = client(timed)
  try {
    const { id, baseline } = await createJob(timed, timedCall, 4)
    await waitFor(() => jobById(timed.db, id)?.state === 'done')
    const pageStamps = stamps.slice(baseline)
    for (let i = 1; i < pageStamps.length; i += 1) {
      assert.ok(pageStamps[i] - pageStamps[i - 1] >= 300, '相邻请求间隔 ≥ delayMs')
    }
  } finally {
    await timed.close()
  }
})

test('P5 TC-B1-15 单条失败不终止 + 末页断点续跑（single failure does not abort）', async () => {
  const sparse = await startHarness({
    handler: async (url) => {
      if (pageOf(url) === 3) throw new Error('单条失败')
      return ok(pageHtml(manyItems(1)))
    },
  })
  const sparseCall = client(sparse)
  try {
    const { id, baseline } = await createJob(sparse, sparseCall, 10)
    assert.equal(await waitFor(() => jobById(sparse.db, id)?.state === 'done'), true, 'single failure does not abort')
    assert.equal(sparse.requests.length - baseline, 10, '其余页照常抓')
    assert.equal(jobById(sparse.db, id)?.done_items, 9, '失败那条不算完成')
  } finally {
    await sparse.close()
  }

  let hRef: Harness | undefined
  const last = await startHarness({
    handler: async (url) => {
      if (pageOf(url) === 10 && hRef) {
        hRef.db.prepare("UPDATE crawl_job SET state = 'paused' WHERE id = (SELECT id FROM crawl_job ORDER BY created_at DESC LIMIT 1)").run()
      }
      return ok(pageHtml(manyItems(1)))
    },
  })
  hRef = last
  const lastCall = client(last)
  try {
    const { id, baseline } = await createJob(last, lastCall, 10)
    assert.equal(await waitFor(() => jobById(last.db, id)?.state === 'paused'), true)
    assert.equal(last.requests.length - baseline, 10)
    await lastCall('POST', `/jobs/${id}/resume`)
    assert.equal(await waitFor(() => jobById(last.db, id)?.state === 'done'), true)

    assert.equal(last.requests.length - baseline, 10, '末页恢复只补末页')
    assert.equal(last.requests.slice(baseline).filter((u) => pageOf(u) === 10).length, 1)
    const job = jobById(last.db, id)
    assert.equal(job?.state, 'done')
    assert.equal(typeof job?.finished_at, 'number')
    assert.equal(countRows(last.db, 'crawl_result') > 0, true, '结果按条落库')
  } finally {
    await last.close()
  }
})
