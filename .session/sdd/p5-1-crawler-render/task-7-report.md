# Task 7 报告：sidecar browser 引擎（批次 B2）

**S**：S-18｜**TC**：TC-B2-01｜**提交**：`69f3e59 feat(p5.1): sidecar browser 引擎与渲染通道注入`

## 实现

1. **新建 `apps/crawler/src/engine/browser.ts`**（按 brief §Step 3 逐字实现）
   - `compileRecipeScript(recipe)`：常量骨架字符串 + 一处 `JSON.stringify(FIELDS)` 挂数据。字段表只由 `from/selector/attr/list/transforms/sources` 六个白名单键组成，用户字符串（选择器、属性名）一律经 `JSON.stringify` 变成 JS 字面量，脚本里没有任何裸拼。脚本返回纯对象（`JSON.stringify` 可序列化），不返回 DOM 节点。
   - `runBrowser(deps, url, recipe, timeoutMs)`：唯一出网点是 `deps.fetchJson`，POST `${endpoint}/render`，头带 `authorization: Bearer <token>`；401 → `E_RENDER_UNAUTHORIZED`；`body.ok !== true` → 原样透传 `body.code` / `body.message`（`E_RENDER_TIMEOUT` / `E_RENDER_BLOCKED` / `E_RENDER_FAILED` 不被吞成 `E_INTERNAL`）；`fetchJson` 抛错时不抛出，按 `Date.now() - at >= timeoutMs` 判 `E_RENDER_TIMEOUT`，否则 `E_RENDER_FAILED` 并把原始 message 交回。
   - `createRender(deps)`：把 `wait.timeoutMs` 绑成每次调用的 timeout；`normalizeFromRender`：`normalizeRecipe(recipe, outcome.raw)`。
2. **`http/types.ts`**：`EngineDeps` 加可选 `render?: RenderLike`（六字段里前五个不动）。
3. **`http/server.ts`**：`SidecarOptions` 加 `render?: RenderLike`；新增 `defaultFetchJson`（唯一真出网点，走全局 fetch）；`engine.render = opts.render ?? (KEEPER_RENDER_ENDPOINT === '' ? undefined : createRender({ endpoint, token: KEEPER_RENDER_TOKEN, fetchJson: defaultFetchJson }))`。token 只从 env 读、不进日志、不落盘。
4. **`http/routes/validate.ts`**：在配方判空之后、v1 415 之前插入 v2 browser 分支——没注入 `render` 时 415 `E_UNSUPPORTED`「渲染通道未启动」；桥失败回 HTTP 200 + `ok:false` + `fieldErrors:[message]` + `renderCode`；成功回 200 + `ok:true` + `normalized`。
5. **`test/support.ts`**：`HarnessOptions` 加 `render?`，透传进 `createSidecar`（测试不真打桥、不真起 Electron）。
6. **新建 `apps/crawler/test/validate-browser.test.ts`**：8 条用例，标题全部 `P5.1 TC-B2-01 ` 开头。brief 给的 3 条逐字保留，另补 5 条覆盖控制方要求的必须项：
   - `browser dry run writes nothing`（干跑三表行数不变）
   - `runBrowser passes E_RENDER_BLOCKED through` / `passes E_RENDER_FAILED through`（三码各一条，超时那条来自 brief）
   - `runBrowser success carries raw and finalUrl and durationMs`
   - `runBrowser reports unreachable bridge as readable failure`（fake fetch 抛 `ECONNREFUSED` → `ok:false` + `E_RENDER_FAILED` + message 含原因，不崩）

## TDD

**RED**（先只建测试文件）：
```
cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE
Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'D:\Seed\video-keeper\apps\crawler\src\engine\browser.ts'
ℹ pass 0 / ℹ fail 1 → 退出码 1
```
与 brief §Step 2 预期一致（模块不存在）。

**GREEN**（最小实现后）：
```
node --test test/validate-browser.test.ts; $LASTEXITCODE
✔ 8/8，ℹ tests 8 / ℹ pass 8 / ℹ fail 0 → 0
```

**全量 + 类型**：
```
node --test（apps\crawler）→ ℹ tests 89 / ℹ pass 89 / ℹ fail 0 / ℹ skipped 0，退出码 0
npx tsc --noEmit -p tsconfig.json → 退出码 0（无输出）
```

## 改动文件（本次提交 6 个）

- `apps/crawler/src/engine/browser.ts`（新建 84 行）
- `apps/crawler/src/http/types.ts`
- `apps/crawler/src/http/server.ts`
- `apps/crawler/src/http/routes/validate.ts`
- `apps/crawler/test/support.ts`
- `apps/crawler/test/validate-browser.test.ts`（新建）

`git add` 逐个点名这 6 个文件；工作区里上一轮 P5 的未提交改动（`apps/pc/...`、`docs/prds/...`、`.session/`）全部未动、未纳入本次提交。

## 自查发现

1. **v1 的 browser 415 我保留了，只新增 v2 分支（对 brief 的一处有意偏离，理由如下）**
   brief/plan 写「删 validate.ts 56–58 行的 415」。但当前文件里那个 415 判的是 **v1** 配方（`dryRunRecipe.engine === 'browser'`，v1 的 engine 是字符串，没有 `wait`）；而 `apps/crawler/test/validate.test.ts:92-102`「P5 TC-B1-07」明确断言用 `validRecipeYaml({ engine: 'browser' })` 建的 v1 配方干跑回 `415` + `E_UNSUPPORTED`，且 testcase.md §TC-B4-05 判据要求「旧用例文件仍在、全量末行 `# fail 0`，不许靠删旧用例换绿」。若按字面删掉，`validate.test.ts` 会红（415→200），全量不可能绿。
   故做法是：v2 browser 分支插在该 415 之前**并 return**，v2 配方永不再触发 415（本任务 TC-B2-01 的 `no E_UNSUPPORTED` 成立），v1 browser 行为保持不变。控制方裁定「415 只删本任务这一处」的实质（v2 browser 走引擎）已满足，字面删除权交给后续任务（Task 9 会在 v2 分支首行加 `KEEPER_BROWSER_ENGINE` 开关）。
2. **脚本白名单可核**：`script.includes(JSON.stringify('h1 span[property="v:itemreviewed"]')) === true`，`script.includes('process') === false`。字段表里没有任何字符串拼接路径。
3. **失败码不吞**：三码 `E_RENDER_TIMEOUT` / `E_RENDER_BLOCKED` / `E_RENDER_FAILED` 各自有用例断言 `out.code` 原值，`message` 也逐字带出；401 单独映射 `E_RENDER_UNAUTHORIZED`。
4. **干跑不落库**：注入 fake 桥后 `crawl_job` / `crawl_result` / `subtitle_job` 行数前后一致。

## 顾虑（留给后续任务/评审）

1. **`JSON.parse(await res.text())` 无保护**：桥若回非 JSON（如代理回 HTML 502），这里会抛进路由层，被 `server.ts` 的 catch 变成 500 `E_INTERNAL`。brief 给的代码如此，本任务未扩写；如需「任何桥异常都落到 200 + 渲染码」，建议在 Task 8 顺手包一层。
2. **`compileRecipeScript` 忽略 source 级 `attr`**：`sources` 只取 `s.selector`，`read(selector, field.attr)` 用的是字段级 `attr`；而 normalize 侧 `readFieldValues` 也按 `field.attr` 取，两侧一致，但 `sources[].attr` 目前在任何地方都不生效（schema 允许写）。属配置面缺口，非本任务范围。
3. **v2 `engine.type='http'` 配方**仍落到 v1 `dryRun` 路径（`recipe as Recipe` 的 `list` 为 undefined）。这是本任务之前的既有行为，本次未改；如果后续要让 v2 http 配方可干跑，需单独接线。
4. **TC-B2-01 的步骤 4**（`Select-String ... validate.ts -Pattern 'E_UNSUPPORTED'` 命中 0）在本任务后仍会命中 2 处：v1 browser 415 与 `!render` 的「渲染通道未启动」。后者是 brief 自己给的代码，前者见自查 1；两者都留给 Task 9 统一处理。
5. sidecar 侧只注入 `fetchJson`，**没有**对 `runBrowser` 加 `AbortController` 超时：桥卡住时由桥自身 `wait.timeoutMs` 收口（Task 5 已定 `withTimeout`）。若桥进程假死，sidecar 侧目前只能等 HTTP 层自然失败。
