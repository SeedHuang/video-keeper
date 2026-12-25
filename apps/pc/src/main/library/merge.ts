import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { computeGroupId, normalizeTitle } from './identity.ts'
import { addCredit } from './people.ts'
import { buildShards } from './shards.ts'

/** `library_meta` 里的覆盖键前缀：`mergeOverride:<ipId>`（S-38） */
export const MERGE_OVERRIDE_PREFIX = 'mergeOverride:'
export const MERGE_CONFLICT_PREFIX = 'mergeConflict:'

/** 主进程从 sidecar `GET /results?status=confirmed` 拿到的抓取值（不读 `crawler.db`） */
export interface MergeCastInput {
  actor: string
  character?: string
  /** lead / supporting / guest / cameo / self / narrator，缺省 supporting */
  role?: string
  /** 番位，1 起，缺省按序递增 */
  ord?: number
}

export interface MergeItem {
  resultId: string
  matchStatus: string
  ipId: string | null
  title: string
  year: number | null
  overview?: string | null
  airDate?: string | null
  foreignName?: string | null
  poster?: string | null
  season?: number | null
  episode?: number | null
  directors?: string[]
  cast?: MergeCastInput[]
  tags?: string[]
  /** 匹配置信度 0–1；低于 0.8 不写回、记为冲突（TC-029） */
  confidence?: number | null
  sourceUrl?: string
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
  /** 低置信 / 冲突未自动覆盖的 resultId（TC-029 / TC-034） */
  conflicts: string[]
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
  overview?: string | null
  airDate?: string | null
  foreignName?: string | null
  at: number
}

class MergeError extends Error {
  kind: 'target_missing' | 'shard_failed'

  constructor(kind: 'target_missing' | 'shard_failed', message: string) {
    super(message)
    this.kind = kind
  }
}

/** 与 crawler 侧门槛同口径：整数化比较，0.8 达标（TC-029） */
function isLowConfidence(confidence: number | null | undefined): boolean {
  return typeof confidence === 'number' && Math.round(confidence * 100) < 80
}

function readMeta(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM library_meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

function writeMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    `INSERT INTO library_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value)
}

function writeOverride(db: DatabaseSync, ipId: string, override: MergeOverride): void {
  writeMeta(db, `${MERGE_OVERRIDE_PREFIX}${ipId}`, JSON.stringify(override))
}

const clean = (v: string | null | undefined): string | null => {
  if (v === null || v === undefined) return null
  const t = v.trim()
  return t === '' ? null : t
}

function tagIdOf(name: string): string {
  return 'tag_' + createHash('sha256').update(normalizeTitle(name)).digest('hex').slice(0, 32)
}

/**
 * 确认后的合并：单事务内「写 `library_ip` 扩展列 → 写人物 / 角色 / 季集关系 / 标签 → 写 `mergeOverride:<ipId>` → 生成分片」。
 * 低置信条目不写库、记入 `conflicts`；分片写失败整体 `ROLLBACK`，`dataVersion` 不前移（S-38、S-39、TC-029、TC-033）。
 */
export function mergeConfirmed(db: DatabaseSync, resourceRoot: string, opts: MergeOptions): MergeOutcome {
  const confirmed = opts.items.filter(
    (item) => item.matchStatus === 'confirmed' && item.ipId !== null && item.ipId !== '',
  )
  const previousVersion = Number(readMeta(db, 'dataVersion:library') ?? '0')
  if (confirmed.length === 0) {
    return { ok: true, changed: false, applied: 0, dataVersion: previousVersion, merged: [], conflicts: [] }
  }

  const conflicts: string[] = []
  const applicable: MergeItem[] = []
  for (const item of confirmed) {
    if (isLowConfidence(item.confidence)) conflicts.push(item.resultId)
    else applicable.push(item)
  }
  if (applicable.length === 0) {
    return { ok: true, changed: false, applied: 0, dataVersion: previousVersion, merged: [], conflicts }
  }

  const now = opts.now ?? Date.now()
  db.exec('BEGIN')
  try {
    const update = db.prepare(
      `UPDATE library_ip SET
         title = ?,
         year = ?,
         overview = COALESCE(?, overview),
         air_date = COALESCE(?, air_date),
         foreign_name = COALESCE(?, foreign_name),
         poster = COALESCE(?, poster),
         season = COALESCE(?, season),
         episode = COALESCE(?, episode),
         updated_at = ?
       WHERE id = ?`,
    )
    const insertEdge = db.prepare(
      'INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, ?, ?)',
    )
    const insertSeries = db.prepare(
      `INSERT OR IGNORE INTO library_ip (id, kind, content_type, title, year, shard, updated_at)
       VALUES (?, 'tvseries', NULL, ?, ?, '', ?)`,
    )
    const insertSeason = db.prepare(
      `INSERT OR IGNORE INTO library_ip (id, kind, content_type, title, year, num, shard, updated_at)
       VALUES (?, 'season', NULL, ?, ?, ?, '', ?)`,
    )
    const insertTag = db.prepare('INSERT OR IGNORE INTO library_tag (id, zh_name, foreign_name) VALUES (?, ?, NULL)')
    const insertIpTag = db.prepare('INSERT OR IGNORE INTO library_ip_tag (ip_id, tag_id, ord) VALUES (?, ?, ?)')

    for (const item of applicable) {
      const ipId = item.ipId as string
      const result = update.run(
        item.title,
        item.year,
        clean(item.overview),
        clean(item.airDate),
        clean(item.foreignName),
        clean(item.poster),
        item.season ?? null,
        item.episode ?? null,
        now,
        ipId,
      )
      if (Number(result.changes) === 0) throw new MergeError('target_missing', `目标已删除：${ipId}`)
      writeOverride(db, ipId, {
        title: item.title,
        year: item.year,
        overview: clean(item.overview),
        airDate: clean(item.airDate),
        foreignName: clean(item.foreignName),
        at: now,
      })

      // 导演 / 演员 / 角色：按 (ip_id, person_id, role) 幂等 upsert，新来源不删旧值（TC-034）
      const directors = (item.directors ?? []).map((name) => name.trim()).filter((name) => name !== '')
      if (directors.length > 0) {
        const existing = (
          db
            .prepare(
              `SELECT p.name FROM library_credit c JOIN library_person p ON p.id = c.person_id
               WHERE c.ip_id = ? AND c.role = 'director' ORDER BY p.name`,
            )
            .all(ipId) as unknown as { name: string }[]
        ).map((row) => row.name)
        const incoming = [...new Set(directors)].sort()
        const differs = existing.length > 0 && JSON.stringify(existing) !== JSON.stringify(incoming)
        if (differs) {
          writeMeta(
            db,
            `${MERGE_CONFLICT_PREFIX}${ipId}`,
            JSON.stringify({ at: now, source: item.sourceUrl ?? null, field: 'directors', existing, incoming }),
          )
          if (!conflicts.includes(item.resultId)) conflicts.push(item.resultId)
        }
        directors.forEach((name, index) => {
          addCredit(db, { ipId, name, role: 'director', ord: index + 1 }, now)
        })
      }
      const cast = (item.cast ?? []).filter((entry) => entry.actor !== undefined && entry.actor.trim() !== '')
      cast.forEach((entry, index) => {
        const character = clean(entry.character)
        addCredit(
          db,
          {
            ipId,
            name: entry.actor.trim(),
            role: 'actor',
            ord: entry.ord ?? index + 1,
            characterName: character ?? undefined,
            castRole: entry.role ?? 'supporting',
          },
          now,
        )
        if (character !== null) {
          addCredit(db, { ipId, name: character, role: 'character', ord: entry.ord ?? index + 1 }, now)
        }
      })

      // 季集关系：season_episode（+ series_season 兜底节点）
      if (item.season != null && item.episode != null) {
        const seriesId = computeGroupId('tvseries', '', normalizeTitle(item.title))
        const seasonId = computeGroupId('season', seriesId, String(item.season))
        insertSeries.run(seriesId, item.title, item.year, now)
        insertSeason.run(seasonId, item.title, item.year, item.season, now)
        insertEdge.run(seriesId, seasonId, 'series_season', item.season)
        insertEdge.run(seasonId, ipId, 'season_episode', item.episode)
      }

      ;(item.tags ?? [])
        .map((name) => name.trim())
        .filter((name) => name !== '')
        .forEach((name, index) => {
          const tagId = tagIdOf(name)
          insertTag.run(tagId, name)
          insertIpTag.run(ipId, tagId, index + 1)
        })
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
      applied: applicable.length,
      dataVersion: shards.dataVersion,
      merged: applicable.map((item) => item.resultId),
      conflicts,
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
 * 这里按 `mergeOverride:*` 写回（S-38）；旧格式（只有 title / year）可读。
 */
export function reapplyMergeOverrides(db: DatabaseSync): number {
  const rows = db
    .prepare("SELECT key, value FROM library_meta WHERE key LIKE 'mergeOverride:%'")
    .all() as unknown as { key: string; value: string }[]
  if (rows.length === 0) return 0
  const update = db.prepare(
    `UPDATE library_ip SET
       title = ?,
       year = ?,
       overview = COALESCE(?, overview),
       air_date = COALESCE(?, air_date),
       foreign_name = COALESCE(?, foreign_name),
       updated_at = COALESCE(?, updated_at)
     WHERE id = ?`,
  )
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
    applied += Number(
      update.run(
        override.title,
        override.year ?? null,
        clean(override.overview),
        clean(override.airDate),
        clean(override.foreignName),
        override.at ?? null,
        ipId,
      ).changes,
    )
  }
  return applied
}
