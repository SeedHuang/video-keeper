### Task 1: schema 双形态与字段级语法（B0）

**S**：S-01、S-02、S-05、S-07｜**TC**：TC-B0-01、TC-B0-02、TC-B0-04、TC-B0-05

**Files:**
- Create: `apps/crawler/src/flags.ts`
- Modify: `apps/crawler/src/recipe/schema.ts`（6–7 行枚举、36–45 行 `Recipe`、81–84 行 `engine`、86–120 行 `list`、122–159 行 `fields`、161–183 行 `normalize`）
- Modify: `apps/crawler/src/recipe/errors.ts`（`keyPath` 注释补 v2 形态）
- Test: `apps/crawler/test/recipe-v2.test.ts`

**Interfaces:**
- Consumes: `keyIssue(keyPath: string, message: string): RecipeIssue`（`apps/crawler/src/recipe/errors.ts:15`）；`parseYamlSubset(text)`（已支持行内 `{}` / `[]`）；`validRecipeYaml()`（`apps/crawler/test/support.ts:114`）；`RECIPE_TEMPLATES`（`apps/crawler/src/recipe/templates.ts:2`）
- Produces: `isRecipeV2Enabled(): boolean`；`type RecipeEngineV2 = { type: 'http' } | { type: 'browser'; wait: { selector: string; timeoutMs: number } }`；`interface RecipeV2 { id; name; match?; engine: RecipeEngineV2; entry: { detail: { url: string } }; fields: Record<string, RecipeFieldV2>; normalize: { target: RecipeTarget | 'auto' }; rate?: { concurrency: number; delayMs: number } }`；`isRecipeV2(recipe: Recipe | RecipeV2): recipe is RecipeV2`；`validateRecipe(input): { ok: true; recipe: Recipe | RecipeV2 } | { ok: false; errors: RecipeIssue[] }`（与 spec §3.1 同签名；`Recipe` 仍是 v1 原名不动）

- [ ] **Step 1: 写失败用例**（`apps/crawler/test/recipe-v2.test.ts` 新建）

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { findElements } from '../src/engine/runner.ts'
import { RECIPE_TARGETS, type RecipeV2 } from '../src/recipe/schema.ts'
import { RECIPE_TEMPLATES } from '../src/recipe/templates.ts'
import { checkRecipeObject, checkRecipeText } from '../src/recipe/validate.ts'
import { validRecipeYaml } from './support.ts'

const v2Sample: RecipeV2 = {
  id: 'douban-subject',
  name: '豆瓣详情',
  engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
  entry: { detail: { url: '{{url}}' } },
  fields: {
    title: { from: 'css', selector: 'h1 span[property="v:itemreviewed"]', transforms: ['removePattern:\\((?:19|20)\\d{2}\\)', 'takeBeforeLatin'] },
    genres: { from: 'css', selector: '#info span[property="v:genre"]', list: true },
    poster: { from: 'attr', selector: '#mainpic img', attr: 'src' },
  },
  normalize: { target: 'auto' },
}

test('P5.1 TC-B0-01 v1 sample still parses', () => {
  const checked = checkRecipeText(validRecipeYaml())
  assert.equal(checked.ok, true, 'v1 sample still parses')
  if (!checked.ok || !('list' in checked.recipe)) return
  assert.match(checked.recipe.list.url, /\{page\}/)
  assert.ok((RECIPE_TARGETS as readonly string[]).includes(checked.recipe.normalize.target))
})

test('P5.1 TC-B0-01 four templates parse', () => {
  for (const [id, text] of Object.entries(RECIPE_TEMPLATES)) {
    assert.equal(checkRecipeText(text).ok, true, `four templates parse：${id}`)
  }
})

test('P5.1 TC-B0-02 keyPath entry', () => {
  const missing = checkRecipeObject({ ...v2Sample, entry: undefined })
  assert.equal(missing.ok, false)
  if (!missing.ok) assert.equal(missing.errors[0].keyPath, 'entry', 'keyPath entry')
  const both = checkRecipeObject({ ...v2Sample, list: { url: 'https://example.com/l?page={page}', item: '.item' } })
  assert.equal(both.ok, false)
  if (!both.ok) assert.equal(both.errors[0].keyPath, 'entry')
})

test('P5.1 TC-B0-02 unknown from keyPath', () => {
  const bad = checkRecipeObject({ ...v2Sample, fields: { ...v2Sample.fields, poster: { from: 'regex', selector: '#mainpic img' } } })
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.ok(bad.errors.some((e) => e.keyPath === 'fields.poster.from'), 'unknown from keyPath')
})

test('P5.1 TC-B0-02 unknown transform keyPath', () => {
  const bad = checkRecipeObject({
    ...v2Sample,
    fields: { ...v2Sample.fields, title: { from: 'css', selector: 'h1', transforms: ['removePattern:\\(', 'takeBeforeLatin'] } },
  })
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.ok(bad.errors.some((e) => e.keyPath === 'fields.title.transforms[0]'), 'unknown transform keyPath')
  const scopeMissing = checkRecipeObject({ ...v2Sample, fields: { cast: { from: 'css', scopeList: { item: 'span' }, key: 'name' } } })
  if (!scopeMissing.ok) assert.ok(scopeMissing.errors.some((e) => e.keyPath === 'fields.cast.selector'))
  const badOp = checkRecipeObject({ ...v2Sample, fields: { cast: { from: 'css', scopeList: { selector: 'ul', item: 'li' }, where: { role: 'eq' }, key: 'name' } } })
  if (!badOp.ok) assert.ok(badOp.errors.some((e) => e.keyPath === 'fields.cast.where.role'))
  const noKey = checkRecipeObject({ ...v2Sample, fields: { characters: { from: 'css', scopeList: { selector: 'ul', item: 'li' } } } })
  if (!noKey.ok) assert.ok(noKey.errors.some((e) => e.keyPath === 'fields.characters.key'))
})

test('P5.1 TC-B0-04 attr both spellings same value', () => {
  const snapshot = '<img id="mainpic" src="https://img.example.com/p.jpg" />'
  const v1 = checkRecipeObject({ ...v2Sample, fields: { poster: { from: 'css', type: 'attr', selector: 'img', attr: 'src' } } })
  const v2 = checkRecipeObject({ ...v2Sample, fields: { poster: { from: 'attr', selector: 'img', attr: 'src' } } })
  assert.equal(v1.ok, true, 'attr both spellings same value')
  assert.equal(v2.ok, true, 'attr both spellings same value')
  const readAttr = (selector: string): string | null => {
    const found = findElements(snapshot, selector)
    const m = found.length === 0 ? null : /\bsrc\s*=\s*"([^"]*)"/.exec(found[0].attrs)
    return m ? m[1] : null
  }
  assert.equal(readAttr('img'), 'https://img.example.com/p.jpg')
})

test('P5.1 TC-B0-04 attr from wins over type', () => {
  const both = checkRecipeObject({
    ...v2Sample,
    fields: { poster: { from: 'attr', type: 'attr', selector: 'img', attr: 'src' } as unknown as RecipeV2['fields']['poster'] },
  })
  assert.equal(both.ok, true, 'attr from wins over type')
})

test('P5.1 TC-B0-05 v2 off falls back to v1', () => {
  process.env.KEEPER_RECIPE_V2 = '0'
  try {
    const checked = checkRecipeObject(v2Sample)
    assert.equal(checked.ok, false)
    if (!checked.ok) assert.ok(checked.errors.some((e) => e.keyPath === 'list'), 'v2 off falls back to v1')
  } finally {
    delete process.env.KEEPER_RECIPE_V2
  }
})

test('P5.1 TC-B0-05 v2 on by default', () => {
  assert.equal(checkRecipeObject(v2Sample).ok, true, 'v2 on by default')
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` → 期望 `FAIL`（非 0）：`engine` 传对象时 `validateRecipe` 报 `engine 只能是 http / browser`；v2 样本同时被 `list 必填` 与 `normalize.target`（不认 `auto`）连报；`schema.ts` 未导出 `RecipeV2` / `isRecipeV2`，用例 import 处先红，`# fail >= 5`。

- [ ] **Step 3: 最小实现**

```ts
// apps/crawler/src/flags.ts（新建）
/** S-05 回滚开关：只读环境变量，`0` 时 v2 分支关闭 */
export function isRecipeV2Enabled(): boolean {
  return process.env.KEEPER_RECIPE_V2 !== '0'
}

/** S-17 回滚开关：`0` 时 browser 配方恢复 415 */
export function isBrowserEngineEnabled(): boolean {
  return process.env.KEEPER_BROWSER_ENGINE !== '0'
}
```

```ts
// apps/crawler/src/recipe/schema.ts（新增类型，放在 Recipe 之后）
export type RecipeEngineV2 =
  | { type: 'http' }
  | { type: 'browser'; wait: { selector: string; timeoutMs: number } }

export interface RecipeFieldV2 {
  from: 'css' | 'attr' | 'label'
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
```

```ts
// validateRecipe 内：替换 81–120 行的 engine 与 list 两段
const engine = input.engine
const entryRaw = input.entry
const v2 = isRecipeV2Enabled()

if (typeof engine === 'string') {
  if (!(RECIPE_ENGINES as readonly string[]).includes(engine)) add('engine', `engine 只能是 ${RECIPE_ENGINES.join(' / ')}`)
} else if (isRecord(engine) && (engine.type === 'http' || engine.type === 'browser')) {
  if (engine.type === 'browser') {
    const wait = engine.wait
    if (!isRecord(wait)) add('engine.wait', 'browser 引擎必须给 wait.selector 与 wait.timeoutMs')
    else {
      if (!nonEmptyString(wait.selector)) add('engine.wait.selector', 'wait.selector 必填')
      if (typeof wait.timeoutMs !== 'number' || !(wait.timeoutMs > 0)) add('engine.wait.timeoutMs', 'wait.timeoutMs 必须是正数')
    }
  }
} else {
  add('engine', `engine 只能是 ${RECIPE_ENGINES.join(' / ')} 或 { type, wait }`)
}

const entryOk = v2 && isRecord(entryRaw) && isRecord(entryRaw.detail) && nonEmptyString(entryRaw.detail.url)
if (v2 && !entryOk) add('entry', 'entry.detail.url 必填')
const useList = !v2 || !entryOk
if (v2 && entryOk && isRecord(input.list)) add('entry', 'list 与 entry.detail 必须恰好出现一个')
if (useList) {
  // …原 86–120 行 list 校验整体搬进这个分支，不改一行判据
}
```

```ts
// validateRecipe 内：fields 循环里 v2 白名单分支（v1 分支原样保留在后面）
const FIELD_V2_FROM = ['css', 'attr', 'label'] as const
const FIELD_V2_TRANSFORMS = ['trim', 'strip', 'takeBeforeLatin', 'removePattern'] as const
const FIELD_V2_TYPES = ['text', 'number', 'minutes'] as const

for (const [key, rawField] of Object.entries(rawFields)) {
  const at = `fields.${key}`
  if (!isRecord(rawField)) {
    add(at, '字段定义必须是键值映射')
    continue
  }
  if (v2 && isRecord(engine)) {
    if (typeof rawField.from !== 'string' || !(FIELD_V2_FROM as readonly string[]).includes(rawField.from)) {
      add(`${at}.from`, `取数方式只能是 ${FIELD_V2_FROM.join(' / ')}`)
      continue
    }
    for (const [i, t] of (Array.isArray(rawField.transforms) ? rawField.transforms : []).entries()) {
      const name = String(t).split(':')[0]
      if (!(FIELD_V2_TRANSFORMS as readonly string[]).includes(name)) add(`${at}.transforms[${i}]`, `未知变换：${name}`)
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
        if (!['contains', 'notContains', 'startsWith'].includes(op)) add(`${at}.where.${op}`, `未知过滤操作符：${op}`)
      }
    }
    fields[key] = rawField as RecipeFieldV2
    continue
  }
  // …原 133–158 行 v1 字段校验不删不改
}
```

```ts
// validateRecipe 内：normalize.target 收 'auto'（TC-B0-09 的 keyPath 仍是 normalize.target）
let targetValue: RecipeTarget | 'auto' | undefined
if (typeof normalize.target !== 'string' || (normalize.target !== 'auto' && !(RECIPE_TARGETS as readonly string[]).includes(normalize.target))) {
  add('normalize.target', `normalize.target 只能是 ${RECIPE_TARGETS.join(' / ')} 或 auto`)
} else {
  targetValue = normalize.target as RecipeTarget | 'auto'
}
// 返回体：v2 时不带 list、带 entry
if (v2 && entryOk) return { ok: true, recipe: { id, name, engine: engine as RecipeEngineV2, entry: entryRaw, fields, normalize: { target: targetValue! }, rate } }
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/crawler/src/flags.ts apps/crawler/src/recipe/schema.ts apps/crawler/src/recipe/errors.ts apps/crawler/test/recipe-v2.test.ts; git commit -m "feat(p5.1): 配方 schema 收 v1/v2 双形态与字段级白名单"`。


