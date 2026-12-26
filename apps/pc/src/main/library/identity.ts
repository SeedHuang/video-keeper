import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

export type IpKind = 'movie' | 'tvseries' | 'season' | 'episode' | 'shortVideo' | 'music' | 'album' | 'audiobook' | 'origin'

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

/**
 * 分组节点身份：`ip_` + hash(kind + 上级 id + 序号 / 名称)（`library/index.md:38`）。
 * 剧集用规范化标题；季用剧 id + 季号；虚拟第 1 季与真实第 1 季同 key。
 */
export function computeGroupId(kind: 'tvseries' | 'season' | 'album', parentId: string, key: string): string {
  const payload = [kind, parentId, key].join('|')
  return `ip_${createHash('sha256').update(payload).digest('hex').slice(0, 32)}`
}

/** 旧文件保护：已有绑定的物料不重算 id（Q-9 / Q-11 风险对策） */
export function shouldKeepOldId(hasExistingBinding: boolean): boolean {
  return hasExistingBinding
}

const LANG_TOKENS = ['zh', 'chs', 'cht', 'en', 'ja', 'und']

export interface ParsedName {
  title: string
  year: number | null
  season: number | null
  episode: number | null
  lang: string | null
}

/** release 词：分辨率 / 编码 / 片源，占位但不进标题，也不参与年份与集号判定 */
const RELEASE_RE = /(?:^|[.\s_-])(H\.?26[45]|x26[45]|1080p|2160p|720p|480p|4k|bluray|web[-.]?dl|webrip|hdtv)(?=$|[.\s_-])/gi

/**
 * 从文件名解析标题、年份、季集号与语言后缀；取不到就留空，不猜（Q-8）。
 * 集号白名单：`S01E01`、独立 `E01`、`第N集`；后两者季号落虚拟第 1 季（season=1）。
 */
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
  // 切片前的完整基础名：年份可能出现在集号之后（如 `九门.S02E03.2026.1080p`）
  const fullName = base
  let season: number | null = null
  let episode: number | null = null
  const sxxexx = base.match(/[Ss](\d{1,2})[Ee](\d{1,3})/)
  if (sxxexx?.index !== undefined) {
    season = Number(sxxexx[1])
    episode = Number(sxxexx[2])
    base = base.slice(0, sxxexx.index)
  } else {
    const eOnly = base.match(/(?<![A-Za-z0-9])[Ee][Pp]?[._-]?(\d{1,3})(?![0-9])/)
    const zhEp = base.match(/第\s*(\d{1,3})\s*集/)
    const hit = eOnly ?? zhEp
    if (hit?.index !== undefined) {
      season = 1
      episode = Number(hit[1])
      base = base.slice(0, hit.index)
    }
  }

  // 年份：从完整基础名取最后一个非分辨率 4 位年（紧邻 p/P 的 2160p / 1080p 不算）
  let year: number | null = null
  const yearRe = /(?<![0-9])(19|20)\d{2}(?![0-9pP])/g
  let found: RegExpExecArray | null
  while ((found = yearRe.exec(fullName)) !== null) {
    year = Number(found[0])
  }
  if (year !== null) {
    base = base.replace(new RegExp(`(?<![0-9])${year}(?![0-9pP])`), ' ')
  }

  // 清理 release 词与分隔符；清不出标题时回退原始文件名
  const cleaned = base.replace(RELEASE_RE, ' ').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return { title: cleaned || noExt, year, season, episode, lang }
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
       hash = CASE
         WHEN library_file.size_bytes <> excluded.size_bytes OR library_file.mtime <> excluded.mtime
         THEN NULL ELSE library_file.hash END,
       -- 重封装中（pending/packing）的文件被替换属于自身流程，保留原始 hash 与重封装状态供恢复收尾；
       -- 其余状态视为用户换了文件，重封装判定与原始 hash 一起作废
       origin_hash = CASE
         WHEN (library_file.size_bytes <> excluded.size_bytes OR library_file.mtime <> excluded.mtime)
           AND library_file.pack_state NOT IN ('pending', 'packing')
         THEN NULL ELSE library_file.origin_hash END,
       pack_state = CASE
         WHEN (library_file.size_bytes <> excluded.size_bytes OR library_file.mtime <> excluded.mtime)
           AND library_file.pack_state NOT IN ('pending', 'packing')
         THEN 'none' ELSE library_file.pack_state END,
       pack_error = CASE
         WHEN (library_file.size_bytes <> excluded.size_bytes OR library_file.mtime <> excluded.mtime)
           AND library_file.pack_state NOT IN ('pending', 'packing')
         THEN NULL ELSE library_file.pack_error END,
       updated_at = CASE
         WHEN library_file.size_bytes <> excluded.size_bytes OR library_file.mtime <> excluded.mtime
         THEN excluded.updated_at ELSE library_file.updated_at END`,
  ).run(matId(row.relPath), row.relPath, row.kind, row.format, row.size, row.mtime, row.now, row.now)
}
