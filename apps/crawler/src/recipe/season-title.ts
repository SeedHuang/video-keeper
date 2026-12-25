/** 标题季号拆分：纯函数，不读文件 / 数据库 / 全局状态（TC-021 / TC-025 / TC-026 / TC-027） */

export interface SeasonTitle {
  title: string
  season: number | null
}

const CN_DIGITS: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

/** 中文数字 1..99 与阿拉伯数字 */
function parseNumeral(text: string): number | null {
  if (/^\d+$/.test(text)) return Number(text)
  if (text === '十') return 10
  const ten = text.indexOf('十')
  if (ten >= 0) {
    const left = text.slice(0, ten)
    const right = text.slice(ten + 1)
    const tens = left === '' ? 1 : CN_DIGITS[left]
    const ones = right === '' ? 0 : CN_DIGITS[right]
    if (tens === undefined || ones === undefined) return null
    return tens * 10 + ones
  }
  if (text.length === 1 && CN_DIGITS[text] !== undefined) return CN_DIGITS[text]
  return null
}

const ZH_SEASON_RE = /第\s*([0-9一二三四五六七八九十]+)\s*季/g
const EN_SEASON_RE = /(?<![A-Za-z])Season\s*(\d{1,2})(?![0-9])/gi
const S_SEASON_RE = /(?<![A-Za-z])S(\d{1,2})(?![0-9A-Za-z])/gi

/** 集号标识（只用于 target 判定，不用于标题裁剪） */
export function titleEpisodeOf(title: string): number | null {
  const text = title.normalize('NFKC').replace(/\u3000/g, ' ')
  const sxxexx = /[Ss](\d{1,2})[Ee](\d{1,3})/.exec(text)
  if (sxxexx) return Number(sxxexx[2])
  const zh = /第\s*(\d{1,3})\s*集/.exec(text)
  if (zh) return Number(zh[1])
  return null
}

/**
 * 把「第 N 季 / Season N / S0N」拆成基础剧名与季号。
 * 规则：中英各写一次也只取一个季号并清掉所有季号片段；
 * 解析不到（特别篇 / SP / OVA / 整串只有中文季名 / 无数字）保留原标题、season=null，不猜。
 */
export function splitSeasonTitle(rawTitle: string): SeasonTitle {
  const original = rawTitle.trim()
  const text = rawTitle.normalize('NFKC').replace(/\u3000/g, ' ')
  let season: number | null = null
  let zhOnly = false
  let matched = false

  const collect = (re: RegExp, zh: boolean): void => {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) !== null) {
      matched = true
      if (zh) zhOnly = true
      else zhOnly = false
      const n = parseNumeral(m[1])
      if (season === null && n !== null) season = n
    }
  }
  // 先判中文，再判英文（英文命中会把 zhOnly 置回 false，不影响优先级）
  collect(ZH_SEASON_RE, true)
  if (!matched || season === null) collect(EN_SEASON_RE, false)
  else {
    // 中文已命中且能解析：仍要把英文片段清掉，但不改季号
    matched = true
  }
  collect(S_SEASON_RE, false)

  if (!matched || season === null) return { title: original, season: null }

  const stripped = text
    .replace(ZH_SEASON_RE, ' ')
    .replace(EN_SEASON_RE, ' ')
    .replace(S_SEASON_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // 整串只有中文季名（如「第七季」）：视为季名本身，不当季号，保留原标题（TC-025）
  // 复合中文数字 + 阿拉伯数字（第十季 / 第十一季 / 第2季）仍按季号解析
  if (stripped === '' && zhOnly && /^第[一二三四五六七八九]季$/.test(text)) {
    return { title: original, season: null }
  }
  return { title: stripped === '' ? original : stripped, season }
}
