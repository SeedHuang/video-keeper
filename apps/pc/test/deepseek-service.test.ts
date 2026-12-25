import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { DeepSeekConfig } from '../src/main/config/deepseek.ts'
import { DeepSeekSyncService } from '../src/main/library/deepseek-sync/service.ts'
import { MIN_INTERVAL_MS } from '../src/main/library/deepseek-sync/client.ts'
import { buildPlan } from '../src/main/library/deepseek-sync/planner.ts'
import { syncEpisodeKey, syncRootKey } from '../src/main/library/deepseek-sync/normalize.ts'

interface Reply {
  status?: number
  content: string
  finish?: string
}
interface ParsedReq {
  system: string
  user: Record<string, unknown>
  maxTokens: number
}

function extractRequest(init?: RequestInit): ParsedReq {
  const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }>; max_tokens: number }
  return {
    system: body.messages[0].content,
    user: JSON.parse(body.messages[1].content) as Record<string, unknown>,
    maxTokens: body.max_tokens,
  }
}

function makeEnv(
  files: string[],
  handler: (req: ParsedReq, signal?: AbortSignal) => Reply | Promise<Reply>,
  opts: {
    shardWrite?: (path: string, value: unknown) => void
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'keeper-dssvc-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  for (const f of files) writeFileSync(join(root, ...f.split('/')), Buffer.alloc(128))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)
  let calls = 0
  let classifyCalls = 0
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    calls += 1
    const req = extractRequest(init)
    if (req.system.includes('分类器')) classifyCalls += 1
    const reply = await handler(req, init?.signal ?? undefined)
    const status = reply.status ?? 200
    if (status !== 200) return new Response('', { status })
    return new Response(JSON.stringify({ choices: [{ message: { content: reply.content }, finish_reason: reply.finish ?? 'stop' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch
  const config = new DeepSeekConfig({ dir: join(root, 'cfg'), cipher: null, fetchImpl })
  config.update({ apiKey: 'sk-svc-001' })
  const service = new DeepSeekSyncService({
    db,
    deepseek: config,
    getResourceRoot: () => root,
    now: () => 1_000,
    sleep: opts.sleep ?? (async () => {}),
    shardWrite: opts.shardWrite,
  })
  return { root, db, config, service, calls: () => calls, classifyCalls: () => classifyCalls }
}

test('TC-DS-SV1 全流程：分类→详情→写库→分片；增量零请求；全量复用分类缓存', async () => {
  const env = makeEnv(['media/video/九门.S01E01.mkv'], (req) => {
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'tvseries' })) }) }
    }
    if (req.user.kind === 'tvseries') {
      return {
        content: JSON.stringify({
          items: items.map((i) => ({
            key: i.key,
            status: 'ok',
            data: { zhName: '九门', overview: '剧集简介', tags: ['悬疑'], originWork: { zhName: '九门原著', author: [{ name: '作者甲' }] } },
            candidates: [],
            error: null,
          })),
        }),
      }
    }
    return {
      content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '第一集', directors: ['单集导演'] }, candidates: [], error: null })) }),
    }
  })

  const preview = env.service.preview('incremental')
  assert.equal(preview.objects, 2)
  assert.equal(preview.roots, 1)
  assert.equal(preview.episodes, 1)
  assert.deepEqual(preview.estimatedBatches, { classify: 1, detail: 2 })

  const started = env.service.start('incremental')
  assert.equal(started.ok, true)
  await env.service.waitForIdle()
  const state = env.service.state()
  assert.equal(state.latest?.status, 'succeeded')
  assert.equal(state.latest?.succeeded, 2)
  assert.equal(state.latest?.total, 2)

  const series = env.db.prepare("SELECT title, content_type FROM library_ip WHERE kind = 'tvseries'").get() as { title: string; content_type: string | null }
  assert.equal(series.title, '九门')
  assert.equal(series.content_type, null)
  const ep = env.db.prepare("SELECT title FROM library_ip WHERE kind = 'episode'").get() as { title: string }
  assert.equal(ep.title, '第一集')
  assert.equal((env.db.prepare("SELECT COUNT(*) AS c FROM library_edge WHERE relation = 'ip_origin'").get() as { c: number }).c, 1)
  assert.ok(existsSync(join(env.root, 'ipinfo', 'data', 'meta.json')), '结束后重建分片')
  const syncRows = env.db.prepare('SELECT status, kind FROM library_deepseek_sync ORDER BY key').all() as { status: string; kind: string }[]
  assert.equal(syncRows.length, 2)
  assert.ok(syncRows.every((r) => r.status === 'success' && r.kind === 'tvseries'))

  const callsAfterFirst = env.calls()
  const classifyAfterFirst = env.classifyCalls()
  env.service.start('incremental')
  await env.service.waitForIdle()
  assert.equal(env.service.state().latest?.total, 0, '增量全部跳过')
  assert.equal(env.calls(), callsAfterFirst, '第二次增量不发请求')

  env.service.start('full')
  await env.service.waitForIdle()
  assert.equal(env.service.state().latest?.succeeded, 2)
  assert.equal(env.classifyCalls(), classifyAfterFirst, '全量复用分类缓存')
  assert.ok(env.calls() > callsAfterFirst)
  env.db.close()
})

test('TC-DS-SV2 多候选：待选列表、choose 校验、并发 409、选择后二次查询成功', async () => {
  const candidates = [
    { title: '多候选A', foreignName: null, year: 2024, type: 'movie', overview: 'A' },
    { title: '多候选B', foreignName: null, year: 2024, type: 'movie', overview: 'B' },
  ]
  const env = makeEnv(['media/video/多候选.2024.mp4'], (req) => {
    const items = req.user.items as Array<{ key: string; chosen?: unknown }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    if (items[0].chosen) {
      return {
        content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '选中的多候选', overview: '选中简介' }, candidates: [], error: null })) }),
      }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ambiguous', data: null, candidates, error: null })) }) }
  })
  const key = syncRootKey('多候选', 2024)
  env.service.start('incremental')
  await env.service.waitForIdle()
  const s1 = env.service.state()
  assert.equal(s1.latest?.ambiguous, 1)
  assert.equal(s1.pendingChoices.length, 1)
  assert.equal(s1.pendingChoices[0].key, key)
  assert.equal(s1.pendingChoices[0].candidates.length, 2)
  assert.equal(s1.pendingChoices[0].localTitle, '多候选')

  assert.deepEqual(env.service.choose('root|不存在|0000', candidates[0]), { ok: false, code: 'E_AMBIGUOUS_NOT_FOUND', status: 404 })
  assert.deepEqual(env.service.choose(key, { ...candidates[0], title: '伪造' }), { ok: false, code: 'E_CANDIDATE_INVALID', status: 422 })
  assert.deepEqual(env.service.choose(key, candidates[1]), { ok: true, status: 'choosing' })
  assert.deepEqual(env.service.choose(key, candidates[1]), { ok: false, code: 'E_CHOOSE_IN_PROGRESS', status: 409 })
  await env.service.waitForIdle()
  assert.equal(env.service.state().pendingChoices.length, 0)
  const row = env.db.prepare('SELECT status, ip_id FROM library_deepseek_sync WHERE key = ?').get(key) as { status: string; ip_id: string }
  assert.equal(row.status, 'success')
  const ip = env.db.prepare('SELECT title, overview FROM library_ip WHERE id = ?').get(row.ip_id) as { title: string; overview: string }
  assert.equal(ip.title, '选中的多候选')
  assert.equal(ip.overview, '选中简介')
  env.db.close()
})

test('TC-DS-SV3 二次仍 ambiguous 记 failed/E_STILL_AMBIGUOUS', async () => {
  const amb = [{ title: '反复', foreignName: null, year: 2024, type: 'movie', overview: null }]
  const env = makeEnv(['media/video/反复.2024.mp4'], (req) => {
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ambiguous', data: null, candidates: amb, error: null })) }) }
  })
  const key = syncRootKey('反复', 2024)
  env.service.start('incremental')
  await env.service.waitForIdle()
  env.service.choose(key, amb[0])
  await env.service.waitForIdle()
  const row = env.db.prepare('SELECT status, error, fail_count, candidates_json FROM library_deepseek_sync WHERE key = ?').get(key) as {
    status: string
    error: string
    fail_count: number
    candidates_json: string | null
  }
  assert.equal(row.status, 'failed')
  assert.equal(row.error, 'E_STILL_AMBIGUOUS')
  assert.equal(row.fail_count, 1)
  assert.ok(row.candidates_json !== null && row.candidates_json.includes('反复'), '二次失败保留上次 candidates_json 供 retry')
  assert.equal(env.service.state().pendingChoices.length, 0)
  env.db.close()
})

test('TC-DS-SV4 失败→retry 成功且重置 fail_count；未知 run 报 404', async () => {
  let mode: 'fail' | 'ok' = 'fail'
  const env = makeEnv(['media/video/坏片.2024.mp4'], (req) => {
    if (mode === 'fail') return { status: 500, content: '' }
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '坏片', overview: '好了' }, candidates: [], error: null })) }) }
  })
  env.service.start('incremental')
  await env.service.waitForIdle()
  const failedState = env.service.state()
  assert.equal(failedState.latest?.status, 'succeeded')
  assert.equal(failedState.latest?.failed, 1)
  const failedRow = env.db.prepare('SELECT status, error, fail_count FROM library_deepseek_sync').get() as { status: string; error: string; fail_count: number }
  assert.equal(failedRow.status, 'failed')
  assert.equal(failedRow.error, 'E_BATCH_FAILED')
  assert.equal(failedRow.fail_count, 1)

  mode = 'ok'
  const retried = env.service.retry(failedState.latest?.id as string)
  assert.equal(retried.ok, true)
  if (retried.ok) {
    assert.equal(retried.count, 1)
    await env.service.waitForIdle()
    assert.equal(env.service.state().latest?.succeeded, 1)
  }
  const okRow = env.db.prepare('SELECT status, fail_count FROM library_deepseek_sync WHERE key = ?').get(syncRootKey('坏片', 2024)) as { status: string; fail_count: number }
  assert.equal(okRow.status, 'success')
  assert.equal(okRow.fail_count, 0)
  assert.deepEqual(env.service.cancel('run_missing'), { error: 'E_RUN_NOT_FOUND', status: 404 })
  assert.deepEqual(env.service.retry('run_missing'), { error: 'E_RUN_NOT_FOUND', status: 404 })
  env.db.close()
})

test('TC-DS-SV5 取消/竞态 409/limit/401/未配置/崩溃恢复', async () => {
  const slow = makeEnv(['media/video/慢片.2024.mp4'], (_req, signal) =>
    new Promise<Reply>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
    }),
  )
  const r = slow.service.start('incremental')
  assert.equal(r.ok, true)
  assert.ok(slow.service.state().active !== null)
  assert.deepEqual(slow.service.start('incremental'), { ok: false, error: 'E_SYNC_RUNNING', status: 409 })
  assert.deepEqual(slow.service.cancel(r.ok ? r.runId : ''), { ok: true })
  await slow.service.waitForIdle()
  assert.equal(slow.service.state().latest?.status, 'cancelled')
  assert.ok((slow.service.state().latest?.cancelled ?? 0) >= 1)
  assert.deepEqual(slow.service.cancel(r.ok ? r.runId : ''), { error: 'E_RUN_NOT_RUNNING', status: 409 })

  const lim = makeEnv(['media/video/甲.2024.mp4', 'media/video/乙.2024.mp4'], (req) => {
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '片' }, candidates: [], error: null })) }) }
  })
  lim.service.start('incremental', { maxRequests: 1 })
  await lim.service.waitForIdle()
  assert.equal(lim.service.state().latest?.status, 'cancelled')
  assert.equal(lim.service.state().latest?.error, 'E_REQUEST_LIMIT')
  assert.equal(lim.calls(), 1)

  const un = makeEnv(['media/video/鉴权.2024.mp4'], () => ({ status: 401, content: '' }))
  un.service.start('incremental')
  await un.service.waitForIdle()
  assert.equal(un.service.state().latest?.status, 'failed')
  assert.equal(un.service.state().latest?.error, 'E_DEEPSEEK_UNAUTHORIZED')
  const unRow = un.db.prepare('SELECT error FROM library_deepseek_sync').get() as { error: string }
  assert.equal(unRow.error, 'E_DEEPSEEK_UNAUTHORIZED')

  const bare = new DeepSeekSyncService({
    db: un.db,
    deepseek: new DeepSeekConfig({ dir: join(un.root, 'bare'), cipher: null }),
    getResourceRoot: () => un.root,
    now: () => 1,
    sleep: async () => {},
  })
  assert.deepEqual(bare.start('incremental'), { ok: false, error: 'not_configured', status: 400 })
  assert.deepEqual(bare.start('wrong' as 'full'), { ok: false, error: 'E_INVALID_MODE', status: 400 })

  un.db.prepare("INSERT INTO library_sync_run (id, mode, status, total, started_at) VALUES ('run_crash', 'full', 'running', 1, 1)").run()
  un.db
    .prepare("INSERT INTO library_sync_item (run_id, key, label, stage, status, attempts, updated_at) VALUES ('run_crash', 'root|九门|0000', '九门', 'detail', 'choosing', 0, 1)")
    .run()
  const revived = new DeepSeekSyncService({ db: un.db, deepseek: un.config, getResourceRoot: () => un.root, now: () => 5, sleep: async () => {} })
  const crashedRun = revived.state().runs.find((x) => x.id === 'run_crash')
  assert.equal(crashedRun?.status, 'interrupted')
  assert.equal(crashedRun?.error, 'E_INTERRUPTED')
  const crashedItem = un.db.prepare("SELECT status FROM library_sync_item WHERE run_id = 'run_crash'").get() as { status: string }
  assert.equal(crashedItem.status, 'ambiguous')
  un.db.close()
})

test('TC-DS-SV6 根分类失败：集对象记 failed 非 skipped/unknown，下次增量仍纳入计划', async () => {
  let mode: 'fail' | 'ok' = 'fail'
  const env = makeEnv(['media/video/九门.S01E01.mkv'], (req) => {
    if (mode === 'fail') return { status: 500, content: '' }
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'tvseries' })) }) }
    }
    if (req.user.kind === 'tvseries') {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '九门' }, candidates: [], error: null })) }) }
    }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '第一集' }, candidates: [], error: null })) }) }
  })
  const rootKey = syncRootKey('九门', null)
  const epKey = syncEpisodeKey(rootKey, 1, 1)
  env.service.start('incremental')
  await env.service.waitForIdle()
  assert.equal(env.calls(), 3, '根分类批次重试耗尽后失败')
  const st = env.service.state()
  assert.equal(st.latest?.status, 'succeeded')
  assert.equal(st.latest?.failed, 2)
  assert.equal(st.latest?.skipped, 0)
  const itemRows = env.db.prepare('SELECT key, status, error FROM library_sync_item ORDER BY key').all() as { key: string; status: string; error: string | null }[]
  assert.equal(itemRows.length, 2)
  assert.ok(itemRows.every((r) => r.status === 'failed' && r.error === 'E_BATCH_FAILED'))
  const epSync = env.db.prepare('SELECT status, kind, error FROM library_deepseek_sync WHERE key = ?').get(epKey) as { status: string; kind: string; error: string }
  assert.equal(epSync.status, 'failed')
  assert.equal(epSync.kind, 'tvseries')
  assert.equal(epSync.error, 'E_BATCH_FAILED')
  const plan = buildPlan(env.db, 'incremental')
  assert.equal(plan.counts.objects, 2, '失败项下次增量仍纳入计划')
  assert.ok(plan.items.some((i) => i.key === epKey && i.action === 'sync'))
  assert.equal(env.service.preview('incremental').objects, 2)

  mode = 'ok'
  env.service.start('incremental')
  await env.service.waitForIdle()
  assert.equal(env.service.state().latest?.succeeded, 2)
  const epDone = env.db.prepare('SELECT status, kind FROM library_deepseek_sync WHERE key = ?').get(epKey) as { status: string; kind: string }
  assert.equal(epDone.status, 'success')
  assert.equal(epDone.kind, 'tvseries')
  env.db.close()
})

test('TC-DS-SV7 run/choose 共享单客户端串行：在途 ≤1 且相邻请求间隔 ≥1200ms', async () => {
  const candFor = (key: string) => [
    { title: key.includes('并发甲') ? '甲候选' : '乙候选', foreignName: null, year: 2024, type: 'movie', overview: null },
  ]
  let phase: 'ambiguous' | 'burst' = 'ambiguous'
  let releaseRun!: () => void
  let markStarted!: () => void
  const runGate = new Promise<void>((resolve) => {
    releaseRun = resolve
  })
  const runStarted = new Promise<void>((resolve) => {
    markStarted = resolve
  })
  const root = mkdtempSync(join(tmpdir(), 'keeper-dssvc-serial-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  for (const f of ['media/video/并发甲.2024.mp4', 'media/video/并发乙.2024.mp4']) writeFileSync(join(root, ...f.split('/')), Buffer.alloc(128))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)

  let clock = 1_000
  const sleeps: number[] = []
  const callTimes: number[] = []
  let inFlight = 0
  let maxInFlight = 0
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    inFlight += 1
    maxInFlight = Math.max(maxInFlight, inFlight)
    callTimes.push(clock)
    try {
      const req = extractRequest(init)
      const items = req.user.items as Array<{ key: string; chosen?: unknown }>
      let content: string
      if (req.system.includes('分类器')) {
        content = JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) })
      } else if (items[0].chosen) {
        content = JSON.stringify({
          items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '选中片', overview: '选中简介' }, candidates: [], error: null })),
        })
      } else if (phase === 'burst') {
        markStarted()
        await runGate
        content = JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data: { zhName: '全量片' }, candidates: [], error: null })) })
      } else {
        content = JSON.stringify({
          items: items.map((i) => ({ key: i.key, status: 'ambiguous', data: null, candidates: candFor(i.key), error: null })),
        })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    } finally {
      inFlight -= 1
    }
  }) as unknown as typeof fetch
  const config = new DeepSeekConfig({ dir: join(root, 'cfg'), cipher: null, fetchImpl })
  config.update({ apiKey: 'sk-svc-serial' })
  const service = new DeepSeekSyncService({
    db,
    deepseek: config,
    getResourceRoot: () => root,
    now: () => clock,
    sleep: async (ms: number) => {
      sleeps.push(ms)
      clock += ms
    },
  })

  const keyA = syncRootKey('并发甲', 2024)
  const keyB = syncRootKey('并发乙', 2024)
  service.start('incremental')
  await service.waitForIdle()
  assert.equal(service.state().pendingChoices.length, 2)

  phase = 'burst'
  assert.equal(service.start('full').ok, true)
  await runStarted
  assert.equal(inFlight, 1, 'run 的详情请求在途')
  assert.deepEqual(service.choose(keyA, candFor(keyA)[0]), { ok: true, status: 'choosing' })
  assert.deepEqual(service.choose(keyB, candFor(keyB)[0]), { ok: true, status: 'choosing' })
  assert.equal(inFlight, 1, 'choose 排队期间不新增在途请求')
  releaseRun()
  await service.waitForIdle()

  assert.equal(maxInFlight, 1, '任意时刻最多 1 个在途请求')
  assert.equal(inFlight, 0)
  assert.equal(callTimes.length, 5, '分类 1 + 详情 1 + 全量详情 1 + 两次 choose 各 1')
  for (let i = 1; i < callTimes.length; i += 1) {
    assert.ok(callTimes[i] - callTimes[i - 1] >= MIN_INTERVAL_MS, `相邻请求间隔 ≥ ${MIN_INTERVAL_MS}ms`)
  }
  assert.equal(sleeps.length, 4)
  assert.ok(sleeps.every((ms) => ms >= MIN_INTERVAL_MS))
  const rows = db.prepare('SELECT status FROM library_deepseek_sync').all() as { status: string }[]
  assert.equal(rows.length, 2)
  assert.ok(rows.every((r) => r.status === 'success'))
  db.close()
})

test('TC-DS-SV8 未绑定文件端到端：九门.E01.mkv + 同目录字幕 → 建剧集层级并绑定，字幕不单独入计划', async () => {
  const env = makeEnv([], (req) => {
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'tvseries' })) }) }
    }
    const data = req.user.kind === 'tvseries' ? { zhName: '九门', overview: '剧集简介' } : { zhName: '第一集' }
    return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, status: 'ok', data, candidates: [], error: null })) }) }
  })
  // 写入未绑定视频与同目录字幕物料（不跑 bindAll，保持未绑定）
  writeFileSync(join(env.root, 'media', 'video', '九门.E01.mkv'), Buffer.alloc(128))
  writeFileSync(join(env.root, 'media', 'video', '九门.E01.srt'), Buffer.alloc(128))
  scanAll(env.db, env.root)
  env.db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()

  const video = env.db.prepare("SELECT id FROM library_file WHERE path = 'media/video/九门.E01.mkv'").get() as { id: string }
  const subtitle = env.db.prepare("SELECT id FROM library_file WHERE path = 'media/video/九门.E01.srt'").get() as { id: string }
  assert.ok(video.id !== undefined && subtitle.id !== undefined)

  const plan = buildPlan(env.db, 'incremental')
  assert.equal(plan.counts.objects, 2, '1 个剧集根 + 1 个集对象')
  assert.ok(plan.items.every((i) => !i.materialIds.includes(subtitle.id)), '字幕物料不单独进入查询计划')
  const planEp = plan.items.find((i) => i.key.startsWith('episode|'))
  assert.deepEqual(planEp?.materialIds, [video.id], '仅视频主物料进入集对象')

  env.service.start('incremental')
  await env.service.waitForIdle()
  const st = env.service.state()
  assert.equal(st.latest?.status, 'succeeded')
  assert.equal(st.latest?.succeeded, 2)

  const series = env.db.prepare("SELECT id, title FROM library_ip WHERE kind = 'tvseries'").get() as { id: string; title: string }
  assert.equal(series.title, '九门')
  const season = env.db.prepare("SELECT id FROM library_ip WHERE kind = 'season'").get() as { id: string }
  const episode = env.db.prepare("SELECT id, title, season, episode FROM library_ip WHERE kind = 'episode'").get() as {
    id: string
    title: string
    season: number
    episode: number
  }
  assert.equal(episode.title, '第一集')
  assert.equal(episode.season, 1)
  assert.equal(episode.episode, 1)
  assert.ok(
    env.db.prepare("SELECT 1 AS x FROM library_edge WHERE parent_id = ? AND child_id = ? AND relation = 'series_season'").get(series.id, season.id) !== undefined,
  )
  assert.ok(
    env.db.prepare("SELECT 1 AS x FROM library_edge WHERE parent_id = ? AND child_id = ? AND relation = 'season_episode'").get(season.id, episode.id) !== undefined,
  )
  // 视频主物料绑定到新建的 episode 叶子
  const videoBind = env.db.prepare('SELECT ip_id, role FROM library_binding WHERE material_id = ?').get(video.id) as {
    ip_id: string
    role: string
  }
  assert.equal(videoBind.ip_id, episode.id)
  assert.equal(videoBind.role, 'primary')
  // 同目录字幕物料随后的 bindAll 归入同一集，且从未单独成为同步对象
  bindAll(env.db, 2000)
  const subBind = env.db.prepare('SELECT ip_id, role FROM library_binding WHERE material_id = ?').get(subtitle.id) as {
    ip_id: string
    role: string
  }
  assert.equal(subBind.ip_id, episode.id)
  assert.equal(subBind.role, 'subtitle')
  const syncRows = env.db.prepare('SELECT key FROM library_deepseek_sync').all() as { key: string }[]
  assert.equal(syncRows.length, 2, '同步记录只有根与集，字幕不单独成对象')
  env.db.close()
})

test('TC-DS-SV9 分片重建抛错：run failed + E_SHARD_BUILD_FAILED，已写入 DB 保留', async () => {
  const env = makeEnv(
    ['media/video/分片失败.2024.mp4'],
    (req) => {
      const items = req.user.items as Array<{ key: string }>
      if (req.system.includes('分类器')) {
        return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
      }
      return {
        content: JSON.stringify({
          items: items.map((i) => ({
            key: i.key,
            status: 'ok',
            data: { zhName: '分片失败片', overview: '写库成功' },
            candidates: [],
            error: null,
          })),
        }),
      }
    },
    {
      shardWrite: () => {
        throw new Error('disk full')
      },
    },
  )
  env.service.start('incremental')
  await env.service.waitForIdle()
  const st = env.service.state()
  assert.equal(st.latest?.status, 'failed')
  assert.equal(st.latest?.error, 'E_SHARD_BUILD_FAILED')
  const ip = env.db.prepare("SELECT title, overview FROM library_ip WHERE kind = 'movie'").get() as { title: string; overview: string }
  assert.equal(ip.title, '分片失败片', 'DB 写入保留')
  assert.equal(ip.overview, '写库成功')
  const syncRow = env.db.prepare('SELECT status, ip_id FROM library_deepseek_sync').get() as { status: string; ip_id: string }
  assert.equal(syncRow.status, 'success')
  assert.ok(syncRow.ip_id !== null)
  assert.equal(existsSync(join(env.root, 'ipinfo', 'data', 'meta.json')), false, '分片写入失败不产出 meta.json')
  env.db.close()
})

test('TC-DS-SV10 写库失败事务回滚：item failed E_WRITE_FAILED、无残留、fail_count+1', async () => {
  const env = makeEnv(['media/video/回滚片.2024.mp4'], (req) => {
    const items = req.user.items as Array<{ key: string }>
    if (req.system.includes('分类器')) {
      return { content: JSON.stringify({ items: items.map((i) => ({ key: i.key, type: 'movie' })) }) }
    }
    return {
      content: JSON.stringify({
        items: items.map((i) => ({
          key: i.key,
          status: 'ok',
          data: {
            zhName: '回滚后的片',
            overview: '不应留下',
            directors: ['导演甲'],
            cast: [{ actor: '演员甲', character: '角色甲', role: 'lead', ord: 1 }],
            tags: ['标签甲'],
            originWork: { zhName: '原著甲', author: [{ name: '作者甲' }] },
          },
          candidates: [],
          error: null,
        })),
      }),
    }
  })
  // 注入写库失败：插入标签时抛错，触发 writeSuccess 事务 ROLLBACK
  env.db.exec("CREATE TRIGGER trg_block_tag BEFORE INSERT ON library_ip_tag BEGIN SELECT RAISE(ABORT, 'blocked'); END")
  const before = env.db.prepare("SELECT id, title, overview FROM library_ip WHERE kind = 'movie'").get() as {
    id: string
    title: string
    overview: string | null
  }
  env.service.start('incremental')
  await env.service.waitForIdle()
  const key = syncRootKey('回滚片', 2024)
  const item = env.db.prepare('SELECT status, error FROM library_sync_item WHERE key = ?').get(key) as { status: string; error: string }
  assert.equal(item.status, 'failed')
  assert.equal(item.error, 'E_WRITE_FAILED')
  const syncRow = env.db.prepare('SELECT status, error, fail_count FROM library_deepseek_sync WHERE key = ?').get(key) as {
    status: string
    error: string
    fail_count: number
  }
  assert.equal(syncRow.status, 'failed')
  assert.equal(syncRow.error, 'E_WRITE_FAILED')
  assert.equal(syncRow.fail_count, 1)
  // 对象事务已整体回滚：IP 行、人物、标签、原著、覆盖记录均无残留
  const ipAfter = env.db.prepare('SELECT title, overview FROM library_ip WHERE id = ?').get(before.id) as {
    title: string
    overview: string | null
  }
  assert.equal(ipAfter.title, before.title, 'IP 标题回滚为原值')
  assert.equal(ipAfter.overview, null)
  assert.equal((env.db.prepare('SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ?').get(before.id) as { c: number }).c, 0)
  assert.equal((env.db.prepare('SELECT COUNT(*) AS c FROM library_ip_tag WHERE ip_id = ?').get(before.id) as { c: number }).c, 0)
  assert.equal((env.db.prepare("SELECT COUNT(*) AS c FROM library_meta WHERE key LIKE 'mergeOverride:%'").get() as { c: number }).c, 0)
  assert.equal((env.db.prepare("SELECT COUNT(*) AS c FROM library_ip WHERE kind = 'origin'").get() as { c: number }).c, 0)
  assert.equal((env.db.prepare('SELECT COUNT(*) AS c FROM library_person').get() as { c: number }).c, 0)
  env.db.close()
})

test('TC-DS-SV11 退避中取消：sleep 在收到 abort 时才 reject，run 迅速 cancelled', async () => {
  let sleepStarted!: () => void
  const started = new Promise<void>((resolve) => {
    sleepStarted = resolve
  })
  const env = makeEnv(['media/video/慢退避.2024.mp4'], () => ({ status: 500, content: '' }), {
    sleep: (_ms: number, signal?: AbortSignal) => {
      sleepStarted()
      return new Promise<void>((_resolve, reject) => {
        const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        if (signal?.aborted) {
          abort()
          return
        }
        signal?.addEventListener('abort', abort, { once: true })
      })
    },
  })
  const launched = env.service.start('incremental')
  assert.equal(launched.ok, true)
  const runId = launched.ok ? launched.runId : ''
  await started
  assert.deepEqual(env.service.cancel(runId), { ok: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('取消未在退避中及时生效')), 500)
  })
  try {
    await Promise.race([env.service.waitForIdle(), timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
  const st = env.service.state()
  assert.equal(st.latest?.status, 'cancelled')
  assert.equal(st.latest?.error, null)
  assert.ok((st.latest?.cancelled ?? 0) >= 1)
  assert.equal(env.calls(), 1, '首次 5xx 后退避中被取消，不再发起重试')
  const item = env.db.prepare('SELECT status FROM library_sync_item').get() as { status: string }
  assert.equal(item.status, 'cancelled')
  env.db.close()
})
