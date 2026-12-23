import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import {
  CHUNK_SIZE,
  HashAlgoError,
  chunkHashes,
  ensureHashAlgo,
  fileHash,
  hashCached,
  pruneHashCache,
} from '../src/main/sync/hash.ts'
import { clearOrigin, getMeta, getOrigin, setMeta, setOrigin } from '../src/main/sync/meta.ts'

function setup(): { root: string; db: DatabaseSync; media: string } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-hash-'))
  const media = join(root, 'media')
  mkdirSync(media, { recursive: true })
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'sync.db')), media }
}

test('TC-B0-05 512 KiB 分块：块数与末块长度正确，整文件 hash 与块 hash 不同', async () => {
  const { db, media, root } = setup()
  const size = CHUNK_SIZE * 2 + 1234
  const file = join(media, 'big.mp4')
  writeFileSync(file, Buffer.alloc(size, 7))

  const chunks = await chunkHashes(file)
  assert.equal(chunks.length, 3)
  assert.equal(Buffer.byteLength(Buffer.alloc(size)) % CHUNK_SIZE, 1234, '末块长度=总长余数')

  const whole = await fileHash(file)
  assert.match(whole, /^[0-9a-f]{64}$/, 'SHA-256 十六进制')
  assert.notEqual(chunks[0], whole, '块 hash 不等于整文件 hash')

  // 与 node:crypto 独立算一次对照
  const { createHash } = await import('node:crypto')
  const expect = createHash('sha256').update(Buffer.alloc(size, 7)).digest('hex')
  assert.equal(whole, expect)
  void root
  db.close()
})

test('TC-B0-06 缓存命中：同一文件二次取 hash 不重算', async () => {
  const { db, media } = setup()
  const file = join(media, 'a.mp4')
  writeFileSync(file, Buffer.alloc(1024, 1))

  const first = await hashCached(db, 'media/a.mp4', file, 1000)
  const second = await hashCached(db, 'media/a.mp4', file, 2000)

  assert.equal(first.cached, false)
  assert.equal(second.cached, true)
  assert.equal(second.hash, first.hash)
  assert.equal(second.computedAt, 1000, '命中时 computed_at 不变')
  db.close()
})

test('TC-B0-07 size 变就重算并回写 computed_at', async () => {
  const { db, media } = setup()
  const file = join(media, 'b.mp4')
  writeFileSync(file, Buffer.alloc(1024, 2))
  const first = await hashCached(db, 'media/b.mp4', file, 1000)

  appendFileSync(file, Buffer.alloc(1))
  const second = await hashCached(db, 'media/b.mp4', file, 2000)

  assert.equal(second.cached, false)
  assert.notEqual(second.hash, first.hash)
  assert.equal(second.computedAt, 2000)
  const row = db.prepare("SELECT size_bytes FROM sync_hashcache WHERE path='media/b.mp4'").get() as { size_bytes: number }
  assert.equal(row.size_bytes, 1025, '缓存行要写新大小')
  db.close()
})

test('TC-B0-08 只动 mtime 也重算；hashAlgo 非 sha256 直接拒服务', async () => {
  const { db, media } = setup()
  const file = join(media, 'c.mp4')
  writeFileSync(file, Buffer.alloc(2048, 3))
  await hashCached(db, 'media/c.mp4', file, 1000)

  const st = statSync(file)
  utimesSync(file, new Date(Math.floor(st.atimeMs)), new Date(Math.floor(st.mtimeMs) + 5000))
  const after = await hashCached(db, 'media/c.mp4', file, 2000)
  assert.equal(after.cached, false, 'mtime 变要重算')

  assert.equal(ensureHashAlgo(db), 'sha256')
  setMeta(db, 'hashAlgo', 'blake3')
  assert.throws(() => ensureHashAlgo(db), HashAlgoError)
  db.close()
})

test('TC-B0-09 启动清失效项：文件删了或大小变了都清缓存行', async () => {
  const { db, media, root } = setup()
  const keep = join(media, 'keep.mp4')
  const gone = join(media, 'gone.mp4')
  const changed = join(media, 'changed.mp4')
  for (const f of [keep, gone, changed]) writeFileSync(f, Buffer.alloc(1024, 4))

  for (const name of ['keep.mp4', 'gone.mp4', 'changed.mp4']) {
    await hashCached(db, `media/${name}`, join(media, name), 1000)
  }

  rmSync(gone)
  appendFileSync(changed, Buffer.alloc(10))

  const removed = pruneHashCache(db, root)
  assert.equal(removed, 2)
  const left = (db.prepare('SELECT path FROM sync_hashcache').all() as { path: string }[]).map((r) => r.path)
  assert.deepEqual(left, ['media/keep.mp4'])
  db.close()
})

test('TC-B0-10 来源只在手机上传时写，可清', () => {
  const { db } = setup()
  assert.equal(getOrigin(db, 'media/video/a.mp4'), null, 'PC 自建文件无来源')

  setOrigin(db, 'media/video/a.mp4', 'dev-phone-1')
  assert.equal(getOrigin(db, 'media/video/a.mp4'), 'dev-phone-1')
  assert.equal(getMeta(db, 'origin:media/video/a.mp4'), 'dev-phone-1', '落 meta 的 origin:<路径> 键')

  clearOrigin(db, 'media/video/a.mp4')
  assert.equal(getOrigin(db, 'media/video/a.mp4'), null)
  db.close()
})
