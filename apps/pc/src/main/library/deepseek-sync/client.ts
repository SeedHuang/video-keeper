import type { ChatJsonOutcome, DeepSeekConfig } from '../../config/deepseek.ts'

export const MIN_INTERVAL_MS = 1200
export const BACKOFF_MS = [2000, 5000] as const
export const MAX_ATTEMPTS = 3
export const RETRY_AFTER_CAP_MS = 30_000

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export type ParsedOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; kind: 'unauthorized' | 'cancelled' | 'failed' | 'split' | 'limit' }

export interface BatchRequest {
  system: string
  user: string
  maxTokens: number
}

export interface ClientOptions {
  config: DeepSeekConfig
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  now?: () => number
  /** 本轮请求总次数上限；达到后不再派发，返回 limit */
  maxRequests?: number | null
}

/**
 * 同步专用客户端：单并发顺序调用（由调用方 await 保证）、最小请求间隔、429/5xx 重试、
 * 截断/非法 JSON 交给调用方拆批。所有等待均可被 AbortSignal 打断。
 */
export class DeepSeekClient {
  private readonly config: DeepSeekConfig
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  private readonly now: () => number
  private maxRequests: number | null
  private lastEndedAt = Number.NEGATIVE_INFINITY
  private requestCount = 0

  constructor(opts: ClientOptions) {
    this.config = opts.config
    this.sleep = opts.sleep ?? defaultSleep
    this.now = opts.now ?? Date.now
    this.maxRequests = opts.maxRequests ?? null
  }

  get requests(): number {
    return this.requestCount
  }

  /** 调整本轮请求次数上限并清零计数；传 null 表示不设限（服务共享 client 时由 run 生命周期设置/复原） */
  setMaxRequests(limit: number | null): void {
    this.maxRequests = limit
    this.requestCount = 0
  }

  private async single(req: BatchRequest, signal: AbortSignal): Promise<ChatJsonOutcome> {
    if (signal.aborted) return { ok: false, kind: 'cancelled', message: '已取消' }
    const wait = MIN_INTERVAL_MS - (this.now() - this.lastEndedAt)
    if (Number.isFinite(this.lastEndedAt) && wait > 0) {
      try {
        await this.sleep(wait, signal)
      } catch {
        return { ok: false, kind: 'cancelled', message: '已取消' }
      }
    }
    if (signal.aborted) return { ok: false, kind: 'cancelled', message: '已取消' }
    this.requestCount += 1
    const out = await this.config.chatJson({
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
      ],
      maxTokens: req.maxTokens,
      signal,
    })
    this.lastEndedAt = this.now()
    return out
  }

  /** 单批请求 + 重试 + 解析校验；返回 split 时调用方按拆半规则递归 */
  async requestParsed<T>(
    req: BatchRequest,
    parse: (content: string) => { ok: true; value: T } | { ok: false },
    signal: AbortSignal,
  ): Promise<ParsedOutcome<T>> {
    let parseFailures = 0
    // 末次响应是否为解析失败：重试耗尽后据此决定拆半而非标失败
    let lastParseFailed = false
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      if (this.maxRequests !== null && this.requestCount >= this.maxRequests) return { ok: false, kind: 'limit' }
      const out = await this.single(req, signal)
      if (signal.aborted || (!out.ok && out.kind === 'cancelled')) return { ok: false, kind: 'cancelled' }
      if (!out.ok && (out.kind === 'unauthorized' || out.kind === 'not_configured')) {
        return { ok: false, kind: 'unauthorized' }
      }
      if (out.ok) {
        if (out.finishReason === 'length') return { ok: false, kind: 'split' }
        const parsed = parse(out.content)
        if (parsed.ok) return { ok: true, value: parsed.value }
        parseFailures += 1
        if (parseFailures >= 2) return { ok: false, kind: 'split' }
        lastParseFailed = true
        continue
      }
      lastParseFailed = false
      if (out.kind === 'rate_limited') {
        if (attempt >= MAX_ATTEMPTS) return { ok: false, kind: 'failed' }
        const wait =
          out.retryAfterMs !== null
            ? Math.min(out.retryAfterMs, RETRY_AFTER_CAP_MS)
            : BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]
        try {
          await this.sleep(wait, signal)
        } catch {
          return { ok: false, kind: 'cancelled' }
        }
        continue
      }
      // http / network / timeout
      if (attempt >= MAX_ATTEMPTS) return { ok: false, kind: 'failed' }
      try {
        await this.sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)], signal)
      } catch {
        return { ok: false, kind: 'cancelled' }
      }
    }
    return { ok: false, kind: lastParseFailed ? 'split' : 'failed' }
  }
}
