import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { checkLogin } from '../../account/store.ts'
import { clearFailures, guardLocked, recordFailure } from '../../auth/lockout.ts'
import { issueSession, refreshSession } from '../../auth/session.ts'
import { requireSession } from './guard.ts'

export function registerAuth(app: FastifyInstance, deps: { db: DatabaseSync; clock: Clock }) {
  const { db, clock } = deps

  app.post('/api/auth/login', async (req, reply) => {
    const { username, password } = (req.body ?? {}) as { username?: string; password?: string }
    const scope = `account:${username ?? ''}`
    const locked = guardLocked(db, scope, clock)
    if (locked) {
      reply.code(423)
      return locked
    }
    const row = username && password ? checkLogin(db, username, password) : null
    if (!row) {
      const r = recordFailure(db, scope, clock)
      reply.code(401)
      return r.locked ? { error: 'E_LOCKED', remainSeconds: r.remainSeconds } : { error: 'E_BAD_CREDENTIAL' }
    }
    clearFailures(db, scope)
    return issueSession(db, row.account_id, clock)
  })

  app.get('/api/auth/session', async (req, reply) => {
    const r = requireSession(db, clock, req)
    if (!r.ok) {
      reply.code(401)
      return { authenticated: false }
    }
    return { authenticated: true, accountId: r.accountId }
  })

  app.post('/api/auth/refresh', async (req, reply) => {
    const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
    const r = refreshSession(db, token, clock)
    if ('error' in r) reply.code(401)
    return r
  })
}
