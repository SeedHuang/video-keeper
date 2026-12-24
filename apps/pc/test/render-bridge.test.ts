import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRenderBridge, isFetchBlockedPort, type Renderer } from '../src/main/crawler/render-bridge.ts'
import { CrawlerSupervisor } from '../src/main/crawler/supervisor.ts'

/** 仓库根：本文件在 `apps/pc/test` 下，往上三层 */
const ROOT = resolve(import.meta.dirname, '../../..')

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
  url: 'https://movie.example.test/subject/1292052/',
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
    // `queuedMs` 是 `Date.now()` 差值：并发跑测时事件循环被占，单请求也可能记到 1–2ms
    assert.ok((res.body.queuedMs as number) < 50, '单请求排队时延可忽略')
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
    assert.equal(typeof res.body.queuedMs, 'number', '未入队的失败体也带 queuedMs')
    assert.ok((res.body.queuedMs as number) < 50, '未入队时排队时延可忽略')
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

test('P5.1 TC-B1-08 bridge port is fetchable', async () => {
  // 系统随机分端口，撞上 undici 的 bad port 时 sidecar 的 fetch 会直接抛 `bad port`；
  // 桥必须在 listen 层避开这些端口（否则每次渲染都变成 fetch failed）
  assert.equal(isFetchBlockedPort(6000), true, '已知 bad port 被识别')
  assert.equal(isFetchBlockedPort(19999), false, '普通端口不误判')
  const bridge = await createRenderBridge({ renderer: fakeRenderer() })
  try {
    const port = Number(new URL(bridge.endpoint).port)
    assert.equal(isFetchBlockedPort(port), false, '桥不绑 fetch 打不到的端口')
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
      if (step === 'blocked') return { finalUrl: 'https://sec.example.test/c?r=1', title: '豆瓣' }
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

test('P5.1 TC-B1-03 hung eval still times out', async () => {
  // eval 永不 settle：整条分支要有硬 deadline，否则一次卡死的脚本会永久堵住串行队列与 sidecar 任务
  const renderer = fakeRenderer()
  renderer.eval = () => new Promise<never>(() => {})
  const bridge = await createRenderBridge({ renderer, pageTimeoutMs: 100 })
  try {
    const at = Date.now()
    const res = await post(bridge.endpoint, { ...sample, wait: { selector: '#info', timeoutMs: 50 } }, bridge.token)
    const elapsed = Date.now() - at
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, false, 'hung eval still times out')
    assert.equal(res.body.code, 'E_RENDER_TIMEOUT')
    assert.deepEqual(
      Object.keys(res.body).sort(),
      ['code', 'finalUrl', 'message', 'ok', 'queuedMs', 'title'],
      '超时体键集与既有失败体一致',
    )
    assert.equal(res.body.finalUrl, '')
    assert.equal(res.body.title, '')
    assert.equal(renderer.disposed, 1, 'dispose called exactly once')
    assert.ok(elapsed < 3000, `必须在硬 deadline 内回包（实际 ${elapsed}ms）`)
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
    assert.ok((second.body.queuedMs as number) < 50, '串行时排队时延可忽略')
    assert.equal(fake.created, 2, 'dispose balanced after timeout')
    assert.equal(fake.disposed, 2)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-05 challenge page on load timeout is blocked', async () => {
  // 挑战页不会满足 wait.selector：load 会先超时。落点 URL 在 sec. 域时必须归「要人工验证」，不能报成普通失败
  const bridge = await createRenderBridge({
    renderer: {
      async load() {
        const error = new Error('等待 #info 超时') as Error & { finalUrl?: string }
        error.finalUrl = 'https://sec.example.test/c?r=1'
        throw error
      },
      async eval() {
        return null
      },
      async dispose() {},
    },
    pageTimeoutMs: 20,
  })
  try {
    const res = await post(bridge.endpoint, { ...sample, wait: { selector: '#info', timeoutMs: 20 } }, bridge.token)
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, false)
    assert.equal(res.body.code, 'E_RENDER_BLOCKED', 'challenge page on load timeout is blocked')
    assert.match(String(res.body.finalUrl), /^https:\/\/sec\./, '失败体带挑战页落点')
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
      { name: 'url 非 http', body: { ...sample, url: 'movie.example.test/subject/1292052/' } },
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
      assert.ok((res.body.queuedMs as number) < 50, `${item.name}：未入队排队时延可忽略`)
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
    assert.ok((badBody.queuedMs as number) < 50, '坏 JSON 的排队时延可忽略')
    assert.equal(renderer.created, 0, '越界一律不新建窗口')
    assert.deepEqual(lines.at(-1), { method: 'POST', path: '/render', status: 400 })
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-08 sidecar stdout is forwarded to logger', async () => {
  // sidecar 的运行日志（request / 任务失败）以前被握手读取器整段丢弃：任务卡住时无据可查
  const lines: string[] = []
  let child: ChildProcess | null = null
  const supervisor = new CrawlerSupervisor({
    dataRoot: 'C:\\tmp\\keeper-root',
    renderer: fakeRenderer(),
    // child 必须在 spawn 时创建：fakeChild() 用 queueMicrotask 抛握手行，提前建会赶在监听器之前发出
    spawn: () => {
      child = fakeChild()
      return child
    },
    fetchJson: async () => ({ status: 200, text: async () => '{}' }),
    onLog: (line) => lines.push(line),
  })
  try {
    await supervisor.start()
    const c = child as unknown as { stdout: EventEmitter; stderr: EventEmitter }
    c.stdout.emit('data', Buffer.from('[crawler:info] request {"method":"GET","path":"/overview","status":200}\n'))
    c.stderr.emit('data', Buffer.from('boom\n'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(
      lines.some((line) => line.includes('[crawler:info] request')),
      true,
      'sidecar stdout 握手后继续转发',
    )
    assert.equal(lines.some((line) => line.includes('stderr boom')), true, 'stderr 也转发')
  } finally {
    await supervisor.stop('interrupt')
  }
})

/** 假 sidecar：只发一行握手，不真起进程 */
function fakeChild(): ChildProcess {
  const child = new EventEmitter() as unknown as ChildProcess
  Object.assign(child, { stdout: new EventEmitter(), stderr: new EventEmitter() })
  queueMicrotask(() => {
    ;(child as unknown as { stdout: EventEmitter }).stdout.emit(
      'data',
      Buffer.from('{"ready":true,"port":7311,"token":"sidecar"}\n'),
    )
  })
  return child
}

function supervisorWith() {
  const captured = { env: [] as Record<string, string>[], args: [] as string[][] }
  const supervisor = new CrawlerSupervisor({
    dataRoot: 'C:\\tmp\\keeper-root',
    renderer: fakeRenderer(),
    spawn: (_cmd, args, env) => {
      captured.env.push(env)
      captured.args.push(args)
      return fakeChild()
    },
    // stop('continue') 会 POST /jobs/pause-all 与 /shutdown：注入 fake 免得打到真 7311
    fetchJson: async () => ({ status: 200, text: async () => '{}' }),
  })
  return { supervisor, captured }
}

test('P5.1 TC-B1-08 spawn env has render endpoint', async () => {
  const { supervisor, captured } = supervisorWith()
  try {
    await supervisor.start()
    const env = captured.env[0]
    assert.equal(typeof env.KEEPER_RENDER_ENDPOINT, 'string', 'spawn env has render endpoint')
    assert.match(env.KEEPER_RENDER_ENDPOINT, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.equal(typeof env.KEEPER_RENDER_TOKEN, 'string')
    assert.notEqual(env.KEEPER_RENDER_TOKEN, '')

    // env 里的地址与 token 就是桥自己的：拿 sidecar 的 token 去请求必须 401
    const res = await post(env.KEEPER_RENDER_ENDPOINT, sample, env.KEEPER_RENDER_TOKEN)
    assert.equal(res.status, 200, 'env endpoint 指向活着的桥')
    assert.equal(res.body.ok, true)
    const wrong = await post(env.KEEPER_RENDER_ENDPOINT, sample, 'sidecar')
    assert.equal(wrong.status, 401, 'env token 就是桥的 token')

    // token 只经 env 进 sidecar，不进 args、不进渲染层文件（S-09）
    assert.deepEqual(captured.args[0].slice(1), ['--root', 'C:\\tmp\\keeper-root'], 'args 只有脚本与 root')
    assert.match(captured.args[0][0], /apps[\\/]crawler[\\/]src[\\/]main\.ts$/)
    assert.equal(captured.args[0].includes(env.KEEPER_RENDER_TOKEN), false, 'token 不进 args')
    const rendererFiles = readFileSync(join(ROOT, 'apps', 'pc', 'src', 'renderer', 'pages', 'recipes', 'recipes.js'), 'utf8')
    assert.equal(rendererFiles.includes(env.KEEPER_RENDER_TOKEN), false, 'token not in renderer files')
    assert.equal(rendererFiles.includes('KEEPER_RENDER_TOKEN'), false)
  } finally {
    await supervisor.stop('interrupt')
  }
})

test('P5.1 TC-B1-08 stop closes render bridge (interrupt)', async () => {
  await assertBridgeClosedAfterStop('interrupt')
})

test('P5.1 TC-B1-08 stop continue closes render bridge', async () => {
  await assertBridgeClosedAfterStop('continue')
})

async function assertBridgeClosedAfterStop(choice: 'interrupt' | 'continue'): Promise<void> {
  const { supervisor, captured } = supervisorWith()
  let stopped = false
  try {
    await supervisor.start()
    const env = captured.env[0]
    assert.equal((await post(env.KEEPER_RENDER_ENDPOINT, sample, env.KEEPER_RENDER_TOKEN)).status, 200, '停之前桥可用')
    stopped = true
    await supervisor.stop(choice)
    assert.equal(supervisor.isUp(), false, 'stop 后不再算已起')
    // 桥真关了：端口不再接受连接（不只把字段置空）
    await assert.rejects(
      () => fetch(`${env.KEEPER_RENDER_ENDPOINT}/render`, { method: 'POST' }),
      `stop('${choice}') 后桥必须已关闭，不留孤儿服务`,
    )
  } finally {
    // 断言早早失败时也要收摊，否则桥的监听端口会让本进程挂住
    if (!stopped) await supervisor.stop('interrupt')
  }
}

test('P5.1 TC-B1-08 interrupt does not wait for in-flight render', async () => {
  let onLoad: () => void = () => {}
  const loadStarted = new Promise<void>((resolve) => {
    onLoad = resolve
  })
  const hanging = fakeRenderer()
  // 卡在 wait.selector 的渲染：load 永不 resolve（生产里要等满 wait.timeoutMs，最长 20s）
  hanging.load = () => {
    onLoad()
    return new Promise<never>(() => {})
  }
  const captured = { env: [] as Record<string, string>[] }
  const supervisor = new CrawlerSupervisor({
    dataRoot: 'C:\\tmp\\keeper-root',
    renderer: hanging,
    spawn: (_cmd, _args, env) => {
      captured.env.push(env)
      return fakeChild()
    },
  })
  await supervisor.start()
  const env = captured.env[0]
  // 不 await：请求一直挂在桥里，模拟「用户点立即停止时正在渲染」
  const inflight = post(env.KEEPER_RENDER_ENDPOINT, sample, env.KEEPER_RENDER_TOKEN).catch(() => null)
  await loadStarted
  const outcome = await Promise.race([
    supervisor.stop('interrupt').then(() => 'stopped' as const),
    new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 1000)),
  ])
  assert.equal(outcome, 'stopped', '「立即停止」不能等一次卡住的渲染收尾')
  assert.equal(supervisor.isUp(), false, 'stop 后不再算已起')
  await assert.rejects(
    () => fetch(`${env.KEEPER_RENDER_ENDPOINT}/render`, { method: 'POST' }),
    'stop 后桥必须已关闭',
  )
  await inflight
})

test('P5.1 TC-B1-08 token never logged', async () => {
  const lines: string[] = []
  const record = (...args: unknown[]): void => {
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg) ?? String(arg))).join(' '))
  }
  const names = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const
  const saved = names.map((name) => [name, console[name]] as const)

  let token = ''
  const { supervisor, captured } = supervisorWith()
  try {
    for (const [name] of saved) console[name] = record as typeof console.log
    await supervisor.start()
    token = captured.env[0].KEEPER_RENDER_TOKEN
    // 桥的两条主路径都跑一遍：401 与 200
    await post(captured.env[0].KEEPER_RENDER_ENDPOINT, sample)
    await post(captured.env[0].KEEPER_RENDER_ENDPOINT, sample, token)
  } finally {
    // stop 也在窥探窗口内：收摊路径同样不许打日志
    await supervisor.stop('interrupt')
    for (const [name, fn] of saved) console[name] = fn
  }
  assert.notEqual(token, '')
  assert.equal(lines.some((line) => line.includes(token)), false, 'token 不进任何日志')
  assert.equal(JSON.stringify(captured.env[0]).includes(token), true, 'token 只经 env 交给 sidecar')
})

