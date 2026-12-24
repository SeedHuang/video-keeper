import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** 落盘根目录段：`media/subtitles/<ipId>/<lang>.<ext>`（S-50） */
export const SUBTITLE_DIR = 'media/subtitles'
/** ipId 白名单：防路径穿越 */
export const IP_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
/** 语种段只收字母数字连字符 */
export const LANG_PATTERN = /^[A-Za-z0-9-]{2,8}$/
export const SUBTITLE_EXTS = ['srt', 'ass', 'ssa', 'vtt'] as const

export const UNKNOWN_LANG = 'und'

export function normalizeLang(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return UNKNOWN_LANG
  const value = raw.trim().toLowerCase()
  return LANG_PATTERN.test(value) ? value : UNKNOWN_LANG
}

export function normalizeExt(raw: string | null | undefined): string {
  const value = (raw ?? '').trim().toLowerCase().replace(/^\./, '')
  return (SUBTITLE_EXTS as readonly string[]).includes(value) ? value : 'srt'
}

export function subtitleRelativePath(ipId: string, lang: string | null, ext: string | null): string {
  return `${SUBTITLE_DIR}/${ipId}/${normalizeLang(lang)}.${normalizeExt(ext)}`
}

export interface StoreSubtitleInput {
  resourceRoot: string
  ipId: string
  lang: string | null
  ext: string | null
  bytes: Uint8Array
  /** 同语种默认不覆盖，显式「替换」才写（S-52） */
  replace?: boolean
  /** 以下四项可注入：单测不出真盘、也能模拟 `ENOSPC` */
  writeFile?: (absolutePath: string, bytes: Uint8Array) => void
  renameFile?: (from: string, to: string) => void
  exists?: (absolutePath: string) => boolean
  remove?: (absolutePath: string) => void
}

export interface StoreSubtitleResult {
  ok: boolean
  /** 相对路径，统一用 `/` 分隔；失败为 `null` */
  path: string | null
  /** 真正写盘一次才为 `true` */
  written: boolean
  overwritten: boolean
  reason?: string
}

/**
 * 先写 `<target>.part` 再 `rename`，中途失败删半成品，
 * 目标路径不可能出现 0 字节文件（S-50、S-52）。
 */
export function storeSubtitle(input: StoreSubtitleInput): StoreSubtitleResult {
  if (!IP_ID_PATTERN.test(input.ipId)) {
    return { ok: false, path: null, written: false, overwritten: false, reason: `ipId 非法：${input.ipId}` }
  }
  if (input.bytes.byteLength === 0) {
    return { ok: false, path: null, written: false, overwritten: false, reason: '字幕内容为空' }
  }

  const lang = normalizeLang(input.lang)
  const ext = normalizeExt(input.ext)
  const relative = `${SUBTITLE_DIR}/${input.ipId}/${lang}.${ext}`
  const absolute = join(input.resourceRoot, 'media', 'subtitles', input.ipId, `${lang}.${ext}`)
  const part = `${absolute}.part`

  const exists = input.exists ?? existsSync
  const writeFile =
    input.writeFile ?? ((path: string, bytes: Uint8Array) => writeFileSync(path, Buffer.from(bytes)))
  const renameFile = input.renameFile ?? ((from: string, to: string) => renameSync(from, to))
  const remove = input.remove ?? ((path: string) => rmSync(path, { force: true }))

  const already = exists(absolute)
  if (already && input.replace !== true) {
    return { ok: true, path: relative, written: false, overwritten: false, reason: '同语种已存在，不覆盖' }
  }

  mkdirSync(dirname(absolute), { recursive: true })
  try {
    writeFile(part, input.bytes)
    renameFile(part, absolute)
  } catch (err) {
    remove(part)
    return {
      ok: false,
      path: null,
      written: false,
      overwritten: false,
      reason: `写入失败：${(err as Error).message}`,
    }
  }
  return { ok: true, path: relative, written: true, overwritten: already }
}
