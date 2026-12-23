import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { ConfigError } from '../src/main/config/settings.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { normalizeWith, VIDEO_FORMATS } from '../src/main/library/format.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-scan-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles', 'ipinfo/data']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

function put(root: string, rel: string, bytes: number): void {
  writeFileSync(join(root, ...rel.split('/')), Buffer.alloc(bytes))
}

const count = (db: DatabaseSync) =>
  (db.prepare('SELECT COUNT(*) AS c FROM library_file').get() as { c: number }).c

test('TC-B1-01 扫描三子目录，候选先 pending，ipinfo 不扫', () => {
  const { root, db } = makeRoot()
  for (let i = 1; i <= 3; i += 1) put(root, `media/video/s${i}.mp4`, 1024)

  const lines: string[] = []
  const r = scanAll(db, root, {
    logger: { info: (m, c) => lines.push(`${m} ${JSON.stringify(c)}`), warn: () => {} },
  })
  assert.equal(r.candidates, 3)
  assert.equal(count(db), 3)

  const rows = db.prepare('SELECT path, kind, probe_state FROM library_file ORDER BY path').all() as {
    path: string
    kind: string
    probe_state: string
  }[]
  assert.deepEqual(
    rows.map((x) => x.path),
    ['media/video/s1.mp4', 'media/video/s2.mp4', 'media/video/s3.mp4'],
  )
  assert.deepEqual([...new Set(rows.map((x) => x.kind))], ['video'])
  assert.deepEqual([...new Set(rows.map((x) => x.probe_state))], ['pending'])
  assert.ok(lines.some((l) => l.includes('elapsedMs')), '日志里要有耗时')

  put(root, 'ipinfo/data/x.mp4', 1024)
  scanAll(db, root)
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS c FROM library_file WHERE path LIKE 'ipinfo/%'").get() as { c: number }).c,
    0,
  )
  db.close()
})

test('TC-B1-02 万级扫描：10,000 个 1 KB 占位 + 20 个真实样本 → 10,020 行', () => {
  const { root, db } = makeRoot()
  const filler = Buffer.alloc(1024)
  for (let i = 1; i <= 10000; i += 1) {
    writeFileSync(join(root, 'media', 'video', `hold-${i}.mp4`), filler)
  }
  for (let i = 1; i <= 20; i += 1) put(root, `media/video/real-${String(i).padStart(2, '0')}.mp4`, 2048)

  const logs: Record<string, unknown>[] = []
  const r = scanAll(db, root, {
    logger: { info: (_m, c) => logs.push(c as Record<string, unknown>), warn: () => {} },
  })
  assert.equal(count(db), 10020)
  assert.equal(r.candidates, 10020)
  assert.ok(typeof logs[0]?.elapsedMs === 'number', '耗时只记日志')
  db.close()
})

test('TC-B1-03 忽略规则不误收、不误伤', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/normal-01.mp4', 1024)
  put(root, 'media/video/a.mp4.part', 1024)
  put(root, 'media/video/b.mp4.conflict-20261223', 1024)
  put(root, 'media/video/.hidden.mp4', 1024)
  put(root, 'media/video/tmp-x.mp4', 1024)
  put(root, 'ipinfo/data/x.mp4', 1024)

  const warns: string[] = []
  scanAll(db, root, { logger: { info: () => {}, warn: (m) => warns.push(m) } })
  const paths = (db.prepare('SELECT path FROM library_file').all() as { path: string }[]).map((r) => r.path)
  assert.deepEqual(paths, ['media/video/normal-01.mp4'])
  assert.ok(
    warns.some((w) => w.includes('临时目录')),
    'tmp- 前缀按临时目录忽略时必须在日志里留原因',
  )
  db.close()
})

test('TC-B1-04 0 字节文件不入库、不触发探测', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/ok.mp4', 1024)
  scanAll(db, root)
  const before = count(db)

  put(root, 'media/video/empty.mp4', 0)
  scanAll(db, root)
  assert.equal(count(db), before, '总行数不变')
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS c FROM library_file WHERE path = 'media/video/empty.mp4'").get() as { c: number }).c,
    0,
  )
  db.close()
})

test('TC-B1-05 未配置目录不扫描，抛 E_NO_RESOURCE', () => {
  const { db } = makeRoot()
  try {
    scanAll(db, null)
    assert.fail('应当抛 E_NO_RESOURCE')
  } catch (err) {
    assert.ok(err instanceof ConfigError)
    assert.equal((err as ConfigError).code, 'E_NO_RESOURCE')
  }
  assert.equal(count(db), 0)
  db.close()
})

test('TC-B1-06 格式枚举 8 / 6 / 5 全收，未知扩展名不收，未知编码不猜', () => {
  const { root, db } = makeRoot()
  const videos = ['mp4', 'avi', 'mov', 'mkv', 'webm', '3gp', 'flv', 'mpeg']
  const audios = ['wav', 'aiff', 'flac', 'alac', 'mp3', 'aac']
  const subs = ['srt', 'sub', 'lrc', 'ssa', 'ass']
  videos.forEach((e, i) => put(root, `media/video/v${i + 1}.${e}`, 1024))
  audios.forEach((e, i) => put(root, `media/audio/a${i + 1}.${e}`, 1024))
  subs.forEach((e, i) => put(root, `media/subtitles/s${i + 1}.${e}`, 1024))
  put(root, 'media/video/x.xyz', 1024)

  scanAll(db, root)
  const rows = db.prepare('SELECT path, format, kind FROM library_file').all() as {
    path: string
    format: string
    kind: string
  }[]
  assert.equal(rows.length, 19, '19 个合法扩展名进库，x.xyz 不进')
  assert.ok(!rows.some((r) => r.path.endsWith('x.xyz')))

  const allowed = new Set<string>([
    ...Object.values(VIDEO_FORMATS),
    'WAV', 'AIFF', 'FLAC', 'ALAC', 'MP3', 'AAC',
    'srt', 'sub', 'lrc', 'ssa', 'ass',
  ])
  for (const r of rows) assert.ok(allowed.has(r.format), `格式越界：${r.format}`)

  const lyric = rows.find((r) => r.path.endsWith('.lrc'))
  assert.equal(lyric?.kind, 'lyric', '.lrc 归歌词')

  const unknown = normalizeWith({ h264: 'H.264' }, 'hevc_custom')
  assert.deepEqual(unknown, { value: 'hevc_custom', unsupported: true }, '未知编码保留原串并标 unsupported')
  db.close()
})
