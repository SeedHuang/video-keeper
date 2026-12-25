# PC 设置页、DeepSeek 接入配置与待确认页去置信度 — 技术设计

> **设计档**：全量｜**N**：3（跨 PC 主进程 / pc-web / crawler，改数据库 schema 与公开 HTTP 契约，另涉凭证安全与历史设计文档修订）
> **来源 PRD**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md`
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/testcase.md`
> **状态**：定稿｜**创建**：2026-12-25
> **退回重做记录**：无
> **交付签名**：spec｜执行人（designing-testcase-first 代回填）｜正文基线 fc036ba｜证据 `pnpm check` 末行 `check 全部通过`

## 1 结论与范围（结论先行）

按已定稿 PRD（Q-1..Q-9 全裁 A）一次落地三块：**设置页 `/settings`**（侧栏第五项，本轮三组：资源目录 / 抓取与字幕 token / DeepSeek）、**DeepSeek 配置存 `~/.Keeper/deepseek.json`**（Key 经 `safeStorage` 加密、接口永不回显；连通测试 `GET {baseUrl}/models`）、**待确认页及前后端去置信度**（页面列 / 门槛 / 接口字段 / 匹配打分 / merge 低置信分支 / `crawl_result.confidence` 列与 crawler.db v3 迁移）。B0 先修设计文档与契约，B1 做主进程 DeepSeek 配置与字幕删除接口，B2 做 crawler + PC 去置信度后端与 v3 迁移，B3 做 pc-web 设置页与 root 切换钩子，B4 做抓取页去置信度与全量回归。

**testcase §6 分歧的裁定（spec 落定，不改 PRD / testcase 正文）**：
- **P-1**：`apps/pc/web/src/pages/crawler/index.tsx` 的 `Row` 是 `Record<string, unknown>`，没有 `confidence` 字段可删；B4 按 PRD V-6 的机判执行——页面源码内 `置信度` / `confidence` / `CONFIDENCE_MIN` 归零，`Row` 定义保持不动。
- **P-2**：`apps/pc/src/main/server/routes/crawler.ts` 的路由层接口 `CrawlerSecrets` 缺 `clear(): void`，B1 给它补声明（类实现已有 `clear()`：`apps/pc/src/main/crawler/secrets.ts:107`），`DELETE /api/crawler/subtitle-token` 调 `deps.secrets.clear()`。
- **P-3**：接受加强判据——`docs/prds/20261224080625-p5-crawler-subtitle/index.md` 与 `spec.md` **各**至少 1 行含「被本 PRD 修订」且含本 PRD 目录名 `20261225105556-pc-settings-center-and-pending-cleanup`；不计总数 ≥2。
- **P-4**：`SHELL_PAGES` 是 `Set<string>`，漏改不报 TS；B3 靠 `app-shell.test.tsx` 断言 `/settings` 输出 `settings.sidebar` 与 `settings.topbar-meta` 兜底（`NAV_ICONS` 漏键仍由 typecheck 抓）。
- **P-5**：新增 `apps/pc/src/main/library/root-switch.ts`，导出 `switchLibraryRoot(hooks, newRoot, onError?)` 与 `createRootedBatchHandler(getRoot, run)`；hooks 为可注入的 `stopWatcher / scanAll / bindAll / buildShards / probePending / startWatcher`；`apps/pc/src/main/index.ts` 订阅 `config.onConfigChanged(kind:'root')` 调用它，`onBatch` / `reconcile` 经 `createRootedBatchHandler` 现读根；错误经 `getRootSwitchError` 注入 `registerConfigRoutes` 由 `GET /api/config` 可选回传；新增 `apps/pc/test/settings-root.test.ts`。
- **P-6**：root 切换定为**同步完成**「停旧 watcher → `scanAll / bindAll / buildShards` → 重启 watcher」；`probePending` 异步 fire-and-forget 不等待。`POST /api/config/resource-root` 的 200 返回视为新根 watcher 已启动（`config.onConfigChanged` 在 `updateSettings` 成功路径同步广播，`settings.ts:172-176`）；`TC-SET-02` 沿用此判。
- **P-7**：B2 同批改所有带 `confidence` 的测试夹具：`apps/crawler/test/match.test.ts`、`confirm.test.ts` 的 `seedResult` INSERT（显式列含 `confidence`），`apps/pc/test/crawler-merge.test.ts` 的 `MergeItem` 夹具字段，避免 v3 删列后 `no column named confidence`。
- **P-8**：`apps/pc/src/main/db/migrations/base.ts` 的 `MigrationChain.steps` 放宽为 `Record<number, string \| ((db: DatabaseSync) => void)>`；`migrate.ts` 的迁移循环对函数步骤调用 `step(db)`、对字符串 `db.exec(sql)`（同一事务内），`:88` 的 `db.exec(chain.steps[1])` 同步按 `typeof step1 !== 'function'` 收窄；crawler v3 步骤写成函数：先查 `PRAGMA table_info(crawl_result)`，表或列不存在直接返回，否则 `db.exec('ALTER TABLE crawl_result DROP COLUMN confidence')`。
- **P-9**：降级回滚说明写进 §3.2 与交付说明：升级后先确认 `backup/crawler.db-v2-*.db` 存在；备份按现有策略只留最近 3 份，测试只判 ≤3 份与二次打开不新增，不强制保留特定一份。

## 2 R → testcase 承接表

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | `/settings` 挂进 app-shell，业务路由 8 条、壳层 6 项 | TC-SET-01 | `apps/pc/web/.umirc.ts`、`routes-config.test.ts`（已存在） |
| R-02 | 侧栏第五项「设置」：`NavGroup` / `NAV_GROUPS` / `nav.settings` | TC-SET-01, TC-SET-05 | `apps/pc/web/src/layouts/menu.ts`、`pages/settings/index.tsx`（菜单已存在，页待建） |
| R-03 | `SHELL_PAGES` / `NAV_ICONS` 补 `settings`，`/settings` 输出侧栏与顶栏 | TC-SET-04, TC-GATE-02 | `apps/pc/web/src/layouts/app-shell.tsx`、`app-shell.test.tsx`（已存在） |
| R-04 | 设置页固定三组、行结构、逐项即时保存、无全局保存 | TC-SET-06 | `apps/pc/web/src/pages/settings/index.tsx`（待建） |
| R-05 | 设置页受路由守卫：未完成引导→/onboarding、无 token→/login | TC-SET-07 | `apps/pc/web/src/guards/decide.ts`、`services/api.ts`（已存在） |
| R-06 | 资源目录读取 `GET /api/config` 的 `resourceRoot ?? settings.resourcePath` | TC-SET-02 | `pages/settings/index.tsx`（待建）、`server/routes/config.ts`（已存在） |
| R-07 | 「更改目录」confirm 文案：暂停抓取、停旧监听、不迁移、不删除 | TC-SET-02, TC-SET-10 | `pages/settings/index.tsx`、`root-switch.ts`（待建） |
| R-08 | 选目录 `file:pickFolder`、提交 `POST /api/config/resource-root`、「打开」`shell:openPath` | TC-SET-02, TC-SET-11 | `pages/settings/index.tsx`（待建）、`src/main/index.ts`（已存在） |
| R-09 | 校验失败（400/403/404/409/507）留原目录并展示原因 | TC-SET-09, TC-SET-10, TC-SET-11 | `src/main/config/settings.ts`、`onboarding/resource-root.ts`（已存在） |
| R-10 | 切换序列：停旧 watcher → 新根 scanAll/bindAll/shards/probe → 重启 watcher；抽可测函数 | TC-SET-02, TC-SET-12 | `apps/pc/src/main/library/root-switch.ts`（待建）、`apps/pc/test/settings-root.test.ts`（待建） |
| R-11 | 改目录前若抓取在运行调 `pause-all`（无运行忽略失败）；同步新请求读新根 | TC-SET-08 | `pages/settings/index.tsx`（待建）、`server/routes/crawler.ts`、`sync.ts`（已存在） |
| R-12 | 新根扫描失败只记日志与行内提示，不回滚路径、不删旧目录 | TC-SET-08, TC-SET-12 | `root-switch.ts`（待建）、`server/routes/config.ts`（待改）、`server/routes/index.ts`（待改） |
| R-13 | token 状态只显示「已配置 / 未配置」 | TC-SET-03, TC-SET-15 | `pages/settings/index.tsx`（待建）、`server/routes/crawler.ts`（已存在） |
| R-14 | 保存 / 替换走 `POST /api/crawler/subtitle-token`，密码型不回显 | TC-SET-03, TC-SET-15 | `pages/settings/index.tsx`（待建） |
| R-15 | 新增 `DELETE /api/crawler/subtitle-token`，`requireSession`、`clear()`、幂等 200 | TC-SET-03, TC-SET-13, TC-SET-16 | `server/routes/crawler.ts`、`test/routes.test.ts`（待改） |
| R-16 | 清除 token 需 confirm；未登录 401 | TC-SET-14 | `pages/settings/index.tsx`（待建）、`server/routes/crawler.ts`（已存在） |
| R-17 | DeepSeek 配置落 `~/.Keeper/deepseek.json`，默认值与形状 | TC-DS-STORE-01, TC-DS-STORE-05 | `apps/pc/src/main/config/deepseek.ts`（待建） |
| R-18 | Key 经 `safeStorage` 加密 base64 存 value；不可用只驻内存 `persisted:false` | TC-DS-STORE-02, TC-DS-STORE-04 | `config/deepseek.ts`（待建）、`config/atomic-json.ts`（已存在） |
| R-19 | `GET /api/settings/deepseek` 只回脱敏五键，永不回 key | TC-DS-STORE-01, TC-DS-STORE-03 | `server/routes/settings.ts`（待建） |
| R-20 | `PUT` 校验 model / baseUrl / apiKey（空串不改 Key、非字符串 400、失败不写入） | TC-DS-STORE-03 | `config/deepseek.ts`（待建）、`server/routes/settings.ts`（待建） |
| R-21 | `DELETE /api/settings/deepseek/key` 清落盘与内存 Key | TC-DS-STORE-06 | `config/deepseek.ts`（待建）、`routes/settings.ts`（待建） |
| R-22 | 复用 `atomicWriteJson/readJsonFile`、损坏回退并留 `.bak`、四端点 401 | TC-DS-STORE-05 | `config/deepseek.ts`（待建）、`routes/settings.ts`（待建） |
| R-23 | 连通测试无 Key → 400 `not_configured` | TC-DS-TEST-06 | `routes/settings.ts`（待建） |
| R-24 | 有 Key 调 `GET {baseUrl}/models` + Bearer，10s 超时，成功 `{ok:true, latencyMs}` | TC-DS-TEST-01 | `config/deepseek.ts`、`routes/settings.ts`（待建） |
| R-25 | 失败分类 unauthorized / http / timeout / network；响应与日志不含 Key | TC-DS-TEST-02, TC-DS-TEST-03, TC-DS-TEST-04, TC-DS-TEST-05 | `config/deepseek.ts`、`routes/settings.ts`（待建） |
| R-26 | DeepSeek 组四行控件与「恢复默认」 | TC-SET-06, TC-DS-TEST-07 | `pages/settings/index.tsx`（待建） |
| R-27 | 抓取页源码不再含 `置信度` / `confidence` / `CONFIDENCE_MIN` | TC-CF-02 | `apps/pc/web/src/pages/crawler/index.tsx`（已存在） |
| R-28 | 待确认表 6 列无置信度列，人员仍第 4 格 | TC-CF-01, TC-CF-05 | `pages/crawler/index.tsx`、`crawler.test.tsx`（已存在） |
| R-29 | 批量确认只取决于选中数 / 状态，无低置信禁用与提示 | TC-CF-01, TC-CF-04 | `pages/crawler/index.tsx`（已存在） |
| R-30 | 三处「置信度不足」文案改为「未匹配到作品或缺少年份 / 季集」 | TC-CF-03 | `pages/crawler/index.tsx`（已存在） |
| R-31 | 抓取页 token 入口保留，弹窗文案指向设置页（Q-9 A） | TC-CF-03 | `pages/crawler/index.tsx`（已存在） |
| R-32 | `judgeMatch` 改布尔判定并删阈值 / 打分 / confidence 字段 | TC-MATCH-01, TC-MATCH-02, TC-MATCH-03, TC-MATCH-05 | `apps/crawler/src/match/match.ts`（已存在） |
| R-33 | `pending` 三种原因文案 | TC-MATCH-03, TC-MATCH-04 | `match.ts`（已存在） |
| R-34 | `matchPending` SELECT 去 confidence、UPDATE 两列三参 | TC-SCHED-02 | `match.ts`（已存在） |
| R-35 | 结果接口去 `confidence`；confirm 删 `low_confidence` 422，保留其余校验 | TC-RES-01, TC-RES-02 | `apps/crawler/src/http/routes/results.ts`（已存在） |
| R-36 | scheduler INSERT 去 confidence 列与 `NULL` 项，占位符数量不变 | TC-SCHED-01 | `apps/crawler/src/job/scheduler.ts`（已存在） |
| R-37 | `match.ts` / `results.ts` / `scheduler.ts` 源码无置信度字样 | TC-SCHED-02 | 上述三文件（已存在） |
| R-38 | `CRAWLER_CHAIN.target = 3`，保留 V2，新增 v3 drop column 步骤 | TC-DB-01, TC-DB-02, TC-DB-05, TC-DB-06 | `apps/pc/src/main/db/migrations/crawler.ts`、`migrations/base.ts`、`db/migrate.ts`（待改） |
| R-39 | v3 步骤先查 `PRAGMA table_info(crawl_result)`，缺表 / 缺列跳过 | TC-DB-03 | `migrations/crawler.ts`（待改） |
| R-40 | `repairOptionalTables` 改引不含 `confidence` 的 v3 DDL | TC-DB-04 | `apps/pc/src/main/db/migrate.ts`、`migrations/crawler.ts`（待改） |
| R-41 | 既有断言 `user_version` 改 3；新增 `crawler-db-v3.test.ts` | TC-DB-01, TC-DB-05 | `apps/crawler/test/db.test.ts`、`apps/pc/test/db-repair.test.ts`（待改）、`apps/pc/test/crawler-db-v3.test.ts`（待建） |
| R-42 | PC 转发结果去 `SidecarResultRow.confidence` 与转发字段 | TC-PC-01, TC-PC-02 | `apps/pc/src/main/server/routes/crawler.ts`（已存在） |
| R-43 | merge 删 `MergeItem.confidence`、`isLowConfidence` 与低置信分支 | TC-PC-01, TC-PC-02, TC-PC-03, TC-PC-04 | `apps/pc/src/main/library/merge.ts`（已存在） |
| R-44 | 目标缺失 / 分片失败整批 `ok:false` + `reverted`，不进 conflicts；覆盖语义不变 | TC-PC-03, TC-PC-05 | `merge.ts`、`apps/pc/test/crawler-confirm.test.ts`（已存在） |
| R-45 | PRD 存在；Begin 六文件与 `types/pc` 两文件无置信度门槛 / 三档色标 / `confidence REAL` / `low_confidence` / `confidence?: number` | TC-DOC-01, TC-DOC-05 | Begin `ui/pc/pages/crawler/{index.md,preview.html}` 等与 `types/pc/{index,pages}.md`（已存在，待改） |
| R-46 | Begin 设置页设计含 DeepSeek 组与本轮三组说明 | TC-DOC-02 | `docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md`（已存在，待改） |
| R-47 | P5 `index.md` 与 `spec.md` 各含「被本 PRD 修订」指向本 PRD 目录名 | TC-DOC-03, TC-DOC-04 | P5 两份文档顶部（已存在，待改） |
| R-48 | `pnpm check` exit 0 且末行 `check 全部通过` | TC-GATE-01 | 仓库根 `package.json`、`tools/dev/src/check.mjs`（已存在） |
| R-49 | typecheck 通过；既有用例与 parity 不回归 | TC-GATE-02, TC-GATE-03, TC-GATE-04 | `apps/pc/web`、全仓测试（已存在） |

## 2.1 S 条款表（TC → 条款 → 落点）

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-1 | `.umirc.ts` 壳层子路由追加 `/settings`；`layouts/menu.ts` 的 `NavGroup` 增 `settings`、`NAV_GROUPS` 追加第五项「设置」；`routes-config.test.ts` 改为业务路由 8 条 / 壳层子路由 6 项、`*` 兜底仍 1 条 | TC-SET-01 | `apps/pc/web/.umirc.ts`、`src/layouts/menu.ts`、`src/routes-config.test.ts`（已存在） |
| S-2 | `layouts/app-shell.tsx` 的 `SHELL_PAGES` 补 `'settings'`、`NAV_ICONS` 补 `settings` 字形；`/settings` 输出 `settings.sidebar` 与 `settings.topbar-meta`，第五项高亮归「设置」 | TC-SET-04, TC-SET-05 | `apps/pc/web/src/layouts/app-shell.tsx`、`app-shell.test.tsx`（已存在） |
| S-3 | 设置页在路由守卫内：未完成引导跳 `/onboarding`、无 token 跳 `/login`，无 token 不发业务请求 | TC-SET-07 | `apps/pc/web/src/guards/decide.ts`、`services/api.ts`（已存在） |
| S-4 | 设置页固定三组（资源目录 / 抓取与字幕 / DeepSeek），行结构「标题 + 说明 + 右侧控件」，逐项即时保存、无全局保存按钮；DeepSeek 组四行控件齐备且 Key 为密码型 | TC-SET-06 | `apps/pc/web/src/pages/settings/index.tsx`（待建） |
| S-5 | 资源目录读 `GET /api/config`（`resourceRoot ?? settings.resourcePath`），空态「未选择目录」；「更改目录」先 confirm（暂停抓取、停旧监听、不迁移、不删除），再 `file:pickFolder` → `POST /api/config/resource-root` body `{ path }`；「打开」走 `shell:openPath` | TC-SET-02 | `pages/settings/index.tsx`（待建）、`src/main/index.ts`（已存在） |
| S-6 | 校验失败（400/403/404/409/507）留原目录展示原因；取消 confirm 零副作用；`pickFolder` 返回 null 不提交 | TC-SET-09, TC-SET-10, TC-SET-11 | `pages/settings/index.tsx`（待建）、`src/main/config/settings.ts`（已存在） |
| S-7 | 改目录前若抓取在运行先 `POST /api/crawler/jobs/pause-all`（失败忽略）；`root-switch.ts` 的 `switchLibraryRoot` 按「停旧 watcher → scanAll → bindAll → buildShards → probePending（不等）→ 重启 watcher」同步执行；扫描失败记日志并在 `GET /api/config` 的可选 `rootSwitchError`（由 `registerConfigRoutes` 注入的 `getRootSwitchError` 提供）回传供行内提示；`onBatch` / `reconcile` 每次调 `createRootedBatchHandler(getRoot, run)` 现读 `config.getResourceRoot()`，不闭包捕获旧根 | TC-SET-08, TC-SET-12 | `apps/pc/src/main/library/root-switch.ts`（待建）、`apps/pc/test/settings-root.test.ts`（待建）、`apps/pc/src/main/index.ts`（已存在）、`apps/pc/src/main/server/routes/config.ts`、`apps/pc/src/main/server/routes/index.ts`（待改） |
| S-8 | 字幕 token 只显示「已配置 / 未配置」；保存 / 替换调 `POST /api/crawler/subtitle-token`，密码型不回显，成功只提示「已配置」 | TC-SET-03, TC-SET-15 | `pages/settings/index.tsx`（待建）、`src/main/server/routes/crawler.ts`（已存在） |
| S-9 | 新增 `DELETE /api/crawler/subtitle-token`：`requireSession`、调 `secrets.clear()`、返回 `{ ok: true, provider }`、无凭证幂等 200、未登录 401；路由层 `CrawlerSecrets` 接口补 `clear(): void` | TC-SET-13, TC-SET-16 | `apps/pc/src/main/server/routes/crawler.ts`、`test/routes.test.ts`（待改） |
| S-10 | 清除 token 必须二次 confirm，未登录 401 | TC-SET-14 | `pages/settings/index.tsx`（待建）、`routes/crawler.ts`（已存在） |
| S-11 | 新增 `apps/pc/src/main/config/deepseek.ts`：目录 `join(homedir(), '.Keeper')`，文件 `deepseek.json` 形状 `{ version, model, baseUrl, key }`，默认 `deepseek-flash` 与 `https://api.deepseek.com`；构造参数注入 `dir / cipher / fetchImpl / timeoutMs`（不新增环境变量） | TC-DS-STORE-01 | `apps/pc/src/main/config/deepseek.ts`（待建） |
| S-12 | Key 经 `safeStorage.encryptString` 后 base64 存 `key.value`，不落明文；`safeStorage` 不可用时只驻内存并 `persisted: false`，不降级写盘 | TC-DS-STORE-02, TC-DS-STORE-04 | `config/deepseek.ts`（待建）、`crawler/secrets.ts`（已存在） |
| S-13 | `GET /api/settings/deepseek` 只返回 `{ configured, persisted, model, baseUrl, defaults }`；`PUT` 校验 model 去空白非空、baseUrl 为 http/https 且去末尾 `/`、apiKey 省略 / 空串 / 纯空白不改 Key、非字符串 400、失败不写入 | TC-DS-STORE-03, TC-DS-STORE-05 | `server/routes/settings.ts`、`config/deepseek.ts`（待建） |
| S-14 | `DELETE /api/settings/deepseek/key` 清除落盘与内存 Key，返回 `configured: false` | TC-DS-STORE-06 | `server/routes/settings.ts`、`config/deepseek.ts`（待建） |
| S-15 | 读写复用 `atomicWriteJson` / `readJsonFile`；文件损坏回退默认值并保留原文件为 `.bak` 不崩；四个 DeepSeek 端点均 `requireSession` 未登录 401 | TC-DS-STORE-05 | `config/deepseek.ts`、`routes/settings.ts`（待建）、`config/atomic-json.ts`（已存在） |
| S-16 | 连通测试无 Key 返回 400 `{ error: 'not_configured', message }` | TC-DS-TEST-06 | `server/routes/settings.ts`（待建） |
| S-17 | 有 Key 时调 `fetchImpl(baseUrl + '/models')` + `Authorization: Bearer <key>`，`timeoutMs`（默认 10000）超时；成功返回 `{ ok: true, latencyMs }` | TC-DS-TEST-01 | `config/deepseek.ts`、`routes/settings.ts`（待建） |
| S-18 | 401/403 返 `kind:'unauthorized'`，其他非 2xx 返 `kind:'http'`，带 `status` 与 `message` | TC-DS-TEST-02, TC-DS-TEST-03 | `config/deepseek.ts`、`routes/settings.ts`（待建） |
| S-19 | 超时返 `kind:'timeout'`，网络异常返 `kind:'network'`；响应体与日志均不含 Key | TC-DS-TEST-04, TC-DS-TEST-05 | `config/deepseek.ts`、`routes/settings.ts`（待建） |
| S-20 | DeepSeek 页面「测试连通」展示成功耗时或失败分类文案；Model / Base URL 带「恢复默认」 | TC-DS-TEST-07 | `pages/settings/index.tsx`（待建） |
| S-21 | 抓取页源码内 `confidence` / `confidenceCell` / `row.confidence` 引用全部移除，`CONFIDENCE_MIN` 删除；`Row` 类型定义保持不动 | TC-CF-02 | `apps/pc/web/src/pages/crawler/index.tsx`（已存在） |
| S-22 | 待确认表 6 列（选择 / 标题 / 匹配作品 / 人员（导演·演员） / 状态 / 操作），无置信度列，人员仍第 4 格；列序断言改为新 6 列 | TC-CF-01, TC-CF-05 | `pages/crawler/index.tsx`、`crawler.test.tsx`（已存在） |
| S-23 | 批量确认 disabled 仅看 `pendingSelectedRows.length === 0`，去掉 `pendingLow` 计算、禁用条件与 title 提示 | TC-CF-04 | `pages/crawler/index.tsx`（已存在） |
| S-24 | 三处含「置信度不足」的弹窗 / 批量提示文案改为「未匹配到作品或缺少年份 / 季集」；抓取页 token 入口保留，弹窗文案改为指向设置页 | TC-CF-03 | `pages/crawler/index.tsx`（已存在） |
| S-25 | `match.ts` 删 `CONFIDENCE_THRESHOLD_PCT` / `scoreMatch` / `meetsThreshold` / `MatchVerdict.confidence`；`MatchVerdict` 为联合类型：matched 分支 `{ status: 'matched'; matchedIpId: string; reason: '唯一命中' }` 或 pending 分支 `{ status: 'pending'; matchedIpId: null; reason: string }`；`judgeMatch` 改布尔：命中 0 / 多候选 pending，恰 1 个且（年份双非空相等 或 季号与集号双非空各自相等）→ matched，否则 pending | TC-MATCH-01, TC-MATCH-02, TC-MATCH-05 | `apps/crawler/src/match/match.ts`（已存在） |
| S-26 | `pending` 原因文案固定三种：「没有标题命中」「标题命中 N 个」「缺少可核对的年份或季集」；matched 时 `reason === '唯一命中'` | TC-MATCH-03, TC-MATCH-04 | `match.ts`（已存在） |
| S-27 | `results.ts` 的 `ResultRow` 去 `confidence`、`toResultVM` 不输出该键；confirm 删 `low_confidence` 整批 422 与 `meetsThreshold`，保留 ids 非空 / 存在性 / 已忽略拒绝 / 已确认幂等 | TC-RES-01, TC-RES-02 | `apps/crawler/src/http/routes/results.ts`（已存在） |
| S-28 | `scheduler.ts` 的 INSERT 去掉 `confidence` 列与 `NULL` 字面量，占位符数量不变 | TC-SCHED-01 | `apps/crawler/src/job/scheduler.ts`（已存在） |
| S-29 | `matchPending` 的 SELECT 去 `confidence`、UPDATE 只写 `match_status / matched_ip_id` 两列三参；三文件源码无 `confidence` / `置信度` / `low_confidence` | TC-SCHED-02 | `match.ts`、`results.ts`、`scheduler.ts`（已存在） |
| S-30 | `CRAWLER_CHAIN.target = 3`，保留 `CRAWLER_V2`；`MigrationChain.steps` 支持函数步骤，`migrate.ts` 对函数步骤调用 `step(db)`（同事务）；v3 步骤执行 `ALTER TABLE crawl_result DROP COLUMN confidence` | TC-DB-01, TC-DB-02 | `db/migrations/base.ts`、`db/migrations/crawler.ts`、`db/migrate.ts`（待改） |
| S-31 | v3 步骤先查 `PRAGMA table_info(crawl_result)`，表不存在或列不存在直接返回（不抛 `no such table`），随后由修复路径补表 | TC-DB-03 | `db/migrations/crawler.ts`（待改） |
| S-32 | `repairOptionalTables` 改引不含 `confidence` 的 v3 形态 DDL（如 `CRAWLER_V3`），v3 库修复补表后仍无该列 | TC-DB-04 | `db/migrate.ts`、`db/migrations/crawler.ts`（待改） |
| S-33 | 既有断言改 3：`apps/crawler/test/db.test.ts` 与 `apps/pc/test/db-repair.test.ts` 的 `user_version` 期望；新增 `apps/pc/test/crawler-db-v3.test.ts` 覆盖 v2 升级保留行 / 新库直接 v3 / 缺表老库不抛错 | TC-DB-05, TC-DB-06 | 两测试文件（待改）、`apps/pc/test/crawler-db-v3.test.ts`（待建） |
| S-34 | PC `routes/crawler.ts` 删 `SidecarResultRow.confidence`（`:51`）与转发字段（`:259`）；两文件源码无 `confidence` / `isLowConfidence` | TC-PC-01, TC-PC-02 | `apps/pc/src/main/server/routes/crawler.ts`、`library/merge.ts`（已存在） |
| S-35 | `merge.ts` 删 `MergeItem.confidence`、`isLowConfidence` 与 `:134` 低置信分支；`conflicts` 只由字段差异（导演列表不同）触发 | TC-PC-03, TC-PC-04 | `merge.ts`（已存在） |
| S-36 | 目标缺失 / 分片失败整批返回 `{ ok: false, reason, reverted }` 且不进 `conflicts`；确认仍覆盖 `title / year`、非空扩展字段写入 | TC-PC-05 | `merge.ts`、`apps/pc/test/crawler-confirm.test.ts`（已存在） |
| S-37 | PRD 文件存在；Begin 六文件（`crawler/index.md`、`crawler/preview.html`、`servcies/pc/crawler/index.md`、`data-source.md`、`servcies/pc/library/index.md`、`ui/pc/index.html`）对 `置信度 ≥ 80` / `三档色标` / `confidence REAL` / `low_confidence` 命中为 0；`types/pc/index.md`、`types/pc/pages.md` 去掉 `confidence?: number` 与低置信相关说明 | TC-DOC-01, TC-DOC-05 | `docs/prds/20261220220000_Begin/**`（已存在，待改） |
| S-38 | Begin 设置页设计补 DeepSeek 组并标注「本轮只落三组」 | TC-DOC-02 | `docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md`（已存在，待改） |
| S-39 | P5 `index.md` 与 `spec.md` 头部各加一行「被本 PRD 修订」且含本 PRD 目录名；历史正文只增不改（删除行 0） | TC-DOC-03, TC-DOC-04 | `docs/prds/20261224080625-p5-crawler-subtitle/{index,spec}.md`（已存在，待改） |
| S-40 | 全量门 `pnpm check` exit 0 且末行 `check 全部通过` | TC-GATE-01 | 仓库根（已存在） |
| S-41 | typecheck 通过（`NAV_ICONS` 补键）；既有用例只按需改名 / 改夹具不删覆盖，parity 与 e2e 不回归 | TC-GATE-02, TC-GATE-03, TC-GATE-04 | `apps/pc/web`、全仓测试（已存在） |

## 3 技术方案

### 3.1 接口

- **`apps/pc/src/main/config/deepseek.ts`（待建）**
  - `export interface DeepSeekStatus { configured: boolean; persisted: boolean; model: string; baseUrl: string; defaults: { model: string; baseUrl: string } }`
  - `export interface DeepSeekOptions { dir?: string; cipher?: SafeStorageLike | null; fetchImpl?: typeof fetch; timeoutMs?: number }`
  - `export class DeepSeekConfig { constructor(opts?: DeepSeekOptions); getStatus(): DeepSeekStatus; update(patch: { model?: unknown; baseUrl?: unknown; apiKey?: unknown }): DeepSeekStatus; clearKey(): DeepSeekStatus; test(): Promise<DeepSeekTestResult> }`
  - `export class DeepSeekValidationError extends Error`：`update()` 校验失败（model 空、baseUrl 非 http(s)、apiKey 非字符串）抛此错误且不写盘；路由层捕获后返回 400 `{ error: 'bad_request', message }`。
  - `DEFAULT_DEEPSEEK = { model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' }`；`dir` 缺省 `join(homedir(), '.Keeper')`，文件 `deepseek.json`。
  - 写盘：复用 `atomicWriteJson` / `readJsonFile`（`config/atomic-json.ts:9` / `:39`）；读损坏 → 原文件改名为 `deepseek.json.bak` 并回退默认值；cipher 选择沿用 `CrawlerSecrets` 的 `SafeStorageLike` 判定与 base64 存法（`crawler/secrets.ts:111`）。
  - `DeepSeekTestResult = { ok: true; latencyMs: number } | { ok: false; kind: 'unauthorized' | 'http' | 'timeout' | 'network'; status?: number; message: string }`（`not_configured` 由路由层在无 Key 时返回 400，不进 `kind`）；`test()` 发 `fetchImpl(baseUrl + '/models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(timeoutMs) })`。
- **`apps/pc/src/main/server/routes/settings.ts`（待建，注册进 `routes/index.ts`）**
  - `routes/index.ts` 的 `RouteDeps` 增可选 `deepseek?: DeepSeekConfig` 与 `getRootSwitchError?: () => string | null`；`registerRoutes` 内调 `registerSettings(app, deps)`，缺省 `deps.deepseek ?? new DeepSeekConfig()`（生产运行共享同一实例；测试经 `apps/pc/test/helpers/server.ts` 注入假 cipher / 临时 dir，不写真实 `~/.Keeper`）。
  - `GET /api/settings/deepseek` → `DeepSeekStatus`。
  - `PUT /api/settings/deepseek` body `{ model?, baseUrl?, apiKey? }` → 校验通过返回 `DeepSeekStatus`；`DeepSeekValidationError` → 400 `{ error: 'bad_request', message }` 且不写盘。
  - `DELETE /api/settings/deepseek/key` → `DeepSeekStatus`（`configured: false`）。
  - `POST /api/settings/deepseek/test` → 200 `DeepSeekTestResult`；无 Key 400 `{ error: 'not_configured', message }`。
  - 四端点均 `requireSession(db, clock, req)`，未登录 401；错误体沿用现有 `{ error, message }` 形态，不新建错误码体系。
- **`apps/pc/src/main/server/routes/crawler.ts`（已存在，待改）**
  - 路由接口 `CrawlerSecrets` 补 `clear(): void`。
  - 新增 `DELETE /api/crawler/subtitle-token`：`needAuth` 不过 401；通过则 `deps.secrets.clear()` 并返回 `{ ok: true, provider: SECRETS_PROVIDER }`；无凭证时同样 200 幂等。
- **`apps/pc/src/main/server/routes/config.ts`（已存在，待改）**
  - `registerConfigRoutes(app, deps)` 的 deps 增可选 `getRootSwitchError?: () => string | null`；`GET /api/config` 响应在错误非空时附加可选字段 `rootSwitchError: string`（为空时**不出现该键**，既有响应形状不变）。
- **`apps/pc/src/main/library/root-switch.ts`（待建）**
  - `export interface RootSwitchHooks { stopWatcher(): void; scanAll(root: string): void; bindAll(root: string): void; buildShards(): void; probePending(root: string): void; startWatcher(root: string): void }`
  - `export function switchLibraryRoot(hooks: RootSwitchHooks, newRoot: string, onError?: (stage: string, err: unknown) => void): { ok: boolean; message?: string }`：按顺序执行 `stopWatcher → scanAll → bindAll → buildShards → probePending（调用即返回）→ startWatcher`；任一中间阶段抛错经 `onError(stage, err)` 上报并继续走到 `startWatcher`，返回值标 `ok:false` + `message`。
  - `export function createRootedBatchHandler(getRoot: () => string | null, run: (root: string) => void): () => void`：返回的回调每次调用都现读 `getRoot()`，根为空直接跳过；`main/index.ts` 的 `watcher` 的 `onBatch` 与 `reconcile` 改用该工厂，不闭包捕获旧 `mediaRoot`。
  - `apps/pc/src/main/index.ts` 订阅 `config.onConfigChanged`：`kind === 'root'` 时取新根调 `switchLibraryRoot`（hooks 用现有 `watcher.stop`、`scanAll`、`bindAll`、`buildShards`、`probePending`、`startWatcher`），同时把最近一次 `rootSwitchError` 记入模块级变量，经 `registerRoutes(appInstance, { ..., getRootSwitchError: () => rootSwitchError })` 注入供 `GET /api/config` 可选回传（字段不存在时不影响既有响应形状）；切换开始前清空该变量。
- **`apps/pc/web/src/pages/settings/index.tsx`（待建）**
  - 三组：资源目录（当前路径、「打开」、「更改目录」）、抓取与字幕（token 已配置 / 未配置、密码型输入、保存 / 清除 + confirm）、DeepSeek（Key 密码型 + 占位「已配置，留空保持不变」+ 清除、Model、Base URL、恢复默认、测试连通）。
  - 目录切换：confirm → `pickFolder`（null 直接返回）→ `POST /api/crawler/jobs/pause-all`（失败忽略）→ `POST /api/config/resource-root` → 成功后重新拉 `GET /api/config` 刷新本页（响应带 `rootSwitchError` 时在行内提示，路径保持新根）；失败按接口返回的错误码展示原因并保留原路径。
- **测试辅助 `apps/pc/test/helpers/server.ts`（已存在，待改）**
  - `startTestServer(deps)` 增可选 `deepseek?: DeepSeekConfig` 与 `getRootSwitchError?: () => string | null`，原样透传给 `registerRoutes`，供 `settings-deepseek.test.ts` / `settings-root.test.ts` 注入临时 dir、假 cipher 与错误通道，不写真实 `~/.Keeper`。
- **前端路由 / 侧栏（已存在，待改）**
  - `.umirc.ts` 壳层子路由追加 `{ path: '/settings', component: '@/pages/settings' }`；`menu.ts` 的 `NavGroup` 增 `'settings'`、`NAV_GROUPS` 追加 `{ key: 'settings', label: '设置', path: '/settings' }`；`app-shell.tsx` 的 `SHELL_PAGES` 加 `'settings'`、`NAV_ICONS` 补 `settings` 字形；`routes-config.test.ts` 与 `app-shell.test.tsx` 断言同步。

### 3.2 数据

- **DeepSeek 配置（新增，用户目录）**：`~/.Keeper/deepseek.json`
  - `{ version: 1, model: string, baseUrl: string, key: { encoding: 'safeStorage', value: string } | null }`
  - `key.value` 为 `safeStorage.encryptString(key)` 的 base64；`safeStorage` 不可用时 `key` 记为 `null` 且 Key 只驻进程内存，`getStatus()` 返回 `persisted: false`。
  - 写入沿用 `atomicWriteJson`（临时文件 + rename）；不写 `config.json`、不写 `resource`、不写 `<dataRoot>/secrets.json`。
  - 默认值 `model: 'deepseek-flash'`、`baseUrl: 'https://api.deepseek.com'`；`baseUrl` 存前去掉末尾 `/`。
- **`apps/pc/src/main/db/migrations/base.ts`**：`MigrationChain.steps` 类型放宽为 `Record<number, string | ((db: DatabaseSync) => void)>`（向后兼容所有既有字符串步骤）。
- **`apps/pc/src/main/db/migrations/crawler.ts`**：保留 `CRAWLER_V2`；新增 `CRAWLER_V3_STEP: (db: DatabaseSync) => void`：`PRAGMA table_info(crawl_result)` 无该表或无 `confidence` 列则直接返回；否则 `db.exec('ALTER TABLE crawl_result DROP COLUMN confidence')`；`CRAWLER_CHAIN = { target: 3, steps: { 1: ..., 2: CRAWLER_V2, 3: CRAWLER_V3_STEP } }`。
- **`apps/pc/src/main/db/migrate.ts`**：执行迁移步骤时按 `typeof step === 'function'` 分支调用 `step(db)` / `db.exec(step)`，仍在同一事务与迁移前备份逻辑内；`:88` 的 `db.exec(chain.steps[1])` 收窄为 `const step1 = chain.steps[1]; if (typeof step1 !== 'function') db.exec(step1)`；`repairOptionalTables` 的 crawler 表 DDL 改用不含 `confidence` 的 `CRAWLER_V3` 形态。
- **`crawler.db`**：`crawl_result` 删除 `confidence REAL` 列；既有行保留；`PRAGMA user_version` 升 3；降级回滚依赖迁移前自动备份 `backup/crawler.db-v2-<时间戳>.db`（`migrate.ts:53-63`，只留最近 3 份；升级后先确认该备份存在）。
- **`library.db` / Android / resource 分片**：本 PRD 不改结构。
- **`<dataRoot>/secrets.json`**：结构不变（assrt token），只新增「清除」入口，固定走 `secrets.clear()` 的 `rmSync(file, { force: true })` 删文件语义（不写 `{ provider: 'assrt', token: null }` 占位），不迁移旧数据。

### 3.3 失败面

- **DeepSeek 配置**：`model` 空 / `baseUrl` 非 http(s) / `apiKey` 非字符串 → 400 不写盘、旧值保留；磁盘只读或写盘失败 → 抛可读错误、响应 500 类且旧文件保留；`deepseek.json` 损坏 → 改名 `.bak` 回退默认值不崩；`safeStorage` 不可用 → 仅内存 Key、`persisted:false`、不落明文，重启后 `configured:false`；`test()`：无 Key → 400 `not_configured`，401/403 → `unauthorized`，其他非 2xx → `http`，超时 → `timeout`，连接错误 → `network`；任何响应、日志、错误 message 不含 Key。
- **设置页 / 资源目录**：`POST /api/config/resource-root` 校验失败（400/403/404/409/507）不触发 `kind:'root'` 事件、页面保留原路径并展示原因；`pickFolder` 返回 `null` 不调接口；`pause-all` 失败被忽略不影响切换；`switchLibraryRoot` 中间阶段抛错经 `onError` 记日志、仍尝试以新根重启 watcher，并把 `rootSwitchError` 带回页面行内提示，不回滚配置路径、不删旧目录；旧目录文件原样保留。
- **字幕 token**：未登录 401；`POST` 空 token 仍 400（既有行为不变）；`DELETE` 无凭证 200 幂等；`secrets.clear()` 后 `GET secrets-status` 返回已配置 `false`；清除后抓取页 token 入口与设置页状态同步刷新。
- **去置信度匹配 / 接口**：`judgeMatch` 无标题命中 0 → `pending`（「没有标题命中」）、多候选 → `pending`（「标题命中 N 个」）、唯一命中但既无年份相等也无季集相等 → `pending`（「缺少可核对的年份或季集」）；`confirm` 仍拒绝空 ids、未知 id、已忽略、已确认重复（除 `low_confidence` 外既有分支全部保留）；`confidence` 不存在的旧响应或旧客户端不报错（可选字段读取）。
- **crawler.db v3 迁移**：迁移失败整事务回滚、保留 v2 原库与备份；「version=2 但缺 crawl_* 表」的库 v3 步骤跳过、随后修复路径补表且表不含 `confidence`；`user_version` 高于 target 拒绝打开（既有）；`repairOptionalTables` 不会补回 `confidence` 列。
- **合并**：`conflicts` 只由字段差异（如导演列表不同）触发；目标缺失（`merge.ts:185`）与分片失败（`:273-278`）整批返回 `{ ok:false, reason, reverted }`；覆盖语义不变（确认覆盖 `title / year`，其余非空字段写入）。

## 4 验收判据

全部沿用 PRD §5.2 V-1..V-11 的机判命令与期望（testcase §2 逐条展开），要点：

- B0（V-10）：`Test-Path` PRD 为 True；Begin 六文件 `置信度 ≥ 80 / 三档色标 / confidence REAL / low_confidence` 命中 0；Begin 设置页设计含 `DeepSeek`；P5 `index.md` 与 `spec.md` 各自含「被本 PRD 修订」且含本 PRD 目录名。
- B1（V-4 / V-5 及 V-3 后端）：`cd apps\pc; node --test test/settings-deepseek.test.ts test/routes.test.ts` → `# fail 0`；输出含 `TC-DS-STORE` / `TC-DS-TEST`；`DELETE /api/crawler/subtitle-token` 清除 / 幂等 / 401 用例绿。
- B2（V-7 / V-8 / V-9）：`cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts test/db.test.ts` → `# fail 0`；`cd apps\pc; node --test test/crawler-db-v3.test.ts test/db-repair.test.ts test/db.test.ts test/crawler-confirm.test.ts test/crawler-merge.test.ts test/routes.test.ts` → `# fail 0`；`Select-String` 对 `match.ts / results.ts / scheduler.ts` 与 `routes/crawler.ts / merge.ts` 的置信度关键词 `.Count` 为 0。
- B3（V-1 / V-2 / V-3）：`cd apps\pc\web; pnpm exec vitest run src/routes-config.test.ts src/layouts/app-shell.test.tsx src/pages/settings/settings.test.tsx` → exit 0，输出含 `TC-SET-01` / `TC-SET-02` / `TC-SET-03`；`cd apps\pc; node --test test/settings-root.test.ts` → `# fail 0`。
- B4（V-6 / V-11）：`Select-String` 对 `apps\pc\web\src\pages\crawler\index.tsx` 的 `置信度 / confidence / CONFIDENCE_MIN` `.Count` 为 0；`cd apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx` → exit 0，输出含 `TC-CF-01`；`pnpm check` → exit 0，末行 `check 全部通过`。
- 人工项（testcase §5.3）：4 条按 testcase 清单留证（TC-SET-14 字幕 token 保存后不回显、TC-DOC-04 P5 历史正文 diff 只增不删、TC-DOC-05 Begin 全库剩余命中逐条判定、TC-GATE-03 既有用例只改名 / 改夹具不删覆盖对照）。

## 4.1 check 使用点表（命令 / 节点 / 出处）

| 命令 | 节点 | 出处 |
|---|---|---|
| `pnpm check`，末行 `check 全部通过` | 批出口 / 交付 | `package.json:9`、`tools/dev/src/check.mjs:36` |
| `cd apps\pc; node --test test/settings-deepseek.test.ts test/routes.test.ts`，`# fail 0` | B1 出口 | PRD §4 B1、§5.2 V-4 / V-5 |
| `cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts test/db.test.ts`，`# fail 0` | B2 出口 | PRD §4 B2、§5.2 V-7 / V-8 |
| `cd apps\pc; node --test test/crawler-db-v3.test.ts test/db-repair.test.ts test/db.test.ts test/crawler-confirm.test.ts test/crawler-merge.test.ts test/routes.test.ts`，`# fail 0` | B2 出口 | PRD §4 B2、§5.2 V-8 / V-9 |
| `cd apps\pc\web; pnpm exec vitest run src/routes-config.test.ts src/layouts/app-shell.test.tsx src/pages/settings/settings.test.tsx`，exit 0 | B3 出口 | PRD §4 B3、§5.2 V-1 / V-2 / V-3 |
| `cd apps\pc; node --test test/settings-root.test.ts`，`# fail 0` | B3 出口 | PRD §4 B3、§5.2 V-2 |
| `cd apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx`，exit 0 | B4 出口 | PRD §4 B4、§5.2 V-6 |
| `cd apps\pc\web; pnpm --filter @keeper/pc-web test:parity`，输出含 `missing=0` | B4 / 交付 | PRD §5.2 V-11、`apps/pc/web/package.json:13` |

> **应有档**（只读，机推）：全量（跨 PC 主进程 / pc-web / crawler，改数据库 schema 与 HTTP 契约）。

## 5 修订记录

| 编号 | 日期 | 级别 | 位置 | 原文问题 | 改法 | 复核判据 |
|---|---|---|---|---|---|---|
| R-1 | 2026-12-25 | P1 | §1、§3、§4 | 初版未裁定 testcase §6 P-1..P-9、未定 root 切换落点与同步时机、未定 `steps` 类型、未定 `rootSwitchError` 通道 | 见 §1 P-1..P-9 与 §3.1/§3.2 逐点落定；§4 人工项按 testcase §5.3 四条对齐；`RouteDeps` 注入与 `migrate.ts:88` 收窄写入 §3.1/§3.2 | 三方第 2 轮定向复评通过（见 `.session/reviews/2026-12-25-panel-pc-settings-design/submission.md`） |
