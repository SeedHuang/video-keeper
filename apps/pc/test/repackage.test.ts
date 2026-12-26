import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { insertPendingFile, matId } from '../src/main/library/identity.ts'
import { ImportService, type ImportTaskState } from '../src/main/library/import.ts'
import {
  RepackageService,
  buildRepackageArgs,
  needsAudioRepackage,
  repackageOutputExt,
  type FfmpegRunner,
  type RepackageProgress,
} from '../src/main/media/repackage.ts'

const E07_PROBE = {
  container: 'mp4',
  durationSeconds: 3720,
  audioTracks: [
    { index: 1, codec: 'eac3', channels: 6, language: 'eng', default: true },
    { index: 2, codec: 'eac3', channels: 6, language: 'eng', default: false },
  ],
  subtitleTracks: [],
}

const PLAYABLE_PROBE = {
  container: 'matroska',
  durationSeconds: 2600,
  audioTracks: [
    { index: 1, codec: 'dts', channels: 6, language: 'chi', default: true },
    { index: 2, codec: 'eac3', channels: 6, language: 'chi', default: false },
    { index: 3, codec: 'aac', channels: 6, language: 'chi', default: false },
  ],
  subtitleTracks: [],
}

const PACKAGED = 'packaged-aac-video'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-repack-'))
  ensureDatabases(join(root, 'data'))
  const libraryDb = new DatabaseSync(join(root, 'data', 'library.db'))
  const resource = join(root, 'resource')
  mkdirSync(resource, { recursive: true })
  const source = join(root, 'source')
  mkdirSync(source, { recursive: true })
  return { root, libraryDb, resource, source }
}

function seedVideo(
  db: DatabaseSync,
  resource: string,
  relPath: string,
  content: string,
  probe: unknown | null,
  opts: { packState?: string; hash?: string | null } = {},
): string {
  const abs = join(resource, ...relPath.split('/'))
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content)
  const ext = relPath.slice(relPath.lastIndexOf('.') + 1).toLowerCase()
  insertPendingFile(db, {
    relPath,
    kind: 'video',
    format: ext === 'mkv' ? 'MKV' : 'MP4',
    size: Buffer.byteLength(content),
    mtime: Math.floor(statSync(abs).mtimeMs),
    now: 1,
  })
  db.prepare(
    "UPDATE library_file SET probe_state = 'ok', probe_json = ?, pack_state = ?, hash = ? WHERE path = ?",
  ).run(probe === null ? null : JSON.stringify(probe), opts.packState ?? 'none', opts.hash ?? null, relPath)
  return abs
}

function rowOf(db: DatabaseSync, path: string) {
  return db.prepare('SELECT * FROM library_file WHERE path = ?').get(path) as Record<string, unknown> | undefined
}

function fakeFfmpeg(onCall?: (args: string[]) => void): FfmpegRunner {
  return async (args) => {
    onCall?.(args)
    const tmpPath = args[args.length - 1]
    writeFileSync(tmpPath, PACKAGED)
  }
}

test('TC-RP-01 只有「有音轨且没有任何可播音轨」才需要重封装', () => {
  assert.equal(needsAudioRepackage(E07_PROBE), true, 'E07 全 EAC3 → 需要重封装')
  assert.equal(needsAudioRepackage(PLAYABLE_PROBE), false, '九门 DTS+EAC3+AAC → 原片保留')
  assert.equal(
    needsAudioRepackage({ audioTracks: [{ index: 1, codec: 'mp3' }] }),
    false,
    '有 MP3 可播音轨 → 不重封装',
  )
  assert.equal(needsAudioRepackage({ audioTracks: [] }), false, '无音轨（静音视频）→ 不重封装')
  assert.equal(needsAudioRepackage({ audioTracks: null }), false, '无音轨字段 → 不重封装')
  assert.equal(needsAudioRepackage(null), false, '未探测 → 不重封装')
})

test('TC-RP-02 输出扩展名规则：mp4→mp4、mkv→mkv、其他→mkv', () => {
  assert.equal(repackageOutputExt('media/video/a.mp4'), 'mp4')
  assert.equal(repackageOutputExt('media/video/a.M4V'), 'mp4')
  assert.equal(repackageOutputExt('media/video/a.mkv'), 'mkv')
  assert.equal(repackageOutputExt('media/video/a.avi'), 'mkv')
  assert.equal(repackageOutputExt('media/video/a.mov'), 'mkv')
  assert.equal(repackageOutputExt('media/video/a.webm'), 'mkv')
})

test('TC-RP-03 重封装参数：原流全 copy，首条音轨转 AAC 192k 2ch 并设 default、清原音轨 default', () => {
  const mp4 = buildRepackageArgs({
    absPath: 'D:/media/E07.mp4',
    outExt: 'mp4',
    audioTrackCount: 2,
    tmpPath: 'D:/media/tmp-E07.mp4.new',
  })
  assert.deepEqual(mp4.slice(mp4.indexOf('-c'), mp4.indexOf('-c') + 2), ['-c', 'copy'])
  assert.ok(mp4.includes('-map'))
  assert.equal(mp4[mp4.indexOf('-map') + 1], '0:v?', 'mp4 保留视频并丢弃不兼容数据流')
  assert.equal(mp4.filter((v) => v === '-map').length, 4, '视频 / 首音轨 / 其余音轨 / 字幕')
  assert.equal(mp4[mp4.indexOf('-c:a:0') + 1], 'aac')
  assert.equal(mp4[mp4.indexOf('-b:a:0') + 1], '192k')
  assert.equal(mp4[mp4.indexOf('-ac:a:0') + 1], '2')
  assert.equal(mp4[mp4.indexOf('-disposition:a:0') + 1], 'default')
  assert.equal(mp4[mp4.indexOf('-disposition:a:1') + 1], '0')
  assert.equal(mp4[mp4.indexOf('-disposition:a:2') + 1], '0')
  assert.equal(mp4[mp4.length - 3], '-f')
  assert.equal(mp4[mp4.length - 2], 'mp4')
  assert.equal(mp4[mp4.length - 1], 'D:/media/tmp-E07.mp4.new')

  const mkv = buildRepackageArgs({
    absPath: 'D:/media/a.avi',
    outExt: 'mkv',
    audioTrackCount: 1,
    tmpPath: 'D:/media/tmp-a.mkv.new',
  })
  assert.equal(mkv[mkv.indexOf('-map') + 1], '0:a:0', 'mkv 把新 AAC 音轨映射到最前')
  assert.equal(mkv[mkv.length - 2], 'matroska')
  assert.equal(mkv[mkv.indexOf('-disposition:a:1') + 1], '0')
})

test('TC-RP-04 同扩展名重封装成功：原片删除、路径/id/绑定不变、hash 转 origin_hash、待重探', async () => {
  const { libraryDb, resource } = setup()
  try {
    const rel = 'media/video/E07.mp4'
    const abs = seedVideo(libraryDb, resource, rel, 'original-video-bytes', E07_PROBE, { hash: 'source-hash-1' })
    const id = matId(rel)
    libraryDb
      .prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip_e07', 'episode', 'episode', '幻视任务', 2026, '', 1)")
      .run()
    libraryDb.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, 'ip_e07', 'primary', 0)").run(id)

    let ffmpegCalls = 0
    const service = new RepackageService({
      libraryDb,
      ffmpegPath: 'fake-ffmpeg',
      runFfmpeg: fakeFfmpeg(() => {
        ffmpegCalls += 1
      }),
    })
    const result = await service.runPending(resource)
    assert.equal(result.queued, 1)
    assert.equal(result.repackaged, 1)
    assert.equal(result.renamed, 0)
    assert.equal(result.failed, 0)
    assert.equal(result.probeNeeded, true)
    assert.equal(ffmpegCalls, 1)

    assert.equal(readdirSync(join(resource, 'media', 'video')).join(','), 'E07.mp4', '原片备份与临时文件都已清掉')
    assert.equal(existsSync(abs), true)
    const row = rowOf(libraryDb, rel)
    assert.equal(row?.id, id, '同扩展名 id 不变')
    assert.equal(row?.format, 'MP4')
    assert.equal(row?.pack_state, 'done')
    assert.equal(row?.hash, null, '包装文件内容已变，hash 置空')
    assert.equal(row?.origin_hash, 'source-hash-1', '原始视频 hash 记入 origin_hash')
    assert.equal(row?.probe_state, 'pending', '新文件等待重新探测')
    assert.equal(row?.probe_json, null)
    assert.equal(Number(row?.size_bytes), Buffer.byteLength(PACKAGED))
    assert.equal(Number(row?.mtime), Math.floor(statSync(abs).mtimeMs), 'mtime 取整毫秒与扫描口径一致')
    const binding = libraryDb.prepare('SELECT ip_id FROM library_binding WHERE material_id = ?').get(id) as
      | { ip_id: string }
      | undefined
    assert.equal(binding?.ip_id, 'ip_e07', '绑定保持')

    const again = await service.runPending(resource)
    assert.equal(again.queued, 0, 'done 的行不再重复评估/重封装')
    assert.equal(again.repackaged, 0)
    assert.equal(ffmpegCalls, 1, '不会重复跑 ffmpeg')
  } finally {
    libraryDb.close()
  }
})

test('TC-RP-05 有可播放音轨或无音轨的视频跳过，原片不动', async () => {
  const { libraryDb, resource } = setup()
  try {
    seedVideo(libraryDb, resource, 'media/video/九门.E29.mkv', 'jm-original', PLAYABLE_PROBE)
    seedVideo(libraryDb, resource, 'media/video/silent.mp4', 'silent-original', {
      container: 'mp4',
      audioTracks: [],
    })
    let ffmpegCalls = 0
    const service = new RepackageService({
      libraryDb,
      ffmpegPath: 'fake-ffmpeg',
      runFfmpeg: fakeFfmpeg(() => {
        ffmpegCalls += 1
      }),
    })
    const result = await service.runPending(resource)
    assert.equal(result.skipped, 2)
    assert.equal(result.queued, 0)
    assert.equal(ffmpegCalls, 0)
    assert.equal(rowOf(libraryDb, 'media/video/九门.E29.mkv')?.pack_state, 'skip')
    assert.equal(rowOf(libraryDb, 'media/video/silent.mp4')?.pack_state, 'skip')
    assert.equal(existsSync(join(resource, 'media', 'video', '九门.E29.mkv')), true)
    assert.equal(existsSync(join(resource, 'media', 'video', 'silent.mp4')), true)
  } finally {
    libraryDb.close()
  }
})

test('TC-RP-06 ffmpeg 失败：保留原片、错误落库、下次可重试', async () => {
  const { libraryDb, resource } = setup()
  try {
    const rel = 'media/video/broken.mp4'
    seedVideo(libraryDb, resource, rel, 'original-broken', E07_PROBE, { hash: 'h-broken' })
    const service = new RepackageService({
      libraryDb,
      ffmpegPath: 'fake-ffmpeg',
      runFfmpeg: async (args) => {
        writeFileSync(args[args.length - 1] as string, 'partial')
        throw new Error('boom: encoder crashed')
      },
    })
    const result = await service.runPending(resource)
    assert.equal(result.failed, 1)
    assert.equal(result.repackaged, 0)
    const row = rowOf(libraryDb, rel)
    assert.equal(row?.pack_state, 'failed')
    assert.match(String(row?.pack_error), /boom/)
    assert.equal(readdirSync(join(resource, 'media', 'video')).join(','), 'broken.mp4', '临时输出已清理')
    assert.equal(existsSync(join(resource, 'media', 'video', 'broken.mp4')), true)
  } finally {
    libraryDb.close()
  }
})

test('TC-RP-07 异扩展名（avi→mkv）迁移路径/id/绑定，原文件删除', async () => {
  const { libraryDb, resource } = setup()
  try {
    const oldRel = 'media/video/movie.avi'
    const newRel = 'media/video/movie.mkv'
    seedVideo(libraryDb, resource, oldRel, 'avi-original', E07_PROBE, { hash: 'h-avi' })
    const oldId = matId(oldRel)
    const newId = matId(newRel)
    libraryDb
      .prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip_movie', 'movie', 'movie', '电影', 2020, '', 1)")
      .run()
    libraryDb.prepare("INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, 'ip_movie', 'primary', 0)").run(oldId)

    const service = new RepackageService({ libraryDb, ffmpegPath: 'fake-ffmpeg', runFfmpeg: fakeFfmpeg() })
    const result = await service.runPending(resource)
    assert.equal(result.repackaged, 1)
    assert.equal(result.renamed, 1)

    assert.deepEqual(readdirSync(join(resource, 'media', 'video')).sort(), ['movie.mkv'])
    assert.equal(rowOf(libraryDb, oldRel), undefined, '旧路径行已迁移')
    const row = rowOf(libraryDb, newRel)
    assert.equal(row?.id, newId)
    assert.equal(row?.format, 'MKV')
    assert.equal(row?.pack_state, 'done')
    assert.equal(row?.origin_hash, 'h-avi')
    assert.equal(row?.probe_state, 'pending')
    const binding = libraryDb.prepare('SELECT ip_id FROM library_binding WHERE material_id = ?').get(newId) as
      | { ip_id: string }
      | undefined
    assert.equal(binding?.ip_id, 'ip_movie', '绑定迁移到新 id')
    const stale = libraryDb.prepare('SELECT 1 AS x FROM library_binding WHERE material_id = ?').get(oldId)
    assert.equal(stale, undefined, '旧 id 绑定已移除')
  } finally {
    libraryDb.close()
  }
})

test('TC-RP-08 异扩展名目标已存在时自动加序号，不覆盖已有文件', async () => {
  const { libraryDb, resource } = setup()
  try {
    seedVideo(libraryDb, resource, 'media/video/clip.avi', 'avi-original', E07_PROBE, { hash: 'h-clip' })
    writeFileSync(join(resource, 'media', 'video', 'clip.mkv'), 'existing-mkv')
    const service = new RepackageService({ libraryDb, ffmpegPath: 'fake-ffmpeg', runFfmpeg: fakeFfmpeg() })
    const result = await service.runPending(resource)
    assert.equal(result.renamed, 1)
    assert.equal(existsSync(join(resource, 'media', 'video', 'clip.mkv')), true)
    assert.equal(rowOf(libraryDb, 'media/video/clip.mkv'), undefined, '已有文件不被登记替换')
    const row = rowOf(libraryDb, 'media/video/clip (2).mkv')
    assert.equal(row?.pack_state, 'done')
    assert.equal(row?.origin_hash, 'h-clip')
  } finally {
    libraryDb.close()
  }
})

test('TC-RP-09 中途退出恢复：packing 回 pending；备份+完整临时输出直接收尾；原片完整则重跑', async () => {
  const { libraryDb, resource } = setup()
  try {
    // 现场 A：原片已改名为备份、临时输出完整、DB 停在 packing（rename 之间崩溃）
    const relA = 'media/video/a.mp4'
    const absA = seedVideo(libraryDb, resource, relA, 'original-a', E07_PROBE, { packState: 'packing', hash: 'h-a' })
    writeFileSync(join(resource, 'media', 'video', `tmp-a.mp4.bak`), 'original-a')
    writeFileSync(join(resource, 'media', 'video', `tmp-a.mp4.new`), PACKAGED)
    rmSync(absA, { force: true })

    // 现场 B：备份与最终文件都在、DB 停在 packing（提交前崩溃）
    const relB = 'media/video/b.mp4'
    seedVideo(libraryDb, resource, relB, 'original-b', E07_PROBE, { packState: 'packing', hash: 'h-b' })
    const absB = join(resource, 'media', 'video', 'b.mp4')
    writeFileSync(absB, PACKAGED)
    writeFileSync(join(resource, 'media', 'video', 'tmp-b.mp4.bak'), 'original-b')

    // 现场 C：原片完整、残留半截临时输出（ffmpeg 中途被杀）
    const relC = 'media/video/c.mp4'
    seedVideo(libraryDb, resource, relC, 'original-c', E07_PROBE, { packState: 'packing', hash: 'h-c' })
    writeFileSync(join(resource, 'media', 'video', 'tmp-c.mp4.new'), 'half-written')

    const service = new RepackageService({ libraryDb, ffmpegPath: 'fake-ffmpeg', runFfmpeg: fakeFfmpeg() })
    assert.equal(service.recoverInterrupted(), 3, '三条 packing 全部回到 pending')
    assert.equal(rowOf(libraryDb, relA)?.pack_state, 'pending')

    const result = await service.runPending(resource)
    assert.equal(result.failed, 0)
    assert.equal(result.repackaged, 3)

    for (const [rel, abs, origin] of [
      [relA, absA, 'h-a'],
      [relB, absB, 'h-b'],
      [relC, join(resource, 'media', 'video', 'c.mp4'), 'h-c'],
    ] as const) {
      const row = rowOf(libraryDb, rel)
      assert.equal(row?.pack_state, 'done', `${rel} 续跑完成`)
      assert.equal(row?.origin_hash, origin)
      assert.equal(row?.probe_state, 'pending')
      assert.equal(existsSync(abs), true, `${rel} 最终文件存在`)
    }
    assert.deepEqual(readdirSync(join(resource, 'media', 'video')).sort(), ['a.mp4', 'b.mp4', 'c.mp4'], '临时/备份文件全部清理')
  } finally {
    libraryDb.close()
  }
})

test('TC-RP-10 导入：新增 repackaging 阶段；原始 hash 记入 origin_hash 后重复上传可跳过', async () => {
  const { libraryDb, resource, source } = setup()
  try {
    const video = join(source, 'E07.mp4')
    writeFileSync(video, Buffer.alloc(512, 9))
    const phases: string[] = []
    const repackPercents: number[] = []
    const service = new ImportService({
      libraryDb,
      resourceRoot: () => resource,
      probe: async () => {
        libraryDb.prepare("UPDATE library_file SET probe_state = 'ok', probe_json = ?, updated_at = 2").run(
          JSON.stringify(E07_PROBE),
        )
      },
      repackage: async (onProgress) => {
        onProgress?.({ path: 'media/video/E07.mp4', index: 1, total: 1, percent: 50, overallPercent: 50 })
        // 模拟重封装提交：hash → origin_hash，hash 置空
        libraryDb.prepare("UPDATE library_file SET origin_hash = hash, hash = NULL, pack_state = 'done'").run()
      },
    })
    service.onChange((task: ImportTaskState) => {
      if (phases[phases.length - 1] !== task.phase) phases.push(task.phase)
      if (task.phase === 'repackaging' && typeof task.repackPercent === 'number') repackPercents.push(task.repackPercent)
    })
    const done = await waitDone(service, service.enqueue([video]).id)
    assert.equal(done.phase, 'done')
    assert.equal(done.repackError, null)
    assert.deepEqual(phases, ['copying', 'indexing', 'probing', 'repackaging', 'done'])
    assert.ok(repackPercents.includes(0), '进入重封装阶段先报 0%')
    assert.ok(repackPercents.includes(50), '重封装中回报实时百分比')
    const row = rowOf(libraryDb, 'media/video/E07.mp4')
    assert.equal(row?.pack_state, 'done')
    assert.equal(row?.hash, null)
    assert.match(String(row?.origin_hash), /^[0-9a-f]{64}$/, 'origin_hash 为源文件 SHA-256')

    // 同一原始视频换个名字再次上传：库内 hash 已置空，但 origin_hash 命中 → 跳过
    const copy = join(source, 'E07-copy.mp4')
    writeFileSync(copy, Buffer.alloc(512, 9))
    const second = await waitDone(service, service.enqueue([copy]).id)
    assert.equal(second.files[0].status, 'skipped')
    assert.match(second.files[0].reason ?? '', /库里已有相同文件/)
    assert.equal(existsSync(join(resource, 'media', 'video', 'E07-copy.mp4')), false, '重复原片不再入库')
  } finally {
    libraryDb.close()
  }
})

test('TC-RP-11 导入：重封装阶段抛错只记 repackError，不改整批终态', async () => {
  const { libraryDb, resource, source } = setup()
  try {
    const video = join(source, 'x.mp4')
    writeFileSync(video, Buffer.alloc(64, 1))
    const service = new ImportService({
      libraryDb,
      resourceRoot: () => resource,
      repackage: async () => {
        throw new Error('disk full')
      },
    })
    const done = await waitDone(service, service.enqueue([video]).id)
    assert.equal(done.phase, 'done', '重封装失败不把整批标 failed')
    assert.equal(done.files[0].status, 'done')
    assert.match(done.repackError ?? '', /disk full/)
  } finally {
    libraryDb.close()
  }
})

test('TC-RP-12 重封装进度按 ffmpeg out_time / 总时长量化：0% → 50% → 100%', async () => {
  const { libraryDb, resource } = setup()
  try {
    const rel = 'media/video/progress.mp4'
    seedVideo(libraryDb, resource, rel, 'progress-original', E07_PROBE, { hash: 'h-progress' })
    const events: RepackageProgress[] = []
    const service = new RepackageService({
      libraryDb,
      ffmpegPath: 'fake-ffmpeg',
      runFfmpeg: async (args, onProgress) => {
        onProgress(1860) // E07_PROBE.durationSeconds = 3720 的一半
        writeFileSync(args[args.length - 1] as string, PACKAGED)
      },
    })
    const result = await service.runPending(resource, (progress) => events.push(progress))
    assert.equal(result.repackaged, 1)
    const mid = events.find((event) => event.percent === 50)
    assert.ok(mid, '应有 50% 的中间进度事件')
    assert.equal(mid?.path, rel)
    assert.equal(mid?.index, 1)
    assert.equal(mid?.total, 1)
    assert.equal(mid?.overallPercent, 50)
    assert.equal(events[0]?.percent, 0, '开始时先报 0%')
    assert.equal(events[events.length - 1]?.percent, 100, '完成后报 100%')
    assert.equal(events[events.length - 1]?.overallPercent, 100)
  } finally {
    libraryDb.close()
  }
})

function waitDone(service: ImportService, id: string): Promise<ImportTaskState> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const tick = () => {
      const task = service.get(id)
      if (task !== null && ['done', 'failed', 'canceled'].includes(task.phase)) return resolve(task)
      if (Date.now() - start > 5000) return reject(new Error('import timeout'))
      setTimeout(tick, 10)
    }
    tick()
  })
}
