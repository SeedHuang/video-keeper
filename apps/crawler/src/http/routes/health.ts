import type { Route } from '../types.ts'

export const HEALTH_PATH = '/health'

/** `GET /health` 不需要 token：主进程握手后用它确认进程活着 */
export function healthRoute(version: string): Route {
  return {
    method: 'GET',
    path: HEALTH_PATH,
    auth: false,
    handler: (ctx) => ({
      status: 200,
      body: { ok: true, version, uptimeMs: Math.max(0, ctx.now() - ctx.startedAt) },
    }),
  }
}
