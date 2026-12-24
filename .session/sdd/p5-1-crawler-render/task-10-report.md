# Task 10 报告：详情任务与 payload 全量（B3）

**提交**：`af3b029` `feat(p5.1): 详情任务 1 URL 1 条与 payload 全量`
**范围**：`d:\Seed\video-keeper`（master），`apps/crawler`
**TC**：TC-B3-01、TC-B3-05（超时 / 必填字段空）、TC-B3-06、TC-B2-05、TC-B1-07（计数半段）、TC-B1-05（blocked 停任务半段）

## 1. 实现

### `apps/crawler/src/job/scheduler.ts`
- `RunJobDeps.recipe` 放宽为 `Recipe | RecipeV2`，新增 `render?: RenderLike`。
- 新增 `runDetailJob(deps, recipe, row)` 详情分支：`isRecipeV2(deps.recipe)` 即进详情分支（v2 校验强制 `entry.detail.url`，`entry` 是唯一判据），列表分支保持原样（仅把 `deps.recipe` 收窄成局部 `recipe`）。
- 详情分支：开跑置 `state='running'`、`total_items=1`，只调 `render` 一次、只落 1 条结果，成功时 `done_items=1`、写 checkpoint（`nextPage+1`）、`matchPending`、任务收尾 `done`（`error=NULL`）。
- 失败面（S-21）：
  - 渲染失败 / 超时：先落 1 条 `match_status='pending'` 结果，payload `{title:'', year:null, error:<code>, message}`；未达阈值任务收尾 `done` 且 `crawl_job.error` 写 `<code>：<message>`；达 `CONSECUTIVE_FAILURE_LIMIT=5` 转 `paused`，错误文案 `已自动暂停：连续失败 5 次（<code>）`。
  - `E_RENDER_BLOCKED`：先落同形态 pending 结果（带 `E_RENDER_BLOCKED` + 桥文案），随后 `paused` + `站点要求人工验证，已停止该任务`，并把该键计数清零——不进计数（S-12 / S-15）。
  - 成功但必填字段为空（`normalized.title === ''`）：落 pending 结果，payload 追加 `error:'E_FIELD_EMPTY'`、`message:'必填字段为空：title'`，任务 `done` + 同文案 `error`，不写 `failed`、不重试。
- 连续失败计数：模块级 `renderFailures: Map<'sourceId:entryUrl', number>`，成功 / blocked 清零（不落表、不加列）。
- `insertResult` 签名改为 `(db, jobId, url, payload: Record<string, unknown>, now)`，`payload_json` 直接存整份 payload（S-23）；列表分支调用点同步改成 `{ title: sample.title, year: sample.year }`。
- import 新增：`RenderLike`（`engine/browser.ts`）、`normalizeRecipe` / `targetOf`（`recipe/normalize.ts`）、`isRecipeV2` / `RecipeV2`（`recipe/schema.ts`）。
- `runJob` 开头 SELECT 多取 `source_id`（读已有列，不加表列）用于拼计数键。

### `apps/crawler/src/http/routes/jobs.ts`
- `startJob` 透传 `render: engine.render`。

### `apps/crawler/src/job/checkpoint.ts`（未改）
- 详情分支不调 `pageUrl`，`pageUrl` 只服务 v1 列表分支，签名与行为都无需为 v2 让路；因此本任务未改该文件（brief 允许「仅在 `pageUrl` 上让路」，实际无需改动）。

## 2. TDD

### RED（实现前）
命令：`cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE`
结果：`ℹ tests 8 / ℹ pass 1 / ℹ fail 7`，退出码 `1`。
失败点与 brief 预判一致：`scheduler.ts` 仍读 `deps.recipe.list.pagination`，v2 配方在 `runJob` 抛 `Cannot read properties of undefined`，被 `startJob` 的 catch 兜成 `failed`：
- `detail job total items one`：`total_items` 为 `null`
- `timeout result stays pending`：无 `crawl_result` 行
- `empty required field …`：任务态 `failed`
- `series payload keeps episodes`：无结果行
- `five timeouts turn paused` / `five failures … share one counter` / `blocked stops without counting`：`'failed' !== 'paused'`
仅有 `dry run surfaces render code` 已通过（Task 9 已交付干跑透传）。

### GREEN（实现后）
`cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` → `ℹ tests 8 / ℹ pass 8 / ℹ fail 0`，退出码 `0`。
全量：`cd apps\crawler; node --test` → `ℹ tests 112 / ℹ pass 112 / ℹ fail 0`，退出码 `0`。
类型检查：`cd apps\crawler; npx tsc --noEmit -p tsconfig.json` → 无输出，退出码 `0`。

## 3. 改了哪些文件

| 文件 | 动作 |
| --- | --- |
| `apps/crawler/src/job/scheduler.ts` | 详情分支 + `insertResult` 签名 + `render` 注入点 + 计数 Map |
| `apps/crawler/src/http/routes/jobs.ts` | `startJob` 透传 `render` |
| `apps/crawler/test/job-detail.test.ts` | 新建，8 条用例 |
| `apps/crawler/test/validate-browser.test.ts` | Task 9 前向用例改为等任务终态再关库 |

用例清单（标题均以 `P5.1 ` 开头并含 TC 编号）：
1. `P5.1 TC-B3-01 detail job total items one` —— `total_items=1`、`done_items=1`、`state='done'`、`crawl_result` 恰 1 行、payload 含 `directors`/`cast`/`characters` 且旧 `title`/`year` 仍在、`target='Movie'`
2. `P5.1 TC-B3-05 timeout result stays pending` —— pending + 原因（payload 与 `crawl_job.error` 都含 `E_RENDER_TIMEOUT`）、非 failed、渲染只调 1 次（无重试）
3. `P5.1 TC-B3-05 empty required field stays pending with reason` —— 必填字段空 → pending + `E_FIELD_EMPTY` + 「必填字段为空：title」
4. `P5.1 TC-B3-06 series payload keeps episodes` —— `episodes=30`、`directors.length=2`、`cast.length=5`、`target='TVSeries'`、`total_items` 仍 1
5. `P5.1 TC-B1-07 five timeouts turn paused` —— 第 4 次不暂停、第 5 次 `paused` 且 `error` 含「连续失败 5 次」+ 失败码
6. `P5.1 TC-B1-07 five failures and timeouts share one counter` —— 3 次超时 + 2 次 `E_RENDER_FAILED` = 5 次也 `paused`（两码共用计数器）
7. `P5.1 TC-B1-07 blocked stops without counting` —— 1 次 blocked 立即 `paused`、渲染只调 1 次、该条结果 pending 带 `E_RENDER_BLOCKED`；随后 4 次超时仍不 `paused`（计数为 0）
8. `P5.1 TC-B2-05 dry run surfaces render code` —— 干跑 200 且含 `E_RENDER_BLOCKED`、不含 `E_UNSUPPORTED`、失败不写库

## 4. Task 9 用例的处置

`apps/crawler/test/validate-browser.test.ts` 里 `P5.1 TC-B2-02 job creation for v2 browser passes by default`：**按裁定 4 改了**。
理由：本任务把 `render` 接进 `startJob` 之后，这条用例建的任务会真跑详情分支并异步写库（结果行 + `crawl_job` 状态 + checkpoint）；原来建完任务立刻 `h.close()`，`runJob` 可能在 `db.close()` 之后写库，异常落进 `startJob` 的 `.catch` 里再抛一次，成为 unhandled rejection / 偶发红。
改法：建任务后 `waitFor` 到 `done|paused|failed` 终态，并断言 `state === 'done'`，再进 `finally` 关库。其余 22 条 `validate-browser` 用例不受影响（`node --test test/validate-browser.test.ts` → `tests 23 / pass 23 / fail 0`）。

## 5. 自查发现

1. **与 brief Step 3 代码片段的一处有意偏差**：`E_RENDER_BLOCKED` 先落一条 pending 结果再 `paused`（brief 片段是直接 `paused`、不落结果）。依据是控制方裁定 3 把「挑战页」与超时并列为「该条结果 `match_status='pending'` 并带可读原因」，`testcase.md:715` 也写「挑战页走同一断言组」；同时「立即停、不进计数」不变。用例 7 锁住了这个行为。
2. **计数键跨用例共享**：`renderFailures` 是模块内 Map，同一测试文件内 8 条用例共用一个进程。若都用 brief 里的同一个 URL，TC-B3-05 留下的 1 次计数会让 TC-B1-07 的第 4 次就触发 `paused`（阈值失效）。因此每条失败用例各用一个入口 URL，并在测试文件顶部注明原因——这是测试隔离需要，不是实现妥协。
3. **必填字段口径**：只把 `title` 当必填（没有标题的结果无法匹配 / 无法确认合并；`directors` / `cast` 允许合法为空）。若后续 PRD 要求 `directors`/`cast` 也必填，只需在同一处扩展。
4. `checkpoint.ts` 未改（见 §1），已在提交内确认无该文件改动。
5. 提交只含本任务 4 个文件，未碰工作区里 P5 的其他未提交改动（`apps/pc/...`、`crawler-supervisor.test.ts`、`docs/prds/.../artifacts/`）。

## 6. 顾虑

1. **失败结果会进待确认列表**：超时 / 挑战页 / 字段空的结果是 `match_status='pending'` 且 `title=''`，而 `/results` 默认筛选就是 `pending,matched`。Task 11 若不处理，待确认页会出现空标题行（需展示原因或按 `payload.error` 过滤）。本任务按 S-21 只负责「留 pending + 原因」，是否过滤留给 Task 11 决定。
2. **v2 + http 引擎的详情配方**：详情分支一律走 `deps.render`，未注入时回 `E_RENDER_FAILED`（"渲染通道未注入"）并计入连续失败。PRD 的详情模板都是 `browser`，但没有显式禁止 `engine.type='http'` 的 v2 详情配方；真出现会用错通道。要支持需另加 `fetch` 分支，超出本任务范围。
3. **计数不持久**：`renderFailures` 只在进程内，sidecar 重启后清零（S-15 未要求持久化，未加表列）。
4. **`E_RENDER_FAILED` 的计数面比 spec 略宽**：除 `BLOCKED` 外的一切失败码（含 `E_RENDER_UNAUTHORIZED`）都会进计数，这是 brief 片段的口径；若要求只算 `TIMEOUT`/`FAILED` 两码，需要加一条白名单判断。
5. ~~详情分支不做"取消竞态"检查~~ —— fix round 1 已修，见 §7。

---

# Fix round 1（评审 3 条 Important）

**提交**：`dd3bcb0` `fix(p5.1): 失败收尾加 running 守卫、失败行打 failed 标记并记 done_items`
**改动范围**：仅 `apps/crawler/src/job/scheduler.ts`、`apps/crawler/test/job-detail.test.ts`（`git add` 逐文件，确认未带其他 P5 改动）。

## §7.1 Important 1：取消被覆盖

**改了什么**
- 新增 `settleFailedJob(db, jobId, state, error, now)`：唯一一条失败收尾 UPDATE，SQL 固定带 `AND state = 'running'`，一次写 `state / finished_at / error / done_items = 1`，返回 `Number(changes) > 0`。
- 失败分支三处（blocked → paused、达阈值 → paused、未达阈值 → done）与「必填字段为空 → done」都改成：**先** `settleFailedJob`，**被守卫挡下（返回 false）就直接 `return { state: currentState(...) }`、不写结果行**；只有改状态成功才 `insertResult`。
- 原来 blocked（旧 `:88`）与阈值（旧 `:94-97`）是裸 `WHERE id = ?`，现在都走带守卫的同一函数。

**覆盖命令与输出**
```
cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE
ℹ tests 9 / ℹ pass 9 / ℹ fail 0   → 退出码 0
```
新增用例 `P5.1 TC-B1-05 canceled job is not flipped to paused by a render failure`：render 挂起（可控 Promise）→ 等 `renderStarted` → `POST /jobs/:id/cancel`（200）→ 放行 `{ok:false, code:'E_RENDER_BLOCKED'}` → 断言 `state === 'canceled'` 且该任务 `crawl_result` 行数 `=== 0`。

**判别力（实跑变异）**
- 去掉守卫（`done_items = 1 WHERE id = ? AND state = 'running'` → `... WHERE id = ?`）：该用例红 → `AssertionError: canceled 不被失败收尾翻成 paused`，`tests 9 / pass 8 / fail 1`。
- 去掉「守卫挡下就 return」、恢复成先插结果行：该用例的 `resultCount === 0` 断言红（结果行给已取消任务补了一条）。
- 还原后 `tests 9 / pass 9 / fail 0`。

## §7.2 Important 2：失败行污染 /results

**改了什么**
- 渲染失败占位 payload 增加稳定标记：`{ title:'', year:null, failed:true, error:<code>, message:<msg> }`。
- 「必填字段为空」那条同样带 `failed:true`（它与渲染失败同属失败面、`title` 也是空，若只标渲染失败，Task 11 按 `failed` 过滤时仍会漏掉空标题行），`error:'E_FIELD_EMPTY'` 并存。
- 默认筛选语义（`/results` 的 `pending,matched`）未动，过滤留给 Task 11。

**覆盖命令与输出**：同上 `job-detail` 全绿（9/9）。
断言：`payload.failed === true`（超时用例）、`payload.failed === true`（必填空用例）、`blockedResult.payload_json` 解析后 `failed === true`（挑战页用例）。

**判别力（实跑变异）**：把两处 `failed: true` 删掉 → `tests 9 / pass 6 / fail 3`，三条断言分别红：
- `AssertionError: 失败行带 failed 标记供 /results 过滤`（TC-B3-05 超时）
- `AssertionError: 失败行带 failed 标记供 /results 过滤`（TC-B3-05 必填空）
- `AssertionError: 挑战页那条带 failed 标记`（TC-B1-07 blocked）

## §7.3 Important 3：done_items 停在 0

**改了什么**
- `settleFailedJob` 的 UPDATE 统一带 `done_items = 1`（失败面恰好写 1 条占位结果，与 `total_items = 1` 对齐）。
- 三条失败路径（blocked / 达阈值 paused / 未达阈值 done）与「必填字段为空 → done」都走这条路，因此全部是 1/1。

**覆盖命令与输出**：同上 `job-detail` 全绿（9/9）、全量 `tests 113 / pass 113 / fail 0`。
断言：`done_items === 1` 出现在超时用例、必填空用例、blocked 用例、第 5 次转 paused 的用例。

**判别力（实跑变异）**：删掉 `done_items = 1` → `tests 9 / pass 5 / fail 4`：
- `转 paused 的那条也把 done_items 置 1`（TC-B1-07 five timeouts）
- 超时 / 必填空 / blocked 三条的 `done_items` 断言同时红。

## §7.4 补跑（还原后）

| 命令 | 输出 | 退出码 |
| --- | --- | --- |
| `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | `ℹ tests 9 / ℹ pass 9 / ℹ fail 0` | `0` |
| `cd apps\crawler; node --test; $LASTEXITCODE` | `ℹ tests 113 / ℹ pass 113 / ℹ fail 0`（基线 112 + 本轮的取消竞态用例 1 条） | `0` |
| `cd apps\crawler; npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` | 无输出 | `0` |

## §7.5 遗留（未在本轮处理，供后续判断）

1. 成功路径仍是「先插结果行、再用带守卫的 UPDATE 收尾」：渲染成功但用户在窗口内取消时，会留下 1 条结果行而任务保持 `canceled`。本轮只按评审要求修失败面；若要一致，可用同一 `changes > 0` 模式重排（会改变「结果行先于状态」的既有顺序）。
2. 任务开跑时仍无条件 `UPDATE state='running'`（列表分支同型）：`runJob` 刚启动、渲染还没发起的极窄窗口内取消仍会被覆盖回 `running`。要彻底消除需在 UPDATE 上同样加 `AND state IN ('running','queued')` 之类的守卫，超出本轮 3 条发现的范围。

