import type { Recipe, RecipeField, RecipeV2 } from '../recipe/schema.ts'

export interface FetchResponseLike {
  status: number
  text(): Promise<string>
}

export type FetchLike = (url: string) => Promise<FetchResponseLike>

export interface DryRunSample {
  title: string
  year: number | null
}

export interface DryRunResult {
  ok: boolean
  itemCount: number
  samples: DryRunSample[]
  selectorErrors: string[]
  fieldErrors: string[]
  timedOut: boolean
}

export const MAX_SAMPLES = 5
export const DRY_RUN_TIMEOUT_MS = 15000

/**
 * S-16：browser 配方的干跑上限 = `wait.timeoutMs + queuedMs + 5000`（`queuedMs` 缺省按 0）。
 * v1 / v2 的 http 引擎没有 `wait`，仍按 `DRY_RUN_TIMEOUT_MS`；桥自身只按 `wait.timeoutMs` 判渲染超时。
 */
export function dryRunTimeoutFor(recipe: Recipe | RecipeV2, queuedMs?: number): number {
  const engine = recipe.engine
  if (typeof engine !== 'object' || engine === null || engine.type !== 'browser') return DRY_RUN_TIMEOUT_MS
  return engine.wait.timeoutMs + (queuedMs ?? 0) + 5000
}

interface Element {
  tag: string
  attrs: string
  inner: string
}

function classList(attrs: string): string[] {
  const m = /\bclass\s*=\s*("([^"]*)"|'([^']*)')/.exec(attrs)
  const raw = m ? (m[2] ?? m[3] ?? '') : ''
  return raw.split(/\s+/).filter(Boolean)
}

function attrValue(attrs: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`)
  const m = re.exec(attrs)
  return m ? (m[2] ?? m[3] ?? '') : null
}

function parseSelector(selector: string): { tag: string | null; cls: string | null } {
  const clean = selector.trim()
  const clsIndex = clean.indexOf('.')
  if (clsIndex < 0) return { tag: clean.toLowerCase() || null, cls: null }
  return { tag: clean.slice(0, clsIndex).toLowerCase() || null, cls: clean.slice(clsIndex + 1) }
}

function findClose(html: string, tag: string, from: number): number {
  const openRe = new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'gi')
  const closeRe = new RegExp(`</${tag}\\s*>`, 'gi')
  let depth = 1
  let cursor = from
  while (depth > 0) {
    openRe.lastIndex = cursor
    closeRe.lastIndex = cursor
    const open = openRe.exec(html)
    const close = closeRe.exec(html)
    if (!close) return -1
    if (open && open.index < close.index) {
      depth += 1
      cursor = open.index + open[0].length
    } else {
      depth -= 1
      cursor = close.index + close[0].length
      if (depth === 0) return close.index
    }
  }
  return -1
}

/** 极简 HTML 选择器：支持 `tag`、`.class`、`tag.class`（无第三方依赖） */
export function findElements(html: string, selector: string): Element[] {
  const { tag, cls } = parseSelector(selector)
  if (!tag && !cls) return []
  const out: Element[] = []
  const re = /<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    const name = m[1].toLowerCase()
    if (tag && name !== tag) continue
    if (cls && !classList(m[2]).includes(cls)) continue
    const end = findClose(html, name, re.lastIndex)
    if (end < 0) continue
    out.push({ tag: name, attrs: m[2], inner: html.slice(re.lastIndex, end) })
  }
  return out
}

export function textOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function navigate(root: unknown, path: string): unknown {
  let node: unknown = root
  for (const seg of path.split('.')) {
    if (node === null || node === undefined) return undefined
    if (Array.isArray(node)) {
      const idx = Number(seg)
      node = Number.isInteger(idx) ? node[idx] : undefined
      continue
    }
    if (typeof node !== 'object') return undefined
    node = (node as Record<string, unknown>)[seg]
  }
  return node
}

function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = []
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    try {
      out.push(JSON.parse(m[1]))
    } catch {
      /* 坏 JSON-LD 忽略 */
    }
  }
  return out
}

function readValue(scope: { element?: Element; json?: unknown }, field: RecipeField): { value: string | null; error?: string } {
  if (field.from === 'xpath') {
    return { value: null, error: 'xpath 取数尚未实现（本轮只支持 css / jsonld / api）' }
  }
  if (field.from === 'jsonld' || field.from === 'api') {
    const raw = navigate(scope.json, field.path ?? '')
    if (raw === undefined || raw === null) return { value: null }
    return { value: Array.isArray(raw) ? raw.join(',') : String(raw) }
  }
  if (!scope.element) return { value: null }
  const found = findElements(scope.element.inner, field.selector ?? '')
  if (found.length === 0) return { value: null }
  if (field.type === 'attr') return { value: attrValue(found[0].attrs, field.attr ?? 'href') }
  if (field.type === 'list') return { value: found.map((el) => textOf(el.inner)).join(',') }
  return { value: textOf(found[0].inner) }
}

function toYear(raw: string | null): number | null {
  if (!raw) return null
  const m = /(\d{4})/.exec(raw)
  return m ? Number(m[1]) : null
}

interface ExtractOutcome {
  itemCount: number
  samples: DryRunSample[]
  selectorErrors: string[]
  fieldErrors: string[]
}

function extract(recipe: Recipe, body: string, maxSamples: number = MAX_SAMPLES): ExtractOutcome {
  const selectorErrors: string[] = []
  const fieldErrors: string[] = []
  const samples: DryRunSample[] = []
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    json = undefined
  }
  const ld = jsonLdBlocks(body)
  const itemSelector = recipe.list.item
  const isCss = itemSelector.startsWith('.') || /^[a-zA-Z][\w-]*$/.test(itemSelector)

  let scopes: { element?: Element; json?: unknown }[] = []
  if (isCss) {
    const elements = findElements(body, itemSelector)
    if (elements.length === 0) {
      selectorErrors.push(`list.item：页面里找不到 ${itemSelector}`)
    }
    scopes = elements.map((element) => ({ element, json: json ?? ld[0] }))
  } else {
    const raw = navigate(json, itemSelector)
    if (Array.isArray(raw)) {
      scopes = raw.map((item) => ({ json: item }))
    } else if (raw && typeof raw === 'object') {
      scopes = [{ json: raw }]
    } else {
      selectorErrors.push(`list.item：响应里找不到路径 ${itemSelector}`)
    }
  }

  for (const scope of scopes) {
    let title: string | null = null
    let year: number | null = null
    for (const [key, field] of Object.entries(recipe.fields)) {
      const read = readValue(scope, field)
      if (read.error) {
        fieldErrors.push(`fields.${key}：${read.error}`)
        continue
      }
      if (key === 'title') title = read.value
      if (key === 'year') year = toYear(read.value)
      if (key === 'title' && !read.value) fieldErrors.push(`fields.${key}：取到的标题为空`)
    }
    if (title && title.trim() !== '') {
      if (samples.length < maxSamples) samples.push({ title: title.trim(), year })
    } else {
      fieldErrors.push('fields.title：这一条没有取到标题')
    }
  }

  return { itemCount: scopes.length, samples, selectorErrors, fieldErrors }
}

/** 与给定上限竞速：`timeoutMs` 内没结果就回 `'timeout'`（干跑预算靠它落地，光算不竞速等于没约束） */
export function withTimeout<T>(task: Promise<T>, timeoutMs: number): Promise<T | 'timeout'> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve('timeout'), timeoutMs)
    timer.unref?.()
    task.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

/** 干跑：抓入口一页、抽字段、给样本；不写库 */
export async function dryRun(opts: {
  recipe: Recipe
  url: string
  fetch: FetchLike
  timeoutMs?: number
  queuedMs?: number
}): Promise<DryRunResult> {
  const timeoutMs = opts.timeoutMs ?? dryRunTimeoutFor(opts.recipe, opts.queuedMs)
  const target = opts.url.replace('{page}', '1').replace('{cursor}', '')
  let outcome: ExtractOutcome
  try {
    const raced = await withTimeout(
      (async () => {
        const res = await opts.fetch(target)
        if (res.status >= 400) return { itemCount: 0, samples: [], selectorErrors: [`入口不可用：HTTP ${res.status}`], fieldErrors: [] }
        return extract(opts.recipe, await res.text())
      })(),
      timeoutMs,
    )
    if (raced === 'timeout') {
      return {
        ok: false,
        itemCount: 0,
        samples: [],
        selectorErrors: [],
        fieldErrors: ['试跑超时，可换入口或降低页数'],
        timedOut: true,
      }
    }
    outcome = raced
  } catch (err) {
    return {
      ok: false,
      itemCount: 0,
      samples: [],
      selectorErrors: [],
      fieldErrors: [`入口请求失败：${(err as Error).message}`],
      timedOut: false,
    }
  }

  const ok = outcome.itemCount > 0 && outcome.selectorErrors.length === 0 && outcome.fieldErrors.length === 0
  return { ok, itemCount: outcome.itemCount, samples: outcome.samples, selectorErrors: outcome.selectorErrors, fieldErrors: outcome.fieldErrors, timedOut: false }
}

export { extract as extractItems }
