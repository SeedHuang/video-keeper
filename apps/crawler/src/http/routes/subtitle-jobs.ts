import type { DatabaseSync } from 'node:sqlite'
import { enqueueSubtitleJobs } from '../../subtitle/enqueue.ts'
import type { ProviderFetch } from '../../subtitle/provider.ts'
import { createSubtitleProvider } from '../../subtitle/providers/index.ts'
import { Quota } from '../../subtitle/quota.ts'
import { retrySubtitleJob, SubtitleQueue } from '../../subtitle/queue.ts'
import { errorReply, type Ctx, type HttpReply, type Route } from '../types.ts'

export interface SubtitleJobDeps {
  /** `library.db`：入队读 IP、落盘写物料；没接时整组返回 503 */
  libraryDb?: DatabaseSync
  /** 可注入假 fetch：单测不真出网 */
  fetch?: ProviderFetch
  /** 离线模拟字幕源；缺省读环境变量 KEEPER_SUBTITLE_MOCK=1 */
  mock?: boolean
}

/** 离线模拟模式开关：启动应用时带 `KEEPER_SUBTITLE_MOCK=1` 即生效 */
export function isSubtitleMockEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.KEEPER_SUBTITLE_MOCK === '1'
}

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

const NOT_CONFIGURED = { created: 0, skipped: 0, disabled: true, reason: 'provider_not_configured' }
const SIDECAR_DOWN = { error: 'E_SIDECAR_DOWN', message: '字幕库未接' }

const nodeFetch: ProviderFetch = async (url) => {
  const res = await fetch(url)
  return {
    status: res.status,
    text: () => res.text(),
    bytes: async () => new Uint8Array(await res.arrayBuffer()),
  }
}

function ipIdsOf(body: unknown): string[] {
  const parsed = (body ?? {}) as { ipId?: unknown; ipIds?: unknown }
  if (typeof parsed.ipId === 'string' && parsed.ipId !== '') return [parsed.ipId]
  if (Array.isArray(parsed.ipIds)) return parsed.ipIds.filter((id): id is string => typeof id === 'string' && id !== '')
  return []
}

export function subtitleJobRoutes(deps: SubtitleJobDeps = {}): Route[] {
  return [
    {
      method: 'POST',
      path: '/subtitle-jobs',
      handler: async (ctx: Ctx): Promise<HttpReply> => {
        const body = (ctx.body ?? {}) as { token?: unknown; resourceRoot?: unknown }
        const ipIds = ipIdsOf(ctx.body)
        if (ipIds.length === 0) return errorReply(400, 'bad_request', '缺少 ipId')
        const libraryDb = deps.libraryDb
        if (libraryDb === undefined) return { status: 503, body: SIDECAR_DOWN }

        const token = typeof body.token === 'string' ? body.token : ''
        const mock = deps.mock ?? isSubtitleMockEnabled()
        if (mock) ctx.logger.info('subtitle mock provider enabled', { ipIds: ipIds.length })
        const enqueued = enqueueSubtitleJobs(ipIds, {
          db: ctx.db,
          libraryDb,
          now: ctx.now,
          providerConfigured: token !== '' || mock,
        })
        if (enqueued.disabled === true) {
          // 空 token：一处不发，也不出 E_PROVIDER_AUTH（S-47）
          return { status: 200, body: NOT_CONFIGURED }
        }

        const resourceRoot = typeof body.resourceRoot === 'string' && body.resourceRoot !== '' ? body.resourceRoot : null
        if (resourceRoot === null) {
          const bodyOut: Record<string, unknown> = {
            created: enqueued.created,
            skipped: enqueued.skipped,
            items: enqueued.items,
          }
          if (enqueued.created > 0) bodyOut.error = 'E_NO_RESOURCE'
          return { status: 200, body: bodyOut }
        }

        const provider = createSubtitleProvider({
          token,
          fetch: deps.fetch ?? nodeFetch,
          logger: ctx.logger,
          mock,
        })
        const quota = new Quota({
          db: ctx.db,
          now: ctx.now,
          limitPerMin: provider.quota.limitPerMin,
          windowMs: provider.quota.windowMs,
          ...(mock ? { remainingKey: 'mock.quota.remaining', resetAtKey: 'mock.quota.resetAt' } : {}),
        })
        const queue = new SubtitleQueue({
          db: ctx.db,
          libraryDb,
          resourceRoot,
          provider,
          quota,
          now: ctx.now,
          acceptCandidate: true,
        })
        const outcomes = await queue.drain()
        const paused = queue.isPaused()
        const bodyOut: Record<string, unknown> = {
          created: enqueued.created,
          skipped: enqueued.skipped,
          items: enqueued.items,
          outcomes,
          paused: paused ? queue.pausedFor() : null,
        }
        if (paused) {
          // 真请求 401/403 才出这个码；空 token 走上面的 disabled 分支（S-47）
          bodyOut.error = 'E_PROVIDER_AUTH'
        }
        return { status: 200, body: bodyOut }
      },
    },
    {
      method: 'GET',
      path: '/subtitle-jobs',
      handler: (ctx: Ctx): HttpReply => {
        const state = ctx.query.get('state')
        const ipId = ctx.query.get('ipId')
        const clauses: string[] = []
        const params: string[] = []
        if (state !== null && state !== '') {
          clauses.push('state = ?')
          params.push(state)
        }
        if (ipId !== null && ipId !== '') {
          clauses.push('ip_id = ?')
          params.push(ipId)
        }
        const where = clauses.length === 0 ? '' : ` WHERE ${clauses.join(' AND ')}`
        const total = (ctx.db.prepare(`SELECT count(*) AS n FROM subtitle_job${where}`).get(...params) as { n: number }).n
        const paginated = ctx.query.get('page') !== null || ctx.query.get('pageSize') !== null
        const page = Math.max(1, Number(ctx.query.get('page') ?? '1') || 1)
        const pageSize = Math.min(100, Math.max(1, Number(ctx.query.get('pageSize') ?? '20') || 20))
        const items = (
          paginated
            ? ctx.db
                .prepare(`SELECT * FROM subtitle_job${where} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
                .all(...params, pageSize, (page - 1) * pageSize)
            : ctx.db.prepare(`SELECT * FROM subtitle_job${where} ORDER BY created_at DESC, id LIMIT 100`).all(...params)
        ) as unknown as JobRow[]
        return {
          status: 200,
          body: { items, total, page, pageSize, quota: new Quota({ db: ctx.db, now: ctx.now }).snapshot() },
        }
      },
    },
    {
      method: 'POST',
      path: '/subtitle-jobs/:id/retry',
      handler: (ctx: Ctx): HttpReply => {
        const outcome = retrySubtitleJob(ctx.db, ctx.params.id)
        if (!outcome.ok) {
          return errorReply(outcome.reason === 'not_found' ? 404 : 422, 'E_JOB_NOT_FOUND', '字幕任务不存在或状态不符')
        }
        return { status: 200, body: { id: ctx.params.id, state: outcome.state, attempts: outcome.attempts } }
      },
    },
    {
      method: 'GET',
      path: '/quota',
      handler: (ctx: Ctx): HttpReply => ({
        status: 200,
        body: new Quota({ db: ctx.db, now: ctx.now }).snapshot(),
      }),
    },
  ]
}
