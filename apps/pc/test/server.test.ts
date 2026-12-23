import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../src/main/server/index.ts'
import { createLogger } from '../src/main/logging/logger.ts'

test('TC-B2-04 TC-B2-14 health 恰为 {"ok":true}', async () => {
  const s = await startServer({ port: 0, retries: 0 })
  try {
    const res = await fetch(`http://127.0.0.1:${s.port}/api/health`)
    assert.equal(res.status, 200)
    const body = (await res.json()) as Record<string, unknown>
    assert.deepEqual(body, { ok: true })
  } finally {
    await s.close()
  }
})

test('TC-B2-10 端口被占时重试后仍失败则抛错并留日志', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-srv-'))
  const logger = createLogger({ root })
  const first = await startServer({ port: 0, retries: 0, logger })
  try {
    await assert.rejects(
      () => startServer({ port: first.port, retries: 2, logger }),
      /EADDRINUSE|端口/,
    )
    const files = readdirSync(join(root, 'logs'))
    const text = readFileSync(join(root, 'logs', files[0]), 'utf8')
    assert.ok(text.includes('EADDRINUSE'))
    assert.ok(text.includes('attempt'))
  } finally {
    await first.close()
  }
})
