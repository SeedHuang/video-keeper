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
      `SELECT f.id, f.path, f.kind, f.format, f.size_bytes, f.mtime, f.probe_state, f.state, f.lang, f.updated_at,
              b.ip_id, b.role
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

export function getStats(db: DatabaseSync): LibraryStats {
  const ipCount = (db.prepare('SELECT COUNT(*) AS c FROM library_ip').get() as { c: number }).c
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

export interface IpDetail {
  ip: { id: string; kind: string; title: string; year: number | null } | null
  materials: LibraryFileRow[]
}

export function getIpDetail(db: DatabaseSync, ipId: string): IpDetail {
  const ip = db.prepare('SELECT id, kind, title, year FROM library_ip WHERE id = ?').get(ipId) as
    | { id: string; kind: string; title: string; year: number | null }
    | undefined
  if (!ip) return { ip: null, materials: [] }
  const materials = db
    .prepare(
      `SELECT f.id, f.path, f.kind, f.format, f.size_bytes, f.mtime, f.probe_state, f.state, f.lang, f.updated_at,
              b.ip_id, b.role
       FROM library_binding b JOIN library_file f ON f.id = b.material_id
       WHERE b.ip_id = ? ORDER BY b.role, f.path`,
    )
    .all(ipId) as unknown as LibraryFileRow[]
  return { ip, materials }
}
