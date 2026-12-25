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

interface IpRow {
  id: string
  kind: string
  content_type: string | null
  title: string
  year: number | null
  overview: string | null
  air_date: string | null
  num: number | null
  is_character: number | null
  foreign_name: string | null
  poster: string | null
  season: number | null
  episode: number | null
}
interface EdgeRow {
  parent_id: string
  child_id: string
  relation: string
  ord: number
}
interface CastPairRow {
  id: string
  ip_id: string
  character_id: string | null
  actor_id: string | null
  role: string | null
  ord: number
}

/** 从库里取分片内容：孤立物料与未探测成功的行不进分片 */
export function collectShardPayload(db: DatabaseSync): ShardPayload {
  const ipRows = db
    .prepare(
      `SELECT id, kind, content_type, title, year, overview, air_date, num, is_character, foreign_name, poster, season, episode
       FROM library_ip ORDER BY id`,
    )
    .all() as unknown as IpRow[]
  const ipById = new Map(ipRows.map((r) => [r.id, r]))

  const edgeRows = db
    .prepare('SELECT parent_id, child_id, relation, ord FROM library_edge ORDER BY parent_id, child_id, relation')
    .all() as unknown as EdgeRow[]
  const seasonByEpisode = new Map<string, string>()
  const seriesBySeason = new Map<string, string>()
  const albumByItem = new Map<string, string>()
  for (const e of edgeRows) {
    if (e.relation === 'season_episode') seasonByEpisode.set(e.child_id, e.parent_id)
    if (e.relation === 'series_season') seriesBySeason.set(e.child_id, e.parent_id)
    if (e.relation === 'album_item' && ipById.get(e.parent_id)?.kind === 'album') {
      albumByItem.set(e.child_id, e.parent_id)
    }
  }
  /** 音乐/有声书叶子的专辑父级（缺失或指向非 album 节点时为空） */
  const albumParentsOf = (row: IpRow): string[] => {
    if (row.kind !== 'music' && row.kind !== 'audiobook') return []
    const albumId = albumByItem.get(row.id)
    return albumId ? [albumId] : []
  }
  const parentsOf = (ipId: string): string[] => {
    const out: string[] = []
    const seasonId = seasonByEpisode.get(ipId)
    if (seasonId) out.push(seasonId)
    const seriesId = seriesBySeason.get(ipId) ?? (seasonId ? seriesBySeason.get(seasonId) : undefined)
    if (seriesId && !out.includes(seriesId)) out.push(seriesId)
    return out
  }
  const effective = (ipId: string, field: 'overview' | 'poster' | 'foreign_name' | 'year'): unknown => {
    for (const id of [ipId, ...parentsOf(ipId)]) {
      const row = ipById.get(id)
      const value = row ? (row as unknown as Record<string, unknown>)[field] : null
      if (value !== null && value !== undefined) return value
    }
    return null
  }

  // 剧集 / 季自身缺失的元数据沿 自身 → 季 → 剧集 回退
  const ipNode: ShardIpNode[] = ipRows.map((row) => {
    const inherits = row.kind === 'episode' || row.kind === 'season'
    return {
      id: row.id,
      kind: row.kind,
      content_type: row.content_type,
      zh_name: row.title,
      foreign_name: inherits ? (effective(row.id, 'foreign_name') as string | null) : row.foreign_name,
      poster: inherits ? (effective(row.id, 'poster') as string | null) : row.poster,
      num: row.num,
      is_character: row.is_character,
      year: inherits ? (effective(row.id, 'year') as number | null) : row.year,
      overview: inherits ? (effective(row.id, 'overview') as string | null) : row.overview,
      air_date: row.air_date,
    }
  })
  // 人物（演员/角色/导演/作者/歌手）在分片里是 kind='person' 的节点
  const personNodes = (
    db.prepare('SELECT id, name, is_character FROM library_person ORDER BY id').all() as unknown as {
      id: string
      name: string
      is_character: number
    }[]
  ).map<ShardIpNode>((p) => ({
    id: p.id,
    kind: 'person',
    content_type: null,
    zh_name: p.name,
    foreign_name: null,
    poster: null,
    num: null,
    is_character: p.is_character,
    year: null,
    overview: null,
    air_date: null,
  }))
  ipNode.push(...personNodes)
  ipNode.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const edgeSeen = new Set<string>()
  const ipEdge: Array<Record<string, unknown>> = []
  const pushEdge = (parentId: string, childId: string, relation: string, ord: number) => {
    const k = `${parentId}|${childId}|${relation}`
    if (edgeSeen.has(k)) return
    edgeSeen.add(k)
    ipEdge.push({ parent_id: parentId, child_id: childId, relation, ord })
  }
  for (const e of edgeRows) pushEdge(e.parent_id, e.child_id, e.relation, e.ord)

  const personEdges = new Map<string, Array<{ child_id: string; ord: number }>>()
  const credits = db
    .prepare("SELECT ip_id, person_id, role, ord FROM library_credit WHERE role IN ('director','voicer') ORDER BY ip_id, ord")
    .all() as unknown as { ip_id: string; person_id: string; role: string; ord: number }[]
  for (const c of credits) {
    const relation = c.role === 'director' ? 'ip_director' : 'ip_voicer'
    const key = `${c.ip_id}|${relation}`
    const list = personEdges.get(key) ?? []
    list.push({ child_id: c.person_id, ord: c.ord })
    personEdges.set(key, list)
  }
  for (const [key, entries] of personEdges) {
    const sep = key.lastIndexOf('|')
    const ipId = key.slice(0, sep)
    const relation = key.slice(sep + 1)
    for (const e of entries) pushEdge(ipId, e.child_id, relation, e.ord)
  }
  // 剧集/季沿父级继承导演与歌手；音乐/有声书叶子自身缺歌手时从专辑继承 ip_voicer
  for (const row of ipRows) {
    const isSeriesChild = row.kind === 'episode' || row.kind === 'season'
    const albumParents = albumParentsOf(row)
    if (!isSeriesChild && albumParents.length === 0) continue
    const relations = isSeriesChild ? ['ip_director', 'ip_voicer'] : ['ip_voicer']
    for (const relation of relations) {
      if (personEdges.has(`${row.id}|${relation}`)) continue
      const parentIds = isSeriesChild ? parentsOf(row.id) : albumParents
      for (const parentId of parentIds) {
        const inherited = personEdges.get(`${parentId}|${relation}`)
        if (inherited && inherited.length > 0) {
          for (const e of inherited) pushEdge(row.id, e.child_id, relation, e.ord)
          break
        }
      }
    }
  }

  // 音乐/有声书叶子自身无原著边时从专辑继承 ip_origin（原有边已在上方原样复制）
  const originByOwner = new Map<string, EdgeRow[]>()
  for (const e of edgeRows) {
    if (e.relation !== 'ip_origin') continue
    const list = originByOwner.get(e.parent_id) ?? []
    list.push(e)
    originByOwner.set(e.parent_id, list)
  }
  for (const row of ipRows) {
    const albumParents = albumParentsOf(row)
    if (albumParents.length === 0) continue
    if ((originByOwner.get(row.id) ?? []).length > 0) continue
    for (const albumId of albumParents) {
      const inherited = originByOwner.get(albumId) ?? []
      for (const e of inherited) pushEdge(row.id, e.child_id, 'ip_origin', e.ord)
    }
  }

  const castRows = db
    .prepare('SELECT id, ip_id, character_id, actor_id, role, ord FROM library_cast_pair ORDER BY id')
    .all() as unknown as CastPairRow[]
  const castByIp = new Map<string, CastPairRow[]>()
  for (const row of castRows) {
    const list = castByIp.get(row.ip_id) ?? []
    list.push(row)
    castByIp.set(row.ip_id, list)
  }
  const castPair: Array<Record<string, unknown>> = castRows.map((r) => ({ ...r }))
  for (const row of ipRows) {
    const isSeriesChild = row.kind === 'episode' || row.kind === 'season'
    const albumParents = albumParentsOf(row)
    if (!isSeriesChild && albumParents.length === 0) continue
    if ((castByIp.get(row.id) ?? []).length > 0) continue
    const parentIds = isSeriesChild ? parentsOf(row.id) : albumParents
    for (const parentId of parentIds) {
      const inherited = castByIp.get(parentId)
      if (inherited && inherited.length > 0) {
        for (const r of inherited) {
          const id = 'cp_inh_' + createHash('sha256').update(`${row.id}|${r.id}`).digest('hex').slice(0, 24)
          castPair.push({ id, ip_id: row.id, character_id: r.character_id, actor_id: r.actor_id, role: r.role, ord: r.ord })
        }
        break
      }
    }
  }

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
