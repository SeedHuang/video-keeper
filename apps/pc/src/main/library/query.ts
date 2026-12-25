import type { DatabaseSync } from 'node:sqlite'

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

/** 剧集叶子展示名：九门 第一季 第一集；其余作品保留原题名 */
export function formatIpTitle(row: {
  kind: string
  title: string
  season?: number | null
  episode?: number | null
}): string {
  if (row.kind !== 'episode' || row.episode == null) return row.title
  const season = row.season ?? 1
  return `${row.title} 第${cnNumber(season)}季 第${cnNumber(row.episode)}集`
}

/** 资源页「按作品」：按可播放 IP 叶子节点为主体，物料数与占用由绑定与文件算出，0 物料的孤立叶子也要列出来 */
export function listIps(db: DatabaseSync, q: IpQueryInput = {}): ListBlock<LibraryIpRow> {
  const page = Math.max(1, q.page ?? 1)
  const pageSize = Math.min(500, Math.max(1, q.pageSize ?? 100))
  const where: string[] = []
  const params: (string | number)[] = []

  if (q.keyword) {
    where.push('i.title LIKE ?')
    params.push(`%${q.keyword}%`)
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
      `SELECT i.id, i.kind, i.title, i.year, i.updated_at, i.season, i.episode,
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
    title: formatIpTitle({ kind: row.kind, title: row.title, season, episode }),
  }))

  return { items, total, page, pageSize, counts: {} }
}

export interface IpDetail {
  ip: { id: string; kind: string; title: string; year: number | null } | null
  materials: LibraryFileRow[]
}

export function getIpDetail(db: DatabaseSync, ipId: string): IpDetail {
  const ip = db.prepare('SELECT id, kind, title, year, season, episode FROM library_ip WHERE id = ?').get(ipId) as
    | { id: string; kind: string; title: string; year: number | null; season: number | null; episode: number | null }
    | undefined
  if (!ip) return { ip: null, materials: [] }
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
  return {
    ip: {
      id: ip.id,
      kind: ip.kind,
      title: formatIpTitle({ kind: ip.kind, title: ip.title, season: ip.season, episode: ip.episode }),
      year: ip.year,
    },
    materials,
  }
}
