import { expect, test } from '@playwright/test'
import { bootstrapAccount, exitApp, launchApp, registerAppCleanup } from './helpers/app'

// R-14：显式注册失败兜底，不依赖 helper 的模块副作用
registerAppCleanup()

async function openLogin(page: import('@playwright/test').Page, token: string) {
  await page.evaluate((t) => localStorage.setItem('keeper.token', t), token)
  await page.reload()
  await page.evaluate(() => { window.location.hash = '#/login' })
  await page.waitForSelector('[data-testid="login.submit"]')
}

test('TC-007 生产形态 file:// 打开登录页不白屏', async () => {
  const { app, page } = await launchApp('smoke-prod')
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  const token = await bootstrapAccount()
  await openLogin(page, token)
  expect(page.url().startsWith('file://')).toBe(true)
  expect(page.url()).toContain('#/login')
  expect(await page.title()).toContain('守藏')
  expect(errors).toEqual([])
  await exitApp(app)
})

test('TC-007 dev 形态 8123 打开登录页不白屏', async () => {
  const { app, page } = await launchApp('smoke-dev', { KEEPER_WEB_DEV: 'http://127.0.0.1:8123' })
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  const token = await bootstrapAccount()
  await openLogin(page, token)
  expect(page.url()).toContain('127.0.0.1:8123')
  expect(page.url()).toContain('#/login')
  expect(errors).toEqual([])
  await exitApp(app)
})
