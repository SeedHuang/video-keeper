import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { ConfigError, type ConfigService } from '../../config/settings.ts'
import { bindAll } from '../../library/bind.ts'
import { getIpDetail, getStats, listFiles, type LibraryQueryInput } from '../../library/query.ts'
import { buildShards } from '../../library/shards.ts'
import { deleteFiles, getStorageSummary, removeFromIndex } from '../../library/storage.ts'
import { resolveFfmpeg } from '../../media/ffprobe.ts'
import { getThumb, ThumbError } from '../../media/thumbnails.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

export interface LibraryDeps {
  /** 账号库：只用来做会话鉴权 */
  db: DatabaseSync
  /** 资源索引库：所有 library_* 查询都走它 */
  libraryDb: DatabaseSync
  clock: Clock
  config: ConfigService
  deviceId: string
  /** `%USERPROFILE%\.video-keeper\cache\thumbs` */
  cacheDir: string
  repoRoot?: string
}

export function registerLibrary(app: FastifyInstance, deps: LibraryDeps) {
  const { db, clock, config } = deps
  const data = deps.libraryDb

  const needAuth = (req: Parameters<typeof requireSession>[2]) => requireSession(db, clock, req).ok
  const rootOr409 = (reply: { code: (n: number) => unknown }) => {
    try {
      return config.getResourceRoot()
    } catch (err) {
      if (err instanceof ConfigError) {
        reply.code(409)
        return null
      }
      throw err
    }
  }

  app.get('/api/library/stats', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    if (!rootOr409(reply)) return { error: 'E_NO_RESOURCE' }
    return getStats(data)
  })

  app.get('/api/library/summary', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr409(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    return { ...getStorageSummary(data, root), ...getStats(data) }
  })

  app.get('/api/library/files', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const q = (req.query ?? {}) as Record<string, string | undefined>
    const input: LibraryQueryInput = {
      keyword: q.keyword,
      kind: q.kind,
      view: q.view === 'byIp' ? 'byIp' : 'byFile',
      page: q.page ? Number(q.page) : 1,
      pageSize: q.pageSize ? Number(q.pageSize) : 100,
      sort: (q.sort as LibraryQueryInput['sort']) ?? 'updated',
      onlyProbed: q.onlyProbed === '1',
    }
    return listFiles(data, input)
  })

  app.get('/api/library/ip/:id', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { id } = req.params as { id: string }
    return getIpDetail(data, id)
  })

  app.get('/api/library/thumb', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr409(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const { path, id } = (req.query ?? {}) as { path?: string; id?: string }
    if (!path || !id) {
      reply.code(400)
      return { error: 'E_PATH_NOT_ALLOWED', reason: 'missing_param' }
    }
    try {
      const abs = join(root, ...path.split('/'))
      const out = await getThumb(
        { cacheDir: deps.cacheDir, ffmpeg: resolveFfmpeg({ repoRoot: deps.repoRoot }) },
        id,
        abs,
      )
      reply.type('image/jpeg')
      return reply.send(createReadStream(out))
    } catch (err) {
      if (err instanceof ThumbError) {
        reply.code(err.code === 'E_THUMB_UNAVAILABLE' ? 503 : 500)
        return { error: err.code, message: err.message }
      }
      throw err
    }
  })

  app.post('/api/library/delete', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr409(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const { paths } = (req.body ?? {}) as { paths?: string[] }
    const r = deleteFiles(data, root, paths ?? [], {
      onChanged: () => {
        bindAll(data, clock.now())
        buildShards(data, root, { deviceId: deps.deviceId, now: clock.now() })
      },
    })
    return r
  })

  app.post('/api/library/remove-from-index', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr409(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const { paths } = (req.body ?? {}) as { paths?: string[] }
    return removeFromIndex(data, paths ?? [], {
      onChanged: () => buildShards(data, root, { deviceId: deps.deviceId, now: clock.now() }),
    })
  })

  app.post('/api/library/rebuild-shards', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr409(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    bindAll(data, clock.now())
    return buildShards(data, root, { deviceId: deps.deviceId, now: clock.now() })
  })
}
