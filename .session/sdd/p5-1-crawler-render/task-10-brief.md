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


