import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import type { SyncMode } from '../../library/deepseek-sync/planner.ts'
import type { CandidateInput, DeepSeekSyncService } from '../../library/deepseek-sync/service.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

export interface DeepSeekSyncRouteDeps {
  db: DatabaseSync
  clock: Clock
  service: DeepSeekSyncService
}

const isMode = (value: unknown): value is SyncMode => value === 'incremental' || value === 'full'

const START_MESSAGE: Record<string, string> = {
  not_configured: '尚未配置 DeepSeek API Key',
  E_SYNC_RUNNING: '已有同步任务在运行',
  E_INVALID_MODE: 'mode 只能是 incremental 或 full',
  E_NO_TARGET: '请至少选择一个 IP',
}
const CHOOSE_MESSAGE: Record<string, string> = {
  E_AMBIGUOUS_NOT_FOUND: '该对象不在待选择状态',
  E_CANDIDATE_INVALID: '候选不在已存列表中',
  E_CHOOSE_IN_PROGRESS: '该对象正在二次查询',
}

export function registerDeepSeekSync(app: FastifyInstance, deps: DeepSeekSyncRouteDeps) {
  const { db, clock, service } = deps

  app.post('/api/library/deepseek-sync/preview', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { mode?: unknown }
    if (!isMode(body.mode)) {
      reply.code(400)
      return { error: 'E_INVALID_MODE', message: 'mode 只能是 incremental 或 full' }
    }
    return service.preview(body.mode)
  })

  app.post('/api/library/deepseek-sync/start', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { mode?: unknown; maxRequests?: unknown }
    if (!isMode(body.mode)) {
      reply.code(400)
      return { error: 'E_INVALID_MODE', message: 'mode 只能是 incremental 或 full' }
    }
    const maxRequests =
      typeof body.maxRequests === 'number' && Number.isInteger(body.maxRequests) && body.maxRequests > 0
        ? body.maxRequests
        : null
    const res = service.start(body.mode, { maxRequests })
    if (!res.ok) {
      reply.code(res.status)
      return { error: res.error, message: START_MESSAGE[res.error] ?? '启动失败' }
    }
    return { ok: true, runId: res.runId }
  })

  app.post('/api/library/deepseek-sync/start-selected', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { ipIds?: unknown; maxRequests?: unknown }
    const ipIds = Array.isArray(body.ipIds)
      ? body.ipIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '')
      : []
    if (ipIds.length === 0) {
      reply.code(400)
      return { error: 'E_NO_TARGET', message: START_MESSAGE.E_NO_TARGET }
    }
    const maxRequests =
      typeof body.maxRequests === 'number' && Number.isInteger(body.maxRequests) && body.maxRequests > 0
        ? body.maxRequests
        : null
    const res = service.startSelected(ipIds, { maxRequests })
    if (!res.ok) {
      reply.code(res.status)
      return { error: res.error, message: START_MESSAGE[res.error] ?? '启动失败' }
    }
    return { ok: true, runId: res.runId }
  })

  app.get('/api/library/deepseek-sync/state', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    return service.state()
  })

  app.get('/api/library/deepseek-sync/items', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const q = req.query as { runId?: string; status?: string; page?: string; pageSize?: string }
    if (!q.runId) {
      reply.code(400)
      return { error: 'E_BAD_REQUEST', message: 'runId 不能为空' }
    }
    return service.items(q.runId, {
      status: q.status ?? undefined,
      page: q.page ? Number(q.page) : undefined,
      pageSize: q.pageSize ? Number(q.pageSize) : undefined,
    })
  })

  app.post('/api/library/deepseek-sync/choose', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { key?: unknown; candidate?: unknown }
    if (typeof body.key !== 'string' || body.key === '') {
      reply.code(400)
      return { error: 'E_BAD_REQUEST', message: 'key 不能为空' }
    }
    const res = service.choose(body.key, body.candidate as CandidateInput)
    if (!res.ok) {
      reply.code(res.status)
      return { error: res.code, message: CHOOSE_MESSAGE[res.code] ?? '选择失败' }
    }
    return { key: body.key, status: res.status }
  })

  app.post('/api/library/deepseek-sync/:runId/cancel', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const runId = (req.params as { runId?: string }).runId ?? ''
    const res = service.cancel(runId)
    if (!('ok' in res)) {
      reply.code(res.status)
      return {
        error: res.error,
        message: res.error === 'E_RUN_NOT_FOUND' ? '同步记录不存在' : '任务不在运行中',
      }
    }
    return { ok: true }
  })

  app.post('/api/library/deepseek-sync/:runId/retry', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const runId = (req.params as { runId?: string }).runId ?? ''
    const res = service.retry(runId)
    if (res.ok === true) return { runId: res.runId, count: res.count }
    reply.code(res.status)
    return {
      error: res.error,
      message: res.error === 'E_RUN_NOT_FOUND' ? '同步记录不存在' : '已有同步任务在运行',
    }
  })
}
