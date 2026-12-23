import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { DatabaseSync } from 'node:sqlite'
import type { Logger } from '../logging/logger.ts'
import { FFPROBE_MISSING_HINT } from './ffprobe.ts'
import { ProbeQueue, type ProbeTask } from './probe-queue.ts'

const execFileAsync = promisify(execFile)

export interface AudioTrackInfo {
  index: number
  codec: string
  channels: number | null
  language: string | null
  default: boolean
}

export interface SubtitleTrackInfo {
  index: number
  codec: string
  language: string | null
}

export interface VideoInfo {
  codec: string
  profile: string | null
  width: number | null
  height: number | null
  fps: number | null
  bitDepth: number | null
  hdr: boolean
}

export interface ProbeResult {
  container: string
  durationSeconds: number | null
  bitrate: number | null
  video: VideoInfo | null
  audioTracks: AudioTrackInfo[]
  subtitleTracks: SubtitleTrackInfo[]
}

interface RawStream {
  index?: number
  codec_type?: string
  codec_name?: string
  profile?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  bits_per_raw_sample?: string
  color_transfer?: string
  channels?: number
  tags?: { language?: string }
  disposition?: { default?: number }
  side_data_list?: { side_data_type?: string }[]
}

interface RawProbe {
  format?: { format_name?: string; duration?: string; bit_rate?: string }
  streams?: RawStream[]
}

const HDR_TRANSFERS = new Set(['smpte2084', 'arib-std-b67'])

function ratio(raw: string | undefined): number | null {
  if (!raw) return null
  const [a, b] = raw.split('/').map(Number)
  if (!a) return null
  const v = b ? a / b : a
  return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null
}

/** 把 ffprobe 原始输出归一成展示与分片要用的九类字段 */
export function normalizeProbe(raw: RawProbe): ProbeResult {
  const streams = raw.streams ?? []
  const videoStream = streams.find((s) => s.codec_type === 'video')
  const hdr =
    HDR_TRANSFERS.has(videoStream?.color_transfer ?? '') ||
    (videoStream?.side_data_list ?? []).some((d) => (d.side_data_type ?? '').includes('Dolby Vision'))

  const video: VideoInfo | null = videoStream
    ? {
        codec: videoStream.codec_name ?? 'unknown',
        profile: videoStream.profile ?? null,
        width: videoStream.width ?? null,
        height: videoStream.height ?? null,
        fps: ratio(videoStream.avg_frame_rate),
        bitDepth: videoStream.bits_per_raw_sample ? Number(videoStream.bits_per_raw_sample) : null,
        hdr,
      }
    : null

  return {
    container: raw.format?.format_name ?? 'unknown',
    durationSeconds: raw.format?.duration ? Number(raw.format.duration) : null,
    bitrate: raw.format?.bit_rate ? Number(raw.format.bit_rate) : null,
    video,
    audioTracks: streams
      .filter((s) => s.codec_type === 'audio')
      .map((s) => ({
        index: s.index ?? -1,
        codec: s.codec_name ?? 'unknown',
        channels: s.channels ?? null,
        language: s.tags?.language ?? null,
        default: s.disposition?.default === 1,
      })),
    subtitleTracks: streams
      .filter((s) => s.codec_type === 'subtitle')
      .map((s) => ({
        index: s.index ?? -1,
        codec: s.codec_name ?? 'unknown',
        language: s.tags?.language ?? null,
      })),
  }
}

/** 真跑一次 ffprobe；失败由调用方转成 `probe_state=failed` */
export async function probeFile(bin: string, absPath: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(
    bin,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', absPath],
    { maxBuffer: 8 * 1024 * 1024, windowsHide: true },
  )
  return normalizeProbe(JSON.parse(stdout) as RawProbe)
}

export interface ProbePendingOpts {
  root: string
  bin: string | null
  now?: number
  logger?: Pick<Logger, 'info' | 'warn'>
  concurrency?: number
  runProbe?: (absPath: string) => Promise<ProbeResult>
}

export interface ProbePendingResult {
  ok: number
  failed: number
}

/**
 * 探测所有 `pending` 行：成功写 `probe_json`，失败写 `probe_error`；
 * 全缺 ffprobe 时整批标失败并只留一条提示（`library/index.md:238`）。
 */
export async function probePending(db: DatabaseSync, opts: ProbePendingOpts): Promise<ProbePendingResult> {
  const rows = db
    .prepare("SELECT id, path, size_bytes FROM library_file WHERE probe_state = 'pending'")
    .all() as { id: string; path: string; size_bytes: number }[]

  if (rows.length === 0) return { ok: 0, failed: 0 }

  const now = opts.now ?? Date.now()
  if (!opts.bin && !opts.runProbe) {
    const mark = db.prepare("UPDATE library_file SET probe_state = 'failed', probe_error = ?, updated_at = ? WHERE id = ?")
    db.exec('BEGIN')
    try {
      for (const r of rows) mark.run(FFPROBE_MISSING_HINT, now, r.id)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
    opts.logger?.warn('ffprobe 不可用，待探测全部标失败', { count: rows.length, hint: FFPROBE_MISSING_HINT })
    return { ok: 0, failed: rows.length }
  }

  const runProbe = opts.runProbe ?? ((abs: string) => probeFile(opts.bin as string, abs))
  const okStmt = db.prepare(
    "UPDATE library_file SET probe_state = 'ok', probe_json = ?, probe_error = NULL, updated_at = ? WHERE id = ?",
  )
  const failStmt = db.prepare(
    "UPDATE library_file SET probe_state = 'failed', probe_json = NULL, probe_error = ?, updated_at = ? WHERE id = ?",
  )

  let ok = 0
  let failed = 0
  const queue = new ProbeQueue({
    concurrency: opts.concurrency ?? 2,
    run: async (task: ProbeTask) => {
      const abs = join(opts.root, ...task.relPath.split('/'))
      const result = await runProbe(abs)
      okStmt.run(JSON.stringify(result), now, task.id)
      ok += 1
    },
    onSettled: (_task, err) => {
      if (err) {
        failed += 1
        failStmt.run(err instanceof Error ? err.message : String(err), now, _task.id)
      }
    },
  })
  queue.enqueue(rows.map((r) => ({ id: r.id, relPath: r.path, size: r.size_bytes })))
  await queue.drain()

  opts.logger?.info('探测完成', { ok, failed, concurrency: queue.peakConcurrency })
  return { ok, failed }
}

/** 单条重试：先回到 pending，再只探这一条 */
export async function retryProbe(db: DatabaseSync, id: string, opts: ProbePendingOpts): Promise<ProbePendingResult> {
  db.prepare("UPDATE library_file SET probe_state = 'pending', probe_error = NULL WHERE id = ?").run(id)
  const rows = db.prepare('SELECT id, path, size_bytes FROM library_file WHERE id = ?').get(id) as
    | { id: string; path: string; size_bytes: number }
    | undefined
  if (!rows) return { ok: 0, failed: 0 }

  const runProbe = opts.runProbe ?? ((abs: string) => probeFile(opts.bin as string, abs))
  try {
    const abs = join(opts.root, ...rows.path.split('/'))
    const result = await runProbe(abs)
    db.prepare(
      "UPDATE library_file SET probe_state = 'ok', probe_json = ?, probe_error = NULL, updated_at = ? WHERE id = ?",
    ).run(JSON.stringify(result), opts.now ?? Date.now(), id)
    return { ok: 1, failed: 0 }
  } catch (err) {
    db.prepare(
      "UPDATE library_file SET probe_state = 'failed', probe_json = NULL, probe_error = ?, updated_at = ? WHERE id = ?",
    ).run(err instanceof Error ? err.message : String(err), opts.now ?? Date.now(), id)
    return { ok: 0, failed: 1 }
  }
}
