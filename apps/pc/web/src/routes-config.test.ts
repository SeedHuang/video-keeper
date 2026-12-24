import { describe, expect, it, vi } from 'vitest'
import config from '../.umirc'

// vitest.config.ts 把 @umijs/max 别名到了 react-router-dom，.umirc.ts 里的 defineConfig 在测试环境不存在；
// 这里补一个恒等桩，保证读到的是配置对象本身。
vi.mock('@umijs/max', () => ({ defineConfig: (config: unknown) => config }))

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

  it('业务路由恰 7 条，且只有一条 * 兜底', () => {
    const paths = flat(routes)
    const business = paths.filter((p) => ['/login', '/onboarding', '/overview', '/library', '/crawler', '/sync', '/recipes'].includes(p))
    expect(business).toHaveLength(7)
    expect(paths.filter((p) => p === '*')).toHaveLength(1)
  })
})
