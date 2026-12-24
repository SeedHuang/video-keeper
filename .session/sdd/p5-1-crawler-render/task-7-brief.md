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


