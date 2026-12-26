import { spawn } from 'node:child_process'
import { existsSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { VIDEO_FORMATS } from '../library/format.ts'
import { matId } from '../library/identity.ts'
import type { Logger } from '../logging/logger.ts'
import { fileHash } from '../sync/hash.ts'
import { isPlayableAudio, type RawAudioTrack } from './playback.ts'

export const FFMPEG_MISSING_HINT = '未找到 ffmpeg：请安装 FFmpeg，或用 KEEPER_FFMPEG 指定 ffmpeg.exe 的路径'

export interface ProbeLike {
  durationSeconds?: number | null
  audioTracks?: (RawAudioTrack | null | undefined)[] | null
}

/**
 * 只有「有音轨、但没有任何 Chromium 可直接解码的音轨」的视频才需要重封装加 AAC 轨。
 * 无音轨（静音视频）与已有任一可播音轨（AAC/MP3/OPUS/VORBIS/FLAC/PCM）的视频都不处理。
 */
export function needsAudioRepackage(probe: ProbeLike | null | undefined): boolean {
  if (probe === null || probe === undefined || !Array.isArray(probe.audioTracks)) return false
  const tracks = probe.audioTracks.filter(
    (track): track is RawAudioTrack => track !== null && track !== undefined && typeof track === 'object',
  )
  if (tracks.length === 0) return false
  return !tracks.some((track) => isPlayableAudio(typeof track.codec === 'string' ? track.codec : null))
}

export type RepackageExt = 'mp4' | 'mkv'

/** 输出容器规则：mp4/m4v → mp4，mkv → mkv，其余 → mkv */
export function repackageOutputExt(relPath: string): RepackageExt {
  const ext = extname(relPath).replace(/^\./, '').toLowerCase()
  if (ext === 'mp4' || ext === 'm4v') return 'mp4'
  if (ext === 'mkv') return 'mkv'
  return 'mkv'
}

export interface RepackageArgsInput {
  absPath: string
  outExt: RepackageExt
  audioTrackCount: number
  tmpPath: string
}

/**
 * 重封装参数：原视频 / 原音轨 / 字幕全部 `-c copy` 保留，
 * 只把第一条音轨转成 AAC 立体声 192k 并设 default、排到音轨最前；其余原音轨清掉 default。
 */
export function buildRepackageArgs(input: RepackageArgsInput): string[] {
  const count = Math.max(1, Math.floor(input.audioTrackCount))
  const dispositions = ['-disposition:a:0', 'default']
  for (let index = 1; index <= count; index += 1) dispositions.push(`-disposition:a:${index}`, '0')
  const maps =
    input.outExt === 'mp4'
      ? ['-map', '0:v?', '-map', '0:a:0', '-map', '0:a?', '-map', '0:s?']
      : ['-map', '0:a:0', '-map', '0:v?', '-map', '0:a?', '-map', '0:s?', '-map', '0:t?']
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    input.absPath,
    ...maps,
    '-c',
    'copy',
    '-c:a:0',
    'aac',
    '-b:a:0',
    '192k',
    '-ac:a:0',
    '2',
    ...dispositions,
    '-map_metadata',
    '0',
    '-map_chapters',
    '0',
    '-progress',
    'pipe:1',
    '-nostats',
    '-f',
    input.outExt === 'mp4' ? 'mp4' : 'matroska',
    input.tmpPath,
  ]
}

export type FfmpegRunner = (args: string[], onProgress: (seconds: number) => void) => Promise<void>

function parseOutTime(line: string): number | null {
  if (!line.startsWith('out_time=')) return null
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(line.slice('out_time='.length).trim())
  if (match === null) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

function spawnFfmpeg(ffmpegPath: string): FfmpegRunner {
  return (args, onProgress) =>
    new Promise<void>((resolve, reject) => {
      const proc = spawn(ffmpegPath, args, { windowsHide: true })
      let stderr = ''
      let stdoutBuffer = ''
      proc.stdout?.on('data', (chunk: Buffer | string) => {
        stdoutBuffer += chunk.toString()
        let index = stdoutBuffer.indexOf('\n')
        while (index >= 0) {
          const line = stdoutBuffer.slice(0, index).trim()
          stdoutBuffer = stdoutBuffer.slice(index + 1)
          index = stdoutBuffer.indexOf('\n')
          const seconds = parseOutTime(line)
          if (seconds !== null) onProgress(seconds)
        }
      })
      proc.stderr?.on('data', (chunk: Buffer | string) => {
        stderr += chunk.toString()
        if (stderr.length > 4000) stderr = stderr.slice(-4000)
      })
      proc.on('error', (err) => reject(new Error(`ffmpeg 启动失败：${err.message}`)))
      proc.on('close', (code) => {
        if (code === 0) {
          resolve()
          return
        }
        const lastLine = stderr.trim().split(/\r?\n/).filter((line) => line !== '').pop() ?? ''
        reject(new Error(lastLine !== '' ? lastLine : `ffmpeg 退出码 ${String(code)}`))
      })
    })
}

function parseProbe(json: string | null): ProbeLike | null {
  if (typeof json !== 'string' || json === '') return null
  try {
    const value = JSON.parse(json) as unknown
    return value !== null && typeof value === 'object' ? (value as ProbeLike) : null
  } catch {
    return null
  }
}

interface FileRow {
  id: string
  path: string
  format: string
  hash: string | null
  origin_hash: string | null
  probe_json: string | null
  pack_state: string
}

export interface RepackageRunResult {
  /** 本次评估为需要重封装的条数 */
  queued: number
  /** 评估为有可播音轨、跳过的条数 */
  skipped: number
  /** 成功重封装的条数 */
  repackaged: number
  /** 重封装失败、保留原片的条数 */
  failed: number
  /** 输出扩展名变化导致 path / id / 绑定迁移的条数 */
  renamed: number
  /** 是否产生了需要重新探测的新文件 */
  probeNeeded: boolean
}

export interface RepackageProgress {
  /** 当前正在重封装的文件（相对资源根路径） */
  path: string
  /** 当前是第几个（1 起） */
  index: number
  /** 本批待重封装总数 */
  total: number
  /** 当前文件进度 0-100 */
  percent: number
  /** 整批进度 0-100 */
  overallPercent: number
}

export type RepackageProgressListener = (progress: RepackageProgress) => void

interface PackOutcome {
  status: 'done' | 'failed' | 'skipped'
  renamed: boolean
}

export interface RepackageServiceOptions {
  libraryDb: DatabaseSync
  ffmpegPath: string | null
  hashFile?: (absPath: string) => Promise<string>
  runFfmpeg?: FfmpegRunner
  now?: () => number
  logger?: Pick<Logger, 'info' | 'warn'>
}

/**
 * 入库音频治理：对「没有任何 Chromium 可解码音轨」的视频，
 * 暂存原片 → ffmpeg 重封装（保留全部原流 + 新增一条首轨 AAC 192k default）→
 * 替换为包装文件 → 删除原片备份 → 入库指向新文件（同扩展名路径/id 不变，异扩展名迁移路径/id/绑定）。
 * 状态落库（none/skip/pending/packing/done/failed），中途退出下次启动自动续跑。
 */
export class RepackageService {
  private readonly libraryDb: DatabaseSync
  private readonly ffmpegPath: string | null
  private readonly hashFile: (absPath: string) => Promise<string>
  private readonly runFfmpeg: FfmpegRunner
  private readonly now: () => number
  private readonly logger: Pick<Logger, 'info' | 'warn'> | undefined
  private chain: Promise<void> = Promise.resolve()

  constructor(options: RepackageServiceOptions) {
    this.libraryDb = options.libraryDb
    this.ffmpegPath = options.ffmpegPath
    this.hashFile = options.hashFile ?? ((absPath) => fileHash(absPath))
    this.runFfmpeg = options.runFfmpeg ?? spawnFfmpeg(options.ffmpegPath ?? '')
    this.now = options.now ?? (() => Date.now())
    this.logger = options.logger
  }

  /** 启动时调用：上次停在 packing 的行回到 pending，后续自动续跑（含崩溃现场恢复） */
  recoverInterrupted(): number {
    const r = this.libraryDb
      .prepare(
        `UPDATE library_file SET pack_state = 'pending', pack_error = NULL, updated_at = ?
         WHERE kind = 'video' AND state <> 'missing' AND pack_state = 'packing'`,
      )
      .run(this.now())
    return Number(r.changes)
  }

  /** 串行执行：评估未判定的行 → 处理所有 pending 行；进度经 onProgress 回报 */
  runPending(root: string, onProgress?: RepackageProgressListener): Promise<RepackageRunResult> {
    const run = this.chain.then(() => this.runPendingInner(root, onProgress))
    this.chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async runPendingInner(
    root: string,
    onProgress?: RepackageProgressListener,
  ): Promise<RepackageRunResult> {
    const evaluated = this.evaluate(root)
    const result: RepackageRunResult = {
      queued: evaluated.queued,
      skipped: evaluated.skipped,
      repackaged: 0,
      failed: 0,
      renamed: 0,
      probeNeeded: false,
    }
    this.cleanupStaleBackups(root)
    const pending = this.libraryDb
      .prepare(
        `SELECT id, path, format, hash, origin_hash, probe_json, pack_state FROM library_file
         WHERE kind = 'video' AND state <> 'missing' AND pack_state = 'pending' ORDER BY path`,
      )
      .all() as unknown as FileRow[]
    const total = pending.length
    for (let index = 0; index < pending.length; index += 1) {
      const item = pending[index] as FileRow
      const row = this.readRow(item.id)
      if (row === null || row.pack_state !== 'pending') continue
      const report = (percent: number): void => {
        const clamped = Math.max(0, Math.min(100, Math.round(percent)))
        onProgress?.({
          path: row.path,
          index: index + 1,
          total,
          percent: clamped,
          overallPercent: Math.floor((index + clamped / 100) / total * 100),
        })
      }
      report(0)
      const outcome = await this.packOne(root, row, (percent) => report(Math.min(99, percent)))
      report(100)
      if (outcome.status === 'done') {
        result.repackaged += 1
        result.probeNeeded = true
        if (outcome.renamed) result.renamed += 1
      } else if (outcome.status === 'failed') {
        result.failed += 1
      }
    }
    if (result.queued > 0 || result.repackaged > 0 || result.failed > 0) {
      this.logger?.info('重封装批次结束', { ...result })
    }
    return result
  }

  private readRow(id: string): FileRow | null {
    const row = this.libraryDb
      .prepare('SELECT id, path, format, hash, origin_hash, probe_json, pack_state FROM library_file WHERE id = ?')
      .get(id) as unknown as FileRow | undefined
    return row ?? null
  }

  /** 对尚未判定（pack_state=none）且探测成功的视频行评估是否需要重封装 */
  private evaluate(root: string): { queued: number; skipped: number } {
    const rows = this.libraryDb
      .prepare(
        `SELECT id, path, probe_json FROM library_file
         WHERE kind = 'video' AND state <> 'missing' AND probe_state = 'ok' AND pack_state = 'none'`,
      )
      .all() as unknown as { id: string; path: string; probe_json: string | null }[]
    const setQueued = this.libraryDb.prepare(
      "UPDATE library_file SET pack_state = 'pending', pack_error = NULL, updated_at = ? WHERE id = ?",
    )
    const setSkipped = this.libraryDb.prepare(
      "UPDATE library_file SET pack_state = 'skip', pack_error = NULL, updated_at = ? WHERE id = ?",
    )
    const now = this.now()
    let queued = 0
    let skipped = 0
    for (const row of rows) {
      const abs = join(root, ...row.path.split('/'))
      if (!existsSync(abs)) continue
      const probe = parseProbe(row.probe_json)
      if (probe === null) continue
      if (needsAudioRepackage(probe)) {
        setQueued.run(now, row.id)
        queued += 1
      } else {
        setSkipped.run(now, row.id)
        skipped += 1
      }
    }
    return { queued, skipped }
  }

  /** 已完成行残留的临时备份（提交后崩溃未删或删失败）在启动时清掉，避免占磁盘 */
  private cleanupStaleBackups(root: string): void {
    const rows = this.libraryDb
      .prepare("SELECT path FROM library_file WHERE kind = 'video' AND state <> 'missing' AND pack_state = 'done'")
      .all() as unknown as { path: string }[]
    for (const row of rows) {
      const abs = join(root, ...row.path.split('/'))
      if (!existsSync(abs)) continue
      const backup = join(dirname(abs), `tmp-${basename(abs)}.bak`)
      if (!existsSync(backup)) continue
      try {
        rmSync(backup, { force: true })
      } catch (err) {
        this.logger?.warn('清理重封装备份失败', { path: row.path, error: String(err) })
      }
    }
  }

  /** 异扩展名时在磁盘与库里同时找不冲突的最终文件名 */
  private chooseFinalBase(relPath: string, dir: string, stem: string, outExt: RepackageExt): string {
    const slash = relPath.lastIndexOf('/')
    const relDir = slash >= 0 ? relPath.slice(0, slash + 1) : ''
    const existsRow = this.libraryDb.prepare('SELECT 1 AS x FROM library_file WHERE path = ? LIMIT 1')
    for (let index = 1; index <= 99; index += 1) {
      const name = index === 1 ? `${stem}.${outExt}` : `${stem} (${index}).${outExt}`
      if (existsSync(join(dir, name))) continue
      if (existsRow.get(`${relDir}${name}`) !== undefined) continue
      return name
    }
    return `${stem} (${this.now()}).${outExt}`
  }

  private async packOne(
    root: string,
    row: FileRow,
    onPercent?: (percent: number) => void,
  ): Promise<PackOutcome> {
    const absPath = join(root, ...row.path.split('/'))
    const dir = dirname(absPath)
    const ext = extname(absPath)
    const stem = basename(absPath, ext)
    const outExt = repackageOutputExt(row.path)
    const sameExt = ext.toLowerCase() === `.${outExt}`

    const markFailed = (message: string): PackOutcome => {
      this.libraryDb
        .prepare("UPDATE library_file SET pack_state = 'failed', pack_error = ?, updated_at = ? WHERE id = ?")
        .run(message, this.now(), row.id)
      this.logger?.warn('重封装失败', { path: row.path, error: message })
      return { status: 'failed', renamed: false }
    }

    // 1) 确定最终文件名：同扩展名保持原路径；异扩展名优先从崩溃残留的备份名还原，否则挑不冲突的新名
    let finalBase: string | null = null
    let hasBackup = false
    if (sameExt) {
      finalBase = basename(absPath)
      hasBackup = existsSync(join(dir, `tmp-${finalBase}.bak`))
    } else {
      for (let index = 1; index <= 99; index += 1) {
        const name = index === 1 ? `${stem}.${outExt}` : `${stem} (${index}).${outExt}`
        if (existsSync(join(dir, `tmp-${name}.bak`))) {
          finalBase = name
          hasBackup = true
          break
        }
      }
      if (finalBase === null) finalBase = this.chooseFinalBase(row.path, dir, stem, outExt)
    }
    const finalAbs = join(dir, finalBase)
    const backupAbs = join(dir, `tmp-${finalBase}.bak`)
    const tmpPath = join(dir, `tmp-${finalBase}.new`)
    const slash = row.path.lastIndexOf('/')
    const newRel = finalBase === basename(absPath) ? row.path : `${slash >= 0 ? row.path.slice(0, slash + 1) : ''}${finalBase}`

    // 2) 原始视频 hash：已记录（导入时算过或上次流程写过）直接复用，存量库行在这里补算
    let originHash = row.origin_hash ?? row.hash
    if (originHash === null) {
      const hashSource = existsSync(absPath)
        ? absPath
        : hasBackup && existsSync(backupAbs)
          ? backupAbs
          : existsSync(finalAbs)
            ? finalAbs
            : null
      if (hashSource === null) return markFailed('原文件不存在，无法计算原始哈希')
      try {
        originHash = await this.hashFile(hashSource)
      } catch (err) {
        return markFailed(`计算原始哈希失败：${(err as Error).message}`)
      }
    }

    this.libraryDb
      .prepare(
        "UPDATE library_file SET pack_state = 'packing', origin_hash = ?, pack_error = NULL, updated_at = ? WHERE id = ?",
      )
      .run(originHash, this.now(), row.id)

    // 3) 崩溃现场恢复：备份存在说明已进入替换阶段
    if (hasBackup && existsSync(backupAbs)) {
      if (existsSync(finalAbs)) {
        // 替换已完成，只差 DB 提交与删备份
        try {
          rmSync(tmpPath, { force: true })
        } catch {
          // 临时文件清理失败不影响提交
        }
        return this.commitPack(row, finalAbs, newRel, outExt, originHash, backupAbs)
      }
      try {
        const tmpSize = existsSync(tmpPath) ? statSync(tmpPath).size : 0
        if (tmpSize > 0) {
          // ffmpeg 已产出完整输出，只差 tmp → 最终文件的 rename
          renameSync(tmpPath, finalAbs)
          return this.commitPack(row, finalAbs, newRel, outExt, originHash, backupAbs)
        }
      } catch (err) {
        return markFailed(`恢复重封装失败：${(err as Error).message}`)
      }
      // 输出不完整或缺失：还原原片后重跑
      try {
        if (!existsSync(absPath)) renameSync(backupAbs, absPath)
        else rmSync(backupAbs, { force: true })
      } catch (err) {
        return markFailed(`恢复原文件失败：${(err as Error).message}`)
      }
      try {
        rmSync(tmpPath, { force: true })
      } catch {
        // 忽略清理失败
      }
    }

    // 4) 正常重封装
    if (!existsSync(absPath)) return markFailed('原文件不存在')
    if (this.ffmpegPath === null || this.ffmpegPath === '') return markFailed(FFMPEG_MISSING_HINT)
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      // ffmpeg 会覆盖写，清理失败不阻断
    }
    const probe = parseProbe(row.probe_json)
    const audioTrackCount =
      probe !== null && Array.isArray(probe.audioTracks) && probe.audioTracks.length > 0 ? probe.audioTracks.length : 1
    const args = buildRepackageArgs({ absPath, outExt, audioTrackCount, tmpPath })
    this.logger?.info('开始重封装', { path: row.path, outExt, audioTrackCount })
    const duration = probe?.durationSeconds
    try {
      await this.runFfmpeg(args, (seconds) => {
        if (typeof duration === 'number' && duration > 0 && seconds > 0) {
          onPercent?.(Math.min(99, (seconds / duration) * 100))
        }
      })
    } catch (err) {
      try {
        rmSync(tmpPath, { force: true })
      } catch {
        // 忽略清理失败
      }
      return markFailed((err as Error).message)
    }
    if (!existsSync(tmpPath) || statSync(tmpPath).size === 0) {
      try {
        rmSync(tmpPath, { force: true })
      } catch {
        // 忽略清理失败
      }
      return markFailed('重封装未产生输出文件')
    }

    // 5) 原片暂存为备份（tmp- 前缀，扫描器忽略）→ 新包装文件就位
    try {
      renameSync(absPath, backupAbs)
    } catch (err) {
      try {
        rmSync(tmpPath, { force: true })
      } catch {
        // 忽略清理失败
      }
      return markFailed(`暂存原文件失败：${(err as Error).message}`)
    }
    try {
      renameSync(tmpPath, finalAbs)
    } catch (err) {
      try {
        renameSync(backupAbs, absPath)
      } catch {
        // 还原失败保留备份，下次启动恢复
      }
      try {
        rmSync(tmpPath, { force: true })
      } catch {
        // 忽略清理失败
      }
      return markFailed(`替换包装文件失败：${(err as Error).message}`)
    }
    return this.commitPack(row, finalAbs, newRel, outExt, originHash, backupAbs)
  }

  private commitPack(
    row: FileRow,
    finalAbs: string,
    newRel: string,
    outExt: RepackageExt,
    originHash: string,
    backupAbs: string,
  ): PackOutcome {
    const db = this.libraryDb
    try {
      const st = statSync(finalAbs)
      const mtime = Math.floor(st.mtimeMs)
      const format = VIDEO_FORMATS[outExt] ?? outExt.toUpperCase()
      const now = this.now()
      const newId = newRel === row.path ? row.id : matId(newRel)
      db.exec('BEGIN')
      try {
        if (newId !== row.id) {
          // 异扩展名崩溃窗口：新路径可能已被扫描成新行，提交时以原行（带 origin_hash）为准
          db.prepare(
            'DELETE FROM library_binding WHERE material_id IN (SELECT id FROM library_file WHERE path = ? AND id <> ?)',
          ).run(newRel, row.id)
          db.prepare('DELETE FROM library_file WHERE path = ? AND id <> ?').run(newRel, row.id)
        }
        db.prepare(
          `UPDATE library_file SET
             id = ?, path = ?, format = ?, size_bytes = ?, mtime = ?,
             hash = NULL, origin_hash = ?, probe_state = 'pending', probe_json = NULL, probe_error = NULL,
             pack_state = 'done', pack_error = NULL, state = 'usable', updated_at = ?
           WHERE id = ?`,
        ).run(newId, newRel, format, st.size, mtime, originHash, now, row.id)
        if (newId !== row.id) {
          db.prepare('UPDATE library_binding SET material_id = ? WHERE material_id = ?').run(newId, row.id)
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      try {
        if (existsSync(backupAbs)) rmSync(backupAbs, { force: true })
      } catch (err) {
        this.logger?.warn('删除原片备份失败', { path: newRel, error: String(err) })
      }
      this.logger?.info('重封装完成', { path: newRel, originHash, size: st.size, renamed: newRel !== row.path })
      return { status: 'done', renamed: newRel !== row.path }
    } catch (err) {
      // 文件已替换但 DB 提交失败：保持 packing，下次启动 recoverInterrupted → 恢复分支直接提交
      this.logger?.warn('重封装提交失败，保留现场待恢复', { path: row.path, error: String(err) })
      return { status: 'failed', renamed: false }
    }
  }
}
