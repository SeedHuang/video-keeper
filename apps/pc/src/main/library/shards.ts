import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { atomicWriteJson } from '../config/atomic-json.ts'

export const SHARD_SCHEMA_VERSION = '2'
export const SHARD_MAX_BYTES = 8 * 1024 * 1024

/** `ip_node` 列与 Android `ip_node` 表同构（不含时间戳，避免二次确认导致 hash 抖动，TC-031） */
export interface ShardIpNode {
  id: string
  kind: string
  content_type: string | null
  zh_name: string
  foreign_name: string | null
  poster: string | null
  num: number | null
  is_character: number | null
  year: number | null
  overview: string | null
  air_date: string | null
}

export interface ShardPayload {
  ip_node: ShardIpNode[]
  ip_edge: unknown[]
  cast_pair: unknown[]
  tag: unknown[]
  material: unknown[]
  material_binding: unknown[]
}

export interface ShardMeta {
  schemaVersion: string
  dataVersion: number
  hash: string
  updatedAt: number
  producedBy: string
  shards: Record<string, string | string[]>
}

export interface ShardResult {
  dataVersion: number
  changed: boolean
  wrote: string[]
}

export interface BuildShardOpts {
  deviceId: string
  now: number
  /** 只对超限判定生效；单测可调小 */
  maxBytes?: number
  write?: (path: string, value: unknown) => void
}

/** 从库里取分片内容：孤立物料与未探测成功的行不进分片 */
export function collectShardPayload(db: DatabaseSync): ShardPayload {
  const ipNode = db
    .prepare(
      `SELECT id, kind, content_type, title AS zh_name, foreign_name, poster, num, is_character,
              year, overview, air_date
       FROM library_ip ORDER BY id`,
    )
    .all() as unknown as ShardIpNode[]
  const ipEdge = db
    .prepare('SELECT parent_id, child_id, relation, ord FROM library_edge ORDER BY parent_id, child_id, relation')
    .all()
  const castPair = db
    .prepare('SELECT id, ip_id, character_id, actor_id, role, ord FROM library_cast_pair ORDER BY id')
    .all()
  const tag = db.prepare('SELECT id, zh_name, foreign_name FROM library_tag ORDER BY id').all()
  const material = db
    .prepare(
      `SELECT id, path, kind, format, size_bytes, mtime, probe_state
       FROM library_file WHERE state = 'usable' AND probe_state = 'ok' ORDER BY id`,
    )
    .all()
  const binding = db
    .prepare(
      `SELECT b.material_id, b.ip_id, b.role, b.ord
       FROM library_binding b JOIN library_file f ON f.id = b.material_id
       WHERE f.state = 'usable' AND f.probe_state = 'ok' ORDER BY b.material_id`,
    )
    .all()
  return { ip_node: ipNode, ip_edge: ipEdge, cast_pair: castPair, tag, material, material_binding: binding }
}

function hashOf(payload: ShardPayload): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

function readMetaValue(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM library_meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

function setMetaValue(db: DatabaseSync, key: string, value: string): void {
  db.prepare('INSERT INTO library_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value,
  )
}

/**
 * 生成 `ipinfo` 分片与 `meta.json`：整片写、原子替换、`dataVersion` 只增；
 * 内容未变时连版本号都不动（`library/index.md:96-104`）。
 */
export function buildShards(db: DatabaseSync, resourceRoot: string, opts: BuildShardOpts): ShardResult {
  const dataDir = join(resourceRoot, 'ipinfo', 'data')
  const payload = collectShardPayload(db)
  const hash = hashOf(payload)
  const previousHash = readMetaValue(db, 'shardHash:library')
  const previousVersion = Number(readMetaValue(db, 'dataVersion:library') ?? '0')

  if (previousHash === hash) {
    return { dataVersion: previousVersion, changed: false, wrote: [] }
  }

  mkdirSync(dataDir, { recursive: true })
  const write = opts.write ?? atomicWriteJson
  const maxBytes = opts.maxBytes ?? SHARD_MAX_BYTES
  const serialized = JSON.stringify(payload)
  const wrote: string[] = []
  const version = previousVersion + 1

  if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
    write(join(dataDir, 'library.json'), payload)
    wrote.push('library.json')
    atomicWriteJson(join(dataDir, 'meta.json'), {
      schemaVersion: SHARD_SCHEMA_VERSION,
      dataVersion: version,
      hash,
      updatedAt: opts.now,
      producedBy: opts.deviceId,
      shards: { library: 'library.json' },
    } satisfies ShardMeta)
    wrote.push('meta.json')
  } else {
    // 超 8 MB 按 id 首字符切 16 桶
    const buckets: Record<string, ShardPayload> = {}
    const empty = (): ShardPayload => ({ ip_node: [], ip_edge: [], cast_pair: [], tag: [], material: [], material_binding: [] })
    for (let i = 0; i < 16; i += 1) {
      const key = i.toString(16)
      buckets[key] = empty()
    }
    const bucketOf = (row: unknown): string => {
      const r = row as { id?: string; material_id?: string; child_id?: string; parent_id?: string; ip_id?: string }
      const id = String(r.id ?? r.material_id ?? r.child_id ?? r.parent_id ?? r.ip_id ?? '')
      const last = id.slice(-1)
      return /[0-9a-f]/.test(last) ? last : '0'
    }
    for (const row of payload.ip_node) buckets[bucketOf(row)].ip_node.push(row)
    for (const row of payload.ip_edge) buckets[bucketOf(row)].ip_edge.push(row)
    for (const row of payload.cast_pair) buckets[bucketOf(row)].cast_pair.push(row)
    for (const row of payload.tag) buckets[bucketOf(row)].tag.push(row)
    for (const row of payload.material) buckets[bucketOf(row)].material.push(row)
    for (const row of payload.material_binding) buckets[bucketOf(row)].material_binding.push(row)
    mkdirSync(join(dataDir, 'library'), { recursive: true })
    const names: string[] = []
    for (const [key, bucket] of Object.entries(buckets)) {
      write(join(dataDir, 'library', `${key}.json`), bucket)
      names.push(`library/${key}.json`)
      wrote.push(`library/${key}.json`)
    }
    atomicWriteJson(join(dataDir, 'meta.json'), {
      schemaVersion: SHARD_SCHEMA_VERSION,
      dataVersion: version,
      hash,
      updatedAt: opts.now,
      producedBy: opts.deviceId,
      shards: { library: names },
    } satisfies ShardMeta)
    wrote.push('meta.json')
  }

  setMetaValue(db, 'shardHash:library', hash)
  setMetaValue(db, `dataVersion:library`, String(version))
  return { dataVersion: version, changed: true, wrote }
}
