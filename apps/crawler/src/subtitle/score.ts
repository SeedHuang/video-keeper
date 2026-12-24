import type { SubtitleCandidate } from './provider.ts'

/** 三档分值：片名 + 年份 40、文件名 release / 分辨率 30、hash 精确 50（S-49） */
export const SCORE_NAME_YEAR = 40
export const SCORE_FILE_NAME = 30
export const SCORE_HASH = 50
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
  year?: number | null
  /** 视频文件名：用来比对 release / 分辨率 */
  fileName?: string | null
  hash?: string | null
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
  const wanted = normalize(context.title)
  if (wanted === '') return false
  const values = [candidate.title, candidate.release, candidate.fileName].filter(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  )
  return values.some((value) => {
    const found = normalize(value)
    if (found.includes(wanted)) return true
    return wanted.includes(found) && found.length >= 2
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
  const score = scoreCandidate(candidate, context)
  return { score, verdict: verdictOf(score) }
}
