import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { electronSafeStorage, type SafeStorageLike } from '../crawler/secrets.ts'
import { atomicWriteJson, readJsonFile } from './atomic-json.ts'

/** DeepSeek 配置固定落用户目录，不走 `KEEPER_DATA_DIR`（不新增环境变量） */
export const DEEPSEEK_DIR_NAME = '.Keeper'
export const DEEPSEEK_FILE = 'deepseek.json'
export const DEFAULT_DEEPSEEK = { model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' }

/** 无 Key 时由路由层返回 400 的错误码；不进连通测试结果的 kind */
export const DEEPSEEK_NOT_CONFIGURED = 'not_configured'

const TEST_TIMEOUT_MS = 10_000

export interface DeepSeekStatus {
  configured: boolean
  persisted: boolean
  model: string
  baseUrl: string
  defaults: { model: string; baseUrl: string }
}

export interface DeepSeekOptions {
  dir?: string
  /** 可注入：单测用假加密器，避免依赖 Electron 运行时；`null` 表示加密不可用 */
  cipher?: SafeStorageLike | null
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export type DeepSeekTestResult =
  | { ok: true; latencyMs: number }
  | { ok: false; kind: 'unauthorized' | 'http' | 'timeout' | 'network'; status?: number; message: string }

export type ChatJsonOutcome =
  | { ok: true; content: string; finishReason: string }
  | { ok: false; kind: 'not_configured' }
  | { ok: false; kind: 'unauthorized'; status: number }
  | { ok: false; kind: 'rate_limited'; status: number; retryAfterMs: number | null }
  | { ok: false; kind: 'http'; status: number }
  | { ok: false; kind: 'network' | 'timeout' | 'cancelled'; message: string }

export interface ChatJsonOptions {
  messages: Array<{ role: 'system' | 'user'; content: string }>
  maxTokens: number
  signal?: AbortSignal
  timeoutMs?: number
}

export interface DeepSeekWebSearchItem {
  title: string
  url: string
  snippet: string
  summary: string
  content: string
  date: string | null
  siteName: string | null
}

export type DeepSeekWebSearchOutcome =
  | { ok: true; results: DeepSeekWebSearchItem[] }
  | {
      ok: false
      kind: 'not_configured' | 'unauthorized' | 'rate_limited' | 'http' | 'network' | 'timeout' | 'cancelled'
      status?: number
    }

export interface DeepSeekWebSearchOptions {
  query: string
  count?: number
  needContent?: boolean
  signal?: AbortSignal
  timeoutMs?: number
}

/** Retry-After 支持秒数或 HTTP 日期；非法返回 null */
export function parseRetryAfter(value: string | null): number | null {
  if (value === null) return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const at = Date.parse(trimmed)
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now())
}

export class DeepSeekValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DeepSeekValidationError'
  }
}

interface StoredKey {
  encoding: 'safeStorage'
  value: string
}

interface DeepSeekFile {
  version: 1
  model: string
  baseUrl: string
  key: StoredKey | null
}

function stripTrailingSlash(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function classifyHttpFailure(status: number): DeepSeekTestResult {
  if (status === 401 || status === 403) {
    return { ok: false, kind: 'unauthorized', status, message: 'API Key 无效或无权限' }
  }
  if (status === 429) {
    return { ok: false, kind: 'http', status, message: '请求被限流，请稍后重试' }
  }
  return { ok: false, kind: 'http', status, message: `上游返回 ${status}，请稍后重试` }
}

function parseStored(value: unknown): { model: string; baseUrl: string; key: StoredKey | null } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const model =
    typeof raw.model === 'string' && raw.model.trim() !== '' ? raw.model.trim() : DEFAULT_DEEPSEEK.model
  let baseUrl = DEFAULT_DEEPSEEK.baseUrl
  if (typeof raw.baseUrl === 'string') {
    const normalized = stripTrailingSlash(raw.baseUrl)
    if (isHttpUrl(normalized)) baseUrl = normalized
  }
  let key: StoredKey | null = null
  const rawKey = raw.key
  if (rawKey && typeof rawKey === 'object' && !Array.isArray(rawKey)) {
    const k = rawKey as Record<string, unknown>
    if (k.encoding === 'safeStorage' && typeof k.value === 'string' && k.value !== '') {
      key = { encoding: 'safeStorage', value: k.value }
    }
  }
  return { model, baseUrl, key }
}

export class DeepSeekConfig {
  readonly dir: string
  readonly file: string
  private readonly bak: string
  private readonly injected: SafeStorageLike | null | undefined
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private loaded = false
  private model: string = DEFAULT_DEEPSEEK.model
  private baseUrl: string = DEFAULT_DEEPSEEK.baseUrl
  /** 落盘密文（`safeStorage` 结果的 base64）；`null` 表示磁盘上没有可用 Key */
  private storedKey: StoredKey | null = null
  /** 明文 Key 只驻本进程内存，不进落盘对象、响应与日志 */
  private memoryKey: string | null = null

  constructor(opts: DeepSeekOptions = {}) {
    this.dir = opts.dir ?? join(homedir(), DEEPSEEK_DIR_NAME)
    this.file = join(this.dir, DEEPSEEK_FILE)
    this.bak = `${this.file}.bak`
    this.injected = opts.cipher
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch
    this.timeoutMs = opts.timeoutMs ?? TEST_TIMEOUT_MS
  }

  getStatus(): DeepSeekStatus {
    this.ensureLoaded()
    const configured = this.memoryKey !== null
    return {
      configured,
      persisted: configured && this.storedKey !== null,
      model: this.model,
      baseUrl: this.baseUrl,
      defaults: { ...DEFAULT_DEEPSEEK },
    }
  }

  update(patch: { model?: unknown; baseUrl?: unknown; apiKey?: unknown }): DeepSeekStatus {
    let nextModel: string | undefined
    if (patch.model !== undefined) {
      if (typeof patch.model !== 'string' || patch.model.trim() === '') {
        throw new DeepSeekValidationError('model 不能为空')
      }
      nextModel = patch.model.trim()
    }
    let nextBaseUrl: string | undefined
    if (patch.baseUrl !== undefined) {
      if (typeof patch.baseUrl !== 'string') {
        throw new DeepSeekValidationError('baseUrl 必须是 http 或 https 地址')
      }
      const normalized = stripTrailingSlash(patch.baseUrl)
      if (!isHttpUrl(normalized)) {
        throw new DeepSeekValidationError('baseUrl 必须是 http 或 https 地址')
      }
      nextBaseUrl = normalized
    }
    let nextApiKey: string | undefined
    if (patch.apiKey !== undefined) {
      if (typeof patch.apiKey !== 'string') {
        throw new DeepSeekValidationError('apiKey 必须是字符串')
      }
      const trimmed = patch.apiKey.trim()
      if (trimmed !== '') nextApiKey = trimmed
    }

    this.ensureLoaded()
    const prev = { model: this.model, baseUrl: this.baseUrl, storedKey: this.storedKey, memoryKey: this.memoryKey }
    if (nextModel !== undefined) this.model = nextModel
    if (nextBaseUrl !== undefined) this.baseUrl = nextBaseUrl
    if (nextApiKey !== undefined) this.applyKey(nextApiKey)
    try {
      this.persist()
    } catch (err) {
      this.model = prev.model
      this.baseUrl = prev.baseUrl
      this.storedKey = prev.storedKey
      this.memoryKey = prev.memoryKey
      throw err
    }
    return this.getStatus()
  }

  clearKey(): DeepSeekStatus {
    this.ensureLoaded()
    const prev = { storedKey: this.storedKey, memoryKey: this.memoryKey }
    this.storedKey = null
    this.memoryKey = null
    try {
      this.persist()
    } catch (err) {
      this.storedKey = prev.storedKey
      this.memoryKey = prev.memoryKey
      throw err
    }
    return this.getStatus()
  }

  async test(): Promise<DeepSeekTestResult> {
    this.ensureLoaded()
    const key = this.memoryKey
    if (key === null) {
      throw new DeepSeekValidationError('尚未配置 DeepSeek API Key')
    }
    const startedAt = Date.now()
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(this.timeoutMs),
      })
      const latencyMs = Math.max(0, Date.now() - startedAt)
      if (res.ok) return { ok: true, latencyMs }
      return classifyHttpFailure(res.status)
    } catch (err) {
      const name = err instanceof Error ? err.name : ''
      if (name === 'TimeoutError' || name === 'AbortError') {
        return { ok: false, kind: 'timeout', message: '连接超时，请检查网络或 Base URL 后重试' }
      }
      return { ok: false, kind: 'network', message: '网络不可达，请检查网络或 Base URL' }
    }
  }

  /** 内部 chat 调用：Key 只在本方法内使用，返回值与错误文案永不携带 Key */
  async chatJson(opts: ChatJsonOptions): Promise<ChatJsonOutcome> {
    this.ensureLoaded()
    const key = this.memoryKey
    if (key === null) return { ok: false, kind: 'not_configured' }
    const timeoutSignal = AbortSignal.timeout(opts.timeoutMs ?? 60_000)
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeoutSignal]) : timeoutSignal
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages: opts.messages,
          max_tokens: opts.maxTokens,
          temperature: 0,
          response_format: { type: 'json_object' },
          stream: false,
        }),
        signal,
      })
      if (res.status === 401 || res.status === 403) return { ok: false, kind: 'unauthorized', status: res.status }
      if (res.status === 429) {
        return { ok: false, kind: 'rate_limited', status: 429, retryAfterMs: parseRetryAfter(res.headers.get('retry-after')) }
      }
      if (!res.ok) return { ok: false, kind: 'http', status: res.status }
      const body = (await res.json().catch(() => null)) as
        | { choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }> }
        | null
      const choice = body?.choices?.[0]
      if (!choice || typeof choice.message?.content !== 'string') return { ok: false, kind: 'http', status: res.status }
      return {
        ok: true,
        content: choice.message.content,
        finishReason: typeof choice.finish_reason === 'string' ? choice.finish_reason : 'stop',
      }
    } catch (err) {
      if (opts.signal?.aborted) return { ok: false, kind: 'cancelled', message: '已取消' }
      const name = err instanceof Error ? err.name : ''
      if (timeoutSignal.aborted || name === 'TimeoutError' || name === 'AbortError') {
        return { ok: false, kind: 'timeout', message: '请求超时' }
      }
      return { ok: false, kind: 'network', message: '网络不可达' }
    }
  }

  /** 官方网页搜索接口：`POST {baseUrl}/v1/tools/search`，Key 只在本方法内使用 */
  async searchWeb(opts: DeepSeekWebSearchOptions): Promise<DeepSeekWebSearchOutcome> {
    this.ensureLoaded()
    const key = this.memoryKey
    if (key === null) return { ok: false, kind: 'not_configured' }
    const query = opts.query.trim()
    if (query === '') return { ok: true, results: [] }
    const timeoutSignal = AbortSignal.timeout(opts.timeoutMs ?? 30_000)
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeoutSignal]) : timeoutSignal
    const base = this.baseUrl.endsWith('/v1') ? this.baseUrl : `${this.baseUrl}/v1`
    try {
      const res = await this.fetchImpl(`${base}/tools/search`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          query,
          count: opts.count ?? 5,
          need_content: opts.needContent ?? false,
        }),
        signal,
      })
      if (res.status === 401 || res.status === 403) return { ok: false, kind: 'unauthorized', status: res.status }
      if (res.status === 429) return { ok: false, kind: 'rate_limited', status: 429 }
      if (!res.ok) return { ok: false, kind: 'http', status: res.status }
      const body = (await res.json().catch(() => null)) as { results?: unknown } | null
      const raw = Array.isArray(body?.results) ? body.results : []
      const asText = (value: unknown): string => (typeof value === 'string' ? value : '')
      const results: DeepSeekWebSearchItem[] = []
      for (const entry of raw) {
        if (entry === null || typeof entry !== 'object') continue
        const obj = entry as Record<string, unknown>
        const title = asText(obj.title).trim()
        const url = asText(obj.url).trim()
        if (title === '' && url === '') continue
        results.push({
          title,
          url,
          snippet: asText(obj.snippet),
          summary: asText(obj.summary),
          content: asText(obj.content),
          date: typeof obj.date === 'string' ? obj.date : null,
          siteName: typeof obj.site_name === 'string' ? obj.site_name : null,
        })
      }
      return { ok: true, results }
    } catch (err) {
      if (opts.signal?.aborted) return { ok: false, kind: 'cancelled' }
      const name = err instanceof Error ? err.name : ''
      if (timeoutSignal.aborted || name === 'TimeoutError' || name === 'AbortError') {
        return { ok: false, kind: 'timeout' }
      }
      return { ok: false, kind: 'network' }
    }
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
        this.model = state.model
        this.baseUrl = state.baseUrl
        this.storedKey = state.key
        this.memoryKey = this.decryptKey(state.key)
        return
      }
      this.fallbackToDefaultsWithBak()
      return
    }
    if (primary.reason === 'invalid') this.fallbackToDefaultsWithBak()
  }

  /** 损坏文件改名 `.bak` 保留原样，再原子写回默认值；不因备份 / 重写失败而崩 */
  private fallbackToDefaultsWithBak(): void {
    try {
      if (existsSync(this.file)) renameSync(this.file, this.bak)
      mkdirSync(this.dir, { recursive: true })
      atomicWriteJson(this.file, this.defaultFile())
    } catch {
      // 回退默认值优先，磁盘异常不阻断进程
    }
    this.model = DEFAULT_DEEPSEEK.model
    this.baseUrl = DEFAULT_DEEPSEEK.baseUrl
    this.storedKey = null
    this.memoryKey = null
  }

  private defaultFile(): DeepSeekFile {
    return {
      version: 1,
      model: DEFAULT_DEEPSEEK.model,
      baseUrl: DEFAULT_DEEPSEEK.baseUrl,
      key: null,
    }
  }

  private applyKey(plain: string): void {
    const cipher = this.cipher()
    if (cipher === null) {
      this.storedKey = null
      this.memoryKey = plain
      return
    }
    this.storedKey = { encoding: 'safeStorage', value: cipher.encryptString(plain).toString('base64') }
    this.memoryKey = plain
  }

  private decryptKey(key: StoredKey | null): string | null {
    if (key === null) return null
    const cipher = this.cipher()
    if (cipher === null) return null
    try {
      const plain = cipher.decryptString(Buffer.from(key.value, 'base64'))
      return plain === '' ? null : plain
    } catch {
      return null
    }
  }

  private persist(): void {
    mkdirSync(this.dir, { recursive: true })
    const payload: DeepSeekFile = {
      version: 1,
      model: this.model,
      baseUrl: this.baseUrl,
      key: this.storedKey,
    }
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
