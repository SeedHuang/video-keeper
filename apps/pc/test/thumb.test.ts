import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { THUMB_MAX_BYTES, getThumb, thumbPath } from '../src/main/media/thumbnails.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-thumb-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

const imagesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))

test('TC-B1-21 缩略图按需生成到缓存目录，resource 下不出现图片', async () => {
  const { root } = makeRoot()
  writeFileSync(join(root, 'media', 'video', 'shot.mp4'), Buffer.alloc(2048))
  const cacheDir = join(root, 'cache', 'thumbs')

  assert.deepEqual(imagesIn(root).filter((f) => !f.startsWith('cache')), [], 'baseline 无图片')

  const out = await getThumb(
    { cacheDir, ffmpeg: null, render: async (target) => writeFileSync(target, Buffer.alloc(4096)) },
    'mat_demo',
    join(root, 'media', 'video', 'shot.mp4'),
  )

  assert.equal(out, thumbPath(cacheDir, 'mat_demo'))
  assert.ok(statSync(out).size <= THUMB_MAX_BYTES)
  assert.deepEqual(imagesIn(join(root, 'media')), [], 'resource 下不落图')
})

test('TC-B1-22 再次打开命中缓存：mtime 不变', async () => {
  const { root } = makeRoot()
  const cacheDir = join(root, 'cache', 'thumbs')
  let renders = 0
  const opts = {
    cacheDir,
    ffmpeg: null,
    render: async (target: string) => {
      renders += 1
      writeFileSync(target, Buffer.alloc(1024))
    },
  }

  const first = await getThumb(opts, 'mat_same', join(root, 'x.mp4'))
  const mtime1 = statSync(first).mtimeMs
  const second = await getThumb(opts, 'mat_same', join(root, 'x.mp4'))

  assert.equal(second, first)
  assert.equal(renders, 1, '命中缓存不重跑')
  assert.equal(statSync(second).mtimeMs, mtime1)
})

test('TC-B1-23 不做批量预热：扫描结束 thumbs 仍为空', () => {
  const { root, db } = makeRoot()
  for (let i = 1; i <= 5; i += 1) writeFileSync(join(root, 'media', 'video', `p${i}.mp4`), Buffer.alloc(1024))
  scanAll(db, root)

  const cacheDir = join(root, 'cache', 'thumbs')
  let files: string[] = []
  try {
    files = readdirSync(cacheDir)
  } catch {
    files = []
  }
  assert.deepEqual(files, [], '扫描不预热缩略图')
  db.close()
})
