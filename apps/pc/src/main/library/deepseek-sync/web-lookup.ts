import { normalizeTitle } from '../identity.ts'
import type { DetailKind, WebCandidate } from './prompts.ts'

export interface WebLookupInput {
  name: string
  year: number | null
  kind: DetailKind
  season?: number | null
  episode?: number | null
  signal?: AbortSignal
}

export type WebLookup = (input: WebLookupInput) => Promise<WebCandidate[]>

export interface WebLookupOptions {
  /** TMDB 读访问令牌；未配置时只查豆瓣 */
  getTmdbToken?: () => string | null
  fetch?: typeof fetch
  timeoutMs?: number
}

const DOUBAN_SUGGEST_URL = 'https://movie.douban.com/j/subject_suggest?q='
const TMDB_API_BASE = 'https://api.themoviedb.org/3'
const DEFAULT_TIMEOUT_MS = 5000
const WEB_LOOKUP_KINDS = new Set<DetailKind>(['movie', 'tvseries', 'shortVideo'])

const toYear = (raw: unknown): number | null => {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1900) return raw
  if (typeof raw !== 'string') return null
  const m = /((?:19|20)\d{2})/.exec(raw)
  return m ? Number(m[1]) : null
}

const toPositiveInt = (raw: unknown): number | null => {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return raw
  if (typeof raw !== 'string') return null
  const n = Number(raw.trim())
  return Number.isInteger(n) && n > 0 ? n : null
}

const cleanText = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null
  const t = raw.trim()
  return t === '' ? null : t
}

async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<unknown | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal })
    if (!res.ok) return null
    return (await res.json()) as unknown
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** 豆瓣联想接口：中文片名最稳，返回标题、年份、集数与条目 URL */
export async function searchDoubanSuggest(
  query: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<WebCandidate[]> {
  const q = query.trim()
  if (q === '') return []
  const data = await fetchJson(
    fetchImpl,
    `${DOUBAN_SUGGEST_URL}${encodeURIComponent(q)}`,
    { method: 'GET', headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 Keeper/1.0' } },
    signal,
    timeoutMs,
  )
  if (!Array.isArray(data)) return []
  const out: WebCandidate[] = []
  for (const entry of data) {
    if (entry === null || typeof entry !== 'object') continue
    const obj = entry as Record<string, unknown>
    const title = cleanText(obj.title) ?? cleanText(obj.sub_title)
    if (title === null) continue
    const episodeCount = toPositiveInt(obj.episode)
    const url = cleanText(obj.url)
    const rawId =
      typeof obj.id === 'number' || typeof obj.id === 'string' ? String(obj.id).trim() : ''
    const subjectId = rawId !== '' ? rawId : (/\/subject\/(\d+)/.exec(url ?? '')?.[1] ?? undefined)
    out.push({
      title,
      foreignName: null,
      year: toYear(obj.year),
      // 豆瓣 suggest 的 type 字段不可靠，带集数按剧集处理
      type: episodeCount !== null ? 'tvseries' : 'movie',
      overview: null,
      source: 'douban',
      episodeCount,
      ...(subjectId !== undefined && subjectId !== '' ? { subjectId } : {}),
    })
  }
  return out
}

/** TMDB Search API：已配置读访问令牌时作为第二来源（国际作品 / 备用） */
export async function searchTmdb(
  query: string,
  year: number | null,
  kind: DetailKind,
  token: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<WebCandidate[]> {
  const q = query.trim()
  if (q === '' || token.trim() === '') return []
  const endpoint = kind === 'tvseries' ? 'tv' : 'movie'
  const params = new URLSearchParams({ query: q, language: 'zh-CN', include_adult: 'false' })
  if (year !== null) {
    if (endpoint === 'tv') params.set('first_air_date_year', String(year))
    else params.set('year', String(year))
  }
  const data = await fetchJson(
    fetchImpl,
    `${TMDB_API_BASE}/search/${endpoint}?${params.toString()}`,
    {
      method: 'GET',
      headers: { accept: 'application/json', authorization: `Bearer ${token.trim()}` },
    },
    signal,
    timeoutMs,
  )
  if (data === null || typeof data !== 'object') return []
  const results = (data as { results?: unknown }).results
  if (!Array.isArray(results)) return []
  const out: WebCandidate[] = []
  for (const entry of results.slice(0, 8)) {
    if (entry === null || typeof entry !== 'object') continue
    const obj = entry as Record<string, unknown>
    const title = cleanText(obj.name) ?? cleanText(obj.title)
    if (title === null) continue
    const date = cleanText(obj.first_air_date) ?? cleanText(obj.release_date)
    out.push({
      title,
      foreignName: cleanText(obj.original_name) ?? cleanText(obj.original_title),
      year: toYear(date),
      type: kind === 'shortVideo' ? 'shortVideo' : kind,
      overview: cleanText(obj.overview),
      source: 'tmdb',
      episodeCount: null,
    })
  }
  return out
}

/** 抓豆瓣移动端条目详情：简介、导演、演员、类型、别名、海报等真实资料 */
export async function fetchDoubanSubjectDetail(
  subjectId: string,
  kind: DetailKind,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Partial<WebCandidate> | null> {
  const path = kind === 'movie' || kind === 'shortVideo' ? 'movie' : 'tv'
  const url = `https://m.douban.com/rexxar/api/v2/${path}/${encodeURIComponent(subjectId)}`
  const data = await fetchJson(
    fetchImpl,
    url,
    {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
        referer: `https://m.douban.com/${path}/subject/${encodeURIComponent(subjectId)}/`,
      },
    },
    signal,
    timeoutMs,
  )
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null
  const obj = data as Record<string, unknown>
  const namesOf = (value: unknown): string[] => {
    if (!Array.isArray(value)) return []
    return value
      .map((entry) => {
        if (entry !== null && typeof entry === 'object') return cleanText((entry as Record<string, unknown>).name)
        return cleanText(entry)
      })
      .filter((name): name is string => name !== null)
  }
  const stringsOf = (value: unknown): string[] => {
    if (!Array.isArray(value)) return []
    return value.map(cleanText).filter((item): item is string => item !== null)
  }
  const detail: Partial<WebCandidate> = {}
  const title = cleanText(obj.title)
  if (title !== null) detail.title = title
  const originalTitle = cleanText(obj.original_title)
  if (originalTitle !== null) detail.foreignName = originalTitle
  const pubdate = stringsOf(obj.pubdate)[0] ?? null
  const year = toYear(obj.year) ?? toYear(pubdate)
  if (year !== null) detail.year = year
  const intro = cleanText(obj.intro)
  if (intro !== null) detail.overview = intro
  const directors = namesOf(obj.directors)
  if (directors.length > 0) detail.directors = directors
  const cast = namesOf(obj.actors)
  if (cast.length > 0) detail.cast = cast
  const tags = stringsOf(obj.genres)
  if (tags.length > 0) detail.tags = tags
  const aka = stringsOf(obj.aka)
  if (aka.length > 0) detail.aka = aka
  const pic = obj.pic !== null && typeof obj.pic === 'object' ? (obj.pic as Record<string, unknown>) : null
  const poster = cleanText(obj.cover_url) ?? cleanText(pic?.normal) ?? cleanText(pic?.large)
  if (poster !== null) detail.poster = poster
  if (pubdate !== null) detail.pubdate = pubdate
  const episodesCount = toPositiveInt(obj.episodes_count)
  if (episodesCount !== null) detail.episodeCount = episodesCount
  if (obj.subtype === 'tv' || episodesCount !== null) detail.type = 'tvseries'
  return detail
}

function mergeCandidates(kind: DetailKind, lists: WebCandidate[][]): WebCandidate[] {
  const typeMatches = (c: WebCandidate): boolean => {
    if (kind === 'movie') return c.type === 'movie'
    if (kind === 'tvseries') return c.type === 'tvseries'
    return true
  }
  const seen = new Set<string>()
  const merged: WebCandidate[] = []
  for (const c of lists.flat()) {
    const key = `${normalizeTitle(c.title)}|${c.year ?? ''}|${c.type}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(c)
  }
  return merged.slice(0, 8).sort((a, b) => {
    const score = (c: WebCandidate): number => {
      let n = 0
      if (typeMatches(c)) n += 20
      if (c.source === 'douban') n += 5
      if (c.year !== null) n += 1
      return n
    }
    return score(b) - score(a)
  })
}

/**
 * 联网查候选：豆瓣联想 + 条目详情优先，TMDB 备用；两者都查不到时返回空数组，由上层回退到模型自身知识。
 * 单集（kind=episode）也复用所属剧集的豆瓣资料，让模型有真实资料可补全单集。
 */
export function createWebLookup(opts: WebLookupOptions = {}): WebLookup {
  const fetchImpl = opts.fetch ?? fetch
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const cache = new Map<string, Promise<WebCandidate[]>>()
  return async (input: WebLookupInput): Promise<WebCandidate[]> => {
    const isEpisode = input.kind === 'episode'
    if (!isEpisode && !WEB_LOOKUP_KINDS.has(input.kind)) return []
    const searchKind: DetailKind = isEpisode ? 'tvseries' : input.kind
    const cacheKey = `${searchKind}|${input.name.trim().toLowerCase()}|${input.year ?? ''}`
    const cached = cache.get(cacheKey)
    if (cached !== undefined) return cached
    const task = (async (): Promise<WebCandidate[]> => {
      const [douban, tmdb] = await Promise.all([
        searchDoubanSuggest(input.name, fetchImpl, input.signal, timeoutMs),
        (async () => {
          const token = opts.getTmdbToken?.() ?? ''
          if (token.trim() === '') return []
          return searchTmdb(input.name, input.year, searchKind, token, fetchImpl, input.signal, timeoutMs)
        })(),
      ])
      const combined = mergeCandidates(searchKind, [douban, tmdb])
      // 给前几个豆瓣候选补条目详情（简介/导演/演员/类型/别名/海报）
      const enriched = await Promise.all(
        combined.map(async (candidate, index) => {
          if (candidate.source !== 'douban' || candidate.subjectId === undefined || index >= 3) return candidate
          const detail = await fetchDoubanSubjectDetail(candidate.subjectId, searchKind, fetchImpl, input.signal, timeoutMs)
          if (detail === null) return candidate
          return {
            ...candidate,
            ...detail,
            title: detail.title ?? candidate.title,
            type: detail.type ?? candidate.type,
            source: candidate.source,
            subjectId: candidate.subjectId,
          }
        }),
      )
      if (input.year === null || enriched.length === 0) return enriched
      // 年份线索只做排序偏好：优先同年的候选，但不丢弃其他同名作品
      return [...enriched].sort((a, b) => Number(b.year === input.year) - Number(a.year === input.year))
    })()
    cache.set(cacheKey, task)
    return task
  }
}
