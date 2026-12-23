import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

export type IpKind = 'movie' | 'tvseries' | 'season' | 'episode' | 'shortVideo' | 'music' | 'album' | 'audiobook'

/** 物料身份 = 相对 `resource` 的路径（`library/index.md:39`） */
export function matId(relPath: string): string {
  return `mat_${createHash('sha256').update(relPath).digest('hex').slice(0, 32)}`
}

/** 规范化标题：全角转半角、去空格、统一小写；不做拼音或翻译（`library/index.md:41`） */
export function normalizeTitle(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
}

export interface IpInput {
  kind: IpKind
  title: string
  year?: number | null
  season?: number | null
  episode?: number | null
}

/** IP 身份只吃 `kind + 规范化标题 + 年份 + 季集号`（`library/index.md:37`） */
export function computeIpId(input: IpInput): string {
  const payload = [
    input.kind,
    normalizeTitle(input.title),
    input.year ?? '',
    input.season ?? '',
    input.episode ?? '',
  ].join('|')
  return `ip_${createHash('sha256').update(payload).digest('hex').slice(0, 32)}`
}

const LANG_TOKENS = ['zh', 'chs', 'cht', 'en', 'ja', 'und']

export interface ParsedName {
  title: string
  year: number | null
  season: number | null
  episode: number | null
  lang: string | null
}

/** 从文件名解析标题、年份、季集号与语言后缀；取不到就留空，不猜 */
export function parseMediaName(fileName: string): ParsedName {
  const noExt = fileName.replace(/\.[^.]+$/, '')
  const segs = noExt.split('.')
  let lang: string | null = null
  const tail = segs[segs.length - 1]?.toLowerCase()
  if (segs.length > 1 && LANG_TOKENS.includes(tail)) {
    lang = tail
    segs.pop()
  }

  let base = segs.join('.')
  let season: number | null = null
  let episode: number | null = null
  const ep = base.match(/[Ss](\d{1,2})[Ee](\d{1,3})/)
  if (ep?.index !== undefined) {
    season = Number(ep[1])
    episode = Number(ep[2])
    base = base.slice(0, ep.index)
  }

  let year: number | null = null
  const y = base.match(/[.(](\d{4})[).]?$/)
  if (y) {
    year = Number(y[1])
    base = base.slice(0, y.index)
  }

  const title = base.replace(/[._]+/g, ' ').trim()
  return { title: title || noExt, year, season, episode, lang }
}

export function insertPendingFile(
  db: DatabaseSync,
  row: { relPath: string; kind: string; format: string; size: number; mtime: number; now: number },
): void {
  db.prepare(
    `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, probe_state, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 'usable', ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       size_bytes = excluded.size_bytes,
       mtime      = excluded.mtime,
       probe_state = CASE
         WHEN library_file.size_bytes <> excluded.size_bytes OR library_file.mtime <> excluded.mtime
         THEN 'pending' ELSE library_file.probe_state END,
       state      = CASE WHEN library_file.state = 'missing' THEN 'usable' ELSE library_file.state END,
       updated_at = CASE
         WHEN library_file.size_bytes <> excluded.size_bytes OR library_file.mtime <> excluded.mtime
         THEN excluded.updated_at ELSE library_file.updated_at END`,
  ).run(matId(row.relPath), row.relPath, row.kind, row.format, row.size, row.mtime, row.now, row.now)
}
