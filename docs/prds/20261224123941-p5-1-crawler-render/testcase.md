# P5.1 配方 v2 与浏览器渲染抓取 — 测试用例（testcase）

> **设计档**：全量（PRD §5.1 的 8 个功能点 F-1..F-8 逐个展开，不做抽样、不留空档；每个功能点按「正例 / 负例（失败面）/ 边界」三向派生，F 级 3–8 条，逐条列在 §5.1 覆盖账）
> **N=3**：每个功能点至少 3 条；硬约束「负例 + 边界 ≥ 正例」逐 F 成立（最紧的三档是 F-2 与 F-8 的 2 正 = 1 负 + 1 边、F-5 的 3 正 = 1 负 + 2 边），全局 `14 + 13 = 27 ≥ 12`。
> **编写者**：senior-sdet
> **独立性声明**：本席未参与 P5.1 PRD 起草，也未参与 Q-1..Q-7 的七项裁定；本文件只依 `docs/prds/20261224123941-p5-1-crawler-render/index.md`（已定稿，唯一需求源）逐条折用例，只记录测试设计与判据，不改 PRD、不改 `demo-code.md`、不改 `apps/crawler`、`apps/pc` 任何代码与测试文件，不裁决 PRD 与 `demo-code.md` 之间的口径分歧（分歧一律进 §6 问题项）。
> **被测件**：仓库 `d:\Seed\video-keeper` 的 P5.1 交付面 —— `apps/crawler`（配方 v2 解析与校验、`normalize.target:auto`、`browser` 引擎、干跑 `fields`/`normalized`、详情任务、`/results` 字段）、`apps/pc/src/main/crawler/render-bridge.ts`（待建）、`apps/pc/src/main/crawler/supervisor.ts`（env 注入）、`apps/pc/src/main/library/merge.ts`（合并写回）、`apps/pc/src/renderer/pages/{crawler,recipes}` 两个页面；不含 Android 侧。
> **依据件**：`docs/prds/20261224123941-p5-1-crawler-render/index.md`（唯一需求源，已定稿）；字段形状只读参考同目录 `demo-code.md`（配方 v2 全文、干跑响应、渲染桥契约、期望 `normalized` 关键值）；上游已交付 P5 的 `docs/prds/20261224080625-p5-crawler-subtitle/index.md` 与 `testcase.md`（写法与表头沿用）；原始验证件 `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-run-movie.json`、`recipe-run-series.json`。
> **交付签名**：testcase｜senior-sdet｜正文基线 `72070a1`｜证据 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`（exit 0，交付门实跑回填）
> **执行环境**：Windows 10/11 + PowerShell 5 + Node 24 + pnpm；测试入口是各包 `scripts.test` 的 `node --test`（`apps/crawler/package.json:11`「"test": "node --test"」、`apps/pc/package.json:20`「"test": "node --test"」），Node 24 直跑 `.ts`（现成例：`apps/crawler/test/smoke.test.ts:1`「import test from 'node:test'」）；`apps/pc` 测试在 `node --test` 下**没有 Electron 运行时**（`apps/pc/package.json:20`），故一切渲染用例注入 fake `Renderer`。

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| PC 侧测试命令（三段式） | 每条自动化用例固定三条：① `cd d:\Seed\video-keeper\apps\crawler`（PC 侧用 `cd d:\Seed\video-keeper\apps\pc`）② `node --test test/<file>.test.ts; $LASTEXITCODE` ③ `Select-String -Path .\test\<file>.test.ts -Pattern '<TC ID>'`，期望末值 `0` 且命中 ≥ 1 | 三段分开跑，不拼 `&&`（PowerShell 5 不支持）；`$LASTEXITCODE` 必须在 `node` 之后立刻读 |
| 全量门 | 仓库根 `pnpm check`，末行必须是 `check 全部通过` | `tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」；check 依次跑 typecheck → gen-dirty → gen → gen-diff → test（`check.mjs:10-16`） |
| 测试名必须含 TC ID，且以 `P5.1 ` 开头 | 每个 `node --test` 用例标题（`test('…')` 第一参数）写成 `P5.1 TC-Bx-yy …`；跑完用 `Select-String` 命中 ≥ 1 | 否则退出码 0 只证明「没报错」，不证明「这条跑了」。P3/P4/P5 已占用同名 ID（`apps/crawler/test/smoke.test.ts:5`「test('TC-B0-03 crawler 包可被类型检查与测试加载'」、`apps/pc/test/crawler-pages.test.ts:20`「test('P5 TC-B4-01 four tabs…'」），故检索一律「文件名 + TC ID」双条件；本文件特有的 `P5.1 ` 前缀是第二重隔离（见 §6 第 7 条） |
| 断言关键字 | 每条 TC 的判据里点名测试文件与断言关键字（如 `v1 sample still parses`、`queue continues after timeout`）；关键字是给人复跑定位用的字符串，测试里用 `assert.match` / `assert.equal` 落地 | 与 PRD V-1..V-9 给的机判措辞对齐（PRD `index.md:184-197`） |
| 时间类一律注入时钟 / 注入延迟 | 干跑上限、桥单页超时、16s 慢样本、并发排队，全部用「可注入的超时 / 可注入的 sleep」在单测里直接改，不真等 16 秒、不真等 20 秒 | 现成注入点：`apps/crawler/test/support.ts:46`「dryRunTimeoutMs?: number」；`apps/crawler/src/http/types.ts:48`「export interface EngineDeps {」 |
| 渲染一律注入 fake `Renderer` | V-3a–V-3d 与 V-4 全部用 fake `Renderer` / fake 桥，**不真起 `BrowserWindow`、不真出网** | PRD §4 B1 出口「V-3a–V-3d 全部用 fake `Renderer`，不真起窗口」（`index.md:158`）；`apps/pc/package.json:20` 无 Electron 运行时 |
| SQLite 断言不依赖外部 CLI | 直接 `new DatabaseSync(path)`（`node:sqlite`）断言，不调 `sqlite3.exe`；现成范式 `apps/crawler/test/support.ts:60`「const db = new DatabaseSync(join(root, 'crawler.db'))」 | 避免「本机没装 sqlite3」导致用例不可复跑 |
| 命令书写（PowerShell 5） | 只用 `;` 分隔；不用 `&&`、`??`、三元；路径用 `.\` 相对当前目录；不用 bash 语法 | PowerShell 5 不解析 `&&`；`Test-Path` / `Get-Item` / `Select-String` 均为 5 自带 |
| 判据来源标注 | 每条标「直引」或「派生」：直引 = PRD 明文可机判（V 判据、F 描述原话、§3.1 做法、已裁的 Q-1..Q-7）；派生 = PRD 未写细节，由本席按 PRD 意图 + `demo-code.md` 契约补的可机判形态，需开发确认 | 同 P3/P4/P5 范式 |
| 人工项写法 | 每条人工判据写明「谁看、看什么、留什么证据（截图文件名）」并点名对照的 JSON 基线 | V-6 的 3 条（TC-B3-07..09）逐条给，且**不作 B3 出口** |
| 现状基线不得写成已存在 | 本文件**没有**把任何「待建」项写成「已存在」；§0 后「仓库现状基线」26 行逐条带锚，凡现状缺的一律在 TC 前置里写「待建」 | 见下表 |
| 不测项（PRD 非目标与已裁范围，出现即越界用例） | 不测 AI 生成配方；不测批量「列表→逐个详情」；不测演员「更多…」展开；不测海报下载；不测人物关系入库；不测登录/验证码处理；不测真实站点配方入仓；不测字幕链路；不测 Android；不测设置页 | 详见 §4 逐条清单 |
| 术语 | 见附录 A | 中文解释非空 |

仓库现状基线（逐条带锚，本席已读原文核实；**不得把下列任何一项写成「已存在」**）：

| # | 事实 | 锚 |
|---|---|---|
| 1 | `browser` 引擎在干跑时被硬拒 415 | `apps/crawler/src/http/routes/validate.ts:57`「return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装，请改用 http')」 |
| 2 | `browser` 引擎在建任务时被硬拒 415 | `apps/crawler/src/http/routes/jobs.ts:89`「if (recipe.engine === 'browser') return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装')」 |
| 3 | 配方只有「列表页」形态，`list` 为必填结构 | `apps/crawler/src/recipe/schema.ts:41`「  list: { url: string; item: string; pagination?: RecipePagination }」 |
| 4 | 引擎字段是字符串、没有 `wait` | `apps/crawler/src/recipe/schema.ts:6`「export const RECIPE_ENGINES = ['http', 'browser'] as const」 |
| 5 | 取数方式枚举只有四种，没有 `attr` / `label` | `apps/crawler/src/recipe/schema.ts:9`「export const FIELD_SOURCES = ['css', 'xpath', 'jsonld', 'api'] as const」 |
| 6 | 字段类型枚举里 `attr` 是 **`type` 的一个值**（v1 写法） | `apps/crawler/src/recipe/schema.ts:12`「export const FIELD_TYPES = ['text', 'number', 'attr', 'list', 'html'] as const」 |
| 7 | v1 的 `type:'attr'` 取值实现 | `apps/crawler/src/engine/runner.ts:146`「if (field.type === 'attr') return { value: attrValue(found[0].attrs, field.attr ?? 'href') }」 |
| 8 | 选择器只认 `tag` / `.class` / `tag.class` | `apps/crawler/src/engine/runner.ts:45`「function parseSelector(selector: string): { tag: string \| null; cls: string \| null } {」 |
| 9 | 干跑超时固定 15s（短于配方 `wait.timeoutMs=20000`） | `apps/crawler/src/engine/runner.ts:25`「export const DRY_RUN_TIMEOUT_MS = 15000」 |
| 10 | 干跑样本只有 `title` / `year` 两键 | `apps/crawler/src/engine/runner.ts:210`「if (samples.length < maxSamples) samples.push({ title: title.trim(), year })」 |
| 11 | 任务只按列表分页跑，无「详情入口」分支 | `apps/crawler/src/job/scheduler.ts:76`「const url = pageUrl(deps.entryUrl, deps.recipe.list.url, cp)」 |
| 12 | 结果 payload 只存 `title` / `year` | `apps/crawler/src/job/scheduler.ts:48`「.run(randomUUID(), jobId, url, JSON.stringify({ title, year }), now)」 |
| 13 | 待确认接口只回 `title` / `year` | `apps/crawler/src/http/routes/results.ts:37`「title: payload.title,」、`:38`「year: payload.year,」 |
| 14 | 合并只覆盖 `title` / `year` | `apps/crawler/src/http/routes/results.ts:20`「export const OVERWRITE_FIELDS = ['title', 'year'] as const」；`apps/pc/src/main/library/merge.ts:85`「const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')」 |
| 15 | 资源库分片只取四列 | `apps/pc/src/main/library/shards.ts:44`「const ipNode = db.prepare('SELECT id, kind, title, year FROM library_ip ORDER BY id').all()」 |
| 16 | 待确认页结果行只渲染标题 / 年份 / 置信度 | `apps/pc/src/renderer/pages/crawler/crawler.js:157`「`<tr data-result="${escapeHtml(row.id)}"><td>${escapeHtml(row.title ?? '—')}</td><td>${escapeHtml(row.year ?? '—')}</td>…」 |
| 17 | 配方库页只有「样本条数 / 试跑样本列表」，无字段面板容器 | `apps/pc/src/renderer/pages/recipes/recipes.js:116`「el('parse-samples').textContent = `样本 ${(body.samples ?? []).length} 条`」、`:143`「el('trial-samples').innerHTML = samples.map((s) => `<li>${s.title} ${s.year ?? ''}</li>`).join('')」 |
| 18 | `renderRecipeYaml` 只写 v1 键（无 `entry` / `transforms` / `sources` / `wait`） | `apps/crawler/src/recipe/validate.ts:34`「lines.push(`engine: ${recipe.engine}`)」、`:35`「lines.push('list:')」 |
| 19 | 渲染桥、`browser` 引擎、`recipe/normalize.ts` 三个落点**都不存在** | Glob `apps/pc/src/main/crawler/render-bridge.ts`、`apps/crawler/src/engine/browser.ts`、`apps/crawler/src/recipe/normalize.ts` 均 0 命中；`apps/crawler/src/recipe/` 现有 `schema.ts` / `validate.ts` / `parse.ts` / `templates.ts` / `errors.ts` 五个文件 |
| 20 | supervisor 已支持 `env` 透传，但**没有**注入 `KEEPER_RENDER_ENDPOINT` / `KEEPER_RENDER_TOKEN` | `apps/pc/src/main/crawler/supervisor.ts:116`「const env = {」、`:122`「return this.deps.spawn ? this.deps.spawn(cmd, args, env) : nodeSpawn(cmd, args, { env })」；全仓检索 `KEEPER_RENDER_` 仅命中 PRD 与本文件（`index.md:123`），代码 0 命中 |
| 21 | 主窗口已沙箱化，可作渲染桥隐藏窗口的同款安全项 | `apps/pc/src/main/window.ts:18`「      sandbox: true,」；`:17`「      nodeIntegration: false,」；`:12`「    show: false,」 |
| 22 | sidecar 只绑回环 + 逐请求校验 token（渲染桥照抄这套） | `apps/crawler/src/http/server.ts:19`「export const SIDECAR_HOST = '127.0.0.1'」、`:172`「if (route.auth !== false && !isAuthorized(req.headers.authorization, token)) {」 |
| 23 | 连续失败阈值是导出常量，用例可直接引用 | `apps/crawler/src/job/scheduler.ts:10`「export const CONSECUTIVE_FAILURE_LIMIT = 5」 |
| 24 | 测试 harness 已可注入 `fetch` / `sleep` / `now` / `dryRunTimeoutMs`，但**没有**渲染注入点 | `apps/crawler/test/support.ts:42-47`「export interface HarnessOptions {」…「dryRunTimeoutMs?: number」；`apps/crawler/src/http/types.ts:48`「export interface EngineDeps {」只有 `fetch` / `sleep` / `drafts` / `dryRunTimeoutMs` / `candidates` |
| 25 | 现有用例落点：`apps/crawler/test` 17 个 `.test.ts`（PRD `index.md:34` 记 `crawler_test_files=17`，取数命令 `$t = (Get-ChildItem apps\crawler\test -Recurse -File -Filter *.test.ts \| Measure-Object).Count`）；`apps/pc/test` 已存在 `crawler-pages.test.ts` / `recipes-page.test.ts` / `crawler-merge.test.ts` / `crawler-supervisor.test.ts` | `apps/crawler/test/support.ts:1`「import { mkdtempSync } from 'node:fs'」；`apps/pc/test/recipes-page.test.ts:17`「const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')」 |
| 26 | V-6 的剧集对照基线 `recipe-run-series.expect.json` **尚不存在**（PRD §7 遗留 3 要求 B0 另存） | Glob `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/*` 命中 9 个文件，无 `.expect.json`；`index.md:232`「该文件当前尚不存在，B0 建」 |

---

## 1 R 表（需求点 → PRD 依据锚）

> 每条 R 给锚：**F 编号 + V 编号 + PRD 小节**，再补参考件 / 代码 `path:line`（附该行原文子串）。依据锚 ≥ 2 项且来自 ≥ 2 个不同文件。
> 路径约定：`index.md` = 本目录 PRD（唯一需求源）；`demo-code.md` = 同目录参考件；代码锚写仓库相对路径。

| R 编号 | 需求点 | PRD 依据锚（F + V + 小节 + 参考件/代码） |
|---|---|---|
| R-01 | v1 / v2 双形态解析：`engine` 同时收字符串（v1）与 `{type,wait}`（v2）；`list`（v1 列表）与 `entry.detail`（v2 详情）互斥，**二者都写**报 `keyPath: 'entry'`，**v2 缺 `entry`** 也报 `keyPath: 'entry'` | F-1；V-1；§2 目标 1；`index.md:184`「`checkRecipeObject(v2NoEntry).errors[0].keyPath === 'entry'`」；`index.md:95`「配方 v2 语言落进 schema 与校验」；`demo-code.md:81`「两种形态都收；同一配方写两种即报 `keyPath: 'engine'`」；`demo-code.md:82`「与 v1 的 `list` 互斥：二者都写报 `keyPath: 'entry'`」；`apps/crawler/src/recipe/schema.ts:41`「  list: { url: string; item: string; pagination?: RecipePagination }」 |
| R-02 | 字段级 v2 语法：`from ∈ css/attr/label`、`transforms` 只收 4 种、`pattern`、`split`、`list`、`type ∈ text/number/minutes`；错误逐项给 `keyPath`（`fields.<名>.from` / `fields.<名>.transforms[i]` / `fields.<名>.pattern` / `fields.<名>.type`） | F-1；V-1；§2 目标 1；`demo-code.md:83`「未知取数方式报 `keyPath: 'fields.<名>.from'`」；`demo-code.md:84`「只支持清单内 4 种」；`demo-code.md:88`「未知类型报 `keyPath: 'fields.<名>.type'`」；`apps/crawler/src/recipe/schema.ts:9`「export const FIELD_SOURCES = ['css', 'xpath', 'jsonld', 'api'] as const」；`apps/crawler/src/recipe/schema.ts:12`「export const FIELD_TYPES = ['text', 'number', 'attr', 'list', 'html'] as const」 |
| R-03 | `sources` + `unique` + `drop`：多来源按顺序合并（前者优先）、合并后去重保持首次出现顺序、`drop` 剔除「更多」这类噪声项 | F-1；V-1；§1.4 根因一；`index.md:76`「`transforms`、`sources`、`scopeList+where` 这些把「导演/主演/角色」从 `.celebrities` 区拆出来的手段全部缺失」；`demo-code.md:89`「与顶层 `from` 同用报错」；`demo-code.md:90`「合并后去重（保持首次出现顺序）」；`demo-code.md:91`「合并后剔除等于该值的项（用于「更多」）」 |
| R-04 | `scopeList` + `where` + `key`/`value`：按列表块逐项取，`where` 支持 `contains` / `notContains` / `startsWith`，`value` 可为 `{field, transforms}`；缺 `selector` 报 `fields.<名>.selector`、未知操作符报 `fields.<名>.where.<字段>`、缺 `key` 报 `fields.<名>.key` | F-1；V-1；§1.4 根因一；`demo-code.md:92`「缺 `selector` 报 `keyPath: 'fields.<名>.selector'`」；`demo-code.md:93`「未知操作符报 `keyPath: 'fields.<名>.where.<字段>'`」；`demo-code.md:94`「缺 `key` 报 `keyPath: 'fields.<名>.key'`」；`demo-code.md:65-71`（`characters` 字段全文） |
| R-05 | `normalize.target: auto` 判定：`episodes > 0` → `TVSeries`，否则 `Movie`；配方显式写 `target` 时显式优先、不被覆盖 | F-2；V-2；§0 Q-7；`index.md:23`「A：有 `episodes > 0` 判 `TVSeries`，否则判 `Movie`；配方显式写了 target 则显式优先」；`index.md:185`「`targetOf(movieRaw) === 'Movie'`、`targetOf(seriesRaw) === 'TVSeries'`、`targetOf(seriesRaw, 'Movie') === 'Movie'`」；`docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-run-series.json:3`「  "target": "episode",」（spike 判错的现状）；`recipe-run-series.json:49`「    "episodes": 30,」 |
| R-06 | `targetOf(raw, explicit?)` 落在新建 `apps/crawler/src/recipe/normalize.ts`；未知目标报 `keyPath: 'normalize.target'`；normalize 主流程与 http 引擎共用 | F-2；V-2；§0 Q-7；`index.md:185`「`targetOf(raw, explicit?)` 为 B0 在 `apps/crawler/src/recipe/normalize.ts` 新增的导出」；`demo-code.md:202`「`apps/crawler/src/recipe/normalize.ts`（新建）｜新增 `targetOf(raw, explicit?)` 与 normalize 主流程」；`demo-code.md:95`「未知目标报 `keyPath: 'normalize.target'」；`apps/crawler/src/recipe/schema.ts:168`「`normalize.target` 只能是 ${RECIPE_TARGETS.join(' / ')} |
| R-07 | `renderRecipeYaml` 补 v2 回显：v2 配方「解析 → 回显 YAML → 再解析」等价，`entry` / `transforms` / `sources` / `wait` 一个不丢 | F-1；V-1；§6 风险「v2 配方经「编辑 → 回显 → 保存」丢字段」；`index.md:184`「`checkRecipeText(renderRecipeYaml(checkRecipeObject(v2Sample).recipe)).ok === true`」；`index.md:209`「B0 给 `renderRecipeYaml` 加 v2 分支；V-1 用「解析 → 回显 → 再解析」等价断言锁死」；`apps/crawler/src/recipe/validate.ts:34`「lines.push(`engine: ${recipe.engine}`)」（现状只写 v1 键）；`demo-code.md:201`「`renderRecipeYaml` 补 v2 回显（现状只写 v1 键，见 `:34`）」 |
| R-08 | v1 零改动兼容 + 回滚开关：默认 v2 分支开启，`KEEPER_RECIPE_V2=0` 时 v2 分支关闭、回 v1 行为；四个内置模板与 v1 示例不受影响 | F-1；V-1；§0 Q-3；§4 B0 回滚；`index.md:19`「A：v2 是 v1 的超集，v1 配方零改动照跑（选定）」；`index.md:157`「环境变量 `KEEPER_RECIPE_V2=0` 时 v2 分支关闭，回 v1 行为」；`apps/crawler/src/recipe/templates.ts:2`「export const RECIPE_TEMPLATES: Record<string, string> = {」 |
| R-09 | 渲染桥服务形态：`node:http` 绑 `127.0.0.1:0`，只暴露 `POST /render`，body 为 `{url, wait:{selector,timeoutMs}, script}`；endpoint 与 token 只经环境变量交给 sidecar，不落盘、不进日志、不下发渲染层 | F-3；V-3a；§3.1 做法；§2 目标 2；`index.md:119`「新增 `apps/pc/src/main/crawler/render-bridge.ts`：`node:http` 服务绑 `127.0.0.1:0`，启动时生成一次性 token」；`index.md:96`「主进程渲染桥可用：只绑 `127.0.0.1`、一次性 token、隐藏窗口、并发 1、单页超时上限、渲染层完全不可见」；`demo-code.md:143-152`（`POST /render` 请求全文）；`apps/crawler/src/http/server.ts:19`「export const SIDECAR_HOST = '127.0.0.1'」 |
| R-10 | 桥鉴权：启动生成一次性 token；`Authorization` 缺失或不符一律 HTTP 401 + body `E_RENDER_UNAUTHORIZED`，且不调用 renderer | F-3；V-3a；§3.1 做法；`index.md:186`「断言 `res.status === 401`、body 含 `E_RENDER_UNAUTHORIZED`」；`demo-code.md:165`「只有鉴权失败是 HTTP 401」；`demo-code.md:173`「`E_RENDER_UNAUTHORIZED`｜token 缺失/不符（HTTP 401）」；`apps/crawler/src/http/server.ts:172`「if (route.auth !== false && !isAuthorized(req.headers.authorization, token)) {」 |
| R-11 | 桥超时：`wait.selector` 在 `timeoutMs` 内未出现 → HTTP 200 + `{ok:false, code:'E_RENDER_TIMEOUT'}`，附 `finalUrl`、`title` 与 `queuedMs`；`finally` 里 `renderer.dispose()` 销毁本次窗口，队列不卡死 | F-3；V-3b；§6 风险「隐藏窗口泄漏或堆积」；`index.md:187`「断言第一次调用 code 为 `E_RENDER_TIMEOUT`，紧接着第二次调用正常返回（证明队列未被卡死）」；`index.md:205`「单例窗口 + 每次超时 `webContents.stop()` + 队列长度 1」；`demo-code.md:168`「{ "ok": false, "code": "E_RENDER_TIMEOUT", "message": "等待 #info 超时（20000ms）"」；`demo-code.md:174`「`E_RENDER_TIMEOUT`｜`wait.selector` 在 `timeoutMs` 内未出现」；`spec.md:103`「附 `finalUrl`/`title`/`queuedMs`，`finally` 里 `renderer.dispose()` 销毁本次窗口」 |
| R-12 | 桥挑战页：`finalUrl` 落在已知挑战域（`sec.` 前缀）→ `E_RENDER_BLOCKED`；sidecar 停该任务并提示「站点要求人工验证」，不重试 | F-3；V-3c；§6 风险「站点挑战页导致「看似成功、实际空值」」；`index.md:188`「注入 fake `Renderer` 返回 `finalUrl: 'https://sec.douban.com/c?...'`，断言 code 为 `E_RENDER_BLOCKED`」；`index.md:203`「sidecar 命中 `sec.` 域名或 `wait` 超时即回 `E_RENDER_BLOCKED` 并停止该任务，不重试」；`demo-code.md:175`「`E_RENDER_BLOCKED`｜`finalUrl` 落在已知挑战域（如 `sec.`）或页面无正文」 |
| R-13 | 桥并发 1：队列长度 1，同时 2 个请求时第二个在第一个结束后才开始 | F-3；V-3d；§3.1 做法；`index.md:189`「fake `Renderer` 记录 `startedAt`/`endedAt`，断言 `第二.startedAt >= 第一.endedAt`」；`index.md:121`「并发队列长度 1，单页上限 20s」；`index.md:205`「队列长度 1」；`demo-code.md:178`「桥内队列长度 1；单页上限 20s；`script` 上限 64 KB」 |
| R-14 | `Renderer` 可注入：`createRenderBridge({ renderer })`，`renderer` 只需 `load(url, wait)` / `eval(script)` / `dispose()`；每个 `/render` 新建一个隐藏窗口并在 `finally` 销毁（`show:false`、`sandbox:true`、`nodeIntegration:false`、无 preload、禁 `window.open` / 下载 / 权限） | F-3；V-3d；§3.1 做法；`index.md:120`「渲染器做成可注入接口：`createRenderBridge({ renderer })`」；`index.md:121`「一个隐藏 `BrowserWindow`（`show:false`、`sandbox:true`、`nodeIntegration:false`、无 preload，与主窗口同款安全项，见 `apps/pc/src/main/window.ts:18`）」；`apps/pc/src/main/window.ts:18`「      sandbox: true,」；`apps/pc/package.json:20`「"test": "node --test"」（无 Electron 运行时的依据）；`spec.md:107`「每个 `/render` 新建一个隐藏窗口并在 `finally` 销毁」；`spec.md:137`「dispose(): Promise<void>          // 销毁本次请求的窗口（每次 /render 新建）」 |
| R-15 | 连续失败计数：`E_RENDER_TIMEOUT` 与 `E_RENDER_FAILED` 共用 `CONSECUTIVE_FAILURE_LIMIT = 5`，达 5 次转 `paused`；`E_RENDER_BLOCKED` 立即停任务且**不进**计数 | F-3；V-3b；§3.1 做法；`demo-code.md:176`「`E_RENDER_FAILED`｜导航失败、`script` 抛错、窗口崩溃｜计入连续失败计数，达 5 次转 `paused`（沿用 `apps/crawler/src/job/scheduler.ts:10`）」；`apps/crawler/src/job/scheduler.ts:10`「export const CONSECUTIVE_FAILURE_LIMIT = 5」；`spec.md:108`「`E_RENDER_TIMEOUT` 与 `E_RENDER_FAILED` 进同一个连续失败计数（`CONSECUTIVE_FAILURE_LIMIT = 5`）…`E_RENDER_BLOCKED` 立刻停任务、不进计数」 |
| R-16 | 干跑上限 = `wait.timeoutMs + queuedMs + 5000`（`queuedMs` 取桥响应，未拿到按 0）：16s 慢样本与排队样本都不被判超时；桥自身仍按 `wait.timeoutMs` 判渲染超时（现状固定 15s，比配方 20s 还短） | F-4；V-4；§3.1 做法；§6 风险「干跑上限短于渲染等待」；`index.md:122`「干跑超时不再用固定 15s：取 `max(渲染桥单页上限, 配方 wait.timeoutMs) + 5s` 余量」；`index.md:190`「另注入 fake 桥延迟 16s 的样本，断言 `res.body.ok === true`」；`index.md:210`「干跑上限改为 `max(桥单页上限, wait.timeoutMs) + 5s`，并在 V-4 断言慢样本不被误判超时」；`apps/crawler/src/engine/runner.ts:25`「export const DRY_RUN_TIMEOUT_MS = 15000」；`spec.md:109`「干跑上限 = `wait.timeoutMs + queuedMs + 5000`（`queuedMs` 取桥响应；未拿到时按 0）」 |
| R-17 | 去掉两处 415：`POST /sources/validate` 与 `POST /jobs` 对 `browser` 配方不再 415；`KEEPER_BROWSER_ENGINE=0` 时回 415 | F-4；V-4；§2 目标 3；§4 B2 回滚；`index.md:97`「sidecar 的 `browser` 引擎可用：`POST /sources/validate` 与 `POST /jobs` 对 `browser` 配方不再回 415」；`index.md:189`「断言 `res.status === 200`、`res.body.error === undefined`（不含 `E_UNSUPPORTED`）」；`index.md:159`「环境变量 `KEEPER_BROWSER_ENGINE=0` 时回到 415」；`apps/crawler/src/http/routes/validate.ts:57`「return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装，请改用 http')」；`apps/crawler/src/http/routes/jobs.ts:89`「if (recipe.engine === 'browser') return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装')」 |
| R-18 | sidecar `browser` 引擎：新增 `apps/crawler/src/engine/browser.ts`，把配方编译成抽取脚本（选择器与标签一律 `JSON.stringify` 成字面量、脚本骨架为常量），POST 桥取回 JSON 后与 http 引擎共用同一套 normalize | F-4；V-4；§3.1 做法；§6 风险「抽取脚本注入」；`index.md:124`「sidecar 新增 `apps/crawler/src/engine/browser.ts`：把配方编译成抽取脚本（字符串），POST 渲染桥，拿回 JSON 后与 http 引擎共用同一套 normalize」；`index.md:204`「只用白名单构造脚本：选择器与标签一律 `JSON.stringify` 成字面量，脚本骨架为常量」；`demo-code.md:206`「`apps/crawler/src/engine/browser.ts`、`engine/runner.ts`、`http/routes/validate.ts`、`http/routes/jobs.ts`｜加 browser 分支、去掉两处 415」 |
| R-19 | 干跑 `fields` 逐字段诊断：每个字段键必然出现；取到值给 `value`，列表给 `count` + `sample`（`sample ≤ 3`），没取到给 `value: null` 并在 `fieldErrors` 补一条带 `keyPath` 的原因 | F-4；V-4；§2 目标 4；`index.md:190`「`res.body.fields.directors.count === 1`」；`index.md:98`「干跑能看到结构化字段：响应给逐字段诊断（`value` 或 `count+sample`，失败给原因）」；`demo-code.md:110-118`（`fields` 全文示例）；`demo-code.md:132`「`fields` 每个键必然出现；取到值给 `value`，列表给 `count` + `sample`（`sample` ≤ 3），没取到给 `value: null` 并在 `fieldErrors` 里补一条带 `keyPath` 的原因」 |
| R-20 | 干跑 `normalized` 预览：含 `title` / `year` / `characters`（演员→角色映射）/ `directors[{name,role}]` / `cast[{actor,character}]`；v1 既有键（`ok`/`itemCount`/`samples`/`selectorErrors`/`fieldErrors`/`recipeErrors`/`draftId`）全保留 | F-4；V-4；§2 目标 4；§1.4 上游一致性核对 4；`index.md:190`「`res.body.normalized.cast[0].actor === '蒂姆·罗宾斯'`、`res.body.normalized.cast[0].character === '安迪·杜佛兰'`」；`index.md:86`「本 PRD 在其上**追加** `fields` 与 `normalized`，属扩展；`samples≤5` 等既有键不变」；`demo-code.md:119-127`（`normalized` 示例）；`apps/crawler/test/support.ts:57`「export async function startHarness(opts: HarnessOptions = {}): Promise<Harness> {」（用例复用现成 harness） |
| R-21 | 详情任务模型：`entry.detail` 建任务 → 1 个入口 URL = 1 条结果，复用 `crawl_result`，不新增表、不加列 | F-5；V-5；§0 Q-6；§4 B3 回滚；`index.md:22`「A：1 个入口 URL = 1 条结果，复用 `crawl_result`」；`index.md:191`「断言 `crawl_job.total_items === 1`」；`index.md:160`「payload 只增字段，不删旧键；任务表不加列，可回 B2」；`apps/crawler/src/job/scheduler.ts:76`「const url = pageUrl(deps.entryUrl, deps.recipe.list.url, cp)」（现状无详情分支） |
| R-22 | `payload_json` 存**整份** `normalized`（含 `directors` / `cast` / `characters`），不裁剪 | F-5；V-5；§0 Q-6；`index.md:191`「`payload.directors.length === 1`、`payload.cast.length === 5`、`payload.characters['蒂姆·罗宾斯'] === '安迪·杜佛兰'`（payload = 整份 normalized）」；`index.md:99`「`payload_json` 存完整 normalized」；`demo-code.md:133`「`crawl_result.payload_json` 存**整份** `normalized`（含 `directors` / `cast` / `characters`），V-5 的 payload 断言以此为准」；`apps/crawler/src/job/scheduler.ts:48`「.run(randomUUID(), jobId, url, JSON.stringify({ title, year }), now)」 |
| R-23 | `/results` 返回 `directors` 与 `cast` 两个数组（`toResultVM` 补字段），默认筛选仍 `pending + matched`，`willOverwrite` 仍只两项 | F-5；V-5b；§5.2；`index.md:192`「断言 `GET /results` 返回项含 `directors` 与 `cast` 两个数组」；`index.md:175`「待确认返回并渲染导演/演员/角色」；`apps/crawler/src/http/routes/results.ts:37`「title: payload.title,」；`apps/crawler/src/http/routes/results.ts:20`「export const OVERWRITE_FIELDS = ['title', 'year'] as const」 |
| R-24 | 待确认页把演员名与「导演」标签渲染出来（结果行由「标题 / 年份 / 置信度」扩到含导演与演员） | F-5；V-5c；§2 目标 5；`index.md:193`「断言待确认表格行内出现至少 1 位演员名与「导演」标签」；`index.md:99`「待确认列表能看到导演/演员/角色」；`apps/pc/src/renderer/pages/crawler/crawler.js:157`「`<tr data-result="${escapeHtml(row.id)}"><td>${escapeHtml(row.title ?? '—')}</td>…」（现状无导演/演员） |
| R-25 | 确认 → 合并：只写 `library_ip.title` / `year`，`dataVersion:library` 只增（本例 +1）；单事务内「写库 → 写 override → 建分片」 | F-5；V-6；§0 Q-4；§2 目标 5；`index.md:194`「确认合并后资源库页标题为 `肖申克的救赎` / `九门` 且 `dataVersion` 增加」；`index.md:20`「A：沿用 P5 的 Q-3，只写 `title`/`year`」；`apps/pc/src/main/library/merge.ts:85`「const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')」；`apps/pc/src/main/library/shards.ts:86`「const previousVersion = Number(readMetaValue(db, 'dataVersion:library') ?? '0')」；`apps/pc/src/main/library/shards.ts:146`「setMetaValue(db, `dataVersion:library`, String(version))」 |
| R-26 | 详情任务失败面：渲染超时 / 挑战页 → 该条结果标 `pending` 并留原因，不写 `failed`、不重试；任一必填字段为空时结果标 `pending` 并在待确认列表给原因 | F-5；V-5；§6 风险「选择器随站点改版失效」；`index.md:207`「任务里字段缺失率超阈值（任一必填字段为空）时结果标 `pending` 并在待确认列表给出原因」；`demo-code.md:174`「该条结果标 `pending` 并留原因；不重试」；`apps/crawler/src/job/scheduler.ts:44`「function insertResult(」（现状一律写 `pending`） |
| R-27 | 配方库页 v2 体验：可粘贴 / 导入 v2 配方、试跑出字段面板（`directors` 与 `cast` 两行），保存后能直接用于「新建抓取」；试跑不落库 | F-7；V-7；§2 目标 6；§4 B4；`index.md:195`「断言页面存在 v2 字段面板容器、试跑成功时渲染 `directors` 与 `cast` 两行」；`index.md:161`「`cd apps\pc; node --test` 页面用例全绿 + 截图与 `artifacts/spike/*.png` 对照」；`apps/pc/src/renderer/pages/recipes/recipes.js:143`「el('trial-samples').innerHTML = samples.map((s) => `<li>${s.title} ${s.year ?? ''}</li>`).join('')」 |
| R-28 | v2 导入校验沿用旧行为不回归：只收 `.yaml/.yml/.json`、> 256 KB 拒、非 UTF-8 拒、多文档拒、`id` 冲突给覆盖 / 副本 | F-7；V-7；§4 B4；`index.md:161`「配方库页 v2 体验：粘贴/导入 v2 配方、试跑字段面板、`.json` 导入校验」；`apps/pc/test/recipes-page.test.ts:52`「test('P5.1 TC-B4-06 import rejects oversize and non-utf8', () => {」（旧断言不得破）；`apps/pc/test/recipes-page.test.ts:87`「test('P5.1 TC-B4-07 save disabled on invalid, id readonly when editing', () => {」 |
| R-29 | 既有链路不回归：http 引擎、v1 配方、字幕链路、合并全绿；两个包各自的 `node --test` 末行 `# fail 0` | F-8；V-8；§4 B0–B4 回滚列；`index.md:178`「F-8｜既有链路不回归（http 引擎、v1 配方、字幕、合并）」；`index.md:196`「`cd apps\crawler; node --test` → 末行 `# fail 0`；`cd apps\pc; node --test` → 末行 `# fail 0`」；`apps/crawler/package.json:11`「"test": "node --test"」；`apps/pc/package.json:20`「"test": "node --test"」 |
| R-30 | 交付门：仓库根 `pnpm check` 末行 `check 全部通过`；改了生成源未 `pnpm gen` 时 `gen-diff` 必须红 | F-8；V-9；§5.2；`index.md:197`「`pnpm check` → 末行 `check 全部通过`」；`tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」；`tools/dev/src/check.mjs:14`「{ name: 'gen-diff', cmd: 'git', args: ['diff', '--exit-code', '--', ...GENERATED_DIRS], needsTrackedGenerated: true }」 |
| R-31 | 上线前人工抽检（V-6，不作 B3 出口）：电影 URL 出 4 张截图（干跑字段 / 建任务 / 待确认 / 资源库），剧集 URL 只出 1 张干跑字段；对照 spike JSON 关键值（电影 `year=1994`、`directors.length=1`、`cast.length=5`；剧集 `episodes=30`、`directors.length=2`） | F-6；V-6；§5.1 F-6 行「上线前抽检，不作 B3 出口」；`index.md:194`「手工：电影 URL 走「干跑字段 → 建任务 → 待确认 → 确认合并 → 资源库页」共 4 张截图，再对剧集 URL 只截 1 张干跑字段」；`index.md:176`「F-6｜应用内真实站点闭环…V-6（上线前抽检，不作 B3 出口）」；`demo-code.md:187`「\| `year` \| 1994 \| 2026 \|」；`demo-code.md:191`「\| `directors.length` \| 1 \| 2 \|」；`docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-run-series.json:49`「    "episodes": 30,」 |
| R-32 | 桥 token 不外泄：token 启动生成、只经 `env` 传子进程、日志只记 `method/path/status` 不记 `Authorization`、渲染层拿不到 endpoint 与 token | F-3；V-3a；§6 风险「token 泄漏」；`index.md:206`「启动时生成、只经 `env` 传子进程；桥只绑 `127.0.0.1`；日志只记 `method/path/status`，不记 `Authorization`」；`index.md:123`「`apps/pc/src/main/crawler/supervisor.ts` 启动 sidecar 时注入 `KEEPER_RENDER_ENDPOINT` 与 `KEEPER_RENDER_TOKEN`」；`apps/pc/src/main/crawler/supervisor.ts:116`「const env = {」；`apps/crawler/src/http/server.ts:172`「if (route.auth !== false && !isAuthorized(req.headers.authorization, token)) {」 |
| R-33 | 桥契约的硬限制：单页上限 20s、`script` ≤ 64 KB、不允许 `wait.selector` 为空；`wait.selector` 是「渲染完成」的判据 | F-3；V-3b；§3.1 做法；`demo-code.md:178`「桥内队列长度 1；单页上限 20s；`script` 上限 64 KB；不允许 `wait.selector` 为空」；`demo-code.md:81`「v2 的 `wait.selector` 是「渲染完成」的判据」；`index.md:121`「并发队列长度 1，单页上限 20s」；`index.md:125`「`recipe/schema.ts` 加 v2 分支」 |

**R 计数**：33 条（R-01..R-33），覆盖 F-1..F-8 全部 8 个功能点；每条 R 至少出现在 §2 的一行 V 里，无游离 R。

---

## 2 V 覆盖表（验收项 → 折成的 R → 对应 TC）

> 首列严格对齐 PRD §5.2 的 V-1..V-9 全集（`index.md:184-197`），其中 V-3 拆成 V-3a / V-3b / V-3c / V-3d 四条独立判据，共 14 行；一行不漏、不新增 PRD 没有的 V。

| V | 判据摘要（PRD 原文锚） | 折成的 R | 对应 TC |
|---|---|---|---|
| V-1 | v1 与 v2 都能解析；v2 缺字段错误带 `keyPath`；v2「解析 → 回显 YAML → 再解析」等价（`index.md:184`） | R-01、R-02、R-03、R-04、R-07、R-08 | TC-B0-01、TC-B0-02、TC-B0-03、TC-B0-04、TC-B0-05 |
| V-2 | 同一 v2 配方对电影判 `Movie`、对剧集判 `TVSeries`；显式 `normalize.target` 不被覆盖（`index.md:185`） | R-05、R-06 | TC-B0-06、TC-B0-07、TC-B0-08、TC-B0-09 |
| V-3a | 渲染桥拒绝无 token 与错 token 的请求（401 + `E_RENDER_UNAUTHORIZED`）（`index.md:186`） | R-09、R-10、R-32 | TC-B1-01、TC-B1-02、TC-B1-08 |
| V-3b | `wait.selector` 超时回 `E_RENDER_TIMEOUT`，且窗口被释放、队列可继续（`index.md:187`） | R-11、R-15、R-33 | TC-B1-03、TC-B1-04、TC-B1-07 |
| V-3c | 命中挑战页（`finalUrl` 落在 `sec.` 域）回 `E_RENDER_BLOCKED`（`index.md:188`） | R-12 | TC-B1-05 |
| V-3d | 并发不超 1：第二个请求在第一个结束后才开始（`index.md:189`） | R-13、R-14 | TC-B1-06 |
| V-4 | `browser` 配方干跑回 200、含 `fields` 与 `normalized`、不再 415；慢样本不被误判超时（`index.md:190`） | R-16、R-17、R-18、R-19、R-20 | TC-B2-01、TC-B2-02、TC-B2-03、TC-B2-04、TC-B2-05 |
| V-5 | 详情任务产出 1 条结果且 payload 含关键字段（`index.md:191`） | R-21、R-22、R-26 | TC-B3-01、TC-B3-05、TC-B3-06 |
| V-5b | 待确认接口能看到导演/演员/角色（`index.md:192`） | R-23 | TC-B3-02 |
| V-5c | 待确认页把演员名渲染出来（`index.md:193`） | R-24 | TC-B3-03 |
| V-6 | 应用内真实站点闭环可复现（**上线前抽检，不作 B3 出口**）（`index.md:194`） | R-25、R-31 | TC-B3-04、TC-B3-07、TC-B3-08、TC-B3-09 |
| V-7 | 配方库页能粘贴 v2 配方并试跑出字段（`index.md:195`） | R-27、R-28 | TC-B4-01、TC-B4-02、TC-B4-03、TC-B4-04 |
| V-8 | 既有链路不回归（`index.md:196`） | R-29 | TC-B4-05、TC-B4-06、TC-B4-07 |
| V-9 | 全量门通过（`index.md:197`） | R-30 | TC-B4-08 |

覆盖完整性：14 行无缺项（逐行对应 `index.md:184-197`）；33 个 R 全部被至少一行 V 收口，无幽灵行、无游离 R。

三点说明：

1. **V-3a–V-3d 各给独立 TC**：PRD 把四条判据写在同一段「同前一条用例文件」里，但它们是四个不同的可观察事实（401 / 超时 / 挑战页 / 并发排队），故 `TC-B1-02/03(04)/05/06` 逐条分开，**不合并**；`TC-B1-01`（成功路径）与 `TC-B1-07`（`E_RENDER_FAILED`）、`TC-B1-08`（只绑回环 + env 注入）是 F-3 的正例与补充失败面/边界。
2. **V-6 采「R + 人工 TC」形态**：判据不可机判（真实站点 + 人眼对照），故 `TC-B3-07/08/09` 全标人工，§5.3 给「谁看 / 看什么 / 留哪几张截图 / 对照哪份 JSON」；**这三条不进 B3 出口**，B3 出口只认 `TC-B3-01/02/03`。
3. **V-9 在 PRD §5.1 没有收口行**：`F-1..F-8` 里没有任何一行映射到 V-9（`index.md:171-178`），本席按「交付门属于既有链路不回归」把它挂在 F-8 下（`TC-B4-08`），并把该口径差异记进 §6 第 1 条，不自行改写 PRD。

---

## 3 用例明细

### 3.0 用例总览

| TC | R | F | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|---|
| TC-B0-01 | R-01、R-08 | F-1 | B0 | 正例 | 直引 |
| TC-B0-02 | R-01、R-02、R-04 | F-1 | B0 | 负例 | 直引 |
| TC-B0-03 | R-03、R-07 | F-1 | B0 | 边界 | 直引 |
| TC-B0-04 | R-02 | F-1 | B0 | 边界 | 派生 |
| TC-B0-05 | R-08 | F-1 | B0 | 负例 | 直引 |
| TC-B0-06 | R-05、R-06 | F-2 | B0 | 正例 | 直引 |
| TC-B0-07 | R-05 | F-2 | B0 | 正例 | 直引 |
| TC-B0-08 | R-05 | F-2 | B0 | 边界 | 直引 |
| TC-B0-09 | R-06 | F-2 | B0 | 负例 | 派生 |
| TC-B1-01 | R-09、R-14 | F-3 | B1 | 正例 | 派生 |
| TC-B1-02 | R-10、R-32 | F-3 | B1 | 负例 | 直引 |
| TC-B1-03 | R-11 | F-3 | B1 | 负例 | 直引 |
| TC-B1-04 | R-11 | F-3 | B1 | 边界 | 直引 |
| TC-B1-05 | R-12 | F-3 | B1 | 负例 | 直引 |
| TC-B1-06 | R-13 | F-3 | B1 | 边界 | 直引 |
| TC-B1-07 | R-15 | F-3 | B1 | 负例 | 派生 |
| TC-B1-08 | R-09、R-32 | F-3 | B1 | 边界 | 派生 |
| TC-B2-01 | R-17、R-18、R-19、R-20 | F-4 | B2 | 正例 | 直引 |
| TC-B2-02 | R-17 | F-4 | B2 | 负例 | 直引 |
| TC-B2-03 | R-16 | F-4 | B2 | 边界 | 直引 |
| TC-B2-04 | R-19 | F-4 | B2 | 边界 | 派生 |
| TC-B2-05 | R-26 | F-4 | B2 | 负例 | 派生 |
| TC-B3-01 | R-21、R-22 | F-5 | B3 | 正例 | 直引 |
| TC-B3-02 | R-23 | F-5 | B3 | 正例 | 直引 |
| TC-B3-03 | R-24 | F-5 | B3 | 正例 | 直引 |
| TC-B3-04 | R-25 | F-5 | B3 | 边界 | 直引 |
| TC-B3-05 | R-26、R-22 | F-5 | B3 | 负例 | 派生 |
| TC-B3-06 | R-21、R-22 | F-5 | B3 | 边界 | 派生 |
| TC-B3-07 | R-31 | F-6 | B3（执行窗口：上线前） | 人工（正例向） | 直引 |
| TC-B3-08 | R-31 | F-6 | B3（执行窗口：上线前） | 人工（负例向） | 直引 |
| TC-B3-09 | R-31 | F-6 | B3（执行窗口：上线前） | 人工（边界向） | 派生 |
| TC-B4-01 | R-27 | F-7 | B4 | 正例 | 直引 |
| TC-B4-02 | R-27 | F-7 | B4 | 负例 | 派生 |
| TC-B4-03 | R-28 | F-7 | B4 | 边界 | 直引 |
| TC-B4-04 | R-27、R-28 | F-7 | B4 | 负例 | 派生 |
| TC-B4-05 | R-29 | F-8 | B4 | 正例 | 直引 |
| TC-B4-06 | R-29 | F-8 | B4 | 正例 | 直引 |
| TC-B4-07 | R-29 | F-8 | B4 | 负例 | 派生 |
| TC-B4-08 | R-30 | F-8 | B4 | 边界 | 直引 |

合计 39 条。类型列里 F-6 的 3 条单列为「人工（正例向 / 负例向 / 边界向）」，折算到三向时各占一格（`正例 12 = 11 + 1`、`负例 14 = 13 + 1`、`边界 13 = 12 + 1`，相加 = 39），计数口径见 §7.1。

---

### 3.1 B0 明细（TC-B0-01 .. TC-B0-09）

> 本批测试文件：`apps/crawler/test/recipe-v2.test.ts`（V-1，待建）、`apps/crawler/test/normalize.test.ts`（V-2，待建）。二者现状**都不存在**（§0 基线第 19、25 行）；`recipe.test.ts` 与 `validate.test.ts` 已存在且必须保持全绿（§0 基线第 25 行）。

#### TC-B0-01 v1 配方与四个内置模板零改动仍能解析

- 覆盖：R-01、R-08（F-1 / V-1）
- 批次：B0｜类型：正例｜判据来源：直引（Q-3「v2 是 v1 的超集，v1 配方零改动照跑」`index.md:19`；§4 B0 出口「v1 示例与模板用例全绿」`index.md:157`）
- 前置：`apps/crawler/test/recipe-v2.test.ts` **待建**；现状 `apps/crawler/src/recipe/schema.ts:41`「  list: { url: string; item: string; pagination?: RecipePagination }」把 `list` 写成必填，B0 要改成「`list` 或 `entry.detail` 二选一」；四个模板在 `apps/crawler/src/recipe/templates.ts:2`「export const RECIPE_TEMPLATES: Record<string, string> = {」；v1 样例 YAML 用现成 `apps/crawler/test/support.ts:114`「export function validRecipeYaml(over: { id?: string; name?: string; max?: number; engine?: string; delayMs?: number } = {}): string {」
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe-v2.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'TC-B0-01'`
  4. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'v1 sample still parses','four templates parse'`
- 预期：v1 样例与四个模板都过两层校验；解析结果的 `list` 字段齐全、`normalize.target` 为枚举内大写值；`engine: http` 与 `engine: browser` 的 v1 写法都收。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`
  - 断言名含 `v1 sample still parses`：`checkRecipeText(validRecipeYaml()).ok === true`，且返回的 `recipe.list.url` 含 `{page}`
  - 断言名含 `four templates parse`：`Object.values(RECIPE_TEMPLATES)` 四条全部 `checkRecipeText(t).ok === true`（模板 id 逐个点名：`template-generic-list` / `template-json-api` / 另两个按 `templates.ts` 实际键名校验）
  - v1 的 `type: 'attr'` 写法仍能解析（`apps/crawler/src/recipe/schema.ts:12`「export const FIELD_TYPES = ['text', 'number', 'attr', 'list', 'html'] as const」这条枚举不被删）
  - 步骤 3 命中 ≥ 1；步骤 4 各命中 ≥ 1
  - 反向：把 `list` 整个删掉又没写 `entry` 的配方必须**报错**（这是 TC-B0-02 的负例，此处不重复断言）

#### TC-B0-02 v2 缺 `entry` / 未知取数方式 / 未知变换逐项给 `keyPath`

- 覆盖：R-01、R-02、R-04（F-1 / V-1）
- 批次：B0｜类型：负例｜判据来源：直引（V-1「v2 缺字段时错误带 `keyPath`」`index.md:184`；`demo-code.md:82`、`:83`、`:84`、`:92`、`:93`、`:94`）
- 前置：TC-B0-01 通过；v2 样例直接内联在用例里（取自 `demo-code.md:10-74` 的 `douban-subject` 全文，作为 `v2Sample` 常量）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe-v2.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'TC-B0-02'`
  4. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'keyPath entry','unknown from keyPath','unknown transform keyPath'`
- 预期：每种非法输入都不抛异常，返回 `ok:false` 且 `errors` 里第一条的 `keyPath` 精确命中约定值；不许只回一句「配方有错误」。
- 判据：
  - 断言名含 `keyPath entry`：`checkRecipeObject({...v2Sample, entry: undefined, list: undefined}).errors` 里存在 `keyPath === 'entry'`；且 `checkRecipeObject(v2NoEntry).errors[0].keyPath === 'entry'`（V-1 原文）
  - 二者都写（`list` 与 `entry.detail` 同时存在）也报 `keyPath === 'entry'`（`demo-code.md:82`「与 v1 的 `list` 互斥：二者都写报 `keyPath: 'entry'`」）
  - 断言名含 `unknown from keyPath`：`fields.poster.from = 'regex'` → `keyPath === 'fields.poster.from'`
  - 断言名含 `unknown transform keyPath`：`fields.title.transforms = ['removePattern:\\(', 'takeBeforeLatin']` 中未知项按 `fields.title.transforms[<i>]` 报（索引从 0 起，须与实现一致；索引口径写进用例注释）
  - `scopeList` 缺 `selector` → `keyPath === 'fields.cast.selector'`；`where.role` 用未知操作符 → `keyPath === 'fields.cast.where.role'`；`key` 缺失 → `keyPath === 'fields.characters.key'`（`demo-code.md:92-94`）
  - `errors` 一次收齐多条（不是遇到第一条就返回），断言 `errors.length >= 3`（构造一条同时犯三处错的样本）

#### TC-B0-03 「解析 → 回显 YAML → 再解析」等价，`transforms` / `sources` / `entry` 不丢

- 覆盖：R-03、R-07（F-1 / V-1）
- 批次：B0｜类型：边界｜判据来源：直引（V-1「v2 配方「解析 → 回显 YAML → 再解析」等价（不丢 `transforms`/`sources`/`entry`）」`index.md:184`；§6 风险「v2 配方经「编辑 → 回显 → 保存」丢字段」`index.md:209`）
- 前置：TC-B0-01/02 通过；现状 `apps/crawler/src/recipe/validate.ts:34`「lines.push(`engine: ${recipe.engine}`)」与 `:35`「lines.push('list:')」证明回显只写 v1 键 → 本用例在 B0 前**必红**（这是它的判别力）；回显写法按 spec S-04（`spec.md:97`「每字段一行 flow 写法；所有字符串字节级由 `JSON.stringify` 生成（不手拼引号、反斜杠与 `#`）」），故往返样本必须**同时**含正则转义与引号/`#`：`transforms: ['removePattern:\\((?:19|20)\\d{2}\\)', 'takeBeforeLatin']` 与 `selector: '#info span[property="v:genre"]'`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe-v2.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'TC-B0-03'`
  4. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'roundtrip keeps transforms','escaping roundtrip byte equal','one field per flow line'`
- 预期：`renderRecipeYaml` 的 v2 分支输出能再次被 `checkRecipeText` 接受；含反斜杠的正则与含 `#` / 双引号的选择器在往返后**逐字**相等（不是「语义等价」）；每个字段各占一行 flow。
- 判据：
  - `checkRecipeText(renderRecipeYaml(checkRecipeObject(v2Sample).recipe)).ok === true`（V-1 原文断言）
  - 断言名含 `roundtrip keeps transforms`：一轮后的 `recipe.fields.title.transforms` 深等于 `['removePattern:\\((?:19|20)\\d{2}\\)', 'takeBeforeLatin']`
  - 断言名含 `escaping roundtrip byte equal`：往返后再解析的 `recipe.fields.title.transforms[0] === 'removePattern:\\((?:19|20)\\d{2}\\)'`（**字节级 `===`**，不允许少一个反斜杠或把 `\\(` 变成 `(`）；`recipe.fields.genres.selector === '#info span[property="v:genre"]'`（`#` 与双引号原样保留，不被转义成 `\'` 或被 flow 语法截断）；同时断言往返文本里该正则的出现形式是 `JSON.stringify` 产物（`assert.ok(yaml.includes(JSON.stringify('removePattern:\\\\((?:19|20)\\\\d{2}\\\\)')))`）
  - 断言名含 `one field per flow line`：回显文本里 `fields:` 之后的字段行数（正则 `^  [A-Za-z][A-Za-z0-9]*: \{ .* \}$` 的命中数）等于 `Object.keys(recipe.fields).length`，且每个字段行内 `from:` 与 `selector:`（或 `sources:`）同处一行
  - 断言名含 `roundtrip keeps sources`：`recipe.fields.directors.sources.length === 2`，且 `recipe.fields.cast.drop === '更多'`、`unique === true`
  - 断言名含 `roundtrip keeps entry`：`recipe.entry.detail.url === '{{url}}'`，且回显文本里出现 `entry:` 与 `wait:`
  - 等价性用 `assert.deepEqual(JSON.parse(round2.json), JSON.parse(round1.json))`（第二轮 = 再解析后的规范化 JSON），**不使用**字符串直接相等（键顺序可变）；`transforms` 与 `selector` 另用上面的逐字断言兜底，因为 `deepEqual` 只能证明结构相同，不证明字节没被改写
  - 边界：v1 配方回显后再解析也必须等价（不得为了 v2 把 v1 回显改坏）；断言名含 `v1 roundtrip still equal`

#### TC-B0-04 v1 的 `type:'attr'` 与 v2 的 `from:'attr'` 并存，取值一致

- 覆盖：R-02（F-1 / V-1）
- 批次：B0｜类型：边界｜判据来源：派生（PRD V-1 未写两种写法并存，按 `demo-code.md:83`「v1 的 `type: 'attr'` + `attr` 与 v2 的 `from: 'attr'` 等价…两种写法并存都支持」补可机判形态，需开发确认）
- 前置：TC-B0-01/02 通过；现状 v1 取值实现在 `apps/crawler/src/engine/runner.ts:146`「if (field.type === 'attr') return { value: attrValue(found[0].attrs, field.attr ?? 'href') }」
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe-v2.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'TC-B0-04'`
  4. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'attr both spellings same value','attr from wins over type'`
- 预期：同一份渲染后 HTML 快照（`<img id="mainpic" src="...">`）下，两种写法取到的 `src` 完全相同；同一字段同时写 `from:'attr'` 与 `type:'attr'` 不报错，按 `from` 生效。
- 判据：
  - 断言名含 `attr both spellings same value`：v1 写法 `{from:'css', type:'attr', selector:'#mainpic img', attr:'src'}` 与 v2 写法 `{from:'attr', selector:'#mainpic img', attr:'src'}` 经 `checkRecipeObject` 都 `ok:true`，且对同一快照取值相等（`=== v2Sample.fields.poster` 期望值）
  - 断言名含 `attr from wins over type`：同字段写 `{from:'attr', type:'attr', selector:…, attr:'src'}` 时 `errors` 为空（不算冲突，`demo-code.md:83`「不算冲突，按 `from` 生效」），且取值走 `attr`
  - `from:'attr'` 但缺 `attr` 时按实现默认值（`href`）而不是崩：断言 `ok:true` 且取到 `href` 值
  - 反向：`from` 写成 `'attr'` 之外的小写未知值（如 `'attribute'`）必须报 `fields.<名>.from`，不得静默当 `css`

#### TC-B0-05 `KEEPER_RECIPE_V2=0` 关闭 v2 分支，回 v1 行为；默认开启

- 覆盖：R-08（F-1 / V-1）
- 批次：B0｜类型：负例｜判据来源：直引（§4 B0 回滚列「环境变量 `KEEPER_RECIPE_V2=0` 时 v2 分支关闭，回 v1 行为」`index.md:157`）
- 前置：TC-B0-01/02/03 通过；开关读取点由 B0 实现在 `apps/crawler/src/recipe/schema.ts`（`Recipe` 顶层）或 `recipe/validate.ts`，用例通过 `process.env` 赋值 + 重新 import（或注入 `env` 参数）实现，**不真改系统环境**
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe-v2.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'TC-B0-05'`
  4. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'v2 off falls back to v1','v2 on by default'`
- 预期：开关为 `0` 时 v2 配方按 v1 规则判（因为它没有 `list`，应当报 `list` 必填），v1 配方照常通过；开关缺席或为其他值时 v2 正常解析。
- 判据：
  - 断言名含 `v2 off falls back to v1`：`KEEPER_RECIPE_V2='0'` 时 `checkRecipeObject(v2Sample).ok === false`，且 `errors` 含 `keyPath === 'list'`（错误信息语义为「v1 缺 list」，不得报「v2 语法错误」）
  - 断言名含 `v2 on by default`：不设该变量时 `checkRecipeObject(v2Sample).ok === true`
  - 开关为 `1` / 空串 / 未设三种情况下行为一致（都开启），断言三组结果相同
  - 开关关闭时**不得**影响 v1 四模板（再跑一遍 TC-B0-01 的模板断言仍全绿）
  - 收尾必须把 `process.env.KEEPER_RECIPE_V2` 删除，避免污染同文件后续用例（断言用 `try/finally` 结构，测试名含 `restores env`）

#### TC-B0-06 电影样本在 `auto` 下判 `Movie`

- 覆盖：R-05、R-06（F-2 / V-2）
- 批次：B0｜类型：正例｜判据来源：直引（V-2「同一 v2 配方对电影样本判 `Movie`」`index.md:185`；Q-7「有 `episodes > 0` 判 `TVSeries`，否则判 `Movie`」`index.md:23`）
- 前置：`apps/crawler/src/recipe/normalize.ts` **待建**（`demo-code.md:202`），本用例 import 其 `targetOf`；`apps/crawler/test/normalize.test.ts` **待建**；电影 `normalized` 关键值取自 `demo-code.md:119-127`（`title: 肖申克的救赎`、`year: 1994`、无 `episodes`）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/normalize.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\normalize.test.ts -Pattern 'TC-B0-06'`
  4. `Select-String -Path .\test\normalize.test.ts -Pattern 'targetOf movie is Movie'`
- 预期：`targetOf(movieRaw) === 'Movie'`；返回值必须落在枚举 `RECIPE_TARGETS` 内（大写拼写，不是 spike 的 `movie`）。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`
  - 断言名含 `targetOf movie is Movie`：`targetOf(movieRaw) === 'Movie'`
  - `movieRaw.episodes` 缺失与 `episodes: null` 两种输入都判 `Movie`
  - 返回值在 `RECIPE_TARGETS` 内：`RECIPE_TARGETS.includes(targetOf(movieRaw)) === true`（`apps/crawler/src/recipe/schema.ts:3`「export const RECIPE_TARGETS = ['Movie', 'TVSeries', 'Season', 'Episode', 'Music', 'Album', 'Audiobook'] as const」）
  - `id` / `title` / `year` 不被 `targetOf` 改写（纯函数：同一输入两次调用结果相同，且入参对象未被 mutate）

#### TC-B0-07 剧集样本（`episodes = 30`）在 `auto` 下判 `TVSeries`

- 覆盖：R-05（F-2 / V-2）
- 批次：B0｜类型：正例｜判据来源：直引（V-2「对剧集样本判 `TVSeries`」`index.md:185`；Q-7 固定规则；spike 现状判错 `episode`）
- 前置：TC-B0-06 通过；剧集样本取自 `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-run-series.json`（`:35`「    "title": "九门",」、`:49`「    "episodes": 30,」、`:62-65`「    "directors": [「柏杉」「司元甲」」）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/normalize.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\normalize.test.ts -Pattern 'TC-B0-07'`
  4. `Select-String -Path .\test\normalize.test.ts -Pattern 'targetOf series is TVSeries','episode value no longer leaks'`
- 预期：`targetOf(seriesRaw) === 'TVSeries'`，且产物里不出现小写 `episode`。
- 判据：
  - 断言名含 `targetOf series is TVSeries`：`targetOf(seriesRaw) === 'TVSeries'`
  - 断言名含 `episode value no longer leaks`：序列化后的结果里检索 `"episode"`（小写）命中 = 0；`seriesRaw` 原件的 `target: "episode"` 不被写回（对照 `recipe-run-series.json:3`「  "target": "episode",」是 spike 原值，本用例不修改原件）
  - `episodes: 30` 与 `episodes: 1` 都判 `TVSeries`（> 0 即剧集）
  - `title` / `year` 不动（`九门` / `2026`）

#### TC-B0-08 显式 `normalize.target` 优先，不被 `auto` 覆盖（边界）

- 覆盖：R-05（F-2 / V-2）
- 批次：B0｜类型：边界｜判据来源：直引（V-2「显式 `normalize.target` 时不被覆盖」`index.md:185`；Q-7「配方显式写了 target 则显式优先」`index.md:23`）
- 前置：TC-B0-06/07 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/normalize.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\normalize.test.ts -Pattern 'TC-B0-08'`
  4. `Select-String -Path .\test\normalize.test.ts -Pattern 'explicit target wins'`
- 预期：显式值一律胜出，无论 raw 里 `episodes` 是多少；显式值与 auto 推断值相同也不报冲突。
- 判据：
  - 断言名含 `explicit target wins`：`targetOf(seriesRaw, 'Movie') === 'Movie'`（V-2 原文断言），`targetOf(seriesRaw, 'TVSeries') === 'TVSeries'`
  - `targetOf(movieRaw, 'TVSeries') === 'TVSeries'`（电影样本显式写剧集也照显式）
  - 显式值为 `'auto'` 时回落到推断规则（`targetOf(seriesRaw, 'auto') === 'TVSeries'`）
  - 显式值为枚举外的字符串（如 `'tv'`）时**不得**静默返回：`targetOf` 抛错或返回 `null`，二选一但必须在用例里写死并断言（建议抛 `Error`，message 含 `normalize.target`）
  - 边界：`episodes: 0` + 显式 `'TVSeries'` → `'TVSeries'`（显式优先于「0 不算剧集」）

#### TC-B0-09 `episodes` 缺失 / 为 0 都判 `Movie`；未知 target 报 `keyPath: 'normalize.target'`

- 覆盖：R-06（F-2 / V-2）
- 批次：B0｜类型：负例｜判据来源：派生（V-2 只写「`episodes > 0` → `TVSeries`，否则 `Movie`」，`episodes` 缺失与 0 的等价、以及未知 target 的 `keyPath` 形态按 `demo-code.md:95` 补，需开发确认）
- 前置：TC-B0-06/07/08 通过；未知 target 的 `keyPath` 现状由 `apps/crawler/src/recipe/schema.ts:168`「`normalize.target` 只能是 ${RECIPE_TARGETS.join(' / ')}」给出，v2 分支必须沿用同一条 `keyPath`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/normalize.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\normalize.test.ts -Pattern 'TC-B0-09'`
  4. `Select-String -Path .\test\normalize.test.ts -Pattern 'missing episodes is Movie','unknown target keyPath'`
- 预期：缺失 / 0 都不算剧集；未知 target 在**校验层**被拒且 `keyPath` 精确，不在 normalize 阶段崩。
- 判据：
  - 断言名含 `missing episodes is Movie`：`targetOf({title:'肖申克的救赎', year:1994}) === 'Movie'`，`targetOf({...seriesRaw, episodes: 0}) === 'Movie'`
  - 断言名含 `unknown target keyPath`：`checkRecipeObject({...v2Sample, normalize:{target:'tv'}})` → `ok:false` 且 `errors[0].keyPath === 'normalize.target'`
  - `episodes: '30'`（字符串）时不得被判为剧集：`targetOf({...seriesRaw, episodes:'30'}) === 'Movie'`（严格数值比较；若实现选择先 `Number()` 转换，则本断言改为 `'TVSeries'` 并在用例注释写明，二者只可选一，不许两头都对）
  - `episodes: -1` → `Movie`（> 0 才成立）
  - normalize 阶段不得因为字段缺失抛异常（`assert.doesNotThrow`）

---

### 3.2 B1 明细（TC-B1-01 .. TC-B1-08）

> 本批测试文件：`apps/pc/test/render-bridge.test.ts`（**待建**）。落点文件 `apps/pc/src/main/crawler/render-bridge.ts` 也**待建**（§0 基线第 19 行）。全部注入 fake `Renderer`，不真起 `BrowserWindow`（`apps/pc/package.json:20` 下无 Electron 运行时）；`BrowserWindow` 的实现只做「引用/构造参数断言」，不做真实加载。

#### TC-B1-01 带正确 token 的 `POST /render` 回 `{ok:true, result, finalUrl, durationMs, queuedMs}`，且每请求新建并销毁窗口

- 覆盖：R-09、R-14（F-3 / V-3a 正例向）
- 批次：B1｜类型：正例｜判据来源：派生（成功响应形状与窗口生命周期按 spec S-08 / S-14 与 §3.1 契约补：`spec.md:157`「成功 `{ok:true,result,finalUrl,durationMs,queuedMs}`」、`spec.md:107`「每个 `/render` 新建一个隐藏窗口并在 `finally` 销毁」，PRD 无 V 判据，需开发确认）
- 前置：`apps/pc/src/main/crawler/render-bridge.ts` **待建**（`createRenderBridge({renderer})`）；`apps/pc/test/render-bridge.test.ts` **待建**；fake `Renderer` 形态为 spec §3.1 的三方法：`{ load(url, wait), eval(script), dispose() }`（`spec.md:137`「dispose(): Promise<void>          // 销毁本次请求的窗口（每次 /render 新建）」），并额外维护两个计数器 `created`（`load` 入口 +1）与 `disposed`（`dispose` 调用 +1）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/render-bridge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-01'`
  4. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'render ok shape','window per request','binds loopback only'`
- 预期：HTTP 200，body 恰好含 `ok` / `result` / `finalUrl` / `durationMs` / `queuedMs` 五个键；`result` 与 fake `eval` 的返回值深等；监听地址是 `127.0.0.1`，端口由系统分配；**每个请求新建一个窗口并在请求结束前销毁**（`disposed === created === 1`）。
- 判据：
  - 断言名含 `render ok shape`：`res.status === 200`；`body.ok === true`；`Object.keys(body).sort()` 等于 `['durationMs','finalUrl','ok','queuedMs','result']`；`typeof body.durationMs === 'number'` 且 `>= 0`；`typeof body.queuedMs === 'number'` 且 `>= 0`
  - 断言名含 `window per request`：单个请求结束后 `renderer.created === 1` 且 `renderer.disposed === 1`（`disposed === created`）；连续发 2 个串行请求后 `created === 2`、`disposed === 2`（**不是**复用一个窗口）；`dispose` 在响应写出前被调用（fake 里记录 `disposeAt <= respondedAt`）
  - `body.result` 深等于 fake `eval` 的预设返回值（含中文与嵌套对象，验证不被转义损坏）
  - 断言名含 `binds loopback only`：`server.address().address === '127.0.0.1'` 且 `address().port > 0`（同 P5 的判法，`apps/crawler/src/http/server.ts:19`「export const SIDECAR_HOST = '127.0.0.1'」）
  - 响应头与 body 里检索 token 明文命中 = 0
  - 边界：`script` 长度 > 64 KB、`wait.selector` 为空串、`timeoutMs` 超过 `pageTimeoutMs` 三种越界一律 `400`（`spec.md:157`「`selector` 为空、`script` 超 64 KB、`timeoutMs` 超 `pageTimeoutMs` 一律 400」）；三种越界都**不新建窗口**（`renderer.created === 0`）

#### TC-B1-02 无 token / 错 token 一律 401 + `E_RENDER_UNAUTHORIZED`（V-3a）

- 覆盖：R-10、R-32（F-3 / V-3a）
- 批次：B1｜类型：负例｜判据来源：直引（V-3a「断言 `res.status === 401`、body 含 `E_RENDER_UNAUTHORIZED`」`index.md:186`；`demo-code.md:173`）
- 前置：TC-B1-01 通过；fake `Renderer` 带调用计数（用于断言「401 不触发渲染」）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/render-bridge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-02'`
  4. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'rejects missing token','rejects wrong token','no render on 401'`
- 预期：三种鉴权失败都是 401，body 只含错误信息、不含任何渲染结果；都不调用 `renderer.load`。
- 判据：
  - 断言名含 `rejects missing token`：不带 `Authorization` → `status === 401`，`body.code === 'E_RENDER_UNAUTHORIZED'`
  - 断言名含 `rejects wrong token`：`Authorization: Bearer wrong` → 401 + 同码；空字符串 token 头同样 401
  - 断言名含 `no render on 401`：401 前后 fake `load` 调用次数不变（= 0）
  - 401 的 body 不含 `result` / `finalUrl` / `durationMs` 任一键（不泄漏渲染内容）
  - 桥监听的 token 每次 `createRenderBridge` 都不同（生成两次，两次 token 不相等，证明「一次性 token」）
  - 桥日志（注入内存 logger）里 token 明文命中 = 0（`index.md:206`「日志只记 `method/path/status`，不记 `Authorization`」）

#### TC-B1-03 `wait.selector` 超时回 `E_RENDER_TIMEOUT`，失败体键集含 `finalUrl` / `title`（超时为空串）

- 覆盖：R-11（F-3 / V-3b）
- 批次：B1｜类型：负例｜判据来源：直引（V-3b「断言第一次调用 code 为 `E_RENDER_TIMEOUT`」`index.md:187`；spec S-10 定死响应字段与销毁点：`spec.md:103`「`wait.selector` 超时回 HTTP 200 + `{ok:false,code:'E_RENDER_TIMEOUT'}`，附 `finalUrl`/`title`/`queuedMs`，`finally` 里 `renderer.dispose()` 销毁本次窗口」）
- 前置：TC-B1-01/02 通过；fake `Renderer` 的 `load` 要 40ms 才返回 `finalUrl` / `title`，而 `wait.selector` 在注入的 `timeoutMs = 20` 内等不到（`load` 未 resolve 时取不到页面信息）；fake 带 `dispose` 调用计数
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/render-bridge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-03'`
  4. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'timeout code','失败体键集','超时时拿不到 title','dispose called once','timeout response has queuedMs'`
- 预期：HTTP 200（业务错误不占 5xx）+ `ok:false` + `code:'E_RENDER_TIMEOUT'`；错误体带 `finalUrl` / `title` / `queuedMs`；`dispose()` 恰好被调用一次（本次请求的窗口在 `finally` 里销毁）。
- 判据：
  - 断言名含 `timeout code`：`status === 200`，`body.ok === false`，`body.code === 'E_RENDER_TIMEOUT'`，`body.message` 含 `#info`（selector 原文）与 `timeoutMs` 数值
  - 断言名含 `失败体键集`：`finalUrl` 与 `title` 两个键必须在（`Object.keys(body).sort()` 与 `['code','finalUrl','message','ok','queuedMs','title']` deepEqual）；超时时两者为空串（`load` 未 resolve 时取不到页面信息，SDD Ruling 15）；键的存在依据 `index.md:203`「渲染桥在 `wait` 超时时额外返回 `document.title` 与 `location.href`」，取值边界由 `apps/pc/test/render-bridge.test.ts` 的「超时时拿不到 title，但键必须在」/「超时时拿不到 finalUrl，但键必须在」两条断言定死
  - 断言名含 `timeout response has queuedMs`：`typeof body.queuedMs === 'number'` 且 `>= 0`（含失败体，`spec.md:157`「业务失败 `{ok:false,code,message,finalUrl?,title?,queuedMs}`」）；单请求无争用时 `queuedMs === 0`
  - 断言名含 `dispose called once`：fake `renderer.dispose` 调用次数 = 1，且 `created === 1`（超时也走「每次新建 + `finally` 销毁」，不留悬挂窗口；`spec.md:107`）
  - 超时按注入的 `timeoutMs` 生效，不真等 20s：用例把 `timeoutMs` 设成 20 并断言整条用例耗时 < 2000ms（用 `Date.now()` 差值；不引入真实等待）
  - 超时后 `eval` 调用次数 = 0（没拿到页面就不执行抽取脚本）
  - 该次超时**不改任务状态**：本 TC 只判桥层响应；「转入连续失败计数并在第 5 次转 `paused`」由 TC-B1-07 判（`spec.md:207`），此处不断言任务表

#### TC-B1-04 超时之后队列可继续；第二次请求的 `queuedMs >= 0` 不受第一次超时影响（V-3b 边界）

- 覆盖：R-11、R-33（F-3 / V-3b）
- 批次：B1｜类型：边界｜判据来源：直引（V-3b「紧接着第二次调用正常返回（证明队列未被卡死）」`index.md:187`；spec S-11 / S-32：`spec.md:104`「超时后队列立即接受下一个请求」、`spec.md:125`「排队时长必回 `queuedMs`」）
- 前置：TC-B1-03 通过（第一次超时）；fake `Renderer` 支持「第 1 次超时、第 2 次成功」的脚本化行为，并记录每次的 `created` / `disposed` 与 `startedAt` / `endedAt`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/render-bridge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-04'`
  4. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'queue continues after timeout','second request queuedMs valid','dispose balanced after timeout'`
- 预期：第一次 `E_RENDER_TIMEOUT` 之后，紧接着的第二个请求能正常返回 `ok:true`；第二次的 `queuedMs` 是合法数字且不因前一次超时被算成负数或 `undefined`；两次请求各销毁各的窗口（`disposed === created === 2`）。
- 判据：
  - 断言名含 `queue continues after timeout`：先 await 一次超时调用，再 await 一次正常调用；第二次 `body.ok === true` 且 `body.result` 正确（两个 promise 串行 await，不并发）
  - 断言名含 `second request queuedMs valid`：第二次响应 `typeof body.queuedMs === 'number'` 且 `>= 0`；串行两次时 `queuedMs` 为 0（没有争用就不该记排队时间），且不影响 `body.durationMs`（`durationMs` 只含渲染耗时）
  - 断言名含 `dispose balanced after timeout`：两次请求后 `created === 2` 且 `disposed === 2`（超时那次也销毁，不因超时把窗口漏掉）
  - 两次调用的 `startedAt` 严格递增（`第二.startedAt > 第一.startedAt`）
  - 边界：连续 3 次超时后第 4 次仍能成功（队列不因累计失败被永久卡死；注意第 5 次才转 `paused`，见 TC-B1-07 —— 本 TC 只发 4 次，避免与计数用例重叠）
  - 全程无未捕获异常、无 hung process：用例在 `try/finally` 里 `await bridge.close()`，`close` 后端口不可连（`fetch` 抛 `ECONNREFUSED`）

#### TC-B1-05 挑战页（`finalUrl` 落在 `sec.` 域）回 `E_RENDER_BLOCKED`，不重试（V-3c）

- 覆盖：R-12（F-3 / V-3c）
- 批次：B1｜类型：负例｜判据来源：直引（V-3c「注入 fake `Renderer` 返回 `finalUrl: 'https://sec.douban.com/c?...'`，断言 code 为 `E_RENDER_BLOCKED`」`index.md:188`；`demo-code.md:175`）
- 前置：TC-B1-03 通过；fake `Renderer` 返回 `finalUrl: 'https://sec.douban.com/c?r=https%3A%2F%2Fmovie.douban.com%2Fsubject%2F1292052%2F&a=1'`、`title: '豆瓣'`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/render-bridge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-05'`
  4. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'blocked on sec domain','no retry on blocked'`
- 预期：`ok:false` + `code:'E_RENDER_BLOCKED'`，且 `wait.selector` 即使已经出现也判阻塞（挑战页不可信）；只调用一次，不重试。
- 判据：
  - 断言名含 `blocked on sec domain`：`body.code === 'E_RENDER_BLOCKED'`，`body.finalUrl` 以 `https://sec.` 开头
  - 断言名含 `no retry on blocked`：`renderer.load` 调用次数 = 1（`index.md:203`「停止该任务，不重试」）
  - 变体：`finalUrl` 落在 `https://sec.douban.com/`（不带路径）也判 blocked —— 判定看主机名前缀 `sec.`，不只看完整 URL
  - 反向：`finalUrl` 仍是 `movie.douban.com` 且 selector 已出现时**不得**判 blocked（断言 `ok === true`），避免「域名判太宽把正常页也拦掉」
  - `body.message` 文案含「站点要求人工验证」或等价可读说明（`demo-code.md:175`「停止该任务并提示「站点要求人工验证」」）

#### TC-B1-06 并发不超 1：第二个请求在第一个结束后才开始（V-3d）

- 覆盖：R-13（F-3 / V-3d）
- 批次：B1｜类型：边界｜判据来源：直引（V-3d「fake `Renderer` 记录 `startedAt`/`endedAt`，断言 `第二.startedAt >= 第一.endedAt`」`index.md:189`；`demo-code.md:178`「桥内队列长度 1」）
- 前置：TC-B1-01 通过；fake `Renderer` 的 `load` 在每次调用时记录 `startedAt` / `endedAt`，并人为延迟 20ms（可注入，不真等）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/render-bridge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-06'`
  4. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'concurrency is one','maxActive is one'`
- 预期：同时发起 2 个 `POST /render`，第二个的 `startedAt` 不早于第一个的 `endedAt`；任一时刻活动渲染数 ≤ 1。
- 判据：
  - 断言名含 `concurrency is one`：`第二.startedAt >= 第一.endedAt`
  - 断言名含 `maxActive is one`：并发计数器峰值 `maxActive === 1`（fake 在 `load` 进入 +1、退出 -1）
  - 两个请求都成功（`ok:true`），不因排队被误判超时；两个 `result` 各自对应自己的 `script`
  - 扩展：同时发 3 个时，三个 `startedAt` 严格递增，`maxActive` 仍为 1
  - 排队时间不计入单页超时（第二个请求的 `durationMs` 不含排队等待；若实现无法区分，则在 §6 登记并放宽为「durationMs ≥ 单页耗时」）

#### TC-B1-07 连续失败计数：5 次超时 / 5 次渲染失败都转 `paused`，1 次 `E_RENDER_BLOCKED` 立即停且不计数

- 覆盖：R-15（F-3 / V-3b 邻域，计数部分与 F-5 共用调度器）
- 批次：B1｜类型：负例｜判据来源：派生（口径已由 spec S-15 定死：`spec.md:108`「`E_RENDER_TIMEOUT` 与 `E_RENDER_FAILED` 进同一个连续失败计数（`CONSECUTIVE_FAILURE_LIMIT = 5`），达 5 次把任务转 `paused` 并写原因；`E_RENDER_BLOCKED` 立刻停任务、不进计数」，spec §3.3 `spec.md:207-209` 三行同口径；PRD §5.2 的 V 判据未覆盖这三个码的计数规则，故仍标派生，待 PRD 回写后转直引）
- 前置：TC-B1-01 通过；`apps/crawler/src/job/scheduler.ts:10`「export const CONSECUTIVE_FAILURE_LIMIT = 5」可 import；**两处落点**：桥层错误码断言落在 `apps/pc/test/render-bridge.test.ts`，计数与任务状态断言落在 `apps/crawler/test/job-detail.test.ts`（走 fake 桥 + detail 任务，不真起窗口）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/render-bridge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-07'`
  4. `cd d:\Seed\video-keeper\apps\crawler`
  5. `node --test test/job-detail.test.ts; $LASTEXITCODE`
  6. `Select-String -Path .\test\job-detail.test.ts -Pattern 'TC-B1-07'`
- 预期：三条断言各自成立——连续 5 次超时后任务 `paused`；连续 5 次渲染失败后任务 `paused`；1 次挑战页（`E_RENDER_BLOCKED`）立刻停任务且连续失败计数仍为 0（不会被后续正常重试误判成累计失败）。
- 判据：
  - 断言名含 `failed on navigation error` / `failed on script throw`：fake `load` 抛 `Error('net::ERR_NAME_NOT_RESOLVED')`、fake `eval` 抛 `Error('script error')` 时 `body.code === 'E_RENDER_FAILED'`，`body.message` 含原始错误片段
  - 断言名含 `five timeouts turn paused`：让 fake 桥连续 5 次返回 `E_RENDER_TIMEOUT`，任务第 5 次后 `crawl_job.state === 'paused'`，`crawl_job.error` 含失败原因与次数；第 4 次后仍不是 `paused`（证明阈值就是常量 5，不是 4 也不是 6）
  - 断言名含 `five failures turn paused`：fake 桥连续 5 次返回 `E_RENDER_FAILED` → 同样在第 5 次转 `paused`；且**与超时共用同一个计数器**（3 次超时 + 2 次失败 = 5 次 → 也 `paused`，这一条是「并入同一计数」的判别点）
  - 断言名含 `blocked stops without counting`：1 次 `E_RENDER_BLOCKED` 后任务立即停（不再发起下一次渲染，fake 桥调用次数停在 1），连续失败计数 `=== 0`；随后再发生 4 次超时**不**转 `paused`（证明 blocked 没进计数）
  - 三个错误码互不串台：超时不能回 `E_RENDER_FAILED`，失败不能回 `E_RENDER_TIMEOUT`，blocked 不能回前两者（四处用例交叉断言 `body.code` 精确值）
  - 连续失败阈值取自常量：`CONSECUTIVE_FAILURE_LIMIT === 5` 由 import 得到，断言名含 `consecutive limit from constant`
  - 失败时 `dispose()` 仍被调用（`created === disposed`，不留悬挂窗口，`spec.md:107`）

#### TC-B1-08 只绑回环 + endpoint/token 只经 env 注入 + 渲染层拿不到（边界）

- 覆盖：R-09、R-32（F-3 / V-3a）
- 批次：B1｜类型：边界｜判据来源：派生（§3.1「只经环境变量交给 sidecar，不落盘、不进日志、不下发渲染层」`index.md:119`，PRD 无对应 V 判据，需开发确认）
- 前置：TC-B1-01/02 通过；`apps/pc/src/main/crawler/supervisor.ts:116`「const env = {」已支持 `deps.env` 透传
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/render-bridge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-08'`
  4. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'spawn env has render endpoint','token not in renderer files'`
- 预期：桥只监听 `127.0.0.1`；supervisor spawn sidecar 的 env 里带 `KEEPER_RENDER_ENDPOINT` 与 `KEEPER_RENDER_TOKEN`；这两个值不出现在任何渲染层文件里。
- 判据：
  - 断言名含 `spawn env has render endpoint`：用 fake `spawn`（`supervisor.ts:23`「spawn?: (cmd: string, args: string[], env: Record<string, string>) => ChildProcess」）捕获 env，断言含 `KEEPER_RENDER_ENDPOINT`（`http://127.0.0.1:<port>` 形态）与 `KEEPER_RENDER_TOKEN`，且 endpoint 主机是 `127.0.0.1`
  - endpoint 里的 port 与桥实际 `address().port` 一致（不是硬编码常量）
  - 断言名含 `token not in renderer files`：在 `apps/pc/src/renderer/**/*.js` 与 `*.html` 里检索当前 token 明文命中 = 0；同时检索 `KEEPER_RENDER_TOKEN` 命中 = 0（渲染层不该知道这个变量名）
  - 边界：桥不监听 `0.0.0.0`——用 `server.address().address` 断言，不用配置字符串自证
  - token 不落盘：桥启动后 `apps/pc` 下的临时目录新增文件数 = 0（或断言没有任何写文件调用）

---

### 3.3 B2 明细（TC-B2-01 .. TC-B2-05）

> 本批测试文件：`apps/crawler/test/validate-browser.test.ts`（**待建**）。前置改动：`apps/crawler/src/engine/browser.ts` **待建**；`apps/crawler/src/http/types.ts:48`「export interface EngineDeps {」需增渲染注入点（如 `render?: RenderLike`）；`apps/crawler/test/support.ts:42`「export interface HarnessOptions {」需同步增一个字段，否则 fake 桥进不来。

#### TC-B2-01 `browser` 配方干跑回 200，含 `fields` 与 `normalized`，不再 415

- 覆盖：R-17、R-18、R-19、R-20（F-4 / V-4）
- 批次：B2｜类型：正例｜判据来源：直引（V-4 全部断言名 `index.md:190`）
- 前置：`validate-browser.test.ts` **待建**；fake 桥返回 `demo-code.md:119-127` 的 `normalized` 与 `:110-118` 的 `fields`；现状 `apps/crawler/src/http/routes/validate.ts:57`「return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装，请改用 http')」必须被删
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/validate-browser.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'TC-B2-01'`
  4. `Select-String -Path ..\crawler\src\http\routes\validate.ts -Pattern 'E_UNSUPPORTED'`
- 预期：`status === 200`、`body.error === undefined`、`fields.directors.count === 1`、`normalized.cast[0]` 的演员与角色都对；v2 配方（`engine.type = 'browser'`、`entry.detail`）直接干跑成功。
- 判据：
  - `res.status === 200`；`res.body.error === undefined`（不含 `E_UNSUPPORTED`）
  - `res.body.fields.directors.count === 1`；`res.body.fields.cast.count === 5`；`res.body.fields.cast.sample.length <= 3`
  - `res.body.normalized.cast[0].actor === '蒂姆·罗宾斯'`、`res.body.normalized.cast[0].character === '安迪·杜佛兰'`
  - `res.body.normalized.characters['蒂姆·罗宾斯'] === '安迪·杜佛兰'`；`res.body.normalized.directors[0].name === '弗兰克·德拉邦特'`、`role === 'director'`
  - v1 既有键全部仍在：`ok` / `itemCount` / `samples` / `selectorErrors` / `fieldErrors` / `recipeErrors` / `draftId` 七个 key 都能取到（`index.md:86`「`samples≤5` 等既有键不变」）
  - 步骤 4 命中 = 0（两处 415 的文案从 `validate.ts` 消失；`jobs.ts` 的同款见 TC-B2-02）
  - 干跑不落库：`crawl_result` / `crawl_job` / `subtitle_job` 三表行数前后不变

#### TC-B2-02 `KEEPER_BROWSER_ENGINE=0` 回到 415 `E_UNSUPPORTED`（干跑与建任务都回）

- 覆盖：R-17（F-4 / V-4）
- 批次：B2｜类型：负例｜判据来源：直引（§4 B2 回滚列「环境变量 `KEEPER_BROWSER_ENGINE=0` 时回到 415」`index.md:159`）
- 前置：TC-B2-01 通过；`apps/crawler/src/http/routes/jobs.ts:89`「if (recipe.engine === 'browser') return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装')」的 415 分支改成受开关控制而非无条件
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/validate-browser.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'TC-B2-02'`
  4. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'browser off returns 415'`
- 预期：开关为 `0` 时 `POST /sources/validate` 与 `POST /jobs` 对 `browser` 配方都回 415 + `E_UNSUPPORTED`；开关打开（默认）时两者都不回 415。
- 判据：
  - 断言名含 `browser off returns 415`：`KEEPER_BROWSER_ENGINE='0'` → 干跑 `status === 415`、`body.error === 'E_UNSUPPORTED'`；建任务同样 `415`
  - 默认（不设变量）→ 干跑 `status === 200`（`body.error === undefined`），建任务不再 415
  - `KEEPER_BROWSER_ENGINE='1'` 与未设行为一致
  - 开关关闭时 **http 引擎不受影响**：同一份 harness 下 http 配方干跑仍 200（回滚不误伤）
  - 收尾删除该环境变量（`try/finally`），测试名含 `restores env`

#### TC-B2-03 16s 慢样本与排队样本都不被判超时：干跑上限 = `wait.timeoutMs + queuedMs + 5000`（边界）

- 覆盖：R-16、R-33（F-4 / V-4）
- 批次：B2｜类型：边界｜判据来源：直引（V-4「另注入 fake 桥延迟 16s 的样本，断言 `res.body.ok === true`（干跑上限已按 `wait.timeoutMs` 放大）」`index.md:190`；spec S-16 定死公式与 `queuedMs` 来源：`spec.md:109`「干跑上限 = `wait.timeoutMs + queuedMs + 5000`（`queuedMs` 取桥响应；未拿到时按 0），16s 慢样本与排队样本都返回 `ok:true`；桥自身仍按 `wait.timeoutMs` 判渲染超时」）
- 前置：TC-B2-01 通过；现状 `apps/crawler/src/engine/runner.ts:25`「export const DRY_RUN_TIMEOUT_MS = 15000」固定 15s，比配方 20s 短（`index.md:210`）；harness 已可注入 `dryRunTimeoutMs`（`apps/crawler/test/support.ts:46`「dryRunTimeoutMs?: number」）；fake 桥需能（a）延迟 N ms 后成功、（b）在响应体里回 `queuedMs: X`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/validate-browser.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'TC-B2-03'`
  4. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'slow sample not timeout','queuedMs counted in budget','timeout budget formula'`
- 预期：16s 慢样本仍 `ok:true`；`queuedMs` 不为 0 的排队样本也 `ok:true`（排队时间被加进预算，不被当成渲染超时）；干跑预算按 `wait.timeoutMs + queuedMs + 5000` 算，桥自身仍只按 `wait.timeoutMs` 判超时。
- 判据：
  - 断言名含 `slow sample not timeout`：注入「耗时 16000ms」的桥（用可控 Promise + 注入的 `setTimeout` 立即 resolve），`queuedMs: 0` → `res.body.ok === true`，`res.body.timedOut !== true`
  - 断言名含 `queuedMs counted in budget`：注入「排队 8000ms + 渲染 16000ms」的桥（响应 `queuedMs: 8000`）→ `res.body.ok === true`；同样样本在 `queuedMs` 被忽略（预算只按 `wait + 5000 = 25000` < 24000 的理论下界被压到刚好不够）的对照组里必须 `ok:false` 或 `timedOut === true`，两条一起证明排队时间**确实**被计入
  - 断言名含 `timeout budget formula`：实现导出的预算函数（建议名 `dryRunTimeoutFor(recipe, queuedMs)`）满足 `dryRunTimeoutFor(browserRecipeWithWait20000, 0) === 25000`、`dryRunTimeoutFor(..., 8000) === 33000`
  - `wait.timeoutMs = 5000` + `queuedMs = 0` 时预算 = `5000 + 0 + 5000 = 10000`（按 spec 公式，不再用 20s 单页上限兜底；桥自身的 20s 上限只管单次渲染，见 spec §3.1）
  - `wait.timeoutMs = 30000` 时预算 = `35000`（配方更长就按配方）；`queuedMs` 未拿到（`undefined`）时按 0 计，断言 `dryRunTimeoutFor(..., undefined) === 25000`
  - 桥自身超时口径不变：fake 桥在 `wait.timeoutMs` 到点即回 `E_RENDER_TIMEOUT`，**不会**因为干跑预算更大而多等（断言桥侧 `timeoutMs` 参数等于配方值，不被打架成预算值）
  - 反例判别力：把预算强行设成 15000 时该用例必须红（用例内提供 `dryRunTimeoutMs: 15000` 的对照断言：`res.body.ok === false` 或 `timedOut === true`）
  - http 引擎路径预算不变（v1 无 `wait` / 无 `queuedMs` 时仍按原上限），断言名含 `http budget unchanged`

#### TC-B2-04 `fields` 每键必现：没取到给 `value:null` 且在 `fieldErrors` 补 `keyPath`（边界）

- 覆盖：R-19（F-4 / V-4）
- 批次：B2｜类型：边界｜判据来源：派生（`demo-code.md:132` 给了约定，PRD V-4 只点名三个字段的值，需开发确认）
- 前置：TC-B2-01 通过；fake 桥返回的 `normalized` 里故意让 `episodes` 为 `null`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/validate-browser.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'TC-B2-04'`
  4. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'fields all keys present','missing field has keyPath'`
- 预期：配方里声明的每个字段在 `fields` 里都有一个键；取不到的是 `{value: null}` 而不是键缺席；`fieldErrors` 里有一条带 `keyPath` 的说明。
- 判据：
  - 断言名含 `fields all keys present`：`Object.keys(res.body.fields).sort()` 等于配方 `fields` 的键集合（`title` / `year` / `poster` / `rating` / `genres` / `releaseDates` / `durationMinutes` / `episodes` / `firstAirDate` / `episodeMinutes` / `imdb` / `screenwriters` / `countries` / `languages` / `directors` / `cast` / `characters`）
  - `episodes` 未取到 → `res.body.fields.episodes.value === null`；`genres` 取到列表 → `typeof count === 'number'` 且 `sample.length <= 3`
  - 断言名含 `missing field has keyPath`：`res.body.fieldErrors` 里存在一项，其 `keyPath === 'fields.episodes'`（或 message 内含该串）
  - `ok` 的口径沿用 v1：`itemCount > 0` 且 `selectorErrors` / `fieldErrors` 都空才算 `ok:true`；本例有 `fieldErrors` → 断言 `res.body.ok === false`（`demo-code.md:134`）
  - 边界：`characters` 这种映射型字段取到 0 条时给 `{value: {}}` 或 `{value: null}`，二选一但必须与 `directors` 的列表型形态区分开（断言 `typeof` 不同）

#### TC-B2-05 桥回超时 / 挑战页时干跑给可读原因，不吞错、不写库（负例）

- 覆盖：R-26（F-4 / V-4 失败面）
- 批次：B2｜类型：负例｜判据来源：派生（`demo-code.md:174-175` 的 sidecar 处置列 + `index.md:207` 的「结果标 `pending` 并给出原因」，PRD V 判据未写干跑侧形态，需开发确认）
- 前置：TC-B2-01/03 通过；fake 桥可切换返回 `{ok:false, code:'E_RENDER_TIMEOUT'}` 与 `{ok:false, code:'E_RENDER_BLOCKED'}`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/validate-browser.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'TC-B2-05'`
  4. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'dry run surfaces render code','dry run writes nothing on failure'`
- 预期：干跑仍是 HTTP 200 + `ok:false`，原因里带桥的错误码；不出现 415，也不把失败包装成 500。
- 判据：
  - 断言名含 `dry run surfaces render code`：`status === 200`、`body.ok === false`；`JSON.stringify(body).includes('E_RENDER_TIMEOUT') === true`（超时样本）与 `includes('E_RENDER_BLOCKED') === true`（挑战样本）
  - 两种失败都不出现 `E_UNSUPPORTED`（断言 `JSON.stringify(body).includes('E_UNSUPPORTED') === false`）
  - 断言名含 `dry run writes nothing on failure`：`crawl_result` / `crawl_job` / `subtitle_job` 三表行数不变；`crawl_meta` 行数不变
  - 失败时仍给 `fields`（全 `null` 或空）与 `normalized`（空对象或最小体），页面据此能画出「未取到」而不是白屏
  - 失败时 `draftId` 不签发（`body.draftId === undefined`），避免拿失败结论去建任务

---

### 3.4 B3 明细（TC-B3-01 .. TC-B3-09）

> 本批测试文件：`apps/crawler/test/job-detail.test.ts`（V-5、V-5b，**待建**）、`apps/pc/test/crawler-confirm.test.ts`（V-5c 与合并写回，**待建**）。V-6 的 3 条人工用例挂在 B3 之后、只在**上线前**执行（`index.md:176`「V-6（上线前抽检，不作 B3 出口）」），**不计入 B3 出口**。
> 全部走预置 HTML 快照 + fake 桥，离线可判（`index.md:160`「用例全绿（V-5 / V-5b / V-5c，走预置 HTML 快照 + fake 桥，离线可判）」）。

#### TC-B3-01 详情任务产出 1 条结果，`payload_json` 是整份 `normalized`

- 覆盖：R-21、R-22（F-5 / V-5）
- 批次：B3｜类型：正例｜判据来源：直引（V-5 全部断言 `index.md:191`；Q-6「1 个入口 URL = 1 条结果」`index.md:22`）
- 前置：`job-detail.test.ts` **待建**；`apps/crawler/src/job/scheduler.ts:76`「const url = pageUrl(deps.entryUrl, deps.recipe.list.url, cp)」要长出详情分支；`apps/crawler/src/job/scheduler.ts:48`「.run(randomUUID(), jobId, url, JSON.stringify({ title, year }), now)」要改成存整份 `normalized`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/job-detail.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\job-detail.test.ts -Pattern 'TC-B3-01'`
  4. `Select-String -Path .\test\job-detail.test.ts -Pattern 'detail job total items one','payload is full normalized'`
- 预期：一个详情任务跑完只有 1 条 `crawl_result`，`total_items === 1`，payload 里导演 / 演员 / 角色映射都在。
- 判据：
  - 断言名含 `detail job total items one`：`crawl_job.total_items === 1`；`SELECT count(*) FROM crawl_result WHERE job_id = ?` 为 `1`（V-5 原文）
  - 断言名含 `payload is full normalized`：`payload.directors.length === 1`、`payload.cast.length === 5`、`payload.characters['蒂姆·罗宾斯'] === '安迪·杜佛兰'`（V-5 原文三条）
  - payload 是对象不是字符串套壳：`typeof payload === 'object'` 且 `payload.directors[0].name === '弗兰克·德拉邦特'`
  - 任务表不加列：`PRAGMA table_info(crawl_job)` 的列集合与 B2 前一致（`index.md:160`「任务表不加列，可回 B2」）
  - 任务终态是 `done`；`done_items === 1`
  - 边界：详情任务的 `samples` / 分页字段不参与（`pagination` 在 v2 配方里缺席时不得报错）

#### TC-B3-02 `GET /results` 返回 `directors` 与 `cast` 两个数组（V-5b）

- 覆盖：R-23（F-5 / V-5b）
- 批次：B3｜类型：正例｜判据来源：直引（V-5b「断言 `GET /results` 返回项含 `directors` 与 `cast` 两个数组」`index.md:192`）
- 前置：TC-B3-01 通过；现状 `apps/crawler/src/http/routes/results.ts:37`「title: payload.title,」与 `:38`「year: payload.year,」只回两字段
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/job-detail.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\job-detail.test.ts -Pattern 'TC-B3-02'`
  4. `Select-String -Path .\test\job-detail.test.ts -Pattern 'results vm has directors and cast'`
- 预期：待确认列表项里 `directors` / `cast` 都是数组（空也是数组不是 `undefined`），并且原有字段一个不少。
- 判据：
  - 断言名含 `results vm has directors and cast`：`items[0].directors` 是数组且 `length === 1`；`items[0].cast` 是数组且 `length === 5`
  - 原有字段仍在：`id` / `jobId` / `sourceUrl` / `title` / `year` / `confidence` / `matchStatus` / `matchedIpId` / `createdAt` / `willOverwrite` 十一个键都能取到
  - `willOverwrite` 仍只有两项 `['title','year']`（`apps/crawler/src/http/routes/results.ts:20`「export const OVERWRITE_FIELDS = ['title', 'year'] as const」；口径见 §6 第 5 条）
  - 默认筛选未变：不带 `status` 参数时 `total` 只统计 `pending` + `matched`（`results.ts:18` 的 `DEFAULT_STATUSES`）
  - 边界：payload 里没有 `directors` 的旧结果（P5 产物）→ `items[i].directors` 是 `[]` 而不是 `undefined`，页面对旧数据不崩

#### TC-B3-03 待确认页把演员名与「导演」标签渲染出来（V-5c）

- 覆盖：R-24（F-5 / V-5c）
- 批次：B3｜类型：正例｜判据来源：直引（V-5c「断言待确认表格行内出现至少 1 位演员名与「导演」标签」`index.md:193`）
- 前置：`apps/pc/test/crawler-confirm.test.ts` **待建**；页面文件读取范式现成：`apps/pc/test/crawler-pages.test.ts:7`「const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')」；现状 `crawler.js:157` 的结果行只有标题 / 年份 / 置信度，**没有**导演与演员
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-confirm.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-confirm.test.ts -Pattern 'TC-B3-03'`
  4. `Select-String -Path ..\pc\src\renderer\pages\crawler\crawler.js -Pattern 'directors','cast'`
- 预期：待确认页的结果行渲染出「导演」标签与至少一位演员名；演员与角色成对出现（`演员 · 角色`）。
- 判据：
  - 断言名含 `pending row shows actors`：把 `crawler.js` 作为文本读入，断言其模板里引用了 `row.directors` 与 `row.cast`（`assert.match(js, /row\.directors/)` 与 `/row\.cast/`），且结果行模板里出现「导演」字样
  - 行内至少 1 位演员名：用 1 条固定的假 `items` 数据（`cast: [{actor:'蒂姆·罗宾斯', character:'安迪·杜佛兰'}]`）跑页面渲染函数（若无导出，则断言模板里对 `cast` 的 `map` 输出 `${actor}`），断言渲染结果字符串含 `蒂姆·罗宾斯`
  - 角色也渲染：渲染结果含 `安迪·杜佛兰`（`index.md:99`「待确认列表能看到导演/演员/角色」）
  - 步骤 4 两处命中 ≥ 1（证明不是只在测试里拼字符串）
  - 边界：`cast` 为空数组时行内显示占位（如「—」）而不是 `undefined`；断言渲染结果不含 `undefined`

#### TC-B3-04 确认合并后 `library_ip.title` 更新且 `dataVersion` +1（边界）

- 覆盖：R-25（F-5 / V-6 的机判部分）
- 批次：B3｜类型：边界｜判据来源：直引（V-6「确认合并后资源库页标题为 `肖申克的救赎` / `九门` 且 `dataVersion` 增加」`index.md:194`；Q-4「只写 `title`/`year`」`index.md:20`）
- 前置：TC-B3-01/02 通过；`apps/pc/src/main/library/merge.ts:85`「const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')」已存在；分片版本键在 `apps/pc/src/main/library/shards.ts:86`「const previousVersion = Number(readMetaValue(db, 'dataVersion:library') ?? '0')」
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-confirm.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-confirm.test.ts -Pattern 'TC-B3-04'`
  4. `Select-String -Path .\test\crawler-confirm.test.ts -Pattern 'merge updates title and bumps version'`
- 预期：一次确认合并后 `library_ip.title` 变成抓取值、`year` 同步、`dataVersion:library` 恰好 +1；只写两列，其它列不动。
- 判据：
  - 断言名含 `merge updates title and bumps version`：合并后 `SELECT title, year FROM library_ip WHERE id = ?` 得到 `('肖申克的救赎', 1994)`；`dataVersion:library` 合并前 `n` → 合并后 `n + 1`
  - 只写两列：合并前后 `kind` / `content_type` / `shard` / `id` 不变（`apps/pc/src/main/db/migrations/library.ts:25`「  title        TEXT NOT NULL,」、`:26`「  year         INTEGER,」是唯一被改的两列）
  - 分片 `ip_node` 仍四列 `id/kind/title/year`（`apps/pc/src/main/library/shards.ts:44`「const ipNode = db.prepare('SELECT id, kind, title, year FROM library_ip ORDER BY id').all()」）
  - 同内容二次合并不再涨版本（沿用 P5 的 `shards.ts` 幂等逻辑）；断言 `dataVersion` 停在 `n + 1`
  - 边界：`library_ip` 里没有该 `id` 时合并失败回退（`merge.ts:89` 的 `target_missing`），断言 `ok === false` 且 `dataVersion` 不变

#### TC-B3-05 渲染超时 → 该条结果标 `pending` 并留原因，不写 `failed`、不重试（负例）

- 覆盖：R-26、R-22（F-5 / V-5 失败面）
- 批次：B3｜类型：负例｜判据来源：派生（`demo-code.md:174`「该条结果标 `pending` 并留原因；不重试」+ `index.md:207`，PRD V-5 只判正常路径，需开发确认）
- 前置：TC-B3-01 通过；fake 桥可返回 `{ok:false, code:'E_RENDER_TIMEOUT'}`，并记录调用次数
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/job-detail.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\job-detail.test.ts -Pattern 'TC-B3-05'`
  4. `Select-String -Path .\test\job-detail.test.ts -Pattern 'timeout result stays pending','no retry on render failure'`
- 预期：任务不整体 `failed`，结果条仍是 `pending` 且带可读原因；桥只被调用 1 次。
- 判据：
  - 断言名含 `timeout result stays pending`：`crawl_result.match_status === 'pending'`；原因落在 payload 或 `crawl_job.error`（实现二选一，用例断言「二者之一含 `E_RENDER_TIMEOUT`」）
  - `crawl_job.state` 不是 `failed`（允许 `done` 或 `paused`；若连续失败达阈值转 `paused`，须与 `apps/crawler/src/job/scheduler.ts:10` 的常量一致）
  - 断言名含 `no retry on render failure`：fake 桥调用次数 = 1（无自动重试）
  - 结果不静默变成「成功空值」：payload 里 `title` 不得为 `''` 且同时 `match_status === 'confirmed'`（防「看似成功、实际空值」，`index.md:203`）
  - 边界：挑战页（`E_RENDER_BLOCKED`）走同一断言组，且任务行给「站点要求人工验证」类文案

#### TC-B3-06 剧集入口：`episodes=30` 进 payload，`total_items` 仍 1（边界）

- 覆盖：R-21、R-22（F-5 / V-5）
- 批次：B3｜类型：边界｜判据来源：派生（PRD V-5 只给电影样本断言，剧集样本按 `demo-code.md:184-194` 的对照表补，需开发确认）
- 前置：TC-B3-01 通过；快照取自 `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-run-series.json`（`:49`「    "episodes": 30,」、`:62-65` 两位导演、`:66-72` 五位演员）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/job-detail.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\job-detail.test.ts -Pattern 'TC-B3-06'`
  4. `Select-String -Path .\test\job-detail.test.ts -Pattern 'series payload keeps episodes'`
- 预期：剧集 payload 带 `episodes=30`、`directors.length=2`、`cast.length=5`，任务仍只 1 条结果（详情页不分页）。
- 判据：
  - 断言名含 `series payload keeps episodes`：`payload.episodes === 30`、`payload.directors.length === 2`、`payload.cast.length === 5`
  - `payload.title === '九门'`、`payload.year === 2026`
  - 任务 `total_items === 1`，`crawl_result` 1 条（与 TC-B3-01 同口径，防止剧集被当成列表跑）
  - payload 里目标类型是仓内枚举值（`TVSeries`），不得出现 spike 原件的小写 `episode`（`index.md:232` 的差异登记）
  - 边界：`episodes` 为 `null` 的电影与 `30` 的剧集走同一段代码，断言两者都不会因 `episodes` 缺失/存在抛错

#### TC-B3-07【人工】电影 URL：干跑字段 → 建任务 → 待确认 → 确认合并 → 资源库页，共 4 张截图

- 覆盖：R-31（F-6 / V-6）
- 批次：B3（执行窗口：上线前，**不作 B3 出口**）｜类型：人工（正例向）｜判据来源：直引（V-6「电影 URL 走…共 4 张截图」`index.md:194`）
- 前置：B0–B4 全绿；本机装好 Electron 应用；用户已自行导入豆瓣配方（Q-5「不入仓，只带 `example.com` 示例」`index.md:21`）；对照基线 `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-run-movie.json`
- 步骤：人工执行，不出命令。
  1. 打开应用 → 抓取页 → 新建抓取 → 选豆瓣配方 → 入口填 `https://movie.douban.com/subject/1292052/`
  2. 点「干跑」→ 截图 `TC-B3-07-1-dryrun.png`（要看到字段面板里 `directors` / `cast` 有值）
  3. 提交建任务 → 任务跑完截图 `TC-B3-07-2-job.png`
  4. 切「待确认」Tab → 截图 `TC-B3-07-3-pending.png`（要看到演员名与「导演」标签）
  5. 确认 → 回到资源库页 → 截图 `TC-B3-07-4-library.png`（要看到标题 `肖申克的救赎`、年份 1994）
- 预期：4 张截图逐张与基线关键值一致；每张都能看到「有值」，不是空面板。
- 判据（人工）：
  - `TC-B3-07-1-dryrun.png` 里 `year=1994`、`directors` 1 条、`cast` 5 条（对照 `recipe-run-movie.json` 与 `demo-code.md:187`「\| `year` \| 1994 \| 2026 \|」、`:191`「\| `directors.length` \| 1 \| 2 \|」）
  - `TC-B3-07-3-pending.png` 行内至少 1 位演员名 + 「导演」标签
  - `TC-B3-07-4-library.png` 标题为 `肖申克的救赎`，且与合并前对比 `dataVersion` 增加（在 `meta.json` 里读 `dataVersion:library`，`apps/pc/src/main/library/shards.ts:146`「setMetaValue(db, `dataVersion:library`, String(version))」）
  - 4 张截图全部留档，缺一张即判「未执行」（不是「通过」）

#### TC-B3-08【人工】剧集 URL：只截 1 张干跑字段，对照剧集期望基线

- 覆盖：R-31（F-6 / V-6）
- 批次：B3（执行窗口：上线前，**不作 B3 出口**）｜类型：人工（负例向）｜判据来源：直引（V-6「再对剧集 URL 只截 1 张干跑字段」「剧集 `episodes=30`、`directors.length=2`」`index.md:194`）
- 前置：TC-B3-07 通过；对照基线 `recipe-run-series.expect.json` **待建**（B0 另存，`index.md:232`；现状不存在，见 §0 基线第 26 行）；原件 `recipe-run-series.json` 保留 spike 原值（`target: "episode"`）
- 步骤：人工执行，不出命令。
  1. 抓取页 → 新建抓取 → 同一配方 → 入口填 `https://movie.douban.com/subject/26811535/`
  2. 点「干跑」→ 截图 `TC-B3-08-1-dryrun-series.png`
  3. 把干跑字段面板的关键值抄进 `TC-B3-08-values.txt`（`title` / `year` / `episodes` / `directors.length` / `cast.length` / 目标类型）
- 预期：`episodes=30`、`directors.length=2`、`cast.length=5`、目标类型是 `TVSeries`（不是 spike 原件的 `episode`）。
- 判据（人工）：
  - 截图与 `TC-B3-08-values.txt` 的关键值与 `recipe-run-series.expect.json` 一致；该文件未建时本用例判「阻塞」（不得判通过）
  - `episodes` 显示 30（对照 `recipe-run-series.json:49`「    "episodes": 30,」）
  - 目标类型显示 `TVSeries` 而非 `episode`（差异登记见 PRD §7 遗留 3，`index.md:232`）
  - 剧集只截 1 张（干跑），不建任务、不合并 —— 多做算越界（§4 第 2 条）

#### TC-B3-09【人工】抽检遇到挑战页：记录 `sec.` 域与阻塞文案，不得显示「0 条成功」

- 覆盖：R-31（F-6 / V-6）
- 批次：B3（执行窗口：上线前，**不作 B3 出口**）｜类型：人工（边界向）｜判据来源：派生（`index.md:203` 风险对策与 `demo-code.md:175` 的文案约定，PRD 未写成 V 判据，需开发确认）
- 前置：TC-B3-07 执行时恰好命中挑战页（或在宿主 `hosts` 里把 `movie.douban.com` 指到不可达地址后重试）
- 步骤：人工执行，不出命令。
  1. 复跑 TC-B3-07 第 2 步；若命中挑战页，截图 `TC-B3-09-1-blocked.png`
  2. 抄下页面上的错误文案与「最终 URL」到 `TC-B3-09-blocked.txt`
  3. 关掉「新建抓取」再打开，确认没有留下半条任务
- 预期：界面明确说「站点要求人工验证」类原因，且 `finalUrl` 落在 `sec.` 域；不出现「干跑通过 · 0 条」这种误导文案。
- 判据（人工）：
  - `TC-B3-09-blocked.txt` 里记录的最终 URL 以 `https://sec.` 开头
  - 界面文案不是「成功」与「0 条」的组合（`index.md:203`「看似成功、实际空值」是本条要防的错）
  - 没有自动重试：连续观察 30 秒，任务行不出现第 2 次尝试
  - 未生成 `crawl_result` 行（列表里不多出一条空标题）
  - 若本次抽检**未**遇到挑战页：本用例判「未触发」，写清「本次抽检无挑战页，挑战页路径由 TC-B1-05 覆盖」，不得判「通过」

---

### 3.5 B4 明细（TC-B4-01 .. TC-B4-08）

> 本批测试文件：`apps/pc/test/recipes-page.test.ts`（**已存在**，V-7 的 v2 用例追加到该文件；`apps/pc/test/recipes-page.test.ts:17`「const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')」），以及 F-8 的门禁用例（追加到同一文件或新建 `apps/pc/test/release-gate.test.ts`）。

#### TC-B4-01 配方库页存在 v2 字段面板容器，试跑成功渲染 `directors` 与 `cast` 两行

- 覆盖：R-27（F-7 / V-7）
- 批次：B4｜类型：正例｜判据来源：直引（V-7「断言页面存在 v2 字段面板容器、试跑成功时渲染 `directors` 与 `cast` 两行」`index.md:195`）
- 前置：`apps/pc/src/renderer/pages/recipes/{index.html,recipes.js}` 已存在；现状 `recipes.js:116`「el('parse-samples').textContent = `样本 ${(body.samples ?? []).length} 条`」只有样本条数、`recipes.js:143` 只有样本列表，**无字段面板**
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/recipes-page.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'TC-B4-01'`
  4. `Select-String -Path ..\pc\src\renderer\pages\recipes\recipes.js -Pattern 'directors','cast'`
- 预期：`index.html` 里有 v2 字段面板容器；试跑成功后 `recipes.js` 把 `directors` 与 `cast` 各渲染成一行（值来自 `body.fields`）。
- 判据：
  - 断言名含 `v2 field panel container`：`index.html` 含一个面板容器节点（`data-fields` 或 `id` 含 `fields` 的区块），断言 `assert.ok(html.includes('data-fields') || /id="[^"]*fields/.test(html))`
  - 断言名含 `trial renders directors and cast`：`recipes.js` 里出现对 `body.fields.directors` 与 `body.fields.cast` 的读取（对两者各 `assert.match(js, /fields\.directors/)`、`/fields\.cast/`）
  - 试跑入口仍走 `/api/crawler/validate`（`recipes.js` 既有实现，不新增第二条接口；断言 `js` 里 `validate` 出现次数 ≥ 现有次数）
  - 保存按钮的可用性仍由校验结论驱动（P5 既有：`recipes.js:85` 的 `setSaveState`）；断言试跑失败时保存仍禁用
  - 步骤 4 两处命中 ≥ 1

#### TC-B4-02 试跑失败时字段面板逐字段给原因，不显示「通过」（负例）

- 覆盖：R-27（F-7 / V-7 失败面）
- 批次：B4｜类型：负例｜判据来源：派生（V-7 只写成功路径，失败渲染按 `demo-code.md:132` 的 `fieldErrors` 约定补，需开发确认）
- 前置：TC-B4-01 通过；`recipes.js` 已在试跑回调里拿到 `body.fieldErrors`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/recipes-page.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'TC-B4-02'`
  4. `Select-String -Path ..\pc\src\renderer\pages\recipes\recipes.js -Pattern 'fieldErrors'`
- 预期：`fieldErrors` 逐条渲染成「字段名 + 原因」，面板不出现「通过」字样，也不显示空的导演 / 演员行。
- 判据：
  - 断言名含 `trial shows field errors`：`recipes.js` 里 `fieldErrors` 被读取并渲染（`assert.match(js, /fieldErrors/)`）
  - 失败态不出现成功文案：对失败分支的模板字符串断言不含「试跑通过」（用固定假 body 跑渲染或断言分支互斥：`ok === false` 时走的是错误分支）
  - 失败时字段面板不显示 `directors` / `cast` 的值行（空值给占位，不渲染成「导演：undefined」）；断言渲染结果不含 `undefined`
  - 失败时保存按钮禁用（沿用 P5 既有 `setSaveState`，断言失败分支调用它）
  - 步骤 4 命中 ≥ 1

#### TC-B4-03 `.json` 导入 v2 配方仍走同一校验，旧拒绝行为不回归（边界）

- 覆盖：R-28（F-7 / V-7）
- 批次：B4｜类型：边界｜判据来源：直引（§4 B4「粘贴/导入 v2 配方、试跑字段面板、`.json` 导入校验」`index.md:161`）
- 前置：TC-B4-01 通过；P5 已有断言不得破：`apps/pc/test/recipes-page.test.ts:52`「test('P5.1 TC-B4-06 import rejects oversize and non-utf8', () => {」、`:87`「test('P5.1 TC-B4-07 save disabled on invalid, id readonly when editing', () => {」
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/recipes-page.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'TC-B4-03'`
  4. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'json import keeps v2 fields'`
- 预期：v2 配方的 `.json` 导入不丢 `entry` / `transforms` / `sources`；> 256 KB 与非 UTF-8 仍被拒。
- 判据：
  - 断言名含 `json import keeps v2 fields`：把 `demo-code.md:10-74` 的 v2 全文写成 `.json` 临时文件导入 → 通过校验，且回读的配方对象里 `entry.detail.url`、`fields.title.transforms.length === 2`、`fields.directors.sources.length === 2` 都在
  - 旧拒绝行为逐条仍绿：超 256 KB 拒、非 UTF-8 拒、多文档拒（`apps/pc/test/recipes-page.test.ts:45` 的 P5 用例不改动且通过）
  - `id` 冲突时 `-copy` 只试一次仍有效（P5 既有断言不得破）
  - 边界：只有 `entry`、没有 `list` 的 v2 配方在导入侧不被判「缺 list」（与 TC-B0-01 的口径一致）
  - 步骤 2 末值 = `0`

#### TC-B4-04 v1 配方不显示空字段面板（降级为旧样本列表）（负例）

- 覆盖：R-27、R-28（F-7 / V-7）
- 批次：B4｜类型：负例｜判据来源：派生（PRD 未写 v1 配方在 v2 面板下的降级形态，按「v1 零改动照跑」（`index.md:19`）推出，需开发确认）
- 前置：TC-B4-01/02 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/recipes-page.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'TC-B4-04'`
  4. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'v1 recipe falls back to samples'`
- 预期：v1 配方试跑后仍按旧形态显示「样本 N 条 + 样本列表」，不出现空白的字段面板，也不报错。
- 判据：
  - 断言名含 `v1 recipe falls back to samples`：v1 配方试跑返回不含 `fields` 时，页面走旧分支（`parse-samples` / `trial-samples` 有值）
  - 字段面板在有 `fields` 时显示、没有时隐藏（断言 `recipes.js` 里有该条件判断，例如 `if (body.fields)`）
  - 不出现「字段面板全 null」这种误导展示：无 `fields` 时断言面板容器不被填充
  - 既有七个模板 / 四个内置模板在配方库清单里仍能试跑（不因 v2 面板报错）
  - 步骤 2 末值 = `0`

#### TC-B4-05 crawler 包全量 `node --test` 末行 `# fail 0`（V-8 正例向）

- 覆盖：R-29（F-8 / V-8）
- 批次：B4｜类型：正例｜判据来源：直引（V-8「`cd apps\crawler; node --test` → 末行 `# fail 0`」`index.md:196`）
- 前置：B0–B3 的用例文件都已在 `apps/crawler/test` 下；现状 17 个 `.test.ts`（PRD `index.md:34`「`crawler_test_files=17`」），B0–B3 后应新增 5 个（`recipe-v2` / `normalize` / `validate-browser` / `job-detail` 及相关辅助）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe-v2.test.ts -Pattern 'TC-B0-01'`
  4. `Select-String -Path .\test\validate-browser.test.ts -Pattern 'TC-B2-01'`
- 预期：全量用例跑完末行 `# fail 0`，退出码 0；v1 旧用例（`recipe.test.ts` / `validate.test.ts` / `jobs-run.test.ts` / 字幕五个文件）一个都没被删。
- 判据：
  - 步骤 2 末值 = `0`，输出末行含 `# fail 0`，且 `# pass` 数 ≥ 改造前（不许靠删旧用例换绿）
  - 旧用例文件仍在：`recipe.test.ts`、`validate.test.ts`、`sources.test.ts`、`jobs-run.test.ts`、`confirm.test.ts`、`subtitle-score.test.ts` 六个文件 `Test-Path` 为真
  - 步骤 3/4 各命中 ≥ 1（新用例确实在跑）
  - 无 `# skipped` 增长（跳过不算通过）
  - 边界：`KEEPER_RECIPE_V2` / `KEEPER_BROWSER_ENGINE` 都不设时全绿（默认态）

#### TC-B4-06 pc 包全量 `node --test` 末行 `# fail 0`（V-8 正例向）

- 覆盖：R-29（F-8 / V-8）
- 批次：B4｜类型：正例｜判据来源：直引（V-8「`cd apps\pc; node --test` → 末行 `# fail 0`」`index.md:196`）
- 前置：TC-B4-05 通过；`apps/pc/test` 已有 `crawler-pages.test.ts` / `recipes-page.test.ts` / `crawler-merge.test.ts` / `crawler-supervisor.test.ts` 等（§0 基线第 25 行）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test; $LASTEXITCODE`
  3. `Select-String -Path .\test\render-bridge.test.ts -Pattern 'TC-B1-01'`
  4. `Select-String -Path .\test\crawler-confirm.test.ts -Pattern 'TC-B3-03'`
- 预期：pc 包全量末行 `# fail 0`；B1/B3 新用例在跑；P5 的页面与合并用例全绿。
- 判据：
  - 步骤 2 末值 = `0`，输出末行含 `# fail 0`
  - P5 用例仍绿：`crawler-pages.test.ts` 的 `P5 TC-B4-01..04`、`recipes-page.test.ts` 的 `P5.1 TC-B4-05..08`、`crawler-merge.test.ts` 的 `P5 TC-B2-08..11` 在同一轮输出里都出现且无 fail
  - 步骤 3/4 各命中 ≥ 1
  - 页面用例不引入 DOM 依赖（`apps/pc/package.json:7-11` 的 devDependencies 未新增 jsdom 之类；断言 `package.json` 里 devDeps 键集合不变）
  - 边界：`node --test` 在无 Electron 运行时下也能跑完（B1 全部 fake `Renderer`）

#### TC-B4-07 全量用例的判别力：故意造红必须非 0，且旧用例名可检索（V-8 负例向）

- 覆盖：R-29（F-8 / V-8）
- 批次：B4｜类型：负例｜判据来源：派生（V-8 只要求「末行 `# fail 0`」，本席补「造红必须红」的判别力检验，防止用空文件骗绿，需开发确认）
- 前置：TC-B4-05/06 通过；执行人可在临时副本上改动（**不改仓库 tracked 文件**，或改后立刻复原并由执行人确认）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe.test.ts -Pattern "test\("`
  4. `Select-String -Path .\test\validate.test.ts -Pattern "test\("`
- 预期：在任一新增用例里把一条 `assert.equal` 改成必然失败的断言后，全量退出码非 0；原件恢复后回 0。旧用例条数不减少。
- 判据：
  - 造红后步骤 2 末值 ≠ `0` 且输出含 `# fail 1`（或更多）；复原后回 `0` 且 `# fail 0`
  - 步骤 3/4 的 `test(` 命中数 ≥ P5 交付时数量（用例被删会让命中数下降；数量以 P5 末次全绿时的输出为准，不抄本文件数字）
  - 每个新增用例标题都以 `P5.1 ` 开头，可被 `Select-String -Pattern '^test\(.P5\.1 TC-B'` 批量命中，命中数 = 本文件 TC 总数中落在 crawler/pc 的自动化条目数（人工 3 条不计）
  - 越界词扫描：在新增测试文件里检索 `playwright|puppeteer|library_person|library_credit|字幕|android|douban.com` 命中 = 0（`index.md:104-111` 的非目标）
  - 边界：`# fail 0` 但 `# skipped > 0` 时判**不通过**（跳过不能顶替通过）

#### TC-B4-08 仓库根 `pnpm check` 末行 `check 全部通过`（V-9 边界向）

- 覆盖：R-30（F-8 / V-9）
- 批次：B4｜类型：边界｜判据来源：直引（V-9「`pnpm check` → 末行 `check 全部通过`」`index.md:197`；`tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」）
- 前置：TC-B4-05/06 通过；若本轮改了 `packages/protocol/src/errors.json` 等生成源，必须先 `pnpm gen` 并提交生成物（`tools/dev/src/check.mjs:14` 的 `gen-diff` 会拦）
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm check; $LASTEXITCODE`
  3. `Select-String -Path .\docs\prds\20261224123941-p5-1-crawler-render\testcase.md -Pattern 'check 全部通过'`
- 预期：五个子步骤（typecheck / gen-dirty / gen / gen-diff / test）全过，末行是 `check 全部通过`，退出码 0。
- 判据：
  - 步骤 2 末值 = `0`，输出末行**精确等于** `check 全部通过`（不接受「我本地跑过了」作为通过依据）
  - 输出里五行 `[check] <step> -> …` 全出现且无 `失败，退出码` 字样
  - 边界：故意在生成源里改一行而不跑 `pnpm gen` 时，`gen-diff` 必须非 0（用临时改动 + 复原，执行人确认）；复原后回绿
  - 边界：`gen-dirty` 与 `gen-diff` 两处都没被跳过（输出里不得出现 `[check] gen-dirty 跳过` / `[check] gen-diff 跳过`，`check.mjs:26` 的跳过分支只在生成物未纳入版本控制时触发）
  - 本轮新增的两个环境变量开关（`KEEPER_RECIPE_V2` / `KEEPER_BROWSER_ENGINE`）不参与 check，未设时全绿

---

## 4 不测项清单（出现即越界用例）

| # | 不测项 | 依据（Q 编号 / PRD 非目标锚） |
|---|---|---|
| 1 | AI 生成配方（任何「自动写配方」流程与判据） | PRD 非目标「不做 AI 生成配方」`index.md:105`；§5.1 无对应 F |
| 2 | 批量「列表页 → 逐个详情页」两级抓取（队列、去重、页数上限） | PRD 非目标「不做「列表页 → 逐个详情页」批量抓取…留 P5.2」`index.md:104`；本文件只测 1 URL = 1 条（TC-B3-01/06） |
| 3 | 演员区「更多…」点击展开（只取首屏 5 位） | PRD 非目标「不做演员区「更多…」点击展开（假设：只取首屏 5 位，spike 已验）」`index.md:108`；`cast` 的 `drop: '更多'` 只测配置生效（TC-B0-03） |
| 4 | 海报 / 剧照下载与转码（`poster` 只保留 URL） | PRD 非目标「不下载海报/剧照（假设：`poster` 只保留 URL，落盘与转码归 v2）」`index.md:106` |
| 5 | 人物关系入库（写 `library_person` / `library_credit`） | Q-4 裁 A「本轮合并写回范围：只写 `title`/`year`」`index.md:20`；`apps/pc/src/main/library/people.ts:58`「export function addCredit(」本轮不接（`index.md:46`） |
| 6 | 登录、验证码与人机校验处理（遇到挑战页只报可读错误并停） | PRD 非目标「不做登录、验证码与人机校验处理（假设：遇到挑战页就报可读错误并停，不重试）」`index.md:109`；TC-B1-05 只判 `E_RENDER_BLOCKED`，不测绕过 |
| 7 | 真实站点配方入仓（豆瓣配方只作文档附件） | Q-5 裁 A「不入仓，只带 `example.com` 示例；豆瓣配方作为文档附件由用户自行导入」`index.md:21`；TC-B3-07 前置写「用户已自行导入」 |
| 8 | 字幕链路（provider / 配额 / 打分 / 落盘 / 绑定） | PRD 非目标「不动 Android、字幕链路、设置页七组与诊断包」`index.md:111`；V-8 只做「不回归」的全量跑，不出字幕新用例 |
| 9 | Android 侧任何改动（抓取展示、播放、媒体库） | PRD 适用范围「不含 Android 侧」`index.md:7`；`index.md:111` |
| 10 | 设置页七组、诊断包、分发打包 | PRD 非目标「不动…设置页七组与诊断包」`index.md:111` |
| 11 | 渲染层直接持有桥 endpoint / token | §3.1「不落盘、不进日志、不下发渲染层」`index.md:119`；TC-B1-08 只判「拿不到」，不测「怎么下发」 |
| 12 | 桥的配额 / 限速 / 多窗口池 / 批量渲染 | §3.1「并发队列长度 1，单页上限 20s」`index.md:121` 是上限不是特性；PRD 无 F 覆盖 |
| 13 | `normalize` 之后的新表 / 新列（如 `crawl_item`） | Q-6 裁 A「1 个入口 URL = 1 条结果，复用 `crawl_result`」`index.md:22`；TC-B3-01 明判「任务表不加列」 |
| 14 | 剧集/电影之外的六种目标类型（Season / Episode / Music / Album / Audiobook）的归一行为 | PRD 只给 `Movie` / `TVSeries` 两型的 auto 判据（`index.md:23`、`:185`）；其余类型只判「枚举内合法」（TC-B0-06） |
| 15 | 站点 robots / ToS 合规判定 | 无机器判据（`index.md:21` 只写「不入仓」），本文件不出用例 |

---

## 5 覆盖账

### 5.1 功能点 → 用例数（N=3 核对，逐条列编号）

| F 编号 | 覆盖 TC | 合计 | 正例 | 负例 | 边界 |
|---|---|---|---|---|---|
| F-1 | TC-B0-01、TC-B0-02、TC-B0-03、TC-B0-04、TC-B0-05 | 5 | 1 | 2 | 2 |
| F-2 | TC-B0-06、TC-B0-07、TC-B0-08、TC-B0-09 | 4 | 2 | 1 | 1 |
| F-3 | TC-B1-01、TC-B1-02、TC-B1-03、TC-B1-04、TC-B1-05、TC-B1-06、TC-B1-07、TC-B1-08 | 8 | 1 | 4 | 3 |
| F-4 | TC-B2-01、TC-B2-02、TC-B2-03、TC-B2-04、TC-B2-05 | 5 | 1 | 2 | 2 |
| F-5 | TC-B3-01、TC-B3-02、TC-B3-03、TC-B3-04、TC-B3-05、TC-B3-06 | 6 | 3 | 1 | 2 |
| F-6 | TC-B3-07、TC-B3-08、TC-B3-09 | 3 | 1（人工） | 1（人工） | 1（人工） |
| F-7 | TC-B4-01、TC-B4-02、TC-B4-03、TC-B4-04 | 4 | 1 | 2 | 1 |
| F-8 | TC-B4-05、TC-B4-06、TC-B4-07、TC-B4-08 | 4 | 2 | 1 | 1 |
| 合计 | 逐行相加 | 39 | 12 | 14 | 13 |

自证：

1. 每个 F 的条数都在 3–8 之间（最少 3 条：F-6；其余 4–8 条），满足 N=3。
2. 「负例 + 边界 ≥ 正例」逐 F 成立：F-1 `4 ≥ 1`、F-2 `2 ≥ 2`、F-3 `7 ≥ 1`、F-4 `4 ≥ 1`、F-5 `3 ≥ 3`、F-6 `2 ≥ 1`、F-7 `3 ≥ 1`、F-8 `2 ≥ 2`；全局 `14 + 13 = 27 ≥ 12`。
3. 七项裁定全部落到用例：Q-1 → TC-B1-01..06（渲染桥放主进程、fake Renderer 可注入）；Q-2 → TC-B2-01/04（抽取脚本由 sidecar 下发，sidecar 只拿 JSON）；Q-3 → TC-B0-01、TC-B0-05；Q-4 → TC-B3-04（只写两列）、§4 第 5 条；Q-5 → §4 第 7 条 + TC-B3-07 前置；Q-6 → TC-B3-01、TC-B3-06；Q-7 → TC-B0-06/07/08/09。
4. 两个回滚开关都落到用例：`KEEPER_RECIPE_V2=0` → TC-B0-05；`KEEPER_BROWSER_ENGINE=0` → TC-B2-02。
5. V-9 无 F 收口（PRD `index.md:171-178` 八行都映射到 V-1..V-8），本席挂在 F-8 的 TC-B4-08，差异记 §6 第 1 条。

### 5.2 批次入口检查表

| 批次 | 必须全绿的用例 | 出口判据（来自 PRD §4） |
|---|---|---|
| B0 | TC-B0-01..TC-B0-09（9 条） | `recipe-v2.test.ts` 与 `normalize.test.ts` 末行均 `# fail 0`；v1 示例与四模板全绿；`targetOf` 两型判对；回显不丢字段 |
| B1 | TC-B1-01..TC-B1-08（8 条） | `render-bridge.test.ts` 末行 `# fail 0`；401 / 超时 / 挑战页 / 并发 1 四条判据各自可观察；不真起窗口 |
| B2 | TC-B2-01..TC-B2-05（5 条） | browser 干跑 200 且含 `fields` / `normalized`；两处 415 消失；慢样本不误判超时 |
| B3 | TC-B3-01..TC-B3-06（6 条，**不含** TC-B3-07..09） | 1 URL = 1 条结果；payload 整份 normalized；`/results` 带 `directors`/`cast`；待确认页渲染演员；合并后 `title` 变且 `dataVersion +1` |
| B4 | TC-B4-01..TC-B4-08（8 条） | 配方库页字段面板与试跑；两个包全量 `# fail 0`；`pnpm check` 末行 `check 全部通过` |

出口三条（PRD §4 的「出口判据」列）：**B0** → TC-B0-01/03/06/07；**B1** → TC-B1-02/03/05/06；**B2** → TC-B2-01/02/03；**B3** → TC-B3-01/02/03（`TC-B3-07..09` 是上线前抽检，**不是** B3 出口）；**B4** → TC-B4-05/06/08。

### 5.3 人工项与门禁项清单（谁看 / 看什么 / 留什么证据）

| # | TC | 执行人 | 看什么 | 证据 |
|---|---|---|---|---|
| A-01 | TC-B3-07 | QA（有 PC 桌面环境 + 已导入豆瓣配方） | 电影 URL 四步：干跑字段面板有值、任务跑完、待确认行有演员与「导演」、资源库页标题 `肖申克的救赎` / 1994 | `TC-B3-07-1-dryrun.png`、`-2-job.png`、`-3-pending.png`、`-4-library.png` |
| A-02 | TC-B3-08 | QA | 剧集 URL 干跑字段：`episodes=30`、`directors.length=2`、目标类型 `TVSeries` | `TC-B3-08-1-dryrun-series.png`、`TC-B3-08-values.txt`（对照 `recipe-run-series.expect.json`，该文件待建） |
| A-03 | TC-B3-09 | QA | 抽检命中挑战页时的最终 URL 与文案；不得出现「成功 · 0 条」；无自动重试 | `TC-B3-09-1-blocked.png`、`TC-B3-09-blocked.txt` |
| G-01 | TC-B4-05 | 执行人（任一开发） | crawler 包 `node --test` 末行与退出码；旧用例文件仍在 | 终端全文粘贴 + `TC-B4-05-exit.txt`（含 `# fail 0`） |
| G-02 | TC-B4-06 | 执行人 | pc 包 `node --test` 末行与退出码；P5 页面与合并用例仍绿 | 终端全文粘贴 + `TC-B4-06-exit.txt` |
| G-03 | TC-B4-07 | 执行人 | 造红必须非 0；新增用例标题以 `P5.1 ` 开头可批量命中；越界词命中 0 | 一次造红 / 复原的两段日志 + `Select-String` 计数输出 |
| G-04 | TC-B4-08 | 执行人 | `pnpm check` 末行与退出码；五个子步骤无跳过、无失败 | 终端全文粘贴 + `check-exit.txt`（含 `check 全部通过` 那一行） |

共 3 条人工判（TC-B3-07..09）与 4 条门禁判（TC-B4-05..08）；其余 32 条主判据为 `node --test` 自动化（B0 9 + B1 8 + B2 5 + B3 6 + B4 4）。

---

## 6 问题项（交 PRD 侧定，本席不裁决）

| # | 问题 | 影响 | 建议 |
|---|---|---|---|
| 1 | **V-9 没有 F 收口**：PRD §5.1 的 F-1..F-8 八行只映射到 V-1..V-8（`index.md:171-178`），V-9（全量门）不在任何 F 行里 | 覆盖账无法按 F 归位；若按字面执行，V-9 无 F 可挂 | PRD 在 F-8 行补「V-8、V-9」，或新增 F-9「交付门」；本席暂挂 F-8 的 TC-B4-08，待 PRD 侧确认 |
| 2 | **V-6 的剧集对照基线尚不存在**：V-6 判据要求对照 `recipe-run-series.expect.json`（`index.md:194`），但该文件现状 0 命中（§0 基线第 26 行），PRD §7 遗留 3 自述「B0 建」（`index.md:232`） | 人工抽检 TC-B3-08 在 B0 前阻塞；若 B0 忘建，V-6 只能对原件比对，而原件的 `target` 是 `episode`（`recipe-run-series.json:3`），必错 | B0 的第一个提交就把 expect 文件与「差在哪三处（`target` / 大小写 / 新增字段）」写清；TC-B3-08 已按「文件不存在即判阻塞」写 |
| 3 | **V-3b「窗口被释放」的观测点**：PRD 说超时要释放窗口（`index.md:187`、`:205`），但 `apps/pc` 的测试跑在 `node --test` 下没有 Electron 运行时（`apps/pc/package.json:20`），`webContents.stop()` 无法直接观测 | 「窗口泄漏」这个最关键的风险面只能靠间接证据 | **已裁（见 spec S-10 / S-14）**：`Renderer` 接口定为 `load` / `eval` / `dispose`，且每个 `/render` 新建窗口并在 `finally` 销毁（`spec.md:103`、`spec.md:107`）；观测点改为 fake 的 `created` / `disposed` 计数，TC-B1-01 判 `disposed === created`、TC-B1-03 判超时 `dispose` 一次。原「补 `stop`」建议作废 |
| 4 | **桥失败时 sidecar 到底回什么码未进 V 判据**：V-4 只说「不再出现 415」（`index.md:190`），`demo-code.md:165` 说业务错误一律 200 + `ok:false`，两者可以同时成立但也可被读成「桥失败 → 非 200」 | 干跑失败面的断言要么判 200、要么判 4xx，机判会分叉 | PRD 在 V-4 补一句「桥业务失败仍为 HTTP 200 + `ok:false`，码在 body」；spec §3.1 已按 200 + `ok:false` 写（`spec.md:157`），本席 TC-B2-05 按此判，PRD 侧尚待回写 |
| 5 | **V-5b 未写 `willOverwrite` 口径**：V-5b 只要求「含 `directors` 与 `cast` 两个数组」（`index.md:192`），没说 `willOverwrite` 是否仍只两项；Q-4 只写合并范围（`index.md:20`） | 有人会把 `directors`/`cast` 加进 `willOverwrite`，让页面承诺「会覆盖演员」，而 Q-4 明确不入库 | 沿用 P5 口径：`willOverwrite` 恒为 `['title','year']`（`apps/crawler/src/http/routes/results.ts:20`）；spec S-24 已同口径（`spec.md:117`），TC-B3-02 按此判，PRD 侧尚待回写 |
| 6 | **两个回滚开关不在任何 V 判据里**：`KEEPER_RECIPE_V2=0`（`index.md:157`）与 `KEEPER_BROWSER_ENGINE=0`（`index.md:159`）只写在 §4 回滚列 | 回滚手段无验收项，真出事时无人验证「开关是否真的回旧行为」 | PRD 把两个开关名与语义补进 V-1 / V-4，或单列一条 V；spec §3.2 已把两开关列为数据面事实（`spec.md:200`），但 V 判据仍缺；本席已给 TC-B0-05 / TC-B2-02 作派生判据 |
| 7 | **TC 编号跨期重名**：`apps/crawler/test/smoke.test.ts:5` 已用 `TC-B0-03`、`apps/pc/test/crawler-pages.test.ts:20` 已用 `P5 TC-B4-01` 等；本文件沿用 `TC-Bx-yy` 必然与 P3/P4/P5 撞号 | `Select-String -Pattern 'TC-B0-03'` 全仓检索会串台，门禁无法证明「本条跑了」 | 本文件已用「`P5.1 ` 前缀 + 文件名 + TC ID」三重条件（§0 第 3 行）；建议 spec 固化「测试标题必须 `P5.1 TC-Bx-yy` 开头」 |
| 8 | **`episodes` 为字符串时的 auto 判定未定**：Q-7 只说 `episodes > 0`（`index.md:23`），没写 `'30'` 这种字符串算不算；spike 的 `raw` 是数字（`recipe-run-series.json:49`）但渲染后的 JSON 可能带引号 | 判错会把剧集判成电影，正是 Q-7 要修的错 | PRD 定一句「非数值一律按 0 处理」（本席 TC-B0-09 按此判），否则开发各自 `Number()` 会不一致 |
| 9 | **B3 出口与 V-6 的边界只写在 F-6 备注里**：`index.md:176`「V-6（上线前抽检，不作 B3 出口）」与 §4 B3 出口列「用例全绿（V-5 / V-5b / V-5c）」是一致的，但 V-6 本身又含「合并后 `dataVersion` 增加」这类**可机判**内容 | 有人会拿 V-6 当 B3 出口，或用 V-6 的机判部分替代 TC-B3-04 | PRD 把 V-6 的可机判部分（`title` 更新、`dataVersion +1`）下放到 V-5 系列，V-6 只留「真实站点 4+1 张截图」；本席已拆成 TC-B3-04（机判）+ TC-B3-07..09（人工） |

上述 9 条本席只记录，不裁决；第 3 条**已裁并消解**（spec S-10 / S-14：`dispose` 接口 + 每请求新建销毁，旧的「补 `stop`」建议作废）；第 4、5 条 spec 已同口径（`spec.md:157`、`spec.md:117`）但仍需 PRD 回写；第 6、8 条已在用例里按「派生判据」落地（开关/取值口径确认后即可去掉派生标记）；第 1、2、7、9 条仍需 PRD 侧回写或执行期确认。

---

## 7 计数与自检

### 7.1 可复跑计数（命令由执行人跑，本席不执行任何命令）

在本目录 `d:\Seed\video-keeper\docs\prds\20261224123941-p5-1-crawler-render` 下：

```powershell
(Select-String -Path .\testcase.md -Pattern '^\| R-\d').Count                        # 期望 33
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count                         # 期望 39
(Select-String -Path .\testcase.md -Pattern '^\| V-').Count                          # 期望 14
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：正例').Count              # 期望 11
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：负例').Count              # 期望 13
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：边界').Count              # 期望 12
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：人工').Count              # 期望 3
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：直引').Count          # 期望 26
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：派生').Count          # 期望 13
```

计数口径说明：

1. 「类型：正例」等字样只出现在 §3 明细的 `- 批次：…｜类型：…｜判据来源：…` 行，用 `^- 批次：` 锚行首不会把本节命令自身数进去。
2. `^\| TC-` 只数 §3.0 总览表（明细标题是 `#### TC-…`，不进该正则），期望 39。
3. `^\| R-\d` 数 §1 的 R 表（期望 33）；`^\| V-` 数 §2 的 V 表（期望 14，V-3a..V-3d 四行分开）。
4. 三向折算：`正例 12 = 11 + 人工 1`、`负例 14 = 13 + 人工 1`、`边界 13 = 12 + 人工 1`，合计 39（人工 3 条各占一格，见 §3.0 表下说明）。

另两条「现状」计数（在仓库根 `d:\Seed\video-keeper` 下跑，B0 之前应为 0）：

```powershell
(Select-String -Path .\apps\crawler\src -Include *.ts -Recurse -Pattern 'entry\.detail|scopeList|transforms').Count   # 现状 0，B0/B2 之后应 > 0
(Select-String -Path .\apps\pc\src\main\crawler -Include *.ts -Recurse -Pattern 'E_RENDER_TIMEOUT|KEEPER_RENDER').Count # 现状 0，B1 之后应 > 0
```

### 7.2 自检结论

1. V-1..V-9（含 V-3a..V-3d）在 §2 是否齐全：齐全（14 行逐条对应 `index.md:184-197`）；33 个 R 全部被至少一个 V 收口，无幽灵行、无游离 R。
2. 每个 F 是否 ≥ 3 条：是（最少 3 条：F-6；最多 8 条：F-3），逐条列在 §5.1。
3. 负例 + 边界是否 ≥ 正例：全局 `14 + 13 = 27 ≥ 12`；逐 F 成立（最紧为 F-2 与 F-8 的 2 正 = 2，F-5 的 3 正 = 3）。
4. 每条 R 是否带 ≥ 2 项依据锚且跨 ≥ 2 个文件：是。§1 每行都是「F + V + PRD 小节 + `index.md` 原文 + 参考件/代码 `path:line`」，多数另带代码锚（`schema.ts:41`、`runner.ts:146`、`scheduler.ts:48`、`results.ts:37`、`merge.ts:85`、`shards.ts:44`、`crawler.js:157`、`recipes.js:116`），故每行至少跨「PRD + 代码/参考件」两文件。
5. 七项裁定是否全部落到用例：是，映射见 §5.1 自证第 3 条；两个回滚开关见自证第 4 条。
6. 用例是否可执行：39 条里 32 条主判据为 `node --test` 自动化（时间类全部注入超时、SQLite 用 `node:sqlite` 不用外部 CLI、渲染全部 fake `Renderer`），3 条人工写明谁看 / 看什么 / 留哪几张截图 / 对照哪份 JSON，4 条门禁只认退出码与末行。
7. 前置是否写成真实仓库状态：是。§0 基线 26 行逐条给锚（`validate.ts:57`、`jobs.ts:89`、`schema.ts:41`、`runner.ts:25/45/146/210`、`scheduler.ts:48/76`、`results.ts:20/37`、`merge.ts:85`、`shards.ts:44`、`crawler.js:157`、`recipes.js:116/143`、`validate.ts:34`、`supervisor.ts:116`、`window.ts:18`、`server.ts:19/172`、`scheduler.ts:10`、`support.ts:42-47`、`types.ts:48`），未把渲染桥、`browser` 引擎、`recipe/normalize.ts`、字段面板、`recipe-run-series.expect.json` 任何一项写成「已存在」。

---

## 附录 A 术语表（中文解释，必填非空）

| 术语 | 中文解释 |
|---|---|
| R（需求点） | 本席从 PRD 折出的最小可测需求单元，每条能追到 F 编号、V 编号、PRD 小节，并另带参考件或代码 `path:line` |
| TC（测试用例） | 一条可独立执行、有明确期望输出的验证动作；本文件每条都含覆盖 / 前置 / 步骤 / 预期 / 判据五要素 |
| 正例 | 在合法输入与正常环境下，验证功能按 PRD 正面要求成立 |
| 负例 | 在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过 |
| 边界 | 处于正常与异常分界的取值或状态（`episodes` 0/1、超时 16s/20s、`script` 64KB、并发 1、v2 开关 0/1） |
| 人工 | 无法机判、必须人眼对照的用例（本文件仅 V-6 的 3 条）；要求写明谁看、看什么、留什么证据 |
| 门禁 | 只认命令退出码与末行输出的用例（V-8 / V-9 的 4 条），不接受「我本地跑过了」 |
| 直引 | 判据直接来自 PRD 明文（V 判据、F 描述原话、§3.1 做法、已裁的 Q-1..Q-7），不改写含义 |
| 派生 | PRD 未明写细节，由本席按 PRD 意图 + `demo-code.md` 契约补出的可机判形态，需开发确认 |
| F / V | F 为 PRD §5.1 的功能编号（F-1..F-8）；V 为 PRD §5.2 的验收判据编号（V-1..V-9，其中 V-3 拆 a–d） |
| 机判 | 用命令或测试名 + 期望输出自动判定的方式，区别于「人看着像对的」 |
| 配方（recipe） | 用 YAML/JSON 描述「一个站点怎么抓」的东西：引擎、入口、字段选择器、归一化目标、限速 |
| 配方 v1 | 只描述「列表页 + 分页 + 单值字段」的旧形态：`engine` 是字符串、`list` 必填、字段只有 `from/selector/path/type/attr` |
| 配方 v2 | v1 的超集（Q-3）：新增 `engine.wait`、`entry.detail`、`transforms`、`sources`、`scopeList+where`、`label` 取数、`normalize.target: auto` |
| `entry.detail` | v2 的详情入口，值可含 `{{url}}`；任务把用户填的 URL 代进去。与 v1 的 `list` 互斥 |
| `wait.selector` | 「页面渲染完成」的判据：选择器出现即认为可以执行抽取脚本；超时即失败 |
| `wait.timeoutMs` | 等渲染上限（示例 20000ms）；干跑预算要按它放大，否则慢站会先被干跑掐断 |
| `transforms` | 字段值的后处理链，按数组顺序串行；只支持 `removePattern:<正则>`、`takeBeforeLatin`、`takeLatin`、`stripPrefix:<前缀>` 四种 |
| `sources` | 一个字段的多个来源，按顺序合并（前者优先）；用于「正文标签有，列表块里也有」的场景 |
| `unique` | 合并后去重（保持首次出现顺序） |
| `drop` | 合并后剔除等于该值的项（用来把「更多…」这类噪声去掉） |
| `scopeList` + `where` | 按列表块逐项取，用 `contains` / `notContains` / `startsWith` 过滤；是把「演员」与「导演」分开的关键 |
| `key` / `value` | 生成「演员 → 角色」映射：`key` 取文本做键，`value` 取同块的另一个字段 |
| `normalize.target` | 抓到的条目要映射成项目里的哪种类型（`Movie` / `TVSeries` / … 七型）；写 `auto` 时按字段推断 |
| `targetOf(raw, explicit?)` | B0 在 `recipe/normalize.ts` 新增的判定函数：`episodes > 0` → `TVSeries`，否则 `Movie`；`explicit` 给了就用它（显式优先） |
| 渲染桥（render bridge） | 主进程里的内部 HTTP 服务：sidecar 把「URL + 等待选择器 + 抽取脚本」交给它，它在隐藏窗口里加载页面、执行脚本、只回 JSON |
| `Renderer` | 渲染桥的可注入接口（`load` / `eval` / `finalUrl` / `title`，建议补 `stop`）；生产实现用 Electron `BrowserWindow`，测试注入 fake |
| 一次性 token | 桥启动时生成的随机凭证，只经环境变量交给 sidecar；进程重启即换新，旧 token 失效 |
| 并发 1 | 桥内队列长度 1：同一时刻只有一个页面在渲染，第二个请求排队等第一个结束 |
| 单页上限 | 单个页面从加载到取数的硬上限（20s），防止一个慢页面把队列占死 |
| `E_RENDER_UNAUTHORIZED` | 鉴权失败码：token 缺失或不符，HTTP 401；不重试 |
| `E_RENDER_TIMEOUT` | 渲染超时码：`wait.selector` 在 `timeoutMs` 内没出现；HTTP 200 + `ok:false`，附 `finalUrl` 与 `title` |
| `E_RENDER_BLOCKED` | 挑战页码：`finalUrl` 落在已知挑战域（如 `sec.`）或页面无正文；停止任务并提示人工验证，不重试 |
| `E_RENDER_FAILED` | 渲染失败码：导航失败、脚本抛错、窗口崩溃；计入连续失败，达 5 次转 `paused` |
| 挑战页 | 站点反爬下发的验证 / 拦截页（本处落在 `sec.douban.com`）；特征是正文里目标选择器一个都不命中 |
| `fields`（干跑） | 逐字段诊断表：每个字段键必现，有值给 `value`，列表给 `count` + `sample`（≤3），没取到给 `value:null` 并在 `fieldErrors` 补 `keyPath` |
| `normalized`（干跑） | 合并进库前的预览对象：`title` / `year` / `directors[{name,role}]` / `cast[{actor,character}]` / `characters`（演员→角色） |
| 干跑（dry run） | 用真实入口抓一次但不入库、不建任务的验证动作；响应含 `fields` 与 `normalized`，结论 10 分钟内可被 `POST /jobs` 复用 |
| 干跑上限 | 干跑的整体超时预算，公式 `wait.timeoutMs + queuedMs + 5000`（`queuedMs` 取桥响应，未拿到按 0；现状固定 15s） |
| `queuedMs` | 桥响应里新增的「在队列里等的时间」；干跑预算要把它加进去，桥自身仍只按 `wait.timeoutMs` 判渲染超时 |
| `payload_json` | `crawl_result` 里的结果正文；P5.1 起存**整份** `normalized`，不再只有 `title`/`year` |
| `toResultVM` | sidecar `/results` 的行视图转换函数；P5.1 起补 `directors` 与 `cast` |
| `library_ip` | PC 资源库的作品表，元数据只有 `title` / `year` 两列（Q-4 只覆盖这两列） |
| `dataVersion:library` | 分片版本键（`library_meta` / `meta.json`），只增不减；合并成功一次 +1，同内容再合并不涨 |
| 回滚开关 | B0 / B2 两个环境变量：`KEEPER_RECIPE_V2=0` 关 v2 解析，`KEEPER_BROWSER_ENGINE=0` 让 browser 引擎回 415 |
| 上线前抽检 | V-6 的形态：真实站点人工走一遍闭环并留截图，**不作 B3 出口**，失败不阻塞机判门 |
| 越界用例 | 断言落在 PRD 非目标或已裁范围之外的用例；出现即不计入覆盖账，见 §4 |

## 附录 B 本席自查（10 项，逐行结论）

| # | 条目 | 判定 | 原文摘句（证据） | 依据锚 |
|---|---|---|---|---|
| 1 | SDET 席卡：输入空间核对 | hit | 「输入空间枚举了合法/非法/越界三类取值」：`episodes` 缺失 / 0 / 1 / 30 / 字符串 `'30'` / -1；`wait.timeoutMs` 5000/20000/30000；`script` 64 KB 边界；token 缺失 / 错 / 空 / 重启后旧值；`from` 的 `css/attr/label` 与未知值；`where` 三操作符与未知操作符 | testcase.md TC-B0-02 判据、TC-B0-09 判据、TC-B1-01 边界、TC-B1-02 判据、TC-B2-03 判据；index.md:184-197（§5.2 全集） |
| 2 | SDET 席卡：状态与转移核对 | hit | 「`crawl_job` 状态、`match_status` 状态、桥的四条判据状态」并逐条覆盖：任务 `running → done`、`running → paused`（连续失败）、结果恒 `pending`（渲染失败）、`pending → confirmed → 合并后 `dataVersion +1`）；桥 `ok → E_RENDER_TIMEOUT → 队列继续` | testcase.md TC-B3-01 判据、TC-B3-04 判据、TC-B3-05 判据、TC-B1-03/04 判据；apps/crawler/src/job/scheduler.ts:10、apps/crawler/src/http/routes/results.ts:40 |
| 3 | SDET 席卡：失败面核对 | hit | 「在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过」：14 条负例覆盖 401、415（开关回滚）、`keyPath` 四类、`E_RENDER_TIMEOUT`、`E_RENDER_BLOCKED`、`E_RENDER_FAILED`、四模板不回归、v1 降级、造红必红 | testcase.md 附录 A「负例」行、§5.1（负例 14）；index.md:199-211（§6 风险十二条）；demo-code.md:171-178（错误码表） |
| 4 | SDET 席卡：判据来源核对 | hit | 「直引 = PRD 明文可机判；派生 = PRD 未写细节，由本席按 PRD 意图补」；26 直引 / 13 派生逐条标在明细的 `- 批次：` 行 | testcase.md §0「判据来源标注」行、§7.1 第 8–9 条；index.md:184-197、demo-code.md:77-178 |
| 5 | SDET 席卡：确定性核对 | hit | 「时间类一律注入时钟 / 注入延迟」：16s 慢样本、20s 单页上限、并发排队 20ms 延迟、造红/复原，全部用注入超时或可控 Promise，不真等 | testcase.md §0「时间类一律注入时钟 / 注入延迟」行、TC-B2-03、TC-B1-03 判据第 4 条、TC-B1-06；apps/crawler/test/support.ts:46 |
| 6 | SDET 席卡：回归资产核对 | hit | 「每个 `node --test` 用例标题必须含本文件 TC 编号，且以 `P5.1 ` 开头；跑完用 `Select-String` 命中 ≥ 1」；并给出「文件名 + TC ID」双条件以避开 P3/P4/P5 重名 | testcase.md §0「测试名必须含 TC ID」行、§6 第 7 条、TC-B4-07 判据；apps/crawler/test/smoke.test.ts:5、apps/pc/test/crawler-pages.test.ts:20 |
| 7 | SDET 席卡：判别力核对 | hit | 「造红必须非 0」与「v1 回显等价」「超时后队列继续」「同内容二次合并版本不涨」四条一起判——把「空文件骗绿」「回显丢字段」「超时卡死队列」「假合并」这类半实现挡掉 | testcase.md TC-B4-07 判据、TC-B0-03 判据、TC-B1-04 判据、TC-B3-04 判据；index.md:184、:187、:209 |
| 8 | SDET 席卡：盲点雷达核对 | hit | 「`E_RENDER_BLOCKED` 反向：正常域不得判 blocked」与「`willOverwrite` 恒只两项」「桥 token 不出现在渲染层」——正是 §6 风险表里「看似成功实际空值」「页面承诺覆盖演员」「token 泄漏」三条最容易漏的面 | testcase.md TC-B1-05 判据第 4 条、TC-B3-02 判据第 3 条、TC-B1-08 判据第 3 条；index.md:203、:206、:20 |
| 9 | SDET 席卡：覆盖账核对 | hit | 「负例 + 边界 = `14 + 13 = 27` ≥ 正例 `12`」，逐 F 也成立（最紧 2 = 1 + 1）；N=3 逐 F ≥ 3 条 | testcase.md §5.1 自证第 1–2 条、§7.1 第 4–6 条；index.md:171-178（§5.1 八个 F） |
| 10 | SDET 席卡：出题分支覆盖核对 | hit | 「V-1..V-9（含 V-3a..V-3d）在 §2 是否齐全：齐全（14 行逐条对应）」；33 个 R 全部被 V 收口，无幽灵行 | testcase.md §2 V 覆盖表、§7.2 自检第 1 条；index.md:184-197（§5.2 全表） |

- 问题项（正文）：见 §6，共 9 条，最终状态 = 需 PRD 侧回写 6 条（1 的 V-9 归属、2 的 expect 基线、4 的桥失败状态码、5 的 `willOverwrite` 口径、7 的编号策略、9 的 V-6 机判部分下放）+ 需开发确认 3 条（3 的 `Renderer.stop` 接口名、6 的两个回滚开关进 V、8 的 `episodes` 字符串口径）；本席只记录，不裁决。
- 问题项（附录）：全过、无问题。
- 术语中文解释：非空（附录 A 共 47 行，逐行中文解释无空值）。
- 越界处置：本轮**无越界动作**——只写了本文件 `docs/prds/20261224123941-p5-1-crawler-render/testcase.md`；未改 PRD（`index.md` 只读）、未改 `demo-code.md`、未改 `apps/crawler` / `apps/pc` 任何代码或测试文件、未写 `progress.md` / `gate-record.md` / `data/`、未跑任何命令（本席未授命令权限，§7.1 的计数命令交由执行人复跑）。若后续有人改写本文件以外的产物，越权清单（文件 + 改前/改后 sha256 + 是否可复原 + 命令原文）须由越权者写进其本人产物，并由另一席复算，本席不自证。
