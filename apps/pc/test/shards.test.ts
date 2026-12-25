import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { buildShards, collectShardPayload, SHARD_SCHEMA_VERSION } from '../src/main/library/shards.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-shard-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

function seed(root: string, db: DatabaseSync, names: string[]): void {
  for (const n of names) writeFileSync(join(root, 'media', 'video', n), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())
}

const metaPath = (root: string) => join(root, 'ipinfo', 'data', 'meta.json')
const readMeta = (root: string) => JSON.parse(readFileSync(metaPath(root), 'utf8'))

function seedRelations(db: DatabaseSync): string {
  const episode = db.prepare("SELECT id FROM library_ip WHERE kind = 'episode'").get() as { id: string }
  db.prepare(
    "UPDATE library_ip SET year = 2024, overview = '简介', air_date = '2024-05-01', foreign_name = 'Nine Gates', poster = 'p.jpg', num = 1, is_character = 0 WHERE id = ?",
  ).run(episode.id)
  db.prepare(
    "INSERT INTO library_cast_pair (id, ip_id, character_id, actor_id, role, ord) VALUES ('cp-a1','" +
      episode.id +
      "', NULL, 'per-1', 'lead', 1)",
  ).run()
  db.prepare("INSERT INTO library_tag (id, zh_name, foreign_name) VALUES ('tag-a1', '悬疑', NULL)").run()
  return episode.id
}

test('TC-B2-01 meta.json 五字段齐全', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['a.mp4'])
  buildShards(db, root, { deviceId: 'dev-1', now: 1000 })

  const meta = readMeta(root)
  for (const k of ['schemaVersion', 'dataVersion', 'hash', 'updatedAt', 'producedBy']) {
    assert.ok(k in meta, `缺字段 ${k}`)
  }
  assert.equal(meta.producedBy, 'dev-1')
  assert.equal(meta.updatedAt, 1000)
  db.close()
})

test('TC-B2-02 内容变一次 dataVersion+1；同版本内容绝不换', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['a.mp4'])
  const first = buildShards(db, root, { deviceId: 'dev-1', now: 1 })
  assert.equal(first.dataVersion, 1)
  const bytes1 = readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8')

  const again = buildShards(db, root, { deviceId: 'dev-1', now: 2 })
  assert.equal(again.changed, false)
  assert.equal(again.dataVersion, 1)
  assert.equal(readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8'), bytes1, '同版本不换内容')

  writeFileSync(join(root, 'media', 'video', 'b.mp4'), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())
  const third = buildShards(db, root, { deviceId: 'dev-1', now: 3 })
  assert.equal(third.changed, true)
  assert.equal(third.dataVersion, 2)
  db.close()
})

test('TC-B2-03 单分片超限按 id 首字符分 16 桶', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['a.mp4', 'b.mp4'])
  const r = buildShards(db, root, { deviceId: 'dev-1', now: 1, maxBytes: 64 })

  assert.ok(r.wrote.includes('meta.json'))
  const meta = readMeta(root)
  const names = meta.shards.library as string[]
  assert.equal(names.length, 16, '分成 16 桶')
  assert.ok(names.every((n) => n.startsWith('library/')))
  db.close()
})

test('TC-B2-04 生成中途失败：保留旧分片与旧 dataVersion', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['a.mp4'])
  buildShards(db, root, { deviceId: 'dev-1', now: 1 })
  const before = readMeta(root)

  writeFileSync(join(root, 'media', 'video', 'b.mp4'), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())

  assert.throws(() =>
    buildShards(db, root, {
      deviceId: 'dev-1',
      now: 2,
      write: () => {
        throw new Error('disk full')
      },
    }),
  )
  const after = readMeta(root)
  assert.equal(after.dataVersion, before.dataVersion, '失败不推进版本')
  assert.equal(after.hash, before.hash)
  db.close()
})

test('TC-B2-05 分片六键同构、snake_case 与整片写', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['a.mp4'])
  const payload = collectShardPayload(db)
  assert.deepEqual(Object.keys(payload).sort(), [
    'cast_pair',
    'ip_edge',
    'ip_node',
    'material',
    'material_binding',
    'tag',
  ])
  const material = payload.material[0] as Record<string, unknown>
  assert.ok('size_bytes' in material && 'probe_state' in material, '字段用 snake_case')

  buildShards(db, root, { deviceId: 'dev-1', now: 1 })
  const written = JSON.parse(readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8')) as Record<string, unknown>
  assert.deepEqual(Object.keys(written).sort(), ['cast_pair', 'ip_edge', 'ip_node', 'material', 'material_binding', 'tag'])
  assert.ok(statSync(join(root, 'ipinfo', 'data', 'library.json')).size > 0)
  db.close()
})

test('TC-036 schemaVersion 2 and ip_edge / cast_pair / tag non-empty', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['九门.S01E01.mkv'])
  seedRelations(db)
  buildShards(db, root, { deviceId: 'dev-1', now: 1000 })
  const meta = readMeta(root)
  assert.equal(meta.schemaVersion, '2', 'schemaVersion 2')
  assert.equal(SHARD_SCHEMA_VERSION, '2')
  const payload = JSON.parse(readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8')) as {
    ip_node: Record<string, unknown>[]
    ip_edge: unknown[]
    cast_pair: unknown[]
    tag: unknown[]
  }
  assert.ok(payload.ip_edge.length > 0, 'ip_edge length')
  assert.ok(payload.cast_pair.length > 0, 'cast_pair length')
  assert.ok(payload.tag.length > 0, 'tag length')
  const episode = payload.ip_node.find((n) => n.kind === 'episode') as Record<string, unknown>
  for (const key of ['overview', 'air_date', 'num', 'is_character', 'foreign_name', 'poster']) {
    assert.ok(key in episode, `ip_node 含 ${key}`)
  }
  assert.equal(episode.zh_name, '九门')
  assert.equal(episode.overview, '简介')
  assert.equal(episode.air_date, '2024-05-01')
  assert.equal(typeof episode.year, 'number', 'year 为数字')
  db.close()
})

test('TC-038 schemaVersion === "2" in meta and six keys kept', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['九门.S01E01.mkv'])
  seedRelations(db)
  buildShards(db, root, { deviceId: 'dev-1', now: 1000 })
  const meta = readMeta(root)
  assert.equal(meta.schemaVersion, '2', 'schemaVersion === "2"')
  const written = JSON.parse(readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8')) as Record<string, unknown>
  assert.deepEqual(Object.keys(written).sort(), ['cast_pair', 'ip_edge', 'ip_node', 'material', 'material_binding', 'tag'])
  assert.ok(!('schemaVersion' in written), 'schemaVersion 只写分片头 meta.json')
  db.close()
})

test('TC-037 dataVersion only bumps on content change', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['九门.S01E01.mkv'])
  seedRelations(db)
  const first = buildShards(db, root, { deviceId: 'dev-1', now: 1 })
  assert.equal(first.dataVersion, 1)
  assert.equal(readMeta(root).schemaVersion, '2', 'schemaVersion === "2"')
  const same = buildShards(db, root, { deviceId: 'dev-1', now: 2 })
  assert.equal(same.dataVersion, 1, 'dataVersion 不涨')
  assert.equal(same.changed, false)
  db.prepare("UPDATE library_ip SET overview = '改过的简介' WHERE kind = 'episode'").run()
  const bumped = buildShards(db, root, { deviceId: 'dev-1', now: 3 })
  assert.equal(bumped.dataVersion, 2, 'dataVersion 变一次恰好 +1')
  assert.equal(readMeta(root).schemaVersion, '2', 'schemaVersion === "2"')
  db.close()
})

test('TC-040 bucket carries edges / cast_pair / tag as well', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['九门.S01E01.mkv', 'b.mp4'])
  seedRelations(db)
  buildShards(db, root, { deviceId: 'dev-1', now: 1000, maxBytes: 200 })
  const meta = readMeta(root)
  const shards = meta.shards.library as string[]
  assert.ok(shards.length >= 2, 'bucket mode splits into multiple shards')
  const total = { ip_edge: 0, cast_pair: 0, tag: 0, ip_node: 0 }
  for (const name of shards) {
    const part = JSON.parse(readFileSync(join(root, 'ipinfo', 'data', name), 'utf8')) as Record<string, unknown[]>
    total.ip_edge += part.ip_edge.length
    total.cast_pair += part.cast_pair.length
    total.tag += part.tag.length
    total.ip_node += part.ip_node.length
  }
  const payload = collectShardPayload(db)
  assert.equal(total.ip_edge, payload.ip_edge.length, 'bucket carries edges')
  assert.equal(total.cast_pair, payload.cast_pair.length, 'bucket carries cast_pair')
  assert.equal(total.tag, payload.tag.length, 'bucket carries tag')
  assert.equal(total.ip_node, payload.ip_node.length, 'bucket carries ip_node')
  assert.ok(total.ip_edge > 0 && total.cast_pair > 0 && total.tag > 0, 'bucket carries edges / cast_pair / tag')
  db.close()
})

test('TC-041 failed write keeps old shard and old version', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['a.mp4'])
  buildShards(db, root, { deviceId: 'dev-1', now: 1 })
  const oldLibrary = readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8')
  const oldMeta = readFileSync(metaPath(root), 'utf8')
  db.prepare("UPDATE library_ip SET overview = '新内容'").run()
  assert.throws(() =>
    buildShards(db, root, {
      deviceId: 'dev-1',
      now: 2,
      write: () => {
        throw new Error('disk full')
      },
    }),
  )
  assert.equal(readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8'), oldLibrary, 'old shard kept')
  assert.equal(readFileSync(metaPath(root), 'utf8'), oldMeta, 'old version kept')
  const files = readdirSync(join(root, 'ipinfo', 'data'))
  assert.ok(!files.some((f) => f.includes('.tmp') || f.endsWith('.part')), 'no temp files left')
  db.close()
})
