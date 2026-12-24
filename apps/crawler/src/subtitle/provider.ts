/** 字幕 provider 契约：上层只认这七个成员，不认 provider 名（S-44、S-45） */

/** 上游响应只要三件事：状态码、文本、字节；`FetchLike` 结构也兼容 */
export interface ProviderResponse {
  status: number
  text(): Promise<string>
  bytes?(): Promise<Uint8Array>
}

export type ProviderFetch = (url: string) => Promise<ProviderResponse>

export interface SubtitleQuery {
  title: string
  year?: number | null
}

export interface SubtitleCandidate {
  providerSubId: string
  title: string
  /** `zh` / `chs` / `cht` / `en` / `ja`，认不出时 `null` */
  lang: string | null
  release: string | null
  fileName: string | null
  hash: string | null
  downloadUrl: string | null
}

export interface SubtitleDetail extends SubtitleCandidate {
  downloadUrl: string
}

export interface SubtitlePayload {
  bytes: Uint8Array
  fileName: string | null
}

export interface ProviderQuota {
  limitPerMin: number
  windowMs: number
}

export interface SubtitleProvider {
  needsToken: boolean
  limitPerMin: number
  quota: ProviderQuota
  languages: string[]
  search(query: SubtitleQuery): Promise<SubtitleCandidate[]>
  detail(providerSubId: string): Promise<SubtitleDetail>
  download(downloadUrl: string): Promise<SubtitlePayload>
}

/** provider 侧失败分类：队列只按 `kind` 分流，不读上游原文（S-54） */
export type ProviderErrorKind = 'network' | 'auth' | 'quota' | 'server' | 'bad_response' | 'no_match'

export class ProviderError extends Error {
  kind: ProviderErrorKind
  status: number | null
  upstreamCode: string | null

  constructor(
    kind: ProviderErrorKind,
    message: string,
    extra: { status?: number; upstreamCode?: string | null } = {},
  ) {
    super(message)
    this.name = 'ProviderError'
    this.kind = kind
    this.status = extra.status ?? null
    this.upstreamCode = extra.upstreamCode ?? null
  }
}

/** URL 进日志前抹掉 token（S-06） */
export function redactSecret(url: string): string {
  return url.replace(/([?&]token=)[^&]*/gi, '$1***')
}

/** 队列侧唯一入口：只按方法名分派，不按 provider 名分叉（S-45） */
export async function providerSearch(
  provider: SubtitleProvider,
  query: SubtitleQuery,
): Promise<SubtitleCandidate[]> {
  return provider.search(query)
}

export async function providerDetail(provider: SubtitleProvider, providerSubId: string): Promise<SubtitleDetail> {
  return provider.detail(providerSubId)
}

export async function providerDownload(provider: SubtitleProvider, downloadUrl: string): Promise<SubtitlePayload> {
  return provider.download(downloadUrl)
}

/** 能力自声明缺项即视为不可用（S-44） */
export function declaresCapabilities(provider: SubtitleProvider): boolean {
  return (
    typeof provider.needsToken === 'boolean' &&
    typeof provider.limitPerMin === 'number' &&
    provider.limitPerMin > 0 &&
    typeof provider.quota === 'object' &&
    provider.quota !== null &&
    provider.quota.limitPerMin > 0 &&
    provider.quota.windowMs > 0 &&
    Array.isArray(provider.languages) &&
    provider.languages.length > 0
  )
}
