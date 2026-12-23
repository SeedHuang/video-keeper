import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import { systemClock, type Clock } from '../../clock.ts'
import { createConfigService, type ConfigService } from '../../config/settings.ts'
import type { Logger } from '../../logging/logger.ts'
import { registerAuth } from './auth.ts'
import { registerConfig } from './config.ts'
import { registerDevices } from './devices.ts'
import { registerMedia } from './media.ts'
import { registerOnboarding } from './onboarding.ts'
import { registerPairing } from './pairing.ts'
import { registerPcLogin } from './pc-login.ts'

export interface RouteDeps {
  root: string
  db: DatabaseSync
  clock?: Clock
  logger?: Pick<Logger, 'warn'>
  config?: ConfigService
}

export function registerRoutes(app: FastifyInstance, deps: RouteDeps) {
  const clock = deps.clock ?? systemClock
  const config = deps.config ?? createConfigService({ root: deps.root, logger: deps.logger })
  registerAuth(app, { db: deps.db, clock })
  registerPairing(app, { db: deps.db, clock })
  registerDevices(app, { db: deps.db, clock })
  registerPcLogin(app, { db: deps.db, clock })
  registerOnboarding(app, { db: deps.db, clock, root: deps.root })
  registerConfig(app, { db: deps.db, clock, service: config })
  registerMedia(app, { db: deps.db, clock, config })
}
