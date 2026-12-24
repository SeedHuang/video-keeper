import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { bootstrapAccount, exitApp, launchApp, registerAppCleanup, repoRoot } from './helpers/app'

// R-14：ESM 缓存会让 helper 的模块级 afterEach 只挂到首个加载它的 spec，这里显式注册失败兜底
registerAppCleanup()

const outDir = resolve(repoRoot, 'artifacts/ui-parity')
const exe = resolve(repoRoot, 'release/win-unpacked/守藏.exe')
const asar = resolve(repoRoot, 'release/win-unpacked/resources/app.asar')
const webIndex = resolve(repoRoot, 'apps/pc/web/dist/index.html')
const mainEntry = resolve(repoRoot, 'apps/pc/dist/main/index.js')
const BUSINESS = ['#/overview', '#/library', '#/crawler', '#/sync', '#/recipes']
const REBUILD_HINT = 'pnpm --filter @keeper/pc-web e2e:installed'

/**
 * fail-closed（R-29）：缺产物或 app.asar 比构建产物旧都直接失败。
 * 不允许 skip，避免「安装版门禁假绿 / 测旧 asar」。
 */
function assertInstalledFresh(): void {
  if (!existsSync(exe) || !existsSync(asar)) {
    throw new Error(`安装版产物缺失（${exe} 或 ${asar}），先跑 ${REBUILD_HINT}`)
  }
  if (!existsSync(webIndex) || !existsSync(mainEntry)) {
    throw new Error(`构建产物缺失（${webIndex} 或 ${mainEntry}），先跑 ${REBUILD_HINT}`)
  }
  const asarMtime = statSync(asar).mtimeMs
  const newestBuild = Math.max(statSync(webIndex).mtimeMs, statSync(mainEntry).mtimeMs)
  if (asarMtime < newestBuild) {
    throw new Error(
      `app.asar 比构建产物旧（asar=${new Date(asarMtime).toISOString()} < dist=${new Date(newestBuild).toISOString()}），先跑 ${REBUILD_HINT}`,
    )
  }
}

/**
 * 安装版尚未打包 crawler sidecar（distribution.md「sidecar 打包到 resources/crawler/」属后续阶段），
 * 主进程日志 `抓取服务未启动`，crawler 代理路由按设计回 503（apps/pc/src/main/server/routes/crawler.ts:82）。
 * R-29：豁免必须同时满足「来源 url 含 /api/crawler/」且「文本为 503 资源错误」，其它任何 console error 仍判失败；
 * TC-051 判据要求的 pageerror 恒为 0。
 */
const EXPECTED_SIDECAR_503 = /Failed to load resource: the server responded with a status of 503/
const CRAWLER_API = /\/api\/crawler\//

interface ConsoleError {
  text: string
  url: string
}

/** 分离 console error（带来源 URL）与 pageerror：TC-051 判据要求 pageerror = 0 */
function collectErrors(page: Page): { consoleErrors: ConsoleError[]; pageErrors: string[] } {
  const consoleErrors: ConsoleError[] = []
  const pageErrors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push({ text: m.text(), url: m.location().url })
  })
  page.on('pageerror', (e) => pageErrors.push(String(e)))
  return { consoleErrors, pageErrors }
}

function waitTestId(page: Page, id: string) {
  return page.waitForSelector(`[data-testid="${id}"]`)
}

function goHash(page: Page, hash: string) {
  return page.evaluate((h) => {
    window.location.hash = h
  }, hash)
}

async function shoot(page: Page, name: string) {
  await page.waitForTimeout(400)
  const file = resolve(outDir, `${name}.png`)
  await page.screenshot({ path: file })
  expect(statSync(file).size, `${name}.png 疑似白屏`).toBeGreaterThan(10 * 1024)
}

/** 打安装实例自己的内嵌后端（127.0.0.1:7311）；端口刚 listen 的网络级失败重试，业务错误直接抛 */
async function bootstrapWithRetry(page: Page): Promise<string> {
  let token: string | null = null
  let lastErr: unknown
  for (let attempt = 0; attempt < 5 && token === null; attempt += 1) {
    try {
      token = await bootstrapAccount()
    } catch (err) {
      lastErr = err
      if (!(err instanceof TypeError)) throw err
      await page.waitForTimeout(200)
    }
  }
  if (token === null) throw lastErr
  return token
}

/** 安装版（asar）启动：复用 helper 的 launchApp（干净 profile + KEEPER_DATA_DIR + active 兜底清理） */
function launchInstalled(profile: string) {
  return launchApp(profile, {}, { executablePath: exe })
}

test('TC-051 安装版 7 路由不白屏且截图 7 张', async () => {
  assertInstalledFresh()
  let appEl: ElectronApplication | undefined
  try {
    // 清空旧 png 再截，避免历史残留掩盖本轮缺图
    rmSync(outDir, { recursive: true, force: true })
    mkdirSync(outDir, { recursive: true })
    const { app, page } = await launchInstalled('installed-tc051')
    appEl = app
    const { consoleErrors, pageErrors } = collectErrors(page)
    expect(page.url().startsWith('file://')).toBe(true)

    // 1) 引导页：监听已挂，重载一次让首屏 console.error 落进收集器
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    if (!page.url().includes('#/onboarding')) await goHash(page, '#/onboarding')
    await waitTestId(page, 'page.onboarding')
    expect(page.url()).toContain('#/onboarding')
    await shoot(page, 'onboarding')

    // 2) 登录页 + 5 条业务路由：真实内嵌后端完成引导并登录
    const token = await bootstrapWithRetry(page)
    await page.evaluate((t) => {
      localStorage.setItem('keeper.token', t)
    }, token)
    await page.reload()
    await page.waitForLoadState('domcontentloaded')

    await waitTestId(page, 'app-shell')
    await goHash(page, '#/login')
    await waitTestId(page, 'page.login')
    expect(page.url()).toContain('#/login')
    await shoot(page, 'login')

    for (const hash of BUSINESS) {
      await goHash(page, hash)
      await waitTestId(page, `page.${hash.slice(2)}`)
      await waitTestId(page, 'app-shell')
      expect(page.url()).toContain(hash)
      await shoot(page, hash.replace('#/', ''))
    }

    expect(pageErrors).toEqual([])
    const unexpected = consoleErrors.filter(
      ({ text, url }) => !(EXPECTED_SIDECAR_503.test(text) && CRAWLER_API.test(url)),
    )
    expect(unexpected).toEqual([])
  } finally {
    if (appEl) await exitApp(appEl)
  }
})

test('TC-053 安装版窗口尺寸、相对路径与沙箱不变', async () => {
  assertInstalledFresh()
  let appEl: ElectronApplication | undefined
  try {
    const { app, page } = await launchInstalled('installed-tc053')
    appEl = app
    const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
    expect(bounds.width).toBe(1180)
    expect(bounds.height).toBe(760)
    // loadApp 用 import.meta.dirname 相对拼 ../../web/dist/index.html，装进 asar 后仍指向 asar 内
    expect(page.url().startsWith('file://')).toBe(true)
    expect(page.url()).toContain('app.asar')
    expect(page.url()).toContain('/apps/pc/web/dist/index.html')
    const appPath = await app.evaluate(({ app: a }) => a.getAppPath())
    expect(appPath.endsWith('app.asar')).toBe(true)
    // TC-053 步骤 4：安全项不变（window.ts:16-18）且渲染层拿不到 process
    // getLastWebPreferences 是 Electron 运行时存在但 electron.d.ts 未声明的 API，故在 evaluate 内窄化类型
    const prefs = await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents as unknown as {
        getLastWebPreferences(): { contextIsolation?: boolean; nodeIntegration?: boolean; sandbox?: boolean }
      }
      const p = wc.getLastWebPreferences()
      return { contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, sandbox: p.sandbox }
    })
    expect(prefs.contextIsolation).toBe(true)
    expect(prefs.nodeIntegration).toBe(false)
    expect(prefs.sandbox).toBe(true)
    expect(await page.evaluate(() => typeof (globalThis as unknown as { process?: unknown }).process)).toBe('undefined')
  } finally {
    if (appEl) await exitApp(appEl)
  }
})
