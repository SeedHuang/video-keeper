import test from 'node:test'
import assert from 'node:assert/strict'
import { client, countRows, startHarness, validRecipeYaml } from './support.ts'

test('P5 TC-B1-01 新建 version = 1、保存 version = 2（save bumps version to 2）', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    const created = await call('POST', '/sources', { yaml: validRecipeYaml(), enabled: true })
    assert.equal(created.status, 200)
    assert.deepEqual(created.body, { id: 'probe-site', version: 1 })
    assert.equal(countRows(h.db, 'crawl_source'), 1)

    const list = await call('GET', '/sources')
    const item = (list.body.items as Record<string, unknown>[])[0]
    for (const key of ['id', 'name', 'engine', 'enabled', 'match', 'version']) {
      assert.ok(key in item, `清单缺字段 ${key}`)
    }
    assert.equal(item.version, 1)
    assert.equal(item.enabled, true)

    const row = h.db.prepare('SELECT recipe_json FROM crawl_source WHERE id = ?').get('probe-site') as { recipe_json: string }
    const parsed = JSON.parse(row.recipe_json) as Record<string, unknown>
    assert.equal(parsed.id, 'probe-site', 'recipe_json 是规范化 JSON')

    const saved = await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml({ name: '改名后' }), baseVersion: 1 })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.version, 2, 'save bumps version to 2')
    const list2 = await call('GET', '/sources')
    assert.equal((list2.body.items as Record<string, unknown>[])[0].version, 2)
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-02 重复 id 回 409 E_SOURCE_EXISTS 且不覆盖原行（E_SOURCE_EXISTS）', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml() })
    const before = h.db.prepare('SELECT recipe_json, version FROM crawl_source WHERE id = ?').get('probe-site') as {
      recipe_json: string
      version: number
    }

    const dup = await call('POST', '/sources', { yaml: validRecipeYaml({ name: '另一个' }) })
    assert.equal(dup.status, 409)
    assert.equal(dup.body.error, 'E_SOURCE_EXISTS')

    const after = h.db.prepare('SELECT recipe_json, version FROM crawl_source WHERE id = ?').get('probe-site') as {
      recipe_json: string
      version: number
    }
    assert.deepEqual(after, before, '原行不被覆盖')
    assert.equal(countRows(h.db, 'crawl_source'), 1)

    const upper = await call('POST', '/sources', { yaml: validRecipeYaml({ id: 'Probe-Site' }) })
    assert.equal(upper.status, 409, '大小写归一后仍是同一个 id')
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-03 baseVersion 落后 / 缺失回 409 与 400（E_SOURCE_STALE）', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml() })
    await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml(), baseVersion: 1 })
    const before = h.db.prepare('SELECT recipe_json, version FROM crawl_source WHERE id = ?').get('probe-site') as {
      recipe_json: string
      version: number
    }
    assert.equal(before.version, 2)

    const stale = await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml({ name: '落后' }), baseVersion: 1 })
    assert.equal(stale.status, 409)
    assert.equal(stale.body.error, 'E_SOURCE_STALE')
    const afterStale = h.db.prepare('SELECT recipe_json, version FROM crawl_source WHERE id = ?').get('probe-site') as {
      recipe_json: string
      version: number
    }
    assert.deepEqual(afterStale, before, '先比后写，原行不变')

    const okSave = await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml(), baseVersion: 2 })
    assert.equal(okSave.body.version, 3)

    const missing = await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml() })
    assert.equal(missing.status, 400)
    const notNumber = await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml(), baseVersion: '3' })
    assert.equal(notNumber.status, 400)
    const afterMissing = h.db.prepare('SELECT version FROM crawl_source WHERE id = ?').get('probe-site') as { version: number }
    assert.equal(afterMissing.version, 3, '被拒不写库')
  } finally {
    await h.close()
  }
})

test('P5 TC-B1-04 删除不级联 / id 只读 / 停用只影响下拉（delete keeps results）', async () => {
  const h = await startHarness()
  const call = client(h)
  try {
    await call('POST', '/sources', { yaml: validRecipeYaml() })
    h.db
      .prepare(
        "INSERT INTO crawl_job (id, source_id, source_version, state, entry_url, done_items, created_at) VALUES ('j1', 'probe-site', 1, 'running', 'https://example.com/list', 1, 1)",
      )
      .run()
    h.db
      .prepare(
        "INSERT INTO crawl_result (id, job_id, source_url, payload_json, match_status, created_at) VALUES ('r1', 'j1', 'https://example.com/x', '{}', 'pending', 1)",
      )
      .run()
    const jobsBefore = countRows(h.db, 'crawl_job')
    const resultsBefore = countRows(h.db, 'crawl_result')

    const rename = await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml({ id: 'other-site' }), baseVersion: 1 })
    assert.ok(rename.status >= 400 && rename.status < 500, 'PUT 改 id 回 4xx')

    const deleted = await call('DELETE', '/sources/probe-site')
    assert.equal(deleted.status, 200)
    assert.equal(countRows(h.db, 'crawl_job'), jobsBefore, 'delete keeps results：任务行不变')
    assert.equal(countRows(h.db, 'crawl_result'), resultsBefore, 'delete keeps results：结果行不变')

    await call('POST', '/sources', { yaml: validRecipeYaml() })
    await call('PUT', '/sources/probe-site', { yaml: validRecipeYaml(), baseVersion: 1, enabled: false })
    const enabledOnly = await call('GET', '/sources?enabled=1')
    assert.equal((enabledOnly.body.items as unknown[]).length, 0, '停用后不出现在可选配方里')
    const all = await call('GET', '/sources')
    assert.equal((all.body.items as unknown[]).length, 1)
    assert.equal(countRows(h.db, 'crawl_job'), jobsBefore, '停用不改任务状态')

    const missing = await call('DELETE', '/sources/nope')
    assert.equal(missing.status, 404)
  } finally {
    await h.close()
  }
})
