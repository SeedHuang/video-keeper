import { expect, test, type Page } from '@playwright/test'
import { bootstrapAccount, exitApp, launchApp } from './helpers/app'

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

/** 用当前实例的真实内嵌后端完成引导并登录，token 写进 localStorage 后 reload 让守卫重拉 state */
async function loginOn(page: Page): Promise<void> {
  const token = await bootstrapAccount()
  await page.evaluate((t) => {
    localStorage.setItem('keeper.token', t)
  }, token)
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
}

test('TC-045 7 条路由全部渲染且 console error 0', async () => {
  const { app, page } = await launchApp('routes-tc045')
  const errors = collectErrors(page)
  try {
    expect(page.url().startsWith('file://')).toBe(true)

    // 干净 profile：引导未完成，首屏即引导页（未完成态下访问 /login 会被守卫送到 /onboarding）
    await waitTestId(page, 'page.onboarding')
    expect(page.url()).toContain('#/onboarding')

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
    await exitApp(app)
  }
})

test('TC-045b 引导未完成时业务路由落 #/onboarding', async () => {
  const { app, page } = await launchApp('routes-tc045b')
  try {
    await page.evaluate(() => {
      window.location.hash = '#/overview'
    })
    // 等守卫重定向落地：若没重定向，hash 会停在 #/overview，poll 超时失败
    await page.waitForTimeout(500)
    await expect.poll(() => page.url()).toContain('#/onboarding')
    await waitTestId(page, 'page.onboarding')
    expect(await page.locator('[data-testid="page.overview"]').count()).toBe(0)
  } finally {
    await exitApp(app)
  }
})

test('TC-046 未注册 hash 兜底不白屏', async () => {
  const { app, page } = await launchApp('routes-tc046')
  const errors = collectErrors(page)
  try {
    await loginOn(page)
    await waitTestId(page, 'app-shell')

    await goHash(page, '#/not-a-route')
    await waitTestId(page, 'page.not-found')
    await page.waitForTimeout(500)

    const text = await page.evaluate(() => document.body.textContent ?? '')
    expect(text).not.toBe('')
    expect(text).toMatch(/登录|不存在|页面|守藏/)
    expect(errors).toEqual([])
  } finally {
    await exitApp(app)
  }
})

test('TC-047 路由切换不整页刷新，壳层唯一', async () => {
  const { app, page } = await launchApp('routes-tc047')
  try {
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
    await exitApp(app)
  }
})
