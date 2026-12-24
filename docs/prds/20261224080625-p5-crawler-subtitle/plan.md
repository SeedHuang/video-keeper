# P5 抓取与字幕 — 实施计划（plan）

> **For agentic workers:** REQUIRED SUB-SKILL：用 `subagent-driven-development`（推荐）或 `executing-plans` 逐 Task 实施；步骤用 `- [ ]` 勾选跟踪。
> **设计档**：全量｜**N**：3
> **来源 spec**：`docs/prds/20261224080625-p5-crawler-subtitle/spec.md`
> **来源 PRD**：`docs/prds/20261224080625-p5-crawler-subtitle/index.md`
> **Testcase**：`docs/prds/20261224080625-p5-crawler-subtitle/testcase.md`（76 TC / 72 R）
> **状态**：已交付｜**创建**：2026-12-24
> **交付签名**：plan｜实现席｜正文基线 `ce8c309`｜证据 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`（exit 0）

**Goal**：把 `crawler.db` 迁到 v2 六表、起一个只绑 loopback 的 crawler sidecar（一次 token、`/health`、启动复位、单实例、退出三选一），落地配方两层校验、干跑与 10 分钟 `draftId`、任务执行（检查点 / 并发 2 / 连续失败 5）、结果匹配与批量确认、合并进 `ipinfo` 并让 `dataVersion` 只增，再接字幕 provider / 配额桶 / 打分落盘，最后落两个页面，做到「干跑可验、确认后进 `ipinfo`、配额可复跑」。

**Architecture**：写侧只有三处——sidecar 独占 `crawler.db`（`src/http/routes/*` → `job/*` → `db/*`）、主进程 `library/merge.ts` 独占 `library_ip.title/year` 写并与 `bindAll` 靠 `mergeOverride` 共存、`server/routes/crawler.ts` 只做 HTTP 转发不碰 `crawler.db`；renderer 一律打 7311 的 `/api/crawler/*`，sidecar token 只活在主进程内存；字幕 provider 能力收口在 `subtitle/provider.ts`，队列不认具体 provider。

**Tech Stack**：Node 24 + `node:sqlite`（`DatabaseSync`）+ `node:http` + 原生 HTML/JS 渲染页 + `node --test`；无新增第三方依赖（YAML / ZIP / HTTP / 选择器全部 `node:*` 自研）。

**Spec**：`docs/prds/20261224080625-p5-crawler-subtitle/spec.md`

## Global Constraints

- `CRAWLER_CHAIN` 只有 `target: 2` 与 `steps: { 1: BASE_META, 2: CRAWLER_V2 }` 两步；六表四索引全 `IF NOT EXISTS`，sidecar 内不出现第二套迁移脚本（S-01、S-03）。
- 运行期只由 sidecar 打开 `crawler.db`；`apps/pc/src/main` 内 `crawler.db` 与 `DatabaseSync(` 同现命中必须为 0，抓取状态一律走 `/api/crawler/*`（S-40）。
- 零第三方依赖：`apps/crawler/package.json` 的 `dependencies` 保持空，不引 `yaml` / ZIP 库 / 选择器库 / HTTP 框架，YAML、ZIP、HTTP 服务全部用 `node:*`（S-09、S-51）。
- `engine: browser` 在结构层合法，但干跑与建任务一律 `415 E_UNSUPPORTED` 且不落库（S-11、S-21）。
- `crawl_job.state` 七值、`crawl_result.match_status` 四值、`subtitle_result.state` 四值只走 `CHECK` 与状态机，非法迁移一律 4xx（S-02、§3.2）。
- `confirmed` 是终态、只从 `pending`/`matched` 进一次；同内容二次合并仍 `confirmed`、`dataVersion` 不涨（S-35、S-41）。
- 合并写回后必须在每次 `bindAll` 之后重放 `library_meta['mergeOverride:<ipId>']`，防 `bind.ts` 的 `ON CONFLICT … SET title` 把抓取值冲回文件名；`library_ip` 仍七列、分片 `ip_node` 仍四列（S-38）。
- `confidence` 存 0–1；批量确认门槛整数化 `Math.round(confidence*100) >= 80`，接口层校验、整批 `422`、零写入（S-34、S-36）。
- 字幕打分只 40 / 30 / 50 三档相加（合法和 0/30/40/50/70/80/90/120）；`≥60` 绑定、`40–59` 候选、`<40` 丢弃（S-49）。
- 单令牌桶 5 枚 / 60 秒、并发 1，三类请求共用；第 6 次本地 `429 E_QUOTA_EXCEEDED` 不发网络；上游 `30900` → 任务回 `queued` 且 `attempts` 前后相同（S-46、S-48）。
- `errors.json` 改完必须 `pnpm gen` 并提交生成物；不得用 `.gitignore` 让 `packages/protocol/src/generated` 脱离版本控制（S-13、S-67）。
- token 只存 `secrets.json`（`safeStorage`），不进 `config.json`、不进日志、不下发 renderer；空 token 时字幕能力整体禁用、不发请求（S-06、S-47）。
- 每条自动化用例标题以 `P5 ` 开头并含 TC ID、同文件内唯一；`apps/*/test` 内 `playwright` / `chromium` / `opensubtitles` / `subdl` / `whisper` 命中 0（S-68）。
- 测试一律三段式 `cd <包>; node --test test/<file>.test.ts; $LASTEXITCODE`（期望 `0`），Node 24 直跑 `.ts`，SQLite 断言用 `node:sqlite` 的 `DatabaseSync`，不调外部 CLI（§1 第 22 条）。

## File Structure

| 路径 | 新建/修改 | 职责 |
|---|---|---|
| `apps/pc/src/main/db/migrations/crawler.ts` | 改 | `target: 2` + `steps[2]` 六表四索引 |
| `apps/crawler/src/main.ts`、`src/http/{server,auth}.ts`、`src/http/routes/{health,sources,validate,jobs,results,subtitle-jobs,quota,shutdown}.ts` | 建 | sidecar 入口、`127.0.0.1:0` 起服、token 校验、spec §3.1 全部路由 |
| `apps/crawler/src/db/{meta,recover}.ts`、`src/lifecycle.ts` | 建 | `crawl_meta` 读写、`running → interrupted` 复位、`decideOnQuit` / `shouldRestart` / 关停上限 |
| `apps/crawler/src/recipe/{parse,schema,validate,errors,templates}.ts` | 建 | YAML 子集解析、结构校验、行列与键路径错误、四个模板 |
| `apps/crawler/src/engine/runner.ts`、`src/draft/store.ts` | 建 | 干跑执行器（可注入超时）、10 分钟 `draftId` 结论池（进程内） |
| `apps/crawler/src/job/{checkpoint,scheduler,state}.ts`、`src/match/match.ts` | 建 | 游标、并发/限速调度、状态迁移与控制动作、标题年份季集打分 |
| `apps/crawler/src/subtitle/{provider,enqueue,cache,quota,errors,score,store,zip,material,queue}.ts` | 建 | provider 契约、入队跳过、7 天缓存、令牌桶、`30900`、打分、落盘、ZIP、物料、队列重试 |
| `apps/crawler/src/subtitle/providers/assrt.ts` | 建 | assrt `search` / `detail` / `download`，凭证封装在 provider 内 |
| `apps/crawler/test/*.test.ts` | 建 | 16 个测试文件（`db` / `sidecar` / `recipe` / `sources` / `validate` / `jobs-create` / `jobs-run` / `jobs-control` / `match` / `confirm` / `subtitle-enqueue` / `assrt` / `quota` / `subtitle-score` / `subtitle-bind` / `subtitle-fail`） |
| `apps/pc/src/main/crawler/{supervisor,secrets,recipe-file}.ts` | 建 | 子进程编排与退出三选一、`safeStorage` token、导入前置判定 |
| `apps/pc/src/main/library/merge.ts`、`src/main/library/bind.ts` | 建 / 改 | `mergeConfirmed` 单事务 + `reapplyMergeOverrides`；跳过已绑字幕不再标 `orphan` |
| `apps/pc/src/main/server/routes/crawler.ts`、`routes/index.ts`、`src/main/index.ts`、`src/preload/index.ts` | 建 / 改 | `/api/crawler/*` 转发、路由注册、起服后启动 supervisor、token 与导入 IPC |
| `apps/pc/src/renderer/pages/crawler/{index.html,crawler.js}`、`pages/recipes/{index.html,recipes.js}`、`pages/library/index.html` | 建 / 改 | 抓取页四 Tab 与抽屉、配方库 Tab 与 900px 抽屉、侧栏占位改实链接 |
| `apps/pc/test/{crawler-merge,crawler-pages,recipes-page}.test.ts` | 建 | 合并、两个页面的文件级断言 |
| `packages/protocol/src/errors.json`、`src/generated/errors.generated.ts`、`test/errors.test.ts` | 改 / 生成 / 改 | 8 个新码 3001–3008、生成物入库、`REQUIRED` 扩 8 键 |
| `.gitignore` | 不改 | 生成物必须入库，不加 ignore 规则 |

## Task 1: `crawler.db` 升 v2 六表四索引（B0）

**目的**：空库可建、二次启动 `user_version` 恒 2、v1 旧库升级保留 `meta` 行。**文件**：`apps/pc/src/main/db/migrations/crawler.ts`（改）、`apps/crawler/test/db.test.ts`（建）
- [x] `CRAWLER_CHAIN` 改 `target: 2`、`steps: { 1: BASE_META, 2: CRAWLER_V2 }`，不动 `migrations/index.ts` 注册表（S-01）
- [x] `CRAWLER_V2` 照 spec §3.2 写六表四索引、全 `IF NOT EXISTS`；`crawl_job.state` 七值 / `crawl_result.match_status` 四值 / `subtitle_result.state` 四值走 `CHECK`；`matched_ip_id`、`subtitle_job.ip_id` 是普通 `TEXT`、不加 `REFERENCES`（S-02、S-03）
- [x] `db.test.ts` 相对导入 `ensureDatabases` 与 `CRAWLER_CHAIN`，标题 `P5 TC-B0-0x …`；断言名 `six tables exist` / `user_version = 2` / `state domain` / `index count = 4` / `idempotent open keeps version`（S-03）
- [x] 预置 v1 库（`meta` 一行）再升级：`meta` 行仍在、`sqlite_master` 无 `crawl_*_v2` 类重复表；`apps/pc/test/db.test.ts` 不改仍绿（TC-B0-03）

**验收**：`cd apps\crawler; node --test test/db.test.ts; $LASTEXITCODE` → `0` 且含 `# fail 0`；`cd apps\pc; node --test test/db.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B0-01 / TC-B0-02 / TC-B0-03；**回滚**：删 `crawler.db` 重建，摘 `steps[2]` 并把 `target` 回 `1`
## Task 2: sidecar 骨架（token + `/health` + 启动复位 + 单实例）（B0）

**目的**：sidecar 起得来、只绑 loopback、401 可判、崩溃后不留假 `running`。**文件**：`apps/crawler/src/main.ts`、`src/http/{server,auth}.ts`、`src/http/routes/health.ts`、`src/db/recover.ts`、`src/lifecycle.ts`、`apps/crawler/test/sidecar.test.ts`（全建）
- [x] `server.ts` 用 `node:http` `listen({ host: '127.0.0.1', port: 0 })`；`auth.ts` 每次启动 `randomBytes(24)`，`Authorization` 缺失或不等回 401 且 body 只有 `error`，logger 可注入（S-05、S-06）
- [x] `health.ts` 回 `{ ok, version, uptimeMs }`；`main.ts` 建库后 `PRAGMA busy_timeout = 5000`，stdout 首行打 `{"ready":true,"port":<n>,"token":"<t>"}`（S-07）
- [x] `recover.ts` 启动事务内把 `running` 全改 `interrupted`（`finished_at` 保持 `NULL`、`done_items` 不动）；`lifecycle.ts` 导出 `decideOnQuit`、`shouldRestart(attempts < 3)`、`POST /shutdown` 5000ms 上限（S-08、S-31）
- [x] `sidecar.test.ts` 断言名 `binds loopback only`（断 `server.address().address`）/ `health returns version` / `rejects missing token` / `token not logged` / `resets running to interrupted`；第二实例必拒

**验收**：`cd apps\crawler; node --test test/sidecar.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`
**完成判据**：TC-B0-04 / TC-B0-05 / TC-B0-06；**回滚**：不启动 supervisor 即整页只读，删 `src/http` 与 `src/lifecycle.ts`
## Task 3: YAML 子集解析 + 结构校验 + 四模板（B0）

**目的**：语法错给行列、结构错给键路径，四个模板全部可过。**文件**：`apps/crawler/src/recipe/{parse,errors,schema,validate,templates}.ts`、`apps/crawler/test/recipe.test.ts`（全建）
- [x] `parse.ts` 只实现设计子集（空格缩进、`key: value`、行内 `{}`/`[]`、`- ` 列表、`#` 注释、引号与标量），拒绝 `&`/`*`/`!!`/`|`/`>`/`<<`/跨行流式/`---` 多文档；语法错给 `line ≥ 1` 与 `column`，重复键指向第二次出现（S-09）
- [x] `schema.ts` 逐项校验：`id` 小写字母数字连字符、`name` 1–40、`engine ∈ {http,browser}`、`list.url` 含 `{page}`/`{cursor}`、`fields ≥1` 且 `from ∈ {css,xpath,jsonld,api}`、`normalize.target` 七型、`rate.concurrency ≤ 2`、`rate.delayMs ≥ 300`（S-10）
- [x] `errors.ts` 统一 `{code:'E_RECIPE_INVALID', keyPath}`、不回上游解析器原文；`templates.ts` 给 `generic-list` / `json-api` / `jsonld-page` / `cursor-list` 四份可通过模板（S-11、S-12）
- [x] `recipe.test.ts` 断言名 `valid recipe passes both layers` / `E_RECIPE_INVALID` / `fields.title.selector` / `multi document rejected` / `rate limits` / `duplicate key` / `name length bounds`，多文档理由只一条

**验收**：`cd apps\crawler; node --test test/recipe.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B0-07 / TC-B0-08 / TC-B0-09 / TC-B0-10；**回滚**：`recipe` 目录整体摘除，校验先只在测试内跑
## Task 4: 协议包 8 个抓取码 + `pnpm gen`（B0）

**目的**：八个新码 3001–3008 进协议包且生成物一并入库，干跑失败不新增码。**文件**：`packages/protocol/src/errors.json`（改）、`src/generated/errors.generated.ts`（生成）、`test/errors.test.ts`（改）
- [x] `errors.json` 追加 `E_SOURCE_EXISTS` 3001 / `E_SOURCE_STALE` 3002 / `E_RECIPE_INVALID` 3003 / `E_SIDECAR_DOWN` 3004 / `E_PROVIDER_AUTH` 3005 / `E_QUOTA_EXCEEDED` 3006 / `E_JOB_NOT_FOUND` 3007 / `E_UNSUPPORTED` 3008，旧 19 键不改名不删（S-13）
- [x] `errors.test.ts` 的 `REQUIRED` 扩 8 键，新增断言名 `code unique`（27 键数值两两不同）、`legacy keys intact`（1001/2001/9000 抽样）、`validate failure is not an error code`（不出现 `E_VALIDATE_FAILED` 类码，S-14）；键总数 `node -e "console.log(Object.keys(require('./packages/protocol/src/errors.json')).length)"` → `27`
- [x] 跑 `pnpm gen` 并提交生成物；`.gitignore` 不加任何 `generated` 规则

**验收**：`cd d:\Seed\video-keeper; pnpm gen; $LASTEXITCODE` → `0`；`git status --porcelain packages/protocol/src/generated/errors.generated.ts` 为空；`cd packages\protocol; node --test test/errors.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B0-11 / TC-B0-12 / TC-B0-13；**回滚**：`git checkout -- packages/protocol`（含生成物），回 19 键
## Task 5: 配方 CRUD 与版本（两种 409）（B1）

**目的**：新建 `version = 1`、保存 `version + 1`、重复 id 与落后 `baseVersion` 各回一种 409，删除不级联。**文件**：`apps/crawler/src/http/routes/sources.ts`、`apps/crawler/test/sources.test.ts`（建）
- [x] `POST /sources` 存规范化 `recipe_json`、回 `{id, version: 1}`；`GET /sources` 项含 `id`/`name`/`engine`/`enabled`/`match`/`version`；重复 id 归一后比，回 `409 E_SOURCE_EXISTS` 且原行不变（S-15、S-16）
- [x] `PUT /sources/:id` 先比后写：`baseVersion` 缺失或落后都回 `409 E_SOURCE_STALE`，非数字回 400，成功 `version + 1`（S-17）
- [x] `DELETE` 不动 `crawl_job`/`crawl_result` 行数；`PUT` 改 `id` 回 4xx；`enabled=false` 只从 `?enabled=1` 查询消失（S-18）
- [x] `sources.test.ts` 断言名 `save bumps version to 2` / `delete keeps results`，两种 409 各一例

**验收**：`cd apps\crawler; node --test test/sources.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B1-01 / TC-B1-02 / TC-B1-03 / TC-B1-04；**回滚**：删 `routes/sources.ts` 与挂载行，回「无配方接口」
## Task 6: 干跑 + `draftId` 池（B1）

**目的**：干跑六字段、样本 ≤5、不落库，结论 10 分钟内可复用。**文件**：`apps/crawler/src/http/routes/validate.ts`、`src/draft/store.ts`、`src/engine/runner.ts`、`apps/crawler/test/validate.test.ts`（建）
- [x] `validate.ts` 回 `{ok, itemCount, samples, selectorErrors, fieldErrors, recipeErrors, draftId}`；抓 8 条时 `itemCount = 8`、`samples.length = 5`，样本只含 `title`/`year`，通过时两个错误数组是 `[]`（S-19）
- [x] `draft/store.ts` 只用进程内 `Map<draftId,{sourceId,url,recipeVersion,at}>`，不落 `crawl_meta`；干跑前后三表行数差 0（S-20）
- [x] `runner.ts` 支持注入超时（15 秒）；`itemCount = 0` 或选择器全空 → `ok:false` + `selectorErrors`；`engine: browser` → `415 E_UNSUPPORTED` 且不落库（S-21）
- [x] `validate.test.ts` 断言名 `validate writes nothing` / `samples <= 5` / `zero items is invalid` / `browser engine unsupported`

**验收**：`cd apps\crawler; node --test test/validate.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B1-05 / TC-B1-06 / TC-B1-07；**回滚**：删 `/sources/validate` 挂载与 `draft/store.ts`，结论只在内存不残留
## Task 7: 任务创建与执行（幂等、快照、检查点、并发 2、连续失败 5）（B1）

**目的**：同 `sourceId + url` 只 1 行、带 `draftId` 才建、断点续跑不重抓、失败不终止任务。**文件**：`apps/crawler/src/http/routes/jobs.ts`、`src/job/{checkpoint,scheduler}.ts`、`apps/crawler/test/{jobs-create,jobs-run}.test.ts`（建）
- [x] `POST /jobs` 在 `queued`/`running` 期回同一 `id`、落 `source_version` 快照；缺/过期/错配 `draftId` 一律 `422` 且 `crawl_job` 0 行；入口只收 `http`/`https`，成功后 `subtitle_job` 行数 0（S-22、S-23、S-24、S-25）
- [x] `checkpoint.ts` 写 `{nextPage,cursor,processedUrls[]}`，`resume` 从游标续跑，10 页任务总请求恰 10，末页暂停恢复只补末页（S-26）
- [x] `scheduler.ts` 全局并发峰值 ≤2、同域同时进行恒 1、相邻间隔 ≥ `delayMs`（注入时钟）；导出 `CONSECUTIVE_FAILURE_LIMIT = 5`，第 5 条转 `paused` 且 `error` 含「连续失败 5 次」，任一条成功清零（S-27、S-28）
- [x] 断言名 `idempotent create returns same id` / `draft expired returns 422` / `rejects non-http url` / `recreate after done` / `draft window boundary` / `resume continues from checkpoint` / `pauses after 5 consecutive failures` / `concurrency never exceeds 2` / `single failure does not abort`

**验收**：`cd apps\crawler; node --test test/jobs-create.test.ts; $LASTEXITCODE` → `0`；`node --test test/jobs-run.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B1-08 / TC-B1-09 / TC-B1-10 / TC-B1-11 / TC-B1-12 / TC-B1-13 / TC-B1-14 / TC-B1-15；**回滚**：停 supervisor，`running` 由下次启动转 `interrupted`，任务表保留
## Task 8: 控制动作 + `decideOnQuit` + supervisor 退出三选一（B1）

**目的**：四个控制动作状态正确、`cancel` 保留结果、退出三选一各写各的状态、崩溃退避 3 次。**文件**：`apps/crawler/src/job/state.ts`、`src/http/routes/jobs.ts`（改）、`apps/pc/src/main/crawler/supervisor.ts`（建）、`apps/crawler/test/jobs-control.test.ts`（建）
- [x] `state.ts`：`pause→paused`、`resume→running`、`cancel→canceled`、`retry` 只接受 `failed`/`interrupted`（对 `done` 回 4xx）；`cancel` 前后 `crawl_result` 行数不变（S-29）
- [x] `pause-all` 后 `running = 0` 且 `queued` 一并暂停；`decideOnQuit` 纯函数，`pause` 落 `paused`、`interrupt` 落 `interrupted`（S-31）
- [x] `supervisor.ts` 用可注入 `spawn`、读握手行拿 `{port, token}`、`request()` 拼 `Authorization`、未启动抛 `E_SIDECAR_DOWN`；`stop(choice)` 走 pause-all + `/shutdown`，超时 `taskkill /T /F`；到 3 次不再 spawn（R-36）
- [x] `jobs-control.test.ts` 断言名 `cancel keeps results` / `pause all leaves zero running` / `pause-and-exit writes paused` / `no fake done`

**验收**：`cd apps\crawler; node --test test/jobs-control.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B1-16 / TC-B1-17 / TC-B1-18；**回滚**：supervisor 不接线，控制接口单独下线
## Task 9: 匹配与置信度（B2）

**目的**：唯一命中才 `matched`、`confidence` 落 0–1、没匹配不记失败。**文件**：`apps/crawler/src/match/match.ts`、`apps/crawler/test/match.test.ts`（建）
- [x] 综合分 `1.0×标题 + 0.3×年份 + 0.2×季集` 除以 1.5 归一；标题命中集恰好 1 个才 `matched` 并写 `matched_ip_id`，0 个或多个保持 `pending`（S-32）
- [x] 匹配阶段 `confirmed` 恒 0；抓取失败只写 `crawl_job.state/error`，`match_status` 不出现 `failed`（S-33）
- [x] 门槛整数化 `Math.round(confidence*100) >= 80`；`confidence` 为 `NULL` 不判 `matched` 不崩；标题一致年份差 1 → `0.667`（S-34）
- [x] `match.test.ts` 断言名 `unique hit becomes matched` / `no match stays pending` / `confidence thresholds`（0.79 与 0.80 两点）

**验收**：`cd apps\crawler; node --test test/match.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B2-01 / TC-B2-02 / TC-B2-03；**回滚**：匹配不接线时结果留 `pending`，删 `match/`
## Task 10: 待确认 / 批量确认（B2）

**目的**：单条确认进 `confirmed`、忽略进 `rejected`、批量低置信整批 `422`、确认不动 `library_ip`。**文件**：`apps/crawler/src/http/routes/results.ts`、`apps/crawler/test/confirm.test.ts`（建）
- [x] `POST /results/:id/confirm|reject` 只改 `match_status` 与 `matched_ip_id`（忽略时清空），重复确认幂等；确认前后 `library_ip` 的 `(id,title,year,updated_at)` 与 `dataVersion:library` 全等（S-35）
- [x] `POST /results/confirm` 接口层校验：任一条 `confidence` 为空或 `< 0.8` 即整批 `422` 且零写入；全 0.80 通过（S-36）
- [x] `GET /results` 默认只返 `pending + matched`；详情「将覆盖字段」只含 `title` 与 `year`，不出现「简介」（S-37）
- [x] `confirm.test.ts` 断言名 `single confirm sets confirmed` / `batch rejects low confidence` / `batch all above threshold` / `confirm does not touch library_ip`

**验收**：`cd apps\crawler; node --test test/confirm.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B2-04 / TC-B2-05 / TC-B2-06 / TC-B2-07；**回滚**：结果只回 `pending`（`revert`），不删行
## Task 11: `merge.ts` + `mergeOverride` 重放 + `bind.ts` 跳过已绑字幕（B2）

**目的**：合并只写 `title`/`year`、`dataVersion` 只增、失败回退 `pending`、标题不被重算覆盖。**文件**：`apps/pc/src/main/library/merge.ts`（建）、`src/main/library/bind.ts`（改）、`apps/pc/test/crawler-merge.test.ts`（建）
- [x] `mergeConfirmed()` 单事务：`UPDATE library_ip SET title/year` → 写 `library_meta['mergeOverride:<ipId>']` → 事务内调 `buildShards(libraryDb, root, { deviceId:'local-pc', now, write })`（S-38）
- [x] 写分片抛错则 `ROLLBACK`、`dataVersion` 不前移、`title` 不变，返回 `{ok:false, reason:'分片写入失败：…'}` 并通知 sidecar 把结果回 `pending`（S-39）
- [x] `reapplyMergeOverrides(db)` 在每次 `bindAll` 之后执行；`bind.ts` 跳过已绑字幕（不再标 `orphan`）；同内容二次合并 `changed:false`、`dataVersion` 不涨、`library.json` 字节不变（S-41、S-50）
- [x] `crawler-merge.test.ts` 断言名 `merge updates title only` / `dataVersion +1` / `failed merge rolls status back` / `idempotent merge keeps version` / `only confirmed reach shards`（注入 `write` 抛错构造失败）

**验收**：`cd apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B2-08 / TC-B2-09 / TC-B2-11；**回滚**：摘 `mergeConfirmed` 调用与 `reapplyMergeOverrides`，`bind.ts` 回原状，分片按 `dataVersion` 回退
## Task 12: 主进程 `/api/crawler/*` 转发（B2）

**目的**：页面只打 7311、主进程带 token 转发、sidecar 未起回 `503 E_SIDECAR_DOWN` 而不是「0 个任务」。**文件**：`apps/pc/src/main/server/routes/crawler.ts`（建）、`routes/index.ts`（改）、`src/main/index.ts`（改）、`src/preload/index.ts`（改）
- [x] `routes/crawler.ts` 提供 `overview` / `sources*` / `validate` / `jobs*` / `results*` / `merge` / `subtitle-jobs*` / `subtitle-token` / `secrets-status`，鉴权与错误形态沿用 `routes/library.ts`（`subtitle-token` / `secrets-status` 先按「未配置」形态落地，实体存储随 B3 Task 17 的 `secrets.ts` 注入）
- [x] sidecar 未握手时整组回 `503` 且 `error = 'E_SIDECAR_DOWN'`，不返回计数 0；`merge` 先 `GET /results?status=confirmed` 取值再调 `mergeConfirmed`，失败回 `revert to pending`
- [x] `main/index.ts` 在 `startServer` 之后、页面加载之前 `supervisor.start()`；`preload/index.ts` 声明 token 写入与配方导入 IPC

**验收**：`cd apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE` → `0`；`Select-String -Path .\apps\pc\src\main -Include *.ts -Recurse -Pattern 'crawler\.db'` 命中行不含 `DatabaseSync(`
**完成判据**：TC-B2-10（与 Task 11 共用 `test/crawler-merge.test.ts`）；**回滚**：摘 `routes/index.ts` 注册行，页面回资源库页，sidecar 照常跑
## Task 13: provider 接口 + assrt 三方法（B3）

**目的**：上层只认 provider 契约，token 只出现在请求参数，换 provider 不改队列。**文件**：`apps/crawler/src/subtitle/provider.ts`、`src/subtitle/providers/assrt.ts`、`apps/crawler/test/assrt.test.ts`（建）
- [x] `SubtitleProvider` 只含 `needsToken` / `limitPerMin` / `quota` / `languages` / `search` / `detail` / `download`，assrt `limitPerMin = 5`（S-44）
- [x] `assrt.ts` 实装三方法、凭证从构造函数注入；`token=` 只出现在请求参数，返回体与落库行 token 命中 0（S-44）
- [x] `apps/crawler/src` 内 `provider === 'assrt'` 一类分支命中 0，队列不 import `providers/assrt`（S-45）
- [x] `assrt.test.ts`（fake fetch）断言名 `three methods implemented` / `token only in request` / `no provider branch upstream` / `provider declares capabilities`

**验收**：`cd apps\crawler; node --test test/assrt.test.ts; $LASTEXITCODE` → `0`；`Select-String -Path .\apps\crawler\src -Include *.ts -Recurse -Pattern "provider === 'assrt'"` → 0 命中
**完成判据**：TC-B3-04 / TC-B3-05 / TC-B3-06；**回滚**：删 `providers/assrt.ts` 与契约，字幕队列不启用
## Task 14: 入队跳过 + 7 天缓存 + 令牌桶（B3）

**目的**：本地已有字幕即 `skipped` 零请求、缓存 7 天、第 6 次本地拒且余量记在 `crawl_meta`。**文件**：`apps/crawler/src/subtitle/{enqueue,cache,quota}.ts`、`apps/crawler/test/{subtitle-enqueue,quota}.test.ts`（建）
- [x] `enqueue.ts` 三处本地检查（同目录 `*.zh/.chs/.cht.srt`、已绑定 `role='subtitle'`、内嵌轨字段）：命中即 `skipped`、provider 调用 0、`attempts` 保持 0；只有 `.eng.srt` 不跳过（S-42）
- [x] `cache.ts` 键 `searchCache.<sha256(片名|年份)>`，6 天 23 小时命中、7 天 1 小时重查；批量 N 个 IP 建 N 行但仍串行，音频类不入队（S-43）
- [x] `quota.ts` 单桶 5 枚 / 60 秒、并发 1、三类请求共用，第 6 次 `429 E_QUOTA_EXCEEDED` 且 fake fetch 仍 5；余量写 `crawl_meta` 的 `assrt.quota.remaining` / `assrt.quota.resetAt`，`resetAt` 到点回 5（S-46、S-48）
- [x] 断言名 `skipped without provider call` / `no request when local exists` / `cache window seven days` / `quota counts to crawl_meta` / `sixth request rejected` / `window reset restores five` / `30900 keeps attempts`

**验收**：`cd apps\crawler; node --test test/subtitle-enqueue.test.ts; $LASTEXITCODE` → `0`；`node --test test/quota.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B3-01 / TC-B3-02 / TC-B3-03 / TC-B3-07 / TC-B3-08 / TC-B3-10；**回滚**：关闭字幕队列（不挂 `/subtitle-jobs`），已入队行保留
## Task 15: 打分 / 落盘 / ZIP / 物料（B3）

**目的**：40/30/50 三档判绑定，落盘先 `.part` 后 `rename`，物料与绑定形态可机判。**文件**：`apps/crawler/src/subtitle/{score,store,zip,material}.ts`、`apps/crawler/test/{subtitle-score,subtitle-bind}.test.ts`（建）
- [x] `score.ts` 三档相加，`≥60` 绑定、`40–59` 候选、`<40` 丢弃；59.5 按 `<60` 归候选；`bound` 落盘 1 次、`candidate` 落盘 0 次（S-49）
- [x] `store.ts` 写 `<target>.part` 再 `rename`、路径 `media/subtitles/<ipId>/<lang>.<ext>`、`ipId` 白名单 `^[A-Za-z0-9_-]{1,64}$`；下载中途失败不留 0 字节文件；同语种默认不覆盖（S-50、S-52）
- [x] `zip.ts` 只读中央目录、支持 stored/deflate（`zlib.inflateRawSync`），多字幕取与视频同名者，含 `../` 或绝对路径一律拒绝；`lang` 未知按 `und` 兜底或 `no_match`；`material.ts` 写 `library_file`（`kind='subtitle'`、`state='usable'`、`lang` 有值）与 `library_binding(role='subtitle')`，单事务 + `busy_timeout`，`SQLITE_BUSY` 退避 3 次（100ms 起）后才判失败（S-50、S-51）
- [x] 断言名 `score seventy binds once` / `score fifty stays candidate` / `score boundaries` / `subtitle path layout` / `archive picks same name only` / `no overwrite same language`

**验收**：`cd apps\crawler; node --test test/subtitle-score.test.ts; $LASTEXITCODE` → `0`；`node --test test/subtitle-bind.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B3-11 / TC-B3-12 / TC-B3-13 / TC-B3-14 / TC-B3-15 / TC-B3-16；**回滚**：回到「只下载不绑定」，已绑定物料保留
## Task 16: 失败分类与重试（B3）

**目的**：`no_match` 不自动重试、`failed` 退避 3 次停、`auth` 暂停队列、磁盘失败停队列不吞错。**文件**：`apps/crawler/src/subtitle/queue.ts`、`src/subtitle/errors.ts`、`apps/crawler/test/subtitle-fail.test.ts`（建）
- [x] `queue.ts` 两策分开：`no_match` 不进重试队列（推时钟 24 小时 provider 调用不增），手动 `retry` 才 +1 且 `attempts + 1`（S-53）
- [x] 网络/5xx 退避 3 次：`attempts` 到 3 后不再增、`state = failed`；401/403 → `failed` 且整队 `paused`，文案给「去配置 token」（S-54）
- [x] 写文件抛 `ENOSPC` → 该任务 `failed`、`error` 含「磁盘/空间」，同批后续任务不进入 `running`，不记 `no_match`；`attempts = 2` 仍重试、`= 3` 后调度器跳过，成功一次归零（S-55、S-56）
- [x] 断言名 `no auto retry on no_match` / `stops after three attempts` / `auth pauses queue` / `disk failure stops queue` / `retry boundary and resume`

**验收**：`cd apps\crawler; node --test test/subtitle-fail.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B3-17 / TC-B3-18 / TC-B3-19 / TC-B3-20；**回滚**：队列停消费，`subtitle_job` 行与已落盘物料保留
## Task 17: `secrets.ts` + token 抽屉 IPC（B3）

**目的**：空 token 时字幕能力整体禁用不发请求，token 只进 `secrets.json`。**文件**：`apps/pc/src/main/crawler/secrets.ts`（建）、`src/main/server/routes/crawler.ts`（改）、`src/preload/index.ts`（改）、`apps/crawler/src/http/routes/subtitle-jobs.ts`（建）
- [x] `secrets.ts` 用 `safeStorage` 读写 `secrets.json`，`config.json` 不出现 `token` 键；`secrets-status` 只回「已配置 / 未配置」不回明文（S-47）
- [x] 空 token 时 `POST /subtitle-jobs` 回 `200 {created:0, disabled:true, reason:'provider_not_configured'}`，不发请求、不出 `E_PROVIDER_AUTH`（S-47）
- [x] 真请求 401/403 才出 `E_PROVIDER_AUTH` 并暂停队列；token 不进 logger 输出（S-06、S-54）
- [x] `quota.test.ts` 断言名 `empty token disables provider`

**验收**：`cd apps\crawler; node --test test/quota.test.ts; $LASTEXITCODE` → `0`；`Select-String -Path .\apps\pc\src\main\crawler\secrets.ts -Pattern 'safeStorage'` 命中 ≥ 1
**完成判据**：TC-B3-09；**回滚**：删 `secrets.json` 条目即回禁用态，IPC 下线不影响其它路由
## Task 18: 抓取页四 Tab + 配额条 + 抽屉 + 三态（B4）

**目的**：四 Tab 计数同源、配额条只在字幕 Tab、token 缺失禁用字幕 Tab、余量 0 置灰不弹错。**文件**：`apps/pc/src/renderer/pages/crawler/{index.html,crawler.js}`（建）、`pages/library/index.html`（改）、`apps/pc/test/crawler-pages.test.ts`（建）
- [x] `index.html` 四 Tab（任务 / 待确认 / 字幕 / 配方库）齐、计数用占位符由数据填充；徽标 = 待确认 + 失败（`running` 不计）、0 时隐藏（S-57、S-59）
- [x] `crawler.js` 配额条渲染条件写死 `activeTab === 'subtitles'`，文案含 `remaining` 与 `limitPerMin`；`remaining = 0` 时「重试」「批量补」置灰且不出错误弹层（S-57、S-60）
- [x] `tokenMissing` 为真时字幕 Tab 内容区带 `aria-disabled`、只留「去设置」「暂不补字幕」、请求短路；sidecar 未启动时顶部 danger + 列表禁用且不渲染「0 个任务」（S-58、S-60）
- [x] `crawler-pages.test.ts`（读文件 + `assert.match`，不引 JSDOM）断言名 `four tabs` / `quota bar only on subtitles` / `subtitle tab disabled without token` / `badge excludes running` / `counts share same query` / `zero quota greys buttons` / `sidecar down hides zero count`

**验收**：`cd apps\pc; node --test test/crawler-pages.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B4-01 / TC-B4-02 / TC-B4-03 / TC-B4-04；**回滚**：路由回退到资源库页，sidecar 与服务照常跑
## Task 19: 配方库 Tab（清单 / 900px 抽屉 / 导入 / 试跑）（B4）

**目的**：清单七列一页 20 条倒序、抽屉 900px、导入三类拒绝、结构错保存禁用。**文件**：`apps/pc/src/renderer/pages/recipes/{index.html,recipes.js}`（建）、`src/main/crawler/recipe-file.ts`（建）、`apps/pc/test/recipes-page.test.ts`（建）
- [x] 清单七列（名称/ID、引擎、匹配、状态、版本、更新时间、操作）、一页 20 条按更新时间倒序、搜索只匹配名称与 `id`（S-61）
- [x] 抽屉 `900px`、YAML 区 640px 与解析面板 260px 并排、等宽 + 行号、解析防抖 `300`；语法或结构错时保存按钮带禁用标记且 `aria-describedby` 指向第一条错误；编辑时 `id` 只读；保存 409 抽屉不关（S-61、S-63）
- [x] `recipe-file.ts` 导入先判大小（>256 KB 提示「超过 256 KB」不读内容）、非 UTF-8 提示「不是 UTF-8（可能是 GBK），请另存为 UTF-8」、多文档提示「只允许一个配方」；`id` 冲突只试一次 `-copy`；试跑 15 秒上限给「试跑超时，可换入口或降低页数」；导入后 `crawl_source` 行数不变（S-62、S-64）
- [x] `recipes-page.test.ts` 断言名 `list has seven columns` / `drawer is 900px` / `import rejects oversize` / `import rejects non-utf8` / `save disabled on invalid` / `id readonly when editing` / `copy suffix tried once` / `trial timeout fifteen seconds`

**验收**：`cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` → `0`
**完成判据**：TC-B4-05 / TC-B4-06 / TC-B4-07 / TC-B4-08；**回滚**：路由回退到资源库页，导入只进编辑态不自动保存
## Task 20: 两份 `preview.html` 逐区对照（人工）（B4）

**目的**：两个页面与设计稿逐区一致，差异逐条登记并按 TC ID 命名截图。**文件**：`apps/pc/src/renderer/pages/{crawler,recipes}/*`（只对照，不改设计稿）
- [ ] 对照 `docs/prds/20261220220000_Begin/ui/pc/pages/crawler/preview.html`：四 Tab 布局与计数、配额条两态（4/5 与 0/5）、三个抽屉（任务/结果/字幕候选）底部动作、空态三文案（S-65）
- [ ] 对照 `.../pages/recipes/preview.html`：900px 抽屉、YAML 区与解析面板并排、试跑区位置与文案（S-65）
- [ ] 差异逐条登记（哪一区、差什么、以设计稿为准改哪一行），截图文件名含 TC ID

**验收**：`Test-Path .\docs\prds\20261220220000_Begin\ui\pc\pages\crawler\preview.html` 与 `...\recipes\preview.html` → 均 `True`；人工逐区对照并截图
**完成判据**：TC-B4-09 / TC-B4-10 / TC-B4-11（截图 `TC-B4-09-*.png` / `TC-B4-10-*.png` / `TC-B4-11-*.png`）；**回滚**：只登记不改设计稿，页面按 Task 18/19 的自动化判据回退
## Task 21: 交付门（B4）

**目的**：全量类型检查与全部测试绿、生成物同步、无「跳过」。**文件**：不改代码，只跑门并回填签名
- [x] `pnpm -r typecheck` 覆盖七个包且 exit 0；`pnpm check` 五步（typecheck / gen-dirty / gen / gen-diff / test）无失败、无跳过（S-66）
- [x] 只改 `errors.json` 不跑 `pnpm gen` 时 `gen-diff` 必红（验证一次后恢复），生成物文件头保留「自动生成，勿手改」（S-67）
- [x] 每条用例标题 `P5 ` 开头含 TC ID、同文件唯一；`apps/*/test` 内 `playwright` / `chromium` / `opensubtitles` / `subdl` / `whisper` 命中 0；人工 TC 不写成自动化（S-68）
- [x] 回填本文件头部交付签名与 `pnpm check` 末行原文

**验收**：`cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` → `0` 且末行 `check 全部通过`
**完成判据**：TC-B4-12 / TC-B4-13 / TC-B4-14；**回滚**：门红不回滚代码，按失败步骤逐项修到绿再提交
## 实施进度表

| 批次 | Task | 状态 | 证据命令 |
|---|---|---|---|
| B0 | Task 1 六表四索引 | 已完成 | `cd apps\crawler; node --test test/db.test.ts; $LASTEXITCODE` |
| B0 | Task 2 sidecar 骨架 | 已完成 | `cd apps\crawler; node --test test/sidecar.test.ts; $LASTEXITCODE` |
| B0 | Task 3 配方两层校验 | 已完成 | `cd apps\crawler; node --test test/recipe.test.ts; $LASTEXITCODE` |
| B0 | Task 4 协议包 8 码 | 已完成 | `cd packages\protocol; node --test test/errors.test.ts; $LASTEXITCODE` |
| B1 | Task 5 配方 CRUD | 已完成 | `cd apps\crawler; node --test test/sources.test.ts; $LASTEXITCODE` |
| B1 | Task 6 干跑 + `draftId` | 已完成 | `cd apps\crawler; node --test test/validate.test.ts; $LASTEXITCODE` |
| B1 | Task 7 任务创建与执行 | 已完成 | `cd apps\crawler; node --test test/jobs-create.test.ts; $LASTEXITCODE`；`node --test test/jobs-run.test.ts; $LASTEXITCODE` |
| B1 | Task 8 控制 + supervisor | 已完成 | `cd apps\crawler; node --test test/jobs-control.test.ts; $LASTEXITCODE` |
| B2 | Task 9 匹配与置信度 | 已完成 | `cd apps\crawler; node --test test/match.test.ts; $LASTEXITCODE` |
| B2 | Task 10 待确认 / 批量确认 | 已完成 | `cd apps\crawler; node --test test/confirm.test.ts; $LASTEXITCODE` |
| B2 | Task 11 合并进 `ipinfo` | 已完成 | `cd apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE` |
| B2 | Task 12 `/api/crawler/*` 转发 | 已完成 | `Select-String -Path .\apps\pc\src\main -Include *.ts -Recurse -Pattern 'crawler\.db'` → 不含 `DatabaseSync(` |
| B3 | Task 13 provider + assrt | 已完成 | `cd apps\crawler; node --test test/assrt.test.ts; $LASTEXITCODE` |
| B3 | Task 14 入队 / 缓存 / 令牌桶 | 已完成 | `cd apps\crawler; node --test test/subtitle-enqueue.test.ts; $LASTEXITCODE`；`node --test test/quota.test.ts; $LASTEXITCODE` |
| B3 | Task 15 打分 / 落盘 / ZIP / 物料 | 已完成 | `cd apps\crawler; node --test test/subtitle-score.test.ts; $LASTEXITCODE`；`node --test test/subtitle-bind.test.ts; $LASTEXITCODE` |
| B3 | Task 16 失败分类与重试 | 已完成 | `cd apps\crawler; node --test test/subtitle-fail.test.ts; $LASTEXITCODE` |
| B3 | Task 17 token 与禁用态 | 已完成 | `cd apps\crawler; node --test test/quota.test.ts; $LASTEXITCODE` |
| B4 | Task 18 抓取页四 Tab | 已完成 | `cd apps\pc; node --test test/crawler-pages.test.ts; $LASTEXITCODE` |
| B4 | Task 19 配方库 Tab | 已完成 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` |
| B4 | Task 20 preview 对照 | 待做 | 人工：两份 `preview.html` 逐区对照 + 按 TC ID 截图 |
| B4 | Task 21 交付门 | 已完成 | `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` → 末行 `check 全部通过` |

## 附录 A TC 认领表

| TC | 验收命令 | 实现 / 执行 Task |
|---|---|---|
| TC-B0-01 | `cd apps\crawler; node --test test/db.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-02 | `cd apps\crawler; node --test test/db.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-03 | `cd apps\crawler; node --test test/db.test.ts; $LASTEXITCODE`；`cd apps\pc; node --test test/db.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-04 | `cd apps\crawler; node --test test/sidecar.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-05 | `cd apps\crawler; node --test test/sidecar.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-06 | `cd apps\crawler; node --test test/sidecar.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-07 | `cd apps\crawler; node --test test/recipe.test.ts; $LASTEXITCODE` | Task 3 |
| TC-B0-08 | `cd apps\crawler; node --test test/recipe.test.ts; $LASTEXITCODE` | Task 3 |
| TC-B0-09 | `cd apps\crawler; node --test test/recipe.test.ts; $LASTEXITCODE` | Task 3 |
| TC-B0-10 | `cd apps\crawler; node --test test/recipe.test.ts; $LASTEXITCODE` | Task 3 |
| TC-B0-11 | `cd packages\protocol; node --test test/errors.test.ts; $LASTEXITCODE`；`cd d:\Seed\video-keeper; pnpm gen; $LASTEXITCODE` | Task 4 |
| TC-B0-12 | `cd packages\protocol; node --test test/errors.test.ts; $LASTEXITCODE` | Task 4 |
| TC-B0-13 | `cd packages\protocol; node --test test/errors.test.ts; $LASTEXITCODE` | Task 4 |
| TC-B1-01 | `cd apps\crawler; node --test test/sources.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-02 | `cd apps\crawler; node --test test/sources.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-03 | `cd apps\crawler; node --test test/sources.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-04 | `cd apps\crawler; node --test test/sources.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-05 | `cd apps\crawler; node --test test/validate.test.ts; $LASTEXITCODE` | Task 6 |
| TC-B1-06 | `cd apps\crawler; node --test test/validate.test.ts; $LASTEXITCODE` | Task 6 |
| TC-B1-07 | `cd apps\crawler; node --test test/validate.test.ts; $LASTEXITCODE` | Task 6 |
| TC-B1-08 | `cd apps\crawler; node --test test/jobs-create.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B1-09 | `cd apps\crawler; node --test test/jobs-create.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B1-10 | `cd apps\crawler; node --test test/jobs-create.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B1-11 | `cd apps\crawler; node --test test/jobs-create.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B1-12 | `cd apps\crawler; node --test test/jobs-run.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B1-13 | `cd apps\crawler; node --test test/jobs-run.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B1-14 | `cd apps\crawler; node --test test/jobs-run.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B1-15 | `cd apps\crawler; node --test test/jobs-run.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B1-16 | `cd apps\crawler; node --test test/jobs-control.test.ts; $LASTEXITCODE` | Task 8 |
| TC-B1-17 | `cd apps\crawler; node --test test/jobs-control.test.ts; $LASTEXITCODE` | Task 8 |
| TC-B1-18 | `cd apps\crawler; node --test test/jobs-control.test.ts; $LASTEXITCODE` | Task 8 |
| TC-B2-01 | `cd apps\crawler; node --test test/match.test.ts; $LASTEXITCODE` | Task 9 |
| TC-B2-02 | `cd apps\crawler; node --test test/match.test.ts; $LASTEXITCODE` | Task 9 |
| TC-B2-03 | `cd apps\crawler; node --test test/match.test.ts; $LASTEXITCODE` | Task 9 |
| TC-B2-04 | `cd apps\crawler; node --test test/confirm.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B2-05 | `cd apps\crawler; node --test test/confirm.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B2-06 | `cd apps\crawler; node --test test/confirm.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B2-07 | `cd apps\crawler; node --test test/confirm.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B2-08 | `cd apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE` | Task 11 |
| TC-B2-09 | `cd apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE` | Task 11 |
| TC-B2-10 | `cd apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE`；`Select-String -Path .\apps\pc\src\main -Include *.ts -Recurse -Pattern 'crawler\.db'` | Task 11 / Task 12 |
| TC-B2-11 | `cd apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE` | Task 11 |
| TC-B3-01 | `cd apps\crawler; node --test test/subtitle-enqueue.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B3-02 | `cd apps\crawler; node --test test/subtitle-enqueue.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B3-03 | `cd apps\crawler; node --test test/subtitle-enqueue.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B3-04 | `cd apps\crawler; node --test test/assrt.test.ts; $LASTEXITCODE` | Task 13 |
| TC-B3-05 | `cd apps\crawler; node --test test/assrt.test.ts; $LASTEXITCODE` | Task 13 |
| TC-B3-06 | `cd apps\crawler; node --test test/assrt.test.ts; $LASTEXITCODE` | Task 13 |
| TC-B3-07 | `cd apps\crawler; node --test test/quota.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B3-08 | `cd apps\crawler; node --test test/quota.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B3-09 | `cd apps\crawler; node --test test/quota.test.ts; $LASTEXITCODE` | Task 17 |
| TC-B3-10 | `cd apps\crawler; node --test test/quota.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B3-11 | `cd apps\crawler; node --test test/subtitle-score.test.ts; $LASTEXITCODE` | Task 15 |
| TC-B3-12 | `cd apps\crawler; node --test test/subtitle-score.test.ts; $LASTEXITCODE` | Task 15 |
| TC-B3-13 | `cd apps\crawler; node --test test/subtitle-score.test.ts; $LASTEXITCODE` | Task 15 |
| TC-B3-14 | `cd apps\crawler; node --test test/subtitle-bind.test.ts; $LASTEXITCODE` | Task 15 |
| TC-B3-15 | `cd apps\crawler; node --test test/subtitle-bind.test.ts; $LASTEXITCODE` | Task 15 |
| TC-B3-16 | `cd apps\crawler; node --test test/subtitle-bind.test.ts; $LASTEXITCODE` | Task 15 |
| TC-B3-17 | `cd apps\crawler; node --test test/subtitle-fail.test.ts; $LASTEXITCODE` | Task 16 |
| TC-B3-18 | `cd apps\crawler; node --test test/subtitle-fail.test.ts; $LASTEXITCODE` | Task 16 |
| TC-B3-19 | `cd apps\crawler; node --test test/subtitle-fail.test.ts; $LASTEXITCODE` | Task 16 |
| TC-B3-20 | `cd apps\crawler; node --test test/subtitle-fail.test.ts; $LASTEXITCODE` | Task 16 |
| TC-B4-01 | `cd apps\pc; node --test test/crawler-pages.test.ts; $LASTEXITCODE` | Task 18 |
| TC-B4-02 | `cd apps\pc; node --test test/crawler-pages.test.ts; $LASTEXITCODE` | Task 18 |
| TC-B4-03 | `cd apps\pc; node --test test/crawler-pages.test.ts; $LASTEXITCODE` | Task 18 |
| TC-B4-04 | `cd apps\pc; node --test test/crawler-pages.test.ts; $LASTEXITCODE` | Task 18 |
| TC-B4-05 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 19 |
| TC-B4-06 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 19 |
| TC-B4-07 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 19 |
| TC-B4-08 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 19 |
| TC-B4-09 | 人工：打开两个 preview.html 对照并截图 | Task 20 |
| TC-B4-10 | 人工：打开两个 preview.html 对照并截图 | Task 20 |
| TC-B4-11 | 人工：打开两个 preview.html 对照并截图 | Task 20 |
| TC-B4-12 | `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` | Task 21 |
| TC-B4-13 | `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` | Task 21 |
| TC-B4-14 | `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` | Task 21 |

复算（差集必须为空）：

```powershell
cd d:\Seed\video-keeper\docs\prds\20261224080625-p5-crawler-subtitle
(Select-String -Path .\plan.md -Pattern '^\| TC-').Count        # 认领行数
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count    # 用例总数
Compare-Object (Select-String -Path .\testcase.md -Pattern '^\| TC-[A-Z0-9-]+' | ForEach-Object { $_.Matches[0].Value -replace '^\| ','' }) (Select-String -Path .\plan.md -Pattern '^\| TC-[A-Z0-9-]+' | ForEach-Object { $_.Matches[0].Value -replace '^\| ','' })
```

结果：认领行数 `76`，用例总数 `76`，`Compare-Object` 输出 `0` 行（差集为空）。
