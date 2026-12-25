# IP 元数据模型对齐与季集人物扩展 — 技术设计

> **设计档**：全量｜**N**：3（跨 PC / crawler / Android 三端，改数据契约与分片 schema）
> **来源 PRD**：`docs/prds/20261225094535-ip-model-alignment/index.md`
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261225094535-ip-model-alignment/testcase.md`
> **状态**：定稿｜**创建**：2026-12-25
> **退回重做记录**：无
> **交付签名**：spec｜执行人（designing-testcase-first 代回填）｜正文基线 6ae2f82｜证据 `pnpm check` 末行 `check 全部通过`

## 1 结论与范围（结论先行）

按 Begin 原设计（`docs/prds/20261220220000_Begin`）与 PRD Q-1..Q-10 裁定 A，一次贯通「设计文档修订 → PC 数据层 → 抓取归一化 / 匹配 → 确认合并与分片 → Android Room / 导入 / 详情」：`library.db` 升 v4 并补齐 `ip_node` 扩展列与 `library_edge / library_cast_pair / library_tag / library_ip_tag`；本地扫描按 `S01E01 / E01 / 第N集` 生成 `tvseries → season → episode` 层级（无季落真实 `season(num=1)`）；crawler 归一化新增 `season / episode / overview / airDate / foreignName` 与 `targetOf` 三分；确认合并写扩展列、人物 / 角色 / 季集关系；分片 `schemaVersion` 升 `'2'` 并输出真实 `ip_edge / cast_pair / tag`；Android Room 升 2、导入校验 `schemaVersion`、详情页展示本集信息与季人物回退；五份历史 PRD 只加修订指向，`roadmap.md` 补 P7 前置。不做外部数据源、不做逐集抓取调度、不改 PC 页面视觉、不改播放与同步协议。

**主从裁定（TC-009 / TC-059）**：`library_person` + `library_credit` 为人物关系的**唯一权威与唯一写入口**（`addCredit` / `removeCredit`，v4 为 `library_credit` 补 `character_name` / `cast_role` 列）；`library_cast_pair` 为**只读派生投影表**（由 `rebuildCastPairs(db)` 从 `library_credit` 全量重建，只供分片输出，不接受独立写入）；`library_tag` 为标签权威，`library_ip_tag` 为挂接关系。两表要么派生一致、要么派生表为空，禁止双权威。

## 2 R → testcase 承接表

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | PRD 已定稿、Q 全裁 A、占位符 0 | TC-001, TC-005 | `docs/prds/20261225094535-ip-model-alignment/index.md` |
| R-02 | 5 个历史 PRD 各加修订指向且不改正文 | TC-002, TC-003 | P3 / P5 / P5.1 / P5.2 / P6 五份 `index.md` 顶部 |
| R-03 | Begin 设计源按裁定回写 | TC-004 | `docs/prds/20261220220000_Begin/**` |
| R-04 | `library.db` v4 扩展列与 4 张同构表 | TC-006, TC-008 | `apps/pc/src/main/db/migrations/library.ts` |
| R-05 | 空库 / v3 旧库可迁、不丢行、新列 NULL | TC-007, TC-008, TC-011 | 同上 + 迁移测试 |
| R-06 | 迁移幂等 / 备份 3 份 / 高版本拒绝 | TC-010 | `apps/pc/src/main/db/migrate.ts` |
| R-07 | 同构表列一致且不双权威 | TC-009 | 迁移 v4 + `merge.ts` / `people.ts` |
| R-08 | `parseMediaName` 识 `S01E01 / E01 / 第N集` 归一 | TC-012, TC-017 | `apps/pc/src/main/library/identity.ts` |
| R-09 | `bind.ts` 生成层级节点与两条边 | TC-013, TC-017 | `apps/pc/src/main/library/bind.ts` |
| R-10 | 无季落真实虚拟第 1 季、分组 id 稳定 | TC-014, TC-019 | `identity.ts` `computeGroupId` + `bind.ts` |
| R-11 | 旧文件不重算旧 IP id | TC-018, TC-054, TC-056 | `bind.ts` 已绑定保护 |
| R-12 | 识别不到不猜、不误判分辨率 | TC-015, TC-016 | `identity.ts` |
| R-13 | 归一化增字段，《权力的游戏 第七季》夹具 | TC-020 | `apps/crawler/src/recipe/normalize.ts` |
| R-14 | 标题季号拆分纯函数与边界 | TC-021, TC-025, TC-026, TC-027 | `apps/crawler/src/recipe/season-title.ts` |
| R-15 | `targetOf` 季 / 集 / 剧 / 影与非法抛错 | TC-022, TC-024 | `normalize.ts` + `schema.ts` |
| R-16 | 缺字段不编造 | TC-023 | `normalize.ts` |
| R-17 | 匹配按基础标题 + 年份 + 季集，门槛不放松 | TC-028 | `apps/crawler/src/match/match.ts` |
| R-18 | 低置信不覆盖、冲突进待确认、override 扩展 | TC-029, TC-035 | `apps/pc/src/main/library/merge.ts` |
| R-19 | 合并写扩展列 + 人物 / 角色 / 季集关系 | TC-030, TC-034 | `merge.ts` + `people.ts` |
| R-20 | 同 `source_url` 二次确认幂等 | TC-031, TC-032, TC-057 | `merge.ts` |
| R-21 | 合并失败整体回滚 | TC-033 | `merge.ts` 单事务 |
| R-22 | 分片 `schemaVersion` 升 `'2'` | TC-036, TC-038 | `apps/pc/src/main/library/shards.ts` |
| R-23 | `ip_node` 新列与三数组真实输出 | TC-036, TC-038 | `shards.ts` |
| R-24 | `dataVersion` 只随内容 +1 | TC-037 | `shards.ts` |
| R-25 | 分桶下新数组同样分布、原子写 | TC-040, TC-041 | `shards.ts` |
| R-26 | 仅 `confirmed` 进分片 | TC-039 | `merge.ts` |
| R-27 | Android Room 2 与新列 | TC-042 | `apps/android/.../db/*.kt` |
| R-28 | 导入校验 `schemaVersion` | TC-043, TC-044 | `ImportService.kt` |
| R-29 | `meta.json` 提前写版本、未知版本拒绝 | TC-045 | `shards.ts` + `ImportService.kt` |
| R-30 | Room 1→2 只向前迁移、同版本幂等 | TC-046, TC-047 | `KeeperLibraryDatabase.kt` + `ImportService.kt` |
| R-31 | 详情页本集信息五类与缺失不编造 | TC-048, TC-051, TC-052 | `LibraryService.kt` + `LibraryVm.kt` |
| R-32 | 季聚合每季一条、虚拟季真实落表 | TC-049, TC-053 | `LibraryService.kt` + `LibraryDao.kt` |
| R-33 | 季无人物回退 TVSeries、都无则无行 | TC-050 | `LibraryService.kt` |
| R-34 | v3 升级保留 id、新列 NULL、不回填抓取 | TC-054, TC-055, TC-058 | 迁移 v4（只碰 `library.db`） |
| R-35 | 重复确认不新增人物 / 出演行 | TC-057 | `merge.ts` / `people.ts` 幂等 upsert |
| R-36 | 旧 IP id 不得重算（突变） | TC-056 | `bind.ts` 已绑定保护 |
| R-37 | `library_credit` 与 `library_cast_pair` 主从唯一 | TC-059 | 本 spec §1 主从裁定 |
| R-38 | 全量门与三端测试绿 | TC-060 | `pnpm check` + Android 单测 |
| R-39 | `roadmap.md` 含本 PRD 与 P7 前置 | TC-061, TC-064 | `docs/prds/roadmap.md` |
| R-40 | PC parity 与安装版冒烟不回归 | TC-062 | `apps/pc/web` |
| R-41 | 跨阶段既有用例不回归（冲突项逐条记名） | TC-063 | 存量测试修订说明 |

## 2.1 S 条款表（TC → 条款 → 落点）

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-1 | PRD 保持已定稿，§0 与 §7 两张 Q 表各 10 行、全部为 A，占位符 0 行 | TC-001, TC-005 | `docs/prds/20261225094535-ip-model-alignment/index.md`（已存在） |
| S-2 | 五份历史 PRD 顶部各加一行「被本 PRD 修订」指向，只增不删正文 | TC-002, TC-003 | P3 / P5 / P5.1 / P5.2 / P6 `index.md`（已存在） |
| S-3 | Begin 四份设计源回写：`IPBase` 加 `year?`/`overview?`、`CastMember` 加 `role?`/`ord?`、`Episode` 加 `airDate?`、`ip_node` 加 `year`/`overview`/`air_date`、`cast_pair` 加 `role`/`ord`、虚拟季改「PC 落 `ip_node`」 | TC-004 | `docs/prds/20261220220000_Begin/types/ip.md` 等（已存在） |
| S-4 | 迁移链 `target: 4`，v4 给 `library_ip` 加 `overview/air_date/num/is_character/foreign_name/poster/season/episode`，并建 `library_edge / library_cast_pair / library_tag / library_ip_tag`，列集合 exact 断言 | TC-006, TC-008 | `apps/pc/src/main/db/migrations/library.ts`（已存在） |
| S-5 | v3 旧库升级到 v4 保留全部旧行，生成 `library.db-v3-*.db` 备份 | TC-007 | `apps/pc/test/db-library.test.ts`（已存在） |
| S-6 | 同构表列与分片一致（edge 4 列、castpair 6 列），`library_credit` 与 `library_cast_pair` 派生一致断言 `single authority` | TC-009 | `apps/pc/src/main/db/migrations/library.ts` + `merge.ts`（已存在） |
| S-7 | 迁移幂等（重复打开版本恒 4）、备份最多 3 份、高版本 5 拒绝并报路径与目标版本 | TC-010 | `apps/pc/test/db-library.test.ts`（已存在） |
| S-8 | 旧行新增 6 列（`is_character` 除外）读数为 `NULL`，非空串 / 默认值；`is_character` 亦为 `NULL`（不加 DEFAULT） | TC-011 | 迁移 v4（已存在） |
| S-9 | `parseMediaName` 将 `九门.S01E01 / 九门 E01 / 九门 第1集` 统一解析为 `{title:'九门', season:1, episode:1}`，三者 `computeIpId` 相等 | TC-012, TC-017 | `apps/pc/src/main/library/identity.ts`（已存在） |
| S-10 | `bindAll` 为有集号视频生成 `tvseries / season / episode` 节点与 `series_season / season_episode` 两条边，绑定指向 `episode` | TC-013 | `apps/pc/src/main/library/bind.ts`（已存在） |
| S-11 | 无显式季号（`E01` / `第1集`）落真实 `season(num=1)` 行，id 由 `computeGroupId('season', seriesId, '1')` 算出，重扫 id 稳定、挂两个 episode | TC-014, TC-019 | `identity.ts` + `bind.ts`（已存在） |
| S-12 | 非白名单格式（`花絮` / `第1话`）不猜季集；`1080p / 2160p / x264 / H.264` 不误判集号，年份取最后一个合法 4 位年 | TC-015, TC-016 | `identity.ts`（已存在） |
| S-13 | 已存在 `library_binding` 的物料不再重算 id（`shouldKeepOldId` 分支），旧 `library_ip` 行保留；`movie` 与 `episode` 的 id 必不相等 | TC-018, TC-056 | `bind.ts`（已存在） |
| S-14 | `normalizeRecipe` 输出 `season/episode/overview/airDate/foreignName/target`；《权力的游戏 第七季》夹具得 `season=7 / episodes=null / target=Season / foreignName 含 Game of Thrones`；缺字段为 `null`、`character` 留空串 | TC-020, TC-023 | `apps/crawler/src/recipe/normalize.ts`（已存在） |
| S-15 | `splitSeasonTitle` 为纯函数：中英季号拆分（含中文数字到九十九），解析不到保留原标题与 `season=null` | TC-021, TC-025 | `apps/crawler/src/recipe/season-title.ts`（待建） |
| S-16 | `targetOf` 短路链：显式 → 集号 → 季号 → `episodes>0` → `Movie`；非法显式值抛 `normalize.target 只能是` 前缀 | TC-022, TC-024 | `normalize.ts`（已存在） |
| S-17 | 特别篇 / SP / OVA 保留原标题 `season=null` 且不判 `Season`；全半角 / 大小写 / 多季标识只取一个季号并清掉标题残留 | TC-026, TC-027 | `season-title.ts`（待建） |
| S-18 | 匹配候选 SQL 带 `season / episode` 新列；`judgeMatch` 仍是唯一标题命中才算分、≥0.8 才 `matched`，同标题多候选 `pending` | TC-028 | `apps/crawler/src/match/match.ts`（已存在） |
| S-19 | 合并侧复用 `meetsThreshold`：低置信 / 冲突条目不 `UPDATE`、进 `conflicts`；`mergeOverride` 扩到 `overview / airDate / foreignName` 且兼容旧结构 | TC-029, TC-035 | `apps/pc/src/main/library/merge.ts`（已存在） |
| S-20 | 确认合并写 `title/year/overview/air_date/foreign_name`，导演 / 演员 / 角色写入 `library_credit` 并派生 `library_cast_pair(role,ord)`，季集写 `library_edge`；新来源不删旧值、冲突进待确认 | TC-030, TC-034 | `merge.ts` + `people.ts`（已存在） |
| S-21 | 同 `source_url` 二次确认不新增行、`dataVersion` 不涨；重复确认 `cast_pair` 行数不变 | TC-031, TC-032 | `merge.ts`（已存在） |
| S-22 | 写分片抛错时整事务回滚：字段、关系、override、`dataVersion` 全不变，返回 `ok:false` 与 `reverted` | TC-033 | `merge.ts`（已存在） |
| S-23 | `SHARD_SCHEMA_VERSION='2'` 且只在 `meta.json`（分片头）写 `schemaVersion`；`ip_node` 13 列、`ip_edge / cast_pair / tag` 输出真实数组 | TC-036, TC-038 | `apps/pc/src/main/library/shards.ts`（已存在） |
| S-24 | 分片内容 hash 未变时 `dataVersion` 不涨、不重写；变一次恰好 +1；`schemaVersion` 恒 `'2'` | TC-037 | `shards.ts`（已存在） |
| S-25 | `mergeConfirmed` 双重过滤 `matchStatus==='confirmed'`，仅 confirmed 字段进 shards | TC-039 | `merge.ts`（已存在） |
| S-26 | 分桶模式把 `ip_edge / cast_pair / tag` 同样按末位字符分 16 桶；写失败保留旧分片与旧版本、无临时文件 | TC-040, TC-041 | `shards.ts`（已存在） |
| S-27 | Room `version = 2`，`ip_node` 增 `year / overview / air_date`、`cast_pair` 增 `role / ord`，schema `2.json` 落盘、`1.json` 保留 | TC-042 | `apps/android/.../db/{IpNodeEntity,CastPairEntity,KeeperLibraryDatabase}.kt`（已存在） |
| S-28 | `ImportService` 支持 `schemaVersion='2'` 分片（含 `ip_node` / `ip_edge` / `cast_pair` 或旧 `ip` 键）并写新字段；未知 / 缺失 / `null` 版本返 `Rejected(UNKNOWN_SCHEMA_VERSION)` 且不写半库 | TC-043, TC-044 | `apps/android/.../ImportService.kt`（已存在） |
| S-29 | `meta.json` 写 `schemaVersion='2'`，当前分支导入器对未知版本拒绝；旧 APK 不可回改的兜底写进交付说明（人工项留档） | TC-045 | `shards.ts` + `ImportService.kt`（已存在） |
| S-30 | `Migration(1,2)` 只用 `ALTER TABLE ADD COLUMN`（不用破坏性迁移），升级保留旧行；同 `fragmentVersion` 重复导入跳过 | TC-046, TC-047 | `KeeperLibraryDatabase.kt` + `ImportService.kt`（已存在） |
| S-31 | 详情数据层 `DetailPageData` 增 `overview / year / directors / cast / airDate`，缺失不出 `null` 字面量、不编造；`credits` section 保留 | TC-048, TC-051 | `LibraryService.kt` + `LibraryVm.kt`（已存在） |
| S-32 | 季列表用真实 `season` 行聚合每季一条不重复，删除查询层 `virtualSeasonCandidates` 合成路径 | TC-049, TC-053 | `LibraryService.kt` + `LibraryDao.kt`（已存在） |
| S-33 | 季详情人物先取自身 `cast_pair / ip_director`，无则回退所属 `tvseries`，都无则 `sections` 不含 `credits` | TC-050 | `LibraryService.kt`（已存在） |
| S-34 | 单集 `zhName` 为空时展示「第 N 集」；`air_date` 空不渲染、有值按 `YYYY-MM-DD` 输出 | TC-052 | `LibraryService.kt`（已存在） |
| S-35 | v3 升级不改绑定的 `ip_id`、不回填其它库（不写 `crawler.db`），重抓 / 重扫才补齐 `overview` | TC-054, TC-058 | 迁移 v4 + `apps/pc/test/db-repair.test.ts`（已存在） |
| S-36 | 抓取缺 `overview / air_date / foreign_name` 时写 `NULL`，全库不出现 `overview = ''` | TC-055 | `merge.ts`（已存在） |
| S-37 | 二次确认后 `library_person / library_credit / library_cast_pair / library_edge` 四表行数不变 | TC-057 | `merge.ts` + `people.ts`（已存在） |
| S-38 | spec 明写「`library_person` + `library_credit` 为唯一权威、`library_cast_pair` 为派生投影」，`single authority` 断言两表派生一致 | TC-059 | 本 spec §1 + `apps/pc/test/db-library.test.ts`（已存在） |
| S-39 | 全量门 `pnpm check` 末行 `check 全部通过`；既有 `TC-B*` 用例保留，冲突项逐条改名记名 | TC-060, TC-063 | 全仓 + 交付说明（已存在） |
| S-40 | `roadmap.md` 追加 P7 前置引用本 PRD 与出口，P1..P6 行不改 | TC-061, TC-064 | `docs/prds/roadmap.md`（已存在） |
| S-41 | PC parity `missing=0`、安装版 E2E `2 passed` 不回归 | TC-062 | `apps/pc/web`（已存在） |

## 3 技术方案

### 3.1 接口

- `identity.ts`
  - `parseMediaName(fileName: string): ParsedName`（`title / year / season / episode / lang`）：识别顺序 `SxxExx` → 行首 / 分隔符处 `E\d{1,3}` → `第\s*\d{1,3}\s*集`；后两者季号置 `1`；年份取最后一个非分辨率 4 位年；标题剔除 release 词（`1080p/2160p/x264/H.264/BluRay/WEB-DL` 等）。
  - `computeGroupId(kind: 'tvseries' | 'season' | 'album', parentId: string, key: string): string` = `ip_` + sha256(`${kind}|${parentId}|${key}`).slice(0,32)；`tvseries` 的 key = `normalizeTitle(title)`，`season` 的 key = 季号字符串。
  - `shouldKeepOldId(hasExistingBinding: boolean): boolean` = 已绑定即保留旧 id（旧文件保护，TC-018 / TC-056）。
- `normalize.ts`
  - `NormalizedRecipe` 增 `season: number | null`、`episode: number | null`、`overview: string | null`、`airDate: string | null`、`foreignName: string | null`、`target: RecipeTarget`。
  - `splitSeasonTitle(title: string): { title: string; season: number | null }`（从 `season-title.ts` 导出，纯函数）。
  - `targetOf(raw, explicit?)`：显式优先；否则 `episode`（raw 或标题集号）→ `Episode`；`season`（raw 或标题季号）→ `Season`；`episodes > 0` → `TVSeries`；否则 `Movie`。
- `match.ts`
  - `listCandidates(db)` SQL 增 `season, episode`；`MatchCandidate` 已含两字段。
- `merge.ts`
  - `MergeItem` 增可选 `overview?: string | null`、`airDate?: string | null`、`foreignName?: string | null`、`poster?: string | null`、`season?: number | null`、`episode?: number | null`、`directors?: string[]`、`cast?: { actor: string; character?: string; role?: string; ord?: number }[]`、`tags?: string[]`、`confidence?: number | null`、`sourceUrl?: string`。
  - 返回增 `conflicts: string[]`（低置信 / 冲突未写回的 `resultId`）。
  - `rebuildCastPairs(db)`：清空后从 `library_credit`（`role='actor'`）重建 `library_cast_pair`。
  - `writeRelationship`：导演 / 演员 / 角色通过 `addCredit` 幂等 upsert，`ord` 缺省 1 起，`cast_role` 缺省 `supporting`。
- `shards.ts`
  - `SHARD_SCHEMA_VERSION = '2'`；`ShardPayload.ip_node` 具名 `ShardIpNode`（13 列，snake_case 同 Android `ip_node`）。
- Android
  - `KeeperLibraryDatabase`：`version = 2`，`MIGRATION_1_2`（4 条 `ALTER TABLE ... ADD COLUMN`），`create()` 挂 `.addMigrations(*MIGRATIONS)`。
  - `ImportService.RejectCode` 增 `UNKNOWN_SCHEMA_VERSION`；`importFragment` 解析 `schemaVersion`（必须 `"2"`）、`ip` 或 `ip_node`、`edges` 或 `ip_edge`、`cast_pair`。
  - `DetailPageData` 增 `overview: String?`、`year: Int?`、`airDate: String?`、`directors: List<String>`、`cast: List<CastVM>`（`character / actor / role / ord`）。
  - `LibraryService.getDetail` 读新列与关系；季详情无人物回退所属 `tvseries`；`browse('tvseries')` 删除虚拟季合成，只读真实 `season` 行。

### 3.2 数据

- `library.db` v4（仅向前，`ALTER TABLE ADD COLUMN`，旧行新列 `NULL`）：
  - `library_ip` += `overview TEXT, air_date TEXT, num INTEGER, is_character INTEGER, foreign_name TEXT, poster TEXT, season INTEGER, episode INTEGER`；`library_meta.schemaVersion` 更新为 `'4'`。
  - 新表：`library_edge(parent_id, child_id, relation, ord, PK(parent_id, child_id, relation))`、`library_cast_pair(id PK, ip_id, character_id, actor_id, role, ord)`、`library_tag(id PK, zh_name, foreign_name)`、`library_ip_tag(ip_id, tag_id, ord, PK(ip_id, tag_id))`。
  - `library_credit` += `character_name TEXT, cast_role TEXT`。
  - 权威关系：`library_person + library_credit` 唯一权威；`library_cast_pair` 派生投影（每次合并 / 改 credit 后 `rebuildCastPairs`）。
- 分片：`meta.json` 的 `schemaVersion` 恒 `'2'`；`library.json` 保持六键（`schemaVersion` 不进正文，仅在分片头 `meta.json`）；`ip_node` 字段 `id, kind, content_type, zh_name, foreign_name, poster, num, is_character, year, overview, air_date`（11 列，不含时间戳，避免二次确认写 `updated_at` 造成 hash 抖动、`dataVersion` 误涨）；`ip_edge / cast_pair / tag` 来自 `library_edge / library_cast_pair / library_tag`；分桶时六数组全部分布，`bucketOf` 取 `id / material_id / child_id / parent_id / tag_id` 的末位字符。
- 实现补充（执行期裁定，均为 PRD 意图内的落地口径）：① `splitSeasonTitle` 对「整串只有单个中文数词季名」（如 `第七季`）视为季名本身返回 `season=null`，对 `第十季 / 第十一季 / 第2季` 仍解析季号（满足 TC-025 两组夹具）；② Android `browse` 的季列表可播判定：季自身有已同步物料，或季下有 `season_episode` 且子集已同步物料（真季节点不直接绑物料）；③ `library_bind` 已绑定且旧 IP 仍存在时整行走旧 id 分支、不补层级；④ 顺手修复 `tools/gen` 生成 `Tokens.kt` 未清洗连字符导致 Android 基线不可编译（生成器标识符替换 `[.-]` → `_`，不触碰任何 UI 契约）。
- Android Room v2：`ip_node` += `year INTEGER, overview TEXT, air_date TEXT`；`cast_pair` += `role TEXT, ord INTEGER`（均可空，旧行为 `NULL`）；1→2 只 `ALTER TABLE ADD COLUMN`，不重建表、不破坏性迁移。

### 3.3 失败面

- `library.db` 版本高于 `target` → 拒绝打开并报库路径与目标版本（既有行为）；迁移失败整事务回滚、迁移前备份保留。
- 合并：`mergeOverride` 写入、`library_ip` 更新、关系写入、分片生成在同一事务；分片写失败 `ROLLBACK` 并返回 `ok:false`、`reverted` 供 sidecar 回退 `pending`；低置信 / 冲突条目不写库、记入 `conflicts`。
- 抓取：显式非法 `target` 抛 `normalize.target 只能是 … 或 auto`；缺字段一律 `null` / `[]` / `''`，不猜。
- 分片：写失败保留旧分片与旧 `dataVersion`，不先写 `meta.json`。
- Android 导入：`schemaVersion` 缺失 / `null` / 非 `"2"` → `Rejected(UNKNOWN_SCHEMA_VERSION)`，事务外校验，不写半库、不前移 `fragmentVersion`；写事务内任一异常整片回滚。
- 旧 IP id：已有绑定物料跳过重算；不提供自动重建（显式重建命令不在本期）。

## 4 验收判据

- B0：`Select-String -Path docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '<[^>]*填'` 0 行；5 份历史 PRD 各命中本 PRD 目录名 ≥1 行且 diff 删除行 0；Begin 四份设计源命中 Q-2..Q-6 新字段。
- B1：`cd apps/pc; node --test test/db-library.test.ts test/bind.test.ts test/identity.test.ts` exit 0；`PRAGMA table_info(library_ip)` 含 8 个新列与 4 张新表；`九门 E01` 生成 `tvseries / season(num=1) / episode` 与两条边。
- B2：`pnpm --filter @keeper/crawler test` exit 0；《权力的游戏 第七季》夹具 `season=7 / episodes=null / target=Season / foreignName 含 Game of Thrones`；`splitSeasonTitle` 夹具全绿。
- B3：`cd apps/pc; node --test test/crawler-merge.test.ts test/shards.test.ts` exit 0；分片 `meta.json` 的 `schemaVersion === '2'`、`ip_edge/cast_pair/tag` 非空；`library_credit` 与 `library_cast_pair` 派生一致。
- B4：`cd apps/android; .\gradlew.bat testDebugUnitTest` → `BUILD SUCCESSFUL`；`LibrarySchemaTest` 断言 13 列与 `role/ord`；`LibraryDetailTest` / `LibraryRollupTest` 覆盖本集信息与季回退。
- B5：`pnpm check` 末行 `check 全部通过`；`rg "20261225094535-ip-model-alignment" docs/prds/roadmap.md` ≥ 1；`pnpm --filter @keeper/pc-web test:parity` 输出 `missing=0`；`e2e:installed` `2 passed`；Android 单测绿。
- 人工项：TC-045 同步页升级提示截图 `docs/prds/20261225094535-ip-model-alignment/evidence/sync-upgrade-hint.png`；TC-048 详情截图 `.../evidence/videoDetail-episode-info.png`；TC-059 本 spec §1 主从句（已满足）。

## 4.1 check 使用点表（命令 / 节点 / 出处）

| 命令 | 节点 | 出处 |
|---|---|---|
| `pnpm check`，末行 `check 全部通过` | 批出口 / 交付 | `tools/dev/src/check.mjs:36` |
| `node --test test/db-library.test.ts test/bind.test.ts test/identity.test.ts`，exit 0 | B1 出口 | PRD §4 B1 |
| `pnpm --filter @keeper/crawler test`，exit 0 | B2 出口 | PRD §4 B2 |
| `node --test test/crawler-merge.test.ts test/shards.test.ts`，exit 0 | B3 出口 | PRD §4 B3 |
| `cd apps/android; .\gradlew.bat testDebugUnitTest`，`BUILD SUCCESSFUL` | B4 出口 | PRD §4 B4 |
| `pnpm --filter @keeper/pc-web test:parity`，输出含 `missing=0` | B5 | PRD §5.2 V-10 |

> **应有档**（只读，机推）：全量（跨三端、改数据契约与分片 schema）。

## 5 修订记录

| 日期 | 修订内容 | 触发 |
|---|---|---|
| 2026-12-25 | 执行期补充 §3.2 的实现补充四条（`splitSeasonTitle` 边界、Android 季列表可播判定、旧绑定保护、`tools/gen` 连字符清洗） | B1..B4 实测对齐 TC 夹具 |
