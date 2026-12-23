import type { FastifyRequest } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { verifySession } from '../../auth/session.ts'

/** 凭据载体：头优先，其次查询参数（系统播放器带不了自定义头） */
export function readToken(req: FastifyRequest): string | null {
  const header = req.headers['x-keeper-token']
  if (typeof header === 'string' && header.length > 0) return header
  const q = (req.query ?? {}) as { token?: string }
  return typeof q.token === 'string' && q.token.length > 0 ? q.token : null
}

export function requireSession(
  db: DatabaseSync,
  clock: Clock,
  req: FastifyRequest,
): { ok: true; accountId: string } | { ok: false } {
  const token = readToken(req)
  if (!token) return { ok: false }
  const v = verifySession(db, token, clock)
  return 'error' in v ? { ok: false } : { ok: true, accountId: v.accountId }
}

export const UNAUTHORIZED = { error: 'E_NOT_LOGGED_IN' } as const
