import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { guardLocked } from '../../auth/lockout.ts'
import { consumeGrant } from '../../auth/qr.ts'
import { issueSession } from '../../auth/session.ts'

export function registerPcLogin(app: FastifyInstance, deps: { db: DatabaseSync; clock: Clock }) {
  const { db, clock } = deps

  app.post('/api/pc-login/authorize', async (req, reply) => {
    const body = (req.body ?? {}) as { grantId?: string; checkCode?: string }
    const locked = guardLocked(db, 'account:admin', clock)
    if (locked) {
      reply.code(423)
      return locked
    }
    if (!body.grantId || !body.checkCode) {
      reply.code(400)
      return { error: 'E_QR_EXPIRED' }
    }
    const c = consumeGrant(db, body.grantId, body.checkCode, clock)
    if ('error' in c) {
      reply.code(401)
      return c
    }
    const s = issueSession(db, 'acc-1', clock)
    db.prepare('UPDATE grants SET code = ?, expires_at = ? WHERE grant_id = ?')
      .run(s.token, clock.now() + 2 * 60_000, body.grantId)
    return { ok: true }
  })

  app.get('/api/pc-login/poll', async (req, reply) => {
    const grantId = (req.query as { grantId?: string }).grantId ?? ''
    const row = db.prepare('SELECT code, expires_at, used_at FROM grants WHERE grant_id = ?')
      .get(grantId) as { code: string | null; expires_at: number; used_at: number | null } | undefined
    if (!row || !row.used_at || !row.code || row.expires_at <= clock.now()) {
      reply.code(204)
      return null
    }
    db.prepare('UPDATE grants SET code = NULL WHERE grant_id = ?').run(grantId)
    return { token: row.code, expiresAt: row.expires_at }
  })
}
