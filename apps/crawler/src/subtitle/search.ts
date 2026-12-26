import type { DatabaseSync } from 'node:sqlite'
import { resolveIpParents } from '../../../pc/src/main/library/hierarchy.ts'
import type { SubtitleQuery } from './provider.ts'

/** 通用分集标题（第 1 集 / Episode 7 / 7）不适合当检索词 */
const GENERIC_EPISODE_TITLE = /^(第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[集话話回]|ep(?:isode)?\s*\d+|\d+)$/i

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

export function normalizeRomanDigits(input: string): string {
  return input.replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/g, (ch) => ROMAN_DIGITS[ch] ?? ch)
}

interface IpRow {
  id: string
  kind: string
  title: string
  year: number | null
  season: number | null
  episode: number | null
  foreign_name: string | null
}

interface TitleRow {
  title: string | null
  foreign_name: string | null
  year: number | null
}

export interface SubtitleSearchTarget {
  /** 主标题：剧集取剧名，电影取自身片名 */
  primaryTitle: string
  year: number | null
  /** 依次尝试的检索词（去重，最多 4 条）：主标题 → 去掉年份 → 外文名/别名 */
  queries: SubtitleQuery[]
  /** 评分时认可的片名：主标题、外文名、集名、罗马数字转数字变体等 */
  titles: string[]
  /** 任务记录 query 字段的展示文本 */
  label: string
  /** 单集上下文：用于淘汰别的集数的候选字幕 */
  season: number | null
  episode: number | null
}

function titleVariants(title: string): string[] {
  const out: string[] = []
  const push = (raw: string) => {
    const value = raw.trim()
    if (value !== '' && !out.includes(value)) out.push(value)
  }
  push(title)
  const digits = normalizeRomanDigits(title)
  push(digits)
  const parts = digits
    .split(/[：:·\-—–/]/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2)
  if (parts.length > 1) push(parts[0] as string)
  return out
}

/**
 * 为 IP 生成字幕检索目标：
 * - 单集用所属剧名（如「幻视任务」）而不是集标题（如「Immolation」），并补充英文名/季名；
 * - 电影补充罗马数字转数字、冒号前主名、外文名等兜底检索词。
 */
export function buildSubtitleSearchTarget(libraryDb: DatabaseSync, ipId: string): SubtitleSearchTarget | null {
  const row = libraryDb
    .prepare('SELECT id, kind, title, year, season, episode, foreign_name FROM library_ip WHERE id = ?')
    .get(ipId) as IpRow | undefined
  if (row === undefined) return null

  const title = row.title.trim()
  const foreign = typeof row.foreign_name === 'string' ? row.foreign_name.trim() : ''
  const titles: string[] = []
  const pushTitle = (raw: string) => {
    const value = raw.trim()
    if (value !== '' && !titles.includes(value)) titles.push(value)
  }
  const queries: SubtitleQuery[] = []
  const pushQuery = (rawTitle: string, year: number | null) => {
    const qTitle = rawTitle.trim()
    if (qTitle === '' || queries.length >= 4) return
    if (queries.some((query) => query.title === qTitle && (query.year ?? null) === year)) return
    queries.push({ title: qTitle, year })
  }

  if (row.kind === 'episode') {
    const parents = resolveIpParents(libraryDb, ipId)
    const season = parents.seasonId
      ? (libraryDb.prepare('SELECT title, foreign_name, year FROM library_ip WHERE id = ?').get(parents.seasonId) as
          | TitleRow
          | undefined)
      : undefined
    const series = parents.seriesId
      ? (libraryDb.prepare('SELECT title, foreign_name, year FROM library_ip WHERE id = ?').get(parents.seriesId) as
          | TitleRow
          | undefined)
      : undefined
    const seriesTitle = (series?.title ?? '').trim()
    const seriesForeign = (series?.foreign_name ?? '').trim()
    const seasonTitle = (season?.title ?? '').trim()
    const primary = seriesTitle !== '' ? seriesTitle : seasonTitle !== '' ? seasonTitle : title
    const year = series?.year ?? row.year
    const generic = title === '' || GENERIC_EPISODE_TITLE.test(title)

    pushTitle(primary)
    pushTitle(seriesForeign)
    if (seasonTitle !== '' && seasonTitle !== primary) pushTitle(seasonTitle)
    if (!generic && title !== primary) pushTitle(title)

    pushQuery(primary, year)
    pushQuery(primary, null)
    if (seriesForeign !== '' && seriesForeign !== primary) {
      pushQuery(seriesForeign, year)
      pushQuery(seriesForeign, null)
    }
    if (!generic && title !== primary) pushQuery(`${primary} ${title}`, year)
    // 季节点标题常是英文名（如 VisionQuest），剧节点 missing foreign 时补上
    if (seasonTitle !== '' && seasonTitle !== primary && seasonTitle !== seriesForeign) {
      pushQuery(seasonTitle, year)
    }

    const tag =
      row.season !== null && row.episode !== null
        ? `S${String(row.season).padStart(2, '0')}E${String(row.episode).padStart(2, '0')}`
        : ''
    const label = [primary, tag].filter((part) => part !== '').join(' ').trim()
    return { primaryTitle: primary, year, queries, titles, label, season: row.season, episode: row.episode }
  }

  pushTitle(title)
  pushTitle(foreign)
  for (const variant of titleVariants(title)) pushTitle(variant)

  pushQuery(title, row.year)
  const digitTitle = normalizeRomanDigits(title)
  if (digitTitle !== title) pushQuery(digitTitle, row.year)
  const parts = digitTitle
    .split(/[：:·\-—–/]/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2)
  if (parts.length > 1) pushQuery(parts[0] as string, row.year)
  else pushQuery(digitTitle, null)
  if (foreign !== '') {
    pushQuery(foreign, row.year)
    pushQuery(foreign, null)
  }
  if (queries.length === 0) pushQuery(title, row.year)

  const label = row.year === null ? title : `${title} ${row.year}`
  return { primaryTitle: title, year: row.year, queries, titles, label, season: null, episode: null }
}

/** 依次可尝试的检索词：目标没带 query 时退回主标题 */
export function searchQueriesOf(target: SubtitleSearchTarget): SubtitleQuery[] {
  return target.queries.length > 0 ? target.queries : [{ title: target.primaryTitle, year: target.year }]
}
