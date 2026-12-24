import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import type { ImportService } from '../../library/import.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

/** 页面轮询导入任务：每批的状态、逐文件进度与跳过原因 */
export function registerImports(
  app: FastifyInstance,
  deps: { db: DatabaseSync; clock: Clock; service: ImportService },
) {
  app.get('/api/library/imports', async (req, reply) => {
    if (!requireSession(deps.db, deps.clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    return { items: deps.service.list() }
  })
}
