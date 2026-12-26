import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { insertPendingFile } from '../src/main/library/identity.ts'
import { buildPlan } from '../src/main/library/deepseek-sync/planner.ts'
import { syncEpisodeKey, syncRootKey } from '../src/main/library/deepseek-sync/normalize.ts'

function rootWith(files: string[]): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-plan-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  for (const f of files) writeFileSync(join(root, ...f.split('/')), Buffer.alloc(128))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  scanAll(db, root)
  db.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = '{}'").run()
  bindAll(db, 10)
  return { root, db }
}

test('TC-DS-PL1 已绑定剧集：1 根 + 2 集，纯读不写同步表', () => {
  const { db } = rootWith(['media/video/九门.S01E01.mkv', 'media/video/九门.S01E02.mkv'])
  const plan = buildPlan(db, 'incremental')
  const rootKey = syncRootKey('九门', null)
  assert.equal(plan.counts.roots, 1)
  assert.equal(plan.counts.episodes, 2)
  assert.equal(plan.counts.unboundFiles, 0)
  assert.equal(plan.counts.objects, 3)
  const keys = plan.items.map((i) => i.key).sort()
  assert.deepEqual(keys, [rootKey, syncEpisodeKey(rootKey, 1, 1), syncEpisodeKey(rootKey, 1, 2)].sort())
  const root = plan.items.find((i) => i.key === rootKey)
  assert.equal(root?.action, 'sync')
  assert.equal(root?.kind, null, '未缓存分类需先分类')
  assert.equal(root?.detailKind, null)
  const ep = plan.items.find((i) => i.key === syncEpisodeKey(rootKey, 1, 1))
  assert.equal(ep?.detailKind, 'episode')
  assert.equal(ep?.ipId !== null, true)
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM library_sync_run').get() as { c: number }).c, 0)
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM library_deepseek_sync').get() as { c: number }).c, 0)
  db.close()
})

test('TC-DS-PL2 未绑定文件归组：集文件建根+集，垃圾名 skip_garbage', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-plan-un-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  const now = 1
  insertPendingFile(db, { relPath: 'media/video/九门.E01.mkv', kind: 'video', format: 'mkv', size: 10, mtime: now, now })
  insertPendingFile(db, { relPath: 'media/video/九门.E02.mkv', kind: 'video', format: 'mkv', size: 10, mtime: now, now })
  insertPendingFile(db, { relPath: 'media/video/123--.mp4', kind: 'video', format: 'mp4', size: 10, mtime: now, now })

  const plan = buildPlan(db, 'incremental')
  assert.equal(plan.counts.roots, 1)
  assert.equal(plan.counts.episodes, 2)
  assert.equal(plan.counts.unboundFiles, 2)
  assert.equal(plan.counts.skipped, 1)
  const rootKey = syncRootKey('九门', null)
  assert.ok(plan.items.some((i) => i.key === rootKey && i.ipId === null && i.materialIds.length === 0))
  const ep1 = plan.items.find((i) => i.key === syncEpisodeKey(rootKey, 1, 1))
  assert.equal(ep1?.materialIds.length, 1)
  assert.equal(ep1?.ipId, null)
  const garbage = plan.items.find((i) => i.action === 'skip_garbage')
  assert.ok(garbage?.key.startsWith('skip|'))
  assert.equal(garbage?.label, '123--.mp4')
  db.close()
})

test('TC-DS-PL3 增量/全量过滤：success/skipped 增量跳过、ambiguous 复用、failed 上限 3、unknown 全量重查', () => {
  const { db } = rootWith([
    'media/video/成功片.2020.mp4',
    'media/video/未知片.2020.mp4',
    'media/video/多候选.2020.mp4',
    'media/video/失败片.2020.mp4',
  ])
  const ipOf = (title: string): string =>
    (db.prepare('SELECT id FROM library_ip WHERE title = ?').get(title) as { id: string }).id
  const keyOf = (title: string): string => syncRootKey(title, 2020)
  const insert = db.prepare(
    'INSERT INTO library_deepseek_sync (key, ip_id, kind, status, candidates_json, error, fail_count, updated_at) VALUES (?,?,?,?,?,?,?,1)',
  )
  insert.run(keyOf('成功片'), ipOf('成功片'), 'movie', 'success', null, null, 0)
  insert.run(keyOf('未知片'), ipOf('未知片'), 'unknown', 'skipped', null, null, 0)
  insert.run(keyOf('多候选'), ipOf('多候选'), 'movie', 'ambiguous', JSON.stringify([{ title: '多候选', foreignName: null, year: 2020, type: 'movie', overview: null }]), null, 0)
  insert.run(keyOf('失败片'), ipOf('失败片'), 'movie', 'failed', null, 'E_BATCH_FAILED', 3)

  const inc = buildPlan(db, 'incremental')
  assert.equal(inc.items.some((i) => i.key === keyOf('成功片')), false)
  assert.equal(inc.items.some((i) => i.key === keyOf('未知片')), false)
  assert.equal(inc.items.some((i) => i.key === keyOf('失败片')), false)
  const amb = inc.items.find((i) => i.key === keyOf('多候选'))
  assert.equal(amb?.action, 'reuse_ambiguous')
  assert.ok((amb?.candidatesJson ?? '').includes('多候选'))
  assert.equal(inc.counts.objects, 1, 'ambiguous 计入对象但不发请求')

  // 失败次数未到上限时增量重试
  db.prepare("UPDATE library_deepseek_sync SET fail_count = 2 WHERE key = ?").run(keyOf('失败片'))
  const inc2 = buildPlan(db, 'incremental')
  assert.ok(inc2.items.some((i) => i.key === keyOf('失败片') && i.action === 'sync'))

  const full = buildPlan(db, 'full')
  assert.ok(full.items.some((i) => i.key === keyOf('成功片') && i.action === 'sync'))
  assert.ok(full.items.some((i) => i.key === keyOf('多候选') && i.action === 'sync'))
  assert.ok(full.items.some((i) => i.key === keyOf('失败片') && i.action === 'sync'))
  const revived = full.items.find((i) => i.key === keyOf('未知片'))
  assert.equal(revived?.action, 'sync', 'unknown 全量重新进入分类')
  assert.equal(revived?.kind, null, '清空旧分类')
  db.close()
})

test('TC-DS-PL4 ip_id 映射稳定 key；未绑定文件匹配已有 IP 走 rebind', () => {
  const { db } = rootWith(['media/video/九门.2026.mp4'])
  const ipId = (db.prepare('SELECT id FROM library_ip WHERE title = ?').get('九门') as { id: string }).id
  db.prepare('UPDATE library_ip SET title = ? WHERE id = ?').run('模型改过的名字', ipId)
  db.prepare(
    'INSERT INTO library_deepseek_sync (key, ip_id, kind, status, fail_count, updated_at) VALUES (?,?,?,?,0,1)',
  ).run('root|原名|2026', ipId, 'movie', 'success')

  // 未绑定文件：解析标题与新标题不同，只按文件名键匹配不到 → rebind 不成立；改用同键原名文件验证直接绑定
  const now = 2
  insertPendingFile(db, { relPath: 'media/video/原名.2026.mkv', kind: 'video', format: 'mkv', size: 10, mtime: now, now })
  const plan = buildPlan(db, 'incremental')
  const mapped = plan.items.find((i) => i.key === 'root|原名|2026')
  assert.ok(mapped !== undefined, '复用 ip_id 映射的旧 key，不按新标题重算')
  assert.equal(mapped?.action, 'rebind')
  assert.equal(mapped?.ipId, ipId)
  assert.equal(mapped?.materialIds.length, 1)
  assert.equal(plan.counts.objects, 0, 'rebind 不计入 DeepSeek 对象')
  db.close()
})

test('TC-DS-PL5 kind=unknown：增量跳过（即使 failed），全量重新进入分类', () => {
  const { db } = rootWith(['media/video/未知失败.2020.mp4'])
  const ipId = (db.prepare('SELECT id FROM library_ip WHERE title = ?').get('未知失败') as { id: string }).id
  const key = syncRootKey('未知失败', 2020)
  db.prepare(
    'INSERT INTO library_deepseek_sync (key, ip_id, kind, status, error, fail_count, updated_at) VALUES (?,?,?,?,?,?,1)',
  ).run(key, ipId, 'unknown', 'failed', 'E_NOT_FOUND', 0)

  const inc = buildPlan(db, 'incremental')
  assert.equal(inc.items.some((i) => i.key === key), false, 'unknown 增量跳过：即使 status=failed 且 fail_count 未达上限')
  assert.equal(inc.counts.objects, 0)

  const full = buildPlan(db, 'full')
  const fullItem = full.items.find((i) => i.key === key)
  assert.ok(fullItem, '全量保留 unknown 对象以重新分类')
  assert.equal(fullItem.action, 'sync')
  assert.equal(fullItem.kind, null, '清空旧分类以便重新分类')
  assert.equal(full.counts.roots, 1)
  assert.equal(full.counts.objects, 1)
  assert.equal(full.estimatedBatches.classify, 1)
  db.close()
})

test('TC-DS-PL5b 全量 unknown 剧集根与单集都重新纳入：根待分类、集为 episode 详情', () => {
  const { db } = rootWith(['media/video/九门.S01E01.mkv', 'media/video/九门.S01E02.mkv'])
  const rootKey = syncRootKey('九门', null)
  const ep1 = syncEpisodeKey(rootKey, 1, 1)
  const ep2 = syncEpisodeKey(rootKey, 1, 2)
  const rows = db.prepare('SELECT id, season, episode FROM library_ip WHERE kind = ? ORDER BY episode').all('episode') as { id: string; season: number; episode: number }[]
  const rootIp = (db.prepare("SELECT id FROM library_ip WHERE kind = 'tvseries'").get() as { id: string }).id
  const ins = db.prepare('INSERT INTO library_deepseek_sync (key, ip_id, kind, status, fail_count, updated_at) VALUES (?,?,?,?,0,1)')
  ins.run(rootKey, rootIp, 'unknown', 'skipped')
  ins.run(ep1, rows[0].id, 'unknown', 'skipped')
  ins.run(ep2, rows[1].id, 'unknown', 'skipped')

  const inc = buildPlan(db, 'incremental')
  assert.equal(inc.counts.objects, 0, '增量跳过 unknown')

  const full = buildPlan(db, 'full')
  const rootItem = full.items.find((i) => i.key === rootKey)
  assert.equal(rootItem?.action, 'sync')
  assert.equal(rootItem?.kind, null)
  const epItem = full.items.find((i) => i.key === ep1)
  assert.equal(epItem?.action, 'sync')
  assert.equal(epItem?.detailKind, 'episode')
  assert.equal(full.counts.roots, 1)
  assert.equal(full.counts.episodes, 2)
  assert.equal(full.estimatedBatches.classify, 1, '仅剧集根需要重新分类')
  db.close()
})

test('TC-DS-PL7 未绑定文件名称模式归组：中文季集/混合命名/父目录都归到同一剧集根', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-plan-name-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  const now = 1
  const paths = [
    'media/video/九门_第一季_第三集.mp4',
    'media/video/九门_第一季_第四集.mp4',
    'media/video/九门.S01E01.mkv',
    'media/video/九门/第一季/第02集.mp4',
    'media/video/The.Blacklist.S08E01.1080p.WEB.h264-cakes.mkv',
  ]
  for (const path of paths) {
    insertPendingFile(db, {
      relPath: path,
      kind: 'video',
      format: path.slice(path.lastIndexOf('.') + 1),
      size: 10,
      mtime: now,
      now,
    })
  }
  const plan = buildPlan(db, 'incremental')
  const rootKey = syncRootKey('九门', null)
  assert.equal(plan.counts.roots, 2, '九门一个根 + the blacklist 一个根')
  assert.equal(plan.counts.episodes, 5, '九门 4 集 + the blacklist 1 集')
  assert.equal(plan.counts.unboundFiles, 5)
  const jiMenRoot = plan.items.find((i) => i.key === rootKey)
  assert.ok(jiMenRoot)
  assert.equal(jiMenRoot?.ipId, null)
  assert.equal(jiMenRoot?.materialIds.length, 0)
  for (const ep of [1, 2, 3, 4]) {
    const item = plan.items.find((i) => i.key === syncEpisodeKey(rootKey, 1, ep))
    assert.ok(item, `缺少 S01E0${ep}`)
    assert.equal(item?.materialIds.length, 1)
  }
  const westernRoot = syncRootKey('the blacklist', null)
  assert.ok(plan.items.some((i) => i.key === westernRoot))
  assert.ok(plan.items.some((i) => i.key === syncEpisodeKey(westernRoot, 8, 1)))
  db.close()
})

test('TC-DS-PL6 全量：rebind 对象转为可执行 sync 并保留 materialIds；增量保持 rebind', () => {
  const { db } = rootWith(['media/video/九门.2026.mp4'])
  const ipId = (db.prepare('SELECT id FROM library_ip WHERE title = ?').get('九门') as { id: string }).id
  db.prepare('UPDATE library_ip SET title = ? WHERE id = ?').run('模型改过的名字', ipId)
  db.prepare(
    'INSERT INTO library_deepseek_sync (key, ip_id, kind, status, fail_count, updated_at) VALUES (?,?,?,?,0,1)',
  ).run('root|原名|2026', ipId, 'movie', 'success')
  const now = 2
  insertPendingFile(db, { relPath: 'media/video/原名.2026.mkv', kind: 'video', format: 'mkv', size: 10, mtime: now, now })

  const inc = buildPlan(db, 'incremental')
  const incItem = inc.items.find((i) => i.key === 'root|原名|2026')
  assert.equal(incItem?.action, 'rebind', '增量保持 rebind，不重查已成功的已绑定 IP')
  assert.equal(incItem?.materialIds.length, 1)
  assert.equal(inc.counts.objects, 0)

  const full = buildPlan(db, 'full')
  const fullItem = full.items.find((i) => i.key === 'root|原名|2026')
  assert.equal(fullItem?.action, 'sync', '全量把 rebind 升回可执行 sync')
  assert.equal(fullItem?.ipId, ipId)
  assert.equal(fullItem?.detailKind, 'movie')
  assert.equal(fullItem?.materialIds.length, 1, '保留 rebind 累计的物料')
  assert.equal(full.counts.roots, 1)
  assert.equal(full.counts.objects, 1)
  assert.equal(full.counts.byKind.movie, 1)
  assert.equal(full.counts.unboundFiles, 0, '已绑定 IP 累计的物料不计未绑定文件')
  db.close()
})
