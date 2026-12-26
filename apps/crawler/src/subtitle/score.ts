import type { SubtitleCandidate } from './provider.ts'

/** 三档分值：片名 + 年份 40、文件名 release / 分辨率 30、hash 精确 50（S-49） */
export const SCORE_NAME_YEAR = 40
export const SCORE_FILE_NAME = 30
export const SCORE_HASH = 50
/** 单集候选命中同一 SxxExx / 第 N 集时加分，避免不同集数互相抢绑定 */
export const SCORE_EPISODE = 20
/** ≥60 自动绑定、40–59 待确认、<40 丢弃 */
export const BIND_THRESHOLD = 60
export const CANDIDATE_THRESHOLD = 40

export const RELEASE_TOKENS = ['1080p', '2160p', '720p', '480p', 'bluray', 'remux', 'web-dl', 'webrip', 'hdtv']

export interface ScoreFlags {
  nameYear: boolean
  fileName: boolean
  hash: boolean
}

export interface ScoreContext {
  title: string
  /** 备选片名（剧集外文名、集名、罗马数字转数字变体等）：命中任意一个都算片名匹配 */
  altTitles?: string[]
  year?: number | null
  /** 视频文件名：用来比对 release / 分辨率 */
  fileName?: string | null
  hash?: string | null
  /** 单集上下文：候选带明确分集号但不一致时直接淘汰 */
  season?: number | null
  episode?: number | null
}

interface EpisodeTag {
  season: number | null
  episode: number
}

/** 从候选标题 / 文件名里解析 S01E07、第 7 集、E07 这类分集号 */
export function episodeTagOf(value: string): EpisodeTag | null {
  const sxe = /s(\d{1,2})[\s._-]*e(\d{1,3})/i.exec(value)
  if (sxe) return { season: Number(sxe[1]), episode: Number(sxe[2]) }
  const cn = /第\s*(\d{1,3})\s*[集话話]/.exec(value)
  if (cn) return { season: null, episode: Number(cn[1]) }
  const eOnly = /(?:^|[^a-z0-9])e(?:p)?(\d{1,3})(?:[^a-z0-9]|$)/i.exec(value)
  if (eOnly) return { season: null, episode: Number(eOnly[1]) }
  return null
}

/** `match` 命中当前集；`mismatch` 明确是别的集；`none` 没写集号（如整季包） */
export function episodeMatched(candidate: SubtitleCandidate, context: ScoreContext): 'match' | 'mismatch' | 'none' {
  const episode = context.episode
  if (episode === undefined || episode === null) return 'none'
  const values = [candidate.release, candidate.fileName, candidate.title].filter(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  )
  const tags: EpisodeTag[] = []
  for (const value of values) {
    const tag = episodeTagOf(value)
    if (tag !== null) tags.push(tag)
  }
  if (tags.length === 0) return 'none'
  const season = context.season ?? null
  const exact = tags.some(
    (tag) => tag.episode === episode && (tag.season === null || season === null || tag.season === season),
  )
  return exact ? 'match' : 'mismatch'
}

export type SubtitleVerdict = 'bound' | 'candidate' | 'rejected'

export function normalize(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
}

export function scoreFlags(flags: ScoreFlags): number {
  return (
    (flags.nameYear ? SCORE_NAME_YEAR : 0) + (flags.fileName ? SCORE_FILE_NAME : 0) + (flags.hash ? SCORE_HASH : 0)
  )
}

/** 只在阈值比较处判档，不做四舍五入：59.5 仍算 `< 60` 归候选 */
export function verdictOf(score: number): SubtitleVerdict {
  if (score >= BIND_THRESHOLD) return 'bound'
  if (score >= CANDIDATE_THRESHOLD) return 'candidate'
  return 'rejected'
}

export function titleMatched(candidate: SubtitleCandidate, context: ScoreContext): boolean {
  const wantedTitles = [context.title, ...(context.altTitles ?? [])]
    .map((title) => normalize(title))
    .filter((title) => title !== '')
  if (wantedTitles.length === 0) return false
  const values = [candidate.title, candidate.release, candidate.fileName].filter(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  )
  return values.some((value) => {
    const found = normalize(value)
    if (found === '') return false
    return wantedTitles.some((wanted) => {
      if (found.includes(wanted)) return true
      return wanted.includes(found) && found.length >= 2
    })
  })
}

export function fileNameMatched(candidate: SubtitleCandidate, context: ScoreContext): boolean {
  const runtime = context.fileName
  if (runtime === undefined || runtime === null || runtime.trim() === '') return false
  const release = candidate.release ?? candidate.fileName ?? ''
  if (release.trim() === '') return false
  const runtimeNorm = normalize(runtime)
  const releaseNorm = normalize(release)
  return RELEASE_TOKENS.some((token) => runtimeNorm.includes(token) && releaseNorm.includes(token))
}

export function hashMatched(candidate: SubtitleCandidate, context: ScoreContext): boolean {
  if (context.hash === undefined || context.hash === null || context.hash.trim() === '') return false
  if (candidate.hash === null || candidate.hash.trim() === '') return false
  return candidate.hash.trim().toLowerCase() === context.hash.trim().toLowerCase()
}

export function scoreCandidate(candidate: SubtitleCandidate, context: ScoreContext): number {
  return scoreFlags({
    nameYear: titleMatched(candidate, context),
    fileName: fileNameMatched(candidate, context),
    hash: hashMatched(candidate, context),
  })
}

export function judgeCandidate(
  candidate: SubtitleCandidate,
  context: ScoreContext,
): { score: number; verdict: SubtitleVerdict } {
  const episode = episodeMatched(candidate, context)
  if (episode === 'mismatch') return { score: 0, verdict: 'rejected' }
  const score = scoreCandidate(candidate, context) + (episode === 'match' ? SCORE_EPISODE : 0)
  return { score, verdict: verdictOf(score) }
}
