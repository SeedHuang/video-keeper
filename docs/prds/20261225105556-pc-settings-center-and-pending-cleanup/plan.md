# PC 设置页、DeepSeek 接入配置与待确认页去置信度 — 实施计划（plan）

> **For agentic workers:** REQUIRED SUB-SKILL: 用 `executing-plans`（内联逐批）或 `subagent-driven-development`（每 Task 一个子代理 + 两段评审）执行。步骤用 `- [ ]` 跟踪。
> **设计档**：全量｜**N**：3｜**Spec**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/spec.md`
> **来源 PRD**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md`（已定稿，Q-1..Q-9 全裁 A）
> **Testcase**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/testcase.md`
> **交付签名**：plan｜执行人（designing-testcase-first 代回填）｜正文基线 fc036ba｜证据 `pnpm check` 末行 `check 全部通过`

## Goal

按已定稿 PRD 一次落地三块：PC 侧栏第五项「设置」页（资源目录 / 抓取与字幕 token / DeepSeek 三组）、DeepSeek 配置存 `~/.Keeper/deepseek.json` 且 Key 加密不回显 + `GET /models` 连通测试、待确认页及前后端去置信度（页面列 / 门槛 / 接口 / 匹配打分 / merge 低置信分支 / `crawl_result.confidence` 列与 crawler.db v3 迁移）；全量 63 条 TC 逐条有可复跑验收命令。

## Architecture

- **文档层（B0）**：Begin 设计源六文件删改置信度条款；`ui/pc/pages/settings/index.md` 补 DeepSeek 组与「本轮三组」；P5 `index.md` / `spec.md` 顶部只增「被本 PRD 修订」指向。
- **主进程设置与凭证（B1）**：新增 `config/deepseek.ts`（`~/.Keeper/deepseek.json`、safeStorage、原子写）与 `routes/settings.ts`（GET/PUT/DELETE key/test，`requireSession`）；`routes/crawler.ts` 的 `CrawlerSecrets` 补 `clear()` 并新增 `DELETE /api/crawler/subtitle-token`。
- **crawler 与数据迁移（B2）**：`match.ts` 布尔化判定、`results.ts` 去字段与 `low_confidence`、`scheduler.ts` 去列；`migrations/base.ts` 允许函数步骤，`migrations/crawler.ts` v3 drop column（带 `PRAGMA table_info` 守卫），`migrate.ts` 修复 DDL 改 v3 形态；PC `routes/crawler.ts` 与 `library/merge.ts` 去 confidence / isLowConfidence。
- **pc-web 设置页（B3）**：`.umirc.ts`、`menu.ts`、`app-shell.tsx` 接 `/settings` 第五项；新增 `pages/settings/{index.tsx,settings.test.tsx}`；`library/root-switch.ts` + `main/index.ts` 订阅 root 事件停旧 watcher / 新根扫描 / 重启 watcher + `settings-root.test.ts`。
- **收尾（B4）**：抓取页去置信度列 / 提示 / 批量门槛与文案；全量测试、parity、`pnpm check`、交付签名与证据。

## Tech Stack

Node 24（`node:sqlite`、`node:test`）+ TypeScript + pnpm workspace；Electron + React + UmiJS（`apps/pc/web`，antd 覆写层）；无新增依赖；PowerShell 5（命令只用 `;` 分隔）。

## Spec

`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/spec.md`：§1 结论与 testcase §6 分歧裁定（P-1..P-9）、§2 R 承接表（49 行）、§2.1 S 条款表（41 行覆盖 63 条 TC）、§3 技术方案、§4 验收判据、§4.1 check 使用点表、§5 修订记录。

## Global Constraints

- 设置页本轮只做三组（资源目录 / 抓取与字幕 / DeepSeek）；Begin 其余五组留给 P7。
- DeepSeek Key 只存 `~/.Keeper/deepseek.json` 且 `safeStorage` 加密；任何响应、页面、日志、`config.json`、`resource` 不出现明文 Key。
- `safeStorage` 不可用时 Key 只驻内存 `persisted:false`，不降级写盘；默认 `deepseek-flash` 与 `https://api.deepseek.com`。
- 连通测试只用 `GET {baseUrl}/models` + Bearer，10s 超时，不消耗 token。
- 去置信度按 Q-6/Q-7/Q-8 已裁 A：匹配布尔判定；`conflicts` 只由字段差异触发；目标缺失 / 分片失败整批 `ok:false` + `reverted`。
- crawler.db 升 v3 仅 v2→v3 前向迁移，旧行保留；迁移失败回滚并保留备份；`repairOptionalTables` 不得补回 `confidence` 列。
- PowerShell 5 兼容：命令用 `;`，不写 `&&` / `??`；不自动 `git commit`（按批交付时由仓库流程提交）。

## current.json

```json
{
  "task": "pc-settings-center-and-pending-cleanup",
  "prd": "docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md",
  "testcase": "docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/testcase.md",
  "spec": "docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/spec.md",
  "plan": "docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/plan.md",
  "tier": "full",
  "status": "planned",
  "batches": ["B0", "B1", "B2", "B3", "B4"]
}
```

## Tasks

| Task | 批次 | 内容 | 出口命令 |
|---|---|---|---|
| T1 | B0 | Begin 六文件删改置信度条款；settings 设计补 DeepSeek 组与三组说明；P5 `index.md` / `spec.md` 顶部只增修订指向 | V-10 的 `Test-Path` + `Select-String` 四组命令全过 |
| T2 | B1 | `config/deepseek.ts`（`~/.Keeper/deepseek.json`、safeStorage 加密、损坏回退 .bak、复用 atomic-json）；`routes/settings.ts`（`registerSettings`，GET/PUT/DELETE key/POST test、`requireSession`）+ `RouteDeps.deepseek` 注册 + `test/helpers/server.ts` 注入 + `test/settings-deepseek.test.ts` | `cd apps\pc; node --test test/settings-deepseek.test.ts` → `# fail 0` |
| T3 | B1 | `routes/crawler.ts` 的 `CrawlerSecrets` 补 `clear(): void`；新增 `DELETE /api/crawler/subtitle-token`（幂等 200、未登录 401）+ `test/routes.test.ts` 用例 | `cd apps\pc; node --test test/routes.test.ts` → `# fail 0` |
| T4 | B2 | crawler：`match.ts` 布尔判定 + 去阈值/打分/confidence、SELECT/UPDATE 改造；`results.ts` 去 `ResultRow.confidence`、`toResultVM`、`low_confidence` 422；`scheduler.ts` INSERT 去列；改 `match.test.ts` / `confirm.test.ts`（`db.test.ts` 的 `user_version` 期望留 T5） | `cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts` → `# fail 0` |
| T5 | B2 | PC：`migrations/base.ts` 放宽 steps；`migrations/crawler.ts` v3（PRAGMA 守卫 + DROP COLUMN）与 `CRAWLER_V3` DDL；`migrate.ts` 函数步骤与修复 DDL；新增 `test/crawler-db-v3.test.ts`，改 `db-repair.test.ts` 期望 3 | `cd apps\pc; node --test test/crawler-db-v3.test.ts test/db-repair.test.ts test/db.test.ts` → `# fail 0` |
| T6 | B2 | PC：`routes/crawler.ts` 删 `SidecarResultRow.confidence` 与转发；`library/merge.ts` 删 `MergeItem.confidence` / `isLowConfidence` / 低置信分支，保持冲突与回滚口径；改夹具 `crawler-confirm.test.ts` / `crawler-merge.test.ts` | `cd apps\pc; node --test test/routes.test.ts test/crawler-confirm.test.ts test/crawler-merge.test.ts` → `# fail 0` |
| T7 | B3 | 新增 `library/root-switch.ts`（`switchLibraryRoot` hooks 注入、错误仍重启 watcher；`createRootedBatchHandler` 现读新根）；`routes/config.ts` / `routes/index.ts` 经 `getRootSwitchError` 让 `GET /api/config` 可选回传 `rootSwitchError`；`main/index.ts` 订阅 `onConfigChanged(kind:'root')` 并接线 `onBatch` / `reconcile`；新增 `test/settings-root.test.ts`（含扫描失败不回滚、同根幂等、onBatch 新根） | `cd apps\pc; node --test test/settings-root.test.ts` → `# fail 0` |
| T8 | B3 | 新增 `pages/settings/{index.tsx,settings.test.tsx}`（三组 + `TC-SET-01/02/03`）；改 `.umirc.ts`、`menu.ts`、`app-shell.tsx`、`routes-config.test.ts`、`app-shell.test.tsx` | `cd apps\pc\web; pnpm exec vitest run src/routes-config.test.ts src/layouts/app-shell.test.tsx src/pages/settings/settings.test.tsx` exit 0 |
| T9 | B4 | `pages/crawler/index.tsx` 去置信度列 / `CONFIDENCE_MIN` / `pendingLow` / 置灰 / 三处文案；保留 token 入口并改文案指向设置页；改 `crawler.test.tsx`（6 列、`TC-CF-01`） | `cd apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx` exit 0 |
| T10 | B4 | 跨批回归、parity、`pnpm check`、交付签名与证据回填（testcase / spec / plan） | `pnpm check` → exit 0，末行 `check 全部通过` |

### Task T1：文档修订（B0）

**Files：**
- Modify：`docs/prds/20261220220000_Begin/ui/pc/pages/crawler/index.md`、`ui/pc/pages/crawler/preview.html`、`servcies/pc/crawler/index.md`、`data-source.md`、`servcies/pc/library/index.md`、`ui/pc/index.html`、`types/pc/index.md`、`types/pc/pages.md`
- Modify：`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md`（补 DeepSeek 组 + 本轮三组说明）
- Modify：`docs/prds/20261224080625-p5-crawler-subtitle/index.md`、`spec.md`（顶部只增「被本 PRD 修订」指向，含本 PRD 目录名）

**Interfaces：** 无运行时代码；产出「设计源无 `置信度 ≥ 80` / `三档色标` / `confidence REAL` / `low_confidence` 残留」的文档基线。

- [x] Step 1：按 Begin 设计删改置信度条款（页面三档色标 / 批量 ≥80 / 页面不重算置信度 / 类型 `CrawlResultVM.confidence` / 建表列），保留修订记录句。
- [x] Step 2：在 `ui/pc/pages/settings/index.md` 增「DeepSeek」组（API Key 只显示已配置 / 未配置、Model 默认 `deepseek-flash`、Base URL 默认 `https://api.deepseek.com`、测试连通走 `GET /models`）并注明「本轮只落三组，其余五组留 P7」。
- [x] Step 3：在 P5 两份文件顶部各加一行：`> **被本 PRD 修订**：docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md（去置信度：Q-6/Q-7/Q-8）`，正文一字不删。
- [x] Step 4：跑 V-10 四组命令：`Test-Path` 输出 `True`；Begin 六文件 `Select-String -Pattern '置信度 ≥ 80','三档色标','confidence REAL','low_confidence' -SimpleMatch` 计数 0；settings 设计 `DeepSeek` 计数 ≥1；P5 两文件各含「被本 PRD 修订」。不通过则回到 Step 1–3。

### Task T2：DeepSeek 配置与设置路由（B1）

**Files：**
- Create：`apps/pc/src/main/config/deepseek.ts`、`apps/pc/src/main/server/routes/settings.ts`、`apps/pc/test/settings-deepseek.test.ts`
- Modify：`apps/pc/src/main/server/routes/index.ts`（`RouteDeps` 增 `deepseek?: DeepSeekConfig`，调 `registerSettings`）、`apps/pc/src/main/index.ts`（构造并注入 `DeepSeekConfig`）、`apps/pc/test/helpers/server.ts`（透传 `deepseek`，测试不写真实 `~/.Keeper`）

**Interfaces：**
- Consumes：`config/atomic-json.ts` 的 `atomicWriteJson` / `readJsonFile`；`crawler/secrets.ts` 的 `SafeStorageLike` 与加密方式；`routes/crawler.ts` 的 `requireSession` 风格。
- Produces：`DeepSeekConfig`（`getStatus / update / clearKey / test`；校验失败抛 `DeepSeekValidationError`）与 `registerSettings(app, deps)` 注册的 `GET/PUT/DELETE/POST /api/settings/deepseek*`（状态形状 `{ configured, persisted, model, baseUrl, defaults }`；`test` 返回 `{ ok: true, latencyMs }` 或 `{ ok: false, kind, status?, message }`，无 Key 由路由层返 400 `not_configured`）。

- [x] Step 1：先写失败测试 `settings-deepseek.test.ts`（标题含 `TC-DS-STORE-01..06` / `TC-DS-TEST-01..07`）：默认值、写入 `dir/deepseek.json` 不含明文测试 Key、`GET` 无 `key` 字段、PUT 空串不改 Key / 非字符串 400、`DELETE .../key` 后 `configured:false`、`safeStorage` 不可用 `persisted:false` 且不落盘、损坏文件回退默认并留 `.bak`、四端点未登录 401、`test()` 的 `not_configured` / 200 / 401 / 500 / 超时 / 网络分支（注入 fake `cipher` / `fetchImpl`）。
- [x] Step 2：运行 `cd apps\pc; node --test test/settings-deepseek.test.ts`，确认失败（模块未建）。
- [x] Step 3：实现 `config/deepseek.ts` 与 `routes/settings.ts`，在 `routes/index.ts` 调 `registerSettings` 注册路由并给 `RouteDeps` 增 `deepseek?`（测试辅助 `startTestServer` 透传）；`baseUrl` 存前去尾部 `/`；`AbortSignal.timeout(timeoutMs ?? 10000)`；任何分支不打印 Key；校验失败抛 `DeepSeekValidationError` 并在路由层转 400。
- [x] Step 4：重跑 Step 2 命令至 `# fail 0`，再跑 `cd apps\pc; node --test test/db.test.ts test/routes.test.ts` 确认未破坏既有路由（`routes.test.ts` 若对路由清单有断言，同步加入新路径）。
- [x] Step 5：交付前自查 `GET /api/settings/deepseek` 响应与 `deepseek.json` 均无明文 Key；记录到 Task 完成说明。

### Task T3：字幕 token 清除接口（B1）

**Files：**
- Modify：`apps/pc/src/main/server/routes/crawler.ts`（路由接口 `CrawlerSecrets` 补 `clear(): void`；新增 `DELETE /api/crawler/subtitle-token`）
- Modify：`apps/pc/test/routes.test.ts`（新增清除 / 幂等 / 未登录 401 用例，标题含 `TC-SET-13/14/16` 对应字样）
- Test：`apps/pc/web/src/pages/settings/settings.test.tsx`（页面侧在 T8 实现；此处只测后端）

**Interfaces：**
- Consumes：`CrawlerSecrets.clear()`（`apps/pc/src/main/crawler/secrets.ts:107`）、`SECRETS_PROVIDER`、`needAuth` / `requireSession`。
- Produces：`DELETE /api/crawler/subtitle-token` → `200 { ok: true, provider: 'assrt' }`（无凭证同样 200）；未登录 401。

- [x] Step 1：在 `routes.test.ts` 写失败用例：已保存 token → DELETE 200 → `GET /api/crawler/secrets-status` 返回 `configured:false`；再次 DELETE 仍 200；无 session 401。
- [x] Step 2：实现 `clear()` 接口声明与 DELETE 端点（不改变 `POST /api/crawler/subtitle-token` 对空 token 的既有 400 行为）。
- [x] Step 3：跑 `cd apps\pc; node --test test/routes.test.ts` → `# fail 0`。

### Task T4：crawler 去置信度后端（B2）

**Files：**
- Modify：`apps/crawler/src/match/match.ts`、`apps/crawler/src/http/routes/results.ts`、`apps/crawler/src/job/scheduler.ts`
- Test：`apps/crawler/test/match.test.ts`、`apps/crawler/test/confirm.test.ts`

**Interfaces：**
- Consumes：Q-7 已裁 A 判定（唯一标题 + 年份相等 或 季集各自相等 → `matched`）；Q-6 去 `confidence`。
- Produces：`judgeMatch` 返回 `MatchVerdict = { status: 'matched'; matchedIpId: string; reason: '唯一命中' } | { status: 'pending'; matchedIpId: null; reason: string }`（无 `confidence` 字段）。

- [x] Step 1：改测试——`match.test.ts` 删 `confidence thresholds` 用例，改为四类判定（唯一标题 + 年份同 → matched；唯一标题 + 季集同 → matched；仅标题同 → pending「缺少可核对的年份或季集」；0 / 多候选 pending 原因；标题含 `TC-MATCH-01..05`）；`confirm.test.ts` 删 `batch rejects low confidence` 422 用例，改为「含 pending 项不再因置信度 422，仍按存在性 / 已忽略 / 已确认拦截（`TC-RES-01/02`）」；`db.test.ts` 的 `user_version` 期望改 3 留到 T5 与迁移同批（`TC-SCHED-01/02` / `TC-DB` 由 T5 核）。
- [x] Step 2：跑 `cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts`，确认新用例失败。
- [x] Step 3：改 `match.ts`（删 `CONFIDENCE_THRESHOLD_PCT` / `scoreMatch` / `meetsThreshold` / `MatchVerdict.confidence`；`matchPending` 的 SELECT 去 `confidence`、UPDATE 改 `match_status=?, matched_ip_id=? WHERE id=?`）与 `results.ts`（`ResultRow` 去字段、`toResultVM` 不输出、confirm 删 `low_confidence` 校验）与 `scheduler.ts`（INSERT 去 `confidence` 列与 `NULL` 字面量，占位符数量不变）。
- [x] Step 4：跑 `cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts` → `# fail 0`；并自查三文件 `(Select-String -Path apps\crawler\src\match\match.ts,apps\crawler\src\http\routes\results.ts,apps\crawler\src\job\scheduler.ts -Pattern 'confidence','置信度','low_confidence' -SimpleMatch).Count` 为 `0`（注：`test/db.test.ts` 在 T5 迁移后转绿，见 T5 出口）。

### Task T5：crawler.db v3 迁移（B2）

**Files：**
- Modify：`apps/pc/src/main/db/migrations/base.ts`、`apps/pc/src/main/db/migrations/crawler.ts`、`apps/pc/src/main/db/migrate.ts`
- Test：`apps/pc/test/crawler-db-v3.test.ts`（待建）、`apps/pc/test/db-repair.test.ts`（期望 3）、`apps/pc/test/db.test.ts`、`apps/crawler/test/db.test.ts`

**Interfaces：**
- Produces：`MigrationChain.steps: Record<number, string \| ((db: DatabaseSync) => void)>`；`CRAWLER_CHAIN.target = 3`；`CRAWLER_V3` 建表 DDL（无 `confidence`）。

- [x] Step 1：写失败测试 `crawler-db-v3.test.ts`：v2 实库（含 `crawl_result.confidence` 与一行数据）升级后 `PRAGMA table_info(crawl_result)` 无 `confidence` 且行仍在；新库直接 `user_version=3`；「version=2 但无 crawl_* 表」的库升级不抛错且随后修复补出无 `confidence` 的表。
- [x] Step 2：放宽 `steps` 类型、在 `migrate.ts` 按函数 / 字符串分支执行步骤（同一事务），`:88` 的 `db.exec(chain.steps[1])` 同步按 `typeof step1 !== 'function'` 收窄，实现 `CRAWLER_V3_STEP`（先 `PRAGMA table_info(crawl_result)` 守卫再 `ALTER TABLE crawl_result DROP COLUMN confidence`），`repairOptionalTables` 的 crawler DDL 改用 `CRAWLER_V3`。
- [x] Step 3：把 `db-repair.test.ts` 与 `apps/crawler/test/db.test.ts` 的 `user_version` 期望改 3。
- [x] Step 4：跑 `cd apps\pc; node --test test/crawler-db-v3.test.ts test/db-repair.test.ts test/db.test.ts` → `# fail 0`；跑 `cd apps\crawler; node --test test/db.test.ts` → `# fail 0`。

### Task T6：PC 路由与合并去置信度（B2）

**Files：**
- Modify：`apps/pc/src/main/server/routes/crawler.ts`（删 `SidecarResultRow.confidence` 与转发字段）
- Modify：`apps/pc/src/main/library/merge.ts`（删 `MergeItem.confidence`、`isLowConfidence`、低置信 conflicts 分支）
- Test：`apps/pc/test/crawler-confirm.test.ts`、`apps/pc/test/crawler-merge.test.ts`、`apps/pc/test/routes.test.ts`

**Interfaces：**
- Consumes：Q-8 已裁 A：`conflicts` 只由字段差异触发；目标缺失 / 分片失败整批 `{ ok:false, reason, reverted }`。
- Produces：`MergeItem` 无 `confidence` 字段；`GET /api/crawler/results` 转发对象无 `confidence`。

- [x] Step 1：改夹具与断言（`seedResult` / `MergeItem` 去 `confidence`；推进门 / 合并用例改为「无置信度字段仍正常写入、导演差异进 conflicts、目标缺失 / 分片失败 ok:false + reverted」）。
- [x] Step 2：改 `routes/crawler.ts` 与 `merge.ts`，删低置信分支但不改覆盖语义（确认覆盖 `title / year`，其余字段非空写入）。
- [x] Step 3：跑 `cd apps\pc; node --test test/routes.test.ts test/crawler-confirm.test.ts test/crawler-merge.test.ts` → `# fail 0`；自查 `(Select-String -Path apps\pc\src\main\server\routes\crawler.ts,apps\pc\src\main\library\merge.ts -Pattern 'confidence','isLowConfidence' -SimpleMatch).Count` 为 `0`。

### Task T7：改目录 root 切换钩子（B3）

**Files：**
- Create：`apps/pc/src/main/library/root-switch.ts`、`apps/pc/test/settings-root.test.ts`
- Modify：`apps/pc/src/main/index.ts`（订阅 `config.onConfigChanged`，`kind === 'root'` 时调 `switchLibraryRoot` 并记录 `rootSwitchError`；`onBatch` / `reconcile` 改用 `createRootedBatchHandler`）、`apps/pc/src/main/server/routes/config.ts`、`apps/pc/src/main/server/routes/index.ts`、`apps/pc/test/helpers/server.ts`（本期 `RouteDeps` 增 `deepseek?` / `getRootSwitchError?` 透传）

**Interfaces：**
- Consumes：`config.onConfigChanged`（`settings.ts:172-176`）、`Watcher.stop()`（`watch.ts:90`）、`scanAll / bindAll / buildShards / probePending / startWatcher`（`main/index.ts`）。
- Produces：`switchLibraryRoot(hooks: RootSwitchHooks, newRoot: string, onError?: (stage: string, err: unknown) => void): { ok: boolean; message?: string }`（`RootSwitchHooks` 用 `stopWatcher / scanAll / bindAll / buildShards / probePending / startWatcher`）；`createRootedBatchHandler(getRoot: () => string | null, run: (root: string) => void): () => void`。

- [x] Step 1：写失败测试 `settings-root.test.ts`：用假 hooks 记录调用顺序，断言顺序为 `stopWatcher → scanAll(newRoot) → bindAll(newRoot) → buildShards → probePending(newRoot) → startWatcher(newRoot)`；用例名含「扫描失败只记日志不回滚路径」——中途 `scanAll` 抛错时仍调用 `startWatcher(newRoot)`、返回 `ok:false` + `onError('scan', err)`、上报后路径仍是新根且未删旧目录；用例名含「同根重复切换幂等（旧根 / same root / idempotent）」——连续两次相同根 `startWatcher` 调用 ≤ 2 且活跃 watcher = 1；`createRootedBatchHandler` 用例断言切换后 `onBatch` 收到新根（`getRoot` 现读而非闭包捕获旧根）。
- [x] Step 2：实现 `root-switch.ts` 并在 `main/index.ts` 接线：`routes/index.ts` 的 `RouteDeps` 增 `getRootSwitchError?: () => string | null`，`registerConfigRoutes` 的 `GET /api/config` 在错误非空时附加 `rootSwitchError`（无错误不输出该键以免改变既有响应形状）；`main/index.ts` 经 `registerRoutes` 透传 `getRootSwitchError`，切换开始前清空并用 `createRootedBatchHandler` 替换旧闭包。
- [x] Step 3：跑 `cd apps\pc; node --test test/settings-root.test.ts` → `# fail 0`；再跑 `cd apps\pc; node --test test/config.test.ts` 确认旧行为不变。

### Task T8：pc-web 设置页与导航（B3）

**Files：**
- Create：`apps/pc/web/src/pages/settings/index.tsx`、`apps/pc/web/src/pages/settings/settings.test.tsx`
- Modify：`apps/pc/web/.umirc.ts`、`apps/pc/web/src/layouts/menu.ts`、`apps/pc/web/src/layouts/app-shell.tsx`、`apps/pc/web/src/routes-config.test.ts`、`apps/pc/web/src/layouts/app-shell.test.tsx`

**Interfaces：**
- Consumes：`GET/PUT /api/config`、`POST /api/config/resource-root`、`GET /api/crawler/secrets-status`、`POST/DELETE /api/crawler/subtitle-token`、`GET/PUT /api/settings/deepseek`、`DELETE /api/settings/deepseek/key`、`POST /api/settings/deepseek/test`、`POST /api/crawler/jobs/pause-all`、`file:pickFolder`、`shell:openPath`。
- Produces：路由 `/settings`、侧栏第五项「设置」、测试用例标题含 `TC-SET-01/02/03`。

- [x] Step 1：先改 `routes-config.test.ts` / `app-shell.test.tsx` 并新建 `settings.test.tsx`（覆盖 `TC-SET-01..12/15`：三组渲染、目录改/取消/失败留原路径、token 保存/清除 confirm、DeepSeek 保存/清除/恢复默认/测试连通展示）；运行 vitest 确认失败。
- [x] Step 2：改 `.umirc.ts`、`menu.ts`、`app-shell.tsx`（`SHELL_PAGES` / `NAV_ICONS` 补 `settings`），实现设置页三组控件与交互（逐项即时保存、无全局保存；token 清除 / DeepSeek 清除 / 改目录各自 confirm；改目录前 `pause-all` 失败忽略；成功后重拉 `/api/config`，若返回 `rootSwitchError` 行内提示）。
- [x] Step 3：跑 `cd apps\pc\web; pnpm exec vitest run src/routes-config.test.ts src/layouts/app-shell.test.tsx src/pages/settings/settings.test.tsx` → exit 0 且输出含 `TC-SET-01` / `TC-SET-02` / `TC-SET-03`。
- [x] Step 4：跑 `cd apps\pc\web; pnpm run typecheck`（或 `pnpm -r typecheck`）确认 `NAV_ICONS` 缺键类错误清零；跑 `cd apps\pc\web; pnpm test` 确认既有页面测试不回归。

### Task T9：抓取页去置信度前端（B4）

**Files：**
- Modify：`apps/pc/web/src/pages/crawler/index.tsx`
- Test：`apps/pc/web/src/pages/crawler/crawler.test.tsx`

**Interfaces：**
- Consumes：V-6 机判（源码 `置信度` / `confidence` / `CONFIDENCE_MIN` 计数 0；待确认表 6 列；批量不受低置信禁用）。
- Produces：`crawler.test.tsx` 用例标题含 `TC-CF-01..05`。

- [x] Step 1：改 `crawler.test.tsx`：删低置信置灰 / 列序旧断言，改为「待确认 6 列、无置信度列、人员第 4 格、批量确认无低置信禁用、三处文案改为未匹配到作品或缺少年份 / 季集、token 弹窗文案指向设置页」（`TC-CF-01..05`）。
- [x] Step 2：改 `pages/crawler/index.tsx`：删 `CONFIDENCE_MIN`、`confidenceCell`、`pendingLow`、置信度列、`pendingLow` 禁用 / title；三处文案改新；保留 token 入口并改文案（Q-9 A）；`Row` 定义不动。
- [x] Step 3：跑 `cd apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx` → exit 0 且输出含 `TC-CF-01`；自查 `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '置信度','confidence','CONFIDENCE_MIN' -SimpleMatch).Count` 为 `0`。

### Task T10：回归、门与交付证据（B4）

**Files：**
- Modify：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/{testcase,spec,plan}.md` 的交付签名行（按实际基线 sha 与 `pnpm check` 结果回填）
- Test：全仓

- [x] Step 1：跑 `pnpm check` → exit 0，末行 `check 全部通过`；若 `gen-dirty` 提示生成物变化，按仓库流程确认是否本次改动引起，再复跑。
- [x] Step 2：跑 `cd apps\pc\web; pnpm run test:parity` → 输出含 `missing=0`（可跑时执行并留档；不可跑记人工项证据）。
- [x] Step 3：逐 V 复跑 V-1..V-11 命令，核对 testcase §5.2 覆盖表全绿；把 `pnpm check` 末行与基线 sha 写入 testcase / spec / plan 交付签名。
- [x] Step 4：对账——63 条 TC 逐条在 testcase §2 可查、在 spec S 条款表被引用、在 plan 附录 A 有认领行；缺口为 0 才可交付。

## gate-record

| 门 | 判据 | 结果 | 记录人 |
|---|---|---|---|
| 入口 | PRD 已定稿（2026-12-25，Q-1..Q-9 全裁 A 并签字） | 通过 | 执行人 |
| 定级 | 全量 N=3 写进 testcase 与 spec 头部 | 通过（两侧一致） | 执行人 |
| 门 1 | testcase 63 TC 与 spec S 条款表（S-1..S-41）双向闭合、每行 ≤3 条、落点非空 | 通过（63/63，missing 0 / dangling 0，人工对表；差集由 PowerShell 逐表解析核对） | 执行人 |
| 门 2 | V 全集（V-1..V-11）× testcase V 覆盖表 × R 集 × spec R 集双向闭合 | 通过（`r-binding ok（points 11 / R 49 / TC 63 / missing 0 / dangling 0）`，人工对表） | 执行人 |
| plan 认领 | 附录 A 认领全部 63 TC，第二列字面 `验收命令` | 通过（63/63，missing 0 / dangling 0，人工对表） | 执行人 |
| 评审 | testcase / spec / plan 送轻量三方评审后 P0/P1=0 | 通过（第 1 轮 3 席 FAIL、P0=0；第 2 轮修后复评仍 FAIL、P0=0；第 3 轮 QA / AUDIT / ACT 三席 PASS，未闭合 P0/P1=0；账本 `.session/reviews/2026-12-25-panel-pc-settings-design/submission.md`） | 执行人 |
| 交付签名 | testcase / spec / plan 三份交付签名齐且基线可核 | 通过（正文基线 fc036ba；`pnpm check` 末行 `check 全部通过`） | 执行人 |

## 附录 A TC 认领表

| TC | 验收命令 | 实现 / 执行 Task |
|---|---|---|
| TC-SET-01 | `cd apps\pc\web; pnpm exec vitest run src/routes-config.test.ts src/layouts/app-shell.test.tsx src/pages/settings/settings.test.tsx` exit 0，输出含 `TC-SET-01` | T8 |
| TC-SET-02 | 同 TC-SET-01 命令 exit 0，输出含 `TC-SET-02`；`cd apps\pc; node --test test/settings-root.test.ts` `# fail 0` | T7 + T8 |
| TC-SET-03 | 同 TC-SET-01 命令 exit 0，输出含 `TC-SET-03`；`cd apps\pc; node --test test/routes.test.ts` `# fail 0` | T3 + T8 |
| TC-SET-04 | `cd apps\pc\web; pnpm exec vitest run src/layouts/app-shell.test.tsx` exit 0（`settings.sidebar` / `settings.topbar-meta` / `TC-SET-04`） | T8 |
| TC-SET-05 | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx src/layouts/app-shell.test.tsx` exit 0（`TC-SET-05`） | T8 |
| TC-SET-06 | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-06`） | T8 |
| TC-SET-07 | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-07` 路由守卫） | T8 |
| TC-SET-08 | `cd apps\pc; node --test test/settings-root.test.ts` `# fail 0`；`cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-08`） | T7 + T8 |
| TC-SET-09 | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-09` 校验失败留原目录） | T8 |
| TC-SET-10 | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-10` 取消 confirm） | T8 |
| TC-SET-11 | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-11` 取消选择目录） | T8 |
| TC-SET-12 | `cd apps\pc; node --test test/settings-root.test.ts` `# fail 0`；`cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-12` 同根幂等 / 旧 watcher 已停） | T7 + T8 |
| TC-SET-13 | `cd apps\pc; node --test test/routes.test.ts` `# fail 0`（`TC-SET-13` `DELETE /api/crawler/subtitle-token` 无凭证幂等 200、未登录 401） | T3 |
| TC-SET-14 | `cd apps\pc; node --test test/routes.test.ts` `# fail 0`；`cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-14` 空 token POST 仍 400 / 保存后不回显明文，人工项按 §5.3 留证） | T3 + T8 |
| TC-SET-15 | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` exit 0（`TC-SET-15` 状态读取失败 / configured=false / 保存后状态刷新） | T8 |
| TC-SET-16 | `cd apps\pc; node --test test/routes.test.ts` `# fail 0`（`TC-SET-16` 连续清除幂等 / `secrets.json` 不存在） | T3 |
| TC-DS-STORE-01 | `cd apps\pc; node --test test/settings-deepseek.test.ts` `# fail 0`（`TC-DS-STORE-01`） | T2 |
| TC-DS-STORE-02 | 同 TC-DS-STORE-01 命令 `# fail 0`（`TC-DS-STORE-02` 加密落盘 / 内存态） | T2 |
| TC-DS-STORE-03 | 同 TC-DS-STORE-01 命令 `# fail 0`（`TC-DS-STORE-03` GET 脱敏 / PUT 校验） | T2 |
| TC-DS-STORE-04 | 同 TC-DS-STORE-01 命令 `# fail 0`（`TC-DS-STORE-04` safeStorage 不可用仅内存 / `persisted=false`） | T2 |
| TC-DS-STORE-05 | 同 TC-DS-STORE-01 命令 `# fail 0`（`TC-DS-STORE-05` 损坏回退 / `.bak` / 四端点 401） | T2 |
| TC-DS-STORE-06 | 同 TC-DS-STORE-01 命令 `# fail 0`（`TC-DS-STORE-06` DELETE key） | T2 |
| TC-DS-TEST-01 | `cd apps\pc; node --test test/settings-deepseek.test.ts` `# fail 0`（`TC-DS-TEST-01` GET /models 成功） | T2 |
| TC-DS-TEST-02 | 同 TC-DS-TEST-01 命令 `# fail 0`（`TC-DS-TEST-02` 401 unauthorized） | T2 |
| TC-DS-TEST-03 | 同 TC-DS-TEST-01 命令 `# fail 0`（`TC-DS-TEST-03` 其他非 2xx） | T2 |
| TC-DS-TEST-04 | 同 TC-DS-TEST-01 命令 `# fail 0`（`TC-DS-TEST-04` 超时） | T2 |
| TC-DS-TEST-05 | 同 TC-DS-TEST-01 命令 `# fail 0`（`TC-DS-TEST-05` 网络异常） | T2 |
| TC-DS-TEST-06 | 同 TC-DS-TEST-01 命令 `# fail 0`（`TC-DS-TEST-06` 无 Key 400 not_configured） | T2 |
| TC-DS-TEST-07 | 同 TC-DS-TEST-01 命令 `# fail 0` + settings.test（`TC-DS-TEST-07` 页面连通结果展示） | T2 + T8 |
| TC-CF-01 | `cd apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx` exit 0，输出含 `TC-CF-01` | T9 |
| TC-CF-02 | `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '置信度','confidence','CONFIDENCE_MIN' -SimpleMatch).Count` 为 0（`TC-CF-02`） | T9 |
| TC-CF-03 | `cd apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx` exit 0（`TC-CF-03` 文案与 token 入口指向设置页） | T9 |
| TC-CF-04 | 同 TC-CF-01 命令 exit 0（`TC-CF-04` 批量确认无低置信禁用） | T9 |
| TC-CF-05 | 同 TC-CF-01 命令 exit 0（`TC-CF-05` 人员列仍第 4 格 / 列序断言同步） | T9 |
| TC-MATCH-01 | `cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts` `# fail 0`（`TC-MATCH-01` 唯一标题 + 年份同 → matched） | T4 |
| TC-MATCH-02 | 同 TC-MATCH-01 命令 `# fail 0`（`TC-MATCH-02` 唯一标题 + 季集同 → matched） | T4 |
| TC-MATCH-03 | 同 TC-MATCH-01 命令 `# fail 0`（`TC-MATCH-03` 仅标题同 / 缺少年份季集 → pending 原因） | T4 |
| TC-MATCH-04 | 同 TC-MATCH-01 命令 `# fail 0`（`TC-MATCH-04` 标题 0 命中 / 多候选 pending） | T4 |
| TC-MATCH-05 | 同 TC-MATCH-01 命令 `# fail 0`（`TC-MATCH-05` 标题 + 年份冲突边界） | T4 |
| TC-RES-01 | 同 TC-MATCH-01 命令 `# fail 0`（`TC-RES-01` 结果无 confidence / confirm 成功） | T4 |
| TC-RES-02 | 同 TC-MATCH-01 命令 `# fail 0`（`TC-RES-02` confirm 其他错误仍拦截） | T4 |
| TC-SCHED-01 | `cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts` `# fail 0`；`Select-String -Path apps\crawler\src\job\scheduler.ts -Pattern 'INSERT INTO crawl_result' -SimpleMatch` 命中 1 行且不含 `confidence`；`(Select-String -Path apps\crawler\test\match.test.ts,apps\crawler\test\confirm.test.ts -Pattern 'INSERT INTO crawl_result[^)]*confidence').Count` 为 0（`TC-SCHED-01`） | T4 |
| TC-SCHED-02 | `cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts test/db.test.ts` `# fail 0`（`TC-SCHED-02` 三文件无置信度字样） | T4 + T5 |
| TC-DB-01 | `cd apps\pc; node --test test/crawler-db-v3.test.ts test/db-repair.test.ts test/db.test.ts` `# fail 0`（`TC-DB-01` v2 升级 v3） | T5 |
| TC-DB-02 | `cd apps\pc; node --test test/crawler-db-v3.test.ts` `# fail 0`；`cd apps\crawler; node --test test/db.test.ts` `# fail 0`（`TC-DB-02` 新库直接 v3） | T5 |
| TC-DB-03 | `cd apps\pc; node --test test/db-repair.test.ts test/crawler-db-v3.test.ts` `# fail 0`（`TC-DB-03` 缺表老库不抛错） | T5 |
| TC-DB-04 | `cd apps\pc; node --test test/db-repair.test.ts test/crawler-db-v3.test.ts` `# fail 0`（`TC-DB-04` 修复表无 confidence） | T5 |
| TC-DB-05 | `cd apps\crawler; node --test test/db.test.ts` `# fail 0`；`cd apps\pc; node --test test/db.test.ts test/db-repair.test.ts` `# fail 0`（`TC-DB-05` 幂等 / 备份 ≤3 / 期望 3） | T5 |
| TC-DB-06 | `cd apps\pc; node --test test/crawler-db-v3.test.ts` `# fail 0`；`cd apps\crawler; node --test test/db.test.ts` `# fail 0`（`TC-DB-06` 高于 target / v1 升 v3 边界） | T5 |
| TC-PC-01 | `cd apps\pc; node --test test/routes.test.ts test/crawler-confirm.test.ts test/crawler-merge.test.ts` `# fail 0`（`TC-PC-01`） | T6 |
| TC-PC-02 | 同 TC-PC-01 命令 `# fail 0`，且 `(Select-String -Path apps\pc\src\main\server\routes\crawler.ts,apps\pc\src\main\library\merge.ts -Pattern 'confidence','isLowConfidence' -SimpleMatch).Count` 为 0（`TC-PC-02`） | T6 |
| TC-PC-03 | 同 TC-PC-01 命令 `# fail 0`（`TC-PC-03` 导演差异进 conflicts） | T6 |
| TC-PC-04 | 同 TC-PC-01 命令 `# fail 0`（`TC-PC-04` 边界） | T6 |
| TC-PC-05 | 同 TC-PC-01 命令 `# fail 0`（`TC-PC-05` 目标缺失 / 分片失败 ok:false + reverted） | T6 |
| TC-DOC-01 | `Test-Path docs\prds\20261225105556-pc-settings-center-and-pending-cleanup\index.md` 为 `True`；Begin 六文件禁词 `Select-String` 计数 0（`TC-DOC-01`） | T1 |
| TC-DOC-02 | `(Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\settings\index.md -Pattern 'DeepSeek' -SimpleMatch).Count` ≥ 1（`TC-DOC-02`） | T1 |
| TC-DOC-03 | P5 `index.md` 与 `spec.md` 各自含 `被本 PRD 修订` 且含本 PRD 目录名（`TC-DOC-03`） | T1 |
| TC-DOC-04 | `git diff --numstat -- docs/prds/20261224080625-p5-crawler-subtitle/index.md docs/prds/20261224080625-p5-crawler-subtitle/spec.md` 删除列全 0（`TC-DOC-04` 人工 + 机判） | T1 |
| TC-DOC-05 | `Test-Path` 校验 Begin 六路径全 `True`；`(Select-String -Path docs\prds\20261220220000_Begin\types\pc\index.md -Pattern 'confidence' -SimpleMatch).Count` 为 0 且 `(Select-String -Path docs\prds\20261220220000_Begin\types\pc\pages.md -Pattern '置信度' -SimpleMatch).Count` 为 0；全库剩余命中按人工记录留档（`TC-DOC-05`） | T1 |
| TC-GATE-01 | `pnpm check` exit 0，末行 `check 全部通过`（`TC-GATE-01`） | T10 |
| TC-GATE-02 | `pnpm check` exit 0（含 `pnpm -r typecheck`，`TC-GATE-02`） | T10 |
| TC-GATE-03 | `cd apps\crawler; node --test`、`cd apps\pc; node --test "test/*.test.ts"`、`cd apps\pc\web; pnpm exec vitest run` 三包 exit 0；三测试文件 `test(` 计数 ≥ 改动前 + `git diff --stat -- apps/pc/test apps/crawler/test apps/pc/web/src` 留人工对照（`TC-GATE-03`） | T10 |
| TC-GATE-04 | `cd apps\pc\web; pnpm run test:parity` 输出含 `missing=0`；四测试文件 vitest exit 0；`pnpm run e2e:smoke` exit 0 或记「未跑 + 原因」（`TC-GATE-04`） | T10 |
