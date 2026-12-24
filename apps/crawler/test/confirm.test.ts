import test from 'node:test'
import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { client, startHarness, type Reply } from './support.ts'

type Call = (method: string, path: string, body?: unknown) => Promise<Reply>

interface SeedOptions {
  status?: 'pending' | 'matched' | 'confirmed' | 'rejected'
  confidence?: number | null
  matchedIpId?: string | null
}

function seedResult(db: DatabaseSync, id: string, title: string, year: number | null, opts: SeedOptions = {}): void {
  db.prepare(
    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, matched_ip_id, created_at)
     VALUES (?, 'job-seed', 'https://example.com/list?page=1', ?, ?, ?, ?, 1)`,
  ).run(
    id,
    JSON.stringify({ title, year }),
    opts.confidence ?? null,
    opts.status ?? 'pending',
    opts.matchedIpId ?? null,
  )
}

function seedIp(libraryDb: DatabaseSync, id: string, title: string, year: number | null): void {
  libraryDb
    .prepare('INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?)')
    .run(id, 'movie', title, year, '', 1000)
}

function resultRow(db: DatabaseSync, id: string): Record<string, unknown> {
  return db.prepare('SELECT * FROM crawl_result WHERE id = ?').get(id) as Record<string, unknown>
}

function dumpTable(db: DatabaseSync, table: string): unknown[] {
  return db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as unknown[]
}

test('P5 TC-B2-04 single confirm sets confirmed', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedIp(h.libraryDb, 'ip-1', '流浪地球', 2019)
    seedResult(h.db, 'r-1', '流浪地球', 2019, { status: 'matched', confidence: 0.867, matchedIpId: 'ip-1' })
    seedResult(h.db, 'r-2', '没匹配片', 1999)

    const confirmed = await call('POST', '/results/r-1/confirm')
    assert.equal(confirmed.status, 200)
    assert.equal(confirmed.body.matchStatus, 'confirmed')
    const row = resultRow(h.db, 'r-1')
    assert.equal(row.match_status, 'confirmed', 'single confirm sets confirmed')
    assert.equal(row.matched_ip_id, 'ip-1', '确认写 matched_ip_id')

    const listAfterConfirm = await call('GET', '/results')
    const ids = (listAfterConfirm.body.items as { id: string }[]).map((item) => item.id)
    assert.deepEqual(ids, ['r-2'], '确认后默认列表少一行')

    const rejected = await call('POST', '/results/r-2/reject')
    assert.equal(rejected.status, 200)
    assert.equal(rejected.body.matchStatus, 'rejected')
    assert.equal(resultRow(h.db, 'r-2').matched_ip_id, null, '忽略清空 matched_ip_id')

    const again = await call('POST', '/results/r-1/confirm')
    assert.equal(again.status, 200, '重复确认幂等')
    assert.equal(again.body.matchStatus, 'confirmed')
    const total = h.db.prepare("SELECT count(*) AS n FROM crawl_result WHERE match_status = 'confirmed'").get() as { n: number }
    assert.equal(total.n, 1, '幂等确认不产生第二条')

    const empty = await call('GET', '/results')
    assert.equal((empty.body.items as unknown[]).length, 0, '两行都已离开待确认清单')
  } finally {
    await h.close()
  }
})

test('P5 TC-B2-05 batch rejects low confidence', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedIp(h.libraryDb, 'ip-1', '流浪地球', 2019)
    h.libraryDb.prepare("INSERT OR REPLACE INTO library_meta (key, value) VALUES ('dataVersion:library', '3')").run()
    seedResult(h.db, 'r-hi-1', '流浪地球', 2019, { status: 'matched', confidence: 0.9, matchedIpId: 'ip-1' })
    seedResult(h.db, 'r-hi-2', '流浪地球', 2019, { status: 'matched', confidence: 0.9, matchedIpId: 'ip-1' })
    seedResult(h.db, 'r-low', '流浪地球', 2020, { status: 'matched', confidence: 0.79, matchedIpId: 'ip-1' })

    const ipBefore = dumpTable(h.libraryDb, 'library_ip')
    const metaBefore = dumpTable(h.libraryDb, 'library_meta')
    const fileBefore = dumpTable(h.libraryDb, 'library_file')

    const res = await call('POST', '/results/confirm', { ids: ['r-hi-1', 'r-hi-2', 'r-low'] })
    assert.equal(res.status, 422, 'batch rejects low confidence')
    assert.equal(res.body.reason, 'low_confidence')
    assert.deepEqual(res.body.ids, ['r-low'], '只点名不达标那条')

    for (const id of ['r-hi-1', 'r-hi-2', 'r-low']) {
      assert.equal(resultRow(h.db, id).match_status, 'matched', `${id} 整批零写入`)
    }
    assert.deepEqual(dumpTable(h.libraryDb, 'library_ip'), ipBefore, '422 不碰 library_ip')
    assert.deepEqual(dumpTable(h.libraryDb, 'library_meta'), metaBefore, '422 不推 dataVersion')
    assert.deepEqual(dumpTable(h.libraryDb, 'library_file'), fileBefore)

    seedResult(h.db, 'r-pending', '流浪地球', 2019, { status: 'pending' })
    const withPending = await call('POST', '/results/confirm', { ids: ['r-hi-1', 'r-pending'] })
    assert.equal(withPending.status, 422, '批次里含无置信度的 pending → 整批拒')
    assert.deepEqual(withPending.body.ids, ['r-pending'])
    assert.equal(resultRow(h.db, 'r-hi-1').match_status, 'matched')
  } finally {
    await h.close()
  }
})

test('P5 TC-B2-06 confirm does not touch library_ip', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedIp(h.libraryDb, 'ip-1', '流浪地球', 2019)
    h.libraryDb.prepare("INSERT OR REPLACE INTO library_meta (key, value) VALUES ('dataVersion:library', '7')").run()
    seedResult(h.db, 'r-1', '流浪地球', 2019, { status: 'matched', confidence: 0.867, matchedIpId: 'ip-1' })
    seedResult(h.db, 'r-orphan', '已删片', 2001, { status: 'matched', confidence: 0.867, matchedIpId: 'ip-deleted' })

    const ipBefore = dumpTable(h.libraryDb, 'library_ip')
    const metaBefore = dumpTable(h.libraryDb, 'library_meta')
    const detailBefore = JSON.stringify(resultRow(h.db, 'r-1'))

    const res = await call('POST', '/results/r-1/confirm')
    assert.equal(res.status, 200)
    assert.deepEqual(dumpTable(h.libraryDb, 'library_ip'), ipBefore, 'confirm does not touch library_ip')
    assert.deepEqual(dumpTable(h.libraryDb, 'library_meta'), metaBefore, '确认不推 dataVersion:library')
    assert.notEqual(JSON.stringify(resultRow(h.db, 'r-1')), detailBefore, '变的是 crawl_result 行')

    const orphan = await call('POST', '/results/r-orphan/confirm')
    assert.equal(orphan.status, 200, '目标 IP 已删除，确认仍可成功')
    const orphanRow = resultRow(h.db, 'r-orphan')
    assert.equal(orphanRow.match_status, 'confirmed')
    assert.notEqual(orphanRow.match_status, 'merged', '确认不写成「已合并」')

    const merged = await call('GET', '/results?status=confirmed')
    assert.equal((merged.body.items as unknown[]).length, 2)
  } finally {
    await h.close()
  }
})

test('P5 TC-B2-07 batch all above threshold', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedIp(h.libraryDb, 'ip-1', '流浪地球', 2019)
    seedResult(h.db, 'r-a', '流浪地球', 2019, { status: 'matched', confidence: 0.8, matchedIpId: 'ip-1' })
    seedResult(h.db, 'r-b', '流浪地球', 2019, { status: 'matched', confidence: 0.8, matchedIpId: 'ip-1' })
    seedResult(h.db, 'r-c', '流浪地球', 2019, { status: 'matched', confidence: 0.801, matchedIpId: 'ip-1' })

    const res = await call('POST', '/results/confirm', { ids: ['r-a', 'r-b', 'r-c'] })
    assert.equal(res.status, 200, 'batch all above threshold')
    assert.equal(res.body.confirmed, 3)
    for (const id of ['r-a', 'r-b', 'r-c']) assert.equal(resultRow(h.db, id).match_status, 'confirmed')

    const defaultList = await call('GET', '/results')
    assert.equal(defaultList.body.total, 0, '默认筛选只返 pending + matched')
    assert.equal((defaultList.body.items as unknown[]).length, 0)

    seedResult(h.db, 'r-extra', '流浪地球', 2019, { status: 'matched', confidence: 0.8, matchedIpId: 'ip-1' })
    const withExtra = await call('GET', '/results')
    const items = withExtra.body.items as Record<string, unknown>[]
    assert.equal(items.length, 1)
    assert.deepEqual(items[0].willOverwrite, ['title', 'year'], '将覆盖字段只列 title / year')
    assert.ok(!JSON.stringify(withExtra.body).includes('简介'), '详情不出现「简介」')
    assert.ok(!JSON.stringify(withExtra.body).includes('summary'), '详情不出现简介类字段')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B3-10 delete pending result, confirmed is kept', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    seedResult(h.db, 'r-del', '待删结果', 2001)
    seedResult(h.db, 'r-keep', '已确认结果', 2002, { status: 'confirmed', confidence: 0.9 })
    const one = await call('DELETE', '/results/r-del')
    assert.equal(one.status, 200, 'delete pending result')
    assert.equal(one.body.deleted, 1)
    const gone = await call('GET', '/results?status=rejected')
    assert.equal(JSON.stringify(gone.body).includes('r-del'), false, '行已物理删除')

    const keep = await call('DELETE', '/results/r-keep')
    assert.equal(keep.status, 409, 'confirmed 不可删')
    assert.equal(keep.body.error, 'E_RESULT_CONFIRMED')

    seedResult(h.db, 'r-batch-1', '批量一', 2003)
    seedResult(h.db, 'r-batch-2', '批量二', 2004)
    const batch = await call('DELETE', '/results', { ids: ['r-batch-1', 'r-batch-2', 'r-keep', 'nope'] })
    assert.equal(batch.status, 200)
    assert.equal(batch.body.deleted, 2, '批量删掉两条未确认')
    assert.deepEqual(
      (batch.body.skipped as { id: string; reason: string }[]).map((item) => `${item.id}:${item.reason}`).sort(),
      ['nope:not_found', 'r-keep:confirmed'],
    )
  } finally {
    await h.close()
  }
})