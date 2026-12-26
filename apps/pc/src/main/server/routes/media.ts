import { createReadStream, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { ConfigError, type ConfigService } from '../../config/settings.ts'
import type { Logger } from '../../logging/logger.ts'
import {
  AudioTrackPreparer,
  audioCacheKey,
  audioTracksOf,
  defaultAudioTrack,
  needsAudioTrackSwitch,
  type AudioTrackStatus,
  type PlaybackProbe,
} from '../../media/playback.ts'
import { contentRange, parseRange } from '../file-range.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

const MEDIA_CONTENT_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  '3gp': 'video/3gpp',
  flv: 'video/x-flv',
  mpeg: 'video/mpeg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aiff: 'audio/aiff',
  flac: 'audio/flac',
  aac: 'audio/aac',
  alac: 'audio/mp4',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  m4a: 'audio/mp4',
  srt: 'text/plain; charset=utf-8',
  ass: 'text/plain; charset=utf-8',
  ssa: 'text/plain; charset=utf-8',
  sub: 'text/plain; charset=utf-8',
  lrc: 'text/plain; charset=utf-8',
  vtt: 'text/vtt; charset=utf-8',
}

function contentTypeOf(absPath: string): string {
  const ext = extname(absPath).slice(1).toLowerCase()
  return MEDIA_CONTENT_TYPES[ext] ?? 'application/octet-stream'
}

function sendRangeFile(
  req: FastifyRequest,
  reply: FastifyReply,
  abs: string,
  size: number,
  contentType: string,
) {
  const parsed = parseRange(req.headers.range as string | undefined, size)
  if (parsed.kind === 'unsatisfiable') {
    reply.code(416)
    reply.header('Content-Range', `bytes */${size}`)
    return { error: 'E_RANGE_INVALID' }
  }

  reply.header('Accept-Ranges', 'bytes')
  if (parsed.kind === 'full') {
    reply.header('Content-Length', String(size))
    reply.code(200).type(contentType)
    return reply.send(createReadStream(abs))
  }

  reply.header('Content-Range', contentRange(parsed.start, parsed.end, size))
  reply.header('Content-Length', String(parsed.end - parsed.start + 1))
  reply.code(206).type(contentType)
  return reply.send(createReadStream(abs, { start: parsed.start, end: parsed.end }))
}

export function registerMedia(
  app: FastifyInstance,
  deps: {
    db: DatabaseSync
    clock: Clock
    config: ConfigService
    /** 资源索引库（读 probe_json 获取内置音轨信息）；缺省退回 db */
    libraryDb?: DatabaseSync
    audioCacheDir?: string
    ffmpegPath?: string | null
    logger?: Pick<Logger, 'warn'>
  },
) {
  const { db, clock, config } = deps
  const libraryDb = deps.libraryDb ?? deps.db
  const preparer = new AudioTrackPreparer({
    cacheDir: deps.audioCacheDir ?? join(process.cwd(), '.keeper-audio-cache'),
    ffmpegPath: deps.ffmpegPath ?? null,
    logger: deps.logger,
  })

  type ResolvedFile =
    | { ok: true; rel: string; abs: string; size: number; mtimeMs: number }
    | { ok: false; status: number; body: Record<string, unknown> }

  function resolveResourceFile(rawPath: string | undefined): ResolvedFile {
    if (!rawPath) return { ok: false, status: 400, body: { error: 'E_PATH_NOT_FOUND', reason: 'empty' } }

    let root: string
    try {
      root = config.getResourceRoot()
    } catch (err) {
      if (err instanceof ConfigError) return { ok: false, status: 409, body: { error: err.code, reason: err.reason } }
      throw err
    }

    // 只服务资源根内的文件：`../`、绝对路径、URL 编码穿越一律拒
    const rootAbs = resolve(root)
    const rel = rawPath.replace(/\\/g, '/')
    const abs = resolve(rootAbs, rel)
    if (abs !== rootAbs && !abs.startsWith(rootAbs + sep)) {
      return { ok: false, status: 403, body: { error: 'E_PATH_NOT_ALLOWED', reason: 'outside_root' } }
    }

    try {
      const st = statSync(abs)
      if (!st.isFile()) throw new Error('not a file')
      return { ok: true, rel, abs, size: st.size, mtimeMs: st.mtimeMs }
    } catch {
      return { ok: false, status: 404, body: { error: 'E_PATH_NOT_FOUND', reason: 'missing' } }
    }
  }

  function probeOf(rel: string): {
    probe: PlaybackProbe | null
    size: number | null
    mtime: number | null
  } {
    const row = libraryDb
      .prepare('SELECT probe_json, size_bytes, mtime FROM library_file WHERE path = ?')
      .get(rel) as { probe_json: string | null; size_bytes: number | null; mtime: number | null } | undefined
    if (typeof row?.probe_json !== 'string' || row.probe_json === '') {
      return { probe: null, size: row?.size_bytes ?? null, mtime: row?.mtime ?? null }
    }
    try {
      return {
        probe: JSON.parse(row.probe_json) as PlaybackProbe,
        size: row.size_bytes ?? null,
        mtime: row.mtime ?? null,
      }
    } catch {
      return { probe: null, size: row.size_bytes ?? null, mtime: row.mtime ?? null }
    }
  }

  function prepareAudioTrack(
    rawPath: string | undefined,
    rawTrack: string | number | undefined,
    reply: FastifyReply,
  ): AudioTrackStatus | Record<string, unknown> {
    const resolved = resolveResourceFile(rawPath)
    if (!resolved.ok) {
      reply.code(resolved.status)
      return resolved.body
    }
    const { probe, size, mtime } = probeOf(resolved.rel)
    const tracks = audioTracksOf(probe)
    if (tracks.length === 0) return { state: 'failed', key: '', progress: 0, error: '没有可用音轨' }
    const wanted = Number(rawTrack)
    const track =
      tracks.find((item) => item.index === wanted) ?? (needsAudioTrackSwitch(tracks) ? defaultAudioTrack(tracks) : tracks[0]) ?? tracks[0]
    if (track === undefined) return { state: 'failed', key: '', progress: 0, error: '未找到指定音轨' }

    const copy = track.codec === 'aac'
    const key = audioCacheKey({
      path: resolved.rel,
      size: size ?? resolved.size,
      mtime: mtime ?? resolved.mtimeMs,
      trackIndex: track.index,
      codec: track.codec,
      copy,
    })
    return preparer.ensure({
      key,
      absPath: resolved.abs,
      streamIndex: track.index,
      codec: track.codec,
      durationSeconds:
        typeof probe?.durationSeconds === 'number' && probe.durationSeconds > 0 ? probe.durationSeconds : null,
    })
  }

  app.get('/api/media/file', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { path } = (req.query ?? {}) as { path?: string }
    const resolved = resolveResourceFile(path)
    if (!resolved.ok) {
      reply.code(resolved.status)
      return resolved.body
    }
    return sendRangeFile(req, reply, resolved.abs, resolved.size, contentTypeOf(resolved.abs))
  })

  /** 列出视频的内置音轨；mode=external 表示默认音轨 Chromium 解不了，需要外部音轨与切换提示 */
  app.get('/api/media/audio-tracks', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { path } = (req.query ?? {}) as { path?: string }
    const resolved = resolveResourceFile(path)
    if (!resolved.ok) {
      reply.code(resolved.status)
      return resolved.body
    }
    const { probe } = probeOf(resolved.rel)
    const tracks = audioTracksOf(probe)
    const mode = needsAudioTrackSwitch(tracks) ? 'external' : 'direct'
    const fallback = defaultAudioTrack(tracks)
    return {
      path: resolved.rel,
      container: probe?.container ?? null,
      mode,
      defaultTrack: fallback?.index ?? null,
      tracks,
    }
  })

  /** 准备（AAC 直接提取、DTS/AC3/EAC3 转 AAC）指定音轨到小体积 m4a 缓存 */
  app.post('/api/media/audio-track', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { path?: string; track?: number | string }
    return prepareAudioTrack(typeof body.path === 'string' ? body.path : undefined, body.track, reply)
  })

  app.get('/api/media/audio-track', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { path, track } = (req.query ?? {}) as { path?: string; track?: string }
    return prepareAudioTrack(path, track, reply)
  })

  /** 已准备完成的音频轨 m4a：支持 Range，供播放器 audio 元素与画面同步播放 */
  app.get('/api/media/audio-file', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { key } = (req.query ?? {}) as { key?: string }
    if (typeof key !== 'string' || !/^[a-f0-9]{24}$/.test(key)) {
      reply.code(400)
      return { error: 'E_PATH_NOT_FOUND', reason: 'bad_key' }
    }
    const abs = preparer.filePathOf(key)
    let size: number
    try {
      const st = statSync(abs)
      if (!st.isFile()) throw new Error('not a file')
      size = st.size
    } catch {
      reply.code(404)
      return { error: 'E_PATH_NOT_FOUND', reason: 'missing' }
    }
    return sendRangeFile(req, reply, abs, size, 'audio/mp4')
  })
}
