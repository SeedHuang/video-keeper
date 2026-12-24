import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import type { ConfigService } from '../../config/settings.ts'
import { completeStep, getProgress } from '../../onboarding/progress.ts'
import { validateResourceRoot } from '../../onboarding/resource-root.ts'

export function registerOnboarding(
  app: FastifyInstance,
  deps: { db: DatabaseSync; clock: Clock; root: string; service?: ConfigService },
) {
  const { db, clock } = deps

  app.get('/api/onboarding/state', async () => {
    const s = getProgress(db)
    // 第 4 步要回显已选目录与账号；没有配置时给 null，不伪造值
    let resourceRoot: string | null = null
    try {
      resourceRoot = deps.service?.getSettings().resourcePath ?? null
    } catch {
      resourceRoot = null
    }
    const account = db.prepare('SELECT username FROM accounts ORDER BY created_at LIMIT 1').get() as
      | { username: string }
      | undefined
    return { ...s, resourceRoot, username: account?.username ?? null }
  })

  app.post('/api/onboarding/step', async (req, reply) => {
    const body = (req.body ?? {}) as { step?: number; payload?: { resourceRoot?: string } }
    const step = body.step
    if (!step || step < 1 || step > 4) {
      reply.code(400)
      return { error: 'E_BAD_CREDENTIAL' }
    }
    if (step === 1) {
      const resourceRoot = body.payload?.resourceRoot ?? ''
      const v = validateResourceRoot(resourceRoot)
      if (!v.ok) {
        reply.code(400)
        return { error: v.code, reason: v.reason, message: v.message }
      }
      // 第 1 步就要落配置：后续资源库 / 同步 / 抓取都读 resourcePath
      try {
        deps.service?.updateSettings({ resourcePath: resourceRoot })
      } catch (err) {
        reply.code(400)
        return { error: 'E_RESOURCE_INVALID', message: (err as Error).message }
      }
    }
    return completeStep(db, step)
  })
}
