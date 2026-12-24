import test from 'node:test'
import assert from 'node:assert/strict'
import { parseYamlSubset } from '../src/recipe/parse.ts'
import { checkRecipeText } from '../src/recipe/validate.ts'
import { RECIPE_TEMPLATES, TEMPLATE_NAMES } from '../src/recipe/templates.ts'

/** 设计样例（`servcies/pc/crawler/index.md:235-254`），只要求解析层通过 */
const DESIGN_SAMPLE = `id: example-movie-site
name: 示例电影站
match: "https://example.com/movie/*"
engine: browser            # http | browser
list:
  url: "https://example.com/movies?page={page}"
  item: ".movie-item"
  pagination: { type: "page", max: 50 }
fields:
  title:  { from: "css", selector: ".title", type: "text" }
  year:   { from: "css", selector: ".year", type: "number" }
  poster: { from: "attr", selector: "img", attr: "src" }
  rating: { from: "jsonld", path: "aggregateRating.ratingValue" }
  tags:   { from: "css", selector: ".tags a", type: "list" }
normalize:
  target: "Movie"          # Movie / TVSeries / Season / Episode / Music / Album / Audiobook
  map: { title: "zhName", year: "releaseYear", poster: "poster" }
rate: { concurrency: 2, delayMs: 800 }
`

function recipeYaml(over: { id?: string; name?: string; fields?: string; rate?: string } = {}): string {
  return `id: ${over.id ?? 'probe-recipe'}
name: ${over.name ?? '探针'}
engine: http
list:
  url: "https://example.com/list?page={page}"
  item: ".item"
  pagination: { type: "page", max: 5 }
fields:
${over.fields ?? '  title: { from: "css", selector: "h1" }'}
normalize:
  target: "Movie"
rate: ${over.rate ?? '{ concurrency: 2, delayMs: 800 }'}
`
}

test('P5 TC-B0-07 合法配方两层校验都过、四模板可用（valid recipe passes both layers）', () => {
  const parsed = parseYamlSubset(DESIGN_SAMPLE)
  assert.equal(parsed.ok, true, '设计样例解析成功')
  if (!parsed.ok) return
  const normalize = parsed.value.normalize as Record<string, unknown>
  assert.equal(normalize.target, 'Movie')

  const valid = checkRecipeText(RECIPE_TEMPLATES['generic-list'])
  assert.equal(valid.ok, true, 'valid recipe passes both layers')

  for (const name of TEMPLATE_NAMES) {
    const r = checkRecipeText(RECIPE_TEMPLATES[name])
    assert.equal(r.ok, true, `模板 ${name} 结构校验通过`)
  }

  for (const engine of ['http', 'browser']) {
    const yaml = RECIPE_TEMPLATES['generic-list'].replace('engine: http', `engine: ${engine}`)
    const r = checkRecipeText(yaml)
    assert.equal(r.ok, true, `engine: ${engine} 通过结构层`)
  }

  const variants: Record<string, string> = {
    css: '  title: { from: "css", selector: "h1" }',
    xpath: '  title: { from: "xpath", selector: "//h1" }',
    jsonld: '  title: { from: "jsonld", path: "name" }',
    api: '  title: { from: "api", path: "data.name" }',
  }
  for (const [from, field] of Object.entries(variants)) {
    const r = checkRecipeText(recipeYaml({ fields: field }))
    assert.equal(r.ok, true, `from: ${from} 通过结构层`)
  }
})

test('P5 TC-B0-08 缺 normalize.target / 缺 selector 拒且带键路径（E_RECIPE_INVALID / fields.title.selector）', () => {
  const noTarget = checkRecipeText(RECIPE_TEMPLATES['generic-list'].replace('  target: "Movie"\n', ''))
  assert.equal(noTarget.ok, false, '缺 normalize.target 被拒')
  if (!noTarget.ok) {
    assert.equal(noTarget.errors[0].code, 'E_RECIPE_INVALID')
    assert.ok(
      noTarget.errors.some((e) => (e.keyPath ?? '').includes('normalize.target')),
      'normalize.target 键路径',
    )
  }

  const noSelector = checkRecipeText(
    RECIPE_TEMPLATES['generic-list'].replace(
      'title: { from: "css", selector: ".title", type: "text" }',
      'title: { from: "css", type: "text" }',
    ),
  )
  assert.equal(noSelector.ok, false, 'fields.title 缺 selector 被拒')
  if (!noSelector.ok) {
    assert.ok(
      noSelector.errors.some((e) => e.keyPath === 'fields.title.selector'),
      'fields.title.selector',
    )
  }

  for (const target of ['movie', 'Film']) {
    const r = checkRecipeText(RECIPE_TEMPLATES['generic-list'].replace('target: "Movie"', `target: "${target}"`))
    assert.equal(r.ok, false, `normalize.target=${target} 被拒`)
  }

  const noEnd = checkRecipeText(
    RECIPE_TEMPLATES['generic-list'].replace('pagination: { type: "page", max: 20 }', 'pagination: { type: "page" }'),
  )
  assert.equal(noEnd.ok, false, '分页无终止条件被拒')
  if (!noEnd.ok) {
    assert.ok(noEnd.errors.some((e) => (e.keyPath ?? '').startsWith('list.pagination')), 'list.pagination 键路径')
    assert.doesNotMatch(noEnd.errors.map((e) => e.message).join(' '), /YAMLException|yaml: |at line/)
  }
})

test('P5 TC-B0-09 rate limits 越界 / 多文档 / 语法错三类都拒（rate limits / multi document rejected）', () => {
  const withRate = (concurrency: number, delayMs: number): string =>
    recipeYaml({ rate: `{ concurrency: ${concurrency}, delayMs: ${delayMs} }` })

  for (const concurrency of [3, 999]) {
    const r = checkRecipeText(withRate(concurrency, 800))
    assert.equal(r.ok, false, `concurrency=${concurrency} 被拒`)
    if (!r.ok) assert.ok(r.errors.some((e) => e.keyPath === 'rate.concurrency'))
  }
  assert.equal(checkRecipeText(withRate(2, 800)).ok, true, 'concurrency=2 通过')
  assert.equal(checkRecipeText(withRate(1, 300)).ok, true, 'concurrency=1 / delayMs=300 通过')

  const slow = checkRecipeText(withRate(2, 299))
  assert.equal(slow.ok, false, 'delayMs=299 被拒')
  if (!slow.ok) assert.ok(slow.errors.some((e) => e.keyPath === 'rate.delayMs'))

  const base = RECIPE_TEMPLATES['generic-list']
  const multi = checkRecipeText(`${base}---\n${base}`)
  assert.equal(multi.ok, false, 'multi document rejected')
  if (!multi.ok) {
    assert.equal(multi.errors.length, 1, '多文档只给一条理由')
    assert.match(multi.errors[0].message, /只允许一个配方/)
  }

  const badIndent = checkRecipeText(base.replace('  item: ".item"', '   item: ".item"'))
  assert.equal(badIndent.ok, false, '缩进坏被拒')
  if (!badIndent.ok) {
    assert.ok((badIndent.errors[0].line ?? 0) >= 1, '语法错带行号')
    assert.ok((badIndent.errors[0].column ?? 0) >= 1, '语法错带列号')
  }

  const messages = [
    checkRecipeText(withRate(3, 800)),
    checkRecipeText(withRate(2, 299)),
    multi,
    badIndent,
  ].map((r) => (r.ok ? '' : r.errors[0].message))
  assert.equal(new Set(messages).size, messages.length, '四类错误文案互不相同')
})

test('P5 TC-B0-10 重复键 / 极值 / 行号起点（duplicate key / name length bounds）', () => {
  const duplicate = checkRecipeText(RECIPE_TEMPLATES['generic-list'].replace('name: 普通列表页模板', 'name: 普通列表页模板\nname: 又一个名字'))
  assert.equal(duplicate.ok, false, 'duplicate key')
  if (!duplicate.ok) {
    assert.equal(duplicate.errors[0].line, 4, '指向第二次出现的那一行')
    assert.match(duplicate.errors[0].message, /重复的键/)
  }

  for (const empty of ['', '\n\n', '# 只有注释\n', '   \n']) {
    const r = checkRecipeText(empty)
    assert.equal(r.ok, false, '空文件 / 只有注释被拒')
    if (!r.ok) assert.ok((r.errors[0].line ?? 1) >= 1, '行号从 1 起')
  }

  assert.equal(checkRecipeText(recipeYaml()).ok, true, 'fields 恰好 1 个通过')
  const noFields = checkRecipeText(recipeYaml({ fields: '' }))
  assert.equal(noFields.ok, false, 'fields 0 个被拒')

  assert.equal(checkRecipeText(recipeYaml({ name: 'a'.repeat(40) })).ok, true, 'name 40 字通过')
  const longName = checkRecipeText(recipeYaml({ name: 'a'.repeat(41) }))
  assert.equal(longName.ok, false, 'name length bounds：41 字被拒')

  for (const id of ['Probe', 'pro be', 'pro_be']) {
    assert.equal(checkRecipeText(recipeYaml({ id })).ok, false, `id=${id} 被拒`)
  }
  assert.equal(checkRecipeText(recipeYaml({ id: 'a-1-b' })).ok, true, 'id=a-1-b 通过')
})
