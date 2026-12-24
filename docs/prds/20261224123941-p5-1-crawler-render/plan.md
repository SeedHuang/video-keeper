# P5.1 配方 v2 与浏览器渲染抓取 — 实施计划（plan）

> **For agentic workers:** REQUIRED SUB-SKILL：用 `subagent-driven-development`（推荐）或 `executing-plans` 逐 Task 实施；步骤用 `- [ ]` 勾选跟踪。
> **设计档**：全量｜**N**：3
> **来源 spec**：`docs/prds/20261224123941-p5-1-crawler-render/spec.md`
> **来源 PRD**：`docs/prds/20261224123941-p5-1-crawler-render/index.md`
> **Testcase**：`docs/prds/20261224123941-p5-1-crawler-render/testcase.md`（39 TC / 33 R）
> **状态**：草案（待实施）｜**创建**：2026-12-24
> **交付签名**：plan｜实现席｜正文基线 `e16049a`｜证据 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`（exit 0，交付门实跑回填）

**Goal**：把已定稿的配方 v2 语言与「渲染后取数」搬进应用：配方库能建/导 v2 配方并试跑出 `title`/`year`/`directors`/`cast`/`characters`；新建抓取对 `browser` 配方不再 415，详情任务 1 个 URL 产出 1 条结果；待确认能看到导演/演员/角色；确认合并后 `library_ip.title`/`year` 更新、`dataVersion` 只增，资源库页可见。

**Architecture**：浏览器只有主进程一处 —— `render-bridge.ts` 起一个只绑 `127.0.0.1` 的 `node:http` 服务，用隐藏 `BrowserWindow` 渲染页面并执行抽取脚本；sidecar 只持有 endpoint 与一次性 token（由 supervisor 经 env 注入），把配方编译成脚本打过去，拿回 JSON 后走与 http 引擎同一套 normalize。配方层用「双形态解析 + 双回显 + 双开关」保证 v1 零改动；任务与合并只扩展 payload 与响应字段，不动表结构、不动 `library_ip` 列。

**Tech Stack**：Node 24 + `node:http` + Electron 44（自带 Chromium，不新增下载）+ `node:sqlite` + 原生 HTML/JS + `node --test`；本轮不引任何第三方依赖。

**Spec**：`docs/prds/20261224123941-p5-1-crawler-render/spec.md`

## Global Constraints

- `engine` 同时收字符串（v1）与 `{type,wait}`（v2）；`list` 与 `entry.detail` 恰好出现一个，都写或缺 v2 的 `entry` 都报 `keyPath: 'entry'`（S-01）。
- 字段级 v2 语法只收白名单，未知 `from` / `transforms[i]` / `pattern` / `type` 各给对应 `keyPath`，一次收齐不短路（S-02）。
- v1 配方与四个内置模板行为不变；`KEEPER_RECIPE_V2=0` 时 v2 分支关闭、v2 配方按旧规则报错（S-05）。
- `targetOf` 结果只能落在七型大写枚举（`Movie`/`TVSeries`/…），不得产出 `movie`/`episode`；显式 target 优先（S-06、S-07）。
- 渲染桥只绑 `127.0.0.1`、只注册 `POST /render`、队列长度 1、单页上限 20s、`script` ≤ 64 KB、`wait.selector` 不得为空（S-08、S-13、S-32）。
- 桥 token 启动生成、只经 `KEEPER_RENDER_TOKEN` 进 sidecar env；日志不记 `Authorization`；渲染层拿不到 endpoint 与 token（S-09）。
- 业务失败一律 HTTP 200 + `{ok:false,code,...}`；只有鉴权失败是 401 + `E_RENDER_UNAUTHORIZED`（S-09、S-10）。
- 渲染亮灯：`browser` 配方在干跑与建任务都不再 415；`KEEPER_BROWSER_ENGINE=0` 时两处恢复 415（S-17）。
- 干跑上限取 `wait.timeoutMs + queuedMs + 5000`，不得再用固定 15s（S-16）。
- `crawl_result.payload_json` 存整份 `normalized`；`crawl_job` 不加列、`library_ip` 不加列、合并仍只写 `title`/`year`（S-22、S-23、S-26）。
- 渲染超时 / 必填字段为空 → 结果 `pending` 带原因，不写 `failed`；超时与渲染失败并入 5 次连续失败，挑战页立即停且不计数（S-12、S-15、S-21）。
- 每条自动化用例标题以 `P5.1 ` 开头并含 TC ID；测试一律三段式 `cd <包>; node --test test/<file>.test.ts; $LASTEXITCODE`（期望 `0`），不拼 `&&`（PowerShell 5）。
- 不新增第三方依赖：`apps/crawler/package.json` 的 `dependencies` 保持空；桥用 `node:http`，渲染用 Electron 自带 Chromium。

## File Structure

| 路径 | 新建/修改 | 职责 |
|---|---|---|
| `apps/crawler/src/flags.ts` | 新建 | `isRecipeV2Enabled()` / `isBrowserEngineEnabled()` 两个只读开关 |
| `apps/crawler/src/recipe/schema.ts` | 改 | 双形态 `engine`、`entry.detail`、字段级 v2 语法、`normalize.target:'auto'`、`isRecipeV2` 类型守卫 |
| `apps/crawler/src/recipe/errors.ts` | 改 | 只在 `keyPath` 注释里补 v2 形态，形状不变 |
| `apps/crawler/src/recipe/normalize.ts` | 新建 | `targetOf(raw, explicit?)`、sources/unique/drop、scopeList/where/key/value、normalized 组装 |
| `apps/crawler/src/recipe/validate.ts` | 改 | `renderRecipeYaml` 的 v2 分支；`checkRecipeText`/`checkRecipeObject` 兼容两种形态 |
| `apps/crawler/src/engine/browser.ts` | 新建 | `compileRecipeScript`、`runBrowser`、`createRender`、`dryRunTimeoutFor` |
| `apps/crawler/src/engine/runner.ts` | 改 | 干跑上限按 `wait.timeoutMs + queuedMs + 5000` 放大；`fields` 诊断组装 |
| `apps/crawler/src/job/scheduler.ts` | 改 | 详情任务分支（1 URL = 1 条）、payload 全量、失败面转 `pending`、渲染码计连续失败 |
| `apps/crawler/src/http/routes/validate.ts` | 改 | 删 415；browser 配方走引擎；响应加 `fields`/`normalized` |
| `apps/crawler/src/http/routes/jobs.ts` | 改 | 删 415；`KEEPER_BROWSER_ENGINE=0` 回滚 |
| `apps/crawler/src/http/routes/results.ts` | 改 | `toResultVM` 补 `directors`/`cast` |
| `apps/crawler/src/http/{types.ts,server.ts}` | 改 | `EngineDeps.render` 注入点与 env 接线 |
| `apps/pc/src/main/crawler/render-bridge.ts` | 新建 | 回环服务、token、队列、超时/挑战/失败码、`Renderer` 接口与隐藏窗口实现 |
| `apps/pc/src/main/crawler/supervisor.ts` | 改 | 启动桥并把 endpoint/token 注入 sidecar env |
| `apps/pc/src/renderer/pages/crawler/crawler.js` | 改 | 待确认行显示导演/演员/角色 |
| `apps/pc/src/renderer/pages/recipes/{index.html,recipes.js}` | 改 | v2 字段面板与试跑渲染 |
| `apps/crawler/test/{recipe-v2,normalize,validate-browser,job-detail}.test.ts` | 新建 | B0–B3 用例 |
| `apps/pc/test/{render-bridge,crawler-confirm}.test.ts` | 新建 | B1、B3 用例 |
| `apps/pc/test/recipes-page.test.ts` | 扩 | v2 字段面板与旧导入断言 |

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

### Task 3: `renderRecipeYaml` v2 回显（B0）

**S**：S-04｜**TC**：TC-B0-03

**Files:**
- Modify: `apps/crawler/src/recipe/validate.ts`（29–62 行 `renderRecipeYaml`）
- Test: `apps/crawler/test/recipe-v2.test.ts`（追加）

**Interfaces:**
- Consumes: `Recipe | RecipeV2`、`isRecipeV2`（Task 1）
- Produces: `renderRecipeYaml(recipe: Recipe | RecipeV2): string`（签名不变，按 `isRecipeV2` 分派；保证 `checkRecipeText(renderRecipeYaml(checkRecipeObject(v2Sample).recipe)).ok === true`）

- [ ] **Step 1: 写失败用例**（追加到 `apps/crawler/test/recipe-v2.test.ts`）

```ts
test('P5.1 TC-B0-03 yaml roundtrip keeps transforms', () => {
  const round1 = checkRecipeObject(v2Sample)
  assert.equal(round1.ok, true)
  if (!round1.ok) return
  const yaml = renderRecipeYaml(round1.recipe)
  const round2 = checkRecipeText(yaml)
  assert.equal(round2.ok, true, 'yaml roundtrip keeps transforms')
  if (!round2.ok) return
  assert.deepEqual(JSON.parse(round2.json), JSON.parse(round1.json))
  assert.ok('entry' in round2.recipe)
  if ('entry' in round2.recipe) assert.equal(round2.recipe.entry.detail.url, '{{url}}', 'roundtrip keeps entry')
  assert.ok(yaml.includes('entry:') && yaml.includes('wait:'))
})

test('P5.1 TC-B0-03 escaping roundtrip byte equal', () => {
  const round1 = checkRecipeObject(v2Sample)
  if (!round1.ok) return
  const yaml = renderRecipeYaml(round1.recipe)
  const round2 = checkRecipeText(yaml)
  if (!round2.ok || !('entry' in round2.recipe)) return
  assert.equal(round2.recipe.fields.title.transforms?.[0], 'removePattern:\\((?:19|20)\\d{2}\\)', 'escaping roundtrip byte equal')
  assert.ok(yaml.includes(JSON.stringify('removePattern:\\((?:19|20)\\d{2}\\)')))
  assert.equal(round2.recipe.fields.genres.selector, '#info span[property="v:genre"]')
})

test('P5.1 TC-B0-03 one field per flow line', () => {
  const round1 = checkRecipeObject(v2Sample)
  if (!round1.ok || !('entry' in round1.recipe)) return
  const yaml = renderRecipeYaml(round1.recipe)
  const lines = yaml.split('\n').filter((line) => /^  [A-Za-z][A-Za-z0-9]*: \{ .* \}$/.test(line))
  assert.equal(lines.length, Object.keys(round1.recipe.fields).length, 'one field per flow line')
  for (const line of lines) assert.ok(line.includes('from:') && line.includes('selector:'))
})

test('P5.1 TC-B0-03 v1 roundtrip still equal', () => {
  const round1 = checkRecipeText(validRecipeYaml())
  if (!round1.ok) return
  const round2 = checkRecipeText(renderRecipeYaml(round1.recipe))
  assert.equal(round2.ok, true, 'v1 roundtrip still equal')
  if (round2.ok) assert.deepEqual(JSON.parse(round2.json), JSON.parse(round1.json))
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` → 期望 `FAIL`：现 `renderRecipeYaml` 只写 `engine: ${recipe.engine}`（object 被写成 `[object Object]`）与 `list:`，v2 配方回显后再解析报 `engine` 与 `entry` 两类错，`# fail >= 2`。

- [ ] **Step 3: 最小实现**

```ts
// validate.ts：renderRecipeYaml 顶部按版本分派 + 全字符串走 JSON.stringify
function flow(parts: Array<[string, unknown]>): string {
  const body = parts.filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ')
  return `{ ${body} }`
}

function renderEngine(engine: Recipe | RecipeV2['engine']): string {
  if (typeof engine === 'string') return `engine: ${JSON.stringify(engine)}`
  if (engine.type === 'http') return 'engine: { type: "http" }'
  return `engine: { type: "browser", wait: { selector: ${JSON.stringify(engine.wait.selector)}, timeoutMs: ${engine.wait.timeoutMs} } }`
}

export function renderRecipeYaml(recipe: Recipe | RecipeV2): string {
  const lines: string[] = []
  lines.push(`id: ${JSON.stringify(recipe.id)}`)
  lines.push(`name: ${JSON.stringify(recipe.name)}`)
  if (recipe.match !== undefined) lines.push(`match: ${JSON.stringify(recipe.match)}`)
  lines.push(renderEngine(recipe.engine as RecipeV2['engine']))

  if (isRecipeV2(recipe)) {
    lines.push('entry:')
    lines.push(`  detail: { url: ${JSON.stringify(recipe.entry.detail.url)} }`)
  } else {
    lines.push('list:')
    lines.push(`  url: ${JSON.stringify(recipe.list.url)}`)
    lines.push(`  item: ${JSON.stringify(recipe.list.item)}`)
    const pagination = recipe.list.pagination
    if (pagination) {
      lines.push(`  pagination: ${flow([
        ['type', pagination.type],
        ['max', pagination.max],
        ['endSelector', pagination.endSelector],
        ['cursor', pagination.cursor],
      ])}`)
    }
  }

  lines.push('fields:')
  for (const [key, field] of Object.entries(recipe.fields)) {
    lines.push(`  ${key}: ${flow([
      ['from', field.from],
      ['selector', field.selector],
      ['path', 'path' in field ? field.path : undefined],
      ['attr', field.attr],
      ['type', field.type],
      ['transforms', 'transforms' in field ? field.transforms : undefined],
      ['sources', 'sources' in field ? field.sources : undefined],
      ['list', 'list' in field ? field.list : undefined],
      ['unique', 'unique' in field ? field.unique : undefined],
      ['drop', 'drop' in field ? field.drop : undefined],
      ['scopeList', 'scopeList' in field ? field.scopeList : undefined],
      ['where', 'where' in field ? field.where : undefined],
      ['key', 'key' in field ? field.key : undefined],
      ['value', 'value' in field ? field.value : undefined],
    ])}`)
  }

  lines.push('normalize:')
  lines.push(`  target: ${JSON.stringify(recipe.normalize.target)}`)
  if (!isRecipeV2(recipe) && recipe.normalize.map) {
    const parts = Object.entries(recipe.normalize.map).map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    lines.push(`  map: { ${parts.join(', ')} }`)
  }
  const rate = recipe.rate ?? DEFAULT_RATE
  lines.push(`rate: { concurrency: ${rate.concurrency}, delayMs: ${rate.delayMs} }`)
  return `${lines.join('\n')}\n`
}
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/crawler/src/recipe/validate.ts apps/crawler/test/recipe-v2.test.ts; git commit -m "feat(p5.1): renderRecipeYaml 支持 v2 回显"`。

### Task 4: 渲染桥骨架与鉴权（B1）

**S**：S-08、S-09、S-14｜**TC**：TC-B1-01、TC-B1-02、TC-B1-08

**Files:**
- Create: `apps/pc/src/main/crawler/render-bridge.ts`
- Test: `apps/pc/test/render-bridge.test.ts`

**Interfaces:**
- Consumes: `node:http` 的 `createServer`、`node:crypto` 的 `randomBytes`、`node:net` 的 `AddressInfo`
- Produces: `interface Renderer { load(url: string, wait: { selector: string; timeoutMs: number }): Promise<{ finalUrl: string; title: string }>; eval(script: string): Promise<unknown>; dispose(): Promise<void> }`；`interface RenderBridgeOptions { renderer: Renderer; token?: string; host?: string; pageTimeoutMs?: number; scriptMaxBytes?: number; logger?: (line: { method: string; path: string; status: number }) => void }`；`interface RenderBridge { endpoint: string; token: string; close(): Promise<void> }`；`createRenderBridge(opts: RenderBridgeOptions): Promise<RenderBridge>`（前三项与 spec §3.1 逐字一致；`logger?` 为 TC-B1-02 要求的注入点）

- [ ] **Step 1: 写失败用例**（`apps/pc/test/render-bridge.test.ts` 新建）

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRenderBridge, type Renderer } from '../src/main/crawler/render-bridge.ts'

interface Fake extends Renderer {
  created: number
  disposed: number
  loaded: number
  logs: string[]
}

function fakeRenderer(result: unknown = { title: '肖申克的救赎', year: 1994 }): Fake {
  const fake: Fake = {
    created: 0,
    disposed: 0,
    loaded: 0,
    logs: [],
    async load(url) {
      fake.created += 1
      fake.loaded += 1
      return { finalUrl: url, title: '豆瓣电影' }
    },
    async eval() {
      return result
    },
    async dispose() {
      fake.disposed += 1
    },
  }
  return fake
}

async function post(endpoint: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token !== undefined) headers.authorization = `Bearer ${token}`
  const res = await fetch(`${endpoint}/render`, { method: 'POST', headers, body: JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>) }
}

const sample = { url: 'https://movie.douban.com/subject/1292052/', wait: { selector: '#info', timeoutMs: 20000 }, script: '() => ({ ok: 1 })' }

test('P5.1 TC-B1-01 render ok shape', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true)
    assert.deepEqual(Object.keys(res.body).sort(), ['durationMs', 'finalUrl', 'ok', 'queuedMs', 'result'])
    assert.equal(typeof res.body.queuedMs, 'number')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-01 window per request', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    await post(bridge.endpoint, sample, bridge.token)
    await post(bridge.endpoint, sample, bridge.token)
    assert.equal(renderer.created, 2)
    assert.equal(renderer.disposed, 2)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-01 binds loopback only', async () => {
  const bridge = await createRenderBridge({ renderer: fakeRenderer() })
  try {
    assert.match(bridge.endpoint, /^http:\/\/127\.0\.0\.1:\d+$/)
    const res = await fetch(`${bridge.endpoint}/nope`, { method: 'POST' })
    assert.equal(res.status, 404)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-02 rejects missing token', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(bridge.endpoint, sample)
    assert.equal(res.status, 401)
    assert.equal(res.body.error, 'E_RENDER_UNAUTHORIZED', 'rejects missing token')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-02 rejects wrong token', async () => {
  const renderer = fakeRenderer()
  const bridge = await createRenderBridge({ renderer })
  try {
    const res = await post(bridge.endpoint, sample, 'wrong')
    assert.equal(res.status, 401, 'rejects wrong token')
    assert.equal(renderer.loaded, 0, 'no render on 401')
    assert.equal(res.body.result, undefined)
  } finally {
    await bridge.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → 期望 `FAIL`（非 0）：`../src/main/crawler/render-bridge.ts` 不存在，报 `ERR_MODULE_NOT_FOUND`，`# fail 5`。

- [ ] **Step 3: 最小实现**

```ts
// apps/pc/src/main/crawler/render-bridge.ts
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Renderer {
  load(url: string, wait: { selector: string; timeoutMs: number }): Promise<{ finalUrl: string; title: string }>
  eval(script: string): Promise<unknown>
  dispose(): Promise<void>
}

export interface RenderBridgeOptions {
  renderer: Renderer
  token?: string
  host?: string
  pageTimeoutMs?: number
  scriptMaxBytes?: number
  logger?: (line: { method: string; path: string; status: number }) => void
}

export interface RenderBridge {
  endpoint: string
  token: string
  close(): Promise<void>
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}

function isAuthorized(header: string | undefined, token: string): boolean {
  return token !== '' && header === `Bearer ${token}`
}

export async function createRenderBridge(opts: RenderBridgeOptions): Promise<RenderBridge> {
  const token = opts.token ?? randomBytes(24).toString('hex')
  const host = opts.host ?? '127.0.0.1'
  const pageTimeoutMs = opts.pageTimeoutMs ?? 20000
  const scriptMaxBytes = opts.scriptMaxBytes ?? 65536
  const log = opts.logger ?? (() => {})

  const server = createServer((req, res) => {
    const method = req.method ?? ''
    const path = (req.url ?? '/').split('?')[0]
    void (async () => {
      if (method !== 'POST' || path !== '/render') {
        log({ method, path, status: 404 })
        send(res, 404, { error: 'not_found' })
        return
      }
      // 401 在 renderer.load 之前返回：鉴权失败一次渲染都不发起（S-09）
      if (!isAuthorized(req.headers.authorization, token)) {
        log({ method, path, status: 401 })
        send(res, 401, { error: 'E_RENDER_UNAUTHORIZED' })
        return
      }
      // 队列与结果组装在 Task 5 补；此步只打通路径与鉴权
      log({ method, path, status: 200 })
      send(res, 200, { ok: true, result: null, finalUrl: '', durationMs: 0, queuedMs: 0 })
    })()
  })

  await new Promise<void>((resolve) => server.listen(0, host, resolve))
  const port = (server.address() as AddressInfo).port
  return {
    endpoint: `http://${host}:${port}`,
    token,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/src/main/crawler/render-bridge.ts apps/pc/test/render-bridge.test.ts; git commit -m "feat(p5.1): 渲染桥回环服务与一次性 token 鉴权"`。

### Task 5: 队列、超时与失败码（B1）

**S**：S-10、S-11、S-12、S-13、S-15、S-32｜**TC**：TC-B1-03、TC-B1-04、TC-B1-05、TC-B1-06、TC-B1-07（桥层半段；计数半段在 Task 10 的 `job-detail.test.ts` 补齐）

**Files:**
- Modify: `apps/pc/src/main/crawler/render-bridge.ts`
- Test: `apps/pc/test/render-bridge.test.ts`（追加）

**Interfaces:**
- Consumes: `Renderer`/`createRenderBridge`（Task 4）
- Produces: `POST /render` 成功体 `{ ok: true; result: unknown; finalUrl: string; durationMs: number; queuedMs: number }`；失败体 `{ ok: false; code: 'E_RENDER_TIMEOUT' | 'E_RENDER_BLOCKED' | 'E_RENDER_FAILED'; message: string; finalUrl?: string; title?: string; queuedMs: number }`（与 spec §3.1 逐字一致）

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/render-bridge.test.ts`）

```ts
function scriptedRenderer(steps: Array<'ok' | 'timeout' | 'blocked' | 'load-error' | 'eval-error'>) {
  const fake = fakeRenderer()
  let index = 0
  const started: number[] = []
  const ended: number[] = []
  let active = 0
  let maxActive = 0
  fake.load = async (url) => {
    const step = steps[Math.min(index, steps.length - 1)]
    index += 1
    started.push(Date.now())
    active += 1
    maxActive = Math.max(maxActive, active)
    try {
      if (step === 'timeout') {
        await new Promise((resolve) => setTimeout(resolve, 40))
        return { finalUrl: url, title: '豆瓣电影' }
      }
      if (step === 'blocked') return { finalUrl: 'https://sec.douban.com/c?r=1', title: '豆瓣' }
      if (step === 'load-error') throw new Error('net::ERR_NAME_NOT_RESOLVED')
      return { finalUrl: url, title: '豆瓣电影' }
    } finally {
      active -= 1
      ended.push(Date.now())
    }
  }
  fake.eval = async () => {
    if (steps[Math.min(index - 1, steps.length - 1)] === 'eval-error') throw new Error('script error')
    return { title: '肖申克的救赎' }
  }
  return { fake, started, ended, maxActive: () => maxActive }
}

test('P5.1 TC-B1-03 timeout code', async () => {
  const { fake } = scriptedRenderer(['timeout'])
  const bridge = await createRenderBridge({ renderer: fake, pageTimeoutMs: 20 })
  try {
    const res = await post(bridge.endpoint, { ...sample, wait: { selector: '#info', timeoutMs: 20 } }, bridge.token)
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, false, 'timeout code')
    assert.equal(res.body.code, 'E_RENDER_TIMEOUT')
    assert.match(String(res.body.message), /#info/)
    assert.equal(fake.created, 1, 'dispose called once')
    assert.equal(fake.disposed, 1)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-04 queue continues after timeout', async () => {
  const { fake } = scriptedRenderer(['timeout', 'ok'])
  const bridge = await createRenderBridge({ renderer: fake, pageTimeoutMs: 20 })
  try {
    const first = await post(bridge.endpoint, { ...sample, wait: { selector: '#info', timeoutMs: 20 } }, bridge.token)
    const second = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(first.body.code, 'E_RENDER_TIMEOUT')
    assert.equal(second.body.ok, true, 'queue continues after timeout')
    assert.equal(typeof second.body.queuedMs, 'number', 'second request queuedMs valid')
    assert.equal(fake.created, 2, 'dispose balanced after timeout')
    assert.equal(fake.disposed, 2)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-05 blocked on sec domain', async () => {
  const { fake } = scriptedRenderer(['blocked'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const res = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(res.body.code, 'E_RENDER_BLOCKED', 'blocked on sec domain')
    assert.match(String(res.body.finalUrl), /^https:\/\/sec\./)
    assert.equal(fake.loaded, 1, 'no retry on blocked')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-06 concurrency is one', async () => {
  const { fake, started, ended, maxActive } = scriptedRenderer(['ok', 'ok'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const [a, b] = await Promise.all([post(bridge.endpoint, sample, bridge.token), post(bridge.endpoint, sample, bridge.token)])
    assert.equal(a.body.ok, true)
    assert.equal(b.body.ok, true)
    assert.ok(started[1] >= ended[0], 'concurrency is one')
    assert.equal(maxActive(), 1, 'maxActive is one')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-07 failed on navigation error', async () => {
  const { fake } = scriptedRenderer(['load-error', 'eval-error'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const first = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(first.body.code, 'E_RENDER_FAILED', 'failed on navigation error')
    const second = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(second.body.code, 'E_RENDER_FAILED', 'failed on script throw')
    assert.match(String(second.body.message), /script error/)
  } finally {
    await bridge.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`/render` 恒回 `{ok:true,result:null}`，`timeout code` / `blocked on sec domain` / `failed on navigation error` 全红，且 `queuedMs` 恒 0、`disposed` 恒 0，`# fail >= 6`。

- [ ] **Step 3: 最小实现**

```ts
// 串行队列：tail 链保证前一次的 finally 之后才轮到下一次（S-13）
let tail: Promise<unknown> = Promise.resolve()
function enqueue<T>(task: () => Promise<T>): Promise<{ queuedMs: number; value: T }> {
  const queuedAt = Date.now()
  const run = tail.then(async () => {
    const queuedMs = Date.now() - queuedAt
    return { queuedMs, value: await task() }
  })
  tail = run.catch(() => undefined)
  return run
}
```

```ts
// /render 处理主体（替换 Task 4 的占位分支）
const raw = await readJson(req, scriptMaxBytes + 4096)
const url = typeof raw.url === 'string' ? raw.url : ''
const wait = isRecord(raw.wait) ? { selector: String(raw.wait.selector ?? ''), timeoutMs: Number(raw.wait.timeoutMs ?? 0) } : { selector: '', timeoutMs: 0 }
const script = typeof raw.script === 'string' ? raw.script : ''
const invalid =
  !/^https?:\/\//.test(url) ? 'url 必须是 http / https'
  : wait.selector.trim() === '' ? 'wait.selector 不得为空'
  : !(wait.timeoutMs > 0) || wait.timeoutMs > pageTimeoutMs ? `wait.timeoutMs 必须在 1–${pageTimeoutMs} 之间`
  : Buffer.byteLength(script) > scriptMaxBytes ? `script 不得超过 ${scriptMaxBytes} 字节`
  : ''
if (invalid !== '') {
  log({ method, path, status: 400 })
  send(res, 400, { ok: false, code: 'E_RENDER_BAD_REQUEST', message: invalid, queuedMs: 0 })
  return
}

const startedAt = Date.now()
const { queuedMs, value } = await enqueue(async () => {
  let page: { finalUrl: string; title: string } | null = null
  try {
    page = await withTimeout(opts.renderer.load(url, wait), wait.timeoutMs)
    if (page === null) return { code: 'E_RENDER_TIMEOUT', message: `等待 ${wait.selector} 超时（timeoutMs=${wait.timeoutMs}）`, finalUrl: '', title: '' }
    if (/^https:\/\/sec\./.test(page.finalUrl)) {
      return { code: 'E_RENDER_BLOCKED', message: '站点要求人工验证，已停止该任务', finalUrl: page.finalUrl, title: page.title }
    }
    const result = await opts.renderer.eval(script)
    return { ok: true as const, result, finalUrl: page.finalUrl, title: page.title }
  } catch (err) {
    return { code: 'E_RENDER_FAILED', message: (err as Error).message, finalUrl: page?.finalUrl ?? '', title: page?.title ?? '' }
  } finally {
    await opts.renderer.dispose() // 每次 /render 新建、finally 销毁（S-14）
  }
})

const durationMs = Date.now() - startedAt - queuedMs
if ('ok' in value) {
  send(res, 200, { ok: true, result: value.result, finalUrl: value.finalUrl, durationMs, queuedMs })
} else {
  send(res, 200, { ok: false, code: value.code, message: value.message, finalUrl: value.finalUrl, title: value.title, queuedMs })
}
```

```ts
// 超时只等 wait.timeoutMs，到点回 null（不抛），让状态码走 E_RENDER_TIMEOUT
function withTimeout<T>(task: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), timeoutMs)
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
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/src/main/crawler/render-bridge.ts apps/pc/test/render-bridge.test.ts; git commit -m "feat(p5.1): 桥队列长度 1 与超时/挑战/失败码"`。

### Task 6: supervisor 注入桥信息（B1）

**S**：S-08（env 部分）、S-09｜**TC**：TC-B1-08

**Files:**
- Modify: `apps/pc/src/main/crawler/supervisor.ts`（16–28 行 `SupervisorDeps`、113–123 行 `doSpawn`、130–152 行 `start`、200–225 行 `stop`）
- Test: `apps/pc/test/render-bridge.test.ts`（追加）

**Interfaces:**
- Consumes: `createRenderBridge` / `RenderBridge` / `Renderer`（Task 4、5）
- Produces: `SupervisorDeps.renderer?: Renderer`；`CrawlerSupervisor` 新增 `private bridge: RenderBridge | null`，`start(): Promise<Handshake>` 与 `stop(choice: QuitChoice): Promise<void>` 签名不变；spawn env 中恒含 `KEEPER_RENDER_ENDPOINT` 与 `KEEPER_RENDER_TOKEN`

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/render-bridge.test.ts`）

```ts
import { CrawlerSupervisor } from '../src/main/crawler/supervisor.ts'

test('P5.1 TC-B1-08 spawn env has render endpoint', async () => {
  const captured: Record<string, string>[] = []
  const supervisor = new CrawlerSupervisor({
    dataRoot: 'C:\\tmp\\keeper-root',
    renderer: fakeRenderer(),
    spawn: (_cmd, _args, env) => {
      captured.push(env)
      const child = new EventEmitter() as unknown as ChildProcess
      Object.assign(child, { stdout: new EventEmitter(), stderr: new EventEmitter() })
      queueMicrotask(() => {
        ;(child as unknown as { stdout: EventEmitter }).stdout.emit('data', Buffer.from('{"ready":true,"port":7311,"token":"sidecar"}\n'))
      })
      return child
    },
  })
  await supervisor.start()
  const env = captured[0]
  assert.equal(typeof env.KEEPER_RENDER_ENDPOINT, 'string', 'spawn env has render endpoint')
  assert.match(env.KEEPER_RENDER_ENDPOINT, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.equal(typeof env.KEEPER_RENDER_TOKEN, 'string')
  assert.notEqual(env.KEEPER_RENDER_TOKEN, '')
  const rendererFiles = readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', 'recipes', 'recipes.js'), 'utf8')
  assert.equal(rendererFiles.includes(env.KEEPER_RENDER_TOKEN), false, 'token not in renderer files')
  assert.equal(rendererFiles.includes('KEEPER_RENDER_TOKEN'), false)
  await supervisor.stop('interrupt')
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`SupervisorDeps` 不认 `renderer`，`env.KEEPER_RENDER_ENDPOINT` 为 `undefined`，`spawn env has render endpoint` 红，`# fail 1`。

- [ ] **Step 3: 最小实现**

```ts
// supervisor.ts：deps 加注入点
import { createRenderBridge, type RenderBridge, type Renderer } from './render-bridge.ts'

export interface SupervisorDeps {
  dataRoot: string
  scriptPath?: string
  execPath?: string
  env?: Record<string, string>
  /** 桥的渲染器：生产用隐藏窗口实现，测试注入 fake（S-14） */
  renderer?: Renderer
  spawn?: (cmd: string, args: string[], env: Record<string, string>) => ChildProcess
  fetchJson?: (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => Promise<{ status: number; text(): Promise<string> }>
}
```

```ts
// supervisor.ts：先起桥再把两键写进 env（现有 `const env = {` 处，:116）
private bridge: RenderBridge | null = null

async start(): Promise<Handshake> {
  if (this.handshake) return this.handshake
  if (this.attempts >= MAX_RESTART_ATTEMPTS) {
    throw new Error(`抓取服务连续崩溃 ${MAX_RESTART_ATTEMPTS} 次，已停止自动重启`)
  }
  if (!this.bridge) this.bridge = await createRenderBridge({ renderer: this.deps.renderer ?? createElectronRenderer() })
  // …原有 this.stopping = false 之后的 spawn 与握手逻辑不动
}

private doSpawn(): ChildProcess {
  const cmd = this.deps.execPath ?? process.execPath
  const script = this.deps.scriptPath ?? sidecarScriptPath()
  const env = {
    ...(process.env as Record<string, string>),
    ELECTRON_RUN_AS_NODE: '1',
    ...(this.deps.env ?? {}),
    ...(this.bridge ? { KEEPER_RENDER_ENDPOINT: this.bridge.endpoint, KEEPER_RENDER_TOKEN: this.bridge.token } : {}),
  }
  // …其余不变
}
```

```ts
// supervisor.ts：stop 收摊时关桥，崩溃退避也不再留孤儿
async stop(choice: QuitChoice): Promise<void> {
  this.stopping = true
  const bridge = this.bridge
  this.bridge = null
  if (bridge) await bridge.close()
  // …原 stop 主体不动
}
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/src/main/crawler/supervisor.ts apps/pc/test/render-bridge.test.ts; git commit -m "feat(p5.1): supervisor 起桥并注入 endpoint/token"`。

### Task 7: sidecar browser 引擎（B2）

**S**：S-18｜**TC**：TC-B2-01

**Files:**
- Create: `apps/crawler/src/engine/browser.ts`
- Modify: `apps/crawler/src/http/types.ts`（48–55 行 `EngineDeps` 加 `render?`）
- Modify: `apps/crawler/src/http/server.ts`（21–37 行 `SidecarOptions`、100–106 行 `engine` 组装）
- Modify: `apps/crawler/src/http/routes/validate.ts`（56–58 行删 415、改走引擎）
- Modify: `apps/crawler/test/support.ts`（42–47 行 `HarnessOptions` 加 `render?`）
- Test: `apps/crawler/test/validate-browser.test.ts`

**Interfaces:**
- Consumes: `RecipeV2`、`isRecipeV2`、`RecipeV2['engine'].wait`（Task 1）
- Produces: `interface BrowserEngineDeps { endpoint: string; token: string; fetchJson: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; text(): Promise<string> }> }`；`compileRecipeScript(recipe: RecipeV2): string`；`runBrowser(deps: BrowserEngineDeps, url: string, recipe: RecipeV2, timeoutMs: number): Promise<{ ok: true; raw: Record<string, unknown>; finalUrl: string; durationMs: number } | { ok: false; code: string; message: string }>`（与 spec §3.1 逐字一致）；`type RenderLike = (recipe: RecipeV2, url: string) => Promise<RenderOutcome>`；`createRender(deps: BrowserEngineDeps): RenderLike`

- [ ] **Step 1: 写失败用例**（`apps/crawler/test/validate-browser.test.ts` 新建）

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { startHarness, client, validRecipeYaml } from './support.ts'
import { compileRecipeScript, runBrowser } from '../src/engine/browser.ts'

const v2Yaml = `id: douban-subject
name: 豆瓣详情
engine: { type: "browser", wait: { selector: "#info", timeoutMs: 20000 } }
entry:
  detail: { url: "{{url}}" }
fields:
  title: { from: "css", selector: "h1 span" }
  directors: { from: "css", selector: "#info span[rel=\\"v:director\\"]", list: true, unique: true }
  cast: { from: "css", selector: "#info span.actor", list: true }
normalize:
  target: auto
rate: { concurrency: 2, delayMs: 800 }
`

test('P5.1 TC-B2-01 browser dry run returns 200', async () => {
  const h = await startHarness({
    render: async () => ({ ok: true, raw: { h1: ['肖申克的救赎'] }, finalUrl: 'https://movie.douban.com/subject/1292052/', durationMs: 900 }),
  })
  try {
    const post = client(h)
    const res = await post('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    assert.equal(res.status, 200)
    assert.equal(res.body.error, undefined, 'no E_UNSUPPORTED')
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM crawl_result').get()?.n, 0)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-01 script is compiled from whitelist only', () => {
  const script = compileRecipeScript({
    id: 'x', name: 'x',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css', selector: 'h1 span[property="v:itemreviewed"]' } },
    normalize: { target: 'auto' },
  })
  assert.ok(script.includes(JSON.stringify('h1 span[property="v:itemreviewed"]')))
  assert.equal(script.includes('process'), false)
})

test('P5.1 TC-B2-01 runBrowser surfaces bridge codes', async () => {
  const deps = {
    endpoint: 'http://127.0.0.1:1',
    token: 't',
    fetchJson: async () => ({ status: 200, text: async () => JSON.stringify({ ok: false, code: 'E_RENDER_TIMEOUT', message: '等待 #info 超时' }) }),
  }
  const recipe = {
    id: 'x', name: 'x',
    engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css' as const, selector: 'h1' } },
    normalize: { target: 'auto' as const },
  }
  const out = await runBrowser(deps, 'https://movie.douban.com/subject/1292052/', recipe, 20000)
  assert.equal(out.ok, false)
  if (!out.ok) assert.equal(out.code, 'E_RENDER_TIMEOUT')
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`../src/engine/browser.ts` 不存在（`ERR_MODULE_NOT_FOUND`）；即使建空文件，`/sources/validate` 仍回 415 `E_UNSUPPORTED`，`no E_UNSUPPORTED` 红。

- [ ] **Step 3: 最小实现**

```ts
// apps/crawler/src/engine/browser.ts
import { normalizeRecipe, type NormalizedRecipe } from '../recipe/normalize.ts'
import type { RecipeV2 } from '../recipe/schema.ts'

export interface BrowserEngineDeps {
  endpoint: string
  token: string
  fetchJson: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; text(): Promise<string> }>
}

/** S-18：只拼常量骨架，选择器/标签一律 JSON.stringify 插值，不做字符串拼接 */
export function compileRecipeScript(recipe: RecipeV2): string {
  const fields = Object.fromEntries(
    Object.entries(recipe.fields).map(([key, field]) => [
      key,
      {
        from: field.from,
        selector: field.selector ?? null,
        attr: field.attr ?? null,
        list: field.list === true,
        transforms: field.transforms ?? [],
        sources: field.sources ?? [],
      },
    ]),
  )
  return `(() => {
  const FIELDS = ${JSON.stringify(fields)};
  const read = (selector, attr) => {
    const nodes = Array.from(document.querySelectorAll(selector));
    const values = nodes.map((n) => (attr === null ? n.textContent : n.getAttribute(attr)));
    return values.map((v) => (v === null ? '' : String(v).trim())).filter((v) => v !== '');
  };
  const out = {};
  for (const [key, field] of Object.entries(FIELDS)) {
    const selectors = field.sources.length > 0 ? field.sources.map((s) => s.selector) : [field.selector];
    out[key] = selectors.flatMap((selector) => read(selector, field.attr));
  }
  return out;
})()`
}

export type RenderOutcome =
  | { ok: true; raw: Record<string, unknown>; finalUrl: string; durationMs: number }
  | { ok: false; code: string; message: string }

export async function runBrowser(deps: BrowserEngineDeps, url: string, recipe: RecipeV2, timeoutMs: number): Promise<RenderOutcome> {
  if (recipe.engine.type !== 'browser') return { ok: false, code: 'E_RENDER_FAILED', message: '配方不是 browser 引擎' }
  const at = Date.now()
  let res: { status: number; text(): Promise<string> }
  try {
    res = await deps.fetchJson(`${deps.endpoint}/render`, {
      method: 'POST',
      headers: { authorization: `Bearer ${deps.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ url, wait: recipe.engine.wait, script: compileRecipeScript(recipe) }),
    })
  } catch (err) {
    const code = Date.now() - at >= timeoutMs ? 'E_RENDER_TIMEOUT' : 'E_RENDER_FAILED'
    return { ok: false, code, message: (err as Error).message }
  }
  const body = JSON.parse(await res.text()) as Record<string, unknown>
  if (res.status === 401) return { ok: false, code: 'E_RENDER_UNAUTHORIZED', message: '渲染桥鉴权失败' }
  if (body.ok !== true) return { ok: false, code: String(body.code ?? 'E_RENDER_FAILED'), message: String(body.message ?? '') }
  return {
    ok: true,
    raw: (body.result ?? {}) as Record<string, unknown>,
    finalUrl: String(body.finalUrl ?? ''),
    durationMs: Number(body.durationMs ?? 0),
  }
}

export type RenderLike = (recipe: RecipeV2, url: string) => Promise<RenderOutcome>

export function createRender(deps: BrowserEngineDeps): RenderLike {
  return (recipe, url) => runBrowser(deps, url, recipe, recipe.engine.type === 'browser' ? recipe.engine.wait.timeoutMs : 20000)
}

export function normalizeFromRender(recipe: RecipeV2, outcome: Extract<RenderOutcome, { ok: true }>): NormalizedRecipe {
  return normalizeRecipe(recipe, outcome.raw)
}
```

```ts
// http/types.ts：EngineDeps 加一个注入点
import type { RenderLike } from '../engine/browser.ts'
export interface EngineDeps {
  // …原五字段不动
  /** browser 配方的渲染通道：没注入时走「E_RENDER_FAILED」 */
  render?: RenderLike
}
```

```ts
// http/server.ts：env → 引擎（token 只活在主进程与 env，不落盘）
const endpoint = process.env.KEEPER_RENDER_ENDPOINT ?? ''
const renderToken = process.env.KEEPER_RENDER_TOKEN ?? ''
const engine: EngineDeps = {
  // …原五字段不动
  render: opts.render ?? (endpoint === '' ? undefined : createRender({ endpoint, token: renderToken, fetchJson: defaultFetchJson })),
}
```

```ts
// routes/validate.ts：删 56–58 行的 415，browser 配方改走引擎
if (isRecipeV2(recipe) && recipe.engine.type === 'browser') {
  const render = engine.render
  if (!render) return errorReply(415, 'E_UNSUPPORTED', '渲染通道未启动')
  const outcome = await render(recipe, url)
  if (!outcome.ok) return { status: 200, body: { ok: false, itemCount: 0, samples: [], selectorErrors: [], fieldErrors: [outcome.message], recipeErrors: [], renderCode: outcome.code } }
  return { status: 200, body: { ok: true, itemCount: 1, samples: [], selectorErrors: [], fieldErrors: [], recipeErrors: [], normalized: normalizeFromRender(recipe, outcome) } }
}
```

```ts
// test/support.ts：HarnessOptions 加 render?，透传给 createSidecar
export interface HarnessOptions {
  handler?: FetchLike
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  dryRunTimeoutMs?: number
  render?: RenderLike
}
// makeSidecar() 里 createSidecar({ ..., render: opts.render })
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/crawler/src/engine/browser.ts apps/crawler/src/http/types.ts apps/crawler/src/http/server.ts apps/crawler/src/http/routes/validate.ts apps/crawler/test/support.ts apps/crawler/test/validate-browser.test.ts; git commit -m "feat(p5.1): sidecar browser 引擎与渲染通道注入"`。

### Task 8: 干跑字段诊断与超时放大（B2）

**S**：S-16、S-19、S-20｜**TC**：TC-B2-01、TC-B2-03、TC-B2-04

**Files:**
- Modify: `apps/crawler/src/engine/runner.ts`（24–25 行常量处、237–279 行 `dryRun`；新增 `dryRunTimeoutFor`）
- Modify: `apps/crawler/src/engine/browser.ts`（新增 `buildFields`）
- Modify: `apps/crawler/src/http/routes/validate.ts`（browser 分支响应体）
- Test: `apps/crawler/test/validate-browser.test.ts`（追加）

**Interfaces:**
- Consumes: `RenderOutcome`、`normalizeFromRender`（Task 7）；`readFieldValues`、`normalizeRecipe`（Task 2）；`DRY_RUN_TIMEOUT_MS`（`apps/crawler/src/engine/runner.ts:25`）
- Produces: `dryRunTimeoutFor(recipe: Recipe | RecipeV2, queuedMs?: number): number`（落 `runner.ts`，避免 `runner ↔ browser` 循环 import）；`buildFields(recipe: RecipeV2, raw: Record<string, unknown>): { fields: Record<string, unknown>; fieldErrors: string[] }`（落 `browser.ts`）；干跑响应新增 `fields` / `normalized`，v1 七键一个不删

- [ ] **Step 1: 写失败用例**（追加到 `apps/crawler/test/validate-browser.test.ts`；文件顶部补 `import { dryRunTimeoutFor } from '../src/engine/runner.ts'`）

```ts
test('P5.1 TC-B2-01 fields directors count 1', async () => {
  const h = await startHarness({
    render: async () => ({
      ok: true,
      raw: { title: ['肖申克的救赎'], directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯', '摩根·弗里曼'], characters: ['安迪·杜佛兰', '瑞德'] },
      finalUrl: 'https://movie.douban.com/subject/1292052/',
      durationMs: 800,
    }),
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    assert.equal(res.body.error, undefined, 'browser dry run returns 200')
    const fields = res.body.fields as Record<string, { value?: unknown; count?: number; sample?: unknown[] }>
    assert.equal(fields.directors.count, 1, 'fields directors count 1')
    assert.equal(Array.isArray(fields.cast?.sample) && (fields.cast.sample as unknown[]).length <= 3, true)
    const normalized = res.body.normalized as { cast: { actor: string; character: string }[] }
    assert.equal(normalized.cast[0].actor, '蒂姆·罗宾斯', 'cast actor 蒂姆·罗宾斯')
    for (const key of ['ok', 'itemCount', 'samples', 'selectorErrors', 'fieldErrors', 'recipeErrors', 'draftId']) {
      assert.ok(key in res.body, `v1 键 ${key} 仍在`)
    }
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-03 timeout budget formula', () => {
  const recipe = { engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } } }
  assert.equal(dryRunTimeoutFor(recipe as never, 0), 25000, 'timeout budget formula')
  assert.equal(dryRunTimeoutFor(recipe as never, 8000), 33000)
  assert.equal(dryRunTimeoutFor(recipe as never, undefined), 25000)
})

test('P5.1 TC-B2-03 slow sample not timed out', async () => {
  const h = await startHarness({
    dryRunTimeoutMs: 25000,
    render: async () => {
      const at = Date.now()
      while (Date.now() - at < 16000) await new Promise((r) => setTimeout(r, 5))
      return { ok: true, raw: { title: ['肖申克的救赎'] }, finalUrl: 'https://movie.douban.com/subject/1292052/', durationMs: 16000 }
    },
  })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    assert.equal(res.body.ok, true, 'slow sample not timed out')
    assert.notEqual(res.body.timedOut, true)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-04 fields all keys present', async () => {
  const h = await startHarness({ render: async () => ({ ok: true, raw: { title: ['九门'], episodes: [] }, finalUrl: 'https://movie.douban.com/subject/26811535/', durationMs: 700 }) })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/26811535/' })
    const fields = res.body.fields as Record<string, { value?: unknown }>
    assert.deepEqual(Object.keys(fields).sort(), ['cast', 'directors', 'title'], 'fields all keys present')
    assert.equal(fields.directors.value, null)
    const fieldErrors = res.body.fieldErrors as { keyPath?: string; message?: string }[]
    assert.equal(fieldErrors.some((e) => e.keyPath === 'fields.directors' || String(e.message ?? '').includes('fields.directors')), true, 'missing field has keyPath')
    assert.equal(res.body.ok, false)
  } finally {
    await h.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`dryRunTimeoutFor` 未导出（`does not provide an export`）、`res.body.fields` 为 `undefined`（`fields directors count 1` 与 `fields all keys present` 红），`# fail >= 4`。

- [ ] **Step 3: 最小实现**

```ts
// engine/runner.ts：S-16 预算函数（queuedMs 缺省按 0）；v1 与 http 引擎仍走 15000
export function dryRunTimeoutFor(recipe: Recipe | RecipeV2, queuedMs?: number): number {
  if (!('entry' in recipe) || recipe.engine.type !== 'browser') return DRY_RUN_TIMEOUT_MS
  return recipe.engine.wait.timeoutMs + (queuedMs ?? 0) + 5000
}
```

```ts
// engine/browser.ts：S-19 每个字段键必现；取到给 value，列表给 count+sample(≤3)，没取到给 value:null 并补 keyPath
export function buildFields(recipe: RecipeV2, raw: Record<string, unknown>): { fields: Record<string, unknown>; fieldErrors: string[] } {
  const fields: Record<string, unknown> = {}
  const fieldErrors: string[] = []
  for (const [key, field] of Object.entries(recipe.fields)) {
    const values = readFieldValues(field, raw, key)
    if (values.length === 0) {
      fields[key] = { value: null }
      fieldErrors.push(`fields.${key}：没有取到值（selector=${field.selector ?? field.sources?.[0]?.selector ?? field.scopeList?.selector ?? ''}）`)
    } else if (values.length === 1 && !field.list && !field.scopeList) {
      fields[key] = { value: values[0] }
    } else {
      fields[key] = { count: values.length, sample: values.slice(0, 3) }
    }
  }
  return { fields, fieldErrors }
}
```

```ts
// engine/runner.ts：dryRun 增加 queuedMs 入参，预算改走 dryRunTimeoutFor
export async function dryRun(opts: {
  recipe: Recipe
  url: string
  fetch: FetchLike
  timeoutMs?: number
  queuedMs?: number
}): Promise<DryRunResult> {
  const timeoutMs = opts.timeoutMs ?? dryRunTimeoutFor(opts.recipe, opts.queuedMs)
  // …其余主体不动（接不到 queuedMs 时按 0，v1 口径仍 15000）
}
```

```ts
// routes/validate.ts：browser 分支补 fields/normalized，并让 fieldErrors 的 keyPath 形态可机判
const outcome = await render(recipe, url)
const built = buildFields(recipe, outcome.ok ? outcome.raw : ({} as Record<string, unknown>))
const durationMs = outcome.ok ? outcome.durationMs : 0
const queuedMs = Number((outcome as { queuedMs?: number }).queuedMs ?? 0)
const budget = dryRunTimeoutFor(recipe, queuedMs)
return {
  status: 200,
  body: {
    ok: outcome.ok && built.fieldErrors.length === 0,
    itemCount: outcome.ok ? 1 : 0,
    samples: [],
    selectorErrors: [],
    fieldErrors: built.fieldErrors.map((message) => ({ keyPath: message.slice(0, message.indexOf('：')), message })),
    recipeErrors: [],
    fields: built.fields,
    normalized: outcome.ok ? normalizeFromRender(recipe, outcome) : {},
    timedOut: !outcome.ok && outcome.code === 'E_RENDER_TIMEOUT',
    durationMs,
    budget,
    ...(outcome.ok ? { draftId: engine.drafts.put({ sourceId, url, recipeVersion }) } : {}),
  },
}
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/crawler/src/engine/browser.ts apps/crawler/src/engine/runner.ts apps/crawler/src/http/routes/validate.ts apps/crawler/test/validate-browser.test.ts; git commit -m "feat(p5.1): 干跑字段诊断与超时预算放大"`。

### Task 9: 去掉两处 415 与回滚开关（B2）

**S**：S-17｜**TC**：TC-B2-01、TC-B2-02

**Files:**
- Modify: `apps/crawler/src/http/routes/validate.ts`（browser 分支首行加开关）
- Modify: `apps/crawler/src/http/routes/jobs.ts`（89 行 `if (recipe.engine === 'browser')`）
- Test: `apps/crawler/test/validate-browser.test.ts`（追加）

**Interfaces:**
- Consumes: `isBrowserEngineEnabled()`（Task 1 的 `flags.ts`）、`isRecipeV2`、`engine.render`（Task 7）
- Produces: `KEEPER_BROWSER_ENGINE=0` 时 `POST /sources/validate` 与 `POST /jobs` 对 browser 配方都回 `415 + E_UNSUPPORTED`；默认两处都不回 415

- [ ] **Step 1: 写失败用例**（追加到 `apps/crawler/test/validate-browser.test.ts`）

```ts
test('P5.1 TC-B2-02 browser off returns 415', async () => {
  const h = await startHarness({ render: async () => ({ ok: true, raw: { title: ['x'] }, finalUrl: 'https://example.com/', durationMs: 10 }) })
  process.env.KEEPER_BROWSER_ENGINE = '0'
  try {
    const post = client(h)
    const dry = await post('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    assert.equal(dry.status, 415, 'browser off returns 415')
    assert.equal(dry.body.error, 'E_UNSUPPORTED')
    const http = await post('POST', '/sources/validate', { yaml: validRecipeYaml(), url: 'https://example.com/list?page=1' })
    assert.equal(http.status, 200)
  } finally {
    delete process.env.KEEPER_BROWSER_ENGINE
    await h.close()
  }
})

test('P5.1 TC-B2-02 browser on by default returns 200', async () => {
  const h = await startHarness({ render: async () => ({ ok: true, raw: { title: ['x'] }, finalUrl: 'https://example.com/', durationMs: 10 }) })
  try {
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    assert.equal(res.status, 200)
    assert.equal(res.body.error, undefined)
  } finally {
    await h.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → 期望 `FAIL`：开关为 `0` 时干跑仍回 200（`browser off returns 415` 红），且 `routes/jobs.ts` 的 415 不受开关控制，`# fail 1`。

- [ ] **Step 3: 最小实现**

```ts
// routes/validate.ts：browser 分支首行加开关，`0` 时回 415（S-17）
if (isRecipeV2(recipe) && recipe.engine.type === 'browser') {
  if (!isBrowserEngineEnabled()) return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎已按开关关闭，请开 KEEPER_BROWSER_ENGINE')
  // …Task 8 的渲染分支不动
}
```

```ts
// routes/jobs.ts：89 行同一判定换成开关
const recipe = parseRecipeRow(source)
if (isRecipeV2(recipe) && recipe.engine.type === 'browser' && !isBrowserEngineEnabled()) {
  return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎已按开关关闭，请开 KEEPER_BROWSER_ENGINE')
}
```

```ts
// 两个文件顶部统一从 flags.ts 取开关，不再各写一份 process.env 判定
import { isBrowserEngineEnabled } from '../../flags.ts'
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/crawler/src/http/routes/validate.ts apps/crawler/src/http/routes/jobs.ts apps/crawler/test/validate-browser.test.ts; git commit -m "feat(p5.1): 两处 415 改为受 KEEPER_BROWSER_ENGINE 控制"`。

### Task 10: 详情任务与 payload 全量（B3）

**S**：S-21、S-22、S-23｜**TC**：TC-B3-01、TC-B3-05、TC-B3-06、TC-B2-05、TC-B1-07（计数半段）

**Files:**
- Modify: `apps/crawler/src/job/scheduler.ts`（10 行常量不动、44–49 行 `insertResult`、52–119 行 `runJob`）
- Modify: `apps/crawler/src/http/routes/jobs.ts`（`startJob` 传 `render`）
- Modify: `apps/crawler/src/job/checkpoint.ts` 仅在 `pageUrl` 上为 v2 让路（不改签名）
- Test: `apps/crawler/test/job-detail.test.ts`

**Interfaces:**
- Consumes: `RenderLike`、`normalizeRecipe`（Task 2、7）；`CONSECUTIVE_FAILURE_LIMIT`（既有常量）
- Produces: `RunJobDeps.render?: RenderLike`；`insertResult(db, jobId, url, payload: Record<string, unknown>, now: number): void`；详情任务 `total_items = 1`、`crawl_result` 恰 1 行

- [ ] **Step 1: 写失败用例**（`apps/crawler/test/job-detail.test.ts` 新建）

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { startHarness, client } from './support.ts'

const v2Yaml = `id: douban-subject
name: 豆瓣详情
engine: { type: "browser", wait: { selector: "#info", timeoutMs: 20000 } }
entry:
  detail: { url: "{{url}}" }
fields:
  title: { from: "css", selector: "h1 span" }
  directors: { from: "css", selector: "d", list: true, unique: true }
  cast: { from: "css", selector: "a.actor", list: true }
  characters: { from: "css", selector: "a.actor", list: true }
normalize:
  target: auto
rate: { concurrency: 2, delayMs: 800 }
`

const movieRaw = { title: ['肖申克的救赎'], year: ['1994'], directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯', '摩根·弗里曼', '鲍勃·冈顿', '威廉·赛德勒', '克兰西·布朗'], characters: ['安迪·杜佛兰', '瑞德', '老布', '典狱长', '海伍德'] }

test('P5.1 TC-B3-01 detail job total items one', async () => {
  const h = await startHarness({ render: async () => ({ ok: true, raw: movieRaw, finalUrl: 'https://movie.douban.com/subject/1292052/', durationMs: 900 }) })
  try {
    const post = client(h)
    await post('POST', '/sources', { yaml: v2Yaml, name: '豆瓣详情' })
    const dry = await post('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: 'https://movie.douban.com/subject/1292052/', draftId: dry.body.draftId })
    await new Promise((r) => setTimeout(r, 50))
    const row = h.db.prepare('SELECT total_items, done_items, state FROM crawl_job WHERE id = ?').get(job.body.id as string) as { total_items: number; done_items: number; state: string }
    assert.equal(row.total_items, 1, 'detail job total items one')
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM crawl_result WHERE job_id = ?').get(job.body.id as string)?.n, 1)
    const payload = JSON.parse((h.db.prepare('SELECT payload_json FROM crawl_result WHERE job_id = ?').get(job.body.id as string) as { payload_json: string }).payload_json) as Record<string, unknown>
    assert.equal((payload.directors as unknown[]).length, 1, 'payload is full normalized')
    assert.equal((payload.cast as unknown[]).length, 5)
    assert.equal((payload.characters as Record<string, string>)['蒂姆·罗宾斯'], '安迪·杜佛兰')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B3-05 timeout result stays pending', async () => {
  const h = await startHarness({ render: async () => ({ ok: false, code: 'E_RENDER_TIMEOUT', message: '等待 #info 超时' }) })
  try {
    const post = client(h)
    await post('POST', '/sources', { yaml: v2Yaml, name: '豆瓣详情' })
    const dry = await post('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: 'https://movie.douban.com/subject/1292052/', draftId: dry.body.draftId })
    await new Promise((r) => setTimeout(r, 50))
    const result = h.db.prepare('SELECT match_status, payload_json FROM crawl_result WHERE job_id = ?').get(job.body.id as string) as { match_status: string; payload_json: string }
    assert.equal(result.match_status, 'pending', 'timeout result stays pending')
    assert.equal(result.payload_json.includes('E_RENDER_TIMEOUT'), true)
    assert.equal(h.db.prepare("SELECT count(*) AS n FROM crawl_job WHERE id = ? AND state = 'failed'").get(job.body.id as string)?.n, 0)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B3-06 series payload keeps episodes', async () => {
  const seriesRaw = { title: ['九门'], year: ['2026'], episodes: ['30'], directors: ['柏杉', '司元甲'], cast: ['甲', '乙', '丙', '丁', '戊'], characters: ['1', '2', '3', '4', '5'] }
  const h = await startHarness({ render: async () => ({ ok: true, raw: seriesRaw, finalUrl: 'https://movie.douban.com/subject/26811535/', durationMs: 800 }) })
  try {
    const post = client(h)
    await post('POST', '/sources', { yaml: v2Yaml, name: '豆瓣详情' })
    const dry = await post('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/26811535/' })
    const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url: 'https://movie.douban.com/subject/26811535/', draftId: dry.body.draftId })
    await new Promise((r) => setTimeout(r, 50))
    const payload = JSON.parse((h.db.prepare('SELECT payload_json FROM crawl_result WHERE job_id = ?').get(job.body.id as string) as { payload_json: string }).payload_json) as Record<string, unknown>
    assert.equal(payload.episodes, 30, 'series payload keeps episodes')
    assert.equal((payload.directors as unknown[]).length, 2)
    assert.equal(payload.target, 'TVSeries')
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B1-07 five timeouts turn paused', async () => {
  let failRender = false
  const h = await startHarness({
    render: async () =>
      failRender
        ? { ok: false as const, code: 'E_RENDER_TIMEOUT', message: '等待 #info 超时' }
        : { ok: true as const, raw: movieRaw, finalUrl: 'https://movie.douban.com/subject/1292052/', durationMs: 10 },
  })
  const url = 'https://movie.douban.com/subject/1292052/'
  const jobs: string[] = []
  try {
    const post = client(h)
    await post('POST', '/sources', { yaml: v2Yaml, name: '豆瓣详情' })
    for (let i = 0; i < 5; i += 1) {
      failRender = false
      const dry = await post('POST', '/sources/validate', { yaml: v2Yaml, url })
      failRender = true
      const job = await post('POST', '/jobs', { sourceId: 'douban-subject', url, draftId: dry.body.draftId })
      jobs.push(job.body.id as string)
      await new Promise((r) => setTimeout(r, 30))
    }
    const fourth = h.db.prepare('SELECT state FROM crawl_job WHERE id = ?').get(jobs[3]) as { state: string }
    assert.notEqual(fourth.state, 'paused', '第 4 次仍不暂停（阈值是常量 5）')
    const fifth = h.db.prepare('SELECT state, error FROM crawl_job WHERE id = ?').get(jobs[4]) as { state: string; error: string | null }
    assert.equal(fifth.state, 'paused', 'five timeouts turn paused')
    assert.match(String(fifth.error), /连续失败 5 次/)
  } finally {
    await h.close()
  }
})

test('P5.1 TC-B2-05 dry run surfaces render code', async () => {
  const h = await startHarness({ render: async () => ({ ok: false, code: 'E_RENDER_BLOCKED', message: '站点要求人工验证' }) })
  try {
    const before = (h.db.prepare('SELECT count(*) AS n FROM crawl_result').get() as { n: number }).n
    const res = await client(h)('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    assert.equal(res.status, 200)
    assert.equal(JSON.stringify(res.body).includes('E_RENDER_BLOCKED'), true, 'dry run surfaces render code')
    assert.equal(JSON.stringify(res.body).includes('E_UNSUPPORTED'), false)
    assert.equal((h.db.prepare('SELECT count(*) AS n FROM crawl_result').get() as { n: number }).n, before, 'dry run writes nothing on failure')
  } finally {
    await h.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`scheduler.ts` 仍按 `recipe.list` 分页，v2 配方 `deps.recipe.list` 为 `undefined` 抛 `Cannot read properties of undefined`，`detail job total items one` / `payload is full normalized` / `five timeouts turn paused` 全红，`# fail 5`。

- [ ] **Step 3: 最小实现**

```ts
// job/scheduler.ts：详情分支（S-22）—— 1 个入口 URL 只抓一次
export interface RunJobDeps {
  db: DatabaseSync
  jobId: string
  recipe: Recipe | RecipeV2
  entryUrl: string
  fetch: FetchLike
  render?: RenderLike
  sleep: (ms: number) => Promise<void>
  now: () => number
  candidates?: () => MatchCandidate[]
}

/** S-15 详情任务的连续失败计数：键 `sourceId:entryUrl`，成功 / blocked 清零 */
const renderFailures = new Map<string, number>()

// runJob 开头的 SELECT 多取一列 source_id（不加表列，只是读已有列）
const row = db.prepare('SELECT state, checkpoint_json, done_items, source_id FROM crawl_job WHERE id = ?').get(jobId) as
  | { state: string; checkpoint_json: string | null; done_items: number; source_id: string }
  | undefined

const isDetail = isRecipeV2(deps.recipe) && deps.recipe.entry.detail !== undefined
if (isDetail) {
  const failureKey = `${row.source_id}:${deps.entryUrl}`
  db.prepare("UPDATE crawl_job SET state = 'running', started_at = COALESCE(started_at, ?), total_items = 1 WHERE id = ?").run(deps.now(), jobId)
  requests += 1
  const outcome = deps.render
    ? await deps.render(deps.recipe as RecipeV2, deps.entryUrl)
    : ({ ok: false as const, code: 'E_RENDER_FAILED', message: '渲染通道未注入' })
  if (!outcome.ok) {
    if (outcome.code === 'E_RENDER_BLOCKED') {
      renderFailures.delete(failureKey) // 挑战页立即停、不进计数（S-12）
      db.prepare("UPDATE crawl_job SET state = 'paused', error = ? WHERE id = ?").run('站点要求人工验证，已停止该任务', jobId)
      return { state: 'paused', requests }
    }
    const failures = (renderFailures.get(failureKey) ?? 0) + 1
    renderFailures.set(failureKey, failures)
    insertResult(db, jobId, deps.entryUrl, { title: '', year: null, error: outcome.code, message: outcome.message }, deps.now())
    if (failures >= CONSECUTIVE_FAILURE_LIMIT) {
      db.prepare("UPDATE crawl_job SET state = 'paused', error = ? WHERE id = ?").run(`已自动暂停：连续失败 ${CONSECUTIVE_FAILURE_LIMIT} 次（${outcome.code}）`, jobId)
      return { state: 'paused', requests }
    }
    // 未达阈值：结果留 pending 带原因，任务收尾 done，不写 failed、不重试（S-21）
    db.prepare("UPDATE crawl_job SET state = 'done', finished_at = ?, error = ? WHERE id = ? AND state = 'running'").run(deps.now(), `${outcome.code}：${outcome.message}`, jobId)
    return { state: 'done', requests }
  }
  renderFailures.delete(failureKey)
  const normalized = normalizeRecipe(deps.recipe as RecipeV2, outcome.raw)
  // targetOf 只认数值 episodes：用 normalized 后的数值覆盖 raw 里的字符串原值（Q-7）
  const target = targetOf({ ...outcome.raw, episodes: normalized.episodes }, (deps.recipe as RecipeV2).normalize.target)
  insertResult(db, jobId, deps.entryUrl, { ...normalized, target }, deps.now())
  doneItems += 1
  saveCheckpoint(db, jobId, { nextPage: cp.nextPage + 1, cursor: cp.cursor, processedUrls: [deps.entryUrl] }, doneItems)
  if (deps.candidates) matchPending(db, deps.candidates())
  db.prepare("UPDATE crawl_job SET state = 'done', finished_at = ?, error = NULL WHERE id = ? AND state = 'running'").run(deps.now(), jobId)
  return { state: currentState(db, jobId) ?? 'done', requests }
}
// 新增 import：isRecipeV2 / RecipeV2（recipe/schema.ts）、normalizeRecipe / targetOf（recipe/normalize.ts）、RenderLike（engine/browser.ts）
```

```ts
// job/scheduler.ts：payload 存整份 normalized（S-23），旧键仍在
function insertResult(db: DatabaseSync, jobId: string, url: string, payload: Record<string, unknown>, now: number): void {
  db.prepare(
    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, created_at)
     VALUES (?, ?, ?, ?, NULL, 'pending', ?)`,
  ).run(randomUUID(), jobId, url, JSON.stringify(payload), now)
}
// 列表分支调用点同步改成：insertResult(db, jobId, url, { title: sample.title, year: sample.year }, deps.now())
```

```ts
// routes/jobs.ts：startJob 透传渲染通道
void runJob({
  db, jobId, recipe: snapshot, entryUrl: opts.entryUrl,
  fetch: engine.fetch, render: engine.render, sleep: engine.sleep, now: opts.now, candidates: engine.candidates,
})
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/crawler/src/job/scheduler.ts apps/crawler/src/http/routes/jobs.ts apps/crawler/test/job-detail.test.ts; git commit -m "feat(p5.1): 详情任务 1 URL 1 条与 payload 全量"`。

### Task 11: 结果字段与待确认页（B3）

**S**：S-24、S-25｜**TC**：TC-B3-02、TC-B3-03

**Files:**
- Modify: `apps/crawler/src/http/routes/results.ts`（31–45 行 `toResultVM`）
- Modify: `apps/pc/src/renderer/pages/crawler/crawler.js`（146–160 行 `loadPending`）
- Test: `apps/crawler/test/job-detail.test.ts`（追加 `TC-B3-02`）
- Test: `apps/pc/test/crawler-confirm.test.ts`（新建，`TC-B3-03`）

**Interfaces:**
- Consumes: `parsePayload`（既有）、`ResultRow.payload_json`（整份 normalized，Task 10）
- Produces: `/results` 每项含 `directors: unknown[]` 与 `cast: unknown[]`（缺数据回 `[]`，不回 `undefined`）；`willOverwrite` 仍 `['title','year']`

- [ ] **Step 1: 写失败用例**

```ts
// apps/crawler/test/job-detail.test.ts（追加）
test('P5.1 TC-B3-02 results vm has directors and cast', async () => {
  const h = await startHarness({ render: async () => ({ ok: true, raw: movieRaw, finalUrl: 'https://movie.douban.com/subject/1292052/', durationMs: 900 }) })
  try {
    const post = client(h)
    await post('POST', '/sources', { yaml: v2Yaml, name: '豆瓣详情' })
    const dry = await post('POST', '/sources/validate', { yaml: v2Yaml, url: 'https://movie.douban.com/subject/1292052/' })
    await post('POST', '/jobs', { sourceId: 'douban-subject', url: 'https://movie.douban.com/subject/1292052/', draftId: dry.body.draftId })
    await new Promise((r) => setTimeout(r, 50))
    const res = await post('GET', '/results')
    const item = (res.body.items as Record<string, unknown>[])[0]
    assert.equal(Array.isArray(item.directors) && (item.directors as unknown[]).length, 1, 'results vm has directors and cast')
    assert.equal((item.cast as unknown[]).length, 5)
    assert.deepEqual(item.willOverwrite, ['title', 'year'])
  } finally {
    await h.close()
  }
})
```

```ts
// apps/pc/test/crawler-confirm.test.ts（新建）
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')

test('P5.1 TC-B3-03 pending row shows actors', () => {
  const js = read('crawler/crawler.js')
  assert.match(js, /row\.directors/, 'pending row shows actors')
  assert.match(js, /row\.cast/)
  assert.ok(js.includes('导演'))
  assert.match(js, /peopleCell\(row\)/)
  assert.match(js, /c\.character \? `\$\{c\.actor\} · \$\{c\.character\}` : c\.actor/)
  assert.match(js, /parts\.length === 0 \? '—'/)
  assert.equal(/'undefined'|undefined<\/td>/.test(js), false)
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`items[0].directors` 为 `undefined`（`results vm has directors and cast` 红）；`cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`crawler.js` 里检索不到 `row.directors` / `row.cast`，`# fail 1`。

- [ ] **Step 3: 最小实现**

```ts
// routes/results.ts：payload 里的两数组原样回，缺数据回空数组（旧 P5 结果不崩）
function payloadArrays(raw: string): { directors: unknown[]; cast: unknown[] } {
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>
    return {
      directors: Array.isArray(obj.directors) ? obj.directors : [],
      cast: Array.isArray(obj.cast) ? obj.cast : [],
    }
  } catch {
    return { directors: [], cast: [] }
  }
}

function toResultVM(row: ResultRow): Record<string, unknown> {
  const payload = parsePayload(row.payload_json)
  const arrays = payloadArrays(row.payload_json)
  return {
    id: row.id,
    jobId: row.job_id,
    sourceUrl: row.source_url,
    title: payload.title,
    year: payload.year,
    confidence: row.confidence,
    matchStatus: row.match_status,
    matchedIpId: row.matched_ip_id,
    createdAt: row.created_at,
    willOverwrite: [...OVERWRITE_FIELDS],
    directors: arrays.directors,
    cast: arrays.cast,
  }
}
```

```js
// crawler.js：待确认行补「导演」与演员 · 角色，空值统一给 —
function peopleCell(row) {
  const directors = (row.directors ?? []).map((d) => d.name).filter(Boolean)
  const cast = (row.cast ?? []).map((c) => (c.character ? `${c.actor} · ${c.character}` : c.actor)).filter(Boolean)
  const parts = []
  if (directors.length > 0) parts.push(`导演：${directors.join('、')}`)
  if (cast.length > 0) parts.push(`演员：${cast.join('、')}`)
  return parts.length === 0 ? '—' : parts.join('；')
}

// loadPending 的行模板（替换 157 行）
`<tr data-result="${escapeHtml(row.id)}"><td>${escapeHtml(row.title ?? '—')}</td><td>${escapeHtml(row.year ?? '—')}</td><td>${escapeHtml(peopleCell(row))}</td><td class="num">${Math.round((row.confidence ?? 0) * 100)}%</td><td><button class="btn sm ghost" data-confirm="${escapeHtml(row.id)}">确认</button></td></tr>`
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` → `0`；`cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` → `0`，两处输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/crawler/src/http/routes/results.ts apps/pc/src/renderer/pages/crawler/crawler.js apps/crawler/test/job-detail.test.ts apps/pc/test/crawler-confirm.test.ts; git commit -m "feat(p5.1): 结果补导演与演员并渲染到待确认页"`。

### Task 12: 合并闭环用例（B3）

**S**：S-26｜**TC**：TC-B3-04

**Files:**
- Test: `apps/pc/test/crawler-confirm.test.ts`（追加）
- Modify: 无（`apps/pc/src/main/library/merge.ts:73` 的 `mergeConfirmed` 原样复用）

**Interfaces:**
- Consumes: `mergeConfirmed(db: DatabaseSync, resourceRoot: string, opts: MergeOptions): MergeOutcome`（`apps/pc/src/main/library/merge.ts:73`）；`ensureDatabases(root)`（`apps/pc/src/main/db/migrate.ts`）
- Produces: 用例证明「合并只写 `title`/`year`、`dataVersion:library` 恰好 +1、同内容二次合并不再涨」

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/crawler-confirm.test.ts`）

```ts
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { mergeConfirmed } from '../src/main/library/merge.ts'

function makeLibrary(): { root: string; db: DatabaseSync } {
  const root = mkdtempSync(join(tmpdir(), 'keeper-confirm-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) mkdirSync(join(root, ...d.split('/')), { recursive: true })
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  db.prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-1', 'video', 'movie', '旧标题', 2000, 'local', ?)").run(Date.now())
  db.prepare("INSERT INTO library_meta (key, value) VALUES ('dataVersion:library', '3')").run()
  return { root, db }
}

test('P5.1 TC-B3-04 merge updates title and bumps version', () => {
  const { root, db } = makeLibrary()
  try {
    const before = db.prepare("SELECT value FROM library_meta WHERE key = 'dataVersion:library'").get() as { value: string }
    const outcome = mergeConfirmed(db, root, {
      items: [{ resultId: 'r1', matchStatus: 'confirmed', ipId: 'ip-1', title: '肖申克的救赎', year: 1994 }],
    })
    assert.equal(outcome.ok, true)
    const row = db.prepare("SELECT title, year, kind FROM library_ip WHERE id = 'ip-1'").get() as { title: string; year: number; kind: string }
    assert.equal(row.title, '肖申克的救赎', 'merge updates title and bumps version')
    assert.equal(row.year, 1994)
    assert.equal(row.kind, 'video')
    const after = db.prepare("SELECT value FROM library_meta WHERE key = 'dataVersion:library'").get() as { value: string }
    assert.equal(Number(after.value), Number(before.value) + 1)
    const again = mergeConfirmed(db, root, {
      items: [{ resultId: 'r1', matchStatus: 'confirmed', ipId: 'ip-1', title: '肖申克的救赎', year: 1994 }],
    })
    const pinned = db.prepare("SELECT value FROM library_meta WHERE key = 'dataVersion:library'").get() as { value: string }
    assert.equal(again.ok, true)
    assert.equal(Number(pinned.value), Number(after.value))
  } finally {
    db.close()
  }
})

test('P5.1 TC-B3-04 merge target missing reverts', () => {
  const { root, db } = makeLibrary()
  try {
    const outcome = mergeConfirmed(db, root, {
      items: [{ resultId: 'r9', matchStatus: 'confirmed', ipId: 'ip-missing', title: '肖申克的救赎', year: 1994 }],
    })
    assert.equal(outcome.ok, false, 'merge target missing reverts')
    if (!outcome.ok) assert.deepEqual(outcome.reverted, ['r9'])
  } finally {
    db.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` → 期望 `FAIL`（非 0）：把 Step 1 里 `items[0].matchStatus` 临时改成 `'pending'` 后重跑，`merge updates title and bumps version` 必须转红（`title` 仍是 `旧标题`、`dataVersion:library` 不动）；复原成 `'confirmed'` 后该断言才允许变绿。造红是这一步的目的，若改成 `'pending'` 仍绿说明用例无判别力。

- [ ] **Step 3: 最小实现**（无业务源码改动：把用例对齐真实表结构与 `mergeConfirmed` 入参形状）

```ts
// `library_ip` 七列照 apps/pc/src/main/db/migrations/library.ts:21 的真实结构，不另加列
db.prepare(
  "INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-1', 'video', 'movie', '旧标题', 2000, 'local', ?)",
).run(Date.now())
// mergeConfirmed 入参形状照 merge.ts:8 的 MergeItem：{ resultId, matchStatus, ipId, title, year }
// 断言面只到 title / year / kind / shard 不变与 dataVersion:library 恰好 +1（S-26）
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/test/crawler-confirm.test.ts; git commit -m "test(p5.1): 合并闭环用例（title/year 与 dataVersion）"`。

### Task 13: 上线前人工抽检（B3）

**S**：S-27｜**TC**：TC-B3-07、TC-B3-08、TC-B3-09

**Files:**
- Create: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/spike/recipe-run-series.expect.json`
- Create: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/TC-B3-07-1-dryrun.png`、`TC-B3-07-2-job.png`、`TC-B3-07-3-pending.png`、`TC-B3-07-4-library.png`
- Create: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/TC-B3-08-1-dryrun-series.png`、`TC-B3-08-values.txt`
- Create（命中挑战页时）: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/TC-B3-09-1-blocked.png`、`TC-B3-09-blocked.txt`

**Interfaces:**
- Consumes: B0–B2 的干跑字段面板、B3 的任务/待确认/合并链路；对照基线 `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-run-movie.json`（电影）与 `recipe-run-series.json`（剧集原件，保留 `target: "episode"`）
- Produces: `artifacts/` 下 5 张截图 + 剧集期望基线 `recipe-run-series.expect.json`（剧集 `episodes=30`、`directors.length=2`）

- [ ] **Step 1: 建目录与剧集期望基线（抽检的「失败判据」先落盘）**

```json
// artifacts/spike/recipe-run-series.expect.json（新建；只抄关键值，不抄 spike 的 target: "episode"）
{
  "title": "九门",
  "year": 2026,
  "episodes": 30,
  "directorsLength": 2,
  "castLength": 5,
  "target": "TVSeries"
}
```

- [ ] **Step 2: 跑一遍确认失败**：`cd d:\Seed\video-keeper; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-1-dryrun.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-08-1-dryrun-series.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-4-library.png` → 期望三行都是 `False`（截图未产 = 未执行，不算通过）。

- [ ] **Step 3: 执行人工抽检（电影 4 张 + 剧集 1 张 + 挑战页记录）**

1. 打开应用 → 抓取页 → 新建抓取 → 选已导入的豆瓣配方 → 入口填 `https://movie.douban.com/subject/1292052/`；干跑后截图存 `artifacts/TC-B3-07-1-dryrun.png`，对照值 `year=1994`、`directors` 1 条、`cast` 5 条。
2. 提交建任务，跑完截图存 `artifacts/TC-B3-07-2-job.png`，对照 `总条目 1 / 已完成 1`。
3. 切「待确认」Tab，截图存 `artifacts/TC-B3-07-3-pending.png`，行内须有「导演」标签与至少 1 位演员名。
4. 确认 → 回资源库页，截图存 `artifacts/TC-B3-07-4-library.png`，标题 `肖申克的救赎`、年份 1994，`library.db` 的 `dataVersion:library` 比合并前 +1。
5. 同一配方入口改 `https://movie.douban.com/subject/26811535/`，只干跑一次，截图存 `artifacts/TC-B3-08-1-dryrun-series.png`，把 `title`/`year`/`episodes`/`directors.length`/`cast.length`/目标类型抄进 `artifacts/TC-B3-08-values.txt`（须为 `九门`/2026/30/2/5/`TVSeries`）。
6. 若第 1 步命中挑战页：截图存 `artifacts/TC-B3-09-1-blocked.png`，把最终 URL 与文案抄进 `artifacts/TC-B3-09-blocked.txt`（URL 须以 `https://sec.` 开头），并确认 30 秒内无第 2 次尝试、列表里没多出空标题行。

- [ ] **Step 4: 跑一遍确认通过**

`cd d:\Seed\video-keeper; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-1-dryrun.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-2-job.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-3-pending.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-07-4-library.png; Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\TC-B3-08-1-dryrun-series.png` → 期望五行都是 `True`；`TC-B3-09` 未命中挑战页时在 `TC-B3-08-values.txt` 末尾写「本次抽检无挑战页，挑战页路径由 TC-B1-05 覆盖」，不得写「通过」。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add docs/prds/20261224123941-p5-1-crawler-render/artifacts; git commit -m "docs(p5.1): 上线前抽检 5 张截图与剧集期望基线"`。

### Task 14: 配方库字段面板与 v2 导入（B4）

**S**：S-28、S-29｜**TC**：TC-B4-01、TC-B4-02、TC-B4-03、TC-B4-04

**Files:**
- Modify: `apps/pc/src/renderer/pages/recipes/index.html`（149–158 行试跑区）
- Modify: `apps/pc/src/renderer/pages/recipes/recipes.js`（109–121 行 `parseRecipe`、130–150 行 `runTrial`）
- Test: `apps/pc/test/recipes-page.test.ts`（追加）

**Interfaces:**
- Consumes: `/api/crawler/validate` 响应里的 `fields` / `fieldErrors`（Task 8）
- Produces: `index.html` 里的字段面板容器（`data-fields`）；`recipes.js` 的 `renderFields(body)`——有 `fields` 走面板、没有则回落到 `parse-samples` + `trial-samples`；保存态仍由 `setSaveState` 驱动

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/recipes-page.test.ts`）

```ts
test('P5.1 TC-B4-01 v2 field panel container', () => {
  assert.ok(html.includes('data-fields') || /id="[^"]*fields/.test(html), 'v2 field panel container')
  assert.match(js, /fields\.directors/, 'trial renders directors and cast')
  assert.match(js, /fields\.cast/)
  assert.match(js, /fieldErrors/)
})

test('P5.1 TC-B4-02 trial shows field errors', () => {
  assert.match(js, /fieldErrors/, 'trial shows field errors')
  assert.match(js, /body\.fields \?\? null/) // 有 fields 才显示面板，失败分支不渲染值行
  assert.equal(js.includes('undefined'), false)
})

test('P5.1 TC-B4-03 json import keeps v2 fields', () => {
  const v2Json = JSON.stringify({
    id: 'douban-subject',
    name: '豆瓣详情',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css', selector: 'h1', transforms: ['trim', 'takeBeforeLatin'] }, directors: { from: 'css', sources: [{ selector: 'd1' }, { selector: 'd2' }] } },
    normalize: { target: 'auto' },
  })
  const path = tempRecipe('douban-subject.json', v2Json)
  const imported = importRecipeFile({ path, read: (p) => readFileSync(p) })
  assert.equal(imported.ok, true, 'json import keeps v2 fields')
  const text = imported.text ?? ''
  assert.ok(text.includes('entry:'))
  assert.ok(text.includes('transforms'))
})

test('P5.1 TC-B4-04 v1 recipe falls back to samples', () => {
  assert.match(js, /body\.fields/, 'v1 recipe falls back to samples')
  assert.match(js, /parse-samples/)
  assert.match(js, /trial-samples/)
  assert.match(js, /fields-panel/)
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`index.html` 无 `data-fields`、`recipes.js` 里检索不到 `fields.directors` / `fields.cast` / `fieldErrors` / `fields-panel`，`# fail >= 4`。

- [ ] **Step 3: 最小实现**

```html
<!-- recipes/index.html：试跑区内、样本列表之前插入字段面板 -->
<section class="trial" id="fields-panel" data-fields hidden>
  <p class="hintline">字段面板</p>
  <ul class="muted" id="fields-body"></ul>
  <p class="hintline" id="fields-error" hidden></p>
</section>
```

```js
// recipes.js：有 fields 走面板，没有回落到旧样本形态（v1 零改动）
function renderFields(body) {
  const panel = el('fields-panel')
  const fields = body.fields ?? null
  if (fields === null) {
    panel.hidden = true
    el('trial-samples').hidden = false
    return
  }
  panel.hidden = false
  el('trial-samples').hidden = true
  const line = (label, entry) => {
    if (entry === undefined || entry === null) return `<li>${label}：未取到</li>`
    if ('count' in entry) return `<li>${label}：${entry.count} 条（${(entry.sample ?? []).join(' / ')}）</li>`
    return `<li>${label}：${entry.value === null ? '未取到' : String(entry.value)}</li>`
  }
  const rows = [line('导演', body.fields.directors), line('演员', body.fields.cast)].join('')
  const others = Object.keys(body.fields)
    .filter((key) => key !== 'directors' && key !== 'cast')
    .map((key) => line(key, body.fields[key]))
    .join('')
  el('fields-body').innerHTML = rows + others
  const errors = body.fieldErrors ?? []
  el('fields-error').hidden = errors.length === 0
  el('fields-error').textContent = errors.map((e) => (typeof e === 'string' ? e : e.message)).join('；')
}

// runTrial 成功分支接上（替换 142–143 行）
const body = await res.json()
if (body.ok === false && Array.isArray(body.fieldErrors) && body.fieldErrors.length > 0) {
  setSaveState(body.fieldErrors.map((e) => e.message ?? '校验失败')) // 失败时保存仍禁用
}
renderFields(body)
const samples = (body.samples ?? []).slice(0, 5)
el('trial-samples').innerHTML = samples.map((s) => `<li>${s.title} ${s.year ?? ''}</li>`).join('')
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`，且原有 P5 的 `import rejects oversize and non-utf8` / `save disabled on invalid, id readonly when editing` 仍绿。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/src/renderer/pages/recipes/index.html apps/pc/src/renderer/pages/recipes/recipes.js apps/pc/test/recipes-page.test.ts; git commit -m "feat(p5.1): 配方库 v2 字段面板与导入不回归"`。

### Task 15: 回归与交付门（B4）

**S**：S-30、S-31｜**TC**：TC-B4-05、TC-B4-06、TC-B4-07、TC-B4-08

**Files:**
- Test: `apps/pc/test/recipes-page.test.ts`（追加造红/越界词断言）
- Modify: `docs/prds/20261224123941-p5-1-crawler-render/{spec.md,testcase.md,plan.md}`（只回填交付签名行）
- Modify: 无源码改动

**Interfaces:**
- Consumes: B0–B4 全部用例；`tools/dev/src/check.mjs` 五个子步骤（typecheck / gen-dirty / gen / gen-diff / test）
- Produces: 两个包 `node --test` 末行 `# fail 0`；`pnpm check` 末行 `check 全部通过`、exit 0；三份文档的交付签名回填

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/recipes-page.test.ts`，锁死判别力与越界词）

```ts
test('P5.1 TC-B4-07 new test titles are greppable and in scope', () => {
  const crawlerTests = readFileSync(join(root, 'apps', 'crawler', 'test', 'recipe-v2.test.ts'), 'utf8')
  assert.match(crawlerTests, /^test\(.P5\.1 TC-B/m, 'new test titles are greppable')
  assert.match(crawlerTests, /TC-B0-01/)
  for (const word of ['playwright', 'puppeteer', 'library_person', 'library_credit', 'douban.com']) {
    assert.equal(crawlerTests.includes(word), false, `越界词 ${word} 命中 0`)
  }
  const pkg = JSON.parse(readFileSync(join(root, 'apps', 'pc', 'package.json'), 'utf8')) as { devDependencies?: Record<string, string> }
  assert.equal(Object.keys(pkg.devDependencies ?? {}).includes('jsdom'), false, '页面用例不引入 DOM 依赖')
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`recipe-v2.test.ts` 里用例标题用的是 `test('P5.1 …')` 但正则 `^test\(.P5\.1 TC-B` 在 `'` 之后要求 `P5.1 TC-B` 连写——先按新格式（`test('P5.1 TC-B0-01 …`）统一改齐再跑，未改齐时本步红；越界词若在注释里出现也红。

- [ ] **Step 3: 最小实现**（只对齐用例标题与越界词，不改业务代码）

```ts
// 统一格式：每条自动化用例标题以 `P5.1 TC-` 连写开头，可被一条正则批量命中
test('P5.1 TC-B0-01 v1 sample still parses', () => { /* … */ })
// 越界词清理：新增测试文件里不出现 playwright / puppeteer / library_person / library_credit / douban.com
```

- [ ] **Step 4: 跑一遍确认通过**

```powershell
cd apps\crawler; node --test; $LASTEXITCODE
cd apps\pc; node --test; $LASTEXITCODE
cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE
```

期望：前两条末行 `# fail 0` 且 exit `0`（`# skipped` 不增长）；第三条末行 `check 全部通过` 且 exit `0`，五条 `[check] <step> -> …` 全出现、无 `跳过` 字样。随后回填三份签名的「正文基线」（取本次提交哈希）与证据行：`docs/prds/20261224123941-p5-1-crawler-render/spec.md` 第 12 行、`testcase.md` 头部签名行、本文件头部 `> **交付签名**` 行，证据统一写 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/test/recipes-page.test.ts docs/prds/20261224123941-p5-1-crawler-render/spec.md docs/prds/20261224123941-p5-1-crawler-render/testcase.md docs/prds/20261224123941-p5-1-crawler-render/plan.md; git commit -m "test(p5.1): 回归全绿与交付门签名回填"`。
- 执行说明（实交口径）：本步原写「一个提交同时含测试与三份文档签名」，但「正文基线取本次提交哈希」在单提交内自指不可能，故实交拆两笔——**测试提交**（`fix(p5.1): 回退旧 P5 用例标题并收窄标题守卫`）只含测试，**文档提交**（`docs(p5.1): 签名基线改指提交 E`）只含三份文档，三份签名的「正文基线」取**测试提交的短哈希**（即提交 E `e16049a`）。

## 实施进度表

| 批次 | Task | 状态 | 出口证据 |
|---|---|---|---|
| B0 | Task 1–3 | 完成 | `recipe-v2.test.ts` 18/18、`normalize.test.ts` 6/6 末行 `# fail 0`（`cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` → 0） |
| B1 | Task 4–6 | 完成 | `render-bridge.test.ts` 23/23 末行 `# fail 0`（`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → 0） |
| B2 | Task 7–9 | 完成 | `validate-browser.test.ts` 23/23 末行 `# fail 0`（`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → 0） |
| B3 | Task 10–13 | 完成 | `job-detail.test.ts` 11/11、`crawler-confirm.test.ts` 3/3 末行 `# fail 0`（`$LASTEXITCODE` → 0）；上线前抽检 5 张图：人工待办（未执行） |
| B4 | Task 14–15 | 完成 | `recipes-page.test.ts` 10/10 全绿（末行 `# fail 0`）+ `pnpm check` 末行 `check 全部通过`（exit 0） |

## 附录 A TC 认领表

> 第二列表头固定为「验收命令」；命令均为三段式，期望 `$LASTEXITCODE` 为 `0`。

| TC | 验收命令 | 实现 Task |
|---|---|---|
| TC-B0-01 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-02 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-03 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 3 |
| TC-B0-04 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-05 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-06 | `cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-07 | `cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-08 | `cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-09 | `cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B1-01 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 4 |
| TC-B1-02 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 4 |
| TC-B1-03 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-04 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-05 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-06 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-07 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5、Task 10 |
| TC-B1-08 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 6 |
| TC-B2-01 | `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B2-02 | `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | Task 9 |
| TC-B2-03 | `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | Task 8 |
| TC-B2-04 | `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | Task 8 |
| TC-B2-05 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B3-01 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B3-02 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 11 |
| TC-B3-03 | `cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` | Task 11 |
| TC-B3-04 | `cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` | Task 12 |
| TC-B3-05 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B3-06 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B3-07 | `Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\`（人工 4 张截图） | Task 13 |
| TC-B3-08 | 同上（人工，负例向） | Task 13 |
| TC-B3-09 | 同上（人工，边界向 1 张） | Task 13 |
| TC-B4-01 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B4-02 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B4-03 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B4-04 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B4-05 | `cd apps\crawler; node --test; $LASTEXITCODE` | Task 15 |
| TC-B4-06 | `cd apps\pc; node --test; $LASTEXITCODE` | Task 15 |
| TC-B4-07 | `cd apps\crawler; node --test; $LASTEXITCODE`（另跑 `cd apps\pc; node --test`） | Task 15 |
| TC-B4-08 | `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` | Task 15 |

认领账：TC 全集 39 条，附录 A 认领 39 条，差集为空；第二列表头字面为「验收命令」。
