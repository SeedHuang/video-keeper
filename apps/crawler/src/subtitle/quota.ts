import type { DatabaseSync } from 'node:sqlite'

/** 配额账本只写 `crawl_meta` 的这两个键，不另建表（S-04） */
export const QUOTA_REMAINING_KEY = 'assrt.quota.remaining'
export const QUOTA_RESET_AT_KEY = 'assrt.quota.resetAt'
export const DEFAULT_LIMIT_PER_MIN = 5
export const DEFAULT_WINDOW_MS = 60000

export class QuotaExceededError extends Error {
  code = 'E_QUOTA_EXCEEDED'
  status = 429
  retryAfterMs: number

  constructor(retryAfterMs: number) {
    // 页面只展示「配额已用完，N 分钟后重试」，不暴露上游 30900（S-46）
    super('配额已用完，稍后自动重试')
    this.name = 'QuotaExceededError'
    this.retryAfterMs = Math.max(0, retryAfterMs)
  }
}

export interface QuotaSnapshot {
  remaining: number
  limitPerMin: number
  resetAt: number
}

export interface QuotaOptions {
  db: DatabaseSync
  now: () => number
  limitPerMin?: number
  windowMs?: number
  remainingKey?: string
  resetAtKey?: string
}

/**
 * 单令牌桶：5 枚 / 60 秒，`search` / `detail` / `download` 共用，并发 1（S-46）。
 * 余量与 `resetAt` 每次取用后写回 `crawl_meta`；重启读回续算，`resetAt <= now` 才开新窗（S-48）。
 */
export class Quota {
  private readonly db: DatabaseSync
  private readonly now: () => number
  private readonly limitPerMin: number
  private readonly windowMs: number
  private readonly remainingKey: string
  private readonly resetAtKey: string
  /** 一把锁：三类请求排队过，同一时刻只有一个在飞 */
  private chain: Promise<void> = Promise.resolve()

  constructor(options: QuotaOptions) {
    this.db = options.db
    this.now = options.now
    this.limitPerMin = options.limitPerMin ?? DEFAULT_LIMIT_PER_MIN
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS
    this.remainingKey = options.remainingKey ?? QUOTA_REMAINING_KEY
    this.resetAtKey = options.resetAtKey ?? QUOTA_RESET_AT_KEY
    this.restore()
  }

  /** 启动读回账本：没写过或 `resetAt` 到点才重置，否则沿用旧窗口 */
  restore(): QuotaSnapshot {
    const remaining = this.readNumber(this.remainingKey)
    const resetAt = this.readNumber(this.resetAtKey)
    if (remaining === null || resetAt === null || resetAt <= this.now()) {
      this.write(this.limitPerMin, this.now() + this.windowMs)
    }
    return this.snapshot()
  }

  /** 当前窗口快照；`resetAt <= now`（含恰好相等）按新窗口处理 */
  snapshot(): QuotaSnapshot {
    const remaining = this.readNumber(this.remainingKey)
    const resetAt = this.readNumber(this.resetAtKey)
    if (remaining === null || resetAt === null || resetAt <= this.now()) {
      const fresh = this.now() + this.windowMs
      this.write(this.limitPerMin, fresh)
      return { remaining: this.limitPerMin, limitPerMin: this.limitPerMin, resetAt: fresh }
    }
    return { remaining, limitPerMin: this.limitPerMin, resetAt }
  }

  /** 先扣一枚再发请求；余量为 0 时本地就抛 `E_QUOTA_EXCEEDED`，不出网（S-46） */
  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.chain.then(async () => {
      const { remaining, resetAt } = this.snapshot()
      if (remaining <= 0) throw new QuotaExceededError(resetAt - this.now())
      this.write(remaining - 1, resetAt)
      return task()
    })
    this.chain = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  private readNumber(key: string): number | null {
    const row = this.db.prepare('SELECT value FROM crawl_meta WHERE key = ?').get(key) as { value: string } | undefined
    if (row === undefined) return null
    const value = Number(row.value)
    return Number.isFinite(value) ? value : null
  }

  private write(remaining: number, resetAt: number): void {
    const upsert = this.db.prepare(
      `INSERT INTO crawl_meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    upsert.run(this.remainingKey, String(remaining))
    upsert.run(this.resetAtKey, String(resetAt))
  }
}
