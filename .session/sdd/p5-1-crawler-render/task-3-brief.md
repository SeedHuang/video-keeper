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


