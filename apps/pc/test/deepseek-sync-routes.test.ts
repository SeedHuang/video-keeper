import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { DeepSeekConfig } from '../src/main/config/deepseek.ts'
import { DeepSeekSyncService } from '../src/main/library/deepseek-sync/service.ts'
import { startTestServer } from './helpers/server.ts'

const KEY = 'sk-route-secret-001'

async function setup() {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-dsroute-'))
  const mediaRoot = join(dataRoot, 'media-root')
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(mediaRoot, ...d.split('/')), { recursive: true })
  writeFileSync(join(mediaRoot, 'media', 'video', '九门.S01E01.mkv'), Buffer.alloc(256))
  ensureDatabases(dataRoot)
  const db = new DatabaseSync(join(dataRoot, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const session = issueSession(db, findAccount(db, 'admin')!.account_id, systemClock)
  const libraryDb = new DatabaseSync(join(dataRoot, 'library.db'))
  scanAll(libraryDb, mediaRoot)
  libraryDb.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(libraryDb, 10)
  writeFileSync(join(dataRoot, 'config.json'), JSON.stringify({ resourcePath: mediaRoot }), 'utf8')

  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> }
    const system = body.messages[0].content
    const user = JSON.parse(body.messages[1].content) as { kind?: string; items: Array<{ key: string }> }
    if (system.includes('分类器')) {
      const content = JSON.stringify({ items: user.items.map((i) => ({ key: i.key, type: 'tvseries' })) })
      return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 })
    }
    const data = user.kind === 'tvseries' ? { zhName: '九门', overview: '剧集简介' } : { zhName: '第一集' }
    const content = JSON.stringify({ items: user.items.map((i) => ({ key: i.key, status: 'ok', data, candidates: [], error: null })) })
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 })
  }) as unknown as typeof fetch
  const deepseek = new DeepSeekConfig({ dir: join(dataRoot, 'ds'), cipher: null, fetchImpl })
  deepseek.update({ apiKey: KEY })
  const service = new DeepSeekSyncService({
    db: libraryDb,
    deepseek,
    getResourceRoot: () => mediaRoot,
    now: () => 1_000,
    sleep: async () => {},
  })
  const server = await startTestServer({ root: dataRoot, db, libraryDb, deepseek, deepseekSync: service })
  const base = `http://127.0.0.1:${server.port}`
  const token = session.token as string
  const call = async (method: string, path: string, body?: unknown) => {
    // 无 body 的 POST（cancel/retry）不能带 application/json，否则 Fastify 以空 JSON 体拒收
    const headers: Record<string, string> = { 'x-keeper-token': token }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, text, json: (text ? JSON.parse(text) : {}) as Record<string, unknown> }
  }
  return { server, db, libraryDb, deepseek, service, call, base, token }
}

test('TC-DS-API1 未登录 401；预览不调用 DeepSeek；start 未配置 400', async () => {
  const env = await setup()
  try {
    const noAuth = await fetch(`${env.base}/api/library/deepseek-sync/state`)
    assert.equal(noAuth.status, 401)

    const preview = await env.call('POST', '/api/library/deepseek-sync/preview', { mode: 'full' })
    assert.equal(preview.status, 200)
    assert.equal(preview.json.objects, 2)
    assert.ok(typeof preview.json.estimatedTokens === 'object')
    assert.ok(!preview.text.includes(KEY))

    const badMode = await env.call('POST', '/api/library/deepseek-sync/preview', { mode: 'nope' })
    assert.equal(badMode.status, 400)
    assert.equal(badMode.json.error, 'E_INVALID_MODE')

    env.deepseek.clearKey()
    const notCfg = await env.call('POST', '/api/library/deepseek-sync/start', { mode: 'incremental' })
    assert.equal(notCfg.status, 400)
    assert.equal(notCfg.json.error, 'not_configured')
    assert.equal(notCfg.json.message, '尚未配置 DeepSeek API Key')
  } finally {
    await env.server.close()
    env.db.close()
  }
})

test('TC-DS-API2 start → 轮询 state → items；响应脱敏；choose/cancel/retry 各错误码', async () => {
  const env = await setup()
  try {
    const started = await env.call('POST', '/api/library/deepseek-sync/start', { mode: 'incremental' })
    assert.equal(started.status, 200)
    const runId = started.json.runId as string
    await env.service.waitForIdle()

    const state = await env.call('GET', '/api/library/deepseek-sync/state')
    assert.equal(state.status, 200)
    const latest = state.json.latest as { id: string; status: string; succeeded: number; total: number }
    assert.equal(latest.id, runId)
    assert.equal(latest.status, 'succeeded')
    assert.equal(latest.succeeded, 2)
    assert.equal(latest.total, 2)
    assert.deepEqual(state.json.pendingChoices, [])
    assert.ok(!state.text.includes(KEY))

    const items = await env.call('GET', `/api/library/deepseek-sync/items?runId=${runId}&status=success&pageSize=10`)
    assert.equal(items.status, 200)
    assert.equal(items.json.total, 2)
    assert.deepEqual(items.json.counts, { success: 2 })
    const missingRun = await env.call('GET', '/api/library/deepseek-sync/items?runId=')
    assert.equal(missingRun.status, 400)
    assert.equal(missingRun.json.error, 'E_BAD_REQUEST')

    const chooseMissing = await env.call('POST', '/api/library/deepseek-sync/choose', {
      key: 'root|不存在|0000',
      candidate: { title: 'x', foreignName: null, year: null, type: 'movie', overview: null },
    })
    assert.equal(chooseMissing.status, 404)
    assert.equal(chooseMissing.json.error, 'E_AMBIGUOUS_NOT_FOUND')
    const chooseBad = await env.call('POST', '/api/library/deepseek-sync/choose', { key: 'k', candidate: { title: '' } })
    assert.equal(chooseBad.status, 422)
    assert.equal(chooseBad.json.error, 'E_CANDIDATE_INVALID')

    const cancelMissing = await env.call('POST', '/api/library/deepseek-sync/run_x/cancel')
    assert.equal(cancelMissing.status, 404)
    assert.equal(cancelMissing.json.error, 'E_RUN_NOT_FOUND')
    const retryMissing = await env.call('POST', '/api/library/deepseek-sync/run_x/retry')
    assert.equal(retryMissing.status, 404)
    assert.equal(retryMissing.json.error, 'E_RUN_NOT_FOUND')
    const retryNone = await env.call('POST', `/api/library/deepseek-sync/${runId}/retry`)
    assert.equal(retryNone.status, 200)
    assert.equal(retryNone.json.runId, null)
    assert.equal(retryNone.json.count, 0)
    const cancelDone = await env.call('POST', `/api/library/deepseek-sync/${runId}/cancel`)
    assert.equal(cancelDone.status, 409)
    assert.equal(cancelDone.json.error, 'E_RUN_NOT_RUNNING')
  } finally {
    await env.server.close()
    env.db.close()
  }
})
