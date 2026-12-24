import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { mergeConfirmed } from '../src/main/library/merge.ts'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')

test('P5.1 TC-B3-03 pending row shows actors', () => {
  const js = read('crawler/crawler.js')
  assert.match(js, /row\.directors/, 'pending row shows actors')
  assert.match(js, /row\.cast/)
  assert.ok(js.includes('导演'))
  assert.match(js, /peopleCell\(row\)/)
  assert.match(js, /c\.character \? `\$\{c\.actor\} · \$\{c\.character\}` : c\.actor/)
  assert.match(js, /parts\.length === 0 \? '—'/)
  assert.equal(/'undefined'|undefined<\/td>/.test(js), false)
})

function makeLibrary(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-confirm-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  db.prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-1', 'video', 'movie', '旧标题', 2000, 'local', ?)").run(Date.now())
  db.prepare("INSERT INTO library_meta (key, value) VALUES ('dataVersion:library', '3')").run()
  return { root, db }
}

const versionOf = (db: DatabaseSync): number => {
  const row = db.prepare("SELECT value FROM library_meta WHERE key = 'dataVersion:library'").get() as { value: string }
  return Number(row.value)
}

test('P5.1 TC-B3-04 merge updates title and bumps version', () => {
  const { root, db } = makeLibrary()
  try {
    const before = versionOf(db)
    const outcome = mergeConfirmed(db, root, {
      items: [{ resultId: 'r1', matchStatus: 'confirmed', ipId: 'ip-1', title: '肖申克的救赎', year: 1994 }],
    })
    assert.equal(outcome.ok, true)
    const row = db.prepare("SELECT title, year, kind, shard FROM library_ip WHERE id = 'ip-1'").get() as { title: string; year: number; kind: string; shard: string }
    assert.equal(row.title, '肖申克的救赎', 'merge updates title and bumps version')
    assert.equal(row.year, 1994)
    assert.equal(row.kind, 'video')
    assert.equal(row.shard, 'local')
    const after = versionOf(db)
    assert.equal(after, before + 1)
    const again = mergeConfirmed(db, root, {
      items: [{ resultId: 'r1', matchStatus: 'confirmed', ipId: 'ip-1', title: '肖申克的救赎', year: 1994 }],
    })
    assert.equal(again.ok, true)
    assert.equal(versionOf(db), after)
  } finally {
    db.close()
  }
})

test('P5.1 TC-B3-04 merge target missing reverts', () => {
  const { root, db } = makeLibrary()
  try {
    const before = versionOf(db)
    const outcome = mergeConfirmed(db, root, {
      items: [{ resultId: 'r9', matchStatus: 'confirmed', ipId: 'ip-missing', title: '肖申克的救赎', year: 1994 }],
    })
    assert.equal(outcome.ok, false, 'merge target missing reverts')
    if (!outcome.ok) assert.deepEqual(outcome.reverted, ['r9'])
    assert.equal(versionOf(db), before)
  } finally {
    db.close()
  }
})
