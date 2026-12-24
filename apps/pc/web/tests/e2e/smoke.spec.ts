import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../../../../..')

async function launch(env: Record<string, string> = {}) {
  const app: ElectronApplication = await electron.launch({
    args: ['.'],
    cwd: resolve(repoRoot, 'apps/pc'),
    env: { ...process.env, ...env } as Record<string, string>,
  })
  const page: Page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  // 主进程首屏路由取决于本地 DB 进度，冒烟只关心「能打开登录页」，故显式落 hash
  await page.evaluate(() => { window.location.hash = '#/login' })
  return { app, page, errors }
}

test('TC-007 生产形态 file:// 打开最小页不白屏', async () => {
  const { app, page, errors } = await launch()
  await page.waitForSelector('[data-testid="login.submit"]')
  expect(page.url().startsWith('file://')).toBe(true)
  expect(page.url()).toContain('#/login')
  expect(await page.title()).toContain('守藏')
  await expect(page.getByTestId('login.submit')).toBeVisible()
  expect(errors).toEqual([])
  await app.close()
})

test('TC-007 dev 形态 http://127.0.0.1:8000/#/login 不白屏', async () => {
  const { app, page, errors } = await launch({ KEEPER_WEB_DEV: 'http://127.0.0.1:8000' })
  await page.waitForSelector('[data-testid="login.submit"]')
  expect(page.url()).toContain('#/login')
  await expect(page.getByTestId('login.submit')).toBeVisible()
  expect(errors).toEqual([])
  await app.close()
})
