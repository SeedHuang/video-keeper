import test from 'node:test'
import assert from 'node:assert/strict'
import { client, countRows, manyItems, ok, pageHtml, startHarness, validRecipeYaml } from './support.ts'

const TABLES = ['crawl_result', 'crawl_job', 'subtitle_job']
const URL_OK = 'https://example.com/list?page=1'

async function seedSource(call: (m: string, p: string, b?: unknown) => Promise<{ status: number; body: Record<string, unknown> }>, yaml = validRecipeYaml()): Promise<void> {
  const created = await call('POST', '/sources', { yaml })
  assert.equal(created.status, 200)
}

test('P5 TC-B1-05 干跑返回六字段、样本封顶 5 条（samples <= 5）', async () => {
  const h = await startHarness({ handler: async () => ok(pageHtml(manyItems(8))) })
  const call = client(h)
  try {
    await seedSource(call)
    const res = await call('POST', '/sources/validate', { sourceId: 'probe-site', url: URL_OK })
    assert.equal(res.status, 200)
    for (const key of ['ok', 'itemCount', 'samples', 'selectorErrors', 'fieldErrors', 'recipeErrors', 'draftId']) {
      assert.ok(key in res.body, `响应缺 ${key}`)
    }
    assert.equal(res.body.ok, true)
    assert.equal(res.body.itemCount, 8)
    const samples = res.body.samples as { title: string; year: number | null }[]
    assert.equal(samples.length, 5, 'samples <= 5')
    for (const sample of samples) {
      assert.deepEqual(Object.keys(sample).sort(), ['title', 'year'], '样本只含 title 与 year')
    }
    assert.deepEqual(res.body.fieldErrors, [], '通过时 fieldErrors 是空数组')
    assert.deepEqual(res.body.selectorErrors, [], '通过时 selectorErrors 是空数组')
    assert.equal(typeof res.body.draftId, 'string')
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-06 干跑前后三表行数不变（validate writes nothing）', async () => {
  const h = await startHarness({ handler: async () => ok(pageHtml(manyItems(3))) })
  const call = client(h)
  try {
    await seedSource(call)
    const before = Object.fromEntries(TABLES.map((t) => [t, countRows(h.db, t)]))
    const metaBefore = countRows(h.db, 'crawl_meta')

    const good = await call('POST', '/sources/validate', { sourceId: 'probe-site', url: URL_OK })
    assert.equal(good.body.ok, true)
    const bad = await call('POST', '/sources/validate', { sourceId: 'probe-site', url: URL_OK, yaml: 'id: Bad\n' })
    assert.equal(bad.status, 200)
    assert.equal(bad.body.ok, false)

    for (const t of TABLES) assert.equal(countRows(h.db, t), before[t], `${t} 行数不变`)
    assert.equal(countRows(h.db, 'crawl_meta'), metaBefore, '干跑结论不落 crawl_meta')
    assert.equal(countRows(h.db, 'crawl_result'), 0)
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-07 0 条判失败 / 超时 / browser 415（zero items is invalid / browser engine unsupported）', async () => {
  const empty = await startHarness({ handler: async () => ok('<html><body><p>没有列表</p></body></html>') })
  const emptyCall = client(empty)
  try {
    await seedSource(emptyCall)
    const zero = await emptyCall('POST', '/sources/validate', { sourceId: 'probe-site', url: URL_OK })
    assert.equal(zero.body.ok, false, 'zero items is invalid')
    assert.ok((zero.body.selectorErrors as string[]).length > 0, 'selectorErrors 指名具体字段')
    assert.equal(countRows(empty.db, 'crawl_result'), 0)
  } finally {
    await empty.close()
  }

  const slow = await startHarness({
    dryRunTimeoutMs: 1,
    handler: async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
      return ok(pageHtml(manyItems(2)))
    },
  })
  const slowCall = client(slow)
  try {
    await seedSource(slowCall)
    const timedOut = await slowCall('POST', '/sources/validate', { sourceId: 'probe-site', url: URL_OK })
    assert.equal(timedOut.status, 200)
    assert.equal(timedOut.body.ok, false)
    const messages = [...(timedOut.body.fieldErrors as string[]), ...(timedOut.body.selectorErrors as string[])].join(' ')
    assert.match(messages, /超时/)
  } finally {
    await slow.close()
  }

  const browser = await startHarness()
  const browserCall = client(browser)
  try {
    await seedSource(browserCall, validRecipeYaml({ engine: 'browser' }))
    const res = await browserCall('POST', '/sources/validate', { sourceId: 'probe-site', url: URL_OK })
    assert.equal(res.status, 415, 'browser engine unsupported')
    assert.equal(res.body.error, 'E_UNSUPPORTED')
    assert.equal(countRows(browser.db, 'crawl_result'), 0)
  } finally {
    await browser.close()
  }

  const xpath = await startHarness({ handler: async () => ok(pageHtml(manyItems(2))) })
  const xpathCall = client(xpath)
  try {
    await seedSource(
      xpathCall,
      validRecipeYaml().replace('title: { from: "css", selector: ".title", type: "text" }', 'title: { from: "xpath", selector: "//h1" }'),
    )
    const res = await xpathCall('POST', '/sources/validate', { sourceId: 'probe-site', url: URL_OK })
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, false)
    assert.ok((res.body.fieldErrors as string[]).some((m) => m.includes('xpath')))
    assert.equal(countRows(xpath.db, 'crawl_result'), 0)
  } finally {
    await xpath.close()
  }
})
