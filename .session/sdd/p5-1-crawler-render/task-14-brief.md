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


