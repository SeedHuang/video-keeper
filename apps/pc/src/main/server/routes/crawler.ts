import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { ConfigError, type ConfigService } from '../../config/settings.ts'
import { mergeConfirmed, type MergeItem } from '../../library/merge.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

/** 主进程这一层只做转发：`crawler.db` 只由 sidecar 打开（S-40） */
export interface CrawlerSidecar {
  /** `GET /health` 握手是否还活着 */
  isUp(): boolean
  proxy(path: string, init?: { method?: string; body?: unknown }): Promise<{ status: number; body: unknown }>
  request<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T>
}

/** 字幕凭证通道：`crawler/secrets.ts`（`safeStorage`）实现 */
export interface CrawlerSecrets {
  status(): { provider: string; configured: boolean }
  save(token: string): { ok: boolean; reason?: string }
  /** 删除已存凭证文件；无凭证也不抛 */
  clear(): void
  /** 主进程内部用：转发给 sidecar，绝不下发 renderer */
  token?(): string | null
}

export interface CrawlerDeps {
  /** 账号库：只做会话鉴权 */
  db: DatabaseSync
  /** 资源索引库：合并只写它 */
  libraryDb: DatabaseSync
  clock: Clock
  config: ConfigService
  deviceId: string
  sidecar: CrawlerSidecar
  secrets?: CrawlerSecrets
}

interface SidecarResultRow {
  id: string
  title: string | null
  year: number | null
  matchStatus: string
  matchedIpId: string | null
  season?: number | null
  episode?: number | null
  overview?: string | null
  airDate?: string | null
  foreignName?: string | null
  poster?: string | null
  directors?: string[]
  cast?: { actor: string; character?: string; role?: string; ord?: number }[]
  tags?: string[]
  sourceUrl?: string
}

const SIDECAR_DOWN = { error: 'E_SIDECAR_DOWN', message: '抓取服务未启动' }

function isDown(err: unknown): boolean {
  return err instanceof Error && err.message === 'E_SIDECAR_DOWN'
}

function queryOf(query: unknown): string {
  const q = (query ?? {}) as Record<string, string | undefined>
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(q)) {
    if (typeof value === 'string' && value !== '') params.set(key, value)
  }
  const text = params.toString()
  return text === '' ? '' : `?${text}`
}

export function registerCrawler(app: FastifyInstance, deps: CrawlerDeps) {
  const { db, clock, config, sidecar } = deps
  const needAuth = (req: Parameters<typeof requireSession>[2]) => requireSession(db, clock, req).ok

  /** 统一转发：鉴权 → 打 sidecar → 原样回状态码与 body；sidecar 没起来一律 503 */
  const forward = async (
    req: Parameters<typeof needAuth>[0],
    reply: { code: (n: number) => unknown },
    method: string,
    path: string,
    body?: unknown,
  ) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    try {
      const out = await sidecar.proxy(path, { method, body })
      reply.code(out.status)
      return out.body
    } catch (err) {
      if (isDown(err)) {
        reply.code(503)
        return SIDECAR_DOWN
      }
      throw err
    }
  }

  app.get('/api/crawler/overview', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    try {
      const jobs = await sidecar.request<{ counts?: Record<string, number> }>('/jobs')
      const pending = await sidecar.request<{ total?: number }>('/results')
      const sources = await sidecar.request<{ items?: unknown[] }>('/sources')
      let subtitleJobs: unknown[] = []
      let quota: unknown = null
      try {
        subtitleJobs = (await sidecar.request<{ items?: unknown[] }>('/subtitle-jobs')).items ?? []
      } catch {
        subtitleJobs = []
      }
      try {
        quota = await sidecar.request('/quota')
      } catch {
        quota = null
      }
      return {
        sidecar: 'up',
        jobs: jobs.counts ?? {},
        pendingResults: pending.total ?? 0,
        sources: (sources.items ?? []).length,
        subtitleJobs: subtitleJobs.length,
        quota,
      }
    } catch (err) {
      if (isDown(err)) {
        reply.code(503)
        return SIDECAR_DOWN
      }
      throw err
    }
  })

  app.get('/api/crawler/sources', async (req, reply) =>
    forward(req, reply, 'GET', `/sources${queryOf(req.query)}`),
  )
  app.get('/api/crawler/sources/:id', async (req, reply) =>
    forward(req, reply, 'GET', `/sources/${(req.params as { id: string }).id}`),
  )
  app.post('/api/crawler/sources', async (req, reply) => forward(req, reply, 'POST', '/sources', req.body))
  app.put('/api/crawler/sources/:id', async (req, reply) =>
    forward(req, reply, 'PUT', `/sources/${(req.params as { id: string }).id}`, req.body),
  )
  app.delete('/api/crawler/sources/:id', async (req, reply) =>
    forward(req, reply, 'DELETE', `/sources/${(req.params as { id: string }).id}`),
  )
  app.post('/api/crawler/validate', async (req, reply) => forward(req, reply, 'POST', '/sources/validate', req.body))

  app.get('/api/crawler/jobs', async (req, reply) => forward(req, reply, 'GET', `/jobs${queryOf(req.query)}`))
  app.get('/api/crawler/jobs/:id', async (req, reply) =>
    forward(req, reply, 'GET', `/jobs/${(req.params as { id: string }).id}`),
  )
  app.post('/api/crawler/jobs', async (req, reply) => forward(req, reply, 'POST', '/jobs', req.body))
  app.post('/api/crawler/jobs/pause-all', async (req, reply) =>
    forward(req, reply, 'POST', '/jobs/pause-all'),
  )
  app.delete('/api/crawler/jobs', async (req, reply) => forward(req, reply, 'DELETE', '/jobs', req.body))
  app.delete('/api/crawler/jobs/:id', async (req, reply) =>
    forward(req, reply, 'DELETE', `/jobs/${(req.params as { id: string }).id}`),
  )
  for (const action of ['pause', 'resume', 'cancel', 'retry'] as const) {
    app.post(`/api/crawler/jobs/:id/${action}`, async (req, reply) =>
      forward(req, reply, 'POST', `/jobs/${(req.params as { id: string }).id}/${action}`),
    )
  }

  app.get('/api/crawler/results', async (req, reply) => forward(req, reply, 'GET', `/results${queryOf(req.query)}`))
  app.post('/api/crawler/results/confirm', async (req, reply) =>
    forward(req, reply, 'POST', '/results/confirm', req.body),
  )
  app.post('/api/crawler/results/:id/confirm', async (req, reply) =>
    forward(req, reply, 'POST', `/results/${(req.params as { id: string }).id}/confirm`, req.body),
  )
  app.post('/api/crawler/results/:id/reject', async (req, reply) =>
    forward(req, reply, 'POST', `/results/${(req.params as { id: string }).id}/reject`, req.body),
  )
  app.post('/api/crawler/results/:id/revert', async (req, reply) =>
    forward(req, reply, 'POST', `/results/${(req.params as { id: string }).id}/revert`, req.body),
  )
  app.delete('/api/crawler/results', async (req, reply) => forward(req, reply, 'DELETE', '/results', req.body))
  app.delete('/api/crawler/results/:id', async (req, reply) =>
    forward(req, reply, 'DELETE', `/results/${(req.params as { id: string }).id}`),
  )

  app.get('/api/crawler/subtitle-jobs', async (req, reply) =>
    forward(req, reply, 'GET', `/subtitle-jobs${queryOf(req.query)}`),
  )
  app.post('/api/crawler/subtitle-jobs', async (req, reply) => {
    // 主进程补 token 与资源目录：renderer 只发 { ipId | ipIds }
    const body: Record<string, unknown> = { ...((req.body as Record<string, unknown> | undefined) ?? {}) }
    if (deps.secrets) body.token = deps.secrets.token?.() ?? ''
    try {
      body.resourceRoot = config.getResourceRoot()
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err
    }
    return forward(req, reply, 'POST', '/subtitle-jobs', body)
  })
  app.post('/api/crawler/subtitle-jobs/:id/retry', async (req, reply) =>
    forward(req, reply, 'POST', `/subtitle-jobs/${(req.params as { id: string }).id}/retry`),
  )

  /**
   * 合并：先从 sidecar 取 `confirmed` 的抓取值（主进程不读 `crawler.db`），
   * 再单事务写 `library_ip` + 分片；失败把结果回退 `pending` 并带回可读原因（S-38、S-39）。
   */
  app.post('/api/crawler/merge', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    // 先确认 sidecar 活着：整组「服务没起」统一 503，不能被「没配资源目录」的 409 盖掉
    let listed: { items?: SidecarResultRow[] }
    try {
      listed = await sidecar.request<{ items?: SidecarResultRow[] }>('/results?status=confirmed')
    } catch (err) {
      if (isDown(err)) {
        reply.code(503)
        return SIDECAR_DOWN
      }
      throw err
    }

    let resourceRoot: string
    try {
      resourceRoot = config.getResourceRoot()
    } catch (err) {
      if (err instanceof ConfigError) {
        reply.code(409)
        return { error: 'E_NO_RESOURCE' }
      }
      throw err
    }

    const wanted = Array.isArray((req.body as { ids?: string[] } | undefined)?.ids)
      ? new Set(((req.body as { ids: string[] }).ids ?? []).filter((id) => typeof id === 'string'))
      : null
    const items: MergeItem[] = (listed.items ?? [])
      .filter((row) => wanted === null || wanted.has(row.id))
      .map((row) => ({
        resultId: row.id,
        matchStatus: row.matchStatus,
        ipId: row.matchedIpId,
        title: row.title ?? '',
        year: row.year,
        ...(row.season !== undefined ? { season: row.season } : {}),
        ...(row.episode !== undefined ? { episode: row.episode } : {}),
        ...(row.overview !== undefined ? { overview: row.overview } : {}),
        ...(row.airDate !== undefined ? { airDate: row.airDate } : {}),
        ...(row.foreignName !== undefined ? { foreignName: row.foreignName } : {}),
        ...(row.poster !== undefined ? { poster: row.poster } : {}),
        ...(row.directors !== undefined ? { directors: row.directors } : {}),
        ...(row.cast !== undefined ? { cast: row.cast } : {}),
        ...(row.tags !== undefined ? { tags: row.tags } : {}),
        ...(row.sourceUrl !== undefined ? { sourceUrl: row.sourceUrl } : {}),
      }))

    const outcome = mergeConfirmed(deps.libraryDb, resourceRoot, {
      items,
      now: clock.now(),
      deviceId: deps.deviceId,
    })

    if (!outcome.ok) {
      for (const id of outcome.reverted) {
        try {
          await sidecar.request(`/results/${id}/revert`, {
            method: 'POST',
            body: { to: 'pending', reason: outcome.reason },
          })
        } catch {
          /* 回退尽力而为：sidecar 掉了时结果仍是 confirmed，下次合并会重试 */
        }
      }
      reply.code(409)
      return { ok: false, reason: outcome.reason, reverted: outcome.reverted }
    }

    for (const id of outcome.merged) {
      try {
        await sidecar.request(`/results/${id}/ack-merged`, { method: 'POST' })
      } catch {
        /* 只记日志，不影响合并结果 */
      }
    }
    return { ok: true, changed: outcome.changed, applied: outcome.applied, dataVersion: outcome.dataVersion }
  })

  // 字幕凭证：接口形态先定下来，真正的 `safeStorage` 存储在 B3 的 `crawler/secrets.ts` 注入
  app.get('/api/crawler/secrets-status', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    if (deps.secrets) return deps.secrets.status()
    return { provider: 'assrt', configured: false }
  })

  app.post('/api/crawler/subtitle-token', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    if (!deps.secrets) {
      reply.code(501)
      return { error: 'E_NOT_IMPLEMENTED', message: '字幕凭证存储尚未接线' }
    }
    const token = typeof (req.body as { token?: unknown } | undefined)?.token === 'string'
      ? ((req.body as { token: string }).token)
      : ''
    if (token === '') {
      reply.code(400)
      return { error: 'bad_request', message: 'token 不能为空' }
    }
    const saved = deps.secrets.save(token)
    if (!saved.ok) {
      reply.code(500)
      return { error: 'E_PROVIDER_AUTH', message: saved.reason ?? '凭证保存失败' }
    }
    return { ok: true, provider: deps.secrets.status().provider }
  })

  // 清除字幕凭证：无凭证同样 200 幂等
  app.delete('/api/crawler/subtitle-token', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    if (!deps.secrets) return { ok: true, provider: 'assrt' }
    deps.secrets.clear()
    return { ok: true, provider: deps.secrets.status().provider }
  })
}
