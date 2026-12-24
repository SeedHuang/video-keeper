import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../../pc/src/main/db/migrate.ts'
import { startHarness, client, jobById, validRecipeYaml, waitFor } from './support.ts'
import { DEMO_RECIPE, DEMO_SOURCE_ID, seedDemoSource } from '../src/db/seed.ts'
import { compileRecipeScript, runBrowser } from '../src/engine/browser.ts'
import { createRenderFetchJson } from '../src/http/server.ts'
import { dryRunTimeoutFor } from '../src/engine/runner.ts'
import { normalizeRecipe } from '../src/recipe/normalize.ts'
import type { RecipeV2 } from '../src/recipe/schema.ts'
import { checkRecipeObject } from '../src/recipe/validate.ts'

const DETAIL_URL = 'https://movie.example.test/subject/1292052/'

const v2Yaml = `id: douban-subject
name: 豆瓣详情
engine: { type: "browser", wait: { selector: "#info", timeoutMs: 20000 } }
entry:
  detail: { url: "{{url}}" }
fields:
  title: { from: "css", selector: "h1 span" }
  directors: { from: "css", selector: "#info span[rel=\\"v:director\\"]", list: true, unique: true }
  cast: { from: "css", selector: "#info span.actor", list: true }
normalize:
  target: auto
rate: { concurrency: 2, delayMs: 800 }
`

const scopeListYaml = `id: douban-celebs
name: 豆瓣演员
engine: { type: "browser", wait: { selector: "#info", timeoutMs: 20000 } }
entry:
  detail: { url: "{{url}}" }
fields:
  cast: { from: "css", scopeList: { selector: ".celebrity", item: "celebrity" }, key: "name" }
normalize:
  target: auto
rate: { concurrency: 2, delayMs: 800 }
`

/** v2 + http 引擎：schema 放行，但执行侧只有 browser 有渲染通道 */
const v2HttpYaml = `id: douban-http
name: 豆瓣详情 http
engine: { type: "http" }
entry:
  detail: { url: "{{url}}" }
fields:
  title: { from: "css", selector: "h1 span" }
normalize:
  target: auto
rate: { concurrency: 2, delayMs: 800 }
`

/** 预算 1 + 0 + 5000 = 5001ms：竞速用例只等这个数，不真等 25s */
const tinyBudgetYaml = v2Yaml.replace('timeoutMs: 20000', 'timeoutMs: 1')

const browserRecipe = {
  id: 'x',
  name: 'x',
  engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } },
  entry: { detail: { url: '{{url}}' } },
  fields: { title: { from: 'css' as const, selector: 'h1' } },
  normalize: { target: 'auto' as const },
}

function bridgeDeps(body: Record<string, unknown>, status = 200) {
  return {
    endpoint: 'http://127.0.0.1:1',
    token: 't',
    fetchJson: async () => ({ status, text: async () => JSON.stringify(body) }),
  }
}

const fakeRender = async () => ({ ok: true as const, raw: { title: ['肖申克的救赎'] }, finalUrl: DETAIL_URL, durationMs: 10 })

test('P5.1 TC-B2-02 browser off returns 415', async () => {
  const h = await startHarness({ render: fakeRender })
  process.env.KEEPER_BROWSER_ENGINE = '0'
  try {
    const post = client(h)
    const dry = await post('POST', '/sources/validate', { yaml: v2Yaml, url: DETAIL_URL })
    assert.equal(dry.status, 415, 'browser off returns 415')
    assert.equal(dry.body.error, 'E_UNSUPPORTED')
    assert.match(String(dry.body.message ?? ''), /开关/, 'message 说明已按开关关闭')
    const http = await post('POST', '/sources/validate', { yaml: validRecipeYaml(), url: 'https://example.com/list?page=1' })
    assert.equal(http.status, 200, 'v1 http 不受 browser 开关影响')
  } finally {
    delete process.env.KEEPER_BROWSER_ENGINE
    await h.close()
  }
})

test('P5.1 TC-B2-02 browser on by default returns 200', async () => {
  const h = await startHarness({ render: fakeRender })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: DETAIL_URL })
    assert.equal(res.status, 200)
    assert.equal(res.body.error, undefined)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-02 job creation for v2 browser passes by default', async () => {
  const h = await startHarness({ render: fakeRender })
  try {
    const post = client(h)
    const created = await post('POST', '/sources', { yaml: v2Yaml })
    assert.equal(created.status, 200, 'v2 browser 配方可落库')
    const dry = await post('POST', '/sources/validate', { sourceId: 'douban-subject', url: DETAIL_URL })
    assert.equal(dry.status, 200, '开关默认开时干跑放行')
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: DETAIL_URL, draftId: dry.body.draftId })
    assert.equal(job.status, 200, '建任务不再 415')
    assert.equal(job.body.error, undefined, 'no E_UNSUPPORTED')
    assert.equal(typeof job.body.id, 'string', '任务已建')
    // 建任务会异步跑详情任务并写库：等它到终态再关库，避免关库竞态（P5.1 Task 10）
    const jobId = job.body.id as string
    assert.equal(
      await waitFor(() => ['done', 'paused', 'failed'].includes(String(jobById(h.db, jobId)?.state))),
      true,
      '任务到终态',
    )
    assert.equal(jobById(h.db, jobId)?.state, 'done', 'v2 详情任务跑完')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-02 job creation returns 415 when browser off', async () => {
  const h = await startHarness({ render: fakeRender })
  try {
    const post = client(h)
    const created = await post('POST', '/sources', { yaml: v2Yaml })
    assert.equal(created.status, 200)
    const dry = await post('POST', '/sources/validate', { sourceId: 'douban-subject', url: DETAIL_URL })
    assert.equal(dry.status, 200, '开关开时干跑放行')
    process.env.KEEPER_BROWSER_ENGINE = '0'
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: DETAIL_URL, draftId: dry.body.draftId })
    assert.equal(job.status, 415, 'browser off: 建任务 415')
    assert.equal(job.body.error, 'E_UNSUPPORTED')
    assert.match(String(job.body.message ?? ''), /开关/, 'message 说明已按开关关闭')
  } finally {
    delete process.env.KEEPER_BROWSER_ENGINE
    await h.close()
  }
})

test('P5.1 TC-B2-02 source engine is browser string for v2 recipe', async () => {
  const h = await startHarness({ render: fakeRender })
  try {
    const post = client(h)
    assert.equal((await post('POST', '/sources', { yaml: v2Yaml })).status, 200, 'v2 配方可落库')
    const list = await post('GET', '/sources')
    const row = (list.body.items as Record<string, unknown>[]).find((item) => item.id === 'douban-subject')
    assert.equal(row?.engine, 'browser', 'GET /sources: source engine is browser string')
    assert.equal(row?.form, 'v2', 'GET /sources: 配方形态是 v2（与修订号 version 区分）')
    assert.equal(typeof row?.updatedAt, 'number', 'GET /sources: 带 updatedAt，列表时间列不再是 Invalid Date')
    const one = await post('GET', '/sources/douban-subject')
    assert.equal(one.body.engine, 'browser', 'GET /sources/:id: source engine is browser string')
    assert.equal(one.body.form, 'v2', 'GET /sources/:id: 配方形态是 v2')
    assert.equal(typeof one.body.engine, 'string', 'engine 不能是对象（否则渲染层显示 [object Object]）')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-02 v2 disabled by flag returns 422', async () => {
  // KEEPER_RECIPE_V2=0：已入库的 v2 配方不得再从两个入口按 v2 跑
  let renders = 0
  const h = await startHarness({
    render: async () => {
      renders += 1
      return { ok: true as const, raw: { title: ['肖申克的救赎'] }, finalUrl: DETAIL_URL, durationMs: 10 }
    },
  })
  try {
    const post = client(h)
    assert.equal((await post('POST', '/sources', { yaml: v2Yaml })).status, 200, 'v2 配方可落库')
    const dry = await post('POST', '/sources/validate', { sourceId: 'douban-subject', url: DETAIL_URL })
    assert.equal(dry.status, 200, '开关开时干跑放行')
    process.env.KEEPER_RECIPE_V2 = '0'
    const rendersBefore = renders
    const resultsBefore = h.db.prepare('SELECT count(*) AS n FROM crawl_result').get()?.n

    const dryOff = await post('POST', '/sources/validate', { sourceId: 'douban-subject', url: DETAIL_URL })
    assert.equal(dryOff.status, 422, 'v2 disabled by flag returns 422')
    assert.equal(dryOff.body.error, 'v2_disabled')
    assert.match(String(dryOff.body.message ?? ''), /KEEPER_RECIPE_V2=0/)

    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: DETAIL_URL, draftId: dry.body.draftId })
    assert.equal(job.status, 422, 'v2 disabled by flag returns 422（建任务）')
    assert.equal(job.body.error, 'v2_disabled')
    assert.equal(renders, rendersBefore, '没有调渲染器')
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM crawl_result').get()?.n, resultsBefore, '没有落结果行')
  } finally {
    delete process.env.KEEPER_RECIPE_V2
    await h.close()
  }
})

test('P5.1 TC-B2-02 v2 http engine rejected', async () => {
  // v2 的 engine 收对象，但执行侧只认 browser：http 形态必须在入口就 422，不能落假失败行
  let renders = 0
  const h = await startHarness({
    render: async () => {
      renders += 1
      return { ok: true as const, raw: { title: ['肖申克的救赎'] }, finalUrl: DETAIL_URL, durationMs: 10 }
    },
  })
  try {
    const post = client(h)
    assert.equal((await post('POST', '/sources', { yaml: v2HttpYaml })).status, 200, 'v2 http 配方按 schema 可落库')
    const resultsBefore = h.db.prepare('SELECT count(*) AS n FROM crawl_result').get()?.n

    const dry = await post('POST', '/sources/validate', { sourceId: 'douban-http', url: DETAIL_URL })
    assert.equal(dry.status, 422, 'v2 http engine rejected')
    assert.equal(dry.body.error, 'v2_engine_unsupported')
    assert.match(String(dry.body.message ?? ''), /只支持 browser/)

    const job = await post('POST', '/jobs', { sourceId: 'douban-http', url: DETAIL_URL, draftId: 'draft-x' })
    assert.equal(job.status, 422, 'v2 http engine rejected（建任务）')
    assert.equal(job.body.error, 'v2_engine_unsupported')
    assert.equal(renders, 0, '没有调渲染器')
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM crawl_result').get()?.n, resultsBefore, '没有落结果行')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-02 v1 browser stays 415 with switch on and off', async () => {
  const h = await startHarness()
  try {
    const post = client(h)
    const created = await post('POST', '/sources', { yaml: validRecipeYaml({ engine: 'browser' }) })
    assert.equal(created.status, 200, 'v1 browser 配方可落库')
    const dryOn = await post('POST', '/sources/validate', { sourceId: 'probe-site', url: 'https://example.com/list?page=1' })
    assert.equal(dryOn.status, 415, 'v1 browser 干跑恒 415（开关默认开）')
    assert.equal(dryOn.body.error, 'E_UNSUPPORTED')
    const jobOn = await post('POST', '/jobs', { sourceId: 'probe-site', url: 'https://example.com/list?page=1', draftId: 'draft-x' })
    assert.equal(jobOn.status, 415, 'v1 browser 建任务恒 415（开关默认开）')
    process.env.KEEPER_BROWSER_ENGINE = '0'
    try {
      const dryOff = await post('POST', '/sources/validate', { sourceId: 'probe-site', url: 'https://example.com/list?page=1' })
      assert.equal(dryOff.status, 415, 'v1 browser 干跑恒 415（开关关）')
      const jobOff = await post('POST', '/jobs', { sourceId: 'probe-site', url: 'https://example.com/list?page=1', draftId: 'draft-x' })
      assert.equal(jobOff.status, 415, 'v1 browser 建任务恒 415（开关关）')
    } finally {
      delete process.env.KEEPER_BROWSER_ENGINE
    }
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-01 browser dry run returns 200', async () => {
  const h = await startHarness({
    render: async () => ({ ok: true, raw: { h1: ['肖申克的救赎'] }, finalUrl: 'https://movie.example.test/subject/1292052/', durationMs: 900 }),
  })
  try {
    const post = client(h)
    const res = await post('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.example.test/subject/1292052/' })
    assert.equal(res.status, 200)
    assert.equal(res.body.error, undefined, 'no E_UNSUPPORTED')
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM crawl_result').get()?.n, 0)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-01 browser dry run writes nothing', async () => {
  const h = await startHarness({
    render: async () => ({
      ok: true,
      raw: { title: ['肖申克的救赎'], directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯', '摩根·弗里曼'] },
      finalUrl: DETAIL_URL,
      durationMs: 900,
    }),
  })
  try {
    const before = {
      job: h.db.prepare('SELECT count(*) AS n FROM crawl_job').get()?.n,
      result: h.db.prepare('SELECT count(*) AS n FROM crawl_result').get()?.n,
      subtitle: h.db.prepare('SELECT count(*) AS n FROM subtitle_job').get()?.n,
    }
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: DETAIL_URL })
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true, 'dry run succeeds')
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM crawl_job').get()?.n, before.job, 'crawl_job 行数不变')
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM crawl_result').get()?.n, before.result, 'crawl_result 行数不变')
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM subtitle_job').get()?.n, before.subtitle, 'subtitle_job 行数不变')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-01 script is compiled from whitelist only', () => {
  const script = compileRecipeScript({
    id: 'x',
    name: 'x',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css', selector: 'h1 span[property="v:itemreviewed"]' } },
    normalize: { target: 'auto' },
  })
  assert.ok(script.includes(JSON.stringify('h1 span[property="v:itemreviewed"]')), 'selector 走 JSON 字面量')
  assert.equal(script.includes('process'), false)
})

test('P5.1 TC-B2-01 runBrowser surfaces bridge codes', async () => {
  const deps = {
    endpoint: 'http://127.0.0.1:1',
    token: 't',
    fetchJson: async () => ({ status: 200, text: async () => JSON.stringify({ ok: false, code: 'E_RENDER_TIMEOUT', message: '等待 #info 超时' }) }),
  }
  const recipe = {
    id: 'x',
    name: 'x',
    engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css' as const, selector: 'h1' } },
    normalize: { target: 'auto' as const },
  }
  const out = await runBrowser(deps, 'https://movie.example.test/subject/1292052/', recipe, 20000)
  assert.equal(out.ok, false)
  if (!out.ok) assert.equal(out.code, 'E_RENDER_TIMEOUT')
})

test('P5.1 TC-B2-01 runBrowser passes E_RENDER_BLOCKED through', async () => {
  const out = await runBrowser(bridgeDeps({ ok: false, code: 'E_RENDER_BLOCKED', message: '站点要求人工验证' }), DETAIL_URL, browserRecipe, 20000)
  assert.equal(out.ok, false)
  if (!out.ok) {
    assert.equal(out.code, 'E_RENDER_BLOCKED')
    assert.equal(out.message, '站点要求人工验证')
  }
})

test('P5.1 TC-B2-01 runBrowser passes E_RENDER_FAILED through', async () => {
  const out = await runBrowser(bridgeDeps({ ok: false, code: 'E_RENDER_FAILED', message: '导航失败' }), DETAIL_URL, browserRecipe, 20000)
  assert.equal(out.ok, false)
  if (!out.ok) assert.equal(out.code, 'E_RENDER_FAILED')
})

test('P5.1 TC-B2-01 runBrowser success carries raw and finalUrl and durationMs', async () => {
  const out = await runBrowser(
    bridgeDeps({ ok: true, result: { title: ['肖申克的救赎'] }, finalUrl: DETAIL_URL, durationMs: 900, queuedMs: 12 }),
    DETAIL_URL,
    browserRecipe,
    20000,
  )
  assert.equal(out.ok, true)
  if (out.ok) {
    assert.deepEqual(out.raw, { title: ['肖申克的救赎'] })
    assert.equal(out.finalUrl, DETAIL_URL)
    assert.equal(out.durationMs, 900)
  }
})

test('P5.1 TC-B2-01 runBrowser reports unreachable bridge as readable failure', async () => {
  const deps = {
    endpoint: 'http://127.0.0.1:1',
    token: 't',
    fetchJson: async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:1')
    },
  }
  const out = await runBrowser(deps, DETAIL_URL, browserRecipe, 20000)
  assert.equal(out.ok, false, 'bridge unreachable is a failure, not a crash')
  if (!out.ok) {
    assert.equal(out.code, 'E_RENDER_FAILED')
    assert.match(out.message, /ECONNREFUSED/, '可读错误带原始原因')
  }
})

/** 桥回了 HTML / 空体：不得落成 500 E_INTERNAL，要变成可读的 E_RENDER_FAILED */
test('P5.1 TC-B2-01 bridge HTML body is readable failure', async () => {
  const htmlDeps = {
    endpoint: 'http://127.0.0.1:1',
    token: 't',
    fetchJson: async () => ({ status: 200, text: async () => '<html><body>502 Bad Gateway</body></html>' }),
  }
  const htmlOut = await runBrowser(htmlDeps, DETAIL_URL, browserRecipe, 20000)
  assert.equal(htmlOut.ok, false, 'HTML 响应算渲染失败，不抛异常')
  if (!htmlOut.ok) {
    assert.equal(htmlOut.code, 'E_RENDER_FAILED')
    assert.match(htmlOut.message, /不是 JSON/, '可读原因说明体不是 JSON')
    assert.match(htmlOut.message, /HTTP 200/, '带 HTTP 状态便于定位')
  }
  const emptyDeps = {
    endpoint: 'http://127.0.0.1:1',
    token: 't',
    fetchJson: async () => ({ status: 200, text: async () => '' }),
  }
  const emptyOut = await runBrowser(emptyDeps, DETAIL_URL, browserRecipe, 20000)
  assert.equal(emptyOut.ok, false, '空响应体算渲染失败')
  if (!emptyOut.ok) {
    assert.equal(emptyOut.code, 'E_RENDER_FAILED')
    assert.match(emptyOut.message, /空响应体/)
  }
})

test('P5.1 TC-B2-03 runBrowser times out on a mute bridge', async () => {
  // 服务端只收不答：出网口必须按「请求预算 + 余量」掐断，并把 AbortError 归到 E_RENDER_TIMEOUT
  const mute = createServer(() => {})
  await new Promise<void>((resolve) => mute.listen(0, '127.0.0.1', resolve))
  const { port } = mute.address() as AddressInfo
  const quickRecipe: RecipeV2 = {
    ...browserRecipe,
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 100 } },
  }
  try {
    const deps = { endpoint: `http://127.0.0.1:${port}`, token: 't', fetchJson: createRenderFetchJson(50) }
    const at = Date.now()
    const out = await runBrowser(deps, DETAIL_URL, quickRecipe, 20000)
    const elapsed = Date.now() - at
    assert.equal(out.ok, false, 'mute bridge is a failure, not a hang')
    if (!out.ok) assert.equal(out.code, 'E_RENDER_TIMEOUT', 'abort 到点归到 E_RENDER_TIMEOUT')
    assert.ok(elapsed < 3000, `在预算内失败（实际 ${elapsed}ms）`)
  } finally {
    mute.closeAllConnections?.()
    await new Promise<void>((resolve) => mute.close(() => resolve()))
  }
})

interface StubNode {
  textContent: string
  classList: string[]
  children: StubNode[]
  querySelectorAll: (selector: string) => StubNode[]
}

/** 只为跑通「脚本产出行对象」这一层：`querySelectorAll('*')` 回子节点，其余选择器由 `stubDocument` 兜 */
function stubNode(text: string, classes: string[] = [], children: StubNode[] = []): StubNode {
  const node: StubNode = {
    textContent: children.length > 0 ? children.map((child) => child.textContent).join('') : text,
    classList: classes,
    children,
    querySelectorAll: (selector) => (selector === '*' ? node.children : []),
  }
  return node
}

function stubDocument(map: Record<string, StubNode[]>): { querySelectorAll: (selector: string) => StubNode[] } {
  return { querySelectorAll: (selector) => map[selector] ?? [] }
}

test('P5.1 TC-B2-01 scopeList rows feed characters', () => {
  const recipe: RecipeV2 = {
    id: 'celebs',
    name: '演员行',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: {
      cast: {
        from: 'css',
        unique: true,
        scopeList: { selector: '.celebrity', item: 'celebrity' },
        where: { scope: 'role', notContains: '导演' },
        key: 'name',
      },
      characters: {
        from: 'css',
        scopeList: { selector: '.celebrity', item: 'celebrity' },
        where: { scope: 'role', startsWith: '饰' },
        key: 'name',
        value: 'character',
      },
    },
    normalize: { target: 'auto' },
  }
  const rowOf = (name: string, role: string, character: string): StubNode =>
    stubNode('', ['celebrity'], [stubNode(name, ['name']), stubNode(role, ['role']), stubNode(character, ['character'])])
  const document = stubDocument({
    '.celebrity': [
      rowOf('蒂姆·罗宾斯', '饰 安迪·杜佛兰', '安迪·杜佛兰'),
      rowOf('摩根·弗里曼', '饰 埃利斯·瑞德', '埃利斯·瑞德'),
      rowOf('弗兰克·德拉邦特', '导演', ''),
    ],
  })
  const run = new Function('document', `return ${compileRecipeScript(recipe)}`) as (doc: unknown) => Record<string, unknown>
  const raw = run(document)
  const rows = raw['.celebrity']
  assert.equal(Array.isArray(rows) && (rows as unknown[]).length, 3, '脚本按 scopeList.selector 产出行对象数组')
  const out = normalizeRecipe(recipe, raw)
  assert.equal(out.characters['蒂姆·罗宾斯'], '安迪·杜佛兰', '演员行 → characters 映射')
  assert.equal(out.characters['弗兰克·德拉邦特'], undefined, '导演行被 where 剔除')
  assert.deepEqual(out.cast.map((c) => c.actor), ['蒂姆·罗宾斯', '摩根·弗里曼'], 'cast 只留演员')
  assert.equal(out.cast[0].character, '安迪·杜佛兰')
})

test('P5.1 TC-B2-01 scopeList row does not fall back to whole row text', () => {
  const recipe: RecipeV2 = {
    id: 'celebs',
    name: '演员行',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: {
      cast: { from: 'css', scopeList: { selector: '.celebrity', item: 'celebrity' }, key: 'name' },
    },
    normalize: { target: 'auto' },
  }
  // 行里只有 class=role 的元素，没有 class=name：不得把整行文本当演员名兜进去
  const document = stubDocument({ '.celebrity': [stubNode('', ['celebrity'], [stubNode('蒂姆·罗宾斯 饰 安迪·杜佛兰', ['role'])])] })
  const run = new Function('document', `return ${compileRecipeScript(recipe)}`) as (doc: unknown) => Record<string, unknown>
  const raw = run(document)
  const row = (raw['.celebrity'] as Record<string, unknown>[])[0]
  assert.equal(row.name, undefined, '行内找不到 key 不兜整行文本')
  assert.equal(row.role, '蒂姆·罗宾斯 饰 安迪·杜佛兰', '行内 class 照常登记')
})

test('P5.1 TC-B2-01 fields directors count 1', async () => {
  const h = await startHarness({
    render: async () => ({
      ok: true,
      raw: { title: ['肖申克的救赎'], directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯', '摩根·弗里曼'], characters: ['安迪·杜佛兰', '瑞德'] },
      finalUrl: 'https://movie.example.test/subject/1292052/',
      durationMs: 800,
    }),
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.example.test/subject/1292052/' })
    assert.equal(res.body.error, undefined, 'browser dry run returns 200')
    const fields = res.body.fields as Record<string, { value?: unknown; count?: number; sample?: unknown[] }>
    assert.equal(fields.directors.count, 1, 'fields directors count 1')
    assert.equal(Array.isArray(fields.cast?.sample) && (fields.cast.sample as unknown[]).length <= 3, true)
    const normalized = res.body.normalized as { cast: { actor: string; character: string }[] }
    assert.equal(normalized.cast[0].actor, '蒂姆·罗宾斯', 'cast actor 蒂姆·罗宾斯')
    for (const key of ['ok', 'itemCount', 'samples', 'selectorErrors', 'fieldErrors', 'recipeErrors', 'draftId']) {
      assert.ok(key in res.body, `v1 键 ${key} 仍在`)
    }
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-03 timeout budget formula', () => {
  const recipe = { engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } } }
  assert.equal(dryRunTimeoutFor(recipe as never, 0), 25000, 'timeout budget formula')
  assert.equal(dryRunTimeoutFor(recipe as never, 8000), 33000)
  assert.equal(dryRunTimeoutFor(recipe as never, undefined), 25000)
})

test('P5.1 TC-B2-03 slow sample not timed out', async () => {
  // 桥自己说花了 16s（durationMs），接口必须立刻回；预算按 wait.timeoutMs 放大，不能退回固定 15s
  const h = await startHarness({
    render: async () => ({
      ok: true,
      raw: { title: ['肖申克的救赎'], directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯', '摩根·弗里曼'] },
      finalUrl: 'https://movie.example.test/subject/1292052/',
      durationMs: 16000,
    }),
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.example.test/subject/1292052/' })
    assert.equal(res.body.durationMs, 16000, '16s 样本原样回报')
    assert.equal(res.body.ok, true, 'slow sample not timed out')
    assert.notEqual(res.body.timedOut, true)
    assert.equal((res.body.budget as number) >= 16000 + 5000, true, 'budget >= 16000 + 5000')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-03 over budget is timed out', async () => {
  // 渲染永不回：预算必须真参与竞速，不能只是印在响应里的数字
  const h = await startHarness({ render: () => new Promise<never>(() => {}) })
  try {
    const at = Date.now()
    const res = await client(h)('POST', '/sources/validate', { yaml: tinyBudgetYaml, url: DETAIL_URL })
    const elapsed = Date.now() - at
    assert.equal(res.status, 200, '超预算仍回 200')
    assert.equal(res.body.timedOut, true, 'over budget is timed out')
    assert.equal(res.body.ok, false)
    assert.equal(res.body.itemCount, 0)
    const budget = res.body.budget as number
    assert.equal(budget, 5001, '1 + 0 + 5000')
    assert.equal(elapsed < budget + 1000, true, `响应在预算 + 1s 内（实际 ${elapsed}ms）`)
    const fields = res.body.fields as Record<string, { value?: unknown }>
    assert.deepEqual(Object.keys(fields).sort(), ['cast', 'directors', 'title'], '超预算也每键必现')
    assert.equal(fields.directors.value, null)
    const fieldErrors = res.body.fieldErrors as { keyPath?: string; message?: string }[]
    assert.equal(fieldErrors[0]?.keyPath, '', '预算错误 keyPath 为空')
    assert.equal(String(fieldErrors[0]?.message ?? '').includes('干跑超预算'), true, 'message 说明超预算')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-01 scopeList row missing key class makes dry run fail', async () => {
  // raw 就是脚本产出的行：行里没有 name 这一格（不再兜整行），cast 必须判缺失而不是 ok:true
  const h = await startHarness({
    render: async () => ({
      ok: true,
      raw: { '.celebrity': [{ role: '蒂姆·罗宾斯 饰 安迪·杜佛兰', celebrity: '蒂姆·罗宾斯 饰 安迪·杜佛兰' }] },
      finalUrl: DETAIL_URL,
      durationMs: 300,
    }),
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: scopeListYaml, url: DETAIL_URL })
    assert.equal(res.body.ok, false, '行内找不到 key 时干跑不通过')
    const fields = res.body.fields as Record<string, { value?: unknown; count?: number }>
    assert.equal(fields.cast.value, null, 'cast 给 value: null')
    assert.equal(fields.cast.count, undefined, '没有拿整行文本凑 count')
    const fieldErrors = res.body.fieldErrors as { keyPath?: string; message?: string }[]
    assert.equal(fieldErrors.some((e) => e.keyPath === 'fields.cast' && String(e.message ?? '').includes('行内找不到 name')), true, '原因写明行内找不到 name')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-03 queued sample counted in budget', async () => {
  const h = await startHarness({
    render: async () => ({
      ok: true,
      raw: { title: ['九门'], directors: ['白一骢'], cast: ['陈伟霆', '张艺兴'] },
      finalUrl: 'https://movie.example.test/subject/26811535/',
      durationMs: 300,
      queuedMs: 8000,
    }),
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.example.test/subject/26811535/' })
    assert.equal(res.body.ok, true, 'queued sample still ok')
    assert.equal(res.body.budget, 33000, 'queuedMs counted in budget')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-04 fields all keys present', async () => {
  const h = await startHarness({ render: async () => ({ ok: true, raw: { title: ['九门'], episodes: [] }, finalUrl: 'https://movie.example.test/subject/26811535/', durationMs: 700 }) })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.example.test/subject/26811535/' })
    const fields = res.body.fields as Record<string, { value?: unknown }>
    assert.deepEqual(Object.keys(fields).sort(), ['cast', 'directors', 'title'], 'fields all keys present')
    assert.equal(fields.directors.value, null)
    const fieldErrors = res.body.fieldErrors as { keyPath?: string; message?: string }[]
    assert.equal(fieldErrors.some((e) => e.keyPath === 'fields.directors' || String(e.message ?? '').includes('fields.directors')), true, 'missing field has keyPath')
    assert.equal(res.body.ok, false)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-01 label fields read visible links', () => {
  type LabNode = {
    textContent: string
    classList: string[]
    offsetParent: unknown
    parentElement?: LabNode | null
    querySelector?: (selector: string) => LabNode | null
    querySelectorAll?: (selector: string) => LabNode[]
  }
  const link = (text: string, visible = true): LabNode => ({ textContent: text, classList: [], offsetParent: visible ? {} : null })
  const fieldOf = (label: string, links: LabNode[]): LabNode => {
    const attrs: LabNode = {
      textContent: links.map((l) => l.textContent).join('') + '更多...',
      classList: ['attrs'],
      offsetParent: {},
      querySelectorAll: (selector) => (selector.startsWith('a') ? links : []),
    }
    const holder: LabNode = { textContent: '', classList: [], offsetParent: {}, querySelector: () => attrs }
    return { textContent: label, classList: ['pl'], offsetParent: {}, parentElement: holder }
  }
  const document = {
    querySelectorAll: (selector: string) =>
      selector === '#info .pl'
        ? [fieldOf('导演', [link('弗兰克·德拉邦特')]), fieldOf('主演', [link('蒂姆·罗宾斯'), link('摩根·弗里曼'), link('隐藏甲', false)])]
        : [],
  }
  const recipe: RecipeV2 = {
    id: 'label-probe',
    name: '标签取值',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: {
      directors: { from: 'label', label: '导演', list: true, unique: true },
      cast: { from: 'label', label: '主演', split: '/', list: true, unique: true },
    },
    normalize: { target: 'auto' },
  }
  const run = new Function('document', `return ${compileRecipeScript(recipe)}`) as (doc: unknown) => Record<string, unknown>
  const raw = run(document)
  assert.deepEqual(raw.directors, ['弗兰克·德拉邦特'], 'label 取到导演')
  assert.deepEqual(raw.cast, ['蒂姆·罗宾斯', '摩根·弗里曼'], 'label 取主演且过滤隐藏项')
  const out = normalizeRecipe(recipe, raw)
  assert.equal(out.directors[0].name, '弗兰克·德拉邦特', 'normalized 导演')
  assert.deepEqual(out.cast.map((c) => c.actor), ['蒂姆·罗宾斯', '摩根·弗里曼'], 'normalized 演员')
})

test('seed demo source once and validates v2', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-seed-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'crawler.db'))
  try {
    assert.equal(seedDemoSource(db, 1000), true, 'demo source seeded')
    assert.equal(seedDemoSource(db, 2000), false, 'seed is idempotent')
    const row = db.prepare('SELECT id, name, recipe_json FROM crawl_source').get() as {
      id: string
      name: string
      recipe_json: string
    }
    assert.equal(row.id, DEMO_SOURCE_ID, 'demo source id')
    const check = checkRecipeObject(JSON.parse(row.recipe_json))
    assert.equal(check.ok, true, 'demo recipe passes validation')
    const names = Object.keys((JSON.parse(row.recipe_json) as RecipeV2).fields)
    assert.deepEqual(names, Object.keys(DEMO_RECIPE.fields), 'fields kept')
    assert.equal((db.prepare('SELECT count(*) AS n FROM crawl_source').get() as { n: number }).n, 1, 'only one row')
  } finally {
    db.close()
  }
})
