import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import {
  DEEPSEEK_NOT_CONFIGURED,
  DeepSeekValidationError,
  type DeepSeekConfig,
  type DeepSeekStatus,
} from '../../config/deepseek.ts'
import { TmdbValidationError, type TmdbConfig, type TmdbStatus } from '../../config/tmdb.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

export interface SettingsDeps {
  db: DatabaseSync
  clock: Clock
  deepseek: DeepSeekConfig
  tmdb: TmdbConfig
}

/** 脱敏状态：手写这五个字段，永不回显 Key（含末四位 / 长度） */
function redact(status: DeepSeekStatus): DeepSeekStatus {
  return {
    configured: status.configured,
    persisted: status.persisted,
    model: status.model,
    baseUrl: status.baseUrl,
    defaults: { model: status.defaults.model, baseUrl: status.defaults.baseUrl },
  }
}

function redactTmdb(status: TmdbStatus): TmdbStatus {
  return { configured: status.configured, persisted: status.persisted }
}

export function registerSettings(app: FastifyInstance, deps: SettingsDeps) {
  const { db, clock, deepseek, tmdb } = deps

  app.get('/api/settings/deepseek', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    return redact(deepseek.getStatus())
  })

  app.put('/api/settings/deepseek', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    try {
      const patch = (req.body ?? {}) as { model?: unknown; baseUrl?: unknown; apiKey?: unknown }
      return redact(deepseek.update(patch))
    } catch (err) {
      if (err instanceof DeepSeekValidationError) {
        reply.code(400)
        return { error: 'bad_request', message: err.message }
      }
      reply.code(500)
      return { error: 'E_INTERNAL', message: 'DeepSeek 配置写入失败，请检查目录权限后重试' }
    }
  })

  app.delete('/api/settings/deepseek/key', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    try {
      return redact(deepseek.clearKey())
    } catch {
      reply.code(500)
      return { error: 'E_INTERNAL', message: 'DeepSeek 配置写入失败，请检查目录权限后重试' }
    }
  })

  app.post('/api/settings/deepseek/test', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    if (!deepseek.getStatus().configured) {
      reply.code(400)
      return { error: DEEPSEEK_NOT_CONFIGURED, message: '尚未配置 DeepSeek API Key' }
    }
    return deepseek.test()
  })

  app.get('/api/settings/tmdb', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    return redactTmdb(tmdb.getStatus())
  })

  app.put('/api/settings/tmdb', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    try {
      const patch = (req.body ?? {}) as { token?: unknown }
      return redactTmdb(tmdb.update(patch))
    } catch (err) {
      if (err instanceof TmdbValidationError) {
        reply.code(400)
        return { error: 'bad_request', message: err.message }
      }
      reply.code(500)
      return { error: 'E_INTERNAL', message: 'TMDB 配置写入失败，请检查目录权限后重试' }
    }
  })

  app.delete('/api/settings/tmdb/key', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    try {
      return redactTmdb(tmdb.clearKey())
    } catch {
      reply.code(500)
      return { error: 'E_INTERNAL', message: 'TMDB 配置写入失败，请检查目录权限后重试' }
    }
  })
}
