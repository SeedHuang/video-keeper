import { copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Logger } from '../logging/logger.ts'
import { validateResourceRoot } from '../onboarding/resource-root.ts'
import { atomicWriteJson, readJsonFile } from './atomic-json.ts'
import { getWhitelist } from './whitelist.ts'

export interface PCSettings {
  resourcePath: string | null
  syncPort: number | null
  maxLoginAttempts: number
  lockoutMinutes: number
  notifySync: boolean
  notifyCrawl: boolean
  /** 音乐/有声书封面：iTunes/MusicBrainz 无结果时是否用酷狗兜底（默认关闭） */
  kugouCoverFallback: boolean
}

export const DEFAULT_SETTINGS: PCSettings = {
  resourcePath: null,
  syncPort: null,
  maxLoginAttempts: 5,
  lockoutMinutes: 5,
  notifySync: true,
  notifyCrawl: true,
  kugouCoverFallback: false,
}

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof PCSettings)[]

export type ConfigErrorCode = 'E_NO_RESOURCE' | 'E_READONLY' | 'E_SPACE' | 'E_PATH_NOT_ALLOWED' | 'E_PATH_NOT_FOUND'

export const STATUS_BY_CODE: Record<ConfigErrorCode, number> = {
  E_NO_RESOURCE: 409,
  E_READONLY: 403,
  E_SPACE: 507,
  E_PATH_NOT_ALLOWED: 400,
  E_PATH_NOT_FOUND: 404,
}

export class ConfigError extends Error {
  readonly code: ConfigErrorCode
  readonly reason?: string

  constructor(code: ConfigErrorCode, message: string, reason?: string) {
    super(message)
    this.name = 'ConfigError'
    this.code = code
    this.reason = reason
  }
}

export interface ConfigChange {
  kind: 'settings' | 'version' | 'root'
  configVersion: number
}

export interface ConfigService {
  readonly path: string
  getSettings(): PCSettings
  updateSettings(patch: Partial<PCSettings>): PCSettings
  getResourceRoot(): string
  getWhitelist(): readonly string[]
  getConfigVersion(): { configVersion: number; updatedAt: number }
  onConfigChanged(cb: (e: ConfigChange) => void): () => void
}

type Warn = Pick<Logger, 'warn'> | undefined

export function createConfigService(opts: { root: string; logger?: Warn }): ConfigService {
  const path = join(opts.root, 'config.json')
  const bak = `${path}.bak`
  const warn = opts.logger?.warn ?? (() => {})

  let raw: Record<string, unknown> = {}
  let settings: PCSettings = { ...DEFAULT_SETTINGS }
  let configVersion = 0
  let updatedAt = 0
  const listeners = new Set<(e: ConfigChange) => void>()

  const sameType = (key: keyof PCSettings, v: unknown): boolean => {
    if (key === 'resourcePath') return v === null || typeof v === 'string'
    if (key === 'syncPort') return v === null || (typeof v === 'number' && Number.isFinite(v))
    const d = DEFAULT_SETTINGS[key]
    if (typeof d === 'number') return typeof v === 'number' && Number.isFinite(v)
    if (typeof d === 'boolean') return typeof v === 'boolean'
    return typeof v === 'string'
  }

  /** 未知键原样留在 `raw` 里；类型不符回退默认值并记一条告警 */
  function apply(value: unknown, source: 'file' | 'bak'): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      warn('config.json 不是对象，改用默认值', { source })
      raw = {}
      settings = { ...DEFAULT_SETTINGS }
      return
    }
    raw = { ...(value as Record<string, unknown>) }
    const next: PCSettings = { ...DEFAULT_SETTINGS }
    for (const key of SETTING_KEYS) {
      if (!(key in raw)) continue
      const v = raw[key]
      if (sameType(key, v)) {
        ;(next as unknown as Record<string, unknown>)[key] = v
      } else {
        warn('config 键类型不符，回退默认值', { key, source })
      }
    }
    settings = next
    configVersion = typeof raw.configVersion === 'number' ? raw.configVersion : 0
    updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : 0
  }

  function load(): void {
    const primary = readJsonFile(path)
    if (primary.ok) {
      apply(primary.value, 'file')
      return
    }
    const fallback = readJsonFile(bak)
    if (fallback.ok) {
      warn('config.json 不可用，用 .bak 恢复', { reason: primary.reason })
      apply(fallback.value, 'bak')
      atomicWriteJson(path, { ...raw, configVersion, updatedAt })
      return
    }
    warn('config.json 与 .bak 都不可用，改用默认值', { reason: primary.reason })
    raw = {}
    settings = { ...DEFAULT_SETTINGS }
  }

  function assertType(key: keyof PCSettings, v: unknown): void {
    if (!sameType(key, v)) {
      throw new ConfigError('E_PATH_NOT_ALLOWED', `配置项 ${key} 类型不符`, `bad_type:${key}`)
    }
  }

  function persist(next: PCSettings): void {
    const nextVersion = configVersion + 1
    const nextUpdatedAt = Date.now()
    try {
      if (existsSync(path)) copyFileSync(path, bak)
      atomicWriteJson(path, { ...raw, ...next, configVersion: nextVersion, updatedAt: nextUpdatedAt })
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOSPC') throw new ConfigError('E_SPACE', '磁盘空间不足，配置未保存')
      throw new ConfigError('E_READONLY', '配置写入失败，请检查数据目录权限')
    }
    settings = next
    configVersion = nextVersion
    updatedAt = nextUpdatedAt
    raw = { ...raw, ...next, configVersion: nextVersion, updatedAt: nextUpdatedAt }
  }

  load()

  return {
    path,
    getSettings: () => ({ ...settings }),

    updateSettings(patch) {
      const next: PCSettings = { ...settings }
      for (const [k, v] of Object.entries(patch)) {
        if (!SETTING_KEYS.includes(k as keyof PCSettings)) {
          throw new ConfigError('E_PATH_NOT_ALLOWED', `未知配置项 ${k}`, `unknown_key:${k}`)
        }
        assertType(k as keyof PCSettings, v)
        ;(next as unknown as Record<string, unknown>)[k] = v
      }
      if (patch.resourcePath) {
        const check = validateResourceRoot(patch.resourcePath)
        if (!check.ok) throw new ConfigError(check.code, check.message, check.reason)
      }
      persist(next)
      const event: ConfigChange = {
        kind: patch.resourcePath !== undefined ? 'root' : 'settings',
        configVersion,
      }
      for (const cb of listeners) cb(event)
      return { ...settings }
    },

    getResourceRoot() {
      if (!settings.resourcePath) {
        throw new ConfigError('E_NO_RESOURCE', '请先选择资源目录', 'not_set')
      }
      return settings.resourcePath
    },

    getWhitelist,

    getConfigVersion: () => ({ configVersion, updatedAt }),

    onConfigChanged(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
  }
}
