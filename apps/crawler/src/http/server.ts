import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { DatabaseSync } from 'node:sqlite'
import { createLogger, createToken, isAuthorized } from './auth.ts'
import { healthRoute } from './routes/health.ts'
import { shutdownRoute } from './routes/shutdown.ts'
import { jobRoutes } from './routes/jobs.ts'
import { resultRoutes } from './routes/results.ts'
import { sourceRoutes } from './routes/sources.ts'
import { subtitleJobRoutes } from './routes/subtitle-jobs.ts'
import { validateRoute } from './routes/validate.ts'
import type { Ctx, EngineDeps, HttpReply, Route, SidecarLogger } from './types.ts'
import { SHUTDOWN_TIMEOUT_MS } from '../lifecycle.ts'
import { DraftStore } from '../draft/store.ts'
import { DRY_RUN_TIMEOUT_MS, type FetchLike } from '../engine/runner.ts'
import { createRender, type BrowserEngineDeps, type RenderLike } from '../engine/browser.ts'
import { listCandidates } from '../match/match.ts'

export const SIDECAR_VERSION = '0.0.0'
export const SIDECAR_HOST = '127.0.0.1'

export interface SidecarOptions {
  db: DatabaseSync
  /** `library.db`：只读 `library_ip` 做匹配、B3 写字幕物料；没接时匹配候选恒空 */
  libraryDb?: DatabaseSync
  token?: string
  version?: string
  logger?: SidecarLogger
  now?: () => number
  /** `POST /shutdown` 的收摊上限，默认 5000ms */
  shutdownTimeoutMs?: number
  onShutdown?: (info: { elapsedMs: number; timedOut: boolean }) => void
  routes?: Route[]
  /** 以下四项都可注入：测试不真出网、不真等延迟 */
  fetch?: FetchLike
  sleep?: (ms: number) => Promise<void>
  dryRunTimeoutMs?: number
  /** browser 配方的渲染通道：不注入时按 `KEEPER_RENDER_ENDPOINT` / `KEEPER_RENDER_TOKEN` 打主进程渲染桥 */
  render?: RenderLike
  /** 字幕离线模拟源；缺省读环境变量 KEEPER_SUBTITLE_MOCK=1 */
  subtitleMock?: boolean
}

export interface Sidecar {
  server: Server
  host: string
  port: number
  token: string
  /** 收摊完成后 resolve 为耗时；未触发 `shutdown` 时一直是 pending */
  closed: Promise<{ elapsedMs: number }>
  close: () => Promise<{ elapsedMs: number }>
}

function matchPath(pattern: string, pathname: string): Record<string, string> | null {
  const want = pattern.split('/')
  const got = pathname.split('/')
  if (want.length !== got.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < want.length; i += 1) {
    const w = want[i]
    const g = got[i]
    if (w.startsWith(':')) {
      params[w.slice(1)] = decodeURIComponent(g)
      continue
    }
    if (w !== g) return null
  }
  return params
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer))
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (raw === '') return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body ?? {})
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

const defaultFetch: FetchLike = async (url) => {
  const res = await fetch(url)
  return { status: res.status, text: () => res.text() }
}

/** 打渲染桥的出网点也必须有上限：一次不回收的渲染会把 sidecar 的任务与队列一起挂住 */
export const RENDER_FETCH_MARGIN_MS = 5000
/** 请求体里取不到 `wait.timeoutMs` 时的默认上限（20s 单页 + 余量） */
export const DEFAULT_RENDER_FETCH_TIMEOUT_MS = 25000

/** 从发往桥的请求体里取「请求预算」：拿不到就返回 null，由调用方退回默认上限 */
function renderBudgetOf(body: string): number | null {
  try {
    const parsed = JSON.parse(body) as { wait?: { timeoutMs?: unknown } }
    const wait = parsed.wait
    const timeoutMs = typeof wait === 'object' && wait !== null ? wait.timeoutMs : undefined
    return typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : null
  } catch {
    return null
  }
}

/** 默认出网点的构造函数：`marginMs` 只给用例缩短等待，生产恒用 `RENDER_FETCH_MARGIN_MS` */
export function createRenderFetchJson(marginMs = RENDER_FETCH_MARGIN_MS): BrowserEngineDeps['fetchJson'] {
  return async (url, init) => {
    const budget = renderBudgetOf(init.body)
    const timeoutMs = budget === null ? DEFAULT_RENDER_FETCH_TIMEOUT_MS : budget + marginMs
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
    return { status: res.status, text: () => res.text() }
  }
}

/** 打渲染桥的默认出网点：只注入进 `engine.render`，测试换成 fake 便不出网 */
const defaultFetchJson = createRenderFetchJson()

/** 起一个只绑 loopback 的 sidecar；端口由系统分配（`port: 0`） */
export async function createSidecar(opts: SidecarOptions): Promise<Sidecar> {
  const token = opts.token ?? createToken()
  const now = opts.now ?? (() => Date.now())
  const startedAt = now()
  const logger = opts.logger ?? createLogger()
  const shutdownTimeoutMs = opts.shutdownTimeoutMs ?? SHUTDOWN_TIMEOUT_MS
  // token 只活在主进程与 env（supervisor 注入），不落盘、不进日志
  const renderEndpoint = process.env.KEEPER_RENDER_ENDPOINT ?? ''
  const renderToken = process.env.KEEPER_RENDER_TOKEN ?? ''

  const engine: EngineDeps = {
    fetch: opts.fetch ?? defaultFetch,
    sleep: opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
    drafts: new DraftStore(now),
    dryRunTimeoutMs: opts.dryRunTimeoutMs ?? DRY_RUN_TIMEOUT_MS,
    candidates: opts.libraryDb ? () => listCandidates(opts.libraryDb as DatabaseSync) : () => [],
    render: opts.render ?? (renderEndpoint === '' ? undefined : createRender({ endpoint: renderEndpoint, token: renderToken, fetchJson: defaultFetchJson })),
  }

  let closing: Promise<{ elapsedMs: number }> | null = null
  let signalClosed: (info: { elapsedMs: number }) => void = () => {}
  const closed = new Promise<{ elapsedMs: number }>((resolve) => {
    signalClosed = resolve
  })

  const server: Server = createServer((req, res) => {
    void handle(req, res)
  })

  const stop = (): Promise<{ elapsedMs: number }> => {
    if (closing) return closing
    const t0 = now()
    closing = new Promise<{ elapsedMs: number }>((resolve) => {
      let settled = false
      let timer: NodeJS.Timeout | undefined
      const finish = (timedOut: boolean): void => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        const info = { elapsedMs: now() - t0 }
        logger.info('shutdown complete', { elapsedMs: info.elapsedMs, timedOut })
        resolve(info)
        signalClosed(info)
        opts.onShutdown?.({ ...info, timedOut })
      }
      timer = setTimeout(() => finish(true), shutdownTimeoutMs)
      timer.unref?.()
      if (!server.listening) {
        finish(false)
        return
      }
      server.close(() => finish(false))
    })
    return closing
  }

  const routes: Route[] = [
    ...(opts.routes ?? []),
    ...sourceRoutes(),
    validateRoute(engine),
    ...jobRoutes(engine),
    ...resultRoutes(),
    ...subtitleJobRoutes({ libraryDb: opts.libraryDb, fetch: opts.fetch, mock: opts.subtitleMock }),
    healthRoute(opts.version ?? SIDECAR_VERSION),
    shutdownRoute(() => void stop()),
  ]

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? 'GET'
    const url = new URL(req.url ?? '/', `http://${SIDECAR_HOST}`)
    let params: Record<string, string> | null = null
    const route = routes.find((r) => {
      if (r.method !== method) return false
      params = matchPath(r.path, url.pathname)
      return params !== null
    })

    if (!route) {
      logger.info('request', { method, path: url.pathname, status: 404 })
      send(res, 404, { error: 'not_found', message: `路由不存在：${method} ${url.pathname}` })
      return
    }

    if (route.auth !== false && !isAuthorized(req.headers.authorization, token)) {
      // 401 只回 error 一个字段；也不记 Authorization 头
      logger.warn('unauthorized', { method, path: url.pathname })
      send(res, 401, { error: 'unauthorized' })
      return
    }

    const ctx: Ctx = {
      db: opts.db,
      now,
      startedAt,
      logger,
      params: params ?? {},
      query: url.searchParams,
      body: await readBody(req),
      token,
    }

    let reply: HttpReply
    try {
      reply = await route.handler(ctx)
    } catch (err) {
      logger.error('handler failed', { method, path: url.pathname, message: (err as Error).message })
      send(res, 500, { error: 'E_INTERNAL', message: (err as Error).message })
      return
    }

    logger.info('request', { method, path: url.pathname, status: reply.status })
    send(res, reply.status, reply.body)
    reply.after?.()
  }

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error): void => reject(err)
    server.once('error', onError)
    server.listen({ host: SIDECAR_HOST, port: 0 }, () => {
      server.off('error', onError)
      resolve()
    })
  })

  const address = server.address() as AddressInfo
  return {
    server,
    host: SIDECAR_HOST,
    port: address.port,
    token,
    closed,
    close: stop,
  }
}
