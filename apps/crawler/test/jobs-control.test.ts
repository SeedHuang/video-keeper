import test from 'node:test'
import assert from 'node:assert/strict'
import { client, countRows, jobById, startHarness, validRecipeYaml, waitFor } from './support.ts'
import { recoverRunning } from '../src/db/recover.ts'
import { decideOnQuit, shouldRestart, stateForQuit } from '../src/lifecycle.ts'

function seedJob(db: import('node:sqlite').DatabaseSync, id: string, state: string, doneItems = 0): void {
  db.prepare(
    `INSERT INTO crawl_job (id, source_id, source_version, state, entry_url, total_items, done_items, created_at)
     VALUES (?, 'probe-site', 1, ?, 'https://example.com/list?page=1', 10, ?, 1)`,
  ).run(id, state, doneItems)
}

test('P5 TC-B1-16 四个控制动作，retry 只放 failed/interrupted，cancel 保留结果（cancel keeps results）', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml({ max: 1 }) })
    seedJob(h.db, 'j-run', 'running', 2)

    const paused = await call('POST', '/jobs/j-run/pause')
    assert.equal(paused.body.state, 'paused')
    assert.equal(jobById(h.db, 'j-run')?.state, 'paused')

    const resumed = await call('POST', '/jobs/j-run/resume')
    assert.equal(resumed.body.state, 'running')

    seedJob(h.db, 'j-cancel', 'running', 1)
    h.db
      .prepare(
        "INSERT INTO crawl_result (id, job_id, source_url, payload_json, match_status, created_at) VALUES ('r1', 'j-cancel', 'u', '{}', 'pending', 1)",
      )
      .run()
    const resultsBefore = countRows(h.db, 'crawl_result')

    const canceled = await call('POST', '/jobs/j-cancel/cancel')
    assert.equal(canceled.body.state, 'canceled')
    assert.equal(countRows(h.db, 'crawl_result'), resultsBefore, 'cancel keeps results')

    seedJob(h.db, 'j-done', 'done')
    const retryDone = await call('POST', '/jobs/j-done/retry')
    assert.ok(retryDone.status >= 400 && retryDone.status < 500, '对 done 不能 retry')

    seedJob(h.db, 'j-failed', 'failed')
    const retryFailed = await call('POST', '/jobs/j-failed/retry')
    assert.equal(retryFailed.body.state, 'running')

    seedJob(h.db, 'j-int', 'interrupted')
    const retryInt = await call('POST', '/jobs/j-int/retry')
    assert.equal(retryInt.body.state, 'running')

    const missing = await call('POST', '/jobs/nope/pause')
    assert.equal(missing.status, 404)
    assert.equal(missing.body.error, 'E_JOB_NOT_FOUND')
    await waitFor(() => jobById(h.db, 'j-run')?.state !== 'running')
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-17 强杀后不出现假 done（no fake done）', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml({ max: 1 }) })
    seedJob(h.db, 'j-kill', 'running', 3)
    h.db
      .prepare(
        "INSERT INTO crawl_result (id, job_id, source_url, payload_json, match_status, created_at) VALUES ('k1', 'j-kill', 'u', '{}', 'pending', 1)",
      )
      .run()

    const recovered = recoverRunning(h.db)
    assert.equal(recovered.interrupted, 1)

    const running = await call('GET', '/jobs?state=running')
    assert.equal((running.body.items as unknown[]).length, 0, 'GET /jobs?state=running 为空')
    const job = jobById(h.db, 'j-kill')
    assert.equal(job?.state, 'interrupted', 'no fake done')
    assert.notEqual(job?.state, 'done')
    assert.equal(job?.finished_at, null, 'finished_at 不被伪造')
    assert.equal(job?.done_items, 3, 'done_items 保留中止前的值')
    assert.equal(countRows(h.db, 'crawl_result'), 1, '已产生的结果保留')
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-18 pause-all 与「暂停并退出」写 paused（pause all leaves zero running / pause-and-exit writes paused）', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml({ max: 1 }) })
    seedJob(h.db, 'r1', 'running')
    seedJob(h.db, 'r2', 'running')
    seedJob(h.db, 'r3', 'running')
    seedJob(h.db, 'q1', 'queued')
    seedJob(h.db, 'q2', 'queued')

    const paused = await call('POST', '/jobs/pause-all')
    assert.equal(paused.body.paused, 5)
    const after = await call('GET', '/jobs?state=running,queued')
    assert.equal((after.body.items as unknown[]).length, 0, 'pause all leaves zero running')
    assert.equal((after.body.counts as Record<string, number>).running, 0)
    assert.equal((after.body.counts as Record<string, number>).queued, 0)

    assert.equal(decideOnQuit({ running: 1, queued: 0 }, 'continue'), 'pause')
    assert.equal(decideOnQuit({ running: 0, queued: 0 }, 'continue'), 'continue')
    assert.equal(decideOnQuit({ running: 0, queued: 0 }, 'interrupt'), 'interrupt')
    assert.equal(stateForQuit('pause'), 'paused', 'pause-and-exit writes paused')
    assert.equal(stateForQuit('interrupt'), 'interrupted')
    assert.notEqual(stateForQuit('pause'), stateForQuit('interrupt'), '两者状态必须不同')

    assert.equal(shouldRestart(0), true)
    assert.equal(shouldRestart(2), true)
    assert.equal(shouldRestart(3), false, '第 4 次不再 spawn')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-11 delete job removes pending results only', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedJob(h.db, 'j-del', 'done', 1)
    const insert = h.db.prepare(
      "INSERT INTO crawl_result (id, job_id, source_url, payload_json, match_status, created_at) VALUES (?, 'j-del', 'u', '{}', ?, 1)",
    )
    insert.run('r-pending', 'pending')
    insert.run('r-confirmed', 'confirmed')
    insert.run('r-rejected', 'rejected')

    const res = await call('DELETE', '/jobs/j-del')
    assert.equal(res.status, 200)
    assert.equal(res.body.deleted, 1, 'delete job removes pending results only')
    assert.equal(res.body.results, 1, '只删未确认结果')
    assert.equal(jobById(h.db, 'j-del'), undefined, '任务行已删')
    const left = (h.db.prepare("SELECT id FROM crawl_result WHERE job_id = 'j-del' ORDER BY id").all() as { id: string }[]).map(
      (row) => row.id,
    )
    assert.deepEqual(left, ['r-confirmed', 'r-rejected'], '已确认/已忽略结果保留')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-11 running job cannot be deleted', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedJob(h.db, 'j-running', 'running')
    const res = await call('DELETE', '/jobs/j-running')
    assert.equal(res.status, 409, '运行中任务先取消再删')
    assert.equal(res.body.error, 'E_JOB_BUSY')
    assert.notEqual(jobById(h.db, 'j-running'), undefined, '运行中任务仍在')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-11 batch delete skips busy and missing', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedJob(h.db, 'j-a', 'done')
    seedJob(h.db, 'j-b', 'running')
    const res = await call('DELETE', '/jobs', { ids: ['j-a', 'j-b', 'nope'] })
    assert.equal(res.status, 200)
    assert.equal(res.body.deleted, 1, 'batch delete skips busy and missing')
    assert.deepEqual(
      (res.body.skipped as { id: string; reason: string }[]).map((item) => `${item.id}:${item.reason}`).sort(),
      ['j-b:busy', 'nope:not_found'],
    )
    assert.equal(jobById(h.db, 'j-a'), undefined)
    assert.notEqual(jobById(h.db, 'j-b'), undefined)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-11 jobs and subtitle lists paginate', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedJob(h.db, 'j-1', 'done')
    seedJob(h.db, 'j-2', 'done')
    seedJob(h.db, 'j-3', 'done')
    const page2 = await call('GET', '/jobs?page=2&pageSize=2')
    assert.equal((page2.body.items as unknown[]).length, 1, 'jobs paginate by page')
    assert.equal(page2.body.total, 3, 'jobs return total')

    const insert = h.db.prepare(
      "INSERT INTO subtitle_job (id, ip_id, provider, query, state, attempts, created_at) VALUES (?, ?, 'assrt', 'q', 'done', 0, ?)",
    )
    insert.run('s-1', 'ip-1', 1)
    insert.run('s-2', 'ip-2', 2)
    const subs = await call('GET', '/subtitle-jobs?page=1&pageSize=1')
    assert.equal((subs.body.items as unknown[]).length, 1, 'subtitle jobs paginate')
    assert.equal(subs.body.total, 2, 'subtitle jobs return total')
  } finally {
    await h.close()
  }
})
