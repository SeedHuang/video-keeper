# Task 9 报告：去掉 v2 browser 的 415 并加回滚开关（B2 收口）

- 提交：`7bd53ae feat(p5.1): 两处 415 改为受 KEEPER_BROWSER_ENGINE 控制`（3 文件，+104/-3，仅本任务文件；未 push）
- TC：TC-B2-01、（本任务新增）TC-B2-02

## 实现

1. `apps/crawler/src/http/routes/validate.ts`
   - 顶部新增 `import { isBrowserEngineEnabled } from '../../flags.ts'`。
   - v2 browser 分支（原 `isRecipeV2(recipe) && recipe.engine.type === 'browser'`）首行加开关判定：`!isBrowserEngineEnabled()` → `415 + E_UNSUPPORTED`，message「browser 引擎已按开关关闭，请开 KEEPER_BROWSER_ENGINE」。该判定在「渲染通道未启动」之前，故开关关闭时错误原因明确指向开关。
   - v1 browser 的 415（现 120-123 行）原样保留（Ruling 19）。
2. `apps/crawler/src/http/routes/jobs.ts`
   - 顶部新增 `isBrowserEngineEnabled` 与 `isRecipeV2` 导入。
   - 建任务门禁拆成两条：`isRecipeV2(recipe) && recipe.engine.type === 'browser' && !isBrowserEngineEnabled()` → 415（开关关闭）；`!isRecipeV2(recipe) && recipe.engine === 'browser'` → 415（v1 照旧）。
   - 放行路径不改写配方、不落库（只是不再拦；建任务本身的 `crawl_job` 插入是原逻辑）。
3. `apps/crawler/test/validate-browser.test.ts`：新增 5 条用例（标题均 `P5.1 TC-B2-02 …`）：
   - `browser off returns 415`：开关 `0` 时 v2 browser 干跑 415 + `E_UNSUPPORTED` + message 含「开关」；同开关下 v1 http 干跑仍 200。
   - `browser on by default returns 200`：默认（未设）干跑 200、无 `error`。
   - `job creation for v2 browser passes by default`：默认建 v2 browser 源 → 干跑拿 draftId → `POST /jobs` 200、有 `id`、无 `error`。
   - `job creation returns 415 when browser off`：先在开关开时拿 draftId，再置 `KEEPER_BROWSER_ENGINE=0` → `POST /jobs` 415 + `E_UNSUPPORTED` + message 含「开关」。
   - `v1 browser stays 415 with switch on and off`：v1 browser 源在开关开/关两种状态下，干跑与建任务都 415。
   - 环境变量在每条用例的 `finally` 里 `delete` 还原。

## TDD

- RED（实现前）：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE`
  → `ℹ tests 23 / ℹ pass 21 / ℹ fail 2`，退出码 1。两条失败：
  - `P5.1 TC-B2-02 browser off returns 415` → `AssertionError: browser off returns 415 / 200 !== 415`
  - `P5.1 TC-B2-02 job creation returns 415 when browser off` → `AssertionError: browser off: 建任务 415 / 200 !== 415`
- GREEN（实现后）：
  - `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → `ℹ tests 23 / ℹ pass 23 / ℹ fail 0`，退出码 `0`。
  - 全量 `cd apps\crawler; node --test` → `ℹ tests 104 / ℹ pass 104 / ℹ fail 0 / cancelled 0 / skipped 0`，退出码 `0`。
  - `cd apps\crawler; npx tsc --noEmit -p tsconfig.json` → 退出码 `0`（首次跑出 4 条 TS2322：测试里的共用 `fakeRender` 推断出 `ok: boolean`；改成 `ok: true as const` 后清零）。

## 自查发现

1. **裁定里「jobs.ts:89 现在对任何 browser 都 415」对 v2 不成立**：原写法 `recipe.engine === 'browser'` 只匹配 v1 的字符串引擎，v2 是对象引擎 `{ type: 'browser' }`，比较恒 false。RED 阶段「开关关闭后建任务仍 200」正是这条实证——v2 browser 建任务本来就没被拦，只是拦不到。本任务按裁定 3 补齐了「v2 + 开关关闭 → 415」，并显式写成 `!isRecipeV2(recipe) && recipe.engine === 'browser'` 让 v1 那条语义清楚、类型也收窄。
2. 两处 415 的 message 都显式说「已按开关关闭」，能与「渲染通道未启动」区分。
3. 开关只影响 browser 引擎，不影响 `KEEPER_RECIPE_V2`；用例里同一开关下 v1 http 干跑仍 200，证明没有把 v2 开关与 browser 开关混用。
4. git 纪律：只 `git add` 了 3 个本任务文件，工作区其余 P5 改动（`apps/pc/...`、`apps/pc/test/crawler-supervisor.test.ts`、`docs/prds/.../artifacts/`）未进入本次提交（`git show --stat` 已核对）。中途一次提交信息手误写成「410 -> 415」，该提交尚未 push，已用 `--amend` 改回简报指定的信息，内容未变。

## 顾虑

1. **开关打开后 v2 browser 建任务「放行」但跑不起来**：`POST /jobs` 放行后走 `startJob → runJob`，而 `runJob` 的依赖类型是 v1 `Recipe`，第 59 行直接读 `deps.recipe.list.pagination`；v2 配方没有 `list`，会抛 TypeError，被 `startJob` 的 `.catch` 兜成「任务 failed」。用例只断言建任务 200，但真实使用中用户会看到任务立刻失败。执行侧（v2 browser 任务的真正运行）应在后续批次补；如需在 B2 收口前避免这种「建了就失败」，可考虑在建任务处对 v2 browser 走渲染通道或直接给可读错误。
2. **PC 端 415 文案未跟随**：`apps/pc/src/renderer/pages/crawler/crawler.js:262` 把 415 一律翻成「浏览器引擎尚未实装，换 http 配方」，开关关闭时会误导。该文件属其他批次的未提交改动，本任务未动，留给 PC 侧任务。
3. 用例通过直接改 `process.env` 控制开关，依赖「同文件内用例顺序执行」这一约定（当前 `node:test` 默认如此）；若将来给该文件加 `concurrency`，需要改成在 harness 层注入开关。
