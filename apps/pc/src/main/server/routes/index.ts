import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import { systemClock } from '../../clock.ts'
import { registerAuth } from './auth.ts'
import { registerDevices } from './devices.ts'
import { registerOnboarding } from './onboarding.ts'
import { registerPairing } from './pairing.ts'
import { registerPcLogin } from './pc-login.ts'

export function registerRoutes(app: FastifyInstance, deps: { root: string; db: DatabaseSync }) {
  const clock = systemClock
  registerAuth(app, { db: deps.db, clock })
  registerPairing(app, { db: deps.db, clock })
  registerDevices(app, { db: deps.db, clock })
  registerPcLogin(app, { db: deps.db, clock })
  registerOnboarding(app, { db: deps.db, clock, root: deps.root })
}
