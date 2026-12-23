import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { bindDevice, listDevices, unbindDevice } from '../../auth/bind.ts'
import { verifyPairCode } from '../../auth/paircode.ts'

export function registerDevices(app: FastifyInstance, deps: { db: DatabaseSync; clock: Clock }) {
  const { db, clock } = deps

  app.get('/api/devices', async () => ({ devices: listDevices(db, 'acc-1') }))

  app.post('/api/devices/bind', async (req, reply) => {
    const body = (req.body ?? {}) as { pairCode?: string; deviceId?: string; deviceName?: string; publicKey?: string }
    if (!body.pairCode || !body.deviceId) {
      reply.code(400)
      return { error: 'E_BAD_CREDENTIAL' }
    }
    const v = verifyPairCode(db, body.pairCode, clock)
    if ('error' in v) {
      reply.code(401)
      return v
    }
    const r = bindDevice(
      db,
      { accountId: 'acc-1', deviceId: body.deviceId, deviceName: body.deviceName ?? '手机', publicKey: body.publicKey ?? '' },
      clock,
    )
    if ('error' in r) reply.code(409)
    return r
  })

  app.post('/api/devices/unbind', async (req, reply) => {
    const body = (req.body ?? {}) as { deviceId?: string }
    const r = unbindDevice(db, 'acc-1', body.deviceId ?? '')
    if ('error' in r) reply.code(404)
    return r
  })
}
