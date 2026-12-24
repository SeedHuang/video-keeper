import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { bootstrapAccount, exitApp, launchApp, registerAppCleanup } from './helpers/app'

// R-14：ESM 缓存会让 helper 的模块级 afterEach 只挂到首个加载它的 spec，这里显式注册失败兜底
registerAppCleanup()

const BUSINESS = ['#/overview', '#/library', '#/crawler', '#/sync', '#/recipes']

/** console.error / pageerror 收集器；须在首次导航前注册，跨 reload 持续生效 */
function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  return errors
}

function waitTestId(page: Page, id: string) {
  return page.waitForSelector(`[data-testid="${id}"]`)
}

function goHash(page: Page, hash: string) {
  return page.evaluate((h) => {
    window.location.hash = h
  }, hash)
}

/**
 * 监听器注册后重载一次引导页：launchApp 返回时首屏已渲染，重载才能让 onboarding 首屏的
 * console.error 落进收集器。未完成引导时 hash 应保持 #/onboarding（被弹走则重新置回）。
 */
async function reloadOnOnboarding(page: Page): Promise<void> {
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  if (!page.url().includes('#/onboarding')) await goHash(page, '#/onboarding')
  await waitTestId(page, 'page.onboarding')
  expect(page.url()).toContain('#/onboarding')
}

/** 用当前实例的真实内嵌后端完成引导并登录，token 写进 localStorage 后 reload 让守卫重拉 state */
async function loginOn(page: Page): Promise<void> {
  // 等首屏出现：守卫已成功拉到 /api/onboarding/state，说明内嵌后端已 listen，降低 bootstrap ECONNREFUSED 概率
  await page.waitForSelector('[data-testid="page.onboarding"], [data-testid="page.login"]')
  let token: string | null = null
  let lastErr: unknown
  for (let attempt = 0; attempt < 5 && token === null; attempt += 1) {
    try {
      token = await bootstrapAccount()
    } catch (err) {
      lastErr = err
      // 只有网络级失败（端口还没 listen）值得重试；业务响应错误直接抛
      if (!(err instanceof TypeError)) throw err
      await page.waitForTimeout(200)
    }
  }
  if (token === null) throw lastErr
  await page.evaluate((t) => {
    localStorage.setItem('keeper.token', t)
  }, token)
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
}

test('TC-045 7 条路由全部渲染且 console error 0', async () => {
  let appEl: ElectronApplication | undefined
  try {
    const { app, page } = await launchApp('routes-tc045')
    appEl = app
    const errors = collectErrors(page)
    expect(page.url().startsWith('file://')).toBe(true)

    // 干净 profile：引导未完成，首屏即引导页（未完成态下访问 /login 会被守卫送到 /onboarding）
    await reloadOnOnboarding(page)

    await loginOn(page)
    // reload 后守卫读到已完成 + 有 token，把 /onboarding 送到 /overview
    await waitTestId(page, 'app-shell')
    await waitTestId(page, 'page.overview')

    await goHash(page, '#/login')
    await waitTestId(page, 'page.login')
    expect(page.url()).toContain('#/login')

    for (const hash of BUSINESS) {
      await goHash(page, hash)
      await waitTestId(page, `page.${hash.slice(2)}`)
      await waitTestId(page, 'app-shell')
      expect(page.url()).toContain(hash)
    }

    expect(errors).toEqual([])
  } finally {
    if (appEl) await exitApp(appEl)
  }
})

test('TC-045b 引导未完成时业务路由落 #/onboarding', async () => {
  let appEl: ElectronApplication | undefined
  try {
    const { app, page } = await launchApp('routes-tc045b')
    appEl = app
    await goHash(page, '#/overview')
    // 等守卫重定向落地：若没重定向，hash 会停在 #/overview，poll 超时失败
    await page.waitForTimeout(500)
    await expect.poll(() => page.url()).toContain('#/onboarding')
    await waitTestId(page, 'page.onboarding')
    expect(await page.locator('[data-testid="page.overview"]').count()).toBe(0)
  } finally {
    if (appEl) await exitApp(appEl)
  }
})

test('TC-046 未注册 hash 兜底不白屏', async () => {
  let appEl: ElectronApplication | undefined
  try {
    const { app, page } = await launchApp('routes-tc046')
    appEl = app
    const errors = collectErrors(page)
    await reloadOnOnboarding(page)

    await loginOn(page)
    await waitTestId(page, 'app-shell')

    await goHash(page, '#/not-a-route')
    await waitTestId(page, 'page.not-found')

    const text = await page.evaluate(() => document.body.textContent ?? '')
    expect(text).not.toBe('')
    expect(text).toMatch(/登录|不存在|页面/)
    expect(errors).toEqual([])
  } finally {
    if (appEl) await exitApp(appEl)
  }
})

test('TC-047 路由切换不整页刷新，壳层唯一', async () => {
  let appEl: ElectronApplication | undefined
  try {
    const { app, page } = await launchApp('routes-tc047')
    appEl = app
    await loginOn(page)
    await waitTestId(page, 'app-shell')
    await goHash(page, '#/overview')
    await waitTestId(page, 'page.overview')

    await page.evaluate(() => {
      ;(window as unknown as { __spaMark?: number }).__spaMark = 1
    })
    await goHash(page, '#/crawler')
    await waitTestId(page, 'page.crawler')
    await goHash(page, '#/library')
    await waitTestId(page, 'page.library')

    const mark = await page.evaluate(() => (window as unknown as { __spaMark?: number }).__spaMark)
    expect(mark).toBe(1)
    expect(await page.evaluate(() => document.querySelectorAll('[data-testid=app-shell]').length)).toBe(1)
    const navs = await page.evaluate(() => performance.getEntriesByType('navigation').length)
    expect(navs).toBe(1)
    expect(page.url()).toContain('#/library')
  } finally {
    if (appEl) await exitApp(appEl)
  }
})
