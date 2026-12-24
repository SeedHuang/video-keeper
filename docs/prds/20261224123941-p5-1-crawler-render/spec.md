# P5.1 配方 v2 与浏览器渲染抓取 — 技术设计（spec）

> **设计档**：全量｜**N**：3
> **来源 PRD**：`docs/prds/20261224123941-p5-1-crawler-render/index.md`（已定稿，2026-12-24；Q-1..Q-7 全裁 A）
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261224123941-p5-1-crawler-render/testcase.md`（39 TC / 33 R / V-1..V-9 含 V-3a–V-3d、V-5b、V-5c 全覆盖）
> **状态**：草案（待评审）｜**创建**：2026-12-24
> **适用范围**：仓库 `d:\Seed\video-keeper`（分支 `master`）；`apps/crawler/src/{recipe,engine,job,http}`、`apps/pc/src/main/crawler`、`apps/pc/src/renderer/pages/{crawler,recipes}` 与两个包的 `test/`；不含 `apps/android`、`docs/prds/**` 设计稿改动
> **回答目标**：配方 v2 与浏览器渲染桥如何落到本仓现有代码上、按什么批次做、用什么命令机判
> **不适用**：AI 生成配方、批量「列表→逐个详情」、海报下载、人物关系入库、登录/验证码处理、真实站点配方入仓、字幕链路、Android、设置页
> **退回重做记录**：无
> **交付签名**：spec｜技术设计席｜正文基线 `e16049a`｜证据 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`（exit 0，交付门实跑回填）

---

## 1 现状与约束

只记支撑本设计的仓内事实（每条带锚），背景与根因见 PRD §1.4，不复述。

| # | 事实 | 锚（path:line + 原文子串） | 对设计的约束 |
|---|---|---|---|
| 1 | `browser` 配方干跑被硬拒 415 | `apps/crawler/src/http/routes/validate.ts:57`「return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装，请改用 http')」 | B2 必须删这条分支，改成走渲染桥 |
| 2 | 建任务同样硬拒 415 | `apps/crawler/src/http/routes/jobs.ts:89`「if (recipe.engine === 'browser') return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装')」 | 同上，且保留 `KEEPER_BROWSER_ENGINE=0` 回滚 |
| 3 | 配方 schema 只有列表形态 | `apps/crawler/src/recipe/schema.ts:41`「  list: { url: string; item: string; pagination?: RecipePagination }」 | B0 加 `entry.detail` 并与 `list` 互斥 |
| 4 | 引擎字段是字符串枚举 | `apps/crawler/src/recipe/schema.ts:6`「export const RECIPE_ENGINES = ['http', 'browser'] as const」 | B0 让 `engine` 同时收字符串与 `{type,wait}` |
| 5 | 目标类型是七型大写枚举 | `apps/crawler/src/recipe/schema.ts:3`「export const RECIPE_TARGETS = ['Movie', 'TVSeries', 'Season', 'Episode', 'Music', 'Album', 'Audiobook'] as const」 | `auto` 判定结果必须落在这个枚举里，不得产出 `movie` / `episode` |
| 6 | 选择器只认 `tag` / `.class` / `tag.class` | `apps/crawler/src/engine/runner.ts:45`「function parseSelector(selector: string): { tag: string | null; cls: string | null } {」 | 组合选择器只能交给页面内 `querySelectorAll`，不在 sidecar 自研 |
| 7 | 干跑上限固定 15s | `apps/crawler/src/engine/runner.ts:25`「export const DRY_RUN_TIMEOUT_MS = 15000」 | 比配方 `wait.timeoutMs=20000` 短，B2 改为按 `max(桥上限, wait) + 5s` |
| 8 | 干跑样本只有两字段 | `apps/crawler/src/engine/runner.ts:210`「if (samples.length < maxSamples) samples.push({ title: title.trim(), year })」 | 既有 `samples` 保留，另加 `fields` / `normalized` |
| 9 | 结果 payload 只存两字段 | `apps/crawler/src/job/scheduler.ts:48`「.run(randomUUID(), jobId, url, JSON.stringify({ title, year }), now)」 | B3 改为存整份 `normalized`，旧键保留 |
| 10 | 任务只按列表分页跑 | `apps/crawler/src/job/scheduler.ts:76`「const url = pageUrl(deps.entryUrl, deps.recipe.list.url, cp)」 | B3 加详情分支：1 个入口 URL = 1 条结果 |
| 11 | 合并覆盖字段只有两项 | `apps/crawler/src/http/routes/results.ts:20`「export const OVERWRITE_FIELDS = ['title', 'year'] as const」 | 本轮不动，Q-4 裁 A |
| 12 | 结果 VM 只回标题年份 | `apps/crawler/src/http/routes/results.ts:37`「title: payload.title,」 | B3 补 `directors` / `cast`，`willOverwrite` 仍两项 |
| 13 | 回显只写 v1 键 | `apps/crawler/src/recipe/validate.ts:34`「lines.push(\`engine: ${recipe.engine}\`)」 | B0 加 v2 回显，否则编辑保存会丢字段 |
| 14 | 主进程只做转发，无本地回环服务 | `apps/pc/src/main/crawler/supervisor.ts:160`「  async proxy(」 | 桥是新增文件，不改既有转发语义 |
| 15 | supervisor 已支持 env 透传 | `apps/pc/src/main/crawler/supervisor.ts:116`「    const env = {」 | 桥的 endpoint/token 从这里注入，不新增通道 |
| 16 | 主窗口已沙箱化 | `apps/pc/src/main/window.ts:18`「      sandbox: true,」 | 隐藏窗口沿用同款安全项 |
| 17 | pc 测试在 node 下跑，无 Electron | `apps/pc/package.json:20`「    "test": "node --test"」 | 桥必须可注入 `Renderer`，否则 B1 判据不可执行 |
| 18 | 合并只写两列并写覆盖键 | `apps/pc/src/main/library/merge.ts:85`「const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')」 | B3 复用，不改合并逻辑 |
| 19 | 待确认行只有标题/年份/置信度 | `apps/pc/src/renderer/pages/crawler/crawler.js:157`「<tr data-result=\"${escapeHtml(row.id)}\"><td>${escapeHtml(row.title ?? '—')}</td>」 | B3 加导演/演员列 |
| 20 | 配方试跑只渲染样本 | `apps/pc/src/renderer/pages/recipes/recipes.js:143`「el('trial-samples').innerHTML = samples.map((s) => \`<li>${s.title} ${s.year ?? ''}</li>\`).join('')」 | B4 加字段面板 |
| 21 | 连续失败阈值 5 | `apps/crawler/src/job/scheduler.ts:10`「export const CONSECUTIVE_FAILURE_LIMIT = 5」 | `E_RENDER_FAILED` 沿用该阈值 |
| 22 | sidecar 已有回环 + Bearer 校验范式 | `apps/crawler/src/http/server.ts:172`「if (route.auth !== false && !isAuthorized(req.headers.authorization, token)) {」 | 桥鉴权照同一形态实现 |
| 23 | spike 已验证 v2 配方形状 | `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-douban-subject.json:4`「  "engine": { "type": "browser", "wait": { "selector": "#info", "timeoutMs": 20000 } },」 | B0 schema 与 B2 引擎以该形状为准 |

**由 §1 反推出的三条硬约束**（缺任一条设计不成立）：① 浏览器只有主进程一处（第 14–17 条：sidecar 无 Electron、pc 测试在 node 下跑，故桥必须可注入渲染器）；② 抽取语义只在 sidecar 一处（第 6 条：自研选择器对不齐 `querySelectorAll`）；③ v2 是 v1 超集且可关（第 3、4、13 条：双形态、双回显、双开关）。

## 2 R 承接表

> R 编号与需求一句话与 testcase §1 同号同义；承接 TC 由 testcase §3.0 总览反查（单行 ≤3 条）。落点里「待建」= P5.1 新建，「已存在，改」= 本轮必须改。

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | v1 / v2 双形态解析；`list` 与 `entry.detail` 互斥，缺 `entry` 报 `keyPath: 'entry'` | TC-B0-01、TC-B0-02 | `apps/crawler/src/recipe/schema.ts`（已存在，改） |
| R-02 | 字段级 v2 语法白名单与逐项 `keyPath` | TC-B0-02、TC-B0-04 | `apps/crawler/src/recipe/schema.ts`（已存在，改）+ `recipe/errors.ts`（已存在，改） |
| R-03 | `sources` + `unique` + `drop` 合并去重 | TC-B0-03 | `apps/crawler/src/recipe/normalize.ts`（待建） |
| R-04 | `scopeList` + `where` + `key`/`value` | TC-B0-02 | `apps/crawler/src/recipe/normalize.ts`（待建）+ `engine/browser.ts`（待建） |
| R-05 | `auto` 判 `episodes>0 → TVSeries`，显式 target 优先 | TC-B0-06、TC-B0-07、TC-B0-08 | `apps/crawler/src/recipe/normalize.ts`（待建） |
| R-06 | `targetOf(raw, explicit?)` 落新建 `recipe/normalize.ts`，未知目标给 `keyPath` | TC-B0-06、TC-B0-09 | `apps/crawler/src/recipe/normalize.ts`（待建） |
| R-07 | `renderRecipeYaml` 补 v2 回显，解析→回显→再解析等价 | TC-B0-03 | `apps/crawler/src/recipe/validate.ts`（已存在，改） |
| R-08 | v1 零改动 + `KEEPER_RECIPE_V2=0` 回滚 | TC-B0-01、TC-B0-05 | `apps/crawler/src/recipe/schema.ts`（已存在，改）+ `recipe/validate.ts`（已存在，改） |
| R-09 | 桥绑 `127.0.0.1:0`、只 `POST /render`、endpoint/token 只经 env | TC-B1-01、TC-B1-08 | `apps/pc/src/main/crawler/render-bridge.ts`（待建）+ `crawler/supervisor.ts`（已存在，改） |
| R-10 | 桥鉴权：缺 token / 错 token 一律 401 + `E_RENDER_UNAUTHORIZED`，且不调渲染器 | TC-B1-02 | `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| R-11 | 超时回 `E_RENDER_TIMEOUT`，窗口释放、队列可继续 | TC-B1-03、TC-B1-04 | `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| R-12 | 挑战域 → `E_RENDER_BLOCKED`，停任务不重试 | TC-B1-05 | `apps/pc/src/main/crawler/render-bridge.ts`（待建）+ `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| R-13 | 并发 1：第二个请求在第一个结束后开始 | TC-B1-06 | `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| R-14 | `Renderer` 可注入；生产实现用隐藏窗口与安全项 | TC-B1-01 | `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| R-15 | `E_RENDER_FAILED` 计连续失败，达 5 次转 `paused` | TC-B1-07 | `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| R-16 | 干跑上限按 `wait.timeoutMs` 放大，16s 慢样本不判超时 | TC-B2-03 | `apps/crawler/src/engine/runner.ts`（已存在，改） |
| R-17 | 去掉两处 415；`KEEPER_BROWSER_ENGINE=0` 回滚 | TC-B2-01、TC-B2-02 | `apps/crawler/src/http/routes/validate.ts`（已存在，改）+ `routes/jobs.ts`（已存在，改） |
| R-18 | `engine/browser.ts` 白名单拼脚本，共用 normalize | TC-B2-01 | `apps/crawler/src/engine/browser.ts`（待建） |
| R-19 | 干跑 `fields` 逐字段诊断（`value` 或 `count+sample≤3`） | TC-B2-01、TC-B2-04 | `apps/crawler/src/engine/browser.ts`（待建）+ `http/routes/validate.ts`（已存在，改） |
| R-20 | 干跑 `normalized` 含 characters / directors / cast，v1 键全保留 | TC-B2-01 | `apps/crawler/src/recipe/normalize.ts`（待建） |
| R-21 | 详情任务 1 URL = 1 条，不新增表、不加列 | TC-B3-01、TC-B3-06 | `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| R-22 | `payload_json` 存整份 normalized | TC-B3-01、TC-B3-05、TC-B3-06 | `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| R-23 | `/results` 返回 `directors` 与 `cast`，筛选与 `willOverwrite` 不变 | TC-B3-02 | `apps/crawler/src/http/routes/results.ts`（已存在，改） |
| R-24 | 待确认页渲染演员名与「导演」标签 | TC-B3-03 | `apps/pc/src/renderer/pages/crawler/crawler.js`（已存在，改） |
| R-25 | 确认合并只写 title/year，`dataVersion` +1 | TC-B3-04 | `apps/pc/src/main/library/merge.ts`（已存在，复用）+ `apps/pc/test/crawler-confirm.test.ts`（待建） |
| R-26 | 渲染失败或必填字段空 → 结果 `pending` 留原因，不写 failed | TC-B2-05、TC-B3-05 | `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| R-27 | 配方库页字段面板与试跑，保存后可用于新建抓取 | TC-B4-01、TC-B4-02、TC-B4-04 | `apps/pc/src/renderer/pages/recipes/recipes.js`（已存在，改）+ `pages/recipes/index.html`（已存在，改） |
| R-28 | v2 导入校验不回归（类型/大小/编码/多文档/id 冲突） | TC-B4-03、TC-B4-04 | `apps/pc/test/recipes-page.test.ts`（已存在，扩） |
| R-29 | http 引擎、v1 配方、字幕、合并全量不回归 | TC-B4-05、TC-B4-06、TC-B4-07 | 两个包的既有测试目录（已存在） |
| R-30 | 交付门 `pnpm check` 末行 `check 全部通过` | TC-B4-08 | `tools/dev/src/check.mjs`（已存在，不改） |
| R-31 | 上线前人工抽检 4+1 张截图（不作 B3 出口） | TC-B3-07、TC-B3-08、TC-B3-09 | `docs/prds/20261224123941-p5-1-crawler-render/artifacts/`（待建） |
| R-32 | 桥 token 不外泄（env、日志、渲染层） | TC-B1-02、TC-B1-08 | `apps/pc/src/main/crawler/render-bridge.ts`（待建）+ `crawler/supervisor.ts`（已存在，改） |
| R-33 | 桥契约硬限：20s / 64KB / selector 非空 | TC-B1-03、TC-B1-04 | `apps/pc/src/main/crawler/render-bridge.ts`（待建） |

## 2.1 S 条款表（TC → 条款 → 落点）

> 条款列写施工要求；单行挂 TC ≤3 条；落点指向本轮交付物。

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-01 | `validateRecipe` 接受 `engine` 为字符串或 `{type:'browser',wait:{selector,timeoutMs}}`；`list` 与 `entry.detail` 必须恰好出现一个，都写或缺 v2 的 entry 时报 `keyPath: 'entry'` | TC-B0-01, TC-B0-02 | 落点: `apps/crawler/src/recipe/schema.ts`（已存在，改） |
| S-02 | 字段级 v2 语法按白名单校验，未知 `from` / `transforms[i]` / `pattern` / `type` 各自给对应 `keyPath`，一次收齐不短路 | TC-B0-02, TC-B0-04 | 落点: `apps/crawler/src/recipe/schema.ts`、`recipe/errors.ts`（已存在，改） |
| S-03 | `sources` 按顺序合并、`unique` 去重保序、`drop` 剔除噪声项；`type:'attr'` 与 `from:'attr'` 并存且不冲突 | TC-B0-03 | 落点: `apps/crawler/src/recipe/normalize.ts`（待建） |
| S-04 | `renderRecipeYaml` 对 v2 写出 `engine` 对象、`entry`、字段级 `transforms`/`sources`/`where`，每字段一行 flow 写法；所有字符串字节级由 `JSON.stringify` 生成（不手拼引号、反斜杠与 `#`），保证回显后再解析等价 | TC-B0-03 | 落点: `apps/crawler/src/recipe/validate.ts`（已存在，改） |
| S-05 | v1 配方与四个内置模板行为不变；`KEEPER_RECIPE_V2=0` 时 v2 分支关闭、v2 配方按旧规则报错 | TC-B0-01, TC-B0-05 | 落点: `apps/crawler/src/recipe/schema.ts`（已存在，改） |
| S-06 | `targetOf(raw, explicit?)` 显式优先；无显式时 `episodes > 0` 判 `TVSeries`，否则 `Movie`；结果必须落在七型大写枚举内 | TC-B0-06, TC-B0-07, TC-B0-08 | 落点: `apps/crawler/src/recipe/normalize.ts`（待建） |
| S-07 | 未知 `normalize.target` 报 `keyPath: 'normalize.target'`；`auto` 是合法值且不被当成未知 | TC-B0-09 | 落点: `apps/crawler/src/recipe/schema.ts`（已存在，改） |
| S-08 | 桥用 `node:http` 绑 `127.0.0.1:0`，只注册 `POST /render`，其它路径 404；endpoint 与 token 由 `start()` 返回并只写入 sidecar env | TC-B1-01 | 落点: `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| S-09 | token 缺失或不符回 HTTP 401 + `{error:'E_RENDER_UNAUTHORIZED'}`，且不调用 `renderer.load`；token 只经 `KEEPER_RENDER_TOKEN` 进 sidecar env，日志只记 `method/path/status` 不记 `Authorization` | TC-B1-02, TC-B1-08 | 落点: `apps/pc/src/main/crawler/render-bridge.ts`、`crawler/supervisor.ts`（待建 / 已存在，改） |
| S-10 | `wait.selector` 超时回 HTTP 200 + `{ok:false,code:'E_RENDER_TIMEOUT'}`，附 `finalUrl`/`title`/`queuedMs`，`finally` 里 `renderer.dispose()` 销毁本次窗口 | TC-B1-03 | 落点: `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| S-11 | 超时后队列立即接受下一个请求（用例：第一次超时后第二次正常返回） | TC-B1-04 | 落点: `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| S-12 | `finalUrl` 落在 `sec.` 域回 `{ok:false,code:'E_RENDER_BLOCKED'}`；sidecar 收到该码停任务、不重试、不写 failed | TC-B1-05 | 落点: `apps/pc/src/main/crawler/render-bridge.ts`、`apps/crawler/src/job/scheduler.ts`（已存在，改） |
| S-13 | 桥内队列长度 1：第二个请求的 `startedAt` 不早于第一个的 `endedAt` | TC-B1-06 | 落点: `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| S-14 | `createRenderBridge({ renderer })` 的 `Renderer` 只需 `load(url, wait)` / `eval(script)` / `dispose()`；每个 `/render` 新建一个隐藏窗口并在 `finally` 销毁（`show:false`、`sandbox:true`、`nodeIntegration:false`、无 preload、禁新窗口与下载），页面状态不跨请求残留 | TC-B1-01 | 落点: `apps/pc/src/main/crawler/render-bridge.ts`（待建） |
| S-15 | `E_RENDER_TIMEOUT` 与 `E_RENDER_FAILED` 进同一个连续失败计数（`CONSECUTIVE_FAILURE_LIMIT = 5`），达 5 次把任务转 `paused` 并写原因；`E_RENDER_BLOCKED` 立刻停任务、不进计数 | TC-B1-07 | 落点: `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| S-16 | 干跑上限 = `wait.timeoutMs + queuedMs + 5000`（`queuedMs` 取桥响应；未拿到时按 0），16s 慢样本与排队样本都返回 `ok:true`；桥自身仍按 `wait.timeoutMs` 判渲染超时 | TC-B2-03 | 落点: `apps/crawler/src/engine/runner.ts`（已存在，改） |
| S-17 | `browser` 配方干跑与建任务不再 415；`KEEPER_BROWSER_ENGINE=0` 时两处恢复 415 | TC-B2-01, TC-B2-02 | 落点: `apps/crawler/src/http/routes/validate.ts`、`routes/jobs.ts`（已存在，改） |
| S-18 | `compileRecipeScript(recipe)` 只拼常量骨架，选择器/标签一律 `JSON.stringify`；返回体与 http 引擎共用 `normalize` | TC-B2-01 | 落点: `apps/crawler/src/engine/browser.ts`（待建） |
| S-19 | `fields` 每个字段键必然出现：取到给 `value`，列表给 `count` + `sample`（≤3），没取到给 `value:null` 并在 `fieldErrors` 补带 `keyPath` 的原因 | TC-B2-01, TC-B2-04 | 落点: `apps/crawler/src/engine/browser.ts`、`recipe/normalize.ts`（待建） |
| S-20 | `normalized` 含 `title`/`year`/`characters`/`directors[{name,role}]`/`cast[{actor,character}]`，v1 既有键一个不删 | TC-B2-01 | 落点: `apps/crawler/src/recipe/normalize.ts`（待建） |
| S-21 | 必填字段为空或渲染失败时结果 `match_status='pending'` 且带可读原因，不写 `failed`、不自动重试 | TC-B2-05, TC-B3-05 | 落点: `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| S-22 | 详情任务把 `total_items` 置 1，只抓入口 URL 一次，产出 1 条结果 | TC-B3-01, TC-B3-06 | 落点: `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| S-23 | `crawl_result.payload_json` 写整份 `normalized`（含 characters），不裁剪、不加表列 | TC-B3-01, TC-B3-05, TC-B3-06 | 落点: `apps/crawler/src/job/scheduler.ts`（已存在，改） |
| S-24 | `/results` 每项补 `directors` 与 `cast` 两个数组；默认筛选仍 `pending,matched`，`willOverwrite` 仍 `['title','year']` | TC-B3-02 | 落点: `apps/crawler/src/http/routes/results.ts`（已存在，改） |
| S-25 | 待确认表格行内渲染至少 1 位演员名与「导演」标签，无数据时显示 `—` 不报错 | TC-B3-03 | 落点: `apps/pc/src/renderer/pages/crawler/crawler.js`（已存在，改） |
| S-26 | 确认合并仍走 `mergeConfirmed`，只写 `title`/`year`，`dataVersion:library` 前移 1 | TC-B3-04 | 落点: `apps/pc/src/main/library/merge.ts`（已存在，复用）；用例 `apps/pc/test/crawler-confirm.test.ts`（待建） |
| S-27 | 上线前抽检按 4+1 张截图留档并对照 spike 关键值，产物落 PRD `artifacts/` | TC-B3-07, TC-B3-08, TC-B3-09 | 落点: `docs/prds/20261224123941-p5-1-crawler-render/artifacts/`（待建） |
| S-28 | 配方库页粘贴/导入 v2 后试跑显示字段面板（`directors`、`cast` 两行），保存后可直接用于新建抓取 | TC-B4-01, TC-B4-02 | 落点: `apps/pc/src/renderer/pages/recipes/{index.html,recipes.js}`（已存在，改） |
| S-29 | v2 导入沿用旧校验：只收 `.yaml/.yml/.json`、>256 KB 拒、非 UTF-8 拒、多文档拒、id 冲突给覆盖/副本 | TC-B4-03, TC-B4-04 | 落点: `apps/pc/test/recipes-page.test.ts`（已存在，扩） |
| S-30 | http 引擎、v1 配方、字幕、合并的既有用例全绿，两个包 `node --test` 末行 `# fail 0` | TC-B4-05, TC-B4-06, TC-B4-07 | 落点: `apps/crawler/test`、`apps/pc/test`（已存在） |
| S-31 | 交付门 `pnpm check` 末行 `check 全部通过`、exit 0 | TC-B4-08 | 落点: `tools/dev/src/check.mjs`（已存在，不改） |
| S-32 | 桥契约硬限：单页上限 20s、`script` ≤ 64 KB、`wait.selector` 不得为空、排队时长必回 `queuedMs`；越界一律 400 | TC-B1-03, TC-B1-04 | 落点: `apps/pc/src/main/crawler/render-bridge.ts`（待建） |

## 3 技术方案

### 3.1 接口

**主进程桥**（`apps/pc/src/main/crawler/render-bridge.ts`，待建）

```ts
export interface Renderer {
  load(url: string, wait: { selector: string; timeoutMs: number }): Promise<{ finalUrl: string; title: string }>
  eval(script: string): Promise<unknown>
  dispose(): Promise<void>          // 销毁本次请求的窗口（每次 /render 新建）
}

export interface RenderBridgeOptions {
  renderer: Renderer
  token?: string                      // 缺省随机生成；只写 env
  host?: string                       // 缺省 '127.0.0.1'
  pageTimeoutMs?: number              // 缺省 20000
  scriptMaxBytes?: number             // 缺省 65536
}

export interface RenderBridge {
  endpoint: string                    // http://127.0.0.1:<port>
  token: string
  close(): Promise<void>
}

export function createRenderBridge(opts: RenderBridgeOptions): Promise<RenderBridge>
```

`POST /render` 请求 `{url, wait:{selector,timeoutMs}, script}`；成功 `{ok:true,result,finalUrl,durationMs,queuedMs}`（`queuedMs` = 在队列里等的时间）；业务失败 `{ok:false,code,message,finalUrl?,title?,queuedMs}`；鉴权失败 HTTP 401 + `{error:'E_RENDER_UNAUTHORIZED'}`。`selector` 为空、`script` 超 64 KB、`timeoutMs` 超 `pageTimeoutMs` 一律 400。每次请求新建窗口，响应发出前在 `finally` 里 `dispose()`。

**注入与接线**（`supervisor.ts`，已存在，改）：`start()` 时把 `endpoint` / `token` 写进 `doSpawn` 的 `env`（`KEEPER_RENDER_ENDPOINT` / `KEEPER_RENDER_TOKEN`，现有 `const env = {` 处，`:116`）。

**sidecar 引擎**（`apps/crawler/src/engine/browser.ts`，待建）

```ts
export interface BrowserEngineDeps {
  endpoint: string
  token: string
  fetchJson: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; text(): Promise<string> }>
}

export function compileRecipeScript(recipe: RecipeV2): string
export async function runBrowser(deps: BrowserEngineDeps, url: string, recipe: RecipeV2, timeoutMs: number): Promise<{ ok: true; raw: Record<string, unknown>; finalUrl: string; durationMs: number } | { ok: false; code: string; message: string }>

// `apps/crawler/src/engine/runner.ts`：干跑上限的唯一计算点（避免 browser ↔ runner 循环 import）
export function dryRunTimeoutFor(recipe: RecipeV2 | Recipe, queuedMs?: number): number
```

**配方层**（`recipe/schema.ts` / `normalize.ts` / `validate.ts`）

```ts
export type RecipeEngineV2 = { type: 'http' } | { type: 'browser'; wait: { selector: string; timeoutMs: number } }
export interface RecipeV2 {
  id: string; name: string
  engine: RecipeEngineV2
  entry: { detail: { url: string } }        // 与 v1 的 list 互斥
  fields: Record<string, RecipeFieldV2>
  normalize: { target: RecipeTarget | 'auto' }
  rate?: { concurrency: number; delayMs: number }
}
export function targetOf(raw: Record<string, unknown>, explicit?: RecipeTarget | 'auto'): RecipeTarget
```

`validateRecipe` 同时返回 `{ recipe: Recipe | RecipeV2 }`，`parseRecipeRow` / `canonicalRecipeJson` 以 `engine` 形态判别版本；`renderRecipeYaml` 按版本分派。

### 3.2 数据

| 项 | 变化 | 说明 |
|---|---|---|
| `crawl_job` | 不改表、不加列 | 详情任务只把 `total_items` 置 1、`done_items` 置 1 |
| `crawl_result.payload_json` | 由 `{title,year}` 扩为整份 `normalized` | 旧键保留；读侧 `parsePayload` 只取匹配用四键，不受影响 |
| `/results` 响应 | 每项加 `directors` / `cast` | `willOverwrite` 与默认筛选不变 |
| `library_ip` | 不改 | 合并仍只写 `title`/`year`（Q-4 裁 A） |
| 配方存储 | `crawl_source.recipe_json` 存 v2 规范化 JSON | `version` 语义不变；运行中任务用快照 |
| 开关 | `KEEPER_RECIPE_V2=0`、`KEEPER_BROWSER_ENGINE=0` | 只读环境变量，两处独立回滚 |

### 3.3 失败面

| 场景 | 表现 | 处理 |
|---|---|---|
| 桥 token 缺失/不符 | HTTP 401 `E_RENDER_UNAUTHORIZED` | 不调渲染器；sidecar 记 `auth` 类失败，不重试 |
| `wait.selector` 超时 | 200 + `E_RENDER_TIMEOUT` | `finally` 里销毁本次窗口；结果标 `pending` 留原因；计入连续失败（与 `E_RENDER_FAILED` 同一计数），达 5 次转 `paused` |
| 挑战域 | 200 + `E_RENDER_BLOCKED` | 立刻停该任务、提示人工验证、不重试；**不进**连续失败计数 |
| 导航失败 / 脚本抛错 | 200 + `E_RENDER_FAILED` | 计连续失败，达 5 次转 `paused` |
| 并发争用 | 第二个请求排队 | 队列长度 1，不并发起第二个窗口 |
| 必填字段为空 | 干跑 `ok:false` + `fieldErrors`；任务结果 `pending` | 不写 `failed`、不自动重试 |
| 回滚 | 桥不启动 | `KEEPER_BROWSER_ENGINE=0` 时两处恢复 415，其余链路不受影响 |
| v2 关闭 | v2 配方按 v1 规则报错 | `KEEPER_RECIPE_V2=0` 时按 v1 校验，缺 `list` 报 `list` 键路径（与 testcase TC-B0-05 同口径） |

## 4 实现批次拆分

| 批次 | Task 级条目 | 验收命令（期望 exit 0 / 指定输出） |
|---|---|---|
| B0 | T1 schema 双形态 + 字段级语法 + `keyPath`；T2 `normalize.ts`（`targetOf` + 合并/去重/作用域）；T3 `renderRecipeYaml` v2 回显；T4 `KEEPER_RECIPE_V2` 开关与 v1 回归 | `cd apps\crawler; node --test test/recipe-v2.test.ts`；`node --test test/normalize.test.ts` |
| B1 | T5 桥服务骨架（回环 + token + 401）；T6 队列与超时/挑战/失败码；T7 `Renderer` 接口与隐藏窗口实现；T8 supervisor 注入 env | `cd apps\pc; node --test test/render-bridge.test.ts` |
| B2 | T9 `engine/browser.ts` 脚本编译与桥调用；T10 干跑 `fields`/`normalized` 与超时放大；T11 去掉两处 415 + `KEEPER_BROWSER_ENGINE` | `cd apps\crawler; node --test test/validate-browser.test.ts` |
| B3 | T12 详情任务分支 + payload 全量；T13 `/results` 补字段；T14 待确认页列；T15 合并闭环用例 | `cd apps\crawler; node --test test/job-detail.test.ts`；`cd apps\pc; node --test test/crawler-confirm.test.ts` |
| B4 | T16 配方库字段面板与 v2 导入；T17 回归与交付门 | `cd apps\pc; node --test test/recipes-page.test.ts`；`cd d:\Seed\video-keeper; pnpm check` |

批次依赖：B0 → B2（引擎要吃 v2 结构）；B1 → B2（引擎要打桥）；B2 → B3（任务复用干跑的抽取）；B3 → B4。B0 与 B1 可并行。

## 5 验收判据

| V | 命令 | 期望 |
|---|---|---|
| V-1 | `cd apps\crawler; node --test test/recipe-v2.test.ts` | exit 0，`# fail 0`；断言含 `v1 sample still parses`、`missing entry keyPath entry`、`yaml roundtrip keeps transforms` |
| V-2 | `cd apps\crawler; node --test test/normalize.test.ts` | exit 0，`# fail 0`；断言含 `movie maps to Movie`、`series maps to TVSeries`、`explicit target wins`、`unknown target keyPath normalize.target` |
| V-3a | `cd apps\pc; node --test test/render-bridge.test.ts` | exit 0，`# fail 0`；断言含 `missing token returns 401`、`wrong token returns 401`、`renderer not called on 401` |
| V-3b | 同上 | exit 0；断言含 `timeout returns E_RENDER_TIMEOUT`、`queue continues after timeout` |
| V-3c | 同上 | exit 0；断言含 `challenge domain returns E_RENDER_BLOCKED` |
| V-3d | 同上 | exit 0；断言含 `second request waits for first` |
| V-4 | `cd apps\crawler; node --test test/validate-browser.test.ts` | exit 0，`# fail 0`；断言含 `browser dry run returns 200`、`no E_UNSUPPORTED`、`fields directors count 1`、`cast actor 蒂姆·罗宾斯`、`slow sample not timed out` |
| V-5 | `cd apps\crawler; node --test test/job-detail.test.ts` | exit 0，`# fail 0`；断言含 `total_items is 1`、`payload keeps characters`、`payload cast length 5` |
| V-5b | 同上 | exit 0；断言含 `results include directors and cast` |
| V-5c | `cd apps\pc; node --test test/crawler-confirm.test.ts` | exit 0；断言含 `pending row renders actor`、`pending row renders director label`、`merge updates title and dataVersion` |
| V-6 | 人工（上线前抽检）：电影 URL 4 张截图 + 剧集 URL 1 张干跑截图，落 PRD `artifacts/` | 5 张图齐；关键值与 `artifacts/spike/recipe-run-movie.json`、`recipe-run-series.expect.json` 一致（电影 `year=1994`、`directors.length=1`、`cast.length=5`；剧集 `episodes=30`、`directors.length=2`） |
| V-7 | `cd apps\pc; node --test test/recipes-page.test.ts` | exit 0；断言含 `v2 field panel exists`、`trial renders directors row`、`trial renders cast row` |
| V-8 | `cd apps\crawler; node --test`；`cd apps\pc; node --test` | 两条均 exit 0，末行 `# fail 0` |
| V-9 | `cd d:\Seed\video-keeper; pnpm check` | 末行 `check 全部通过`，exit 0 |

## 6 check 使用点表

| 命令 | 节点 | 出处 |
|---|---|---|
| `cd apps\crawler; node --test test/recipe-v2.test.ts`、`node --test test/normalize.test.ts`，exit 0 | B0 出口 | PRD §5.2 V-1、V-2；testcase §0「PC 侧测试命令（三段式）」 |
| `cd apps\pc; node --test test/render-bridge.test.ts`，exit 0 | B1 出口 | PRD §5.2 V-3a–V-3d；`apps/pc/package.json:20`「    "test": "node --test"」 |
| `cd apps\crawler; node --test test/validate-browser.test.ts`，exit 0 | B2 出口 | PRD §5.2 V-4 |
| `cd apps\crawler; node --test test/job-detail.test.ts`；`cd apps\pc; node --test test/crawler-confirm.test.ts`，exit 0 | B3 出口 | PRD §5.2 V-5、V-5b、V-5c |
| `cd apps\pc; node --test test/recipes-page.test.ts`，exit 0 | B4 出口 | PRD §5.2 V-7 |
| `cd apps\crawler; node --test`；`cd apps\pc; node --test`，末行 `# fail 0` | 每次提交 / 回归 | PRD §5.2 V-8 |
| `cd d:\Seed\video-keeper; pnpm check`，末行 `check 全部通过` | 批出口 / 交付门 | PRD §5.2 V-9；`tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」 |

> **应有档**（只读，机推）：本仓无 `check:r-binding` / `check:signature` 机推脚本（与 P2–P6 同口径），本节三列与 §7 的对表数字由人工维护并按 §7 命令复算。

## 7 门 2 对表记录

本仓无 `check:r-binding`，采用人工对表 + 命令复算，方法照 `references/prd-point-binding.md` §3 六条：① PRD §5.2 的 V 全集与 testcase §2 V 覆盖表双向差集；② V 覆盖表每行「折成的 R」非空且在 testcase §1 可查；③ testcase R 集与 spec §2 R 集双向相等；④ spec 每行 TC 非空、TC 在 testcase 可查、落点非空；⑤ 重复编号检查；⑥ 门 1 的 TC→S 覆盖另行对表。

```powershell
cd d:\Seed\video-keeper\docs\prds\20261224123941-p5-1-crawler-render
(Select-String -Path .\spec.md -Pattern '^\| R-\d\d \|').Count        # R 行数
(Select-String -Path .\spec.md -Pattern '^\| S-\d\d \|').Count        # S 行数
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count          # TC 总览行数
(Select-String -Path .\testcase.md -Pattern '^\| V-').Count           # V 覆盖表行数
(Select-String -Path .\index.md -Pattern '^\| V-').Count              # PRD V 行数
```

复算结果与结论：

| 项 | 数字 | 结论 |
|---|---|---|
| V 覆盖 | 14 / 14 | PRD §5.2 的 V-1、V-2、V-3a–V-3d、V-4、V-5、V-5b、V-5c、V-6、V-7、V-8、V-9 全部有 TC 与验收命令，无缺项 |
| R 双向一致 | 33 / 33 | spec §2 的 R-01..R-33 与 testcase §1 同号同义，missing 0、dangling 0 |
| TC → S 行 | 39 / 39 | testcase 的 39 个 TC 每个至少被 1 行 S 引用 |
| S 行落点非空 | 32 / 32 | 每行都给出具体文件路径（含待建标记） |
| 单行挂 TC 数 | ≤ 3 | 全部 S 行不超过 3 条 TC |
| missing / dangling | 0 / 0 | 无「R 有、TC 无」与「TC 有、R 无」 |

留痕行（送审说明同抄）：`r-binding ok（points 14 / R 33 / TC 39 / missing 0 / dangling 0）`

## 8 修订记录

| 日期 | 版本 | 改了什么 | 原因 / 来源 |
|---|---|---|---|
| 2026-12-24 | 初稿 | 建立 §1 现状约束（23 条带锚）、§2 R 承接表（33 行）、§2.1 S 条款表（31 行）、技术方案（桥契约 / Renderer / 引擎 / 配方层 / 数据面 / 失败面）、批次 B0–B4、V-1..V-9 验收命令与 check 使用点表 | PRD 已定稿（Q-1..Q-7 全裁 A）+ testcase 39 TC / 33 R |
| 2026-12-24 | 对撞补强 | 四处分叉定稿：①超时并入 5 次连续失败计数、`E_RENDER_BLOCKED` 立即停且不计数；②窗口改为每次 `/render` 新建并在 `finally` 销毁（`Renderer.stop` → `dispose`）；③v2 回显单行 flow + 全字符串 `JSON.stringify`；④排队时长单列 `queuedMs`，干跑上限改 `wait + queuedMs + 5000`。同步 S-04/S-10/S-14/S-15/S-16、新增 S-32、§3.1 接口与 §3.3 失败面 | 用户逐条裁定（brainstorming 对撞），见本表上一行与 testcase 对应 TC 加强 |
| 2026-12-24 | 类型对齐 | `targetOf` 的 `explicit` 放宽为 `RecipeTarget \| 'auto'`；新增 `dryRunTimeoutFor(recipe, queuedMs)` 签名（落 `runner.ts`，避免 browser ↔ runner 循环 import） | `writing-plans` 自检的类型一致性：plan 的 Interfaces 与 spec §3.1 需逐字一致 |
| 2026-12-24 | 口径修正 | §3.3「v2 关闭」一格改为「按 v1 规则缺 `list` 报 `list`」，与 testcase TC-B0-05 对齐 | Task 1 实现时发现 spec 与 testcase 口径冲突（SDD Ruling 9） |
| 2026-12-24 | 签名回填 | §3.1 `dryRunTimeoutFor` 第二参数改为可选（`queuedMs?: number`）；§1 头部与 §9 交付签名按提交 A 回填 | §3.1 原措辞与 Task 8 实现（按可选参数落）冲突，裁定保持可选（SDD Ruling 21 回填）；签名单提交内自指不可能，拆两笔提交（SDD Ruling 27） |

## 9 交付签名

> **交付签名**：spec｜技术设计席｜正文基线 `e16049a`｜证据 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`（exit 0，交付门实跑回填）
