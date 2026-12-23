import { watch as fsWatch } from 'node:fs'
import { join } from 'node:path'
import type { Logger } from '../logging/logger.ts'
import { ignoreReason } from './candidate.ts'
import { SCAN_DIRS } from './scan.ts'

export const MERGE_WINDOW_MS = 30_000

/** 30 秒合并窗口：同一批变更只处理一次（`library/index.md:49`） */
export class MergeBuffer {
  private readonly paths = new Set<string>()
  private lastAt = 0
  private readonly windowMs: number

  constructor(windowMs: number = MERGE_WINDOW_MS) {
    this.windowMs = windowMs
  }

  push(relPath: string, now: number): void {
    this.paths.add(relPath)
    this.lastAt = now
  }

  get size(): number {
    return this.paths.size
  }

  /** 距最后一次事件满一个窗口才到期 */
  due(now: number): boolean {
    return this.paths.size > 0 && now - this.lastAt >= this.windowMs
  }

  take(): string[] {
    const out = [...this.paths]
    this.paths.clear()
    return out
  }
}

export interface WatchOpts {
  windowMs?: number
  tickMs?: number
  now?: () => number
  onBatch: (paths: string[]) => void
  logger?: Pick<Logger, 'warn'>
  watchImpl?: (dir: string, cb: (name: string | null) => void) => { close(): void }
}

export interface Watcher {
  readonly buffer: MergeBuffer
  stop(): void
}

export function startWatcher(resourceRoot: string, opts: WatchOpts): Watcher {
  const now = opts.now ?? (() => Date.now())
  const buffer = new MergeBuffer(opts.windowMs ?? MERGE_WINDOW_MS)
  const handles: { close(): void }[] = []

  const watcher = opts.watchImpl
    ? (dir: string, cb: (name: string | null) => void) => opts.watchImpl!(dir, cb)
    : (dir: string, cb: (name: string | null) => void) => fsWatch(dir, { recursive: true }, (_e, f) => cb(f?.toString() ?? null))

  for (const dir of SCAN_DIRS) {
    try {
      const h = watcher(join(resourceRoot, ...dir.split('/')), (name) => {
        if (!name) return
        const rel = `${dir}/${name.replace(/\\/g, '/')}`
        if (ignoreReason(rel)) return
        buffer.push(rel, now())
      })
      handles.push(h)
    } catch (err) {
      // watcher 丢失不告警、不崩，靠每小时对账自愈（library/index.md:57）
      opts.logger?.warn('watcher 启动失败，靠对账自愈', { err: String(err) })
    }
  }

  const timer = setInterval(() => {
    if (!buffer.due(now())) return
    try {
      opts.onBatch(buffer.take())
    } catch (err) {
      opts.logger?.warn('watcher 批处理失败，靠对账自愈', { err: String(err) })
    }
  }, opts.tickMs ?? 5_000)
  timer.unref?.()

  return {
    buffer,
    stop() {
      clearInterval(timer)
      for (const h of handles) {
        try {
          h.close()
        } catch {
          // 关闭失败不影响退出
        }
      }
    },
  }
}
