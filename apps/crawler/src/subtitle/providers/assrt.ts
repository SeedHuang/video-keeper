import type { SidecarLogger } from '../../http/types.ts'
import {
  ProviderError,
  redactSecret,
  type ProviderFetch,
  type ProviderQuota,
  type ProviderResponse,
  type SubtitleCandidate,
  type SubtitleDetail,
  type SubtitlePayload,
  type SubtitleProvider,
  type SubtitleQuery,
} from '../provider.ts'

export const ASSRT_BASE_URL = 'https://api.assrt.net'
/** 5 次/分钟（走 `crawler/index.md:331` 的约定，不是官方文档的 20） */
export const ASSRT_LIMIT_PER_MIN = 5
export const ASSRT_WINDOW_MS = 60000
export const ASSRT_LANGUAGES = ['zh', 'chs', 'cht', 'en', 'ja']

export interface AssrtOptions {
  token: string
  fetch: ProviderFetch
  logger?: SidecarLogger
  baseUrl?: string
  languages?: string[]
}

const LANG_BY_DESC: [string, string][] = [
  ['简', 'chs'],
  ['繁', 'cht'],
  ['英', 'en'],
  ['日', 'ja'],
]

/** 片名 + 年份拼成检索词；年份缺省时只发片名 */
export function assrtQueryText(query: SubtitleQuery): string {
  const title = query.title.trim()
  return query.year === undefined || query.year === null ? title : `${title} ${query.year}`
}

function textOf(raw: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = raw[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return null
}

/** assrt 的 id / fileid 有时是数字，统一转字符串 */
function scalarOf(raw: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = raw[key]
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return null
}

function langOf(raw: Record<string, unknown>): string | null {
  const desc = typeof raw.langdesc === 'string' ? raw.langdesc : ''
  for (const [needle, lang] of LANG_BY_DESC) {
    if (desc.includes(needle)) return lang
  }
  const lang = typeof raw.lang === 'string' ? raw.lang.trim().toLowerCase() : ''
  return lang === '' ? null : lang
}

function asRows(sub: unknown): Record<string, unknown>[] {
  const list = Array.isArray(sub) ? sub : typeof sub === 'object' && sub !== null ? (sub as Record<string, unknown>).subs : undefined
  if (!Array.isArray(list)) return []
  return list.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
}

/** 只有看得见扩展名才当文件名（下载 API 的 path 本身不带扩展名） */
function fileNameOf(url: string): string | null {
  try {
    const base = new URL(url).pathname.split('/').filter(Boolean).pop() ?? ''
    return /\.\w+$/.test(base) ? decodeURIComponent(base) : null
  } catch {
    return null
  }
}

const NO_TOKEN = '未配置 assrt token，字幕能力禁用'

export class AssrtProvider implements SubtitleProvider {
  readonly needsToken = true
  readonly limitPerMin = ASSRT_LIMIT_PER_MIN
  readonly quota: ProviderQuota = { limitPerMin: ASSRT_LIMIT_PER_MIN, windowMs: ASSRT_WINDOW_MS }
  readonly languages: string[]

  private readonly token: string
  private readonly fetchImpl: ProviderFetch
  private readonly logger: SidecarLogger | undefined
  private readonly baseUrl: string

  constructor(options: AssrtOptions) {
    this.token = options.token
    this.fetchImpl = options.fetch
    this.logger = options.logger
    this.baseUrl = (options.baseUrl ?? ASSRT_BASE_URL).replace(/\/+$/, '')
    this.languages = options.languages ?? ASSRT_LANGUAGES
  }

  async search(query: SubtitleQuery): Promise<SubtitleCandidate[]> {
    const url = this.url('/v1/sub/search', { q: assrtQueryText(query) })
    const body = await this.getJson(url, 'search')
    return asRows(body.sub).map((raw) => this.candidate(raw))
  }

  async detail(providerSubId: string): Promise<SubtitleDetail> {
    const url = this.url('/v1/sub/detail', { id: providerSubId })
    const body = await this.getJson(url, 'detail')
    const raw = asRows(body.sub)[0]
    if (raw === undefined) throw new ProviderError('no_match', `assrt 详情为空：${providerSubId}`)
    const fileId = scalarOf(raw, 'fileid', 'file_id') ?? providerSubId
    // 下载地址不带 token：token 只在真正发请求时由 `withToken` 补（S-44）
    return { ...this.candidate(raw), downloadUrl: `${this.baseUrl}/v1/sub/download?fileid=${encodeURIComponent(fileId)}` }
  }

  async download(downloadUrl: string): Promise<SubtitlePayload> {
    const url = this.withToken(downloadUrl)
    const res = await this.request(url, 'download')
    const bytes = res.bytes === undefined ? new Uint8Array(Buffer.from(await res.text(), 'utf8')) : await res.bytes()
    if (bytes.byteLength === 0) throw new ProviderError('bad_response', 'assrt 下载内容为空')
    return { bytes, fileName: fileNameOf(downloadUrl) }
  }

  private url(path: string, params: Record<string, string>): string {
    if (this.token === '') throw new ProviderError('auth', NO_TOKEN)
    const search = new URLSearchParams(params)
    search.set('token', this.token)
    return `${this.baseUrl}${path}?${search.toString()}`
  }

  private withToken(url: string): string {
    if (this.token === '') throw new ProviderError('auth', NO_TOKEN)
    const parsed = new URL(url)
    if (!parsed.searchParams.has('token')) parsed.searchParams.set('token', this.token)
    return parsed.toString()
  }

  private async request(url: string, op: string): Promise<ProviderResponse> {
    this.logger?.info('subtitle provider request', { provider: 'assrt', op, url: redactSecret(url) })
    let res: ProviderResponse
    try {
      res = await this.fetchImpl(url)
    } catch {
      throw new ProviderError('network', `assrt ${op} 网络错误`)
    }
    if (res.status === 401 || res.status === 403) {
      throw new ProviderError('auth', `assrt ${op} 凭证无效（${res.status}）`, { status: res.status })
    }
    if (res.status === 429) throw new ProviderError('quota', 'assrt 请求过于频繁', { status: 429 })
    if (res.status >= 500) {
      throw new ProviderError('server', `assrt ${op} 服务不可用（${res.status}）`, { status: res.status })
    }
    if (res.status !== 200) {
      throw new ProviderError('bad_response', `assrt ${op} 返回 ${res.status}`, { status: res.status })
    }
    return res
  }

  private async getJson(url: string, op: string): Promise<Record<string, unknown>> {
    const res = await this.request(url, op)
    const text = await res.text()
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      throw new ProviderError('bad_response', `assrt ${op} 返回非 JSON`)
    }
    if (typeof body !== 'object' || body === null) {
      throw new ProviderError('bad_response', `assrt ${op} 返回结构不对`)
    }
    const obj = body as Record<string, unknown>
    const status = typeof obj.status === 'number' ? obj.status : 0
    if (status === 30900) {
      throw new ProviderError('quota', 'assrt 请求超出频率限制', { upstreamCode: '30900' })
    }
    if (status !== 0) {
      throw new ProviderError('bad_response', `assrt ${op} 返回错误码 ${status}`, { upstreamCode: String(status) })
    }
    return obj
  }

  private candidate(raw: Record<string, unknown>): SubtitleCandidate {
    const id = scalarOf(raw, 'id', 'sub_id', 'provider_sub_id')
    if (id === null) throw new ProviderError('bad_response', 'assrt 候选缺少 id')
    return {
      providerSubId: id,
      title: textOf(raw, 'native_name', 'videoname', 'title') ?? '',
      lang: langOf(raw),
      release: textOf(raw, 'videoname', 'release', 'release_name'),
      fileName: textOf(raw, 'filename', 'video_name', 'videoname'),
      hash: textOf(raw, 'hash', 'filehash', 'moviehash'),
      downloadUrl: textOf(raw, 'url', 'download_url'),
    }
  }
}
