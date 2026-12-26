export type NoiseKind = 'resolution' | 'source' | 'codec' | 'audio' | 'language' | 'edition' | 'group'

export interface TokenNoise {
  noise: boolean
  kind?: NoiseKind
  value?: string
}

const RESOLUTION_RE = /^(?:2160p|1440p|1080p|1080i|720p|480p|576p|4k|8k|uhd|hdr10\+?|hdr|dovi|dolby.?vision|dv|hd|sd)$/i
const DIMENSION_RE = /^\d{3,4}[x×]\d{3,4}$/i
const SOURCE_RE =
  /^(?:bluray|blu-ray|bdrip|brrip|bd|bd-box|bdremux|remux|web-dl|webdl|webrip|web|hdtv|dvdrip|hdrip|cam|tc|ts|amzn|nf|netflix|dsnp|disney\+?|hmax|atvp|it|yts|yify|rarbg)$/i
const CODEC_RE = /^(?:x264|x265|h\.?264|h\.?265|hevc|avc|av1|10bit|8bit|hi10p)$/i
const AUDIO_RE = /^(?:dts(?:-hd)?|ddp?(?:5\.1|2\.0|7\.1)?|aac(?:2\.0)?|ac3|eac3|truehd|atmos|flac|mp3|alac|opus|pcm|lpcm)$/i
const EDITION_RE =
  /^(?:proper|repack|rerip|extended|unrated|dc|directors?cut|导演剪辑版|未删减|无删减|完整版|加长版|修复版|重制版|重映版|高清|蓝光|特效|北影)$/i
const CHINESE_LANG_RE = /^(?:中字|简体|繁体|简繁|简中|繁中|双语|中英|字幕|内封|外挂|硬字幕|软字幕|国语|粤语|国粤|国语中字|双语中字|特效字幕|中文字幕|简体中文|繁体中文|多语言|多国)$/
const LATIN_LANG_RE =
  /^(?:chs|cht|gb|big5|eng|jpn|kor|multi|subbed|dubbed|ass|srt|ssa|pgs|chs&cht|gb&big5)$/i
const GROUP_HINT_RE =
  /raws?|fansub|sub(?:s|group|team)?|字幕组|压制组|字幕社|漫友|四魂|eztv|yts|yify|rarbg|chd|wiki|mp4ba|电影天堂|阳光电影|人人影视|hdchina|frds|mteam/i

export function hasCjk(text: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(text)
}

/** 判断 token 是否属于技术/语言/版本/压制组等应剥离的噪声 */
export function classifyNoiseToken(token: string, bracketed = false): TokenNoise {
  const text = token.trim()
  if (text === '') return { noise: false }
  if (RESOLUTION_RE.test(text) || DIMENSION_RE.test(text)) return { noise: true, kind: 'resolution', value: text }
  if (SOURCE_RE.test(text)) return { noise: true, kind: 'source', value: text }
  if (CODEC_RE.test(text)) return { noise: true, kind: 'codec', value: text }
  if (AUDIO_RE.test(text)) return { noise: true, kind: 'audio', value: text }
  if (EDITION_RE.test(text)) return { noise: true, kind: 'edition', value: text }
  if (CHINESE_LANG_RE.test(text) || LATIN_LANG_RE.test(text)) return { noise: true, kind: 'language', value: text }
  if (bracketed && GROUP_HINT_RE.test(text)) return { noise: true, kind: 'group', value: text }
  if (bracketed && /[&＆]/.test(text) && hasCjk(text)) return { noise: true, kind: 'group', value: text }
  return { noise: false }
}

export function isTechToken(token: string): boolean {
  const kind = classifyNoiseToken(token, false).kind
  return kind === 'resolution' || kind === 'source' || kind === 'codec' || kind === 'audio'
}

/** 判断 token 是否像压制组尾标（如 -BYNDR、-MeGusta）：需紧跟在技术词后且原串前是 - */
export function looksLikeReleaseGroup(token: string): boolean {
  if (token.length < 2 || token.length > 32) return false
  if (!/^[A-Za-z0-9@._-]+$/.test(token)) return false
  if (/^\d+$/.test(token)) return false
  if (classifyNoiseToken(token).noise) return false
  return /[A-Za-z]/.test(token)
}
