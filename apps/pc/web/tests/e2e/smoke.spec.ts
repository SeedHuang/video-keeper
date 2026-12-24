import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { bootstrapAccount, exitApp, launchApp, registerAppCleanup } from './helpers/app'

// R-14：每个 spec 顶层显式调用，失败兜底不依赖 helper 的模块副作用
registerAppCleanup()

async function openLogin(page: Page, token: string) {
  await page.evaluate((t) => localStorage.setItem('keeper.token', t), token)
  await page.reload()
  await page.evaluate(() => { window.location.hash = '#/login' })
  await page.waitForSelector('[data-testid="login.submit"]')
}

test('TC-007 生产形态 file:// 打开登录页不白屏', async () => {
  let appEl: ElectronApplication | undefined
  try {
    const { app, page } = await launchApp('smoke-prod')
    appEl = app
    const errors: string[] = []
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    page.on('pageerror', (e) => errors.push(String(e)))
    const token = await bootstrapAccount()
    await openLogin(page, token)
    expect(page.url().startsWith('file://')).toBe(true)
    expect(page.url()).toContain('#/login')
    expect(await page.title()).toContain('守藏')
    expect(errors).toEqual([])
  } finally {
    if (appEl) await exitApp(appEl)
  }
})

test('TC-007 dev 形态 8123 打开登录页不白屏', async () => {
  let appEl: ElectronApplication | undefined
  try {
    const { app, page } = await launchApp('smoke-dev', { KEEPER_WEB_DEV: 'http://127.0.0.1:8123' })
    appEl = app
    const errors: string[] = []
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    page.on('pageerror', (e) => errors.push(String(e)))
    const token = await bootstrapAccount()
    await openLogin(page, token)
    expect(page.url()).toContain('127.0.0.1:8123')
    expect(page.url()).toContain('#/login')
    expect(errors).toEqual([])
  } finally {
    if (appEl) await exitApp(appEl)
  }
})
