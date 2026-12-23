export const LARGE_FILE_BYTES = 4 * 1024 * 1024 * 1024

export interface ProbeTask {
  id: string
  relPath: string
  size: number
}

export interface ProbeTimelineEntry {
  id: string
  start: number
  end: number
}

export interface ProbeQueueOpts {
  /** 实际探测动作；失败由队列转成 onSettled 的 err，不中断其它任务 */
  run: (task: ProbeTask) => Promise<void>
  concurrency?: number
  largeThresholdBytes?: number
  now?: () => number
  onSettled?: (task: ProbeTask, err: unknown | null) => void
}

/**
 * 探测队列：小文件并发 2，≥ 4 GB 走独立队列且只在普通队列空时开跑
 * （`library/index.md:52`）。
 */
export class ProbeQueue {
  private readonly small: ProbeTask[] = []
  private readonly large: ProbeTask[] = []
  private active = 0
  readonly timeline: ProbeTimelineEntry[] = []
  peakConcurrency = 0

  private readonly concurrency: number
  private readonly largeThreshold: number
  private readonly now: () => number
  private readonly opts: ProbeQueueOpts

  constructor(opts: ProbeQueueOpts) {
    this.opts = opts
    this.concurrency = opts.concurrency ?? 2
    this.largeThreshold = opts.largeThresholdBytes ?? LARGE_FILE_BYTES
    this.now = opts.now ?? (() => Date.now())
  }

  enqueue(tasks: ProbeTask[]): void {
    for (const t of tasks) {
      if (t.size >= this.largeThreshold) this.large.push(t)
      else this.small.push(t)
    }
  }

  get pending(): number {
    return this.small.length + this.large.length
  }

  async drain(): Promise<void> {
    await new Promise<void>((resolve) => {
      const pump = () => {
        while (this.active < this.concurrency) {
          const next = this.small.shift() ?? (this.small.length === 0 ? this.large.shift() : undefined)
          if (!next) break
          this.active += 1
          this.peakConcurrency = Math.max(this.peakConcurrency, this.active)
          const start = this.now()
          Promise.resolve()
            .then(() => this.opts.run(next))
            .then(
              () => this.opts.onSettled?.(next, null),
              (err: unknown) => this.opts.onSettled?.(next, err),
            )
            .finally(() => {
              this.timeline.push({ id: next.id, start, end: this.now() })
              this.active -= 1
              pump()
            })
        }
        if (this.active === 0 && this.small.length === 0 && this.large.length === 0) resolve()
      }
      pump()
    })
  }
}
