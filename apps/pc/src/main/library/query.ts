import type { DatabaseSync } from 'node:sqlite'
import { fallbackChain, resolveIpParents, resolveSeriesTitle } from './hierarchy.ts'

export interface LibraryQueryInput {
  keyword?: string
  kind?: string
  view?: 'byIp' | 'byFile'
  page?: number
  pageSize?: number
  sort?: 'updated' | 'name' | 'size'
  onlyProbed?: boolean
}

export interface LibraryFileRow {
  id: string
  path: string
  kind: string
  format: string
  size_bytes: number
  mtime: number
  probe_state: string
  state: string
  lang: string | null
  duration_seconds: number | null
  updated_at: number
  ip_id: string | null
  role: string | null
}

export interface ListBlock<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  counts: Record<string, number>
}

const ORDER: Record<string, string> = {
  updated: 'f.updated_at DESC',
  name: 'f.path ASC',
  size: 'f.size_bytes DESC',
}

export function listFiles(db: DatabaseSync, q: LibraryQueryInput = {}): ListBlock<LibraryFileRow> {
  const page = Math.max(1, q.page ?? 1)
  const pageSize = Math.min(500, Math.max(1, q.pageSize ?? 100))
  const where: string[] = []
  const params: (string | number)[] = []

  if (q.keyword) {
    where.push('f.path LIKE ?')
    params.push(`%${q.keyword}%`)
  }
  if (q.kind && q.kind !== 'all') {
    where.push('f.kind = ?')
    params.push(q.kind)
  }
  if (q.onlyProbed) where.push("f.probe_state = 'ok'")
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const order = ORDER[q.sort ?? 'updated'] ?? ORDER.updated

  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM library_file f ${whereSql}`).get(...params) as { c: number }
  ).c

  const items = db
    .prepare(
      `SELECT f.id, f.path, f.kind, f.format, f.size_bytes, f.mtime, f.probe_state, f.state, f.lang,
              CASE WHEN f.probe_json IS NOT NULL AND json_valid(f.probe_json)
                   THEN json_extract(f.probe_json, '$.durationSeconds') ELSE NULL END AS duration_seconds,
              f.updated_at, b.ip_id, b.role
       FROM library_file f LEFT JOIN library_binding b ON b.material_id = f.id
       ${whereSql}
       ORDER BY ${order}
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize) as unknown as LibraryFileRow[]

  const counts: Record<string, number> = {}
  for (const row of db.prepare('SELECT kind, COUNT(*) AS c FROM library_file GROUP BY kind').all() as {
    kind: string
    c: number
  }[]) {
    counts[row.kind] = row.c
  }
  counts.all = Object.values(counts).reduce((a, b) => a + b, 0)

  return { items, total, page, pageSize, counts }
}

export interface LibraryStats {
  ipCount: number
  fileCount: number
  usedBytes: number
  pendingResults: number
  byKind: Record<string, number>
}

/** 可播放 IP（playableIPbase）：按作品只列叶子节点，不列 tvseries / season / album 容器 */
export const PLAYABLE_IP_KINDS = ['movie', 'episode', 'shortVideo', 'music', 'audiobook'] as const

function playableKindPlaceholders(): string {
  return PLAYABLE_IP_KINDS.map(() => '?').join(',')
}

export function getStats(db: DatabaseSync): LibraryStats {
  const ipCount = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM library_ip WHERE kind IN (${playableKindPlaceholders()})`)
      .get(...PLAYABLE_IP_KINDS) as { c: number }
  ).c
  const fileCount = (db.prepare('SELECT COUNT(*) AS c FROM library_file').get() as { c: number }).c
  const usedBytes = (db.prepare('SELECT COALESCE(SUM(size_bytes),0) AS s FROM library_file').get() as { s: number }).s
  const byKind: Record<string, number> = {}
  for (const row of db.prepare('SELECT kind, COUNT(*) AS c FROM library_file GROUP BY kind').all() as {
    kind: string
    c: number
  }[]) {
    byKind[row.kind] = row.c
  }
  return { ipCount, fileCount, usedBytes: Number(usedBytes), pendingResults: 0, byKind }
}

export interface LibraryIpRow {
  id: string
  kind: string
  title: string
  year: number | null
  poster: string | null
  material_count: number
  size_bytes: number
  duration_seconds: number
  updated_at: number
}

export interface IpQueryInput {
  keyword?: string
  /** `null` = 按可播放 IP 过滤；空数组 = 该类文件不产出作品（字幕 / 歌词） */
  kinds?: string[] | null
  page?: number
  pageSize?: number
}

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

function cnNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n)
  if (n < 10) return CN_DIGITS[n]
  if (n < 20) return `十${n % 10 === 0 ? '' : CN_DIGITS[n % 10]}`
  if (n < 100) {
    const tens = Math.floor(n / 10)
    const ones = n % 10
    return `${CN_DIGITS[tens]}十${ones === 0 ? '' : CN_DIGITS[ones]}`
  }
  return String(n)
}

/**
 * 剧集叶子展示名：`<剧名> 第X季 第Y集 · <单集标题>`；单集标题为空或等于剧名（旧绑定形态）时
 * 退回 `<剧名> 第X季 第Y集`。未解析到所属剧集时沿用自身标题拼季集；其余作品保留原题名。
 */
export function formatIpTitle(row: {
  kind: string
  title: string
  season?: number | null
  episode?: number | null
  seriesTitle?: string | null
}): string {
  if (row.kind !== 'episode' || row.episode == null) return row.title
  const season = row.season ?? 1
  const suffix = `第${cnNumber(season)}季 第${cnNumber(row.episode)}集`
  const episodeTitle = row.title.trim()
  const seriesTitle = (row.seriesTitle ?? '').trim()
  if (seriesTitle === '') return `${row.title} ${suffix}`
  const base = `${seriesTitle} ${suffix}`
  if (episodeTitle === '' || episodeTitle === seriesTitle || episodeTitle === base) return base
  return `${base} · ${episodeTitle}`
}

/** 库里某个 IP 的最终展示名：单集拼父剧名+季集+单集标题，其余直接用自身标题 */
export function resolveIpDisplayTitle(db: DatabaseSync, ipId: string): string | null {
  const row = db.prepare('SELECT id, kind, title, season, episode FROM library_ip WHERE id = ?').get(ipId) as
    | { id: string; kind: string; title: string; season: number | null; episode: number | null }
    | undefined
  if (!row) return null
  return formatIpTitle({
    kind: row.kind,
    title: row.title,
    season: row.season,
    episode: row.episode,
    seriesTitle: row.kind === 'episode' ? resolveSeriesTitle(db, ipId) : null,
  })
}

/** 资源页「按作品」：按可播放 IP 叶子节点为主体，物料数与占用由绑定与文件算出，0 物料的孤立叶子也要列出来 */
export function listIps(db: DatabaseSync, q: IpQueryInput = {}): ListBlock<LibraryIpRow> {
  const page = Math.max(1, q.page ?? 1)
  const pageSize = Math.min(500, Math.max(1, q.pageSize ?? 100))
  const where: string[] = []
  const params: (string | number)[] = []

  if (q.keyword) {
    // 单集自身标题可能已被同步为单集标题，同时按父剧名匹配，避免搜剧名搜不到剧集
    where.push(
      `(i.title LIKE ? OR (i.kind = 'episode' AND EXISTS (
         SELECT 1 FROM library_edge se
         JOIN library_edge ss ON ss.child_id = se.parent_id AND ss.relation = 'series_season'
         JOIN library_ip s ON s.id = ss.parent_id
         WHERE se.child_id = i.id AND se.relation = 'season_episode' AND s.title LIKE ?
       )))`,
    )
    params.push(`%${q.keyword}%`, `%${q.keyword}%`)
  }
  if (q.kinds) {
    if (q.kinds.length === 0) where.push('0')
    else {
      where.push(`i.kind IN (${q.kinds.map(() => '?').join(',')})`)
      params.push(...q.kinds)
    }
  } else {
    where.push(`i.kind IN (${playableKindPlaceholders()})`)
    params.push(...PLAYABLE_IP_KINDS)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM library_ip i ${whereSql}`).get(...params) as { c: number }
  ).c

  const rows = db
    .prepare(
      `SELECT i.id, i.kind, i.title, i.year, i.poster, i.updated_at, i.season, i.episode,
              COUNT(b.material_id) AS material_count,
              COALESCE(SUM(f.size_bytes), 0) AS size_bytes,
              COALESCE(SUM(CASE WHEN f.probe_json IS NOT NULL AND json_valid(f.probe_json)
                                THEN COALESCE(json_extract(f.probe_json, '$.durationSeconds'), 0)
                                ELSE 0 END), 0) AS duration_seconds
       FROM library_ip i
       LEFT JOIN library_binding b ON b.ip_id = i.id
       LEFT JOIN library_file f ON f.id = b.material_id
       ${whereSql}
       GROUP BY i.id
       ORDER BY i.updated_at DESC, i.title ASC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize) as unknown as (LibraryIpRow & {
    season: number | null
    episode: number | null
  })[]

  const items: LibraryIpRow[] = rows.map(({ season, episode, ...row }) => ({
    ...row,
    poster:
      row.poster ??
      (row.kind === 'episode'
        ? ((fallbackChain(db, row.id, row.kind).find(
            (r) => typeof r.poster === 'string' && r.poster !== '',
          )?.poster as string | undefined) ?? null)
        : null),
    title: formatIpTitle({
      kind: row.kind,
      title: row.title,
      season,
      episode,
      seriesTitle: row.kind === 'episode' ? resolveSeriesTitle(db, row.id) : null,
    }),
  }))

  return { items, total, page, pageSize, counts: {} }
}

export interface IpOriginDetail {
  id: string
  title: string
  year: number | null
  overview: string | null
  authors: string[]
}

export interface IpDetail {
  ip: {
    id: string
    kind: string
    title: string
    year: number | null
    foreignName: string | null
    overview: string | null
    poster: string | null
    airDate: string | null
    tags: string[]
  } | null
  origin: IpOriginDetail | null
  materials: LibraryFileRow[]
}

function readOrigin(db: DatabaseSync, ipId: string): IpOriginDetail | null {
  const row = db
    .prepare(
      `SELECT o.id, o.title, o.year, o.overview FROM library_edge e JOIN library_ip o ON o.id = e.child_id
       WHERE e.parent_id = ? AND e.relation = 'ip_origin' AND o.kind = 'origin' LIMIT 1`,
    )
    .get(ipId) as { id: string; title: string; year: number | null; overview: string | null } | undefined
  if (!row) return null
  const authors = (
    db
      .prepare(
        `SELECT p.name FROM library_credit c JOIN library_person p ON p.id = c.person_id
         WHERE c.ip_id = ? AND c.role = 'author' ORDER BY c.ord, p.name`,
      )
      .all(row.id) as { name: string }[]
  ).map((r) => r.name)
  return { id: row.id, title: row.title, year: row.year, overview: row.overview, authors }
}

/** 读取 IP 自身的标签；没有时由调用方沿回退链找父级 */
function readTags(db: DatabaseSync, ipId: string): string[] {
  return (
    db
      .prepare(
        `SELECT t.zh_name AS name FROM library_ip_tag it JOIN library_tag t ON t.id = it.tag_id
         WHERE it.ip_id = ? ORDER BY it.ord, t.zh_name`,
      )
      .all(ipId) as { name: string }[]
  ).map((r) => r.name)
}

export function getIpDetail(db: DatabaseSync, ipId: string): IpDetail {
  const base = db.prepare('SELECT * FROM library_ip WHERE id = ?').get(ipId) as Record<string, unknown> | undefined
  if (!base) return { ip: null, origin: null, materials: [] }
  const materials = db
    .prepare(
      `SELECT f.id, f.path, f.kind, f.format, f.size_bytes, f.mtime, f.probe_state, f.state, f.lang,
              CASE WHEN f.probe_json IS NOT NULL AND json_valid(f.probe_json)
                   THEN json_extract(f.probe_json, '$.durationSeconds') ELSE NULL END AS duration_seconds,
              f.updated_at, b.ip_id, b.role
       FROM library_binding b JOIN library_file f ON f.id = b.material_id
       WHERE b.ip_id = ? ORDER BY b.role, f.path`,
    )
    .all(ipId) as unknown as LibraryFileRow[]
  const kind = String(base.kind)
  const chain = fallbackChain(db, ipId, kind)
  const effective = (field: string): unknown => {
    for (const row of chain) {
      const v = row[field]
      if (v !== null && v !== undefined) return v
    }
    return null
  }
  const parents = resolveIpParents(db, ipId)
  let origin = readOrigin(db, ipId)
  if (!origin && kind === 'episode' && parents.seasonId) origin = readOrigin(db, parents.seasonId)
  if (!origin && (kind === 'episode' || kind === 'season') && parents.seriesId) origin = readOrigin(db, parents.seriesId)
  // 音乐 / 有声书叶子自身无原著时沿专辑回退
  if (!origin && (kind === 'music' || kind === 'audiobook') && parents.albumId) origin = readOrigin(db, parents.albumId)
  let tags: string[] = []
  for (const row of chain) {
    tags = readTags(db, String(row.id))
    if (tags.length > 0) break
  }
  return {
    ip: {
      id: String(base.id),
      kind,
      title: formatIpTitle({
        kind,
        title: String(base.title),
        season: (base.season as number | null) ?? null,
        episode: (base.episode as number | null) ?? null,
        seriesTitle: kind === 'episode' ? resolveSeriesTitle(db, ipId) : null,
      }),
      year: (effective('year') as number | null) ?? null,
      foreignName: (effective('foreign_name') as string | null) ?? null,
      overview: (effective('overview') as string | null) ?? null,
      poster: (effective('poster') as string | null) ?? null,
      airDate: (effective('air_date') as string | null) ?? null,
      tags,
    },
    origin,
    materials,
  }
}
