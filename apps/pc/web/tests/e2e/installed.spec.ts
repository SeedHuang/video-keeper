import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { bootstrapAccount, exitApp, registerAppCleanup, repoRoot } from './helpers/app'

// R-14：ESM 缓存会让 helper 的模块级 afterEach 只挂到首个加载它的 spec，这里显式注册失败兜底
registerAppCleanup()

const outDir = resolve(repoRoot, 'artifacts/ui-parity')
const exe = resolve(repoRoot, 'release/win-unpacked/守藏.exe')
const BUSINESS = ['#/overview', '#/library', '#/crawler', '#/sync', '#/recipes']

/** 安装版（asar）启动：与 helper 的 launchApp 同口径，干净 profile + KEEPER_DATA_DIR 隔离内嵌后端数据 */
async function launchInstalled(profile: string): Promise<{ app: ElectronApplication; page: Page }> {
  const userData = resolve(repoRoot, 'release/e2e-profiles', profile)
  rmSync(userData, { recursive: true, force: true })
  mkdirSync(userData, { recursive: true })
  const app = await electron.launch({
    executablePath: exe,
    args: [`--user-data-dir=${userData}`],
    env: { ...process.env, KEEPER_DATA_DIR: userData } as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    return { app, page }
  } catch (err) {
    await exitApp(app)
    throw err
  }
}

/**
 * 安装版尚未打包 crawler sidecar（distribution.md「sidecar 打包到 resources/crawler/」属后续阶段），
 * 主进程日志 `抓取服务未启动`，crawler 代理路由按设计回 503（apps/pc/src/main/server/routes/crawler.ts:82），
 * 浏览器会为这类响应记一条 console error；除这类预期降级外任何 console error / pageerror 都判失败。
 */
const EXPECTED_SIDECAR_503 = /Failed to load resource: the server responded with a status of 503 \(Service Unavailable\)/

/** 分离 console error 与 pageerror：TC-051 判据要求 pageerror = 0 */
function collectErrors(page: Page): { consoleErrors: string[]; pageErrors: string[] } {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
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

test('TC-051 安装版 7 路由不白屏且截图 7 张', async () => {
  test.skip(!existsSync(exe), '未找到 release/win-unpacked/守藏.exe，需先跑 electron-builder --dir')
  let appEl: ElectronApplication | undefined
  try {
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
    expect(consoleErrors.filter((m) => !EXPECTED_SIDECAR_503.test(m))).toEqual([])
  } finally {
    if (appEl) await exitApp(appEl)
  }
})

test('TC-053 安装版窗口尺寸与相对路径不变', async () => {
  test.skip(!existsSync(exe), '未找到 release/win-unpacked/守藏.exe，需先跑 electron-builder --dir')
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
  } finally {
    if (appEl) await exitApp(appEl)
  }
})
