import { _electron as electron, test as pwTest, type ElectronApplication, type Page } from '@playwright/test'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..')
const pcDir = resolve(repoRoot, 'apps/pc')

/** 已启动但还没退出的实例：用例失败时靠 afterEach 兜底关掉，避免残留进程占住 7311 */
const active: ElectronApplication[] = []

export interface Launched {
  app: ElectronApplication
  page: Page
}

/** 每次用干净 profile，保证引导状态可预测 */
export async function launchApp(profile: string, env: Record<string, string> = {}): Promise<Launched> {
  const userData = resolve(repoRoot, 'release/e2e-profiles', profile)
  rmSync(userData, { recursive: true, force: true })
  mkdirSync(userData, { recursive: true })
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userData}`],
    cwd: pcDir,
    // 主进程数据根取 homedir()/.video-keeper，不受 --user-data-dir 影响：用 KEEPER_DATA_DIR 才真正隔离
    env: { ...process.env, ...env, KEEPER_DATA_DIR: userData } as Record<string, string>,
  })
  active.push(app)
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    return { app, page }
  } catch (err) {
    // 已进 active 但启动后半段失败：立刻 pop+exit，不把 7311 留给后续用例，也不重复关
    await exitApp(app)
    throw err
  }
}

export async function exitApp(app: ElectronApplication): Promise<void> {
  const i = active.indexOf(app)
  if (i >= 0) active.splice(i, 1)
  try {
    await app.evaluate(({ app: a }) => a.exit(0))
  } catch {
    // 进程可能已退出，这里不需要再报
  }
}

async function cleanupActive(): Promise<void> {
  while (active.length > 0) {
    const app = active.pop() as ElectronApplication
    try {
      await app.evaluate(({ app: a }) => a.exit(0))
    } catch {
      // 进程可能已退出
    }
  }
}

let cleanupRegistered = false

/**
 * R-14：ESM 缓存会让模块级 afterEach 只挂到首个加载本 helper 的 spec，
 * 其余 spec 必须在顶层显式调用本函数（幂等：同模块只注册一次）。
 */
export function registerAppCleanup(): void {
  if (cleanupRegistered) return
  cleanupRegistered = true
  pwTest.afterEach(cleanupActive)
}

// 模块级兜底（首个加载 helper 的 spec 由它保护）；与 registerAppCleanup 共用同一清理函数，重复执行是空转
pwTest.afterEach(cleanupActive)

async function post(path: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`http://127.0.0.1:7311${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json().catch(() => ({})) }
}

/** 用真实内嵌后端完成引导并登录，返回 token */
export async function bootstrapAccount(): Promise<string> {
  const media = resolve(repoRoot, 'release/e2e-media')
  mkdirSync(media, { recursive: true })

  const step1 = await post('/api/onboarding/step', { step: 1, payload: { resourceRoot: media } })
  if (step1.status >= 400) throw new Error(`step1 ${step1.status}: ${JSON.stringify(step1.body)}`)

  await post('/api/account', { username: 'e2e', password: 'e2e-pass-1' })
  await post('/api/onboarding/step', { step: 2 })
  await post('/api/onboarding/step', { step: 3 })
  await post('/api/onboarding/step', { step: 4 })

  const login = await post('/api/auth/login', { username: 'e2e', password: 'e2e-pass-1' })
  const token = (login.body as { token?: string }).token
  if (!token) throw new Error(`login failed ${login.status}: ${JSON.stringify(login.body)}`)
  return token
}
