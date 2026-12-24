### Task 4: 渲染桥骨架与鉴权（B1）

**S**：S-08、S-09、S-14｜**TC**：TC-B1-01、TC-B1-02、TC-B1-08

**Files:**
- Create: `apps/pc/src/main/crawler/render-bridge.ts`
- Test: `apps/pc/test/render-bridge.test.ts`

**Interfaces:**
- Consumes: `node:http` 的 `createServer`、`node:crypto` 的 `randomBytes`、`node:net` 的 `AddressInfo`
- Produces: `interface Renderer { load(url: string, wait: { selector: string; timeoutMs: number }): Promise<{ finalUrl: string; title: string }>; eval(script: string): Promise<unknown>; dispose(): Promise<void> }`；`interface RenderBridgeOptions { renderer: Renderer; token?: string; host?: string; pageTimeoutMs?: number; scriptMaxBytes?: number; logger?: (line: { method: string; path: string; status: number }) => void }`；`interface RenderBridge { endpoint: string; token: string; close(): Promise<void> }`；`createRenderBridge(opts: RenderBridgeOptions): Promise<RenderBridge>`（前三项与 spec §3.1 逐字一致；`logger?` 为 TC-B1-02 要求的注入点）

- [ ] **Step 1: 写失败用例**（`apps/pc/test/render-bridge.test.ts` 新建）

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRenderBridge, type Renderer } from '../src/main/crawler/render-bridge.ts'

interface Fake extends Renderer {
  created: number
  disposed: number
  loaded: number
  logs: string[]
}

function fakeRenderer(result: unknown = { title: '肖申克的救赎', year: 1994 }): Fake {
  const fake: Fake = {
    created: 0,
    disposed: 0,
    loaded: 0,
    logs: [],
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

async function post(endpoint: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token !== undefined) headers.authorization = `Bearer ${token}`
  const res = await fetch(`${endpoint}/render`, { method: 'POST', headers, body: JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>) }
}

const sample = { url: 'https://movie.douban.com/subject/1292052/', wait: { selector: '#info', timeoutMs: 20000 }, script: '() => ({ ok: 1 })' }

test('P5.1 TC-B1-01 render ok shape', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true)
    assert.deepEqual(Object.keys(res.body).sort(), ['durationMs', 'finalUrl', 'ok', 'queuedMs', 'result'])
    assert.equal(typeof res.body.queuedMs, 'number')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-01 window per request', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    await post(bridge.endpoint, sample, bridge.token)
    await post(bridge.endpoint, sample, bridge.token)
    assert.equal(renderer.created, 2)
    assert.equal(renderer.disposed, 2)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-01 binds loopback only', async () => {
  const bridge = await createRenderBridge({ renderer: fakeRenderer() })
  try {
    assert.match(bridge.endpoint, /^http:\/\/127\.0\.0\.1:\d+$/)
    const res = await fetch(`${bridge.endpoint}/nope`, { method: 'POST' })
    assert.equal(res.status, 404)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-02 rejects missing token', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(bridge.endpoint, sample)
    assert.equal(res.status, 401)
    assert.equal(res.body.error, 'E_RENDER_UNAUTHORIZED', 'rejects missing token')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-02 rejects wrong token', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(bridge.endpoint, sample, 'wrong')
    assert.equal(res.status, 401, 'rejects wrong token')
    assert.equal(renderer.loaded, 0, 'no render on 401')
    assert.equal(res.body.result, undefined)
  } finally {
    await bridge.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → 期望 `FAIL`（非 0）：`../src/main/crawler/render-bridge.ts` 不存在，报 `ERR_MODULE_NOT_FOUND`，`# fail 5`。

- [ ] **Step 3: 最小实现**

```ts
// apps/pc/src/main/crawler/render-bridge.ts
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Renderer {
  load(url: string, wait: { selector: string; timeoutMs: number }): Promise<{ finalUrl: string; title: string }>
  eval(script: string): Promise<unknown>
  dispose(): Promise<void>
}

export interface RenderBridgeOptions {
  renderer: Renderer
  token?: string
  host?: string
  pageTimeoutMs?: number
  scriptMaxBytes?: number
  logger?: (line: { method: string; path: string; status: number }) => void
}

export interface RenderBridge {
  endpoint: string
  token: string
  close(): Promise<void>
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}

function isAuthorized(header: string | undefined, token: string): boolean {
  return token !== '' && header === `Bearer ${token}`
}

export async function createRenderBridge(opts: RenderBridgeOptions): Promise<RenderBridge> {
  const token = opts.token ?? randomBytes(24).toString('hex')
  const host = opts.host ?? '127.0.0.1'
  const pageTimeoutMs = opts.pageTimeoutMs ?? 20000
  const scriptMaxBytes = opts.scriptMaxBytes ?? 65536
  const log = opts.logger ?? (() => {})

  const server = createServer((req, res) => {
    const method = req.method ?? ''
    const path = (req.url ?? '/').split('?')[0]
    void (async () => {
      if (method !== 'POST' || path !== '/render') {
        log({ method, path, status: 404 })
        send(res, 404, { error: 'not_found' })
        return
      }
      // 401 在 renderer.load 之前返回：鉴权失败一次渲染都不发起（S-09）
      if (!isAuthorized(req.headers.authorization, token)) {
        log({ method, path, status: 401 })
        send(res, 401, { error: 'E_RENDER_UNAUTHORIZED' })
        return
      }
      // 队列与结果组装在 Task 5 补；此步只打通路径与鉴权
      log({ method, path, status: 200 })
      send(res, 200, { ok: true, result: null, finalUrl: '', durationMs: 0, queuedMs: 0 })
    })()
  })

  await new Promise<void>((resolve) => server.listen(0, host, resolve))
  const port = (server.address() as AddressInfo).port
  return {
    endpoint: `http://${host}:${port}`,
    token,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/src/main/crawler/render-bridge.ts apps/pc/test/render-bridge.test.ts; git commit -m "feat(p5.1): 渲染桥回环服务与一次性 token 鉴权"`。


