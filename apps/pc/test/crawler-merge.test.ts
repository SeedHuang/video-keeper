import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { MERGE_OVERRIDE_PREFIX, mergeConfirmed, type MergeItem } from '../src/main/library/merge.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-merge-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

function seed(root: string, db: DatabaseSync): void {
  writeFileSync(join(root, 'media', 'video', 'Movie.mp4'), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())
}

interface IpRow {
  id: string
  kind: string
  content_type: string | null
  title: string
  year: number | null
  shard: string
  updated_at: number
}

function ipRow(db: DatabaseSync): IpRow {
  const row = db.prepare('SELECT * FROM library_ip ORDER BY id LIMIT 1').get() as IpRow | undefined
  assert.ok(row, '预置 IP 存在')
  return row
}

function metaValue(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM library_meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

const dataVersion = (db: DatabaseSync): number => Number(metaValue(db, 'dataVersion:library') ?? '0')
const shardFile = (root: string) => join(root, 'ipinfo', 'data', 'library.json')
const shardMeta = (root: string) => join(root, 'ipinfo', 'data', 'meta.json')

function item(ipId: string, over: Partial<MergeItem> = {}): MergeItem {
  return { resultId: 'r-1', matchStatus: 'confirmed', ipId, title: '流浪地球', year: 2019, ...over }
}

test('P5 TC-B2-08 merge updates title only', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const before = ipRow(db)
  const columnsBefore = (db.prepare('PRAGMA table_info(library_ip)').all() as unknown[]).length
  assert.equal(columnsBefore, 7, 'library_ip 仍七列')

  const outcome = mergeConfirmed(db, root, { items: [item(before.id)], now: 1000 })
  assert.equal(outcome.ok, true, '合并成功')

  const after = ipRow(db)
  assert.equal(after.title, '流浪地球', 'merge updates title only')
  assert.equal(after.year, 2019, 'year 按 payload 更新')
  assert.equal(after.kind, before.kind, 'kind 不变')
  assert.equal(after.content_type, before.content_type, 'content_type 不变')
  assert.equal(after.shard, before.shard, 'shard 不变')
  assert.equal((db.prepare('PRAGMA table_info(library_ip)').all() as unknown[]).length, 7, '未新增列')

  assert.equal(dataVersion(db), 1, 'dataVersion +1')
  assert.ok(metaValue(db, `${MERGE_OVERRIDE_PREFIX}${before.id}`), '写了 mergeOverride:<ipId>')

  const payload = JSON.parse(readFileSync(shardFile(root), 'utf8')) as { ip_node: Record<string, unknown>[] }
  const node = payload.ip_node.find((row) => row.id === before.id)
  assert.ok(node, '分片里有该 IP')
  assert.deepEqual(Object.keys(node as object).sort(), ['id', 'kind', 'title', 'year'], 'ip_node 仍四键')
  assert.equal((node as Record<string, unknown>).title, '流浪地球')

  // bindAll 之后重放 mergeOverride：文件名解析值不得把抓取标题冲回去
  writeFileSync(join(root, 'media', 'video', 'Other.mp4'), Buffer.alloc(1024))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, Date.now())
  const afterBind = db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(before.id) as {
    title: string
    year: number | null
  }
  assert.equal(afterBind.title, '流浪地球', 'bindAll 之后标题仍是抓取值')
  assert.equal(afterBind.year, 2019)
  db.close()
})

test('P5 TC-B2-09 failed merge rolls status back', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const before = ipRow(db)
  const versionBefore = dataVersion(db)

  const failed = mergeConfirmed(db, root, {
    items: [item(before.id)],
    now: 2000,
    write: () => {
      throw new Error('disk full')
    },
  })
  assert.equal(failed.ok, false, 'failed merge rolls status back')
  assert.match((failed as { reason: string }).reason, /分片写入失败/)
  assert.deepEqual((failed as { reverted: string[] }).reverted, ['r-1'], '失败结果交给 sidecar 回 pending')

  const after = ipRow(db)
  assert.equal(after.title, before.title, '失败后 title 不变（整事务回滚）')
  assert.equal(after.year, before.year)
  assert.equal(dataVersion(db), versionBefore, '失败不推进 dataVersion')

  const retry = mergeConfirmed(db, root, { items: [item(before.id)], now: 3000 })
  assert.equal(retry.ok, true, '修好写入后重跑成功')
  assert.equal(dataVersion(db), versionBefore + 1, '只加 1，不跳号')
  assert.equal(ipRow(db).title, '流浪地球')
  db.close()
})

test('P5 TC-B2-10 only confirmed reach shards', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const before = ipRow(db)
  const versionBefore = dataVersion(db)

  for (const status of ['pending', 'matched', 'rejected']) {
    const outcome = mergeConfirmed(db, root, {
      items: [item(before.id, { matchStatus: status, title: `污染-${status}` })],
      now: 4000,
    })
    assert.equal(outcome.ok, true)
    assert.equal((outcome as { changed: boolean }).changed, false, `${status} 不进分片`)
    assert.equal(dataVersion(db), versionBefore, `${status} 不推 dataVersion`)
    assert.equal(ipRow(db).title, before.title, `${status} 不改 library_ip.title`)
  }

  const confirmed = mergeConfirmed(db, root, { items: [item(before.id, { title: '只有确认才换' })], now: 5000 })
  assert.equal(confirmed.ok, true)
  assert.equal((confirmed as { changed: boolean }).changed, true, 'confirmed 才进分片')
  assert.equal(dataVersion(db), versionBefore + 1)
  assert.equal(ipRow(db).title, '只有确认才换')
  db.close()
})

test('P5 TC-B2-11 idempotent merge keeps version', () => {
  const { root, db } = makeRoot()
  seed(root, db)
  const ip = ipRow(db)

  const first = mergeConfirmed(db, root, { items: [item(ip.id)], now: 6000 })
  assert.equal(first.ok, true)
  const version = dataVersion(db)
  assert.equal(version, 1)
  const bytes = readFileSync(shardFile(root), 'utf8')
  const metaBefore = JSON.parse(readFileSync(shardMeta(root), 'utf8')) as { hash: string; dataVersion: number }

  const second = mergeConfirmed(db, root, { items: [item(ip.id)], now: 7000 })
  assert.equal(second.ok, true, '二次合并不失败、不回退')
  assert.equal((second as { changed: boolean }).changed, false)
  assert.equal(dataVersion(db), version, 'idempotent merge keeps version')
  assert.equal(readFileSync(shardFile(root), 'utf8'), bytes, 'library.json 字节不变')
  const metaAfter = JSON.parse(readFileSync(shardMeta(root), 'utf8')) as { hash: string; dataVersion: number }
  assert.equal(metaAfter.hash, metaBefore.hash, 'meta.json hash 不变')
  assert.equal(metaAfter.dataVersion, metaBefore.dataVersion)

  const changed = mergeConfirmed(db, root, { items: [item(ip.id, { title: '改过的标题' })], now: 8000 })
  assert.equal((changed as { changed: boolean }).changed, true, '内容真有变化才 +1')
  assert.equal(dataVersion(db), version + 1)
  db.close()
})
