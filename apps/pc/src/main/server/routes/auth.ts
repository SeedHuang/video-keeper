import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { checkLogin } from '../../account/store.ts'
import { clearFailures, guardLocked, recordFailure } from '../../auth/lockout.ts'
import { consumeGrant, createLoginGrant, markLoginGrantUsed, verifyLoginGrant } from '../../auth/qr.ts'
import { issueDeviceSession, issueSession, refreshSession } from '../../auth/session.ts'
import { requireSession } from './guard.ts'

export function registerAuth(app: FastifyInstance, deps: { db: DatabaseSync; clock: Clock }) {
  const { db, clock } = deps

  // 扫 PC「添加手机」二维码 → 换一次性首次登录许可（15 分钟、绑 deviceId）
  app.post('/api/auth/grant', async (req, reply) => {
    const body = (req.body ?? {}) as { grantId?: string; checkCode?: string; deviceId?: string }
    const locked = guardLocked(db, 'account:admin', clock)
    if (locked) {
      reply.code(423)
      return locked
    }
    if (!body.grantId || !body.checkCode || !body.deviceId) {
      reply.code(400)
      return { error: 'E_QR_EXPIRED' }
    }
    const consumed = consumeGrant(db, body.grantId, body.checkCode, clock)
    if ('error' in consumed) {
      reply.code(401)
      return consumed
    }
    const g = createLoginGrant(db, body.grantId, body.deviceId, clock)
    return { grant: g.grantId, expiresAt: g.expiresAt }
  })

  app.post('/api/auth/login', async (req, reply) => {
    const { username, password, grant, deviceId } = (req.body ?? {}) as {
      username?: string
      password?: string
      grant?: string
      deviceId?: string
    }
    const scope = `account:${username ?? ''}`
    const locked = guardLocked(db, scope, clock)
    if (locked) {
      reply.code(423)
      return locked
    }
    if (grant) {
      const g = verifyLoginGrant(db, grant, deviceId, clock)
      if ('error' in g) {
        reply.code(401)
        return g
      }
    }
    const row = username && password ? checkLogin(db, username, password) : null
    if (!row) {
      const r = recordFailure(db, scope, clock)
      reply.code(401)
      return r.locked ? { error: 'E_LOCKED', remainSeconds: r.remainSeconds } : { error: 'E_BAD_CREDENTIAL' }
    }
    clearFailures(db, scope)
    if (grant) {
      const g = verifyLoginGrant(db, grant, deviceId, clock)
      const boundDeviceId = 'error' in g ? deviceId : g.deviceId
      markLoginGrantUsed(db, grant, clock)
      return boundDeviceId
        ? issueDeviceSession(db, row.account_id, boundDeviceId, clock)
        : issueSession(db, row.account_id, clock)
    }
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
