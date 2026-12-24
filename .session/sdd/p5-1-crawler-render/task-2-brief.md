### Task 2: `recipe/normalize.ts`（B0）

**S**：S-03、S-06｜**TC**：TC-B0-06、TC-B0-07、TC-B0-08、TC-B0-09

**Files:**
- Create: `apps/crawler/src/recipe/normalize.ts`
- Test: `apps/crawler/test/normalize.test.ts`

**Interfaces:**
- Consumes: `RecipeV2`、`RecipeFieldV2`、`RecipeTarget`、`RECIPE_TARGETS`（Task 1）
- Produces: `targetOf(raw: Record<string, unknown>, explicit?: RecipeTarget | 'auto'): RecipeTarget`（spec §3.1 的 `explicit?: RecipeTarget` 上放宽一位 `| 'auto'`，返回类型不变，为满足 TC-B0-08 的 `targetOf(seriesRaw, 'auto')`）；`readFieldValues(field: RecipeFieldV2, raw: Record<string, unknown>, key?: string): string[]`（第三个参数接桥返回的「按字段名取键」形态）；`normalizeRecipe(recipe: RecipeV2, raw: Record<string, unknown>): NormalizedRecipe`，其中 `interface NormalizedRecipe { title: string; year: number | null; episodes: number | null; characters: Record<string, string>; directors: { name: string; role: string }[]; cast: { actor: string; character: string }[] }`（S-20，`episodes` 供 TC-B3-06 断言）

- [ ] **Step 1: 写失败用例**（`apps/crawler/test/normalize.test.ts` 新建）

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { RECIPE_TARGETS } from '../src/recipe/schema.ts'
import { checkRecipeObject } from '../src/recipe/validate.ts'
import { normalizeRecipe, targetOf } from '../src/recipe/normalize.ts'

const movieRaw = { title: '肖申克的救赎', year: 1994, directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯'] }
const seriesRaw = { title: '九门', year: 2026, episodes: 30, directors: ['柏杉', '司元甲'], cast: ['甲', '乙', '丙', '丁', '戊'] }

test('P5.1 TC-B0-06 targetOf movie is Movie', () => {
  assert.equal(targetOf(movieRaw), 'Movie', 'targetOf movie is Movie')
  assert.equal(targetOf({ ...movieRaw, episodes: null }), 'Movie')
  assert.equal((RECIPE_TARGETS as readonly string[]).includes(targetOf(movieRaw)), true)
  const before = JSON.stringify(movieRaw)
  targetOf(movieRaw)
  assert.equal(JSON.stringify(movieRaw), before)
})

test('P5.1 TC-B0-07 targetOf series is TVSeries', () => {
  assert.equal(targetOf(seriesRaw), 'TVSeries', 'targetOf series is TVSeries')
  assert.equal(targetOf({ ...seriesRaw, episodes: 1 }), 'TVSeries')
  assert.equal(JSON.stringify(targetOf(seriesRaw)).includes('episode'), false, 'episode value no longer leaks')
})

test('P5.1 TC-B0-08 explicit target wins', () => {
  assert.equal(targetOf(seriesRaw, 'Movie'), 'Movie', 'explicit target wins')
  assert.equal(targetOf(movieRaw, 'TVSeries'), 'TVSeries')
  assert.equal(targetOf(seriesRaw, 'auto'), 'TVSeries')
  assert.throws(() => targetOf(seriesRaw, 'tv' as never), /normalize\.target/)
  assert.equal(targetOf({ ...seriesRaw, episodes: 0 }, 'TVSeries'), 'TVSeries')
})

test('P5.1 TC-B0-09 missing episodes is Movie', () => {
  assert.equal(targetOf({ title: '肖申克的救赎', year: 1994 }), 'Movie', 'missing episodes is Movie')
  assert.equal(targetOf({ ...seriesRaw, episodes: 0 }), 'Movie')
  assert.equal(targetOf({ ...seriesRaw, episodes: '30' }), 'Movie')
  assert.equal(targetOf({ ...seriesRaw, episodes: -1 }), 'Movie')
})

test('P5.1 TC-B0-09 unknown target keyPath', () => {
  const v2Sample = {
    id: 'x', name: 'x',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css', selector: 'h1' } },
    normalize: { target: 'tv' },
  }
  const bad = checkRecipeObject(v2Sample)
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.equal(bad.errors[0].keyPath, 'normalize.target', 'unknown target keyPath')
})

test('P5.1 TC-B0-03 sources merged and cast mapped', () => {
  const recipe = {
    id: 'x', name: 'x',
    engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: {
      title: { from: 'css' as const, selector: 'h1', transforms: ['trim'] },
      directors: { from: 'css' as const, sources: [{ selector: 'd1' }, { selector: 'd2' }], unique: true, drop: '更多' },
      cast: { from: 'css' as const, scopeList: { selector: 'ul', item: 'li' }, where: { scope: 'role', contains: '演员' }, key: 'name', value: 'role' },
      characters: { from: 'css' as const, scopeList: { selector: 'ul', item: 'li' }, key: 'name', value: 'character' },
    },
    normalize: { target: 'auto' as const },
  }
  const raw = {
    title: ' 肖申克的救赎 ',
    d1: ['弗兰克·德拉邦特', '更多'],
    d2: ['弗兰克·德拉邦特'],
    ul: [
      { name: '蒂姆·罗宾斯', role: '演员', character: '安迪·杜佛兰' },
      { name: '摩根·弗里曼', role: '演员', character: '瑞德' },
    ],
  }
  const out = normalizeRecipe(recipe, raw)
  assert.equal(out.title, '肖申克的救赎')
  assert.deepEqual(out.directors, [{ name: '弗兰克·德拉邦特', role: 'director' }])
  assert.equal(out.cast.length, 2)
  assert.equal(out.cast[0].actor, '蒂姆·罗宾斯')
  assert.equal(out.characters['蒂姆·罗宾斯'], '安迪·杜佛兰')
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` → 期望 `FAIL`（非 0）：`../src/recipe/normalize.ts` 不存在，报 `ERR_MODULE_NOT_FOUND`，`# fail >= 6`。

- [ ] **Step 3: 最小实现**

```ts
// apps/crawler/src/recipe/normalize.ts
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
```

```ts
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
    const next = (field.transforms ?? []).reduce(applyOne, v).trim()
    if (next !== '' && next !== field.drop) values.push(next)
  }
  if (field.scopeList) {
    for (const row of asRows(raw[field.scopeList.selector])) {
      if (!matchesWhere(row, field.where)) continue
      write(String(row[field.scopeList.item] ?? ''))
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
```

```ts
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
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/crawler/src/recipe/normalize.ts apps/crawler/test/normalize.test.ts; git commit -m "feat(p5.1): 新增 normalize（targetOf / sources / scopeList）"`。


