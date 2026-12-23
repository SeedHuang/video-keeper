import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { MergeBuffer, startWatcher } from '../src/main/library/watch.ts'
import { reconcile } from '../src/main/library/reconcile.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { ProbeQueue } from '../src/main/media/probe-queue.ts'

function makeRoot(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-watch-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  return { root, db: new DatabaseSync(join(root, 'library.db')) }
}

const put = (root: string, rel: string, bytes = 1024) =>
  writeFileSync(join(root, ...rel.split('/')), Buffer.alloc(bytes))

test('TC-B1-07 30 秒合并窗口：5 次变更合并为 1 次处理', () => {
  const t0 = 1_000_000
  const buf = new MergeBuffer(30_000)
  for (const d of [0, 3000, 6000, 9000, 12000]) buf.push('media/video/a.mp4', t0 + d)

  assert.equal(buf.size, 1, '同一路径多次变更只占一格')
  assert.equal(buf.due(t0 + 41_999), false, '距最后一次事件不足 30 秒不到期')
  assert.equal(buf.due(t0 + 42_000), true, '满 30 秒才到期')

  let handled = 0
  let batch: string[] = []
  if (buf.due(t0 + 42_000)) {
    handled += 1
    batch = buf.take()
  }
  assert.equal(handled, 1)
  assert.deepEqual(batch, ['media/video/a.mp4'])
  assert.deepEqual(buf.take(), [], '事件不重复处理')
  assert.equal(buf.due(t0 + 90_000), false, '清空后再无到期')
})

test('TC-B1-08 每小时对账补漏，watcher 故障不崩不告警', () => {
  const { root, db } = makeRoot()
  scanAll(db, root)

  // watcher 停用（根本没启动），磁盘上新增文件只能靠对账补
  put(root, 'media/video/new-01.mp4')
  const logs: Record<string, unknown>[] = []
  const r = reconcile(db, root, { logger: { info: (_m, c) => logs.push(c as Record<string, unknown>), warn: () => {} } })
  assert.equal(r.added, 1)
  const row = db.prepare("SELECT path FROM library_file WHERE path = 'media/video/new-01.mp4'").get()
  assert.ok(row, '对账应把漏掉的文件补进库')
  assert.ok(typeof r.elapsedMs === 'number')
  assert.ok(logs.some((l) => typeof l.elapsedMs === 'number'), '对账耗时写日志')

  // watcher 一启动就抛：不崩、不 error
  const warns: string[] = []
  assert.doesNotThrow(() =>
    startWatcher(root, {
      onBatch: () => {},
      logger: { warn: (m) => warns.push(m) },
      watchImpl: () => {
        throw new Error('watch boom')
      },
    }).stop(),
  )
  assert.ok(warns.some((w) => w.includes('对账自愈')))
  db.close()
})

test('TC-B1-09 磁盘文件被绕过应用删除 → 标 missing，不删行、不改 probe_state', () => {
  const { root, db } = makeRoot()
  put(root, 'media/video/gone.mp4')
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok' WHERE path = 'media/video/gone.mp4'").run()

  rmSync(join(root, 'media', 'video', 'gone.mp4'))
  const r = reconcile(db, root)
  assert.equal(r.markedMissing, 1)

  const row = db.prepare("SELECT state, probe_state FROM library_file WHERE path = 'media/video/gone.mp4'").get() as {
    state: string
    probe_state: string
  }
  assert.equal(row.state, 'missing', '行还在，状态是缺失')
  assert.equal(row.probe_state, 'ok', '缺失不等于探测失败')

  // 文件回来后能恢复 usable
  put(root, 'media/video/gone.mp4')
  reconcile(db, root)
  const back = db.prepare("SELECT state FROM library_file WHERE path = 'media/video/gone.mp4'").get() as { state: string }
  assert.equal(back.state, 'usable')
  db.close()
})

test('TC-B1-10 探测并发 ≤ 2，≥ 4 GB 走单列队列不阻塞小文件', async () => {
  const started: string[] = []
  const settled: { id: string; err: unknown | null }[] = []
  const q = new ProbeQueue({
    concurrency: 2,
    largeThresholdBytes: 4 * 1024 * 1024 * 1024,
    run: async (t) => {
      started.push(t.id)
      await new Promise((r) => setTimeout(r, t.size >= 4 * 1024 * 1024 * 1024 ? 40 : 5))
      if (t.size >= 4 * 1024 * 1024 * 1024) throw new Error('timeout')
    },
    onSettled: (t, err) => settled.push({ id: t.id, err }),
  })

  const small = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, relPath: `m/s${i}.mp4`, size: 1024 }))
  const big = { id: 'big', relPath: 'm/big.mp4', size: 5 * 1024 * 1024 * 1024 }
  q.enqueue([...small, big])

  await q.drain()

  assert.ok(q.peakConcurrency <= 2, `并发峰值 ${q.peakConcurrency} 应 ≤ 2`)
  assert.equal(settled.length, 21)
  assert.equal(started[started.length - 1], 'big', '大文件排在最后才开跑')

  const bigEntry = q.timeline.find((t) => t.id === 'big')
  const smallEntries = q.timeline.filter((t) => t.id.startsWith('s'))
  assert.ok(bigEntry)
  for (const s of smallEntries) assert.ok(s.end <= bigEntry!.end, '小文件都先于大文件结束')

  const bigSettled = settled.find((s) => s.id === 'big')
  assert.ok(bigSettled?.err, '大文件失败要能被调用方看到')
  assert.equal(settled.filter((s) => s.err === null).length, 20, '其余 20 条不受影响')
})
