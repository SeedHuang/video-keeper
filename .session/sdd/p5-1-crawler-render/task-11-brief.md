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


