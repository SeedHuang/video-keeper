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

/** 程序联网查到的真实候选（豆瓣 / TMDB），交给模型优先据此识别对象 */
export interface WebCandidate extends Candidate {
  source: string
  episodeCount?: number | null
  /** 豆瓣条目 id（用于抓条目详情，不要求模型使用） */
  subjectId?: string
  directors?: string[]
  cast?: string[]
  tags?: string[]
  aka?: string[]
  poster?: string | null
  pubdate?: string | null
}

/** DeepSeek 官方网页搜索接口返回的网页摘要，作为事实依据供模型补全 */
export interface WebSearchResult {
  title: string
  url: string
  snippet: string
  summary: string
  date?: string | null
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
  /** 文件名（如有），帮助模型区分剧集 / 电影 / 音频等 */
  file?: string
  /** 同名分集集号（如 S01E01、S01E02），非空表示这是剧集根 */
  episodes?: string[]
}

export function classifyMaxTokens(count: number): number {
  return Math.min(1024, 256 + Math.max(0, count) * 24)
}
/** 单条详情预算按类型给不同空间：剧集根字段最多（简介/演员表/原著），单集带演员/标签其次 */
const DETAIL_TOKENS_PER_ITEM: Record<DetailKind, number> = {
  tvseries: 3200,
  movie: 2000,
  shortVideo: 2000,
  audiobook: 2200,
  episode: 2600,
  music: 1600,
}

export function detailMaxTokens(count: number, kind: DetailKind = 'movie'): number {
  const perItem = DETAIL_TOKENS_PER_ITEM[kind] ?? 2000
  return Math.min(8192, Math.max(1, count) * perItem)
}

const CLASSIFY_SYSTEM =
  '你是影视/音乐/有声书元数据分类器。只输出 JSON：{"items":[{"key":"...","type":"movie|tvseries|shortVideo|music|audiobook|unknown"}]}。' +
  'type 枚举：movie=电影，tvseries=电视剧/网络剧/番剧（剧集分组根），shortVideo=短视频，music=歌曲/音乐，audiobook=有声书/广播剧/评书，unknown=无法归类。' +
  '输入字段：name=名称，year=年份或 null，file=文件名（可选），episodes=同名分集集号列表（可选），hint=线索。' +
  '判断规则：episodes 非空或 file 含 E01/S01E01/第N集 等集号 → tvseries；能对应常见影视剧、网络剧、动漫等作品的中文名，即使 year 缺失也优先判 tvseries（可结合集数/文件/年份线索）；' +
  '只有确实无法归入任何类别时才返回 unknown，不要仅因缺年份或名称较短就判 unknown。每条必须原样回显 key；不输出任何解释文字。'

export function buildClassifyRequest(items: ClassifyRequestItem[]): { system: string; user: string; maxTokens: number } {
  return {
    system: CLASSIFY_SYSTEM,
    user: JSON.stringify({
      items: items.map((i) => ({
        key: i.key,
        name: i.name,
        year: i.year,
        hint: i.hint,
        ...(i.file ? { file: i.file } : {}),
        ...(i.episodes && i.episodes.length > 0 ? { episodes: i.episodes } : {}),
      })),
    }),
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
  /** 发给模型前由程序联网查到的候选 */
  webCandidates?: WebCandidate[] | null
  /** DeepSeek 网页搜索接口查到的真实网页摘要 */
  webResults?: WebSearchResult[] | null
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

const WEB_LOOKUP_HINT =
  '若条目带 webCandidates（程序刚从豆瓣/TMDB 查到的真实候选与条目资料），必须优先据此识别对象：能唯一对应时直接按该候选返回 status=ok（zhName/year 以候选为准，可用其中的 overview/directors/cast/tags/aka/poster 补全字段）；仍有多个同名对象无法确定时才返回 status=ambiguous，且 candidates 必须优先使用这些真实候选；webCandidates 为空或都不匹配时再用自身知识，不得编造。若条目带 webResults（程序调用 DeepSeek 网页搜索接口查到的真实网页摘要），必须先从 webResults 提取事实补全字段（尤其单集演员/剧情/播出信息）；多个来源一致的信息可直接采用，与模型记忆冲突时以 webResults 为准；存在匹配的 webResults 时不得返回 not_found。当当前对象类型=episode 时，webCandidates 给出所属剧集的网页资料：据此补全单集（可用其 directors/cast/tags，zhName 为单集标题、未知可省略），status 至少为 ok，不得因缺少单集专属页面返回 not_found。注意 cast 必须输出对象数组，每项形如 {"actor":"演员名","character":"角色名或 null","role":"lead|supporting|guest|cameo|self|narrator","ord":1}；webCandidates.cast 只是演员名字符串数组，要结合 webResults 补上角色名，不能把 cast 写成字符串数组或省略。对于 movie/tvseries/shortVideo/music/audiobook 根对象，只要有原作（改编自小说/漫画/游戏/前作等），必须输出 originWork: {zhName, author:[{name}]}；webResults 中出现原著/作者/改编自信息时必须填入，不要省略作者；仅确实没有原作依据时才省略 originWork。若条目带 chosen（用户已选定的候选），直接按 chosen 的作品返回 status=ok，不得再判 ambiguous。'

export function buildDetailRequest(
  kind: DetailKind,
  items: DetailRequestItem[],
): { system: string; user: string; maxTokens: number } {
  const system = `你是影视/音乐/有声书元数据补全器。当前对象类型=${kind}。${FIELD_HINTS[kind]}。${DETAIL_RESPONSE_HINT}${WEB_LOOKUP_HINT}`
  const payload = {
    kind,
    items: items.map((it) => ({
      key: it.key,
      name: it.name,
      year: it.year,
      ...(it.season !== undefined && it.season !== null ? { season: it.season, episode: it.episode ?? 1 } : {}),
      ...(it.candidate ? { chosen: it.candidate } : {}),
      ...(it.webCandidates && it.webCandidates.length > 0 ? { webCandidates: it.webCandidates } : {}),
      ...(it.webResults && it.webResults.length > 0 ? { webResults: it.webResults } : {}),
    })),
  }
  return { system, user: JSON.stringify(payload), maxTokens: detailMaxTokens(items.length, kind) }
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
    // 模型偶尔把演员表写成字符串数组或 "陈伟霆 饰 张启山"，尽量兼容而不是整段丢掉
    if (typeof entry === 'string') {
      const text = cleanStr(entry)
      if (text === null) continue
      const matched = /^(.+?)\s*(?:饰|饰演|as)\s*(.+)$/i.exec(text)
      out.push(
        matched
          ? { actor: cleanStr(matched[1]), character: cleanStr(matched[2]), role: null, ord: null }
          : { actor: text, character: null, role: null, ord: null },
      )
      continue
    }
    if (!isPlainObject(entry)) continue
    const actor = cleanStr(entry.actor) ?? cleanStr(entry.name) ?? cleanStr(entry.actorName)
    const rawRole = cleanStr(entry.role)
    const roleIsKnown = rawRole !== null && (CAST_ROLES as readonly string[]).includes(rawRole)
    // 有些模型会把角色名塞进 role 字段：非法枚举值不丢整条，转成角色名
    const character =
      cleanStr(entry.character) ??
      cleanStr(entry.characterName) ??
      (rawRole !== null && !roleIsKnown ? rawRole : null)
    if (actor === null && character === null) continue
    const ord = cleanInt(entry.ord)
    out.push({
      actor,
      character,
      role: roleIsKnown ? rawRole : null,
      ord: ord !== null && ord > 0 ? ord : null,
    })
  }
  return out.length > 0 ? out : undefined
}

function parseOriginWork(raw: unknown): OriginWorkData | undefined {
  if (!isPlainObject(raw)) return undefined
  const zhName = cleanStr(raw.zhName) ?? cleanStr(raw.title)
  if (zhName === null) return undefined
  const authors: OriginAuthor[] = []
  const rawAuthors = Array.isArray(raw.author) ? raw.author : Array.isArray(raw.authors) ? raw.authors : []
  for (const entry of rawAuthors) {
    // 模型偶尔把作者写成字符串数组或 { authorName }，尽量兼容而不是丢掉作者
    if (typeof entry === 'string') {
      const name = cleanStr(entry)
      if (name !== null) authors.push({ name, foreignName: null })
      continue
    }
    if (!isPlainObject(entry)) continue
    const name = cleanStr(entry.name) ?? cleanStr(entry.authorName) ?? cleanStr(entry.author)
    if (name === null) continue
    authors.push({ name, foreignName: cleanStr(entry.foreignName) })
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

/** 宽松解析模型 JSON：兼容 ```json 代码块、前后夹带说明文字的输出 */
function parseJsonLoose(content: string): unknown {
  const trimmed = content.trim()
  const candidates: string[] = [trimmed]
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  if (fence) candidates.push(fence[1].trim())
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start >= 0 && end > start) candidates.push(trimmed.slice(start, end + 1))
  for (const text of candidates) {
    try {
      return JSON.parse(text)
    } catch {
      // 尝试下一种提取方式
    }
  }
  return null
}

export function parseDetailResponse(
  content: string,
  keys: string[],
  kindOf: (key: string) => DetailKind,
): { ok: true; items: ParsedDetail[] } | { ok: false; reason: 'json' | 'keys' | 'enum' } {
  const raw = parseJsonLoose(content)
  if (raw === null) return { ok: false, reason: 'json' }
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
