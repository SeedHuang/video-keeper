export type MediaKind = 'video' | 'audio' | 'subtitle' | 'lyric'

/** 视频 8 种（types/file.md:9） */
export const VIDEO_FORMATS: Record<string, string> = {
  mp4: 'MP4',
  avi: 'AVI',
  mov: 'MOV',
  mkv: 'MKV',
  webm: 'WebM',
  '3gp': '3GP',
  flv: 'FLV',
  mpeg: 'MPEG',
}

/** 音频 6 种（types/file.md:14） */
export const AUDIO_FORMATS: Record<string, string> = {
  wav: 'WAV',
  aiff: 'AIFF',
  flac: 'FLAC',
  alac: 'ALAC',
  mp3: 'MP3',
  aac: 'AAC',
}

/** 字幕与歌词 5 种（types/file.md:21）；`.lrc` 归歌词，其余归字幕 */
export const SUBTITLE_FORMATS: Record<string, string> = {
  srt: 'srt',
  sub: 'sub',
  ssa: 'ssa',
  ass: 'ass',
  lrc: 'lrc',
}

export interface Classified {
  kind: MediaKind
  format: string
}

/** 扩展名 → 类型与格式；不在三张表里返回 null（未知扩展名不收） */
export function classifyExtension(ext: string): Classified | null {
  const e = ext.replace(/^\./, '').toLowerCase()
  if (VIDEO_FORMATS[e]) return { kind: 'video', format: VIDEO_FORMATS[e] }
  if (AUDIO_FORMATS[e]) return { kind: 'audio', format: AUDIO_FORMATS[e] }
  if (SUBTITLE_FORMATS[e]) {
    return { kind: e === 'lrc' ? 'lyric' : 'subtitle', format: SUBTITLE_FORMATS[e] }
  }
  return null
}

export interface Normalized {
  value: string
  unsupported: boolean
}

/**
 * 容器/编码归一：已知值映射到枚举，未知值保留原串并标 `unsupported`，不猜
 * （`library/index.md:71`）。
 */
export function normalizeWith(table: Record<string, string>, raw: string | undefined | null): Normalized {
  if (!raw) return { value: 'unknown', unsupported: true }
  const hit = table[raw.toLowerCase()]
  return hit ? { value: hit, unsupported: false } : { value: raw, unsupported: true }
}
