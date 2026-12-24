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

type LogLine = { method: string; path: string; status: number; error?: string }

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
    assert.deepEqual(Object.keys(res.body).sort(), ['durationMs', 'finalUrl', 'ok', 'queuedMs', 'result'])
    assert.deepEqual(res.body.result, preset, 'result 原样返回（中文与嵌套对象不被转义损坏）')
    assert.equal(res.body.finalUrl, sample.url)
    assert.equal(typeof res.body.durationMs, 'number')
    assert.ok((res.body.durationMs as number) >= 0)
    assert.equal(res.body.queuedMs, 0, '单请求无争用，queuedMs 为 0')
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
    assert.equal(res.body.ok, false)
    assert.equal(res.body.code, 'E_RENDER_BAD_REQUEST')
    assert.equal(res.body.queuedMs, 0, '未入队的失败体也带 queuedMs')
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

type Step = 'ok' | 'timeout' | 'blocked' | 'load-error' | 'eval-error'

function scriptedRenderer(steps: Step[], opts: { delayMs?: number } = {}) {
  const delayMs = opts.delayMs ?? 0
  const fake = fakeRenderer()
  let index = 0
  const started: number[] = []
  const ended: number[] = []
  let active = 0
  let maxActive = 0
  fake.load = async (url) => {
    const step = steps[Math.min(index, steps.length - 1)]
    index += 1
    fake.created += 1
    fake.loaded += 1
    started.push(Date.now())
    active += 1
    maxActive = Math.max(maxActive, active)
    try {
      if (step === 'timeout') {
        await new Promise((resolve) => setTimeout(resolve, 40))
        return { finalUrl: url, title: '豆瓣电影' }
      }
      if (step === 'blocked') return { finalUrl: 'https://sec.douban.com/c?r=1', title: '豆瓣' }
      if (step === 'load-error') throw new Error('net::ERR_NAME_NOT_RESOLVED')
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs))
      return { finalUrl: url, title: '豆瓣电影' }
    } finally {
      active -= 1
      ended.push(Date.now())
    }
  }
  fake.eval = async () => {
    if (steps[Math.min(index - 1, steps.length - 1)] === 'eval-error') throw new Error('script error')
    return { title: '肖申克的救赎' }
  }
  return { fake, started, ended, maxActive: () => maxActive }
}

test('P5.1 TC-B1-03 timeout code', async () => {
  const { fake } = scriptedRenderer(['timeout'])
  const bridge = await createRenderBridge({ renderer: fake, pageTimeoutMs: 20 })
  try {
    const res = await post(bridge.endpoint, { ...sample, wait: { selector: '#info', timeoutMs: 20 } }, bridge.token)
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, false, 'timeout code')
    assert.equal(res.body.code, 'E_RENDER_TIMEOUT')
    assert.match(String(res.body.message), /#info/)
    assert.equal(typeof res.body.queuedMs, 'number', 'timeout response has queuedMs')
    assert.deepEqual(
      Object.keys(res.body).sort(),
      ['code', 'finalUrl', 'message', 'ok', 'queuedMs', 'title'],
      '失败体键集与 spec §3.1 逐字一致（超时的 title 即使为空串也要在）',
    )
    assert.equal(res.body.title, '', '超时时拿不到 title，但键必须在')
    assert.equal(res.body.finalUrl, '', '超时时拿不到 finalUrl，但键必须在')
    assert.equal(fake.created, 1, 'dispose called once')
    assert.equal(fake.disposed, 1)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-04 queue continues after timeout', async () => {
  const { fake } = scriptedRenderer(['timeout', 'ok'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const first = await post(bridge.endpoint, { ...sample, wait: { selector: '#info', timeoutMs: 20 } }, bridge.token)
    const second = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(first.body.code, 'E_RENDER_TIMEOUT')
    assert.equal(second.body.ok, true, 'queue continues after timeout')
    assert.equal(typeof second.body.queuedMs, 'number', 'second request queuedMs valid')
    assert.equal(second.body.queuedMs, 0, '串行无争用不计排队时间')
    assert.equal(fake.created, 2, 'dispose balanced after timeout')
    assert.equal(fake.disposed, 2)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-05 blocked on sec domain', async () => {
  const { fake } = scriptedRenderer(['blocked'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const res = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(res.body.code, 'E_RENDER_BLOCKED', 'blocked on sec domain')
    assert.match(String(res.body.finalUrl), /^https:\/\/sec\./)
    assert.match(String(res.body.message), /人工验证/)
    assert.equal(fake.loaded, 1, 'no retry on blocked')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-05 normal domain is not blocked', async () => {
  const { fake } = scriptedRenderer(['ok'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const res = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(res.body.ok, true, '正常域不判 blocked')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-06 concurrency is one', async () => {
  const { fake, started, ended, maxActive } = scriptedRenderer(['ok', 'ok'], { delayMs: 30 })
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const [a, b] = await Promise.all([post(bridge.endpoint, sample, bridge.token), post(bridge.endpoint, sample, bridge.token)])
    assert.equal(a.body.ok, true)
    assert.equal(b.body.ok, true)
    assert.ok(started[1] >= ended[0], 'concurrency is one')
    assert.equal(maxActive(), 1, 'maxActive is one')
    // 到达顺序不定，只判「确实发生过排队」：谁先到谁的 queuedMs 为 0
    assert.ok(Math.max(a.body.queuedMs as number, b.body.queuedMs as number) > 0, '至少一个请求排过队')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-07 failed on navigation error', async () => {
  const { fake } = scriptedRenderer(['load-error', 'eval-error'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const first = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(first.body.code, 'E_RENDER_FAILED', 'failed on navigation error')
    const second = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(second.body.code, 'E_RENDER_FAILED', 'failed on script throw')
    assert.match(String(second.body.message), /script error/)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-07 dispose throw does not override render code', async () => {
  const renderer = fakeRenderer()
  const { lines, logger } = collector()
  renderer.eval = async () => {
    throw new Error('脚本解析失败')
  }
  renderer.dispose = async () => {
    throw new Error('窗口已崩溃')
  }
  const bridge = await createRenderBridge({ renderer, logger })
  try {
    const res = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(res.status, 200)
    assert.equal(res.body.code, 'E_RENDER_FAILED', 'dispose 抛错不覆盖渲染错误码')
    assert.match(String(res.body.message), /脚本解析失败/)
    assert.equal(lines.length, 1, '每个请求只记一行日志')
    assert.equal(lines[0].status, 200)
    assert.match(String(lines[0].error), /窗口已崩溃/, 'dispose 抛错只进日志')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-07 invalid request returns failure body', async () => {
  const renderer = fakeRenderer()
  const { lines, logger } = collector()
  const bridge = await createRenderBridge({ renderer, pageTimeoutMs: 1000, logger })
  try {
    const cases: Array<{ name: string; body: unknown }> = [
      { name: 'url 非 http', body: { ...sample, url: 'movie.douban.com/subject/1292052/' } },
      { name: 'wait.selector 为空', body: { ...sample, wait: { selector: '  ', timeoutMs: 20 } } },
      { name: 'wait.timeoutMs 超 pageTimeoutMs', body: { ...sample, wait: { selector: '#info', timeoutMs: 1001 } } },
      { name: 'wait.timeoutMs 非正', body: { ...sample, wait: { selector: '#info', timeoutMs: 0 } } },
      { name: 'script 为空', body: { ...sample, script: '' } },
    ]
    for (const item of cases) {
      const res = await post(bridge.endpoint, item.body, bridge.token)
      assert.equal(res.status, 400, item.name)
      assert.equal(res.body.ok, false, item.name)
      assert.equal(res.body.code, 'E_RENDER_BAD_REQUEST', item.name)
      assert.equal(res.body.queuedMs, 0, `${item.name}：未入队 queuedMs 为 0`)
      assert.equal(typeof res.body.message, 'string', item.name)
    }
    const badJson = await fetch(`${bridge.endpoint}/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bridge.token}` },
      body: '{',
    })
    assert.equal(badJson.status, 400, '坏 JSON 同样回失败体')
    const badBody = (await badJson.json()) as Record<string, unknown>
    assert.equal(badBody.ok, false)
    assert.equal(badBody.code, 'E_RENDER_BAD_REQUEST')
    assert.equal(badBody.queuedMs, 0)
    assert.equal(renderer.created, 0, '越界一律不新建窗口')
    assert.deepEqual(lines.at(-1), { method: 'POST', path: '/render', status: 400 })
  } finally {
    await bridge.close()
  }
})

