import { readdirSync } from 'node:fs'
import { join } from 'node:path'

export type CoverSource = 'local' | 'itunes' | 'musicbrainz' | 'kugou' | 'tmdb' | 'douban'

export interface CoverCandidate {
  source: CoverSource
  /** 远程图片地址；本地文件用 path 或 bytes 提供 */
  url?: string
  path?: string
  bytes?: Buffer
  ext?: string
}

export interface CoverQuery {
  title: string
  kind: string
  artists: string[]
  album: string | null
  /** 本地物料所在目录（绝对路径） */
  localDirs: string[]
  year?: number | null
  /** 外文名（TMDB 搜索备用关键词） */
  foreignTitle?: string | null
}

export const COVER_USER_AGENT = 'video-keeper/1.0 (local media library cover resolver)'

const LOCAL_IMAGE_NAMES = new Set([
  'cover.jpg',
  'cover.jpeg',
  'cover.png',
  'cover.webp',
  'folder.jpg',
  'folder.jpeg',
  'folder.png',
  'folder.webp',
  'albumart.jpg',
  'albumart.jpeg',
  'albumart.png',
  'albumart.webp',
  'poster.jpg',
  'poster.jpeg',
  'poster.png',
  'poster.webp',
])

/** 归一化用于标题/歌手匹配的文本：全半角、大小写、括号与分隔符弱化（保留括号内版本信息用于区分） */
export function normalizeCoverText(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[（()）【[\]】]/g, ' ')
    .replace(/[\s._\-·:：,，。!！?？'"“”‘’/\\|&+]/g, '')
}

function titleScore(target: string, candidate: string, allowPrefix: boolean): number {
  const a = normalizeCoverText(target)
  const b = normalizeCoverText(candidate)
  if (a === '' || b === '') return 0
  if (a === b) return 3
  if (allowPrefix && (b.startsWith(a) || a.startsWith(b))) return 2
  if (b.includes(a) || a.includes(b)) return 1
  return 0
}

function artistScore(artists: string[], candidate: string): number {
  if (artists.length === 0) return 0
  const c = normalizeCoverText(candidate)
  if (c === '') return 0
  let best = 0
  for (const raw of artists) {
    const a = normalizeCoverText(raw)
    if (a === '') continue
    if (c === a) best = Math.max(best, 2)
    else if (c.includes(a) || a.includes(c)) best = Math.max(best, 1)
  }
  return best
}

/** 按目录查同目录封面图文件（cover/folder/albumart/poster 等） */
export function findLocalCoverFile(dirs: string[]): string | null {
  for (const dir of dirs) {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      continue
    }
    const byLower = new Map(names.map((n) => [n.toLowerCase(), n]))
    for (const wanted of LOCAL_IMAGE_NAMES) {
      const actual = byLower.get(wanted)
      if (actual) return join(dir, actual)
    }
  }
  return null
}

/** 酷狗 union_cover 模板：{size} 取 400，并升级为 https */
export function normalizeKugouCoverUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  let url = trimmed.replace('{size}', '400')
  if (url.startsWith('http://')) url = `https://${url.slice(7)}`
  if (!/^https?:\/\//i.test(url)) return null
  return url
}

export interface KugouSearchPayload {
  data?: {
    info?: Array<{
      songname?: unknown
      singername?: unknown
      trans_param?: { union_cover?: unknown } | null
    }>
  }
}

/** 从酷狗搜索响应里按标题/歌手匹配并提取候选封面（精确标题优先、歌手匹配加权） */
export function pickKugouCoverUrls(payload: unknown, title: string, artists: string[]): string[] {
  const info = (payload as KugouSearchPayload | null)?.data?.info
  if (!Array.isArray(info)) return []
  const scored: Array<{ score: number; url: string; order: number }> = []
  info.forEach((raw, order) => {
    if (!raw || typeof raw !== 'object') return
    const songname = typeof raw.songname === 'string' ? raw.songname : ''
    const ts = titleScore(title, songname, true)
    if (ts === 0) return
    const singername = typeof raw.singername === 'string' ? raw.singername : ''
    const as = artistScore(artists, singername)
    const url = normalizeKugouCoverUrl(raw.trans_param?.union_cover)
    if (!url) return
    // 酷狗候选常混入同名翻唱/伴奏；有歌手线索但完全不匹配时降权
    const score = ts * 10 + as * 5 - (artists.length > 0 && as === 0 ? 3 : 0)
    scored.push({ score, url, order })
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  const seen = new Set<string>()
  const urls: string[] = []
  for (const item of scored) {
    if (seen.has(item.url)) continue
    seen.add(item.url)
    urls.push(item.url)
    if (urls.length >= 5) break
  }
  return urls
}

export async function searchKugouCovers(query: CoverQuery, fetchImpl: typeof fetch): Promise<CoverCandidate[]> {
  const title = query.title.trim()
  if (title === '') return []
  const keyword = [title, ...query.artists.slice(0, 1)].filter(Boolean).join(' ')
  const url = `https://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(keyword)}&page=1&pagesize=10&showtype=1`
  const res = await fetchImpl(url, {
    headers: { accept: 'application/json', 'user-agent': COVER_USER_AGENT },
  })
  if (!res.ok) return []
  const payload = await res.json().catch(() => null)
  return pickKugouCoverUrls(payload, title, query.artists).map((coverUrl) => ({ source: 'kugou' as const, url: coverUrl }))
}

export interface ItunesSearchPayload {
  results?: Array<{
    trackName?: unknown
    collectionName?: unknown
    artistName?: unknown
    artworkUrl100?: unknown
  }>
}

/** iTunes artworkUrl100 → 600x600 */
export function upgradeItunesArtwork(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!/^https?:\/\//i.test(trimmed)) return null
  if (!/\/\d+x\d+bb\./.test(trimmed)) return trimmed
  return trimmed.replace(/\/\d+x\d+bb\./, '/600x600bb.')
}

export function pickItunesCoverUrls(payload: unknown, title: string, artists: string[]): string[] {
  const results = (payload as ItunesSearchPayload | null)?.results
  if (!Array.isArray(results)) return []
  const scored: Array<{ score: number; url: string; order: number }> = []
  results.forEach((raw, order) => {
    if (!raw || typeof raw !== 'object') return
    const names = [raw.trackName, raw.collectionName].filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    const ts = Math.max(0, ...names.map((n) => titleScore(title, n, true)))
    if (ts === 0) return
    const artistName = typeof raw.artistName === 'string' ? raw.artistName : ''
    const as = artistScore(artists, artistName)
    const url = upgradeItunesArtwork(raw.artworkUrl100)
    if (!url) return
    const score = ts * 10 + as * 5 - (artists.length > 0 && as === 0 ? 3 : 0)
    scored.push({ score, url, order })
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  const seen = new Set<string>()
  const urls: string[] = []
  for (const item of scored) {
    if (seen.has(item.url)) continue
    seen.add(item.url)
    urls.push(item.url)
    if (urls.length >= 3) break
  }
  return urls
}

export async function searchItunesCovers(query: CoverQuery, fetchImpl: typeof fetch): Promise<CoverCandidate[]> {
  const title = query.title.trim()
  if (title === '') return []
  const term = [title, ...query.artists.slice(0, 1)].filter(Boolean).join(' ')
  const entity = query.kind === 'audiobook' ? 'audiobook' : 'song'
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=${entity}&limit=5`
  const res = await fetchImpl(url, {
    headers: { accept: 'application/json', 'user-agent': COVER_USER_AGENT },
  })
  if (!res.ok) return []
  const payload = await res.json().catch(() => null)
  return pickItunesCoverUrls(payload, title, query.artists).map((coverUrl) => ({ source: 'itunes' as const, url: coverUrl }))
}

export interface MusicBrainzPayload {
  recordings?: Array<{
    score?: unknown
    title?: unknown
    releases?: Array<{ id?: unknown }>
  }>
}

function escapeLucene(value: string): string {
  return value.replace(/[\\"]/g, (m) => `\\${m}`)
}

/** 从 MusicBrainz recording/release 结果生成 Cover Art Archive 封面候选（front-500） */
export function pickMusicBrainzCoverUrls(payload: unknown, title: string): string[] {
  const recordings = (payload as MusicBrainzPayload | null)?.recordings
  if (!Array.isArray(recordings)) return []
  const urls: string[] = []
  const seenRelease = new Set<string>()
  for (const rec of recordings) {
    if (!rec || typeof rec !== 'object') continue
    const recTitle = typeof rec.title === 'string' ? rec.title : ''
    if (recTitle !== '' && titleScore(title, recTitle, false) === 0) continue
    const score = typeof rec.score === 'number' ? rec.score : 0
    if (score > 0 && score < 60) continue
    const releases = rec.releases ?? []
    for (const rel of releases) {
      const id = typeof rel?.id === 'string' ? rel.id.trim() : ''
      if (id === '' || seenRelease.has(id)) continue
      seenRelease.add(id)
      urls.push(`https://coverartarchive.org/release/${encodeURIComponent(id)}/front-500`)
      if (urls.length >= 3) return urls
    }
    if (urls.length >= 3) break
  }
  return urls
}

export async function searchMusicBrainzCovers(
  query: CoverQuery,
  fetchImpl: typeof fetch,
): Promise<CoverCandidate[]> {
  const title = query.title.trim()
  if (title === '') return []
  const clauses = [`recording:"${escapeLucene(title)}"`]
  const artist = query.artists[0]?.trim() ?? ''
  if (artist !== '') clauses.push(`artist:"${escapeLucene(artist)}"`)
  const url = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(clauses.join(' AND '))}&fmt=json&limit=3`
  const res = await fetchImpl(url, {
    headers: { accept: 'application/json', 'user-agent': COVER_USER_AGENT },
  })
  if (!res.ok) return []
  const payload = await res.json().catch(() => null)
  return pickMusicBrainzCoverUrls(payload, title).map((coverUrl) => ({
    source: 'musicbrainz' as const,
    url: coverUrl,
  }))
}

export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w500'

export interface TmdbSearchPayload {
  results?: Array<{
    title?: unknown
    name?: unknown
    original_title?: unknown
    original_name?: unknown
    release_date?: unknown
    first_air_date?: unknown
    poster_path?: unknown
  }>
}

function tmdbYearOf(raw: { release_date?: unknown; first_air_date?: unknown }): number | null {
  const date = typeof raw.release_date === 'string' ? raw.release_date : typeof raw.first_air_date === 'string' ? raw.first_air_date : ''
  const m = date.match(/^(\d{4})/)
  return m ? Number(m[1]) : null
}

/** 从 TMDB 搜索响应里挑出海报候选：标题必须匹配（中文名或外文名），年份吻合加权 */
export function pickTmdbPosterUrls(
  payload: unknown,
  titles: string[],
  year: number | null | undefined,
  kind: string,
): string[] {
  const results = (payload as TmdbSearchPayload | null)?.results
  if (!Array.isArray(results)) return []
  const wanted = new Set(
    titles
      .map((t) => normalizeCoverText(t))
      .filter((t) => t !== ''),
  )
  if (wanted.size === 0) return []
  const targetYear = typeof year === 'number' && Number.isFinite(year) ? year : null
  const scored: Array<{ score: number; url: string; order: number }> = []
  results.forEach((raw, order) => {
    if (!raw || typeof raw !== 'object') return
    const names = [raw.title, raw.name, raw.original_title, raw.original_name].filter(
      (v): v is string => typeof v === 'string' && v.trim() !== '',
    )
    const titleMatched = names.some((n) => wanted.has(normalizeCoverText(n)))
    if (!titleMatched) return
    const posterPath = typeof raw.poster_path === 'string' ? raw.poster_path.trim() : ''
    if (!posterPath.startsWith('/')) return
    const itemYear = tmdbYearOf(raw)
    let score = 10
    if (targetYear !== null && itemYear !== null) {
      if (itemYear === targetYear) score += 4
      else score -= 2
    }
    const url = `${TMDB_IMAGE_BASE}${posterPath}`
    scored.push({ score, url, order })
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  const seen = new Set<string>()
  const urls: string[] = []
  for (const item of scored) {
    if (seen.has(item.url)) continue
    seen.add(item.url)
    urls.push(item.url)
    if (urls.length >= 3) break
  }
  // kind 只用于显式说明调用方上下文：movie/tvseries 共用同一套海报挑选规则
  void kind
  return urls
}

const DOUBAN_SUGGEST_URL = 'https://movie.douban.com/j/subject_suggest?q='
const ROMAN_DIGITS: Record<string, string> = {
  'Ⅰ': '1',
  'Ⅱ': '2',
  'Ⅲ': '3',
  'Ⅳ': '4',
  'Ⅴ': '5',
  'Ⅵ': '6',
  'Ⅶ': '7',
  'Ⅷ': '8',
  'Ⅸ': '9',
  'Ⅹ': '10',
}

/** 罗马数字统一成阿拉伯数字：豆瓣联想对「鹿鼎记Ⅱ：神龙教」无结果，对「鹿鼎记2：神龙教」可命中 */
export function romanToDigits(input: string): string {
  return input.replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/g, (ch) => ROMAN_DIGITS[ch] ?? ch)
}

/** 影视封面豆瓣关键词：原名 → 罗马数字转数字 → 冒号前后片段 → 外文名 */
function doubanCoverKeywords(query: CoverQuery): string[] {
  const out: string[] = []
  const push = (raw: string) => {
    const t = raw.trim()
    if (t !== '' && !out.includes(t)) out.push(t)
  }
  const title = query.title.trim()
  if (title !== '') {
    push(title)
    const digits = romanToDigits(title)
    push(digits)
    const parts = digits.split(/[：:·\-—–/]/).map((s) => s.trim())
    for (const part of parts) if (part.length >= 2) push(part)
  }
  if (query.foreignTitle) push(query.foreignTitle)
  return out
}

export interface DoubanSuggestItem {
  title?: unknown
  sub_title?: unknown
  year?: unknown
  img?: unknown
}

/** 从豆瓣联想结果挑出符合标题与年份的海报地址 */
export function pickDoubanCoverUrls(
  payload: unknown,
  wantedTitles: string[],
  year: number | null | undefined,
): string[] {
  if (!Array.isArray(payload)) return []
  const wanted = wantedTitles.map((t) => normalizeCoverText(romanToDigits(t))).filter((t) => t !== '')
  if (wanted.length === 0) return []
  const targetYear = typeof year === 'number' && Number.isFinite(year) ? year : null
  const scored: Array<{ score: number; url: string; order: number }> = []
  payload.forEach((raw, order) => {
    if (!raw || typeof raw !== 'object') return
    const item = raw as DoubanSuggestItem
    const url = typeof item.img === 'string' ? item.img.trim() : ''
    if (!/^https?:\/\//i.test(url)) return
    const names = [item.title, item.sub_title].filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    let titleScore = 0
    for (const name of names) {
      const n = normalizeCoverText(romanToDigits(name))
      if (n === '') continue
      for (const w of wanted) {
        if (n === w) titleScore = Math.max(titleScore, 3)
        else if (n.startsWith(w) || w.startsWith(n)) titleScore = Math.max(titleScore, 2)
        else if (n.includes(w) || w.includes(n)) titleScore = Math.max(titleScore, 1)
      }
    }
    if (titleScore === 0) return
    const rawYear = typeof item.year === 'number' ? String(item.year) : typeof item.year === 'string' ? item.year : ''
    const yearMatch = /((?:19|20)\d{2})/.exec(rawYear)
    const itemYear = yearMatch ? Number(yearMatch[1]) : null
    let score = titleScore * 4
    if (targetYear !== null && itemYear !== null) score += itemYear === targetYear ? 3 : -2
    if (typeof item.sub_title === 'string' && item.sub_title.trim() !== '') score += 1
    scored.push({ score, url, order })
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  const urls: string[] = []
  for (const item of scored) {
    if (urls.includes(item.url)) continue
    urls.push(item.url)
    if (urls.length >= 3) break
  }
  return urls
}

export async function searchDoubanCovers(query: CoverQuery, fetchImpl: typeof fetch): Promise<CoverCandidate[]> {
  const keywords = doubanCoverKeywords(query)
  if (keywords.length === 0) return []
  const wanted = [query.title, ...(query.foreignTitle ? [query.foreignTitle] : [])]
  for (const keyword of keywords) {
    const res = await fetchImpl(`${DOUBAN_SUGGEST_URL}${encodeURIComponent(keyword)}`, {
      headers: { accept: 'application/json', 'user-agent': COVER_USER_AGENT },
    })
    if (!res.ok) continue
    const payload = await res.json().catch(() => null)
    const urls = pickDoubanCoverUrls(payload, wanted, query.year)
    if (urls.length > 0) return urls.map((coverUrl) => ({ source: 'douban' as const, url: coverUrl }))
  }
  return []
}

export async function searchTmdbCovers(
  query: CoverQuery,
  fetchImpl: typeof fetch,
  token: string,
): Promise<CoverCandidate[]> {
  const trimmedToken = token.trim()
  if (trimmedToken === '') return []
  const kind = query.kind === 'tvseries' ? 'tv' : 'movie'
  const titles: string[] = []
  for (const raw of [query.title, query.foreignTitle ?? '']) {
    const t = raw.trim()
    if (t !== '' && !titles.includes(t)) titles.push(t)
  }
  if (titles.length === 0) return []
  const targetYear = typeof query.year === 'number' && Number.isFinite(query.year) ? query.year : null
  for (const keyword of titles) {
    const params = new URLSearchParams({
      query: keyword,
      language: 'zh-CN',
      include_adult: 'false',
    })
    if (targetYear !== null) {
      params.set(kind === 'tv' ? 'first_air_date_year' : 'year', String(targetYear))
    }
    const url = `https://api.themoviedb.org/3/search/${kind}?${params.toString()}`
    const res = await fetchImpl(url, {
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${trimmedToken}`,
        'user-agent': COVER_USER_AGENT,
      },
    })
    if (!res.ok) continue
    const payload = await res.json().catch(() => null)
    const urls = pickTmdbPosterUrls(payload, titles, targetYear, query.kind)
    if (urls.length > 0) {
      return urls.map((coverUrl) => ({ source: 'tmdb' as const, url: coverUrl }))
    }
  }
  return []
}
