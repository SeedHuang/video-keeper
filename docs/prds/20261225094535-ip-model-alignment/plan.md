# IP 元数据模型对齐与季集人物扩展 — 实施计划（plan）

> **设计档**：全量｜**N**：3｜**Spec**：`docs/prds/20261225094535-ip-model-alignment/spec.md`
> **来源 PRD**：`docs/prds/20261225094535-ip-model-alignment/index.md`（已定稿）
> **Testcase**：`docs/prds/20261225094535-ip-model-alignment/testcase.md`
> **交付签名**：plan｜执行人（designing-testcase-first 代回填）｜正文基线 6ae2f82｜证据 `pnpm check` 末行 `check 全部通过`

## Goal

按 Begin 原设计与 PRD Q-1..Q-10 裁定 A，把 IP 公共字段（年份 / 简介）、季集层级、导演 / 演员 / 角色关系、播出日期贯通「抓取归一化 → 匹配 → 确认合并 → PC 数据层 → ipinfo 分片 → Android 导入与详情展示」，同步回写 Begin 设计源、五份历史 PRD 修订指向与 `roadmap.md` 的 P7 前置，所有 64 条 TC 有可复跑验收命令。

## Architecture

- **设计文档层（B0）**：`docs/prds/20261220220000_Begin/**` 四份设计源回写；P3 / P5 / P5.1 / P5.2 / P6 顶部只增「被本 PRD 修订」指向；`roadmap.md` 追加 P7 前置引用。
- **PC 数据层（B1 / B3）**：`apps/pc/src/main/db/migrations/library.ts` 升 v4（`library_ip` 扩展列 + 4 张同构表 + `library_credit` 扩列）；`library/identity.ts` 文件名解析与分组 id；`library/bind.ts` 生成 `tvseries → season → episode` 层级（无季落真实 `season(num=1)`）且旧绑定保留旧 id；`library/people.ts` 为人物唯一写入口；`library/merge.ts` 写扩展列、人物 / 角色 / 季集关系、override、失败回滚；`library/shards.ts` `schemaVersion='2'`、真实 `ip_edge / cast_pair / tag`、分桶覆盖六数组。
- **抓取端（B2）**：`apps/crawler/src/recipe/season-title.ts`（新，纯函数）；`recipe/normalize.ts` 增字段与 `targetOf` 三分；`match/match.ts` 候选带 `season / episode`，门槛不放松。
- **Android（B4）**：Room 2 + `Migration(1,2)`；`ImportService` 校验 `schemaVersion` 并导入新字段 / `cast_pair`；`LibraryService / LibraryDao / LibraryVm` 展示本集信息与季人物回退，删除查询层虚拟季合成。
- **收尾（B5）**：`roadmap.md`、跨阶段回归、`pnpm check`、parity / installed E2E、交付签名。

## Tech Stack

Node 24（`node:sqlite`、`node:test`）+ TypeScript + pnpm workspace；Electron / React（`apps/pc/web`）；Kotlin + Room + Robolectric（`apps/android`）；PowerShell 5（命令只用 `;` 分隔）。

## Spec

`docs/prds/20261225094535-ip-model-alignment/spec.md` §1 主从裁定、§2 R 承接表、§2.1 S 条款表（41 行覆盖 TC-001..TC-064）、§3 技术方案、§4 验收判据。

## Global Constraints

- 以 Begin 原设计为准，逻辑缺失按 PRD §0 裁定 A 调整并记录，不得在未读原设计时开改。
- 旧 IP id 不重算；旧行新字段为 `NULL`；缺字段不编造。
- 低置信度不覆盖已有值、冲突进待确认；`mergeOverride:*` 兼容旧结构。
- `library_person + library_credit` 唯一权威；`library_cast_pair` 只读派生，禁止双权威。
- 分片六键结构与 8 MB 分桶不变；`schemaVersion` 只写 `meta.json`；`dataVersion` 只随内容 +1。
- Android 只 `ALTER TABLE ADD COLUMN` 迁移，不得 `fallbackToDestructiveMigration`。
- 不改播放 / 同步协议 / PC 页面视觉；不自动 `git commit`。

## Tasks

| Task | 批次 | 内容 | 出口命令 |
|---|---|---|---|
| T1 | B0 | Begin 四份设计源回写（含 `ui/android/pages/{videoDetail,album}`、`ui/pc/pages/crawler` 字段落点） | `Select-String -Path docs\prds\20261220220000_Begin\types\ip.md -Pattern 'year\?\|overview\?\|airDate\?\|role\?\|ord\?'` 命中 ≥4 |
| T2 | B0 | P3 / P5 / P5.1 / P5.2 / P6 顶部加修订指向（只增不删） | `git diff --numstat -- docs/prds/20261224080625-p5-crawler-subtitle/index.md` 删除列 0 |
| T3 | B1 | `library.ts` 迁移 v4 + `db-library.test.ts` 断言（exact 列、多表、single authority、idempotent open、new cols null） | `cd apps/pc; node --test test/db-library.test.ts` |
| T4 | B1 | `identity.ts` `parseMediaName` / `computeGroupId` / `shouldKeepOldId` + `identity.test.ts`（待建） | `cd apps/pc; node --test test/identity.test.ts` |
| T5 | B1 | `bind.ts` 层级节点与边、虚拟第 1 季、旧绑定保护 + `bind.test.ts` 扩断言 | `cd apps/pc; node --test test/bind.test.ts` |
| T6 | B2 | `season-title.ts` + `normalize.ts` 字段 / `targetOf` + `normalize.test.ts` / `season-title.test.ts`（待建） | `pnpm --filter @keeper/crawler test` |
| T7 | B2 | `match.ts` 候选带季集 + `match.test.ts` 扩断言 | `cd apps/crawler; node --test test/match.test.ts` |
| T8 | B3 | `people.ts` / `merge.ts` 写扩展列、人物 / 角色 / 季集关系、低置信冲突、回滚 + `crawler-merge.test.ts` 扩断言（冲突项改名 `P5 TC-B2-08b`） | `cd apps/pc; node --test test/crawler-merge.test.ts test/people.test.ts` |
| T9 | B3 | `shards.ts` `schemaVersion='2'`、真实三数组、分桶六数组 + `shards.test.ts` 扩断言 | `cd apps/pc; node --test test/shards.test.ts` |
| T10 | B4 | Android Room 2 + `Migration(1,2)` + 实体列 + `ImportService` 版本校验与新字段 + `LibrarySchemaTest` / `ImportServiceTest` 扩断言 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibrarySchemaTest*" --tests "*ImportServiceTest*"` |
| T11 | B4 | `LibraryService` / `LibraryVm` / `LibraryDao` 本集信息、季回退、删除虚拟季合成 + `LibraryDetailTest` / `LibraryRollupTest` 扩断言 | `cd apps/android; .\gradlew.bat testDebugUnitTest` |
| T12 | B5 | `roadmap.md` P7 前置、`db-repair.test.ts` TC-054/058、跨阶段回归、parity / installed、交付签名与证据 | `pnpm check` |

## gate-record

| 门 | 判据 | 结果 | 记录人 |
|---|---|---|---|
| 入口 | PRD 已定稿，Q-1..Q-10 全 A | 通过 | 执行人 |
| 门 1 | testcase 64 TC 与 spec S 条款表双向闭合、单行 ≤3 条、落点非空 | 通过（64/64，S-1..S-41） | 执行人 |
| 门 2 | V 覆盖 / R 集 / spec R 集双向相等 | 通过（points 10 / R 41 / TC 64 / missing 0 / dangling 0，人工对表） | 执行人 |
| plan 认领 | 附录 A 认领全部 64 TC，第二列字面 `验收命令` | 通过（64/64，missing 0 / dangling 0） | 执行人 |
| 定级 | 全量 N=3 写进 testcase 与 spec 头部 | 通过 | 执行人 |

## 附录 A TC 认领表

| TC | 验收命令 | 实现 / 执行 Task |
|---|---|---|
| TC-001 | `Select-String -Path docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '<[^>]*填'` 命中 0 | T1 |
| TC-002 | `(rg -l "20261225094535-ip-model-alignment" <5 个历史 PRD 目录> | Measure-Object -Line).Lines` = 5 | T2 |
| TC-003 | `git diff --numstat -- <5 份历史 PRD index.md>` 删除列全 0 | T2 |
| TC-004 | `Select-String -Path docs\prds\20261220220000_Begin\types\ip.md -Pattern 'year?|overview?|airDate?|role?|ord?'` 命中 ≥4 | T1 |
| TC-005 | `(Select-String -Path docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '^\| Q-\d+ \|').Count` = 20 | T1 |
| TC-006 | `cd apps/pc; node --test test/db-library.test.ts` exit 0（migration v4） | T3 |
| TC-007 | `cd apps/pc; node --test test/db-library.test.ts` exit 0（upgrade keeps rows） | T3 |
| TC-008 | `cd apps/pc; node --test test/db-library.test.ts` exit 0（column set exact / no rows lost） | T3 |
| TC-009 | `cd apps/pc; node --test test/db-library.test.ts` exit 0（edge columns / castpair columns / single authority） | T3 |
| TC-010 | `cd apps/pc; node --test test/db-library.test.ts test/db.test.ts` exit 0 | T3 |
| TC-011 | `cd apps/pc; node --test test/db-library.test.ts` exit 0（new cols null after upgrade） | T3 |
| TC-012 | `cd apps/pc; node --test test/bind.test.ts test/identity.test.ts` exit 0（TC-012） | T4 |
| TC-013 | `cd apps/pc; node --test test/bind.test.ts` exit 0（TC-013） | T5 |
| TC-014 | `cd apps/pc; node --test test/bind.test.ts` exit 0（TC-014 / virtual season 1） | T5 |
| TC-015 | `cd apps/pc; node --test test/identity.test.ts` exit 0（no guess on unknown） | T4 |
| TC-016 | `cd apps/pc; node --test test/identity.test.ts` exit 0（resolution not episode） | T4 |
| TC-017 | `cd apps/pc; node --test test/bind.test.ts` exit 0（no duplicate nodes） | T5 |
| TC-018 | `cd apps/pc; node --test test/bind.test.ts` exit 0（old id untouched） | T5 |
| TC-019 | `cd apps/pc; node --test test/bind.test.ts` exit 0（group id stable） | T5 |
| TC-020 | `cd apps/crawler; node --test test/normalize.test.ts` exit 0（TC-020 / season=7） | T6 |
| TC-021 | `cd apps/crawler; node --test test/season-title.test.ts` exit 0（TC-021） | T6 |
| TC-022 | `cd apps/crawler; node --test test/normalize.test.ts` exit 0（TC-022） | T6 |
| TC-023 | `cd apps/crawler; node --test test/normalize.test.ts` exit 0（missing stays null） | T6 |
| TC-024 | `cd apps/crawler; node --test test/normalize.test.ts` exit 0（TC-024） | T6 |
| TC-025 | `cd apps/crawler; node --test test/season-title.test.ts` exit 0（TC-025） | T6 |
| TC-026 | `cd apps/crawler; node --test test/season-title.test.ts` exit 0（TC-026） | T6 |
| TC-027 | `cd apps/crawler; node --test test/season-title.test.ts` exit 0（TC-027） | T6 |
| TC-028 | `cd apps/crawler; node --test test/match.test.ts` exit 0（TC-028 / base title match） | T7 |
| TC-029 | `cd apps/pc; node --test test/crawler-merge.test.ts` exit 0（low confidence no overwrite） | T8 |
| TC-030 | `cd apps/pc; node --test test/crawler-merge.test.ts` exit 0（merge writes overview / cast pair rows） | T8 |
| TC-031 | `cd apps/pc; node --test test/crawler-merge.test.ts` exit 0（idempotent confirm） | T8 |
| TC-032 | `cd apps/pc; node --test test/crawler-merge.test.ts` exit 0（no duplicate cast rows） | T8 |
| TC-033 | `cd apps/pc; node --test test/crawler-merge.test.ts` exit 0（rollback all） | T8 |
| TC-034 | `cd apps/pc; node --test test/crawler-merge.test.ts` exit 0（source2 keeps old） | T8 |
| TC-035 | `cd apps/pc; node --test test/crawler-merge.test.ts test/bind.test.ts` exit 0（override survives rebind） | T8 |
| TC-036 | `cd apps/pc; node --test test/shards.test.ts` exit 0（schemaVersion 2 / ip_edge length） | T9 |
| TC-037 | `cd apps/pc; node --test test/shards.test.ts` exit 0（dataVersion only on change） | T9 |
| TC-038 | `cd apps/pc; node --test test/shards.test.ts` exit 0（schemaVersion 2 / ip_edge length） | T9 |
| TC-039 | `cd apps/pc; node --test test/crawler-merge.test.ts test/shards.test.ts` exit 0（only confirmed reaches shards） | T8 |
| TC-040 | `cd apps/pc; node --test test/shards.test.ts` exit 0（bucket carries edges） | T9 |
| TC-041 | `cd apps/pc; node --test test/shards.test.ts` exit 0（old shard kept） | T9 |
| TC-042 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibrarySchemaTest*"` exit 0（TC-042） | T10 |
| TC-043 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*ImportServiceTest*"` exit 0（schemaVersion 2 accepted） | T10 |
| TC-044 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*ImportServiceTest*"` exit 0（unknown schema rejected） | T10 |
| TC-045 | `cd apps/pc; node --test test/shards.test.ts` exit 0 且 `Select-String -Path apps\android\app\src\main\java\com\keeper\library\ImportService.kt -Pattern 'schemaVersion'` 命中 ≥1 | T10 |
| TC-046 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibrarySchemaTest*"` exit 0（migration 1 to 2 keeps rows） | T10 |
| TC-047 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*ImportServiceTest*"` exit 0（same version skipped） | T10 |
| TC-048 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"` exit 0（episode info five fields） | T11 |
| TC-049 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibraryRollupTest*"` exit 0（TC-049 / season rollup shows season 1） | T11 |
| TC-050 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"` exit 0（season falls back to series / no people no row） | T11 |
| TC-051 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"` exit 0（no null literal rendered） | T11 |
| TC-052 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"` exit 0（episode fallback title） | T11 |
| TC-053 | `cd apps/android; .\gradlew.bat testDebugUnitTest --tests "*LibraryRollupTest*"` exit 0（season 1 and 2 once each） | T11 |
| TC-054 | `cd apps/pc; node --test test/db-repair.test.ts test/db-library.test.ts` exit 0（bound ip id kept） | T12 |
| TC-055 | `cd apps/pc; node --test test/crawler-merge.test.ts` exit 0（missing fields are null） | T8 |
| TC-056 | `cd apps/pc; node --test test/bind.test.ts test/db-repair.test.ts` exit 0（old id untouched） | T5 |
| TC-057 | `cd apps/pc; node --test test/crawler-merge.test.ts` exit 0（repeat confirm no new rows） | T8 |
| TC-058 | `cd apps/pc; node --test test/db-repair.test.ts test/crawler-merge.test.ts` exit 0（no backfill of crawl_result） | T12 |
| TC-059 | `cd apps/pc; node --test test/db-library.test.ts` exit 0（TC-059 / single authority） | T3 |
| TC-060 | `pnpm check` 末行 `check 全部通过`；`cd apps/android; .\gradlew.bat testDebugUnitTest` exit 0 | T12 |
| TC-061 | `rg "20261225094535-ip-model-alignment" docs/prds/roadmap.md` 命中 ≥1 | T12 |
| TC-062 | `pnpm --filter @keeper/pc-web test:parity` 输出 `missing=0`；`pnpm --filter @keeper/pc-web e2e:installed` `2 passed` | T12 |
| TC-063 | `Select-String -Path apps\pc\test\db.test.ts -Pattern 'TC-B2-03'` 命中 ≥1；旧 `TC-B*` 用例保留 | T12 |
| TC-064 | `Select-String -Path docs\prds\roadmap.md -Pattern 'P7'` 命中 ≥2 且含「出口通过」 | T12 |
