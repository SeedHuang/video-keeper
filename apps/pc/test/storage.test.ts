import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { buildShards } from '../src/main/library/shards.ts'
import { deleteFiles, getStorageSummary, removeFromIndex } from '../src/main/library/storage.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-store-'))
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

const count = (db: DatabaseSync, table = 'library_file') =>
  (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c

test('TC-B2-06 真删三段：磁盘没了、索引没了、分片少一条', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['keep.mp4', 'drop.mp4'])
  buildShards(db, root, { deviceId: 'dev', now: 1 })

  const shardBefore = JSON.parse(readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8')) as {
    material: unknown[]
  }

  const r = deleteFiles(db, root, ['media/video/drop.mp4'], {
    onChanged: () => buildShards(db, root, { deviceId: 'dev', now: 2 }),
  })

  assert.deepEqual(r.deleted, ['media/video/drop.mp4'])
  assert.deepEqual(r.failures, [])
  assert.equal(existsSync(join(root, 'media', 'video', 'drop.mp4')), false, '磁盘真删')
  assert.equal(count(db), 1, '索引少一行')
  assert.equal(count(db, 'library_binding'), 1, '绑定一并清掉')

  const shardAfter = JSON.parse(readFileSync(join(root, 'ipinfo', 'data', 'library.json'), 'utf8')) as {
    material: unknown[]
  }
  assert.equal(shardAfter.material.length, shardBefore.material.length - 1, '分片少一条')
  db.close()
})

test('TC-B2-07 删除失败不静默：进失败列表且可重试', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['locked.mp4'])

  const failed = deleteFiles(db, root, ['media/video/locked.mp4'], {
    unlink: () => {
      throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' })
    },
  })
  assert.equal(failed.failures.length, 1)
  assert.match(failed.failures[0].reason, /EBUSY/)
  assert.equal(count(db), 1, '失败不清索引')

  const retry = deleteFiles(db, root, ['media/video/locked.mp4'])
  assert.deepEqual(retry.deleted, ['media/video/locked.mp4'])
  assert.equal(retry.failures.length, 0)
  assert.equal(count(db), 0)
  db.close()
})

test('TC-B2-08 从库中移除只删索引，文件仍在', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['keep-file.mp4'])

  const r = removeFromIndex(db, ['media/video/keep-file.mp4'])
  assert.deepEqual(r.removed, ['media/video/keep-file.mp4'])
  assert.equal(count(db), 0, '索引删除')
  assert.equal(existsSync(join(root, 'media', 'video', 'keep-file.mp4')), true, '磁盘文件不动')
  db.close()
})

test('TC-B2-09 P3 不建任何删除事件表', () => {
  const { db } = makeRoot()
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
    (t) => t.name,
  )
  assert.equal(tables.filter((t) => t.includes('delete_event')).length, 0)
  db.close()
})

test('TC-B2-10 存储汇总：可释放只算已入库物料', () => {
  const { root, db } = makeRoot()
  seed(root, db, ['a.mp4', 'b.mp4'])
  // 缓存与 .part 不在库里，也不该进可释放
  mkdirSync(join(root, 'cache', 'thumbs'), { recursive: true })
  writeFileSync(join(root, 'cache', 'thumbs', 'x.jpg'), Buffer.alloc(4096))
  writeFileSync(join(root, 'media', 'video', 'half.mp4.part'), Buffer.alloc(8192))

  const s = getStorageSummary(db, root)
  assert.equal(s.usedBytes, 2048, '只累加库内物料')
  assert.equal(s.reclaimableBytes, 2048)
  assert.ok(s.diskTotalBytes === null || s.diskTotalBytes > 0, '磁盘总量取不到也不报错')
  db.close()
})
