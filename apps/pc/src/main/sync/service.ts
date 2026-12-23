import { appendFileSync, existsSync, mkdirSync, openSync, closeSync, fsyncSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { insertPendingFile } from '../library/identity.ts'
import { fileHash } from './hash.ts'
import { getMeta, setMeta, setOrigin } from './meta.ts'

export const CHUNK_SIZE = 512 * 1024
export const PART_DIR = '.part'
export const PART_TTL_MS = 7 * 24 * 3600 * 1000
export const DELETION_RETENTION_MS = 30 * 24 * 3600 * 1000
export const SKEW_MS = 120_000
export const MANIFEST_LIMIT = 5_000

export type SyncCode = 'E_REJECTED' | 'E_OFFSET' | 'E_HASH_MISMATCH' | 'E_PATH_NOT_FOUND' | 'E_PATH_NOT_ALLOWED'

export class SyncError extends Error {
  readonly code: SyncCode
  readonly status: number
  readonly extra: Record<string, unknown>

  constructor(code: SyncCode, status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message)
    this.name = 'SyncError'
    this.code = code
    this.status = status
    this.extra = extra
  }
}

export interface ManifestItem {
  path: string
  size: number
  mtime: number
  kind: string
  hash?: string
}

export interface Manifest {
  dataVersion: number
  generatedAt: number
  items: ManifestItem[]
  total: number
}

/** 清单只给 `media/` 白名单下已入库且未缺失的行；`.part` 天然不在索引里 */
export async function buildManifest(
  libraryDb: DatabaseSync,
  syncDb: DatabaseSync,
  resourceRoot: string,
  opts: { includeHash: boolean; now: number; limit?: number },
  hash: (rel: string, abs: string) => Promise<string>,
): Promise<Manifest> {
  const rows = libraryDb
    .prepare(
      `SELECT path, size_bytes, mtime, kind FROM library_file
       WHERE path LIKE 'media/%' AND state <> 'missing'
       ORDER BY path LIMIT ?`,
    )
    .all(opts.limit ?? MANIFEST_LIMIT) as { path: string; size_bytes: number; mtime: number; kind: string }[]

  const versionRow = libraryDb.prepare("SELECT value FROM library_meta WHERE key = 'dataVersion:library'").get() as
    | { value: string }
    | undefined
  void syncDb

  const items: ManifestItem[] = []
  for (const row of rows) {
    const item: ManifestItem = { path: row.path, size: row.size_bytes, mtime: row.mtime, kind: row.kind }
    if (opts.includeHash) {
      item.hash = await hash(row.path, join(resourceRoot, ...row.path.split('/')))
    }
    items.push(item)
  }

  return {
    dataVersion: Number(versionRow?.value ?? '0'),
    generatedAt: opts.now,
    items,
    total: items.length,
  }
}

export function partPath(resourceRoot: string, relPath: string): string {
  const segs = relPath.split('/')
  const name = segs.pop() as string
  return join(resourceRoot, PART_DIR, ...segs, `${name}.part`)
}

export function isRejected(syncDb: DatabaseSync, relPath: string): boolean {
  const row = syncDb
    .prepare('SELECT 1 AS x FROM sync_rejected WHERE path = ? AND resolved_at IS NULL')
    .get(relPath)
  return row !== undefined
}

export function listRejected(syncDb: DatabaseSync): {
  path: string
  rejectedAt: number
  sizeBytes: number
  originDeviceId: string | null
}[] {
  return syncDb
    .prepare(
      `SELECT path, rejected_at AS rejectedAt, size_bytes AS sizeBytes, origin_device_id AS originDeviceId
       FROM sync_rejected WHERE resolved_at IS NULL ORDER BY rejected_at DESC`,
    )
    .all() as { path: string; rejectedAt: number; sizeBytes: number; originDeviceId: string | null }[]
}

export function recordRejection(
  syncDb: DatabaseSync,
  input: { path: string; sizeBytes: number; originDeviceId: string | null; now: number },
): void {
  syncDb
    .prepare(
      `INSERT INTO sync_rejected (path, rejected_at, size_bytes, origin_device_id, resolved_at)
       VALUES (?, ?, ?, ?, NULL)
       ON CONFLICT(path) DO UPDATE SET rejected_at = excluded.rejected_at, size_bytes = excluded.size_bytes,
         origin_device_id = excluded.origin_device_id, resolved_at = NULL`,
    )
    .run(input.path, input.now, input.sizeBytes, input.originDeviceId)
}

/** 解除只清拦截，记录留 30 天便于排查 */
export function resolveRejected(syncDb: DatabaseSync, relPath: string, now: number): boolean {
  const r = syncDb.prepare('UPDATE sync_rejected SET resolved_at = ? WHERE path = ? AND resolved_at IS NULL').run(now, relPath)
  return Number(r.changes) > 0
}

export function pruneRejected(syncDb: DatabaseSync, now: number): number {
  const r = syncDb
    .prepare('DELETE FROM sync_rejected WHERE resolved_at IS NOT NULL AND resolved_at < ?')
    .run(now - DELETION_RETENTION_MS)
  return Number(r.changes)
}

/** 写一段：offset 必须等于现有 `.part` 长度，否则 409 `E_OFFSET` 并带回实际长度 */
export function writeChunk(
  syncDb: DatabaseSync,
  resourceRoot: string,
  relPath: string,
  offset: number,
  data: Buffer,
): { received: number } {
  if (isRejected(syncDb, relPath)) {
    throw new SyncError('E_REJECTED', 409, '该文件已被拒收，请先在 PC 解除', { path: relPath })
  }
  if (!relPath.startsWith('media/')) {
    throw new SyncError('E_PATH_NOT_ALLOWED', 400, '只接受 media/ 白名单路径', { path: relPath })
  }

  const part = partPath(resourceRoot, relPath)
  mkdirSync(dirname(part), { recursive: true })
  const current = existsSync(part) ? statSync(part).size : 0
  if (offset !== current) {
    throw new SyncError('E_OFFSET', 409, '断点位置与已落盘长度不符', { path: relPath, expected: current })
  }
  appendFileSync(part, data)
  return { received: current + data.length }
}

/** 提交：整文件 hash 复核 → fsync → 原子改名；失败删 `.part`，正式文件一字不动 */
export async function commitUpload(
  syncDb: DatabaseSync,
  libraryDb: DatabaseSync,
  resourceRoot: string,
  input: { path: string; hash: string; deviceId: string; now: number },
): Promise<{ ok: true; size: number }> {
  if (!input.path.startsWith('media/')) {
    throw new SyncError('E_PATH_NOT_ALLOWED', 400, '只接受 media/ 白名单路径', { path: input.path })
  }
  const part = partPath(resourceRoot, input.path)
  if (!existsSync(part)) {
    throw new SyncError('E_PATH_NOT_FOUND', 404, '没有待提交的 .part', { path: input.path })
  }

  const actual = await fileHash(part)
  if (actual !== input.hash.toLowerCase()) {
    unlinkSync(part)
    throw new SyncError('E_HASH_MISMATCH', 422, '整文件校验失败，正式文件未改动', {
      path: input.path,
      expected: input.hash,
      actual,
    })
  }

  const fd = openSync(part, 'r+')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }

  const abs = join(resourceRoot, ...input.path.split('/'))
  mkdirSync(dirname(abs), { recursive: true })
  renameSync(part, abs)

  const st = statSync(abs)
  insertPendingFile(libraryDb, {
    relPath: input.path,
    kind: input.path.includes('/audio/') ? 'audio' : 'video',
    format: (input.path.split('.').pop() ?? 'unknown').toUpperCase(),
    size: st.size,
    mtime: Math.floor(st.mtimeMs),
    now: input.now,
  })
  setOrigin(syncDb, input.path, input.deviceId)
  return { ok: true, size: st.size }
}

export interface DeletionRow {
  path: string
  deletedAt: number
  deviceId: string
  originDeviceId: string | null
  sizeBytes: number
}

export function recordDeletion(
  syncDb: DatabaseSync,
  input: { path: string; sizeBytes: number; deviceId: string; originDeviceId: string | null; deletedAt: number },
): void {
  syncDb
    .prepare(
      `INSERT INTO sync_deletion (id, path, deleted_at, device_id, origin_device_id, size_bytes)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(`del_${input.deletedAt}_${input.path.slice(-24)}`, input.path, input.deletedAt, input.deviceId, input.originDeviceId, input.sizeBytes)
}

export function listDeletions(syncDb: DatabaseSync, since: number, limit = 500): { items: DeletionRow[]; cursor: number } {
  const items = syncDb
    .prepare(
      `SELECT path, deleted_at AS deletedAt, device_id AS deviceId,
              origin_device_id AS originDeviceId, size_bytes AS sizeBytes
       FROM sync_deletion WHERE deleted_at > ? ORDER BY deleted_at ASC LIMIT ?`,
    )
    .all(since, limit) as unknown as DeletionRow[]
  return { items, cursor: items.length > 0 ? items[items.length - 1].deletedAt : since }
}

export function pruneDeletions(syncDb: DatabaseSync, now: number): number {
  const r = syncDb.prepare('DELETE FROM sync_deletion WHERE deleted_at < ?').run(now - DELETION_RETENTION_MS)
  return Number(r.changes)
}

export interface ExcludeEntry {
  path: string
  excluded: boolean
  updatedAt: number
  scope: 'phone'
}

export interface ProgressEntry {
  ipId: string
  positionMs: number
  count: number
  updatedAt: number
}

/** 对端时钟偏差超 2 分钟时，比较时间一律替换成接收时间 */
function compareTime(updatedAt: number, now: number): number {
  return Math.abs(updatedAt - now) > SKEW_MS ? now : updatedAt
}

export function mergeExclude(current: ExcludeEntry[], incoming: ExcludeEntry[], now: number): ExcludeEntry[] {
  const map = new Map(current.map((e) => [e.path, e]))
  for (const raw of incoming) {
    const entry: ExcludeEntry = {
      path: raw.path,
      excluded: raw.excluded !== false,
      updatedAt: compareTime(raw.updatedAt ?? now, now),
      scope: 'phone',
    }
    const prev = map.get(entry.path)
    if (!prev || entry.updatedAt >= prev.updatedAt) map.set(entry.path, entry)
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path))
}

export function mergeProgress(current: ProgressEntry[], incoming: ProgressEntry[], now: number): ProgressEntry[] {
  const map = new Map(current.map((e) => [e.ipId, e]))
  for (const raw of incoming) {
    const entry: ProgressEntry = {
      ipId: raw.ipId,
      positionMs: Number(raw.positionMs ?? 0),
      count: Number(raw.count ?? 0),
      updatedAt: compareTime(raw.updatedAt ?? now, now),
    }
    const prev = map.get(entry.ipId)
    if (!prev) {
      map.set(entry.ipId, entry)
      continue
    }
    if (entry.updatedAt > prev.updatedAt) {
      map.set(entry.ipId, { ...entry, count: Math.max(entry.count, prev.count) })
    } else if (entry.updatedAt === prev.updatedAt) {
      map.set(entry.ipId, { ...prev, count: Math.max(entry.count, prev.count) })
    }
  }
  return [...map.values()].sort((a, b) => a.ipId.localeCompare(b.ipId))
}

export function readJsonArray<T>(path: string): T[] {
  if (!existsSync(path)) return []
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

export function hashAlgoOf(syncDb: DatabaseSync): string {
  return getMeta(syncDb, 'hashAlgo') ?? 'sha256'
}

export function markSyncSchema(syncDb: DatabaseSync): void {
  setMeta(syncDb, 'schemaVersion', '2')
}
