export interface ApiError extends Error {
  status: number
}

/** 生产走绝对基址；开发走空串（Umi proxy） */
export const BASE = process.env.NODE_ENV === 'production' ? 'http://127.0.0.1:7311' : ''

let unauthorizedHandler: (() => void) | null = null
let unauthorizedFired = false

export function setUnauthorizedHandler(fn: () => void): void {
  unauthorizedHandler = fn
  unauthorizedFired = false
}

/** 脏值（'null' / 'undefined' / ''）按未登录处理并清掉 */
export function getToken(): string | null {
  const raw = localStorage.getItem('keeper.token')
  if (raw === null) return null
  if (raw === '' || raw === 'null' || raw === 'undefined') {
    localStorage.removeItem('keeper.token')
    return null
  }
  return raw
}

export function setToken(token: string): void {
  localStorage.setItem('keeper.token', token)
  unauthorizedFired = false
}

export function clearToken(): void {
  localStorage.removeItem('keeper.token')
}

/** 无 token 时的合成 401：不发业务请求，也不触发跳转（跳转由守卫负责） */
function unauthorizedResponse(): Response {
  return { ok: false, status: 401, json: async () => ({}) } as unknown as Response
}

/** 无 token 也必须放行的公开端点（登录、引导、配对） */
const PUBLIC_PATHS = ['/api/auth/login', '/api/onboarding', '/api/account', '/api/pairing']

function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.some((prefix) => path.startsWith(prefix))
}

export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getToken()
  if (!token && !isPublicPath(path)) return unauthorizedResponse()
  const headers = new Headers(init.headers)
  if (token) headers.set('x-keeper-token', token)
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  if (res.status === 401) {
    clearToken()
    if (!isPublicPath(path) && !unauthorizedFired) {
      unauthorizedFired = true
      unauthorizedHandler?.()
    }
  }
  return res
}

export async function getJson<T>(path: string, fallback: T): Promise<T> {
  const res = await api(path)
  if (!res.ok) return fallback
  return (await res.json().catch(() => fallback)) as T
}

export async function postJson<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await api(path, { method: 'POST', body: JSON.stringify(body) })
  return (await res.json().catch(() => ({}))) as T
}

export async function deleteJson<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await api(path, { method: 'DELETE', body: JSON.stringify(body) })
  return (await res.json().catch(() => ({}))) as T
}
