export const CLASSIFY_TYPES = ['movie', 'tvseries', 'shortVideo', 'music', 'audiobook', 'unknown'] as const
export type ClassifyType = (typeof CLASSIFY_TYPES)[number]
export type RootDetailKind = 'movie' | 'tvseries' | 'shortVideo' | 'music' | 'audiobook'
export type DetailKind = RootDetailKind | 'episode'
export const CAST_ROLES = ['lead', 'supporting', 'guest', 'cameo', 'self', 'narrator'] as const

export interface Candidate {
  title: string
  foreignName: string | null
  year: number | null
  type: string
  overview: string | null
}

export interface OriginAuthor {
  name: string
  foreignName?: string | null
}
export interface OriginWorkData {
  zhName: string
  foreignName?: string | null
  year?: number | null
  overview?: string | null
  poster?: string | null
  author: OriginAuthor[]
}
export interface CastData {
  actor?: string | null
  character?: string | null
  role?: string | null
  ord?: number | null
}
export interface AlbumRef {
  zhName: string
  year?: number | null
}
export interface DetailData {
  zhName?: string
  foreignName?: string
  year?: number
  overview?: string
  poster?: string
  airDate?: string
  directors?: string[]
  cast?: CastData[]
  tags?: string[]
  voicers?: string[]
  album?: AlbumRef
  originWork?: OriginWorkData
}

export interface ClassifyRequestItem {
  key: string
  name: string
  year: number | null
  hint: string
}

export function classifyMaxTokens(count: number): number {
  return Math.min(1024, 256 + Math.max(0, count) * 24)
}
export function detailMaxTokens(count: number): number {
  return Math.min(8192, Math.max(1, count) * 800)
}

const CLASSIFY_SYSTEM =
  '你是影视/音乐/有声书元数据分类器。只输出 JSON：{"items":[{"key":"...","type":"movie|tvseries|shortVideo|music|audiobook|unknown"}]}。' +
  'tvseries 代表剧集分组根；无法判断返回 unknown，严禁猜测；不输出任何解释文字。'

export function buildClassifyRequest(items: ClassifyRequestItem[]): { system: string; user: string; maxTokens: number } {
  return {
    system: CLASSIFY_SYSTEM,
    user: JSON.stringify({ items: items.map((i) => ({ key: i.key, name: i.name, year: i.year, hint: i.hint })) }),
    maxTokens: classifyMaxTokens(items.length),
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function parseClassifyResponse(
  content: string,
  keys: string[],
): { ok: true; kinds: Record<string, ClassifyType> } | { ok: false; reason: 'json' | 'keys' | 'enum' } {
  let raw: unknown
  try {
    raw = JSON.parse(content)
  } catch {
    return { ok: false, reason: 'json' }
  }
  if (!isPlainObject(raw) || !Array.isArray(raw.items)) return { ok: false, reason: 'json' }
  const want = new Set(keys)
  const kinds: Record<string, ClassifyType> = {}
  for (const entry of raw.items) {
    if (!isPlainObject(entry) || typeof entry.key !== 'string' || !want.has(entry.key)) return { ok: false, reason: 'keys' }
    if (entry.key in kinds) return { ok: false, reason: 'keys' }
    if (typeof entry.type !== 'string' || !(CLASSIFY_TYPES as readonly string[]).includes(entry.type)) {
      return { ok: false, reason: 'enum' }
    }
    kinds[entry.key] = entry.type as ClassifyType
  }
  if (Object.keys(kinds).length !== want.size) return { ok: false, reason: 'keys' }
  return { ok: true, kinds }
}

export interface DetailRequestItem {
  key: string
  name: string
  year: number | null
  season?: number | null
  episode?: number | null
  candidate?: Candidate | null
}

const FIELD_HINTS: Record<DetailKind, string> = {
  movie:
    '字段：zhName, foreignName, year, overview, poster, directors(字符串数组), cast(数组，每项 {actor, character, role, ord}，role∈lead/supporting/guest/cameo/self/narrator，ord 从 1 起), tags(字符串数组), originWork({zhName, foreignName, year, overview, poster, author:[{name, foreignName}]})',
  shortVideo: '同 movie 字段：zhName, foreignName, year, overview, poster, directors, cast, tags, originWork',
  tvseries:
    '剧集根公共字段：zhName, foreignName, year, overview, poster, directors, cast, tags, originWork（与 movie 同结构，作为缺省回退基线）',
  episode:
    '单集字段：zhName(单集标题), overview, airDate(YYYY-MM-DD), directors(字符串数组), cast(数组，含客串与角色，字段同 movie), tags(字符串数组)；不要返回 originWork',
  music:
    '字段：zhName, foreignName, year, overview, poster, voicers(歌手字符串数组), album({zhName, year}), originWork(同 movie 结构), tags(字符串数组)',
  audiobook:
    '字段：zhName, foreignName, year, overview, poster, voicers(演播者字符串数组), cast(角色-演播者，字段同 movie), album({zhName, year}), originWork, tags(字符串数组)',
}

const DETAIL_RESPONSE_HINT =
  '只输出 JSON：{"items":[{"key":"...","status":"ok|ambiguous|not_found","data":{...},"candidates":[],"error":null}]}。' +
  '每条必须原样回显 key；缺失字段返回 null 或省略，不得编造；status=ambiguous 时 candidates 为非空数组，每项含 title/foreignName/year/type/overview；不输出解释。'

export function buildDetailRequest(
  kind: DetailKind,
  items: DetailRequestItem[],
): { system: string; user: string; maxTokens: number } {
  const system = `你是影视/音乐/有声书元数据补全器。当前对象类型=${kind}。${FIELD_HINTS[kind]}。${DETAIL_RESPONSE_HINT}`
  const payload = {
    kind,
    items: items.map((it) => ({
      key: it.key,
      name: it.name,
      year: it.year,
      ...(it.season !== undefined && it.season !== null ? { season: it.season, episode: it.episode ?? 1 } : {}),
      ...(it.candidate ? { chosen: it.candidate } : {}),
    })),
  }
  return { system, user: JSON.stringify(payload), maxTokens: detailMaxTokens(items.length) }
}

const cleanStr = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t === '' ? null : t
}
const cleanInt = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) ? v : null

function cleanStrArr(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out = [...new Set(v.map(cleanStr).filter((x): x is string => x !== null))]
  return out.length > 0 ? out : undefined
}

function parseCandidate(raw: unknown): Candidate | null {
  if (!isPlainObject(raw)) return null
  const title = cleanStr(raw.title)
  const type = cleanStr(raw.type)
  if (title === null || type === null) return null
  if (!('year' in raw)) return null
  const year = raw.year === null ? null : cleanInt(raw.year)
  if (raw.year !== null && year === null) return null
  return {
    title,
    foreignName: cleanStr(raw.foreignName),
    year,
    type,
    overview: cleanStr(raw.overview),
  }
}

function parseCast(raw: unknown): CastData[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: CastData[] = []
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue
    const actor = cleanStr(entry.actor)
    const character = cleanStr(entry.character)
    if (actor === null && character === null) continue
    const role = cleanStr(entry.role)
    if (role !== null && !(CAST_ROLES as readonly string[]).includes(role)) continue
    const ord = cleanInt(entry.ord)
    out.push({
      actor,
      character,
      role,
      ord: ord !== null && ord > 0 ? ord : null,
    })
  }
  return out.length > 0 ? out : undefined
}

function parseOriginWork(raw: unknown): OriginWorkData | undefined {
  if (!isPlainObject(raw)) return undefined
  const zhName = cleanStr(raw.zhName)
  if (zhName === null) return undefined
  const authors: OriginAuthor[] = []
  if (Array.isArray(raw.author)) {
    for (const entry of raw.author) {
      if (!isPlainObject(entry)) continue
      const name = cleanStr(entry.name)
      if (name === null) continue
      authors.push({ name, foreignName: cleanStr(entry.foreignName) })
    }
  }
  return {
    zhName,
    foreignName: cleanStr(raw.foreignName),
    year: cleanInt(raw.year),
    overview: cleanStr(raw.overview),
    poster: cleanStr(raw.poster),
    author: authors,
  }
}

function parseAlbum(raw: unknown): AlbumRef | undefined {
  if (!isPlainObject(raw)) return undefined
  const zhName = cleanStr(raw.zhName)
  if (zhName === null) return undefined
  return { zhName, year: cleanInt(raw.year) }
}

/** 单条 data 清洗：类型错只丢该字段；非对象返回 null（调用方记 failed） */
export function sanitizeDetailData(raw: unknown, kind: DetailKind): DetailData | null {
  if (!isPlainObject(raw)) return null
  const out: DetailData = {}
  const zhName = cleanStr(raw.zhName)
  if (zhName !== null) out.zhName = zhName
  const foreignName = cleanStr(raw.foreignName)
  if (foreignName !== null && kind !== 'episode') out.foreignName = foreignName
  const year = cleanInt(raw.year)
  if (year !== null && kind !== 'episode') out.year = year
  const overview = cleanStr(raw.overview)
  if (overview !== null) out.overview = overview
  const poster = cleanStr(raw.poster)
  if (poster !== null && kind !== 'episode') out.poster = poster
  const airDate = cleanStr(raw.airDate)
  if (airDate !== null && kind === 'episode') out.airDate = airDate
  const directors = cleanStrArr(raw.directors)
  if (directors !== undefined) out.directors = directors
  const tags = cleanStrArr(raw.tags)
  if (tags !== undefined) out.tags = tags
  if (kind === 'music' || kind === 'audiobook') {
    const voicers = cleanStrArr(raw.voicers)
    if (voicers !== undefined) out.voicers = voicers
  }
  if (kind !== 'episode') {
    const cast = parseCast(raw.cast)
    if (cast !== undefined) out.cast = cast
    const originWork = parseOriginWork(raw.originWork)
    if (originWork !== undefined) out.originWork = originWork
  } else {
    const cast = parseCast(raw.cast)
    if (cast !== undefined) out.cast = cast
  }
  if (kind === 'music' || kind === 'audiobook') {
    const album = parseAlbum(raw.album)
    if (album !== undefined) out.album = album
  }
  return out
}

export type ParsedDetailStatus = 'ok' | 'ambiguous' | 'not_found' | 'failed'
export interface ParsedDetail {
  key: string
  status: ParsedDetailStatus
  data: DetailData | null
  candidates: Candidate[]
  error: string | null
}

export function parseDetailResponse(
  content: string,
  keys: string[],
  kindOf: (key: string) => DetailKind,
): { ok: true; items: ParsedDetail[] } | { ok: false; reason: 'json' | 'keys' | 'enum' } {
  let raw: unknown
  try {
    raw = JSON.parse(content)
  } catch {
    return { ok: false, reason: 'json' }
  }
  if (!isPlainObject(raw) || !Array.isArray(raw.items)) return { ok: false, reason: 'json' }
  const want = new Set(keys)
  const byKey = new Map<string, Record<string, unknown>>()
  for (const entry of raw.items) {
    if (!isPlainObject(entry) || typeof entry.key !== 'string' || !want.has(entry.key)) return { ok: false, reason: 'keys' }
    if (byKey.has(entry.key)) return { ok: false, reason: 'keys' }
    byKey.set(entry.key, entry)
  }
  if (byKey.size !== want.size) return { ok: false, reason: 'keys' }

  const out: ParsedDetail[] = []
  for (const key of keys) {
    const entry = byKey.get(key) as Record<string, unknown>
    const status = entry.status
    if (status !== 'ok' && status !== 'ambiguous' && status !== 'not_found') return { ok: false, reason: 'enum' }
    if (status === 'ambiguous') {
      const rawCands = Array.isArray(entry.candidates) ? entry.candidates : []
      const cands = rawCands.map(parseCandidate)
      if (rawCands.length === 0 || cands.some((c) => c === null)) {
        out.push({ key, status: 'failed', data: null, candidates: [], error: 'E_BAD_CANDIDATES' })
      } else {
        out.push({ key, status: 'ambiguous', data: null, candidates: cands as Candidate[], error: null })
      }
      continue
    }
    if (status === 'not_found') {
      out.push({ key, status: 'not_found', data: null, candidates: [], error: null })
      continue
    }
    const data = sanitizeDetailData(entry.data, kindOf(key))
    if (data === null) out.push({ key, status: 'failed', data: null, candidates: [], error: 'E_BAD_DATA' })
    else out.push({ key, status: 'ok', data, candidates: [], error: null })
  }
  return { ok: true, items: out }
}
