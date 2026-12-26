import { app, BrowserWindow, Notification, dialog, ipcMain, shell } from 'electron'
import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { hasActiveSession } from './auth/session.ts'
import { systemClock } from './clock.ts'
import { DeepSeekConfig } from './config/deepseek.ts'
import { ConfigError, createConfigService } from './config/settings.ts'
import { CrawlerSecrets } from './crawler/secrets.ts'
import { importRecipeFile } from './crawler/recipe-file.ts'
import { CrawlerSupervisor } from './crawler/supervisor.ts'
import { AUDIO_EXTS, ImportService, SUBTITLE_EXTS, VIDEO_EXTS } from './library/import.ts'
import { bindAll } from './library/bind.ts'
import { reconcile } from './library/reconcile.ts'
import { createRootedBatchHandler, switchLibraryRoot } from './library/root-switch.ts'
import { scanAll } from './library/scan.ts'
import { buildShards } from './library/shards.ts'
import { startWatcher, type Watcher } from './library/watch.ts'
import { resolveFfmpeg, resolveFfprobe } from './media/ffprobe.ts'
import { probePending } from './media/probe.ts'
import { RepackageService, type RepackageProgressListener } from './media/repackage.ts'
import { getOrigin } from './sync/meta.ts'
import { pruneDeletions, recordDeletion, recordRejection } from './sync/service.ts'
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
/** token 只进 `secrets.json`（`safeStorage`），不落 `config.json`、不进日志（S-06） */
const crawlerSecrets = new CrawlerSecrets({ dataRoot: root })
/** DeepSeek 配置落 `~/.Keeper/deepseek.json`，Key 只经 `safeStorage` 加密（不随数据根走） */
const deepseek = new DeepSeekConfig()
/** 最近一次 root 切换失败原因，经 `GET /api/config` 可选回传；切换开始前清空 */
let rootSwitchError: string | null = null

function registerIpc(): void {
  ipcMain.handle('file:pickRecipeFile', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'] })
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })
  // 配方导入：选文件 + 读内容一次完成，渲染层拿不到任意路径读文件的能力
  ipcMain.handle('recipe:import', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'] })
    if (r.canceled || r.filePaths.length === 0) return null
    try {
      return importRecipeFile({ path: r.filePaths[0] })
    } catch {
      return { ok: false, code: 'E_RECIPE_READ', reason: '文件读不出来，可能被占用或没有权限' }
    }
  })
  // 引导第 1 步：用系统目录选择器，不再手输路径
  ipcMain.handle('file:pickFolder', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })
  ipcMain.handle('window:hide', () => {
    BrowserWindow.getAllWindows()[0]?.hide()
  })
  ipcMain.handle('window:show', () => {
    BrowserWindow.getAllWindows()[0]?.show()
  })
  ipcMain.handle('shell:openPath', async (_event, p: string) => {
    if (typeof p !== 'string' || p.trim() === '') return false
    const input = p.trim()
    let target = input
    try {
      // 传文件时打开所在目录；传目录时直接打开目录，避免把媒体文件交给默认程序播放
      if (statSync(input).isFile()) target = dirname(input)
    } catch {
      logger.warn('shell.openPath 路径不存在', { input })
      return false
    }
    logger.info('shell.openPath', { input, target })
    const r = await shell.openPath(target)
    if (r !== '') {
      logger.warn('shell.openPath 失败', { target, error: r })
      return false
    }
    return true
  })
  ipcMain.handle('notify:send', (_event, payload: { title: string; body: string }) => {
    if (!Notification.isSupported()) return false
    new Notification({ title: payload.title, body: payload.body }).show()
    return true
  })
  ipcMain.handle('crawler:saveToken', (_event, token: string) => {
    if (typeof token !== 'string' || token.trim() === '') return false
    return crawlerSecrets.save(token).ok
  })
  // renderer 只能拿到「已配置 / 未配置」，明文永远留在主进程
  ipcMain.handle('crawler:secretsStatus', () => crawlerSecrets.status())
}

app.whenReady().then(async () => {
  let db: DatabaseSync | null = null
  let libraryDb: DatabaseSync | null = null
  try {
    ensureDatabases(root)
    db = new DatabaseSync(join(root, 'user.db'))
    libraryDb = new DatabaseSync(join(root, 'library.db'))
    const syncDb = new DatabaseSync(join(root, 'sync.db'))
    const config = createConfigService({ root, logger })
    const supervisor = new CrawlerSupervisor({ dataRoot: root, onLog: (line) => logger.info('crawler', { line }) })
    const ffprobeBin = resolveFfprobe({ repoRoot: process.cwd() })
    const repackageService = new RepackageService({
      libraryDb,
      ffmpegPath: resolveFfmpeg({ repoRoot: process.cwd() }),
      logger,
    })
    // 探测 → 重封装（仅无可播放音轨的视频）→ 重探新文件：启动、切根、导入共用同一串行队列
    let probeRepackChain: Promise<void> = Promise.resolve()
    const probeAndRepackage = (mediaRoot: string, onProgress?: RepackageProgressListener): Promise<void> => {
      const next = probeRepackChain.then(async () => {
        await probePending(libraryDb as DatabaseSync, { root: mediaRoot, bin: ffprobeBin, logger })
        const result = await repackageService.runPending(mediaRoot, onProgress)
        if (result.probeNeeded) {
          await probePending(libraryDb as DatabaseSync, { root: mediaRoot, bin: ffprobeBin, logger })
        }
        if (result.renamed > 0) {
          bindAll(libraryDb as DatabaseSync, Date.now())
          buildShards(libraryDb as DatabaseSync, mediaRoot, { deviceId: 'local-pc', now: Date.now() })
        }
      })
      probeRepackChain = next.catch(() => undefined)
      return next
    }
    // 导入服务先建：路由要暴露 /api/library/imports 供页面轮询进度
    const importService = new ImportService({
      libraryDb,
      resourceRoot: () => {
        try {
          return config.getResourceRoot()
        } catch {
          return null
        }
      },
      deviceId: 'local-pc',
      probe: () =>
        probePending(libraryDb as DatabaseSync, {
          root: config.getResourceRoot(),
          bin: ffprobeBin,
          logger,
        }),
      repackage: (onProgress) => probeAndRepackage(config.getResourceRoot(), onProgress),
    })
    await startServer({
      port: 7311,
      retries: 3,
      host: '0.0.0.0',
      logger,
      register: (appInstance) =>
        registerRoutes(appInstance, {
          root,
          db: db as DatabaseSync,
          libraryDb: libraryDb as DatabaseSync,
          syncDb,
          logger,
          config,
          crawlerSidecar: supervisor,
          crawlerSecrets,
          deepseek,
          importService,
          getRootSwitchError: () => rootSwitchError,
        }),
    })

    // sidecar 在 7311 起服之后、页面加载之前拉起；起不来只降级，不挡应用启动
    try {
      await supervisor.start()
    } catch (err) {
      logger.warn('抓取服务未启动', { err: String(err) })
    }

    // 导入：系统选择器 / 拖入 → 任务队列（流式复制、进度、取消）→ 索引 → 探测
    importService.onChange((task) => {
      logger.info('导入进度', { id: task.id, phase: task.phase, files: task.files.length })
    })
    ipcMain.handle('file:pickFiles', async () => {
      const r = await dialog.showOpenDialog({
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: '媒体与字幕', extensions: [...VIDEO_EXTS, ...AUDIO_EXTS, ...SUBTITLE_EXTS] }],
      })
      return r.canceled ? [] : r.filePaths
    })
    ipcMain.handle('library:importFiles', (_event, paths: unknown) => {
      if (!Array.isArray(paths)) return null
      const list = paths.filter((p): p is string => typeof p === 'string' && p !== '')
      return list.length === 0 ? null : importService.enqueue(list)
    })
    ipcMain.handle('library:importTasks', () => importService.list())
    ipcMain.handle('library:cancelImport', (_event, id: unknown) =>
      typeof id === 'string' ? importService.cancel(id) : false,
    )

    // 批处理与对账每次现读根，不闭包捕获旧 mediaRoot（切换后立即作用于新根）
    let watcher: Watcher | null = null
    const currentRoot = (): string | null => {
      try {
        return config.getResourceRoot()
      } catch {
        return null
      }
    }
    const runBatch = createRootedBatchHandler(currentRoot, (mediaRoot) => {
      scanAll(libraryDb as DatabaseSync, mediaRoot, { logger })
      bindAll(libraryDb as DatabaseSync, Date.now())
      buildShards(libraryDb as DatabaseSync, mediaRoot, { deviceId: 'local-pc', now: Date.now() })
    })
    const runReconcile = createRootedBatchHandler(currentRoot, (mediaRoot) => {
      reconcile(libraryDb as DatabaseSync, mediaRoot, {
        logger,
        onMissing: (ev) => {
          const nowMs = Date.now()
          const origin = getOrigin(syncDb, ev.rel)
          recordDeletion(syncDb, {
            path: ev.rel,
            sizeBytes: ev.sizeBytes,
            deviceId: 'local-pc',
            originDeviceId: origin,
            deletedAt: nowMs,
          })
          if (origin) {
            recordRejection(syncDb, { path: ev.rel, sizeBytes: ev.sizeBytes, originDeviceId: origin, now: nowMs })
          }
        },
      })
    })

    // 启动即对账一次：扫描 → 绑定 → 分片 → 异步探测/重封装
    try {
      const mediaRoot = config.getResourceRoot()
      // 先恢复上次中途退出的重封装状态（packing → pending），再扫描，避免替换后的文件被误判为外部改动
      repackageService.recoverInterrupted()
      scanAll(libraryDb, mediaRoot, { logger })
      bindAll(libraryDb, Date.now())
      buildShards(libraryDb, mediaRoot, { deviceId: 'local-pc', now: Date.now() })
      watcher = startWatcher(mediaRoot, { logger, onBatch: runBatch })
      void probeAndRepackage(mediaRoot).catch((err) => logger.warn('探测/重封装失败', { err: String(err) }))

      // 每小时对账；标缺失即写删除事件，供手机进待确认
      const reconcileTick = () => {
        try {
          pruneDeletions(syncDb, Date.now())
          runReconcile()
        } catch (err) {
          logger.warn('对账失败', { err: String(err) })
        }
      }
      const hourly = setInterval(reconcileTick, 3600_000)
      hourly.unref?.()
    } catch (err) {
      if (!(err instanceof ConfigError)) logger.error('启动扫描失败', { err })
    }

    // root 切换：同步完成「停旧 watcher → 新根扫描 / 绑定 / 分片 / 探测 → 重启 watcher」（P-5 / P-6）
    config.onConfigChanged((event) => {
      if (event.kind !== 'root') return
      rootSwitchError = null
      let nextRoot: string
      try {
        nextRoot = config.getResourceRoot()
      } catch (err) {
        rootSwitchError = err instanceof Error ? err.message : '请先选择资源目录'
        logger.warn('目录切换失败', { err: String(err) })
        return
      }
      const result = switchLibraryRoot(
        {
          stopWatcher: () => watcher?.stop(),
          scanAll: (root) => scanAll(libraryDb as DatabaseSync, root, { logger }),
          bindAll: () => bindAll(libraryDb as DatabaseSync, Date.now()),
          buildShards: () =>
            buildShards(libraryDb as DatabaseSync, config.getResourceRoot(), {
              deviceId: 'local-pc',
              now: Date.now(),
            }),
          probePending: (root) => {
            void probeAndRepackage(root).catch((err) => logger.warn('探测/重封装失败', { err: String(err) }))
          },
          startWatcher: (root) => {
            watcher = startWatcher(root, { logger, onBatch: runBatch })
          },
        },
        nextRoot,
        (stage, err) => logger.warn('目录切换阶段失败', { stage, err: String(err) }),
      )
      if (!result.ok) {
        rootSwitchError = result.message ?? '资源目录切换失败'
        logger.warn('目录切换失败', { message: rootSwitchError })
      }
    })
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
  await loadApp(win, `/${page}`)
  createTray(win, state)
  logger.info('启动完成', { root, route: `/${page}` })
})

/**
 * 双形态加载：生产 file:// + hash；开发用 dev server。
 * 旧多页路径已废弃；路径按 apps/pc/web 与 apps/pc/dist 同级推导。
 */
async function loadApp(win: BrowserWindow, route: string): Promise<void> {
  const devBase = process.env.KEEPER_WEB_DEV
  if (devBase) {
    await win.loadURL(`${devBase}/#${route}`)
    return
  }
  const indexPath = join(import.meta.dirname, '../../web/dist/index.html')
  try {
    await win.loadFile(indexPath, { hash: route })
  } catch (err) {
    // 某些 Electron 版本不吃 loadFile 的 hash 选项：退化为 loadURL（不要手拼 file:///）
    logger.warn('loadFile(hash) 不可用，退化为 loadURL', { err: String(err) })
    await win.loadURL(`${pathToFileURL(indexPath).href}#${route}`)
  }
}

app.on('window-all-closed', () => {
  if (state.isQuitting || !state.hasTray) app.quit()
})
