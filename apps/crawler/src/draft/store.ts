import { randomUUID } from 'node:crypto'

/** 干跑结论只在进程内保留 10 分钟，不落库（S-20） */
export const DRAFT_TTL_MS = 10 * 60 * 1000

export interface DraftEntry {
  sourceId: string | null
  url: string
  recipeVersion: number
  at: number
}

export class DraftStore {
  private readonly map = new Map<string, DraftEntry>()
  private readonly clock: () => number

  constructor(clock: () => number = Date.now) {
    this.clock = clock
  }

  put(entry: Omit<DraftEntry, 'at'>): string {
    const id = randomUUID()
    this.map.set(id, { ...entry, at: this.clock() })
    return id
  }

  /** 过期即视为不存在（顺手清掉） */
  get(id: string): DraftEntry | null {
    const entry = this.map.get(id)
    if (!entry) return null
    if (this.clock() - entry.at > DRAFT_TTL_MS) {
      this.map.delete(id)
      return null
    }
    return entry
  }

  get size(): number {
    return this.map.size
  }
}
