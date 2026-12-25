import type { DatabaseSync } from 'node:sqlite'

/** 批量确认门槛：整数化比较，避开 0.7999999 之类的浮点坑（S-34） */
export const CONFIDENCE_THRESHOLD_PCT = 80

/** 本地 IP 候选：只取 `library_ip` 的七列里匹配要用的三列 */
export interface MatchCandidate {
  id: string
  title: string
  year: number | null
  season?: number | null
  episode?: number | null
}

/** 抓取到的一条：`crawl_result.payload_json` 的形状 */
export interface MatchItem {
  title: string
  year?: number | null
  season?: number | null
  episode?: number | null
}

export interface MatchVerdict {
  status: 'pending' | 'matched'
  matchedIpId: string | null
  /** 没算出（0 命中 / 多命中）时为 `null`，不判 `matched` 也不崩（S-34） */
  confidence: number | null
  reason: string
}

function normalizeTitle(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
}

/** 综合分 = 1.0×标题 + 0.3×年份 + 0.2×季集，除以 1.5 归一到 0–1（S-32） */
export function scoreMatch(item: MatchItem, candidate: MatchCandidate): number {
  const title = normalizeTitle(item.title) === normalizeTitle(candidate.title) ? 1 : 0
  const year = item.year != null && candidate.year != null && item.year === candidate.year ? 0.3 : 0
  const episode =
    item.season != null &&
    candidate.season != null &&
    item.season === candidate.season &&
    item.episode != null &&
    candidate.episode != null &&
    item.episode === candidate.episode
      ? 0.2
      : 0
  return Math.round(((title + year + episode) / 1.5) * 1000) / 1000
}

/** 门槛只走整数化比较（S-34） */
export function meetsThreshold(confidence: number | null | undefined): boolean {
  return typeof confidence === 'number' && Math.round(confidence * 100) >= CONFIDENCE_THRESHOLD_PCT
}

/**
 * 标题命中集恰好 1 个、且综合分过门槛才判 `matched`；
 * 0 个或多个都保持 `pending`（不随便挑一个，S-32）。
 */
export function judgeMatch(item: MatchItem, candidates: MatchCandidate[]): MatchVerdict {
  const wanted = normalizeTitle(item.title)
  const hits = candidates.filter((c) => normalizeTitle(c.title) === wanted)
  if (hits.length === 0) {
    return { status: 'pending', matchedIpId: null, confidence: null, reason: '没有标题命中' }
  }
  if (hits.length > 1) {
    return { status: 'pending', matchedIpId: null, confidence: null, reason: `标题命中 ${hits.length} 个` }
  }
  const confidence = scoreMatch(item, hits[0])
  if (!meetsThreshold(confidence)) {
    return { status: 'pending', matchedIpId: null, confidence, reason: `置信度 ${confidence} 低于门槛` }
  }
  return { status: 'matched', matchedIpId: hits[0].id, confidence, reason: '唯一命中' }
}

export function parsePayload(raw: string): MatchItem {
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>
    const num = (v: unknown): number | null => (typeof v === 'number' ? v : null)
    return {
      title: typeof obj.title === 'string' ? obj.title : '',
      year: num(obj.year),
      season: num(obj.season),
      episode: num(obj.episode),
    }
  } catch {
    return { title: '' }
  }
}

/** 候选来自 `library_ip`：sidecar 只读这一张表，不写它（S-32）；季 / 集号取新列（Q-6） */
export function listCandidates(libraryDb: DatabaseSync): MatchCandidate[] {
  const rows = libraryDb.prepare('SELECT id, title, year, season, episode FROM library_ip ORDER BY id').all() as unknown as {
    id: string
    title: string
    year: number | null
    season: number | null
    episode: number | null
  }[]
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    year: row.year,
    season: row.season ?? null,
    episode: row.episode ?? null,
  }))
}

/**
 * 把本任务还处于 `pending` 的结果跑一遍匹配。
 * 只动 `crawl_result` 的 `match_status / matched_ip_id / confidence` 三列，永不写 `confirmed`（S-33）。
 */
export function matchPending(db: DatabaseSync, candidates: MatchCandidate[]): number {
  const rows = db
    .prepare("SELECT id, payload_json, confidence FROM crawl_result WHERE match_status = 'pending'")
    .all() as unknown as { id: string; payload_json: string; confidence: number | null }[]
  if (rows.length === 0) return 0
  const update = db.prepare('UPDATE crawl_result SET match_status = ?, matched_ip_id = ?, confidence = ? WHERE id = ?')
  let matched = 0
  for (const row of rows) {
    const verdict = judgeMatch(parsePayload(row.payload_json), candidates)
    if (verdict.status === 'matched') matched += 1
    update.run(verdict.status, verdict.matchedIpId, verdict.confidence ?? row.confidence, row.id)
  }
  return matched
}
