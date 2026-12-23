import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { buildShards, collectShardPayload } from '../src/main/library/shards.ts'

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
