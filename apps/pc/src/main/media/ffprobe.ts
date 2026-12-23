import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

export const FFPROBE_MISSING_HINT =
  '未找到 ffprobe：请安装 FFmpeg，或用 KEEPER_FFPROBE 指定 ffprobe.exe 的路径（也可先跑 tools/bin/fetch-ffprobe.ps1）'

export interface ResolveOpts {
  env?: NodeJS.ProcessEnv
  repoRoot?: string
  exists?: (p: string) => boolean
  lookupPath?: (name: string) => string | null
}

function lookupOnPath(name: string): string | null {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [name], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const first = out
      .toString()
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)[0]
    return first ?? null
  } catch {
    return null
  }
}

/**
 * 解析顺序固定：`KEEPER_FFPROBE` > `tools/bin/win-x64/ffprobe.exe` > `PATH`。
 * 三级都找不到返回 null（调用方据此把探测整体标失败，不让扫描崩掉）。
 */
export function resolveFfprobe(opts: ResolveOpts = {}): string | null {
  const env = opts.env ?? process.env
  const exists = opts.exists ?? existsSync

  const override = env.KEEPER_FFPROBE
  if (override && exists(override)) return override

  const local = join(opts.repoRoot ?? process.cwd(), 'tools', 'bin', 'win-x64', 'ffprobe.exe')
  if (exists(local)) return local

  return (opts.lookupPath ?? lookupOnPath)('ffprobe')
}

/** `ffmpeg` 与 `ffprobe` 同一套三级查找，只是文件名不同 */
export function resolveFfmpeg(opts: ResolveOpts = {}): string | null {
  const env = opts.env ?? process.env
  const exists = opts.exists ?? existsSync

  const override = env.KEEPER_FFMPEG
  if (override && exists(override)) return override

  const local = join(opts.repoRoot ?? process.cwd(), 'tools', 'bin', 'win-x64', 'ffmpeg.exe')
  if (exists(local)) return local

  return (opts.lookupPath ?? lookupOnPath)('ffmpeg')
}

/** 取 `ffprobe -version` 的第一行；调用方只把它写日志，不参与判定 */
export function ffprobeVersionLine(bin: string): string | null {
  try {
    const out = execFileSync(bin, ['-version'], { stdio: ['ignore', 'pipe', 'ignore'] })
    return out.toString().split(/\r?\n/)[0]?.trim() ?? null
  } catch {
    return null
  }
}

/**
 * ffprobe 三级全缺时的降级：手上所有待探测行一律标 failed。
 * 索引照建、扫描照常结束——探测失败不能反过来阻塞入库。
 */
export function markPendingProbesFailed(db: DatabaseSync, now: number): number {
  const r = db
    .prepare("UPDATE library_file SET probe_state = 'failed', updated_at = ? WHERE probe_state = 'pending'")
    .run(now)
  return Number(r.changes)
}
