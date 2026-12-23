import { app, BrowserWindow, Notification, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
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
  ipcMain.handle('notify:send', (_event, payload: { title: string; body: string }) => {
    if (!Notification.isSupported()) return false
    new Notification({ title: payload.title, body: payload.body }).show()
    return true
  })
}

app.whenReady().then(async () => {
  let db: DatabaseSync | null = null
  try {
    ensureDatabases(root)
    db = new DatabaseSync(join(root, 'user.db'))
    await startServer({
      port: 7311,
      retries: 3,
      logger,
      register: (appInstance) => registerRoutes(appInstance, { root, db: db as DatabaseSync, logger }),
    })
  } catch (err) {
    logger.error('启动失败', { err })
    process.exitCode = 1
    app.quit()
    return
  }

  registerIpc()

  const page = db && getProgress(db).completed ? 'login' : 'onboarding'
  const win = createMainWindow(state)
  await win.loadFile(join(import.meta.dirname, `../../src/renderer/pages/${page}/index.html`))
  createTray(win, state)
  logger.info('启动完成', { root, page })
})

app.on('window-all-closed', () => {
  if (state.isQuitting || !state.hasTray) app.quit()
})
