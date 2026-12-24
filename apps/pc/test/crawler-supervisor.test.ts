import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { CrawlerSupervisor, sidecarScriptPath } from '../src/main/crawler/supervisor.ts'

test('TC-B4-20 sidecar 入口从仓库根解析，不依赖启动时的 cwd', () => {
  const script = sidecarScriptPath()
  assert.ok(existsSync(script), `sidecar 入口不存在：${script}`)
  assert.ok(script.endsWith(join('apps', 'crawler', 'src', 'main.ts')), `入口路径不对：${script}`)
  assert.ok(!script.includes(`${join('apps', 'pc', 'apps')}`), '不能拼成 apps/pc/apps/...')
})

test('TC-B4-21 从 apps/pc 启动也能握手，且 sidecar 自己建好抓取表', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-supervisor-'))
  const supervisor = new CrawlerSupervisor({ dataRoot: root })
  const handshake = await supervisor.start()
  try {
    assert.equal(typeof handshake.port, 'number')
    assert.ok(handshake.port > 0)
    assert.equal(supervisor.isUp(), true)
    const counts = await supervisor.counts()
    assert.equal(typeof counts.running, 'number')
    assert.equal(typeof counts.queued, 'number')
  } finally {
    await supervisor.stop('interrupt')
  }

  await new Promise((resolve) => setTimeout(resolve, 300))
  const db = new DatabaseSync(join(root, 'crawler.db'))
  try {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (row) => row.name,
    )
    for (const table of ['crawl_source', 'crawl_job', 'crawl_result']) {
      assert.ok(tables.includes(table), `sidecar 没建表 ${table}`)
    }
  } finally {
    db.close()
  }
})
