import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { reconcile } from '../src/main/library/reconcile.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { computeIpId } from '../src/main/library/identity.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-bind-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

const put = (root: string, rel: string) => writeFileSync(join(root, ...rel.split('/')), Buffer.alloc(1024))

const bindingOf = (db: DatabaseSync, path: string) =>
  db
    .prepare(
      `SELECT b.ip_id, b.role, f.state, f.lang
       FROM library_file f LEFT JOIN library_binding b ON b.material_id = f.id
       WHERE f.path = ?`,
    )
    .get(path) as { ip_id: string | null; role: string | null; state: string; lang: string | null } | undefined

test('TC-B1-16 ip_ 稳定且有规范化：大小写/全角/空格不影响，拼音不参与', () => {
  const a = computeIpId({ kind: 'movie', title: 'The Matrix', year: 1999 })
  const b = computeIpId({ kind: 'movie', title: ' the  MATRIX ', year: 1999 })
  const c = computeIpId({ kind: 'movie', title: 'ＴＨＥ　ＭＡＴＲＩＸ', year: 1999 })
  assert.equal(a, b)
  assert.equal(a, c, '全角与空格不影响 id')

  const e1 = computeIpId({ kind: 'episode', title: 'The Matrix', year: 1999, season: 1, episode: 1 })
  const e2 = computeIpId({ kind: 'episode', title: 'The Matrix', year: 1999, season: 1, episode: 2 })
  assert.notEqual(e1, e2, '集号不同 id 不同')

  const zh = computeIpId({ kind: 'movie', title: '矩阵', year: 1999 })
  assert.notEqual(zh, a, '不做翻译')
})

test('TC-B1-17 字幕按同名/同前缀自动绑定，.lrc 绑音频', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/Movie.mp4')
  put(root, 'media/video/Movie.zh.srt')
  put(root, 'media/video/Movie.en.ass')
  put(root, 'media/audio/Song.mp3')
  put(root, 'media/audio/Song.lrc')
  scanAll(db, root)
  bindAll(db, Date.now())

  const video = bindingOf(db, 'media/video/Movie.mp4')
  const zh = bindingOf(db, 'media/video/Movie.zh.srt')
  const en = bindingOf(db, 'media/video/Movie.en.ass')
  const song = bindingOf(db, 'media/audio/Song.mp3')
  const lrc = bindingOf(db, 'media/audio/Song.lrc')

  assert.equal(video?.role, 'primary')
  assert.equal(zh?.role, 'subtitle')
  assert.equal(zh?.ip_id, video?.ip_id, '字幕挂到视频 IP')
  assert.equal(zh?.lang, 'zh')
  assert.equal(en?.role, 'subtitle')
  assert.equal(en?.lang, 'en')
  assert.notEqual(zh?.state, 'orphan')
  assert.equal(lrc?.role, 'lyric')
  assert.equal(lrc?.ip_id, song?.ip_id, '歌词挂到音频 IP')
  db.close()
})

test('TC-B1-18 无主字幕标 orphan 且无绑定', () => {
  const { root, db } = makeRoot()
  put(root, 'media/subtitles/Orphan.zh.srt')
  scanAll(db, root)
  const r = bindAll(db, Date.now())

  const row = bindingOf(db, 'media/subtitles/Orphan.zh.srt')
  assert.equal(row?.state, 'orphan')
  assert.equal(row?.ip_id, null, '孤立物料不绑 IP')
  assert.equal(r.orphan, 1)
  assert.ok(row, '行仍在，等用户手动指定或删除')
  db.close()
})

test('TC-B1-19 语言后缀取不到标 und；同语言重名保留 srt', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/Film.mp4')
  put(root, 'media/video/Film.sub')
  put(root, 'media/video/Film.zh.srt')
  put(root, 'media/video/Film.zh.ass')
  scanAll(db, root)
  bindAll(db, Date.now())

  const und = bindingOf(db, 'media/video/Film.sub')
  const srt = bindingOf(db, 'media/video/Film.zh.srt')
  const ass = bindingOf(db, 'media/video/Film.zh.ass')

  assert.equal(und?.lang, 'und', '取不到语言不猜')
  assert.equal(srt?.role, 'subtitle', '同语言保留 srt')
  assert.equal(ass?.role, null, 'ass 不绑定')
  assert.equal(ass?.state, 'rejected', 'ass 标 rejected 但文件不删')
  db.close()
})

test('TC-B1-20 移动目录 = 旧删新增，mat_ 变而 ip_ 不变', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/Movie.mp4')
  scanAll(db, root)
  bindAll(db, Date.now())

  const before = db.prepare("SELECT id FROM library_file WHERE path = 'media/video/Movie.mp4'").get() as { id: string }
  const ipBefore = bindingOf(db, 'media/video/Movie.mp4')?.ip_id

  mkdirSync(join(root, 'media', 'video', 'sub'), { recursive: true })
  renameSync(join(root, 'media', 'video', 'Movie.mp4'), join(root, 'media', 'video', 'sub', 'Movie.mp4'))

  reconcile(db, root)
  bindAll(db, Date.now())

  const after = db.prepare("SELECT id FROM library_file WHERE path = 'media/video/sub/Movie.mp4'").get() as { id: string }
  const oldRow = db.prepare("SELECT state FROM library_file WHERE path = 'media/video/Movie.mp4'").get() as
    | { state: string }
    | undefined

  assert.notEqual(after.id, before.id, '路径即身份，mat_ 必变')
  assert.equal(oldRow?.state, 'missing', '旧路径标缺失而不是被猜成同一条')
  const ipAfter = bindingOf(db, 'media/video/sub/Movie.mp4')?.ip_id
  assert.equal(ipAfter, ipBefore, '标题年份未变，ip_ 不变')
  db.close()
})
