import { keyIssue, type RecipeIssue } from './errors.ts'
import { isRecipeV2Enabled } from '../flags.ts'

export const RECIPE_TARGETS = ['Movie', 'TVSeries', 'Season', 'Episode', 'Music', 'Album', 'Audiobook'] as const
export type RecipeTarget = (typeof RECIPE_TARGETS)[number]

export const RECIPE_ENGINES = ['http', 'browser'] as const
export type RecipeEngine = (typeof RECIPE_ENGINES)[number]

export const FIELD_SOURCES = ['css', 'xpath', 'jsonld', 'api'] as const
export type FieldSource = (typeof FIELD_SOURCES)[number]

export const FIELD_TYPES = ['text', 'number', 'attr', 'list', 'html'] as const
export const PAGINATION_TYPES = ['page', 'cursor', 'nextSelector'] as const

/** v2 字段级白名单（S-02）：`type` 收 v1 的五个取值再加 `minutes`，未知值各自给 `keyPath` */
const FIELD_V2_FROM = ['css', 'attr', 'label'] as const
const FIELD_V2_TRANSFORMS = ['trim', 'strip', 'takeBeforeLatin', 'removePattern'] as const
const FIELD_V2_TYPES = ['text', 'number', 'minutes', 'attr', 'list', 'html'] as const
const FIELD_V2_WHERE_OPS = ['contains', 'notContains', 'startsWith'] as const

/** 限速硬上限（S-10/S-14） */
export const MAX_CONCURRENCY = 2
export const MIN_DELAY_MS = 300
export const NAME_MAX_LENGTH = 40
export const DEFAULT_RATE = { concurrency: 2, delayMs: 800 } as const

export interface RecipeField {
  from: FieldSource
  selector?: string
  path?: string
  type?: string
  attr?: string
}

export interface RecipePagination {
  type: (typeof PAGINATION_TYPES)[number]
  max?: number
  endSelector?: string
  cursor?: string
}

export interface Recipe {
  id: string
  name: string
  match?: string
  engine: RecipeEngine
  list: { url: string; item: string; pagination?: RecipePagination }
  fields: Record<string, RecipeField>
  normalize: { target: RecipeTarget; map?: Record<string, string> }
  rate: { concurrency: number; delayMs: number }
}

export type RecipeEngineV2 = { type: 'http' } | { type: 'browser'; wait: { selector: string; timeoutMs: number } }

export interface RecipeFieldV2 {
  from: 'css' | 'attr' | 'label'
  /** `from: 'label'` 用：`#info .pl` 里的标签文本（如「导演」「主演」），取同字段的 `.attrs` 值 */
  label?: string
  selector?: string
  attr?: string
  transforms?: string[]
  pattern?: string
  split?: string
  list?: boolean
  type?: 'text' | 'number' | 'minutes'
  sources?: { selector: string; attr?: string }[]
  unique?: boolean
  drop?: string
  scopeList?: { selector: string; item: string }
  where?: { scope: string; contains?: string; notContains?: string; startsWith?: string }
  key?: string
  value?: string
}

export interface RecipeV2 {
  id: string
  name: string
  match?: string
  engine: RecipeEngineV2
  entry: { detail: { url: string } }
  fields: Record<string, RecipeFieldV2>
  normalize: { target: RecipeTarget | 'auto' }
  rate?: { concurrency: number; delayMs: number }
}

/** v2 的唯一判据是带 `entry`（v1 恒无此键） */
export function isRecipeV2(recipe: Recipe | RecipeV2): recipe is RecipeV2 {
  return 'entry' in recipe
}

export type SchemaResult = { ok: true; recipe: Recipe | RecipeV2 } | { ok: false; errors: RecipeIssue[] }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function nonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== ''
}

/** `transforms` / `pattern` 里的正则先试编译，坏正则当场判非法而不是留到运行期 */
function validPattern(text: string): boolean {
  try {
    new RegExp(text)
    return true
  } catch {
    return false
  }
}

/** 结构校验：逐项给 `keyPath`，一次收齐所有问题 */
export function validateRecipe(input: unknown): SchemaResult {
  const errors: RecipeIssue[] = []
  const add = (keyPath: string, message: string): void => {
    errors.push(keyIssue(keyPath, message))
  }

  if (!isRecord(input)) {
    return { ok: false, errors: [keyIssue('', '配方顶层必须是键值映射')] }
  }

  const v2 = isRecipeV2Enabled()

  const id = input.id
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    add('id', 'id 只能用小写字母、数字与连字符，且不能以连字符开头')
  }

  const name = input.name
  if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > NAME_MAX_LENGTH) {
    add('name', `name 必填且不超过 ${NAME_MAX_LENGTH} 字`)
  }

  const match = input.match
  if (match !== undefined && typeof match !== 'string') add('match', 'match 必须是字符串')

  const engine = input.engine
  const entryRaw = input.entry
  // v2 形态的判据：写了 `entry` 或把 `engine` 写成对象（v1 的 engine 恒为字符串）
  const v2Form = v2 && (entryRaw !== undefined || isRecord(engine))
  const entryOk = v2Form && isRecord(entryRaw) && isRecord(entryRaw.detail) && nonEmptyString(entryRaw.detail.url)
  if (v2Form && !entryOk) add('entry', 'entry.detail.url 必填')
  const useList = !v2Form || !entryOk
  if (v2Form && entryOk && isRecord(input.list)) add('entry', 'list 与 entry.detail 必须恰好出现一个')

  if (typeof engine === 'string') {
    if (!(RECIPE_ENGINES as readonly string[]).includes(engine)) {
      add('engine', `engine 只能是 ${RECIPE_ENGINES.join(' / ')}`)
    } else if (v2Form && engine === 'browser') {
      // v2 的 browser 必须带 wait，字符串写法给不出 wait，故不合成 `{ type: 'browser' }`
      add('engine.wait', 'browser 引擎必须给 wait.selector 与 wait.timeoutMs')
    }
  } else if (isRecord(engine) && (engine.type === 'http' || engine.type === 'browser')) {
    if (!v2) {
      // 回滚：开关关闭时对象形态不认，免得对象 engine 被当成 v1 `Recipe` 的字符串引擎
      add('engine', `engine 只能是 ${RECIPE_ENGINES.join(' / ')}`)
    } else if (engine.type === 'browser') {
      const wait = engine.wait
      if (!isRecord(wait)) {
        add('engine.wait', 'browser 引擎必须给 wait.selector 与 wait.timeoutMs')
      } else {
        if (!nonEmptyString(wait.selector)) add('engine.wait.selector', 'wait.selector 必填')
        if (typeof wait.timeoutMs !== 'number' || !(wait.timeoutMs > 0)) add('engine.wait.timeoutMs', 'wait.timeoutMs 必须是正数')
      }
    }
  } else {
    add('engine', `engine 只能是 ${RECIPE_ENGINES.join(' / ')} 或 { type, wait }`)
  }

  const list = input.list
  let listUrl = ''
  let listItem = ''
  let pagination: RecipePagination | undefined
  if (useList) {
    if (!isRecord(list)) {
      add('list', 'list 必填')
    } else {
      if (!nonEmptyString(list.url) || (!list.url.includes('{page}') && !list.url.includes('{cursor}'))) {
        add('list.url', 'list.url 必须含 {page} 或 {cursor} 占位符')
      } else {
        listUrl = list.url
      }
      if (!nonEmptyString(list.item)) {
        add('list.item', 'list.item 必填（列表项选择器或路径）')
      } else {
        listItem = list.item
      }
      if (list.pagination !== undefined) {
        const p = list.pagination
        if (!isRecord(p)) {
          add('list.pagination', 'list.pagination 必须是键值映射')
        } else if (typeof p.type !== 'string' || !(PAGINATION_TYPES as readonly string[]).includes(p.type)) {
          add('list.pagination.type', `分页类型只能是 ${PAGINATION_TYPES.join(' / ')}`)
        } else if (typeof p.max !== 'number' && !nonEmptyString(p.endSelector)) {
          add('list.pagination.max', '分页必须有终止条件：max 或 endSelector')
        } else {
          pagination = {
            type: p.type as RecipePagination['type'],
            ...(typeof p.max === 'number' ? { max: p.max } : {}),
            ...(nonEmptyString(p.endSelector) ? { endSelector: p.endSelector } : {}),
            ...(nonEmptyString(p.cursor) ? { cursor: p.cursor } : {}),
          }
        }
      }
    }
  }

  const fields: Record<string, RecipeField | RecipeFieldV2> = {}
  const rawFields = input.fields
  if (!isRecord(rawFields) || Object.keys(rawFields).length === 0) {
    add('fields', 'fields 至少要有 1 个字段')
  } else {
    for (const [key, rawField] of Object.entries(rawFields)) {
      const at = `fields.${key}`
      if (!isRecord(rawField)) {
        add(at, '字段定义必须是键值映射')
        continue
      }
      if (v2Form) {
        if (typeof rawField.from !== 'string' || !(FIELD_V2_FROM as readonly string[]).includes(rawField.from)) {
          add(`${at}.from`, `取数方式只能是 ${FIELD_V2_FROM.join(' / ')}`)
        }
        // `from: 'label'` 必须给 label：它的值取自 `#info` 里同名标签后的 `.attrs`，没有 selector 可退
        if (rawField.from === 'label' && !nonEmptyString(rawField.label)) {
          add(`${at}.label`, 'from: label 必须给 label（如「导演」「主演」）')
        }
        for (const [i, rawTransform] of (Array.isArray(rawField.transforms) ? rawField.transforms : []).entries()) {
          const transform = String(rawTransform)
          const colon = transform.indexOf(':')
          const transformName = colon < 0 ? transform : transform.slice(0, colon)
          if (!(FIELD_V2_TRANSFORMS as readonly string[]).includes(transformName)) {
            add(`${at}.transforms[${i}]`, `未知变换：${transformName}`)
          } else if (transformName === 'removePattern' && !validPattern(transform.slice(colon + 1))) {
            add(`${at}.transforms[${i}]`, `removePattern 的正则不合法：${transform.slice(colon + 1)}`)
          }
        }
        if (rawField.pattern !== undefined && (typeof rawField.pattern !== 'string' || !validPattern(rawField.pattern))) {
          add(`${at}.pattern`, 'pattern 必须是合法正则')
        }
        if (rawField.type !== undefined && !(FIELD_V2_TYPES as readonly string[]).includes(String(rawField.type))) {
          add(`${at}.type`, `字段类型只能是 ${FIELD_V2_TYPES.join(' / ')}`)
        }
        const scope = rawField.scopeList
        if (scope !== undefined) {
          if (!isRecord(scope) || !nonEmptyString(scope.selector)) add(`${at}.selector`, 'scopeList.selector 必填')
          if (!isRecord(scope) || !nonEmptyString(scope.item)) add(`${at}.item`, 'scopeList.item 必填')
          if (rawField.key === undefined) add(`${at}.key`, 'scopeList 必须给 key')
        }
        if (isRecord(rawField.where)) {
          for (const op of Object.keys(rawField.where).filter((k) => k !== 'scope')) {
            if (!(FIELD_V2_WHERE_OPS as readonly string[]).includes(op)) add(`${at}.where.${op}`, `未知过滤操作符：${op}`)
          }
        }
        fields[key] = rawField as unknown as RecipeFieldV2
        continue
      }
      const from = rawField.from
      if (typeof from !== 'string' || !(FIELD_SOURCES as readonly string[]).includes(from)) {
        add(`${at}.from`, `取数方式只能是 ${FIELD_SOURCES.join(' / ')}`)
        continue
      }
      if (from === 'css' || from === 'xpath') {
        if (!nonEmptyString(rawField.selector)) {
          add(`${at}.selector`, 'css / xpath 必须给 selector')
          continue
        }
      } else if (!nonEmptyString(rawField.path)) {
        add(`${at}.path`, 'jsonld / api 必须给 path')
        continue
      }
      if (rawField.type !== undefined && (typeof rawField.type !== 'string' || !(FIELD_TYPES as readonly string[]).includes(rawField.type))) {
        add(`${at}.type`, `字段类型只能是 ${FIELD_TYPES.join(' / ')}`)
        continue
      }
      fields[key] = {
        from: from as FieldSource,
        ...(nonEmptyString(rawField.selector) ? { selector: rawField.selector } : {}),
        ...(nonEmptyString(rawField.path) ? { path: rawField.path } : {}),
        ...(typeof rawField.type === 'string' ? { type: rawField.type } : {}),
        ...(nonEmptyString(rawField.attr) ? { attr: rawField.attr } : {}),
      }
    }
  }

  let target: RecipeTarget | 'auto' | undefined
  let map: Record<string, string> | undefined
  const normalize = input.normalize
  if (!isRecord(normalize)) {
    add('normalize', 'normalize 必填')
  } else {
    if (typeof normalize.target !== 'string' || (normalize.target !== 'auto' && !(RECIPE_TARGETS as readonly string[]).includes(normalize.target))) {
      add('normalize.target', `normalize.target 只能是 ${RECIPE_TARGETS.join(' / ')} 或 auto`)
    } else if (normalize.target === 'auto' && !v2) {
      add('normalize.target', `normalize.target 只能是 ${RECIPE_TARGETS.join(' / ')}`)
    } else {
      target = normalize.target as RecipeTarget | 'auto'
    }
    if (normalize.map !== undefined) {
      if (!isRecord(normalize.map)) {
        add('normalize.map', 'normalize.map 必须是键值映射')
      } else {
        map = {}
        for (const [k, v] of Object.entries(normalize.map)) {
          if (typeof v !== 'string') add(`normalize.map.${k}`, '映射值必须是字符串')
          else map[k] = v
        }
      }
    }
  }

  let rate: { concurrency: number; delayMs: number } = { ...DEFAULT_RATE }
  if (input.rate !== undefined) {
    const raw = input.rate
    if (!isRecord(raw)) {
      add('rate', 'rate 必须是键值映射')
    } else {
      const concurrency = typeof raw.concurrency === 'number' ? raw.concurrency : DEFAULT_RATE.concurrency
      const delayMs = typeof raw.delayMs === 'number' ? raw.delayMs : DEFAULT_RATE.delayMs
      if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
        add('rate.concurrency', `rate.concurrency 必须在 1–${MAX_CONCURRENCY} 之间`)
      }
      if (!Number.isFinite(delayMs) || delayMs < MIN_DELAY_MS) {
        add('rate.delayMs', `rate.delayMs 不能小于 ${MIN_DELAY_MS}ms`)
      }
      rate = { concurrency, delayMs }
    }
  }

  if (errors.length > 0) return { ok: false, errors }

  const header = {
    id: id as string,
    name: (name as string).trim(),
    ...(typeof match === 'string' ? { match } : {}),
  }

  if (v2Form && entryOk) {
    return {
      ok: true,
      recipe: {
        ...header,
        engine: (isRecord(engine) ? engine : { type: engine }) as RecipeEngineV2,
        entry: entryRaw as RecipeV2['entry'],
        fields: fields as Record<string, RecipeFieldV2>,
        normalize: { target: target as RecipeTarget | 'auto' },
        rate,
      },
    }
  }

  return {
    ok: true,
    recipe: {
      ...header,
      engine: engine as RecipeEngine,
      list: { url: listUrl, item: listItem, ...(pagination ? { pagination } : {}) },
      fields: fields as Record<string, RecipeField>,
      normalize: { target: target as RecipeTarget, ...(map ? { map } : {}) },
      rate,
    },
  }
}
