import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { createConfigService } from '../src/main/config/settings.ts'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createRootedBatchHandler, switchLibraryRoot, type RootSwitchHooks } from '../src/main/library/root-switch.ts'
import { startTestServer } from './helpers/server.ts'

test('TC-SET-02 switchLibraryRoot 切换序列 stopWatcher → scanAll → bindAll → buildShards → probePending → startWatcher(newRoot)', () => {
  const newRoot = 'D:\\media-new'
  const calls: string[] = []
  const handles: Array<{ root: string; closed: boolean }> = [{ root: 'D:\\media-old', closed: false }]
  const hooks: RootSwitchHooks = {
    stopWatcher: () => {
      for (const h of handles) h.closed = true
      calls.push('stopWatcher')
    },
    scanAll: (root) => calls.push(`scanAll:${root}`),
    bindAll: (root) => calls.push(`bindAll:${root}`),
    buildShards: () => calls.push('buildShards'),
    probePending: (root) => calls.push(`probePending:${root}`),
    startWatcher: (root) => {
      handles.push({ root, closed: false })
      calls.push(`startWatcher:${root}`)
    },
  }

  const result = switchLibraryRoot(hooks, newRoot)
  assert.deepEqual(result, { ok: true })
  assert.deepEqual(calls, [
    'stopWatcher',
    `scanAll:${newRoot}`,
    `bindAll:${newRoot}`,
    'buildShards',
    `probePending:${newRoot}`,
    `startWatcher:${newRoot}`,
  ])
  assert.equal(handles[0].closed, true, '旧 watcher 必须先被关闭')
  const active = handles.filter((h) => !h.closed)
  assert.equal(active.length, 1, '活跃 watcher 必须只有 1 个')
  assert.equal(active[0].root, newRoot, '新 watcher 的入参必须是 newRoot')
})

test('TC-SET-08 扫描失败只记日志不回滚路径', () => {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-root-data-'))
  const oldRoot = mkdtempSync(join(tmpdir(), 'keeper-root-old-'))
  const newRoot = mkdtempSync(join(tmpdir(), 'keeper-root-new-'))
  const oldFile = join(oldRoot, 'keep.txt')
  writeFileSync(oldFile, 'old media stays', 'utf8')

  const config = createConfigService({ root: dataRoot })
  config.updateSettings({ resourcePath: oldRoot })

  const calls: string[] = []
  const reported: Array<{ stage: string; err: unknown }> = []
  const scanErr = new Error('新目录扫描失败')
  const hooks: RootSwitchHooks = {
    stopWatcher: () => calls.push('stopWatcher'),
    scanAll: () => {
      calls.push('scanAll')
      throw scanErr
    },
    bindAll: () => calls.push('bindAll'),
    buildShards: () => calls.push('buildShards'),
    probePending: () => calls.push('probePending'),
    startWatcher: (root) => calls.push(`startWatcher:${root}`),
  }

  let result: { ok: boolean; message?: string } = { ok: true }
  const off = config.onConfigChanged((event) => {
    if (event.kind !== 'root') return
    result = switchLibraryRoot(hooks, config.getResourceRoot(), (stage, err) => reported.push({ stage, err }))
  })
  config.updateSettings({ resourcePath: newRoot })
  off()

  assert.equal(result.ok, false, '扫描失败返回 ok:false')
  assert.equal(typeof result.message, 'string')
  assert.ok((result.message ?? '').length > 0, '应带可展示的 message')
  assert.equal(reported.length, 1)
  assert.equal(reported[0].stage, 'scan')
  assert.equal(reported[0].err, scanErr)
  assert.deepEqual(
    calls,
    ['stopWatcher', 'scanAll', 'bindAll', 'buildShards', 'probePending', `startWatcher:${newRoot}`],
    '中途失败仍继续走到 startWatcher(newRoot)',
  )
  assert.equal(config.getSettings().resourcePath, newRoot, '上报后路径仍是新根，不回滚')
  assert.equal(existsSync(oldFile), true, '旧目录文件不得被删')
})

test('TC-SET-12 同根重复切换幂等（旧根 / same root / idempotent）', () => {
  const oldRoot = 'D:\\media-old'
  const newRoot = 'D:\\media-new'
  const handles: Array<{ root: string; closed: boolean }> = [{ root: oldRoot, closed: false }]
  const calls: string[] = []
  let starts = 0
  const hooks: RootSwitchHooks = {
    stopWatcher: () => {
      for (const h of handles) h.closed = true
      calls.push('stopWatcher')
    },
    scanAll: () => calls.push('scanAll'),
    bindAll: () => calls.push('bindAll'),
    buildShards: () => calls.push('buildShards'),
    probePending: () => calls.push('probePending'),
    startWatcher: (root) => {
      starts += 1
      handles.push({ root, closed: false })
      calls.push(`startWatcher:${root}`)
    },
  }

  const first = switchLibraryRoot(hooks, newRoot)
  const second = switchLibraryRoot(hooks, newRoot)
  assert.deepEqual(first, { ok: true })
  assert.deepEqual(second, { ok: true }, 'same root 重复切换不抛错')
  assert.ok(starts <= 2, `连续两次相同根切换 startWatcher 调用次数应 ≤ 2，实际 ${starts}`)
  const active = handles.filter((h) => !h.closed)
  assert.equal(active.length, 1, '活跃 watcher 必须只有 1 个')
  assert.equal(active[0].root, newRoot)
  assert.equal(handles[0].closed, true, '旧根 watcher 句柄已停')
  assert.ok(
    calls.indexOf('stopWatcher') < calls.indexOf(`startWatcher:${newRoot}`),
    '先停旧 watcher 再启新 watcher',
  )
})

test('TC-SET-12 createRootedBatchHandler 每次现读 getRoot，切换根后 onBatch 收到新根', () => {
  let currentRoot: string | null = 'D:\\media-old'
  const seen: string[] = []
  const onBatch = createRootedBatchHandler(
    () => currentRoot,
    (root) => seen.push(root),
  )

  onBatch()
  currentRoot = 'D:\\media-new'
  onBatch()
  assert.deepEqual(seen, ['D:\\media-old', 'D:\\media-new'], '不闭包捕获旧根，切换后现读新根')

  currentRoot = null
  onBatch()
  assert.equal(seen.length, 2, '根为空直接跳过')
})

test('TC-SET-02 GET /api/config 仅在 getRootSwitchError 非空时附带 rootSwitchError', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-root-cfg-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const token = String(issueSession(db, findAccount(db, 'admin')!.account_id, systemClock).token)

  let switchError: string | null = null
  const server = await startTestServer({ root, db, getRootSwitchError: () => switchError })
  const base = `http://127.0.0.1:${server.port}`
  const getConfig = async () => {
    const res = await fetch(`${base}/api/config`, { headers: { 'x-keeper-token': token } })
    assert.equal(res.status, 200)
    return (await res.json()) as Record<string, unknown>
  }
  try {
    const clean = await getConfig()
    assert.deepEqual(Object.keys(clean).sort(), ['configVersion', 'resourceRoot', 'settings', 'updatedAt'])
    assert.equal('rootSwitchError' in clean, false, '无错误时不输出该键，既有响应形状不变')

    switchError = '新目录扫描失败'
    const failed = await getConfig()
    assert.equal(failed.rootSwitchError, '新目录扫描失败')

    switchError = null
    const recovered = await getConfig()
    assert.equal('rootSwitchError' in recovered, false)
  } finally {
    await server.close()
    db.close()
  }
})
