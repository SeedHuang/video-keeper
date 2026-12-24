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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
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
  const token = opts.token ?? randomBytes(24).toString('hex')
  const host = opts.host ?? '127.0.0.1'
  const bodyMaxBytes = (opts.scriptMaxBytes ?? 65536) + 4096
  const log = opts.logger ?? (() => {})
  const renderer = opts.renderer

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
      let raw: Record<string, unknown>
      try {
        raw = await readJson(req, bodyMaxBytes)
      } catch (err) {
        log({ method, path, status: 400 })
        send(res, 400, { error: 'render_bad_request', message: messageOf(err) })
        return
      }
      const url = typeof raw.url === 'string' ? raw.url : ''
      const waitRaw = raw.wait
      const wait = isRecord(waitRaw)
        ? { selector: String(waitRaw.selector ?? ''), timeoutMs: Number(waitRaw.timeoutMs ?? 0) }
        : { selector: '', timeoutMs: 0 }
      const script = typeof raw.script === 'string' ? raw.script : ''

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
        log({ method, path, status: 500 })
        send(res, 500, { error: 'render_failed', message: messageOf(err) })
        return
      }
      log({ method, path, status: 200 })
      send(res, 200, {
        ok: true,
        result,
        finalUrl: page === null ? '' : page.finalUrl,
        durationMs: Date.now() - startedAt,
      })
    })()
  })

  await new Promise<void>((resolve) => server.listen(0, host, resolve))
  const port = (server.address() as AddressInfo).port
  return {
    endpoint: `http://${host}:${port}`,
    token,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
      }),
  }
}
