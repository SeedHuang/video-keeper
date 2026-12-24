import test from 'node:test'
import assert from 'node:assert/strict'
import { startHarness, client } from './support.ts'
import { compileRecipeScript, runBrowser } from '../src/engine/browser.ts'
import { dryRunTimeoutFor } from '../src/engine/runner.ts'
import { normalizeRecipe } from '../src/recipe/normalize.ts'
import type { RecipeV2 } from '../src/recipe/schema.ts'

const DETAIL_URL = 'https://movie.douban.com/subject/1292052/'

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

test('P5.1 TC-B2-01 browser dry run returns 200', async () => {
  const h = await startHarness({
    render: async () => ({ ok: true, raw: { h1: ['肖申克的救赎'] }, finalUrl: 'https://movie.douban.com/subject/1292052/', durationMs: 900 }),
  })
  try {
    const post = client(h)
    const res = await post('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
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
  const out = await runBrowser(deps, 'https://movie.douban.com/subject/1292052/', recipe, 20000)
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

test('P5.1 TC-B2-01 fields directors count 1', async () => {
  const h = await startHarness({
    render: async () => ({
      ok: true,
      raw: { title: ['肖申克的救赎'], directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯', '摩根·弗里曼'], characters: ['安迪·杜佛兰', '瑞德'] },
      finalUrl: 'https://movie.douban.com/subject/1292052/',
      durationMs: 800,
    }),
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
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
  const h = await startHarness({
    dryRunTimeoutMs: 25000,
    render: async () => {
      const at = Date.now()
      while (Date.now() - at < 16000) await new Promise((r) => setTimeout(r, 5))
      return {
        ok: true,
        raw: { title: ['肖申克的救赎'], directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯', '摩根·弗里曼'] },
        finalUrl: 'https://movie.douban.com/subject/1292052/',
        durationMs: 16000,
      }
    },
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    assert.equal(res.body.ok, true, 'slow sample not timed out')
    assert.notEqual(res.body.timedOut, true)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-03 queued sample counted in budget', async () => {
  const h = await startHarness({
    render: async () => ({
      ok: true,
      raw: { title: ['九门'], directors: ['白一骢'], cast: ['陈伟霆', '张艺兴'] },
      finalUrl: 'https://movie.douban.com/subject/26811535/',
      durationMs: 300,
      queuedMs: 8000,
    }),
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/26811535/' })
    assert.equal(res.body.ok, true, 'queued sample still ok')
    assert.equal(res.body.budget, 33000, 'queuedMs counted in budget')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-04 fields all keys present', async () => {
  const h = await startHarness({ render: async () => ({ ok: true, raw: { title: ['九门'], episodes: [] }, finalUrl: 'https://movie.douban.com/subject/26811535/', durationMs: 700 }) })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/26811535/' })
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
