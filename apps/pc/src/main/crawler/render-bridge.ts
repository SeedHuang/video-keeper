import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * WHATWG / undici 的「bad port」名单：`fetch` 对落在这些端口上的请求直接抛 `bad port`。
 * sidecar 正是用 `fetch` 打桥（`http/server.ts` 的 `defaultFetchJson`），桥若被系统分到这些端口，
 * 每次渲染都会变成 `fetch failed`，所以在 listen 这一层就避开。
 */
const FETCH_BLOCKED_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110,
  111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061,
  6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
])

export function isFetchBlockedPort(port: number): boolean {
  return FETCH_BLOCKED_PORTS.has(port)
}

/** 挑一个 `fetch` 打得到的回环端口：端口是系统随机分的，撞上 bad port 就关掉重挑 */
async function listenOnFetchablePort(server: Server, host: string): Promise<AddressInfo> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await new Promise<void>((resolve) => server.listen(0, host, resolve))
    const address = server.address() as AddressInfo
    if (!isFetchBlockedPort(address.port)) return address
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  throw new Error('渲染桥挑不到 fetch 可用的回环端口')
}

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
  /** 单页上限：`wait.timeoutMs` 超过它一律 400（S-32），缺省 20s */
  pageTimeoutMs?: number
  scriptMaxBytes?: number
  /**
   * 注入点：日志只记 method/path/status；`error` 仅在 `dispose()` 自身抛错时出现，
   * 用来留痕又不覆盖本次渲染的结果码
   */
  logger?: (line: { method: string; path: string; status: number; error?: string }) => void
}

export interface RenderBridge {
  endpoint: string
  token: string
  /** 实际监听地址（`server.address().address`）：与 endpoint 不同源，endpoint 由 host 拼出 */
  address: string
  close(): Promise<void>
}

const LOOPBACK = '127.0.0.1'
/** 单页上限 20s（S-32） */
const DEFAULT_PAGE_TIMEOUT_MS = 20000
/** 整条分支（load + eval）的硬 deadline 余量：load 卡在 wait.timeoutMs 上时，eval 不再无限等 */
const DEADLINE_MARGIN_MS = 1000

type RenderFailureCode = 'E_RENDER_TIMEOUT' | 'E_RENDER_BLOCKED' | 'E_RENDER_FAILED'

type RenderOutcome =
  | { ok: true; result: unknown; finalUrl: string; title: string }
  | { ok: false; code: RenderFailureCode; message: string; finalUrl: string; title: string }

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

/** 超时只等 `timeoutMs`，到点回 null（不抛），让状态码走 `E_RENDER_TIMEOUT` */
function withTimeout<T>(task: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), timeoutMs)
    timer.unref?.()
    task.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

/** 挑战页判定看主机名前缀 `sec.`（S-12），与路径、协议无关 */
function isChallengeUrl(finalUrl: string): boolean {
  try {
    return new URL(finalUrl).hostname.startsWith('sec.')
  } catch {
    return false
  }
}

/**
 * 串行队列长度 1（S-13）：`tail` 链保证前一次 `finally`（含 dispose）之后才轮到下一次。
 * `tail` 吞掉失败，某次请求抛错不会把队列永久卡死。
 */
function createRenderQueue() {
  let tail: Promise<unknown> = Promise.resolve()
  return function enqueue<T>(task: () => Promise<T>): Promise<{ queuedMs: number; value: T }> {
    const queuedAt = Date.now()
    const run = tail.then(async () => {
      const queuedMs = Date.now() - queuedAt
      return { queuedMs, value: await task() }
    })
    tail = run.catch(() => undefined)
    return run
  }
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
  const pageTimeoutMs = opts.pageTimeoutMs ?? DEFAULT_PAGE_TIMEOUT_MS
  const bodyMaxBytes = scriptMaxBytes + 4096
  const log = opts.logger ?? (() => {})
  const renderer = opts.renderer
  const enqueue = createRenderQueue()

  const server = createServer((req, res) => {
    const method = req.method ?? ''
    const path = (req.url ?? '/').split('?')[0]
    // 日志一律在响应写出之后记：避免「日志说成功、客户端没收到」
    const reply = (status: number, body: unknown, error?: string): void => {
      try {
        if (send(res, status, body)) {
          log(error === undefined ? { method, path, status } : { method, path, status, error })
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
        reply(400, { ok: false, code: 'E_RENDER_BAD_REQUEST', message: messageOf(err), queuedMs: 0 })
        return
      }
      const url = typeof raw.url === 'string' ? raw.url : ''
      const waitRaw = raw.wait
      const wait = isRecord(waitRaw)
        ? { selector: String(waitRaw.selector ?? ''), timeoutMs: Number(waitRaw.timeoutMs ?? 0) }
        : { selector: '', timeoutMs: 0 }
      const script = typeof raw.script === 'string' ? raw.script : ''
      const invalid =
        !/^https?:\/\//.test(url)
          ? 'url 必须是 http / https'
          : wait.selector.trim() === ''
            ? 'wait.selector 不得为空'
            : !(wait.timeoutMs > 0) || wait.timeoutMs > pageTimeoutMs
              ? `wait.timeoutMs 必须在 1–${pageTimeoutMs} 之间`
              : script.trim() === ''
                ? 'script 不得为空'
                : Buffer.byteLength(script) > scriptMaxBytes
                  ? `script 不得超过 ${scriptMaxBytes} 字节`
                  : ''
      if (invalid !== '') {
        reply(400, { ok: false, code: 'E_RENDER_BAD_REQUEST', message: invalid, queuedMs: 0 })
        return
      }

      // startedAt 取入队前，durationMs 里扣掉 queuedMs：排队时间不算渲染耗时
      const startedAt = Date.now()
      // 一次卡死的 eval 会永久堵住串行队列与 sidecar 任务：整条分支（load + eval，dispose 前）再罩一层硬 deadline
      const hardDeadlineMs = pageTimeoutMs + DEADLINE_MARGIN_MS
      const { queuedMs, value } = await enqueue(async () => {
        // 用 holder 记 page：赋值发生在 renderOnce 闭包里，局部变量会被控制流分析收成 null
        const landed: { page: { finalUrl: string; title: string } | null } = { page: null }
        let outcome: RenderOutcome
        let disposeError: string | undefined
        const renderOnce = async (): Promise<RenderOutcome> => {
          landed.page = await withTimeout(renderer.load(url, wait), wait.timeoutMs)
          const page = landed.page
          if (page === null) {
            return {
              ok: false,
              code: 'E_RENDER_TIMEOUT',
              message: `等待 ${wait.selector} 超时（timeoutMs=${wait.timeoutMs}）`,
              finalUrl: '',
              title: '',
            }
          }
          if (isChallengeUrl(page.finalUrl)) {
            return {
              ok: false,
              code: 'E_RENDER_BLOCKED',
              message: '站点要求人工验证，已停止该任务',
              finalUrl: page.finalUrl,
              title: page.title,
            }
          }
          return { ok: true, result: await renderer.eval(script), finalUrl: page.finalUrl, title: page.title }
        }
        try {
          outcome = (await withTimeout(renderOnce(), hardDeadlineMs)) ?? {
            ok: false,
            code: 'E_RENDER_TIMEOUT',
            message: `整页处理超过硬上限（${hardDeadlineMs}ms）`,
            finalUrl: '',
            title: '',
          }
        } catch (err) {
          const page = landed.page
          // load 抛错时也带上落点 URL：挑战页不满足 wait.selector 会先超时，不能把「要人工验证」报成普通失败
          const thrownUrl = typeof (err as { finalUrl?: unknown }).finalUrl === 'string' ? String((err as { finalUrl?: string }).finalUrl) : ''
          const failedUrl = page === null ? thrownUrl : page.finalUrl
          const failedTitle = page === null ? '' : page.title
          outcome = isChallengeUrl(failedUrl)
            ? {
                ok: false,
                code: 'E_RENDER_BLOCKED',
                message: '站点要求人工验证，已停止该任务',
                finalUrl: failedUrl,
                title: failedTitle,
              }
            : { ok: false, code: 'E_RENDER_FAILED', message: messageOf(err), finalUrl: failedUrl, title: failedTitle }
        } finally {
          try {
            await renderer.dispose() // 每次 /render 新建，请求结束即销毁（S-14）
          } catch (err) {
            // 销毁自身抛错只留日志：不能覆盖本次的渲染结果与错误码
            disposeError = messageOf(err)
          }
        }
        return { outcome, disposeError }
      })

      const durationMs = Date.now() - startedAt - queuedMs
      reply(
        200,
        value.outcome.ok
          ? { ok: true, result: value.outcome.result, finalUrl: value.outcome.finalUrl, durationMs, queuedMs }
          : {
              ok: false,
              code: value.outcome.code,
              message: value.outcome.message,
              finalUrl: value.outcome.finalUrl,
              title: value.outcome.title,
              queuedMs,
            },
        value.disposeError,
      )
    })().catch((err: unknown) => {
      // 兜底：逃逸异常一律回 500，不能变成 unhandledRejection（Node 24 默认直接结束主进程）
      if (res.headersSent) return
      reply(500, { error: 'E_RENDER_FAILED', message: messageOf(err) })
    })
  })

  const address = await listenOnFetchablePort(server, host)
  return {
    endpoint: `http://${host}:${address.port}`,
    token,
    address: address.address,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        // 不等在途请求：一次卡在 wait.selector 的 /render 会让 server.close 干等满 20s，
        // 退出路径（stop）不能因此被拖住；先 close 停止 accept，再掐断已建的连接
        server.closeAllConnections?.()
      }),
  }
}
