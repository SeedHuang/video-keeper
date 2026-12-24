/**
 * YAML 子集解析器（零依赖）。
 * 只支持：空格缩进、`key: value`、行内 `{a: b}` / `[a, b]`、`- ` 列表、`#` 注释、引号与标量。
 * 明确拒绝：Tab 缩进、`&`/`*`/`!!`/`|`/`>`/`<<`、`---` 多文档、重复键。
 */
export type YamlIssueKind = 'syntax' | 'unsupported' | 'multi_document' | 'duplicate_key' | 'empty'

export interface YamlIssue {
  kind: YamlIssueKind
  line: number
  column: number
  reason: string
}

export type YamlResult = { ok: true; value: Record<string, unknown> } | { ok: false; issue: YamlIssue }

interface Line {
  indent: number
  text: string
  line: number
}

class YamlFail extends Error {
  readonly issue: YamlIssue

  constructor(issue: YamlIssue) {
    super(issue.reason)
    this.issue = issue
  }
}

function fail(kind: YamlIssueKind, line: number, column: number, reason: string): never {
  throw new YamlFail({ kind, line, column, reason })
}

function failAt(kind: YamlIssueKind, l: Line, reason: string, columnOffset = 0): never {
  fail(kind, l.line, l.indent + 1 + columnOffset, reason)
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

const UNSUPPORTED: { test: (v: string) => boolean; reason: string }[] = [
  { test: (v) => v.startsWith('&'), reason: '不支持锚点 &（本子集只收显式键值）' },
  { test: (v) => v.startsWith('*'), reason: '不支持别名 *（本子集只收显式键值）' },
  { test: (v) => v.startsWith('!!') || /^![^\s]/.test(v), reason: '不支持标签 !（本子集无自定义类型）' },
  { test: (v) => /^\|[-+]?$/.test(v), reason: '不支持块标量 |（请写成一行字符串）' },
  { test: (v) => /^>[-+]?$/.test(v), reason: '不支持折叠标量 >（请写成一行字符串）' },
  { test: (v) => v.startsWith('<<'), reason: '不支持合并键 <<' },
]

function checkUnsupported(raw: string, l: Line): void {
  const v = raw.trim()
  if (v === '' || v.startsWith('"') || v.startsWith("'")) return
  for (const rule of UNSUPPORTED) {
    if (rule.test(v)) failAt('unsupported', l, rule.reason)
  }
}

/** 去掉行尾注释：只认引号外的 `#`，且 `#` 前必须是空白或行首 */
function stripComment(text: string): string {
  let quote: string | null = null
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i)
  }
  return text
}

function normalizeLines(text: string): Line[] {
  const out: Line[] = []
  const raw = text.split(/\r?\n/)
  for (let i = 0; i < raw.length; i += 1) {
    const lineNo = i + 1
    const original = raw[i]
    const indentText = /^[ \t]*/.exec(original)?.[0] ?? ''
    if (indentText.includes('\t')) fail('syntax', lineNo, 1, '缩进只能用空格，不能用 Tab')
    const body = stripComment(original.slice(indentText.length)).replace(/\s+$/, '')
    const trimmed = body.trim()
    if (trimmed === '') continue
    if (trimmed === '---' || trimmed === '...') {
      fail('multi_document', lineNo, indentText.length + 1, '只允许一个配方：不支持多文档（--- / ...）')
    }
    out.push({ indent: indentText.length, text: trimmed, line: lineNo })
  }
  return out
}

function splitEntry(text: string): [string, string] | null {
  let quote: string | null = null
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === ':') {
      const next = text[i + 1]
      if (next === undefined || next === ' ') return [text.slice(0, i), text.slice(i + 1)]
    }
  }
  return null
}

function unquote(raw: string, l: Line): string {
  const v = raw.trim()
  if (v.startsWith('"') || v.startsWith("'")) {
    const scalar = parseScalar(v, l)
    return String(scalar)
  }
  return v
}

class FlowReader {
  private i = 0
  private readonly s: string
  private readonly l: Line

  constructor(s: string, l: Line) {
    this.s = s
    this.l = l
  }

  parse(): unknown {
    const value = this.readValue()
    this.skipWs()
    if (this.i < this.s.length) failAt('syntax', this.l, `行内集合后还有多余内容：${this.s.slice(this.i)}`)
    return value
  }

  private skipWs(): void {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i += 1
  }

  private readKey(): string {
    this.skipWs()
    const ch = this.s[this.i]
    if (ch === '"' || ch === "'") {
      const end = this.s.indexOf(ch, this.i + 1)
      if (end < 0) failAt('syntax', this.l, '引号没有闭合')
      const key = this.s.slice(this.i + 1, end)
      this.i = end + 1
      return key
    }
    const start = this.i
    while (this.i < this.s.length && !/[:,}\]]/.test(this.s[this.i])) this.i += 1
    const key = this.s.slice(start, this.i).trim()
    if (key === '') failAt('syntax', this.l, '行内映射出现空键')
    return key
  }

  private readValue(): unknown {
    this.skipWs()
    const ch = this.s[this.i]
    if (ch === '{') return this.readMap()
    if (ch === '[') return this.readList()
    const start = this.i
    let quote: string | null = null
    while (this.i < this.s.length) {
      const c = this.s[this.i]
      if (quote) {
        if (c === quote) quote = null
      } else if (c === '"' || c === "'") {
        quote = c
      } else if (c === ',' || c === '}' || c === ']') {
        break
      }
      this.i += 1
    }
    return parseScalar(this.s.slice(start, this.i).trim(), this.l)
  }

  private readMap(): Record<string, unknown> {
    this.i += 1
    const obj: Record<string, unknown> = {}
    this.skipWs()
    if (this.s[this.i] === '}') {
      this.i += 1
      return obj
    }
    for (;;) {
      const key = this.readKey()
      this.skipWs()
      if (this.s[this.i] !== ':') failAt('syntax', this.l, `行内映射的键 ${key} 后缺冒号`)
      this.i += 1
      const value = this.readValue()
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        failAt('duplicate_key', this.l, `重复的键：${key}`)
      }
      obj[key] = value
      this.skipWs()
      const ch = this.s[this.i]
      if (ch === ',') {
        this.i += 1
        continue
      }
      if (ch === '}') {
        this.i += 1
        return obj
      }
      failAt('syntax', this.l, '行内映射缺少逗号或右花括号')
    }
  }

  private readList(): unknown[] {
    this.i += 1
    const arr: unknown[] = []
    this.skipWs()
    if (this.s[this.i] === ']') {
      this.i += 1
      return arr
    }
    for (;;) {
      arr.push(this.readValue())
      this.skipWs()
      const ch = this.s[this.i]
      if (ch === ',') {
        this.i += 1
        continue
      }
      if (ch === ']') {
        this.i += 1
        return arr
      }
      failAt('syntax', this.l, '行内列表缺少逗号或右方括号')
    }
  }
}

function parseScalar(raw: string, l: Line): unknown {
  const v = raw.trim()
  if (v === '') return null
  if (v.startsWith('"')) {
    if (v.length < 2 || !v.endsWith('"')) failAt('syntax', l, '双引号没有闭合')
    return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  if (v.startsWith("'")) {
    if (v.length < 2 || !v.endsWith("'")) failAt('syntax', l, '单引号没有闭合')
    return v.slice(1, -1).replace(/''/g, "'")
  }
  if (/^-?\d+$/.test(v)) return Number(v)
  if (/^-?\d+\.\d+$/.test(v)) return Number(v)
  if (v === 'true') return true
  if (v === 'false') return false
  if (v === 'null' || v === '~') return null
  return v
}

function parseValue(raw: string, l: Line): unknown {
  const v = raw.trim()
  if (v.startsWith('{') || v.startsWith('[')) return new FlowReader(v, l).parse()
  return parseScalar(v, l)
}

function parseMap(lines: Line[], start: number, indent: number): { value: Record<string, unknown>; next: number } {
  const obj: Record<string, unknown> = {}
  let i = start
  while (i < lines.length) {
    const l = lines[i]
    if (l.indent < indent) break
    if (l.indent > indent) {
      failAt('syntax', l, `缩进异常：同级多缩进了 ${l.indent - indent} 个空格`)
    }
    if (l.text === '-' || l.text.startsWith('- ')) failAt('syntax', l, '同一层里映射与列表不能混排')

    const split = splitEntry(l.text)
    if (!split) failAt('syntax', l, `无法解析这一行（缺冒号）：${l.text}`)
    const [rawKey, rawValue] = split
    const key = unquote(rawKey, l)
    if (key === '') failAt('syntax', l, '键名不能为空')
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      failAt('duplicate_key', l, `重复的键：${key}（第 ${l.line} 行是第二次出现）`)
    }
    checkUnsupported(rawValue, l)

    if (rawValue.trim() === '') {
      const nextLine = lines[i + 1]
      if (!nextLine || nextLine.indent <= indent) {
        obj[key] = null
        i += 1
        continue
      }
      const child = parseBlock(lines, i + 1, nextLine.indent)
      obj[key] = child.value
      i = child.next
      continue
    }

    obj[key] = parseValue(rawValue, l)
    i += 1
  }
  return { value: obj, next: i }
}

function looksLikeEntry(text: string): boolean {
  return splitEntry(text) !== null
}

function parseSeq(lines: Line[], start: number, indent: number): { value: unknown[]; next: number } {
  const arr: unknown[] = []
  let i = start
  while (i < lines.length) {
    const l = lines[i]
    if (l.indent !== indent) break
    if (l.text !== '-' && !l.text.startsWith('- ')) break
    const rest = l.text === '-' ? '' : l.text.slice(2).trim()
    if (rest === '') {
      const nextLine = lines[i + 1]
      if (!nextLine || nextLine.indent <= indent) {
        arr.push(null)
        i += 1
        continue
      }
      const child = parseBlock(lines, i + 1, nextLine.indent)
      arr.push(child.value)
      i = child.next
      continue
    }
    if (looksLikeEntry(rest) && !rest.startsWith('{')) {
      // `- key: value`：把该行改写成缩进 +2 的映射首行
      const subLines: Line[] = [{ indent: indent + 2, text: rest, line: l.line }]
      let j = i + 1
      while (j < lines.length && lines[j].indent >= indent + 2) {
        subLines.push(lines[j])
        j += 1
      }
      const sub = parseMap(subLines, 0, indent + 2)
      if (sub.next !== subLines.length) failAt('syntax', l, '列表项里的映射结构不完整')
      arr.push(sub.value)
      i = j
      continue
    }
    arr.push(parseValue(rest, l))
    i += 1
  }
  return { value: arr, next: i }
}

function parseBlock(lines: Line[], start: number, indent: number): { value: unknown; next: number } {
  const first = lines[start]
  if (first.text === '-' || first.text.startsWith('- ')) return parseSeq(lines, start, indent)
  return parseMap(lines, start, indent)
}

export function parseYamlSubset(text: string): YamlResult {
  try {
    const lines = normalizeLines(text)
    if (lines.length === 0) {
      fail('empty', 1, 1, '配方为空：没有任何键值')
    }
    const parsed = parseBlock(lines, 0, lines[0].indent)
    if (parsed.next !== lines.length) {
      const leftover = lines[parsed.next]
      failAt('syntax', leftover, '缩进异常：出现了与上文层级不一致的内容')
    }
    if (!isRecord(parsed.value)) failAt('syntax', lines[0], '顶层必须是键值映射')
    return { ok: true, value: parsed.value }
  } catch (err) {
    if (err instanceof YamlFail) return { ok: false, issue: err.issue }
    return { ok: false, issue: { kind: 'syntax', line: 1, column: 1, reason: (err as Error).message } }
  }
}
