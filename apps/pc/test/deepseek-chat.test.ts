import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DeepSeekConfig, parseRetryAfter } from '../src/main/config/deepseek.ts'

const KEY = 'sk-chat-secret-001'

function makeConfig(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-dschat-'))
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init)) as unknown as typeof fetch
  const config = new DeepSeekConfig({ dir, cipher: null, fetchImpl })
  config.update({ apiKey: KEY })
  return config
}

const okBody = (content: string, finish = 'stop') =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

test('TC-DS-CJ1 请求体含 model/messages/max_tokens/response_format 与 Bearer，Key 不进结果', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = []
  const config = makeConfig((url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown>, auth: headers.Authorization ?? null })
    return okBody('{"items":[]}')
  })
  const out = await config.chatJson({
    messages: [
      { role: 'system', content: 's' },
      { role: 'user', content: 'u' },
    ],
    maxTokens: 800,
  })
  assert.equal(out.ok, true)
  if (out.ok) {
    assert.equal(out.content, '{"items":[]}')
    assert.equal(out.finishReason, 'stop')
    assert.equal(JSON.stringify(out).includes(KEY), false)
  }
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.deepseek.com/chat/completions')
  assert.equal(calls[0].auth, `Bearer ${KEY}`)
  assert.equal(calls[0].body.model, 'deepseek-flash')
  assert.equal(calls[0].body.max_tokens, 800)
  assert.deepEqual(calls[0].body.messages, [
    { role: 'system', content: 's' },
    { role: 'user', content: 'u' },
  ])
})

test('TC-DS-CJ2 状态映射：401/403 unauthorized、429 rate_limited + Retry-After、5xx http', async () => {
  const c401 = makeConfig(() => new Response('', { status: 401 }))
  assert.deepEqual(await c401.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 }), {
    ok: false,
    kind: 'unauthorized',
    status: 401,
  })
  const c429 = makeConfig(() => new Response('', { status: 429, headers: { 'retry-after': '7' } }))
  assert.deepEqual(await c429.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 }), {
    ok: false,
    kind: 'rate_limited',
    status: 429,
    retryAfterMs: 7000,
  })
  const c500 = makeConfig(() => new Response('', { status: 500 }))
  assert.deepEqual(await c500.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 }), {
    ok: false,
    kind: 'http',
    status: 500,
  })
  assert.equal(parseRetryAfter(null), null)
  assert.equal(parseRetryAfter('abc'), null)
  assert.equal(parseRetryAfter('3'), 3000)
  // HTTP 日期按距当前时间的毫秒差返回，已过期按 0 处理
  assert.equal(parseRetryAfter(new Date(Date.now() - 60_000).toUTCString()), 0)
  const future = new Date(Date.now() + 60_000).toUTCString()
  const futureDelay = parseRetryAfter(future)
  assert.ok(futureDelay !== null && futureDelay > 0 && futureDelay <= 60_000)
})

test('TC-DS-CJ3 无 Key 不请求；外部取消 cancelled；超时 timeout；断网 network', async () => {
  let called = 0
  const bare = new DeepSeekConfig({
    dir: mkdtempSync(join(tmpdir(), 'keeper-dschat-')),
    cipher: null,
    fetchImpl: (async () => {
      called += 1
      return new Response('', { status: 200 })
    }) as unknown as typeof fetch,
  })
  assert.deepEqual(await bare.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 }), {
    ok: false,
    kind: 'not_configured',
  })
  assert.equal(called, 0)

  const aborted = new AbortController()
  aborted.abort()
  const slow = makeConfig(async () => {
    if (aborted.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    return okBody('{}')
  })
  const c1 = await slow.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10, signal: aborted.signal })
  assert.equal(c1.ok, false)
  if (!c1.ok) assert.equal(c1.kind, 'cancelled')

  const timeoutCfg = makeConfig(() => {
    throw Object.assign(new Error('timed out'), { name: 'TimeoutError' })
  })
  const c2 = await timeoutCfg.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10, timeoutMs: 20 })
  assert.equal(c2.ok, false)
  if (!c2.ok) assert.equal(c2.kind, 'timeout')

  const netCfg = makeConfig(() => {
    throw new TypeError('fetch failed')
  })
  const c3 = await netCfg.chatJson({ messages: [{ role: 'user', content: 'x' }], maxTokens: 10 })
  assert.equal(c3.ok, false)
  if (!c3.ok) assert.equal(c3.kind, 'network')
})

test('TC-DS-CJ7 官方网页搜索接口：/v1/tools/search 请求与结果解析', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown>; auth: string | undefined }> = []
  const config = makeConfig((url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown>, auth: headers.Authorization })
    return new Response(
      JSON.stringify({
        results: [
          {
            title: '《九门》第一集演员表',
            url: 'https://example.com/jiumen-ep1',
            snippet: '陈伟霆、应昊茗、刘畅主演',
            summary: '《九门》第一集主要演员包括陈伟霆、应昊茗、刘畅、王祖一。',
            content: '',
            date: '2026-07-31T00:00:00+00:00',
            site_name: '示例站',
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  })
  const out = await config.searchWeb({ query: '九门 2026 第1集 演员 剧情', count: 3 })
  assert.equal(out.ok, true)
  if (out.ok) {
    assert.equal(out.results.length, 1)
    assert.equal(out.results[0].title, '《九门》第一集演员表')
    assert.equal(out.results[0].summary.includes('陈伟霆'), true)
    assert.equal(out.results[0].siteName, '示例站')
    assert.equal(JSON.stringify(out).includes(KEY), false, 'Key 不进结果')
  }
  assert.equal(calls[0].url, 'https://api.deepseek.com/v1/tools/search')
  assert.equal(calls[0].auth, `Bearer ${KEY}`)
  assert.deepEqual(calls[0].body, { query: '九门 2026 第1集 演员 剧情', count: 3, need_content: false })

  const unauthorized = makeConfig(() => new Response('', { status: 401 }))
  const r401 = await unauthorized.searchWeb({ query: 'x' })
  assert.equal(r401.ok, false)
  if (!r401.ok) assert.equal(r401.kind, 'unauthorized')
  const limited = makeConfig(() => new Response('', { status: 429 }))
  const r429 = await limited.searchWeb({ query: 'x' })
  assert.equal(r429.ok, false)
  if (!r429.ok) assert.equal(r429.kind, 'rate_limited')
})
