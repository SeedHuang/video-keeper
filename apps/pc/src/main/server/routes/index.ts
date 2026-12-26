import type { FastifyInstance } from 'fastify'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { systemClock, type Clock } from '../../clock.ts'
import { DeepSeekConfig } from '../../config/deepseek.ts'
import { TmdbConfig } from '../../config/tmdb.ts'
import { createConfigService, type ConfigService } from '../../config/settings.ts'
import type { Logger } from '../../logging/logger.ts'
import type { ImportService } from '../../library/import.ts'
import { CoverService } from '../../library/covers/service.ts'
import { createWebLookup } from '../../library/deepseek-sync/web-lookup.ts'
import { DeepSeekSyncService } from '../../library/deepseek-sync/service.ts'
import { resolveFfmpeg } from '../../media/ffprobe.ts'
import { registerAccount } from './account.ts'
import { registerAuth } from './auth.ts'
import { registerConfigRoutes } from './config.ts'
import { registerCrawler, type CrawlerSecrets, type CrawlerSidecar } from './crawler.ts'
import { registerDeepSeekSync } from './deepseek-sync.ts'
import { registerDevices } from './devices.ts'
import { registerImports } from './imports.ts'
import { registerLibrary } from './library.ts'
import { registerMedia } from './media.ts'
import { registerOnboarding } from './onboarding.ts'
import { registerPairing } from './pairing.ts'
import { registerPcLogin } from './pc-login.ts'
import { registerSettings } from './settings.ts'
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
  /** 导入任务队列：给了才注册 `/api/library/imports` */
  importService?: ImportService
  /** DeepSeek 配置：缺省按 `~/.Keeper/deepseek.json` 新建，测试注入临时目录与假 cipher */
  deepseek?: DeepSeekConfig
  /** TMDB 配置：缺省按 `~/.Keeper/tmdb.json` 新建，测试注入临时目录与假 cipher */
  tmdb?: TmdbConfig
  /** 最近一次 root 切换失败原因：经 `GET /api/config` 可选回传 */
  getRootSwitchError?: () => string | null
  /** DeepSeek 同步服务：缺省按 libraryDb + deepseek 新建（构造时会做崩溃恢复） */
  deepseekSync?: DeepSeekSyncService
}

/** 允许局域网内手机访问的接口前缀；其余接口只给本机 PC 端（回环）使用 */
const LAN_ALLOWED_PATHS = [
  /^\/api\/health$/,
  /^\/api\/auth\//,
  /^\/api\/pairing\//,
  /^\/api\/pc-login\//,
  /^\/api\/devices\//,
  /^\/sync\//,
]

function isLoopbackIp(ip: string): boolean {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
}

export function registerRoutes(app: FastifyInstance, deps: RouteDeps) {
  app.addHook('onRequest', async (req, reply) => {
    if (isLoopbackIp(req.ip)) return
    const pathname = req.url.split('?')[0] ?? ''
    if (LAN_ALLOWED_PATHS.some((pattern) => pattern.test(pathname))) return
    reply.code(403)
    return reply.send({ error: 'E_PATH_NOT_ALLOWED', message: '仅本机可访问该接口' })
  })
  const clock = deps.clock ?? systemClock
  const config = deps.config ?? createConfigService({ root: deps.root, logger: deps.logger })
  const deepseek = deps.deepseek ?? new DeepSeekConfig()
  const tmdb = deps.tmdb ?? new TmdbConfig()
  const libraryDb = deps.libraryDb ?? deps.db
  registerAuth(app, { db: deps.db, clock })
  registerAccount(app, { db: deps.db, clock })
  registerPairing(app, { db: deps.db, clock })
  registerDevices(app, { db: deps.db, clock })
  registerPcLogin(app, { db: deps.db, clock })
  registerOnboarding(app, { db: deps.db, clock, root: deps.root, service: config })
  registerConfigRoutes(app, {
    db: deps.db,
    clock,
    service: config,
    getRootSwitchError: deps.getRootSwitchError,
  })
  registerSettings(app, { db: deps.db, clock, deepseek, tmdb })
  registerMedia(app, {
    db: deps.db,
    libraryDb,
    clock,
    config,
    audioCacheDir: join(deps.root, 'cache', 'audio-tracks'),
    ffmpegPath: deps.deepseekSync ? null : resolveFfmpeg({ repoRoot: deps.repoRoot }),
    logger: deps.logger,
  })
  const coversDir = join(deps.root, 'cache', 'covers')
  const covers = new CoverService({
    db: libraryDb,
    coversDir,
    getResourceRoot: () => {
      try {
        return config.getResourceRoot()
      } catch {
        return null
      }
    },
    isKugouEnabled: () => config.getSettings().kugouCoverFallback,
    getTmdbToken: () => tmdb.getToken(),
    // 仅在默认 DeepSeek 同步服务启用时尝试内嵌封面提取，避免测试注入服务也触发外部进程查找
    ffmpegPath: deps.deepseekSync ? null : resolveFfmpeg({ repoRoot: deps.repoRoot }),
    logger: deps.logger,
  })
  registerLibrary(app, {
    db: deps.db,
    libraryDb,
    clock,
    config,
    deviceId: deps.deviceId ?? 'local-pc',
    cacheDir: join(deps.root, 'cache', 'thumbs'),
    coversDir,
    repoRoot: deps.repoRoot,
    refreshCover: (ipId) => covers.resolveForIp(ipId),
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
  const deepseekSync =
    deps.deepseekSync ??
    new DeepSeekSyncService({
      db: libraryDb,
      deepseek,
      getResourceRoot: () => config.getResourceRoot(),
      deviceId: deps.deviceId ?? 'local-pc',
      now: () => clock.now(),
      covers,
      webLookup: createWebLookup({ getTmdbToken: () => tmdb.getToken() }),
      webSearch: async ({ query, count, signal }) => {
        const out = await deepseek.searchWeb({ query, count, signal })
        if (!out.ok) return []
        return out.results.map((r) => ({
          title: r.title,
          url: r.url,
          snippet: r.snippet,
          summary: r.summary,
          date: r.date,
        }))
      },
    })
  registerDeepSeekSync(app, { db: deps.db, clock, service: deepseekSync })
  if (deps.importService) {
    registerImports(app, { db: deps.db, clock, service: deps.importService })
  }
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
