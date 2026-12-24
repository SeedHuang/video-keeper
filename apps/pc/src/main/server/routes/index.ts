import type { FastifyInstance } from 'fastify'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { systemClock, type Clock } from '../../clock.ts'
import { createConfigService, type ConfigService } from '../../config/settings.ts'
import type { Logger } from '../../logging/logger.ts'
import { registerAuth } from './auth.ts'
import { registerConfig } from './config.ts'
import { registerCrawler, type CrawlerSecrets, type CrawlerSidecar } from './crawler.ts'
import { registerDevices } from './devices.ts'
import { registerLibrary } from './library.ts'
import { registerMedia } from './media.ts'
import { registerOnboarding } from './onboarding.ts'
import { registerPairing } from './pairing.ts'
import { registerPcLogin } from './pc-login.ts'
import { registerSync } from './sync.ts'

export interface RouteDeps {
  root: string
  db: DatabaseSync
  clock?: Clock
  logger?: Pick<Logger, 'warn'>
  config?: ConfigService
  /** 资源索引库；缺省时退回 `db`（单测里常把两者合成一个库） */
  libraryDb?: DatabaseSync
  /** 同步库；缺省时退回 `db` */
  syncDb?: DatabaseSync
  deviceId?: string
  repoRoot?: string
  /** crawler sidecar：给了才注册 `/api/crawler/*` 这组转发 */
  crawlerSidecar?: CrawlerSidecar
  crawlerSecrets?: CrawlerSecrets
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
  registerLibrary(app, {
    db: deps.db,
    libraryDb: deps.libraryDb ?? deps.db,
    clock,
    config,
    deviceId: deps.deviceId ?? 'local-pc',
    cacheDir: join(deps.root, 'cache', 'thumbs'),
    repoRoot: deps.repoRoot,
  })
  registerSync(app, {
    db: deps.db,
    libraryDb: deps.libraryDb ?? deps.db,
    syncDb: deps.syncDb ?? deps.db,
    clock,
    config,
    dataRoot: deps.root,
    deviceId: deps.deviceId ?? 'local-pc',
  })
  if (deps.crawlerSidecar) {
    registerCrawler(app, {
      db: deps.db,
      libraryDb: deps.libraryDb ?? deps.db,
      clock,
      config,
      deviceId: deps.deviceId ?? 'local-pc',
      sidecar: deps.crawlerSidecar,
      secrets: deps.crawlerSecrets,
    })
  }
}
