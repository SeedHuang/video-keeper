import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { baseNameOf, extOf, pickSubtitleEntry, readZipEntries, subtitleLangOf } from './zip.ts'
import { SearchCache, cachedSearch } from './cache.ts'
import { classifyFailure, MAX_ATTEMPTS, retryDelayMs, type ClassifiedFailure } from './errors.ts'
import { recordSubtitleMaterial } from './material.ts'
import type { Quota } from './quota.ts'
import { providerDetail, providerDownload, type SubtitleCandidate, type SubtitleProvider } from './provider.ts'
import { judgeCandidate, type ScoreContext, type SubtitleVerdict } from './score.ts'
import { buildSubtitleSearchTarget, searchQueriesOf } from './search.ts'
import { normalizeLang, storeSubtitle, UNKNOWN_LANG } from './store.ts'

interface JobRow {
  id: string
  ip_id: string
  provider: string
  query: string
  state: string
  attempts: number
  error: string | null
  created_at: number
  finished_at: number | null
}

interface PrimaryRow {
  path: string
  hash: string | null
}

type ExecuteResult =
  | { kind: 'bound'; score: number; localPath: string }
  | { kind: 'candidate'; score: number }
  | { kind: 'no_match'; reason: string }

export interface SubtitleQueueOptions {
  db: DatabaseSync
  libraryDb: DatabaseSync
  resourceRoot: string
  provider: SubtitleProvider
  quota: Quota
  now: () => number
  newId?: () => string
  /** 注入写盘：单测用抛 `ENOSPC` 模拟磁盘满 */
  writeFile?: (path: string, bytes: Uint8Array) => void
  renameFile?: (from: string, to: string) => void
  sleep?: (ms: number) => Promise<void>
  /** 用户手动触发下载：标题匹配（≥40 分）即取最高分候选直接下载绑定；自动流程仍走 60 分门槛 */
  acceptCandidate?: boolean
}

export interface ProcessOutcome {
  jobId: string
  state: string
  attempts: number
  verdict?: SubtitleVerdict
  score?: number
  reason?: string
}

export interface RetryOutcome {
  ok: boolean
  state?: string
  attempts?: number
  reason?: string
}

/**
 * 字幕队列：`no_match` 不自动重试、网络/5xx 退避 3 次、
 * `auth` 与磁盘写失败整队暂停（S-53、S-54、S-55）。
 */
export class SubtitleQueue {
  private readonly db: DatabaseSync
  private readonly libraryDb: DatabaseSync
  private readonly resourceRoot: string
  private readonly quota: Quota
  private readonly now: () => number
  private readonly newId: () => string
  private readonly writeFile: ((path: string, bytes: Uint8Array) => void) | undefined
  private readonly renameFile: ((from: string, to: string) => void) | undefined
  private readonly acceptCandidate: boolean
  private readonly cache: SearchCache
  private provider: SubtitleProvider
  private readonly nextAttemptAt = new Map<string, number>()
  private paused = false
  private pauseReason: string | null = null

  constructor(options: SubtitleQueueOptions) {
    this.db = options.db
    this.libraryDb = options.libraryDb
    this.resourceRoot = options.resourceRoot
    this.provider = options.provider
    this.quota = options.quota
    this.now = options.now
    this.newId = options.newId ?? (() => randomUUID())
    this.writeFile = options.writeFile
    this.renameFile = options.renameFile
    this.acceptCandidate = options.acceptCandidate === true
    this.cache = new SearchCache(options.db, options.now)
  }

  isPaused(): boolean {
    return this.paused
  }

  pausedFor(): string | null {
    return this.pauseReason
  }

  pause(reason: string): void {
    this.paused = true
    this.pauseReason = reason
  }

  /** 配好 token 后手动恢复：按原顺位继续（S-56） */
  resume(): void {
    this.paused = false
    this.pauseReason = null
  }

  useProvider(provider: SubtitleProvider): void {
    this.provider = provider
  }

  /** 手动重试：只对 `failed` / `no_match` 生效，`attempts + 1`（S-53） */
  retry(jobId: string): RetryOutcome {
    const outcome = retrySubtitleJob(this.db, jobId)
    if (outcome.ok) this.nextAttemptAt.delete(jobId)
    return outcome
  }

  /** 取一条可跑的：`queued`、`attempts < 3`、且退避到点 */
  nextRunnable(): JobRow | null {
    const rows = this.db
      .prepare("SELECT * FROM subtitle_job WHERE state = 'queued' AND attempts < ? ORDER BY created_at, id LIMIT 10")
      .all(MAX_ATTEMPTS) as unknown as JobRow[]
    const at = this.now()
    for (const row of rows) {
      const due = this.nextAttemptAt.get(row.id)
      if (due === undefined || due <= at) return row
    }
    return null
  }

  async runOnce(): Promise<ProcessOutcome | null> {
    if (this.paused) return null
    const row = this.nextRunnable()
    if (row === null) return null
    return this.process(row)
  }

  /** 一直跑到没有可跑的行，或队列被暂停 */
  async drain(limit = 20): Promise<ProcessOutcome[]> {
    const outcomes: ProcessOutcome[] = []
    for (let i = 0; i < limit; i += 1) {
      const outcome = await this.runOnce()
      if (outcome === null) break
      outcomes.push(outcome)
    }
    return outcomes
  }

  private async process(row: JobRow): Promise<ProcessOutcome> {
    const previous = row.attempts
    const attempts = previous + 1
    this.db.prepare("UPDATE subtitle_job SET state = 'running', attempts = ?, error = NULL WHERE id = ?").run(attempts, row.id)

    try {
      const result = await this.execute(row)
      if (result.kind === 'bound') {
        this.finish(row.id, 'done', null, 0)
        return { jobId: row.id, state: 'done', attempts: 0, verdict: 'bound', score: result.score }
      }
      if (result.kind === 'candidate') {
        this.finish(row.id, 'done', null, null)
        return { jobId: row.id, state: 'done', attempts, verdict: 'candidate', score: result.score }
      }
      this.finish(row.id, 'no_match', result.reason, null)
      return { jobId: row.id, state: 'no_match', attempts, verdict: 'rejected', reason: result.reason }
    } catch (err) {
      return this.handleFailure(row, previous, attempts, classifyFailure(err))
    }
  }

  private handleFailure(
    row: JobRow,
    previous: number,
    attempts: number,
    failure: ClassifiedFailure,
  ): ProcessOutcome {
    if (!failure.countsAsAttempt) {
      // `30900` / 本地配额：回 queued、attempts 与之前相同，不算失败（S-48）
      this.db.prepare("UPDATE subtitle_job SET state = 'queued', attempts = ?, error = ? WHERE id = ?").run(
        previous,
        failure.message,
        row.id,
      )
      this.nextAttemptAt.set(row.id, this.now() + failure.retryAfterMs)
      return { jobId: row.id, state: 'queued', attempts: previous, reason: failure.message }
    }

    if (failure.pauseQueue) {
      this.finish(row.id, 'failed', failure.message, null)
      this.pause(failure.message)
      return { jobId: row.id, state: 'failed', attempts, reason: failure.message }
    }

    if (attempts >= MAX_ATTEMPTS) {
      this.finish(row.id, 'failed', failure.message, null)
      return { jobId: row.id, state: 'failed', attempts, reason: failure.message }
    }

    // 还能再试：回 queued 并按指数退避，不真等（时钟可注入）
    this.db.prepare("UPDATE subtitle_job SET state = 'queued', error = ? WHERE id = ?").run(failure.message, row.id)
    this.nextAttemptAt.set(row.id, this.now() + retryDelayMs(attempts))
    return { jobId: row.id, state: 'queued', attempts, reason: failure.message }
  }

  private finish(id: string, state: string, error: string | null, attempts: number | null): void {
    const at = this.now()
    if (attempts === null) {
      this.db
        .prepare('UPDATE subtitle_job SET state = ?, error = ?, finished_at = ? WHERE id = ?')
        .run(state, error, at, id)
      return
    }
    this.db
      .prepare('UPDATE subtitle_job SET state = ?, error = ?, finished_at = ?, attempts = ? WHERE id = ?')
      .run(state, error, at, attempts, id)
  }

  private async execute(row: JobRow): Promise<ExecuteResult> {
    const target = buildSubtitleSearchTarget(this.libraryDb, row.ip_id)
    if (target === null) return { kind: 'no_match', reason: '目标已删除：找不到对应 IP' }

    const primary = this.libraryDb
      .prepare(
        `SELECT f.path, f.hash FROM library_binding b JOIN library_file f ON f.id = b.material_id
         WHERE b.ip_id = ? AND b.role = 'primary' AND f.state <> 'missing' LIMIT 1`,
      )
      .get(row.ip_id) as PrimaryRow | undefined
    const context: ScoreContext = {
      title: target.primaryTitle,
      altTitles: target.titles.filter((title) => title !== target.primaryTitle),
      year: target.year,
      fileName: primary === undefined ? null : baseNameOf(primary.path),
      hash: primary?.hash ?? null,
      season: target.season,
      episode: target.episode,
    }

    let candidates: SubtitleCandidate[] = []
    for (const query of searchQueriesOf(target)) {
      candidates = await this.quota.run(() => cachedSearch(this.cache, this.provider, query))
      if (candidates.length > 0) break
    }
    if (candidates.length === 0) return { kind: 'no_match', reason: `没有搜到字幕：${row.query}` }

    const scored = candidates
      .map((candidate) => ({ candidate, ...judgeCandidate(candidate, context) }))
      .sort((a, b) => b.score - a.score)
    const best = scored[0]
    if (best.verdict === 'rejected') {
      return { kind: 'no_match', reason: `候选分数不足（最高 ${best.score} 分）` }
    }
    if (best.verdict === 'candidate' && !this.acceptCandidate) {
      for (const item of scored.filter((entry) => entry.verdict === 'candidate')) {
        this.insertResult(row, item.candidate.providerSubId, item.candidate.lang, item.candidate.title, item.score, 'candidate', null, null)
      }
      return { kind: 'candidate', score: best.score }
    }

    const detail = await this.quota.run(() => providerDetail(this.provider, best.candidate.providerSubId))
    const payload = await this.quota.run(() => providerDownload(this.provider, detail.downloadUrl))
    const sourceName = payload.fileName ?? detail.fileName
    const picked = this.pickPayload(payload.bytes, context.fileName, sourceName)
    if (picked === null) return { kind: 'no_match', reason: '包内没有与视频同名的字幕' }

    const lang = normalizeLang(
      best.candidate.lang ?? detail.lang ?? subtitleLangOf(sourceName ?? picked.name ?? '') ?? UNKNOWN_LANG,
    )
    const stored = storeSubtitle({
      resourceRoot: this.resourceRoot,
      ipId: row.ip_id,
      lang,
      ext: picked.ext,
      bytes: picked.bytes,
      writeFile: this.writeFile,
      renameFile: this.renameFile,
    })
    if (!stored.ok) throw new Error(stored.reason)

    await recordSubtitleMaterial({
      libraryDb: this.libraryDb,
      ipId: row.ip_id,
      path: stored.path as string,
      lang,
      sizeBytes: picked.bytes.byteLength,
      now: this.now(),
    })
    this.insertResult(
      row,
      best.candidate.providerSubId,
      lang,
      best.candidate.title,
      best.score,
      'bound',
      stored.path,
      detail.downloadUrl,
    )
    return { kind: 'bound', score: best.score, localPath: stored.path as string }
  }

  private pickPayload(
    bytes: Uint8Array,
    videoFileName: string | null | undefined,
    sourceName?: string | null,
  ): { bytes: Uint8Array; ext: string; name: string | null } | null {
    if (bytes.byteLength >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
      let entries
      try {
        entries = readZipEntries(bytes)
      } catch {
        return null
      }
      const entry = pickSubtitleEntry(entries, { videoFileName })
      if (entry === null) return null
      return { bytes: entry.data, ext: extOf(entry.name), name: entry.name }
    }
    const ext = sourceName ? extOf(sourceName) : ''
    return {
      bytes,
      ext: ext === '' ? 'srt' : ext,
      name: sourceName ?? null,
    }
  }

  private insertResult(
    row: JobRow,
    providerSubId: string,
    lang: string | null,
    title: string,
    score: number,
    state: string,
    localPath: string | null,
    sourceUrl: string | null,
  ): void {
    this.db
      .prepare(
        `INSERT INTO subtitle_result (id, job_id, provider_sub_id, lang, title, score, state, local_path, source_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(this.newId(), row.id, providerSubId, lang, title, score, state, localPath, sourceUrl, this.now())
  }
}

/** 上层的便利入口：建队列并跑一轮（路由与测试共用） */
export async function runSubtitleQueueOnce(options: SubtitleQueueOptions): Promise<ProcessOutcome | null> {
  const queue = new SubtitleQueue(options)
  return queue.runOnce()
}

/** 手动重试：只动一行，不依赖 provider（路由直接用） */
export function retrySubtitleJob(db: DatabaseSync, jobId: string): RetryOutcome {
  const row = db.prepare('SELECT * FROM subtitle_job WHERE id = ?').get(jobId) as JobRow | undefined
  if (row === undefined) return { ok: false, reason: 'not_found' }
  if (row.state !== 'failed' && row.state !== 'no_match') return { ok: false, state: row.state, reason: 'state' }
  const attempts = row.attempts >= MAX_ATTEMPTS ? MAX_ATTEMPTS - 1 : row.attempts + 1
  db.prepare("UPDATE subtitle_job SET state = 'queued', attempts = ?, error = NULL, finished_at = NULL WHERE id = ?").run(
    attempts,
    jobId,
  )
  return { ok: true, state: 'queued', attempts }
}
