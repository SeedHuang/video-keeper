import test from 'node:test'
import assert from 'node:assert/strict'
import { startHarness, client } from './support.ts'
import { compileRecipeScript, runBrowser } from '../src/engine/browser.ts'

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
    render: async () => ({ ok: true, raw: { title: ['肖申克的救赎'] }, finalUrl: DETAIL_URL, durationMs: 900 }),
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
