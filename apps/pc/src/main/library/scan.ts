import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { ConfigError } from '../config/settings.ts'
import type { Logger } from '../logging/logger.ts'
import { ignoreReason, isCandidate, type IgnoreReason } from './candidate.ts'
import { classifyExtension } from './format.ts'
import { insertPendingFile } from './identity.ts'

/** 扫描只覆盖白名单里的三个媒体子目录（`library/index.md:49`） */
export const SCAN_DIRS = ['media/video', 'media/audio', 'media/subtitles'] as const

export interface ScanResult {
  files: number
  candidates: number
  ignored: number
  elapsedMs: number
}

export interface ScanOpts {
  now?: number
  logger?: Pick<Logger, 'info' | 'warn'>
}

interface Walked {
  relPath: string
  size: number
}

export type { Walked }

function walk(absDir: string, relDir: string, out: Walked[], counts: Record<IgnoreReason, number>): void {
  let entries
  try {
    entries = readdirSync(absDir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const rel = `${relDir}/${entry.name}`
    const ignored = ignoreReason(rel)
    if (ignored) {
      counts[ignored] += 1
      continue
    }
    const abs = join(absDir, entry.name)
    if (entry.isDirectory()) {
      walk(abs, rel, out, counts)
      continue
    }
    if (!entry.isFile()) continue
    try {
      out.push({ relPath: rel, size: statSync(abs).size })
    } catch {
      // 扫描期间文件消失就跳过，不让整次扫描失败
    }
  }
}

export interface WalkResult {
  files: Walked[]
  ignored: Record<IgnoreReason, number>
}

/** 遍历三个媒体子目录；扫描与对账共用同一份遍历与忽略口径 */
export function listMediaFiles(resourceRoot: string): WalkResult {
  const files: Walked[] = []
  const ignored: Record<IgnoreReason, number> = {
    part: 0,
    conflict: 0,
    hidden: 0,
    temp_prefix: 0,
    ipinfo: 0,
    not_directory: 0,
  }
  for (const dir of SCAN_DIRS) {
    walk(join(resourceRoot, ...dir.split('/')), dir, files, ignored)
  }
  return { files, ignored }
}

/**
 * 全量扫描：候选先落 `pending` 入库，探测另走队列，扫描不等探测
 * （`library/index.md:20`、`:56`）。
 */
export function scanAll(db: DatabaseSync, resourceRoot: string | null, opts: ScanOpts = {}): ScanResult {
  if (!resourceRoot) throw new ConfigError('E_NO_RESOURCE', '请先选择资源目录', 'not_set')

  const now = opts.now ?? Date.now()
  const startedAt = Date.now()
  const { files: found, ignored } = listMediaFiles(resourceRoot)
  if (ignored.temp_prefix > 0) {
    opts.logger?.warn('按临时目录忽略', { count: ignored.temp_prefix, prefix: 'tmp-' })
  }

  let candidates = 0
  db.exec('BEGIN')
  try {
    for (const item of found) {
      if (!isCandidate(item, classifyExtension)) continue
      const cls = classifyExtension(item.relPath.slice(item.relPath.lastIndexOf('.')))
      if (!cls) continue
      candidates += 1
      insertPendingFile(db, {
        relPath: item.relPath,
        kind: cls.kind,
        format: cls.format,
        size: item.size,
        mtime: Math.floor(statSync(join(resourceRoot, ...item.relPath.split('/'))).mtimeMs),
        now,
      })
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }

  const result: ScanResult = {
    files: found.length,
    candidates,
    ignored: found.length - candidates,
    elapsedMs: Date.now() - startedAt,
  }
  opts.logger?.info('扫描完成', { ...result, elapsedMs: result.elapsedMs, unit: 'ms' })
  return result
}
