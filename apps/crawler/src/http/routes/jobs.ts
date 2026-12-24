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
        const sql =
          states.length > 0
            ? `SELECT * FROM crawl_job WHERE state IN (${states.map(() => '?').join(',')}) ORDER BY created_at DESC, id`
            : 'SELECT * FROM crawl_job ORDER BY created_at DESC, id'
        const items = (ctx.db.prepare(sql).all(...params) as unknown as ReturnType<typeof getJobRow>[]).map(toJobVM)
        return { status: 200, body: { items, counts: jobCounts(ctx.db) } }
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
