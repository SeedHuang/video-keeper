import { app, BrowserWindow, Notification, dialog, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { hasActiveSession } from './auth/session.ts'
import { systemClock } from './clock.ts'
import { ConfigError, createConfigService } from './config/settings.ts'
import { bindAll } from './library/bind.ts'
import { scanAll } from './library/scan.ts'
import { buildShards } from './library/shards.ts'
import { startWatcher } from './library/watch.ts'
import { resolveFfprobe } from './media/ffprobe.ts'
import { probePending } from './media/probe.ts'
import { resolveDataRoot } from './db/paths.ts'
import { ensureDatabases } from './db/migrate.ts'
import { createLogger } from './logging/logger.ts'
import { startServer } from './server/index.ts'
import { registerRoutes } from './server/routes/index.ts'
import { getProgress } from './onboarding/progress.ts'
import { createTray } from './tray.ts'
import { createMainWindow, type ShellState } from './window.ts'

const state: ShellState = { isQuitting: false, hasTray: false }
const root = resolveDataRoot()
const logger = createLogger({ root })

function registerIpc(): void {
  ipcMain.handle('file:pickRecipeFile', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'] })
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })
  ipcMain.handle('window:hide', () => {
    BrowserWindow.getAllWindows()[0]?.hide()
  })
  ipcMain.handle('window:show', () => {
    BrowserWindow.getAllWindows()[0]?.show()
  })
  ipcMain.handle('shell:openPath', async (_event, p: string) => {
    const r = await shell.openPath(p)
    return r === ''
  })
  ipcMain.handle('notify:send', (_event, payload: { title: string; body: string }) => {
    if (!Notification.isSupported()) return false
    new Notification({ title: payload.title, body: payload.body }).show()
    return true
  })
}

app.whenReady().then(async () => {
  let db: DatabaseSync | null = null
  let libraryDb: DatabaseSync | null = null
  try {
    ensureDatabases(root)
    db = new DatabaseSync(join(root, 'user.db'))
    libraryDb = new DatabaseSync(join(root, 'library.db'))
    const config = createConfigService({ root, logger })
    await startServer({
      port: 7311,
      retries: 3,
      logger,
      register: (appInstance) =>
        registerRoutes(appInstance, { root, db: db as DatabaseSync, libraryDb: libraryDb as DatabaseSync, logger, config }),
    })

    // 启动即对账一次：扫描 → 绑定 → 分片 → 异步探测
    try {
      const mediaRoot = config.getResourceRoot()
      scanAll(libraryDb, mediaRoot, { logger })
      bindAll(libraryDb, Date.now())
      buildShards(libraryDb, mediaRoot, { deviceId: 'local-pc', now: Date.now() })
      startWatcher(mediaRoot, {
        logger,
        onBatch: () => {
          scanAll(libraryDb as DatabaseSync, mediaRoot, { logger })
          bindAll(libraryDb as DatabaseSync, Date.now())
          buildShards(libraryDb as DatabaseSync, mediaRoot, { deviceId: 'local-pc', now: Date.now() })
        },
      })
      void probePending(libraryDb, { root: mediaRoot, bin: resolveFfprobe({ repoRoot: process.cwd() }), logger })
    } catch (err) {
      if (!(err instanceof ConfigError)) logger.error('启动扫描失败', { err })
    }
  } catch (err) {
    logger.error('启动失败', { err })
    process.exitCode = 1
    app.quit()
    return
  }

  registerIpc()

  const page = db && getProgress(db).completed
    ? hasActiveSession(db, systemClock) ? 'overview' : 'login'
    : 'onboarding'
  const win = createMainWindow(state)
  await win.loadFile(join(import.meta.dirname, `../../src/renderer/pages/${page}/index.html`))
  createTray(win, state)
  logger.info('启动完成', { root, page })
})

app.on('window-all-closed', () => {
  if (state.isQuitting || !state.hasTray) app.quit()
})
