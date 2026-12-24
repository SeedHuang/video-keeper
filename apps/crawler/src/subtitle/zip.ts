import { inflateRawSync } from 'node:zlib'
import { SUBTITLE_EXTS } from './store.ts'

/** ZIP 只读中央目录，支持 stored(0) / deflate(8)（S-51） */
export const ZIP_EOCD_SIG = 0x06054b50
export const ZIP_CENTRAL_SIG = 0x02014b50
export const ZIP_LOCAL_SIG = 0x04034b50

export interface ZipEntry {
  name: string
  data: Uint8Array
}

export class ZipPathError extends Error {
  entry: string

  constructor(entry: string) {
    super(`压缩包内路径不安全：${entry}`)
    this.name = 'ZipPathError'
    this.entry = entry
  }
}

/** 绝对路径、盘符、`..` 段一律拒绝（路径穿越必须拦） */
export function isSafeEntryName(name: string): boolean {
  if (name === '') return false
  const unix = name.replace(/\\/g, '/')
  if (unix.startsWith('/') || /^[A-Za-z]:/.test(unix)) return false
  return !unix.split('/').includes('..')
}

export function extOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  return dot < 0 ? '' : base.slice(dot + 1).toLowerCase()
}

export function baseNameOf(name: string): string {
  return name.split(/[\\/]/).pop() ?? name
}

export function isSubtitleEntry(name: string): boolean {
  return (SUBTITLE_EXTS as readonly string[]).includes(extOf(name))
}

/** 从文件名猜语种：`片名.zh.srt` → `zh`；猜不出返回 `null` */
export function subtitleLangOf(name: string): string | null {
  const base = baseNameOf(name)
  const parts = base.split('.')
  if (parts.length < 3) return null
  const token = (parts[parts.length - 2] ?? '').trim().toLowerCase()
  return /^[a-z]{2,3}(-[a-z]{2,4})?$/.test(token) ? token : null
}

export function readZipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let i = bytes.byteLength - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === ZIP_EOCD_SIG) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('ZIP 缺少中央目录')
  const count = view.getUint16(eocd + 10, true)
  const cdOffset = view.getUint32(eocd + 16, true)

  const entries: ZipEntry[] = []
  let cursor = cdOffset
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(cursor, true) !== ZIP_CENTRAL_SIG) throw new Error('ZIP 中央目录损坏')
    const method = view.getUint16(cursor + 10, true)
    const compSize = view.getUint32(cursor + 20, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const localOffset = view.getUint32(cursor + 42, true)
    const name = Buffer.from(bytes.subarray(cursor + 46, cursor + 46 + nameLen)).toString('utf8')
    cursor += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/')) continue
    if (!isSafeEntryName(name)) throw new ZipPathError(name)

    if (view.getUint32(localOffset, true) !== ZIP_LOCAL_SIG) throw new Error('ZIP 本地头损坏')
    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)
    const start = localOffset + 30 + localNameLen + localExtraLen
    const raw = bytes.subarray(start, start + compSize)
    if (method === 0) entries.push({ name, data: raw })
    else if (method === 8) entries.push({ name, data: new Uint8Array(inflateRawSync(raw)) })
    else throw new Error(`不支持的压缩方式：${method}`)
  }
  return entries
}

export function stripExt(name: string): string {
  const base = baseNameOf(name)
  const dot = base.lastIndexOf('.')
  return dot < 0 ? base : base.slice(0, dot)
}

function normalizeName(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
}

export interface SameNameOptions {
  /** 视频文件名（可含目录）；缺省时只有一个字幕才取 */
  videoFileName?: string | null
}

/** 包内多个字幕只取与视频同名者；找不到返回 `null`（上层记 `no_match`） */
export function pickSubtitleEntry(entries: ZipEntry[], options: SameNameOptions = {}): ZipEntry | null {
  const subs = entries.filter((entry) => isSubtitleEntry(entry.name))
  if (subs.length === 0) return null
  const videoName = options.videoFileName ?? null
  if (videoName === null || videoName.trim() === '') return subs.length === 1 ? subs[0] : null

  const wanted = normalizeName(stripExt(videoName))
  for (const entry of subs) {
    const base = stripExt(entry.name)
    const parts = base.split('.')
    const names = [normalizeName(base)]
    if (parts.length > 1) names.push(normalizeName(parts.slice(0, -1).join('.')))
    if (names.some((name) => name === wanted || wanted.startsWith(`${name}.`))) return entry
  }
  return null
}
