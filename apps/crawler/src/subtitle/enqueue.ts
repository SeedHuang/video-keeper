import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { buildSubtitleSearchTarget } from './search.ts'

/** 「已有中文字幕」= zh / chs / cht（大小写不敏感，S-42） */
export const CHINESE_SUBTITLE_LANGS = ['zh', 'chs', 'cht'] as const
/** 抓取落盘目录：`media/subtitles/<ipId>/<lang>.<ext>`（S-50） */
export const SUBTITLE_LANG_DIR = 'media/subtitles'

export type EnqueueSkipReason =
  | 'local_subtitle'
  | 'bound_subtitle'
  | 'embedded_track'
  | 'job_pending'
  | 'not_video'
  | 'ip_not_found'

export interface EnqueueItem {
  ipId: string
  state: 'queued' | 'skipped' | 'rejected'
  reason: EnqueueSkipReason | null
  jobId: string | null
}

export interface EnqueueResult {
  created: number
  skipped: number
  disabled?: boolean
  reason?: string
  items: EnqueueItem[]
}

export interface EnqueueOptions {
  /** `crawler.db`：入队只写 `subtitle_job` */
  db: DatabaseSync
  /** `library.db`：只读判断本地是否已有字幕 / 已绑定 / 内嵌轨 */
  libraryDb: DatabaseSync
  now: () => number
  /** 数据列与默认值，不作分支条件（S-45） */
  provider?: string
  /** 空 token 时整块禁用：不建行、不发请求（S-47） */
  providerConfigured?: boolean
  newId?: () => string
}

interface IpRow {
  id: string
  kind: string
  title: string
  year: number | null
}

interface FileRow {
  id: string
  path: string
  lang: string | null
  probe_state: string
  probe_json: string | null
}

interface LocalHit {
  reason: EnqueueSkipReason
  detail: string
}

function dirOf(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return cut < 0 ? '' : path.slice(0, cut)
}

/** 文件名倒数第二段当语种：`片名.2019.zh.srt` → `zh` */
function languageTokenOf(path: string): string | null {
  const base = path.split(/[\\/]/).pop() ?? ''
  const parts = base.toLowerCase().split('.')
  if (parts.length < 3) return null
  return parts[parts.length - 2] ?? null
}

export function isChineseLang(token: string | null): boolean {
  if (token === null) return false
  const value = token.toLowerCase()
  if (CHINESE_SUBTITLE_LANGS.includes(value as (typeof CHINESE_SUBTITLE_LANGS)[number])) return true
  return value.startsWith('zh-') || value === 'chi' || value === 'zho'
}

/** 内嵌字幕轨只看 `probe_state='ok'` 的探测结果；字段缺失按「不判内嵌，继续抓」降级（PRD §7 遗留 3） */
export function hasEmbeddedSubtitle(file: { probe_state: string; probe_json: string | null }): boolean {
  if (file.probe_state !== 'ok' || file.probe_json === null) return false
  try {
    const probe = JSON.parse(file.probe_json) as Record<string, unknown>
    const list = probe.subtitles ?? probe.subtitle_streams
    if (Array.isArray(list) && list.length > 0) return true
    const count = probe.subtitle_count
    if (typeof count === 'number' && count > 0) return true
    const streams = probe.streams
    if (Array.isArray(streams)) {
      return streams.some((stream) => (stream as { codec_type?: unknown }).codec_type === 'subtitle')
    }
    return false
  } catch {
    return false
  }
}

/** 三处本地检查：已绑定字幕 → 内嵌轨 → 同目录中文字幕（S-42） */
function detectLocal(libraryDb: DatabaseSync, ipId: string): LocalHit | null {
  const primary = libraryDb
    .prepare(
      `SELECT f.id, f.path, f.lang, f.probe_state, f.probe_json
       FROM library_binding b JOIN library_file f ON f.id = b.material_id
       WHERE b.ip_id = ? AND b.role = 'primary' AND f.state <> 'missing'`,
    )
    .all(ipId) as unknown as FileRow[]

  const bound = libraryDb
    .prepare(
      `SELECT count(*) AS n FROM library_binding b JOIN library_file f ON f.id = b.material_id
       WHERE b.ip_id = ? AND b.role = 'subtitle' AND f.state <> 'missing'`,
    )
    .get(ipId) as { n: number }
  if (bound.n > 0) return { reason: 'bound_subtitle', detail: `已绑定字幕 ${bound.n} 条` }

  if (primary.some((file) => hasEmbeddedSubtitle(file))) {
    return { reason: 'embedded_track', detail: '视频内嵌字幕轨，不重复抓取' }
  }

  const dirs = new Set(primary.map((file) => dirOf(file.path)))
  dirs.add(`${SUBTITLE_LANG_DIR}/${ipId}`)
  const subtitles = libraryDb
    .prepare("SELECT id, path, lang, probe_state, probe_json FROM library_file WHERE kind = 'subtitle' AND state <> 'missing'")
    .all() as unknown as FileRow[]
  for (const row of subtitles) {
    if (!dirs.has(dirOf(row.path))) continue
    const token = row.lang ?? languageTokenOf(row.path)
    if (isChineseLang(token)) return { reason: 'local_subtitle', detail: `本地已有中文字幕：${row.path}` }
  }
  return null
}

/**
 * 入队：三处本地命中建 `skipped` 行（零请求、`attempts` 保持 0），
 * 音频类 IP 直接拒（不建行）；其余建 `queued` 行（S-42、S-43、S-47）。
 */
export function enqueueSubtitleJobs(ipIds: string[], options: EnqueueOptions): EnqueueResult {
  if (options.providerConfigured === false) {
    return { created: 0, skipped: 0, disabled: true, reason: 'provider_not_configured', items: [] }
  }

  const provider = options.provider ?? 'assrt'
  const newId = options.newId ?? (() => randomUUID())
  const now = options.now()
  const insert = options.db.prepare(
    `INSERT INTO subtitle_job (id, ip_id, provider, query, state, attempts, error, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
  )

  const result: EnqueueResult = { created: 0, skipped: 0, items: [] }
  const seen = new Set<string>()
  for (const ipId of ipIds) {
    if (seen.has(ipId)) continue
    seen.add(ipId)

    const ip = options.libraryDb.prepare('SELECT id, kind, title, year FROM library_ip WHERE id = ?').get(ipId) as
      | IpRow
      | undefined
    if (ip === undefined) {
      result.items.push({ ipId, state: 'rejected', reason: 'ip_not_found', jobId: null })
      result.skipped += 1
      continue
    }
    if (ip.kind === 'music' || ip.kind === 'audio') {
      // 只补视频：音频类不入队，`subtitle_job` 不新增（TC-B3-03）
      result.items.push({ ipId, state: 'rejected', reason: 'not_video', jobId: null })
      result.skipped += 1
      continue
    }

    const target = buildSubtitleSearchTarget(options.libraryDb, ipId)
    const query =
      target?.label && target.label !== '' ? target.label : ip.year === null ? ip.title : `${ip.title} ${ip.year}`
    const hit = detectLocal(options.libraryDb, ipId)
    if (hit !== null) {
      const jobId = newId()
      insert.run(jobId, ipId, provider, query, 'skipped', hit.detail, now)
      result.skipped += 1
      result.items.push({ ipId, state: 'skipped', reason: hit.reason, jobId })
      continue
    }

    // 已有排队/执行中的任务时不重复入队，避免连点重复消耗字幕源配额
    const pending = options.db
      .prepare(
        "SELECT id FROM subtitle_job WHERE ip_id = ? AND state IN ('queued', 'running') ORDER BY created_at DESC LIMIT 1",
      )
      .get(ipId) as { id: string } | undefined
    if (pending !== undefined) {
      result.skipped += 1
      result.items.push({ ipId, state: 'skipped', reason: 'job_pending', jobId: pending.id })
      continue
    }

    const jobId = newId()
    insert.run(jobId, ipId, provider, query, 'queued', null, now)
    result.created += 1
    result.items.push({ ipId, state: 'queued', reason: null, jobId })
  }
  return result
}
