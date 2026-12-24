import test from 'node:test'
import assert from 'node:assert/strict'
import { createRenderBridge, type Renderer } from '../src/main/crawler/render-bridge.ts'

interface Fake extends Renderer {
  created: number
  disposed: number
  loaded: number
}

const preset = {
  title: '肖申克的救赎',
  year: 1994,
  directors: [{ name: '弗兰克·德拉邦特', role: '导演' }],
}

function fakeRenderer(result: unknown = preset): Fake {
  const fake: Fake = {
    created: 0,
    disposed: 0,
    loaded: 0,
    async load(url) {
      fake.created += 1
      fake.loaded += 1
      return { finalUrl: url, title: '豆瓣电影' }
    },
    async eval() {
      return result
    },
    async dispose() {
      fake.disposed += 1
    },
  }
  return fake
}

type LogLine = { method: string; path: string; status: number }

function collector(): { lines: LogLine[]; logger: (line: LogLine) => void } {
  const lines: LogLine[] = []
  return { lines, logger: (line) => lines.push(line) }
}

async function post(endpoint: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token !== undefined) headers.authorization = `Bearer ${token}`
  const res = await fetch(`${endpoint}/render`, { method: 'POST', headers, body: JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>) }
}

const sample = {
  url: 'https://movie.douban.com/subject/1292052/',
  wait: { selector: '#info', timeoutMs: 20000 },
  script: '() => ({ ok: 1 })',
}

test('P5.1 TC-B1-01 render ok shape', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true)
    assert.deepEqual(Object.keys(res.body).sort(), ['durationMs', 'finalUrl', 'ok', 'result'])
    assert.deepEqual(res.body.result, preset, 'result 原样返回（中文与嵌套对象不被转义损坏）')
    assert.equal(res.body.finalUrl, sample.url)
    assert.equal(typeof res.body.durationMs, 'number')
    assert.ok((res.body.durationMs as number) >= 0)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-01 window per request', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    await post(bridge.endpoint, sample, bridge.token)
    assert.equal(renderer.created, 1, 'single request creates one window')
    assert.equal(renderer.disposed, 1, 'single request disposes one window')
    await post(bridge.endpoint, sample, bridge.token)
    assert.equal(renderer.created, 2, 'second request creates a new window')
    assert.equal(renderer.disposed, 2, 'second request disposes its window')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-01 unserializable result degrades to 500', async () => {
  const circular: Record<string, unknown> = { ...preset }
  circular.self = circular
  const renderer = fakeRenderer()
  const { lines, logger } = collector()
  let calls = 0
  renderer.eval = async () => {
    calls += 1
    return calls === 1 ? circular : preset
  }
  const bridge = await createRenderBridge({ renderer, logger })
  try {
    const bad = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(bad.status, 500, '循环引用不能当成功返回')
    assert.equal(bad.body.error, 'E_RENDER_FAILED')
    assert.equal(bad.body.ok, undefined, '不静默 result:null 当成功')
    assert.deepEqual(lines.at(-1), { method: 'POST', path: '/render', status: 500 }, '失败响应记 500，不记 200')
    assert.equal(renderer.disposed, 1, '序列化失败也要 dispose')

    const good = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(good.status, 200, '异常未逃逸，服务照常接下一个请求')
    assert.deepEqual(good.body.result, preset)
    assert.equal(renderer.disposed, 2)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-01 script over limit is 400', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(
      bridge.endpoint,
      { ...sample, script: `() => '${'x'.repeat(65536)}'` },
      bridge.token,
    )
    assert.equal(res.status, 400, 'script 超过 65536 字节回 400')
    assert.equal(res.body.error, 'E_RENDER_BAD_REQUEST')
    assert.equal(renderer.loaded, 0, '越界不新建窗口')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-08 binds loopback only', async () => {
  const bridge = await createRenderBridge({ renderer: fakeRenderer() })
  try {
    assert.match(bridge.endpoint, /^http:\/\/127\.0\.0\.1:\d+$/)
    // endpoint 是 host 拼出来的串，这里断言 socket 的实际监听地址，删掉 listen 的 host 就会变 '::'
    assert.equal(bridge.address, '127.0.0.1', 'socket actually bound to loopback')
    const res = await fetch(`${bridge.endpoint}/nope`, { method: 'POST' })
    assert.equal(res.status, 404, 'only POST /render is registered')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-08 rejects non-loopback host', async () => {
  await assert.rejects(
    () => createRenderBridge({ renderer: fakeRenderer(), host: '0.0.0.0' }),
    /loopback/,
    '非回环 host 必须拒绝',
  )
})

test('P5.1 TC-B1-08 empty configured token never authorizes', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer, token: '' })
  try {
    assert.match(bridge.endpoint, /^http:\/\/127\.0\.0\.1:\d+$/)
    const res = await post(bridge.endpoint, sample, '')
    assert.equal(res.status, 401)
    assert.equal(res.body.error, 'E_RENDER_UNAUTHORIZED')
    assert.equal(renderer.loaded, 0, 'no render when bridge token is empty')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-02 rejects missing token', async () => {
  const renderer = fakeRenderer()
  const { lines, logger } = collector()
  const bridge = await createRenderBridge({ renderer, logger })
  try {
    const res = await post(bridge.endpoint, sample)
    assert.equal(res.status, 401)
    assert.equal(res.body.error, 'E_RENDER_UNAUTHORIZED', 'rejects missing token')
    assert.equal(res.body.result, undefined)
    assert.equal(renderer.loaded, 0, 'no render on 401')
    assert.deepEqual(lines, [{ method: 'POST', path: '/render', status: 401 }], '日志只记 method/path/status')
    assert.equal(JSON.stringify(lines).includes(bridge.token), false, '日志不含 token 明文')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-02 rejects wrong token', async () => {
  const renderer = fakeRenderer()
  const { lines, logger } = collector()
  const bridge = await createRenderBridge({ renderer, logger })
  try {
    const res = await post(bridge.endpoint, sample, 'wrong')
    assert.equal(res.status, 401, 'rejects wrong token')
    assert.equal(res.body.error, 'E_RENDER_UNAUTHORIZED')
    assert.equal(renderer.loaded, 0, 'no render on 401')
    assert.equal(JSON.stringify(lines).includes('wrong'), false, '日志不含 Authorization 内容')
    assert.equal(JSON.stringify(lines).includes(bridge.token), false, '日志不含 token 明文')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-02 rejects empty token head', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(bridge.endpoint, sample, '')
    assert.equal(res.status, 401)
    assert.equal(res.body.error, 'E_RENDER_UNAUTHORIZED')
    assert.equal(renderer.loaded, 0, 'no render on empty bearer')
  } finally {
    await bridge.close()
  }
})
