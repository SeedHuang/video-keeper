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


