# P5.1 配方 v2 与浏览器渲染抓取（PRD）

> **状态**：已定稿
> **创建**：2026-12-24 12:39:41
> **定稿**：2026-12-24（用户逐条确认 Q-1 / Q-2 / Q-4 / Q-5 / Q-7 采用推荐项；Q-3 / Q-6 按推荐项执行，未单独提问）
> **来源**：用户原话「如果 P5.1 可以让我看到完整效果，可以开始编写 P5.1」；上游 `docs/prds/20261224080625-p5-crawler-subtitle/index.md`（P5 已定稿）与同目录 `artifacts/spike/`（配方 v2 离线验证产物）
> **适用范围**：仓库 `d:\Seed\video-keeper`（分支 master）；`apps/crawler/src/{recipe,engine,job,http}`、`apps/pc/src/main/{crawler,server/routes,library}`、`apps/pc/src/renderer/pages/{crawler,recipes,library}`、`apps/crawler/test` 与 `apps/pc/test`；不含 Android 侧
> **回答目标**：要让「配方 v2（详情页）→ 干跑看到结构化字段 → 建任务 → 待确认 → 确认合并 → 资源库页可见」在应用内跑通，需要哪些改动、按什么批次做、如何机判
> **不适用**：AI 生成配方、批量「列表→逐个详情」两级抓取、图片下载落盘、真实站点配方入仓、人物关系入库（Q-4 已裁 A）、字幕链路、设置页七组、Android 抓取展示

---

## 0 结论摘要（已裁）

| 编号 | 议题 | 裁定 | 前置 / 备注 |
|---|---|---|---|
| Q-1 | 渲染桥落在哪 | **A：主进程隐藏 `BrowserWindow` + 仅 `127.0.0.1` + 一次性 token 的内部接口**（选定）<br>B：sidecar 内置 Playwright / Puppeteer<br>C：sidecar 连接用户日常浏览器（CDP） | 选 A 的理由：B 推翻 P5 的 Q-2（不装 Chromium，已验证产物见 §1.2）；C 无法隔离用户浏览状态与并发 |
| Q-2 | 抽取在哪一侧执行 | **A：sidecar 把配方编译成抽取脚本，经渲染桥在页面内执行，只回 JSON**（选定）<br>B：桥只回 `outerHTML`，sidecar 自写 CSS 子集解析<br>C：主进程解释配方并抽取 | 选 A 的理由：B 需在零依赖下对齐 `querySelectorAll` 语义（spike 用了 `#info span[property="v:genre"]` 这类组合选择器），风险是「验过的配方在应用里失效」；C 让配方语义裂成两处 |
| Q-3 | v2 与 v1 的关系 | **A：v2 是 v1 的超集，v1 配方零改动照跑**（选定）<br>B：升级即迁移，旧配方必须改写 | 选 A 的理由：已在仓配方只有示例与模板（P5 非目标），不能因升级让「昨天能跑的配方今天报错」 |
| Q-4 | 本轮合并写回范围 | **A：沿用 P5 的 Q-3，只写 `title`/`year`**（选定）<br>B：本轮同时写导演/演员/角色到 `library_person` / `library_credit` | 选 A 的理由：B 要新增「人物差分合并 + 冲突策略」，且推翻 P5 已裁的 Q-3；`addCredit` 已存在（`apps/pc/src/main/library/people.ts:58`），B 可作为 P5.2 |
| Q-5 | 真实站点配方是否入仓 | **A：不入仓，只带 `example.com` 示例；豆瓣配方作为文档附件由用户自行导入**（选定）<br>B：把豆瓣配方内置为出厂配方 | 选 A 的理由：P5 §2 已按合规只带示例；且站点改版会让出厂配方变成长期负债 |
| Q-6 | 详情任务的数据模型 | **A：1 个入口 URL = 1 条结果，复用 `crawl_result`**（选定）<br>B：新增 `crawl_item` 表按字段存 | 选 A 的理由：`crawl_result.payload_json` 已是完整 JSON（`apps/crawler/src/job/scheduler.ts:48`），加表要动 P5 已定稿的迁移链 |
| Q-7 | `normalize.target: auto` 怎么判 | **A：有 `episodes > 0` 判 `TVSeries`，否则判 `Movie`；配方显式写了 target 则显式优先**（选定）<br>B：取消 auto，必须显式写 | 选 A 的理由：spike 把剧集判成了 `episode`（`artifacts/spike/recipe-run-series.json:3`），需要一条固定规则把它归正 |

一句话结论：P5.1 把 spike 已验证的配方 v2 语言与「渲染后取数」搬进应用，让用户能在一个真实详情页上完成「建配方 → 干跑看到导演/演员/角色 → 建任务 → 待确认 → 确认合并 → 资源库页标题年份更新」的闭环；批量的列表→详情、人物关系入库、AI 生成配方都不在本期。

## 1 事实基线

### 1.1 仓库现状（P5 交付后）

| 项 | 值 | 取数方式 |
|---|---|---|
| crawler 源码文件数 | 38 | 命令 `$n = (Get-ChildItem apps\crawler\src -Recurse -File \| Measure-Object).Count; "crawler_src_files=$n"` → 输出 `crawler_src_files=38` |
| crawler 用例文件数 | 17 | 命令 `$t = (Get-ChildItem apps\crawler\test -Recurse -File -Filter *.test.ts \| Measure-Object).Count; "crawler_test_files=$t"` → 输出 `crawler_test_files=17` |
| browser 引擎在干跑时被硬拒 | 415 `E_UNSUPPORTED` | `apps/crawler/src/http/routes/validate.ts:57` 原文 `return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装，请改用 http')` |
| browser 引擎在建任务时被硬拒 | 415 `E_UNSUPPORTED` | `apps/crawler/src/http/routes/jobs.ts:89` 原文 `if (recipe.engine === 'browser') return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装')` |
| 配方只有「列表页」形态 | `list` 为必填结构 | `apps/crawler/src/recipe/schema.ts:41` 原文 `  list: { url: string; item: string; pagination?: RecipePagination }` |
| 引擎字段是字符串、没有 `wait` | `'http' \| 'browser'` | `apps/crawler/src/recipe/schema.ts:6` 原文 `export const RECIPE_ENGINES = ['http', 'browser'] as const` |
| 选择器只认 `tag` / `.class` / `tag.class` | 无 `#id`、无属性选择器、无后代 | `apps/crawler/src/engine/runner.ts:45` 原文 `function parseSelector(selector: string): { tag: string | null; cls: string | null } {` |
| 干跑样本只有 `title` / `year` | 2 个字段 | `apps/crawler/src/engine/runner.ts:210` 原文 `if (samples.length < maxSamples) samples.push({ title: title.trim(), year })` |
| 任务只按列表分页跑 | 无「详情入口」分支 | `apps/crawler/src/job/scheduler.ts:76` 原文 `const url = pageUrl(deps.entryUrl, deps.recipe.list.url, cp)` |
| 结果 payload 只存 `title` / `year` | 2 个键 | `apps/crawler/src/job/scheduler.ts:48` 原文 `.run(randomUUID(), jobId, url, JSON.stringify({ title, year }), now)` |
| 合并覆盖字段只有 `title` / `year` | 与 P5 Q-3 一致 | `apps/crawler/src/http/routes/results.ts:20` 原文 `export const OVERWRITE_FIELDS = ['title', 'year'] as const` |
| 合并只更新两列并写覆盖键 | 事务内 `UPDATE` | `apps/pc/src/main/library/merge.ts:85` 原文 `const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')` |
| 资源库分片只取四列 | `id / kind / title / year` | `apps/pc/src/main/library/shards.ts:44` 原文 `SELECT id, kind, title, year FROM library_ip ORDER BY id` |
| 人物关系写入口已存在（本轮不接） | `addCredit` | `apps/pc/src/main/library/people.ts:58` 原文 `export function addCredit(` |
| sidecar 监听回环 + 逐请求校验 token | `127.0.0.1` + `Bearer` | `apps/crawler/src/http/server.ts:19` 原文 `export const SIDECAR_HOST = '127.0.0.1'`；`:172` 原文 `if (route.auth !== false && !isAuthorized(req.headers.authorization, token)) {` |
| 主进程只做转发、没有本地回环服务 | `proxy` / `request` | `apps/pc/src/main/crawler/supervisor.ts:160` 原文 `  async proxy(` |
| supervisor 由主进程启动 | 启动点唯一 | `apps/pc/src/main/index.ts:76` 原文 `const supervisor = new CrawlerSupervisor({ dataRoot: root })` |
| 主窗口已沙箱化 | `sandbox: true` | `apps/pc/src/main/window.ts:18` 原文 `      sandbox: true,` |
| 抓取页干跑入口 | 只展示样本行 | `apps/pc/src/renderer/pages/crawler/crawler.js:242` 原文 `async function dryRunJob() {` |
| 抓取页对 415 的文案 | 提示换 http 配方 | `apps/pc/src/renderer/pages/crawler/crawler.js:262` 原文 `res.status === 415 ? '浏览器引擎尚未实装，换 http 配方' : '校验服务不可用，请稍后重试'` |

### 1.2 配方 v2 离线验证产物（spike）

| 项 | 值 | 取数方式 |
|---|---|---|
| 配方 v2 已表达「浏览器 + 等待选择器 + 详情入口」 | `engine.type=browser`、`wait.selector=#info` | `docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/recipe-douban-subject.json:4` 原文 `  "engine": { "type": "browser", "wait": { "selector": "#info", "timeoutMs": 20000 } },` |
| 同一配方跑电影详情页 | 肖申克 / 1994 / 导演 1 / 演员 5 带角色 | `artifacts/spike/recipe-run-movie.json:35` 原文 `    "title": "肖申克的救赎",`；`:37` 原文 `    "year": 1994,`；`:211` 原文 `      "count": 5,`（`diagnostics.cast`） |
| 同一配方跑剧集详情页 | 九门 / 2026 / 集数 30 | `artifacts/spike/recipe-run-series.json:35` 原文 `    "title": "九门",`；`:49` 原文 `    "episodes": 30,` |
| 剧集在 auto 下被判成 `episode` | 与「剧集」语义不一致 | `artifacts/spike/recipe-run-series.json:3` 原文 `  "target": "episode",` |
| 单次跑耗时（含渲染） | 7205 ms | `artifacts/spike/recipe-run-movie.json:228` 原文 `  "durationMs": 7205` |
| 渲染后的页面截图留档 | 2 张 | 文件 `artifacts/spike/douban-detail.png`（611937 字节）、`artifacts/spike/douban-series.png`（675948 字节），命令 `Get-ChildItem ...\artifacts\spike \| Select-Object Name,Length` 输出含这两行 |
| 配方 v2 语法在实现代码里 0 引用 | `apps/` 下 0 个文件 | 命令 `rg "takeBeforeLatin\|scopeList" -l apps` → 无输出（0 行）；同一命令限定 `docs` → 3 个文件（本 PRD 两份 + spike 配方） |

### 1.3 目标站点取数实测（本机，2026-12-24）

| 项 | 值 | 取数方式 |
|---|---|---|
| 纯 HTTP 跟随重定向后落到挑战页 | 最终 URL 是 `sec.douban.com`，页面 2964 字节，`id="info"` / `celebrities` / `<h1` / 片名 全部 0 命中 | 命令 `curl.exe -sL -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36" -o $tmp -w "http_code=%{http_code} final=%{url_effective}" https://movie.douban.com/subject/1292052/` → 输出 `curl=http_code=200 final=https://sec.douban.com/c?r=https%3A%2F%2Fmovie.douban.com%2Fsubject%2F1292052%2F&_s=…&a=1`；对落盘文件计数 → `bytes=2964 info=0 celeb=0 h1=0 title=0` |
| 不跟随重定向时是 302 | `http_code=302` | 命令 `curl.exe -s -o NUL -w "http_code=%{http_code}\`n" https://movie.douban.com/subject/1292052/` → 输出 `http_code=302` |
| 结论 | 该站在无浏览器指纹与 JS 执行能力时不下发内容；spike 的 JSON 是渲染后取得的（同目录截图可核对页面已渲染） | 上两行命令 + `artifacts/spike/douban-detail.png` |

### 1.4 背景与根因

- **根因一：配方语言只表达「列表页 + 单值 css」。** `list` 必填（§1.1 第 5 行），字段只能单选择器单值（§1.1 第 7 行），因此「一部作品的详情页」在语言上无法描述；`transforms`、`sources`、`scopeList+where` 这些把「导演/主演/角色」从 `.celebrities` 区拆出来的手段全部缺失。
- **根因二：引擎拿不到需要渲染的页面。** 纯 HTTP 在实测站点上是 302 反爬页（§1.3），body 里连 `#info` 都没有；`browser` 引擎两处直接 415（§1.1 第 3、4 行），所以应用内连「试一下」都做不到。
- **后果**：用户已入库的作品（`library_ip` 只有 `title`/`year`，`apps/pc/src/main/db/migrations/library.ts:21`）无法从真实站点补上导演、演员、角色；P5 交付的抓取链路只有 `example.com` 示例可跑，价值停在「架构可用」。
- **为什么现在做**：spike 已用同一份配方跑通电影与剧集两类详情页（§1.2），语言与语义都验过；把它落进应用是把「架构可用」变成「用户可感知完整效果」的最短路径。再往后拖，`crawl_result.payload_json` 的形状会先被批量抓取需求固定，改动成本更高。

**上游一致性核对**

1. 与 P5 的 Q-2（「不装 Playwright，`browser` 保留字段与分支」）：本 PRD 不推翻，渲染由主进程 `BrowserWindow` 承担（Q-1 推荐 A）。
2. 与 P5 的 Q-3（「只覆盖 `library_ip` 现有列」）：本 PRD 的 Q-4 推荐 A 与之一致；若用户裁定选 B，则 P5 该条被推翻，需同步回写 P5 §0。
3. 与 P5 §1.3（「crawler 包是占位包、无 HTTP、无 sqlite」）：**已过期**。现为 38 个源文件、17 个用例文件（§1.1 第 1、2 行），HTTP 服务与 6 张业务表都在。
4. 与 P5 §2 目标 4（干跑返回 `{ ok, itemCount, samples≤5, fieldErrors, selectorErrors }`）：本 PRD 在其上**追加** `fields` 与 `normalized`，属扩展；`samples≤5` 等既有键不变。
5. 与 spike 的 `normalize.target: auto`：剧集被判为 `episode`（§1.2 第 4 行），语义不对，落 Q-7。
6. 与 P5 §2 非目标「不做真实影视站配方」：本 PRD 遵守，见 Q-5（已裁：不入仓）。
7. 与 P5 §7 遗留 1（「接 `browser` 引擎时需再定 Chromium 下载源与离线兜底（下一轮 PRD 处理）」）：该条明确指向本轮，而 Q-1 裁 A 用 Electron 自带 Chromium、不下载，方向相反 → 遗留 4 要求 B0 开工前回写 P5 §7，声明由 P5.1 消解。

## 2 目标与非目标

**目标**

1. 配方 v2 语言落进 schema 与校验：`engine{type,wait}`、`entry.detail`、字段级 `transforms / pattern / split / list / type`、`sources + unique`、`scopeList + where + key/value`、`normalize.target:auto`；v1 配方零改动仍可解析、可干跑（Q-3 已裁 A）。
2. 主进程渲染桥可用：只绑 `127.0.0.1`、一次性 token、隐藏窗口、并发 1、单页超时上限、渲染层完全不可见（Q-1 已裁 A）。
3. sidecar 的 `browser` 引擎可用：`POST /sources/validate` 与 `POST /jobs` 对 `browser` 配方不再回 415，干跑与任务都走渲染桥（Q-2 已裁 A）。
4. 干跑能看到结构化字段：响应给逐字段诊断（`value` 或 `count+sample`，失败给原因）与 `normalized` 预览（含 title / year / directors / cast 带角色），页面把这两块渲染出来。
5. 详情页任务闭环：入口 URL → 1 条结果，`payload_json` 存完整 normalized；待确认列表能看到导演/演员/角色；确认后走既有合并写 `library_ip`，资源库页标题年份可见更新。
6. 应用内可建/可导 v2 配方：配方库页能粘贴或导入 v2 配方、试跑显示字段诊断、保存后能直接用于「新建抓取」。

**非目标**

- 不做「列表页 → 逐个详情页」批量抓取（假设：spike 只验单详情页；批量要新增队列、去重与页数上限，留 P5.2）。
- 不做 AI 生成配方（假设：需先有稳定的 schema 与校验回路，本轮只把语言与引擎落地）。
- 不下载海报/剧照（假设：`poster` 只保留 URL，落盘与转码归 v2）。
- 不做人物关系入库（Q-4 已裁 A，沿用 P5 Q-3；写 `library_person` / `library_credit` 归 P5.2）。
- 不做演员区「更多…」点击展开（假设：只取首屏 5 位，spike 已验）。
- 不做登录、验证码与人机校验处理（假设：遇到挑战页就报可读错误并停，不重试）。
- 不内置真实站点配方（Q-5 已裁 A，只带 `example.com` 示例；豆瓣配方作为文档附件供导入）。
- 不动 Android、字幕链路、设置页七组与诊断包。

## 3 技术方案

### 3.1 方案 A：渲染桥在主进程，抽取脚本由 sidecar 下发（选定）

**做法**

- 新增 `apps/pc/src/main/crawler/render-bridge.ts`：`node:http` 服务绑 `127.0.0.1:0`，启动时生成一次性 token（仅经环境变量交给 sidecar，不落盘、不进日志、不下发渲染层）。只暴露 `POST /render`，body 为 `{ url, wait:{selector,timeoutMs}, script }`。
- 渲染器做成可注入接口：`createRenderBridge({ renderer })`，`renderer` 只需实现 `load(url, wait): Promise<{ html?; eval(script): Promise<unknown>; finalUrl; title }>`。生产实现用 Electron `BrowserWindow`，用例注入 fake（`apps/pc` 的测试跑在 `node --test` 下，没有 Electron 运行时，见 `apps/pc/package.json:20`）。
- 渲染实现：一个隐藏 `BrowserWindow`（`show:false`、`sandbox:true`、`nodeIntegration:false`、无 preload，与主窗口同款安全项，见 `apps/pc/src/main/window.ts:18`）；`loadURL` → 轮询 `wait.selector` 直到出现或超时 → `executeJavaScript(script)` 取回 JSON → 回 `{ ok:true, result, finalUrl, durationMs }`；失败回 `{ ok:false, code:'E_RENDER_TIMEOUT'|'E_RENDER_BLOCKED'|'E_RENDER_FAILED', message }`，鉴权失败直接 HTTP 401 + `E_RENDER_UNAUTHORIZED`。禁止 `window.open`、禁止下载、禁止权限申请；并发队列长度 1，单页上限 20s。
- 干跑超时不再用固定 15s：取 `max(渲染桥单页上限, 配方 wait.timeoutMs) + 5s` 余量（现状是固定 15s，见 `apps/crawler/src/engine/runner.ts:25`，比配方要求的 20s 还短，慢站会先被干跑掐断）。
- `apps/pc/src/main/crawler/supervisor.ts` 启动 sidecar 时注入 `KEEPER_RENDER_ENDPOINT` 与 `KEEPER_RENDER_TOKEN`（现有 `doSpawn` 已支持 `env` 透传）。
- sidecar 新增 `apps/crawler/src/engine/browser.ts`：把配方编译成抽取脚本（字符串），POST 渲染桥，拿回 JSON 后与 http 引擎共用同一套 normalize。
- 改动面（逐文件）：主进程 2 个（`crawler/render-bridge.ts`、`crawler/supervisor.ts`）；sidecar 6 个（`engine/browser.ts`、`engine/runner.ts` 分支、`job/scheduler.ts` 详情分支、`http/routes/validate.ts` 与 `http/routes/jobs.ts` 去掉 415、`http/routes/results.ts` 的 `toResultVM` 补字段，见 `apps/crawler/src/http/routes/results.ts:37-38`）；配方层 2 个（`recipe/schema.ts` 加 v2 分支、`recipe/validate.ts` 的 `renderRecipeYaml` 补 v2 回显，现状只写 v1 键，见 `apps/crawler/src/recipe/validate.ts:34`）；渲染层 2 个（`pages/crawler/*`、`pages/recipes/*`）。

**取舍**：抽取语义只有 sidecar 一处（配方只在那边解释），浏览器实例只有主进程一处（无新依赖、不下载 Chromium）。代价是主进程要管一个隐藏窗口与队列，且要在页面里执行 sidecar 生成的脚本——用「全部字符串走 `JSON.stringify`、只用白名单构造」把注入面压到最小。

### 3.2 方案 B：桥只回 `outerHTML`，sidecar 自写 CSS 子集解析

**做法**：渲染桥只做 `loadURL` + 等选择器 + 回 `document.documentElement.outerHTML`；sidecar 在零依赖前提下实现 `#id`、`.class`、`[attr="v"]`、后代/子选择器与文本匹配。

**取舍**：主进程最简单（无脚本下发），但要把 `#info span[property="v:genre"]`、`.celebrities .celebrity` 这类组合选择器在自研解析器里做到与浏览器一致，且 spike 验过的配方不能原样复用；一旦语义有偏差，表现为「干跑通过、任务抓到空值」这种最难查的错。

### 3.3 方案 C：sidecar 内置 Playwright / Puppeteer

**做法**：sidecar 直接 `page.goto` + `page.evaluate`，契约最干净。

**取舍**：推翻 P5 Q-2（不装 Chromium），新增百兆级下载与版本维护，且与「主进程已有 Electron 自带 Chromium」这一既存事实重复。除非将来要跑无界面的批量任务，否则不划算。

**推荐**：A。理由：不推翻既有裁定、不引新依赖、抽取语义单点；B 的风险集中在「选择器语义漂移」且验收难（干跑与任务可能同时错），C 的成本与收益不匹配。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| 渲染桥的启动/停止与 sidecar 生命周期、退出三选一 | P5 PRD §3.2「方案 B：独立 sidecar + 主进程薄壳」（`docs/prds/20261224080625-p5-crawler-subtitle/index.md`） |
| 配方 v2 的全部语法与字段语义 | 本 PRD 附录 A → `demo-code.md` 第 1 节；原始验证件 `artifacts/spike/recipe-douban-subject.json` |
| 干跑响应的 `fields` / `normalized` 形状 | 本 PRD 附录 A → `demo-code.md` 第 2 节 |
| 渲染桥请求/响应与错误码 | 本 PRD 附录 A → `demo-code.md` 第 3 节 |
| 合并与分片写入语义 | `apps/pc/src/main/library/merge.ts:73` 起的 `mergeConfirmed` |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | 配方 v2：schema 双形态解析（v1 列表 / v2 详情）、字段级语法校验、`recipe/normalize.ts` 的 `targetOf`、`renderRecipeYaml` 的 v2 回显、v1 回归用例 | `cd apps\crawler; node --test test\recipe-v2.test.ts` 与 `test\normalize.test.ts` 末行均 `# fail 0`，且 v1 示例与模板用例全绿 | 环境变量 `KEEPER_RECIPE_V2=0` 时 v2 分支关闭，回 v1 行为 |
| B1 | 渲染桥：`Renderer` 可注入接口 + Electron 实现、token、并发 1、超时与错误码、supervisor 注入 endpoint/token | `cd apps\pc; node --test test\render-bridge.test.ts` 末行 `# fail 0`（V-3a–V-3d 全部用 fake `Renderer`，不真起窗口） | 不启桥：`browser` 引擎继续 415，其余链路不受影响 |
| B2 | sidecar `browser` 引擎：配方编译脚本、调用桥、干跑 `fields` + `normalized` 诊断、去掉两处 415 | `cd apps\crawler; node --test` 中 browser 引擎用例通过（注入 fake 桥），`/sources/validate` 对 browser 配方回 200 且含 `fields` | 环境变量 `KEEPER_BROWSER_ENGINE=0` 时回到 415 |
| B3 | 详情任务与闭环：`entry.detail` 任务（1 URL = 1 条）、payload 全量、`results.ts` 返回导演/演员/角色、确认后合并、资源库页可见 | 用例全绿（V-5 / V-5b / V-5c，走预置 HTML 快照 + fake 桥，离线可判）；真实站点只作上线前抽检（V-6） | payload 只增字段，不删旧键；任务表不加列，可回 B2 |
| B4 | 配方库页 v2 体验：粘贴/导入 v2 配方、试跑字段面板、`.json` 导入校验 | `cd apps\pc; node --test` 页面用例全绿 + 截图与 `artifacts/spike/*.png` 对照 | 页面回退为只显示旧 `samples` 列表 |

顺序理由：B0 先定语言，后续所有测试都要用它做输入；B1 只加不改，可独立验收；B2 才把两者接起来；B3 是用户能看见的闭环，必须等 B2 稳定；B4 是体验层，最后做才不会被接口变动反复改。

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| F-1 | 配方 v2 双形态解析与校验（v1 兼容） | V-1 | B0 |
| F-2 | `normalize.target:auto` 判定规则（`episodes>0` → `TVSeries`） | V-2 | B0 |
| F-3 | 渲染桥（回环 + token + 并发 1 + 超时 + 错误码，`Renderer` 可注入） | V-3a、V-3b、V-3c、V-3d | B1 |
| F-4 | `browser` 引擎干跑（不再 415）与逐字段诊断 `fields` + `normalized` | V-4 | B2 |
| F-5 | 详情任务：1 URL = 1 条结果、payload 存完整 normalized、待确认返回并渲染导演/演员/角色 | V-5、V-5b、V-5c | B3 |
| F-6 | 应用内真实站点闭环（干跑 → 建任务 → 待确认 → 确认合并 → 资源库可见） | V-6（上线前抽检，不作 B3 出口） | 上线前 |
| F-7 | 配方库页可粘贴/导入 v2 配方并试跑 | V-7 | B4 |
| F-8 | 既有链路不回归（http 引擎、v1 配方、字幕、合并） | V-8 | B0–B4 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | v1 配方与 v2 配方都能解析；v2 缺字段时错误带 `keyPath`；v2 配方「解析 → 回显 YAML → 再解析」等价（不丢 `transforms`/`sources`/`entry`） | `cd apps\crawler; node --test test\recipe-v2.test.ts` → 末行 `# fail 0`；断言 `checkRecipeObject(v1Sample).ok === true`、`checkRecipeObject(v2NoEntry).errors[0].keyPath === 'entry'`、`checkRecipeText(renderRecipeYaml(checkRecipeObject(v2Sample).recipe)).ok === true`（`renderRecipeYaml` 的 v2 分支在 B0 落地，现状只写 v1 键，见 `apps/crawler/src/recipe/validate.ts:34`） |
| V-2 | 同一 v2 配方对电影样本判 `Movie`、对剧集样本判 `TVSeries`；显式 `normalize.target` 时不被覆盖 | `cd apps\crawler; node --test test\normalize.test.ts` → 末行 `# fail 0`；断言 `targetOf(movieRaw) === 'Movie'`、`targetOf(seriesRaw) === 'TVSeries'`、`targetOf(seriesRaw, 'Movie') === 'Movie'`（`targetOf(raw, explicit?)` 为 B0 在 `apps/crawler/src/recipe/normalize.ts` 新增的导出） |
| V-3a | 渲染桥拒绝无 token 与错 token 的请求 | `cd apps\pc; node --test test\render-bridge.test.ts` → 末行 `# fail 0`；断言 `res.status === 401`、body 含 `E_RENDER_UNAUTHORIZED` |
| V-3b | `wait.selector` 在超时内未出现时回 `E_RENDER_TIMEOUT`，且窗口被释放、队列可继续 | 同前一条用例文件；断言第一次调用 code 为 `E_RENDER_TIMEOUT`，紧接着第二次调用正常返回（证明队列未被卡死） |
| V-3c | 命中挑战页（`finalUrl` 落在 `sec.` 域）时回 `E_RENDER_BLOCKED` | 同前；注入 fake `Renderer` 返回 `finalUrl: 'https://sec.douban.com/c?...'`，断言 code 为 `E_RENDER_BLOCKED` |
| V-3d | 并发不超 1：同时 2 个请求，第二个在第一个结束后才开始 | 同前；fake `Renderer` 记录 `startedAt`/`endedAt`，断言 `第二.startedAt >= 第一.endedAt` |
| V-4 | `browser` 配方干跑回 200，含 `fields` 与 `normalized`，且不再出现 415；慢样本不被误判超时 | `cd apps\crawler; node --test test\validate-browser.test.ts` → 末行 `# fail 0`；断言 `res.status === 200`、`res.body.error === undefined`（不含 `E_UNSUPPORTED`）、`res.body.fields.directors.count === 1`、`res.body.normalized.cast[0].actor === '蒂姆·罗宾斯'`、`res.body.normalized.cast[0].character === '安迪·杜佛兰'`；另注入 fake 桥延迟 16s 的样本，断言 `res.body.ok === true`（干跑上限已按 `wait.timeoutMs` 放大，见 §3.1） |
| V-5 | 详情任务产出 1 条结果且 payload 含关键字段 | `cd apps\crawler; node --test test\job-detail.test.ts` → 末行 `# fail 0`；断言 `crawl_job.total_items === 1`、`payload.directors.length === 1`、`payload.cast.length === 5`、`payload.characters['蒂姆·罗宾斯'] === '安迪·杜佛兰'`（payload = 整份 normalized，见 demo-code §2） |
| V-5b | 待确认接口能看到导演/演员/角色 | `cd apps\crawler; node --test test\job-detail.test.ts` → 末行 `# fail 0`；断言 `GET /results` 返回项含 `directors` 与 `cast` 两个数组（`toResultVM` 现状只回 `title`/`year`，见 `apps/crawler/src/http/routes/results.ts:37-38`） |
| V-5c | 待确认页把演员名渲染出来 | `cd apps\pc; node --test test\crawler-confirm.test.ts` → 末行 `# fail 0`；断言待确认表格行内出现至少 1 位演员名与「导演」标签 |
| V-6 | 应用内真实站点闭环可复现（**上线前抽检，不作 B3 出口**） | 手工：电影 URL 走「干跑字段 → 建任务 → 待确认 → 确认合并 → 资源库页」共 4 张截图，再对剧集 URL 只截 1 张干跑字段；判据为字段关键值与 `artifacts/spike/recipe-run-movie.json` / `recipe-run-series.expect.json` 一致（电影 `year=1994`、`directors.length=1`、`cast.length=5`；剧集 `episodes=30`、`directors.length=2`），确认合并后资源库页标题为 `肖申克的救赎` / `九门` 且 `dataVersion` 增加。B3 的出口判据是 V-5/V-5b/V-5c（离线快照 + fake 桥），本条只用于上线前人工核对 |
| V-7 | 配方库页能粘贴 v2 配方并试跑出字段 | `cd apps\pc; node --test test\recipes-page.test.ts` → 末行 `# fail 0`；断言页面存在 v2 字段面板容器、试跑成功时渲染 `directors` 与 `cast` 两行 |
| V-8 | 既有链路不回归 | `cd apps\crawler; node --test` → 末行 `# fail 0`；`cd apps\pc; node --test` → 末行 `# fail 0` |
| V-9 | 全量门通过 | `pnpm check` → 末行 `check 全部通过` |

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| 站点挑战页导致「看似成功、实际空值」 | 渲染完成但 `wait.selector` 未出现，页面是验证码或拦截页 | 渲染桥在 `wait` 超时时额外返回 `document.title` 与 `location.href`；sidecar 命中 `sec.` 域名或 `wait` 超时即回 `E_RENDER_BLOCKED` 并停止该任务，不重试 |
| 抽取脚本注入 | 配方里的选择器/标签被拼进脚本 | 只用白名单构造脚本：选择器与标签一律 `JSON.stringify` 成字面量，脚本骨架为常量；隐藏窗口 `sandbox:true` + 无 preload + 禁新窗口与下载 |
| 隐藏窗口泄漏或堆积 | 任务连续失败、超时后未销毁 | 单例窗口 + 每次超时 `webContents.stop()` + 队列长度 1；主进程退出时 `destroy()`；用例断言超时后队列可继续 |
| token 泄漏 | 日志或渲染层拿到桥 token | 启动时生成、只经 `env` 传子进程；桥只绑 `127.0.0.1`；日志只记 `method/path/status`，不记 `Authorization`（沿用 sidecar 现有做法） |
| 选择器随站点改版失效 | 干跑通过、任务抓到空值 | 干跑必须逐字段给 `fields` 诊断；任务里字段缺失率超阈值（任一必填字段为空）时结果标 `pending` 并在待确认列表给出原因 |
| `auto` 目标判错 | 剧集被判成电影（或反之） | 固定规则（`episodes>0` → `TVSeries`）+ V-2 用例锁死；显式 `normalize.target` 优先 |
| v2 配方经「编辑 → 回显 → 保存」丢字段 | 回显只输出 v1 键（`apps/crawler/src/recipe/validate.ts:34`），v2 的 `transforms`/`sources`/`entry` 被静默丢弃 | B0 给 `renderRecipeYaml` 加 v2 分支；V-1 用「解析 → 回显 → 再解析」等价断言锁死 |
| 干跑上限短于渲染等待 | 配方 `wait.timeoutMs=20000` 而干跑固定 15s（`apps/crawler/src/engine/runner.ts:25`），慢站必先被干跑掐断 | 干跑上限改为 `max(桥单页上限, wait.timeoutMs) + 5s`，并在 V-4 断言慢样本不被误判超时 |
| 真实站点 e2e 不稳定 | 网络、反爬策略变化 | B3 的出口判据走离线快照 + fake 桥（V-5/V-5b），e2e 降为上线前抽检（V-6）；V-6 失败不阻塞 B0–B3 的机判门 |

## 7 已裁结论与遗留

**已裁（2026-12-24，用户）**

| 编号 | 结论 |
|---|---|
| Q-1 | 渲染桥放主进程隐藏 `BrowserWindow` + 仅 `127.0.0.1` + 一次性 token 的内部接口（不装 Playwright） |
| Q-2 | 抽取脚本由 sidecar 编译下发、在页面内执行，主进程不解释配方 |
| Q-3 | v2 是 v1 超集，v1 配方零改动照跑（按推荐项执行，未单独提问） |
| Q-4 | 合并只写 `title` / `year`，人物关系不入库 |
| Q-5 | 真实站点配方不入仓，只带 `example.com` 示例 |
| Q-6 | 1 个入口 URL = 1 条结果，复用 `crawl_result`（按推荐项执行，未单独提问） |
| Q-7 | `auto` 按字段判：`episodes > 0` → `TVSeries`，否则 `Movie`；显式 target 优先 |
| 范围 | 「完整效果」= 干跑看到字段 → 新建抓取 → 待确认 → 确认合并 → 资源库页可见（含 F-5、F-6） |

**遗留待确认**

1. 人物关系入库（导演/演员/角色写 `library_person` / `library_credit`）何时做——Q-4 已裁不做；需另立 PRD 定「差分合并 + 冲突策略」。
2. 批量「列表 → 逐个详情」与演员「更多…」展开何时做——留 P5.2，等本期闭环跑通后再排。
3. spike 的 `target` 写法与仓内枚举不一致：剧集记为 `episode`（`artifacts/spike/recipe-run-series.json:3`），电影记为 `movie`（`artifacts/spike/recipe-run-movie.json:3`），而仓内枚举是大写 `Movie`/`TVSeries`（`apps/crawler/src/recipe/schema.ts:3`）。**不改原件**：B0 另存 `artifacts/spike/recipe-run-series.expect.json` 作期望基线（该文件当前尚不存在，B0 建），V-6 引用后者，原件保留为「spike 当时的原值」。
4. P5 §7 遗留 1（「接 `browser` 引擎时需再定 Chromium 下载源与离线兜底」）在 Q-1 裁 A 后不再需要下载源——渲染用 Electron 自带 Chromium；B0 开工前回写 P5 §7 该条，标注由 P5.1 消解。

## 附录 A 预先设计的 demo 代码与模板（参考）

参考件：[demo-code.md](demo-code.md)。

- 代码 / 配置 / 模板清单：配方 v2 全文（`douban-subject`）、渲染桥请求/响应契约、期望 `normalized` 关键值、落点文件对照。
- 使用：仅作参考，未落盘；开工批次再实现。
