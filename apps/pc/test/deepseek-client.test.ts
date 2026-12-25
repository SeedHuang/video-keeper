import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DeepSeekConfig } from '../src/main/config/deepseek.ts'
import { BACKOFF_MS, DeepSeekClient, MIN_INTERVAL_MS } from '../src/main/library/deepseek-sync/client.ts'

function setup(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const config = new DeepSeekConfig({
    dir: mkdtempSync(join(tmpdir(), 'keeper-dsclient-')),
    cipher: null,
    fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => handler(String(input), init)) as unknown as typeof fetch,
  })
  config.update({ apiKey: 'sk-client-001' })
  const sleeps: number[] = []
  let clock = 0
  const client = new DeepSeekClient({
    config,
    now: () => clock,
    sleep: async (ms: number) => {
      sleeps.push(ms)
      clock += ms
    },
  })
  return { client, sleeps }
}

const chat = (content: string, finish = 'stop') =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

const parseOk = (content: string) =>
  content === '""' ? ({ ok: false } as const) : ({ ok: true, value: content } as const)

const req = { system: 's', user: 'x', maxTokens: 10 }

test('TC-DS-CL1 并发串行 + 请求间隔 ≥1200ms', async () => {
  const { client, sleeps } = setup(() => chat('"ok"'))
  const r1 = await client.requestParsed(req, parseOk, new AbortController().signal)
  const r2 = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  assert.equal(client.requests, 2)
  assert.ok(sleeps.some((ms) => ms >= MIN_INTERVAL_MS), '第二个请求前等待最小间隔')
})

test('TC-DS-CL1b maxRequests 达上限返回 limit 且不再发请求', async () => {
  let calls = 0
  const config = new DeepSeekConfig({
    dir: mkdtempSync(join(tmpdir(), 'keeper-dsclient-')),
    cipher: null,
    fetchImpl: (async () => {
      calls += 1
      return chat('"ok"')
    }) as unknown as typeof fetch,
  })
  config.update({ apiKey: 'sk-client-001' })
  const client = new DeepSeekClient({ config, now: () => 0, sleep: async () => {}, maxRequests: 1 })
  const first = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.equal(first.ok, true)
  const second = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(second, { ok: false, kind: 'limit' })
  assert.equal(calls, 1)
})

test('TC-DS-CL2 5xx 最多 3 次尝试，退避 2000 → 5000', async () => {
  let calls = 0
  const { client, sleeps } = setup(() => {
    calls += 1
    return new Response('', { status: 500 })
  })
  const r = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(r, { ok: false, kind: 'failed' })
  assert.equal(calls, 3)
  assert.ok(sleeps.includes(BACKOFF_MS[0]))
  assert.ok(sleeps.includes(BACKOFF_MS[1]))
})

test('TC-DS-CL3 429 优先 Retry-After 且封顶 30s', async () => {
  let calls = 0
  const { client, sleeps } = setup(() => {
    calls += 1
    if (calls === 1) return new Response('', { status: 429, headers: { 'retry-after': '5' } })
    return chat('"ok"')
  })
  const r = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.equal(r.ok, true)
  assert.ok(sleeps.includes(5000))

  let calls2 = 0
  const capped = setup(() => {
    calls2 += 1
    if (calls2 === 1) return new Response('', { status: 429, headers: { 'retry-after': '999' } })
    return chat('"ok"')
  })
  await capped.client.requestParsed(req, parseOk, new AbortController().signal)
  assert.ok(capped.sleeps.some((ms) => ms === 30_000), 'Retry-After 封顶 30 秒')
})

test('TC-DS-CL4 截断直接返回 split 不重试；非截断非法 JSON 重试 1 次后 split', async () => {
  let calls = 0
  const trunc = setup(() => {
    calls += 1
    return chat('{"items":[', 'length')
  })
  const r1 = await trunc.client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(r1, { ok: false, kind: 'split' })
  assert.equal(calls, 1, '截断不原批重试')

  let badCalls = 0
  const bad = setup(() => {
    badCalls += 1
    return chat('""')
  })
  const r2 = await bad.client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(r2, { ok: false, kind: 'split' })
  assert.equal(badCalls, 2, '非法 JSON 原批重试 1 次后拆半')
})

test('TC-DS-CL5 401 立即停止；退避中取消立刻返回 cancelled', async () => {
  let calls = 0
  const unauth = setup(() => {
    calls += 1
    return new Response('', { status: 401 })
  })
  assert.deepEqual(await unauth.client.requestParsed(req, parseOk, new AbortController().signal), {
    ok: false,
    kind: 'unauthorized',
  })
  assert.equal(calls, 1)

  const controller = new AbortController()
  const config = new DeepSeekConfig({
    dir: mkdtempSync(join(tmpdir(), 'keeper-dsclient-')),
    cipher: null,
    fetchImpl: (async () => new Response('', { status: 500 })) as unknown as typeof fetch,
  })
  config.update({ apiKey: 'sk-client-001' })
  const cancelClient = new DeepSeekClient({
    config,
    now: () => 0,
    sleep: (ms, signal) =>
      new Promise((_resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 0)
        timer.unref?.()
        const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        if (signal?.aborted) onAbort()
        else signal?.addEventListener('abort', onAbort, { once: true })
        controller.signal.addEventListener('abort', () => onAbort(), { once: true })
        if (ms > 100_000) throw new Error('unexpected wait')
      }),
  })
  const pending = cancelClient.requestParsed(req, parseOk, controller.signal)
  setTimeout(() => controller.abort(), 5)
  const r = await pending
  assert.deepEqual(r, { ok: false, kind: 'cancelled' })
})

test('TC-DS-CL6 两次 5xx 后第三次响应非法 JSON：重试耗尽仍返回 split', async () => {
  let calls = 0
  const { client, sleeps } = setup(() => {
    calls += 1
    if (calls <= 2) return new Response('', { status: 500 })
    return chat('""')
  })
  const r = await client.requestParsed(req, parseOk, new AbortController().signal)
  assert.deepEqual(r, { ok: false, kind: 'split' })
  assert.equal(calls, 3)
  assert.ok(sleeps.includes(BACKOFF_MS[0]))
  assert.ok(sleeps.includes(BACKOFF_MS[1]))
})
