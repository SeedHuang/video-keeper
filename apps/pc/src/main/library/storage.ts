import { statfsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

export interface StorageSummary {
  usedBytes: number
  diskTotalBytes: number | null
  reclaimableBytes: number
}

export interface DeleteFailure {
  path: string
  reason: string
}

export interface DeleteResult {
  deleted: string[]
  removed: string[]
  failures: DeleteFailure[]
}

/** 汇总口径：可释放只算已入库物料，不含缓存与 `.part`（`library/index.md:123`） */
export function getStorageSummary(db: DatabaseSync, resourceRoot: string): StorageSummary {
  const row = db.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS used FROM library_file').get() as { used: number }
  let diskTotalBytes: number | null = null
  try {
    const st = statfsSync(resourceRoot)
    diskTotalBytes = Number(st.bsize) * Number(st.blocks)
  } catch {
    diskTotalBytes = null
  }
  return { usedBytes: Number(row.used), diskTotalBytes, reclaimableBytes: Number(row.used) }
}

interface FileRow {
  id: string
  path: string
  state: string
}

function rowsOf(db: DatabaseSync, paths: string[]): FileRow[] {
  const out: FileRow[] = []
  const stmt = db.prepare('SELECT id, path, state FROM library_file WHERE path = ?')
  for (const p of paths) {
    const r = stmt.get(p) as FileRow | undefined
    if (r) out.push(r)
  }
  return out
}

function dropRows(db: DatabaseSync, rows: FileRow[]): void {
  const dropBind = db.prepare('DELETE FROM library_binding WHERE material_id = ?')
  const dropRow = db.prepare('DELETE FROM library_file WHERE id = ?')
  for (const r of rows) {
    dropBind.run(r.id)
    dropRow.run(r.id)
  }
}

export interface DeleteOpts {
  /** 删除后重建分片；测试可注入 */
  onChanged?: () => void
  unlink?: (abs: string) => void
}

/**
 * 删除顺序：删磁盘文件 → 删绑定与索引 → 重生成分片（`library/index.md:87`、§0 Q-5）。
 * 失败路径不静默，全部进 `failures` 让页面重试。
 */
export function deleteFiles(
  db: DatabaseSync,
  resourceRoot: string,
  paths: string[],
  opts: DeleteOpts = {},
): DeleteResult {
  const unlink = opts.unlink ?? ((abs: string) => unlinkSync(abs))
  const result: DeleteResult = { deleted: [], removed: [], failures: [] }

  for (const relPath of paths) {
    const abs = join(resourceRoot, ...relPath.split('/'))
    try {
      unlink(abs)
      result.deleted.push(relPath)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOENT') {
        // 磁盘上已经没有：只清索引，不算失败
        result.deleted.push(relPath)
      } else {
        result.failures.push({ path: relPath, reason: (err as Error).message })
        continue
      }
    }
    const rows = rowsOf(db, [relPath])
    db.exec('BEGIN')
    try {
      dropRows(db, rows)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      result.failures.push({ path: relPath, reason: (err as Error).message })
      continue
    }
    result.removed.push(relPath)
  }

  if (result.removed.length > 0) opts.onChanged?.()
  return result
}

/** 「从库中移除」只删索引与绑定，磁盘文件不动（`ui/pc/pages/library/index.md:124`） */
export function removeFromIndex(db: DatabaseSync, paths: string[], opts: DeleteOpts = {}): DeleteResult {
  const result: DeleteResult = { deleted: [], removed: [], failures: [] }
  const rows = rowsOf(db, paths)
  db.exec('BEGIN')
  try {
    dropRows(db, rows)
    db.exec('COMMIT')
    result.removed = rows.map((r) => r.path)
  } catch (err) {
    db.exec('ROLLBACK')
    for (const p of paths) result.failures.push({ path: p, reason: (err as Error).message })
    return result
  }
  if (result.removed.length > 0) opts.onChanged?.()
  return result
}
