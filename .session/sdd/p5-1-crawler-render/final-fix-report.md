# P5.1 终轮修复报告（A–E）

仓库：`d:\Seed\video-keeper`（分支 master，起点 HEAD=`6728c7e`，未新建分支、未 push）
本轮 5 条 Important，按 A→E 顺序，每条一个提交；每条先写失败用例（RED）再改实现（GREEN）。

---

## A. v2 配方的「引擎」列会渲染成 `[object Object]`

### 改了什么
- `apps/crawler/src/db/sources.ts:38`：`parseRecipeRow` 返回类型改为 `Recipe | RecipeV2`（原为 `Recipe`），实现仍是 `JSON.parse(...) as Recipe | RecipeV2`，不新增 `as Recipe`。
- `apps/crawler/src/db/sources.ts:43`：新增 `engineNameOf(recipe)` → `typeof recipe.engine === 'string' ? recipe.engine : recipe.engine.type`。
- `apps/crawler/src/db/sources.ts:52`：`toSourceVM` 的 `engine` 改用 `engineNameOf`（`GET /sources` 的清单来源）。
- `apps/crawler/src/http/routes/sources.ts:75`：`GET /sources/:id` 的 `engine` 改为 `engineNameOf(recipe)`（第 3 行补 import）。
- `apps/crawler/src/http/routes/jobs.ts:15`：`recipeSnapshots` 类型改为 `Map<string, Recipe | RecipeV2>`（类型错误暴露点，原先按 `Recipe` 存 v2 快照）。
- `apps/crawler/src/http/routes/validate.ts:127-133`：删掉 `const dryRunRecipe = recipe as Recipe`，改成类型守卫收窄（v1 分支前用 `isRecipeV2` 判定），`dryRun` 只吃 v1 形态。

RED（先改类型、测试后置，故 RED 由新增用例给出）：
```
cd apps\crawler; node --test test/validate-browser.test.ts
✖ P5.1 TC-B2-02 source engine is browser string for v2 recipe (127.8457ms)
  AssertionError [ERR_ASSERTION]: GET /sources: source engine is browser string
```

GREEN：
```
cd apps\crawler; npx tsc --noEmit; $LASTEXITCODE
0
cd apps\crawler; node --test
ℹ tests 116 / ℹ pass 116 / ℹ fail 0
```

---

## B. 成功路径缺取消守卫

### 改了什么
- `apps/crawler/src/job/scheduler.ts:138-140`：在成功面的 `insertResult` 之前加与失败面同构的状态守卫 —— `currentState(db, jobId) !== 'running'` 直接返回，不写结果、不改 `done_items`、不跑 `matchPending`。

RED：
```
cd apps\crawler; node --test test/job-detail.test.ts
✖ P5.1 TC-B1-05 canceled job keeps no result on success (203.384ms)
  AssertionError [ERR_ASSERTION]: 成功面被守卫挡下时不补结果行
    actual: 1
    expected: 0
```

GREEN：
```
cd apps\crawler; node --test test/job-detail.test.ts
ℹ pass 12 / ℹ fail 0
```

---

## C. 渲染调用两侧都没有实际耗时上限

### 改了什么（两处，复用既有 `withTimeout`，未新增第三份超时语义）
- `apps/pc/src/main/crawler/render-bridge.ts:38`：新增常量 `DEADLINE_MARGIN_MS = 1000`。
- `apps/pc/src/main/crawler/render-bridge.ts:235`：`hardDeadlineMs = pageTimeoutMs + DEADLINE_MARGIN_MS`。
- `apps/pc/src/main/crawler/render-bridge.ts:236-287`：把 load + eval 收进 `renderOnce()`，整条分支用既有 `withTimeout` 罩硬 deadline；到点回 `200 + { ok:false, code:'E_RENDER_TIMEOUT', message, finalUrl:'', title:'', queuedMs }`（键集与既有失败体一致）；`dispose` 仍在外层 `finally` 执行一次。为避开控制流分析（赋值在闭包里会被收成 `null`），page 用 `landed` holder 记录。
- `apps/crawler/src/http/server.ts:96,98,113,123`：新增 `RENDER_FETCH_MARGIN_MS = 5000`、`DEFAULT_RENDER_FETCH_TIMEOUT_MS = 25000`、`createRenderFetchJson(marginMs = RENDER_FETCH_MARGIN_MS)`（从请求体的 `wait.timeoutMs` 取预算，取不到用默认上限），`defaultFetchJson` 改为 `createRenderFetchJson()`；fetch 带 `signal: AbortSignal.timeout(...)`。
- `apps/crawler/src/engine/browser.ts:67-70,84-87`：新增 `abortNameOf`，`AbortError` / `TimeoutError` 一律归 `E_RENDER_TIMEOUT`（不归 `E_RENDER_FAILED`）。

RED（桥侧：用例直接挂死；当时 `node --test` 无默认超时，命令被移到后台后停止）：
```
cd apps\pc; node --test test/render-bridge.test.ts
# 改动前：✖ 用例桥里 eval 永不 settle，连响应也不回 —— 命令一直不返回（timed_out_moved_to_background，随后 StopCommand 终止）
```
RED（sidecar 侧：`createRenderFetchJson` 尚不存在 + 裸 fetch 无上限）：
```
cd apps\crawler; node --test test/validate-browser.test.ts
SyntaxError: The requested module '../src/http/server.ts' does not provide an export named 'createRenderFetchJson'

cd apps\crawler; node -e "<mute server + bare fetch>"
bare fetch -> still-pending 1023ms        # 裸 fetch 1s 后仍未 settle
```

GREEN：
```
cd apps\pc; node --test test/render-bridge.test.ts
✔ P5.1 TC-B1-03 hung eval still times out (1119.0596ms)
ℹ pass 24 / ℹ fail 0
cd apps\crawler; node --test test/validate-browser.test.ts
ℹ pass 25 / ℹ fail 0      # 含 TC-B2-03 runBrowser times out on a mute bridge
```

---

## D. 两条口径守卫

### 改了什么
- `apps/crawler/src/http/routes/jobs.ts:90-97`（`POST /jobs` 入口）：先判 `isRecipeV2 && !isRecipeV2Enabled()` → `422 { error:'v2_disabled', message:'v2 配方已按开关关闭（KEEPER_RECIPE_V2=0）' }`；再判 `isRecipeV2 && recipe.engine.type !== 'browser'` → `422 { error:'v2_engine_unsupported', message:'v2 配方暂只支持 browser 引擎' }`（均走既有 `errorReply` 风格，位于 draft 校验与建任务之前）。
- `apps/crawler/src/http/routes/validate.ts:58-64`（`POST /sources/validate` 入口）：同样两条守卫；随即将渲染分支条件简化为 `if (isRecipeV2(recipe))`（此时 v2 只剩 browser），删除 A 里临时的 v2 415 收窄分支。
- 未改 `recipe/schema.ts` 的引擎白名单。

RED：
```
cd apps\crawler; node --test test/validate-browser.test.ts
✖ P5.1 TC-B2-02 v2 disabled by flag returns 422 — actual: 200, expected: 422
✖ P5.1 TC-B2-02 v2 http engine rejected — actual: 415, expected: 422
```

GREEN：
```
cd apps\crawler; node --test test/validate-browser.test.ts
ℹ pass 27 / ℹ fail 0
cd apps\crawler; node --test
ℹ tests 120 / ℹ pass 120 / ℹ fail 0
```

---

## E. 桥 ↔ sidecar 接口约定零端到端覆盖

### 改了什么
- 新增 `apps/crawler/test/bridge-seam.test.ts`（仅新增测试，未改实现）：真 `createRenderBridge`（fake `Renderer`）+ 真 `createRender`/`runBrowser` + 真 http（`createRenderFetchJson()`）。
  五个子用例：`bridge seam success`（raw / finalUrl / durationMs / queuedMs）、`bridge seam 401`、`bridge seam 400`、`bridge seam timeout`（hung load）、`bridge seam timeout ... (C 回归网)`（hung eval）。

### 实际分类（按要求写清实际值）
- 401（错 token，桥回 `{ error:'E_RENDER_UNAUTHORIZED' }`）→ `runBrowser` 的 `code === 'E_RENDER_UNAUTHORIZED'`（不是 `E_RENDER_FAILED`）。
- 400（`wait.selector` 为空，桥回 `{ ok:false, code:'E_RENDER_BAD_REQUEST' }`）→ `code === 'E_RENDER_BAD_REQUEST'`（body.code 原样透出）。
- 超时（hung load / hung eval）→ `code === 'E_RENDER_TIMEOUT'`。

RED 证据（本条的形态是「补覆盖」，实现未改；故用变异检验证明它真能抓住约定漂移）：
```
# 变异：把桥成功体的 result 键改成 data（模拟「改键名两边仍全绿」）
✖ bridge seam success: v2 recipe renders through the real bridge
  AssertionError [ERR_ASSERTION]: raw 有值
ℹ pass 4 / ℹ fail 2
# 还原后：
cd apps\crawler; node --test test/bridge-seam.test.ts
ℹ pass 6 / ℹ fail 0
```

GREEN：
```
cd apps\crawler; node --test
ℹ tests 126 / ℹ pass 126 / ℹ fail 0
```

---

## 全量验证（最后一次提交之后，逐条串行执行）

1. `cd apps\crawler; node --test; $LASTEXITCODE`
   末行：`LASTEXITCODE=0`，`ℹ tests 126 / ℹ pass 126 / ℹ fail 0`（基线 115 → 126）
2. `cd apps\pc; node --test; $LASTEXITCODE`
   末行：`LASTEXITCODE=0`，`ℹ tests 220 / ℹ pass 220 / ℹ fail 0`（基线 219 → 220）
3. `cd apps\crawler; npx tsc --noEmit` → `crawler tsc=0`；`cd apps\pc; npx tsc --noEmit` → `pc tsc=0`（两包各 exit 0）
4. `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE`
   末行：`check 全部通过`，`LASTEXITCODE=0`；全量日志：`.session\sdd\p5-1-crawler-render\final-fix-check.log`（733 行 `apps/crawler test: ℹ tests 126`、690 行 `apps/pc test: ℹ tests 220`、742 行 `check 全部通过`）

## 五笔提交

| 条 | short SHA | 提交信息 |
| --- | --- | --- |
| A | `31c694a` | fix(p5.1): v2 配方的 engine 列归一化为字符串 |
| B | `a211d5f` | fix(p5.1): 成功路径补状态守卫，已取消任务不再补结果 |
| C | `23eebe5` | fix(p5.1): 渲染调用两侧补实际耗时上限 |
| D | `00d4dd8` | fix(p5.1): v2 入口补回滚开关与 http 引擎两条守卫 |
| E | `92ee5a9` | fix(p5.1): 补桥与 sidecar 的接缝端到端用例 |

## `git status --short` 复查（提交后）

```
 M apps/pc/src/main/db/migrate.ts
 M apps/pc/test/crawler-pages.test.ts
 M apps/pc/test/db-repair.test.ts
?? .session/reviews/2026-12-24-panel-p5-1-prd/
?? .session/sdd/
?? apps/pc/test/crawler-supervisor.test.ts
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-job-created.png
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-new-job.png
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-verified.png
?? docs/prds/20261224123941-p5-1-crawler-render/demo-code.md
?? docs/prds/20261224123941-p5-1-crawler-render/index.md
```
均为任务开始前就存在的未提交项，本批未暂存、未改动（`.session/sdd/` 下只有本报告与 `final-fix-check.log`）。`docs/prds/20261224123941-p5-1-crawler-render/{index.md,demo-code.md}` 未改。

## 残余风险与顾虑

1. **并发重载下的偶发失败**：第一次把两包测试同时全量跑时，出现过两处失败 —— `apps/crawler` 的 `bridge seam timeout: hung load ...`（3.9ms 内失败）与 `apps/pc` 的 `TC-B2-12 越界 Range 回 416`。串行各跑一次、以及最终 `pnpm check`（内部 `pnpm -r test`）均全绿。判断为机器负载导致的抖动，未改断言去掩盖。
2. **`pnpm check` 首跑失败过一次**：失败点是 `apps/pc/test/crawler-supervisor.test.ts`（预置、未跟踪、本轮禁止改动的文件）报 `ERR_SQLITE_ERROR: disk I/O error`；重跑即通过。该文件不在本轮范围，未修。
3. **桥侧硬 deadline 的代价**：`pageTimeoutMs + 1000` 的余量对「load 已吃掉 wait.timeoutMs 又落在边界上」的场景，eval 可能只剩不足 1s。按任务要求取 1000ms 常量（`DEADLINE_MARGIN_MS`），若后续需要更宽的 eval 预算需另议。
4. **被超时放弃的 eval 不会被真正中断**：超时后桥照常回包并 `dispose`，但底层 `executeJavaScript` 仍在渲染进程里跑；只解决「队列/任务不被永久堵住」，不解决「渲染进程空转」。属于既有架构限制。
5. **v2 http 的 schema 白名单未动**：`recipe/schema.ts:139` 仍接受 `{ type: 'http' }`（避免牵动 spec），因此「写得进库、但建任务/干跑会 422」。若产品希望入库即拒，需要改 spec 与校验。
6. **D 的守卫只覆盖两个入口**：`runJob`/`scheduler` 层没有二次校验，若将来出现别的建任务入口（例如内部 API 或 CLI），需要同样加守卫。
