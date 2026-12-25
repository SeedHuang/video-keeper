# P5 抓取与字幕 — 技术设计（spec）

> **被本 PRD 修订**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md`（去置信度：Q-6/Q-7/Q-8；本文件正文不改写，仅增本指向）
> **状态**：草案（待评审）｜**创建**：2026-12-24｜**设计档**：全量｜**N=3**
> **来源 PRD**：`docs/prds/20261224080625-p5-crawler-subtitle/index.md`（已定稿，commit `aaf969c`；Q-1..Q-6 全裁 A）
> **Testcase**：`docs/prds/20261224080625-p5-crawler-subtitle/testcase.md`（76 TC / 72 R / V-1..V-22 全覆盖）
> **适用范围**：仓库 `d:\Seed\video-keeper`（分支 `master`）；`apps/crawler`（sidecar 全部）、`apps/pc/src/main/{db,library,crawler,server,renderer}` 与 `apps/pc/src/renderer/pages/{crawler,recipes}`、`packages/protocol` 的抓取错误码；不含 `apps/android`、`docs/prds/20261220220000_Begin/**` 设计稿改动
> **回答目标**：P5 要做到「干跑可验、确认后进 `ipinfo`、配额可复跑」，各接口/表/进程/页面如何落到本仓现有代码上，按什么批次做，用什么命令机判
> **不适用**：资源库扫描与分片算法（P3，本轮只调用）、双端同步协议（P4）、Android 播放与浏览（P6）、设置页七组与诊断包（P7）、Playwright/Chromium 与 `browser` 引擎实装、OpenSubtitles / SubDL / Whisper、ASS 特效与内嵌字幕提取、真实影视站配方
> **退回重做记录**：无
> **交付签名**：spec｜技术设计席｜正文基线 `aaf969c`｜证据 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`（exit 0，B4 交付实跑回填）

---

## 1 现状与约束

只记支撑本设计的仓内事实（每条带锚），背景与根因见 PRD §1.4，不复述。

| # | 事实 | 锚（path:line + 原文子串） | 对设计的约束 |
|---|---|---|---|
| 1 | `crawler.db` 迁移链只有 v1，v1 只建 `meta` | `apps/pc/src/main/db/migrations/crawler.ts:5`「  target: 1,」 | B0 改 `target: 2` 并加 `steps[2]`，六表只能在 v2 脚本里 |
| 2 | v1 迁移体是 `BASE_META` | `apps/pc/src/main/db/migrations/crawler.ts:6`「  steps: { 1: BASE_META }」；`apps/pc/src/main/db/migrations/base.ts:9`「CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);」 | v2 不得删 `meta`；`crawl_meta` 是另一张表 |
| 3 | 迁移器每次启动重跑 v1，再按 `user_version` 递进 | `apps/pc/src/main/db/migrate.ts:55`「      let version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version」 | 六表 DDL 必须全 `IF NOT EXISTS`，二次启动不抖动 |
| 4 | 非新库迁移前备份 | `apps/pc/src/main/db/migrate.ts:64`「          if (!isNew) backupDatabase(root, file, version)」 | v1→v2 会留一份 `backup/crawler.db-v1-*.db`，无额外代码 |
| 5 | 迁移前开 WAL | `apps/pc/src/main/db/migrate.ts:51`「      db.exec('PRAGMA journal_mode = WAL;')」 | 主进程与 sidecar 同库双写靠 WAL，sidecar 另加 `busy_timeout=5000` |
| 6 | 四库固定清单含 `crawler.db` | `apps/pc/src/main/db/paths.ts:5`「export const DB_FILES = ['user.db', 'sync.db', 'library.db', 'crawler.db'] as const」 | 不新建第二个库文件；测试断言「四库」不变 |
| 7 | 链注册表按文件名分发 | `apps/pc/src/main/db/migrations/index.ts:14`「  'crawler.db': CRAWLER_CHAIN,」 | 只改 `CRAWLER_CHAIN`，不动注册表 |
| 8 | crawler 包零运行时依赖 | `apps/crawler/package.json:6`「  "devDependencies": {」；`apps/crawler/src/index.ts:1`「export const CRAWLER_ENTRY = 'crawler-entry'」 | YAML/ZIP/HTTP 全部用 `node:*` 自研；不引第三方 |
| 9 | `library_ip` 七列，元数据只有两列 | `apps/pc/src/main/db/migrations/library.ts:25`「  title        TEXT NOT NULL,」、`:26`「  year         INTEGER,」 | 合并只写这两列，不加列（TC-B2-08 判列数仍 7） |
| 10 | 分片 `ip_node` 只取四列 | `apps/pc/src/main/library/shards.ts:44`「  const ipNode = db.prepare('SELECT id, kind, title, year FROM library_ip ORDER BY id').all()」 | 分片 payload 结构不改 |
| 11 | 内容哈希相同即早退 | `apps/pc/src/main/library/shards.ts:88`「  if (previousHash === hash) {」 | 「同内容二次合并不涨版本」由现有逻辑保证，合并侧不得绕过 |
| 12 | `dataVersion` 键名既有 | `apps/pc/src/main/library/shards.ts:146`「  setMetaValue(db, \`dataVersion:library\`, String(version))」 | 合并只复用该键，不新造 |
| 13 | 分片写入可注入 | `apps/pc/src/main/library/shards.ts:39`「  write?: (path: string, value: unknown) => void」 | 合并失败回退的用例靠注入 `write` 抛错构造 |
| 14 | `bindAll` 每次重算标题，且把非同目录字幕标 `orphan` | `apps/pc/src/main/library/bind.ts:41`「     ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year, updated_at = excluded.updated_at\`,」；`:98`「      if (row.kind !== 'subtitle') continue」；`:113`「          setState.run('orphan', now, row.id)」 | **必须改**：合并写回的 `title` 会被重算覆盖；落到 `media/subtitles/<ipId>/` 的字幕会成孤儿 —— 见 §3.4、S-38、S-50 |
| 15 | 主进程启动顺序：建库 → 起 7311 → 扫描/绑定/分片 | `apps/pc/src/main/index.ts:55`「    ensureDatabases(root)」、`:61`「      port: 7311,」、`:80`「      buildShards(libraryDb, mediaRoot, { deviceId: 'local-pc', now: Date.now() })」 | supervisor 插在 7311 起服之后、页面加载之前 |
| 16 | 主进程已有 IPC 范式 | `apps/pc/src/main/index.ts:30`「  ipcMain.handle('file:pickRecipeFile', async () => {」；`apps/pc/src/preload/index.ts:2`「  file: { pickRecipeFile(): Promise<string | null> }」 | 配方导入与 token 写入走同一形态的 IPC |
| 17 | 主进程 HTTP 只绑 loopback | `apps/pc/src/main/server/index.ts:25`「      await app.listen({ host: '127.0.0.1', port: opts.port })」 | sidecar 复用同一绑定口径 |
| 18 | `PCSettings` 六键，写入拒未知键 | `apps/pc/src/main/config/settings.ts:8`「export interface PCSettings {」；`:162`「          throw new ConfigError('E_PATH_NOT_ALLOWED', \`未知配置项 ${k}\`, \`unknown_key:${k}\`)」 | token 不能进 `config.json`，只能单独 `secrets.json` |
| 19 | 页面是纯 HTML + 原生 JS，直连 7311 并带 `x-keeper-token` | `apps/pc/src/renderer/pages/library/library.js:1`「const BASE = 'http://127.0.0.1:7311'」、`:2`「const token = localStorage.getItem('keeper.token') ?? ''」 | 新页面沿用同一范式；页面只打 7311，不碰 sidecar 端口 |
| 20 | 侧栏已有「抓取（P5）」占位 | `apps/pc/src/renderer/pages/library/index.html:47`「        <a href=\"#\" aria-disabled=\"true\">抓取（P5）</a>」 | 新页落成后把该占位改为实链接 |
| 21 | 页面断言范式 = 读文件 + `assert.match` | `apps/pc/test/pages.test.ts:7`「const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')」 | 两个页面测试不引 JSDOM（pc 包无 DOM 依赖） |
| 22 | 测试入口是 `node --test` 直跑 `.ts` | `apps/pc/package.json:18`「    \"test\": \"node --test\"」；`apps/crawler/package.json:11`「    \"test\": \"node --test\"」 | 单测用 `node:sqlite` 的 `DatabaseSync`，不调外部 CLI |
| 23 | pc 的 typecheck 含测试目录 | `apps/pc/tsconfig.json:3`「  \"include\": [\"src\", \"test\"]」 | 新测试文件进 typecheck，签名必须显式 |
| 24 | 协议包现有 19 键、无抓取码 | `packages/protocol/src/errors.json:20`「  \"E_INTERNAL\": { \"code\": 9000, \"message\": \"内部错误\" }」；`packages/protocol/test/errors.test.ts:13`「  assert.ok(keys.length >= 16, \`只有 ${keys.length} 条\`)」 | 补 8 键后总数 27，旧断言仍过 |
| 25 | 错误码有生成物，改了必须重生成 | `tools/gen/src/index.ts:12`「const ERRORS_SRC = 'packages/protocol/src/errors.json'」、`:15`「const ERRORS_TS = 'packages/protocol/src/generated/errors.generated.ts'」 | 改 `errors.json` 后 `pnpm gen` 并提交生成物 |
| 26 | check 五步 + 末行常量 | `tools/dev/src/check.mjs:13`「  { name: 'gen-diff', cmd: 'git', args: ['diff', '--exit-code', '--', ...GENERATED_DIRS], needsTrackedGenerated: true },」、`:35`「  console.log('check 全部通过')」 | 交付门只认这一步的末行与退出码 |
| 27 | 语言后缀表在 P3 已定 | `apps/pc/src/main/library/identity.ts:36`「const LANG_TOKENS = ['zh', 'chs', 'cht', 'en', 'ja', 'und']」 | 「已有中文字幕」= `zh` / `chs` / `cht` 三值，复用此表 |
| 28 | 测试 ID 与 P3/P4 重名 | `apps/crawler/test/smoke.test.ts:5`「test('TC-B0-03 crawler 包可被类型检查与测试加载', () => {」 | 用例标题以 `P5 ` 开头，检索一律「文件 + ID」双条件 |

**由 §1 反推出的三条硬约束**（缺任一条设计不成立）：① `crawler.db` 单写者只能是 sidecar（第 1–7 条：迁移器在主进程手里，但运行期只有 sidecar 打开它）；② 合并必须与 `bindAll` 共存（第 14 条：`title` 会被重算覆盖、字幕会被标孤儿）；③ 零依赖（第 8 条：YAML 解析、ZIP 读取、HTTP 服务全部自研）。

## 2 R 承接表

> R 编号、需求一句话与 testcase §1 完全同号同义；承接 TC 由 testcase §3.0 总览表反查（单行 ≤3 条）。落点里「待建」= P5 新建，「已存在，改」= 本轮必须改该文件。

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | `crawler.db` 升到 v2，一次建六张业务表 | TC-B0-01 | `apps/pc/src/main/db/migrations/crawler.ts`（已存在，改 `target: 2` + `steps[2]`） |
| R-02 | 六表列名与类型照设计 DDL；三个状态列值域可机判 | TC-B0-01、TC-B0-02 | 同上 `steps[2]`（`CHECK` 约束） |
| R-03 | 四条索引 `idx_job_state` / `idx_result_job` / `idx_sjob_state` / `idx_sres_job` | TC-B0-02 | 同上 |
| R-04 | `crawl_meta` 键值表承载 schema 与配额键，不另建配额表 | TC-B0-03 | 同上 + `apps/crawler/src/db/meta.ts`（待建） |
| R-05 | 空库可建、二次幂等、v1 升 v2 保留旧行 | TC-B0-03 | `apps/crawler/test/db.test.ts`（待建）；`migrate.ts` 不改 |
| R-06 | sidecar 只绑 `127.0.0.1` | TC-B0-04 | `apps/crawler/src/http/server.ts`（待建） |
| R-07 | 每启动一次性 token，缺失/错误 401，token 只在主进程内存 | TC-B0-04、TC-B0-05 | `apps/crawler/src/http/auth.ts`（待建）+ `apps/pc/src/main/crawler/supervisor.ts`（待建） |
| R-08 | `GET /health` 返存活与版本 | TC-B0-04 | `apps/crawler/src/http/routes/health.ts`（待建） |
| R-09 | 启动把残留 `running` 置 `interrupted` | TC-B0-06 | `apps/crawler/src/db/recover.ts`（待建） |
| R-10 | `port=0`、单实例、`POST /shutdown` 最多等 5 秒、超时杀进程树 | TC-B0-06 | `apps/crawler/src/lifecycle.ts`（待建）+ `supervisor.ts` |
| R-11 | 校验两层：YAML 解析 + 结构校验，两层都过才保存 | TC-B0-07 | `apps/crawler/src/recipe/{parse,validate}.ts`（待建） |
| R-12 | 语法错给行号/列号，结构错给键路径 | TC-B0-08、TC-B0-10 | `apps/crawler/src/recipe/errors.ts`（待建） |
| R-13 | 必填项与枚举（`id` / `name` / `engine` / `list` / `fields` / `normalize.target`） | TC-B0-07、TC-B0-08 | `apps/crawler/src/recipe/schema.ts`（待建） |
| R-14 | `rate.concurrency ≤ 2`、`delayMs ≥ 300` | TC-B0-09 | 同上 |
| R-15 | 多文档 YAML 拒绝；`browser` 结构层合法 | TC-B0-09、TC-B0-10 | `apps/crawler/src/recipe/parse.ts`（待建） |
| R-16 | 8 个抓取/不支持码进协议包（3001–3008） | TC-B0-11、TC-B0-13 | `packages/protocol/src/errors.json`（已存在，改）+ 生成物 |
| R-17 | 新码数值段不冲突、旧 19 键不改不删 | TC-B0-12 | 同上 + `packages/protocol/test/errors.test.ts`（已存在，改） |
| R-18 | 干跑失败不是错误码，走 `ok:false` | TC-B0-13 | `apps/crawler/src/http/routes/validate.ts`（待建） |
| R-19 | 新建配方 `version = 1`，重复 `id` 409 | TC-B1-01、TC-B1-02 | `apps/crawler/src/http/routes/sources.ts`（待建） |
| R-20 | 保存必须带 `baseVersion`，落后 409，成功 `version + 1` | TC-B1-01、TC-B1-03 | 同上 |
| R-21 | 删除不级联，运行中任务用快照跑完 | TC-B1-04 | 同上 |
| R-22 | 编辑时 `id` 只读；停用只影响新建下拉 | TC-B1-04 | 同上 + `apps/pc/src/renderer/pages/recipes/recipes.js`（待建） |
| R-23 | 干跑响应六字段、样本 ≤5 且只含标题/年份 | TC-B1-05 | `apps/crawler/src/http/routes/validate.ts`（待建） |
| R-24 | 干跑不落库 | TC-B1-06 | 同上 |
| R-25 | 0 条判失败并给 `selectorErrors` | TC-B1-07 | 同上 + `apps/crawler/src/engine/runner.ts`（待建） |
| R-26 | 15 秒超时中止；`browser` 干跑 415 `E_UNSUPPORTED` | TC-B1-07 | 同上 |
| R-27 | `POST /jobs` 幂等（同 `sourceId + url`） | TC-B1-08、TC-B1-11 | `apps/crawler/src/http/routes/jobs.ts`（待建） |
| R-28 | `POST /jobs` 必须带 10 分钟内 `draftId`，否则 422 | TC-B1-09 | `apps/crawler/src/draft/store.ts`（待建） |
| R-29 | 任务写 `recipe_json` + `version` 快照 | TC-B1-08、TC-B1-11 | `apps/crawler/src/http/routes/jobs.ts`（待建） |
| R-30 | 入口只收 `http`/`https`；新建抓取不触发字幕任务 | TC-B1-10 | 同上 |
| R-31 | 分页游标落 `checkpoint_json`，`resume` 不重抓 | TC-B1-12、TC-B1-15 | `apps/crawler/src/job/checkpoint.ts`（待建） |
| R-32 | 并发 ≤2、同域串行、`delayMs` 生效 | TC-B1-14 | `apps/crawler/src/job/scheduler.ts`（待建） |
| R-33 | 单条失败不终止；连续 5 条失败自动 `paused` | TC-B1-13、TC-B1-15 | 同上 |
| R-34 | 四个控制动作；`retry` 只对 `failed`/`interrupted`；`cancel` 保留结果 | TC-B1-16、TC-B1-17 | `apps/crawler/src/http/routes/jobs.ts` + `job/state.ts`（待建） |
| R-35 | `pause-all` 后 `running = 0`；`paused` 不计未完成 | TC-B1-18 | `apps/crawler/src/job/state.ts`（待建） |
| R-36 | 退出三选一；崩溃退避 3 次；Windows `taskkill /T /F` | TC-B1-17、TC-B1-18 | `apps/crawler/src/lifecycle.ts`（待建）+ `supervisor.ts` |
| R-37 | 唯一命中 → `matched` 并写 `matched_ip_id`；否则 `pending` | TC-B2-01 | `apps/crawler/src/match/match.ts`（待建） |
| R-38 | `confidence` 存 0–1 | TC-B2-03 | 同上 |
| R-39 | 综合分 = 标题 1.0 + 年份 0.3 + 季集 0.2，归一后 <0.8 为低置信 | TC-B2-01、TC-B2-03 | 同上 |
| R-40 | 「没匹配到」与「抓取失败」两种状态 | TC-B2-02 | 同上 |
| R-41 | 单条确认 → `confirmed`，忽略 → `rejected`，都不改 `library_ip` | TC-B2-04 | `apps/crawler/src/http/routes/results.ts`（待建） |
| R-42 | 批量确认门槛 ≥0.8，接口层校验，整批 422 | TC-B2-05、TC-B2-07 | 同上 + `apps/pc/src/renderer/pages/crawler/crawler.js`（待建） |
| R-43 | 确认只改 `match_status` | TC-B2-06 | `apps/crawler/src/http/routes/results.ts`（待建） |
| R-44 | 默认筛选 `pending + matched`；确认前列出将覆盖字段 | TC-B2-07 | 同上 + `crawler.js` |
| R-45 | 合并只覆盖 `library_ip.title` / `year` | TC-B2-08 | `apps/pc/src/main/library/merge.ts`（待建） |
| R-46 | 合并触发分片重建，`dataVersion` 只增，同内容不涨 | TC-B2-08、TC-B2-11 | 同上 + `library/shards.ts`（已存在，不改） |
| R-47 | 合并失败回退 `pending` 并保留原因 | TC-B2-09 | `apps/pc/src/main/library/merge.ts`（待建） |
| R-48 | 只有 `confirmed` 能进分片；主进程不直连 `crawler.db` | TC-B2-10 | 同上 + `apps/pc/src/main/server/routes/crawler.ts`（待建） |
| R-49 | 入队前看本地三处，命中即 `skipped` 零请求 | TC-B3-01、TC-B3-02 | `apps/crawler/src/subtitle/enqueue.ts`（待建） |
| R-50 | 「片名 + 年份」搜索结果缓存 7 天 | TC-B3-03 | `apps/crawler/src/subtitle/cache.ts`（待建） |
| R-51 | 入队三形态；批量仍逐条限速；只补视频 | TC-B3-03 | `apps/crawler/src/subtitle/enqueue.ts`（待建） |
| R-52 | provider 只暴露 `search`/`detail`/`download`，上层无分支 | TC-B3-04、TC-B3-05 | `apps/crawler/src/subtitle/provider.ts` + `providers/assrt.ts`（待建） |
| R-53 | 凭证封装在 provider 内，provider 自声明能力 | TC-B3-06 | 同上 |
| R-54 | 5 次/分钟单令牌桶、并发 1、第 6 次拒 | TC-B3-07、TC-B3-08 | `apps/crawler/src/subtitle/quota.ts`（待建） |
| R-55 | 余量写 `crawl_meta`，重启接着算 | TC-B3-07、TC-B3-10 | 同上 |
| R-56 | `30900` 回 `queued`、`attempts` 不变、不计失败 | TC-B3-10 | `apps/crawler/src/subtitle/errors.ts`（待建） |
| R-57 | 空 token 整体禁用不发请求；token 存 `secrets.json` 加密 | TC-B3-09 | `apps/pc/src/main/crawler/secrets.ts`（待建）+ `server/routes/crawler.ts` |
| R-58 | 打分 40 / 30 / 50 三档相加 | TC-B3-11、TC-B3-13 | `apps/crawler/src/subtitle/score.ts`（待建） |
| R-59 | ≥60 绑定、40–59 候选、<40 丢弃 | TC-B3-11、TC-B3-12、TC-B3-13 | 同上 |
| R-60 | 落盘 `media/subtitles/<ipId>/<lang>.<ext>`，压缩包只取同名 | TC-B3-14、TC-B3-15 | `apps/crawler/src/subtitle/store.ts` + `zip.ts`（待建） |
| R-61 | `material`（`lang` 有值、`duration_ms` 空）+ `material_binding(role='subtitle')` | TC-B3-14、TC-B3-16 | `apps/crawler/src/subtitle/material.ts`（待建） |
| R-62 | `no_match` 不自动重试 | TC-B3-17、TC-B3-20 | `apps/crawler/src/subtitle/queue.ts`（待建） |
| R-63 | `failed` 退避 3 次后停；`auth` 暂停队列 | TC-B3-18、TC-B3-20 | 同上 |
| R-64 | 磁盘写失败停队列、不吞错 | TC-B3-19 | 同上 |
| R-65 | 四 Tab 计数独立缓存；徽标不含运行中 | TC-B4-01、TC-B4-03 | `apps/pc/src/renderer/pages/crawler/{index.html,crawler.js}`（待建） |
| R-66 | 配额条只在字幕 Tab、常驻、余量 0 置灰不弹错 | TC-B4-01、TC-B4-04 | 同上 |
| R-67 | token 未配置整 Tab 禁用；sidecar 未启动不显示「0 个任务」 | TC-B4-02、TC-B4-04 | 同上 + `server/routes/crawler.ts` |
| R-68 | 配方库清单七列、一页 20 条倒序、搜索只匹配名称与 id | TC-B4-05 | `apps/pc/src/renderer/pages/recipes/{index.html,recipes.js}`（待建） |
| R-69 | 900px 抽屉、行号、300ms 防抖、结构错保存禁用 | TC-B4-05、TC-B4-07 | 同上 |
| R-70 | 导入三类拒绝、`-copy` 只试一次、试跑 15 秒与 10 分钟复用 | TC-B4-06、TC-B4-08 | 同上 + `apps/pc/src/main/crawler/recipe-file.ts`（待建） |
| R-71 | 两份 `preview.html` 逐区对照 | TC-B4-09、TC-B4-10、TC-B4-11 | 页面文件 + `docs/prds/20261220220000_Begin/ui/pc/pages/{crawler,recipes}/preview.html`（只读对照） |
| R-72 | 交付门 `pnpm check` 末行 `check 全部通过` | TC-B4-12、TC-B4-13、TC-B4-14 | 仓库根 `package.json:7`「    \"check\": \"node tools/dev/src/check.mjs\",」（不改） |

## 2.1 S 条款表（TC → 条款 → 落点）

> 每行挂 TC ≤3 条；76 条 TC 逐条至少被一行引用（核对见 §7）。条款写可观察形态：阈值、状态、路径、错误码、文案。

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-01 | `CRAWLER_CHAIN` 改 `target: 2`，`steps[2]` 一次建六表，全部 `CREATE TABLE/INDEX IF NOT EXISTS`，不在 sidecar 内另建迁移 | TC-B0-01、TC-B0-03 | `apps/pc/src/main/db/migrations/crawler.ts`（已存在，改） |
| S-02 | 列名逐字含 `source_version` / `checkpoint_json` / `error` / `total_items` / `done_items`；`crawl_job.state` 七值 `CHECK`、`crawl_result.match_status` 四值、`subtitle_result.state` 四值；`matched_ip_id` 与 `subtitle_job.ip_id` 是普通 `TEXT`，无 `REFERENCES` | TC-B0-02 | `apps/pc/src/main/db/migrations/crawler.ts`（已存在，改） |
| S-03 | 四索引名逐字 `idx_job_state` / `idx_result_job` / `idx_sjob_state` / `idx_sres_job`；空库建、二次启动 `user_version` 恒 2、v1 库升级后 `meta` 行仍在 | TC-B0-02、TC-B0-03 | 同上 + `apps/crawler/test/db.test.ts`（待建） |
| S-04 | `crawl_meta(key,value)` 是唯一配额账本，键名固定 `assrt.quota.remaining` / `assrt.quota.resetAt`，不另建表 | TC-B0-03 | `apps/crawler/src/db/meta.ts`（待建） |
| S-05 | 服务 `listen({host:'127.0.0.1', port:0})`，断言对象是 `server.address().address`，端口由系统分配 | TC-B0-04 | `apps/crawler/src/http/server.ts`（待建） |
| S-06 | 每次启动 `randomBytes(24)` 生成 token；`Authorization` 缺失或不等即 401 且 body 只有 `error`；进程重启后旧 token 失效；可注入 logger 的输出里 token 字面量命中 0；401 不改任何表 | TC-B0-04、TC-B0-05 | `apps/crawler/src/http/auth.ts`（待建） |
| S-07 | stdout 首行握手 `{"ready":true,"port":<n>,"token":"<t>"}`；`GET /health` 回 `{ok,version,uptimeMs}` | TC-B0-04、TC-B0-06 | `apps/crawler/src/http/routes/health.ts`（待建）+ `lifecycle.ts` |
| S-08 | 启动事务内把 `running` 全部改 `interrupted`（`finished_at` 保持 `NULL`、`done_items` 不动、不写 `done`）；单实例锁拒第二实例；`POST /shutdown` 在可注入上限（默认 5000ms）内退出 | TC-B0-06 | `apps/crawler/src/db/recover.ts`（待建）+ `lifecycle.ts` |
| S-09 | YAML 只实现设计子集：空格缩进（禁 Tab）、`key: value`、行内 `{a: b}`、行内 `[a, b]`、`- ` 列表、`#` 注释、引号与数字/布尔/null 标量；拒绝 `&`/`*`/`!!`/`\|`/`>`/`<<`/跨行流式/`---` 多文档；语法错给 `line ≥ 1` 与 `column`，重复键指向第二次出现 | TC-B0-07、TC-B0-09、TC-B0-10 | `apps/crawler/src/recipe/parse.ts`（待建） |
| S-10 | 结构校验按表逐项：`id` 小写字母/数字/连字符、`name` 1–40 字、`engine ∈ {http,browser}`、`list.url` 含 `{page}` 或 `{cursor}`、`list.item` 非空、`pagination` 有 `max` 或 `endSelector`、`fields` ≥1 且 `from ∈ {css,xpath,jsonld,api}`、`normalize.target` 七型、`rate.concurrency ≤ 2`、`rate.delayMs ≥ 300` | TC-B0-07、TC-B0-08、TC-B0-10 | `apps/crawler/src/recipe/schema.ts`（待建） |
| S-11 | 结构错误回 `{code:'E_RECIPE_INVALID', keyPath:'fields.title.selector'}` 形态，不回上游解析器原文；`engine: browser` 在结构层通过 | TC-B0-08、TC-B0-09 | `apps/crawler/src/recipe/{validate,schema}.ts`（待建） |
| S-12 | 多文档拒绝只给一条理由；四个模板 `generic-list` / `json-api` / `jsonld-page` / `cursor-list` 全部通过结构校验 | TC-B0-07、TC-B0-09 | `apps/crawler/src/recipe/templates.ts`（待建） |
| S-13 | `errors.json` 追加 8 键 `E_SOURCE_EXISTS` 3001 / `E_SOURCE_STALE` 3002 / `E_RECIPE_INVALID` 3003 / `E_SIDECAR_DOWN` 3004 / `E_PROVIDER_AUTH` 3005 / `E_QUOTA_EXCEEDED` 3006 / `E_JOB_NOT_FOUND` 3007 / `E_UNSUPPORTED` 3008，名字逐字；旧 19 键不改名不删；27 键数值两两不同；`pnpm gen` 后生成物入库 | TC-B0-11、TC-B0-12 | `packages/protocol/src/errors.json` + `apps/android/.../KeeperErrors.kt`（生成） |
| S-14 | 不新增 `E_VALIDATE_FAILED` / `E_DRY_RUN_FAILED` 一类码；干跑失败一律 `200 + ok:false` | TC-B0-13 | `packages/protocol/test/errors.test.ts`（已存在，改）+ `recipe/validate.ts` |
| S-15 | `POST /sources` 成功回 `version = 1`、`enabled` 随体；`GET /sources` 项含 `id`/`name`/`engine`/`enabled`/`match`/`version`；`recipe_json` 存规范化 JSON | TC-B1-01 | `apps/crawler/src/http/routes/sources.ts`（待建） |
| S-16 | 重复 `id` 回 `409 E_SOURCE_EXISTS`，大小写归一后比较，原行 `recipe_json`/`version` 与行数都不变 | TC-B1-02 | `apps/crawler/src/http/routes/sources.ts`（待建） |
| S-17 | `PUT /sources/:id` 必须带 `baseVersion`：缺失或落后都回 `409 E_SOURCE_STALE`（先比后写，无「先写后拦」）；`baseVersion` 非数字回 400 不 500；成功 `version + 1` | TC-B1-03 | `apps/crawler/src/http/routes/sources.ts`（待建） |
| S-18 | `DELETE` 不改 `crawl_job`/`crawl_result` 行数，运行中任务用 `source_version` 快照跑完；`PUT` 改 `id` 回 4xx；`enabled=false` 只从「可选配方」查询里消失；排队任务启动报「配方已删除」且不置 `done` | TC-B1-04 | `apps/crawler/src/http/routes/sources.ts`（待建） |
| S-19 | 干跑响应只含 `ok`/`itemCount`/`samples`/`selectorErrors`/`fieldErrors`/`recipeErrors` 六键（另加 `draftId`）；抓 8 条时 `itemCount = 8`、`samples.length = 5`；样本项只有 `title` 与 `year`；通过时两个错误数组是 `[]` 不是 `undefined` | TC-B1-05 | `apps/crawler/src/http/routes/validate.ts`（待建） |
| S-20 | 干跑前后 `crawl_result` / `crawl_job` / `subtitle_job` 行数差为 0；结论只存进程内 `Map<draftId,{sourceId,url,recipeVersion,at}>`，不落 `crawl_meta` | TC-B1-06 | 同上 + `apps/crawler/src/draft/store.ts`（待建） |
| S-21 | `itemCount = 0` 或选择器全空 → `ok:false` 且 `selectorErrors` 指明字段；超时可注入；`engine: browser` 回 `415 E_UNSUPPORTED` 且不落库 | TC-B1-07 | 同上 + `apps/crawler/src/engine/runner.ts`（待建） |
| S-22 | `POST /jobs` 在 `queued` 或 `running` 期返回同一 `id`，`crawl_job` 只有 1 行；`done`/`failed`/`canceled` 后允许新建第 2 行 | TC-B1-08 | `apps/crawler/src/http/routes/jobs.ts`（待建） |
| S-23 | 缺 `draftId`、`draftId` 超过 10 分钟、`draftId` 的 `(sourceId,url,recipeVersion)` 与本次不符，三者都回 `422` 且 `crawl_job` 0 行；9 分 59 秒前通过 | TC-B1-09、TC-B1-11 | 同上 + `draft/store.ts` |
| S-24 | 任务落 `source_version` = 创建时配方版本，之后改配方只影响新任务 | TC-B1-08、TC-B1-11 | `apps/crawler/src/http/routes/jobs.ts`（待建） |
| S-25 | 入口 URL 仅 `http`/`https`（`ftp`/空/相对/`file://` 全 4xx 且不写表）；`POST /jobs` 成功后 `subtitle_job` 行数为 0 | TC-B1-10 | `apps/crawler/src/http/routes/jobs.ts`（待建） |
| S-26 | `checkpoint_json` 结构 `{nextPage,cursor,processedUrls[]}`；`resume` 从游标续跑，10 页任务总请求恰 10、末页暂停恢复只补末页；`done_items` 与 `total_items` 同步推进 | TC-B1-12、TC-B1-15 | `apps/crawler/src/job/checkpoint.ts`（待建） |
| S-27 | 连续失败阈值导出为常量 `CONSECUTIVE_FAILURE_LIMIT = 5`；第 4 条仍 `running`、第 5 条转 `paused` 且 `error` 含「连续失败 5 次」；任一条成功即清零 | TC-B1-13、TC-B1-15 | `apps/crawler/src/job/scheduler.ts`（待建） |
| S-28 | 全局并发峰值 ≤2、同域名同时进行中的请求恒为 1、相邻请求间隔 ≥ `delayMs`（延迟走注入时钟） | TC-B1-14 | `apps/crawler/src/job/scheduler.ts`（待建） |
| S-29 | `pause→paused` / `resume→running` / `cancel→canceled` / `retry` 仅接受 `failed`/`interrupted`（对 `done` 回 4xx）；`cancel` 前后 `crawl_result` 行数不变 | TC-B1-16 | `apps/crawler/src/http/routes/jobs.ts` + `job/state.ts`（待建） |
| S-30 | 中途强杀后重启：该行 `interrupted`、`finished_at` 仍 `NULL`、`done_items` 保留、已产生结果保留；`GET /jobs?state=running` 为空 | TC-B1-17 | `apps/crawler/src/db/recover.ts`（待建） |
| S-31 | `pause-all` 后 `running = 0` 且 `queued` 一并暂停；`decideOnQuit(counts, choice)` 是纯函数（`continue`/`pause`/`interrupt`），`pause` 落 `paused`、`interrupt` 落 `interrupted` 且两者不同；崩溃重启计数到 3 后第 4 次不 spawn | TC-B1-18 | `apps/crawler/src/lifecycle.ts`（待建）+ `apps/pc/src/main/crawler/supervisor.ts` |
| S-32 | 匹配分 = `1.0×标题 + 0.3×年份 + 0.2×季集`，除以 1.5 归一到 0–1 存 `crawl_result.confidence`；标题命中集恰好 1 个才 `matched` 并写 `matched_ip_id`，0 个或多个都保持 `pending` | TC-B2-01、TC-B2-02 | `apps/crawler/src/match/match.ts`（待建） |
| S-33 | 匹配阶段 `confirmed` 计数恒为 0；失败只写 `crawl_job.state/error`，`crawl_result.match_status` 不出现 `failed` | TC-B2-02 | `apps/crawler/src/match/match.ts`（待建） |
| S-34 | 门槛比较整数化 `Math.round(confidence*100) >= 80`；`confidence` 为 `NULL` 时不判 `matched`、不崩；标题一致年份差 1 时 `confidence = 0.667 < 0.8` | TC-B2-03 | `apps/crawler/src/match/match.ts`（待建） |
| S-35 | 单条确认写 `confirmed` + `matched_ip_id`；忽略写 `rejected`（`matched_ip_id` 清空）；重复确认幂等；确认前后 `library_ip` 的 `(id,title,year,updated_at)` 与 `dataVersion:library` 全等 | TC-B2-04、TC-B2-06 | `apps/crawler/src/http/routes/results.ts`（待建） |
| S-36 | `POST /results/confirm` 接口层校验：批次里任一条 `confidence` 为空或 `< 0.8` 即整批 `422` 且零写入；全 0.80 通过；`422` 不碰 `library_ip` 与分片 | TC-B2-05、TC-B2-07 | `apps/crawler/src/http/routes/results.ts`（待建） |
| S-37 | 默认筛选只返 `pending + matched`；结果详情返「将覆盖字段」列表只含 `title` 与 `year`，不出现「简介」 | TC-B2-07 | 同上 + `apps/pc/src/renderer/pages/crawler/crawler.js`（待建） |
| S-38 | `mergeConfirmed()` 单事务：写 `library_ip.title/year` → 写 `library_meta` 键 `mergeOverride:<ipId>` → 调 `buildShards`（注入 `write`）→ 清 override 之外的变更；`bindAll` 前重放 `mergeOverride` 防标题被文件名覆盖；分片 `ip_node` 仍四列、`library_ip` 仍七列 | TC-B2-08 | `apps/pc/src/main/library/merge.ts`（待建）+ `bind.ts`（已存在，改） |
| S-39 | 写分片抛错：回滚库内事务、`dataVersion` 不前移、`library_ip.title` 不变，并以 `{ok:false, reason:'分片写入失败：…'}` 通知 sidecar 把该结果 `match_status` 回 `pending`；修好后重跑只 +1 | TC-B2-09 | `apps/pc/src/main/library/merge.ts`（待建） |
| S-40 | `apps/pc/src/main` 内 `crawler.db` 与 `DatabaseSync(` 禁止同现（检索命中 0），抓取状态一律走 `/api/crawler/*` HTTP；`pending`/`matched`/`rejected` 三种结果不进分片、不推 `dataVersion` | TC-B2-10 | `apps/pc/src/main/server/routes/crawler.ts`（待建） |
| S-41 | 同一 `crawl_result` 二次合并：内容哈希不变 → `changed:false`、`dataVersion` 不涨、`library.json` 字节不变、结果仍 `confirmed` | TC-B2-11 | `apps/pc/src/main/library/merge.ts`（待建）（依赖 `shards.ts:88` 早退） |
| S-42 | 入队前三处本地检查（同目录 `*.zh/.chs/.cht.srt`、已绑定 `role='subtitle'` 物料、内嵌轨字段存在）：命中即 `skipped`，provider 三类方法调用 0、`assrt.quota.remaining` 不变、`attempts` 保持 0；只有 `.eng.srt` 时不跳过 | TC-B3-01、TC-B3-02 | `apps/crawler/src/subtitle/enqueue.ts`（待建） |
| S-43 | 搜索结果缓存 7 天（6 天 23 小时命中、7 天 1 小时重查）；批量 N 个 IP 建 N 行 `subtitle_job` 但仍串行（并发峰值 1）；音频类 IP 不入队 | TC-B3-03 | `apps/crawler/src/subtitle/cache.ts`（待建）+ `enqueue.ts` |
| S-44 | `SubtitleProvider` 只含 `needsToken` / `limitPerMin` / `quota` / `languages` / `search` / `detail` / `download`；assrt `limitPerMin = 5`；`token=` 只出现在请求参数，返回体与落库行里命中 0 | TC-B3-04、TC-B3-06 | `apps/crawler/src/subtitle/provider.ts` + `providers/assrt.ts`（待建） |
| S-45 | `apps/crawler/src` 内 `provider === 'assrt'` 一类分支命中 0；队列不 import `providers/assrt`；换第二个假 provider 时队列调用路径与 assrt 完全一致 | TC-B3-05 | `apps/crawler/src/subtitle/queue.ts`（待建） |
| S-46 | 单令牌桶 5 枚/60 秒，`search`/`detail`/`download` 共用，并发 1；第 6 次本地拒绝：`429 E_QUOTA_EXCEEDED` 且 fake fetch 计数仍 5、任务回 `queued`、`attempts` 不变 | TC-B3-07、TC-B3-08 | `apps/crawler/src/subtitle/quota.ts`（待建） |
| S-47 | 空 token 时 `POST /subtitle-jobs` 回 `200 {created:0, disabled:true, reason:'provider_not_configured'}`，不发请求、不出 `E_PROVIDER_AUTH`、`config.json` 无 `token` 键；真请求 401/403 才出 `E_PROVIDER_AUTH` 并暂停队列 | TC-B3-09 | 同上 + `apps/pc/src/main/crawler/secrets.ts`（待建） |
| S-48 | 越过 `assrt.quota.resetAt` 后 `remaining` 回 5 且第 6 次可请求；上游 `30900` → 任务 `queued`、`attempts` 前后相同、`state ≠ failed`；重启读 `crawl_meta` 续算不开新窗 | TC-B3-10 | `apps/crawler/src/subtitle/quota.ts` + `errors.ts`（待建） |
| S-49 | 打分三档 40 / 30 / 50 相加；分支 `≥60 绑定`、`40–59 候选`、`<40 丢弃`；59.5 按 `<60` 归候选；`bound` 落盘 1 次、`candidate` 落盘 0 次且无 `material_binding` | TC-B3-11、TC-B3-12、TC-B3-13 | `apps/crawler/src/subtitle/score.ts`（待建） |
| S-50 | 落盘先写 `<target>.part` 再 `rename`；路径断言正则 `media/subtitles/<ipId>/<lang>.<ext>`（`ipId` 白名单 `^[A-Za-z0-9_-]{1,64}$`）；`material` 行 `lang` 有值、`duration_ms` 空；`material_binding.role = 'subtitle'`；写入 `library_file.state='usable'` 并让 `bindAll` 跳过已绑字幕（见 §1 第 14 条）；`library.db` 写入遇 `SQLITE_BUSY` 必须重试 3 次（100ms 起退避）后才判 `failed`，不吞错、不静默丢物料 | TC-B3-14 | `apps/crawler/src/subtitle/store.ts` + `material.ts`（待建）+ `library/bind.ts`（已改） |
| S-51 | ZIP 只读中央目录、支持 stored/deflate（`zlib.inflateRawSync`）；包内多个字幕只取与视频同名者；无同名记 `no_match` + 原因且不落文件；含 `../` 或绝对路径一律拒绝；`lang` 未知时不写空 `lang` 的 `material`（按 `und` 兜底或 `no_match`） | TC-B3-15 | `apps/crawler/src/subtitle/zip.ts`（待建） |
| S-52 | 已有同语种默认不覆盖（原文件字节不变、`material` 不新增），显式「替换」才覆盖且仍只 1 行物料；不同语种各留一份（`zh.srt`、`ja.srt` 并存）；下载中途失败不留 0 字节目标文件 | TC-B3-16 | `apps/crawler/src/subtitle/store.ts`（待建） |
| S-53 | `no_match` 不进重试队列：推进时钟 24 小时 provider 调用计数不增；手动 `retry` 才 +1 次且 `attempts + 1`；`no_match` 的 `error` 只记原因与来源 URL，不写「失败」 | TC-B3-17 | `apps/crawler/src/subtitle/queue.ts`（待建） |
| S-54 | 网络/5xx 退避 3 次：`attempts` 到 3 后不再增、`state = failed`、之后调用计数冻结；401/403 → `failed` 且整队 `paused`；文案给「去配置 token」，不回上游原文 | TC-B3-18 | `apps/crawler/src/subtitle/queue.ts`（待建） |
| S-55 | 写文件抛 `ENOSPC` → 该任务 `failed` 且 `error` 含「磁盘/空间」，同批后续任务不进入 `running`；不记 `no_match`、不无限重试 | TC-B3-19 | `apps/crawler/src/subtitle/queue.ts`（待建） |
| S-56 | `attempts = 2` 时仍会重试、`= 3` 后调度器跳过；成功一次后 `attempts` 归零；`auth` 暂停后写入新 token 可手动恢复并按原顺位继续；`no_match` 与 `failed` 各自策略并存 | TC-B3-20 | `apps/crawler/src/subtitle/queue.ts`（待建） |
| S-57 | 四 Tab 计数用占位符由数据填充；配额条渲染条件写死 `activeTab === 'subtitles'`；文案含 `remaining` 与 `limitPerMin` 两段 | TC-B4-01 | `apps/pc/src/renderer/pages/crawler/{index.html,crawler.js}`（待建） |
| S-58 | `tokenMissing` 为真时字幕 Tab 内容区带 `aria-disabled`，只留「去设置」「暂不补字幕」两个动作，脚本里请求被 `tokenMissing` 短路（不发 `subtitle-jobs`），其它三 Tab 正常 | TC-B4-02 | 同上 + `server/routes/crawler.ts`（待建） |
| S-59 | 徽标 = 待确认 + 失败（`running = 3`、待确认 12、失败 1 时显示 13）；Tab 计数与列表取同一次查询结果；切 Tab 不重拉其它 Tab；计数为 0 时隐藏角标不显示 `0` | TC-B4-03 | `apps/pc/src/renderer/pages/crawler/crawler.js`（待建） |
| S-60 | `remaining = 0` 时「重试」「批量补」置灰且不出错误弹层；sidecar 未启动时顶部 danger 提示 + 列表禁用且不渲染「0 个任务」；加载/空/错三态标识齐；自动暂停行文案含「已自动暂停：连续失败 5 次」 | TC-B4-04 | `apps/pc/src/renderer/pages/crawler/crawler.js`（待建） |
| S-61 | 配方库清单七列（名称/ID、引擎、匹配、状态、版本、更新时间、操作），一页 20 条按更新时间倒序；编辑抽屉 `900px`，YAML 区 640px 与解析面板 260px 并排，YAML 区等宽 + 行号，解析防抖 `300` | TC-B4-05 | `apps/pc/src/renderer/pages/recipes/{index.html,recipes.js}`（待建） |
| S-62 | 导入先判大小：>256 KB 提示「超过 256 KB」且不读内容；非 UTF-8 提示「不是 UTF-8（可能是 GBK），请另存为 UTF-8」；多文档提示「只允许一个配方」；扩展名不在 `.yaml/.yml/.json` 只提示；导入后 `crawl_source` 行数不变 | TC-B4-06 | 同上 + `apps/pc/src/main/crawler/recipe-file.ts`（待建） |
| S-63 | YAML 语法或结构错时保存按钮带禁用标记，`aria-describedby` 指向第一条校验错误；编辑已有配方时 `id` 输入只读；保存 409 时抽屉不关、YAML 内容不丢 | TC-B4-07 | `apps/pc/src/renderer/pages/recipes/{index.html,recipes.js}`（待建） |
| S-64 | `id` 冲突只试一次 `-copy`（仍冲突报 `E_SOURCE_EXISTS`，`name` 追加「（副本）」）；试跑 15 秒上限给「试跑超时，可换入口或降低页数」；结论 10 分钟内 `POST /jobs` 可复用同一 `draftId`，10 分 01 秒后不可复用 | TC-B4-08 | `apps/pc/src/renderer/pages/recipes/recipes.js` + `crawler/src/http/routes/validate.ts` |
| S-65 | 两份预览逐区对照：四 Tab 布局与计数、配额条两态（4/5 与 0/5）都常驻、三个抽屉（任务/结果/字幕候选）底部动作、空态三文案；差异逐条登记并按 TC ID 命名截图 | TC-B4-09、TC-B4-10、TC-B4-11 | 页面文件 + 两份 `preview.html`（只读） |
| S-66 | 交付门 `pnpm check` 退出 0 且末行 `check 全部通过`；五个子步骤（typecheck / gen-dirty / gen / gen-diff / test）无失败、无「跳过」；`pnpm -r typecheck` 覆盖七个包 | TC-B4-12 | 仓库根 `package.json:7` + `tools/dev/src/check.mjs`（不改） |
| S-67 | 只改 `errors.json` 不跑 `pnpm gen` 时 `gen-diff` 必红（末值 ≠ 0 且日志含 `gen-diff 失败`）；生成物文件头保留「自动生成，勿手改」；不得用 `.gitignore` 让生成物脱离版本控制 | TC-B4-13 | `tools/gen/src/index.ts`（不改）+ 生成物 |
| S-68 | 每条自动化用例标题以 `P5 ` 开头并含 TC ID、同文件内唯一；`apps/crawler/test` 与 `apps/pc/test` 内 `playwright`/`chromium`/`opensubtitles`/`subdl`/`whisper` 命中 0；人工 TC（B4-09..11）不写成自动化 | TC-B4-14 | 各 `*.test.ts`（待建） |

## 3 技术方案

### 3.1 进程与接口

**进程模型**：主进程 `apps/pc/src/main/crawler/supervisor.ts`（待建）在 `startServer` 之后 spawn `apps/crawler/src/main.ts`；sidecar 用 `node:http` 监听 `127.0.0.1:0`，启动即在 stdout 打一行握手 JSON；主进程读该行拿 `{port, token}`，随后 `GET /health` 确认；renderer 一律打 7311 的 `/api/crawler/*`，主进程带 `Authorization` 转发（`crawler/index.md:366`「**renderer 不直连 sidecar 端口**」）。
```ts
// apps/pc/src/main/crawler/supervisor.ts（待建）
interface SupervisorDeps { spawn: (cmd: string, args: string[], env: Record<string, string>) => ChildProcess
  clock: () => number; secrets: { getAssrtToken(): string | null }; dataRoot: string }   // spawn 可注入，测试不真起进程
class CrawlerSupervisor {
  start(): Promise<{ port: number; token: string }>       // spawn + 握手 + /health
  request<T>(path: string, init?: RequestInit): Promise<T> // 内部拼 Authorization；未启动抛 E_SIDECAR_DOWN
  counts(): Promise<{ running: number; queued: number }>
  stop(choice: QuitChoice): Promise<void>                  // pause → pause-all → shutdown；interrupt → taskkill /T /F
}
// apps/crawler/src/lifecycle.ts（待建，纯函数，供 apps/crawler 单测）
type QuitChoice = 'continue' | 'pause' | 'interrupt'
function decideOnQuit(counts: { running: number; queued: number }, choice: QuitChoice): QuitChoice
function shouldRestart(attempts: number): boolean          // attempts < 3
```
**sidecar 路由表**（全部要求 `Authorization: Bearer <token>`，除 `GET /health` 外；错误体统一 `{ error: <码名>, message, reason? }`）：

| 方法 | 路径 | 入参 | 出参 | 错误码 |
|---|---|---|---|---|
| GET | `/health` | — | `{ ok, version, uptimeMs }` | 无（不需要 token） |
| GET | `/sources` | `?enabled=1` | `{ items: CrawlSourceVM[] }` | — |
| GET | `/sources/:id` | — | `{ id, name, engine, enabled, match, version, yaml }` | 404（`error:'not_found'`，配方不存在无专用码） |
| POST | `/sources` | `{ yaml \| json, enabled? }` | `{ id, version: 1 }` | 409 `E_SOURCE_EXISTS`、422 `E_RECIPE_INVALID` |
| PUT | `/sources/:id` | `{ yaml, baseVersion, enabled? }` | `{ id, version }` | 409 `E_SOURCE_STALE`、422 `E_RECIPE_INVALID`、400 非数字 `baseVersion` |
| DELETE | `/sources/:id` | — | `{ deleted: true }` | 404 |
| POST | `/sources/validate` | `{ sourceId?, yaml?, url, overrides? }` | `{ ok, itemCount?, samples?, selectorErrors, fieldErrors, recipeErrors, draftId }` | 415 `E_UNSUPPORTED`（`browser`） |
| POST | `/jobs` | `{ sourceId, url, overrides?, draftId }` | `{ id, state }` | 422 `draftId` 缺失/过期/错配；415 `E_UNSUPPORTED`；404 配方不存在 |
| GET | `/jobs` | `?state=running,queued&page=` | `{ items, counts }` | — |
| GET | `/jobs/:id` | — | 任务 + 最近 20 条结果 | 404 `E_JOB_NOT_FOUND` |
| POST | `/jobs/:id/pause\|resume\|cancel\|retry` | — | `{ id, state }` | 404 `E_JOB_NOT_FOUND`；422 `retry` 目标状态不符 |
| POST | `/jobs/pause-all` | — | `{ paused: n }` | — |
| GET | `/results` | `?jobId=&status=&page=` | `{ items, total }` | — |
| POST | `/results/:id/confirm\|reject` | — | `{ id, matchStatus }` | 404 |
| POST | `/results/confirm` | `{ ids: string[] }` | `{ confirmed: n }` | 422 `{ reason: 'low_confidence', ids }` |
| POST | `/results/:id/revert` | `{ to: 'pending', reason }` | `{ id, matchStatus }` | 404 |
| POST | `/subtitle-jobs` | `{ ipId } \| { ipIds: string[] }` | `{ created, skipped, disabled?, reason? }` | 415 非视频；200 空 token 禁用 |
| GET | `/subtitle-jobs` | `?state=&ipId=` | `{ items, quota }` | — |
| POST | `/subtitle-jobs/:id/retry` | — | `{ id, state, attempts }` | 404 |
| GET | `/quota` | — | `{ remaining, limitPerMin, resetAt }` | — |
| POST | `/shutdown` | — | `202 { closing: true }` | — |

**主进程对页面的面**（`apps/pc/src/main/server/routes/crawler.ts`，待建；沿用 `library.ts` 的鉴权与 `409 E_NO_RESOURCE` 形态）：`GET /api/crawler/overview`（四 Tab 计数 + 徽标 + sidecar 状态 + quota）、`GET|POST /api/crawler/sources*`、`POST /api/crawler/validate`、`GET|POST /api/crawler/jobs*`、`GET /api/crawler/results`、`POST /api/crawler/results/confirm|reject`、`POST /api/crawler/merge`、`GET|POST /api/crawler/subtitle-jobs*`、`POST /api/crawler/subtitle-token`、`GET /api/crawler/secrets-status`。sidecar 未起来时该组路由统一 `503 E_SIDECAR_DOWN`，绝不返回「0 个任务」。

### 3.2 数据面

`crawler.db` 的 v2 脚本（写进 `apps/pc/src/main/db/migrations/crawler.ts` 的 `steps[2]`）：

```sql
CREATE TABLE IF NOT EXISTS crawl_source (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, recipe_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS crawl_job (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, source_version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','paused','done','failed','interrupted','canceled')),
  entry_url TEXT NOT NULL, total_items INTEGER, done_items INTEGER NOT NULL DEFAULT 0,
  checkpoint_json TEXT, error TEXT, created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_job_state ON crawl_job(state, created_at);
CREATE TABLE IF NOT EXISTS crawl_result (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, source_url TEXT NOT NULL, payload_json TEXT NOT NULL, confidence REAL,
  match_status TEXT NOT NULL CHECK (match_status IN ('pending','matched','confirmed','rejected')),
  matched_ip_id TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_result_job ON crawl_result(job_id, match_status);
CREATE TABLE IF NOT EXISTS subtitle_job (
  id TEXT PRIMARY KEY, ip_id TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'assrt', query TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','no_match','done','failed','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL, finished_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_sjob_state ON subtitle_job(state, created_at);
CREATE TABLE IF NOT EXISTS subtitle_result (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, provider_sub_id TEXT NOT NULL, lang TEXT, title TEXT,
  score REAL, state TEXT NOT NULL CHECK (state IN ('candidate','downloaded','bound','rejected')),
  local_path TEXT, source_url TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sres_job ON subtitle_result(job_id, state);
CREATE TABLE IF NOT EXISTS crawl_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
```

状态机（唯一合法迁移，其余一律 4xx）：`crawl_job` `queued→running→{done|failed|paused|canceled|interrupted}`、`paused→running|interrupted|canceled`、`failed|interrupted→running(retry)`、`done|canceled` 终态；`crawl_result` `pending→matched→confirmed`、`pending|matched→rejected`、`confirmed→pending`（仅合并失败回退）；`subtitle_job` `queued→running→{done|no_match|failed|skipped}`、`failed|no_match→queued(retry)`、`running→queued`（`30900`）；`subtitle_result` `candidate→bound|rejected`、`running→downloaded→bound`。

`crawl_meta` 只放四类键：`schemaVersion`、`assrt.quota.remaining`、`assrt.quota.resetAt`、`searchCache.<hash>`（7 天缓存，值为候选 JSON）。`crawler.db` 运行期只由 sidecar 打开（`busy_timeout = 5000`）；主进程只在 `ensureDatabases` 里迁移它，之后立即 `close()`（现状即如此，见 §1 第 3 条）。

`library.db` 侧只有一处新增写：`subtitle/material.ts` 在 sidecar 进程内写 `library_file`（`kind='subtitle'`、`state='usable'`、`probe_state='ok'`、`lang=<lang>`）与 `library_binding(role='subtitle')`，单事务 + `busy_timeout`；同库双写靠 WAL（§1 第 5 条），并靠 S-50 让 `bindAll` 跳过已绑字幕。

### 3.3 已裁约束的落点

| 约束 | 落点 |
|---|---|
| 干跑强制（Q-1）：`POST /jobs` 无 10 分钟内 `draftId` → 422 | S-23、`draft/store.ts`（待建）；页面按 `ui/pc/pages/crawler/index.md:158`「**改任何字段都作废上一次干跑**」清 `draftId`，**不实现** `:159`「**干跑不是必填**」的旁路 |
| 试跑 = 干跑同池：`POST /sources/validate` 带/不带 `yaml` 是同一接口、同一 10 分钟 `draftId` 池 | S-19、S-64；`recipes/index.md:179`「服务端把草稿的解析结果作为一次「干跑结论」保留 10 分钟」 |
| 缺 `baseVersion` → 409 `E_SOURCE_STALE`（与「落后」同处置） | S-17 |
| 孤儿 IP：确认仍成功（只改状态）；合并报「目标已删除」并把 `match_status` 回 `pending`；字幕任务转 `no_match` | S-35、S-39、S-51；`crawler/index.md:226`「`crawl_result.matched_ip_id` 是**逻辑引用**」 |
| 确认弹窗只列 `title` / `year`，不写简介 | S-37；`library.ts:25-26` 只有这两列 |
| 「已有中文字幕」= `zh` / `chs` / `cht`（大小写不敏感） | S-42；`identity.ts:36`「const LANG_TOKENS = ['zh', 'chs', 'cht', 'en', 'ja', 'und']」 |
| 抓取引擎只实装 `http`；`browser` 结构合法但干跑/任务 415 `E_UNSUPPORTED` | S-11、S-21 |
| `confidence` 存 0–1，批量门槛 ≥0.8 接口层也校验 | S-32、S-34、S-36 |

### 3.4 合并与分片流程

1. 页面点「确认并合并」→ 主进程 `POST /api/crawler/merge {ids}`。
2. 主进程先 `GET /results?status=confirmed` 取抓取值（不读 `crawler.db`），比对 `library_ip` 现有 `title/year`。
3. `mergeConfirmed()` 单事务：`UPDATE library_ip SET title=?, year=?, updated_at=?` → `library_meta['mergeOverride:<ipId>'] = JSON({title,year,at})`。
4. 事务内调 `buildShards(libraryDb, resourceRoot, { deviceId:'local-pc', now, write })`；抛错则 `ROLLBACK` 并 `POST /results/:id/revert {to:'pending', reason}`。
5. 成功后再 `POST /results/:id/ack-merged`（只写日志，不改状态）——`confirmed` 是终态（TC-B2-11 要求二次合并仍 `confirmed`）；每次 `bindAll` 之后调 `reapplyMergeOverrides(libraryDb)` 把 `mergeOverride:*` 写回 `library_ip`，否则 `bind.ts:41` 的 `ON CONFLICT … SET title = excluded.title` 会把抓取值冲回文件名解析值（§1 第 14 条）。
6. 目标 IP 已删（`matched_ip_id` 查不到）→ 返回 `{ok:false, reason:'目标已删除'}` + `revert to pending`，抽屉保持打开显示原因（`ui/pc/pages/crawler/index.md:110`）。

### 3.5 配额、缓存与打分

- 令牌桶：内存 `{remaining, resetAt}` + 每次取用后写 `crawl_meta`；启动读回，`resetAt <= now` 则重置为 5 并写新窗口（S-48）；三类请求共用一把锁（`concurrency = 1`）队列化，第 6 次不进网络直接 `E_QUOTA_EXCEEDED`。
- 搜索缓存键 `searchCache.<sha256(片名|年份)>` 值 `{candidates, at}`，7 天窗口按注入时钟判（S-43）；打分 `score = (片名+年份 ? 40 : 0) + (文件名 release/分辨率 ? 30 : 0) + (hash 精确 ? 50 : 0)`，分支见 S-49。

### 3.6 失败面

| 面 | 触发 | 行为 |
|---|---|---|
| 配方语法/结构错 | YAML 坏行、缺键、越界 | 422 `E_RECIPE_INVALID` + `line/column` 或 `keyPath`，不写库 |
| 版本冲突 | `baseVersion` 落后或缺失 | 409 `E_SOURCE_STALE`，先比后写，原行不变 |
| 干跑失败 | 0 条、选择器全空、超时 | 200 + `ok:false` + 分列错误，不落库、不建任务 |
| 干跑结论过期 | `draftId` 超 10 分钟或参数不符 | 422，`crawl_job` 0 行 |
| 引擎未实装 | `engine: browser`、`from: xpath` | 415 `E_UNSUPPORTED`（`browser`）；`xpath` 走 `fieldErrors` + `ok:false`，不新增码 |
| sidecar 未启动 | 进程未起或握手失败 | 页面 `503 E_SIDECAR_DOWN` + danger 提示，禁用列表，不显示「0 个任务」 |
| 进程崩溃 | 任务中途被杀 | 下次启动 `running → interrupted`，不写 `done`；重试 3 次后停 |
| 合并写分片失败 | 磁盘/权限 | 回滚库内事务，`dataVersion` 不前移，结果回 `pending`，原因回显 |
| 配额用尽 | 第 6 次 / `30900` | 第 6 次本地 429；`30900` → `queued` 退避，`attempts` 不变 |
| token 无效/为空 | 用户未配或配错 | 空 → 禁用不发请求；401/403 → `E_PROVIDER_AUTH` 且暂停队列 |
| 磁盘写失败（字幕） | `ENOSPC` | `failed` + 停队列 + 文案含磁盘原因，不吞错 |
| 路径穿越 | 压缩包含 `../` | 拒绝写盘，不新增 `bound` |

**不做（本轮边界）**：`browser`/Playwright 引擎、`from: xpath` 的 XPath 求值（结构层放行、干跑报字段错）、多 provider、ASS 与内嵌轨提取、海报与简介入库、跨 PC 合并、`job.finished` 通知与托盘角标（归 P7，P5 只写事件日志）。`apps/crawler` 运行时依赖保持为零（`node:*` 除外）。

## 4 实现批次拆分

| 批次 | Task 级条目 | 验收命令（期望 exit 0 / 指定输出） |
|---|---|---|
| B0 | T1 `crawler.ts` 升 v2 六表四索引；T2 sidecar 骨架（`node:http` + token + `/health` + 启动复位 + 单实例）；T3 YAML 子集解析 + 结构校验 + 四模板；T4 协议包 8 码 + `pnpm gen` | `cd apps\crawler; node --test test/db.test.ts`；`node --test test/sidecar.test.ts`；`node --test test/recipe.test.ts`；`cd d:\Seed\video-keeper; pnpm -r typecheck` |
| B1 | T5 配方 CRUD 与版本（409 两种）；T6 干跑 + `draftId` 池；T7 任务创建/执行（检查点、并发 2、连续失败 5）；T8 控制动作 + `decideOnQuit` + supervisor 退出三选一 | `cd apps\crawler; node --test test/sources.test.ts`；`test/validate.test.ts`；`test/jobs-create.test.ts`；`test/jobs-run.test.ts`；`test/jobs-control.test.ts` |
| B2 | T9 匹配与置信度；T10 待确认/批量确认；T11 `merge.ts` + `mergeOverride` 重放 + `bind.ts` 跳过已绑字幕；T12 `/api/crawler/*` 转发 | `cd apps\crawler; node --test test/match.test.ts`；`test/confirm.test.ts`；`cd apps\pc; node --test test/crawler-merge.test.ts` |
| B3 | T13 provider 接口 + assrt 三方法；T14 令牌桶 + 缓存；T15 打分/落盘/ZIP/物料；T16 失败分类与重试；T17 `secrets.ts` + token 抽屉 IPC | `cd apps\crawler; node --test test/subtitle-enqueue.test.ts`；`test/assrt.test.ts`；`test/quota.test.ts`；`test/subtitle-score.test.ts`；`test/subtitle-bind.test.ts`；`test/subtitle-fail.test.ts` |
| B4 | T18 抓取页四 Tab；T19 配方库 Tab；T20 两份 preview 逐区对照；T21 交付门 | `cd apps\pc; node --test test/crawler-pages.test.ts`；`test/recipes-page.test.ts`；`cd d:\Seed\video-keeper; pnpm check` |

批次依赖：B0 → B1 → B2 → B3 → B4 单链（B2 的合并依赖 B1 的 `confirmed` 状态；B4 页面依赖前四批接口定型）。

## 5 验收判据

| V | 命令 | 期望 |
|---|---|---|
| V-1 | `pnpm -r typecheck`；`node -e "const e=require('./packages/protocol/src/errors.json');console.log(['E_SOURCE_EXISTS','E_SOURCE_STALE','E_RECIPE_INVALID','E_SIDECAR_DOWN','E_PROVIDER_AUTH','E_QUOTA_EXCEEDED','E_JOB_NOT_FOUND','E_UNSUPPORTED'].every(k=>k in e))"` | 前者 exit 0；后者输出 `true` |
| V-2 | `cd apps\crawler; node --test test/db.test.ts` | exit 0，`# fail 0`，断言含 `six tables exist`、`index count = 4`、`user_version = 2` |
| V-3 | `cd apps\crawler; node --test test/sidecar.test.ts` | exit 0，断言含 `binds loopback only`、`rejects missing token`、`resets running to interrupted` |
| V-4 | `cd apps\crawler; node --test test/recipe.test.ts` | exit 0，断言含 `E_RECIPE_INVALID`、`fields.title.selector` |
| V-5 | `cd apps\crawler; node --test test/sources.test.ts` | exit 0，断言含 `E_SOURCE_EXISTS`、`E_SOURCE_STALE`、`save bumps version to 2` |
| V-6 | `cd apps\crawler; node --test test/validate.test.ts` | exit 0，断言含 `validate writes nothing`、`samples <= 5` |
| V-7 | `cd apps\crawler; node --test test/jobs-create.test.ts` | exit 0，断言含 `idempotent create returns same id`、`draft expired returns 422` |
| V-8 | `cd apps\crawler; node --test test/jobs-run.test.ts` | exit 0，断言含 `resume continues from checkpoint`、`pauses after 5 consecutive failures` |
| V-9 | `cd apps\crawler; node --test test/jobs-control.test.ts` | exit 0，断言含 `cancel keeps results`、`pause all leaves zero running`、`pause-and-exit writes paused` |
| V-10 | `cd apps\crawler; node --test test/match.test.ts` | exit 0，断言含 `unique hit becomes matched`、`no match stays pending` |
| V-11 | `cd apps\crawler; node --test test/confirm.test.ts` | exit 0，断言含 `batch rejects low confidence`、`confirm does not touch library_ip` |
| V-12 | `cd apps\pc; node --test test/crawler-merge.test.ts` | exit 0，断言含 `dataVersion +1`、`idempotent merge keeps version`、`failed merge rolls status back` |
| V-13 | `cd apps\crawler; node --test test/subtitle-enqueue.test.ts` | exit 0，断言含 `skipped without provider call`、`cache window seven days` |
| V-14 | `cd apps\crawler; node --test test/assrt.test.ts` | exit 0，断言含 `three methods implemented`、`no provider branch upstream` |
| V-15 | `cd apps\crawler; node --test test/quota.test.ts` | exit 0，断言含 `sixth request rejected`、`window reset restores five`、`30900 keeps attempts` |
| V-16 | `cd apps\crawler; node --test test/subtitle-score.test.ts` | exit 0，断言含 `score fifty stays candidate`、`score seventy binds once` |
| V-17 | `cd apps\crawler; node --test test/subtitle-bind.test.ts` | exit 0，断言含 `subtitle path layout`、`archive picks same name only` |
| V-18 | `cd apps\crawler; node --test test/subtitle-fail.test.ts` | exit 0，断言含 `no auto retry on no_match`、`stops after three attempts`、`auth pauses queue`、`disk failure stops queue` |
| V-19 | `cd apps\pc; node --test test/crawler-pages.test.ts` | exit 0，断言含 `four tabs`、`quota bar only on subtitles`、`subtitle tab disabled without token`、`badge excludes running` |
| V-20 | `cd apps\pc; node --test test/recipes-page.test.ts` | exit 0，断言含 `list has seven columns`、`drawer is 900px`、`import rejects oversize`、`import rejects non-utf8`、`save disabled on invalid` |
| V-21 | `Test-Path .\docs\prds\20261220220000_Begin\ui\pc\pages\crawler\preview.html`；`Test-Path .\docs\prds\20261220220000_Begin\ui\pc\pages\recipes\preview.html`；人工逐区对照 | 两命令均 `True`；四区/抽屉/配额条差异全部登记，截图按 TC ID 命名 |
| V-22 | `cd d:\Seed\video-keeper; pnpm check` | 末行 `check 全部通过`，exit 0 |

## 6 check 使用点表

| 命令 | 节点 | 出处 |
|---|---|---|
| `pnpm -r typecheck`，exit 0 | B0 出口、每次提交 | PRD §5.2 V-1（`index.md:208`）；仓库根 `package.json:11`「    \"typecheck\": \"pnpm -r typecheck\"」 |
| `pnpm gen` 后 `git status --porcelain packages/protocol/src/generated/errors.generated.ts` 为空 | 改 `errors.json` 之后、B0 出口 | PRD §5.3（`index.md:233`「`pnpm gen` 后 `errors.generated.ts` 必须一并提交」）；`tools/gen/src/index.ts:15` |
| `pnpm check`，末行 `check 全部通过`，exit 0 | 批出口 / 交付门 | PRD §5.2 V-22（`index.md:229`）；`tools/dev/src/check.mjs:35`「  console.log('check 全部通过')」 |
| `git diff --exit-code -- packages/protocol/src/generated packages/tokens/src/generated apps/android/app/src/main/java/com/keeper/core`，exit 0 | 每次提交（防「改了源没重生成」） | `tools/dev/src/check.mjs:13`「      { name: 'gen-diff', …」 |
| `cd apps\crawler; node --test test/<file>.test.ts; $LASTEXITCODE = 0` | 每个 Task 出口 | testcase §0「PC 侧测试命令（三段式）」 |
| `Select-String -Path .\apps\pc\src\main -Include *.ts -Recurse -Pattern 'crawler.db'`，命中行不含 `DatabaseSync(` | B2 出口（单写者） | PRD §6 风险「SQLite 双进程写锁冲突」（`index.md:256`） |
| `Select-String -Path .\apps\crawler\src -Include *.ts -Recurse -Pattern "provider === 'assrt'"`，命中 0 | B3 出口 | PRD §5.2 V-14（`index.md:221`） |

> **应有档**（只读，机推）：本仓无 `check:r-binding` / `check:signature` 机推脚本（与 P2–P6 同口径），本节三列与 §7 的对表数字由人工维护并按 §7 命令复算。

## 7 门 2 对表记录

本仓无 `check:r-binding`，采用人工对表 + 命令复算，方法：① R 表逐行抄 testcase §1 的编号与需求一句话，另按 testcase §3.0 总览把每行的 TC 反查出来；② S 表每行 TC 列逐条比对 testcase §3.0 的 76 个编号，取差集；③ 落点列逐行判非空（是否给出可定位文件路径）。
```powershell
cd d:\Seed\video-keeper\docs\prds\20261224080625-p5-crawler-subtitle
(Select-String -Path .\spec.md -Pattern '^\| R-\d\d \|').Count        # R 行数
(Select-String -Path .\spec.md -Pattern '^\| S-\d\d \|').Count        # S 行数
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count          # TC 行数
(Select-String -Path .\testcase.md -Pattern '^\| V-\d').Count         # V 行数
```

复算结果与结论：

| 项 | 数字 | 结论 |
|---|---|---|
| V 覆盖 | 22 / 22 | 22 条 V 全部在本 spec §5 给出可执行命令，无缺项 |
| R 双向一致 | 72 / 72 | spec §2 的 R-01..R-72 与 testcase §1 同号同义，missing 0、dangling 0 |
| TC → S 行 | 76 / 76 | testcase 的 76 个 TC 每个至少被 1 行 S 引用，差集为空 |
| S 行落点非空 | 68 / 68 | 每行落点列都给出具体文件路径（含待建标记） |
| 单行挂 TC 数 | ≤ 3 | 全部 S 行不超过 3 条 TC |
| missing / dangling | 0 / 0 | 无「R 有、TC 无」与「TC 有、R 无」 |

## 8 修订记录

| 日期 | 版本 | 改了什么 | 原因 / 来源 |
|---|---|---|---|
| 2026-12-24 | 初稿 | 建立 §1 现状约束（28 条带锚）、§2 R 承接表（72 行）、§2.1 S 条款表（68 行）、技术方案（sidecar 路由表 / 六表 DDL / 状态机 / 合并流程 / 失败面）、批次拆分 B0–B4、V-1..V-22 验收命令与 check 使用点表 | PRD 已定稿（Q-1..Q-6 全裁 A，commit `aaf969c`）+ testcase 76 TC / 72 R |
| 2026-12-24 | 更正 | 旧错误码键数 20 → 19（实数：1001–1015 十五个 + 2001–2003 三个 + 9000 一个），补 8 键后总数 28 → 27；同步改 §1 第 24 条、R-17、S-13 与 testcase TC-B0-12/13 | Task 4 实现时按 `packages/protocol/src/errors.json` 实数复算，`Object.keys(...).length` 输出 19（补 8 后 27） |

## 9 交付签名

> **交付签名**：spec｜技术设计席｜正文基线 `aaf969c`｜证据 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`（exit 0）
