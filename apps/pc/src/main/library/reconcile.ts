import type { DatabaseSync } from 'node:sqlite'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { ConfigError } from '../config/settings.ts'
import type { Logger } from '../logging/logger.ts'
import { isCandidate } from './candidate.ts'
import { classifyExtension } from './format.ts'
import { insertPendingFile } from './identity.ts'
import { listMediaFiles } from './scan.ts'

export interface ReconcileResult {
  added: number
  markedMissing: number
  elapsedMs: number
}

/**
 * 每小时对账：以磁盘为准补新增、标缺失；行不删、绑定不动
 * （`library/index.md:48`、`:57`）。
 */
export function reconcile(
  db: DatabaseSync,
  resourceRoot: string | null,
  opts: {
    now?: number
    logger?: Pick<Logger, 'info' | 'warn'>
    /** 刚被标 `missing` 的 media 行：同步服务据此写删除事件 */
    onMissing?: (event: { rel: string; sizeBytes: number }) => void
  } = {},
): ReconcileResult {
  if (!resourceRoot) throw new ConfigError('E_NO_RESOURCE', '请先选择资源目录', 'not_set')

  const now = opts.now ?? Date.now()
  const startedAt = Date.now()
  const { files } = listMediaFiles(resourceRoot)
  const onDisk = new Set<string>()
  let added = 0

  db.exec('BEGIN')
  try {
    for (const f of files) {
      if (!isCandidate(f, classifyExtension)) continue
      const cls = classifyExtension(f.relPath.slice(f.relPath.lastIndexOf('.')))
      if (!cls) continue
      onDisk.add(f.relPath)
      const exists = db.prepare('SELECT 1 AS x FROM library_file WHERE path = ?').get(f.relPath)
      if (!exists) added += 1
      insertPendingFile(db, {
        relPath: f.relPath,
        kind: cls.kind,
        format: cls.format,
        size: f.size,
        mtime: Math.floor(statSync(join(resourceRoot, ...f.relPath.split('/'))).mtimeMs),
        now,
      })
    }

    let markedMissing = 0
    const rows = db
      .prepare("SELECT id, path, state, size_bytes FROM library_file WHERE path LIKE 'media/%'")
      .all() as { id: string; path: string; state: string; size_bytes: number }[]
    const mark = db.prepare("UPDATE library_file SET state = 'missing', updated_at = ? WHERE id = ?")
    for (const row of rows) {
      if (onDisk.has(row.path) || row.state === 'missing') continue
      mark.run(now, row.id)
      markedMissing += 1
      opts.onMissing?.({ rel: row.path, sizeBytes: row.size_bytes })
    }
    db.exec('COMMIT')

    const result: ReconcileResult = { added, markedMissing, elapsedMs: Date.now() - startedAt }
    opts.logger?.info('对账完成', { ...result, unit: 'ms' })
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
