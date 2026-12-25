import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { mergeConfirmed, type MergeItem } from '../src/main/library/merge.ts'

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

test('TC-PC-04 旧响应携带的低阈值数值不再影响合并：照常覆盖 title / year 并推进版本', () => {
  const { root, db } = makeLibrary()
  try {
    const before = versionOf(db)
    const legacy = {
      resultId: 'r1',
      matchStatus: 'confirmed',
      ipId: 'ip-1',
      title: '肖申克的救赎',
      year: 1994,
      overview: '旧客户端带来的简介',
      confidence: 0.5,
    } as MergeItem
    const outcome = mergeConfirmed(db, root, { items: [legacy] })
    assert.equal(outcome.ok, true)
    assert.equal(outcome.applied, 1, '低阈值数值不再拦住写入')
    const row = db.prepare("SELECT title, year, overview FROM library_ip WHERE id = 'ip-1'").get() as {
      title: string
      year: number
      overview: string
    }
    assert.deepEqual(
      { title: row.title, year: row.year, overview: row.overview },
      { title: '肖申克的救赎', year: 1994, overview: '旧客户端带来的简介' },
      '照常覆盖 title / year 并写入 overview',
    )
    assert.equal(versionOf(db), before + 1)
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
    if (!outcome.ok) {
      assert.deepEqual(outcome.reverted, ['r9'])
      assert.ok(!('conflicts' in outcome), '目标缺失不进 conflicts')
    }
    assert.equal(versionOf(db), before)
  } finally {
    db.close()
  }
})

test('TC-PC-03 目标缺失整批失败：ok:false + reverted 覆盖全部 confirmed 项、不含 conflicts 键', () => {
  const { root, db } = makeLibrary()
  try {
    const before = versionOf(db)
    const outcome = mergeConfirmed(db, root, {
      items: [
        { resultId: 'r-good', matchStatus: 'confirmed', ipId: 'ip-1', title: '新标题', year: 2001 },
        { resultId: 'r-missing', matchStatus: 'confirmed', ipId: 'ip-missing', title: '肖申克的救赎', year: 1994 },
      ],
    })
    assert.equal(outcome.ok, false, '目标缺失整批失败')
    if (!outcome.ok) {
      assert.match(outcome.reason, /目标已删除/)
      assert.deepEqual(outcome.reverted, ['r-good', 'r-missing'], 'reverted 覆盖全部 confirmed 项而非只覆盖失败项')
      assert.ok(!('conflicts' in outcome), '失败分支不含 conflicts 键')
    }
    assert.equal(versionOf(db), before, '失败不推进版本')
    const row = db.prepare("SELECT title, year FROM library_ip WHERE id = 'ip-1'").get() as { title: string; year: number }
    assert.deepEqual({ title: row.title, year: row.year }, { title: '旧标题', year: 2000 }, '好条目随整批回滚')
  } finally {
    db.close()
  }
})

test('TC-PC-05 分片写入失败整批回滚：ok:false + reverted 覆盖全部 confirmed 项、不含 conflicts 键', () => {
  const { root, db } = makeLibrary()
  try {
    const before = versionOf(db)
    const outcome = mergeConfirmed(db, root, {
      items: [
        { resultId: 'r-1', matchStatus: 'confirmed', ipId: 'ip-1', title: '新标题', year: 2001 },
        { resultId: 'r-2', matchStatus: 'confirmed', ipId: 'ip-1', title: '新标题2', year: 2002 },
      ],
      write: () => {
        throw new Error('disk full')
      },
    })
    assert.equal(outcome.ok, false, '分片失败整批失败')
    if (!outcome.ok) {
      assert.match(outcome.reason, /分片写入失败/)
      assert.deepEqual(outcome.reverted, ['r-1', 'r-2'], 'reverted 覆盖全部 confirmed 项')
      assert.ok(!('conflicts' in outcome), '失败分支不含 conflicts 键')
    }
    assert.equal(versionOf(db), before, '失败不推进版本')
    const row = db.prepare("SELECT title, year FROM library_ip WHERE id = 'ip-1'").get() as { title: string; year: number }
    assert.deepEqual({ title: row.title, year: row.year }, { title: '旧标题', year: 2000 }, '整批回滚')
  } finally {
    db.close()
  }
})
