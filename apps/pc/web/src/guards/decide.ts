export type GuardDecision = 'allow' | '/login' | '/onboarding' | '/overview' | 'error'

export interface GuardInput {
  path: string
  completed: boolean | null
  hasToken: boolean
  stateFailed: boolean
}

export const GUARD_WHITELIST: readonly string[] = ['/login', '/onboarding']

/**
 * 顺序固定：state 失败 > onboarding 未完成 > 无 token > 引导已完成仍停在 /onboarding。
 * 白名单页不重定向，避免自循环。
 */
export function decideGuard(i: GuardInput): GuardDecision {
  if (i.stateFailed) return 'error'
  if (i.completed === false) return i.path === '/onboarding' ? 'allow' : '/onboarding'
  if (!i.hasToken) return i.path === '/login' ? 'allow' : '/login'
  if (i.completed === true && i.path === '/onboarding') return '/overview'
  return 'allow'
}
