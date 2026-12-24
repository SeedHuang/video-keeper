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
  /** 缺省随机生成；只经 env 交给 sidecar，不落盘、不进日志 */
  token?: string
  host?: string
  pageTimeoutMs?: number
  scriptMaxBytes?: number
  /** 注入点：日志只记 method/path/status，不记 Authorization */
  logger?: (line: { method: string; path: string; status: number }) => void
}

export interface RenderBridge {
  endpoint: string
  token: string
  /** 实际监听地址（`server.address().address`）：与 endpoint 不同源，endpoint 由 host 拼出 */
  address: string
  close(): Promise<void>
}

const LOOPBACK = '127.0.0.1'

function jsonText(body: unknown): string | null {
  try {
    return JSON.stringify(body)
  } catch {
    return null
  }
}

/** 返回是否写出；`JSON.stringify` 失败（BigInt / 循环引用）回 false，由调用方降级成 500 */
function send(res: ServerResponse, status: number, body: unknown): boolean {
  const text = jsonText(body)
  if (text === null) return false
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) })
  res.end(text)
  return true
}

function isAuthorized(header: string | undefined, token: string): boolean {
  return token !== '' && header === `Bearer ${token}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function messageOf(err: unknown): string {
  try {
    return err instanceof Error ? err.message : String(err)
  } catch {
    return '未知错误'
  }
}

function readJson(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let tooLarge = false
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        tooLarge = true
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (tooLarge) {
        reject(new Error(`请求体超过 ${limit} 字节`))
        return
      }
      const text = Buffer.concat(chunks).toString('utf8')
      if (text === '') {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(text) as unknown
        resolve(isRecord(parsed) ? parsed : {})
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', (err) => reject(err))
  })
}

/**
 * 主进程渲染桥：只绑回环，只注册 `POST /render`（S-08）。
 * 每次请求由 `renderer` 新建一个隐藏窗口，`finally` 里销毁（S-14）。
 */
export async function createRenderBridge(opts: RenderBridgeOptions): Promise<RenderBridge> {
  const host = opts.host ?? LOOPBACK
  if (host !== LOOPBACK) {
    // 只允许回环：降低成 '0.0.0.0' 等于把渲染能力暴露到局域网
    throw new Error(`渲染桥只允许绑回环（loopback）地址 ${LOOPBACK}，收到 host=${host}`)
  }
  const token = opts.token ?? randomBytes(24).toString('hex')
  const scriptMaxBytes = opts.scriptMaxBytes ?? 65536
  const bodyMaxBytes = scriptMaxBytes + 4096
  const log = opts.logger ?? (() => {})
  const renderer = opts.renderer

  const server = createServer((req, res) => {
    const method = req.method ?? ''
    const path = (req.url ?? '/').split('?')[0]
    // 日志一律在响应写出之后记：避免「日志说成功、客户端没收到」
    const reply = (status: number, body: unknown): void => {
      try {
        if (send(res, status, body)) {
          log({ method, path, status })
          return
        }
        // 序列化失败（BigInt / 循环引用）降级成固定错误体，不静默当成功
        send(res, 500, { error: 'E_RENDER_FAILED', message: '响应体无法序列化' })
        log({ method, path, status: 500 })
      } catch {
        /* 连接已断：写不出去就不再抛，浏览器取消请求不该打崩主进程 */
      }
    }
    void (async () => {
      if (method !== 'POST' || path !== '/render') {
        reply(404, { error: 'not_found' })
        return
      }
      // 401 在 renderer.load 之前返回：鉴权失败一次渲染都不发起（S-09）
      if (!isAuthorized(req.headers.authorization, token)) {
        reply(401, { error: 'E_RENDER_UNAUTHORIZED' })
        return
      }
      let raw: Record<string, unknown>
      try {
        raw = await readJson(req, bodyMaxBytes)
      } catch (err) {
        reply(400, { error: 'E_RENDER_BAD_REQUEST', message: messageOf(err) })
        return
      }
      const url = typeof raw.url === 'string' ? raw.url : ''
      const waitRaw = raw.wait
      const wait = isRecord(waitRaw)
        ? { selector: String(waitRaw.selector ?? ''), timeoutMs: Number(waitRaw.timeoutMs ?? 0) }
        : { selector: '', timeoutMs: 0 }
      const script = typeof raw.script === 'string' ? raw.script : ''
      if (Buffer.byteLength(script) > scriptMaxBytes) {
        reply(400, { error: 'E_RENDER_BAD_REQUEST', message: `script 不得超过 ${scriptMaxBytes} 字节` })
        return
      }

      const startedAt = Date.now()
      let page: { finalUrl: string; title: string } | null = null
      let result: unknown = null
      try {
        try {
          page = await renderer.load(url, wait)
          result = await renderer.eval(script)
        } finally {
          await renderer.dispose() // 每次 /render 新建，请求结束即销毁（S-14）
        }
      } catch (err) {
        reply(500, { error: 'E_RENDER_FAILED', message: messageOf(err) })
        return
      }
      reply(200, {
        ok: true,
        result,
        finalUrl: page === null ? '' : page.finalUrl,
        durationMs: Date.now() - startedAt,
      })
    })().catch((err: unknown) => {
      // 兜底：逃逸异常一律回 500，不能变成 unhandledRejection（Node 24 默认直接结束主进程）
      if (res.headersSent) return
      reply(500, { error: 'E_RENDER_FAILED', message: messageOf(err) })
    })
  })

  await new Promise<void>((resolve) => server.listen(0, host, resolve))
  const address = server.address() as AddressInfo
  return {
    endpoint: `http://${host}:${address.port}`,
    token,
    address: address.address,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
      }),
  }
}
