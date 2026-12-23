import { createHash } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import type { DatabaseSync } from 'node:sqlite'
import { getMeta, setMeta } from './meta.ts'

/** P4 裁定：两端统一 SHA-256，块 512 KiB */
export const HASH_ALGO = 'sha256'
export const CHUNK_SIZE = 512 * 1024

export class HashAlgoError extends Error {
  readonly code = 'E_INTERNAL'

  constructor(message: string) {
    super(message)
    this.name = 'HashAlgoError'
  }
}

/** 首次启动写一次；读到别的算法直接拒服务，不做多算法兼容 */
export function ensureHashAlgo(db: DatabaseSync): string {
  const current = getMeta(db, 'hashAlgo')
  if (!current) {
    setMeta(db, 'hashAlgo', HASH_ALGO)
    return HASH_ALGO
  }
  if (current !== HASH_ALGO) {
    throw new HashAlgoError(`不支持的 hash 算法：${current}`)
  }
  return current
}

export async function fileHash(absPath: string): Promise<string> {
  const hash = createHash(HASH_ALGO)
  const stream = createReadStream(absPath)
  await new Promise<void>((resolve, reject) => {
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve())
    stream.on('error', reject)
  })
  return hash.digest('hex')
}

/** 按 512 KiB 切块算 hash；最后一块允许短于 CHUNK_SIZE */
export async function chunkHashes(absPath: string): Promise<string[]> {
  const handle = await open(absPath, 'r')
  try {
    const size = (await handle.stat()).size
    const out: string[] = []
    const buf = Buffer.alloc(CHUNK_SIZE)
    let read = 0
    while (read < size) {
      const { bytesRead } = await handle.read(buf, 0, CHUNK_SIZE, read)
      if (bytesRead === 0) break
      out.push(createHash(HASH_ALGO).update(buf.subarray(0, bytesRead)).digest('hex'))
      read += bytesRead
    }
    return out
  } finally {
    await handle.close()
  }
}

export interface HashLookup {
  hash: string
  computedAt: number
  cached: boolean
}

/**
 * 缓存键 = `path + size + mtime`；三者一致直接读缓存，否则重算并回写。
 * `mtime` 取整毫秒，避免 utimes 的亚毫秒抖动造成误判。
 */
export async function hashCached(
  db: DatabaseSync,
  relPath: string,
  absPath: string,
  now: number,
): Promise<HashLookup> {
  const st = statSync(absPath)
  const size = st.size
  const mtime = Math.floor(st.mtimeMs)

  const row = db
    .prepare('SELECT size_bytes, mtime, hash, computed_at FROM sync_hashcache WHERE path = ?')
    .get(relPath) as { size_bytes: number; mtime: number; hash: string; computed_at: number } | undefined
  if (row && row.size_bytes === size && row.mtime === mtime) {
    return { hash: row.hash, computedAt: row.computed_at, cached: true }
  }

  const hash = await fileHash(absPath)
  db.prepare(
    `INSERT INTO sync_hashcache (path, size_bytes, mtime, hash, computed_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET size_bytes = excluded.size_bytes, mtime = excluded.mtime,
       hash = excluded.hash, computed_at = excluded.computed_at`,
  ).run(relPath, size, mtime, hash, now)
  return { hash, computedAt: now, cached: false }
}

/** 启动清失效项：文件已不存在、或 size/mtime 已变的缓存行直接删掉 */
export function pruneHashCache(db: DatabaseSync, resourceRoot: string): number {
  const rows = db.prepare('SELECT path, size_bytes, mtime FROM sync_hashcache').all() as {
    path: string
    size_bytes: number
    mtime: number
  }[]
  const del = db.prepare('DELETE FROM sync_hashcache WHERE path = ?')
  let removed = 0
  for (const row of rows) {
    const abs = `${resourceRoot}/${row.path}`
    if (!existsSync(abs)) {
      del.run(row.path)
      removed += 1
      continue
    }
    const st = statSync(abs)
    if (st.size !== row.size_bytes || Math.floor(st.mtimeMs) !== row.mtime) {
      del.run(row.path)
      removed += 1
    }
  }
  return removed
}
