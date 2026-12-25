import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import {
  DEEPSEEK_DIR_NAME,
  DEEPSEEK_FILE,
  DEFAULT_DEEPSEEK,
  DeepSeekConfig,
} from '../src/main/config/deepseek.ts'
import type { SafeStorageLike } from '../src/main/crawler/secrets.ts'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { startTestServer } from './helpers/server.ts'

const PLAIN_KEY = 'sk-test-ABCDEF123456'

function fakeCipher(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText) => Buffer.from(`enc:${plainText}`, 'utf8'),
    decryptString: (encrypted) => encrypted.toString('utf8').slice(4),
  }
}

type Reply = { status: number; body: Record<string, unknown>; text: string }
type Client = (
  method: string,
  path: string,
  opts?: { body?: unknown; auth?: boolean },
) => Promise<Reply>

function client(base: string, token: string): Client {
  return async (method, path, opts = {}) => {
    const headers: Record<string, string> = {}
    if (opts.auth !== false) headers['x-keeper-token'] = token
    if (opts.body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    })
    const text = await res.text()
    let body: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(text)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>
      }
    } catch {
      body = {}
    }
    return { status: res.status, body, text }
  }
}

function fetching(handler: (url: string, init?: RequestInit) => Response): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init)) as unknown as typeof fetch
}

function throwing(err: unknown): typeof fetch {
  return (async () => {
    throw err
  }) as unknown as typeof fetch
}

function captureConsole() {
  const lines: string[] = []
  const textOf = (value: unknown): string => {
    if (typeof value === 'string') return value
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  const original = { log: console.log, warn: console.warn, error: console.error, info: console.info }
  for (const key of ['log', 'warn', 'error', 'info'] as const) {
    console[key] = (...args: unknown[]) => {
      lines.push(args.map(textOf).join(' '))
    }
  }
  return {
    text: () => lines.join('\n'),
    restore: () => {
      console.log = original.log
      console.warn = original.warn
      console.error = original.error
      console.info = original.info
    },
  }
}

async function setup(
  opts: { cipher?: SafeStorageLike | null; fetchImpl?: typeof fetch; timeoutMs?: number; dir?: string } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'keeper-ds-root-'))
  const dir = opts.dir ?? mkdtempSync(join(tmpdir(), 'keeper-ds-store-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const session = issueSession(db, findAccount(db, 'admin')!.account_id, systemClock)
  const token = String(session.token)
  const servers: Array<{ close(): Promise<void> }> = []
  const boot = async (config: DeepSeekConfig) => {
    const server = await startTestServer({ root, db, deepseek: config })
    servers.push(server)
    const base = `http://127.0.0.1:${server.port}`
    return { base, call: client(base, token) }
  }
  const config = new DeepSeekConfig({
    dir,
    cipher: opts.cipher === undefined ? fakeCipher() : opts.cipher,
    fetchImpl: opts.fetchImpl,
    timeoutMs: opts.timeoutMs,
  })
  const main = await boot(config)
  return {
    root,
    dir,
    token,
    base: main.base,
    call: main.call,
    config,
    boot,
    close: async () => {
      for (const server of servers) await server.close()
      db.close()
    },
  }
}

test('TC-DS-STORE-01 默认 model / baseUrl、~/.Keeper/deepseek.json 落点、GET 只回五个字段', async () => {
  const ctx = await setup()
  try {
    assert.equal(DEEPSEEK_DIR_NAME, '.Keeper')
    assert.equal(DEEPSEEK_FILE, 'deepseek.json')
    assert.deepEqual(DEFAULT_DEEPSEEK, { model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' })

    const res = await ctx.call('GET', '/api/settings/deepseek')
    assert.equal(res.status, 200)
    assert.deepEqual(Object.keys(res.body).sort(), ['baseUrl', 'configured', 'defaults', 'model', 'persisted'])
    assert.equal(res.body.model, 'deepseek-flash')
    assert.equal(res.body.baseUrl, 'https://api.deepseek.com')
    assert.deepEqual(res.body.defaults, { model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' })
    assert.equal(res.body.configured, false)
    assert.equal(res.body.persisted, false)
    assert.equal('key' in res.body, false)
    assert.equal(existsSync(join(ctx.dir, 'deepseek.json')), false, '只读 GET 不落盘')
  } finally {
    await ctx.close()
  }
})

test('TC-DS-STORE-02 Key 经 safeStorage 加密落盘、文件无明文、重启后仍 configured', async () => {
  const ctx = await setup()
  try {
    const put = await ctx.call('PUT', '/api/settings/deepseek', { body: { apiKey: PLAIN_KEY } })
    assert.equal(put.status, 200)
    assert.equal(put.body.configured, true)
    assert.equal(put.body.persisted, true)
    assert.equal('key' in put.body, false)
    assert.equal(put.text.includes(PLAIN_KEY), false)

    const file = join(ctx.dir, 'deepseek.json')
    const raw = readFileSync(file, 'utf8')
    assert.equal(raw.includes(PLAIN_KEY), false, '落盘文件不得含明文 Key')
    const onDisk = JSON.parse(raw) as {
      version: number
      key: { encoding: string; value: string } | null
      model: string
      baseUrl: string
    }
    assert.equal(onDisk.version, 1)
    assert.ok(onDisk.key !== null, 'key 字段应存在')
    assert.equal(onDisk.key.encoding, 'safeStorage')
    const decoded = Buffer.from(onDisk.key.value, 'base64').toString('utf8')
    assert.equal(decoded, `enc:${PLAIN_KEY}`, 'key.value 应是 encryptString 结果的 base64')

    // 重启：同一 dir + 同一 cipher 新实例
    const restarted = new DeepSeekConfig({ dir: ctx.dir, cipher: fakeCipher() })
    const next = await ctx.boot(restarted)
    const get = await next.call('GET', '/api/settings/deepseek')
    assert.equal(get.status, 200)
    assert.equal(get.body.configured, true)
    assert.equal(get.body.persisted, true)
    assert.equal(get.text.includes(PLAIN_KEY), false)
  } finally {
    await ctx.close()
  }
})

test('TC-DS-STORE-03 PUT 校验失败 400 且不写入、空 / 空白 apiKey 不覆盖旧 Key', async () => {
  const ctx = await setup()
  try {
    const file = join(ctx.dir, 'deepseek.json')
    const invalid: Array<Record<string, unknown>> = [
      { model: '' },
      { model: '   ' },
      { model: 123 },
      { baseUrl: 'ftp://x' },
      { baseUrl: 'file:///c:/x' },
      { baseUrl: 'not-a-url' },
      { baseUrl: 123 },
      { apiKey: 123 },
      { apiKey: {} },
      { apiKey: [] },
    ]
    for (const patch of invalid) {
      const res = await ctx.call('PUT', '/api/settings/deepseek', { body: patch })
      assert.equal(res.status, 400, `patch ${JSON.stringify(patch)} 应 400`)
      assert.equal(res.body.error, 'bad_request')
      assert.equal(typeof res.body.message, 'string')
    }
    assert.equal(existsSync(file), false, '校验失败不写盘')

    const saved = await ctx.call('PUT', '/api/settings/deepseek', {
      body: { model: ' deepseek-chat ', baseUrl: 'https://api.deepseek.com/', apiKey: 'sk-old-000001' },
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.model, 'deepseek-chat')
    assert.equal(saved.body.baseUrl, 'https://api.deepseek.com')
    assert.equal(saved.body.configured, true)
    assert.equal(saved.body.persisted, true)
    const before = readFileSync(file, 'utf8')
    const beforeKey = (JSON.parse(before) as { key: { value: string } }).key.value

    for (const patch of invalid) {
      const res = await ctx.call('PUT', '/api/settings/deepseek', { body: patch })
      assert.equal(res.status, 400)
    }
    assert.equal(readFileSync(file, 'utf8'), before, '校验失败不得改动落盘文件')
    const afterFail = await ctx.call('GET', '/api/settings/deepseek')
    assert.equal(afterFail.body.model, 'deepseek-chat')
    assert.equal(afterFail.body.baseUrl, 'https://api.deepseek.com')
    assert.equal(afterFail.body.configured, true)

    for (const patch of [{}, { apiKey: '' }, { apiKey: '   ' }]) {
      const res = await ctx.call('PUT', '/api/settings/deepseek', { body: patch })
      assert.equal(res.status, 200)
      assert.equal(res.body.configured, true)
      assert.equal(res.body.persisted, true)
      assert.equal(res.body.model, 'deepseek-chat')
      assert.equal(res.body.baseUrl, 'https://api.deepseek.com')
    }
    const finalRaw = readFileSync(file, 'utf8')
    assert.equal(
      (JSON.parse(finalRaw) as { key: { value: string } }).key.value,
      beforeKey,
      '空 / 空白 apiKey 不覆盖旧 Key',
    )
  } finally {
    await ctx.close()
  }
})

test('TC-DS-STORE-04 safeStorage 不可用：persisted=false 且不落明文、重启后 configured=false', async () => {
  const ctx = await setup({ cipher: null })
  try {
    const put = await ctx.call('PUT', '/api/settings/deepseek', { body: { apiKey: 'sk-memory-only-1' } })
    assert.equal(put.status, 200)
    assert.equal(put.body.configured, true)
    assert.equal(put.body.persisted, false)
    assert.equal(put.text.includes('sk-memory-only-1'), false)

    const get = await ctx.call('GET', '/api/settings/deepseek')
    assert.equal(get.body.configured, true)
    assert.equal(get.body.persisted, false)

    const file = join(ctx.dir, 'deepseek.json')
    const raw = readFileSync(file, 'utf8')
    assert.equal(raw.includes('sk-memory-only-1'), false, '不得把明文 Key 写盘')
    assert.equal((JSON.parse(raw) as { key: unknown }).key, null)

    const restarted = new DeepSeekConfig({ dir: ctx.dir, cipher: null })
    const next = await ctx.boot(restarted)
    const get2 = await next.call('GET', '/api/settings/deepseek')
    assert.equal(get2.body.configured, false)
    assert.equal(get2.body.persisted, false)
    const testRes = await next.call('POST', '/api/settings/deepseek/test')
    assert.equal(testRes.status, 400)
    assert.equal(testRes.body.error, 'not_configured')
  } finally {
    await ctx.close()
  }

  const unavailable: SafeStorageLike = {
    isEncryptionAvailable: () => false,
    encryptString: () => {
      throw new Error('加密不可用')
    },
    decryptString: () => {
      throw new Error('加密不可用')
    },
  }
  const ctx2 = await setup({ cipher: unavailable })
  try {
    const put = await ctx2.call('PUT', '/api/settings/deepseek', { body: { apiKey: 'sk-memory-only-2' } })
    assert.equal(put.status, 200)
    assert.equal(put.body.configured, true)
    assert.equal(put.body.persisted, false)
    const raw = readFileSync(join(ctx2.dir, 'deepseek.json'), 'utf8')
    assert.equal(raw.includes('sk-memory-only-2'), false)
    assert.equal((JSON.parse(raw) as { key: unknown }).key, null)
  } finally {
    await ctx2.close()
  }
})

test('TC-DS-STORE-05 文件损坏回退默认并保留 .bak、无 .tmp 残留、四端点未登录 401', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-ds-corrupt-'))
  writeFileSync(join(dir, 'deepseek.json'), '{ not json', 'utf8')
  const ctx = await setup({ dir })
  try {
    const get = await ctx.call('GET', '/api/settings/deepseek')
    assert.equal(get.status, 200)
    assert.equal(get.body.model, 'deepseek-flash')
    assert.equal(get.body.baseUrl, 'https://api.deepseek.com')
    assert.equal(get.body.configured, false)
    assert.equal(get.body.persisted, false)

    const bak = join(dir, 'deepseek.json.bak')
    assert.equal(existsSync(bak), true, '坏文件应保留为 deepseek.json.bak')
    assert.equal(readFileSync(bak, 'utf8'), '{ not json')
    assert.equal(JSON.parse(readFileSync(join(dir, 'deepseek.json'), 'utf8')).model, 'deepseek-flash')

    for (const body of [{ model: 'deepseek-reasoner' }, { baseUrl: 'https://api.deepseek.com' }]) {
      const put = await ctx.call('PUT', '/api/settings/deepseek', { body })
      assert.equal(put.status, 200)
    }
    assert.deepEqual(
      readdirSync(dir).filter((name) => name.endsWith('.tmp')),
      [],
      '连续写入后不得残留临时文件',
    )

    const endpoints: Array<[string, string, unknown?]> = [
      ['GET', '/api/settings/deepseek'],
      ['PUT', '/api/settings/deepseek', {}],
      ['DELETE', '/api/settings/deepseek/key'],
      ['POST', '/api/settings/deepseek/test', {}],
    ]
    for (const [method, path, body] of endpoints) {
      const res = await ctx.call(method, path, { auth: false, body })
      assert.equal(res.status, 401, `${method} ${path} 未登录应 401`)
    }
  } finally {
    await ctx.close()
  }
})

test('TC-DS-STORE-06 DELETE key 清除后 configured=false、空 PUT 不改值、文件缺失仍幂等', async () => {
  const ctx = await setup()
  try {
    const file = join(ctx.dir, 'deepseek.json')
    const put = await ctx.call('PUT', '/api/settings/deepseek', {
      body: { apiKey: 'sk-clear-me', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1' },
    })
    assert.equal(put.status, 200)
    assert.equal(put.body.configured, true)
    assert.equal(put.body.persisted, true)
    const modelBefore = put.body.model
    const baseBefore = put.body.baseUrl

    const del = await ctx.call('DELETE', '/api/settings/deepseek/key')
    assert.equal(del.status, 200)
    assert.equal(del.body.configured, false)
    assert.equal(del.body.persisted, false)
    assert.equal(del.body.model, modelBefore)
    assert.equal(del.body.baseUrl, baseBefore)
    assert.deepEqual(Object.keys(del.body).sort(), ['baseUrl', 'configured', 'defaults', 'model', 'persisted'])

    assert.equal(existsSync(file), true, '清除 Key 不删配置文件')
    const onDisk = JSON.parse(readFileSync(file, 'utf8')) as { key: unknown; model: string; baseUrl: string }
    assert.equal(onDisk.key, null)
    assert.equal(onDisk.model, 'deepseek-chat')
    assert.equal(onDisk.baseUrl, 'https://api.deepseek.com/v1')

    const get = await ctx.call('GET', '/api/settings/deepseek')
    assert.equal(get.body.configured, false)
    assert.equal(get.body.persisted, false)

    const empty = await ctx.call('PUT', '/api/settings/deepseek', { body: {} })
    assert.equal(empty.status, 200)
    const after = await ctx.call('GET', '/api/settings/deepseek')
    assert.deepEqual(
      [after.body.model, after.body.baseUrl, after.body.configured],
      [modelBefore, baseBefore, false],
    )

    const testRes = await ctx.call('POST', '/api/settings/deepseek/test')
    assert.equal(testRes.status, 400)
    assert.equal(testRes.body.error, 'not_configured')

    rmSync(file, { force: true })
    const again = await ctx.call('DELETE', '/api/settings/deepseek/key')
    assert.equal(again.status, 200)
    assert.equal(again.body.configured, false)
  } finally {
    await ctx.close()
  }
})

test('TC-DS-TEST-01 已存 Key 调 GET {baseUrl}/models + Bearer，成功返回 ok 与 latencyMs', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const fetchImpl = fetching((url, init) => {
    calls.push({ url, init })
    return new Response('{"data":[]}', { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const ctx = await setup({ fetchImpl })
  try {
    const put = await ctx.call('PUT', '/api/settings/deepseek', { body: { apiKey: PLAIN_KEY } })
    assert.equal(put.status, 200)

    const res = await ctx.call('POST', '/api/settings/deepseek/test')
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true)
    assert.equal(typeof res.body.latencyMs, 'number')
    assert.ok((res.body.latencyMs as number) >= 0)
    assert.equal(res.text.includes(PLAIN_KEY), false)

    assert.equal(calls.length, 1)
    const call = calls[0]
    assert.equal(call.url, 'https://api.deepseek.com/models')
    assert.equal(call.url.endsWith('/models'), true)
    const headers = call.init?.headers as Record<string, string>
    assert.equal(headers.Authorization, `Bearer ${PLAIN_KEY}`)
    assert.equal(call.init?.method ?? 'GET', 'GET')
    assert.equal(call.init?.body, undefined, '连通测试不带 body，不消耗 token')
    assert.ok(call.init?.signal instanceof AbortSignal)
  } finally {
    await ctx.close()
  }
})

test('TC-DS-TEST-02 上游 401 / 403 → kind unauthorized，响应与日志不含 Key', async () => {
  for (const status of [401, 403]) {
    const captured = captureConsole()
    const ctx = await setup({ fetchImpl: fetching(() => new Response('', { status })) })
    try {
      await ctx.call('PUT', '/api/settings/deepseek', { body: { apiKey: PLAIN_KEY } })
      const res = await ctx.call('POST', '/api/settings/deepseek/test')
      assert.equal(res.status, 200)
      assert.equal(res.body.ok, false)
      assert.equal(res.body.kind, 'unauthorized')
      assert.equal(res.body.status, status)
      assert.equal(typeof res.body.message, 'string')
      assert.equal(res.text.includes(PLAIN_KEY), false)
      assert.equal(captured.text().includes(PLAIN_KEY), false, '日志不得含 Key 明文')
    } finally {
      captured.restore()
      await ctx.close()
    }
  }
})

test('TC-DS-TEST-03 网络不可达（fetchImpl 抛错）→ kind network、不带 status', async () => {
  const captured = captureConsole()
  const ctx = await setup({ fetchImpl: throwing(new TypeError('fetch failed')) })
  try {
    await ctx.call('PUT', '/api/settings/deepseek', { body: { apiKey: PLAIN_KEY } })
    const res = await ctx.call('POST', '/api/settings/deepseek/test')
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, false)
    assert.equal(res.body.kind, 'network')
    assert.equal('status' in res.body, false)
    assert.equal(typeof res.body.message, 'string')
    assert.equal(res.text.includes(PLAIN_KEY), false)
    assert.equal(captured.text().includes(PLAIN_KEY), false, '日志不得含 Key 明文')
  } finally {
    captured.restore()
    await ctx.close()
  }
})

test('TC-DS-TEST-04 超时（可注入 timeoutMs）→ kind timeout', async () => {
  for (const name of ['TimeoutError', 'AbortError']) {
    let sawSignal: AbortSignal | undefined
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      sawSignal = init?.signal ?? undefined
      throw Object.assign(new Error('timed out'), { name })
    }) as unknown as typeof fetch
    const ctx = await setup({ fetchImpl, timeoutMs: 50 })
    try {
      await ctx.call('PUT', '/api/settings/deepseek', { body: { apiKey: PLAIN_KEY } })
      const started = Date.now()
      const res = await ctx.call('POST', '/api/settings/deepseek/test')
      const elapsed = Date.now() - started
      assert.equal(res.status, 200)
      assert.equal(res.body.ok, false)
      assert.equal(res.body.kind, 'timeout')
      assert.equal(typeof res.body.message, 'string')
      assert.equal(res.text.includes(PLAIN_KEY), false)
      assert.ok(sawSignal instanceof AbortSignal)
      assert.ok(elapsed < 5000, '注入短超时，不真等 10 秒')
    } finally {
      await ctx.close()
    }
  }
})

test('TC-DS-TEST-05 上游 500 / 429 → kind http 带 status，四类失败文案互不相同', async () => {
  for (const status of [500, 429]) {
    const ctx = await setup({ fetchImpl: fetching(() => new Response('', { status })) })
    try {
      await ctx.call('PUT', '/api/settings/deepseek', { body: { apiKey: PLAIN_KEY } })
      const res = await ctx.call('POST', '/api/settings/deepseek/test')
      assert.equal(res.status, 200)
      assert.equal(res.body.ok, false)
      assert.equal(res.body.kind, 'http')
      assert.equal(res.body.status, status)
      assert.equal(typeof res.body.message, 'string')
      assert.equal(res.text.includes(PLAIN_KEY), false)
    } finally {
      await ctx.close()
    }
  }

  const scenarios: Array<{ kind: string; fetchImpl: typeof fetch }> = [
    { kind: 'unauthorized', fetchImpl: fetching(() => new Response('', { status: 401 })) },
    { kind: 'http', fetchImpl: fetching(() => new Response('', { status: 500 })) },
    {
      kind: 'timeout',
      fetchImpl: throwing(Object.assign(new Error('timed out'), { name: 'TimeoutError' })),
    },
    { kind: 'network', fetchImpl: throwing(new TypeError('fetch failed')) },
  ]
  const messages = new Set<string>()
  for (const scenario of scenarios) {
    const dir = mkdtempSync(join(tmpdir(), 'keeper-ds-msg-'))
    const config = new DeepSeekConfig({ dir, cipher: fakeCipher(), fetchImpl: scenario.fetchImpl })
    config.update({ apiKey: PLAIN_KEY })
    const out = await config.test()
    assert.equal(out.ok, false)
    if (!out.ok) {
      assert.equal(out.kind, scenario.kind)
      assert.equal(out.message.includes(PLAIN_KEY), false)
      messages.add(out.message)
    }
  }
  assert.equal(messages.size, 4, '四类失败文案应互不相同')
})

test('TC-DS-TEST-06 无 Key → 400 not_configured 且不调用 fetchImpl，未登录先 401', async () => {
  const calls: string[] = []
  const fetchImpl = fetching((url) => {
    calls.push(url)
    return new Response('', { status: 200 })
  })
  const ctx = await setup({ fetchImpl })
  try {
    const unauth = await ctx.call('POST', '/api/settings/deepseek/test', { auth: false })
    assert.equal(unauth.status, 401)

    const res = await ctx.call('POST', '/api/settings/deepseek/test')
    assert.equal(res.status, 400)
    assert.equal(res.body.error, 'not_configured')
    assert.equal(typeof res.body.message, 'string')
    assert.equal(calls.length, 0, '无 Key 不得发起上游请求')
  } finally {
    await ctx.close()
  }
})

test('TC-DS-TEST-07 带末尾 / 的 baseUrl 不拼出 //models', async () => {
  const calls: string[] = []
  const fetchImpl = fetching((url) => {
    calls.push(url)
    return new Response('', { status: 200 })
  })
  const ctx = await setup({ fetchImpl })
  try {
    const put = await ctx.call('PUT', '/api/settings/deepseek', {
      body: { apiKey: PLAIN_KEY, baseUrl: 'https://api.deepseek.com/' },
    })
    assert.equal(put.status, 200)
    assert.equal(put.body.baseUrl, 'https://api.deepseek.com')

    const res = await ctx.call('POST', '/api/settings/deepseek/test')
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true)
    assert.equal(calls[0], 'https://api.deepseek.com/models')
    assert.equal(calls[0].includes('//models'), false)

    const custom = await ctx.call('PUT', '/api/settings/deepseek', {
      body: { baseUrl: 'https://proxy.example.test/v1/' },
    })
    assert.equal(custom.status, 200)
    assert.equal(custom.body.baseUrl, 'https://proxy.example.test/v1')
    await ctx.call('POST', '/api/settings/deepseek/test')
    assert.equal(calls[1], 'https://proxy.example.test/v1/models')
  } finally {
    await ctx.close()
  }
})
