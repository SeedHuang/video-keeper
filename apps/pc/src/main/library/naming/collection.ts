import { analyzeMediaPath, type ParsedMediaName, type ShapeHint } from './analyze.ts'

export interface CollectionEpisode {
  path: string
  season: number | null
  episode: number | null
  episodeEnd: number | null
  /** 该文件覆盖的集号（范围/全N集会被展开） */
  episodeNumbers: number[]
  episodeTitle: string | null
  analysis: ParsedMediaName
}

export interface MediaWorkGroup {
  workKey: string
  title: string
  alternateTitle: string | null
  year: number | null
  shapeHint: ShapeHint
  templateIds: string[]
  episodes: CollectionEpisode[]
  /** 归属该作品的全部单集编号（展开范围、去重、升序） */
  episodeNumbers: number[]
  items: ParsedMediaName[]
  confidence: number
}

export interface CollectionAnalysis {
  works: MediaWorkGroup[]
  ungrouped: ParsedMediaName[]
}

const MAX_EXPAND_EPISODES = 1000

function expandEpisodeNumbers(analysis: ParsedMediaName): number[] {
  const set = new Set<number>()
  if (analysis.episode !== null) {
    const start = analysis.episode
    const end = analysis.episodeEnd !== null && analysis.episodeEnd >= start ? analysis.episodeEnd : start
    if (end - start + 1 <= MAX_EXPAND_EPISODES) {
      for (let n = start; n <= end; n += 1) set.add(n)
    } else {
      set.add(start)
    }
  } else if (analysis.completeEpisodes !== null && analysis.completeEpisodes > 0) {
    const count = Math.min(analysis.completeEpisodes, MAX_EXPAND_EPISODES)
    for (let n = 1; n <= count; n += 1) set.add(n)
  }
  return [...set].sort((a, b) => a - b)
}

function primaryGroupKey(analysis: ParsedMediaName): string {
  const t = analysis.normalizedTitle
  if (analysis.shapeHint === 'music' || analysis.shapeHint === 'audiobook') {
    const album = analysis.album !== null ? analysis.album.normalize('NFKC').toLowerCase() : ''
    const artists = analysis.artists.map((a) => a.normalize('NFKC').toLowerCase()).join(',')
    if (album !== '') return `audio|${album}|${artists}`
    return `audio|${t}|${artists}`
  }
  const hasEpisodeSignal =
    analysis.episode !== null ||
    analysis.season !== null ||
    analysis.seasonEnd !== null ||
    analysis.completeEpisodes !== null ||
    analysis.shapeHint === 'tvseries'
  if (hasEpisodeSignal) return `tv|${t}`
  return `other|${t}|${analysis.year ?? ''}`
}

/**
 * 对一组媒体路径做确定性名称模式分析，并按作品归组：
 * - 同一剧名的零散命名（E01 / 第一季第三集 / S01E01）会合并到同一 tv 作品；
 * - 音频按专辑/歌手归组；电影按标题+年份归组。
 */
export function analyzeCollection(paths: string[]): CollectionAnalysis {
  const analyses = paths.map((p) => analyzeMediaPath(p))
  const groups = new Map<string, ParsedMediaName[]>()
  const ungrouped: ParsedMediaName[] = []
  for (const a of analyses) {
    if (a.normalizedTitle === '') {
      ungrouped.push(a)
      continue
    }
    const key = primaryGroupKey(a)
    const list = groups.get(key)
    if (list) list.push(a)
    else groups.set(key, [a])
  }

  const works: MediaWorkGroup[] = []
  for (const [key, items] of groups) {
    const first = items[0]
    const title = items.find((i) => i.title !== '')?.title ?? first.title
    const alternateTitle = items.find((i) => i.alternateTitle !== null)?.alternateTitle ?? null
    const year = items.find((i) => i.year !== null)?.year ?? null
    const isTv = key.startsWith('tv|') || items.some((i) => i.shapeHint === 'tvseries')
    const shapeHint: ShapeHint = isTv
      ? 'tvseries'
      : items.some((i) => i.shapeHint === 'music' || i.shapeHint === 'audiobook')
        ? items.find((i) => i.shapeHint === 'music' || i.shapeHint === 'audiobook')!.shapeHint
        : first.shapeHint
    const episodes: CollectionEpisode[] = []
    const allEpisodeNumbers = new Set<number>()
    for (const item of items) {
      const nums = expandEpisodeNumbers(item)
      for (const n of nums) allEpisodeNumbers.add(n)
      if (
        item.episode !== null ||
        item.completeEpisodes !== null ||
        item.season !== null ||
        item.seasonEnd !== null ||
        item.shapeHint === 'tvseries'
      ) {
        episodes.push({
          path: item.raw,
          season: item.season,
          episode: item.episode,
          episodeEnd: item.episodeEnd,
          episodeNumbers: nums,
          episodeTitle: item.episodeTitle,
          analysis: item,
        })
      }
    }
    episodes.sort((a, b) => {
      const sa = a.season ?? 9999
      const sb = b.season ?? 9999
      if (sa !== sb) return sa - sb
      const ea = a.episode ?? (a.episodeNumbers[0] ?? 9999)
      const eb = b.episode ?? (b.episodeNumbers[0] ?? 9999)
      if (ea !== eb) return ea - eb
      return a.path.localeCompare(b.path)
    })
    const templateIds = [...new Set(items.map((i) => i.templateId))].sort()
    const confidence = Math.min(0.99, Math.max(...items.map((i) => i.confidence)) + (items.length > 1 ? 0.03 : 0))
    const normalizedTitle = first.normalizedTitle
    const workKey = isTv
      ? `tvseries|${normalizedTitle}|${year ?? '0000'}`
      : shapeHint === 'music' || shapeHint === 'audiobook'
        ? `audio|${first.normalizedTitle}|${first.album?.normalize('NFKC').toLowerCase() ?? ''}`
        : `${shapeHint}|${normalizedTitle}|${year ?? '0000'}`
    works.push({
      workKey,
      title,
      alternateTitle,
      year,
      shapeHint,
      templateIds,
      episodes,
      episodeNumbers: [...allEpisodeNumbers].sort((a, b) => a - b),
      items,
      confidence: Number(confidence.toFixed(2)),
    })
  }
  works.sort((a, b) => a.workKey.localeCompare(b.workKey))
  return { works, ungrouped }
}
