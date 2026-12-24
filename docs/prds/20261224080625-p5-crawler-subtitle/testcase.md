# P5 抓取与字幕 — 测试用例（testcase）

> **设计档**：全量（PRD §5.1 的 22 个功能点 F-P5-01..F-P5-22 逐个展开，不做抽样、不留空档；每个功能点按「正例 / 负例（失败面）/ 边界」三向派生，F 级 3–4 条，逐条列在 §5.1 覆盖账）
> **N=3**：每个功能点至少 3 条；硬约束「负例 + 边界 ≥ 正例」逐 F 成立（最紧的一档是 1 正 = 1 负 + 1 边，全部 22 个 F 都落在这档或更宽），全局 32 + 22 = 54 ≥ 22。
> **编写者**：senior-sdet
> **独立性声明**：本席未参与 P5 PRD 起草，也未参与 Q-1..Q-6 的六项裁定；本文件只依 `docs/prds/20261224080625-p5-crawler-subtitle/index.md`（已定稿，唯一需求源）逐条折用例，只记录测试设计与判据，不改 PRD、不改 `docs/prds/20261220220000_Begin/**` 设计稿、不改 `apps/crawler`、`apps/pc`、`packages/protocol` 任何代码，不裁决 PRD 与设计稿之间的口径分歧（分歧一律进 §6 问题项）。
> **被测件**：仓库 `d:\Seed\video-keeper` 的 P5 交付面 —— `apps/crawler`（sidecar：HTTP 服务、`crawler.db` 六表迁移、配方解析校验、任务执行、字幕 provider/配额/打分/落盘）、`apps/pc/src/main/crawler/supervisor.ts`、`apps/pc/src/main/library/merge.ts`（均为待建）、`packages/protocol` 的 7 个抓取错误码、`apps/pc/src/renderer/pages/{crawler,recipes}` 两个页面（待建）
> **依据件**：`docs/prds/20261224080625-p5-crawler-subtitle/index.md`（唯一需求源，已定稿）；口径只读参考 `docs/prds/20261220220000_Begin/` 下的 `servcies/pc/crawler/index.md`、`ui/pc/pages/crawler/index.md`、`ui/pc/pages/recipes/index.md`、`types/pc/index.md`、`types/pc/pages.md`、`types/ip.md`、`types/file.md`、`data-source.md`、`errors.md` 与两份 `preview.html`
> **执行环境**：Windows 10/11 + PowerShell 5 + Node 24 + pnpm（`package.json:4`「"packageManager": "pnpm@12.6.0"`、`:5`「"engines": { "node": ">=24.0.0" }」）；测试入口是各包 `scripts.test` 的 `node --test`（`apps/crawler/package.json:11`「"test": "node --test"`、`apps/pc/package.json:18`「"test": "node --test"`），Node 24 直跑 `.ts`（现成例：`apps/crawler/test/smoke.test.ts:1`「import test from 'node:test'」）

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| PC 侧测试命令（三段式） | 每条自动化用例固定三条：① `cd d:\Seed\video-keeper\apps\crawler`（PC 侧合并与页面用 `cd d:\Seed\video-keeper\apps\pc`）② `node --test test/<file>.test.ts` ③ `$LASTEXITCODE`，期望末值 `0` | 三段分开跑，不拼 `&&`（PowerShell 5 不支持）；`$LASTEXITCODE` 必须在 `node` 之后立刻读，期望 `0` |
| 全量门 | 仓库根 `pnpm check`，末行必须是 `check 全部通过` | `tools/dev/src/check.mjs:35`「  console.log('check 全部通过')」；check 依次跑 typecheck → gen-dirty → gen → gen-diff → test（`check.mjs:9-15`） |
| 测试名必须含 TC ID | 每个 `node --test` 用例标题（`test('…')` 第一参数）必须含本文件 TC 编号；跑完用 `Select-String -Path .\test\<file>.test.ts -Pattern 'TC-Bx-yy'` 命中 ≥ 1 | 否则退出码 0 只证明「没报错」，不证明「这条跑了」。**注意**：P3/P4 已占用同名 ID（`apps/pc/test/db.test.ts:10`「test('TC-B2-01 空目录首次启动建出四库'」、`apps/crawler/test/smoke.test.ts:5`「test('TC-B0-03 crawler 包可被类型检查与测试加载'」），故检索一律「文件名 + TC ID」双条件，见 §6 第 11 条 |
| 断言关键字 | 每条 TC 的判据里点名测试文件与断言关键字（如 `resume continues from checkpoint`、`dataVersion +1`）；关键字是给人复跑定位用的字符串，测试里用 `assert.match` / `assert.equal` 落地 | 与 PRD V-2..V-20 给的机判措辞对齐（PRD `index.md:209-227`） |
| 时间类一律注入时钟 | 10 分钟 `draftId` 有效期、7 天搜索缓存、配额窗口 `resetAt`、15 秒试跑超时、退避 3 次、连续失败阈值 5，全部用「可注入的 now / 可配的 timeout」在单测里直接改，不真等 | 与 PRD §4「所有出口判据用 `node --test` 与 `pnpm check` 机判」一致（`index.md:24`） |
| SQLite 断言不依赖外部 CLI | 直接 `new DatabaseSync(path)`（`node:sqlite`）断言，不调 `sqlite3.exe`；现成范式 `apps/pc/test/shards.test.ts:6`「import { DatabaseSync } from 'node:sqlite'」 | 避免「本机没装 sqlite3」导致用例不可复跑 |
| 命令书写（PowerShell 5） | 只用 `;` 分隔；不用 `&&`、`??`、三元、`-not`/`!` 混写；路径用 `.\` 相对当前目录；不用 bash 语法 | PowerShell 5 不解析 `&&`；`Test-Path` / `Get-Item` / `Select-String` 均为 5 自带 |
| 判据来源标注 | 每条标「直引」或「派生」：直引 = PRD 明文可机判（V 判据、F 描述原话、已裁的 Q-1..Q-6）；派生 = PRD 未写细节，由本席按 PRD 意图补的可机判形态，需开发确认 | 同 P3/P4/P6 范式 |
| 人工项写法 | 每条人工判据写明「谁看、看什么、留什么证据（截图文件名 / 控制台文本）」，并点名对照的 `preview.html` | §5.3 清单逐条给 |
| 现状基线不得写成已存在 | 本文件**没有**把任何「待建」项写成「已存在」；§0 后「仓库现状基线」10 行逐条带锚，凡现状缺的一律在 TC 前置里写「待建」 | 见下表 |
| 不测项（Q 已裁与 PRD 非目标，出现即越界用例） | 不测「直接开始抓取」旁路（Q-1 选 A 后页面少这条）；不测 Playwright/Chromium 与 `browser` 引擎实装（Q-2，只测 `E_UNSUPPORTED`）；不测 `library_ip` 加简介 / 海报 / 评分列（Q-3）；不测同进程模块形态（Q-4）；不测 0–100 整数置信度刻度（Q-5）；不测 `KEEPER_ASSRT_TOKEN` 环境变量入口（Q-6）；不测 P6 / P7（Android 播放与浏览、设置页七组、诊断包、分发）；不测 OpenSubtitles / SubDL / Whisper；不测真实影视站；不测 ASS 内嵌字幕提取；不测海报与简介字段 | 详见 §4 逐条清单 |
| 术语 | 见附录 A | 中文解释非空 |

仓库现状基线（逐条带锚，本席已读原文核实；**不得把下列任何一项写成「已存在」**）：

| # | 事实 | 锚 |
|---|---|---|
| 1 | `crawler.db` 迁移链只有 `target: 1` + `BASE_META`，**没有任何业务表** | `apps/pc/src/main/db/migrations/crawler.ts:5`「  target: 1,」、`:6`「  steps: { 1: BASE_META }」；`apps/pc/src/main/db/migrations/base.ts:9`「CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);」 |
| 2 | `crawler` 包只有一行常量，没有 HTTP 服务、没有迁移、没有 provider | `apps/crawler/src/index.ts:1`「export const CRAWLER_ENTRY = 'crawler-entry'」 |
| 3 | `crawler` 包**无任何运行时依赖**（无 `yaml`、无 HTTP 框架、无 sqlite 绑定），只有 `@keeper/tsconfig` | `apps/crawler/package.json:6-8`「  "devDependencies": {」/「    "@keeper/tsconfig": "workspace:*"」/「  },」 |
| 4 | `library_ip` 只有 `id / kind / content_type / title / year / shard / updated_at` 七列（`:21-29` 整段建表语句），元数据只有 `title` / `year` | `apps/pc/src/main/db/migrations/library.ts:21`「CREATE TABLE IF NOT EXISTS library_ip (」、`:25`「  title        TEXT NOT NULL,」、`:26`「  year         INTEGER,」、`:29`「);」 |
| 5 | `ipinfo` 分片的 `ip_node` 只取四列 `id, kind, title, year` | `apps/pc/src/main/library/shards.ts:44`「  const ipNode = db.prepare('SELECT id, kind, title, year FROM library_ip ORDER BY id').all()」 |
| 6 | `PCSettings` **无 token / provider / 凭证字段**，只有六键 | `apps/pc/src/main/config/settings.ts:8-15`「export interface PCSettings {」…「  notifyCrawl: boolean」 |
| 7 | `packages/protocol/src/errors.json` 共 20 键（会话 13 + 路径 2 + 同步 3 + `E_INTERNAL`），**7 个抓取码与 `E_UNSUPPORTED` 一个都没有** | 检索 `Select-String -Path .\packages\protocol\src\errors.json -Pattern 'E_SOURCE\|E_CRAWL\|E_SUB\|E_JOB\|E_UNSUPPORTED'` → 命中 0；`packages/protocol/src/errors.json:20`「  "E_INTERNAL": { "code": 9000, "message": "内部错误" }」 |
| 8 | 错误码进生成物：`errors.json` 改完必须 `pnpm gen`，`pnpm check` 会用 `git diff --exit-code` 拦「改了源没重生成」 | `tools/gen/src/index.ts:12`「const ERRORS_SRC = 'packages/protocol/src/errors.json'」；`tools/dev/src/check.mjs:13`「  { name: 'gen-diff', cmd: 'git', args: ['diff', '--exit-code', '--', ...GENERATED_DIRS], needsTrackedGenerated: true }」 |
| 9 | 渲染页只有 onboarding / login / overview / library / sync 五页，**无 crawler / recipes 页** | `apps/pc/src/renderer/pages/` 下五目录（Glob 命中 onboarding、login、overview、library、sync）；页面断言范式见 `apps/pc/test/pages.test.ts:7`「const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')」 |
| 10 | 主进程**无 crawler supervisor**，也无 `library/merge.ts`；`apps/pc/src/main` 下无 `crawler` 目录 | Glob `apps/pc/src/main/crawler/*` → 0 命中；`apps/pc/src/main/library/` 现有 `bind.ts` / `scan.ts` / `shards.ts` / `storage.ts` / `query.ts` / `watch.ts` / `candidate.ts` / `format.ts` / `identity.ts` / `reconcile.ts`，无 `merge.ts` |

现有测试入口（供「测试名带 TC ID」落地时复用，不是 P5 交付面）：`apps/crawler/test` 只有 `smoke.test.ts`；`apps/pc/test` 有 32 个 `.test.ts`（含 `shards.test.ts`、`db.test.ts`、`pages.test.ts`）；`packages/protocol/test/errors.test.ts` 存在（`packages/protocol/test/errors.test.ts:5`「const REQUIRED = [」），7 个抓取码的守护测试可落在该文件或新建文件。

---

## 1 R 表（需求点 → PRD 依据锚）

> 每条 R 给锚：**F 编号 + V 编号 + PRD 小节**，再补设计源 `path:line`（附该行原文子串）。依据锚 ≥ 2 项且来自 ≥ 2 个不同文件。
> 路径约定：`index.md` = 本目录 PRD（唯一需求源）；设计源省略前缀 `docs/prds/20261220220000_Begin/`，写作 `crawler/index.md:141` 这类相对路径；代码锚写仓库相对路径。

| R 编号 | 需求点 | PRD 依据锚（F + V + 小节 + 设计源/代码） |
|---|---|---|
| R-01 | `crawler.db` 迁移链从 `target 1` 升到 `2`，v2 脚本一次建出六张业务表（`crawl_source` / `crawl_job` / `crawl_result` / `subtitle_job` / `subtitle_result` / `crawl_meta`），不新建第二个库文件 | F-P5-01；V-2；§2 目标 1；§4 B0；`index.md:209`「`crawler.db` 迁移到 v2，六表齐全，空库可建」；`crawler/index.md:141`「CREATE TABLE crawl_source (」；`apps/pc/src/main/db/migrations/crawler.ts:5`「  target: 1,」；`apps/pc/src/main/db/paths.ts:5`「export const DB_FILES = ['user.db', 'sync.db', 'library.db', 'crawler.db'] as const」 |
| R-02 | 六表列名与类型逐字对齐设计 DDL；三个状态列值域可机判：`crawl_job.state` 七值、`crawl_result.match_status` 四值、`subtitle_result.state` 四值 | F-P5-01；V-2；§5.1；`index.md:181`「`crawler.db` 六表迁移（`crawl_source` / `crawl_job` / `crawl_result` / `subtitle_job` / `subtitle_result` / `crawl_meta`）」；`crawler/index.md:155`「  state           TEXT NOT NULL,           -- queued \| running \| paused \| done \| failed \| interrupted \| canceled」；`crawler/index.md:174`「  match_status   TEXT NOT NULL,            -- pending \| matched \| confirmed \| rejected」；`crawler/index.md:202`「  state           TEXT NOT NULL,           -- candidate \| downloaded \| bound \| rejected」 |
| R-03 | 四条索引按设计建：`idx_job_state` / `idx_result_job` / `idx_sjob_state` / `idx_sres_job` | F-P5-01；V-2；§5.1；`crawler/index.md:165`「CREATE INDEX idx_job_state ON crawl_job(state, created_at);」；`crawler/index.md:207`「CREATE INDEX idx_sres_job ON subtitle_result(job_id, state);」 |
| R-04 | `crawl_meta` 作键值表承载 schema 与配额键，配额键名固定为 `assrt.quota.remaining` / `assrt.quota.resetAt`，不另建配额表 | F-P5-01、F-P5-15；V-2、V-15；`crawler/index.md:210`「CREATE TABLE crawl_meta (」；`crawler/index.md:334`「- 余量写 `crawl_meta`：`assrt.quota.remaining`、`assrt.quota.resetAt`；重启后接着算，不重新开窗。」 |
| R-05 | 空库可建、二次打开幂等（`user_version` 停在 2 不抖动）、v1 旧库升 v2 时原有 `meta` 行保留，且不影响 `user.db` / `sync.db` / `library.db` 的版本 | F-P5-01；V-2；§4 B0 回滚「删 `crawler.db` 重建」；`index.md:167`「B0 \| `crawler.db` 六表迁移…\| 删 `crawler.db` 重建」；`apps/pc/src/main/db/migrate.ts:55`「      let version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version」；`apps/pc/src/main/db/migrate.ts:64`「          if (!isNew) backupDatabase(root, file, version)」 |
| R-06 | sidecar 监听地址只绑 `127.0.0.1`，不监听 `0.0.0.0`、不接受局域网请求 | F-P5-02；V-3；§5.2；`index.md:210`「sidecar 只监听 `127.0.0.1`；无 token 401」；`crawler/index.md:132`「- 只监听 `127.0.0.1`；每次启动生成新 token，Electron 通过 `Authorization` 传入。」；`crawler/index.md:15`「\| 提供本地 HTTP API 给 Electron \| 不监听公网、不接受局域网外部请求 \|」 |
| R-07 | 每次启动生成一次性 token，`Authorization` 缺失或错误一律 401；token 只存主进程内存，不入日志、不下发 renderer | F-P5-02；V-3；§3.3；`crawler/index.md:43`「3. 端口用 `0` 让系统分配，避免固定端口冲突；token 只保存在主进程内存。」；`crawler/index.md:132`「- 只监听 `127.0.0.1`；每次启动生成新 token，Electron 通过 `Authorization` 传入。」；`crawler/index.md:366`「- **renderer 不直连 sidecar 端口**：避免 token 泄露到页面；所有请求经主进程转发。」 |
| R-08 | `GET /health` 返回存活与版本，供 supervisor 握手后健康检查 | F-P5-02；V-3；§3.1 指针表；`crawler/index.md:115`「\| `GET /health` \| 存活与版本；Electron 启动握手用 \|」；`crawler/index.md:30`「├─ 崩溃重启（退避，最多 3 次）」 |
| R-09 | 启动时把上次残留的 `running` 任务一律置 `interrupted`，不写 `done`、不假装成功 | F-P5-02；V-3；§6 风险；`crawler/index.md:44`「4. 启动时把上次残留的 `running` 任务标为 `interrupted`，按检查点续跑或等用户确认。」；`crawler/index.md:95`「4. 任何时候被强杀，任务表中的 `running` 都会在下次启动转为 `interrupted`，不假装成功。」 |
| R-10 | 进程生命周期：`port=0` 由系统分配、单实例锁防重复起、`POST /shutdown` 优雅停止最多等 5 秒、超时由主进程杀进程树 | F-P5-02、F-P5-09；V-3、V-9；§0 Q-4；`index.md:20`「已裁：**A**。设计明确 sidecar 与 `CrawlerSupervisor`」；`crawler/index.md:19`「- **单实例**：同一台 PC 只允许一个 crawler sidecar；Electron 用单实例锁 + 端口/令牌发现。」；`crawler/index.md:92`「1. `POST /shutdown`，服务停止接新任务，等当前任务到检查点。」；`crawler/index.md:93`「2. 最多等 5 秒；超时由 Electron 杀进程树。」 |
| R-11 | 配方校验分两层：第一层 YAML 解析（语法、缩进、重复键），第二层结构校验；两层都过才允许保存，两层错误不互相掩盖 | F-P5-03；V-4；§1.2；`index.md:211`「结构校验：缺 `normalize.target` 拒；`rate.concurrency=3` 拒；错误带键路径」；`recipes/index.md:153`「- 校验分两层：**YAML 解析**（语法、缩进、重复键）与**结构校验**（上表）；两层都过才允许保存。」；`crawler/index.md:120`「\| `POST /sources/validate` \| 干跑：…\| 不落库 \|」 |
| R-12 | 错误定位分两类：语法错误给行号（+ 列号），结构错误给键路径（如 `fields.title.selector`）；不得只回一句「配方有错误」 | F-P5-03；V-4；§5.2；`recipes/index.md:162`「\| 行号 \| 语法错误给出行号与列号；结构错误给键路径（如 `fields.title.selector`） \|」；`errors.md:49`「\| `E_RECIPE_INVALID` \| 422 \| 抓取服务 \| YAML 或结构校验失败 \| 配方有错误，请看具体行号 \| 否 \|」 |
| R-13 | 必填项与枚举：`id`（小写字母/数字/连字符，编辑时不可改）、`name` 1–40 字、`engine ∈ {http,browser}`、`list.url` 含 `{page}` 或 `{cursor}`、`list.item` 非空、`list.pagination` 有终止条件、`fields` ≥ 1 且 `from ∈ {css,xpath,jsonld,api}`、`normalize.target ∈ 七型` | F-P5-03；V-4；§1.2；`recipes/index.md:144`「\| `engine` \| 是 \| 只能是 `http` / `browser` \|」；`recipes/index.md:146`「\| `list.url` \| 是 \| 含 `{page}` 或 `{cursor}` 之一 \|」；`crawler/index.md:251`「  target: "Movie"          # Movie / TVSeries / Season / Episode / Music / Album / Audiobook」 |
| R-14 | `rate` 上限：`concurrency ≤ 2`、`delayMs ≥ 300`，越界即拒（3 与 299 都拒） | F-P5-03；V-4；§1.2；`recipes/index.md:151`「\| `rate` \| 否 \| `concurrency` ≤ 2、`delayMs` ≥ 300 \|」；`crawler/index.md:261`「\| 限速 \| 并发 ≤ 2、请求间隔可配；同一域名串行 \|」 |
| R-15 | 多文档 YAML（`---` 分隔）一律拒绝且只给一个理由；`engine: browser` 结构上合法（本轮只是不实装引擎） | F-P5-03、F-P5-06；V-4、V-6；§0 Q-2；`index.md:18`「A 不改变 API、任务表与配方契约，`browser` 配方在干跑返 `E_UNSUPPORTED`」；`recipes/index.md:76`「- 一个文件只导一个配方；多文档 YAML（`---` 分隔）直接拒绝并提示。」 |
| R-16 | 七个抓取错误码补进 `packages/protocol/src/errors.json`，与 `errors.md` 同码同义：`E_SOURCE_EXISTS` 409 / `E_SOURCE_STALE` 409 / `E_RECIPE_INVALID` 422 / `E_SIDECAR_DOWN` 503 / `E_PROVIDER_AUTH` 502 / `E_QUOTA_EXCEEDED` 429 / `E_JOB_NOT_FOUND` 404 | F-P5-04；V-1；§1.4 第 3 条；`index.md:208`「七个 workspace 包全量类型检查通过，且协议包含 7 个抓取错误码」；`errors.md:49`「\| `E_RECIPE_INVALID` \| 422 \| 抓取服务 \| YAML 或结构校验失败 \| 配方有错误，请看具体行号 \| 否 \|」；`errors.md:53`「\| `E_JOB_NOT_FOUND` \| 404 \| 抓取服务 \| 任务已被清理 \| 任务不存在 \| 否 \|」；`packages/protocol/src/errors.json:20`「  "E_INTERNAL": { "code": 9000, "message": "内部错误" }」 |
| R-17 | 新码数值段与既有不冲突（会话 1001–1015、路径 1014/1015、同步 2001–2003、`E_INTERNAL` 9000）；既有 20 键一个不改名、不删 | F-P5-04；V-1；§1.4 第 3 条；`packages/protocol/src/errors.json:2`「  "E_BAD_CREDENTIAL": { "code": 1001, "message": "用户名或密码不正确" },」；`packages/protocol/src/errors.json:17`「  "E_REJECTED": { "code": 2001, "message": "文件被拒收" },」；`errors.md:7`「1. **一码一主**：每个码只有一个产生方；透传的码不重复定义。」 |
| R-18 | 干跑失败不是错误码：返回 HTTP 200 + `ok:false`，字段错误走 `fieldErrors`，不把干跑失败包装成 `E_RECIPE_INVALID` | F-P5-04、F-P5-06；V-1、V-6；§3.3；`errors.md:56`「- 干跑失败不是错误码：它是 `ok: false` 的正常响应，字段错误走 `fieldErrors`。」；`crawler/index.md:120`「\| `POST /sources/validate` \| 干跑：`{ sourceId?, yaml?, url, overrides? }` → `{ ok, itemCount?, samples?, fieldErrors, selectorErrors, recipeErrors }`；不落库 \|」 |
| R-19 | `POST /sources` 新建：`id` 重复返回 409 `E_SOURCE_EXISTS`；成功 `version = 1`，`enabled` 随体写入 | F-P5-05；V-5；§5.2；`crawler/index.md:117`「\| `POST /sources` \| 新建配方：YAML / JSON 正文 + `enabled`；`id` 重复返回 409，成功后 `version = 1` \|」；`recipes/index.md:184`「1. 新建调 `POST /sources`，`version = 1`；编辑调 `PUT /sources/:id`，`version + 1`。」 |
| R-20 | `PUT /sources/:id` 保存：必须带 `baseVersion`，落后返回 409 `E_SOURCE_STALE`；成功 `version + 1`；保存不影响运行中任务 | F-P5-05；V-5；§1.2；`recipes/index.md:185`「2. 编辑时带 `baseVersion`；服务端当前版本更高返回 409，页面提示「配方已被修改」并给「重新载入 / 覆盖」。」；`crawler/index.md:118`「\| `PUT /sources/:id` \| 更新配方：校验通过才写，`version + 1`；运行中任务仍用创建时的快照 \|」 |
| R-21 | `DELETE /sources/:id`：不级联删结果与待确认，运行中任务用快照跑完；删除后排队任务保持排队、启动时报「配方已删除」 | F-P5-05；V-5；§5.2；`crawler/index.md:119`「\| `DELETE /sources/:id` \| 删除配方：被运行中任务引用不阻止，任务用快照跑完 \|」；`recipes/index.md:206`「- 删除不影响 `crawl_result` 与待确认结果；来源 URL 仍可追溯。」 |
| R-22 | 编辑时 `id` 只读；`enabled = false` 只影响新建抓取下拉，不影响已建任务 | F-P5-05；V-5；§5.2；`recipes/index.md:165`「\| 只读项 \| 编辑已有配方时 `id` 只读，避免改 id 后任务引用断掉 \|」；`recipes/index.md:59`「- 停用只影响新建抓取的下拉，不影响已有任务。」 |
| R-23 | 干跑响应结构固定：`{ ok, itemCount, samples ≤ 5, fieldErrors, selectorErrors, recipeErrors }`，样本只带标题与年份 | F-P5-06；V-6；§2 目标 4；`index.md:213`「干跑不写 `crawl_result`；样本 ≤5；失败分列」；`crawler/index.md:120`「→ `{ ok, itemCount?, samples?, fieldErrors, selectorErrors, recipeErrors }`」；`recipes/index.md:174`「\| 结果 \| 通过：预估条目数 + 最多 5 条样本（标题 / 年份）；失败：字段与选择器错误分列 \|」 |
| R-24 | 干跑不落库：不写 `crawl_result`、不建 `crawl_job`、不产生字幕任务 | F-P5-06；V-6；§3.3；`recipes/index.md:175`「\| 不落库 \| 试跑结果不进 `crawl_result`，不产生任务 \|」；`crawler/index.md:120`「\| `POST /sources/validate` \| …；不落库 \|」 |
| R-25 | 干跑首屏 0 条结果判失败（`ok:false`）并给 `selectorErrors`，不把「选择器全失效」当成功 | F-P5-06；V-6；§6 风险；`index.md:250`「干跑把「0 条结果」判 `invalid` 并给 `selectorErrors`；任务首屏为 0 条时暂停并标原因」；`crawler/index.md:120`「…`selectorErrors`…」 |
| R-26 | 试跑/干跑超 15 秒中止并给「试跑超时」；`engine: browser` 的配方干跑返 `E_UNSUPPORTED`（Q-2 未实装引擎） | F-P5-06；V-6；§0 Q-2；`index.md:18`「`browser` 配方在干跑返 `E_UNSUPPORTED`」；`recipes/index.md:176`「\| 耗时 \| 超过 15 秒中止并提示「试跑超时，可换入口或降低页数」 \|」 |
| R-27 | `POST /jobs` 幂等：同 `sourceId + url` 在 `queued/running` 返回已有任务（同 id、不新增行）；任务已 `done/failed/canceled` 时允许再建一条新任务 | F-P5-07；V-7；§1.1；`index.md:214`「同 `sourceId+url` 两次创建只有 1 行任务且 id 相同」；`crawler/index.md:133`「- 任务创建幂等：同一 `sourceId + url` 在 `queued/running` 时返回已有任务，不重复抓。」 |
| R-28 | `POST /jobs` 必须带 10 分钟内的 `draftId`（Q-1）；缺失、过期、或 `draftId` 对应结论与本次 `sourceId + url` 不符一律 422，且不建任务 | F-P5-07；V-7；§0 Q-1、§7 已裁；`index.md:267`「Q-1 \| 干跑强制：`POST /jobs` 必须带 10 分钟内 `draftId`，缺失或过期 422」；`index.md:214`「过期 `draftId` → 422」；`crawler/index.md:134`「- **干跑不是必填步骤**：……过期（10 分钟）返回 422」（口径冲突见 §6 第 1 条） |
| R-29 | 创建任务时把 `recipe_json` 与 `version` 一并写入任务（`source_version`），之后改配方不影响该任务执行 | F-P5-07；V-7；§1.1、§3.3；`crawler/index.md:135`「- **配方版本快照**：任务创建时把 `recipe_json` 与 `version` 一并写入任务；之后改配方只影响新任务，运行中的任务不换配方。」；`crawler/index.md:154`「  source_version  INTEGER NOT NULL,        -- 创建时的配方版本；运行中不受编辑影响」 |
| R-30 | 入口 URL 必须是 `http` / `https`（其他协议直接拒）；新建抓取不触发任何字幕任务 | F-P5-07；V-7；§1.2；`ui/pc/pages/crawler/index.md:135`「\| 入口 URL \| 输入框 \| 必填；必须是 `http` / `https`；与配方的 `match` 不匹配时给黄色提示但不硬拦 \|」；`ui/pc/pages/crawler/index.md:175`「- 抓取与字幕是两条队列：新建抓取不触发字幕任务，字幕由资源库或手动补触发。」 |
| R-31 | 分页游标落 `checkpoint_json`；`pause` 后 `resume` 从检查点继续，不重抓已处理页（10 页任务 resume 后总请求数仍为 10） | F-P5-08；V-8；§5.2；`index.md:215`「检查点续跑：10 页任务 `pause` 后 `resume` 总请求数 = 10（不重抓首页）」；`crawler/index.md:159`「  checkpoint_json TEXT,                    -- 下一页游标 / 已处理 URL / 浏览器 storage 引用」 |
| R-32 | 限速：全局并发 ≤ 2、同一域名串行、`delayMs` 生效；超并发即排队，不并发发出 | F-P5-08；V-8；§1.1；`crawler/index.md:261`「\| 限速 \| 并发 ≤ 2、请求间隔可配；同一域名串行 \|」；`data-source.md:69`「\| 抓取并发 \| 单站点串行，全局并发 ≤ 2 \|」 |
| R-33 | 单条失败不终止任务（任务仍 `running`）；连续失败达阈值自动置 `paused`，任务行文案「已自动暂停：连续失败 5 次」 | F-P5-08；V-8；§5.2、§6 风险；`index.md:215`「连续 5 条失败自动 `paused`」；`crawler/index.md:263`「\| 失败 \| 单条目失败不终止任务；连续失败超阈值暂停任务 \|」；`ui/pc/pages/crawler/index.md:124`「- 连续失败达到阈值自动暂停的任务，行内要写「已自动暂停：连续失败 5 次」。」 |
| R-34 | 四个控制动作 `pause` / `resume` / `cancel` / `retry`；`retry` 只对 `failed` / `interrupted`；`cancel` 保留已产生结果 | F-P5-09；V-9；§5.2；`index.md:216`「`cancel` 保留已产生结果；`pause-all` 后 `running = 0`」；`crawler/index.md:124`「\| `POST /jobs/:id/pause` / `resume` / `cancel` \| 单任务控制 \|」；`ui/pc/pages/crawler/index.md:54`「- **取消要确认**：写明「已抓到的结果会保留，未完成的页面不再继续」。」；`ui/pc/pages/crawler/index.md:55`「- **重试只对 `failed` / `interrupted`**」 |
| R-35 | `pause-all` 之后 `running` 计数为 0；`paused` 不计入「未完成任务」数量 | F-P5-09；V-9；§5.2；`crawler/index.md:125`「\| `POST /jobs/pause-all` \| 退出前批量暂停 \|」；`crawler/index.md:67`「`paused` 不计入「未完成」数量，否则用户每次退出都会被拦。」 |
| R-36 | 退出三选一：继续抓取（取消退出）/ 暂停并退出（`running → paused`）/ 强制退出（`running → interrupted`，下次从检查点恢复）；崩溃退避重启最多 3 次；Windows 用 `taskkill /PID <pid> /T /F` 兜底 | F-P5-09；V-9；§0 Q-4、§6 风险；`index.md:270`「Q-4 \| 独立 sidecar + `CrawlerSupervisor`，含崩溃退避 3 次与退出三选一」；`index.md:216`「「暂停并退出」写 `paused` 而非 `interrupted`」；`crawler/index.md:64`「- **暂停并退出**：把 `running` 置 `paused`，优雅停浏览器与服务，下次启动继续。」；`crawler/index.md:65`「- **强制退出**：停进程树，`running` 置 `interrupted`，下次从检查点恢复。」；`crawler/index.md:94`「3. Windows 下 `child.kill()` 不一定能杀掉 Playwright 子进程，需要 `taskkill /PID <pid> /T /F` 兜底。」 |
| R-37 | 匹配阶段：唯一命中 → `matched` 且写 `matched_ip_id`；无命中或多命中 → 保持 `pending`；同一步不得写 `confirmed` | F-P5-10；V-10；§5.2；`index.md:217`「唯一命中 → `matched` 且 `0 ≤ confidence ≤ 1`；无命中 → `pending`；匹配阶段不写 `confirmed`」；`crawler/index.md:375`「2. 按标题、年份、季集号、时长与本地文件匹配；能唯一命中则 `matched`，否则保持 `pending`。」 |
| R-38 | `confidence` 存 0–1 实数（Q-5），落在 `crawl_result.confidence`；页面只在展示层 ×100 | F-P5-10；V-10；§0 Q-5；`index.md:271`「Q-5 \| `confidence` 存 0–1，页面 ×100，批量确认门槛 ≥ 0.8」；`types/pc/index.md:148`「  /** 匹配置信度，0–1 */」；`types/pc/index.md:149`「  confidence?: number;」 |
| R-39 | 综合分 = 标题 1.0 + 年份 0.3 + 季集号 0.2（时长与 hash 按设计顺序作补充维度），归一后落在 0–1；< 0.8 记低置信 | F-P5-10；V-10；§1.4、§6 风险；`data-source.md:26`「\| 匹配 \| 路径 / hash / 标题 + 年份 + 季集号；综合分 = 标题 1.0 + 年份 0.3 + 季集号 0.2，< 0.8 记为低置信度，不覆盖已有 IP、进待确认 \|」；`crawler/index.md:375`「2. 按标题、年份、季集号、时长与本地文件匹配…」 |
| R-40 | 「没匹配到」与「抓取失败」是两种状态：没匹配保持 `pending`，抓取失败进 `job.error` / `failed`；不得把 `pending` 记 `failed` | F-P5-10；V-10；§5.2；`crawler/index.md:381`「- 抓取失败与「没匹配到」是两种状态，不能都记成 failed。」；`ui/pc/pages/crawler/index.md:66`「\| 状态 \| `pending` 待确认 / `matched` 已匹配 / `confirmed` 已确认 / `rejected` 已忽略 \|」 |
| R-41 | 单条确认把 `match_status` 置 `confirmed` 并写 `matched_ip_id`；忽略置 `rejected`；两者都不改 `library_ip` | F-P5-11；V-11；§1.1；`crawler/index.md:376`「3. UI 展示待确认列表，用户确认后写 `confirmed` 并关联 `matched_ip_id`。」；`ui/pc/pages/crawler/index.md:72`「- **确认不是合并**：确认只标记状态，合并与分片重建由资源库异步完成；成功后列表少一行，不跳页。」 |
| R-42 | 批量确认门槛 ≥ 0.8，且由接口层校验：勾选里有一条 < 0.8 时整批 422，不依赖按钮置灰 | F-P5-11；V-11；§6 风险；`index.md:218`「批量确认含 0.79 时整批拒绝（422）；全 ≥0.8 后全部 `confirmed`」；`index.md:251`「接口层也校验门槛（422），不只靠按钮置灰」；`ui/pc/pages/crawler/index.md:71`「- **批量确认**：只允许置信度 ≥ 80 的结果；勾选里只要有一条 < 80，批量确认按钮置灰并提示先逐条看。」 |
| R-43 | 确认 ≠ 合并：确认只改 `crawl_result.match_status`，`library_ip.title/year` 在合并前一律不变 | F-P5-11；V-11；§5.2；`index.md:218`「确认不改 `library_ip`」；`ui/pc/pages/crawler/index.md:72`「- **确认不是合并**…」；`types/pc/pages.md:186`「- 任务与结果都只读服务算好的状态；页面不重算进度与置信度。」 |
| R-44 | 待确认默认筛选 `pending + matched`（已确认 / 已忽略需主动切）；确认前抽屉列出将覆盖的字段（标题 / 年份） | F-P5-11；V-11；§1.2；`ui/pc/pages/crawler/index.md:70`「- **默认筛选**：`pending` + `matched`…已确认与已忽略要主动切才看到。」；`ui/pc/pages/crawler/index.md:73`「- **低置信度不覆盖**：与本地已有元数据冲突时，确认弹窗要写明「会覆盖 标题 / 年份 / 简介」的具体字段。」 |
| R-45 | 合并只覆盖 `library_ip` 的 `title` / `year`（Q-3）；完整 payload 留在 `crawl_result.payload_json`，不新增列 | F-P5-12；V-12；§0 Q-3；`index.md:269`「Q-3 \| 合并只覆盖 `library_ip.title` / `year`，完整 payload 留 `crawl_result`」；`apps/pc/src/main/db/migrations/library.ts:25`「  title        TEXT NOT NULL,」；`apps/pc/src/main/db/migrations/library.ts:26`「  year         INTEGER,」 |
| R-46 | 合并后触发分片重建：`dataVersion:library` 只增（+1）；同内容二次合并不涨版本、不换文件；分片 `ip_node` 仍只有 `id/kind/title/year` 四列 | F-P5-12；V-12；§1.3；`index.md:219`「合并后 `library_ip.title` 更新、`dataVersion:library` +1；同内容二次合并版本不涨」；`apps/pc/src/main/library/shards.ts:44`「  const ipNode = db.prepare('SELECT id, kind, title, year FROM library_ip ORDER BY id').all()」；`apps/pc/src/main/library/shards.ts:88`「  if (previousHash === hash) {」 |
| R-47 | 合并失败不得把结果留在「已合并」：写分片失败要回退 `match_status` 并保留失败原因，抽屉保持打开显示原因 | F-P5-12；V-12；§4 B2 回滚；`index.md:169`「B2 \| …\| 只回退 `match_status` 到 `pending`，分片按 `dataVersion` 回滚」；`ui/pc/pages/crawler/index.md:110`「- 结果确认后若合并失败，抽屉保持打开并显示失败原因，不假装成功。」 |
| R-48 | 只有 `confirmed` 的结果能进 `ipinfo`；主进程不得为读抓取状态直连 `crawler.db` 建第二连接（单写者），只经 IPC / HTTP | F-P5-12；V-12；§6 风险；`index.md:256`「`crawler.db` 只由 sidecar 写；主进程只经 HTTP 读，不做第二连接」；`crawler/index.md:377`「4. PC 的元数据生成流程只消费 `confirmed` 的结果，生成 / 更新 `ipinfo` 分片。」 |
| R-49 | 入队前先看本地三处：同目录 `*.zh.srt`、已绑定字幕物料、内嵌字幕轨；命中任一即 `skipped` 且零 provider 请求 | F-P5-13；V-13；§5.2；`index.md:220`「同目录已有 `.zh.srt` → `skipped` 且 0 次 provider 请求；已绑定字幕 → `skipped`」；`crawler/index.md:306`「- 入队前先看本地：同目录 `*.zh.srt`、已绑定的字幕物料、内嵌字幕轨，有就 `skipped`。」 |
| R-50 | 「片名 + 年份」搜索结果缓存 7 天；窗口内同一部片不重复请求，命中缓存仍要打分 | F-P5-13；V-13；§1.4；`crawler/index.md:307`「- 「片名 + 年份」的搜索结果缓存 7 天，窗口内同一部片不重复请求。」；`data-source.md:49`「- 同一片名的搜索结果缓存 7 天；`no_match` 不自动重试；配额超限退避，不计失败。」 |
| R-51 | 入队三形态：入库后自动、单个 IP 手动、批量；批量仍逐条过限速；只补视频，音频歌词不走这里 | F-P5-13；V-13；§1.1；`crawler/index.md:303`「\| 手动补 \| 详情页 / 资源管理对单个 IP 发起 \|」；`crawler/index.md:304`「\| 批量补 \| 选中多个 IP 一次入队，仍逐条过限速 \|」；`crawler/index.md:308`「- 只补视频，音频歌词不走这里。」 |
| R-52 | provider 只暴露三方法 `search(query)` / `detail(subId)` / `download(url)`；上层不得出现 `if (provider === 'assrt')` 分支 | F-P5-14；V-14；§3.1 指针表；`index.md:221`「assrt 适配器实现 `search/detail/download` 三方法…上层无 provider 分支」；`crawler/index.md:287`「每个 provider 只暴露三个方法，调用方不写 `if (provider === 'assrt')`：」；`crawler/index.md:291`「\| `search(query)` \| 拿候选列表 \| 片名 / 文件名 / hash \|」 |
| R-53 | 凭证封装在 provider 内（assrt 用 `token=`）；provider 自声明 token 需求 / 限速 / 额度 / 支持语言，上层不感知差异 | F-P5-14；V-14；§5.2；`crawler/index.md:296`「- 凭证在 provider 内封装：assrt 用 `token=`，OpenSubtitles 用 `Api-Key` + `User-Agent`，上层不感知差异。」；`crawler/index.md:295`「- provider 自己声明：是否需要 token、限速、额度、支持语言。」 |
| R-54 | 配额：5 次/分钟，搜索 / 详情 / 下载共用一个令牌桶（不是每类各 5 次），并发固定 1；同窗口第 6 次拒 | F-P5-15；V-15；§1.1；`index.md:222`「同窗口第 6 次请求 → `E_QUOTA_EXCEEDED`」；`crawler/index.md:332`「- 搜索、详情、下载**共用一个令牌桶**，不是每类各 5 次；并发固定为 1。」；`data-source.md:45`「- **assrt 配额**按账号面板实际值 5 次/分钟，token 与 IP 共享；搜索、详情、下载共用一个令牌桶，不是每类各 5 次。」 |
| R-55 | 余量记账：`remaining` / `resetAt` 写 `crawl_meta`，重启接着算不重新开窗；`resetAt` 到点后 `remaining` 回 5 | F-P5-15；V-15；§5.2；`crawler/index.md:334`「- 余量写 `crawl_meta`：`assrt.quota.remaining`、`assrt.quota.resetAt`；重启后接着算，不重新开窗。」；`types/pc/index.md:347`「  /** 每分钟上限，取自账号面板实际值 */」 |
| R-56 | 命中 `30900 exceeding request limits`：任务退回 `queued`、按窗口退避、`attempts` 不变、不计失败、不弹错误 | F-P5-15、F-P5-18；V-15、V-18；§6 风险；`index.md:222`「`30900` 回 `queued` 且 `attempts` 不变」；`crawler/index.md:335`「- 命中 `30900 exceeding request limits` → 任务退回 `queued`，按窗口退避，**不计失败**。」；`crawler/index.md:357`「\| 配额超限（30900） \| 保持 `queued` \| 窗口退避，不计失败 \|」 |
| R-57 | 空 token 时字幕能力整体禁用且不发请求（`E_PROVIDER_AUTH` 只在真发请求后出现）；token 存 `secrets.json` 用 `safeStorage`，不入 `config.json`、不入日志（Q-6） | F-P5-15；V-15；§0 Q-6；`index.md:272`「Q-6 \| token 存 `secrets.json`（`safeStorage`），抓取页给最小配置抽屉，P7 迁移到设置页」；`data-source.md:56`「\| 存放 \| `%USERPROFILE%\.video-keeper\secrets.json`，`safeStorage` 加密 \|」；`data-source.md:57`「\| 禁止 \| 不进 `config.json`、不进 `resource`、不下发手机、不入日志、不进诊断包 \|」；`apps/pc/src/main/config/settings.ts:8`「export interface PCSettings {」 |
| R-58 | 字幕打分三项：片名 + 年份命中 40、文件名（release 组 / 分辨率）命中 30、hash 精确 50；总分即三项相加 | F-P5-16；V-16；§1.1；`crawler/index.md:342`「\| 打分 \| 片名 + 年份命中 40、文件名（release 组 / 分辨率）命中 30、hash 精确 50 \|」；`crawler/index.md:321`「    D --> F["打分：片名 / 文件名 / hash"]」 |
| R-59 | 三档阈值：≥ 60 自动绑定并落盘；40–59 进候选（`candidate`）不落盘；< 40 丢弃（`rejected`）；已有同语种不覆盖除非用户选替换 | F-P5-16；V-16；§5.2；`index.md:223`「55 分 → `candidate` 且不落盘；65 分 → `bound` 且落盘一次」；`crawler/index.md:343`「\| 阈值 \| ≥ 60 自动绑定；40–59 进待确认；< 40 丢弃 \|」；`crawler/index.md:347`「\| 覆盖 \| 已有同语种字幕不覆盖，除非用户在待确认里选替换 \|」 |
| R-60 | 落盘路径 `resource/media/subtitles/<ipId>/<lang>.<ext>`；压缩包只取与视频同名的字幕，取不到记 `no_match` + 原因 | F-P5-17；V-17；§5.2；`index.md:224`「落盘路径匹配 `media/subtitles/<ipId>/<lang>.<ext>`」；`crawler/index.md:344`「\| 落盘 \| `resource/media/subtitles/<ipId>/<lang>.<ext>`，压缩包只取与视频同名的字幕 \|」；`crawler/index.md:360`「\| 包内无可用字幕 \| `no_match` + 原因 \| 不重试，记录来源 URL \|」 |
| R-61 | 写库形态：`material`（字幕、`lang` 有值、`duration_ms` 空）+ `material_binding`（`role='subtitle'`）；每个语言留一份，不合并双语 | F-P5-17；V-17；§5.2；`crawler/index.md:346`「\| 写库 \| `material`（字幕、`lang` 有值、`duration_ms` 空）+ `material_binding`（`role=subtitle`） \|」；`crawler/index.md:345`「\| 多语言 \| 每个语言留一份，不合并成双语文件 \|」；`types/file.md:103`「  /** 字幕语种，如 zh-CN、ja-JP，用于播放时切换 */」 |
| R-62 | `no_match` 不自动重试，只能人工 `retry`；包内无字幕也记 `no_match` 不重试 | F-P5-18；V-18；§5.2；`index.md:225`「`no_match` 后手工重试才对」；`crawler/index.md:356`「\| 没搜到 / 分数不够 \| `no_match` \| 不自动重试，用户可手动 `retry` \|」；`ui/pc/pages/crawler/index.md:89`「- **不自动重试 `no_match`**：只能手动点重试；失败任务按退避重试，超过 3 次停下。」 |
| R-63 | `failed`（网络 / 5xx）退避重试 3 次后停下；`auth` 失败使队列暂停并提示配置 | F-P5-18；V-18；§5.2；`index.md:225`「`failed` 重试 3 次后停；`auth` 使队列暂停」；`crawler/index.md:359`「\| 网络 / 5xx \| `failed` \| 退避重试 3 次后停下 \|」；`crawler/index.md:358`「\| token 无效 / 空 \| `failed` + `auth` \| 提示配置，暂停队列 \|」 |
| R-64 | 磁盘写失败停队列并提示，不吞错、不自动无限重试 | F-P5-18；V-18；§6 风险；`crawler/index.md:361`「\| 磁盘写失败 \| `failed` \| 停止队列并提示，不吞错 \|」；`crawler/index.md:396`「\| 字幕包损坏 / 无字幕 \| 记 `no_match` 并留来源 URL，不重试 \|」 |
| R-65 | 抓取页四 Tab 各自计数与独立缓存（切 Tab 不刷新其它 Tab 列表）；侧栏徽标 = 待确认结果数 + 失败任务数，**不含运行中** | F-P5-19；V-19；§1.2；`index.md:226`「页面四 Tab 计数、配额条仅字幕 Tab…」；`ui/pc/pages/crawler/index.md:37`「\| Tab \| 四个，带计数；切 Tab 不刷新其它 Tab 的列表，各自有缓存 \|」；`ui/pc/pages/crawler/index.md:17`「- 侧栏徽标 = 待确认结果数 + 失败任务数；不把「运行中」计入。」 |
| R-66 | 配额条只在字幕 Tab 出现且常驻；显示 `remaining / limitPerMin` 与重置倒计时；余量 0 时「重试」「批量补」置灰、不弹错误 | F-P5-19；V-19；§1.2；`ui/pc/pages/crawler/index.md:38`「\| 配额条 \| 只在字幕 Tab 出现；常驻，不随滚动消失 \|」；`ui/pc/pages/crawler/index.md:87`「- **配额条**：显示 `remaining / limitPerMin`、窗口重置倒计时；余量为 0 时「重试」与「批量补」全部置灰，不弹错误。」；`types/pc/pages.md:184`「- 配额条常驻：`remaining` 为 0 时按钮置灰并显示重置时间，不让用户白点。」 |
| R-67 | token 未配置时整个字幕 Tab 禁用，只留「去设置」与「暂不补字幕」，不发请求；页面三态齐；sidecar 未启动不显示「0 个任务」 | F-P5-19；V-19；§1.2、§6 风险；`ui/pc/pages/crawler/index.md:88`「- **token 未配置**：整个字幕 Tab 进入禁用态，只留「去设置」与「暂不补字幕」；不发任何请求，其它 Tab 照常可用。」；`ui/pc/pages/crawler/index.md:116`「\| sidecar 未启动 \| 顶部 `NoticeVM`（danger）+ 列表禁用 \| 启动抓取服务 \|」；`ui/pc/pages/crawler/index.md:123`「- sidecar 未启动时不显示「0 个任务」，避免把服务故障说成没有数据。」 |
| R-68 | 配方库清单：名称/ID、引擎、匹配、状态、版本、更新时间、操作七列；一页 20 条按更新时间倒序；搜索只匹配名称与 id | F-P5-20；V-20；§1.2；`recipes/index.md:41`「\| 清单 \| 一页 20 条，按更新时间倒序；支持搜索名称 / id \|」；`recipes/index.md:61`「- 搜索只匹配名称与 id；不做全文检索。」；`ui/pc/pages/crawler/index.md:95`「- 清单列：名称 / ID、引擎、匹配、状态、版本、更新时间、操作。」 |
| R-69 | 编辑抽屉宽 900px（YAML 640 / 解析 260 并排），等宽 + 行号 + 300ms 防抖解析；结构错时保存禁用且禁用原因可读 | F-P5-20；V-20；§1.2；`index.md:227`「结构错误时保存禁用」；`recipes/index.md:42`「\| 编辑抽屉 \| 宽 900px，覆盖内容区、不遮侧栏；同一时刻只开一个 \|」；`recipes/index.md:43`「\| YAML 区 \| 等宽字体、显示行号、300ms 防抖解析 \|」；`recipes/index.md:237`「- 保存按钮的禁用原因要可读：`aria-describedby` 指向当前第一条校验错误。」 |
| R-70 | 导入与试跑：只收 `.yaml/.yml/.json`；> 256 KB 拒且不读内容；非 UTF-8 拒并给原因；多文档拒；`id` 冲突给「覆盖 / 另存为副本」，`-copy` 只试一次、仍冲突报 `E_SOURCE_EXISTS`；试跑不落库、超 15 秒中止、通过后结论保留 10 分钟 | F-P5-20；V-20；§1.2；`index.md:227`「导入 >256 KB 拒；GBK 拒；`id` 冲突给「覆盖 / 副本」」；`recipes/index.md:70`「\| 2 读取 \| 本地读文本，不进网络、不入库；超过 256 KB 直接拒绝 \|」；`recipes/index.md:87`「\| 严格 UTF-8 解码失败 \| 非 UTF-8（可能是 GBK / GB18030） \| 拒绝，不自动转码 \|」；`recipes/index.md:96`「- 冲突时只尝试一次 `-copy` 后缀。」；`recipes/index.md:97`「- 生成后重新查重并做格式校验（小写、数字、连字符）；`-copy` 仍冲突则报 `E_SOURCE_EXISTS`，要求用户手动改 `id`。」；`recipes/index.md:179`「- 试跑通过后保存，服务端把草稿的解析结果作为一次「干跑结论」保留 10 分钟，新建抓取可直接复用。」 |
| R-71 | 两份 `preview.html` 逐区对照：抓取页四 Tab 布局 / 配额条 / 抽屉三段；配方库 900px 抽屉与试跑区 | F-P5-21；V-21；§5.2；`index.md:228`「两份预览逐区对照（四 Tab 布局、配额条、抽屉三段、配方库 900px 抽屉与试跑区）」；`ui/pc/pages/crawler/index.md:221`「\| [预览](preview.html) \| 本页的可交互静态稿 \|」；`recipes/index.md:270`「\| [预览](preview.html) \| 本页的可交互静态稿 \|」 |
| R-72 | 交付门：`pnpm check` 末行 `check 全部通过`；七个 workspace 包全量类型检查；自动化测试名可检索到 TC ID；改 `errors.json` 后必须 `pnpm gen` 且生成物已提交 | F-P5-22；V-22；§5.2；`index.md:229`「交付门全绿 \| `pnpm check` → 末行 `check 全部通过`」；`tools/dev/src/check.mjs:35`「  console.log('check 全部通过')」；`tools/gen/src/index.ts:12`「const ERRORS_SRC = 'packages/protocol/src/errors.json'」 |

**R 计数**：72 条（R-01..R-72），覆盖 F-P5-01..F-P5-22 全部 22 个功能点，无游离 R（每条都出现在 §2 的至少一行 V 里）。

---

## 2 V 覆盖表（验收项 → 折成的 R → 对应 TC）

> 首列严格对齐 PRD §5.2 的 V-1..V-22 全集（`index.md:208-229`），一行不漏、不新增 PRD 没有的 V。

| V | 判据摘要（PRD 原文锚） | 折成的 R | 对应 TC |
|---|---|---|---|
| V-1 | 七个 workspace 包类型检查通过，且协议包含 7 个抓取码与 `E_UNSUPPORTED`（共 8 个新键，`index.md:208`） | R-16、R-17、R-18 | TC-B0-11、TC-B0-12、TC-B0-13 |
| V-2 | `crawler.db` 迁移到 v2，六表齐全，空库可建（`index.md:209`） | R-01、R-02、R-03、R-04、R-05 | TC-B0-01、TC-B0-02、TC-B0-03 |
| V-3 | 只监听 `127.0.0.1`；无 token 401；启动把残留 `running` 置 `interrupted`（`index.md:210`） | R-06、R-07、R-08、R-09、R-10 | TC-B0-04、TC-B0-05、TC-B0-06 |
| V-4 | 结构校验：缺 `normalize.target` 拒；`rate.concurrency=3` 拒；错误带键路径（`index.md:211`） | R-11、R-12、R-13、R-14、R-15 | TC-B0-07、TC-B0-08、TC-B0-09、TC-B0-10 |
| V-5 | 配方版本：重复 id → 409；落后 `baseVersion` → 409；保存后 `version = 2`；删除不删结果（`index.md:212`） | R-19、R-20、R-21、R-22 | TC-B1-01、TC-B1-02、TC-B1-03、TC-B1-04 |
| V-6 | 干跑不写 `crawl_result`；样本 ≤5；失败分列（`index.md:213`） | R-23、R-24、R-25、R-26 | TC-B1-05、TC-B1-06、TC-B1-07 |
| V-7 | 同 `sourceId+url` 两次创建只有 1 行任务且 id 相同；过期 `draftId` → 422；配方改后 `source_version` 不变（`index.md:214`） | R-27、R-28、R-29、R-30 | TC-B1-08、TC-B1-09、TC-B1-10、TC-B1-11 |
| V-8 | 检查点续跑：10 页任务 `pause` 后 `resume` 总请求数 = 10；连续 5 条失败自动 `paused`（`index.md:215`） | R-31、R-32、R-33 | TC-B1-12、TC-B1-13、TC-B1-14、TC-B1-15 |
| V-9 | `cancel` 保留已产生结果；`pause-all` 后 `running = 0`；「暂停并退出」写 `paused` 而非 `interrupted`（`index.md:216`） | R-34、R-35、R-36 | TC-B1-16、TC-B1-17、TC-B1-18 |
| V-10 | 唯一命中 → `matched` 且 `0 ≤ confidence ≤ 1`；无命中 → `pending`；匹配阶段不写 `confirmed`（`index.md:217`） | R-37、R-38、R-39、R-40 | TC-B2-01、TC-B2-02、TC-B2-03 |
| V-11 | 批量确认含 0.79 时整批拒绝（422）；全 ≥0.8 后全部 `confirmed`；确认不改 `library_ip`（`index.md:218`） | R-41、R-42、R-43、R-44 | TC-B2-04、TC-B2-05、TC-B2-06、TC-B2-07 |
| V-12 | 合并后 `library_ip.title` 更新、`dataVersion:library` +1；同内容二次合并版本不涨；合并失败不回写 `confirmed`（`index.md:219`） | R-45、R-46、R-47、R-48 | TC-B2-08、TC-B2-09、TC-B2-10、TC-B2-11 |
| V-13 | 同目录已有 `.zh.srt` → `skipped` 且 0 次 provider 请求；已绑定字幕 → `skipped`（`index.md:220`） | R-49、R-50、R-51 | TC-B3-01、TC-B3-02、TC-B3-03 |
| V-14 | assrt 适配器实现 `search/detail/download` 三方法，token 只出现在请求头，上层无 provider 分支（`index.md:221`） | R-52、R-53 | TC-B3-04、TC-B3-05、TC-B3-06 |
| V-15 | 同窗口第 6 次 → `E_QUOTA_EXCEEDED`；`30900` 回 `queued` 且 `attempts` 不变；`resetAt` 后 `remaining` 回 5；空 token 不发请求（`index.md:222`） | R-54、R-55、R-56、R-57 | TC-B3-07、TC-B3-08、TC-B3-09、TC-B3-10 |
| V-16 | 50 分（仅 hash 命中）→ `candidate` 且不落盘；70 分（片名+年份 40 + 文件名 30）→ `bound` 且落盘一次；30 分 → 丢弃（`index.md:223`） | R-58、R-59 | TC-B3-11、TC-B3-12、TC-B3-13 |
| V-17 | 落盘路径匹配 `media/subtitles/<ipId>/<lang>.<ext>`；`material.lang` 有值且 `duration_ms` 为空；`material_binding.role = 'subtitle'`（`index.md:224`） | R-60、R-61 | TC-B3-14、TC-B3-15、TC-B3-16 |
| V-18 | `no_match` 后手工重试才对；`failed` 重试 3 次后停；`auth` 使队列暂停（`index.md:225`） | R-62、R-63、R-64 | TC-B3-17、TC-B3-18、TC-B3-19、TC-B3-20 |
| V-19 | 页面四 Tab 计数、配额条仅字幕 Tab、token 空时字幕 Tab 禁用、批量按钮在含低分时置灰（`index.md:226`） | R-65、R-66、R-67 | TC-B4-01、TC-B4-02、TC-B4-03、TC-B4-04 |
| V-20 | 导入 >256 KB 拒；GBK 拒；`id` 冲突给「覆盖 / 副本」；结构错误时保存禁用（`index.md:227`） | R-68、R-69、R-70 | TC-B4-05、TC-B4-06、TC-B4-07、TC-B4-08 |
| V-21 | 两份预览逐区对照（四 Tab 布局、配额条、抽屉三段、配方库 900px 抽屉与试跑区）（`index.md:228`） | R-71 | TC-B4-09、TC-B4-10、TC-B4-11（人工 TC） |
| V-22 | 交付门全绿（`index.md:229`） | R-72 | TC-B4-12、TC-B4-13、TC-B4-14（门禁 TC） |

覆盖完整性：V-1..V-22 共 22 行，无缺项（逐行对应 PRD `index.md:208-229`）；72 个 R 全部至少被一行 V 收口，无幽灵行、无游离 R。

三点说明：

1. **V-18 与 V-15、V-16 在 R 上有交叠**：R-56（`30900` 退避）同时被 V-15 与 V-18 收口——PRD 在 V-15 说「`attempts` 不变」、在 V-18 说「配额类不计失败」，本席不重复造 R，只做双挂（见 TC-B3-10、TC-B3-20）。
2. **V-21 采「R + 人工 TC」形态**：判据不可机判（逐区视觉对照），故 TC-B4-09/10/11 全部标「人工」，并在 §5.3 给「谁看 / 看什么 / 留什么证据」。
3. **V-22 采「R + 门禁 TC」形态**：TC-B4-12/13/14 标「门禁」，判据只认 `pnpm check` 末行与退出码，不认「我本地跑过了」。

---

## 3 用例明细

### 3.0 用例总览

| TC | R | F | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|---|
| TC-B0-01 | R-01、R-02 | F-P5-01 | B0 | 正例 | 直引 |
| TC-B0-02 | R-02、R-03 | F-P5-01 | B0 | 负例 | 派生 |
| TC-B0-03 | R-04、R-05 | F-P5-01 | B0 | 边界 | 直引 |
| TC-B0-04 | R-06、R-07、R-08 | F-P5-02 | B0 | 正例 | 直引 |
| TC-B0-05 | R-07 | F-P5-02 | B0 | 负例 | 直引 |
| TC-B0-06 | R-09、R-10 | F-P5-02 | B0 | 边界 | 直引 |
| TC-B0-07 | R-11、R-13 | F-P5-03 | B0 | 正例 | 直引 |
| TC-B0-08 | R-12、R-13 | F-P5-03 | B0 | 负例 | 直引 |
| TC-B0-09 | R-14、R-15 | F-P5-03 | B0 | 负例 | 直引 |
| TC-B0-10 | R-12、R-15 | F-P5-03 | B0 | 边界 | 派生 |
| TC-B0-11 | R-16 | F-P5-04 | B0 | 正例 | 直引 |
| TC-B0-12 | R-17 | F-P5-04 | B0 | 负例 | 派生 |
| TC-B0-13 | R-16、R-18 | F-P5-04 | B0 | 边界 | 直引 |
| TC-B1-01 | R-19、R-20 | F-P5-05 | B1 | 正例 | 直引 |
| TC-B1-02 | R-19 | F-P5-05 | B1 | 负例 | 直引 |
| TC-B1-03 | R-20 | F-P5-05 | B1 | 负例 | 直引 |
| TC-B1-04 | R-21、R-22 | F-P5-05 | B1 | 边界 | 直引 |
| TC-B1-05 | R-23 | F-P5-06 | B1 | 正例 | 直引 |
| TC-B1-06 | R-24 | F-P5-06 | B1 | 负例 | 直引 |
| TC-B1-07 | R-25、R-26 | F-P5-06 | B1 | 边界 | 直引 |
| TC-B1-08 | R-27、R-29 | F-P5-07 | B1 | 正例 | 直引 |
| TC-B1-09 | R-28 | F-P5-07 | B1 | 负例 | 直引 |
| TC-B1-10 | R-30 | F-P5-07 | B1 | 负例 | 直引 |
| TC-B1-11 | R-27、R-29 | F-P5-07 | B1 | 边界 | 派生 |
| TC-B1-12 | R-31 | F-P5-08 | B1 | 正例 | 直引 |
| TC-B1-13 | R-33 | F-P5-08 | B1 | 负例 | 直引 |
| TC-B1-14 | R-32 | F-P5-08 | B1 | 负例 | 直引 |
| TC-B1-15 | R-31、R-33 | F-P5-08 | B1 | 边界 | 派生 |
| TC-B1-16 | R-34 | F-P5-09 | B1 | 正例 | 直引 |
| TC-B1-17 | R-34、R-36 | F-P5-09 | B1 | 负例 | 直引 |
| TC-B1-18 | R-35、R-36 | F-P5-09 | B1 | 边界 | 直引 |
| TC-B2-01 | R-37、R-39 | F-P5-10 | B2 | 正例 | 直引 |
| TC-B2-02 | R-40 | F-P5-10 | B2 | 负例 | 直引 |
| TC-B2-03 | R-38、R-39 | F-P5-10 | B2 | 边界 | 直引 |
| TC-B2-04 | R-41 | F-P5-11 | B2 | 正例 | 直引 |
| TC-B2-05 | R-42 | F-P5-11 | B2 | 负例 | 直引 |
| TC-B2-06 | R-43 | F-P5-11 | B2 | 负例 | 直引 |
| TC-B2-07 | R-42、R-44 | F-P5-11 | B2 | 边界 | 派生 |
| TC-B2-08 | R-45、R-46 | F-P5-12 | B2 | 正例 | 直引 |
| TC-B2-09 | R-47 | F-P5-12 | B2 | 负例 | 直引 |
| TC-B2-10 | R-48 | F-P5-12 | B2 | 负例 | 直引 |
| TC-B2-11 | R-46 | F-P5-12 | B2 | 边界 | 直引 |
| TC-B3-01 | R-49 | F-P5-13 | B3 | 正例 | 直引 |
| TC-B3-02 | R-49 | F-P5-13 | B3 | 负例 | 直引 |
| TC-B3-03 | R-50、R-51 | F-P5-13 | B3 | 边界 | 派生 |
| TC-B3-04 | R-52 | F-P5-14 | B3 | 正例 | 直引 |
| TC-B3-05 | R-52 | F-P5-14 | B3 | 负例 | 直引 |
| TC-B3-06 | R-53 | F-P5-14 | B3 | 边界 | 直引 |
| TC-B3-07 | R-54、R-55 | F-P5-15 | B3 | 正例 | 直引 |
| TC-B3-08 | R-54 | F-P5-15 | B3 | 负例 | 直引 |
| TC-B3-09 | R-57 | F-P5-15 | B3 | 负例 | 直引 |
| TC-B3-10 | R-55、R-56 | F-P5-15 | B3 | 边界 | 直引 |
| TC-B3-11 | R-58、R-59 | F-P5-16 | B3 | 正例 | 直引 |
| TC-B3-12 | R-59 | F-P5-16 | B3 | 负例 | 直引 |
| TC-B3-13 | R-58、R-59 | F-P5-16 | B3 | 边界 | 直引 |
| TC-B3-14 | R-60、R-61 | F-P5-17 | B3 | 正例 | 直引 |
| TC-B3-15 | R-60 | F-P5-17 | B3 | 负例 | 直引 |
| TC-B3-16 | R-61 | F-P5-17 | B3 | 边界 | 派生 |
| TC-B3-17 | R-62 | F-P5-18 | B3 | 正例 | 直引 |
| TC-B3-18 | R-63 | F-P5-18 | B3 | 负例 | 直引 |
| TC-B3-19 | R-64 | F-P5-18 | B3 | 负例 | 直引 |
| TC-B3-20 | R-62、R-63 | F-P5-18 | B3 | 边界 | 派生 |
| TC-B4-01 | R-65、R-66 | F-P5-19 | B4 | 正例 | 直引 |
| TC-B4-02 | R-67 | F-P5-19 | B4 | 负例 | 直引 |
| TC-B4-03 | R-65 | F-P5-19 | B4 | 负例 | 派生 |
| TC-B4-04 | R-66、R-67 | F-P5-19 | B4 | 边界 | 直引 |
| TC-B4-05 | R-68、R-69 | F-P5-20 | B4 | 正例 | 直引 |
| TC-B4-06 | R-70 | F-P5-20 | B4 | 负例 | 直引 |
| TC-B4-07 | R-69 | F-P5-20 | B4 | 负例 | 直引 |
| TC-B4-08 | R-70 | F-P5-20 | B4 | 边界 | 直引 |
| TC-B4-09 | R-71 | F-P5-21 | B4 | 人工（正例向） | 直引 |
| TC-B4-10 | R-71 | F-P5-21 | B4 | 人工（负例向） | 直引 |
| TC-B4-11 | R-71 | F-P5-21 | B4 | 人工（边界向） | 派生 |
| TC-B4-12 | R-72 | F-P5-22 | B4 | 门禁（正例向） | 直引 |
| TC-B4-13 | R-72 | F-P5-22 | B4 | 门禁（负例向） | 派生 |
| TC-B4-14 | R-72 | F-P5-22 | B4 | 门禁（边界向） | 派生 |

合计 76 条。类型列里 F-P5-21 与 F-P5-22 的 6 条单列为「人工」「门禁」（它们仍各占「正例向 / 负例向 / 边界向」一格：TC-B4-09 人工正、TC-B4-10 人工负、TC-B4-11 人工边、TC-B4-12 门禁正、TC-B4-13 门禁负、TC-B4-14 门禁边），折算后三向为：**正例 22、负例 32、边界 22**，相加 = 76；计数口径见 §5.1 与 §7.1。

---

### 3.1 B0 明细（TC-B0-01 .. TC-B0-13）

> 本批测试文件：`apps/crawler/test/db.test.ts`（V-2）、`apps/crawler/test/sidecar.test.ts`（V-3）、`apps/crawler/test/recipe.test.ts`（V-4）、`packages/protocol/test/errors.test.ts`（V-1，改现有文件）。四者均**待建/待改**，现状只有 `apps/crawler/test/smoke.test.ts`。

#### TC-B0-01 六表迁移与 `user_version = 2`

- 覆盖：R-01、R-02（F-P5-01 / V-2）
- 批次：B0｜类型：正例｜判据来源：直引（V-2 原文「六表齐全，空库可建」`index.md:209`；§2 目标 1「建出 6 张业务表」`index.md:95`）
- 前置：现状 `apps/pc/src/main/db/migrations/crawler.ts:5`「  target: 1,」且只有 `BASE_META`（`BASE_META` 只建 `meta` 表，`base.ts:9`）；`apps/crawler/test/db.test.ts` **待建**；断言用 `node:sqlite` 的 `DatabaseSync` 直接读 `PRAGMA user_version` 与 `sqlite_master`（范式见 `apps/pc/test/shards.test.ts:6`）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/db.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db.test.ts -Pattern 'TC-B0-01'`
  4. `Select-String -Path ..\pc\src\main\db\migrations\crawler.ts -Pattern 'target: 2'`
- 预期：新建的 `crawler.db` 里有六张业务表，`user_version` 为 2，测试退出码 0。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`
  - `db.test.ts` 内断言名含 `six tables exist`（表名集合按集合比较，等于 `crawl_source`、`crawl_job`、`crawl_result`、`subtitle_job`、`subtitle_result`、`crawl_meta` 六个）与 `user_version = 2`
  - 步骤 3 命中 ≥ 1；步骤 4 命中 = 1（迁移链确实改到 `target: 2`，不是测试自己建表绕过迁移）
  - `sqlite_master` 里不存在重复前缀表（如 `crawl_source_v2`、`crawl_job_new`）——出现任一即判失败
  - 六表之外允许存在 `meta`（v1 遗留的 `BASE_META`），但 `meta` 缺失不判失败（v2 可自建 `crawl_meta` 替代，见 TC-B0-03）

#### TC-B0-02 列名 / 状态值域 / 索引与设计不一致即判失败

- 覆盖：R-02、R-03（F-P5-01 / V-2）
- 批次：B0｜类型：负例｜判据来源：派生（PRD V-2 只点了「六表齐全」，列名逐字与四条索引是本席按设计 DDL 补的可机判形态，见 §6 第 5 条）
- 前置：TC-B0-01 通过；`db.test.ts` 已能读 `PRAGMA table_info(...)` 与 `sqlite_master WHERE type='index'`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/db.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db.test.ts -Pattern 'state domain','index count'`
- 预期：列名与设计 DDL 逐字一致；三个状态列值域被机判拦；四条索引在。
- 判据：
  - `crawl_job` 列名序列含 `source_version`、`checkpoint_json`、`error`、`total_items`、`done_items`（缺任一即失败，锚 `crawler/index.md:154`「  source_version  INTEGER NOT NULL,        -- 创建时的配方版本；运行中不受编辑影响」、`:159`「  checkpoint_json TEXT,                    -- 下一页游标 / 已处理 URL / 浏览器 storage 引用」）
  - 值域可机判：把 `crawl_job.state` 写成 `running2` 时，**要么**被 `CHECK` 约束拒绝，**要么**测试里有白名单断言（`queued/running/paused/done/failed/interrupted/canceled` 七值）把 `running2` 判红；两者都没有即判失败
  - 断言名含 `state domain`（七值 + `pending/matched/confirmed/rejected` 四值 + `candidate/downloaded/bound/rejected` 四值，三处都要）
  - `sqlite_master WHERE type='index'` 中四个索引名全在，断言名含 `index count = 4`
  - `crawl_result.matched_ip_id` 与 `subtitle_job.ip_id` 都必须是普通 TEXT 列，不得出现 `REFERENCES`（设计明确是逻辑引用，`crawler/index.md:226`「`crawl_result.matched_ip_id` 是**逻辑引用**，指向 PC 的媒体索引，不建外键。」）

#### TC-B0-03 空库可建 / 二启幂等 / v1 升 v2 保留既有行（边界）

- 覆盖：R-04、R-05（F-P5-01 / V-2）
- 批次：B0｜类型：边界｜判据来源：直引（V-2「空库可建」`index.md:209`；§4 B0 回滚「删 `crawler.db` 重建」`index.md:167`）
- 前置：现状 `migrate.ts:64`「          if (!isNew) backupDatabase(root, file, version)」——非新库才备份；`apps/pc/test/db.test.ts:17`「test('TC-B2-02 四库 user_version 可读且 >= 1'」已存在，B0 不得把它打破
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/db.test.ts; $LASTEXITCODE`
  3. `cd d:\Seed\video-keeper\apps\pc`
  4. `node --test test/db.test.ts; $LASTEXITCODE`
  5. `Select-String -Path ..\crawler\test\db.test.ts -Pattern 'idempotent open keeps version'`
- 预期：两次建库版本不抖；v1 库升级后旧行保留；四库回归测试不受影响。
- 判据：
  - 连续两次 `ensureDatabases` 后 `crawler.db` 的 `user_version` 恒为 `2`，表数不变（断言名含 `idempotent open keeps version`）
  - 预置一个只有 v1（`meta` 表 + one row）的 `crawl.db` 再升级：`meta` 行仍在，六张新表建出，`user_version = 2`
  - 步骤 4 末值 = `0`（P3 的四库测试仍绿，`apps/pc/test/db.test.ts:13`「  assert.deepEqual([...r.created].sort(), [...DB_FILES].sort())」不得因新增表而红）
  - 删掉 `crawler.db` 后重新 `ensureDatabases` 不抛错（回滚手段可用）
  - 边界：`crawl_meta` 与 v1 的 `meta` 同时存在时不报「表已存在」

#### TC-B0-04 sidecar 起得来：只绑 loopback、`/health` 有版本

- 覆盖：R-06、R-07、R-08（F-P5-02 / V-3）
- 批次：B0｜类型：正例｜判据来源：直引（V-3 三条断言名 `index.md:210`）
- 前置：`apps/crawler/test/sidecar.test.ts` **待建**；`apps/crawler` 现在**无 HTTP 框架依赖**（`apps/crawler/package.json:6-8` 只有 `@keeper/tsconfig`），B0 需自行引入或用 `node:http`
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/sidecar.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\sidecar.test.ts -Pattern 'binds loopback only','health returns version'`
- 预期：服务只监听 `127.0.0.1`，端口由系统分配，`/health` 回版本；带正确 token 的请求被接受。
- 判据：
  - 断言名含 `binds loopback only`，且断言对象是 `server.address().address === '127.0.0.1'`（不是配置字符串）
  - 端口为系统分配的临时端口（`address().port > 0`，且不等于硬编码常量）
  - `GET /health` 带正确 `Authorization` → 200，body 含 `version` 字段
  - 断言名含 `health returns version`；步骤 2 末值 = `0`
  - 步骤 3 命中各 ≥ 1

#### TC-B0-05 缺 token / 错 token 一律 401，且 token 不进日志（负例）

- 覆盖：R-07（F-P5-02 / V-3）
- 批次：B0｜类型：负例｜判据来源：直引（V-3「无 token 401」`index.md:210`；§3.3「token 只在主进程内存，不落页面、不落日志」`index.md:153`）
- 前置：TC-B0-04 通过；sidecar 已注入可读的内存 logger（便于扫日志内容）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/sidecar.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\sidecar.test.ts -Pattern 'rejects missing token','token not logged'`
- 预期：无凭证、错凭证、过期凭证都回 401 且不返回业务数据；日志里搜不到 token 明文。
- 判据：
  - 不带 `Authorization` → 401；带 `Authorization: Bearer wrong` → 401；断言名含 `rejects missing token`
  - 401 响应 body 不含任务 / 结果 / 配方任何字段（只允许 `error` 字段）
  - 进程重启后旧 token 失效（新实例上带旧 token → 401），证明「每次启动生成新 token」
  - 注入的 logger 输出里，当前 token 字面量命中 = `0`（断言名含 `token not logged`）
  - 401 不产生副作用：`crawl_job` / `crawl_result` / `crawl_meta` 行数前后一致

#### TC-B0-06 残留 `running` 复位、单实例、`shutdown` 5 秒（边界）

- 覆盖：R-09、R-10（F-P5-02 / V-3、V-9 前置）
- 批次：B0｜类型：边界｜判据来源：直引（V-3「rejects missing token / resets running to interrupted」`index.md:210`；`crawler/index.md:44`）
- 前置：TC-B0-04/05 通过；测试可在启动前往 `crawl_job` 预置行
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/sidecar.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\sidecar.test.ts -Pattern 'resets running to interrupted'`
- 预期：残留 `running` 一律 `interrupted`；第二个实例起不来；`shutdown` 在 5 秒内退出。
- 判据：
  - 预置 1 行 `running` + 1 行 `queued` + 1 行 `paused`：启动后只有 `running` 行变 `interrupted`，另两行不变（断言名含 `resets running to interrupted`）
  - `interrupted` 行的 `finished_at` 不被写成「完成时间」，且不写 `done`
  - 第二个实例启动被拒（单实例锁或端口探测），且不新增第二个监听（断言 `single instance`）
  - `POST /shutdown` 后进程退出耗时 ≤ 5 秒（用可配上限注入，不真等 5 秒；断言 `shutdown within 5s`）
  - 边界：`crawl_job` 表为空时启动不报错

#### TC-B0-07 合法配方两层校验都过，四个模板可用

- 覆盖：R-11、R-13（F-P5-03 / V-4）
- 批次：B0｜类型：正例｜判据来源：直引（§2 目标 3「YAML 解析 + 结构校验给行号 / 键路径」`index.md:97`；`recipes/index.md:153`）
- 前置：`apps/crawler/test/recipe.test.ts` **待建**；**无 `yaml` 依赖**（`apps/crawler/package.json:6-8`），B0 需引入或在测试里用自带解析实现
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe.test.ts -Pattern 'valid recipe passes both layers'`
- 预期：设计样例配方通过两层校验；四个内置模板结构合法；http 与 browser 都能过结构层。
- 判据：
  - 设计样例（`crawler/index.md:236-253` 那段 YAML）解析成功，`normalize.target` 得到 `Movie`
  - 断言名含 `valid recipe passes both layers`
  - 四个模板 `generic-list` / `json-api` / `jsonld-page` / `cursor-list`（`crawler/index.md:270-275`）逐个结构校验通过
  - `engine: http` 与 `engine: browser` 都通过结构校验（browser 只是不实装，不在此判失败）
  - `fields` 含 `css` / `xpath` / `jsonld` / `api` 四种 `from` 各一条都能过

#### TC-B0-08 缺 `normalize.target` / 缺 selector 拒，且带键路径（负例）

- 覆盖：R-12、R-13（F-P5-03 / V-4）
- 批次：B0｜类型：负例｜判据来源：直引（V-4 原文「缺 `normalize.target` 拒…错误带键路径」`index.md:211`）
- 前置：TC-B0-07 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe.test.ts -Pattern 'E_RECIPE_INVALID','fields.title.selector'`
- 预期：结构错误被拒，错误体带可定位的键路径，不是一句「配方有错误」。
- 判据：
  - 缺 `normalize.target` → 拒，错误码 `E_RECIPE_INVALID`，键路径含 `normalize.target`
  - `fields.title` 缺 `selector` → 拒，键路径含 `fields.title.selector`（V-4 点名这条）
  - 断言名含 `E_RECIPE_INVALID` 与 `fields.title.selector`；步骤 3 命中各 ≥ 1
  - `normalize.target` 写成 `movie`（小写）/ `Film`（不在七型）→ 拒
  - `list.pagination` 只有 `type: page` 没有 `max` / `endSelector` → 拒（无终止条件，`recipes/index.md:148`）
  - 错误体不直接抛上游解析器原文（`errors.md:9`「3. **不把上游原文丢给用户**」）

#### TC-B0-09 `rate` 越界、多文档、语法错三类都拒（负例）

- 覆盖：R-14、R-15（F-P5-03 / V-4）
- 批次：B0｜类型：负例｜判据来源：直引（V-4「`rate.concurrency=3` 拒」`index.md:211`；`recipes/index.md:151`、`:76`）
- 前置：TC-B0-07/08 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe.test.ts -Pattern 'rate limits','multi document rejected'`
- 预期：`concurrency=3`、`delayMs=299`、`---` 多文档、YAML 语法错四类都被拒，且各自错误可区分。
- 判据：
  - `rate.concurrency = 3` → 拒；`= 2` → 过（上下边界都测）
  - `rate.delayMs = 299` → 拒；`= 300` → 过
  - 多文档 YAML（`---` 分隔两段）→ 拒，理由只一条（断言名含 `multi document rejected`），不得只取第一段静默通过
  - YAML 语法错（缩进坏）→ 拒，错误带行号 ≥ 1；断言名含 `rate limits`
  - 四类错误的码/文案互不相同（不能都回同一句）

#### TC-B0-10 重复键 / 极值 / 行号起点（边界）

- 覆盖：R-12、R-15（F-P5-03 / V-4）
- 批次：B0｜类型：边界｜判据来源：派生（PRD 只要求「行号 + 键路径」，重复键与极值边界由本席补，见 §6 第 6 条邻域）
- 前置：TC-B0-09 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/recipe.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipe.test.ts -Pattern 'duplicate key','name length bounds'`
- 预期：重复键在解析层就被拒并指向第二处；空文件 / 只有注释被拒且行号不出现 0；`name` 与 `fields` 的极值边界正确。
- 判据：
  - 同一 map 写两个 `id:` → 拒（断言名含 `duplicate key`），错误行号指向第二次出现的那一行
  - 空文件、只有注释的文件 → 拒，且错误里不出现 `line: 0`（行号从 1 起）
  - `fields` 恰好 1 个 → 过；0 个 → 拒
  - `name` 40 字 → 过；41 字 → 拒（断言名含 `name length bounds`）
  - `id` 含大写 / 空格 / 下划线 → 拒；`a-1-b` → 过

#### TC-B0-11 七个抓取码进协议包且可被程序读到（正例）

- 覆盖：R-16（F-P5-04 / V-1）
- 批次：B0｜类型：正例｜判据来源：直引（V-1 机判命令 `index.md:208`）
- 前置：现状 `packages/protocol/src/errors.json` 20 键、7 码命中 0（见 §0 基线第 7 条）；`packages/protocol/test/errors.test.ts:5`「const REQUIRED = [」是现成的断言落点
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `node -e "const e=require('./packages/protocol/src/errors.json');console.log(['E_SOURCE_EXISTS','E_SOURCE_STALE','E_RECIPE_INVALID','E_SIDECAR_DOWN','E_PROVIDER_AUTH','E_QUOTA_EXCEEDED','E_JOB_NOT_FOUND','E_UNSUPPORTED'].every(k=>k in e))"`
  3. `pnpm gen; $LASTEXITCODE`
  4. `cd d:\Seed\video-keeper\packages\protocol`
  5. `node --test test/errors.test.ts; $LASTEXITCODE`
  6. `Select-String -Path .\test\errors.test.ts -Pattern 'TC-B0-11'`
- 预期：命令输出 `true`；生成物同步；协议包测试绿。
- 判据：
  - 步骤 2 输出恰为 `true`（PRD V-1 的原命令，不改写）
  - 步骤 3 末值 = `0`，且 `git status --porcelain packages/protocol/src/generated/errors.generated.ts` 为空（生成物已提交，见 `tools/gen/src/index.ts:15`「const ERRORS_TS = 'packages/protocol/src/generated/errors.generated.ts'」）
  - 步骤 5 末值 = `0`；`errors.test.ts` 的 `REQUIRED` 数组加入 7 码与 `E_UNSUPPORTED`（共 8 键）后仍绿
  - 8 码的 `code` 为数字、`message` 为非空中文字符串（沿用 `packages/protocol/test/errors.test.ts:14-17` 的断言形态）
  - 步骤 6 命中 ≥ 1

#### TC-B0-12 码值冲突 / 改名 / 删旧键即判失败（负例）

- 覆盖：R-17（F-P5-04 / V-1）
- 批次：B0｜类型：负例｜判据来源：派生（`errors.md` 只给 HTTP 语义、不给数值段；数值唯一性由本席按 `errors.json` 现状补，见 §6 第 6 条）
- 前置：TC-B0-11 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\packages\protocol`
  2. `node --test test/errors.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\errors.test.ts -Pattern 'code unique','legacy keys intact'`
- 预期：新码数值不与任何既有码重复；既有 20 键一个不少、一个不改名。
- 判据：
  - 断言名含 `code unique`：28 个键的 `code` 值两两不同
  - 断言名含 `legacy keys intact`：`E_BAD_CREDENTIAL`=1001、`E_REJECTED`=2001、`E_INTERNAL`=9000 三个抽样键的数值与 `packages/protocol/src/errors.json:2`、`:17`、`:20` 一致
  - 名字逐字一致：`E_QUOTA_EXCEEDED` 不得写成 `E_QUOTA_LIMIT`、`E_RECIPE_INVALID` 不得写成 `E_RECIPE_PARSE_ERROR`（`errors.md:47-53` 为准）
  - 8 码的数值段必须是 PRD §5.3 的 3001–3008（`index.md:235-244`），HTTP 语义与 `errors.md:47-62` 一致（409/409/422/503/502/429/404/415）
  - 步骤 2 末值 = `0`；步骤 3 命中各 ≥ 1

#### TC-B0-13 干跑失败不被包装成第 8 个错误码（边界）

- 覆盖：R-16、R-18（F-P5-04 / V-1、V-6）
- 批次：B0｜类型：边界｜判据来源：直引（`errors.md:56`「干跑失败不是错误码」；`errors.md:7`「一码一主」）
- 前置：TC-B0-11/12 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\packages\protocol`
  2. `node --test test/errors.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\errors.test.ts -Pattern 'validate failure is not an error code'`
- 预期：协议包里没有「干跑失败」专用码；干跑失败走 `ok:false`（在 TC-B1-05/06 判）。
- 判据：
  - 键集合里不存在 `E_VALIDATE_FAILED` / `E_DRY_RUN_FAILED` 这类语义重复的码（断言名含 `validate failure is not an error code`）
  - 键总数 = `28`（既有 20 + 本轮 8：7 个抓取码 + `E_UNSUPPORTED`，见 PRD §5.3 `index.md:235-244`）；多于 28 时，多出来的码必须逐条在 §6 记录并经 PRD 确认，否则判失败
  - 步骤 2 末值 = `0`

---

### 3.2 B1 明细（TC-B1-01 .. TC-B1-18）

> 本批测试文件：`apps/crawler/test/sources.test.ts`（V-5）、`validate.test.ts`（V-6）、`jobs-create.test.ts`（V-7）、`jobs-run.test.ts`（V-8）、`jobs-control.test.ts`（V-9）。全部**待建**。

#### TC-B1-01 新建 `version = 1`、保存 `version = 2`

- 覆盖：R-19、R-20（F-P5-05 / V-5）
- 批次：B1｜类型：正例｜判据来源：直引（V-5「保存后 `version = 2`」`index.md:212`；`crawler/index.md:117-118`）
- 前置：TC-B0-07 通过（校验可用）；`sources.test.ts` 待建；测试用临时 `crawler.db` 目录
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/sources.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\sources.test.ts -Pattern 'save bumps version to 2'`
- 预期：新建回 `version = 1`，带 `baseVersion = 1` 保存回 `version = 2`，清单可读到新版本。
- 判据：
  - `POST /sources` 成功 → `version = 1`、`enabled` 与请求体一致、`crawl_source` 新增 1 行
  - `PUT /sources/:id` 带 `baseVersion: 1` → `version = 2`；断言名含 `save bumps version to 2`
  - `GET /sources` 返回项含 `id` / `name` / `engine` / `enabled` / `match` / `version` 六字段（`crawler/index.md:116`）
  - 保存后 `recipe_json` 是规范化结果，能反序列化回 YAML 语义（不是原样字符串）
  - 步骤 2 末值 = `0`

#### TC-B1-02 重复 `id` 回 409 `E_SOURCE_EXISTS`，且不覆盖原行（负例）

- 覆盖：R-19（F-P5-05 / V-5）
- 批次：B1｜类型：负例｜判据来源：直引（V-5「重复 id → 409」`index.md:212`；`errors.md:47`）
- 前置：TC-B1-01 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/sources.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\sources.test.ts -Pattern 'E_SOURCE_EXISTS'`
- 预期：409 + `E_SOURCE_EXISTS`，原配方内容与版本不变。
- 判据：
  - HTTP `409`，body 的码字段 = `E_SOURCE_EXISTS`；步骤 3 命中 ≥ 1
  - 原行 `recipe_json` 与 `version` 保持不变（前后快照比对）
  - `crawl_source` 行数不变（没有插入第二行同 id）
  - 大小写不同的同 id（`Example-Site` vs `example-site`）按同一 id 处理（`id` 规则是小写字母数字连字符，`recipes/index.md:142`），返回 409 而不是 500

#### TC-B1-03 `baseVersion` 落后回 409 `E_SOURCE_STALE`（负例）

- 覆盖：R-20（F-P5-05 / V-5）
- 批次：B1｜类型：负例｜判据来源：直引（V-5「落后 `baseVersion` → 409」`index.md:212`；`recipes/index.md:185`）
- 前置：TC-B1-01 通过（已能造出 `version = 2`）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/sources.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\sources.test.ts -Pattern 'E_SOURCE_STALE'`
- 预期：落后版本保存被拒，当前内容不被覆盖，版本不前进。
- 判据：
  - 当前 `version = 2` 时带 `baseVersion: 1` → HTTP `409`、码 `E_SOURCE_STALE`；步骤 3 命中 ≥ 1
  - 被拒后 `recipe_json` 与 `version` 都不变（不能出现「先写后拦」）
  - 带正确 `baseVersion: 2` → 成功且 `version = 3`
  - 不带 `baseVersion` → 4xx 且不写库（具体码由 spec 定，本席不预设；见 §6 第 4 条）
  - `baseVersion` 为非数字（`"2"`、`null`）→ 4xx，不 500

#### TC-B1-04 删除不级联 / `id` 只读 / 停用只影响下拉（边界）

- 覆盖：R-21、R-22（F-P5-05 / V-5）
- 批次：B1｜类型：边界｜判据来源：直引（V-5「删除不删结果」`index.md:212`；`crawler/index.md:119`、`recipes/index.md:59`、`:165`）
- 前置：TC-B1-01/02 通过；能造出「有任务与结果引用该配方」的现场
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/sources.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\sources.test.ts -Pattern 'delete keeps results'`
- 预期：删配方不动任务与结果；改 `id` 被拒；停用只影响新建下拉。
- 判据：
  - `DELETE /sources/:id` 后 `crawl_result` 行数不变、`crawl_job` 行数不变（断言名含 `delete keeps results`）
  - 删除时有 `running` 任务 → 不阻止删除，该任务继续跑完且 `source_version` 不变（快照生效）
  - `PUT` 试图改 `id` → 4xx（0 命中改名的写入）；`GET /sources` 里 id 仍是原值
  - `enabled = false` 后「可选配方」查询（新建抓取用的那条）不含该行，但既有任务状态不变
  - 排队任务引用的配方被删 → 该任务启动时报「配方已删除」且状态不是 `done`（`recipes/index.md:207`）

#### TC-B1-05 干跑返回六字段，样本封顶 5 条

- 覆盖：R-23（F-P5-06 / V-6）
- 批次：B1｜类型：正例｜判据来源：直引（V-6「样本 ≤5」`index.md:213`；`crawler/index.md:120`）
- 前置：`validate.test.ts` 待建；能注入假抓取器（不真出网）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/validate.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\validate.test.ts -Pattern 'samples <= 5'`
- 预期：`{ ok, itemCount, samples, fieldErrors, selectorErrors, recipeErrors }` 六字段齐，`samples` 最多 5 条。
- 判据：
  - 响应含且仅含设计列的键（`ok` / `itemCount` / `samples` / `fieldErrors` / `selectorErrors` / `recipeErrors`）
  - 抓到 8 条时 `itemCount = 8` 而 `samples.length = 5`（断言名含 `samples <= 5`）
  - 样本项只有 `title` 与 `year` 两个键（`recipes/index.md:174`）
  - 通过时 `fieldErrors` 与 `selectorErrors` 都是空数组（不是 `undefined`）
  - 步骤 2 末值 = `0`

#### TC-B1-06 干跑写库即判失败（负例）

- 覆盖：R-24（F-P5-06 / V-6）
- 批次：B1｜类型：负例｜判据来源：直引（V-6「干跑不写 `crawl_result`」`index.md:213`；`recipes/index.md:175`）
- 前置：TC-B1-05 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/validate.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\validate.test.ts -Pattern 'validate writes nothing'`
- 预期：干跑前后三张表行数完全不变。
- 判据：
  - 干跑（成功与失败各一次）前后 `crawl_result` / `crawl_job` / `subtitle_job` 三表行数差 = 0；断言名含 `validate writes nothing`（V-6 原词）
  - `crawl_result` 计数 = `0` 时 V-6 判通过（PRD 明写「`crawl_result` 计数 0」）
  - 干跑不产生 `draftId` 之外的持久化痕迹；`crawl_meta` 里不写入干跑结论（结论只在内存 / 进程内缓存，10 分钟有效）
  - 步骤 3 命中 ≥ 1

#### TC-B1-07 0 条判失败 / 15 秒超时 / `browser` 返 `E_UNSUPPORTED`（边界）

- 覆盖：R-25、R-26（F-P5-06 / V-6）
- 批次：B1｜类型：边界｜判据来源：直引（§6 风险「0 条结果判 `invalid`」`index.md:250`；`recipes/index.md:176`；§0 Q-2「`browser` 配方在干跑返 `E_UNSUPPORTED`」`index.md:18`）
- 前置：TC-B1-05/06 通过；超时上限可注入
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/validate.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\validate.test.ts -Pattern 'zero items is invalid','browser engine unsupported'`
- 预期：三种失败面各自可观察，且都不落库。
- 判据：
  - `itemCount = 0` → `ok:false` 且 `selectorErrors` 非空（断言名含 `zero items is invalid`）
  - 选择器全部失效（返回 HTML 里没有 `list.item`）→ `ok:false` + `selectorErrors` 指明具体字段路径
  - 注入超时上限 1ms → 返回超时结果（`ok:false` 且原因含「超时」），不抛未捕获异常、不写库
  - `engine: browser` → HTTP `415` 且码 `E_UNSUPPORTED`（断言名含 `browser engine unsupported`）
  - 四种失败都不产生 `crawl_result` 行（复用 TC-B1-06 的计数断言）

#### TC-B1-08 同 `sourceId + url` 两次创建只 1 行、id 相同

- 覆盖：R-27、R-29（F-P5-07 / V-7）
- 批次：B1｜类型：正例｜判据来源：直引（V-7 原文 `index.md:214`；`crawler/index.md:133`）
- 前置：`jobs-create.test.ts` 待建；`draftId` 生成链路可用（TC-B1-09 同批）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-create.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-create.test.ts -Pattern 'idempotent create returns same id'`
- 预期：第二次创建拿回同一个任务 id，数据库只有一行。
- 判据：
  - 两次 `POST /jobs`（同 `sourceId` + 同 `url`，两次都带合法 `draftId`）→ 返回同一个 `id`
  - `crawl_job` 行数 = `1`（断言名含 `idempotent create returns same id`）
  - 新任务的 `source_version` = 当前配方 `version`
  - 第一次创建后进入 `running`，第二次创建在 `running` 期仍返回同一任务（不是只在 `queued` 期幂等）
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1

#### TC-B1-09 `draftId` 缺失 / 过期 / 错配一律 422 且不建任务（负例）

- 覆盖：R-28（F-P5-07 / V-7、§0 Q-1）
- 批次：B1｜类型：负例｜判据来源：直引（Q-1「必须带 10 分钟内 `draftId`，缺或过期 422」`index.md:267`；V-7「过期 `draftId` → 422」`index.md:214`）
- 前置：TC-B1-08 通过；时钟可注入（不真等 10 分钟）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-create.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-create.test.ts -Pattern 'draft expired returns 422'`
- 预期：三种不合法 `draftId` 都 422，且不产生任务行。
- 判据：
  - 不带 `draftId` → HTTP `422`（Q-1 强制，不是 200）
  - `draftId` 由 10 分 01 秒前的干跑结论生成 → `422`（断言名含 `draft expired returns 422`）
  - `draftId` 属于另一组 `sourceId + url` → `422`（防止拿别的结论提交）
  - 三种情况下 `crawl_job` 行数 = `0`
  - 状态码不是 `500`；错误码不是 `E_SOURCE_STALE`（两者语义不同，`errors.md:48`）

#### TC-B1-10 非 `http/https` 入口被拒，且不触发字幕任务（负例）

- 覆盖：R-30（F-P5-07 / V-7）
- 批次：B1｜类型：负例｜判据来源：直引（`ui/pc/pages/crawler/index.md:135`「必须是 `http` / `https`」；`:175`「新建抓取不触发字幕任务」）
- 前置：TC-B1-08 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-create.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-create.test.ts -Pattern 'rejects non-http url'`
- 预期：`ftp://`、空串、相对路径、`file://` 都被拒；正常创建不产生字幕任务。
- 判据：
  - `url = 'ftp://example.com/a'` → 4xx 且不建任务（断言名含 `rejects non-http url`）
  - `url = ''` / `url = 'example.com/a'` / `url = 'file:///C:/x.mp4'` → 4xx
  - 合法 `https://example.com/movie/1` → 建任务成功（同批正例对照，防止一律拒）
  - `POST /jobs` 成功后 `subtitle_job` 行数 = `0`
  - 4xx 不写 `crawl_job`、不写 `crawl_result`

#### TC-B1-11 终态后再建是新任务；`draftId` 9:59 / 10:01 边界（边界）

- 覆盖：R-27、R-29（F-P5-07 / V-7）
- 批次：B1｜类型：边界｜判据来源：派生（PRD 只写「`queued/running` 时返回已有任务」，故 `done` 后可再建是本席按 `crawler/index.md:133` 反推的可机判形态；10 分钟边界按 Q-1 数值补）
- 前置：TC-B1-08/09 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-create.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-create.test.ts -Pattern 'recreate after done','draft window boundary'`
- 预期：幂等只在 `queued/running` 生效；时间窗口在 10 分钟处收紧。
- 判据：
  - 任务 `done` 后同 `sourceId + url` 再创建（带新合法 `draftId`）→ 新 `id`，行数 = `2`（断言名含 `recreate after done`）
  - 任务 `failed` / `canceled` 后同上，允许新建
  - `draftId` 生成于 9 分 59 秒前 → 通过；10 分 01 秒前 → `422`（断言名含 `draft window boundary`，用注入时钟）
  - 新任务的 `source_version` 取「创建时」的配方版本：期间把配方改到 v3 后新建的任务 `source_version = 3`，旧任务仍是 1/2
  - 步骤 2 末值 = `0`

#### TC-B1-12 10 页任务 `pause` 后 `resume` 总请求数 = 10

- 覆盖：R-31（F-P5-08 / V-8）
- 批次：B1｜类型：正例｜判据来源：直引（V-8 原文「总请求数 = 10（不重抓首页）」`index.md:215`）
- 前置：`jobs-run.test.ts` 待建；假抓取器可计数（每页记一次请求）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-run.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-run.test.ts -Pattern 'resume continues from checkpoint'`
- 预期：第 5 页暂停、恢复后从第 6 页继续，总请求仍 10。
- 判据：
  - 假抓取器计数：跑到第 5 页 `pause`，再 `resume` 到最后 → 请求总数 = `10`，且第 5 页只请求过 1 次（断言名含 `resume continues from checkpoint`）
  - `checkpoint_json` 非空，含下一页游标（`crawler/index.md:159`）
  - `done_items` 停在 5，恢复后递增到 10；`total_items = 10`
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1

#### TC-B1-13 连续 5 条失败自动 `paused`（负例）

- 覆盖：R-33（F-P5-08 / V-8）
- 批次：B1｜类型：负例｜判据来源：直引（V-8「连续 5 条失败自动 `paused`」`index.md:215`；`ui/pc/pages/crawler/index.md:124`）
- 前置：TC-B1-12 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-run.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-run.test.ts -Pattern 'pauses after 5 consecutive failures'`
- 预期：第 5 条连续失败后任务转 `paused`，原因可读。
- 判据：
  - 连续第 4 条失败后 `state` 仍为 `running`（边界，防止提前暂停）
  - 连续第 5 条失败后 `state = paused`（断言名含 `pauses after 5 consecutive failures`）
  - 暂停原因文案含「连续失败 5 次」（`ui/pc/pages/crawler/index.md:124` 原文）
  - 中间插入 1 条成功则计数清零：失败→失败→成功→失败×4 之后仍 `running`
  - `paused` 不是 `failed`（两种状态不能混，`crawler/index.md:381`）

#### TC-B1-14 并发峰值 ≤ 2、同域串行、`delayMs` 生效（负例）

- 覆盖：R-32（F-P5-08 / V-8）
- 批次：B1｜类型：负例｜判据来源：直引（`crawler/index.md:261`「并发 ≤ 2、请求间隔可配；同一域名串行」；`data-source.md:69`）
- 前置：TC-B1-12 通过；假抓取器能记录并发峰值与请求时刻
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-run.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-run.test.ts -Pattern 'concurrency never exceeds 2'`
- 预期：全局并发峰值恰为 2 以内、同域名恒为 1、间隔不小于 `delayMs`。
- 判据：
  - 峰值并发 ≤ `2`（断言名含 `concurrency never exceeds 2`）；峰值 = 3 即判失败
  - 同一域名同时进行中的请求数恒为 `1`（两个任务打同一域名也是串行）
  - 相邻请求时间差 ≥ `delayMs`（注入时钟推进，不真等）
  - 配方写 `concurrency: 3` 时该配方根本存不进去（在 TC-B0-09 已判），此处不再造非法配方
  - 步骤 2 末值 = `0`

#### TC-B1-15 单条失败不终止 + 末页断点续跑（边界）

- 覆盖：R-31、R-33（F-P5-08 / V-8）
- 批次：B1｜类型：边界｜判据来源：派生（PRD 只写「总请求数 = 10」与「连续 5 条暂停」，单条失败语义取自 `crawler/index.md:263`）
- 前置：TC-B1-12/13 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-run.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-run.test.ts -Pattern 'single failure does not abort'`
- 预期：零散失败不终止任务；最后一页暂停后恢复只补最后一页。
- 判据：
  - 第 3 条失败（前后都有成功）→ 任务仍 `running`，其余页照常抓（断言名含 `single failure does not abort`）
  - 失败条目计入 `error`/失败列表，`done_items` 不把它算成完成
  - 在第 10 页（末页）`pause` 再 `resume` → 只请求第 10 页，总请求数仍 `10`
  - 末页恢复完成后 `state = done`、`finished_at` 有值
  - 步骤 2 末值 = `0`

#### TC-B1-16 四个控制动作，`retry` 只放 `failed/interrupted`，`cancel` 保留结果

- 覆盖：R-34（F-P5-09 / V-9）
- 批次：B1｜类型：正例｜判据来源：直引（V-9「`cancel` 保留已产生结果」`index.md:216`；`crawler/index.md:124`、`ui/pc/pages/crawler/index.md:54-55`）
- 前置：`jobs-control.test.ts` 待建；能造出 `running` / `failed` / `interrupted` / `done` 四种现场
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-control.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-control.test.ts -Pattern 'cancel keeps results'`
- 预期：四动作各自落到正确状态；`retry` 的适用面被收紧；取消不动已抓结果。
- 判据：
  - `pause` → `paused`；`resume` → `running`；`cancel` → `canceled`（三步状态断言）
  - `cancel` 前后 `crawl_result` 行数不变（断言名含 `cancel keeps results`，V-9 原词）
  - 对 `done` 的任务 `retry` → 4xx（不允许重跑已完成任务）
  - 对 `failed` 与 `interrupted` 的 `retry` → 新一次 `running`（或同 id 回 `running` 且 `attempts` 递增），两者都要覆盖
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1

#### TC-B1-17 强杀后不得出现假 `done`（负例）

- 覆盖：R-34、R-36（F-P5-09 / V-9）
- 批次：B1｜类型：负例｜判据来源：直引（`crawler/index.md:95`「不假装成功」；§6 风险「sidecar 崩在任务中间假装成功」`index.md:254`）
- 前置：TC-B1-16 通过；能在任务中途停止 sidecar（测试内 `close()` 或杀子进程）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-control.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-control.test.ts -Pattern 'no fake done'`
- 预期：中断的任务在重启后是 `interrupted`，绝不出现 `done`；`finished_at` 不被伪造。
- 判据：
  - 任务跑到第 3 页时中止进程 → 重启后该行 `state = interrupted`（断言名含 `no fake done`）
  - 该行 `finished_at` 仍为 `NULL`，`done_items` 保留中止前的值
  - `crawl_result` 里已产生的行保留（不因中断被清）
  - `cancel` 后 `running` 计数 = `0`（`GET /jobs?state=running` 为空）
  - 不出现「`failed` 与 `interrupted` 混记成同一状态」

#### TC-B1-18 `pause-all` 与「暂停并退出」写 `paused` 而非 `interrupted`（边界）

- 覆盖：R-35、R-36（F-P5-09 / V-9）
- 批次：B1｜类型：边界｜判据来源：直引（V-9 原文 `index.md:216`；`crawler/index.md:64`、`:67`）
- 前置：TC-B1-16/17 通过；supervisor 的退出决策可单测（退出弹窗三选一）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/jobs-control.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\jobs-control.test.ts -Pattern 'pause all leaves zero running','pause-and-exit writes paused'`
- 预期：批量暂停后无 `running`；「暂停并退出」与「强制退出」写出不同状态。
- 判据：
  - 3 个 `running` + 2 个 `queued` 执行 `pause-all` 后 `running` 计数 = `0`（断言名含 `pause all leaves zero running`）
  - `pause-all` 后 `GET /jobs?state=running,queued` 返回 0（`paused` 不计入未完成，`crawler/index.md:67`）
  - 「暂停并退出」路径写 `paused`（断言名含 `pause-and-exit writes paused`）
  - 「强制退出」路径写 `interrupted`；两者在同一测试内对照，状态必须不同
  - 崩溃退避：注入 spawn 计数，连续崩溃 3 次后不再重启（第 4 次不 spawn）
  - 步骤 2 末值 = `0`

---

### 3.3 B2 明细（TC-B2-01 .. TC-B2-11）

> 本批测试文件：`apps/crawler/test/match.test.ts`（V-10）、`apps/crawler/test/confirm.test.ts`（V-11）、`apps/pc/test/crawler-merge.test.ts`（V-12，在 **pc 包**跑）。全部**待建**；`apps/pc/src/main/library/merge.ts` 现状不存在（§0 基线第 10 条）。

#### TC-B2-01 唯一命中 → `matched`，`confidence` 落在 0–1

- 覆盖：R-37、R-39（F-P5-10 / V-10）
- 批次：B2｜类型：正例｜判据来源：直引（V-10 原文 `index.md:217`；`crawler/index.md:375`）
- 前置：`match.test.ts` 待建；`library_ip` 可预置（`library.ts:21` 七列）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\match.test.ts -Pattern 'unique hit becomes matched'`
- 预期：命中唯一本地 IP 时写 `matched` + `matched_ip_id`，置信度是 0–1 实数。
- 判据：
  - 断言名含 `unique hit becomes matched`：`match_status = matched` 且 `matched_ip_id` 指向预置 IP
  - `0 ≤ confidence ≤ 1`（断言里同时判 `>= 0` 与 `<= 1`，V-10 原话）
  - 标题完全一致 + 年份一致时 `confidence` 应 > 0.8（按 `data-source.md:26` 的加权：1.0 + 0.3 → 归一后高位）
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1

#### TC-B2-02 没匹配不得记成 `failed`，匹配阶段不得写 `confirmed`（负例）

- 覆盖：R-40（F-P5-10 / V-10）
- 批次：B2｜类型：负例｜判据来源：直引（`crawler/index.md:381`「抓取失败与「没匹配到」是两种状态」；V-10「匹配阶段不写 `confirmed`」`index.md:217`）
- 前置：TC-B2-01 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\match.test.ts -Pattern 'no match stays pending'`
- 预期：无命中的结果保持 `pending`；匹配流程一次都不写 `confirmed`。
- 判据：
  - 无命中 → `match_status = pending`、`matched_ip_id` 为空（断言名含 `no match stays pending`）
  - 多命中（两个同名同年的本地 IP）→ 仍 `pending`，不随便挑一个
  - 匹配阶段结束后 `SELECT count(*) FROM crawl_result WHERE match_status='confirmed'` = `0`
  - 抓取失败（job）与没匹配（result）不共用同一状态字段语义：失败只出现在 `crawl_job.state/error`，`crawl_result.match_status` 不出现 `failed`
  - 步骤 2 末值 = `0`

#### TC-B2-03 0.79 / 0.80 置信度边界与 0–1 范围（边界）

- 覆盖：R-38、R-39（F-P5-10 / V-10、§0 Q-5）
- 批次：B2｜类型：边界｜判据来源：直引（Q-5「存 0–1，批量门槛 ≥ 0.8」`index.md:271`；`data-source.md:26`「< 0.8 记为低置信度」）
- 前置：TC-B2-01/02 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\match.test.ts -Pattern 'confidence thresholds'`
- 预期：0.79 与 0.80 分属低 / 高置信，刻度类型是浮点不是百分数。
- 判据：
  - 构造得分为 0.79 → 记低置信；0.80 → 记达标（断言名含 `confidence thresholds`，两点都断言）
  - 存库值不出现 `79` / `80` 这种百分数（`confidence <= 1` 断言即覆盖）
  - 标题一致但年份差 1 → 按加权仍低于 0.8（防止「标题对就满分」）
  - 结果里 `confidence` 为 `null`（未算）时的处理明确：要么不算 `matched`，要么记低置信，不允许崩
  - 浮点比较用 `>= 0.8` 且容差明确（建议整数化比较，见 §8）

#### TC-B2-04 单条确认 → `confirmed`，忽略 → `rejected`

- 覆盖：R-41（F-P5-11 / V-11）
- 批次：B2｜类型：正例｜判据来源：直引（`crawler/index.md:376`；`ui/pc/pages/crawler/index.md:66`）
- 前置：`confirm.test.ts` 待建；已能造出 `pending` / `matched` 结果
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/confirm.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\confirm.test.ts -Pattern 'single confirm sets confirmed'`
- 预期：确认把状态推进到 `confirmed` 并写 `matched_ip_id`；忽略推进到 `rejected`。
- 判据：
  - 单条确认 → `match_status = confirmed` 且 `matched_ip_id` 非空（断言名含 `single confirm sets confirmed`）
  - 忽略 → `match_status = rejected`，`matched_ip_id` 保持空或被清空（两选一但必须一致）
  - 确认后列表查询（默认筛选）不再含该行（`ui/pc/pages/crawler/index.md:72`「成功后列表少一行」）
  - 对已 `confirmed` 的行再次确认 → 幂等，不抛错、不产生第二条
  - 步骤 2 末值 = `0`

#### TC-B2-05 批量确认混入 0.79 → 整批 422（负例）

- 覆盖：R-42（F-P5-11 / V-11）
- 批次：B2｜类型：负例｜判据来源：直引（V-11「含 0.79 时整批拒绝（422）」`index.md:218`；§6 风险「接口层也校验门槛」`index.md:251`）
- 前置：TC-B2-04 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/confirm.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\confirm.test.ts -Pattern 'batch rejects low confidence'`
- 预期：一批里有一条低于门槛就整批不动，回 422；不出现部分成功。
- 判据：
  - 批次 = 2 条 0.9 + 1 条 0.79 → HTTP `422`（断言名含 `batch rejects low confidence`）
  - 整批 3 行状态**全部不变**（无部分写入）
  - 只靠接口判：绕过页面直接调接口也必须 422（证明不是按钮置灰兜的）
  - 批次里含 `pending`（无 confidence）的行 → 同样整批拒（不能把无置信度当达标）
  - 422 不写 `library_ip`、不重建分片（`dataVersion` 不变）

#### TC-B2-06 确认不改 `library_ip`（负例）

- 覆盖：R-43（F-P5-11 / V-11）
- 批次：B2｜类型：负例｜判据来源：直引（V-11「确认不改 `library_ip`」`index.md:218`；`ui/pc/pages/crawler/index.md:72`「确认不是合并」）
- 前置：TC-B2-04 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/confirm.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\confirm.test.ts -Pattern 'confirm does not touch library_ip'`
- 预期：确认动作只碰 `crawl_result` 一张表。
- 判据：
  - 确认前后 `library_ip` 的 `(id, title, year, updated_at)` 全等（断言名含 `confirm does not touch library_ip`）
  - 确认前后 `dataVersion:library` 不变（合并才动，见 TC-B2-08）
  - 确认动作在代码上只写 `crawl_result`：`SELECT * FROM crawl_result` 变，`library_ip` / `library_file` 不变
  - 若 `crawl_result.matched_ip_id` 指向的 IP 已被删，确认仍可成功但状态不得写成「已合并」
  - 步骤 2 末值 = `0`

#### TC-B2-07 全 ≥0.8 全部 `confirmed`；默认筛选与覆盖字段提示（边界）

- 覆盖：R-42、R-44（F-P5-11 / V-11）
- 批次：B2｜类型：边界｜判据来源：派生（V-11 只给「全 ≥0.8 后全部 `confirmed`」；默认筛选与覆盖字段文案出自 `ui/pc/pages/crawler/index.md:70`、`:73`）
- 前置：TC-B2-05 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/confirm.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\confirm.test.ts -Pattern 'batch all above threshold'`
- 预期：恰好全部达标时整批成功；0.80 本身放行。
- 判据：
  - 3 条全 0.80 → 整批 `confirmed`（断言名含 `batch all above threshold`），边界值不因浮点误差被拒
  - 3 条 = 0.80 / 0.80 / 0.801 → 全过
  - 默认筛选查询只返 `pending + matched`（`confirmed` / `rejected` 不出现）
  - 结果详情返回「将覆盖的字段」列表，只含 `title` / `year`（Q-3 只覆盖两列，不得列「简介」为将覆盖项；`ui/pc/pages/crawler/index.md:73` 的「简介」字样属设计稿口径差，见 §6 第 9 条）
  - 步骤 2 末值 = `0`

#### TC-B2-08 合并写 `title` 并让 `dataVersion:library` +1

- 覆盖：R-45、R-46（F-P5-12 / V-12）
- 批次：B2｜类型：正例｜判据来源：直引（V-12「`library_ip.title` 更新、`dataVersion:library` +1」`index.md:219`）
- 前置：`apps/pc/src/main/library/merge.ts` **待建**；`apps/pc/test/crawler-merge.test.ts` 待建；`buildShards` 已可用（`shards.ts:81`「export function buildShards(」）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'dataVersion +1','merge updates title only'`
- 预期：合并后 `library_ip.title` 变、分片 `dataVersion` 加一、分片 `ip_node` 仍四列。
- 判据：
  - 断言名含 `merge updates title only`：合并后 `title` 变为抓取值、`year` 按 payload 更新；`kind` / `content_type` / `shard` 不变
  - 断言名含 `dataVersion +1`：`library_meta` 的 `dataVersion:library` 从 `n` 变 `n+1`（范式见 `apps/pc/test/shards.test.ts:63`「  assert.equal(third.dataVersion, 2)」）
  - `library_ip` 未新增列（`PRAGMA table_info(library_ip)` 列数仍 7）
  - 分片 `ip_node` 每行仍只有 `id` / `kind` / `title` / `year` 四个键（`shards.ts:44` 的四列选择不变）
  - 步骤 2 末值 = `0`

#### TC-B2-09 合并失败不回写「已合并」（负例）

- 覆盖：R-47（F-P5-12 / V-12）
- 批次：B2｜类型：负例｜判据来源：直引（V-12「合并失败保持 `confirmed=0` 之外的 `pending`」`index.md:219`；`ui/pc/pages/crawler/index.md:110`）
- 前置：TC-B2-08 通过；能让写分片失败（注入 `write` 抛错，范式见 `shards.ts:39`「  write?: (path: string, value: unknown) => void」）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'failed merge rolls status back'`
- 预期：写分片抛错时结果状态回退、`dataVersion` 不前进、失败原因可读。
- 判据：
  - 注入 `write` 抛错 → 合并返回失败（断言名含 `failed merge rolls status back`）
  - 该结果 `match_status` 不再是 `confirmed`（回 `pending`，`index.md:169`「只回退 `match_status` 到 `pending`」）
  - `dataVersion:library` 不变；`library_ip.title` 不变（要么整事务回滚，要么先写库后写分片时把库也回滚）
  - 失败原因随响应返回（抽屉可显示），不是 `E_INTERNAL` 一句了事
  - 修好写入后重跑合并 → 成功且 `dataVersion` 只加 1（不跳号）

#### TC-B2-10 主进程直连 `crawler.db`、或非 `confirmed` 进分片即判失败（负例）

- 覆盖：R-48（F-P5-12 / V-12）
- 批次：B2｜类型：负例｜判据来源：直引（§6 风险「`crawler.db` 只由 sidecar 写；主进程只经 HTTP 读」`index.md:256`；`crawler/index.md:377`）
- 前置：TC-B2-08/09 通过
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Select-String -Path .\apps\pc\src\main -Include *.ts -Recurse -Pattern 'crawler.db'`
  3. `cd d:\Seed\video-keeper\apps\pc`
  4. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  5. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'only confirmed reach shards'`
- 预期：主进程不为抓取开第二连接；只有确认过的结果进分片。
- 判据：
  - 步骤 2 命中 `crawler.db` 的**连接**用法 = `0`（只允许出现字符串常量或注释；判法：命中行里不得同时出现 `DatabaseSync(`）
  - `crawl_result` 里 `pending` / `matched` / `rejected` 三种状态的结果都不进分片（断言名含 `only confirmed reach shards`）
  - 分片 payload 的变化只能由 `confirmed` 触发：只放 1 条 `pending` 时 `dataVersion` 不变
  - 步骤 4 末值 = `0`

#### TC-B2-11 同内容二次合并版本不涨（边界）

- 覆盖：R-46（F-P5-12 / V-12）
- 批次：B2｜类型：边界｜判据来源：直引（V-12「同内容二次合并版本不涨」`index.md:219`；`shards.ts:88`「  if (previousHash === hash) {」）
- 前置：TC-B2-08 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'idempotent merge keeps version'`
- 预期：第二次合并没有内容差异时版本与文件都不变。
- 判据：
  - 连跑两次同一结果的合并 → `dataVersion` 仍是第一次的值（断言名含 `idempotent merge keeps version`，V-12 原词）
  - `library.json` 字节内容不变；`meta.json` 的 `hash` 不变
  - 第二次合并后结果仍 `confirmed`（不是被回退）
  - 内容真有变化（title 改）时版本才 +1（对照组）
  - 步骤 2 末值 = `0`

---

### 3.4 B3 明细（TC-B3-01 .. TC-B3-20）

> 本批测试文件：`apps/crawler/test/subtitle-enqueue.test.ts`（V-13）、`assrt.test.ts`（V-14）、`quota.test.ts`（V-15）、`subtitle-score.test.ts`（V-16）、`subtitle-bind.test.ts`（V-17）、`subtitle-fail.test.ts`（V-18）。全部**待建**；`apps/crawler` 现状无 `yaml` / HTTP 依赖（§0 基线第 3 条），B3 需自带 provider 适配与 HTTP 客户端封装。

#### TC-B3-01 已有 `.zh.srt` → `skipped` 且零 provider 请求

- 覆盖：R-49（F-P5-13 / V-13）
- 批次：B3｜类型：正例｜判据来源：直引（V-13 原文 `index.md:220`；`crawler/index.md:306`）
- 前置：`subtitle-enqueue.test.ts` 待建；provider 可注入假实现（计数用）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-enqueue.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-enqueue.test.ts -Pattern 'skipped without provider call'`
- 预期：同目录有中文外挂字幕时直接 `skipped`，一次 provider 调用都不发。
- 判据：
  - 断言名含 `skipped without provider call`（V-13 原词）
  - `subtitle_job.state = skipped`，且假 provider 的 `search` 调用计数 = `0`
  - 已绑定字幕物料（`material_binding.role='subtitle'`）→ 同样 `skipped` 且 0 请求
  - 内嵌字幕轨判定存在时不入队；判定字段缺失时按「不判内嵌、继续抓」降级（PRD §7 遗留 3，`index.md:278`）
  - 步骤 2 末值 = `0`

#### TC-B3-02 本地已有字幕却发了请求 / `skipped` 仍计 `attempts`（负例）

- 覆盖：R-49（F-P5-13 / V-13）
- 批次：B3｜类型：负例｜判据来源：直引（V-13「0 次 provider 请求」`index.md:220`）
- 前置：TC-B3-01 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-enqueue.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-enqueue.test.ts -Pattern 'no request when local exists'`
- 预期：跳过路径绝不触网，也不消耗配额。
- 判据：
  - 有 `.zh.srt` 时 provider 三类方法（`search` / `detail` / `download`）调用计数全为 `0`（断言名含 `no request when local exists`）
  - `crawl_meta` 的 `assrt.quota.remaining` 在跳过前后不变
  - `subtitle_job.attempts` 保持 `0`（跳过不算一次尝试）
  - 只有 `.eng.srt`（无中文）时不跳过，仍入队（对照组，防止「有任意字幕就跳」）
  - 步骤 2 末值 = `0`

#### TC-B3-03 7 天缓存边界 / 批量逐条限速 / 音频不入队（边界）

- 覆盖：R-50、R-51（F-P5-13 / V-13）
- 批次：B3｜类型：边界｜判据来源：派生（缓存 7 天出自 `crawler/index.md:307`；批量与「只补视频」出自 `:304`、`:308`；边界值由本席补）
- 前置：TC-B3-01/02 通过；时钟可注入
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-enqueue.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-enqueue.test.ts -Pattern 'cache window seven days'`
- 预期：缓存窗口在 7 天处收紧；批量入队仍逐条过快；音频不产生字幕任务。
- 判据：
  - 缓存 6 天 23 小时 → 命中缓存，`search` 调用 `0` 次；7 天 1 小时 → 重新请求（断言名含 `cache window seven days`）
  - 批量 3 个 IP → `subtitle_job` 3 行，且 provider 请求仍受令牌桶串行（并发峰值 = 1）
  - 音频类 IP（`kind` 为音频）入队 → 直接拒或 `skipped`，`subtitle_job` 不新增
  - 手动单条与批量入队走同一条限速路径（同一计数断言）
  - 步骤 2 末值 = `0`

#### TC-B3-04 assrt 适配器实现三方法，token 只出现在请求头

- 覆盖：R-52（F-P5-14 / V-14）
- 批次：B3｜类型：正例｜判据来源：直引（V-14 原文 `index.md:221`；`crawler/index.md:287`）
- 前置：`assrt.test.ts` 待建；HTTP 用注入的 fake fetch（不真出网）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/assrt.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\assrt.test.ts -Pattern 'three methods implemented','token only in request'`
- 预期：三方法齐、URL 与参数符合 assrt 约定、token 只出现在请求参数/头里。
- 判据：
  - 断言名含 `three methods implemented`：`search` / `detail` / `download` 三个方法都在且被调用各 ≥ 1 次
  - `search` 入参含片名与年份；`detail` 入参是 provider 内部 id；`download` 入参是下载地址（`crawler/index.md:291-293`）
  - 断言名含 `token only in request`：fake fetch 捕获的请求里 `token=` 出现；返回体与 `subtitle_result` 落库行里 token 命中 `0`
  - 网络错误被翻译成 `failed`，不把上游英文错误码透传（`errors.md:9`）
  - 步骤 2 末值 = `0`

#### TC-B3-05 上层出现 `provider === 'assrt'` 分支即判失败（负例）

- 覆盖：R-52（F-P5-14 / V-14）
- 批次：B3｜类型：负例｜判据来源：直引（V-14「上层无 provider 分支」`index.md:221`；`crawler/index.md:287`「调用方不写 `if (provider === 'assrt')`」）
- 前置：TC-B3-04 通过
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Select-String -Path .\apps\crawler\src -Include *.ts -Recurse -Pattern "provider === 'assrt'","provider == 'assrt'","'assrt' ==="`
  3. `cd d:\Seed\video-keeper\apps\crawler`
  4. `node --test test/assrt.test.ts; $LASTEXITCODE`
  5. `Select-String -Path .\test\assrt.test.ts -Pattern 'no provider branch upstream'`
- 预期：适配层之外没有任何按 provider 名分支的代码。
- 判据：
  - 步骤 2 命中 = `0`（`subtitle_job.provider` 只作数据列与默认值，不作分支条件）
  - 断言名含 `no provider branch upstream`：把假 provider 换成第二个（`opensubtitles-fake`）后，队列代码路径与 assrt 完全一致（同一函数被调用）
  - 上层不得 import assrt 模块（`Select-String -Path .\src\subtitle\queue.ts -Pattern 'assrt'` = 0，文件路径以实际为准）
  - 步骤 4 末值 = `0`

#### TC-B3-06 provider 自声明缺字段 / 凭证落日志（边界）

- 覆盖：R-53（F-P5-14 / V-14）
- 批次：B3｜类型：边界｜判据来源：直引（`crawler/index.md:295`「provider 自己声明：是否需要 token、限速、额度、支持语言」；`data-source.md:57`「不入日志」）
- 前置：TC-B3-04/05 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/assrt.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\assrt.test.ts -Pattern 'provider declares capabilities'`
- 预期：provider 元信息齐；凭证任何路径都不进日志。
- 判据：
  - 断言名含 `provider declares capabilities`：`needsToken` / `limitPerMin` / `quota` / `languages` 四项都非空
  - `limitPerMin = 5`（与 `crawler/index.md:331` 一致），不是「官方文档写的 20」
  - 注入 logger 后，token 明文在全部日志行里命中 `0`；错误路径（401/网络错误）也不打 token
  - `secrets.json` 内容不是明文（`safeStorage` 加密；本机无法解密时按「文件里搜不到 token 明文」判）
  - 步骤 2 末值 = `0`

#### TC-B3-07 5 次成功、余量记账在 `crawl_meta`

- 覆盖：R-54、R-55（F-P5-15 / V-15）
- 批次：B3｜类型：正例｜判据来源：直引（V-15「`resetAt` 后 `remaining` 回 5」`index.md:222`；`crawler/index.md:332`、`:334`）
- 前置：`quota.test.ts` 待建；时钟可注入
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/quota.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\quota.test.ts -Pattern 'quota counts to crawl_meta'`
- 预期：同窗口前 5 次通过，`remaining` 逐次递减到 0。
- 判据：
  - 断言名含 `quota counts to crawl_meta`：5 次请求后 `crawl_meta` 的 `assrt.quota.remaining = 0`
  - 三次 `search` + 一次 `detail` + 一次 `download` 共用一个桶（不是每类各 5 次）
  - 并发峰值 = `1`（同一时刻只有一个 provider 请求在飞）
  - `assrt.quota.resetAt` 有值且为未来时间戳
  - 步骤 2 末值 = `0`

#### TC-B3-08 同窗口第 6 次 → 429 `E_QUOTA_EXCEEDED` 且不发请求（负例）

- 覆盖：R-54（F-P5-15 / V-15）
- 批次：B3｜类型：负例｜判据来源：直引（V-15「同窗口第 6 次请求 → `E_QUOTA_EXCEEDED`」`index.md:222`；`errors.md:52`）
- 前置：TC-B3-07 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/quota.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\quota.test.ts -Pattern 'sixth request rejected'`
- 预期：第 6 次在本地就被拒，不出网、不计失败。
- 判据：
  - 第 6 次 → HTTP `429`、码 `E_QUOTA_EXCEEDED`（断言名含 `sixth request rejected`）
  - fake fetch 调用计数在第 6 次仍为 `5`（没有真的发出去）
  - 该字幕任务 `attempts` 不变、`state` 回 `queued`（不是 `failed`）
  - 页面只展示「配额已用完，N 分钟后重试」文案，不暴露上游 `30900`
  - 步骤 2 末值 = `0`

#### TC-B3-09 空 token 发请求 / token 进日志即判失败（负例）

- 覆盖：R-57（F-P5-15 / V-15、§0 Q-6）
- 批次：B3｜类型：负例｜判据来源：直引（V-15「空 token 不发请求」`index.md:222`；`data-source.md:60`「未配置 → 对应能力整体禁用，不发请求、不反复 401」）
- 前置：TC-B3-07/08 通过；`secrets.json` 不存在或 token 为空串
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/quota.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\quota.test.ts -Pattern 'empty token disables provider'`
- 预期：空 token 时字幕能力整体禁用，一次请求都不发。
- 判据：
  - 断言名含 `empty token disables provider`：`enqueue` 直接返回「未配置」而不是发请求
  - fake fetch 调用计数 = `0`；`E_PROVIDER_AUTH` 不出现在任何返回值里（该码只在真发请求后出现）
  - 日志里 token 明文命中 `0`；`config.json` 里不含 `token` 键（`data-source.md:57`）
  - token 为无效值（真发请求后 401）→ 返回 `E_PROVIDER_AUTH` 并暂停队列（与空 token 两码事，对照组）
  - 步骤 2 末值 = `0`

#### TC-B3-10 `resetAt` 到点回 5；`30900` 不计失败；重启不开新窗（边界）

- 覆盖：R-55、R-56（F-P5-15 / V-15）
- 批次：B3｜类型：边界｜判据来源：直引（V-15「`30900` 回 `queued` 且 `attempts` 不变；`resetAt` 后 `remaining` 回 5」`index.md:222`；`crawler/index.md:334-335`）
- 前置：TC-B3-07..09 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/quota.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\quota.test.ts -Pattern 'window reset restores five','30900 keeps attempts'`
- 预期：窗口到点后额度回满；`30900` 只退避不计失败；重启沿用旧窗口。
- 判据：
  - 断言名含 `window reset restores five`：注入时钟越过 `resetAt` 后 `remaining = 5`，第 6 次又能请求
  - 断言名含 `30900 keeps attempts`：上游返回 `30900 exceeding request limits` 时任务回 `queued`、`attempts` 前后相同、`state` 不是 `failed`
  - 重启后（重读 `crawl_meta`）窗口与余量延续，不重新开窗：重启前后 `remaining` 相同
  - `resetAt` 边界：恰好等于当前时刻时按新窗口处理（不出现「永远是 0」）
  - 步骤 2 末值 = `0`

#### TC-B3-11 70 分自动绑定并落盘一次（正例）

- 覆盖：R-58、R-59（F-P5-16 / V-16）
- 批次：B3｜类型：正例｜判据来源：直引（V-16「70 分（片名+年份 40 + 文件名 30）→ `bound` 且落盘一次」`index.md:223`；`crawler/index.md:342-343`）
- 前置：`subtitle-score.test.ts` 待建；打分函数可单测（不依赖网络）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-score.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-score.test.ts -Pattern 'score seventy binds once'`
- 预期：片名+年份 40 与文件名 30 相加 = 70，状态 `bound`，落盘恰好一次。
- 判据：
  - 断言名含 `score seventy binds once`：40 + 30 = 70 → `bound`
  - 另一组合法高分同样 `bound`：50 + 30 = 80、40 + 50 = 90
  - `subtitle_result.state = bound`，磁盘上字幕文件只写 1 次（写入计数 = 1）
  - `material` 新增 1 行、`material_binding` 新增 1 行
  - 步骤 2 末值 = `0`

#### TC-B3-12 50 分不得 `bound`，30 分不得留候选（负例）

- 覆盖：R-59（F-P5-16 / V-16）
- 批次：B3｜类型：负例｜判据来源：直引（V-16「50 分（仅 hash 命中）→ `candidate` 且不落盘；30 分 → 丢弃」`index.md:223`；`crawler/index.md:343`）
- 前置：TC-B3-11 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-score.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-score.test.ts -Pattern 'score fifty stays candidate'`
- 预期：50 分只进候选不落盘；30 分直接丢弃。
- 判据：
  - 50 分（仅 hash 命中）→ `state = candidate`（断言名含 `score fifty stays candidate`），磁盘写入计数 = `0`，`material` 不新增
  - 30 分（仅文件名命中）→ `rejected` 或直接不落行，绝不 `bound`
  - 0 分（完全无关的候选）→ 丢弃
  - `candidate` 不产生 `material_binding` 行（未确认不能变物料）
  - 步骤 2 末值 = `0`

#### TC-B3-13 30 / 40 / 50 / 70 四个合法分值点（边界）

- 覆盖：R-58、R-59（F-P5-16 / V-16）
- 批次：B3｜类型：边界｜判据来源：直引（`crawler/index.md:343`「≥ 60 自动绑定；40–59 进待确认；< 40 丢弃」）
- 前置：TC-B3-11/12 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-score.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-score.test.ts -Pattern 'score boundaries'`
- 预期：四个合法分值点各自落到正确档位，边界值归属明确。
- 判据：
  - 断言名含 `score boundaries`：30 → 丢弃、40 → `candidate`、50 → `candidate`、70 → `bound` 四点全断言
  - 70 分落盘一次、50 分落盘 0 次（同批对照）
  - 打分是三档相加且各档独立：只有 hash 命中（50 分）→ 不得 `bound`
  - 打分函数契约：档位分值为 40 / 30 / 50，除阈值比较外不做四舍五入（浮点入参 59.5 仍按 `< 60` 判 `candidate`）
  - 步骤 2 末值 = `0`

#### TC-B3-14 落盘路径与 `material` / `binding` 形态

- 覆盖：R-60、R-61（F-P5-17 / V-17）
- 批次：B3｜类型：正例｜判据来源：直引（V-17 原文 `index.md:224`；`crawler/index.md:344`、`:346`）
- 前置：`subtitle-bind.test.ts` 待建；`resource` 目录用临时目录
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-bind.test.ts -Pattern 'subtitle path layout'`
- 预期：落盘路径与物料形态与设计逐字一致。
- 判据：
  - 断言名含 `subtitle path layout`：落盘路径匹配 `media/subtitles/<ipId>/<lang>.<ext>`（正则断言，`ipId` 段等于被绑定 IP 的 id）
  - `material` 行：`lang` 有值（如 `zh`）、`duration_ms` 为空、`kind` 为字幕类
  - `material_binding` 行：`role = 'subtitle'`，`ip_id` 指向该 IP
  - 字幕文件确实存在（`existsSync` 为真）且非空
  - 步骤 2 末值 = `0`

#### TC-B3-15 压缩包多字幕取错 / 路径穿越 / 缺 `lang` 即判失败（负例）

- 覆盖：R-60（F-P5-17 / V-17）
- 批次：B3｜类型：负例｜判据来源：直引（`crawler/index.md:344`「压缩包只取与视频同名的字幕」；`:360`「包内无可用字幕 → `no_match` + 原因」）
- 前置：TC-B3-14 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-bind.test.ts -Pattern 'archive picks same name only'`
- 预期：包里多个字幕只取与视频同名的那个；取不到按 `no_match` 处理；任何情况下不写 `resource` 之外。
- 判据：
  - 断言名含 `archive picks same name only`：包内 3 个不同名 `.srt` → 只落与视频同名的那 1 个
  - 包内无同名 → `subtitle_result` 无 `bound`、任务记 `no_match` + 原因、不落文件
  - 包内文件名含 `../` → 拒绝且不写出 `resource/media/subtitles` 之外（路径穿越必须拦）
  - 语言未知时不写 `lang` 为空的 `material` 行（`crawler/index.md:346` 要求 `lang` 有值）；要么按 `und` 兜底，要么 `no_match`
  - 步骤 2 末值 = `0`

#### TC-B3-16 同语种不覆盖 / 多语言各一份 / 半成品清理（边界）

- 覆盖：R-61（F-P5-17 / V-17）
- 批次：B3｜类型：边界｜判据来源：派生（覆盖规则出自 `crawler/index.md:347`，多语言出自 `:345`；半成品清理由本席按 §6 风险补）
- 前置：TC-B3-14/15 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-bind.test.ts -Pattern 'no overwrite same language'`
- 预期：同语种默认不覆盖；不同语种各留一份；中断的半成品不留脏文件。
- 判据：
  - 断言名含 `no overwrite same language`：已有 `zh.srt` 时再绑同语种 → 原文件字节不变、`material` 不新增第二行
  - 用户显式选「替换」→ 文件被替换且 `material` 仍只有 1 行（不新增重复物料）
  - 再绑 `ja` 语种 → `media/subtitles/<ipId>/ja.srt` 存在，`zh.srt` 同样在（各留一份，不合并双语）
  - 下载中途失败 → 不留下 0 字节目标文件（临时文件清理后目标不存在）
  - 步骤 2 末值 = `0`

#### TC-B3-17 `no_match` 不自动重试，手点 `retry` 才动

- 覆盖：R-62（F-P5-18 / V-18）
- 批次：B3｜类型：正例｜判据来源：直引（V-18「`no_match` 后手工重试才对」`index.md:225`；`crawler/index.md:356`）
- 前置：`subtitle-fail.test.ts` 待建；可注入 provider 返回空候选
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-fail.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-fail.test.ts -Pattern 'no auto retry on no_match'`
- 预期：`no_match` 停在原地，只有 `POST /subtitle-jobs/:id/retry` 才重新请求。
- 判据：
  - 断言名含 `no auto retry on no_match`：`no_match` 后推进时钟 24 小时，provider 调用计数不增加
  - 手动 `retry` → 调用计数 +1，`attempts` +1，`state` 回 `running` 或 `queued`
  - `no_match` 不写 `error` 为「失败」，只记原因与来源 URL（`crawler/index.md:360`）
  - 后台调度器不得把 `no_match` 放进重试队列（断言重试队列查询结果不含该行）
  - 步骤 2 末值 = `0`

#### TC-B3-18 `failed` 退避 3 次后停；`auth` 暂停队列（负例）

- 覆盖：R-63（F-P5-18 / V-18）
- 批次：B3｜类型：负例｜判据来源：直引（V-18「`failed` 重试 3 次后停；`auth` 使队列暂停」`index.md:225`；`crawler/index.md:358-359`）
- 前置：TC-B3-17 通过；时钟可注入（退避不真等）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-fail.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-fail.test.ts -Pattern 'stops after three attempts','auth pauses queue'`
- 预期：5xx 最多试 3 次；鉴权失败让整队暂停而不是逐条试。
- 判据：
  - 断言名含 `stops after three attempts`：连续 5xx → `attempts` 到 3 后不再增加，`state = failed`
  - 第 3 次之后推进时钟很久也不再请求（调用计数冻结）
  - 断言名含 `auth pauses queue`：返回 401/403 → `state = failed` 且队列整体 `paused`，同批其它任务不再发请求
  - 鉴权失败文案给「去配置 token」，不显示上游原文（`errors.md:9`）
  - 步骤 2 末值 = `0`

#### TC-B3-19 磁盘写失败必须停队列且不吞错（负例）

- 覆盖：R-64（F-P5-18 / V-18）
- 批次：B3｜类型：负例｜判据来源：直引（`crawler/index.md:361`「磁盘写失败 → `failed` → 停止队列并提示，不吞错」）
- 前置：TC-B3-18 通过；可模拟写失败（只读目录或注入写函数抛 `ENOSPC`）
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-fail.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-fail.test.ts -Pattern 'disk failure stops queue'`
- 预期：磁盘错误被记为失败并停队，不静默重试。
- 判据：
  - 断言名含 `disk failure stops queue`：写文件抛 `ENOSPC` → 该任务 `state = failed` 且 error 有名有姓（含「磁盘 / 空间」字样）
  - 队列暂停：同批后续任务不再进入 `running`
  - 不把磁盘失败记成 `no_match`（两者语义不同，重试策略不同）
  - 不无限重试：推进时钟后调用计数冻结
  - 步骤 2 末值 = `0`

#### TC-B3-20 重试次数 2→3 边界 + 鉴权恢复后继续（边界）

- 覆盖：R-62、R-63（F-P5-18 / V-18）
- 批次：B3｜类型：边界｜判据来源：派生（PRD 只写「3 次后停」与「`auth` 暂停队列」；2→3 的临界与恢复路径由本席补）
- 前置：TC-B3-18/19 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/subtitle-fail.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\subtitle-fail.test.ts -Pattern 'retry boundary and resume'`
- 预期：第 2 次失败仍会再试，第 3 次之后停；换好 token 后队列可恢复。
- 判据：
  - 断言名含 `retry boundary and resume`：`attempts = 2` 时下一次调度仍会重试；`attempts = 3` 后调度器跳过
  - 成功一次后 `attempts` 归零（或按 spec 定义），不把历史失败累加到下一条任务
  - `auth` 暂停后写入新 token → 队列可手动恢复，恢复后按原顺位继续
  - `no_match` 与 `failed` 在同一队列里各自按自己的策略走（`no_match` 不等退避，`failed` 等退避）
  - 步骤 2 末值 = `0`

---

### 3.5 B4 明细（TC-B4-01 .. TC-B4-14）

> 本批测试文件：`apps/pc/test/crawler-pages.test.ts`（V-19）、`apps/pc/test/recipes-page.test.ts`（V-20），页面本体 `apps/pc/src/renderer/pages/crawler/**` 与 `.../recipes/**` **待建**（§0 基线第 9 条）。页面级断言沿用现有范式：读 `index.html` / `*.js` 后做 `assert.match`（`apps/pc/test/pages.test.ts:9-16`）。人工与门禁 TC 见 §5.3 与 TC-B4-12..14。

#### TC-B4-01 四 Tab 计数与「配额条只在字幕 Tab」

- 覆盖：R-65、R-66（F-P5-19 / V-19）
- 批次：B4｜类型：正例｜判据来源：直引（V-19 原文 `index.md:226`；`ui/pc/pages/crawler/index.md:37-38`）
- 前置：两个页面目录待建；`crawler-pages.test.ts` 待建
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-pages.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-pages.test.ts -Pattern 'four tabs','quota bar only on subtitles'`
- 预期：四 Tab 都渲染且带计数；配额条只在字幕 Tab 出现。
- 判据：
  - 断言名含 `four tabs`：`index.html` 里四个 Tab 标识（任务 / 待确认 / 字幕 / 配方库）都在，且计数由数据填充（存在计数占位符，不是硬编码数字）
  - 断言名含 `quota bar only on subtitles`：配额条元素的显隐绑定在 `activeTab === 'subtitles'`（js 里能检索到该条件），非字幕 Tab 下不渲染
  - 配额条文案含 `remaining` 与 `limitPerMin` 两段（`ui/pc/pages/crawler/index.md:87`）
  - 侧栏徽标计算里不含 `running`（`ui/pc/pages/crawler/index.md:17`「不把「运行中」计入」）
  - 步骤 2 末值 = `0`

#### TC-B4-02 token 未配置仍可点字幕 Tab / 仍发请求（负例）

- 覆盖：R-67（F-P5-19 / V-19）
- 批次：B4｜类型：负例｜判据来源：直引（V-19「token 空时字幕 Tab 禁用」`index.md:226`；`ui/pc/pages/crawler/index.md:88`）
- 前置：TC-B4-01 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-pages.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-pages.test.ts -Pattern 'subtitle tab disabled without token'`
- 预期：没 token 时字幕 Tab 整块禁用、只留两个出口，且零请求。
- 判据：
  - 断言名含 `subtitle tab disabled without token`：`tokenMissing` 为真时字幕 Tab 内容区带禁用标记（`disabled` / `aria-disabled`）
  - 只出现「去设置」与「暂不补字幕」两个动作，不出现「重试」/「批量补」
  - 页面脚本在该状态下不发任何 `fetch('…/subtitle-jobs')`（断言 js 里请求被 `tokenMissing` 短路）
  - 其它三个 Tab 仍可用（不被连带禁用）
  - 步骤 2 末值 = `0`

#### TC-B4-03 徽标计入 `running` / 计数与列表不同源（负例）

- 覆盖：R-65（F-P5-19 / V-19）
- 批次：B4｜类型：负例｜判据来源：派生（V-19 只要求「四 Tab 计数」；「徽标不含运行中」与「计数与列表同一次查询」出自 `ui/pc/pages/crawler/index.md:17`、`:192`，本席补可机判形态）
- 前置：TC-B4-01 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-pages.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-pages.test.ts -Pattern 'badge excludes running','counts share same query'`
- 预期：徽标只算待确认 + 失败；Tab 计数与列表同源。
- 判据：
  - 断言名含 `badge excludes running`：数据里 `running = 3`、待确认 12、失败 1 时徽标显示 `13`（不是 16）
  - 断言名含 `counts share same query`：Tab 计数与列表由同一次查询结果填充（js 里两处引用同一变量，不出现第二次请求）
  - 切 Tab 不触发其它 Tab 的重新拉取（各自缓存，`ui/pc/pages/crawler/index.md:37`）
  - 计数为 0 时不显示 `0` 角标（只隐藏，不显示 0）
  - 步骤 2 末值 = `0`

#### TC-B4-04 余量 0 置灰不弹错 / sidecar 未启动不显示「0 个任务」/ 三态齐（边界）

- 覆盖：R-66、R-67（F-P5-19 / V-19）
- 批次：B4｜类型：边界｜判据来源：直引（`ui/pc/pages/crawler/index.md:87`「余量为 0 时…置灰，不弹错误」；`:123`「不显示「0 个任务」」；`types/pc/pages.md:184`）
- 前置：TC-B4-01..03 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-pages.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-pages.test.ts -Pattern 'zero quota greys buttons','sidecar down hides zero count'`
- 预期：三个边界状态各有明确表现，都不会误报成「没有数据」。
- 判据：
  - 断言名含 `zero quota greys buttons`：`remaining = 0` 时「重试」「批量补」带禁用标记，且页面不出现错误提示（无 `error` 类弹层）
  - 断言名含 `sidecar down hides zero count`：sidecar 未启动时顶部有 danger 提示条 + 列表禁用，且**不**渲染「0 个任务」
  - 三态齐：加载骨架、空态文案（「还没有抓取任务」/「没有待确认的结果」/「先添加抓取配方」）、错误态（内嵌说明 + 重试）三类标识都能在页面里检索到
  - 连续失败自动暂停的任务行文案含「已自动暂停：连续失败 5 次」
  - 步骤 2 末值 = `0`

#### TC-B4-05 配方库清单七列、900px 抽屉、300ms 防抖

- 覆盖：R-68、R-69（F-P5-20 / V-20）
- 批次：B4｜类型：正例｜判据来源：直引（`recipes/index.md:41-43`；`ui/pc/pages/crawler/index.md:95-96`）
- 前置：`recipes-page.test.ts` 待建；`apps/pc/src/renderer/pages/recipes/**` 待建
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/recipes-page.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'list has seven columns','drawer is 900px'`
- 预期：清单列齐、抽屉宽度与防抖与设计一致。
- 判据：
  - 断言名含 `list has seven columns`：名称/ID、引擎、匹配、状态、版本、更新时间、操作七列都在
  - 断言名含 `drawer is 900px`：`index.html` 里检索到 `900px`，且 YAML 区与解析面板两栏并存（640 / 260 或等价布局）
  - YAML 区带行号与等宽字体；解析防抖为 `300`
  - 分页一页 20 条、按更新时间倒序（js 里能检索到排序与页大小）
  - 步骤 2 末值 = `0`

#### TC-B4-06 导入 >256 KB / 非 UTF-8 / 多文档 三类拒绝文案可区分

- 覆盖：R-70（F-P5-20 / V-20）
- 批次：B4｜类型：负例｜判据来源：直引（V-20「导入 >256 KB 拒；GBK 拒」`index.md:227`；`recipes/index.md:70`、`:87`、`:76`）
- 前置：TC-B4-05 通过；导入弹层存在
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/recipes-page.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'import rejects oversize','import rejects non-utf8'`
- 预期：三类拒绝各有专属文案与下一步，且都不入库。
- 判据：
  - 断言名含 `import rejects oversize`：>256 KB 时提示「超过 256 KB」，且主进程不读文件内容（读中断在判大小之前）
  - 断言名含 `import rejects non-utf8`：GBK 文本提示「不是 UTF-8（可能是 GBK），请另存为 UTF-8」
  - 多文档 YAML 提示「只允许一个配方」
  - 扩展名不在 `.yaml/.yml/.json` → 只提示、不读内容
  - 三类被拒时 `crawl_source` 行数不变（导入不自动保存）
  - 步骤 2 末值 = `0`

#### TC-B4-07 结构错时保存仍可点 / `id` 可改（负例）

- 覆盖：R-69（F-P5-20 / V-20）
- 批次：B4｜类型：负例｜判据来源：直引（V-20「结构错误时保存禁用」`index.md:227`；`recipes/index.md:165`、`:237`）
- 前置：TC-B4-05 通过
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/recipes-page.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'save disabled on invalid','id readonly when editing'`
- 预期：不合法时保存不可点，且禁用原因可读；编辑态 `id` 只读。
- 判据：
  - 断言名含 `save disabled on invalid`：YAML 语法错或结构错时保存按钮带禁用标记
  - 禁用原因可读：`aria-describedby` 指向当前第一条校验错误（`recipes/index.md:237`）
  - 断言名含 `id readonly when editing`：编辑已有配方时 `id` 输入为只读
  - 保存失败（409）时抽屉不关、YAML 内容不丢（`recipes/index.md:188`）
  - 步骤 2 末值 = `0`

#### TC-B4-08 `-copy` 只试一次仍冲突报码 / 试跑超时 / 通过后保留 10 分钟（边界）

- 覆盖：R-70（F-P5-20 / V-20）
- 批次：B4｜类型：边界｜判据来源：直引（`recipes/index.md:96-97`、`:176`、`:179`）
- 前置：TC-B4-06/07 通过；时钟可注入
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/recipes-page.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\recipes-page.test.ts -Pattern 'copy suffix tried once','trial timeout fifteen seconds'`
- 预期：副本命名规则与试跑时限/有效期都在边界处正确。
- 判据：
  - 断言名含 `copy suffix tried once`：`id` 冲突时只生成一次 `-copy`；`-copy` 也冲突 → 报 `E_SOURCE_EXISTS` 并要求手改，不试 `-copy-2`
  - 副本 `name` 追加「（副本）」，`id` 格式校验（小写/数字/连字符）通过
  - 断言名含 `trial timeout fifteen seconds`：注入 15 秒上限，超时给「试跑超时，可换入口或降低页数」
  - 试跑结果不进 `crawl_result`、不建任务；通过后 10 分钟内新建抓取可复用该结论，10 分 01 秒后不可复用（与 TC-B1-09 同一时钟口径）
  - 步骤 2 末值 = `0`

#### TC-B4-09 抓取页预览逐区对照（人工·正例向）

- 覆盖：R-71（F-P5-21 / V-21）
- 批次：B4｜类型：人工（正例向）｜判据来源：直引（V-21 原文 `index.md:228`）
- 前置：页面已实现；`docs/prds/20261220220000_Begin/ui/pc/pages/crawler/preview.html` 存在（Glob 已确认）
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Test-Path .\docs\prds\20261220220000_Begin\ui\pc\pages\crawler\preview.html`
  3. 启动应用，打开抓取页，用同一窗口尺寸分别截图四 Tab 与 preview 并排比对
  4. 逐区勾选：标题条（新建抓取 / 刷新）、四 Tab + 计数、表格列、勾选条、抽屉三段
- 预期：四 Tab 布局与 preview 一致，差异为零或全部登记在案。
- 判据：
  - 步骤 2 输出 `True`
  - 四区（标题条 / Tab / 表格 / 抽屉）逐区一致；任一区不一致必须写进差异清单并给截图对比
  - 侧栏第三项是「抓取」且带徽标；徽标数字与待确认 + 失败数一致
  - 证据：`TC-B4-09-jobs.png`、`-results.png`、`-subtitles.png`、`-recipes.png` 与 `TC-B4-09-diff.txt`

#### TC-B4-10 配方库预览 900px 抽屉与试跑区对照（人工·负例向）

- 覆盖：R-71（F-P5-21 / V-21）
- 批次：B4｜类型：人工（负例向）｜判据来源：直引（V-21「配方库 900px 抽屉与试跑区」`index.md:228`）
- 前置：TC-B4-09 完成；`docs/prds/20261220220000_Begin/ui/pc/pages/recipes/preview.html` 存在
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Test-Path .\docs\prds\20261220220000_Begin\ui\pc\pages\recipes\preview.html`
  3. 打开配方库 Tab → 点编辑 → 截图抽屉（含试跑区展开态）
  4. 与 preview 并排比对：YAML 区行号、解析面板、试跑区、底部按钮
- 预期：抽屉宽度、两栏比例、试跑区位置一致；任何「比 preview 少了东西」都算负例命中（记缺陷）。
- 判据：
  - 步骤 2 输出 `True`
  - 抽屉宽度实测 900px（可用开发者工具量），两栏并存
  - 试跑区在抽屉底部且可折叠；结果区最多 5 条样本
  - 差异逐条登记（含「preview 有而实现无」的方向），每条给截图坐标
  - 证据：`TC-B4-10-drawer.png`、`-trial.png`、`TC-B4-10-diff.txt`

#### TC-B4-11 配额条与抽屉三段的边界对照（人工·边界向）

- 覆盖：R-71（F-P5-21 / V-21）
- 批次：B4｜类型：人工（边界向）｜判据来源：派生（V-21 只列「四 Tab、配额条、抽屉三段」；边界态（余量 0 / 空态）由本席补）
- 前置：TC-B4-09/10 完成；可用假数据把余量置 0
- 步骤：
  1. 打开抓取页 → 字幕 Tab，截「余量 4/5」态
  2. 把余量置 0，再截一张
  3. 打开结果详情抽屉、任务详情抽屉、字幕候选抽屉各一张
  4. 与 preview 中对应区域并排比对
- 预期：配额条两种状态都常驻不消失；三个抽屉结构与 preview 一致。
- 判据：
  - 余量 4/5 与 0/5 两态下配额条都在位（不随滚动消失），0 态下按钮置灰且无错误弹层
  - 三个抽屉（任务详情 / 结果详情 / 字幕候选）各自的底部动作与 preview 一致（`ui/pc/pages/crawler/index.md:103-107`）
  - 空态（无任务 / 无待确认 / 无配方）三个文案与 preview 一致，且不显示「0 个任务」
  - 证据：`TC-B4-11-quota4.png`、`-quota0.png`、`-drawer-job.png`、`-drawer-result.png`、`-drawer-sub.png`

#### TC-B4-12 全量门 `pnpm check` 末行 `check 全部通过`（门禁·正例向）

- 覆盖：R-72（F-P5-22 / V-22）
- 批次：B4｜类型：门禁（正例向）｜判据来源：直引（V-22 原文 `index.md:229`）
- 前置：B0–B4 全部用例的主判据已绿；工作区改动已提交（`check` 的 `gen-diff` 用 `git diff` 判生成物）
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm check; $LASTEXITCODE`
  3. `pnpm check | Select-String -Pattern 'check 全部通过'`
- 预期：末行是 `check 全部通过`，退出码 0。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 3 命中 = 1（`tools/dev/src/check.mjs:35`）
  - 五个子步骤（typecheck / gen-dirty / gen / gen-diff / test）逐个不报失败；任一「跳过」需在报告里注明原因（`check.mjs:25` 有跳过分支）
  - 七个 workspace 包的 `typecheck` 都跑到（`pnpm -r typecheck`，`package.json:11`）

#### TC-B4-13 改了 `errors.json` 未 `pnpm gen` 即判失败（门禁·负例向）

- 覆盖：R-72（F-P5-22 / V-22）
- 批次：B4｜类型：门禁（负例向）｜判据来源：派生（`check.mjs` 的 gen-diff 步骤存在，但 PRD 未点名；本席按 V-1 + §0 基线第 8 条补）
- 前置：TC-B4-12 通过；本地可复现「只改源不重生成」的状态
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm gen; $LASTEXITCODE`
  3. `git status --porcelain packages/protocol/src/generated/errors.generated.ts`
  4. `git diff --exit-code -- packages/protocol/src/generated/errors.generated.ts; $LASTEXITCODE`
- 预期：生成物与源一致；不一致时门禁必须红。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 3 输出为空（生成物已提交且与源一致）
  - 步骤 4 末值 = `0`；若手工改源、跳过 `pnpm gen`，`pnpm check` 必须在 `gen-diff` 步失败（末值 ≠ 0 且日志含 `gen-diff 失败`）
  - 生成物文件头仍带「自动生成，勿手改」（`packages/protocol/src/generated/errors.generated.ts:1`）
  - 不允许通过 `.gitignore` 生成物目录绕过该门（`check.mjs:24` 有「未纳入版本控制则跳过」的分支，跳过即等于门失效）

#### TC-B4-14 测试名可检索到 TC ID + 无越界用例（门禁·边界向）

- 覆盖：R-72（F-P5-22 / V-22）
- 批次：B4｜类型：门禁（边界向）｜判据来源：派生（PRD 只要求「全部测试」，可检索性由本席按 V-2..V-20 的机判措辞补）
- 前置：TC-B4-12 通过；本文件 76 条 TC 已逐条落地或被标记为人工/门禁
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Select-String -Path .\apps\crawler\test -Include *.test.ts -Recurse -Pattern 'TC-B[0-4]-' | Measure-Object`
  3. `Select-String -Path .\apps\pc\test -Include *.test.ts -Recurse -Pattern 'TC-B[0-4]-' | Measure-Object`
  4. `Select-String -Path .\apps\crawler\test -Include *.test.ts -Recurse -Pattern 'playwright','chromium','opensubtitles','subdl','whisper'`
- 预期：每条自动化 TC 都能在报告里被检索到；不出现越界用例。
- 判据：
  - 步骤 2 / 3 的 `Count` ≥ 本文件对应批次的自动化 TC 数（B0–B3 全自动化 = 13 + 18 + 11 + 20 = 62；B4 自动化 8 条，合计 70）
  - 每个 `TC-Bx-yy` 在测试文件里出现 ≥ 1 次，且**同文件内**唯一（与 P3/P4 同名 ID 靠「文件 + ID」双条件区分，§0 已约定）
  - 步骤 4 命中 = `0`（Q-2 不装 Playwright/Chromium；多 provider 与 Whisper 留 v2）
  - 三份 `preview.html` 之外不新增对照基准（V-21 只认两份）
  - `Select-String -Path .\apps\crawler\test -Pattern 'TC-B4-09','TC-B4-10','TC-B4-11'` 命中 = `0`（人工项不写成自动化，防止「假装跑了」）

---

## 4 不测项清单（出现即越界用例）

| # | 不测项 | 依据（Q 编号 / PRD 非目标锚） |
|---|---|---|
| 1 | 「直接开始抓取」旁路（不带 `draftId` 提交、按钮文案降级） | Q-1 选 A：`index.md:267`「`POST /jobs` 必须带 10 分钟内 `draftId`，缺失或过期 422」；本文件只测「缺失即 422」（TC-B1-09），不测旁路 |
| 2 | Playwright / Chromium 安装与启动、`browser` 引擎实装、浏览器上下文复用 | Q-2 选 A：`index.md:268`「先实装 `http` 引擎 + 引擎接口；`browser` 仅保留字段」；只测 `E_UNSUPPORTED`（TC-B1-07） |
| 3 | 给 `library_ip` 增简介 / 海报 / 评分列并一并下发 | Q-3 选 A：`index.md:269`「合并只覆盖 `library_ip.title` / `year`」；TC-B2-08 明判「列数仍 7」 |
| 4 | 同进程模块形态（主进程 `import @keeper/crawler`） | Q-4 选 A：`index.md:270`「独立 sidecar + `CrawlerSupervisor`」 |
| 5 | 0–100 整数置信度刻度、页面存百分比 | Q-5 选 A：`index.md:271`「`confidence` 存 0–1，页面 ×100」；TC-B2-03 明判「存库不出现 79/80」 |
| 6 | 环境变量 `KEEPER_ASSRT_TOKEN` 作为 token 入口 | Q-6 选 A：`index.md:272`「token 存 `secrets.json`（`safeStorage`）」 |
| 7 | Android 侧任何改动（播放、浏览、媒体库、字幕弹层） | PRD 不适用行：`index.md:9`「不含 Android 侧改动」；`index.md:9` 的「不适用」点名 P6 |
| 8 | 设置页七组、诊断包、分发打包 | `index.md:111`「不做设置页七组与诊断包（P7），P5 只给字幕 token 的最小录入抽屉」 |
| 9 | OpenSubtitles / SubDL / Whisper 接入 | `index.md:108`「不做 OpenSubtitles / SubDL / Whisper…多 provider 留 v2」；TC-B4-14 扫这几个词命中必须为 0 |
| 10 | 真实影视站配方与选择器 | `index.md:107`「不做真实影视站配方…只带 `example.com` 示例与四个结构模板」 |
| 11 | 内嵌字幕轨提取、ASS 特效渲染 | `index.md:109`「不做内嵌字幕提取与 ASS 特效…提取内嵌轨归 v2」；TC-B3-01 只测「有轨则跳过」，不测提取实现 |
| 12 | 海报下载与转码、简介 / 评分字段扩展 | `index.md:110`「不做海报下载与转码、不做简介/评分字段扩展（Q-3 选 A）」 |
| 13 | 多 PC 合并、`/sync/offer` | `index.md:112`「不做多 PC 合并、不做 `/sync/offer`」 |
| 14 | `job.finished` 通知的 5 秒合并、点击定位、权限静默降级 | 本轮不设用例（PRD 22 个 F 无一覆盖），差异记 §6 第 3 条；不要拿 `crawler/index.md:99-109` 当需求补测 |
| 15 | 抓取站 robots / ToS 合规判定 | 无机器判据（`crawler/index.md:400`「只抓公开页面，遵守 robots / ToS / 限速」是人审条款），本文件不出用例 |

---

## 5 覆盖账

### 5.1 功能点 → 用例数（N=3 核对，逐条列编号）

| F 编号 | 覆盖 TC | 合计 | 正例 | 负例 | 边界 |
|---|---|---|---|---|---|
| F-P5-01 | TC-B0-01、TC-B0-02、TC-B0-03 | 3 | 1 | 1 | 1 |
| F-P5-02 | TC-B0-04、TC-B0-05、TC-B0-06 | 3 | 1 | 1 | 1 |
| F-P5-03 | TC-B0-07、TC-B0-08、TC-B0-09、TC-B0-10 | 4 | 1 | 2 | 1 |
| F-P5-04 | TC-B0-11、TC-B0-12、TC-B0-13 | 3 | 1 | 1 | 1 |
| F-P5-05 | TC-B1-01、TC-B1-02、TC-B1-03、TC-B1-04 | 4 | 1 | 2 | 1 |
| F-P5-06 | TC-B1-05、TC-B1-06、TC-B1-07 | 3 | 1 | 1 | 1 |
| F-P5-07 | TC-B1-08、TC-B1-09、TC-B1-10、TC-B1-11 | 4 | 1 | 2 | 1 |
| F-P5-08 | TC-B1-12、TC-B1-13、TC-B1-14、TC-B1-15 | 4 | 1 | 2 | 1 |
| F-P5-09 | TC-B1-16、TC-B1-17、TC-B1-18 | 3 | 1 | 1 | 1 |
| F-P5-10 | TC-B2-01、TC-B2-02、TC-B2-03 | 3 | 1 | 1 | 1 |
| F-P5-11 | TC-B2-04、TC-B2-05、TC-B2-06、TC-B2-07 | 4 | 1 | 2 | 1 |
| F-P5-12 | TC-B2-08、TC-B2-09、TC-B2-10、TC-B2-11 | 4 | 1 | 2 | 1 |
| F-P5-13 | TC-B3-01、TC-B3-02、TC-B3-03 | 3 | 1 | 1 | 1 |
| F-P5-14 | TC-B3-04、TC-B3-05、TC-B3-06 | 3 | 1 | 1 | 1 |
| F-P5-15 | TC-B3-07、TC-B3-08、TC-B3-09、TC-B3-10 | 4 | 1 | 2 | 1 |
| F-P5-16 | TC-B3-11、TC-B3-12、TC-B3-13 | 3 | 1 | 1 | 1 |
| F-P5-17 | TC-B3-14、TC-B3-15、TC-B3-16 | 3 | 1 | 1 | 1 |
| F-P5-18 | TC-B3-17、TC-B3-18、TC-B3-19、TC-B3-20 | 4 | 1 | 2 | 1 |
| F-P5-19 | TC-B4-01、TC-B4-02、TC-B4-03、TC-B4-04 | 4 | 1 | 2 | 1 |
| F-P5-20 | TC-B4-05、TC-B4-06、TC-B4-07、TC-B4-08 | 4 | 1 | 2 | 1 |
| F-P5-21 | TC-B4-09、TC-B4-10、TC-B4-11 | 3 | 1（人工） | 1（人工） | 1（人工） |
| F-P5-22 | TC-B4-12、TC-B4-13、TC-B4-14 | 3 | 1（门禁） | 1（门禁） | 1（门禁） |
| 合计 | 逐行相加 | 76 | 22 | 32 | 22 |

自证：

1. 每个 F 的条数都在 3–4 之间（最少 3 条：F-P5-01、02、04、06、09、10、13、14、16、17、21、22；其余 4 条），满足 N=3。
2. 「负例 + 边界 ≥ 正例」逐 F 成立：1/1/1 的 F 满足 `2 ≥ 1`；1/2/1 的 F 满足 `3 ≥ 1`。全局 `32 + 22 = 54 ≥ 22`。
3. 六项裁定全部落到用例：Q-1 → TC-B1-09、TC-B1-11；Q-2 → TC-B1-07、TC-B4-14（步骤 4 扫 playwright/chromium 命中 0）；Q-3 → TC-B2-08、TC-B2-07（覆盖字段只列 title/year）；Q-4 → TC-B0-06、TC-B1-18；Q-5 → TC-B2-03、TC-B2-05；Q-6 → TC-B3-09、TC-B4-02。
4. 两个「上游一致性」遗留也落到用例：7 个错误码缺失 → TC-B0-11/12/13；页面文档小节编号错乱（`ui/pc/pages/crawler/index.md:126` 写「九、新建抓取」而其下是 `8.1/8.2/8.3`）→ 本文件按内容实现引用（`:135`、`:158`、`:172`），不按编号。

### 5.2 批次入口检查表

| 批次 | 必须全绿的用例 | 出口判据（来自 PRD §4） |
|---|---|---|
| B0 | TC-B0-01..TC-B0-13（13 条） | 六表 + `user_version = 2`；sidecar 只绑 loopback 且 `running → interrupted`；结构校验带键路径；协议包 7 码可读 |
| B1 | TC-B1-01..TC-B1-18（18 条） | 配方版本 409 两种；干跑不落库；`draftId` 缺/过期 422；检查点续跑总请求 10；退出三选一状态不同 |
| B2 | TC-B2-01..TC-B2-11（11 条） | 唯一命中 `matched`、0–1 刻度；批量含 0.79 整批 422；合并后 `title` 变且 `dataVersion +1`；失败回退 |
| B3 | TC-B3-01..TC-B3-20（20 条） | 有本地字幕 0 请求；三方法无 provider 分支；第 6 次 429；阈值三档；路径与物料形态；`no_match` 不自动重试 |
| B4 | TC-B4-01..TC-B4-14（14 条） | 四 Tab 与配额条；导入三类拒绝；两份 preview 逐区对照；`pnpm check` 末行 `check 全部通过` |

出口三条（PRD §4 的「出口判据」列）：**V-8** → TC-B1-12/13；**V-12** → TC-B2-08/09/11；**V-22** → TC-B4-12。这三组必须先绿，其余可分批。

### 5.3 人工项与门禁项清单（谁看 / 看什么 / 留什么证据）

| # | TC | 执行人 | 看什么 | 证据 |
|---|---|---|---|---|
| A-01 | TC-B4-09 | QA（有 PC 桌面环境） | 抓取页四 Tab 与 `crawler/preview.html` 逐区一致：标题条、四 Tab + 计数、表格列、抽屉三段 | `TC-B4-09-jobs.png`、`-results.png`、`-subtitles.png`、`-recipes.png`、`TC-B4-09-diff.txt` |
| A-02 | TC-B4-10 | QA | 配方库 900px 抽屉与 `recipes/preview.html` 一致：YAML 行号、解析面板、试跑区、底部按钮；「preview 有而实现无」要单列 | `TC-B4-10-drawer.png`、`-trial.png`、`TC-B4-10-diff.txt` |
| A-03 | TC-B4-11 | QA | 配额条 4/5 与 0/5 两态都常驻；任务 / 结果 / 字幕候选三个抽屉结构与 preview 一致；三种空态文案不同 | `TC-B4-11-quota4.png`、`-quota0.png`、`-drawer-job.png`、`-drawer-result.png`、`-drawer-sub.png` |
| G-01 | TC-B4-12 | 执行人（任一开发） | `pnpm check` 末行与退出码；五个子步骤无失败 | 终端全文粘贴 + `check-exit.txt`（含 `check 全部通过` 那一行） |
| G-02 | TC-B4-13 | 执行人 | `pnpm gen` 后 `git status` 为空；跳过 `gen` 时 `gen-diff` 必须红 | `git status --porcelain` 输出 + 一次「故意不 gen」的红灯日志 |
| G-03 | TC-B4-14 | 执行人 | 70 条自动化 TC 都能被 `Select-String` 检索到；越界词命中 0 | 两条 `Measure-Object` 的 `Count` 输出 + 越界扫描的空输出 |

共 3 条人工判（覆盖 TC-B4-09..11）与 3 条门禁判（覆盖 TC-B4-12..14）；其余 70 条主判据为 `node --test` 自动化（B0 13 + B1 18 + B2 11 + B3 20 + B4 8）。

---

## 6 问题项（交 PRD 侧定，本席不裁决）

| # | 问题 | 影响 | 建议 |
|---|---|---|---|
| 1 | **干跑强制与设计稿相反**：Q-1 裁「必须带 `draftId`」（`index.md:267`），但 `crawler/index.md:134` 写「**干跑不是必填步骤**」、`ui/pc/pages/crawler/index.md:159` 写「干跑不是必填」并给「直接开始抓取」文案 | 开发照设计稿实现则 TC-B1-09 必红；页面少一条旁路是 Q-1 的已知代价 | 把两处设计稿改成「必填」，或在 V-7 里明写「本节取代设计稿 `:134` / `:159`」 | **已回写**：PRD §2 非目标第 3 条 + §3.3 明写「Q-1 取代设计稿 `:134` / `:159`」，实现按 PRD |
| 2 | **`E_UNSUPPORTED` 不在 7 码之内**：Q-2 要求 `browser` 干跑返 `E_UNSUPPORTED`（`index.md:18`），`errors.md:62` 有该码定义，但 V-1 只要求 7 个抓取码（`index.md:208`），`packages/protocol/src/errors.json` 现无此键 | 若补进协议包则成第 28 键，TC-B0-13 的「键数 = 27」判据需放宽；若不补则干跑无从返回该码 | PRD 明确 `E_UNSUPPORTED` 是否随 P5 一起入库；本席在 TC-B0-13 已写成「不判失败但必须留档」 | **已回写**：PRD F-P5-04/V-1 改为 8 码，§5.3 给数值 3001–3008；TC-B0-11/12/13 已按 28 键改写 |
| 3 | **通知行为无 F 覆盖**：`crawler/index.md:99-109` 把 `job.finished` 通知、5 秒窗口合并、点击定位、权限静默降级写成硬行为，PRD §5.1 22 个 F 无一覆盖 | B1 出口无法验收通知；若开发顺手做了，没有判据会被漏测 | PRD 补一条 F（或明确写「通知归 P7」），本文件在 §4 第 14 条标注不测 | **已划出**：PRD §2 非目标第 3 条把通知与托盘角标归 P7，P5 只写事件日志；§4 标注不测 |
| 4 | **`baseVersion` 缺失时的状态码未写**：V-5 只说「落后 `baseVersion` → 409」（`index.md:212`），设计只说「编辑时带 `baseVersion`」（`recipes/index.md:185`） | 缺失时回 400/422/409 都各有道理，机判无法固定 | spec 定一个码；本席在 TC-B1-03 只判「4xx 且不写库」 | **已定**：PRD §3.3「缺 `baseVersion` 按 409 `E_SOURCE_STALE`」，TC-B1-03 按 409 判 |
| 5 | **四条索引是否硬要求未写**：V-2 只列六表（`index.md:209`），设计 DDL 带 4 条索引（`crawler/index.md:165`、`:178`、`:192`、`:207`） | 缺索引时查询会慢但 V-2 仍绿；本席把它放进负例（TC-B0-02） | PRD 在 V-2 补一句「含四条索引」或明确「索引不作为验收项」 | **已回写**：V-2 明写「含四条索引」，TC-B0-02 按硬要求判 |
| 6 | **7 个码的数值段未定**：`errors.md:47-53` 只给 HTTP 语义，不给数值；`errors.json` 现有 1001–1015 / 2001–2003 / 9000（`errors.json:2`、`:17`、`:20`） | 数值可与既有冲突或跨端不一致（Android 侧也读这份 json） | 建议统一 3xxx 段（3001–3007）并在 PRD 附一张「码 → 数值 → HTTP」表；TC-B0-12 目前只判唯一性 | **已回写**：PRD §5.3 定 3001–3008 与 HTTP 映射，TC-B0-12 按表判 |
| 7 | **V-16 的 55 分 / 65 分无法由打分规则合成**：打分是 40（片名+年份）、30（文件名）、50（hash）三项相加，合法总和只有 0/30/40/50/70/80/90/120，**不存在 55 与 65**（`crawler/index.md:342`、`index.md:223`） | V-16 的两条验收值不可构造，按字面写用例无法执行 | 要么允许部分得分（如片名命中 20、年份命中 20），要么把 V-16 改成「40 → `candidate`；70 → `bound`」。本席在 TC-B3-11/12 已给「≥60 合法组合」的等价判法并保留原文待确认 | **已回写**：V-16 改为 50 → `candidate`、70 → `bound`、30 → 丢弃；TC-B3-11/12/13 已同步为合法分值点 |
| 8 | **「会覆盖简介」文案与 Q-3 冲突**：`ui/pc/pages/crawler/index.md:73` 写确认弹窗提示「会覆盖 标题 / 年份 / 简介」，但 Q-3 只覆盖 `title` / `year`（`index.md:269`）且 `library_ip` 无简介列（`library.ts:21-29`） | 页面谎报覆盖范围，用户会以为简介也变 | 设计稿删掉「简介」，或用「完整字段见详情」替代；TC-B2-07 已按只含 `title`/`year` 判 | **已定**：PRD §3.3「确认弹窗只列 `title` / `year`，不写简介」，TC-B2-07 按此判 |
| 9 | **`.zh.srt` 与 `*.zh.srt` 口径不一**：V-13 写「同目录已有 `.zh.srt`」（`index.md:220`），设计写 `*.zh.srt`（`crawler/index.md:306`） | `movie.zh-CN.srt` / `movie.chs.srt` 算不算「已有中文」没定；判错会导致要么重复抓、要么漏抓 | 复用 P3 的语言后缀解析（`apps/pc/test/bind.test.ts:90`「test('TC-B1-19 语言后缀取不到标 und；同语言重名保留 srt'」）；PRD 明确「中文」的语言标记集合 | **已定**：PRD §3.3 与 V-13 取 `zh` / `chs` / `cht`（复用 `identity.ts:36`），TC-B3-01 按此判 |
| 10 | **被删 IP 的孤儿任务行为未写**：`crawl_result.matched_ip_id` 与 `subtitle_job.ip_id` 都是逻辑引用（`crawler/index.md:226`、`:228`），IP 被 P3 删除后确认 / 合并 / 补字幕应如何表现没写 | 可能出现「确认成功但合并无对象」的静默失败 | PRD 补一句（建议：确认可成功、合并在抽屉里报「目标已删除」、字幕任务转 `no_match`）；本席在 TC-B2-06 只判「不得写成已合并」 | **已定**：PRD §3.3 按此三条处置，TC-B2-06 可判 `pending` 回退 |
| 11 | **TC 编号与 P3/P4 已用编号重名**：`apps/crawler/test/smoke.test.ts:5` 已用 `TC-B0-03`，`apps/pc/test/db.test.ts:10` 已用 `TC-B2-01`，`apps/pc/test/sync-routes.test.ts:52` 已用 `TC-B1-01` | 用 `Select-String TC-B1-01` 全仓检索会串台，门禁无法证明「本条跑了」 | 测试名加前缀（如 `TC-B1-01 P5 …`）或统一改成 `TC-P5-B1-01`；本文件编号按任务交底保留 `TC-Bx-yy`，检索一律「文件 + ID」双条件（§0 已约定） | **已定**：编号不改；spec 追加「`node --test` 用例标题以 `P5 ` 开头」的约束，配合「文件 + ID」双条件检索，避免与 P3/P4 串台 |
| 12 | **试跑与干跑是否同一接口 / 同一 10 分钟结论池未写**：页面把「试跑」放编辑器内（`recipes/index.md:172`）、「干跑」放新建抓取内（`ui/pc/pages/crawler/index.md:147`），PRD F-P5-06 只写干跑 | 两条入口若各存一份结论，「试跑通过→新建抓取复用」会失效（`recipes/index.md:179` 明说要复用） | PRD 明确「试跑 = 干跑（带 `yaml`）」，共用同一 `draftId` 池；TC-B4-08 已按复用判 | **已定**：PRD §3.3「试跑与干跑同一接口、同一 10 分钟结论池」，TC-B4-08 按复用判 |
| 13 | **内嵌字幕轨判定的前置数据未实测**：PRD §7 遗留 3 要求 B3 开工前实测 `probe_json` 是否含字幕轨字段（`index.md:278`） | 若字段不存在，TC-B3-01 的「内嵌轨 → `skipped`」只能降级为「不判内嵌」 | 已按 PRD 的降级口径写在 TC-B3-01 判据第 4 条；建议 B3 第一天实测并回写 |

上述 13 条本席只记录，不裁决；其中第 1、2、5、6、7、8、9、10、12 条已由 PRD 侧回写消解（见各行「已回写 / 已定」），第 3 条改为 PRD 非目标（通知归 P7），余下第 4（缺 `baseVersion` 码已定 409）、11（编号策略）、13（内嵌轨实测）按行内结论执行。

---

## 7 计数与自检

### 7.1 可复跑计数（命令由执行人跑，本席不执行任何命令）

在本目录 `d:\Seed\video-keeper\docs\prds\20261224080625-p5-crawler-subtitle` 下：

```powershell
(Select-String -Path .\testcase.md -Pattern '^\| R-\d').Count                        # 期望 72
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count                         # 期望 76
(Select-String -Path .\testcase.md -Pattern '^\| V-\d').Count                        # 期望 22
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：正例').Count              # 期望 20
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：负例').Count              # 期望 30
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：边界').Count              # 期望 20
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：人工').Count              # 期望 3
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：门禁').Count              # 期望 3
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：直引').Count          # 期望 63
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：派生').Count          # 期望 13
```

计数口径说明：

1. 「类型：正例」等字样只出现在 §3 明细的 `- 批次：…｜类型：…｜判据来源：…` 行，用 `^- 批次：` 锚行首不会把本节命令自身数进去。
2. `^\| TC-` 只数 §3.0 总览表（明细标题是 `#### TC-…`，不进该正则），期望 76。
3. `^\| R-\d` 数 §1 的 R 表（期望 72）；`^\| V-\d` 数 §2 的 V 表（期望 22）。
4. 三向折算：`20 + 3（人工正/负/边各 1）= 22` 不是计法；本文件的计法是「人工 3 与门禁 3 单列」，折算到三向时各占一格（见 §3.0 表下说明），故 `正例 22 = 20 + 人工 1 + 门禁 1`、`负例 32 = 30 + 1 + 1`、`边界 22 = 20 + 1 + 1`，合计 76。

另两条「现状」计数（在仓库根 `d:\Seed\video-keeper` 下跑，B0 之前应为 0）：

```powershell
(Select-String -Path .\apps\crawler\src -Include *.ts -Recurse -Pattern 'crawl_source').Count   # 现状 0，B0 之后应 > 0
(Select-String -Path .\packages\protocol\src\errors.json -Pattern 'E_SOURCE').Count             # 现状 0，B0 之后应 > 0
```

### 7.2 自检结论

1. V-1..V-22 在 §2 是否齐全：齐全（22 行逐条对应 PRD `index.md:208-229`）；72 个 R 全部被至少一个 V 收口，无幽灵行、无游离 R。
2. 每个 F 是否 ≥ 3 条：是（最少 3 条、最多 4 条），逐条列在 §5.1。
3. 负例 + 边界是否 ≥ 正例：全局 `32 + 22 = 54 ≥ 22`；逐 F 成立（最紧为 1 正 = 1 负 + 1 边，共 18 个 F 处于该档或更宽）。
4. 每条 R 是否带 ≥ 2 项依据锚且跨 ≥ 2 个文件：是。§1 每行都是「F + V + PRD 小节 + 设计源 `path:line` + 原文子串」，多数另带代码锚（`crawler.ts:5`、`shards.ts:44`、`errors.json:20`、`check.mjs:35`），故每行至少跨「PRD + 设计源」两文件，第 5、8、10、11 条还跨到代码文件。
5. 六项裁定是否全部落到用例：是，映射见 §5.1 自证第 3 条。
6. 用例是否可执行：76 条里 70 条主判据为 `node --test` 自动化（时间类全部注入时钟，SQLite 用 `node:sqlite` 不用外部 CLI），3 条人工写明谁看 / 看什么 / 留什么截图，3 条门禁只认退出码与末行。
7. 前置是否写成真实仓库状态：是。§0 基线 10 行逐条给锚（`crawler.ts:5`、`index.ts:1`、`package.json:6-8`、`library.ts:21-29`、`shards.ts:44`、`settings.ts:8-15`、`errors.json:20`、渲染页五目录、`main/crawler` 无命中），未把六表、sidecar、provider、页面、supervisor、`merge.ts` 任何一项写成「已存在」。

---

## 8 给开发的建议（按批次）

| 批次 | 建议 |
|---|---|
| B0 | `crawler.db` 的 v2 脚本放进现成迁移链（`apps/pc/src/main/db/migrations/crawler.ts:5` 改 `target: 2` 并加 `steps[2]`），**不要**在 sidecar 里自建第二套迁移——`migrate.ts:55` 已用 `PRAGMA user_version` 管版本，两套会打架（§6 第 5 条邻域）。三个状态列建议直接上 `CHECK` 约束，比单测白名单更省钱。 |
| B0 | `apps/crawler` 现在零运行时依赖（`apps/crawler/package.json:6-8`），B0 要一次性定好「YAML 解析用哪个库、HTTP 用 `node:http` 还是 fastify」；两个选择都会进 `pnpm check` 的 typecheck，先定后写，别中途换。 |
| B0 | 补 7 个错误码时**必须**跑 `pnpm gen` 并提交 `packages/protocol/src/generated/errors.generated.ts`（`tools/gen/src/index.ts:15`），否则 `pnpm check` 的 `gen-diff` 会红（TC-B4-13 就是这条）。数值段先和 Android 侧对一遍（都读这份 json）。 |
| B0 | sidecar 的 token 校验做成一个可注入的 middleware，日志用可注入 logger，否则 TC-B0-05 的「token 不进日志」断言无处落。`/health` 先返回 `{ ok, version }` 最小体，别等 supervisor 一起做。 |
| B1 | 干跑结论的 10 分钟有效期用一个「进程内 Map + 注入时钟」，**不要**落库（TC-B1-06 会数 `crawl_result`）。结论要带 `(sourceId, url, recipeVersion)` 三元组，`POST /jobs` 时比对，才能同时满足 Q-1 的「强制」和「防拿旧结论提交」（TC-B1-09 的第三种失败面）。 |
| B1 | 检查点用「下一页游标 + 已处理 URL 集合」两段写进 `checkpoint_json`（`crawler/index.md:159`）。`resume` 前先把 `running` 复位，再按游标续跑——TC-B1-12 会数 provider 调用次数，重抓首页立刻红。 |
| B1 | 连续失败计数放内存并在任务重启后从 `error` 历史重建；阈值 5 写成常量并导出，测试直接引用它（不要在测试里抄字面量，否则改阈值要改两处）。 |
| B1 | supervisor 的退出三选一建议做成纯函数 `decideOnQuit(counts, choice) -> 'continue' \| 'pause' \| 'interrupt'`，服务层只做状态写；这样 TC-B1-18 可以在没有 Electron 的环境里跑（`apps/pc/test` 是纯 node 测试，没有 Electron 运行时）。 |
| B2 | 合并（`merge.ts` 待建）必须在**一个事务**里完成「写 `library_ip` → 写 `crawl_result.match_status` → 调 `buildShards`」，并把 `buildShards` 的 `write` 注入进来（`shards.ts:39` 已留 `write?` 钩子）；否则 TC-B2-09 的「失败回退」没法做。 |
| B2 | 批量确认的门槛判断放服务端入口一层，用整数化比较（`Math.round(confidence * 100) >= 80`）避免 0.7999999 之类浮点坑；页面置灰只是提示（TC-B2-05 会绕过页面直接打接口）。 |
| B2 | 分片内容不要动（`shards.ts:44` 四列），合并只改库里的 `title`/`year`；`dataVersion` 走既有 `library_meta` 键，别新造键名。 |
| B3 | provider 接口先写 `interface SubtitleProvider { needsToken; limitPerMin; languages; search; detail; download }`，assrt 只做实现；上层（队列 / 打分 / 落盘）**不许** import assrt 模块（TC-B3-05 会扫）。 |
| B3 | 令牌桶独立成一个模块，键是 `provider`，状态持久化到 `crawl_meta`（`assrt.quota.remaining` / `.resetAt`）；`30900` 的处理放在「上游错误翻译层」，翻译成「回 queued」这一种内部结果，别在队列里写 if。 |
| B3 | 打分函数的输入是「候选元信息 + 本地文件名 + 可选 hash」，输出整数分；阈值比较写成 `>= 60` / `>= 40 && < 60` / `< 40` 三分支并各自可单测——注意 §6 第 7 条，别按 55/65 写死测试数据。 |
| B3 | 落盘先写临时文件再 `rename`，保证 TC-B3-16 的「不留 0 字节目标文件」；路径拼接用 `join(resourceRoot, 'media', 'subtitles', ipId, lang + ext)` 并把 `ipId` 做一次白名单校验（防穿越，TC-B3-15）。 |
| B4 | 两个页面按 preview 逐区落，先搭骨架（四 Tab + 配额条 + 抽屉容器）再填内容；配额条做成只在 `activeTab === 'subtitles'` 渲染的组件，TC-B4-01 会在 js 里找这个条件。 |
| B4 | 页面测试沿用 `apps/pc/test/pages.test.ts:7` 的 `read(rel)` 读文件 + `assert.match` 形态，不要引入 JSDOM（现有 pc 包没有 DOM 依赖，引入会拖 typecheck）。 |
| 全批 | 每条自动化用例标题带 TC ID（`test('TC-B1-12 resume continues from checkpoint', …)`），并且**同一文件内唯一**；跨包重名（P3/P4 已占用 `TC-B0-03`、`TC-B1-01`、`TC-B2-01` 等）靠「文件 + ID」双条件检索，见 §6 第 11 条。 |

---

## 附录 A 术语表（中文解释，必填非空）

| 术语 | 中文解释 |
|---|---|
| R（需求点） | 本席从 PRD 折出的最小可测需求单元，每条能追到 F 编号、V 编号、PRD 小节，并另带设计源 `path:line` |
| TC（测试用例） | 一条可独立执行、有明确期望输出的验证动作；本文件每条都含覆盖 / 前置 / 步骤 / 预期 / 判据五要素 |
| 正例 | 在合法输入与正常环境下，验证功能按 PRD 正面要求成立 |
| 负例 | 在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过 |
| 边界 | 处于正常与异常分界的取值或状态（0.79/0.80、39/40/59/60、9:59/10:01、2/3 次重试、第 5/6 次请求、0 条结果） |
| 人工 | 无法机判、必须人眼对照的用例（本文件仅 V-21 的 3 条）；要求写明谁看、看什么、留什么证据 |
| 门禁 | 只认命令退出码与末行输出的用例（V-22 的 3 条），不接受「我本地跑过了」 |
| 直引 | 判据直接来自 PRD 明文（V 判据、F 描述原话，或已裁的 Q-1..Q-6），不改写含义 |
| 派生 | PRD 未明写细节，由本席按 PRD 意图补出的可机判形态，需开发确认 |
| F / V | F 为 PRD §5.1 的功能编号（F-P5-01..22）；V 为 PRD §5.2 的验收判据编号（V-1..V-22） |
| 机判 | 用命令或测试名 + 期望输出自动判定的方式，区别于「人看着像对的」 |
| sidecar | 与主应用并列运行的独立子进程；本轮的 crawler 服务跑在里面，崩了不带走主进程（Q-4） |
| supervisor | 主进程里的守护者：负责 spawn sidecar、读 stdout 握手拿 `{port, token}`、健康检查、崩溃退避重启、退出前统计任务 |
| 令牌桶 | 限速算法的实现形态：桶里固定容量（本处 5），每次请求取一枚，窗口到点整桶补满；搜索 / 详情 / 下载共用同一个桶，不是各一个 |
| 配额窗口 | 令牌桶的补充周期（本处 1 分钟）；窗口起止由 `crawl_meta` 的 `resetAt` 记账，重启后接着算不重新开窗 |
| 检查点（checkpoint） | 任务跑到哪的持久化记录：下一页游标 + 已处理 URL 集合；`resume` 从它继续，保证不重抓首页 |
| staging | 「先落暂存区、确认后才入库」的中间层；本处指 `crawl_result`，它不是 `ipinfo`，未确认的结果不会到手机 |
| confidence | 抓取结果与本地作品的匹配置信度，**存 0–1 的实数**（Q-5），页面显示时 ×100 变百分数 |
| 低置信度 | 综合分 < 0.8 的结果；低置信不自动覆盖已有元数据，只能人工逐条看 |
| 干跑（dry run） | 用真实入口抓一小批（首屏）但不入库、不建任务的验证动作；返回条数、样本与错误，结论 10 分钟内可被提交复用（Q-1 强制） |
| 试跑（trial run） | 配方编辑器里的同一种动作（可带未保存的 YAML），与保存解耦、不落库、超 15 秒中止；与干跑共用同一结论池（见 §6 第 12 条） |
| draftId | 干跑结论的句柄；`POST /jobs` 必须带 10 分钟内的 `draftId`，防止拿旧结论提交新参数 |
| baseVersion | 编辑配方时带上的「我基于哪一版改」的版本号；服务端当前版本更高就回 409，避免互相覆盖 |
| 已确认（confirmed） | `crawl_result.match_status` 的人工确认态，只表示「用户同意这条元数据」，**不代表已入库** |
| 已合并 | 真正被资源库消费、写进 `library_ip` 并重建 `ipinfo` 分片的状态；本文件用「`dataVersion` 是否 +1」判定合并是否发生 |
| 配方（recipe） | 用 YAML 描述一个站点怎么抓的东西：入口、分页、字段选择器、归一化目标、限速 |
| 归一化目标（normalize.target） | 抓到的条目要映射成项目里的哪种类型（Movie / TVSeries / Season / Episode / Music / Album / Audiobook 七型） |
| 键路径 | 结构错误的定位坐标，形如 `fields.title.selector`，指出「哪个键下面的哪个键缺了/错了」 |
| 行号 / 列号 | YAML 语法错误的定位坐标，从 1 起数；本文件明判「不得出现 line: 0」 |
| provider | 字幕来源的适配器；只暴露 `search` / `detail` / `download` 三方法，凭证与限速封装在自己内部 |
| 自动绑定（bound） | 候选字幕得分 ≥ 60 时无需人工确认，直接落盘并生成物料 |
| 候选（candidate） | 得分 40–59 的字幕，进待确认列表等人工选，不落盘、不成物料 |
| no_match | 「没搜到 / 分数不够 / 包内无字幕」的统一记法；**不自动重试**，只能人工点重试 |
| 退避（backoff） | 失败后等一段时间再试，且间隔逐次拉长；网络类失败最多试 3 次后停下 |
| 30900 | assrt 返回的「超出请求上限」码；处理方式是任务回 `queued` 等窗口，**不计失败**、`attempts` 不变 |
| 内嵌字幕轨 | 封在视频文件内部（不是外挂文件）的字幕轨道；本轮只做「有轨就跳过抓取」的判定，不做提取（留 v2） |
| 物料（material） | 资源库里的一条文件记录；字幕物料要求 `lang` 有值、`duration_ms` 为空 |
| 分片（shard） | PC 下发给手机的 `ipinfo` 数据包；`library.json` + `meta.json`，原子写、`dataVersion` 只增 |
| 注入时钟 | 把「现在几点」收成一个可替换的函数，测试里直接改它，不用真等 10 分钟 / 7 天 / 15 秒 |
| 越界用例 | 断言落在 Q-1..Q-6 已裁范围之外（或 PRD 非目标里）的用例；出现即不计入覆盖账，见 §4 |

## 附录 B 本席自查（10 项，逐行结论）

| # | 条目 | 判定 | 原文摘句（证据） | 依据锚 |
|---|---|---|---|---|
| 1 | SDET 席卡：输入空间核对 | hit | 「输入空间枚举了合法/非法/越界三类取值」：`rate.concurrency` 1/2/3、`delayMs` 299/300、`confidence` 0.79/0.80/0.801、`draftId` 9:59/10:01、`limit` 第 5/6 次、导入 256 KB 边界、`-copy` 一次 | testcase.md §0「不测项」行、TC-B0-09、TC-B1-11、TC-B2-03、TC-B3-08、TC-B4-08；index.md:208-229（§5.2 全集） |
| 2 | SDET 席卡：状态与转移核对 | hit | 「`crawl_job.state` 七值 / `match_status` 四值 / `subtitle_result.state` 四值」并逐条覆盖 `running→interrupted`、`running→paused`、`pending→matched→confirmed`、`queued→running→done/failed`、`candidate→bound` | testcase.md R-02 行、TC-B0-02 判据、TC-B0-06 判据、TC-B1-16 判据、TC-B2-04 判据、TC-B3-13 判据；crawler/index.md:155、:174、:202 |
| 3 | SDET 席卡：失败面核对 | hit | 「在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过」：32 条负例覆盖 401、409 两种、422 三种、429、429 退避、`E_UNSUPPORTED`、0 条结果、合并写失败、磁盘失败、路径穿越 | testcase.md 附录 A「负例」行、§5.1（负例 32）；errors.md:47-53、:56；index.md:250-259（§6 风险十条） |
| 4 | SDET 席卡：判据来源核对 | hit | 「直引 = PRD 明文可机判；派生 = PRD 未写细节，由本席按 PRD 意图补」；63 直引 / 13 派生逐条标在明细的 `- 批次：` 行 | testcase.md §0「判据来源标注」行、§7.1 第 9–10 条；index.md:267-272（六项已裁） |
| 5 | SDET 席卡：确定性核对 | hit | 「时间类一律注入时钟」：10 分钟 `draftId`、7 天缓存、15 秒试跑、配额 `resetAt`、退避 3 次、连续失败 5 条全部不真等 | testcase.md §0「时间类一律注入时钟」行、TC-B1-09/11、TC-B3-03/10/20、TC-B4-08 |
| 6 | SDET 席卡：回归资产核对 | hit | 「每个 `node --test` 用例标题必须含本文件 TC 编号；跑完用 `Select-String` 命中 ≥ 1」；并给出「文件 + ID」双条件以避开 P3/P4 重名 | testcase.md §0「测试名必须含 TC ID」行、§6 第 11 条、TC-B4-14 判据；apps/crawler/test/smoke.test.ts:5、apps/pc/test/db.test.ts:10 |
| 7 | SDET 席卡：判别力核对 | hit | 「`cancel` 前后 `crawl_result` 行数不变」与「`pause-all` 后 `running = 0` 且 `paused` 不计未完成」两条一起判——把「取消顺便删结果」「把 paused 算未完成」这类半实现挡掉 | testcase.md TC-B1-16 判据、TC-B1-18 判据；index.md:216、crawler/index.md:67 |
| 8 | SDET 席卡：盲点雷达核对 | hit | 「合并失败回退 `match_status` 且 `dataVersion` 不前移」与「同内容二次合并版本不涨」——正是 §6 风险表里「低置信污染已同步元数据」「分片版本回滚」两条被容易漏掉的面 | testcase.md TC-B2-09 判据、TC-B2-11 判据；index.md:219、:229、shards.ts:88 |
| 9 | SDET 席卡：覆盖账核对 | hit | 「负例 + 边界 = `32 + 22 = 54` ≥ 正例 `22`」，逐 F 也成立（最紧 1 = 1 + 1） | testcase.md §5.1 自证第 1–2 条、§7.1 第 4–6 条；index.md:181-202（§5.1 二十二个 F） |
| 10 | SDET 席卡：出题分支覆盖核对 | hit | 「V-1..V-22 在 §2 是否齐全：齐全（22 行逐条对应）」；72 个 R 全部被 V 收口，无幽灵行 | testcase.md §2 V 覆盖表、§7.2 自检第 1 条；index.md:208-229（§5.2 全表） |

- 问题项（正文）：见 §6，共 13 条，最终状态 = 已回写 9 条（1 干跑强制、2 `E_UNSUPPORTED` 归属、5 索引硬要求、6 错误码数值段、7 打分分值点、8 覆盖字段文案、9 中文字幕标记、10 孤儿任务行为、12 试跑/干跑同池）+ 已定 1 条（4 `baseVersion` 缺失按 409）+ 划出范围 1 条（3 通知归 P7）+ 仍需执行期确认 2 条（11 用例标题加 `P5 ` 前缀、13 内嵌轨前置实测）。
- 问题项（附录）：全过、无问题。
- 术语中文解释：非空（附录 A 共 40 行，逐行中文解释无空值）。
- 越界处置：本轮**无越界动作**——只写了本文件 `docs/prds/20261224080625-p5-crawler-subtitle/testcase.md`；未改 PRD（`index.md` 只读）、未改 `docs/prds/20261220220000_Begin/**` 任何设计稿、未改 `apps/crawler` / `apps/pc` / `packages/protocol` 任何代码、未写 `progress.md` / `gate-record.md` / `data/`、未跑任何命令（本席未授命令权限，§7.1 的计数命令交由执行人复跑）。若后续有人改写本文件以外的产物，越权清单（文件 + 改前/改后 sha256 + 是否可复原 + 命令原文）须由越权者写进其本人产物，并由另一席复算，本席不自证。
