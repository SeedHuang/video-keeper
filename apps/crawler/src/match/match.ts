import type { DatabaseSync } from 'node:sqlite'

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

export type MatchVerdict =
  | { status: 'matched'; matchedIpId: string; reason: '唯一命中' }
  | { status: 'pending'; matchedIpId: null; reason: string }

function normalizeTitle(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
}

/**
 * 标题命中集恰好 1 个、且年份双方非空相等 或 季号与集号双方非空各自相等才判 `matched`；
 * 0 个或多个都保持 `pending`（不随便挑一个，Q-7 A）。
 */
export function judgeMatch(item: MatchItem, candidates: MatchCandidate[]): MatchVerdict {
  const wanted = normalizeTitle(item.title)
  const hits = candidates.filter((c) => normalizeTitle(c.title) === wanted)
  if (hits.length === 0) {
    return { status: 'pending', matchedIpId: null, reason: '没有标题命中' }
  }
  if (hits.length > 1) {
    return { status: 'pending', matchedIpId: null, reason: `标题命中 ${hits.length} 个` }
  }
  const hit = hits[0]
  const yearEqual = item.year != null && hit.year != null && item.year === hit.year
  const seasonEqual = item.season != null && hit.season != null && item.season === hit.season
  const episodeEqual = item.episode != null && hit.episode != null && item.episode === hit.episode
  if (yearEqual || (seasonEqual && episodeEqual)) {
    return { status: 'matched', matchedIpId: hit.id, reason: '唯一命中' }
  }
  return { status: 'pending', matchedIpId: null, reason: '缺少可核对的年份或季集' }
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
 * 只动 `crawl_result` 的 `match_status / matched_ip_id` 两列，永不写 `confirmed`（S-33）。
 */
export function matchPending(db: DatabaseSync, candidates: MatchCandidate[]): number {
  const rows = db
    .prepare("SELECT id, payload_json FROM crawl_result WHERE match_status = 'pending'")
    .all() as unknown as { id: string; payload_json: string }[]
  if (rows.length === 0) return 0
  const update = db.prepare('UPDATE crawl_result SET match_status = ?, matched_ip_id = ? WHERE id = ?')
  let matched = 0
  for (const row of rows) {
    const verdict = judgeMatch(parsePayload(row.payload_json), candidates)
    if (verdict.status === 'matched') matched += 1
    update.run(verdict.status, verdict.matchedIpId, row.id)
  }
  return matched
}
