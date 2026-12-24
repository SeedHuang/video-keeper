import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { FetchLike } from '../engine/runner.ts'
import { extractItems, findElements } from '../engine/runner.ts'
import { matchPending, type MatchCandidate } from '../match/match.ts'
import type { Recipe } from '../recipe/schema.ts'
import { parseCheckpoint, pageUrl, serializeCheckpoint, type Checkpoint } from './checkpoint.ts'

/** 连续失败阈值：导出常量便于用例断言（S-27） */
export const CONSECUTIVE_FAILURE_LIMIT = 5
/** 全局并发上限（本轮实现为顺序执行，峰值恒 1 ≤ 2） */
export const GLOBAL_CONCURRENCY = 2

export interface RunJobDeps {
  db: DatabaseSync
  jobId: string
  recipe: Recipe
  entryUrl: string
  fetch: FetchLike
  sleep: (ms: number) => Promise<void>
  now: () => number
  /** 本地 IP 候选：给了才跑匹配，没给结果就留 `pending` */
  candidates?: () => MatchCandidate[]
}

export interface RunJobResult {
  state: string
  requests: number
}

function currentState(db: DatabaseSync, jobId: string): string | null {
  const row = db.prepare('SELECT state FROM crawl_job WHERE id = ?').get(jobId) as { state: string } | undefined
  return row?.state ?? null
}

function saveCheckpoint(db: DatabaseSync, jobId: string, cp: Checkpoint, doneItems: number): void {
  db.prepare('UPDATE crawl_job SET checkpoint_json = ?, done_items = ? WHERE id = ?').run(
    serializeCheckpoint(cp),
    doneItems,
    jobId,
  )
}

function insertResult(db: DatabaseSync, jobId: string, url: string, title: string, year: number | null, now: number): void {
  db.prepare(
    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, created_at)
     VALUES (?, ?, ?, ?, NULL, 'pending', ?)`,
  ).run(randomUUID(), jobId, url, JSON.stringify({ title, year }), now)
}

/** 跑一个任务：按检查点逐页抓取，页级记账，连续失败到阈值转 `paused` */
export async function runJob(deps: RunJobDeps): Promise<RunJobResult> {
  const { db, jobId } = deps
  const row = db.prepare('SELECT state, checkpoint_json, done_items FROM crawl_job WHERE id = ?').get(jobId) as
    | { state: string; checkpoint_json: string | null; done_items: number }
    | undefined
  if (!row) return { state: 'missing', requests: 0 }

  const pagination = deps.recipe.list.pagination
  const maxPages = pagination?.max ?? 100
  let cp = parseCheckpoint(row.checkpoint_json)
  let requests = 0
  let consecutive = 0
  let doneItems = row.done_items

  db.prepare(
    "UPDATE crawl_job SET state = 'running', started_at = COALESCE(started_at, ?), total_items = ?, finished_at = NULL WHERE id = ?",
  ).run(deps.now(), maxPages, jobId)

  while (cp.nextPage <= maxPages) {
    if (currentState(db, jobId) !== 'running') return { state: currentState(db, jobId) ?? 'missing', requests }

    await deps.sleep(deps.recipe.rate.delayMs)
    if (currentState(db, jobId) !== 'running') return { state: currentState(db, jobId) ?? 'missing', requests }

    const url = pageUrl(deps.entryUrl, deps.recipe.list.url, cp)
    requests += 1

    let body: string | null = null
    try {
      const res = await deps.fetch(url)
      if (res.status < 400) body = await res.text()
    } catch {
      body = null
    }

    if (body === null) {
      consecutive += 1
      if (consecutive >= CONSECUTIVE_FAILURE_LIMIT) {
        db.prepare("UPDATE crawl_job SET state = 'paused', error = ?, checkpoint_json = ? WHERE id = ?").run(
          `已自动暂停：连续失败 ${CONSECUTIVE_FAILURE_LIMIT} 次`,
          serializeCheckpoint(cp),
          jobId,
        )
        return { state: 'paused', requests }
      }
      cp = { nextPage: cp.nextPage + 1, cursor: cp.cursor, processedUrls: [...cp.processedUrls, url] }
      saveCheckpoint(db, jobId, cp, doneItems)
      continue
    }

    consecutive = 0
    const outcome = extractItems(deps.recipe, body, Number.POSITIVE_INFINITY)
    for (const sample of outcome.samples) insertResult(db, jobId, url, sample.title, sample.year, deps.now())
    if (deps.candidates) matchPending(db, deps.candidates())

    cp = { nextPage: cp.nextPage + 1, cursor: cp.cursor, processedUrls: [...cp.processedUrls, url] }
    doneItems += 1
    saveCheckpoint(db, jobId, cp, doneItems)

    if (pagination?.endSelector && findElements(body, pagination.endSelector).length > 0) break
  }

  db.prepare("UPDATE crawl_job SET state = 'done', finished_at = ?, error = NULL WHERE id = ? AND state = 'running'").run(
    deps.now(),
    jobId,
  )
  return { state: currentState(db, jobId) ?? 'done', requests }
}
