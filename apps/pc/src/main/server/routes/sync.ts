import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { atomicWriteJson } from '../../config/atomic-json.ts'
import { ConfigError, type ConfigService } from '../../config/settings.ts'
import { parseRange, contentRange } from '../file-range.ts'
import {
  SyncError,
  buildManifest,
  commitUpload,
  isRejected,
  listDeletions,
  listRejected,
  mergeExclude,
  mergeProgress,
  pruneDeletions,
  pruneRejected,
  readJsonArray,
  resolveRejected,
  writeChunk,
  type ExcludeEntry,
  type ProgressEntry,
} from '../../sync/service.ts'
import { hashCached } from '../../sync/hash.ts'
import { requireSession, UNAUTHORIZED } from './guard.ts'

export interface SyncDeps {
  /** 账号库：只做鉴权 */
  db: DatabaseSync
  /** 资源索引库 */
  libraryDb: DatabaseSync
  /** 同步库：删除事件 / 拒收 / hash 缓存 / meta */
  syncDb: DatabaseSync
  clock: Clock
  config: ConfigService
  /** 数据根：放 `sync-progress.json` */
  dataRoot: string
  deviceId: string
}

export function registerSync(app: FastifyInstance, deps: SyncDeps) {
  const { db, clock } = deps

  if (!app.hasContentTypeParser('application/octet-stream')) {
    app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => {
      done(null, body)
    })
  }

  const auth = (req: Parameters<typeof requireSession>[2]) => requireSession(db, clock, req).ok
  const rootOr = (reply: { code: (n: number) => unknown }) => {
    try {
      return deps.config.getResourceRoot()
    } catch (err) {
      if (err instanceof ConfigError) {
        reply.code(409)
        return null
      }
      throw err
    }
  }
  const fail = (reply: { code: (n: number) => unknown }, err: unknown) => {
    if (err instanceof SyncError) {
      reply.code(err.status)
      return { error: err.code, message: err.message, ...err.extra }
    }
    throw err
  }

  app.get('/sync/manifest', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const q = (req.query ?? {}) as { includeHash?: string }
    const now = clock.now()
    return buildManifest(deps.libraryDb, deps.syncDb, root, { includeHash: q.includeHash === '1', now }, async (rel, abs) => {
      const r = await hashCached(deps.syncDb, rel, abs, now)
      return r.hash
    })
  })

  app.get('/sync/library/meta', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const metaPath = join(root, 'ipinfo', 'data', 'meta.json')
    if (!existsSync(metaPath)) {
      return { schemaVersion: '2', dataVersion: 0, shards: {} }
    }
    try {
      return reply.type('application/json').send(readFileSync(metaPath, 'utf8'))
    } catch {
      reply.code(404)
      return { error: 'E_PATH_NOT_FOUND' }
    }
  })

  app.get('/sync/library/shard', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const { name } = (req.query ?? {}) as { name?: string }
    if (!name || !/^[a-zA-Z0-9_/-]+\.json$/.test(name) || name.includes('..')) {
      reply.code(400)
      return { error: 'E_PATH_NOT_ALLOWED', message: '分片名不合法' }
    }
    const abs = join(root, 'ipinfo', 'data', ...name.split('/'))
    if (!existsSync(abs)) {
      reply.code(404)
      return { error: 'E_PATH_NOT_FOUND' }
    }
    return reply.type('application/json').send(readFileSync(abs, 'utf8'))
  })

  app.get('/sync/file', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const { path } = (req.query ?? {}) as { path?: string }
    if (!path || !path.startsWith('media/')) {
      reply.code(400)
      return { error: 'E_PATH_NOT_ALLOWED', message: '只服务 media/ 白名单路径' }
    }
    const abs = join(root, ...path.split('/'))
    let size: number
    try {
      size = statSync(abs).size
    } catch {
      reply.code(404)
      return { error: 'E_PATH_NOT_FOUND' }
    }
    const parsed = parseRange(req.headers.range as string | undefined, size)
    if (parsed.kind === 'unsatisfiable') {
      reply.code(416)
      reply.header('Content-Range', `bytes */${size}`)
      return { error: 'E_OFFSET', message: '请求区间越界' }
    }
    reply.header('Accept-Ranges', 'bytes')
    if (parsed.kind === 'full') {
      reply.header('Content-Length', String(size))
      reply.code(200).type('application/octet-stream')
      return reply.send(createReadStream(abs))
    }
    reply.header('Content-Range', contentRange(parsed.start, parsed.end, size))
    reply.header('Content-Length', String(parsed.end - parsed.start + 1))
    reply.code(206).type('application/octet-stream')
    return reply.send(createReadStream(abs, { start: parsed.start, end: parsed.end }))
  })

  app.put('/sync/file', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const { path, offset } = (req.query ?? {}) as { path?: string; offset?: string }
    if (!path) {
      reply.code(400)
      return { error: 'E_PATH_NOT_ALLOWED', message: '缺 path' }
    }
    const body = req.body
    if (!Buffer.isBuffer(body)) {
      reply.code(400)
      return { error: 'E_OFFSET', message: '请求体必须是二进制块' }
    }
    try {
      return writeChunk(deps.syncDb, root, path, Number(offset ?? '0'), body)
    } catch (err) {
      return fail(reply, err)
    }
  })

  app.post('/sync/commit', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const { path, hash } = (req.body ?? {}) as { path?: string; hash?: string }
    if (!path || !hash) {
      reply.code(400)
      return { error: 'E_HASH_MISMATCH', message: '缺 path 或 hash' }
    }
    try {
      return await commitUpload(deps.syncDb, deps.libraryDb, root, {
        path,
        hash,
        deviceId: deps.deviceId,
        now: clock.now(),
      })
    } catch (err) {
      return fail(reply, err)
    }
  })

  app.get('/sync/deletions', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { since } = (req.query ?? {}) as { since?: string }
    const now = clock.now()
    pruneDeletions(deps.syncDb, now)
    return listDeletions(deps.syncDb, Number(since ?? '0'))
  })

  app.get('/sync/rejected', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    pruneRejected(deps.syncDb, clock.now())
    return { items: listRejected(deps.syncDb) }
  })

  app.delete('/sync/rejected', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { path } = (req.query ?? {}) as { path?: string }
    if (!path) {
      reply.code(400)
      return { error: 'E_PATH_NOT_ALLOWED', message: '缺 path' }
    }
    return { ok: true, resolved: resolveRejected(deps.syncDb, path, clock.now()) }
  })

  app.post('/sync/exclude', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const root = rootOr(reply)
    if (!root) return { error: 'E_NO_RESOURCE' }
    const body = (req.body ?? {}) as { items?: ExcludeEntry[] }
    const file = join(root, 'config', 'exclude.json')
    const merged = mergeExclude(readJsonArray<ExcludeEntry>(file), body.items ?? [], clock.now())
    mkdirSync(join(root, 'config'), { recursive: true })
    atomicWriteJson(file, merged)
    return { items: merged }
  })

  app.post('/sync/progress', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const body = (req.body ?? {}) as { items?: ProgressEntry[] }
    const file = join(deps.dataRoot, 'sync-progress.json')
    const merged = mergeProgress(readJsonArray<ProgressEntry>(file), body.items ?? [], clock.now())
    atomicWriteJson(file, merged)
    return { items: merged }
  })

  app.post('/sync/notify', async (req, reply) => {
    if (!auth(req)) {
      reply.code(401)
      return UNAUTHORIZED
    }
    const { path } = (req.body ?? {}) as { path?: string }
    if (path && isRejected(deps.syncDb, path)) {
      reply.code(409)
      return { error: 'E_REJECTED', path }
    }
    // v1 不主动推 offer，通知只回收，不产生下行
    return { ok: true }
  })

  app.post('/sync/offer', async (_req, reply) => {
    reply.code(501)
    return { error: 'E_NOT_LOGGED_IN', message: 'v1 不实现 offer' }
  })
}
