import test from 'node:test'
import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { judgeMatch, listCandidates, matchPending } from '../src/match/match.ts'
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
const MISSING_REASON = '缺少可核对的年份或季集'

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
    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, match_status, created_at)
     VALUES (?, 'job-seed', ?, ?, 'pending', 1)`,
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

test('TC-MATCH-01 unique title hit + equal year becomes matched', async () => {
  const hit = judgeMatch({ title: '流浪地球', year: 2019 }, [{ id: 'ip-wandering', title: '流浪地球', year: 2019 }])
  assert.deepEqual(hit, { status: 'matched', matchedIpId: 'ip-wandering', reason: '唯一命中' })
  assert.equal('confidence' in hit, false, 'MatchVerdict 无 confidence 字段')

  const normalized = judgeMatch({ title: ' 流浪 地球 ', year: 2019 }, [{ id: 'ip-wandering', title: '流浪地球', year: 2019 }])
  assert.equal(normalized.status, 'matched', 'NFKC / 空格归一后同样命中')
  assert.equal(normalized.reason, '唯一命中')

  const h = await startHarness({ handler: async () => ok(pageHtml([{ title: '流浪地球', year: 2019 }])) })
  const call = client(h)
  try {
    seedIp(h.libraryDb, 'ip-wandering', '流浪地球', 2019)
    assert.deepEqual(listCandidates(h.libraryDb), [
      { id: 'ip-wandering', title: '流浪地球', year: 2019, season: null, episode: null },
    ])

    const jobId = await runOneJob(call, h.db)
    const rows = h.db.prepare('SELECT * FROM crawl_result WHERE job_id = ?').all(jobId) as Record<string, unknown>[]
    assert.equal(rows.length, 1, 'TC-SCHED-01 任务 done 时落 1 条结果行不报错')

    const row = rows[0]
    assert.equal(row.match_status, 'matched', 'unique hit becomes matched')
    assert.equal(row.matched_ip_id, 'ip-wandering', 'matched_ip_id 指向预置 IP')
    assert.equal(countRows(h.db, 'crawl_result'), 1, '同一条结果不重复插入')
  } finally {
    await h.close()
  }
})

test('TC-MATCH-04 no match or multi hit stays pending with reason', async () => {
  const noHitVerdict = judgeMatch({ title: '外星片', year: 1999 }, [{ id: 'ip-a', title: '已有影片', year: 2010 }])
  assert.deepEqual(noHitVerdict, { status: 'pending', matchedIpId: null, reason: '没有标题命中' })

  const multiVerdict = judgeMatch({ title: '双黄蛋', year: 2020 }, [
    { id: 'ip-b1', title: '双黄蛋', year: 2020 },
    { id: 'ip-b2', title: '双黄蛋', year: 2020 },
  ])
  assert.deepEqual(multiVerdict, { status: 'pending', matchedIpId: null, reason: '标题命中 2 个' })

  const h = await startHarness()
  try {
    seedIp(h.libraryDb, 'ip-a', '已有影片', 2010)
    seedResult(h.db, 'r-nohit', { title: '外星片', year: 1999 })
    assert.equal(matchPending(h.db, listCandidates(h.libraryDb)), 0)
    const noHit = resultRow(h.db, 'r-nohit')
    assert.equal(noHit.match_status, 'pending', 'no match stays pending')
    assert.equal(noHit.matched_ip_id, null, '无命中不写 matched_ip_id')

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

test('TC-MATCH-02 unique title hit + equal season / episode becomes matched', async () => {
  const seasonEpisode = judgeMatch({ title: '九门', year: null, season: 1, episode: 1 }, [
    { id: 'ip-ep', title: '九门', year: null, season: 1, episode: 1 },
  ])
  assert.deepEqual(seasonEpisode, { status: 'matched', matchedIpId: 'ip-ep', reason: '唯一命中' }, '季集相等 + 年份缺失 → matched')

  const yearDiff = judgeMatch({ title: '九门', year: 2024, season: 1, episode: 1 }, [
    { id: 'ip-ep', title: '九门', year: 2025, season: 1, episode: 1 },
  ])
  assert.equal(yearDiff.status, 'matched', '年份不等但季集各自相等 → 仍 matched（或关系）')

  const episodeDiff = judgeMatch({ title: '九门', year: null, season: 1, episode: 1 }, [
    { id: 'ip-ep', title: '九门', year: null, season: 1, episode: 2 },
  ])
  assert.equal(episodeDiff.status, 'pending', '季同集不同 → pending')
  assert.equal(episodeDiff.reason, MISSING_REASON)

  const h = await startHarness()
  try {
    seedIp(h.libraryDb, 'ip-got-s7', '权力的游戏', 2017, 7, null)
    const candidates = listCandidates(h.libraryDb)
    assert.equal(candidates[0].season, 7, '候选取 season 新列')
    assert.equal(candidates[0].episode, null, '候选取 episode 新列')

    const matched = judgeMatch({ title: '权力的游戏', year: 2017, season: 7, episode: null }, candidates)
    assert.equal(matched.status, 'matched', '基础标题 + 年份命中 → matched')
    assert.equal(matched.matchedIpId, 'ip-got-s7')
    assert.equal(matched.reason, '唯一命中')

    // 同标题多季候选 → 不随便挑，仍 pending
    seedIp(h.libraryDb, 'ip-got-s8', '权力的游戏', 2017, 8, null)
    const multi = judgeMatch(
      { title: '权力的游戏', year: 2017, season: 7, episode: null },
      listCandidates(h.libraryDb),
    )
    assert.equal(multi.status, 'pending', '同标题多候选 → pending')
    assert.equal(multi.matchedIpId, null)
    assert.equal(multi.reason, '标题命中 2 个')
  } finally {
    await h.close()
  }
})

test('TC-MATCH-03 title-only hit without verifiable year or season/episode stays pending', async () => {
  const noYear = judgeMatch({ title: '没年份片' }, [{ id: 'y', title: '没年份片', year: null }])
  assert.deepEqual(noYear, { status: 'pending', matchedIpId: null, reason: MISSING_REASON })
  assert.equal(MISSING_REASON, '缺少可核对的年份或季集')

  const yearDiff = judgeMatch({ title: '流浪地球', year: 2020 }, [{ id: 'x', title: '流浪地球', year: 2019 }])
  assert.equal(yearDiff.status, 'pending')
  assert.equal(yearDiff.matchedIpId, null)
  assert.equal(yearDiff.reason, MISSING_REASON, '年份不等且无季集 → pending')

  const candidateYearMissing = judgeMatch({ title: '流浪地球', year: 2019 }, [{ id: 'x', title: '流浪地球', year: null }])
  assert.equal(candidateYearMissing.status, 'pending')
  assert.equal(candidateYearMissing.reason, MISSING_REASON, '候选 year 为 null → pending')

  const itemYearMissing = judgeMatch({ title: '流浪地球', year: null }, [{ id: 'x', title: '流浪地球', year: 2019 }])
  assert.equal(itemYearMissing.status, 'pending')
  assert.equal(itemYearMissing.reason, MISSING_REASON, 'item year 为 null → pending')

  const h = await startHarness()
  try {
    seedIp(h.libraryDb, 'ip-off', '流浪地球', 2019)
    seedResult(h.db, 'r-off', { title: '流浪地球', year: 2020 })
    matchPending(h.db, listCandidates(h.libraryDb))
    const row = resultRow(h.db, 'r-off')
    assert.equal(row.match_status, 'pending', '仅标题命中（年份不等）不进 matched')
    assert.equal(row.matched_ip_id, null)
  } finally {
    await h.close()
  }
})

test('TC-MATCH-05 year / season / episode boundary cases', () => {
  const yearEqualSeasonDiff = judgeMatch({ title: '边界片', year: 2020, season: 1, episode: 2 }, [
    { id: 'ip-b', title: '边界片', year: 2020, season: 1, episode: 3 },
  ])
  assert.equal(yearEqualSeasonDiff.status, 'matched', '年份相等 + 季集不同 → matched（年份这一支成立）')

  const episodeOneSideNull = judgeMatch({ title: '边界片', year: null, season: 1, episode: null }, [
    { id: 'ip-b', title: '边界片', year: null, season: 1, episode: 1 },
  ])
  assert.equal(episodeOneSideNull.status, 'pending', '年份 null + 季等但集一侧为 null → pending')
  assert.equal(episodeOneSideNull.reason, MISSING_REASON)

  const bothNull = judgeMatch({ title: '边界片', year: null, season: 1 }, [
    { id: 'ip-b', title: '边界片', year: null, season: 1, episode: null },
  ])
  assert.equal(bothNull.status, 'pending', '集双方都为 null 不算相等')

  const seasonEpisodeEqual = judgeMatch({ title: '边界片', year: null, season: 1, episode: 1 }, [
    { id: 'ip-b', title: '边界片', year: null, season: 1, episode: 1 },
  ])
  assert.equal(seasonEpisodeEqual.status, 'matched', '年份 null + 季集各自相等 → matched')

  const yearZeroEqual = judgeMatch({ title: '边界片', year: 0 }, [{ id: 'ip-b', title: '边界片', year: 0 }])
  assert.equal(yearZeroEqual.status, 'matched', 'year: 0 非空数，0 与 0 相等 → matched')

  const yearZeroDiff = judgeMatch({ title: '边界片', year: 0 }, [{ id: 'ip-b', title: '边界片', year: 2019 }])
  assert.equal(yearZeroDiff.status, 'pending', 'year: 0 与 2019 不等且无季集 → 走季集支 pending')
  assert.equal(yearZeroDiff.reason, MISSING_REASON)
})

test('TC-SCHED-02 matchPending tolerates payload without verifiable fields and bad json', async () => {
  const h = await startHarness()
  try {
    seedIp(h.libraryDb, 'ip-ok', '坏数据片', 2019)
    h.db
      .prepare(
        "INSERT INTO crawl_result (id, job_id, source_url, payload_json, match_status, created_at) VALUES ('r-bad', 'job-seed', ?, 'bad json', 'pending', 1)",
      )
      .run(ENTRY)
    seedResult(h.db, 'r-empty', {})
    seedResult(h.db, 'r-old-field', { title: '坏数据片', year: 2019, confidence: 0.5 })

    assert.equal(matchPending(h.db, listCandidates(h.libraryDb)), 1)
    assert.equal(resultRow(h.db, 'r-bad').match_status, 'pending', '坏 JSON 回退空标题 → 0 命中 pending')
    assert.equal(resultRow(h.db, 'r-empty').match_status, 'pending')
    const matched = resultRow(h.db, 'r-old-field')
    assert.equal(matched.match_status, 'matched', '旧字段被忽略，按 title + year 判定')
    assert.equal(matched.matched_ip_id, 'ip-ok')
  } finally {
    await h.close()
  }
})
