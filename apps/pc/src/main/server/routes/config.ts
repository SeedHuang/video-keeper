import type { FastifyInstance, FastifyReply } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { ConfigError, STATUS_BY_CODE, type ConfigService, type PCSettings } from '../../config/settings.ts'
import { validateResourceRoot } from '../../onboarding/resource-root.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

function fail(reply: FastifyReply, err: unknown) {
  if (err instanceof ConfigError) {
    reply.code(STATUS_BY_CODE[err.code])
    return { error: err.code, reason: err.reason, message: err.message }
  }
  reply.code(500)
  return { error: 'E_INTERNAL' }
}

export function registerConfigRoutes(
  app: FastifyInstance,
  deps: {
    db: DatabaseSync
    clock: Clock
    service: ConfigService
    getRootSwitchError?: () => string | null
  },
) {
  const { db, clock, service, getRootSwitchError } = deps

  app.get('/api/config', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { configVersion, updatedAt } = service.getConfigVersion()
    const base = { settings: service.getSettings(), resourceRoot: service.getSettings().resourcePath, configVersion, updatedAt }
    const rootSwitchError = getRootSwitchError?.() ?? null
    return rootSwitchError ? { ...base, rootSwitchError } : base
  })

  app.put('/api/config', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    try {
      const settings = service.updateSettings((req.body ?? {}) as Partial<PCSettings>)
      return { settings, configVersion: service.getConfigVersion().configVersion }
    } catch (err) {
      return fail(reply, err)
    }
  })

  app.post('/api/config/resource-root', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { path } = (req.body ?? {}) as { path?: string }
    const check = validateResourceRoot(path ?? '')
    if (!check.ok) {
      reply.code(STATUS_BY_CODE[check.code])
      return { error: check.code, reason: check.reason, message: check.message }
    }
    try {
      const settings = service.updateSettings({ resourcePath: path })
      return { ok: true, resourceRoot: settings.resourcePath }
    } catch (err) {
      return fail(reply, err)
    }
  })
}
