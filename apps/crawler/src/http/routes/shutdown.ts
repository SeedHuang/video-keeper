import type { Route } from '../types.ts'

export const SHUTDOWN_PATH = '/shutdown'

/** `POST /shutdown`：先回 `202 {closing:true}`，再在可注入上限内收摊 */
export function shutdownRoute(requestClose: () => void): Route {
  return {
    method: 'POST',
    path: SHUTDOWN_PATH,
    auth: true,
    handler: () => ({
      status: 202,
      body: { closing: true },
      after: requestClose,
    }),
  }
}
