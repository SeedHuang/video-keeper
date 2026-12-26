const CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

const CN_UNITS: Record<string, number> = {
  十: 10,
  百: 100,
  千: 1000,
}

/** 中文数字词形，供正则拼接使用 */
export const CN_NUMBER_PATTERN = '[零〇一二两三四五六七八九十百千]+'
/** 阿拉伯数字或中文数字词形 */
export const NUMBER_PATTERN = `(?:\\d{1,4}|${CN_NUMBER_PATTERN})`

/**
 * 解析阿拉伯数字 / 中文数字为整数。支持「三」「十二」「二十三」「一百零五」「2」。
 * 无法解析返回 null。
 */
export function parseNumberToken(raw: string): number | null {
  const text = raw.normalize('NFKC').trim()
  if (text === '') return null
  if (/^\d+$/.test(text)) {
    const n = Number(text)
    return Number.isFinite(n) ? n : null
  }
  if (!/^[零〇一二两三四五六七八九十百千]+$/.test(text)) return null
  let total = 0
  let section = 0
  let number = 0
  for (const ch of text) {
    if (ch in CN_DIGITS) {
      number = CN_DIGITS[ch]
      continue
    }
    const unit = CN_UNITS[ch]
    if (unit === undefined) return null
    if (unit === 10) {
      // 「十二」的十前没有数字时按 1 处理
      section += (number === 0 ? 1 : number) * 10
      number = 0
    } else {
      if (number === 0) return null
      section += number * unit
      number = 0
    }
  }
  total += section + number
  return Number.isFinite(total) && total >= 0 ? total : null
}
