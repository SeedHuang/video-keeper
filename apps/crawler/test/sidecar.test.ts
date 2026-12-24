import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../../pc/src/main/db/migrate.ts'
import { createSidecar, SIDECAR_HOST, type Sidecar } from '../src/http/server.ts'
import type { SidecarLogger } from '../src/http/types.ts'
import { acquireInstanceLock, shouldRestart } from '../src/lifecycle.ts'
import { recoverRunning } from '../src/db/recover.ts'

function makeDb(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-crawler-sidecar-'))
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'crawler.db')) }
}

function seedJob(
  db: DatabaseSync,
  id: string,
  state: string,
  extra: { doneItems?: number; totalItems?: number; checkpoint?: string } = {},
): void {
  db.prepare(
    `INSERT INTO crawl_job (id, source_id, source_version, state, entry_url, total_items, done_items, checkpoint_json, created_at)
     VALUES (?, 'src-1', 1, ?, 'https://example.test/list', ?, ?, ?, 1)`,
  ).run(id, state, extra.totalItems ?? null, extra.doneItems ?? 0, extra.checkpoint ?? null)
}

function url(sidecar: Sidecar, path: string): string {
  return `http://${SIDECAR_HOST}:${sidecar.port}${path}`
}

test('P5 TC-B0-04 sidecar 只绑 loopback 且 /health 有版本（binds loopback only / health returns version）', async () => {
  const { db } = makeDb()
  const sidecar = await createSidecar({ db, version: '9.9.9-test' })
  try {
    const address = sidecar.server.address() as AddressInfo
    assert.equal(address.address, '127.0.0.1', 'binds loopback only')
    assert.ok(address.port > 0, '端口由系统分配')
    assert.notEqual(address.port, 7311)

    const res = await fetch(url(sidecar, '/health'), {
      headers: { authorization: `Bearer ${sidecar.token}` },
    })
    assert.equal(res.status, 200)
    const body = (await res.json()) as { ok: boolean; version: string; uptimeMs: number }
    assert.equal(body.ok, true)
    assert.equal(body.version, '9.9.9-test', 'health returns version')
    assert.equal(typeof body.uptimeMs, 'number')
  } finally {
    await sidecar.close()
    db.close()
  }
})

test('P5 TC-B0-05 缺 token / 错 token 一律 401 且 token 不进日志（rejects missing token / token not logged）', async () => {
  const { db } = makeDb()
  const lines: string[] = []
  const logger: SidecarLogger = {
    info: (m, meta) => lines.push(`info ${m} ${JSON.stringify(meta ?? {})}`),
    warn: (m, meta) => lines.push(`warn ${m} ${JSON.stringify(meta ?? {})}`),
    error: (m, meta) => lines.push(`error ${m} ${JSON.stringify(meta ?? {})}`),
  }
  const countJobs = (): number => (db.prepare('SELECT count(*) AS n FROM crawl_job').get() as { n: number }).n
  const before = countJobs()

  const sidecar = await createSidecar({ db, logger })
  const second = await createSidecar({ db, logger })
  try {
    const missing = await fetch(url(sidecar, '/shutdown'), { method: 'POST' })
    assert.equal(missing.status, 401, 'rejects missing token')
    assert.deepEqual(Object.keys((await missing.json()) as object), ['error'])

    const wrong = await fetch(url(sidecar, '/shutdown'), {
      method: 'POST',
      headers: { authorization: 'Bearer wrong' },
    })
    assert.equal(wrong.status, 401)
    assert.deepEqual(Object.keys((await wrong.json()) as object), ['error'])

    const stale = await fetch(url(second, '/shutdown'), {
      method: 'POST',
      headers: { authorization: `Bearer ${sidecar.token}` },
    })
    assert.equal(stale.status, 401, '重启后旧 token 失效')

    assert.equal(countJobs(), before, '401 不产生副作用')
    assert.equal(lines.filter((l) => l.includes(sidecar.token)).length, 0, 'token not logged')
    assert.equal(lines.filter((l) => l.includes(second.token)).length, 0, 'token not logged')
  } finally {
    await second.close()
    await sidecar.close()
    db.close()
  }
})

test('P5 TC-B0-06 残留 running 复位 / 单实例 / shutdown 5 秒（resets running to interrupted / single instance / shutdown within 5s）', async () => {
  const { root, db } = makeDb()
  seedJob(db, 'j-run', 'running', { doneItems: 7, totalItems: 10, checkpoint: '{"nextPage":2}' })
  seedJob(db, 'j-queue', 'queued')
  seedJob(db, 'j-pause', 'paused')

  const recovered = recoverRunning(db)
  assert.equal(recovered.interrupted, 1)

  const rows = db
    .prepare('SELECT id, state, finished_at, done_items, checkpoint_json FROM crawl_job ORDER BY id')
    .all() as { id: string; state: string; finished_at: number | null; done_items: number; checkpoint_json: string | null }[]
  const run = rows.find((r) => r.id === 'j-run')
  assert.equal(run?.state, 'interrupted', 'resets running to interrupted')
  assert.equal(run?.finished_at, null, 'finished_at 保持 NULL')
  assert.equal(run?.done_items, 7, 'done_items 不动')
  assert.equal(run?.checkpoint_json, '{"nextPage":2}')
  assert.equal(rows.find((r) => r.id === 'j-queue')?.state, 'queued')
  assert.equal(rows.find((r) => r.id === 'j-pause')?.state, 'paused')

  db.exec('DELETE FROM crawl_job')
  assert.doesNotThrow(() => recoverRunning(db), '空表启动不报错')

  const release = acquireInstanceLock(root)
  assert.throws(() => acquireInstanceLock(root), /已有 crawler 实例/, 'single instance')
  release()

  assert.equal(shouldRestart(2), true)
  assert.equal(shouldRestart(3), false)

  let info: { elapsedMs: number; timedOut: boolean } | undefined
  const sidecar = await createSidecar({
    db,
    shutdownTimeoutMs: 200,
    onShutdown: (i) => {
      info = i
    },
  })
  const res = await fetch(url(sidecar, '/shutdown'), {
    method: 'POST',
    headers: { authorization: `Bearer ${sidecar.token}` },
  })
  assert.equal(res.status, 202)
  assert.deepEqual(await res.json(), { closing: true })

  const stopped = await sidecar.closed
  assert.ok(stopped.elapsedMs <= 5000, 'shutdown within 5s')
  assert.ok(stopped.elapsedMs <= 200, '不超过注入上限')
  assert.equal(info?.timedOut, false)
  db.close()
})
