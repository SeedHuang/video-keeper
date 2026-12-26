import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { electronSafeStorage, type SafeStorageLike } from '../crawler/secrets.ts'
import { atomicWriteJson, readJsonFile } from './atomic-json.ts'

/** TMDB 配置固定落用户目录的 `.Keeper`，与 DeepSeek 配置同目录；令牌只经 safeStorage 加密保存 */
export const TMDB_DIR_NAME = '.Keeper'
export const TMDB_FILE = 'tmdb.json'

export interface TmdbStatus {
  configured: boolean
  persisted: boolean
}

export interface TmdbOptions {
  dir?: string
  /** 可注入：单测用假加密器；`null` 表示加密不可用 */
  cipher?: SafeStorageLike | null
}

export class TmdbValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TmdbValidationError'
  }
}

interface StoredToken {
  encoding: 'safeStorage'
  value: string
}

interface TmdbFile {
  version: 1
  token: StoredToken | null
}

export class TmdbConfig {
  readonly dir: string
  readonly file: string
  private readonly bak: string
  private readonly injected: SafeStorageLike | null | undefined
  private loaded = false
  private storedToken: StoredToken | null = null
  /** 明文令牌只驻本进程内存，不回显、不写日志 */
  private memoryToken: string | null = null

  constructor(opts: TmdbOptions = {}) {
    this.dir = opts.dir ?? join(homedir(), TMDB_DIR_NAME)
    this.file = join(this.dir, TMDB_FILE)
    this.bak = `${this.file}.bak`
    this.injected = opts.cipher
  }

  getStatus(): TmdbStatus {
    this.ensureLoaded()
    const configured = this.memoryToken !== null
    return { configured, persisted: configured && this.storedToken !== null }
  }

  /** 内部请求用：读取明文令牌，不对外暴露 */
  getToken(): string | null {
    this.ensureLoaded()
    return this.memoryToken
  }

  update(patch: { token?: unknown }): TmdbStatus {
    if (patch.token === undefined || typeof patch.token !== 'string') {
      throw new TmdbValidationError('token 必须是字符串')
    }
    const trimmed = patch.token.trim()
    if (trimmed === '') throw new TmdbValidationError('TMDB 读访问令牌不能为空')

    this.ensureLoaded()
    const prev = { storedToken: this.storedToken, memoryToken: this.memoryToken }
    this.applyToken(trimmed)
    try {
      this.persist()
    } catch (err) {
      this.storedToken = prev.storedToken
      this.memoryToken = prev.memoryToken
      throw err
    }
    return this.getStatus()
  }

  clearKey(): TmdbStatus {
    this.ensureLoaded()
    const prev = { storedToken: this.storedToken, memoryToken: this.memoryToken }
    this.storedToken = null
    this.memoryToken = null
    try {
      this.persist()
    } catch (err) {
      this.storedToken = prev.storedToken
      this.memoryToken = prev.memoryToken
      throw err
    }
    return this.getStatus()
  }

  private ensureLoaded(): void {
    if (this.loaded) return
    this.loaded = true
    this.load()
  }

  private load(): void {
    const primary = readJsonFile(this.file)
    if (primary.ok) {
      const state = parseStored(primary.value)
      if (state !== null) {
        this.storedToken = state.token
        this.memoryToken = this.decryptToken(state.token)
        return
      }
      this.fallbackToDefaultsWithBak()
      return
    }
    if (primary.reason === 'invalid') this.fallbackToDefaultsWithBak()
  }

  private fallbackToDefaultsWithBak(): void {
    try {
      if (existsSync(this.file)) renameSync(this.file, this.bak)
      mkdirSync(this.dir, { recursive: true })
      atomicWriteJson(this.file, this.defaultFile())
    } catch {
      // 回退默认值优先，磁盘异常不阻断进程
    }
    this.storedToken = null
    this.memoryToken = null
  }

  private defaultFile(): TmdbFile {
    return { version: 1, token: null }
  }

  private applyToken(plain: string): void {
    const cipher = this.cipher()
    if (cipher === null) {
      this.storedToken = null
      this.memoryToken = plain
      return
    }
    this.storedToken = { encoding: 'safeStorage', value: cipher.encryptString(plain).toString('base64') }
    this.memoryToken = plain
  }

  private decryptToken(token: StoredToken | null): string | null {
    if (token === null) return null
    const cipher = this.cipher()
    if (cipher === null) return null
    try {
      const plain = cipher.decryptString(Buffer.from(token.value, 'base64'))
      return plain === '' ? null : plain
    } catch {
      return null
    }
  }

  private persist(): void {
    mkdirSync(this.dir, { recursive: true })
    const payload: TmdbFile = { version: 1, token: this.storedToken }
    atomicWriteJson(this.file, payload)
  }

  private cipher(): SafeStorageLike | null {
    if (this.injected !== undefined) {
      return this.injected !== null && this.injected.isEncryptionAvailable() ? this.injected : null
    }
    const native = electronSafeStorage()
    return native !== null && native.isEncryptionAvailable() ? native : null
  }
}

function parseStored(value: unknown): { token: StoredToken | null } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  let token: StoredToken | null = null
  const rawToken = raw.token
  if (rawToken && typeof rawToken === 'object' && !Array.isArray(rawToken)) {
    const t = rawToken as Record<string, unknown>
    if (t.encoding === 'safeStorage' && typeof t.value === 'string' && t.value !== '') {
      token = { encoding: 'safeStorage', value: t.value }
    }
  }
  return { token }
}
