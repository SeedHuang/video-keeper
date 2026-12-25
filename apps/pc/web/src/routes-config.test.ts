import { describe, expect, it } from 'vitest'
import config from '../.umirc'

const routes = (config.routes ?? []) as Array<{ path?: string; routes?: unknown[] }>

function flat(list: Array<{ path?: string; routes?: unknown[] }>): string[] {
  return list.flatMap((r) => [r.path ?? '', ...(Array.isArray(r.routes) ? flat(r.routes as never) : [])])
}

describe('TC-006 Umi 配置边界', () => {
  it('hash 路由 + hash 文件名 + 关 MFSU', () => {
    expect(config.history).toEqual({ type: 'hash' })
    expect(config.hash).toBe(true)
    expect(config.mfsu).toBe(false)
  })

  it('业务路由恰 10 条，且只有一条 * 兜底', () => {
    const paths = flat(routes)
    const business = paths.filter((p) =>
      ['/login', '/onboarding', '/overview', '/library', '/uploads', '/ip-sync', '/crawler', '/sync', '/recipes', '/settings'].includes(p),
    )
    expect(business).toHaveLength(10)
    expect(paths.filter((p) => p === '*')).toHaveLength(1)
  })
})

describe('壳层嵌套', () => {
  it('7 条业务路由都挂在 app-shell 下，login/onboarding 不在壳层下', () => {
    const guard = (routes as Array<{ component?: string; routes?: unknown[] }>).find(
      (r) => r.component === '@/guards/guard',
    )
    expect(guard).toBeTruthy()
    const guardChildren = (guard?.routes ?? []) as Array<{ path?: string; component?: string; routes?: unknown[] }>

    // app-shell 挂在 guard 下面的第二层（见 .umirc.ts），不是顶层
    const shell = guardChildren.find((c) => c.component === '@/layouts/app-shell')
    expect(shell).toBeTruthy()
    const children = (shell?.routes ?? []) as Array<{ path?: string; component?: string }>
    const paths = children.map((c) => c.path)
    expect(paths).toEqual(['/overview', '/library', '/uploads', '/ip-sync', '/crawler', '/sync', '/recipes', '/settings'])
    const ipSync = children.find((c) => c.path === '/ip-sync')
    expect(ipSync?.component).toBe('@/pages/ip-sync')
    const settings = children.find((c) => c.path === '/settings')
    expect(settings?.component).toBe('@/pages/settings')
    const uploads = children.find((c) => c.path === '/uploads')
    expect(uploads?.component).toBe('@/pages/uploads')

    const authPaths = guardChildren.filter((c) => c.component?.includes('login') || c.component?.includes('onboarding'))
    expect(authPaths.map((c) => c.path)).toEqual(['/login', '/onboarding'])
    expect(guardChildren.some((c) => c.component === '@/layouts/app-shell')).toBe(true)
  })
})
