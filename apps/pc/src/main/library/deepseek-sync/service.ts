import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DeepSeekConfig } from '../../config/deepseek.ts'
import { DeepSeekClient, type ParsedOutcome } from './client.ts'
import { applyDetailResult, bindMaterial, ensureEpisodeIp, ensureLeafIp, ensureSeriesRoot } from './merge.ts'
import { parseSyncKey, resolveEpisodeRootKey, syncEpisodeKey, syncRootKey } from './normalize.ts'
import { buildPlan, detailKindOfKind, type PlanAction, type PlanItem, type SyncMode } from './planner.ts'
import {
  buildClassifyRequest,
  buildDetailRequest,
  parseClassifyResponse,
  parseDetailResponse,
  type Candidate,
  type ClassifyType,
  type DetailData,
  type DetailKind,
  type DetailRequestItem,
  type ParsedDetail,
  type WebCandidate,
  type WebSearchResult,
} from './prompts.ts'
import type { WebLookup } from './web-lookup.ts'
import { buildShards } from '../shards.ts'
import { COVER_KINDS } from '../covers/service.ts'
import { resolveIpParents } from '../hierarchy.ts'
import { computeGroupId, normalizeTitle } from '../identity.ts'
import { formatIpTitle, resolveIpDisplayTitle } from '../query.ts'

export const SYNC_SCHEMA_VERSION = 1

/** 支持联网预查候选的作品根类型（豆瓣/TMDB 以影视为主） */
const WEB_LOOKUP_KINDS = new Set<DetailKind>(['movie', 'tvseries', 'shortVideo'])

const webToCandidate = (web: WebCandidate): Candidate => ({
  title: web.title,
  foreignName: web.foreignName,
  year: web.year,
  type: web.type,
  overview: web.overview,
})

/** 按对象类型生成网页搜索请求词 */
function buildWebSearchQuery(base: DetailRequestItem, kind: DetailKind): string {
  const name = base.name.trim()
  const year = base.year !== null && base.year !== undefined ? ` ${base.year}` : ''
  switch (kind) {
    case 'episode': {
      const season = (base.season ?? 1) > 1 ? `第${base.season}季 ` : ''
      return `${name}${year} ${season}第${base.episode ?? 1}集 演员 角色 剧情`
    }
    case 'tvseries':
      return `${name}${year} 电视剧 演员表 角色 导演 原著 作者 简介`
    case 'movie':
      return `${name}${year} 电影 演员表 角色 导演 原著 作者 简介`
    case 'shortVideo':
      return `${name}${year} 短片 演员表 角色 导演 原著 作者 简介`
    case 'music':
      return `${name}${year} 歌曲 歌手 专辑 作词 作曲`
    case 'audiobook':
      return `${name}${year} 有声书 原著 作者 演播`
    default:
      return `${name}${year}`.trim()
  }
}

/** 剧集根的网页资料兜底成单集可落库的数据：单集专属资料缺失时至少保留剧集的导演/演员/标签 */
function episodeFallbackData(web: WebCandidate): DetailData {
  const data: DetailData = {}
  if (web.directors && web.directors.length > 0) data.directors = web.directors
  if (web.cast && web.cast.length > 0) {
    data.cast = web.cast.map((actor) => ({ actor, character: null, role: 'supporting' }))
  }
  if (web.tags && web.tags.length > 0) data.tags = web.tags
  return data
}

/** 从联网候选里挑与当前结果最匹配的一条（先同年份，再同标题，否则用第一条） */
function pickWebFacts(web: WebCandidate[], data: DetailData | null, kind: DetailKind): WebCandidate | undefined {
  if (web.length === 0) return undefined
  if (kind !== 'episode' && data?.year !== undefined) {
    const sameYear = web.find((c) => c.year === data.year)
    if (sameYear !== undefined) return sameYear
  }
  if (data?.zhName) {
    const norm = normalizeTitle(data.zhName)
    const sameTitle = web.find((c) => normalizeTitle(c.title) === norm)
    if (sameTitle !== undefined) return sameTitle
  }
  return web[0]
}

/** 模型返回 ok 但漏了演员/导演/标签等字段时，用联网查到的真实资料补齐（不覆盖模型已给出的值） */
function fillFromWeb(data: DetailData, web: WebCandidate, kind: DetailKind): DetailData {
  const next: DetailData = { ...data }
  if ((!next.directors || next.directors.length === 0) && web.directors && web.directors.length > 0) {
    next.directors = [...web.directors]
  }
  if ((!next.cast || next.cast.length === 0) && web.cast && web.cast.length > 0) {
    next.cast = web.cast.map((actor) => ({ actor, character: null, role: 'supporting' }))
  }
  if ((!next.tags || next.tags.length === 0) && web.tags && web.tags.length > 0) {
    next.tags = [...web.tags]
  }
  if (kind !== 'episode') {
    if (!next.overview && web.overview) next.overview = web.overview
    if (!next.foreignName && web.foreignName) next.foreignName = web.foreignName
    if (next.year === undefined && web.year !== null) next.year = web.year ?? undefined
    if (!next.poster && web.poster) next.poster = web.poster
  }
  return next
}

/** 模型仍判 ambiguous / not_found 时，用联网查到的真实候选/网页搜索摘要兜底 */
function mergeWebCandidates(
  parsed: ParsedDetail,
  web: WebCandidate[] | undefined,
  kind: DetailKind,
  webResults?: WebSearchResult[],
): ParsedDetail {
  if (parsed.status === 'ok') {
    if (!web || web.length === 0) return parsed
    const facts = pickWebFacts(web, parsed.data, kind)
    if (facts === undefined) return parsed
    return { ...parsed, data: fillFromWeb(parsed.data ?? {}, facts, kind) }
  }
  if (parsed.status === 'not_found') {
    if (kind === 'episode') {
      if (web && web.length > 0) {
        const top = web.find((c) => c.directors?.length || c.cast?.length || c.tags?.length) ?? web[0]
        return { key: parsed.key, status: 'ok', data: episodeFallbackData(top), candidates: [], error: null }
      }
      const firstText = webResults?.find((r) => r.summary !== '' || r.snippet !== '')
      if (firstText) {
        return {
          key: parsed.key,
          status: 'ok',
          data: { overview: (firstText.summary || firstText.snippet).slice(0, 500) },
          candidates: [],
          error: null,
        }
      }
      return parsed
    }
    if (!web || web.length === 0) return parsed
    return { key: parsed.key, status: 'ambiguous', data: null, candidates: web.map(webToCandidate).slice(0, 8), error: null }
  }
  if (!web || web.length === 0) return parsed
  if (parsed.status !== 'ambiguous') return parsed
  const seen = new Set<string>()
  const merged: Candidate[] = []
  for (const candidate of [...web.map(webToCandidate), ...parsed.candidates]) {
    const key = `${normalizeTitle(candidate.title)}|${candidate.year ?? ''}|${candidate.type}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(candidate)
  }
  return { ...parsed, candidates: merged.slice(0, 10) }
}

export type SyncRunMode = SyncMode | 'resync'

export interface SyncRunVM {
  id: string
  mode: SyncRunMode
  status: 'running' | 'succeeded' | 'cancelled' | 'failed' | 'interrupted'
  total: number
  done: number
  succeeded: number
  failed: number
  ambiguous: number
  skipped: number
  cancelled: number
  error: string | null
  startedAt: number
  finishedAt: number | null
}

export interface SyncItemVM {
  runId: string
  key: string
  label: string
  kind: string | null
  stage: string
  status: string
  candidates: Candidate[]
  error: string | null
  attempts: number
  updatedAt: number
}

export type CandidateInput = Candidate

export interface PendingChoice {
  key: string
  label: string
  localTitle: string | null
  candidates: Candidate[]
}

export interface SyncPreviewVM {
  mode: SyncMode
  roots: number
  episodes: number
  unboundFiles: number
  objects: number
  byKind: Record<string, number>
  estimatedBatches: { classify: number; detail: number }
  estimatedTokens: { min: number; max: number }
}

export interface SyncStateVM {
  active: SyncRunVM | null
  latest: SyncRunVM | null
  pendingChoices: PendingChoice[]
  runs: SyncRunVM[]
}

export interface ListBlock<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  counts: Record<string, number>
}

export type StartResult =
  | { ok: true; runId: string }
  | { ok: false; error: 'not_configured' | 'E_INVALID_MODE' | 'E_SYNC_RUNNING' | 'E_NO_TARGET'; status: number }
export type ChooseResult =
  | { ok: true; status: 'choosing' }
  | { ok: false; code: 'E_AMBIGUOUS_NOT_FOUND' | 'E_CANDIDATE_INVALID' | 'E_CHOOSE_IN_PROGRESS'; status: number }
export type CancelResult = { ok: true } | { error: 'E_RUN_NOT_FOUND' | 'E_RUN_NOT_RUNNING'; status: number }
export type RetryResult =
  | { ok: true; runId: string | null; count: number }
  | { ok?: false; error: 'E_RUN_NOT_FOUND' | 'E_SYNC_RUNNING'; status: number }

export interface DeepSeekSyncDeps {
  db: DatabaseSync
  deepseek: DeepSeekConfig
  getResourceRoot: () => string
  deviceId?: string
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  shardWrite?: (path: string, value: unknown) => void
  /** 封面解析：音乐/有声书详情写入成功后调用（可失败，不影响同步结果） */
  covers?: { resolveForIp: (ipId: string) => Promise<unknown> }
  /** 查详情前先联网找候选（豆瓣/TMDB）；未注入或查不到时回退模型自身知识 */
  webLookup?: WebLookup
  /** DeepSeek 官方网页搜索接口；结果作为 webResults 交给模型提取事实 */
  webSearch?: (input: { query: string; count?: number; signal?: AbortSignal }) => Promise<WebSearchResult[]>
}

interface RunRow {
  id: string
  mode: string
  status: string
  total: number
  done: number
  succeeded: number
  failed: number
  ambiguous: number
  skipped: number
  cancelled: number
  error: string | null
  started_at: number
  finished_at: number | null
}
interface ItemRow {
  run_id: string
  key: string
  label: string
  source_paths: string | null
  kind: string | null
  stage: string
  status: string
  candidates_json: string | null
  error: string | null
  attempts: number
  updated_at: number
}
interface SyncRow {
  key: string
  ip_id: string | null
  kind: string | null
  status: string
  candidates_json: string | null
  fail_count: number
}

const mapRun = (row: RunRow): SyncRunVM => ({
  id: row.id,
  mode: row.mode as SyncRunMode,
  status: row.status as SyncRunVM['status'],
  total: row.total,
  done: row.done,
  succeeded: row.succeeded,
  failed: row.failed,
  ambiguous: row.ambiguous,
  skipped: row.skipped,
  cancelled: row.cancelled,
  error: row.error,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
})

const parseJsonArray = <T>(raw: string | null): T[] => {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? (v as T[]) : []
  } catch {
    return []
  }
}

const mapItem = (row: ItemRow): SyncItemVM => ({
  runId: row.run_id,
  key: row.key,
  label: row.label,
  kind: row.kind,
  stage: row.stage,
  status: row.status,
  candidates: parseJsonArray<Candidate>(row.candidates_json),
  error: row.error,
  attempts: row.attempts,
  updatedAt: row.updated_at,
})

const chunk = <T>(list: T[], size: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}
const byKey = (a: PlanItem, b: PlanItem): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

const isCandidate = (value: unknown): value is Candidate => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const v = value as Record<string, unknown>
  if (typeof v.title !== 'string' || v.title.trim() === '') return false
  if (typeof v.type !== 'string' || v.type.trim() === '') return false
  if (v.year !== null && !(typeof v.year === 'number' && Number.isInteger(v.year))) return false
  if (v.foreignName !== null && v.foreignName !== undefined && typeof v.foreignName !== 'string') return false
  if (v.overview !== null && v.overview !== undefined && typeof v.overview !== 'string') return false
  return true
}

const sameCandidate = (a: Candidate, b: Candidate): boolean =>
  a.title === b.title &&
  (a.foreignName ?? null) === (b.foreignName ?? null) &&
  (a.year ?? null) === (b.year ?? null) &&
  a.type === b.type &&
  (a.overview ?? null) === (b.overview ?? null)

interface ItemPatch {
  label?: string
  kind?: string | null
  stage?: string
  status?: string
  candidatesJson?: string | null
  error?: string | null
}

export class DeepSeekSyncService {
  private readonly deps: DeepSeekSyncDeps
  private readonly now: () => number
  private readonly choosing = new Set<string>()
  private chooseTasks: Array<Promise<void>> = []
  private controller: AbortController | null = null
  private running: string | null = null
  private runTask: Promise<void> | null = null
  private lastWrote = false
  private coverTargets: Map<string, string> | null = null
  /** 本轮已成功的根对象有效标题/年份：供后续同作品单集查询复用 */
  private readonly rootResolved = new Map<string, { title: string; year: number | null }>()
  /** 服务级唯一客户端：run 与 choose 共享，保证任意相邻请求由同一 client 落实最小间隔 */
  private readonly client: DeepSeekClient
  /** 服务级串行队列：任意时刻最多 1 个在途请求 */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(deps: DeepSeekSyncDeps) {
    this.deps = deps
    this.now = deps.now ?? Date.now
    this.client = new DeepSeekClient({ config: deps.deepseek, sleep: deps.sleep, now: this.now })
    this.recover()
  }

  get activeRunId(): string | null {
    return this.running
  }

  preview(mode: SyncMode): SyncPreviewVM {
    const plan = buildPlan(this.deps.db, mode)
    return {
      mode,
      roots: plan.counts.roots,
      episodes: plan.counts.episodes,
      unboundFiles: plan.counts.unboundFiles,
      objects: plan.counts.objects,
      byKind: plan.counts.byKind,
      estimatedBatches: plan.estimatedBatches,
      estimatedTokens: plan.estimatedTokens,
    }
  }

  start(mode: SyncMode, opts: { maxRequests?: number | null } = {}): StartResult {
    if (mode !== 'incremental' && mode !== 'full') return { ok: false, error: 'E_INVALID_MODE', status: 400 }
    if (!this.deps.deepseek.getStatus().configured) return { ok: false, error: 'not_configured', status: 400 }
    if (this.running !== null) return { ok: false, error: 'E_SYNC_RUNNING', status: 409 }
    const now = this.now()
    const plan = buildPlan(this.deps.db, mode)
    const runId = this.newRunId()
    this.deps.db
      .prepare("INSERT INTO library_sync_run (id, mode, status, total, started_at) VALUES (?, ?, 'running', ?, ?)")
      .run(runId, mode, plan.items.filter((i) => i.action !== 'skip_garbage').length, now)
    this.insertItemRows(runId, plan.items, now)
    const controller = new AbortController()
    this.controller = controller
    this.running = runId
    this.runTask = this.execute(runId, plan.items, controller.signal, opts.maxRequests ?? null).finally(() => {
      if (this.running === runId) {
        this.running = null
        this.controller = null
      }
    })
    return { ok: true, runId }
  }

  /** 仅重新同步选中的 IP：复用全量计划中属于目标 IP 的对象，强制重新查询并覆盖其信息 */
  startSelected(ipIds: string[], opts: { maxRequests?: number | null } = {}): StartResult {
    if (!this.deps.deepseek.getStatus().configured) return { ok: false, error: 'not_configured', status: 400 }
    if (this.running !== null) return { ok: false, error: 'E_SYNC_RUNNING', status: 409 }
    const targets = new Set(
      ipIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '').map((id) => id.trim()),
    )
    if (targets.size === 0) return { ok: false, error: 'E_NO_TARGET', status: 400 }

    const db = this.deps.db
    const plan = buildPlan(db, 'full')
    const picked = new Map<string, PlanItem>()
    for (const item of plan.items) {
      if (item.action === 'skip_garbage' || item.ipId === null || !targets.has(item.ipId)) continue
      picked.set(item.key, item)
    }
    // 选中的是剧集根（tvseries）时，连同其下已绑定的单集一起重新同步
    const pickedSeriesRoots = new Set<string>()
    for (const item of [...picked.values()]) {
      if (item.key.startsWith('episode|') || item.ipId === null) continue
      const row = db.prepare('SELECT kind FROM library_ip WHERE id = ?').get(item.ipId) as { kind: string } | undefined
      if (row?.kind === 'tvseries') pickedSeriesRoots.add(item.key)
    }
    if (pickedSeriesRoots.size > 0) {
      for (const item of plan.items) {
        if (item.action === 'skip_garbage' || !item.key.startsWith('episode|') || picked.has(item.key)) continue
        const rootKey = resolveEpisodeRootKey(item.key)
        if (rootKey !== null && pickedSeriesRoots.has(rootKey)) picked.set(item.key, item)
      }
    }
    // 计划未覆盖的目标（历史同步记录导致计划裁剪等）：按库行兜底构造
    for (const ipId of targets) {
      if ([...picked.values()].some((item) => item.ipId === ipId)) continue
      const fallback = this.selectedFallbackItem(ipId)
      if (fallback !== null && !picked.has(fallback.key)) picked.set(fallback.key, fallback)
    }

    const items: PlanItem[] = [...picked.values()]
      .sort(byKey)
      .map((item) => {
        if (item.key.startsWith('episode|')) {
          return { ...item, action: 'sync' as const, candidatesJson: null, detailKind: 'episode' as const, kind: null }
        }
        const kind = item.kind === 'unknown' ? null : item.kind
        return {
          ...item,
          action: 'sync' as const,
          candidatesJson: null,
          kind,
          detailKind: kind !== null ? detailKindOfKind(kind) : null,
        }
      })
    if (items.length === 0) return { ok: false, error: 'E_NO_TARGET', status: 400 }

    const now = this.now()
    const runId = this.newRunId()
    db.prepare("INSERT INTO library_sync_run (id, mode, status, total, started_at) VALUES (?, 'resync', 'running', ?, ?)").run(
      runId,
      items.length,
      now,
    )
    this.insertItemRows(runId, items, now)
    const controller = new AbortController()
    this.controller = controller
    this.running = runId
    this.runTask = this.execute(runId, items, controller.signal, opts.maxRequests ?? null, {
      seriesKindFallback: true,
    }).finally(() => {
      if (this.running === runId) {
        this.running = null
        this.controller = null
      }
    })
    return { ok: true, runId }
  }

  state(): SyncStateVM {
    const db = this.deps.db
    const runs = (
      db.prepare('SELECT * FROM library_sync_run ORDER BY started_at DESC, rowid DESC LIMIT 20').all() as unknown as RunRow[]
    ).map(mapRun)
    const active = runs.find((r) => r.status === 'running') ?? null
    const latest = runs[0] ?? null
    const syncRows = db.prepare("SELECT * FROM library_deepseek_sync WHERE status = 'ambiguous' ORDER BY key").all() as unknown as SyncRow[]
    const pendingChoices: PendingChoice[] = []
    for (const row of syncRows) {
      if (this.choosing.has(row.key)) continue
      const labelRow = db
        .prepare('SELECT label FROM library_sync_item WHERE key = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1')
        .get(row.key) as { label: string } | undefined
      const ipRow = row.ip_id
        ? (db.prepare('SELECT title FROM library_ip WHERE id = ?').get(row.ip_id) as { title: string } | undefined)
        : undefined
      pendingChoices.push({
        key: row.key,
        label: labelRow?.label ?? row.key,
        localTitle: ipRow?.title ?? null,
        candidates: parseJsonArray<Candidate>(row.candidates_json),
      })
    }
    return { active, latest, pendingChoices, runs }
  }

  items(runId: string, q: { status?: string; page?: number; pageSize?: number } = {}): ListBlock<SyncItemVM> {
    const db = this.deps.db
    const page = Math.max(1, Math.trunc(q.page ?? 1))
    const pageSize = Math.min(200, Math.max(1, Math.trunc(q.pageSize ?? 50)))
    const where: string[] = ['run_id = ?']
    const params: Array<string | number> = [runId]
    if (q.status) {
      where.push('status = ?')
      params.push(q.status)
    }
    const whereSql = where.join(' AND ')
    const total = (db.prepare(`SELECT COUNT(*) AS c FROM library_sync_item WHERE ${whereSql}`).get(...params) as { c: number }).c
    const rows = db
      .prepare(`SELECT * FROM library_sync_item WHERE ${whereSql} ORDER BY key LIMIT ? OFFSET ?`)
      .all(...params, pageSize, (page - 1) * pageSize) as unknown as ItemRow[]
    const countRows = db
      .prepare('SELECT status, COUNT(*) AS c FROM library_sync_item WHERE run_id = ? GROUP BY status')
      .all(runId) as { status: string; c: number }[]
    const counts: Record<string, number> = {}
    for (const r of countRows) counts[r.status] = r.c
    return { items: rows.map(mapItem), total, page, pageSize, counts }
  }

  choose(key: string, candidate: Candidate): ChooseResult {
    if (!isCandidate(candidate)) return { ok: false, code: 'E_CANDIDATE_INVALID', status: 422 }
    const row = this.deps.db
      .prepare('SELECT key, ip_id, kind, status, candidates_json, fail_count FROM library_deepseek_sync WHERE key = ?')
      .get(key) as SyncRow | undefined
    if (!row || row.status !== 'ambiguous') return { ok: false, code: 'E_AMBIGUOUS_NOT_FOUND', status: 404 }
    if (this.choosing.has(key)) return { ok: false, code: 'E_CHOOSE_IN_PROGRESS', status: 409 }
    const candidates = parseJsonArray<Candidate>(row.candidates_json)
    const normalized: Candidate = {
      title: candidate.title,
      foreignName: candidate.foreignName ?? null,
      year: candidate.year ?? null,
      type: candidate.type,
      overview: candidate.overview ?? null,
    }
    if (!candidates.some((c) => sameCandidate(c, normalized))) {
      return { ok: false, code: 'E_CANDIDATE_INVALID', status: 422 }
    }
    this.choosing.add(key)
    const latest = this.latestItemRow(key)
    if (latest) this.updateItem(latest.run_id, key, { status: 'choosing', stage: 'detail', error: null })
    const task = this.runChoose(key, normalized).finally(() => {
      this.chooseTasks = this.chooseTasks.filter((t) => t !== task)
    })
    this.chooseTasks.push(task)
    return { ok: true, status: 'choosing' }
  }

  cancel(runId: string): CancelResult {
    const row = this.deps.db.prepare('SELECT id, status FROM library_sync_run WHERE id = ?').get(runId) as
      | { id: string; status: string }
      | undefined
    if (!row) return { error: 'E_RUN_NOT_FOUND', status: 404 }
    if (row.status !== 'running') return { error: 'E_RUN_NOT_RUNNING', status: 409 }
    if (this.running === runId) this.controller?.abort()
    else this.deps.db.prepare("UPDATE library_sync_run SET status = 'cancelled', finished_at = ? WHERE id = ?").run(this.now(), runId)
    return { ok: true }
  }

  retry(runId: string): RetryResult {
    const db = this.deps.db
    const run = db.prepare('SELECT id, status FROM library_sync_run WHERE id = ?').get(runId) as
      | { id: string; status: string }
      | undefined
    if (!run) return { error: 'E_RUN_NOT_FOUND', status: 404 }
    if (this.running !== null) return { error: 'E_SYNC_RUNNING', status: 409 }
    const rows = db
      .prepare("SELECT * FROM library_sync_item WHERE run_id = ? AND status IN ('failed','cancelled','ambiguous','pending') ORDER BY key")
      .all(runId) as unknown as ItemRow[]
    if (rows.length === 0) return { ok: true, runId: null, count: 0 }
    const planItems = rows.map((row) => this.planItemFromRow(row))
    const now = this.now()
    const newRunId = this.newRunId()
    db.prepare("INSERT INTO library_sync_run (id, mode, status, total, started_at) VALUES (?, 'incremental', 'running', ?, ?)").run(
      newRunId,
      planItems.filter((i) => i.action !== 'skip_garbage').length,
      now,
    )
    this.insertItemRows(newRunId, planItems, now)
    const controller = new AbortController()
    this.controller = controller
    this.running = newRunId
    this.runTask = this.execute(newRunId, planItems, controller.signal, null).finally(() => {
      if (this.running === newRunId) {
        this.running = null
        this.controller = null
      }
    })
    return { ok: true, runId: newRunId, count: planItems.length }
  }

  async waitForIdle(): Promise<void> {
    if (this.runTask) await this.runTask
    const tasks = [...this.chooseTasks]
    if (tasks.length > 0) await Promise.all(tasks)
  }

  // ---------- 执行 ----------

  /** 所有 DeepSeek 请求经服务级队列串行；排队期间已取消则直接返回 cancelled，不吞掉 signal 语义 */
  private enqueueRequest<T>(signal: AbortSignal, task: () => Promise<ParsedOutcome<T>>): Promise<ParsedOutcome<T>> {
    const start = async (): Promise<ParsedOutcome<T>> => {
      if (signal.aborted) return { ok: false, kind: 'cancelled' }
      return task()
    }
    const result = this.queue.then(start, start)
    this.queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  private async execute(
    runId: string,
    planItems: PlanItem[],
    signal: AbortSignal,
    maxRequests: number | null,
    opts: { seriesKindFallback?: boolean } = {},
  ): Promise<void> {
    const db = this.deps.db
    this.client.setMaxRequests(maxRequests)
    let wrote = false
    let stop: 'none' | 'cancelled' | 'unauthorized' | 'limit' = 'none'
    this.lastWrote = false
    this.coverTargets = new Map()
    this.rootResolved.clear()
    try {
      const now = this.now()
      for (const item of planItems) {
        if (item.action === 'rebind') {
          try {
            db.exec('BEGIN')
            const targetId = this.resolveTargetIpId(item, (item.detailKind ?? 'movie') as DetailKind, now)
            for (const materialId of item.materialIds) bindMaterial(db, materialId, targetId, now)
            db.exec('COMMIT')
            wrote = true
            this.updateItem(runId, item.key, { status: 'success', stage: 'done', kind: item.detailKind ?? null })
          } catch {
            db.exec('ROLLBACK')
            this.failItem(runId, item, item.detailKind, 'E_WRITE_FAILED')
          }
        } else if (item.action === 'skip_garbage') {
          this.updateItem(runId, item.key, { status: 'skipped', stage: 'done' })
        } else if (item.action === 'reuse_ambiguous') {
          this.updateItem(runId, item.key, { status: 'ambiguous', stage: 'done' })
        }
      }
      this.refreshCounts(runId)

      // 阶段一：分类未缓存 kind 的根对象
      const rootKind = new Map<string, ClassifyType>()
      for (const item of planItems) if (item.kind) rootKind.set(item.key, item.kind)
      // 同名分集线索：告诉分类模型该根对象存在哪些集，避免剧集根仅因缺年份被误判 unknown
      const episodeHints = new Map<string, string[]>()
      for (const it of planItems) {
        if (!it.key.startsWith('episode|')) continue
        const rootKey = resolveEpisodeRootKey(it.key)
        if (!rootKey) continue
        const code = `S${String(it.season ?? 1).padStart(2, '0')}E${String(it.episode ?? 1).padStart(2, '0')}`
        const codes = episodeHints.get(rootKey) ?? []
        if (!codes.includes(code)) codes.push(code)
        episodeHints.set(rootKey, codes)
      }
      for (const codes of episodeHints.values()) codes.sort()
      const toClassify = planItems.filter((it) => it.action === 'sync' && !it.key.startsWith('episode|') && it.kind === null)
      for (const batch of chunk([...toClassify].sort(byKey), 20)) {
        if (stop !== 'none') break
        for (const it of batch) this.updateItem(runId, it.key, { status: 'classifying', stage: 'classify' })
        const res = await this.classifyWithSplit(runId, batch, signal, episodeHints)
        if ('stop' in res) {
          stop = res.stop
          break
        }
        for (const it of batch) {
          // 失败批的条目已由 classifyWithSplit 内 failBatch 记账，这里只处理拿到分类结果的条目
          if (!(it.key in res.kinds)) continue
          const kind = res.kinds[it.key] ?? 'unknown'
          rootKind.set(it.key, kind)
          it.kind = kind
          it.detailKind = detailKindOfKind(kind)
          if (kind === 'unknown') {
            this.writeSyncRow({ key: it.key, ipId: it.ipId, kind: 'unknown', status: 'skipped', now: this.now() })
            this.updateItem(runId, it.key, { status: 'skipped', stage: 'done', kind: 'unknown' })
          } else {
            this.updateItem(runId, it.key, { status: 'pending', stage: 'detail', kind })
          }
        }
        this.refreshCounts(runId)
      }

      // 阶段二：按类型 / 同剧同季分组，每批 5
      if (stop === 'none') {
        const detailItems = planItems.filter((it) => it.action === 'sync')
        for (const it of detailItems) {
          if (it.key.startsWith('episode|')) {
            const rootKey = resolveEpisodeRootKey(it.key)
            const k = rootKey
              ? rootKind.get(rootKey) ??
                this.cachedKindOf(rootKey) ??
                (opts.seriesKindFallback === true ? this.dbSeriesKindOf(it) : null)
              : null
            if (k === 'tvseries') it.detailKind = 'episode'
            else if (k === null) {
              // 根本次分类失败或未能得到分类（无缓存）：按可重试失败落库，不写 unknown/skipped（否则 planner 会永久跳过）
              it.detailKind = null
              this.failItem(runId, it, 'episode', 'E_BATCH_FAILED')
            } else {
              it.detailKind = null
              this.writeSyncRow({ key: it.key, ipId: it.ipId, kind: 'unknown', status: 'skipped', now: this.now() })
              this.updateItem(runId, it.key, { status: 'skipped', stage: 'done' })
            }
          } else if (it.kind) {
            it.detailKind = detailKindOfKind(it.kind)
          }
        }
        const groups = new Map<string, PlanItem[]>()
        for (const it of detailItems) {
          if (it.detailKind === null) continue
          let groupKey: string
          if (it.key.startsWith('episode|')) {
            const rootKey = resolveEpisodeRootKey(it.key) ?? it.key
            groupKey = `episode|${rootKey}|S${it.season ?? 1}`
          } else {
            groupKey = `root|${it.detailKind}`
          }
          const list = groups.get(groupKey) ?? []
          list.push(it)
          groups.set(groupKey, list)
        }
        // 先作品根、再单集：根详情成功后，单集复用根的有效标题/年份与确定的季集坐标
        const ordered = [...groups.entries()].sort((a, b) => {
          const aEpisode = a[0].startsWith('episode|') ? 1 : 0
          const bEpisode = b[0].startsWith('episode|') ? 1 : 0
          if (aEpisode !== bEpisode) return aEpisode - bEpisode
          return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
        })
        outer: for (const [, group] of ordered) {
          const kind: DetailKind = group[0].key.startsWith('episode|') ? 'episode' : (group[0].detailKind as DetailKind)
          for (const batch of chunk([...group].sort(byKey), 5)) {
            if (stop !== 'none') break outer
            if (kind === 'episode') {
              const rootKey = resolveEpisodeRootKey(batch[0].key) ?? batch[0].key
              const rootSync = db.prepare('SELECT status FROM library_deepseek_sync WHERE key = ?').get(rootKey) as
                | { status: string }
                | undefined
              // 作品根未确定（候选未选/失败）：单集不再各自提问或制造重复候选
              if (rootSync && (rootSync.status === 'ambiguous' || rootSync.status === 'failed')) {
                this.failBatch(runId, batch, 'E_ROOT_UNRESOLVED')
                this.refreshCounts(runId)
                continue
              }
            }
            for (const it of batch) this.updateItem(runId, it.key, { status: 'querying', stage: 'detail' })
            const r = await this.detailWithSplit(runId, kind, batch, signal)
            if (r !== 'ok') {
              stop = r
              break outer
            }
            this.refreshCounts(runId)
          }
        }
      }
      if (stop !== 'none') this.cancelRemaining(runId)
    } catch {
      stop = stop === 'none' ? 'cancelled' : stop
      this.cancelRemaining(runId)
    } finally {
      let status: SyncRunVM['status'] = 'succeeded'
      let error: string | null = null
      if (stop === 'cancelled') status = 'cancelled'
      else if (stop === 'unauthorized') {
        status = 'failed'
        error = 'E_DEEPSEEK_UNAUTHORIZED'
      } else if (stop === 'limit') {
        status = 'cancelled'
        error = 'E_REQUEST_LIMIT'
      }
      if (this.lastWrote || wrote) {
        // 先补封面再重建分片；封面失败不影响同步结果
        if (this.deps.covers && this.coverTargets && this.coverTargets.size > 0) {
          for (const ipId of this.coverTargets.keys()) {
            try {
              await this.deps.covers.resolveForIp(ipId)
            } catch {
              // 封面源异常忽略
            }
          }
        }
        try {
          this.rebuildShards()
        } catch {
          if (status === 'succeeded') {
            status = 'failed'
            error = 'E_SHARD_BUILD_FAILED'
          }
        }
      }
      this.refreshCounts(runId)
      db.prepare('UPDATE library_sync_run SET status = ?, error = ?, finished_at = ? WHERE id = ?').run(
        status,
        error,
        this.now(),
        runId,
      )
      this.client.setMaxRequests(null)
      this.lastWrote = false
      this.coverTargets = null
    }
  }

  private async classifyWithSplit(
    runId: string,
    batch: PlanItem[],
    signal: AbortSignal,
    episodeHints: Map<string, string[]>,
  ): Promise<{ kinds: Record<string, ClassifyType> } | { stop: 'cancelled' | 'unauthorized' | 'limit' }> {
    const keys = batch.map((i) => i.key)
    const req = buildClassifyRequest(
      batch.map((it) => {
        const path = it.sourcePaths[0]
        const file = path ? path.slice(path.lastIndexOf('/') + 1) : undefined
        const episodes = episodeHints.get(it.key)
        return {
          key: it.key,
          name: it.label,
          year: it.year,
          hint: episodes && episodes.length > 0 ? 'series' : it.year === null ? 'file' : 'video',
          ...(file ? { file } : {}),
          ...(episodes && episodes.length > 0 ? { episodes } : {}),
        }
      }),
    )
    const out = await this.enqueueRequest(signal, () =>
      this.client.requestParsed<Record<string, ClassifyType>>(
        req,
        (content) => {
          const p = parseClassifyResponse(content, keys)
          return p.ok ? { ok: true, value: p.kinds } : { ok: false }
        },
        signal,
      ),
    )
    if (out.ok) return { kinds: out.value }
    if (out.kind === 'unauthorized') {
      this.failBatch(runId, batch, 'E_DEEPSEEK_UNAUTHORIZED')
      return { stop: 'unauthorized' }
    }
    if (out.kind === 'cancelled') {
      this.cancelBatch(runId, batch)
      return { stop: 'cancelled' }
    }
    if (out.kind === 'limit') {
      this.cancelBatch(runId, batch)
      return { stop: 'limit' }
    }
    if (out.kind === 'split' && batch.length > 1) {
      const mid = Math.ceil(batch.length / 2)
      const left = await this.classifyWithSplit(runId, batch.slice(0, mid), signal, episodeHints)
      if ('stop' in left) return left
      const right = await this.classifyWithSplit(runId, batch.slice(mid), signal, episodeHints)
      if ('stop' in right) return right
      return { kinds: { ...left.kinds, ...right.kinds } }
    }
    this.failBatch(runId, batch, out.kind === 'split' ? 'E_BATCH_INVALID' : 'E_BATCH_FAILED')
    return { kinds: {} }
  }

  private async detailWithSplit(
    runId: string,
    kind: DetailKind,
    batch: PlanItem[],
    signal: AbortSignal,
  ): Promise<'ok' | 'cancelled' | 'unauthorized' | 'limit'> {
    const keys = batch.map((i) => i.key)
    const requestItems: DetailRequestItem[] = []
    const webByKey = new Map<string, WebCandidate[]>()
    const webResultsByKey = new Map<string, WebSearchResult[]>()
    for (const it of batch) {
      const base = this.toDetailRequestItem(it)
      const lookupEnabled = WEB_LOOKUP_KINDS.has(kind) || kind === 'episode'
      const lookupPromise =
        this.deps.webLookup && lookupEnabled
          ? this.deps.webLookup({
              name: base.name,
              year: base.year,
              kind,
              season: base.season ?? null,
              episode: base.episode ?? null,
              signal,
            }).catch(() => [])
          : Promise.resolve([])
      const query = buildWebSearchQuery(base, kind)
      const searchPromise = this.deps.webSearch
        ? this.deps.webSearch({ query, count: 3, signal })
            .then((results) =>
              results.slice(0, 3).map((r) => ({
                title: r.title,
                url: r.url,
                snippet: r.snippet.slice(0, 200),
                summary: r.summary.slice(0, 600),
                date: r.date ?? null,
              })),
            )
            .catch(() => [])
        : Promise.resolve([])
      const [found, searched] = await Promise.all([lookupPromise, searchPromise])
      if (found.length > 0) {
        base.webCandidates = found
        webByKey.set(it.key, found)
      }
      const usefulResults = searched.filter((r) => r.summary !== '' || r.snippet !== '' || r.title !== '')
      if (usefulResults.length > 0) {
        base.webResults = usefulResults
        webResultsByKey.set(it.key, usefulResults)
      }
      requestItems.push(base)
    }
    const req = buildDetailRequest(kind, requestItems)
    const parseContent = (content: string) => {
      const p = parseDetailResponse(content, keys, () => kind)
      return p.ok ? { ok: true as const, value: p.items } : { ok: false as const }
    }
    let out = await this.enqueueRequest(signal, () =>
      this.client.requestParsed<ParsedDetail[]>(req, parseContent, signal),
    )
    if (!out.ok && out.kind === 'split' && batch.length === 1 && req.maxTokens < 8192) {
      // 单条批次无法再拆：放大 token 预算重试一次，处理输出被截断或首次 JSON 不合法
      const retryReq = {
        ...req,
        maxTokens: Math.min(8192, Math.max(req.maxTokens * 2, 3200)),
        system: `${req.system} 输出必须是一个严格合法的 JSON 对象，字段精简，不得输出 Markdown 或解释文字。`,
      }
      out = await this.enqueueRequest(signal, () =>
        this.client.requestParsed<ParsedDetail[]>(retryReq, parseContent, signal),
      )
    }
    if (out.ok) {
      for (const parsed of out.value) {
        const item = batch.find((b) => b.key === parsed.key)
        if (item) {
          this.applyParsed(
            runId,
            item,
            kind,
            mergeWebCandidates(parsed, webByKey.get(item.key), kind, webResultsByKey.get(item.key)),
          )
        }
      }
      return 'ok'
    }
    if (out.kind === 'unauthorized') {
      this.failBatch(runId, batch, 'E_DEEPSEEK_UNAUTHORIZED')
      return 'unauthorized'
    }
    if (out.kind === 'cancelled') {
      this.cancelBatch(runId, batch)
      return 'cancelled'
    }
    if (out.kind === 'limit') {
      this.cancelBatch(runId, batch)
      return 'limit'
    }
    if (out.kind === 'split' && batch.length > 1) {
      const mid = Math.ceil(batch.length / 2)
      const left = await this.detailWithSplit(runId, kind, batch.slice(0, mid), signal)
      if (left !== 'ok') return left
      return this.detailWithSplit(runId, kind, batch.slice(mid), signal)
    }
    this.failBatch(runId, batch, out.kind === 'split' ? 'E_BATCH_INVALID' : 'E_BATCH_FAILED')
    return 'ok'
  }

  private toDetailRequestItem(it: PlanItem): DetailRequestItem {
    if (it.key.startsWith('episode|')) {
      const root = this.rootInfoForEpisode(it)
      return {
        key: it.key,
        name: root.title,
        year: root.year,
        season: it.season ?? 1,
        episode: it.episode ?? 1,
      }
    }
    return { key: it.key, name: it.title || it.label, year: it.year }
  }

  /** 单集查询/落库复用所属作品根的有效标题与年份：本轮根结果 → 库中父剧行 → 键解析回退 */
  private rootInfoForEpisode(it: PlanItem): { title: string; year: number | null; rootKey: string } {
    const rootKey = resolveEpisodeRootKey(it.key) ?? it.key
    const resolved = this.rootResolved.get(rootKey)
    if (resolved) return { title: resolved.title, year: resolved.year, rootKey }
    const parsed = parseSyncKey(rootKey)
    const db = this.deps.db
    try {
      let seriesId: string | null = null
      if (it.ipId) {
        const parents = resolveIpParents(db, it.ipId)
        seriesId = parents.seriesId ?? parents.seasonId ?? null
      }
      if (seriesId === null) {
        seriesId = computeGroupId('tvseries', '', normalizeTitle(parsed.title))
      }
      const row = db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(seriesId) as
        | { title: string; year: number | null }
        | undefined
      if (row && row.title.trim() !== '') {
        return { title: row.title, year: row.year ?? parsed.year, rootKey }
      }
    } catch {
      // 查询失败时回退键解析
    }
    return { title: parsed.title, year: parsed.year, rootKey }
  }

  private applyParsed(
    runId: string,
    item: PlanItem,
    kind: DetailKind,
    parsed: { key: string; status: string; data: DetailData | null; candidates: Candidate[]; error: string | null },
  ): void {
    if (parsed.status === 'ok' && parsed.data) {
      this.commitSuccess(runId, item, kind, parsed.data)
      return
    }
    if (parsed.status === 'ambiguous') {
      const candidatesJson = JSON.stringify(parsed.candidates)
      this.writeSyncRow({
        key: item.key,
        ipId: item.ipId,
        kind: kind === 'episode' ? 'tvseries' : kind,
        status: 'ambiguous',
        candidatesJson,
        now: this.now(),
      })
      this.updateItem(runId, item.key, { status: 'ambiguous', stage: 'done', candidatesJson, error: null })
      return
    }
    if (parsed.status === 'not_found') {
      this.failItem(runId, item, kind, 'E_NOT_FOUND')
      return
    }
    this.failItem(runId, item, kind, parsed.error ?? 'E_BATCH_FAILED')
  }

  private commitSuccess(runId: string, item: PlanItem, kind: DetailKind, data: DetailData): void {
    try {
      const ipId = this.writeSuccess(item, kind, data)
      if (COVER_KINDS.has(kind) && this.coverTargets) {
        this.coverTargets.set(ipId, kind)
      }
      if (!item.key.startsWith('episode|')) {
        const row = this.deps.db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(ipId) as
          | { title: string; year: number | null }
          | undefined
        this.rootResolved.set(item.key, {
          title: (row?.title ?? '').trim() !== '' ? row!.title : data.zhName?.trim() || item.title,
          year: row?.year ?? data.year ?? item.year,
        })
      }
      const label = resolveIpDisplayTitle(this.deps.db, ipId)
      this.updateItem(runId, item.key, {
        status: 'success',
        stage: 'done',
        kind: kind === 'episode' ? 'episode' : kind,
        error: null,
        ...(label !== null ? { label } : {}),
      })
    } catch {
      this.failItem(runId, item, kind, 'E_WRITE_FAILED')
    }
  }

  /** 在调用方事务外完成：写 IP/绑定/同步记录（BEGIN…COMMIT 内部自包） */
  private writeSuccess(item: PlanItem, kind: DetailKind, data: DetailData): string {
    const db = this.deps.db
    const now = this.now()
    let ipId: string
    db.exec('BEGIN')
    try {
      ipId = this.resolveTargetIpId(item, kind, now)
      applyDetailResult(db, { ipId, kind, data, now })
      if (kind === 'tvseries' && item.materialIds.length > 0) {
        const parsed = parseSyncKey(item.key)
        // 层级 ID 始终用键里的稳定作品名作锚点；模型改写后的标题只更新展示字段，避免另建同名新剧根
        const epId = ensureEpisodeIp(db, { seriesTitle: parsed.title, seriesYear: parsed.year, season: 1, episode: 1, now })
        for (const materialId of item.materialIds) bindMaterial(db, materialId, epId, now)
      } else {
        for (const materialId of item.materialIds) bindMaterial(db, materialId, ipId, now)
      }
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
    this.lastWrote = true
    this.writeSyncRow({ key: item.key, ipId: item.ipId, kind: kind === 'episode' ? 'tvseries' : kind, status: 'success', now })
    return ipId
  }

  private resolveTargetIpId(item: PlanItem, kind: DetailKind, now: number): string {
    if (item.ipId) return item.ipId
    const parsed = parseSyncKey(item.key)
    let id: string
    if (kind === 'episode') {
      // ID 锚点用键解析出的作品名/年份；查询请求里才使用根解析后的有效标题/年份
      id = ensureEpisodeIp(this.deps.db, {
        seriesTitle: parsed.title,
        seriesYear: parsed.year,
        season: item.season ?? parsed.season ?? 1,
        episode: item.episode ?? parsed.episode ?? 1,
        now,
      })
    } else if (kind === 'tvseries') {
      id = ensureSeriesRoot(this.deps.db, { title: parsed.title, year: parsed.year, now })
    } else {
      id = ensureLeafIp(this.deps.db, { kind, title: parsed.title, year: parsed.year, now })
    }
    item.ipId = id
    return id
  }

  private failItem(runId: string, item: PlanItem, kind: DetailKind | null, code: string): void {
    this.writeSyncRow({ key: item.key, ipId: item.ipId, kind: kind === 'episode' ? 'tvseries' : kind, status: 'failed', error: code, now: this.now() })
    this.updateItem(runId, item.key, {
      status: 'failed',
      stage: 'done',
      kind: kind === 'episode' ? 'episode' : kind,
      error: code,
    })
  }

  private failBatch(runId: string, batch: PlanItem[], code: string): void {
    for (const it of batch) {
      const k = it.detailKind ?? (it.kind && it.kind !== 'unknown' ? it.kind : null)
      this.failItem(runId, it, k as DetailKind | null, code)
    }
  }

  private cancelBatch(runId: string, batch: PlanItem[]): void {
    for (const it of batch) this.updateItem(runId, it.key, { status: 'cancelled', stage: 'done' })
  }

  private cancelRemaining(runId: string): void {
    this.deps.db
      .prepare(
        "UPDATE library_sync_item SET status = 'cancelled', stage = 'done', updated_at = ? WHERE run_id = ? AND status IN ('pending','classifying','classified','querying')",
      )
      .run(this.now(), runId)
  }

  private async runChoose(key: string, candidate: Candidate): Promise<void> {
    const db = this.deps.db
    try {
      const row = db
        .prepare('SELECT key, ip_id, kind, status, candidates_json, fail_count FROM library_deepseek_sync WHERE key = ?')
        .get(key) as SyncRow | undefined
      if (!row) return
      const parsed = parseSyncKey(key)
      const kind: DetailKind = key.startsWith('episode|') ? 'episode' : ((row.kind as DetailKind | null) ?? 'movie')
      const latest = this.latestItemRow(key)
      const sourcePaths = parseJsonArray<string>(latest?.source_paths ?? null)
      const item: PlanItem = {
        key,
        label: latest?.label ?? key,
        title: parsed.title,
        year: parsed.year,
        season: parsed.season,
        episode: parsed.episode,
        kind: (row.kind as ClassifyType | null) ?? null,
        detailKind: kind,
        ipId: row.ip_id,
        action: 'sync',
        candidatesJson: null,
        materialIds: this.materialIdsByPaths(sourcePaths),
        sourcePaths,
      }
      const signal = new AbortController().signal
      const rootInfo = kind === 'episode' ? this.rootInfoForEpisode(item) : null
      const requestName = rootInfo?.title ?? parsed.title
      const requestYear = rootInfo !== null ? rootInfo.year : parsed.year
      const req = buildDetailRequest(kind, [
        { key, name: requestName, year: requestYear, season: parsed.season, episode: parsed.episode, candidate },
      ])
      const out = await this.enqueueRequest(signal, () =>
        this.client.requestParsed<ParsedDetail>(
          req,
          (content) => {
            const p = parseDetailResponse(content, [key], () => kind)
            return p.ok ? { ok: true, value: p.items[0] } : { ok: false }
          },
          signal,
        ),
      )
      if (out.ok && out.value.status === 'ok' && out.value.data) {
        try {
          const ipId = this.writeSuccess(item, kind, out.value.data)
          const label = resolveIpDisplayTitle(db, ipId)
          this.markLatestItemDone(key, 'success', label ?? undefined)
          if (COVER_KINDS.has(kind) && this.deps.covers) {
            try {
              await this.deps.covers.resolveForIp(ipId)
            } catch {
              // 封面源异常忽略
            }
          }
        } catch {
          this.failSyncRowOnly(key, kind, 'E_WRITE_FAILED')
          this.markLatestItemDone(key, 'failed')
        }
      } else if (out.ok && out.value.status === 'ambiguous') {
        this.failSyncRowOnly(key, kind, 'E_STILL_AMBIGUOUS')
        this.markLatestItemDone(key, 'failed')
      } else if (out.ok && out.value.status === 'not_found') {
        this.failSyncRowOnly(key, kind, 'E_NOT_FOUND')
        this.markLatestItemDone(key, 'failed')
      } else {
        const code = out.ok
          ? out.value.error ?? 'E_BATCH_FAILED'
          : out.kind === 'unauthorized'
            ? 'E_DEEPSEEK_UNAUTHORIZED'
            : out.kind === 'cancelled'
              ? 'E_CANCELLED'
              : 'E_BATCH_FAILED'
        this.failSyncRowOnly(key, kind, code)
        this.markLatestItemDone(key, 'failed')
      }
      if (this.lastWrote) {
        try {
          this.rebuildShards()
        } catch {
          // 分片失败不回滚已写库数据
        }
        this.lastWrote = false
      }
    } catch {
      // 异常已逐分支记账，不外溢
    } finally {
      this.choosing.delete(key)
    }
  }

  private failSyncRowOnly(key: string, kind: DetailKind, code: string): void {
    this.writeSyncRow({
      key,
      ipId: null,
      kind: kind === 'episode' ? 'tvseries' : kind,
      status: 'failed',
      error: code,
      now: this.now(),
    })
  }

  // ---------- 数据访问 ----------

  private latestItemRow(key: string): ItemRow | undefined {
    return this.deps.db
      .prepare('SELECT * FROM library_sync_item WHERE key = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1')
      .get(key) as unknown as ItemRow | undefined
  }

  private markLatestItemDone(key: string, status: string, label?: string): void {
    const row = this.latestItemRow(key)
    if (row) {
      this.updateItem(row.run_id, key, {
        status,
        stage: 'done',
        ...(label !== undefined && label !== '' ? { label } : {}),
      })
    }
  }

  private materialIdsByPaths(paths: string[]): string[] {
    if (paths.length === 0) return []
    const placeholders = paths.map(() => '?').join(',')
    const rows = this.deps.db.prepare(`SELECT id FROM library_file WHERE path IN (${placeholders})`).all(...paths) as {
      id: string
    }[]
    return rows.map((r) => r.id)
  }

  private cachedKindOf(key: string): ClassifyType | null {
    const row = this.deps.db.prepare('SELECT kind FROM library_deepseek_sync WHERE key = ?').get(key) as
      | { kind: string | null }
      | undefined
    return (row?.kind as ClassifyType | null) ?? null
  }

  /** 单集所属剧根类型：本轮计划未带根对象时回退库中父剧行，保证定向重同步单集可查详情 */
  private dbSeriesKindOf(it: PlanItem): ClassifyType | null {
    if (!it.ipId) return null
    try {
      const parents = resolveIpParents(this.deps.db, it.ipId)
      const seriesId = parents.seriesId ?? parents.seasonId
      if (!seriesId) return null
      const row = this.deps.db.prepare('SELECT kind FROM library_ip WHERE id = ?').get(seriesId) as
        | { kind: string }
        | undefined
      return row?.kind === 'tvseries' ? 'tvseries' : null
    } catch {
      return null
    }
  }

  /** 计划未含目标 IP 时，按库中 IP 行补一个可执行的单对象计划项 */
  private selectedFallbackItem(ipId: string): PlanItem | null {
    const db = this.deps.db
    const row = db
      .prepare('SELECT id, kind, title, year, season, episode FROM library_ip WHERE id = ?')
      .get(ipId) as
      | {
          id: string
          kind: string
          title: string
          year: number | null
          season: number | null
          episode: number | null
        }
      | undefined
    if (!row) return null
    const mapped = db.prepare('SELECT key, kind FROM library_deepseek_sync WHERE ip_id = ?').get(ipId) as
      | { key: string; kind: string | null }
      | undefined
    if (row.kind === 'episode') {
      const parents = resolveIpParents(db, row.id)
      const seriesId = parents.seriesId ?? parents.seasonId
      const seriesRow = seriesId
        ? (db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(seriesId) as
            | { title: string; year: number | null }
            | undefined)
        : undefined
      const seriesTitle = seriesRow?.title && seriesRow.title.trim() !== '' ? seriesRow.title : row.title
      const seriesYear = seriesRow ? seriesRow.year : row.year
      const rootSync = seriesId
        ? (db.prepare('SELECT key FROM library_deepseek_sync WHERE ip_id = ?').get(seriesId) as
            | { key: string }
            | undefined)
        : undefined
      const rootKey = rootSync?.key ?? syncRootKey(seriesTitle, seriesYear)
      const season = row.season ?? 1
      const episodeNo = row.episode ?? 1
      return {
        key: mapped?.key ?? syncEpisodeKey(rootKey, season, episodeNo),
        label: formatIpTitle({ kind: 'episode', title: row.title, season, episode: episodeNo, seriesTitle }),
        title: seriesTitle,
        year: seriesYear,
        season,
        episode: episodeNo,
        kind: null,
        detailKind: 'episode',
        ipId: row.id,
        action: 'sync',
        candidatesJson: null,
        materialIds: [],
        sourcePaths: [],
      }
    }
    const rawKind = mapped?.kind
    const kind =
      rawKind !== null && rawKind !== undefined && rawKind !== 'unknown' && rawKind !== 'episode'
        ? (rawKind as ClassifyType)
        : null
    return {
      key: mapped?.key ?? syncRootKey(row.title, row.year),
      label: row.title,
      title: row.title,
      year: row.year,
      season: null,
      episode: null,
      kind,
      detailKind: kind !== null ? detailKindOfKind(kind) : null,
      ipId: row.id,
      action: 'sync',
      candidatesJson: null,
      materialIds: [],
      sourcePaths: [],
    }
  }

  private newRunId(): string {
    return `run_${randomUUID().replace(/-/g, '').slice(0, 16)}`
  }

  private planItemFromRow(row: ItemRow): PlanItem {
    const parsed = parseSyncKey(row.key)
    const isEpisode = row.key.startsWith('episode|')
    const action: PlanAction = row.status === 'ambiguous' ? 'reuse_ambiguous' : 'sync'
    const syncKind = row.kind === 'unknown' ? null : (row.kind as ClassifyType | null)
    const detailKind = isEpisode ? 'episode' : syncKind ? detailKindOfKind(syncKind) : null
    let candidatesJson: string | null = null
    let ipId: string | null = null
    const sync = this.deps.db.prepare('SELECT ip_id, candidates_json FROM library_deepseek_sync WHERE key = ?').get(row.key) as
      | { ip_id: string | null; candidates_json: string | null }
      | undefined
    if (sync) ipId = sync.ip_id
    if (action === 'reuse_ambiguous') candidatesJson = sync?.candidates_json ?? row.candidates_json
    const sourcePaths = parseJsonArray<string>(row.source_paths)
    return {
      key: row.key,
      label: row.label,
      title: parsed.title,
      year: parsed.year,
      season: parsed.season,
      episode: parsed.episode,
      kind: isEpisode ? null : syncKind,
      detailKind,
      ipId,
      action,
      candidatesJson,
      materialIds: this.materialIdsByPaths(sourcePaths),
      sourcePaths,
    }
  }

  private insertItemRows(runId: string, planItems: PlanItem[], now: number): void {
    const insert = this.deps.db.prepare(
      `INSERT INTO library_sync_item (run_id, key, label, source_paths, kind, stage, status, candidates_json, error, attempts, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)`,
    )
    for (const item of planItems) {
      const isEp = item.key.startsWith('episode|')
      let stage = 'done'
      let status = 'pending'
      if (item.action === 'sync') stage = isEp || item.kind !== null ? 'detail' : 'classify'
      else if (item.action === 'skip_garbage') status = 'skipped'
      else if (item.action === 'reuse_ambiguous') status = 'ambiguous'
      const candidates = item.action === 'reuse_ambiguous' ? item.candidatesJson : null
      const itemKind = isEp ? 'episode' : item.kind
      insert.run(runId, item.key, item.label, JSON.stringify(item.sourcePaths), itemKind, stage, status, candidates, now)
    }
  }

  private updateItem(runId: string, key: string, patch: ItemPatch): void {
    const sets: string[] = ['updated_at = ?']
    const params: Array<string | number | null> = [this.now()]
    if (patch.label !== undefined) {
      sets.push('label = ?')
      params.push(patch.label)
    }
    if (patch.kind !== undefined) {
      sets.push('kind = ?')
      params.push(patch.kind)
    }
    if (patch.stage !== undefined) {
      sets.push('stage = ?')
      params.push(patch.stage)
    }
    if (patch.status !== undefined) {
      sets.push('status = ?')
      params.push(patch.status)
    }
    if (patch.candidatesJson !== undefined) {
      sets.push('candidates_json = ?')
      params.push(patch.candidatesJson)
    }
    if (patch.error !== undefined) {
      sets.push('error = ?')
      params.push(patch.error)
    }
    params.push(runId, key)
    this.deps.db.prepare(`UPDATE library_sync_item SET ${sets.join(', ')} WHERE run_id = ? AND key = ?`).run(...params)
  }

  private writeSyncRow(input: {
    key: string
    ipId: string | null
    kind: string | null
    status: 'success' | 'ambiguous' | 'failed' | 'skipped'
    candidatesJson?: string | null
    error?: string | null
    now: number
  }): void {
    const db = this.deps.db
    const prev = db.prepare('SELECT fail_count FROM library_deepseek_sync WHERE key = ?').get(input.key) as
      | { fail_count: number }
      | undefined
    const failCount =
      input.status === 'failed' ? (prev?.fail_count ?? 0) + 1 : input.status === 'success' ? 0 : (prev?.fail_count ?? 0)
    const model = input.status === 'success' ? this.deps.deepseek.getStatus().model : null
    // 非 ambiguous / success 的写入保留既有候选，供 choose 二次失败后 retry；success 清空维持原语义
    const candidatesSql =
      input.status === 'success'
        ? 'NULL'
        : input.status === 'ambiguous'
          ? 'excluded.candidates_json'
          : 'COALESCE(excluded.candidates_json, library_deepseek_sync.candidates_json)'
    db.prepare(
      `INSERT INTO library_deepseek_sync (key, ip_id, kind, status, synced_at, model, schema_version, candidates_json, error, fail_count, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         ip_id = COALESCE(excluded.ip_id, library_deepseek_sync.ip_id),
         kind = COALESCE(excluded.kind, library_deepseek_sync.kind),
         status = excluded.status,
         synced_at = COALESCE(excluded.synced_at, library_deepseek_sync.synced_at),
         model = COALESCE(excluded.model, library_deepseek_sync.model),
         schema_version = excluded.schema_version,
         candidates_json = ${candidatesSql},
         error = excluded.error,
         fail_count = excluded.fail_count,
         updated_at = excluded.updated_at`,
    ).run(
      input.key,
      input.ipId,
      input.kind,
      input.status,
      input.status === 'success' ? input.now : null,
      model,
      SYNC_SCHEMA_VERSION,
      input.candidatesJson ?? null,
      input.error ?? null,
      failCount,
      input.now,
    )
  }

  private refreshCounts(runId: string): void {
    const rows = this.deps.db
      .prepare('SELECT status, COUNT(*) AS c FROM library_sync_item WHERE run_id = ? GROUP BY status')
      .all(runId) as { status: string; c: number }[]
    const counts: Record<string, number> = {}
    for (const r of rows) counts[r.status] = r.c
    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    const inFlight =
      (counts.pending ?? 0) + (counts.classifying ?? 0) + (counts.classified ?? 0) + (counts.querying ?? 0)
    this.deps.db
      .prepare(
        'UPDATE library_sync_run SET total = ?, done = ?, succeeded = ?, failed = ?, ambiguous = ?, skipped = ?, cancelled = ? WHERE id = ?',
      )
      .run(
        total,
        total - inFlight,
        counts.success ?? 0,
        counts.failed ?? 0,
        counts.ambiguous ?? 0,
        counts.skipped ?? 0,
        counts.cancelled ?? 0,
        runId,
      )
  }

  private rebuildShards(): void {
    buildShards(this.deps.db, this.deps.getResourceRoot(), {
      deviceId: this.deps.deviceId ?? 'local-pc',
      now: this.now(),
      write: this.deps.shardWrite,
    })
  }

  /** 启动恢复：上次崩溃遗留的 running 改 interrupted；choosing 项退回 ambiguous */
  private recover(): void {
    const hasTable = (name: string): boolean =>
      this.deps.db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined
    // 单测里 libraryDb 缺省退回未建同步表的 user.db：无表即无可恢复，跳过
    if (!hasTable('library_sync_run') || !hasTable('library_sync_item')) return
    const now = this.now()
    this.deps.db
      .prepare("UPDATE library_sync_run SET status = 'interrupted', error = 'E_INTERRUPTED', finished_at = ? WHERE status = 'running'")
      .run(now)
    this.deps.db
      .prepare("UPDATE library_sync_item SET status = 'ambiguous', stage = 'done', updated_at = ? WHERE status = 'choosing'")
      .run(now)
  }
}
