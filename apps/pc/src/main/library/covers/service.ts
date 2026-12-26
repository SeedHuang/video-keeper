import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Logger } from '../../logging/logger.ts'
import { readMergeOverride, writeMergeOverride } from '../merge.ts'
import {
  COVER_USER_AGENT,
  findLocalCoverFile,
  searchDoubanCovers,
  searchItunesCovers,
  searchKugouCovers,
  searchMusicBrainzCovers,
  searchTmdbCovers,
  type CoverCandidate,
  type CoverQuery,
  type CoverSource,
} from './providers.ts'

export const COVER_ROUTE_PREFIX = '/api/library/cover/'
export const COVER_KINDS: ReadonlySet<string> = new Set(['music', 'audiobook', 'movie', 'tvseries'])

const MAX_COVER_BYTES = 5 * 1024 * 1024
const ALLOWED_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif'] as const

export interface CoverServiceDeps {
  db: DatabaseSync
  /** 本地封面缓存目录，例如 `<dataRoot>/cache/covers` */
  coversDir: string
  getResourceRoot?: () => string | null
  /** 酷狗兜底开关（默认关闭） */
  isKugouEnabled: () => boolean
  /** TMDB 读访问令牌；未配置时影视封面跳过 TMDB */
  getTmdbToken?: () => string | null
  fetchImpl?: typeof fetch
  now?: () => number
  timeoutMs?: number
  /** 可选：用于从音频文件提取内嵌封面；缺省或 null 跳过 */
  ffmpegPath?: string | null
  logger?: Pick<Logger, 'warn'>
}

export interface CoverResolveResult {
  ok: boolean
  poster: string | null
  source?: CoverSource | 'cache'
}

interface IpCoverRow {
  id: string
  kind: string
  title: string
  year: number | null
  foreign_name: string | null
  poster: string | null
}

export function sanitizeCoverId(ipId: string): string | null {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(ipId)) return null
  return ipId
}

/** 已缓存的本地封面文件路径；不存在返回 null */
export function coverFilePath(coversDir: string, ipId: string): string | null {
  const safe = sanitizeCoverId(ipId)
  if (!safe) return null
  for (const ext of ALLOWED_EXTS) {
    const p = join(coversDir, `${safe}.${ext}`)
    if (existsSync(p)) return p
  }
  return null
}

export function mimeOfCoverFile(file: string): string {
  const lower = file.toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  return 'image/jpeg'
}

function detectImageExt(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png'
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp'
  }
  const ascii = bytes.toString('ascii', 0, 6)
  if (ascii === 'GIF87a' || ascii === 'GIF89a') return 'gif'
  return null
}

function extractEmbeddedCover(ffmpegPath: string | null | undefined, file: string): Buffer | null {
  if (!ffmpegPath) return null
  try {
    const out = execFileSync(
      ffmpegPath,
      ['-v', 'error', '-i', file, '-an', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'],
      { maxBuffer: MAX_COVER_BYTES + 4096, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    return out.length > 0 && out.length <= MAX_COVER_BYTES ? Buffer.from(out) : null
  } catch {
    return null
  }
}

export class CoverService {
  private readonly deps: CoverServiceDeps
  private readonly coversDir: string
  private readonly fetchImpl: typeof fetch

  constructor(deps: CoverServiceDeps) {
    this.deps = deps
    this.coversDir = deps.coversDir
    this.fetchImpl = deps.fetchImpl ?? fetch
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  private timeoutSignal(): AbortSignal | undefined {
    const ms = this.deps.timeoutMs ?? 8000
    if (ms <= 0) return undefined
    try {
      return AbortSignal.timeout(ms)
    } catch {
      return undefined
    }
  }

  /** 为单个 IP 解析封面：本地优先；音乐/有声书走 iTunes→MusicBrainz→酷狗（可选），影视走 TMDB */
  async resolveForIp(ipId: string): Promise<CoverResolveResult> {
    const db = this.deps.db
    const row = db
      .prepare('SELECT id, kind, title, year, foreign_name, poster FROM library_ip WHERE id = ?')
      .get(ipId) as IpCoverRow | undefined
    if (!row) return { ok: false, poster: null }
    if (!COVER_KINDS.has(row.kind)) return { ok: false, poster: row.poster }
    const cached = row.poster !== null && row.poster.startsWith(COVER_ROUTE_PREFIX) ? coverFilePath(this.coversDir, ipId) : null
    // 旧版本曾把视频首帧抽成 PNG 当影视封面；影视缓存为 PNG 时视为可疑，重新走 TMDB/海报兜底自愈
    const suspectVideoFrame = cached !== null && (row.kind === 'movie' || row.kind === 'tvseries') && cached.toLowerCase().endsWith('.png')
    if (cached && !suspectVideoFrame) return { ok: true, poster: row.poster, source: 'cache' }

    const files = this.materialFiles(ipId)
    const credits = this.collectArtists(ipId)
    const query: CoverQuery = {
      title: row.title,
      kind: row.kind,
      artists: credits.artists,
      album: credits.album,
      localDirs: this.localDirsOf(files),
      year: row.year,
      foreignTitle: row.foreign_name,
    }
    if (query.title.trim() === '') return { ok: false, poster: row.poster }

    // 1) 本地同目录封面图
    const localFile = findLocalCoverFile(query.localDirs)
    if (localFile) {
      const saved = this.saveBytes(ipId, this.readLocalImage(localFile))
      if (saved) return this.commitPoster(ipId, saved, 'local')
    }
    // 2) 本地音频内嵌封面（只对音频类提取；视频用 ffmpeg 抽首帧会得到黑屏/视频画面，不是海报）
    if (row.kind === 'music' || row.kind === 'audiobook') {
      for (const file of files.slice(0, 3)) {
        const bytes = extractEmbeddedCover(this.deps.ffmpegPath, file)
        if (!bytes) continue
        const saved = this.saveBytes(ipId, bytes)
        if (saved) return this.commitPoster(ipId, saved, 'local')
      }
    }

    // 3) 在线源
    const providers: Array<() => Promise<CoverCandidate[]>> = []
    if (row.kind === 'movie' || row.kind === 'tvseries') {
      // 豆瓣无需令牌且国内可直连，作为影视封面首选；TMDB 作为国际作品/备用源
      providers.push(() => searchDoubanCovers(query, this.fetchWithTimeout()))
      const tmdbToken = (this.deps.getTmdbToken?.() ?? '').trim()
      if (tmdbToken !== '') {
        providers.push(() => searchTmdbCovers(query, this.fetchWithTimeout(), tmdbToken))
      }
    } else {
      providers.push(() => searchItunesCovers(query, this.fetchWithTimeout()))
      providers.push(() => searchMusicBrainzCovers(query, this.fetchWithTimeout()))
      if (this.deps.isKugouEnabled()) {
        providers.push(() => searchKugouCovers(query, this.fetchWithTimeout()))
      }
    }
    for (const runProvider of providers) {
      let candidates: CoverCandidate[] = []
      try {
        candidates = await runProvider()
      } catch (err) {
        this.deps.logger?.warn('封面源查询失败', { err: String(err) })
        continue
      }
      for (const candidate of candidates) {
        if (typeof candidate.url !== 'string' || candidate.url === '') continue
        const bytes = await this.downloadImage(candidate.url)
        if (!bytes) continue
        const saved = this.saveBytes(ipId, bytes)
        if (saved) return this.commitPoster(ipId, saved, candidate.source)
      }
    }
    // 4) 已有外部海报地址（如 DeepSeek/豆瓣返回）作为兜底下载并缓存，避免浏览器直连被防盗链拦截
    if (row.poster !== null && /^https?:\/\//i.test(row.poster)) {
      const bytes = await this.downloadImage(row.poster)
      if (bytes) {
        const saved = this.saveBytes(ipId, bytes)
        if (saved) return this.commitPoster(ipId, saved, 'local')
      }
    }
    return { ok: false, poster: row.poster }
  }

  private fetchWithTimeout(): typeof fetch {
    return ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const signal = this.timeoutSignal()
      return this.fetchImpl(input, signal ? { ...(init ?? {}), signal } : init)
    }) as typeof fetch
  }

  private materialFiles(ipId: string): string[] {
    const rows = this.deps.db
      .prepare(
        `SELECT f.path FROM library_binding b JOIN library_file f ON f.id = b.material_id
         WHERE b.ip_id = ? ORDER BY b.role, f.path`,
      )
      .all(ipId) as { path: string }[]
    const root = this.safeResourceRoot()
    if (root === null) return []
    return rows.map((r) => join(root, ...r.path.split('/')))
  }

  private localDirsOf(files: string[]): string[] {
    const dirs: string[] = []
    for (const file of files) {
      const dir = dirname(file)
      if (!dirs.includes(dir)) dirs.push(dir)
    }
    return dirs
  }

  private collectArtists(ipId: string): { artists: string[]; album: string | null } {
    const db = this.deps.db
    const albumRow = db
      .prepare(
        `SELECT p.id, p.title FROM library_edge e JOIN library_ip p ON p.id = e.parent_id
         WHERE e.child_id = ? AND e.relation = 'album_item' LIMIT 1`,
      )
      .get(ipId) as { id: string; title: string } | undefined
    const ids = [ipId, ...(albumRow ? [albumRow.id] : [])]
    const artists: string[] = []
    for (const id of ids) {
      const rows = db
        .prepare(
          `SELECT DISTINCT p.name FROM library_credit c JOIN library_person p ON p.id = c.person_id
           WHERE c.ip_id = ? AND c.role IN ('voicer', 'singer') ORDER BY p.name`,
        )
        .all(id) as { name: string }[]
      for (const r of rows) {
        if (r.name.trim() !== '' && !artists.includes(r.name)) artists.push(r.name)
      }
    }
    return { artists, album: albumRow?.title ?? null }
  }

  private safeResourceRoot(): string | null {
    try {
      return this.deps.getResourceRoot?.() ?? null
    } catch {
      return null
    }
  }

  private readLocalImage(file: string): Buffer | null {
    try {
      const bytes = readFileSync(file)
      if (bytes.length === 0 || bytes.length > MAX_COVER_BYTES) return null
      return bytes
    } catch {
      return null
    }
  }

  private async downloadImage(url: string): Promise<Buffer | null> {
    let res: Response
    try {
      const signal = this.timeoutSignal()
      const headers: Record<string, string> = { accept: 'image/*', 'user-agent': COVER_USER_AGENT }
      // 豆瓣图片有防盗链：不带豆瓣 Referer 会返回 418
      if (/doubanio\.com/i.test(url)) headers.referer = 'https://movie.douban.com/'
      res = await this.fetchImpl(url, {
        redirect: 'follow',
        signal,
        headers,
      })
    } catch {
      return null
    }
    if (!res.ok) return null
    const type = (res.headers?.get?.('content-type') ?? '').toLowerCase()
    if (type !== '' && !type.startsWith('image/')) return null
    let buf: ArrayBuffer
    try {
      buf = await res.arrayBuffer()
    } catch {
      return null
    }
    if (buf.byteLength === 0 || buf.byteLength > MAX_COVER_BYTES) return null
    return Buffer.from(buf)
  }

  private saveBytes(ipId: string, bytes: Buffer | null): string | null {
    if (bytes === null || bytes.length === 0 || bytes.length > MAX_COVER_BYTES) return null
    const ext = detectImageExt(bytes)
    if (!ext) return null
    const safe = sanitizeCoverId(ipId)
    if (!safe) return null
    try {
      mkdirSync(this.coversDir, { recursive: true })
      const target = join(this.coversDir, `${safe}.${ext}`)
      const tmp = `${target}.tmp`
      writeFileSync(tmp, bytes)
      renameSync(tmp, target)
      for (const other of ALLOWED_EXTS) {
        if (other === ext) continue
        const stale = join(this.coversDir, `${safe}.${other}`)
        if (existsSync(stale)) rmSync(stale, { force: true })
      }
      return target
    } catch {
      return null
    }
  }

  private commitPoster(ipId: string, _file: string, source: CoverSource): CoverResolveResult {
    const poster = `${COVER_ROUTE_PREFIX}${ipId}`
    const now = this.now()
    this.deps.db.prepare('UPDATE library_ip SET poster = ?, updated_at = ? WHERE id = ?').run(poster, now, ipId)
    // 覆盖记录里的 poster 同步成本地地址，避免 bindAll 重放旧模型链接把本地封面冲掉
    const existing = readMergeOverride(this.deps.db, ipId)
    if (existing) {
      writeMergeOverride(this.deps.db, ipId, { ...existing, poster, at: existing.at ?? now })
    }
    return { ok: true, poster, source }
  }
}

/** 测试/调试辅助：列出 covers 目录内某 IP 的缓存文件 */
export function listCoverFiles(coversDir: string, ipId: string): string[] {
  const safe = sanitizeCoverId(ipId)
  if (!safe) return []
  try {
    return readdirSync(coversDir).filter((name) => name.startsWith(`${safe}.`))
  } catch {
    return []
  }
}
