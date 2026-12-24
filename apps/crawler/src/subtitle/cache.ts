import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { SubtitleCandidate, SubtitleProvider, SubtitleQuery } from './provider.ts'

/** 搜索结果缓存 7 天（6 天 23 小时仍命中、7 天 1 小时重查，S-43） */
export const SEARCH_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const SEARCH_CACHE_PREFIX = 'searchCache.'

/** 键 `searchCache.<sha256(片名|年份)>`：片名与年份任一变化就换键 */
export function searchCacheKey(query: SubtitleQuery): string {
  const digest = createHash('sha256')
    .update(`${query.title}|${query.year ?? ''}`)
    .digest('hex')
  return `${SEARCH_CACHE_PREFIX}${digest}`
}

export class SearchCache {
  private readonly db: DatabaseSync
  private readonly now: () => number

  constructor(db: DatabaseSync, now: () => number) {
    this.db = db
    this.now = now
  }

  /** 命中窗口内返回候选；过期或没写过返回 `null` */
  get(query: SubtitleQuery): SubtitleCandidate[] | null {
    const row = this.db.prepare('SELECT value FROM crawl_meta WHERE key = ?').get(searchCacheKey(query)) as
      | { value: string }
      | undefined
    if (row === undefined) return null
    try {
      const parsed = JSON.parse(row.value) as { candidates?: unknown; at?: unknown }
      if (typeof parsed.at !== 'number' || !Array.isArray(parsed.candidates)) return null
      if (this.now() - parsed.at >= SEARCH_CACHE_TTL_MS) return null
      return parsed.candidates as SubtitleCandidate[]
    } catch {
      return null
    }
  }

  set(query: SubtitleQuery, candidates: SubtitleCandidate[]): void {
    const value = JSON.stringify({ candidates, at: this.now() })
    this.db
      .prepare(
        `INSERT INTO crawl_meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(searchCacheKey(query), value)
  }
}

/** 窗口内直接吃缓存，过期才真发 `search`（S-43） */
export async function cachedSearch(
  cache: SearchCache,
  provider: SubtitleProvider,
  query: SubtitleQuery,
): Promise<SubtitleCandidate[]> {
  const hit = cache.get(query)
  if (hit !== null) return hit
  const fresh = await provider.search(query)
  // 空结果不缓存：否则 no_match 手工重试会永远吃缓存、不再发请求（S-53）
  if (fresh.length > 0) cache.set(query, fresh)
  return fresh
}
