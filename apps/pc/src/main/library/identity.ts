import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

/** 物料身份 = 相对 `resource` 的路径（`library/index.md:39`） */
export function matId(relPath: string): string {
  return `mat_${createHash('sha256').update(relPath).digest('hex').slice(0, 32)}`
}

export function insertPendingFile(
  db: DatabaseSync,
  row: { relPath: string; kind: string; format: string; size: number; mtime: number; now: number },
): void {
  db.prepare(
    `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, probe_state, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 'usable', ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       size_bytes = excluded.size_bytes,
       mtime      = excluded.mtime,
       probe_state = CASE
         WHEN library_file.size_bytes <> excluded.size_bytes OR library_file.mtime <> excluded.mtime
         THEN 'pending' ELSE library_file.probe_state END,
       state      = CASE WHEN library_file.state = 'missing' THEN 'usable' ELSE library_file.state END,
       updated_at = excluded.updated_at`,
  ).run(matId(row.relPath), row.relPath, row.kind, row.format, row.size, row.mtime, row.now, row.now)
}
