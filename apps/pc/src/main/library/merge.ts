import type { DatabaseSync } from 'node:sqlite'
import { buildShards } from './shards.ts'

/** `library_meta` 里的覆盖键前缀：`mergeOverride:<ipId>`（S-38） */
export const MERGE_OVERRIDE_PREFIX = 'mergeOverride:'

/** 主进程从 sidecar `GET /results?status=confirmed` 拿到的抓取值（不读 `crawler.db`） */
export interface MergeItem {
  resultId: string
  matchStatus: string
  ipId: string | null
  title: string
  year: number | null
}

export interface MergeOptions {
  items: MergeItem[]
  now?: number
  deviceId?: string
  /** 只用于单测注入：写分片抛错以验证回滚（S-39） */
  write?: (path: string, value: unknown) => void
}

export interface MergeSuccess {
  ok: true
  changed: boolean
  applied: number
  dataVersion: number
  merged: string[]
}

export interface MergeFailure {
  ok: false
  /** 可直接展示的失败原因，不是一句 `E_INTERNAL`（S-39） */
  reason: string
  /** 需要 sidecar 回退 `match_status = 'pending'` 的结果 id */
  reverted: string[]
}

export type MergeOutcome = MergeSuccess | MergeFailure

interface MergeOverride {
  title: string
  year: number | null
  at: number
}

class MergeError extends Error {
  kind: 'target_missing' | 'shard_failed'

  constructor(kind: 'target_missing' | 'shard_failed', message: string) {
    super(message)
    this.kind = kind
  }
}

function readMeta(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM library_meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

function writeOverride(db: DatabaseSync, ipId: string, override: MergeOverride): void {
  db.prepare(
    `INSERT INTO library_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(`${MERGE_OVERRIDE_PREFIX}${ipId}`, JSON.stringify(override))
}

/**
 * 确认后的合并：单事务内「写 `library_ip.title/year` → 写 `mergeOverride:<ipId>` → 生成分片」。
 * 分片写失败整体 `ROLLBACK`，`dataVersion` 不前移、`title` 不变（S-38、S-39）。
 */
export function mergeConfirmed(db: DatabaseSync, resourceRoot: string, opts: MergeOptions): MergeOutcome {
  const confirmed = opts.items.filter(
    (item) => item.matchStatus === 'confirmed' && item.ipId !== null && item.ipId !== '',
  )
  const previousVersion = Number(readMeta(db, 'dataVersion:library') ?? '0')
  if (confirmed.length === 0) {
    return { ok: true, changed: false, applied: 0, dataVersion: previousVersion, merged: [] }
  }

  const now = opts.now ?? Date.now()
  db.exec('BEGIN')
  try {
    const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')
    for (const item of confirmed) {
      const ipId = item.ipId as string
      const result = update.run(item.title, item.year, now, ipId)
      if (Number(result.changes) === 0) throw new MergeError('target_missing', `目标已删除：${ipId}`)
      writeOverride(db, ipId, { title: item.title, year: item.year, at: now })
    }
    const shards = buildShards(db, resourceRoot, {
      deviceId: opts.deviceId ?? 'local-pc',
      now,
      write: opts.write,
    })
    db.exec('COMMIT')
    return {
      ok: true,
      changed: shards.changed,
      applied: confirmed.length,
      dataVersion: shards.dataVersion,
      merged: confirmed.map((item) => item.resultId),
    }
  } catch (err) {
    db.exec('ROLLBACK')
    const message = (err as Error).message
    const reason = err instanceof MergeError && err.kind === 'target_missing' ? message : `分片写入失败：${message}`
    return { ok: false, reason, reverted: confirmed.map((item) => item.resultId) }
  }
}

/**
 * 每次 `bindAll` 之后重放覆盖值：
 * `bind.ts` 的 `ON CONFLICT(id) DO UPDATE SET title = excluded.title` 会把抓取值冲回文件名解析值，
 * 这里按 `mergeOverride:*` 写回（S-38）。
 */
export function reapplyMergeOverrides(db: DatabaseSync): number {
  const rows = db
    .prepare("SELECT key, value FROM library_meta WHERE key LIKE 'mergeOverride:%'")
    .all() as unknown as { key: string; value: string }[]
  if (rows.length === 0) return 0
  const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')
  let applied = 0
  for (const row of rows) {
    const ipId = row.key.slice(MERGE_OVERRIDE_PREFIX.length)
    let override: MergeOverride
    try {
      override = JSON.parse(row.value) as MergeOverride
    } catch {
      continue
    }
    if (typeof override.title !== 'string') continue
    applied += Number(update.run(override.title, override.year ?? null, override.at ?? 0, ipId).changes)
  }
  return applied
}
