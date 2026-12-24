import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { SubtitleCandidate } from '../src/subtitle/provider.ts'
import {
  BIND_THRESHOLD,
  CANDIDATE_THRESHOLD,
  judgeCandidate,
  SCORE_FILE_NAME,
  SCORE_HASH,
  SCORE_NAME_YEAR,
  scoreFlags,
  verdictOf,
} from '../src/subtitle/score.ts'
import { recordSubtitleMaterial } from '../src/subtitle/material.ts'
import { storeSubtitle } from '../src/subtitle/store.ts'
import { startHarness, type Harness } from './support.ts'

const SRT = '1\n00:00:01,000 --> 00:00:03,000\n流浪地球\n'

interface SubtitleCandidateSeed {
  providerSubId?: string
  title?: string
  lang?: string | null
  release?: string | null
  fileName?: string | null
  hash?: string | null
}

function candidate(seed: SubtitleCandidateSeed = {}): SubtitleCandidate {
  return {
    providerSubId: seed.providerSubId ?? 'sub-1',
    title: seed.title ?? '',
    lang: seed.lang === undefined ? 'zh' : seed.lang,
    release: seed.release ?? null,
    fileName: seed.fileName ?? null,
    hash: seed.hash ?? null,
    downloadUrl: 'https://example.com/sub.zip',
  }
}

/** 打分 → 绑定才落盘 + 写物料；候选 / 丢弃零写盘（S-49） */
async function applyCandidate(
  h: Harness,
  ipId: string,
  sub: SubtitleCandidate,
  context: { title: string; year?: number | null; fileName?: string | null; hash?: string | null },
): Promise<{ score: number; verdict: string; writes: number }> {
  const { score, verdict } = judgeCandidate(sub, context)
  h.db
    .prepare(
      `INSERT INTO subtitle_result (id, job_id, provider_sub_id, lang, title, score, state, local_path, source_url, created_at)
       VALUES (?, 'job-1', ?, ?, ?, ?, ?, NULL, NULL, 1)`,
    )
    .run(`sr-${sub.providerSubId}-${score}`, sub.providerSubId, sub.lang, sub.title, score, verdict)
  if (verdict !== 'bound') return { score, verdict, writes: 0 }

  let writes = 0
  const stored = storeSubtitle({
    resourceRoot: join(h.root, 'resources'),
    ipId,
    lang: sub.lang,
    ext: 'srt',
    bytes: new Uint8Array(Buffer.from(SRT, 'utf8')),
    writeFile: (path, bytes) => {
      writes += 1
      // `.part` → `rename` 仍由 store 负责，这里只数写入次数
      writeFileSync(path, Buffer.from(bytes))
    },
  })
  assert.equal(stored.ok, true, stored.reason)
  assert.equal(stored.written, true)
  await recordSubtitleMaterial({
    libraryDb: h.libraryDb,
    ipId,
    path: stored.path as string,
    lang: sub.lang ?? 'und',
    sizeBytes: Buffer.byteLength(SRT),
    now: 1,
  })
  return { score, verdict, writes }
}

function count(db: DatabaseSync, table: string, where = '1 = 1'): number {
  return (db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n
}

test('P5 TC-B3-11 score seventy binds once, valid high scores bind too', async () => {
  assert.equal(SCORE_NAME_YEAR, 40)
  assert.equal(SCORE_FILE_NAME, 30)
  assert.equal(SCORE_HASH, 50)
  assert.equal(BIND_THRESHOLD, 60)
  assert.equal(CANDIDATE_THRESHOLD, 40)

  const context = { title: '流浪地球', year: 2019, fileName: 'The.Wandering.Earth.2019.1080p.BluRay.x264.mkv' }
  const sub = candidate({ title: '流浪地球', release: 'The.Wandering.Earth.2019.1080p.BluRay' })
  assert.deepEqual(judgeCandidate(sub, context), { score: 70, verdict: 'bound' })

  assert.equal(scoreFlags({ nameYear: true, fileName: false, hash: true }), 90, '40 + 50 = 90')
  assert.equal(scoreFlags({ nameYear: false, fileName: true, hash: true }), 80, '30 + 50 = 80')
  assert.equal(verdictOf(80), 'bound')
  assert.equal(verdictOf(90), 'bound')

  const h = await startHarness()
  try {
    const out = await applyCandidate(h, 'ip-wandering', sub, context)
    assert.equal(out.score, 70)
    assert.equal(out.verdict, 'bound', 'score seventy binds once')
    assert.equal(out.writes, 1, '绑定只落盘一次')

    const result = h.db.prepare("SELECT * FROM subtitle_result WHERE provider_sub_id = 'sub-1'").get() as Record<
      string,
      unknown
    >
    assert.equal(result.state, 'bound', 'subtitle_result.state = bound')

    assert.equal(count(h.libraryDb, 'library_file', "kind = 'subtitle'"), 1, 'material 新增 1 行')
    assert.equal(count(h.libraryDb, 'library_binding', "role = 'subtitle'"), 1, 'material_binding 新增 1 行')
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-12 score fifty stays candidate, thirty is dropped', async () => {
  const context = { title: '流浪地球', year: 2019, fileName: 'The.Wandering.Earth.2019.mkv', hash: 'abc123' }

  const hashOnly = candidate({ title: '别的片名', hash: 'abc123' })
  assert.deepEqual(judgeCandidate(hashOnly, context), { score: 50, verdict: 'candidate' })

  const fileNameOnly = candidate({ title: '别的片名', release: 'The.Wandering.Earth.2019.1080p' })
  const fileNameContext = { ...context, fileName: 'The.Wandering.Earth.2019.1080p.BluRay.mkv' }
  assert.deepEqual(judgeCandidate(fileNameOnly, fileNameContext), { score: 30, verdict: 'rejected' })

  const unrelated = candidate({ title: '完全无关' })
  assert.deepEqual(judgeCandidate(unrelated, { title: '流浪地球' }), { score: 0, verdict: 'rejected' })

  const h = await startHarness()
  try {
    const fifty = await applyCandidate(h, 'ip-wandering', hashOnly, context)
    assert.equal(fifty.score, 50)
    assert.equal(fifty.verdict, 'candidate', 'score fifty stays candidate')
    assert.equal(fifty.writes, 0, '候选不落盘')
    assert.equal(count(h.libraryDb, 'library_file'), 0, '候选不产生 material')
    assert.equal(count(h.libraryDb, 'library_binding'), 0, '候选不产生 material_binding')

    const thirty = await applyCandidate(h, 'ip-wandering', fileNameOnly, fileNameContext)
    assert.equal(thirty.score, 30)
    assert.equal(thirty.verdict, 'rejected', '30 分丢弃')
    assert.equal(thirty.writes, 0)
    assert.equal(count(h.libraryDb, 'library_file'), 0)
  } finally {
    await h.close()
  }
})

test('P5 TC-B3-13 score boundaries thirty forty fifty seventy', async () => {
  // 30 → 丢弃、40 → 候选、50 → 候选、70 → 绑定
  assert.equal(verdictOf(30), 'rejected', 'score boundaries：30 丢弃')
  assert.equal(verdictOf(40), 'candidate', 'score boundaries：40 候选')
  assert.equal(verdictOf(50), 'candidate', 'score boundaries：50 候选')
  assert.equal(verdictOf(70), 'bound', 'score boundaries：70 绑定')

  assert.equal(verdictOf(59.5), 'candidate', '59.5 按 < 60 归候选，不四舍五入')
  assert.equal(verdictOf(60), 'bound', '恰好 60 绑定')

  const h = await startHarness()
  try {
    const sixtyContext = {
      title: '流浪地球',
      year: 2019,
      fileName: 'The.Wandering.Earth.2019.1080p.BluRay.mkv',
    }
    const seventy = await applyCandidate(
      h,
      'ip-a',
      candidate({ title: '流浪地球', release: 'The.Wandering.Earth.2019.1080p.BluRay' }),
      sixtyContext,
    )
    assert.equal(seventy.verdict, 'bound')
    assert.equal(seventy.writes, 1, '70 分落盘一次')

    const fifty = await applyCandidate(
      h,
      'ip-b',
      candidate({ providerSubId: 'sub-2', title: '流浪地球' }),
      { title: '流浪地球' },
    )
    assert.equal(fifty.score, 40, '片名命中 40')
    assert.equal(fifty.verdict, 'candidate')
    assert.equal(fifty.writes, 0, '50 分落盘 0 次')

    const written = count(h.libraryDb, 'library_file')
    assert.equal(written, 1, '同批只绑定那条落盘')
  } finally {
    await h.close()
  }
})
