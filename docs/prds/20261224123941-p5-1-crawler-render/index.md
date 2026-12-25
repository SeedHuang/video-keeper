# P5.1 配方 v2 与浏览器渲染抓取（PRD）

> **被本 PRD 修订**：`docs/prds/20261225094535-ip-model-alignment/index.md`（Q-1 采用 A；本文件正文不改写，仅增本指向）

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

### 5.2.1 控件交互契约（页面级）

本节是 P5.1 之后 7 个页面全部控件的单一契约来源。判据是「每个控件都能回答：初始态、点击请求、成功反馈、失败反馈、联动方、怎么验」；缺一项即视为未交付。

**通则**

| # | 规则 | 说明 |
|---|---|---|
| R-1 | 写操作有确认，读操作不确认 | 删除 / 取消任务 / 重建索引 / 解除人物关系先 `ConfirmVM`；刷新、翻页、筛选不弹 |
| R-2 | 失败不静默 | 每个请求都判 `res.ok`；失败给 `AlertVM` 或行内错误，写清「可能的原因 + 下一步」 |
| R-3 | 成功有可见反馈 | 写操作成功给 Toast；列表类操作以「行消失 / 数字变化」为准，不重复弹窗 |
| R-4 | 进行中禁用 + 文案变化 | 提交、试跑、重建、生成配对码期间按钮禁用并改文案，防双击 |
| R-5 | 禁用条件可推导 | 只允许三种来源：无选中、配额为 0、服务/token 不可用；不允许「看起来能点但什么都没发生」 |
| R-6 | 上游结论随参数失效 | 改入口/配方 → 干跑结论作废；改 YAML/ID → 试跑结论作废；二维码过期 → 只能重新生成 |
| R-7 | 行集变化剪勾选 | 翻页、刷新、换视图后，不在当前行集的 key 从选中集合移除，批量动作不得带上看不见的行 |
| R-8 | 不做没有数据源的控件 | 接口没有的列/卡/按钮直接不渲染；宁缺不造假（本期删除：设备平台/最近活跃、上次同步、批量重新探测、导出诊断、设置页入口） |

**已裁的冲突（以本节为准）**

| 冲突点 | 旧文档说法 | 本期裁定 | 理由 |
|---|---|---|---|
| 干跑是否必填 | 旧 UI 契约 `crawler/index.md:159`「干跑不是必填」 | **必填**：未干跑通过不能提交 | 本期 browser 配方失败多发生在渲染阶段，直接提交会把错误推到任务里；保留 `draftId` 10 分钟复用 |
| 解除拒收是否确认 | 旧 sync 页契约「不危险、不二次确认」；`feedback.md`「解除拒收必须 ConfirmVM」 | **保留二次确认** | 解除后手机会重新上传，属于跨端副作用；按 feedback.md 从严 |
| 复制是否保留 | 旧配方库契约操作列只有编辑/启停/删除 | **保留并修好为「新建」语义** | 复制是高频操作；修好后不引入新后端接口 |
| 字幕批量语义 | 未写 | **勾选行后执行**：重试只对 failed/no_match；批量补按勾选行的 `ip_id` 去重入队 | 与配额、token 禁用态叠加，避免误伤全库 |

**台账口径**：`apps/pc/src/renderer/pages` 下 7 个 `index.html` 共 177 个 `id`（取数命令与输出见 §5.2.1.9）。下表逐页把 id 分成「控件 / 容器 / 文案」三类，控件行给出契约，容器与文案行给出归属，保证 177 个 id 全部有落点。

#### 5.2.1.1 抓取页（42 个 id）

| id | 类型 | 初始 / 禁用 | 点击与反馈 | 联动 / 验证 |
|---|---|---|---|---|
| `bulk-action` | 控件 | 仅任务 Tab 且有勾选时出现，文案带数量 | 确认「未确认结果一并删除，已确认保留」→ `DELETE /jobs`；成功刷新列表，`skipped` 非空再弹原因 | 勾选剪枝、列表计数；验证：翻页后计数归零 |
| `bulk-confirm` | 控件 | 无勾选或任一选中项 `confidence < 0.8` 置灰，`title` 写明原因 | 逐条 `POST /results/:id/confirm`；失败条数汇总提示 | 置信度列、后端 422；验证：79% 禁用、90% 成功 |
| `bulk-delete` | 控件 | 无勾选置灰 | 确认后 `DELETE /results`；失败给 skipped 数 | 待确认列表；验证：已确认的行删不掉并有提示 |
| `subtitle-bulk` | 控件 | 无勾选或配额 0 置灰（`state.quotaEmpty`） | 只取 failed/no_match 行的 `ip_id` 去重 → `POST /subtitle-jobs`；提示按后端 `created/skipped` 生成，成功清勾选、刷新 | 配额条、token 禁用态；验证：选中 done 行不产生新任务 |
| `subtitle-retry` | 控件 | 无勾选或配额 0 置灰（`state.quotaEmpty`） | 只对 failed/no_match 逐条 `POST /subtitle-jobs/:id/retry`；行内重试同样受配额禁用 | 字幕表行操作；验证：勾选 done 行按钮保持置灰 |
| `refresh` | 控件 | 常驻 | 清缓存 → `GET /overview` → 重拉当前 Tab | 四 Tab 计数、徽标；验证：不重复请求 overview |
| `new-job` | 控件 | sidecar 未启动时点击给「服务未启动」并停在原页 | 打开抽屉，`GET /sources` 填下拉；无配方时禁用干跑与提交 | 配方库；验证：停服务后点它不打开空抽屉 |
| `jobs-retry` | 控件 | 仅 sidecar 错误态显示 | 清缓存 → 重拉 overview 与当前 Tab | 错误条、列表；验证：恢复服务后一次点击同时恢复计数与列表 |
| `go-settings` | 控件 | token 缺失时显示 | 打开密码型 token 输入框（保存后不回显）→ `crawler.saveToken`（无 preload 时 `POST /subtitle-token`）→ 重拉 overview | 字幕禁用态；验证：输入内容不明文显示，保存后禁用块消失 |
| `skip-subtitles` | 控件 | token 缺失时显示 | 切回任务 Tab，不发请求 | 字幕 Tab；验证：切回后不再显示禁用块 |
| `job-source` / `job-url` | 控件（JS 字段） | 无配方时下拉禁用；提交按钮初始禁用 | 任一改动 → `jobDraftId = null`、清干跑结果、禁提交、提示需重新干跑 | 干跑结论失效（R-6）；验证：通过后改 URL，提交立即禁用 |
| `job-dry` | 控件 | 无配方或 URL 空时点它给字段级提示 | `POST /validate`，通过才解禁提交；失败展示字段/选择器错误 | 提交按钮；验证：干跑失败时提交保持禁用 |
| `job-submit` | 控件 | 必须干跑通过 | `POST /jobs` 带 `draftId`；成功后关抽屉、切任务 Tab、刷新计数 | 任务列表；验证：提交后新任务出现在第一页 |
| `job-cancel` | 控件 | 常驻 | 关抽屉，不保存草稿 | 无；验证：重开后字段重置 |
| `job-drawer` | 容器 | 关闭按钮 / Esc 关闭，有输入时不额外确认 | 关闭即丢弃干跑结论 | 无；验证：Esc 关闭后重开为初始态 |
| `tabs` | 控件（组件） | 计数未加载显示 `—`；点击当前 Tab 不重复请求 | 切换 Tab 各拉各的，带缓存 | 四面板显隐；验证：来回切不重复请求同一 Tab |
| `table-jobs` | 控件（组件） | 行操作按 state 出现：运行/排队→暂停+取消，暂停→继续+取消，失败/中断→重试 | 取消需确认；动作后 Toast + 局部刷新 | 行勾选、批量删除；验证：暂停后行操作变「继续」 |
| `table-pending` | 控件（组件） | 行操作：确认 / 忽略 / 删除；勾选驱动批量按钮 | 确认失败提示「先匹配到作品」；忽略后行消失 | 批量确认阈值；验证：忽略后计数减一 |
| `table-subtitles` | 控件（组件） | 行操作：仅 failed/no_match 显示重试 | 重试后 Toast + 刷新 | 配额、token；验证：done 行没有重试按钮 |
| `table-sources` | 控件（组件） | 编辑链接带 `?id=` | 跳配方库并自动打开该配方抽屉 | 配方库深链；验证：目标配方不存在时给提示 |
| `pager-jobs` / `pager-pending` / `pager-subtitles` / `pager-sources` | 控件（组件） | 只有一页时整条隐藏；首末页禁用对应按钮 | 翻页前先剪掉不在新页的勾选 | 批量按钮计数；验证：翻页后计数归零 |
| `sidebar` / `main` / `topbar-meta` / `sidecar-down` / `quota-bar` / `quota-remaining` / `quota-limit` / `quota-text` / `jobs-skeleton` / `jobs-error` / `subtitle-blocked` / `subtitle-content` / `panel-jobs` / `panel-pending` / `panel-subtitles` / `panel-sources` | 容器 / 文案 | 按 sidecar、token、配额、加载态显隐 | 无点击 | 由 `loadOverview`、`applySidecarState`、`applyTokenState`、`renderQuota` 驱动 |
| `fields-job` / `job-result` / `job-error` | 容器 / 文案 | 干跑前空，失败红、通过绿 | 文案由干跑结果写入 | 与 `job-submit` 禁用同步 |

#### 5.2.1.2 配方库（29 个 id）

| id | 类型 | 初始 / 禁用 | 点击与反馈 | 联动 / 验证 |
|---|---|---|---|---|
| `import` | 控件 | 常驻 | `recipe.importFile()` → 主进程校验扩展名/256KB/UTF-8/单文档 → 文本进抽屉、不自动保存 | 与新建共用抽屉；验证：GBK/超限/多文档各一条原因 |
| `new` | 控件 | 常驻 | 打开空抽屉，ID 可编辑，保存初始禁用 | 新建抓取下拉；验证：保存后出现在列表与下拉 |
| `search` | 控件（输入） | 常驻，300ms 防抖 | 只匹配名称与 ID；无结果显示「没有匹配…」而不是「还没有配方」 | 分页重置到 1；验证：搜不到时文案可区分 |
| `pager-recipes` | 控件（组件） | 一页 20 条，单页隐藏 | 翻页重渲染当前页 | 搜索词保留；验证：搜索后翻页仍带关键词 |
| `table-recipes` | 控件（组件） | 行操作：编辑 / 复制 / 启用停用 / 删除 | 编辑先拉 `GET /sources/:id` 取 YAML；复制走 create；启停携带当前 `baseVersion`；删除需确认 | 抓取页配方库 Tab；验证：编辑后修订号 +1 |
| `drawer` | 容器 | 关闭按钮 / Esc / 取消三条路径都走「未保存先确认」 | 确认后丢弃；保存成功直接关 | 草稿保护；验证：改一个字符后关抽屉会弹确认 |
| `recipe-id` / `recipe-name` / `yaml` | 控件（字段） | 编辑既有配方时 ID 只读；载入中 YAML 只读、保存禁用 | ID 与 YAML 的 `id:` 行在保存前同步；换 ID 触发重新校验 | 与 `save` 禁用联动；验证：改 ID 后保存的是新 ID |
| `trial-url` / `trial-run` | 控件 | URL 空时点试跑给行内提示；试跑中按钮禁用并显示「试跑中…」 | `POST /validate` 15 秒上限；失败/超时给原因 | 字段面板与保存禁用；验证：超时文案逐字一致 |
| `save` | 控件 | 校验错误时禁用，`aria-describedby` 指向第一条错误 | 编辑走 PUT 带 `baseVersion`，新建/复制/导入走 POST；409/404/422 分类提示且不关抽屉 | 列表刷新；验证：409 后 YAML 不丢 |
| `cancel` | 控件 | 常驻 | 有未保存修改先确认，再关 | 同 `drawer`；验证：确认后可重开为空 |
| `parse-status` / `parse-errors` / `parse-samples` / `gutter` / `fields-panel` / `fields-body` / `fields-error` / `trial-samples` / `trial-error` / `drawer-error` / `import-hint` / `foot-note` / `trial` / `trial-url-hint` / `fields-recipe` | 容器 / 文案 | 错误为空即收起 | 无点击 | 由校验、试跑、导入结果写入 |
| `sidebar` / `main` / `topbar-meta` | 容器 / 文案 | — | — | 共享壳层 |

#### 5.2.1.3 资源页（33 个 id）

| id | 类型 | 初始 / 禁用 | 点击与反馈 | 联动 / 验证 |
|---|---|---|---|---|
| `add-file` | 控件 | 常驻；无 preload 时提示拖入或放入目录 | 系统选择器 → 导入任务卡 → 完成后刷新列表 | 导入卡、统计；验证：取消选择不产生任务 |
| `rebuild` | 控件 | 常驻 | 确认文案写「重新归并作品并重建分片」，不承诺重新探测 → 禁用并显示「重建中…」→ `POST /rebuild-shards`；成功 Toast，失败弹原因 | 统计与列表重拉；验证：失败后按钮恢复可点 |
| `search` | 控件（输入） | 常驻，300ms 防抖；`Ctrl/Cmd+F` 聚焦，Esc 清空 | 关键词参与作品/文件/人物三视图查询 | 视图切换保留关键词；验证：Ctrl+F 后可直接输入 |
| `kind-chips` / `view-chips` / `role-chips` | 控件（组件） | 当前项 `aria-pressed=true`；按作品隐藏身份条 | 切换清勾选、回第一页重查 | 列定义随视图切换；验证：按人物视图没有勾选列 |
| `table-library` | 控件（组件） | 按作品/文件可多选；按人物不可选 | 双击行或「查看」开抽屉；选中显示勾选条 | 勾选条、抽屉；验证：切视图后勾选清空 |
| `selection` / `open-dir` / `delete` / `clear` | 控件 / 容器 | 有选中才出现；`open-dir` 仅「按文件」可用，其余禁用并给 title | 删除需确认数量、合计字节、会删磁盘文件；成功 Toast，失败列失败数；清空只清勾选 | 统计、列表；验证：按作品视图「打开所在目录」为禁用态 |
| `drawer` / `drawer-open` / `drawer-remove` / `add-credit` / `drawer-credits` | 控件 / 容器 | 文件抽屉：打开目录、从库移除；作品抽屉：加人物、移除人物 | 从库移除只删索引需确认；移除人物需确认并给失败原因 | 列表与统计重拉；验证：移除后作品仍在，人物消失 |
| `imports` / `imports-list` | 容器 + 控件（取消） | 有导入才出现；取消仅在复制阶段出现 | 取消后任务标已取消；全部任务都渲染，超出滚动 | 列表刷新；验证：4 个任务都有卡片与取消入口 |
| `stats-library` | 控件（组件，4 张卡） | 数值未加载为 `—` | 纯展示，不可点 | 汇总接口；验证：目录丢失时数值清空 |
| `notice` / `empty` / `topbar-meta` / `selection-text` / `drawer-meta` / `sec-credits` / `sec-materials` / `sec-works` / `sec-actions` / `drawer-materials` / `drawer-works` / `role-bar` / `main` / `sidebar` | 容器 / 文案 | 空态按「筛选无结果 / 空库 / 目录丢失」三种文案 | 无点击 | `setEmpty`、`setNotice` 驱动 |

#### 5.2.1.4 概览页（25 个 id）

| id | 类型 | 初始 / 禁用 | 点击与反馈 | 联动 / 验证 |
|---|---|---|---|---|
| `refresh` | 控件 | 常驻 | 重拉统计、最近入库、抓取摘要、同步摘要 | 四块互不阻塞；验证：一块失败不影响其它块 |
| `add-file` / `quick-add` | 控件 | 常驻 | 有 preload 直接选文件并起导入后跳资源页；没有则跳资源页 | 导入卡；验证：取消选择不跳转 |
| `pick-dir` / `new-dir` | 控件 | 未选目录时展示引导卡 | 都打开系统目录选择器（支持新建目录）；失败在引导卡内给原因 | 全页数据；验证：选目录后统计出现 |
| `quick-open` | 控件 | 常驻 | 无目录给 Toast「先选择资源目录」；打开失败给错误 Toast | 资源目录；验证：目录被删后点它不静默 |
| `cards` | 控件（组件，4 张卡） | 数值未加载为 `0` / `—` | 作品、文件、已用、待确认都可点，跳对应页面与视图；待确认跳 `crawler?tab=pending` | 抓取页同源计数；验证：待确认 2 条时卡片显示 2 |
| `table-recent` | 控件（组件） | 空态带「去资源页添加文件」 | 点行跳 `library?path=` 并自动打开该文件抽屉 | 资源页深链；验证：文件不存在时给提示 |
| `head-recent` / `head-tasks` / `head-sync` / `head-storage` / `head-quick` | 控件（组件，面板头） | 右侧链接常驻 | 分别跳资源页、抓取页、同步页、资源页 | 深链校验；验证：链接目标存在 |
| `tasks` / `sync` / `storage` / `topbar-meta` / `recent-count` / `guide` / `guide-err` / `content` / `body` / `side-root` / `recent-err` / `recent-empty` / `recent-empty-link` / `stat-*` | 容器 / 文案 | 未选目录整页引导；sidecar 停时任务卡写「抓取服务未启动」；设备接口失败写「同步摘要加载失败」，不显示 0 台 | 无点击 | 由 `load`、`loadCrawlerSummary`、`loadSyncSummary` 驱动 |

#### 5.2.1.5 同步页（15 个 id）

| id | 类型 | 初始 / 禁用 | 点击与反馈 | 联动 / 验证 |
|---|---|---|---|---|
| `pair` | 控件 | 常驻；生成中禁用并改文案 | 同时取二维码（2 分钟）与 6 位配对码（5 分钟）；二维码过期置灰并提示重新生成 | 设备清单；验证：过期后按钮仍可重新生成新码 |
| `table-devices` | 控件（组件） | 列：设备 / 绑定时间 / 状态 / 操作 | 解绑需确认；失败给原因，成功 Toast | 状态卡计数；验证：解绑后行消失、计数减一 |
| `table-rejected` | 控件（组件） | 默认露 5 行 | 解除需确认（保留从严），成功后 Toast「手机下次同步会重新上传」 | `rejected-toggle`；验证：解除后行消失 |
| `rejected-toggle` | 控件 | 超过 5 行才出现，文案带总数 | 展开/收起当前清单 | 拒收表；验证：6 条时出现、5 条时隐藏 |
| `stats-sync` | 控件（组件，4 张卡） | 登录状态/端口/绑定数/拒收数 | 纯展示 | 设备与拒收接口；验证：拒收数与表行数一致 |
| `notice` / `pair-qr` / `pair-check` / `pair-code` / `pair-result` / `head-devices` / `head-rejected` / `head-pair` / `devices-empty` / `rejected-empty` / `table-*` | 容器 / 文案 | 未选目录给 warning；二维码过期置灰 | 无点击 | 由 `loadStatus`、`loadRejected`、`refreshPairing` 驱动 |

#### 5.2.1.6 登录页（7 个 id）

| id | 类型 | 初始 / 禁用 | 点击与反馈 | 联动 / 验证 |
|---|---|---|---|---|
| `fields-login` | 控件（字段） | 预填上次用户名；锁定期输入禁用 | 回车提交 | 账号库；验证：回车与点按钮等价 |
| `submit` | 控件 | 提交中禁用并显示「登录中…」；锁定期禁用 | 401 给「用户名或密码不正确」；E_LOCKED 在卡片顶部显示剩余时间并禁用输入；网络异常给「服务不可用」 | 概览页；验证：锁定期点按钮无请求 |
| `qr-refresh` | 控件 | 默认隐藏，过期或生成失败才出现 | 重新生成二维码与核对码，恢复 2 分钟倒计时 | 锁定期禁用；验证：过期后不能继续扫，点它刷新 |
| `qr` / `check-code` / `error` / `lock-hint` | 容器 / 文案 | 二维码未生成显示占位；错误在左栏、锁定在卡片顶部 | 无点击 | 由 `refreshQr`、`applyLock`、`setError` 驱动 |

#### 5.2.1.7 首次运行（26 个 id）

| id | 类型 | 初始 / 禁用 | 点击与反馈 | 联动 / 验证 |
|---|---|---|---|---|
| `pick-root` | 控件（字段内） | 常驻 | 系统目录选择器；没有 preload 时退化为手输 | 第 1 步校验；验证：取消选择不推进 |
| `next-1` | 控件 | 目录为空给行内错误；请求中禁用并改文案 | `POST /onboarding/step`；失败显示服务端原因 | 进度落盘；验证：非法目录停在原步 |
| `back-2` / `back-3` / `back-4` | 控件 | 常驻 | 回上一步，已填内容保留 | 步骤条；验证：返回后数据不丢 |
| `next-2` | 控件 | 请求中禁用；密码先做「≥8 位、含字母数字、不等于用户名」 | 建号后存进度；若账号已存在（409）视为已建并继续，避免卡死 | 第 3 步；验证：存进度失败后重试能前进 |
| `pair-refresh` | 控件 | 默认隐藏，过期满 2 分钟出现 | 重新取二维码与核对码 | 同登录页同一张码；验证：过期提示与重新生成可用 |
| `skip-3` / `next-3` | 控件 | 常驻 | 都推进到第 4 步；`next-3` 额外查设备清单，真的多一台才写「已配对」 | 完成页摘要；验证：没扫码时摘要写未配对 |
| `finish` | 控件 | 请求中禁用并改文案 | `POST /onboarding/step` 失败留在第 4 步并提示；成功替换到登录页 | 主进程启动分流；验证：失败不闪回第 1 步 |
| `sum-root` / `sum-user` / `sum-pair` / `pair-qr` / `pair-check` / `ob-title` / `ob-lead` / `steps` / `step-label` / `fields-root` / `fields-account` / `fields-pair` / `err-1` / `err-1-text` / `err-2` / `err-2-text` / `toast` | 容器 / 文案 | 错误为空即收起；二维码过期置灰 | 无点击 | 由 `showStep`、`showError`、`refreshPairQr` 驱动 |

#### 5.2.1.8 行级动态控件（无固定 id）

| 控件 | 出现条件 | 契约 |
|---|---|---|
| 表格行勾选 / 表头全选 | 表格 `selectable` | 全选只选当前页；翻页后旧页勾选被剪掉；半选态与行选中同步 |
| 分页上一页 / 下一页 | 组件内建 | 首末页禁用；单页隐藏；翻页清勾选 |
| 页签 / 筛选 chip | 组件内建 | 当前项 `aria-selected` / `aria-pressed`；点当前项不重复请求 |
| 任务行：暂停 / 继续 / 重试 / 取消 | 由任务 state 决定 | 取消需确认；成功后 Toast + 刷新；不允许的状态不出按钮 |
| 待确认行：确认 / 忽略 / 删除 | 非 failed 行 | 确认失败提示「先匹配到作品」；忽略与删除成功后行消失 |
| 字幕行：重试 | failed / no_match | 成功后 Toast + 刷新；配额 0 时禁用 |
| 配方行：编辑 / 复制 / 启停 / 删除 | 全部行 | 编辑拉详情；复制走新建；启停带 baseVersion；删除需确认 |
| 设备行：解绑 | 全部行 | 使用 `device_id`；确认后调用 unbind；失败给原因 |
| 拒收行：解除 | 全部行 | 确认后 DELETE；成功 Toast；失败提示可能已被处理 |
| 人物行：移除 | 作品抽屉 | 确认后删除关系；失败给原因；成功重开抽屉刷新 |
| 导入卡：取消 | 仅复制阶段 | 取消后任务标已取消；其它阶段不显示 |
| 对话框：确定 / 取消 | 共享 `ui.js` | 危险动作按钮走 danger；Esc 取消；Enter 确认；点遮罩取消 |

#### 5.2.1.9 对账与门禁（不遗漏的证明）

1. **基数对账**：7 个 `index.html` 共 177 个 `id`，每页数量见下表；§5.2.1.1–5.2.1.7 的台账逐页列全，控件有契约行、容器与文案有归属行，差值为 0。
2. **静态门禁**：`apps/pc/test/controls-wiring.test.ts` 断言每条 `<button id>` 都有 `addEventListener`（直接绑定或变量绑定），并断言页面没有 `href="#"` 假链接；新增死按钮会直接让测试红。
3. **运行矩阵**：改动后按「正常 / 失败（503、409、422）/ 空数据 / 禁用」四态逐控件点一遍，每步要求有可见反馈且 console 无未捕获异常。
4. **回归门**：`pnpm check` 末行 `check 全部通过`。

| 页面 | id 数（命令输出） | 台账覆盖 | 差值 |
|---|---|---|---|
| crawler | 42 | 42 | 0 |
| library | 33 | 33 | 0 |
| recipes | 29 | 29 | 0 |
| overview | 25 | 25 | 0 |
| onboarding | 26 | 26 | 0 |
| sync | 15 | 15 | 0 |
| login | 7 | 7 | 0 |
| 合计 | 177 | 177 | 0 |

取数命令：`Get-ChildItem -Recurse -Filter index.html apps\pc\src\renderer\pages` 后统计 `id="…"`；输出首行 `crawler : 42 ids -> sidebar,main,topbar-meta,bulk-action,…`。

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
