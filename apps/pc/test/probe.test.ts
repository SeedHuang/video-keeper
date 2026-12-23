import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { normalizeProbe, probePending, retryProbe, type ProbeResult } from '../src/main/media/probe.ts'

const FIXTURE = {
  format: { format_name: 'matroska,webm', duration: '1420.5', bit_rate: '8000000' },
  streams: [
    {
      index: 0,
      codec_type: 'video',
      codec_name: 'hevc',
      profile: 'Main 10',
      width: 3840,
      height: 2160,
      avg_frame_rate: '24000/1001',
      bits_per_raw_sample: '10',
      color_transfer: 'smpte2084',
    },
    { index: 1, codec_type: 'audio', codec_name: 'eac3', channels: 6, tags: { language: 'eng' }, disposition: { default: 1 } },
    { index: 2, codec_type: 'audio', codec_name: 'aac', channels: 2, tags: { language: 'jpn' }, disposition: { default: 0 } },
    { index: 3, codec_type: 'subtitle', codec_name: 'subrip', tags: { language: 'chi' } },
  ],
}

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-probe-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

const put = (root: string, rel: string, bytes = 1024) =>
  writeFileSync(join(root, ...rel.split('/')), Buffer.alloc(bytes))

const row = (db: DatabaseSync, path: string) =>
  db.prepare('SELECT id, probe_state, probe_json, probe_error, updated_at FROM library_file WHERE path = ?').get(path) as
    | { id: string; probe_state: string; probe_json: string | null; probe_error: string | null; updated_at: number }
    | undefined

const okResult: ProbeResult = normalizeProbe(FIXTURE)

test('TC-B1-11 探测归一：九类字段齐全，HDR 由 color_transfer 判定', () => {
  const r = normalizeProbe(FIXTURE)
  assert.equal(r.container, 'matroska,webm')
  assert.equal(r.durationSeconds, 1420.5)
  assert.equal(r.bitrate, 8000000)
  assert.ok(r.video)
  assert.equal(r.video?.codec, 'hevc')
  assert.equal(r.video?.width, 3840)
  assert.equal(r.video?.height, 2160)
  assert.equal(r.video?.fps, 23.976)
  assert.equal(r.video?.bitDepth, 10)
  assert.equal(r.video?.hdr, true, 'smpte2084 判为 HDR')
  assert.equal(r.audioTracks.length, 2)
  assert.deepEqual(Object.keys(r.audioTracks[0]).sort(), ['channels', 'codec', 'default', 'index', 'language'])
  assert.equal(r.audioTracks[1].language, 'jpn')
  assert.equal(r.subtitleTracks.length, 1, '内嵌字幕只进数组')
  assert.equal(r.subtitleTracks[0].language, 'chi')
})

test('TC-B1-12 坏文件 failed 不拖累同批，可单条重试', async () => {
  const { root, db } = makeRoot()
  for (const n of ['good-1.mp4', 'good-2.mp4', 'good-3.mp4', 'bad.mp4']) put(root, `media/video/${n}`)
  scanAll(db, root)

  const r = await probePending(db, {
    root,
    bin: null,
    runProbe: async (abs) => {
      if (abs.endsWith('bad.mp4')) throw new Error('moov atom not found')
      return okResult
    },
  })
  assert.equal(r.ok, 3)
  assert.equal(r.failed, 1)

  const bad = row(db, 'media/video/bad.mp4')
  assert.equal(bad?.probe_state, 'failed')
  assert.equal(bad?.probe_json, null, '失败行不写 probe_json')
  assert.ok(bad?.probe_error, '失败原因要留下')
  assert.equal(row(db, 'media/video/good-1.mp4')?.probe_state, 'ok')

  const retry = await retryProbe(db, bad!.id, { root, bin: null, runProbe: async () => okResult })
  assert.equal(retry.ok, 1)
  assert.equal(row(db, 'media/video/bad.mp4')?.probe_state, 'ok')
  assert.equal(row(db, 'media/video/good-2.mp4')?.probe_json, JSON.stringify(okResult), '重试不动其它行')
  db.close()
})

test('TC-B1-13 缓存命中：同一文件第二次扫描不调 ffprobe', async () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/cache-01.mp4')
  scanAll(db, root)

  let calls = 0
  const runProbe = async () => {
    calls += 1
    return okResult
  }
  await probePending(db, { root, bin: null, runProbe })
  const first = row(db, 'media/video/cache-01.mp4')

  scanAll(db, root)
  const second = row(db, 'media/video/cache-01.mp4')
  const again = await probePending(db, { root, bin: null, runProbe })

  assert.equal(calls, 1, '第二次扫描只读缓存')
  assert.equal(again.ok + again.failed, 0)
  assert.equal(second?.updated_at, first?.updated_at, '未变化时不刷新 updated_at')
  db.close()
})

test('TC-B1-14 size 或 mtime 变即重探；只动 atime 不重探', async () => {
  const { root, db } = makeRoot()
  const abs = join(root, 'media', 'video', 'touch.mp4')
  put(root, 'media/video/touch.mp4')
  scanAll(db, root)

  let calls = 0
  const runProbe = async () => {
    calls += 1
    return { ...okResult, container: `probe-${calls}` }
  }
  await probePending(db, { root, bin: null, runProbe })
  assert.equal(calls, 1)

  // 例 A：mtime +1 秒
  const now = new Date()
  utimesSync(abs, now, new Date(now.getTime() + 60_000))
  scanAll(db, root)
  await probePending(db, { root, bin: null, runProbe })
  assert.equal(calls, 2, 'mtime 变要重探')
  assert.match(row(db, 'media/video/touch.mp4')!.probe_json ?? '', /probe-2/, 'probe_json 内容要更新')

  // 例 B：size 变
  appendFileSync(abs, Buffer.alloc(1))
  scanAll(db, root)
  await probePending(db, { root, bin: null, runProbe })
  assert.equal(calls, 3, 'size 变要重探')

  // 例 C：只动 atime
  const cur = statSync(abs)
  utimesSync(abs, new Date(Math.floor(cur.atimeMs) + 120_000), new Date(Math.floor(cur.mtimeMs)))
  scanAll(db, root)
  await probePending(db, { root, bin: null, runProbe })
  assert.equal(calls, 3, 'atime 不在缓存键里')
  db.close()
})

test('TC-B1-15 内嵌音轨不建物料，外挂音轨才建 kind=audio', async () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/dual.mkv')
  put(root, 'media/audio/dual.track.flac')
  scanAll(db, root)
  await probePending(db, { root, bin: null, runProbe: async () => okResult })

  const rows = db.prepare("SELECT path, kind FROM library_file WHERE path LIKE '%dual%'").all() as {
    path: string
    kind: string
  }[]
  assert.equal(rows.length, 2, '内嵌 2 条音轨不额外建行')
  assert.equal(rows.find((r) => r.path.endsWith('.mkv'))?.kind, 'video')
  assert.equal(rows.find((r) => r.path.endsWith('.flac'))?.kind, 'audio')

  const probeJson = JSON.parse(row(db, 'media/video/dual.mkv')!.probe_json!) as ProbeResult
  assert.equal(probeJson.audioTracks.length, 2)
  db.close()
})
