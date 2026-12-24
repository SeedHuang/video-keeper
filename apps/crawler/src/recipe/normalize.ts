import { RECIPE_TARGETS, type RecipeFieldV2, type RecipeTarget, type RecipeV2 } from './schema.ts'

export interface NormalizedRecipe {
  title: string
  year: number | null
  episodes: number | null
  characters: Record<string, string>
  directors: { name: string; role: string }[]
  cast: { actor: string; character: string }[]
}

/** S-06：显式优先；无显式时 episodes > 0 判 TVSeries，否则 Movie；结果只落七型大写枚举 */
export function targetOf(raw: Record<string, unknown>, explicit?: RecipeTarget | 'auto'): RecipeTarget {
  if (explicit !== undefined && explicit !== 'auto') {
    if (!(RECIPE_TARGETS as readonly string[]).includes(explicit)) {
      throw new Error(`normalize.target 只能是 ${RECIPE_TARGETS.join(' / ')} 或 auto`)
    }
    return explicit
  }
  const episodes = raw.episodes
  return typeof episodes === 'number' && episodes > 0 ? 'TVSeries' : 'Movie'
}

function flatten(raw: unknown): string[] {
  if (raw === null || raw === undefined) return []
  if (Array.isArray(raw)) return raw.flatMap(flatten)
  if (typeof raw === 'object') return [String((raw as Record<string, unknown>).text ?? '')]
  return [String(raw)]
}

function applyOne(value: string, transform: string): string {
  const name = transform.split(':')[0]
  const arg = transform.slice(name.length + 1)
  if (name === 'trim') return value.trim()
  if (name === 'strip') return value.replace(/\s+/g, ' ').trim()
  if (name === 'takeBeforeLatin') return value.replace(/[A-Za-z].*$/, '').trim()
  if (name === 'removePattern') return value.replace(new RegExp(arg, 'g'), '').trim()
  return value
}

/** S-03：sources 顺序合并 → 变换 → drop 剔除 → unique 去重保序；`key` 用于接桥返回的「按字段名取键」形态 */
export function readFieldValues(field: RecipeFieldV2, raw: Record<string, unknown>, key?: string): string[] {
  const sources = field.sources ?? [{ selector: field.selector ?? '', attr: field.attr }]
  const values: string[] = []
  const write = (v: string): void => {
    // `pattern` 是「从整段文本里提取」，匹配不到就当没取到，别把整段原样带下去
    let base = v
    if (field.pattern !== undefined) {
      const found = new RegExp(field.pattern).exec(base)
      base = found === null ? '' : found[0]
    }
    const next = (field.transforms ?? []).reduce(applyOne, base).trim()
    if (next !== '' && next !== field.drop) values.push(next)
  }
  if (field.scopeList) {
    // `scopeList.item` 是桥逐条枚举行的选择器，行内取值键是 `key`
    const rowKey = field.key ?? field.scopeList.item
    for (const row of asRows(raw[field.scopeList.selector])) {
      if (!matchesWhere(row, field.where)) continue
      write(String(row[rowKey] ?? ''))
    }
  } else {
    for (const source of sources) {
      const cell = raw[source.selector] ?? (key === undefined ? undefined : raw[key])
      for (const value of flatten(cell)) write(value)
    }
  }
  return field.unique ? [...new Set(values)] : values
}

function asRows(raw: unknown): Record<string, unknown>[] {
  return Array.isArray(raw) ? (raw.filter((v) => typeof v === 'object' && v !== null) as Record<string, unknown>[]) : []
}

function matchesWhere(row: Record<string, unknown>, where?: RecipeFieldV2['where']): boolean {
  if (!where) return true
  const cell = String(row[where.scope] ?? '')
  if (where.contains !== undefined && !cell.includes(where.contains)) return false
  if (where.notContains !== undefined && cell.includes(where.notContains)) return false
  if (where.startsWith !== undefined && !cell.startsWith(where.startsWith)) return false
  return true
}

/** S-20：normalized 全键组装；`characters` 先按 scopeList 的 key/value，再按 cast↔characters 同序配对 */
export function normalizeRecipe(recipe: RecipeV2, raw: Record<string, unknown>): NormalizedRecipe {
  const pick = (key: string): string[] => {
    const field = recipe.fields[key]
    return field ? readFieldValues(field, raw, key) : flatten(raw[key])
  }
  const title = pick('title')[0] ?? ''
  const yearText = pick('year')[0] ?? ''
  const yearMatch = /(\d{4})/.exec(yearText)
  const directors = pick('directors').map((name) => ({ name, role: 'director' }))
  const castNames = pick('cast')
  const characterNames = pick('characters')
  const characters: Record<string, string> = {}
  const castField = recipe.fields.characters
  if (castField?.scopeList) {
    for (const row of asRows(raw[castField.scopeList.selector])) {
      if (!matchesWhere(row, castField.where)) continue
      const actor = String(row[castField.key ?? castField.scopeList.item] ?? '')
      const character = String(row[castField.value ?? ''] ?? '')
      if (actor !== '') characters[actor] = character
    }
  }
  if (Object.keys(characters).length === 0) {
    castNames.forEach((actor, i) => {
      if (actor !== '') characters[actor] = characterNames[i] ?? ''
    })
  }
  const cast = castNames.map((actor) => ({ actor, character: characters[actor] ?? '' }))
  const episodesText = pick('episodes')[0] ?? ''
  const episodes = /^\d+$/.test(episodesText) ? Number(episodesText) : null
  return { title, year: yearMatch ? Number(yearMatch[1]) : null, episodes, characters, directors, cast }
}
