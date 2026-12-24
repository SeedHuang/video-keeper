import type { DatabaseSync } from 'node:sqlite'
import type { RenderLike } from '../engine/browser.ts'
import type { FetchLike } from '../engine/runner.ts'
import type { DraftStore } from '../draft/store.ts'
import type { MatchCandidate } from '../match/match.ts'

/** 可注入 logger：默认实现见 `createLogger`；测试注入内存实现以断言「token 不进日志」 */
export interface SidecarLogger {
  info(message: string, meta?: Record<string, unknown>): void
  warn(message: string, meta?: Record<string, unknown>): void
  error(message: string, meta?: Record<string, unknown>): void
}

/** 统一响应：`after` 在响应写出后执行（如 `/shutdown` 先回 202 再收摊） */
export interface HttpReply {
  status: number
  body: unknown
  after?: () => void
}

export interface Ctx {
  db: DatabaseSync
  now: () => number
  startedAt: number
  logger: SidecarLogger
  params: Record<string, string>
  query: URLSearchParams
  body: unknown
  token: string
}

export type Handler = (ctx: Ctx) => HttpReply | Promise<HttpReply>

export interface Route {
  method: string
  /** 以 `:` 开头的段是参数，如 `/jobs/:id/pause` */
  path: string
  /** 默认 true；只有 `GET /health` 关掉 */
  auth?: boolean
  handler: Handler
}

export const errorReply = (status: number, error: string, message: string, reason?: string): HttpReply => ({
  status,
  body: reason === undefined ? { error, message } : { error, message, reason },
})

/** 路由层可注入的执行依赖：假 fetch / 假 sleep / 假时钟都从这里进 */
export interface EngineDeps {
  fetch: FetchLike
  sleep: (ms: number) => Promise<void>
  drafts: DraftStore
  dryRunTimeoutMs: number
  /** 匹配候选（`library_ip`）：没接库时返回空数组，结果全留 `pending` */
  candidates: () => MatchCandidate[]
  /** browser 配方的渲染通道：没注入时走「E_RENDER_FAILED」 */
  render?: RenderLike
}
