import type { DatabaseSync } from 'node:sqlite'
import type { DeepSeekConfig } from '../../src/main/config/deepseek.ts'
import type { DeepSeekSyncService } from '../../src/main/library/deepseek-sync/service.ts'
import type { ImportService } from '../../src/main/library/import.ts'
import { startServer } from '../../src/main/server/index.ts'
import type { CrawlerSecrets, CrawlerSidecar } from '../../src/main/server/routes/crawler.ts'
import { registerRoutes } from '../../src/main/server/routes/index.ts'

export async function startTestServer(deps: {
  root: string
  db: DatabaseSync
  libraryDb?: DatabaseSync
  syncDb?: DatabaseSync
  crawlerSidecar?: CrawlerSidecar
  crawlerSecrets?: CrawlerSecrets
  importService?: ImportService
  deepseek?: DeepSeekConfig
  getRootSwitchError?: () => string | null
  deepseekSync?: DeepSeekSyncService
}) {
  return startServer({
    port: 0,
    retries: 0,
    register: (app) =>
      registerRoutes(app, {
        root: deps.root,
        db: deps.db,
        libraryDb: deps.libraryDb,
        syncDb: deps.syncDb,
        crawlerSidecar: deps.crawlerSidecar,
        crawlerSecrets: deps.crawlerSecrets,
        importService: deps.importService,
        deepseek: deps.deepseek,
        getRootSwitchError: deps.getRootSwitchError,
        deepseekSync: deps.deepseekSync,
      }),
  })
}
