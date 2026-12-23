import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const THUMB_MAX_BYTES = 200 * 1024

export class ThumbError extends Error {
  readonly code: 'E_THUMB_UNAVAILABLE' | 'E_THUMB_FAILED'

  constructor(code: 'E_THUMB_UNAVAILABLE' | 'E_THUMB_FAILED', message: string) {
    super(message)
    this.name = 'ThumbError'
    this.code = code
  }
}

export interface ThumbOpts {
  /** `%USERPROFILE%\.video-keeper\cache\thumbs` */
  cacheDir: string
  ffmpeg: string | null
  /** 单测注入：给 (outPath, quality) 让它写一张假图 */
  render?: (outPath: string, quality: number) => Promise<void>
}

export function thumbPath(cacheDir: string, materialId: string): string {
  return join(cacheDir, `${materialId}.jpg`)
}

/**
 * 按需抽一帧：命中缓存直接返回，不重跑 ffmpeg；`resource` 下不落任何图片
 * （§0 Q-6，不做批量预热）。
 */
export async function getThumb(opts: ThumbOpts, materialId: string, absMediaPath: string): Promise<string> {
  const out = thumbPath(opts.cacheDir, materialId)
  if (existsSync(out)) return out

  if (!opts.render && !opts.ffmpeg) {
    throw new ThumbError('E_THUMB_UNAVAILABLE', 'ffmpeg 不可用，无法生成缩略图')
  }

  mkdirSync(opts.cacheDir, { recursive: true })
  const render =
    opts.render ??
    (async (target: string, quality: number) => {
      await execFileAsync(
        opts.ffmpeg as string,
        ['-y', '-ss', '1', '-i', absMediaPath, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', String(quality), target],
        { windowsHide: true },
      )
    })

  await render(out, 3)
  if (existsSync(out) && statSync(out).size > THUMB_MAX_BYTES) {
    // 超过 200 KB 就降档重出一次
    await render(out, 8)
  }
  if (!existsSync(out)) throw new ThumbError('E_THUMB_FAILED', '缩略图生成失败')
  return out
}
