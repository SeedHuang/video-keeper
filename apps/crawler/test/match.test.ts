import test from 'node:test'
import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import {
  CONFIDENCE_THRESHOLD_PCT,
  judgeMatch,
  listCandidates,
  matchPending,
  meetsThreshold,
  scoreMatch,
} from '../src/match/match.ts'
import {
  client,
  countRows,
  jobById,
  ok,
  pageHtml,
  startHarness,
  validRecipeYaml,
  waitFor,
  type Reply,
} from './support.ts'

type Call = (method: string, path: string, body?: unknown) => Promise<Reply>

const ENTRY = 'https://example.com/list?page=1'

function seedIp(
  libraryDb: DatabaseSync,
  id: string,
  title: string,
  year: number | null,
  season: number | null = null,
  episode: number | null = null,
): void {
  libraryDb
    .prepare(
      'INSERT INTO library_ip (id, kind, content_type, title, year, season, episode, shard, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)',
    )
    .run(id, season === null ? 'movie' : 'episode', title, year, season, episode, '', 1)
}

function seedResult(db: DatabaseSync, id: string, payload: Record<string, unknown>): void {
  db.prepare(
    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, created_at)
     VALUES (?, 'job-seed', ?, ?, NULL, 'pending', 1)`,
  ).run(id, ENTRY, JSON.stringify(payload))
}

function resultRow(db: DatabaseSync, id: string): Record<string, unknown> {
  return db.prepare('SELECT * FROM crawl_result WHERE id = ?').get(id) as Record<string, unknown>
}

async function runOneJob(call: Call, db: DatabaseSync): Promise<string> {
  await call('POST', '/sources', { yaml: validRecipeYaml({ max: 1 }) })
  const draft = await call('POST', '/sources/validate', { sourceId: 'probe-site', url: ENTRY })
  assert.equal(draft.status, 200)
  const created = await call('POST', '/jobs', { sourceId: 'probe-site', url: ENTRY, draftId: draft.body.draftId })
  assert.equal(created.status, 200)
  const jobId = created.body.id as string
  const done = await waitFor(() => jobById(db, jobId)?.state === 'done')
  assert.ok(done, '任务跑到 done')
  return jobId
}

test('P5 TC-B2-01 unique hit becomes matched', async () => {
  const h = await startHarness({ handler: async () => ok(pageHtml([{ title: '流浪地球', year: 2019 }])) })
  const call = client(h)
  try {
    seedIp(h.libraryDb, 'ip-wandering', '流浪地球', 2019)
    assert.deepEqual(listCandidates(h.libraryDb), [
      { id: 'ip-wandering', title: '流浪地球', year: 2019, season: null, episode: null },
    ])

    const jobId = await runOneJob(call, h.db)
    const rows = h.db.prepare('SELECT * FROM crawl_result WHERE job_id = ?').all(jobId) as Record<string, unknown>[]
    assert.equal(rows.length, 1)

    const row = rows[0]
    assert.equal(row.match_status, 'matched', 'unique hit becomes matched')
    assert.equal(row.matched_ip_id, 'ip-wandering', 'matched_ip_id 指向预置 IP')
    const confidence = row.confidence as number
    assert.ok(confidence >= 0, '0 ≤ confidence')
    assert.ok(confidence <= 1, 'confidence ≤ 1')
    assert.ok(confidence > 0.8, '标题 + 年份全中 → 归一后高位')
    assert.equal(countRows(h.db, 'crawl_result'), 1, '同一条结果不重复插入')
  } finally {
    await h.close()
  }
})

test('P5 TC-B2-02 no match stays pending', async () => {
  const h = await startHarness()
  try {
    seedIp(h.libraryDb, 'ip-a', '已有影片', 2010)
    seedResult(h.db, 'r-nohit', { title: '外星片', year: 1999 })
    assert.equal(matchPending(h.db, listCandidates(h.libraryDb)), 0)
    const noHit = resultRow(h.db, 'r-nohit')
    assert.equal(noHit.match_status, 'pending', 'no match stays pending')
    assert.equal(noHit.matched_ip_id, null, '无命中不写 matched_ip_id')
    assert.equal(noHit.confidence, null, '没算出置信度就留空')

    seedIp(h.libraryDb, 'ip-b1', '双黄蛋', 2020)
    seedIp(h.libraryDb, 'ip-b2', '双黄蛋', 2020)
    seedResult(h.db, 'r-multi', { title: '双黄蛋', year: 2020 })
    matchPending(h.db, listCandidates(h.libraryDb))
    const multi = resultRow(h.db, 'r-multi')
    assert.equal(multi.match_status, 'pending', '多命中仍 pending，不随便挑一个')
    assert.equal(multi.matched_ip_id, null)

    const confirmed = h.db.prepare("SELECT count(*) AS n FROM crawl_result WHERE match_status = 'confirmed'").get() as {
      n: number
    }
    assert.equal(confirmed.n, 0, '匹配阶段 confirmed 计数恒 0')

    const failed = h.db
      .prepare("SELECT count(*) AS n FROM crawl_result WHERE match_status NOT IN ('pending','matched','confirmed','rejected')")
      .get() as { n: number }
    assert.equal(failed.n, 0, 'match_status 不出现 failed')
    assert.throws(
      () => {
        h.db.prepare("UPDATE crawl_result SET match_status = 'failed' WHERE id = 'r-nohit'").run()
      },
      /CHECK|constraint/i,
      '抓取失败只写 crawl_job.state/error：match_status 值域外的 failed 被库拒',
    )
  } finally {
    await h.close()
  }
})

test('P5 TC-B2-03 confidence thresholds', async () => {
  const exact = scoreMatch({ title: '流浪地球', year: 2019 }, { id: 'x', title: '流浪地球', year: 2019 })
  assert.equal(exact, 0.867, '标题 + 年份全中 = 1.3 / 1.5')

  const offByOne = scoreMatch({ title: '流浪地球', year: 2020 }, { id: 'x', title: '流浪地球', year: 2019 })
  assert.equal(offByOne, 0.667, '标题一致年份差 1 → 0.667')
  assert.equal(judgeMatch({ title: '流浪地球', year: 2020 }, [{ id: 'x', title: '流浪地球', year: 2019 }]).status, 'pending')

  assert.equal(CONFIDENCE_THRESHOLD_PCT, 80)
  assert.equal(meetsThreshold(0.79), false, '0.79 记低置信')
  assert.equal(meetsThreshold(0.8), true, '0.80 记达标')
  assert.equal(meetsThreshold(null), false, 'null 不判达标也不崩')

  const nullConfidence = judgeMatch({ title: '没年份片' }, [{ id: 'y', title: '没年份片', year: null }])
  assert.equal(nullConfidence.status, 'pending')
  assert.equal(nullConfidence.confidence, 0.667, '只有标题命中 → 1.0 / 1.5')

  const h = await startHarness()
  try {
    seedIp(h.libraryDb, 'ip-off', '流浪地球', 2019)
    seedResult(h.db, 'r-off', { title: '流浪地球', year: 2020 })
    matchPending(h.db, listCandidates(h.libraryDb))
    const row = resultRow(h.db, 'r-off')
    assert.equal(row.match_status, 'pending', '0.667 < 0.8 不进 matched')
    assert.equal(row.confidence, 0.667)
    assert.ok((row.confidence as number) <= 1, '存库是 0–1 浮点，不出现 79 / 80 百分数')
  } finally {
    await h.close()
  }
})

test('TC-028 base title + year + season / episode match', async () => {
  const h = await startHarness()
  try {
    seedIp(h.libraryDb, 'ip-got-s7', '权力的游戏', 2017, 7, null)
    const candidates = listCandidates(h.libraryDb)
    assert.equal(candidates[0].season, 7, '候选取 season 新列')
    assert.equal(candidates[0].episode, null, '候选取 episode 新列')

    const matched = judgeMatch({ title: '权力的游戏', year: 2017, season: 7, episode: null }, candidates)
    assert.equal(matched.status, 'matched', '基础标题 + 年份 + 季号命中 → matched')
    assert.equal(matched.matchedIpId, 'ip-got-s7')
    assert.ok((matched.confidence ?? 0) >= 0.8, '门槛不放松')

    // 同标题多季候选 → 不随便挑，仍 pending
    seedIp(h.libraryDb, 'ip-got-s8', '权力的游戏', 2017, 8, null)
    const multi = judgeMatch(
      { title: '权力的游戏', year: 2017, season: 7, episode: null },
      listCandidates(h.libraryDb),
    )
    assert.equal(multi.status, 'pending', '同标题多候选 → pending')
    assert.equal(multi.matchedIpId, null)
  } finally {
    await h.close()
  }
})
