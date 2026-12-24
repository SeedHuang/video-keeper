import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { RenderLike } from '../engine/browser.ts'
import type { FetchLike } from '../engine/runner.ts'
import { extractItems, findElements } from '../engine/runner.ts'
import { matchPending, type MatchCandidate } from '../match/match.ts'
import { normalizeRecipe, targetOf } from '../recipe/normalize.ts'
import { isRecipeV2, type Recipe, type RecipeV2 } from '../recipe/schema.ts'
import { parseCheckpoint, pageUrl, serializeCheckpoint, type Checkpoint } from './checkpoint.ts'

/** 连续失败阈值：导出常量便于用例断言（S-27） */
export const CONSECUTIVE_FAILURE_LIMIT = 5
/** 全局并发上限（本轮实现为顺序执行，峰值恒 1 ≤ 2） */
export const GLOBAL_CONCURRENCY = 2

export interface RunJobDeps {
  db: DatabaseSync
  jobId: string
  recipe: Recipe | RecipeV2
  entryUrl: string
  fetch: FetchLike
  /** browser 配方的渲染通道：详情任务靠它把整页字段取回来 */
  render?: RenderLike
  sleep: (ms: number) => Promise<void>
  now: () => number
  /** 本地 IP 候选：给了才跑匹配，没给结果就留 `pending` */
  candidates?: () => MatchCandidate[]
}

export interface RunJobResult {
  state: string
  requests: number
}

/** S-15 详情任务的连续失败计数：键 `sourceId:entryUrl`，成功 / 挑战页清零 */
const renderFailures = new Map<string, number>()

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

/** S-23：`payload_json` 存整份 payload（详情任务即整份 `normalized`），旧 `title` / `year` 键照旧在 */
function insertResult(db: DatabaseSync, jobId: string, url: string, payload: Record<string, unknown>, now: number): void {
  db.prepare(
    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, created_at)
     VALUES (?, ?, ?, ?, NULL, 'pending', ?)`,
  ).run(randomUUID(), jobId, url, JSON.stringify(payload), now)
}

interface JobRowLite {
  checkpoint_json: string | null
  done_items: number
  source_id: string
}

/**
 * 失败面收尾：只有任务仍在跑（未被取消 / 暂停）才改状态、把 `done_items` 置 1（与 `total_items` 一致），
 * 被 `state = 'running'` 守卫挡下时返回 false —— 调用方据此不写结果行，避免给已取消任务补一条结果。
 */
function settleFailedJob(db: DatabaseSync, jobId: string, state: 'done' | 'paused', error: string, now: number): boolean {
  const result = db
    .prepare("UPDATE crawl_job SET state = ?, finished_at = ?, error = ?, done_items = 1 WHERE id = ? AND state = 'running'")
    .run(state, state === 'done' ? now : null, error, jobId)
  return Number(result.changes) > 0
}

/**
 * S-21 / S-22 详情任务：入口 URL 只渲染一次、只落 1 条结果。
 * 失败面（超时 / 挑战页 / 必填字段为空）把该条结果留 `pending` 并带可读原因，任务状态不写 `failed`、不自动重试；
 * `E_RENDER_TIMEOUT` 与 `E_RENDER_FAILED` 计连续失败，达阈值转 `paused`；`E_RENDER_BLOCKED` 立即停且不计数（S-12）。
 */
async function runDetailJob(deps: RunJobDeps, recipe: RecipeV2, row: JobRowLite): Promise<RunJobResult> {
  const { db, jobId } = deps
  const requests = 1
  const failureKey = `${row.source_id}:${deps.entryUrl}`

  db.prepare("UPDATE crawl_job SET state = 'running', started_at = COALESCE(started_at, ?), total_items = 1 WHERE id = ?").run(
    deps.now(),
    jobId,
  )

  const outcome = deps.render
    ? await deps.render(recipe, deps.entryUrl)
    : ({ ok: false as const, code: 'E_RENDER_FAILED', message: '渲染通道未注入' })

  if (!outcome.ok) {
    // S-21：失败占位行留 pending 带可读原因；`failed: true` 是给 `/results` 过滤用的稳定标记（Task 11）
    const failedPayload = { title: '', year: null, failed: true, error: outcome.code, message: outcome.message }
    if (outcome.code === 'E_RENDER_BLOCKED') {
      renderFailures.delete(failureKey)
      if (!settleFailedJob(db, jobId, 'paused', '站点要求人工验证，已停止该任务', deps.now())) {
        return { state: currentState(db, jobId) ?? 'missing', requests }
      }
      insertResult(db, jobId, deps.entryUrl, failedPayload, deps.now())
      return { state: 'paused', requests }
    }
    const failures = (renderFailures.get(failureKey) ?? 0) + 1
    renderFailures.set(failureKey, failures)
    const reachedLimit = failures >= CONSECUTIVE_FAILURE_LIMIT
    const error = reachedLimit
      ? `已自动暂停：连续失败 ${CONSECUTIVE_FAILURE_LIMIT} 次（${outcome.code}）`
      : `${outcome.code}：${outcome.message}`
    // 达阈值转 paused；未达阈值任务收尾 done，不写 failed、不重试
    if (!settleFailedJob(db, jobId, reachedLimit ? 'paused' : 'done', error, deps.now())) {
      return { state: currentState(db, jobId) ?? 'missing', requests }
    }
    insertResult(db, jobId, deps.entryUrl, failedPayload, deps.now())
    return { state: reachedLimit ? 'paused' : 'done', requests }
  }

  renderFailures.delete(failureKey)
  const normalized = normalizeRecipe(recipe, outcome.raw)
  // targetOf 只认数值 episodes：用 normalized 后的数值覆盖 raw 里的字符串原值（Q-7）
  const target = targetOf({ ...outcome.raw, episodes: normalized.episodes }, recipe.normalize.target)
  if (normalized.title === '') {
    if (!settleFailedJob(db, jobId, 'done', '必填字段为空：title', deps.now())) {
      return { state: currentState(db, jobId) ?? 'missing', requests }
    }
    insertResult(
      db,
      jobId,
      deps.entryUrl,
      { ...normalized, target, failed: true, error: 'E_FIELD_EMPTY', message: '必填字段为空：title' },
      deps.now(),
    )
    return { state: 'done', requests }
  }

  // 成功面与失败面同构的状态守卫：渲染在途时被取消 / 暂停，就不再写结果行、不改 done_items
  if (currentState(db, jobId) !== 'running') return { state: currentState(db, jobId) ?? 'missing', requests }
  insertResult(db, jobId, deps.entryUrl, { ...normalized, target }, deps.now())
  const cp = parseCheckpoint(row.checkpoint_json)
  saveCheckpoint(db, jobId, { nextPage: cp.nextPage + 1, cursor: cp.cursor, processedUrls: [deps.entryUrl] }, row.done_items + 1)
  if (deps.candidates) matchPending(db, deps.candidates())
  db.prepare("UPDATE crawl_job SET state = 'done', finished_at = ?, error = NULL WHERE id = ? AND state = 'running'").run(
    deps.now(),
    jobId,
  )
  return { state: currentState(db, jobId) ?? 'done', requests }
}

/** 跑一个任务：v2 详情配方走详情分支，v1 配方按检查点逐页抓取；连续失败到阈值转 `paused` */
export async function runJob(deps: RunJobDeps): Promise<RunJobResult> {
  const { db, jobId } = deps
  const row = db.prepare('SELECT state, checkpoint_json, done_items, source_id FROM crawl_job WHERE id = ?').get(jobId) as
    | { state: string; checkpoint_json: string | null; done_items: number; source_id: string }
    | undefined
  if (!row) return { state: 'missing', requests: 0 }

  // v2 恒带 `entry`（校验强制 `entry.detail.url`）：详情任务不碰分页
  if (isRecipeV2(deps.recipe)) return runDetailJob(deps, deps.recipe, row)

  const recipe = deps.recipe
  const pagination = recipe.list.pagination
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

    await deps.sleep(recipe.rate.delayMs)
    if (currentState(db, jobId) !== 'running') return { state: currentState(db, jobId) ?? 'missing', requests }

    const url = pageUrl(deps.entryUrl, recipe.list.url, cp)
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
    const outcome = extractItems(recipe, body, Number.POSITIVE_INFINITY)
    for (const sample of outcome.samples) insertResult(db, jobId, url, { title: sample.title, year: sample.year }, deps.now())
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
