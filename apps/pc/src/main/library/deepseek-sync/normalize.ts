import { analyzeMediaPath } from '../naming/index.ts'

/** 查询标题规范化：NFKC、trim、空白折叠、小写，`%`/`|` 转义避免键分隔冲突 */
export function normalizeQueryTitle(raw: string): string {
  const base = raw.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  return base.replace(/%/g, '%25').replace(/\|/g, '%7C')
}

export function unescapeQueryTitle(raw: string): string {
  return raw.replace(/%7C/g, '|').replace(/%25/g, '%')
}

export function syncRootKey(title: string, year?: number | null): string {
  const y = typeof year === 'number' && Number.isFinite(year) && year > 0 ? String(Math.trunc(year)) : '0000'
  return `root|${normalizeQueryTitle(title)}|${y}`
}

export function syncEpisodeKey(rootKey: string, season?: number | null, episode?: number | null): string {
  const s = String(season && season > 0 ? Math.trunc(season) : 1).padStart(2, '0')
  const e = String(episode && episode > 0 ? Math.trunc(episode) : 1).padStart(2, '0')
  return `episode|${rootKey}|S${s}E${e}`
}

export function syncKeyOf(input: {
  title: string
  year?: number | null
  season?: number | null
  episode?: number | null
}): string {
  const root = syncRootKey(input.title, input.year)
  if (input.episode !== null && input.episode !== undefined) return syncEpisodeKey(root, input.season, input.episode)
  return root
}

export function resolveEpisodeRootKey(key: string): string | null {
  if (!key.startsWith('episode|')) return null
  const rest = key.slice('episode|'.length)
  const at = rest.lastIndexOf('|S')
  if (at <= 0) return null
  return rest.slice(0, at)
}

export function parseSyncKey(key: string): {
  target: 'root' | 'episode'
  title: string
  year: number | null
  season: number | null
  episode: number | null
} {
  if (key.startsWith('episode|')) {
    const rootKey = resolveEpisodeRootKey(key)
    const tail = key.slice(key.lastIndexOf('|S') + 2)
    const m = /^(\d+)E(\d+)$/.exec(tail)
    const inner = rootKey ? parseSyncKey(rootKey) : { title: '', year: null }
    return {
      target: 'episode',
      title: inner.title,
      year: inner.year,
      season: m ? Number(m[1]) : 1,
      episode: m ? Number(m[2]) : 1,
    }
  }
  const parts = key.split('|')
  const title = unescapeQueryTitle(parts[1] ?? '')
  const rawYear = parts[2] ?? '0000'
  const year = /^\d{4}$/.test(rawYear) && rawYear !== '0000' ? Number(rawYear) : null
  return { target: 'root', title, year, season: null, episode: null }
}

export interface PathClue {
  /** 归一化查询标题（用于同步键） */
  title: string
  /** 清洗后的展示标题（保留原始大小写，用于名称列/候选展示） */
  displayTitle: string
  year: number | null
  season: number | null
  episode: number | null
  isEpisode: boolean
}

/** 从文件名/父目录线索解析查询对象；季号缺失的集号按虚拟第 1 季，与 bind.ts 一致 */
export function clueFromPathDetailed(relPath: string): PathClue {
  const parsed = analyzeMediaPath(relPath)
  const rawTitle = parsed.title !== '' ? parsed.title : parsed.baseName
  const title = normalizeQueryTitle(rawTitle)
  const isEpisode = parsed.episode !== null
  return {
    title,
    displayTitle: rawTitle.trim(),
    year: parsed.year,
    season: isEpisode ? parsed.season ?? 1 : null,
    episode: parsed.episode,
    isEpisode,
  }
}

export function clueFromPath(relPath: string): {
  title: string
  year: number | null
  season: number | null
  episode: number | null
  isEpisode: boolean
} {
  const detailed = clueFromPathDetailed(relPath)
  return {
    title: detailed.title,
    year: detailed.year,
    season: detailed.season,
    episode: detailed.episode,
    isEpisode: detailed.isEpisode,
  }
}

export function isGarbageTitle(title: string): boolean {
  const t = title.trim()
  if (t === '') return true
  if (/^[\d\s\p{P}\p{S}]+$/u.test(t)) return true
  return t.replace(/[^\p{L}\p{N}]/gu, '').length < 2
}
