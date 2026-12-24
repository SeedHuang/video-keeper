import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { getSourceRow, parseRecipeRow } from '../../db/sources.ts'
import { isBrowserEngineEnabled, isRecipeV2Enabled } from '../../flags.ts'
import { runJob } from '../../job/scheduler.ts'
import { getJobRow, jobCounts, pauseAll, transition, type JobAction } from '../../job/state.ts'
import { isRecipeV2, type Recipe, type RecipeV2 } from '../../recipe/schema.ts'
import { errorReply, type EngineDeps, type HttpReply, type Route } from '../types.ts'

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

export interface DeleteJobsOutcome {
  deleted: number
  results: number
  skipped: { id: string; reason: 'not_found' | 'busy' }[]
}

/**
 * 删任务：连带删它**未确认**的结果（pending / matched），已确认与已忽略的保留。
 * 运行中/排队中的任务不删——先取消，避免把在途渲染的结果写进已删任务。
 */
export function deleteJobs(db: DatabaseSync, ids: string[]): DeleteJobsOutcome {
  const outcome: DeleteJobsOutcome = { deleted: 0, results: 0, skipped: [] }
  const removeResults = db.prepare("DELETE FROM crawl_result WHERE job_id = ? AND match_status IN ('pending','matched')")
  const removeJob = db.prepare('DELETE FROM crawl_job WHERE id = ?')
  db.exec('BEGIN')
  try {
    for (const id of ids) {
      const job = getJobRow(db, id)
      if (!job) {
        outcome.skipped.push({ id, reason: 'not_found' })
        continue
      }
      if (job.state === 'running' || job.state === 'queued') {
        outcome.skipped.push({ id, reason: 'busy' })
        continue
      }
      outcome.results += Number(removeResults.run(id).changes)
      outcome.deleted += Number(removeJob.run(id).changes)
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return outcome
}

/** 任务创建时的配方快照：源配方被删也能把运行中任务跑完（进程内即够）；v1 / v2 都存原样 */
const recipeSnapshots = new Map<string, Recipe | RecipeV2>()

function startJob(
  engine: EngineDeps,
  opts: { db: DatabaseSync; jobId: string; entryUrl: string; now: () => number },
): void {
  const { db, jobId } = opts
  let recipe = recipeSnapshots.get(jobId) ?? null
  if (!recipe) {
    const job = getJobRow(db, jobId)
    const source = job ? getSourceRow(db, job.source_id) : null
    if (!source) {
      db.prepare("UPDATE crawl_job SET state = 'failed', error = '配方已删除', finished_at = ? WHERE id = ?").run(
        opts.now(),
        jobId,
      )
      return
    }
    recipe = parseRecipeRow(source)
    recipeSnapshots.set(jobId, recipe)
  }
  const snapshot = recipe
  void runJob({
    db,
    jobId,
    recipe: snapshot,
    entryUrl: opts.entryUrl,
    fetch: engine.fetch,
    render: engine.render,
    sleep: engine.sleep,
    now: opts.now,
    candidates: engine.candidates,
  }).catch((err: Error) => {
    db.prepare("UPDATE crawl_job SET state = 'failed', error = ? WHERE id = ?").run(`执行失败：${err.message}`, jobId)
  })
}

function toJobVM(row: ReturnType<typeof getJobRow>): Record<string, unknown> | null {
  if (!row) return null
  return {
    id: row.id,
    state: row.state,
    sourceId: row.source_id,
    sourceVersion: row.source_version,
    entryUrl: row.entry_url,
    totalItems: row.total_items,
    doneItems: row.done_items,
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }
}

const ACTION_BY_SEGMENT: Record<string, JobAction> = {
  pause: 'pause',
  resume: 'resume',
  cancel: 'cancel',
  retry: 'retry',
}

export function jobRoutes(engine: EngineDeps): Route[] {
  const rows: Route[] = [
    {
      method: 'POST',
      path: '/jobs',
      handler: (ctx) => {
        const body = asRecord(ctx.body)
        const sourceId = typeof body.sourceId === 'string' ? body.sourceId : ''
        const url = typeof body.url === 'string' ? body.url : ''
        if (!/^https?:\/\//.test(url)) {
          return errorReply(400, 'bad_request', '入口必须是 http / https')
        }
        const source = getSourceRow(ctx.db, sourceId)
        if (!source) return errorReply(404, 'not_found', `配方不存在：${sourceId}`)
        const recipe = parseRecipeRow(source)
        // 两条口径守卫：开关关闭后已入库的 v2 配方不再按 v2 跑；v2 的 http 引擎执行侧没有路径
        if (isRecipeV2(recipe) && !isRecipeV2Enabled()) {
          return errorReply(422, 'v2_disabled', 'v2 配方已按开关关闭（KEEPER_RECIPE_V2=0）')
        }
        if (isRecipeV2(recipe) && recipe.engine.type !== 'browser') {
          return errorReply(422, 'v2_engine_unsupported', 'v2 配方暂只支持 browser 引擎')
        }
        // S-17：v2 的 browser 默认放行；开关关掉才恢复到 415。v1 的 browser 照旧不支持
        if (isRecipeV2(recipe) && recipe.engine.type === 'browser' && !isBrowserEngineEnabled()) {
          return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎已按开关关闭，请开 KEEPER_BROWSER_ENGINE')
        }
        if (!isRecipeV2(recipe) && recipe.engine === 'browser') return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装')

        const draftId = typeof body.draftId === 'string' ? body.draftId : ''
        const draft = draftId === '' ? null : engine.drafts.get(draftId)
        if (!draft) {
          return errorReply(422, 'E_DRAFT_REQUIRED', '必须先干跑，并用 10 分钟内的 draftId 提交')
        }
        if (draft.sourceId !== null && draft.sourceId !== sourceId) {
          return errorReply(422, 'E_DRAFT_MISMATCH', 'draftId 不属于这个配方')
        }
        if (draft.url !== url) {
          return errorReply(422, 'E_DRAFT_MISMATCH', 'draftId 不属于这个入口')
        }

        const existing = ctx.db
          .prepare("SELECT id, state FROM crawl_job WHERE source_id = ? AND entry_url = ? AND state IN ('queued','running') LIMIT 1")
          .get(sourceId, url) as { id: string; state: string } | undefined
        if (existing) return { status: 200, body: { id: existing.id, state: existing.state } }

        const id = randomUUID()
        ctx.db
          .prepare(
            `INSERT INTO crawl_job (id, source_id, source_version, state, entry_url, total_items, done_items, created_at, started_at)
             VALUES (?, ?, ?, 'running', ?, NULL, 0, ?, ?)`,
          )
          .run(id, sourceId, source.version, url, ctx.now(), ctx.now())
        recipeSnapshots.set(id, recipe)
        startJob(engine, { db: ctx.db, jobId: id, entryUrl: url, now: ctx.now })
        return { status: 200, body: { id, state: 'running' } }
      },
    },
    {
      method: 'POST',
      path: '/jobs/pause-all',
      handler: (ctx) => ({ status: 200, body: { paused: pauseAll(ctx.db) } }),
    },
    {
      method: 'GET',
      path: '/jobs',
      handler: (ctx) => {
        const states = (ctx.query.get('state') ?? '').split(',').filter(Boolean)
        const params = states.length > 0 ? states : []
        const where = states.length > 0 ? ` WHERE state IN (${states.map(() => '?').join(',')})` : ''
        const paginated = ctx.query.get('page') !== null || ctx.query.get('pageSize') !== null
        if (!paginated) {
          // 不带分页参数时保持旧行为：一次返回全部（既有调用方与用例不用改）
          const items = (
            ctx.db.prepare(`SELECT * FROM crawl_job${where} ORDER BY created_at DESC, id`).all(...params) as unknown as ReturnType<
              typeof getJobRow
            >[]
          ).map(toJobVM)
          return { status: 200, body: { items, counts: jobCounts(ctx.db), total: items.length } }
        }
        const page = Math.max(1, Number(ctx.query.get('page') ?? '1') || 1)
        const pageSize = Math.min(100, Math.max(1, Number(ctx.query.get('pageSize') ?? '20') || 20))
        const total = (ctx.db.prepare(`SELECT count(*) AS n FROM crawl_job${where}`).get(...params) as { n: number }).n
        const items = (
          ctx.db
            .prepare(`SELECT * FROM crawl_job${where} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
            .all(...params, pageSize, (page - 1) * pageSize) as unknown as ReturnType<typeof getJobRow>[]
        ).map(toJobVM)
        return { status: 200, body: { items, counts: jobCounts(ctx.db), total, page, pageSize } }
      },
    },
    {
      method: 'GET',
      path: '/jobs/:id',
      handler: (ctx) => {
        const job = getJobRow(ctx.db, ctx.params.id)
        if (!job) return errorReply(404, 'E_JOB_NOT_FOUND', `任务不存在：${ctx.params.id}`)
        const results = ctx.db
          .prepare('SELECT * FROM crawl_result WHERE job_id = ? ORDER BY created_at DESC, id LIMIT 20')
          .all(ctx.params.id) as Record<string, unknown>[]
        return { status: 200, body: { ...toJobVM(job), results } }
      },
    },
    {
      method: 'DELETE',
      path: '/jobs/:id',
      handler: (ctx) => {
        const outcome = deleteJobs(ctx.db, [ctx.params.id])
        if (outcome.deleted === 0) {
          const skipped = outcome.skipped[0]
          if (skipped?.reason === 'busy') return errorReply(409, 'E_JOB_BUSY', '任务在运行或排队中，先取消再删除')
          return errorReply(404, 'E_JOB_NOT_FOUND', `任务不存在：${ctx.params.id}`)
        }
        return { status: 200, body: { ok: true, deleted: outcome.deleted, results: outcome.results } }
      },
    },
    {
      method: 'DELETE',
      path: '/jobs',
      handler: (ctx) => {
        const body = asRecord(ctx.body)
        const ids = Array.isArray(body.ids)
          ? [...new Set(body.ids.filter((id): id is string => typeof id === 'string' && id !== ''))]
          : []
        if (ids.length === 0) return errorReply(400, 'bad_request', 'ids 不能为空')
        const outcome = deleteJobs(ctx.db, ids)
        return { status: 200, body: { ok: true, ...outcome } }
      },
    },
  ]

  for (const [segment, action] of Object.entries(ACTION_BY_SEGMENT)) {
    rows.push({
      method: 'POST',
      path: `/jobs/:id/${segment}`,
      handler: (ctx): HttpReply => {
        const result = transition(ctx.db, ctx.params.id, action, ctx.now())
        if (!result.ok) return errorReply(result.status, result.error, result.message)
        const job = getJobRow(ctx.db, ctx.params.id)
        if (job && (action === 'resume' || action === 'retry')) {
          startJob(engine, { db: ctx.db, jobId: job.id, entryUrl: job.entry_url, now: ctx.now })
        }
        return { status: 200, body: { id: ctx.params.id, state: result.state } }
      },
    })
  }

  return rows
}
