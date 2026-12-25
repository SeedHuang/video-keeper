import type { DatabaseSync } from 'node:sqlite'

export interface IpParents {
  seasonId: string | null
  seriesId: string | null
}

/** 剧集层级父子：episode → season → tvseries；season 也可直接查到 seriesId */
export function resolveIpParents(db: DatabaseSync, ipId: string): IpParents {
  const seriesOf = (seasonId: string | null): string | null => {
    if (seasonId === null) return null
    const row = db
      .prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'series_season'")
      .get(seasonId) as { parent_id: string } | undefined
    return row?.parent_id ?? null
  }
  const seasonEdge = db
    .prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'season_episode'")
    .get(ipId) as { parent_id: string } | undefined
  if (seasonEdge) return { seasonId: seasonEdge.parent_id, seriesId: seriesOf(seasonEdge.parent_id) }
  return { seasonId: null, seriesId: seriesOf(ipId) }
}

/** 回退链：自身 → 季（仅 episode）→ 剧集 */
export function fallbackChain(db: DatabaseSync, ipId: string, kind: string): Array<Record<string, unknown>> {
  const chain: Array<Record<string, unknown>> = []
  const self = db.prepare('SELECT * FROM library_ip WHERE id = ?').get(ipId) as Record<string, unknown> | undefined
  if (!self) return chain
  chain.push(self)
  if (kind !== 'episode' && kind !== 'season') return chain
  const parents = resolveIpParents(db, ipId)
  if (kind === 'episode' && parents.seasonId !== null) {
    const season = db.prepare('SELECT * FROM library_ip WHERE id = ?').get(parents.seasonId) as
      | Record<string, unknown>
      | undefined
    if (season) chain.push(season)
  }
  if (parents.seriesId !== null) {
    const series = db.prepare('SELECT * FROM library_ip WHERE id = ?').get(parents.seriesId) as
      | Record<string, unknown>
      | undefined
    if (series) chain.push(series)
  }
  return chain
}
