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


