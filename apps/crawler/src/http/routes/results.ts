import type { DatabaseSync } from 'node:sqlite'
import { CONFIDENCE_THRESHOLD_PCT, meetsThreshold, parsePayload } from '../../match/match.ts'
import { errorReply, type HttpReply, type Route } from '../types.ts'

interface ResultRow {
  id: string
  job_id: string
  source_url: string
  payload_json: string
  confidence: number | null
  match_status: string
  matched_ip_id: string | null
  created_at: number
}

const PAGE_SIZE = 20
/** 默认筛选只返待处理的两态（S-37） */
const DEFAULT_STATUSES = ['pending', 'matched']
/** 合并只覆盖这两列，详情里也只列这两个字段（Q-3 / S-37） */
export const OVERWRITE_FIELDS = ['title', 'year'] as const

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

function getResultRow(db: DatabaseSync, id: string): ResultRow | null {
  const row = db.prepare('SELECT * FROM crawl_result WHERE id = ?').get(id) as ResultRow | undefined
  return row ?? null
}

function parseObject(raw: string): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(raw) as unknown)
  } catch {
    return {}
  }
}

/** 整份 normalized 里的两数组原样回，坏 JSON / 缺键都回空数组（旧 P5 结果不崩） */
function payloadArrays(raw: string): { directors: unknown[]; cast: unknown[] } {
  const obj = parseObject(raw)
  return {
    directors: Array.isArray(obj.directors) ? obj.directors : [],
    cast: Array.isArray(obj.cast) ? obj.cast : [],
  }
}

/** 失败占位行（S-21）带 `failed` 与失败码；非失败行三项一律 false / null */
function payloadFailure(raw: string): { failed: boolean; error: string | null; message: string | null } {
  const obj = parseObject(raw)
  return {
    failed: obj.failed === true,
    error: typeof obj.error === 'string' ? obj.error : null,
    message: typeof obj.message === 'string' ? obj.message : null,
  }
}

function toResultVM(row: ResultRow): Record<string, unknown> {
  const payload = parsePayload(row.payload_json)
  const arrays = payloadArrays(row.payload_json)
  const failure = payloadFailure(row.payload_json)
  return {
    id: row.id,
    jobId: row.job_id,
    sourceUrl: row.source_url,
    title: payload.title,
    year: payload.year,
    confidence: row.confidence,
    matchStatus: row.match_status,
    matchedIpId: row.matched_ip_id,
    createdAt: row.created_at,
    willOverwrite: [...OVERWRITE_FIELDS],
    directors: arrays.directors,
    cast: arrays.cast,
    failed: failure.failed,
    error: failure.error,
    message: failure.message,
  }
}

function parseStatuses(query: URLSearchParams): string[] {
  const raw = (query.get('status') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return raw.length > 0 ? raw : DEFAULT_STATUSES
}

/** `confirmed` 只从 pending / matched 进；同一行重复确认幂等（S-35） */
export function resultRoutes(): Route[] {
  return [
    {
      method: 'GET',
      path: '/results',
      handler: (ctx) => {
        const statuses = parseStatuses(ctx.query)
        const jobId = ctx.query.get('jobId') ?? ''
        const page = Math.max(1, Number(ctx.query.get('page') ?? '1') || 1)
        const where: string[] = [`match_status IN (${statuses.map(() => '?').join(',')})`]
        const params: string[] = [...statuses]
        if (jobId !== '') {
          where.push('job_id = ?')
          params.push(jobId)
        }
        const sqlWhere = where.join(' AND ')
        const total = (ctx.db.prepare(`SELECT count(*) AS n FROM crawl_result WHERE ${sqlWhere}`).get(...params) as { n: number })
          .n
        const rows = ctx.db
          .prepare(`SELECT * FROM crawl_result WHERE ${sqlWhere} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
          .all(...params, PAGE_SIZE, (page - 1) * PAGE_SIZE) as unknown as ResultRow[]
        return { status: 200, body: { items: rows.map(toResultVM), total } }
      },
    },
    {
      method: 'POST',
      path: '/results/:id/confirm',
      handler: (ctx) => {
        const row = getResultRow(ctx.db, ctx.params.id)
        if (!row) return errorReply(404, 'E_RESULT_NOT_FOUND', `结果不存在：${ctx.params.id}`)
        // `confirmed` 是终态：重复确认幂等返回 200，不产生第二条（S-35）
        if (row.match_status === 'confirmed') {
          return { status: 200, body: { id: row.id, matchStatus: 'confirmed', matchedIpId: row.matched_ip_id } }
        }
        if (row.match_status === 'rejected') return errorReply(422, 'bad_state', '结果已忽略，不能确认')
        const body = asRecord(ctx.body)
        const ipId = typeof body.ipId === 'string' && body.ipId !== '' ? body.ipId : row.matched_ip_id
        if (ipId === null || ipId === '') {
          return errorReply(422, 'bad_request', '确认前需要匹配目标 IP')
        }
        ctx.db
          .prepare("UPDATE crawl_result SET match_status = 'confirmed', matched_ip_id = ? WHERE id = ?")
          .run(ipId, row.id)
        return { status: 200, body: { id: row.id, matchStatus: 'confirmed', matchedIpId: ipId } }
      },
    },
    {
      method: 'POST',
      path: '/results/:id/reject',
      handler: (ctx) => {
        const row = getResultRow(ctx.db, ctx.params.id)
        if (!row) return errorReply(404, 'E_RESULT_NOT_FOUND', `结果不存在：${ctx.params.id}`)
        if (row.match_status === 'confirmed') return errorReply(422, 'bad_state', '结果已确认（终态），不能忽略')
        if (row.match_status === 'rejected') {
          return { status: 200, body: { id: row.id, matchStatus: 'rejected' } }
        }
        ctx.db.prepare("UPDATE crawl_result SET match_status = 'rejected', matched_ip_id = NULL WHERE id = ?").run(row.id)
        return { status: 200, body: { id: row.id, matchStatus: 'rejected' } }
      },
    },
    {
      method: 'POST',
      path: '/results/confirm',
      handler: (ctx) => {
        const body = asRecord(ctx.body)
        const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((v): v is string => typeof v === 'string' && v !== ''))] : []
        if (ids.length === 0) return errorReply(400, 'bad_request', 'ids 不能为空')
        const placeholders = ids.map(() => '?').join(',')
        const rows = ctx.db
          .prepare(`SELECT * FROM crawl_result WHERE id IN (${placeholders})`)
          .all(...ids) as unknown as ResultRow[]
        if (rows.length !== ids.length) {
          const found = new Set(rows.map((r) => r.id))
          return errorReply(404, 'E_RESULT_NOT_FOUND', '有结果不存在', JSON.stringify(ids.filter((id) => !found.has(id))))
        }
        // 接口层先整批校验，任一条空置信度或未达门槛就整批 422，零写入（S-36）
        const low = rows.filter((row) => !meetsThreshold(row.confidence)).map((row) => row.id)
        if (low.length > 0) {
          return {
            status: 422,
            body: {
              error: 'low_confidence',
              reason: 'low_confidence',
              message: `置信度低于 ${CONFIDENCE_THRESHOLD_PCT}%，整批未写入`,
              ids: low,
            },
          }
        }
        if (rows.some((row) => row.match_status === 'rejected')) {
          return errorReply(422, 'bad_state', '批次里有已忽略的结果')
        }
        const pending = rows.filter((row) => row.match_status !== 'confirmed')
        if (pending.length === 0) return { status: 200, body: { confirmed: 0 } }
        const update = ctx.db.prepare("UPDATE crawl_result SET match_status = 'confirmed' WHERE id = ?")
        ctx.db.exec('BEGIN')
        try {
          for (const row of pending) update.run(row.id)
          ctx.db.exec('COMMIT')
        } catch (err) {
          ctx.db.exec('ROLLBACK')
          throw err
        }
        return { status: 200, body: { confirmed: pending.length } }
      },
    },
    {
      method: 'POST',
      path: '/results/:id/revert',
      handler: (ctx) => {
        const row = getResultRow(ctx.db, ctx.params.id)
        if (!row) return errorReply(404, 'E_RESULT_NOT_FOUND', `结果不存在：${ctx.params.id}`)
        const body = asRecord(ctx.body)
        const to = typeof body.to === 'string' ? body.to : 'pending'
        if (to !== 'pending') return errorReply(422, 'bad_request', '只支持回退到 pending')
        ctx.db.prepare("UPDATE crawl_result SET match_status = 'pending' WHERE id = ?").run(row.id)
        ctx.logger.warn('result reverted', { id: row.id, reason: typeof body.reason === 'string' ? body.reason : '' })
        return { status: 200, body: { id: row.id, matchStatus: 'pending' } }
      },
    },
    {
      method: 'POST',
      path: '/results/:id/ack-merged',
      handler: (ctx) => {
        const row = getResultRow(ctx.db, ctx.params.id)
        if (!row) return errorReply(404, 'E_RESULT_NOT_FOUND', `结果不存在：${ctx.params.id}`)
        // `confirmed` 是终态：合并成功只记日志，不改状态（S-41）
        ctx.logger.info('result merged', { id: row.id, matchStatus: row.match_status })
        return { status: 200, body: { id: row.id, matchStatus: row.match_status } }
      },
    },
    {
      method: 'DELETE',
      path: '/results/:id',
      handler: (ctx) => {
        const outcome = deleteResults(ctx.db, [ctx.params.id])
        if (outcome.deleted === 0) {
          const skipped = outcome.skipped[0]
          if (skipped?.reason === 'confirmed') {
            return errorReply(409, 'E_RESULT_CONFIRMED', '已确认的结果不能删除（合并凭证）')
          }
          return errorReply(404, 'E_RESULT_NOT_FOUND', `结果不存在：${ctx.params.id}`)
        }
        return { status: 200, body: { ok: true, deleted: outcome.deleted } }
      },
    },
    {
      method: 'DELETE',
      path: '/results',
      handler: (ctx) => {
        const body = asRecord(ctx.body)
        const ids = Array.isArray(body.ids)
          ? [...new Set(body.ids.filter((id): id is string => typeof id === 'string' && id !== ''))]
          : []
        if (ids.length === 0) return errorReply(400, 'bad_request', 'ids 不能为空')
        return { status: 200, body: { ok: true, ...deleteResults(ctx.db, ids) } }
      },
    },
  ]
}

export interface DeleteResultsOutcome {
  deleted: number
  skipped: { id: string; reason: 'not_found' | 'confirmed' }[]
}

/** 删结果：已确认的是合并凭证，不删；其余（pending / matched / rejected）物理删除 */
export function deleteResults(db: DatabaseSync, ids: string[]): DeleteResultsOutcome {
  const outcome: DeleteResultsOutcome = { deleted: 0, skipped: [] }
  const remove = db.prepare("DELETE FROM crawl_result WHERE id = ? AND match_status <> 'confirmed'")
  db.exec('BEGIN')
  try {
    for (const id of ids) {
      const row = getResultRow(db, id)
      if (!row) {
        outcome.skipped.push({ id, reason: 'not_found' })
        continue
      }
      if (row.match_status === 'confirmed') {
        outcome.skipped.push({ id, reason: 'confirmed' })
        continue
      }
      outcome.deleted += Number(remove.run(id).changes)
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return outcome
}
