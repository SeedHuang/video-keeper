import type { DatabaseSync } from 'node:sqlite'

export interface IpParents {
  seasonId: string | null
  seriesId: string | null
  /** 音乐 / 有声书叶子所属专辑（album_item 边父级为 kind='album' 节点） */
  albumId: string | null
}

/** 剧集与专辑层级父子：episode → season → tvseries；音频叶子 → album */
export function resolveIpParents(db: DatabaseSync, ipId: string): IpParents {
  const seriesOf = (seasonId: string | null): string | null => {
    if (seasonId === null) return null
    const row = db
      .prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'series_season'")
      .get(seasonId) as { parent_id: string } | undefined
    return row?.parent_id ?? null
  }
  const albumEdge = db
    .prepare(
      `SELECT e.parent_id AS id FROM library_edge e JOIN library_ip p ON p.id = e.parent_id
       WHERE e.child_id = ? AND e.relation = 'album_item' AND p.kind = 'album' LIMIT 1`,
    )
    .get(ipId) as { id: string } | undefined
  const albumId = albumEdge?.id ?? null
  const seasonEdge = db
    .prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'season_episode'")
    .get(ipId) as { parent_id: string } | undefined
  if (seasonEdge) return { seasonId: seasonEdge.parent_id, seriesId: seriesOf(seasonEdge.parent_id), albumId }
  return { seasonId: null, seriesId: seriesOf(ipId), albumId }
}

/** 剧集叶子所属剧集的标题：沿 season_episode → series_season 取 tvseries 行；取不到返回 null */
export function resolveSeriesTitle(db: DatabaseSync, ipId: string): string | null {
  const { seriesId } = resolveIpParents(db, ipId)
  if (seriesId === null) return null
  const row = db.prepare('SELECT title FROM library_ip WHERE id = ?').get(seriesId) as
    | { title: string }
    | undefined
  const title = row?.title?.trim() ?? ''
  return title === '' ? null : title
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
