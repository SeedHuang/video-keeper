import { NUMBER_PATTERN, parseNumberToken } from './numbers.ts'
import { classifyNoiseToken, hasCjk, looksLikeReleaseGroup, type NoiseKind } from './tokens.ts'

export type ShapeHint = 'tvseries' | 'movie' | 'shortVideo' | 'music' | 'audiobook' | 'unknown'

export interface NameTags {
  resolution: string | null
  source: string | null
  codec: string | null
  audio: string | null
  languages: string[]
  group: string | null
  edition: string | null
}

export interface ParsedMediaName {
  /** 传入的原始路径/文件名 */
  raw: string
  fileName: string
  baseName: string
  extension: string | null
  /** 清洗后的主标题；无法确定时为空串 */
  title: string
  /** 匹配用归一化标题（全半角/大小写/标点归一） */
  normalizedTitle: string
  /** 中英混排时另一语言的标题（如中文名旁的英文名） */
  alternateTitle: string | null
  year: number | null
  season: number | null
  seasonEnd: number | null
  episode: number | null
  episodeEnd: number | null
  /** 如「全36集」 */
  completeEpisodes: number | null
  /** 如 Part 2 / CD1 */
  part: string | null
  /** 音乐曲目序号（音频「歌手 - 专辑 - 01 - 歌名」布局） */
  track: number | null
  artists: string[]
  album: string | null
  episodeTitle: string | null
  templateId: string
  template: string
  shapeHint: ShapeHint
  confidence: number
  usedParentDir: boolean
  /** 语言后缀（zh/chs/cht/en/ja/und）；未识别为 null */
  lang: string | null
  tags: NameTags
}

const VIDEO_EXTS = new Set(['mkv', 'mp4', 'avi', 'mov', 'wmv', 'flv', 'm4v', 'ts', 'm2ts', 'mpg', 'mpeg', 'rmvb', 'webm', 'vob', 'iso'])
const AUDIO_EXTS = new Set(['mp3', 'flac', 'm4a', 'm4b', 'wav', 'ogg', 'aac', 'ape', 'wma', 'dsf', 'dff', 'opus', 'alac', 'aiff'])
const SUBTITLE_EXTS = new Set(['srt', 'ass', 'ssa', 'vtt', 'sub', 'idx', 'sup'])

/** 常见资源库容器目录名：父目录回退时不能把 video/audio 这类目录名当成作品名 */
const GENERIC_DIR_NAMES = new Set([
  'media',
  'video',
  'videos',
  'movie',
  'movies',
  'film',
  'films',
  'tv',
  'tvshows',
  'tvshows',
  'series',
  'anime',
  'documentary',
  'documentaries',
  'audio',
  'music',
  'subtitle',
  'subtitles',
  'lyric',
  'lyrics',
  'download',
  'downloads',
  'upload',
  'uploads',
  'library',
  'resource',
  'resources',
])

const CN = '[零〇一二两三四五六七八九十百千]+'
const NUM = `(?:\\d{1,4}|${CN})`

interface Marker {
  kind: 'season' | 'episode' | 'complete' | 'year' | 'part'
  start: number
  end: number
}

interface CandidateToken {
  text: string
  start: number
  bracketed: boolean
}

interface StemResult {
  title: string
  normalizedTitle: string
  alternateTitle: string | null
  year: number | null
  season: number | null
  seasonEnd: number | null
  episode: number | null
  episodeEnd: number | null
  completeEpisodes: number | null
  part: string | null
  track: number | null
  artists: string[]
  album: string | null
  episodeTitle: string | null
  templateId: string
  template: string
  usedBracketEpisode: boolean
  lang: string | null
  tags: NameTags
}

function emptyTags(): NameTags {
  return { resolution: null, source: null, codec: null, audio: null, languages: [], group: null, edition: null }
}

function normalizeTitleForMatch(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s._\-·:：,，。!！?？'"“”‘’()（）\[\]【】《》&+]/g, '')
}

function cleanDirSegment(segment: string): string {
  return segment.normalize('NFKC').trim()
}

/** 把已确定的区间替换为等长空格，保留 UTF-16 下标不变 */
function applyCovered(text: string, covered: boolean[]): string {
  let out = ''
  for (let i = 0; i < text.length; i += 1) out += covered[i] ? ' ' : text[i]
  return out
}

function markRange(covered: boolean[], start: number, end: number): boolean {
  for (let i = start; i < end; i += 1) if (covered[i]) return false
  for (let i = start; i < end; i += 1) covered[i] = true
  return true
}

function isInsideCovered(covered: boolean[], start: number, end: number): boolean {
  for (let i = start; i < end; i += 1) if (covered[i]) return true
  return false
}

function detectAudioDash(base: string, ext: string | null): StemResult | null {
  if (ext === null || !AUDIO_EXTS.has(ext)) return null
  if (!/\s+-\s+/.test(base)) return null
  const parts = base.split(/\s+-\s+/).map((p) => p.trim()).filter((p) => p !== '')
  if (parts.length < 2) return null
  const isAudioBook = ext === 'm4b'
  let artists: string[] = []
  let album: string | null = null
  let track: number | null = null
  let title = ''
  let templateId = 'audio_artist_title'
  let template = '{artist} - {title}'
  if (parts.length >= 4 && /^\d{1,3}$/.test(parts[2])) {
    artists = [parts[0]]
    album = parts[1]
    track = Number(parts[2])
    title = parts.slice(3).join(' - ')
    templateId = 'audio_artist_album_track_title'
    template = '{artist} - {album} - {track} - {title}'
  } else if (parts.length >= 3 && !/^\d+$/.test(parts[2])) {
    artists = [parts[0]]
    album = parts[1]
    title = parts.slice(2).join(' - ')
    templateId = 'audio_artist_album_title'
    template = '{artist} - {album} - {title}'
  } else {
    artists = [parts[0]]
    title = parts.slice(1).join(' - ')
  }
  const normalized = normalizeTitleForMatch(title)
  if (normalized === '') return null
  return {
    title,
    normalizedTitle: normalized,
    alternateTitle: null,
    year: null,
    season: null,
    seasonEnd: null,
    episode: null,
    episodeEnd: null,
    completeEpisodes: null,
    part: null,
    track,
    artists,
    album,
    episodeTitle: null,
    templateId,
    template,
    usedBracketEpisode: false,
    lang: null,
    tags: emptyTags(),
  }
}

function parseStem(baseInput: string, ext: string | null): StemResult {
  const audioDash = detectAudioDash(baseInput, ext)
  if (audioDash) return audioDash

  const text = baseInput.normalize('NFKC')
  const len = text.length
  const covered = new Array<boolean>(len).fill(false)
  const markers: Marker[] = []
  const tags = emptyTags()
  let season: number | null = null
  let seasonEnd: number | null = null
  let episode: number | null = null
  let episodeEnd: number | null = null
  let completeEpisodes: number | null = null
  let part: string | null = null
  let year: number | null = null
  let cnSeasonMarker = false
  let cnEpisodeMarker = false
  let sxxeyyMarker = false
  let eMarker = false
  let bracketEpisode = false
  let numberedEpisode = false

  const addMarker = (kind: Marker['kind'], start: number, end: number): void => {
    if (!markRange(covered, start, end)) return
    markers.push({ kind, start, end })
  }

  // 0) 语言后缀（如 Movie.zh.srt / Song.en.lrc），固定落文件末尾
  let lang: string | null = null
  const langMatch = /(?:^|[\s._-])(zh|chs|cht|en|ja|und)$/i.exec(text)
  if (langMatch) {
    lang = langMatch[1].toLowerCase()
    markRange(covered, len - langMatch[1].length, len)
  }

  const scan = (re: RegExp, onMatch: (m: RegExpExecArray, start: number, end: number) => void): void => {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) !== null) {
      const start = m.index
      const end = start + m[0].length
      if (!isInsideCovered(covered, start, end)) onMatch(m, start, end)
      if (m[0].length === 0) re.lastIndex += 1
    }
  }

  const setSeason = (value: number | null, start: number, end: number, childParse = false): void => {
    if (value === null) return
    if (!childParse) addMarker('season', start, end)
    if (season === null) season = value
  }
  const setEpisode = (value: number | null, endValue: number | null, start: number, end: number): void => {
    if (value === null) return
    addMarker('episode', start, end)
    if (episode === null) {
      episode = value
      episodeEnd = endValue
    }
  }

  // 1) S01E01 / S01E01-E02 / S01E01-12
  scan(
    new RegExp(
      `(?<![A-Za-z0-9])S(\\d{1,2})[\\s._-]*E(\\d{1,3})(?:[\\s._-]*(?:E|EP)?(\\d{1,3}))?(?![A-Za-z0-9])`,
      'gi',
    ),
    (m) => {
      const sAt = m.index
      const spanEnd = m.index + m[0].length
      const s = parseNumberToken(m[1])
      const e = parseNumberToken(m[2])
      const e2 = parseNumberToken(m[3] ?? '')
      if (!markRange(covered, sAt, spanEnd)) return
      if (s !== null) {
        markers.push({ kind: 'season', start: sAt, end: sAt + 1 + m[1].length })
        if (season === null) season = s
      }
      if (e !== null) {
        sxxeyyMarker = true
        markers.push({ kind: 'episode', start: sAt, end: spanEnd })
        if (episode === null) {
          episode = e
          episodeEnd = e2
        }
      }
    },
  )

  // 2) S01.09-16
  scan(
    new RegExp(
      `(?<![A-Za-z0-9])S(\\d{1,2})[._-](\\d{1,3})\\s*[-~]\\s*(\\d{1,3})(?![A-Za-z0-9])`,
      'gi',
    ),
    (m) => {
      const sAt = m.index
      const spanEnd = m.index + m[0].length
      const s = parseNumberToken(m[1])
      const e = parseNumberToken(m[2])
      const e2 = parseNumberToken(m[3])
      if (!markRange(covered, sAt, spanEnd)) return
      if (s !== null) {
        markers.push({ kind: 'season', start: sAt, end: sAt + 1 + m[1].length })
        if (season === null) season = s
      }
      if (e !== null) {
        sxxeyyMarker = true
        markers.push({ kind: 'episode', start: sAt, end: spanEnd })
        if (episode === null) {
          episode = e
          episodeEnd = e2
        }
      }
    },
  )

  // 3) 中文季 / 全N集 / 中文集范围 / 中文集
  scan(new RegExp(`第\\s*(${NUM})\\s*季`, 'g'), (m) => {
    const n = parseNumberToken(m[1])
    if (n === null) return
    cnSeasonMarker = true
    addMarker('season', m.index, m.index + m[0].length)
    if (season === null) season = n
  })
  scan(new RegExp(`全\\s*(${NUM})\\s*[集话話回期]`, 'g'), (m) => {
    const n = parseNumberToken(m[1])
    if (n === null) return
    addMarker('complete', m.index, m.index + m[0].length)
    if (completeEpisodes === null) completeEpisodes = n
  })
  scan(new RegExp(`第\\s*(${NUM})\\s*[-~至到]\\s*第?\\s*(${NUM})\\s*[集话話回期]`, 'g'), (m) => {
    const a = parseNumberToken(m[1])
    const b = parseNumberToken(m[2])
    if (a === null) return
    cnEpisodeMarker = true
    addMarker('episode', m.index, m.index + m[0].length)
    if (episode === null) {
      episode = a
      episodeEnd = b
    }
  })
  scan(new RegExp(`第\\s*(${NUM})\\s*[集话話回期]`, 'g'), (m) => {
    const n = parseNumberToken(m[1])
    if (n === null) return
    cnEpisodeMarker = true
    addMarker('episode', m.index, m.index + m[0].length)
    if (episode === null) episode = n
  })

  // 4) 英文 Season 1 / Series 1
  scan(/(?<![A-Za-z0-9])Season\s*(\d{1,2})(?![A-Za-z0-9])/gi, (m) => {
    const n = parseNumberToken(m[1])
    if (n === null) return
    addMarker('season', m.index, m.index + m[0].length)
    if (season === null) season = n
  })
  scan(/(?<![A-Za-z0-9])Series\s*(\d{1,2})(?![A-Za-z0-9])/gi, (m) => {
    const n = parseNumberToken(m[1])
    if (n === null) return
    addMarker('season', m.index, m.index + m[0].length)
    if (season === null) season = n
  })

  // 5) S01-S07 季范围
  scan(/(?<![A-Za-z0-9])S(\d{1,2})\s*[-~]\s*S(\d{1,2})(?![A-Za-z0-9])/gi, (m) => {
    const a = parseNumberToken(m[1])
    const b = parseNumberToken(m[2])
    if (a === null) return
    addMarker('season', m.index, m.index + m[0].length)
    if (season === null) season = a
    if (seasonEnd === null) seasonEnd = b
  })

  // 6) 1x02
  scan(/(?<![A-Za-z0-9])(\d{1,2})x(\d{1,3})(?:[-~](\d{1,3}))?(?![A-Za-z0-9])/gi, (m) => {
    const s = parseNumberToken(m[1])
    const e = parseNumberToken(m[2])
    if (s === null || e === null) return
    const spanEnd = m.index + m[0].length
    if (!markRange(covered, m.index, spanEnd)) return
    markers.push({ kind: 'season', start: m.index, end: spanEnd })
    markers.push({ kind: 'episode', start: m.index, end: spanEnd })
    if (season === null) season = s
    sxxeyyMarker = true
    if (episode === null) {
      episode = e
      episodeEnd = parseNumberToken(m[3] ?? '')
    }
  })

  // 7) Episode N / Ep N / E01
  scan(/(?<![A-Za-z0-9])Episode\s*(\d{1,3})(?:[-~](\d{1,3}))?(?![A-Za-z0-9])/gi, (m) => {
    const e = parseNumberToken(m[1])
    if (e === null) return
    eMarker = true
    addMarker('episode', m.index, m.index + m[0].length)
    if (episode === null) {
      episode = e
      episodeEnd = parseNumberToken(m[2] ?? '')
    }
  })
  scan(
    new RegExp(
      `(?<![A-Za-z0-9])(?:Ep\\.?|EP\\.?|E)\\s*(\\d{1,3})(?:[-~](\\d{1,3}))?(?![A-Za-z0-9])`,
      'gi',
    ),
    (m) => {
      const e = parseNumberToken(m[1])
      if (e === null) return
      eMarker = true
      addMarker('episode', m.index, m.index + m[0].length)
      if (episode === null) {
        episode = e
        episodeEnd = parseNumberToken(m[2] ?? '')
      }
    },
  )

  // 8) 独立季标记 S01（季包）
  scan(/(?<![A-Za-z0-9])S(\d{1,2})(?![A-Za-z0-9])/gi, (m) => {
    const s = parseNumberToken(m[1])
    if (s === null) return
    addMarker('season', m.index, m.index + m[0].length)
    if (season === null) season = s
  })

  // 9) Part / CD / Disc
  scan(/(?<![A-Za-z0-9])(Part|CD|Disc|Disk)\s*(\d{1,2})(?![A-Za-z0-9])/gi, (m) => {
    addMarker('part', m.index, m.index + m[0].length)
    if (part === null) part = `${m[1].toUpperCase() === 'PART' ? 'Part' : m[1]} ${m[2]}`
  })

  // 10) 技术短语（连写/连字符/带点形式）与分辨率尺寸
  const techPhrases: Array<{ re: RegExp; kind: NoiseKind; value: string }> = [
    { re: /\bWEB[\s._-]?DL\b/gi, kind: 'source', value: 'WEB-DL' },
    { re: /\bWEB[\s._-]?Rip\b/gi, kind: 'source', value: 'WEBRip' },
    { re: /\bBlu[\s._-]?Ray\b/gi, kind: 'source', value: 'BluRay' },
    { re: /\bDTS[\s._-]?HD\b/gi, kind: 'audio', value: 'DTS-HD' },
    { re: /\bDolby[\s._-]?Vision\b/gi, kind: 'resolution', value: 'Dolby Vision' },
    { re: /\bH[\s._-]?264\b/gi, kind: 'codec', value: 'H.264' },
    { re: /\bH[\s._-]?265\b/gi, kind: 'codec', value: 'H.265' },
    { re: /\bDDP?[\s._-]?[257][\s._]?[01]\b/gi, kind: 'audio', value: 'DDP' },
    { re: /\bAAC[\s._-]?2[\s._]?0\b/gi, kind: 'audio', value: 'AAC' },
    { re: /\bBD[\s._-]?BOX\b/gi, kind: 'source', value: 'BD-BOX' },
    { re: /\b\d{3,4}[x×]\d{3,4}\b/gi, kind: 'resolution', value: '' },
  ]
  for (const { re, kind, value } of techPhrases) {
    scan(re, (m) => {
      if (!markRange(covered, m.index, m.index + m[0].length)) return
      if (kind === 'source' && tags.source === null) tags.source = value || m[0]
      else if (kind === 'codec' && tags.codec === null) tags.codec = value || m[0]
      else if (kind === 'audio' && tags.audio === null) tags.audio = value || m[0]
      else if (kind === 'resolution' && tags.resolution === null) tags.resolution = value || m[0]
    })
  }

  // 11) 年份：优先选择位于标题之后/靠后的年份，避免把《1917》《2049》当成年份
  const maskedBeforeYear = applyCovered(text, covered)
  const yearRe = /(?:^|[\s._\-\[(（【])((?:19|20)\d{2})(?=$|[\s._\-\])）】])/g
  const yearCandidates: Array<{ value: number; start: number; end: number }> = []
  let ym: RegExpExecArray | null
  while ((ym = yearRe.exec(maskedBeforeYear)) !== null) {
    const value = Number(ym[1])
    if (value < 1900 || value > new Date().getFullYear() + 5) continue
    const start = ym.index + ym[0].indexOf(ym[1])
    const end = start + 4
    if (isInsideCovered(covered, start, end)) continue
    yearCandidates.push({ value, start, end })
  }
  if (yearCandidates.length > 0) {
    let chosen = yearCandidates[yearCandidates.length - 1]
    // 只有一个候选且位于最开头、去掉后没有标题文本（如《1917》）→ 当作标题数字
    const only = yearCandidates[0]
    if (yearCandidates.length === 1 && only.start === 0) {
      const rest = text.slice(only.end).replace(/[\s._\-()[\]【】（）]+/g, '')
      if (rest === '') chosen = only
    }
    if (chosen.start === 0) {
      const rest = text.slice(chosen.end).replace(/[\s._\-()[\]【】（）]+/g, '')
      if (rest === '') {
        // 纯年份文件名：保留为标题，不提取年份
      } else {
        year = chosen.value
        addMarker('year', chosen.start, chosen.end)
      }
    } else {
      year = chosen.value
      addMarker('year', chosen.start, chosen.end)
    }
  }

  // 12) 尾部压制组（-GROUP，可能在末尾方括号前）
  const hasTechEvidence =
    tags.resolution !== null ||
    tags.source !== null ||
    tags.codec !== null ||
    tags.audio !== null ||
    /(?:^|[\s._-])(?:1080p|720p|2160p|4k|web(?:-dl|rip)?|webdl|bluray|blu-ray|hdtv|hdrip|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|aac|ddp?|dts|amzn|nf)(?=[\s._-]|$)/i.test(text)
  if (hasTechEvidence && tags.group === null) {
    const trailing = /[-@]([A-Za-z0-9@._]{2,32})(?=\s*(?:\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）)?\s*$)/.exec(text)
    if (trailing) {
      const groupStart = trailing.index + 1
      const groupEnd = trailing.index + trailing[0].length
      if (looksLikeReleaseGroup(trailing[1]) && !isInsideCovered(covered, groupStart, groupEnd)) {
        markRange(covered, groupStart - 1, groupEnd)
        tags.group = trailing[1]
      }
    }
  }

  // 13) 方括号/圆括号括起的单元
  const bracketCandidates: CandidateToken[] = []
  const bracketRe = /\[([^\]]*)\]|【([^】]*)】|\(([^)]*)\)|（([^）]*)）/g
  let bm: RegExpExecArray | null
  while ((bm = bracketRe.exec(text)) !== null) {
    const start = bm.index
    const end = start + bm[0].length
    const innerStart = start + 1
    const innerEnd = end - 1
    const innerMasked = applyCovered(text, covered).slice(innerStart, innerEnd).trim()
    if (innerMasked === '') {
      // 内部已被年份/结构/技术短语消化（如 (1967)、[S01E01]）
      markRange(covered, start, end)
      continue
    }
    const content = innerMasked.replace(/^[\s._\-]+|[\s._\-]+$/g, '')
    // 括号内整段是噪声/压制组
    const wholeNoise = classifyNoiseToken(content, true)
    if (wholeNoise.noise) {
      recordTag(tags, wholeNoise.kind ?? 'source', wholeNoise.value ?? content)
      markRange(covered, start, end)
      continue
    }
    const parts = content.split(/[\s._\-]+/).filter((p) => p !== '')
    if (parts.length > 0 && parts.every((p) => classifyNoiseToken(p, true).noise)) {
      for (const p of parts) {
        const n = classifyNoiseToken(p, true)
        recordTag(tags, n.kind ?? 'source', n.value ?? p)
      }
      markRange(covered, start, end)
      continue
    }
    // 动漫方括号集号：[03]
    if (/^\d{1,3}$/.test(content) && episode === null && season === null) {
      const n = Number(content)
      addMarker('episode', start, end)
      episode = n
      bracketEpisode = true
      markRange(covered, start, end)
      continue
    }
    // 标题候选（如 [Inuyasha][Title]）
    bracketCandidates.push({ text: content.replace(/[\s._]+/g, ' ').trim(), start, bracketed: true })
    markRange(covered, start, end)
  }

  // 14) 剩余文本分词
  const masked = applyCovered(text, covered)
  const titleCandidates: CandidateToken[] = [...bracketCandidates]
  const tokenRe = /[\p{L}\p{N}]+/gu
  let tm: RegExpExecArray | null
  while ((tm = tokenRe.exec(masked)) !== null) {
    const token = tm[0]
    const start = tm.index
    const end = start + token.length
    const noise = classifyNoiseToken(token, false)
    if (noise.noise) {
      recordTag(tags, noise.kind ?? 'source', noise.value ?? token)
      continue
    }
    if (/^\d{1,3}$/.test(token)) {
      if (episode === null && /^0\d{1,2}$/.test(token)) {
        episode = Number(token)
        numberedEpisode = true
        markers.push({ kind: 'episode', start, end })
        continue
      }
      // 其余纯数字保留在标题中（如《1917》《2049》《Ne Zha 2》）
      titleCandidates.push({ text: token, start, bracketed: false })
      continue
    }
    titleCandidates.push({ text: token, start, bracketed: false })
  }

  titleCandidates.sort((a, b) => a.start - b.start)
  const structuralMarkers = markers.filter((m) => m.kind !== 'part' && m.kind !== 'complete').sort((a, b) => a.start - b.start)
  const seasonMarkers = structuralMarkers.filter((m) => m.kind === 'season')
  const episodeMarkers = structuralMarkers.filter((m) => m.kind === 'episode')
  const yearMarkers = structuralMarkers.filter((m) => m.kind === 'year')
  const allAnchorMarkers = [...seasonMarkers, ...episodeMarkers, ...yearMarkers].sort((a, b) => a.start - b.start)
  const titleBoundary = allAnchorMarkers.length > 0 ? allAnchorMarkers[0].start : Number.POSITIVE_INFINITY

  const titleTokens = titleCandidates.filter((t) => t.start < titleBoundary)
  let altTokens: CandidateToken[] = []
  let episodeTitleTokens: CandidateToken[] = []
  if (episodeMarkers.length > 0) {
    const firstEp = episodeMarkers[0]
    const lastEp = episodeMarkers[episodeMarkers.length - 1]
    const nextAfterFirst = allAnchorMarkers.find((m) => m.start >= firstEp.end && m !== firstEp)
    const altRegionEnd = nextAfterFirst ? nextAfterFirst.start : firstEp.end
    altTokens = titleCandidates.filter((t) => t.start >= firstEp.end && t.start < altRegionEnd)
    episodeTitleTokens = titleCandidates.filter(
      (t) => t.start >= lastEp.end && !altTokens.some((a) => a.start === t.start),
    )
  } else if (allAnchorMarkers.length > 0) {
    // 只有季/年份标记：标记后的普通文本不作为主标题
    episodeTitleTokens = []
  }

  const joinTokens = (tokens: CandidateToken[]): string => {
    if (tokens.length === 0) return ''
    const sorted = [...tokens].sort((a, b) => a.start - b.start)
    let out = sorted[0].text
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1]
      const cur = sorted[i]
      const prevEnd = prev.start + prev.text.length
      const gap = text.slice(prevEnd, cur.start)
      // 保留连字符（Spider-Man / P-Valley），其余用空格
      if (gap === '-' && !prev.bracketed && !cur.bracketed) out += '-'
      else out += ' '
      out += cur.text
    }
    return out.trim()
  }

  const splitBilingual = (tokens: CandidateToken[]): { primary: string; alternate: string | null } => {
    if (tokens.length === 0) return { primary: '', alternate: null }
    const cjk = tokens.filter((t) => hasCjk(t.text))
    const latin = tokens.filter((t) => !hasCjk(t.text))
    if (cjk.length > 0) {
      const primary = joinTokens(cjk)
      const alternate = latin.length > 0 ? joinTokens(latin) : null
      return { primary, alternate }
    }
    return { primary: joinTokens(tokens), alternate: null }
  }

  let split = splitBilingual(titleTokens)
  let title = split.primary
  let alternateTitle = split.alternate

  // 别名区域（中英混排时另一语言标题）
  let alternateFromAltRegion: string | null = null
  if (altTokens.length > 0) {
    const altSplit = splitBilingual(altTokens)
    const alt = altTokens.some((t) => hasCjk(t.text)) ? altSplit.primary : altSplit.primary
    if (alt !== '') {
      if (title === '') {
        title = alt
      } else if (alternateTitle === null && normalizeTitleForMatch(alt) !== normalizeTitleForMatch(title)) {
        alternateFromAltRegion = alt
      } else if (alternateTitle !== null && normalizeTitleForMatch(alt) !== normalizeTitleForMatch(title)) {
        alternateFromAltRegion = alt
      }
    }
  }
  if (alternateTitle === null && alternateFromAltRegion !== null) alternateTitle = alternateFromAltRegion

  // 集标题：过滤掉与主标题/别名的重复
  let episodeTitle = joinTokens(episodeTitleTokens)
  if (episodeTitle !== '') {
    const nt = normalizeTitleForMatch(episodeTitle)
    if (nt === normalizeTitleForMatch(title) || (alternateTitle !== null && nt === normalizeTitleForMatch(alternateTitle))) {
      episodeTitle = ''
    }
  }

  const templateId = decideTemplateId({
    season,
    episode,
    completeEpisodes,
    year,
    usedBracketEpisode: bracketEpisode,
    cnSeasonMarker,
    cnEpisodeMarker,
    sxxeyyMarker,
    eMarker,
    numberedEpisode,
    hasSeasonRange: seasonEnd !== null,
  })

  return {
    title,
    normalizedTitle: normalizeTitleForMatch(title),
    alternateTitle,
    year,
    season,
    seasonEnd,
    episode,
    episodeEnd,
    completeEpisodes,
    part,
    track: null,
    artists: [],
    album: null,
    episodeTitle: episodeTitle === '' ? null : episodeTitle,
    templateId,
    template: templateFor(templateId),
    usedBracketEpisode: bracketEpisode,
    lang,
    tags,
  }
}

function recordTag(tags: NameTags, kind: NoiseKind, value: string): void {
  if (kind === 'resolution' && tags.resolution === null) tags.resolution = value
  else if (kind === 'source' && tags.source === null) tags.source = value
  else if (kind === 'codec' && tags.codec === null) tags.codec = value
  else if (kind === 'audio' && tags.audio === null) tags.audio = value
  else if (kind === 'edition' && tags.edition === null) tags.edition = value
  else if (kind === 'group' && tags.group === null) tags.group = value
  else if (kind === 'language' && !tags.languages.includes(value)) tags.languages.push(value)
}

function decideTemplateId(info: {
  season: number | null
  episode: number | null
  completeEpisodes: number | null
  year: number | null
  usedBracketEpisode: boolean
  cnSeasonMarker: boolean
  cnEpisodeMarker: boolean
  sxxeyyMarker: boolean
  eMarker: boolean
  numberedEpisode: boolean
  hasSeasonRange: boolean
}): string {
  if (info.usedBracketEpisode) return 'anime_bracket_episode'
  if (info.cnSeasonMarker && info.cnEpisodeMarker) return 'cn_season_episode'
  if (info.completeEpisodes !== null) return 'complete_episodes'
  if (info.season !== null && info.hasSeasonRange && info.episode === null) return 'season_range'
  if (info.season !== null && info.episode !== null) return info.sxxeyyMarker ? 'sxxeyy' : 'season_episode'
  if (info.episode !== null && info.cnEpisodeMarker) return 'cn_episode'
  if (info.episode !== null && info.eMarker) return 'episode_marker'
  if (info.episode !== null && info.numberedEpisode) return 'numbered_episode'
  if (info.episode !== null) return 'episode'
  if (info.season !== null) return 'season_only'
  if (info.year !== null) return 'title_year'
  return 'plain'
}

function templateFor(templateId: string): string {
  const map: Record<string, string> = {
    anime_bracket_episode: '[group][title][episode]',
    cn_season_episode: '{title} 第{season}季 第{episode}集',
    complete_episodes: '{title} 全{count}集',
    season_range: '{title} S{season}-S{seasonEnd}',
    sxxeyy: '{title}.S{season}E{episode}',
    season_episode: '{title} {season} {episode}',
    cn_episode: '{title} 第{episode}集',
    episode_marker: '{title} E{episode}',
    numbered_episode: '{title} {episode}',
    episode: '{title} {episode}',
    season_only: '{title} S{season}',
    title_year: '{title}.{year}',
    plain: '{title}',
    audio_artist_album_track_title: '{artist} - {album} - {track} - {title}',
    audio_artist_album_title: '{artist} - {album} - {title}',
    audio_artist_title: '{artist} - {title}',
  }
  return map[templateId] ?? '{title}'
}

function computeShapeHint(
  ext: string | null,
  result: Pick<StemResult, 'season' | 'episode' | 'completeEpisodes' | 'seasonEnd' | 'year' | 'title'>,
): ShapeHint {
  if (ext !== null && AUDIO_EXTS.has(ext)) {
    if (ext === 'm4b') return 'audiobook'
    if (result.season !== null || result.episode !== null || result.completeEpisodes !== null) return 'audiobook'
    return 'music'
  }
  if (result.episode !== null || result.season !== null || result.completeEpisodes !== null || result.seasonEnd !== null) {
    return 'tvseries'
  }
  if (ext !== null && VIDEO_EXTS.has(ext)) {
    if (result.year !== null && result.title !== '') return 'movie'
    return 'unknown'
  }
  if (ext !== null && SUBTITLE_EXTS.has(ext)) return 'unknown'
  return 'unknown'
}

function computeConfidence(result: Pick<StemResult, 'title' | 'season' | 'episode' | 'completeEpisodes' | 'year'>, usedParentDir: boolean): number {
  let score = 0.35
  if (result.title !== '') score += 0.25
  if (result.episode !== null || result.season !== null || result.completeEpisodes !== null) score += 0.2
  if (result.year !== null) score += 0.1
  if (usedParentDir) score -= 0.1
  return Math.max(0.1, Math.min(0.99, Number(score.toFixed(2))))
}

function splitPath(raw: string): { fileName: string; baseName: string; extension: string | null; dirs: string[] } {
  const normalized = raw.replace(/\\/g, '/')
  const segments = normalized.split('/').filter((s) => s !== '' && s !== '.')
  const fileName = segments.length > 0 ? segments[segments.length - 1] : raw
  const dirs = segments.slice(0, -1)
  const extMatch = /\.([A-Za-z0-9]{2,5})$/.exec(fileName)
  let extension: string | null = null
  let baseName = fileName
  if (extMatch) {
    extension = extMatch[1].toLowerCase()
    baseName = fileName.slice(0, fileName.length - extMatch[0].length)
  }
  return { fileName, baseName, extension, dirs }
}

/** 只解析单个文件名（不借助父目录） */
export function analyzeMediaFileName(fileName: string): ParsedMediaName {
  return analyzeMediaPath(fileName)
}

/** 解析单个媒体路径：先解析文件名，标题缺失时从父目录回退，并补充缺失的季/年份 */
export function analyzeMediaPath(rawPath: string): ParsedMediaName {
  const { fileName, baseName, extension, dirs } = splitPath(rawPath)
  const stem = parseStem(baseName, extension)
  let title = stem.title
  let alternateTitle = stem.alternateTitle
  let season = stem.season
  let seasonEnd = stem.seasonEnd
  let year = stem.year
  let episode = stem.episode
  let episodeEnd = stem.episodeEnd
  let completeEpisodes = stem.completeEpisodes
  let templateId = stem.templateId
  let template = stem.template
  let usedParentDir = false
  const lang = stem.lang

  if (dirs.length > 0) {
    for (let i = dirs.length - 1; i >= 0 && i >= dirs.length - 5; i -= 1) {
      const segment = cleanDirSegment(dirs[i])
      if (segment === '') continue
      const dirStem = parseStem(segment, null)
      const dirTitleNorm = normalizeTitleForMatch(dirStem.title)
      const genericDir =
        GENERIC_DIR_NAMES.has(segment.toLowerCase()) ||
        (dirTitleNorm !== '' && GENERIC_DIR_NAMES.has(dirTitleNorm))
      if (season === null && dirStem.season !== null) {
        season = dirStem.season
        if (seasonEnd === null) seasonEnd = dirStem.seasonEnd
      }
      if (year === null && dirStem.year !== null) year = dirStem.year
      if (title === '') {
        if (dirStem.title !== '' && !genericDir) {
          title = dirStem.title
          alternateTitle = alternateTitle ?? dirStem.alternateTitle
          usedParentDir = true
        }
      } else if (
        alternateTitle === null &&
        dirStem.title !== '' &&
        !genericDir &&
        normalizeTitleForMatch(dirStem.title) === normalizeTitleForMatch(title)
      ) {
        alternateTitle = dirStem.alternateTitle
      }
    }
  }

  // 文件名本身完全无结构、父目录也未提供有效标题时保持空标题
  if (title === '' && stem.normalizedTitle !== '') title = stem.title

  const normalizedTitle = normalizeTitleForMatch(title)
  const shapeHint = computeShapeHint(extension, { season, episode, completeEpisodes, seasonEnd, year, title })
  // 音频非 dash 布局的标题重塑模板
  if (extension !== null && AUDIO_EXTS.has(extension) && templateId === 'plain') {
    templateId = 'audio_plain'
    template = '{title}'
  }
  if (usedParentDir && templateId === 'plain' && episode !== null) {
    templateId = 'cn_episode'
  }

  return {
    raw: rawPath,
    fileName,
    baseName,
    extension,
    title,
    normalizedTitle,
    alternateTitle,
    year,
    season,
    seasonEnd,
    episode,
    episodeEnd,
    completeEpisodes,
    part: stem.part,
    track: stem.track,
    artists: stem.artists,
    album: stem.album,
    episodeTitle: stem.episodeTitle,
    templateId,
    template,
    shapeHint,
    confidence: computeConfidence({ title, season, episode, completeEpisodes, year }, usedParentDir),
    usedParentDir,
    lang,
    tags: stem.tags,
  }
}
