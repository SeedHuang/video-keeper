/** 字幕文件转 WebVTT：浏览器 <track> 只认 WebVTT，下载到的 srt/ass/ssa 需要在播放前转换 */

export const SUBTITLE_EXTS = ['srt', 'ass', 'ssa', 'vtt']

export function subtitleExtOf(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return SUBTITLE_EXTS.includes(ext) ? ext : ''
}

/** 解码字幕字节：优先 UTF-8，失败回退 GB18030（老中文字幕常见编码） */
export function decodeSubtitleBytes(bytes: ArrayBuffer): string {
  const u8 = new Uint8Array(bytes)
  if (u8.length >= 2) {
    if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8)
    if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8)
  } catch {
    try {
      return new TextDecoder('gb18030').decode(u8)
    } catch {
      return new TextDecoder('utf-8').decode(u8)
    }
  }
}

function padMs(ms: string): string {
  return ms.padEnd(3, '0').slice(0, 3)
}

function normalizeHour(value: string): string {
  const [h, m, s] = value.split(':')
  return `${String(h ?? '0').padStart(2, '0')}:${String(m ?? '00').padStart(2, '0')}:${String(s ?? '00').padStart(2, '0')}`
}

/** SRT → WebVTT：把时间戳里的逗号改成点并补齐小时位，补上 WEBVTT 头 */
export function srtToVtt(input: string): string {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const body = text.replace(
    /(\d{1,2}:\d{2}:\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2})[,.](\d{1,3})/g,
    (_, start: string, ms1: string, end: string, ms2: string) =>
      `${normalizeHour(start)}.${padMs(ms1)} --> ${normalizeHour(end)}.${padMs(ms2)}`,
  )
  return `WEBVTT\n\n${body.trim()}\n`
}

function parseAssTime(value: string): string | null {
  const match = /^(\d{1,2}):(\d{2}):(\d{2})[.:](\d{1,3})$/.exec(value.trim())
  if (match === null) return null
  return `${String(match[1]).padStart(2, '0')}:${match[2]}:${match[3]}.${padMs(match[4] as string)}`
}

function splitAssFields(input: string, count: number): string[] {
  const out: string[] = []
  let rest = input
  for (let i = 0; i < count - 1; i += 1) {
    const index = rest.indexOf(',')
    if (index < 0) {
      out.push(rest)
      rest = ''
      break
    }
    out.push(rest.slice(0, index))
    rest = rest.slice(index + 1)
  }
  out.push(rest)
  while (out.length < count) out.push('')
  return out
}

function cleanAssText(input: string): string {
  return input
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\[Nn]/g, '\n')
    .replace(/\\h/g, ' ')
    .replace(/<\/?font[^>]*>/gi, '')
    .replace(/\r/g, '')
    .trim()
}

/** ASS / SSA → WebVTT：取 [Events] 里的 Dialogue 行，按 Format 顺序解析起止时间与正文 */
export function assToVtt(input: string): string {
  const lines = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  let inEvents = false
  let formatFields: string[] = []
  const cues: string[] = []
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (line.startsWith('[') && line.endsWith(']')) {
      inEvents = line.toLowerCase() === '[events]'
      continue
    }
    if (!inEvents) continue
    if (/^Format\s*:/i.test(line)) {
      formatFields = line
        .slice(line.indexOf(':') + 1)
        .split(',')
        .map((field) => field.trim().toLowerCase())
      continue
    }
    const match = /^Dialogue\s*:\s*(.*)$/i.exec(line)
    if (match === null) continue
    const count = formatFields.length > 0 ? formatFields.length : 10
    const fields = splitAssFields(match[1] as string, count)
    const startIndex = formatFields.indexOf('start')
    const endIndex = formatFields.indexOf('end')
    const textIndex = formatFields.indexOf('text')
    const start = parseAssTime(fields[startIndex >= 0 ? startIndex : 1] ?? '')
    const end = parseAssTime(fields[endIndex >= 0 ? endIndex : 2] ?? '')
    const text = cleanAssText(fields[textIndex >= 0 ? textIndex : 9] ?? '')
    if (start === null || end === null || text === '') continue
    cues.push(`${start} --> ${end}\n${text}`)
  }
  return `WEBVTT\n\n${cues.join('\n\n')}\n`
}

export function toVtt(path: string, content: string): string {
  const ext = subtitleExtOf(path)
  const trimmed = content.trimStart()
  if (ext === 'vtt' || /^WEBVTT/i.test(trimmed)) {
    return trimmed.startsWith('WEBVTT') ? `${content.replace(/\r\n?/g, '\n')}\n` : srtToVtt(content)
  }
  if (ext === 'ass' || ext === 'ssa' || /\[Events\]/i.test(content) || /^Dialogue\s*:/im.test(content)) {
    return assToVtt(content)
  }
  return srtToVtt(content)
}

const LANG_LABEL: Record<string, string> = {
  chs: '简体中文',
  cht: '繁体中文',
  zh: '中文',
  chi: '中文',
  zho: '中文',
  en: '英文',
  eng: '英文',
  ja: '日文',
  jpn: '日文',
}

const LANG_TAG: Record<string, string> = {
  chs: 'zh-CN',
  cht: 'zh-TW',
  zh: 'zh',
  chi: 'zh',
  zho: 'zh',
  en: 'en',
  eng: 'en',
  ja: 'ja',
  jpn: 'ja',
}

export function subtitleLangOf(lang: unknown, path: string): string {
  const direct = typeof lang === 'string' ? lang.trim().toLowerCase() : ''
  if (direct !== '') return direct
  const match = /(?:^|[./\\_-])(chs|cht|zh|chi|zho|eng|en|jpn|ja)\.(?:srt|ass|ssa|vtt)$/i.exec(path)
  return match?.[1] === undefined ? '' : (match[1] as string).toLowerCase()
}

export function subtitleLabel(lang: string): string {
  return LANG_LABEL[lang] ?? (lang === '' ? '字幕' : lang)
}

export function subtitleSrcLang(lang: string): string {
  return LANG_TAG[lang] ?? 'und'
}
