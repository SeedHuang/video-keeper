import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

/** token 只存这里，不进 `config.json`、不进日志、不下发 renderer（S-06、S-47） */
export const SECRETS_FILE = 'secrets.json'
export const SECRETS_PROVIDER = 'assrt'

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

interface SecretsFile {
  version: 1
  provider: string
  encoding: 'safeStorage' | 'base64'
  token: string
}

const require = createRequire(import.meta.url)

/** 只有 Electron 主进程拿得到 `safeStorage`；纯 Node（单测）下返回 `null`，写盘走 base64 兜底 */
export function electronSafeStorage(): SafeStorageLike | null {
  try {
    const mod = require('electron') as { safeStorage?: SafeStorageLike }
    return mod.safeStorage ?? null
  } catch {
    return null
  }
}

export interface CrawlerSecretsOptions {
  dataRoot: string
  /** 可注入：单测用假加密器，避免依赖 Electron 运行时 */
  cipher?: SafeStorageLike | null
}

export interface SecretsStatus {
  provider: string
  configured: boolean
}

export class CrawlerSecrets {
  private readonly dataRoot: string
  private readonly file: string
  private readonly injected: SafeStorageLike | null | undefined

  constructor(options: CrawlerSecretsOptions) {
    this.dataRoot = options.dataRoot
    this.file = join(options.dataRoot, SECRETS_FILE)
    this.injected = options.cipher
  }

  /** 只回「已配置 / 未配置」，不回明文 */
  status(): SecretsStatus {
    return { provider: SECRETS_PROVIDER, configured: this.token() !== null }
  }

  save(token: string): { ok: boolean; reason?: string } {
    const value = token.trim()
    if (value === '') {
      this.clear()
      return { ok: true }
    }
    const cipher = this.cipher()
    const payload: SecretsFile =
      cipher === null
        ? { version: 1, provider: SECRETS_PROVIDER, encoding: 'base64', token: Buffer.from(value).toString('base64') }
        : {
            version: 1,
            provider: SECRETS_PROVIDER,
            encoding: 'safeStorage',
            token: cipher.encryptString(value).toString('base64'),
          }
    try {
      mkdirSync(this.dataRoot, { recursive: true })
      writeFileSync(this.file, JSON.stringify(payload, null, 2))
      return { ok: true }
    } catch (err) {
      return { ok: false, reason: `凭证写入失败：${(err as Error).message}` }
    }
  }

  /** 只在主进程内使用（转发给 sidecar）；renderer 永远拿不到明文 */
  token(): string | null {
    if (!existsSync(this.file)) return null
    let parsed: SecretsFile
    try {
      parsed = JSON.parse(readFileSync(this.file, 'utf8')) as SecretsFile
    } catch {
      return null
    }
    if (typeof parsed.token !== 'string' || parsed.token === '') return null
    const raw = Buffer.from(parsed.token, 'base64')
    if (parsed.encoding === 'base64') return raw.toString('utf8')
    const cipher = this.cipher()
    if (cipher === null) return null
    try {
      return cipher.decryptString(raw)
    } catch {
      return null
    }
  }

  clear(): void {
    rmSync(this.file, { force: true })
  }

  private cipher(): SafeStorageLike | null {
    if (this.injected !== undefined) {
      return this.injected !== null && this.injected.isEncryptionAvailable() ? this.injected : null
    }
    const native = electronSafeStorage()
    return native !== null && native.isEncryptionAvailable() ? native : null
  }
}
