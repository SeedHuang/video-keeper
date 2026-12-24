import { syntaxIssue, type RecipeIssue } from './errors.ts'
import { parseYamlSubset } from './parse.ts'
import { DEFAULT_RATE, isRecipeV2, validateRecipe, type Recipe, type RecipeV2 } from './schema.ts'

export type RecipeCheck =
  | { ok: true; recipe: Recipe | RecipeV2; json: string }
  | { ok: false; errors: RecipeIssue[] }

/** 第二层：结构校验；输入已是对象（来自 JSON 或已解析的 YAML） */
export function checkRecipeObject(input: unknown): RecipeCheck {
  const result = validateRecipe(input)
  if (!result.ok) return { ok: false, errors: result.errors }
  return { ok: true, recipe: result.recipe, json: JSON.stringify(result.recipe) }
}

/** 两层校验：YAML 解析（给行号/列号）→ 结构校验（给键路径） */
export function checkRecipeText(text: string): RecipeCheck {
  const parsed = parseYamlSubset(text)
  if (!parsed.ok) {
    return { ok: false, errors: [syntaxIssue(parsed.issue.line, parsed.issue.column, parsed.issue.reason)] }
  }
  return checkRecipeObject(parsed.value)
}

/** 配方入库只存规范化 JSON，不存原始 YAML */
export function canonicalRecipeJson(recipe: Recipe | RecipeV2): string {
  return JSON.stringify(recipe)
}

/** 回显用 YAML（GET /sources/:id 与编辑抽屉），保证能被 `checkRecipeText` 再次校验通过 */
export function renderRecipeYaml(recipe: Recipe | RecipeV2): string {
  if (isRecipeV2(recipe)) return renderRecipeV2Yaml(recipe)
  const lines: string[] = []
  lines.push(`id: ${recipe.id}`)
  lines.push(`name: ${recipe.name}`)
  if (recipe.match) lines.push(`match: "${recipe.match}"`)
  lines.push(`engine: ${recipe.engine}`)
  lines.push('list:')
  lines.push(`  url: "${recipe.list.url}"`)
  lines.push(`  item: "${recipe.list.item}"`)
  const pagination = recipe.list.pagination
  if (pagination) {
    const parts = [`type: "${pagination.type}"`]
    if (pagination.max !== undefined) parts.push(`max: ${pagination.max}`)
    if (pagination.endSelector) parts.push(`endSelector: "${pagination.endSelector}"`)
    if (pagination.cursor) parts.push(`cursor: "${pagination.cursor}"`)
    lines.push(`  pagination: { ${parts.join(', ')} }`)
  }
  lines.push('fields:')
  for (const [key, field] of Object.entries(recipe.fields)) {
    const parts = [`from: "${field.from}"`]
    if (field.selector) parts.push(`selector: "${field.selector}"`)
    if (field.path) parts.push(`path: "${field.path}"`)
    if (field.type) parts.push(`type: "${field.type}"`)
    if (field.attr) parts.push(`attr: "${field.attr}"`)
    lines.push(`  ${key}: { ${parts.join(', ')} }`)
  }
  lines.push('normalize:')
  lines.push(`  target: "${recipe.normalize.target}"`)
  if (recipe.normalize.map) {
    const parts = Object.entries(recipe.normalize.map).map(([k, v]) => `${k}: "${v}"`)
    lines.push(`  map: { ${parts.join(', ')} }`)
  }
  lines.push(`rate: { concurrency: ${recipe.rate.concurrency}, delayMs: ${recipe.rate.delayMs} }`)
  return `${lines.join('\n')}\n`
}

/** 行内 flow 写法：值一律由 `JSON.stringify` 生成，不手拼引号、反斜杠与 `#` */
function flow(entries: Array<[string, unknown]>): string {
  const body = entries
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join(', ')
  return `{ ${body} }`
}

/** v2 回显：`engine` 写成对象、`entry.detail.url` 单独占行、每字段一行 flow（含 transforms / sources / where 等） */
function renderRecipeV2Yaml(recipe: RecipeV2): string {
  const lines: string[] = []
  lines.push(`id: ${JSON.stringify(recipe.id)}`)
  lines.push(`name: ${JSON.stringify(recipe.name)}`)
  if (recipe.match !== undefined) lines.push(`match: ${JSON.stringify(recipe.match)}`)
  const engine = recipe.engine
  if (engine.type === 'http') {
    lines.push('engine: { type: "http" }')
  } else {
    const wait = flow([
      ['selector', engine.wait.selector],
      ['timeoutMs', engine.wait.timeoutMs],
    ])
    lines.push(`engine: { type: "browser", wait: ${wait} }`)
  }
  lines.push('entry:')
  lines.push(`  detail: ${flow([['url', recipe.entry.detail.url]])}`)
  lines.push('fields:')
  for (const [key, field] of Object.entries(recipe.fields)) {
    lines.push(`  ${key}: ${flow(Object.entries(field))}`)
  }
  lines.push('normalize:')
  lines.push(`  target: ${JSON.stringify(recipe.normalize.target)}`)
  const rate = recipe.rate ?? DEFAULT_RATE
  lines.push(`rate: { concurrency: ${rate.concurrency}, delayMs: ${rate.delayMs} }`)
  return `${lines.join('\n')}\n`
}
