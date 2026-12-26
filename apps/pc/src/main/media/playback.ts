import { createHash } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Logger } from '../logging/logger.ts'

/** Chromium 内置播放器能直接解码的音频编码 */
export const PLAYABLE_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_s24le'])

export function isPlayableAudio(codec: string | null | undefined): boolean {
  return typeof codec === 'string' && PLAYABLE_AUDIO.has(codec.toLowerCase())
}

export interface RawAudioTrack {
  index?: number | null
  codec?: string | null
  channels?: number | null
  language?: string | null
  default?: boolean | null
}

export interface PlaybackProbe {
  container?: string | null
  durationSeconds?: number | null
  audioTracks?: RawAudioTrack[] | null
}

export interface AudioTrackInfo {
  /** ffprobe 里的绝对流序号（用于 ffmpeg -map 0:<index>） */
  index: number
  codec: string
  channels: number | null
  language: string | null
  default: boolean
  supported: boolean
}

export function audioTracksOf(probe: PlaybackProbe | null | undefined): AudioTrackInfo[] {
  if (probe === null || probe === undefined || !Array.isArray(probe.audioTracks)) return []
  return probe.audioTracks.map((track, ordinal) => {
    const codec = typeof track.codec === 'string' && track.codec !== '' ? track.codec.toLowerCase() : 'unknown'
    return {
      index: typeof track.index === 'number' && track.index >= 0 ? track.index : ordinal,
      codec,
      channels: typeof track.channels === 'number' && track.channels > 0 ? track.channels : null,
      language: typeof track.language === 'string' && track.language !== '' ? track.language : null,
      default: track.default === true,
      supported: isPlayableAudio(codec),
    }
  })
}

/** 默认选第一条能直接解码的音轨；都解不了则退回第一条（交给播放器转 AAC） */
export function defaultAudioTrack(tracks: AudioTrackInfo[]): AudioTrackInfo | null {
  if (tracks.length === 0) return null
  return tracks.find((track) => track.supported) ?? tracks[0] ?? null
}

/** 第一条音轨不被 Chromium 支持时需要走外部音轨（可切换内置音轨） */
export function needsAudioTrackSwitch(tracks: AudioTrackInfo[]): boolean {
  const first = tracks[0]
  return first !== undefined && !first.supported
}

/** 音频缓存键：源文件 + 音轨序号 + 编码 + 是否转码，源文件或规则变化自动失效 */
export function audioCacheKey(input: {
  path: string
  size: number
  mtime: number
  trackIndex: number
  codec: string
  copy: boolean
}): string {
  return createHash('sha1')
    .update(`v1|${input.path}|${input.size}|${Math.round(input.mtime)}|${input.trackIndex}|${input.codec}|${input.copy ? 'copy' : 'aac'}`)
    .digest('hex')
    .slice(0, 24)
}

export interface AudioTrackStatus {
  state: 'preparing' | 'ready' | 'failed'
  key: string
  url?: string
  progress: number
  error?: string
}

interface Job {
  state: 'preparing' | 'ready' | 'failed'
  progress: number
  error?: string
  proc?: ChildProcess
}

function parseProgressTime(value: string): number {
  // out_time=HH:MM:SS.micro
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value.trim())
  if (match === null) return 0
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

/**
 * 音轨缓存：Chromium 不支持 DTS/AC-3/E-AC-3 软件解码，也没暴露内置音轨切换 API。
 * 这里用 ffmpeg 只提取选中的那条音轨（AAC 原样拷贝，其余转 AAC 立体声）缓存成 m4a，
 * 播放时原视频静音播放 + 独立 audio 元素同步，避免复制整份大体积视频。
 */
export class AudioTrackPreparer {
  private readonly cacheDir: string
  private readonly ffmpegPath: string | null
  private readonly logger: Pick<Logger, 'warn'> | undefined
  private readonly jobs = new Map<string, Job>()

  constructor(options: { cacheDir: string; ffmpegPath?: string | null; logger?: Pick<Logger, 'warn'> }) {
    this.cacheDir = options.cacheDir
    this.ffmpegPath = options.ffmpegPath ?? null
    this.logger = options.logger
  }

  filePathOf(key: string): string {
    return join(this.cacheDir, `${key}.m4a`)
  }

  ensure(input: {
    key: string
    absPath: string
    streamIndex: number
    codec: string
    durationSeconds: number | null
  }): AudioTrackStatus {
    const { key } = input
    const copy = input.codec === 'aac'
    const finalPath = this.filePathOf(key)
    if (existsSync(finalPath)) {
      this.jobs.set(key, { state: 'ready', progress: 100 })
      return { state: 'ready', key, url: `/api/media/audio-file?key=${key}`, progress: 100 }
    }
    const existing = this.jobs.get(key)
    if (existing !== undefined) {
      if (existing.state === 'preparing') return this.statusOf(key, existing)
      if (existing.state === 'ready' && existsSync(finalPath)) return this.statusOf(key, existing)
      // 缓存文件被外部清理或上次失败：重新准备
      this.jobs.delete(key)
    }

    if (this.ffmpegPath === null || this.ffmpegPath === '') {
      return { state: 'failed', key, progress: 0, error: '未找到 ffmpeg，无法准备音轨' }
    }
    try {
      mkdirSync(this.cacheDir, { recursive: true })
    } catch (err) {
      this.logger?.warn('音轨缓存目录创建失败', { error: String(err) })
      return { state: 'failed', key, progress: 0, error: '音轨缓存目录不可写' }
    }

    const tmpPath = join(this.cacheDir, `${key}.part.m4a`)
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      // 忽略清理失败，ffmpeg 会覆盖写
    }

    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      input.absPath,
      '-vn',
      '-sn',
      '-dn',
      '-map',
      `0:${input.streamIndex}`,
      ...(copy ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k', '-ac', '2']),
      '-movflags',
      '+faststart',
      '-progress',
      'pipe:1',
      '-nostats',
      '-f',
      'mp4',
      tmpPath,
    ]
    const job: Job = { state: 'preparing', progress: 0 }
    this.jobs.set(key, job)
    let stderr = ''
    let proc: ChildProcess
    try {
      proc = spawn(this.ffmpegPath, args, { windowsHide: true })
    } catch (err) {
      const failed: Job = { state: 'failed', progress: 0, error: `启动 ffmpeg 失败：${String(err)}` }
      this.jobs.set(key, failed)
      return this.statusOf(key, failed)
    }
    job.proc = proc
    this.logger?.warn('开始准备音轨', {
      key,
      source: input.absPath,
      streamIndex: input.streamIndex,
      codec: input.codec,
      mode: copy ? 'copy' : 'aac',
    })

    let stdoutBuffer = ''
    proc.stdout?.on('data', (chunk: Buffer | string) => {
      stdoutBuffer += chunk.toString()
      let index = stdoutBuffer.indexOf('\n')
      while (index >= 0) {
        const line = stdoutBuffer.slice(0, index).trim()
        stdoutBuffer = stdoutBuffer.slice(index + 1)
        index = stdoutBuffer.indexOf('\n')
        if (!line.startsWith('out_time=')) continue
        const seconds = parseProgressTime(line.slice('out_time='.length))
        const duration = input.durationSeconds
        if (duration !== null && duration > 0) {
          job.progress = Math.max(job.progress, Math.min(99, Math.floor((seconds / duration) * 100)))
        } else {
          job.progress = Math.max(job.progress, 1)
        }
      }
    })
    proc.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString()
      if (stderr.length > 4000) stderr = stderr.slice(-4000)
    })

    const fail = (error: string) => {
      try {
        rmSync(tmpPath, { force: true })
      } catch {
        // 清理失败不影响状态记录
      }
      this.jobs.set(key, { state: 'failed', progress: job.progress, error })
      this.logger?.warn('准备音轨失败', { key, error })
    }

    proc.on('error', (err) => fail(`ffmpeg 启动失败：${err.message}`))
    proc.on('close', (code) => {
      if (job.state !== 'preparing') return
      if (code !== 0) {
        const lastLine = stderr.trim().split(/\r?\n/).filter((line) => line !== '').pop() ?? ''
        fail(lastLine !== '' ? lastLine : `ffmpeg 退出码 ${String(code)}`)
        return
      }
      try {
        if (!existsSync(tmpPath) || statSync(tmpPath).size === 0) {
          fail('ffmpeg 未产生音频输出')
          return
        }
        if (existsSync(finalPath)) rmSync(finalPath, { force: true })
        renameSync(tmpPath, finalPath)
        this.jobs.set(key, { state: 'ready', progress: 100 })
        this.logger?.warn('音轨准备完成', { key, size: statSync(finalPath).size })
      } catch (err) {
        fail(`保存音轨失败：${String(err)}`)
      }
    })

    return this.statusOf(key, job)
  }

  private statusOf(key: string, job: Job): AudioTrackStatus {
    if (job.state === 'ready') {
      return { state: 'ready', key, url: `/api/media/audio-file?key=${key}`, progress: 100 }
    }
    if (job.state === 'failed') {
      return { state: 'failed', key, progress: job.progress, error: job.error ?? '音轨准备失败' }
    }
    return { state: 'preparing', key, progress: job.progress }
  }
}
