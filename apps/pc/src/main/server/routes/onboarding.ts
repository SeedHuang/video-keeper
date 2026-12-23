import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { completeStep, getProgress } from '../../onboarding/progress.ts'
import { validateResourceRoot } from '../../onboarding/resource-root.ts'

export function registerOnboarding(app: FastifyInstance, deps: { db: DatabaseSync; clock: Clock; root: string }) {
  const { db, clock } = deps

  app.get('/api/onboarding/state', async () => {
    const s = getProgress(db)
    return { ...s, resourceRoot: null }
  })

  app.post('/api/onboarding/step', async (req, reply) => {
    const body = (req.body ?? {}) as { step?: number; payload?: { resourceRoot?: string } }
    const step = body.step
    if (!step || step < 1 || step > 4) {
      reply.code(400)
      return { error: 'E_BAD_CREDENTIAL' }
    }
    if (step === 1) {
      const v = validateResourceRoot(body.payload?.resourceRoot ?? '')
      if (!v.ok) {
        reply.code(400)
        return { error: v.code, reason: v.reason, message: v.message }
      }
    }
    return completeStep(db, step)
  })
}
