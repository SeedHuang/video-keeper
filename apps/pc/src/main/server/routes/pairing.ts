import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { guardLocked } from '../../auth/lockout.ts'
import { createPairCode } from '../../auth/paircode.ts'
import { createGrant } from '../../auth/qr.ts'

export function registerPairing(app: FastifyInstance, deps: { db: DatabaseSync; clock: Clock }) {
  const { db, clock } = deps

  app.post('/api/pairing/qr', async () => {
    const g = createGrant(db, clock, 'qr')
    return { grantId: g.grantId, qrPayload: JSON.stringify(g.payload), checkCode: g.checkCode, expiresAt: g.payload.expiresAt }
  })

  app.post('/api/pairing/code', async (_req, reply) => {
    const locked = guardLocked(db, 'account:admin', clock)
    if (locked) {
      reply.code(423)
      return locked
    }
    const p = createPairCode(db, clock)
    return { pairCode: p.code, expiresAt: p.expiresAt }
  })
}
