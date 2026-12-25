import { createReadStream, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { ConfigError, type ConfigService } from '../../config/settings.ts'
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

export function registerMedia(
  app: FastifyInstance,
  deps: { db: DatabaseSync; clock: Clock; config: ConfigService },
) {
  const { db, clock, config } = deps

  app.get('/api/media/file', async (req, reply) => {
    if (!requireSession(db, clock, req).ok) {
      reply.code(401)
      return UNAUTHORIZED
    }

    const { path } = (req.query ?? {}) as { path?: string }
    if (!path) {
      reply.code(400)
      return { error: 'E_PATH_NOT_FOUND', reason: 'empty' }
    }

    let root: string
    try {
      root = config.getResourceRoot()
    } catch (err) {
      if (err instanceof ConfigError) {
        reply.code(409)
        return { error: err.code, reason: err.reason }
      }
      throw err
    }

    // 只服务资源根内的文件：`../`、绝对路径、URL 编码穿越一律拒
    const rootAbs = resolve(root)
    const abs = resolve(rootAbs, path)
    if (abs !== rootAbs && !abs.startsWith(rootAbs + sep)) {
      reply.code(403)
      return { error: 'E_PATH_NOT_ALLOWED', reason: 'outside_root' }
    }

    let size: number
    try {
      const st = statSync(abs)
      if (!st.isFile()) throw new Error('not a file')
      size = st.size
    } catch {
      reply.code(404)
      return { error: 'E_PATH_NOT_FOUND', reason: 'missing' }
    }

    const parsed = parseRange(req.headers.range as string | undefined, size)
    if (parsed.kind === 'unsatisfiable') {
      reply.code(416)
      reply.header('Content-Range', `bytes */${size}`)
      return { error: 'E_RANGE_INVALID' }
    }

    const contentType = contentTypeOf(abs)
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
  })
}
