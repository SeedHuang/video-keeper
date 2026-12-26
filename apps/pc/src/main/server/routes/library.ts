import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { ConfigError, type ConfigService } from '../../config/settings.ts'
import { bindAll } from '../../library/bind.ts'
import { coverFilePath, mimeOfCoverFile } from '../../library/covers/service.ts'
import { addCredit, getEffectiveCredits, getPersonDetail, listPeople, removeCredit } from '../../library/people.ts'
import { getIpDetail, getStats, listFiles, listIps, type LibraryQueryInput } from '../../library/query.ts'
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
  /** 本地封面缓存目录；缺省取 cacheDir 同级的 covers */
  coversDir?: string
  repoRoot?: string
  /** 封面自愈：读取到影视类旧 PNG 缓存（疑似视频首帧）时触发重新解析；失败不影响旧缓存返回 */
  refreshCover?: (ipId: string) => Promise<unknown>
}

export function registerLibrary(app: FastifyInstance, deps: LibraryDeps) {
  const { db, clock, config } = deps
  const data = deps.libraryDb
  const coversDir = deps.coversDir ?? join(deps.cacheDir, '..', 'covers')
  const coverHealAttemptAt = new Map<string, number>()
  const coverHealInFlight = new Map<string, Promise<void>>()
  const COVER_HEAL_COOLDOWN_MS = 60_000

  /** 影视旧 PNG 缓存疑似视频首帧：请求封面时按需自愈一次，成功后旧 PNG 被新海报替换 */
  const healSuspectVideoCover = async (id: string, file: string): Promise<string | null> => {
    const refresh = deps.refreshCover
    if (refresh === undefined || !file.toLowerCase().endsWith('.png')) return file
    const row = data.prepare('SELECT kind FROM library_ip WHERE id = ?').get(id) as { kind: string } | undefined
    if (row?.kind !== 'movie' && row?.kind !== 'tvseries') return file
    const pending = coverHealInFlight.get(id)
    if (pending !== undefined) {
      await pending
      return coverFilePath(coversDir, id)
    }
    const now = Date.now()
    const last = coverHealAttemptAt.get(id)
    if (last !== undefined && now - last < COVER_HEAL_COOLDOWN_MS) return file
    coverHealAttemptAt.set(id, now)
    const task = Promise.resolve()
      .then(() => refresh(id))
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        coverHealInFlight.delete(id)
      })
    coverHealInFlight.set(id, task)
    await task
    return coverFilePath(coversDir, id)
  }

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

  app.get('/api/library/ips', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const q = (req.query ?? {}) as Record<string, string | undefined>
    // chip 是文件类型：视频 → 电影 / 剧集，音频 → 音乐，字幕与歌词不产出作品
    const kinds =
      q.kind === 'video'
        ? ['movie', 'episode']
        : q.kind === 'audio'
          ? ['music']
          : q.kind && q.kind !== 'all'
            ? []
            : null
    return listIps(data, {
      keyword: q.keyword,
      kinds,
      page: q.page ? Number(q.page) : 1,
      pageSize: q.pageSize ? Number(q.pageSize) : 100,
    })
  })

  app.get('/api/library/ip/:id', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { id } = req.params as { id: string }
    // 作品详情带人物关系：抽屉里能直接看到这部作品的演员 / 导演 / 角色
    return { ...getIpDetail(data, id), credits: getEffectiveCredits(data, id) }
  })

  app.get('/api/library/people', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const q = (req.query ?? {}) as Record<string, string | undefined>
    return listPeople(data, {
      role: q.role,
      keyword: q.keyword,
      page: q.page ? Number(q.page) : 1,
      pageSize: q.pageSize ? Number(q.pageSize) : 100,
    })
  })

  app.get('/api/library/people/:id', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { id } = req.params as { id: string }
    return getPersonDetail(data, id)
  })

  app.post('/api/library/credits', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { ipId?: string; name?: string; role?: string; isCharacter?: boolean }
    const result = addCredit(
      data,
      {
        ipId: body.ipId ?? '',
        name: body.name ?? '',
        role: body.role ?? '',
        isCharacter: body.isCharacter,
      },
      clock.now(),
    )
    if (!result.ok) {
      reply.code(result.code === 'E_IP_NOT_FOUND' ? 404 : 400)
      return { error: result.code }
    }
    return result
  })

  app.delete('/api/library/credits', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const q = (req.query ?? {}) as Record<string, string | undefined>
    const removed = removeCredit(data, q.ipId ?? '', q.personId ?? '', q.role ?? '')
    if (!removed) {
      reply.code(404)
      return { error: 'E_CREDIT_NOT_FOUND' }
    }
    return { ok: true }
  })

  app.get('/api/library/cover/:id', async (req, reply) => {
    if (!needAuth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { id } = req.params as { id: string }
    let file = coverFilePath(coversDir, id)
    if (file !== null) file = await healSuspectVideoCover(id, file)
    if (!file) {
      reply.code(404)
      return { error: 'E_COVER_NOT_FOUND' }
    }
    reply.type(mimeOfCoverFile(file))
    return reply.send(createReadStream(file))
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
