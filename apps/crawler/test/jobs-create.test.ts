import test from 'node:test'
import assert from 'node:assert/strict'
import { client, countRows, jobById, ok, pageHtml, startHarness, manyItems, validRecipeYaml, waitFor, type Reply } from './support.ts'

type Call = (method: string, path: string, body?: unknown) => Promise<Reply>

const URL_A = 'https://example.com/list?page=1'
const URL_B = 'https://example.com/list?page=2'

async function newDraft(call: Call, url = URL_A): Promise<string> {
  const res = await call('POST', '/sources/validate', { sourceId: 'probe-site', url })
  assert.equal(res.status, 200)
  return res.body.draftId as string
}

test('P5 TC-B1-08 同 sourceId + url 两次创建只 1 行、id 相同（idempotent create returns same id）', async () => {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let calls = 0
  const h = await startHarness({
    handler: async () => {
      calls += 1
      // 第一次来自干跑，立即返回；第二次来自任务执行，卡住到断言完成
      if (calls > 1) await gate
      return ok(pageHtml(manyItems(2)))
    },
  })
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml({ max: 1 }) })
    const draftId = await newDraft(call)

    const first = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_A, draftId })
    assert.equal(first.status, 200)
    assert.equal(first.body.state, 'running')
    await waitFor(() => h.requests.length > 0)
    const second = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_A, draftId })
    assert.equal(second.body.id, first.body.id, 'idempotent create returns same id')
    assert.equal(second.body.state, 'running', 'running 期也幂等')
    assert.equal(countRows(h.db, 'crawl_job'), 1)

    const job = jobById(h.db, first.body.id as string)
    assert.equal(job?.source_version, 1, 'source_version = 当前配方版本')
    release()
    await waitFor(() => jobById(h.db, first.body.id as string)?.state === 'done')
  } finally {
    release()
    await h.close()
  }
})

test('P5 TC-B1-09 draftId 缺失 / 过期 / 错配一律 422 且不建任务（draft expired returns 422）', async () => {
  let clock = 1_000_000
  const h = await startHarness({ now: () => clock, handler: async () => ok(pageHtml(manyItems(1))) })
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml({ max: 1 }) })

    const missing = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_A })
    assert.equal(missing.status, 422, '缺 draftId → 422')
    assert.equal(countRows(h.db, 'crawl_job'), 0)

    const expiredDraft = await newDraft(call, URL_A)
    clock += 10 * 60 * 1000 + 1000
    const expired = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_A, draftId: expiredDraft })
    assert.equal(expired.status, 422, 'draft expired returns 422')
    assert.notEqual(expired.body.error, 'E_SOURCE_STALE')

    const mismatchDraft = await newDraft(call, URL_A)
    const mismatch = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_B, draftId: mismatchDraft })
    assert.equal(mismatch.status, 422, 'draftId 属于另一组 sourceId + url → 422')

    assert.equal(countRows(h.db, 'crawl_job'), 0)
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-10 非 http/https 入口被拒且不触发字幕任务（rejects non-http url）', async () => {
  const h = await startHarness({ handler: async () => ok(pageHtml(manyItems(1))) })
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml({ max: 1 }) })
    const draftId = await newDraft(call, URL_A)

    for (const url of ['ftp://example.com/a', '', 'example.com/a', 'file:///C:/x.mp4']) {
      const res = await call('POST', '/jobs', { sourceId: 'probe-site', url, draftId })
      assert.ok(res.status >= 400 && res.status < 500, `${url || '(空)'} 被拒`)
    }
    assert.equal(countRows(h.db, 'crawl_job'), 0, '4xx 不写 crawl_job')
    assert.equal(countRows(h.db, 'crawl_result'), 0)

    const good = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_A, draftId })
    assert.equal(good.status, 200)
    assert.equal(countRows(h.db, 'subtitle_job'), 0, '新建抓取不触发字幕任务')
    await waitFor(() => jobById(h.db, good.body.id as string)?.state === 'done')
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-11 终态后再建是新任务、10 分钟窗口边界（recreate after done / draft window boundary）', async () => {
  let clock = 5_000_000
  const h = await startHarness({ now: () => clock, handler: async () => ok(pageHtml(manyItems(1))) })
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml({ max: 1 }) })
    const d1 = await newDraft(call)
    const first = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_A, draftId: d1 })
    await waitFor(() => jobById(h.db, first.body.id as string)?.state === 'done')
    assert.equal(jobById(h.db, first.body.id as string)?.state, 'done')

    const d2 = await newDraft(call)
    const second = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_A, draftId: d2 })
    assert.notEqual(second.body.id, first.body.id, 'recreate after done')
    assert.equal(countRows(h.db, 'crawl_job'), 2)

    const d3 = await newDraft(call, URL_B)
    clock += 9 * 60 * 1000 + 59 * 1000
    const withinWindow = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_B, draftId: d3 })
    assert.equal(withinWindow.status, 200, 'draft window boundary：9 分 59 秒仍可用')

    const d4 = await newDraft(call, 'https://example.com/list?page=3')
    clock += 10 * 60 * 1000 + 1000
    const outside = await call('POST', '/jobs', {
      sourceId: 'probe-site',
      url: 'https://example.com/list?page=3',
      draftId: d4,
    })
    assert.equal(outside.status, 422, 'draft window boundary：10 分 01 秒不可用')

    await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml({ max: 1, name: 'v2' }), baseVersion: 1 })
    const d5 = await newDraft(call, URL_A)
    const third = await call('POST', '/jobs', { sourceId: 'probe-site', url: URL_A, draftId: d5 })
    assert.equal(jobById(h.db, third.body.id as string)?.source_version, 2, '新任务取创建时的配方版本')
    await waitFor(() => jobById(h.db, third.body.id as string)?.state === 'done')
  } finally {
    await h.close()
  }
})
