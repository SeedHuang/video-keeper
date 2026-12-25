# IP 元数据模型对齐与季集人物扩展 — 测试用例（testcase）

> **设计档**：全量（PRD §5.1 的 10 行功能映射（编号 1..10，`index.md:181-192`）与 §5.2 的 V-1..V-10（`index.md:198-207`）逐条展开，不抽样、不留空档；每个 V 按「正例 / 负例（失败面）/ 边界」三向派生）
> **N=3**：每个 V 至少 3 条；硬约束「负例 + 边界 ≥ 正例」逐 V 成立（逐 V 计数见 §5.2），全局 22 正 + 20 负 + 22 边 = 64，负例 + 边界 42 ≥ 正例 22。
> **来源 PRD**：`docs/prds/20261225094535-ip-model-alignment/index.md`（已定稿，唯一需求源）
> **编写者**：senior-sdet
> **创建日期**：2026-12-25
> **独立性声明**：本席未参与本 PRD 起草，也未参与 §0 的 Q-1..Q-10 十项裁定；本文件只依 `index.md`（已定稿）§5.2 的 10 条 V 逐条折用例，只记录测试设计与判据；本席**不改 PRD**、**不改 `docs/prds/20261220220000_Begin/**` 设计稿**、**不改任何业务代码与测试文件**、**不写 spec / plan**；本席无命令授权，**未跑任何命令**，故文中所有「现状」均以 `path:line` 原文为已读证据，所有「待建 / 待改」均为未落地项；与设计源的口径分歧一律进 §6，不在文内裁决。
> **被测件**：仓库 `d:\Seed\video-keeper` 的交付面 —— `apps/pc/src/main/db/migrations/library.ts`（迁移 v4）、`apps/pc/src/main/library/{identity,bind,merge,shards}.ts`、`apps/crawler/src/recipe/normalize.ts` 与 `apps/crawler/src/match/match.ts`、`apps/pc/src/main/db/migrate.ts`（备份与修复）、`apps/android/app/src/main/java/com/keeper/library/**`（Room schema 2、实体、`ImportService`、详情 / 季页读取），以及 `docs/prds` 下 5 个历史 PRD 与 `docs/prds/roadmap.md` 的修订指向。
> **依据件**：`docs/prds/20261225094535-ip-model-alignment/index.md`（唯一需求源）；设计源 `docs/prds/20261220220000_Begin/types/ip.md`、`servcies/pc/library/index.md`、`servcies/android/library/index.md`、`ui/android/pages/videoDetail/index.md`、`ui/android/pages/album/index.md`、`ui/pc/pages/crawler/index.md`；同仓范式 `docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/testcase.md`、`docs/prds/20261224080625-p5-crawler-subtitle/testcase.md`。
> **执行环境**：Windows 10/11 + PowerShell 5 + Node 24 + pnpm 12.6.0（`package.json:6`「  "packageManager": "pnpm@12.6.0",」）；PC 侧测试是 `apps/pc` 下 `node --test test/<file>.test.ts`（`apps/pc/package.json:20`「    "test": "node --test \"test/*.test.ts\""」），crawler 是 `apps/crawler` 下 `node --test`（`apps/crawler/package.json:11`「    "test": "node --test"」），Android 是 `apps/android` 下 `.\gradlew.bat testDebugUnitTest`（`apps/android/gradlew.bat` 存在）；全量门在仓库根 `pnpm check`（`package.json:9`「    "check": "node tools/dev/src/check.mjs",」）。
> **交付签名**：testcase｜senior-sdet｜设计期基线（本席无命令授权，未跑命令；执行人按 §7.2 复跑后回填）

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| 命令写法 | 只用 `;` 分隔，不用 `&&`、`??`、bash 语法；`$LASTEXITCODE` 必须在被测命令之后立刻读 | PowerShell 5 不解析 `&&` |
| 判据只认三样 | 命令退出码 / 末行或指定输出串 / 具名断言命中数 | 不接受「功能正常」「看着对」；每条判据都给了可复跑命令与期望值 |
| 断言命名 | 新增 / 改动的 `node --test` 用例标题、Android `@Test` 方法名注释里必须含本文 TC 号（如 `TC-006`）；跑完用 `Select-String -Pattern 'TC-006'` 至少命中 1 | 否则 exit 0 只证明「没报错」，不证明「这条跑了」 |
| 类型三分 | 正例 = 合法输入下正面要求成立；负例 = 非法输入 / 故障环境下有可观察拒绝或失败面；边界 = 正常与异常的分界取值、两态交界、能力上限 | 本文负例 20 + 边界 22 ≥ 正例 22（见 §5.1） |
| 判据来源 | 「直引」= PRD 明文可机判（V 判据原话、§3.4 约束、§4 批次出口、Q-1..Q-10 裁定）；「派生」= PRD 未写细节，本席按 PRD 意图 + 现状契约补的可机判形态，**需开发确认**，分歧进 §6 | 与 P5.2 同范式（`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/testcase.md:22`「\| 判据来源 \| 「直引」= PRD 明文可机判…」） |
| 变更注入型（突变）用例 | 标「突变」的 TC 要求：先人为注入该缺陷跑一次**必须红**，还原后再跑**必须绿** | 只证明「绿」不证明这条用例抓得住缺陷；突变是判别力证据（见 §5.4） |
| 现状基线不得写成已存在 | §0.1 基线表逐条带 `path:line`；凡仓库里没有的一律在 TC 前置里写「待建 / 待改」 | 本文件不写任何「已实现」的推测句 |
| 人工项写法 | 不可机判的判据写明「谁看、看什么、留什么证据（截图文件名 / 控制台文本）」 | 清单见 §5.3 |
| 不测项 | PRD §2 非目标、§3.2/§3.3 不采用方案，出现即越界用例 | 清单见 §4 |
| 术语 | 见附录 A（中文解释非空） | — |

### 0.1 仓库现状基线（逐条带锚，本席已读原文核实；**不得把下列任何一项写成「已存在」**）

| # | 事实 | 锚 |
|---|---|---|
| 1 | `library.db` 迁移链 `target: 3`，无 v4 | `apps/pc/src/main/db/migrations/library.ts:65`「  target: 3,」 |
| 2 | `library_ip` 仍为 7 列（`id / kind / content_type / title / year / shard / updated_at`），无 `overview` | `apps/pc/src/main/db/migrations/library.ts:21`「CREATE TABLE IF NOT EXISTS library_ip (」、`:25`「  title        TEXT NOT NULL,」、`:26`「  year         INTEGER,」 |
| 3 | `library_person` / `library_credit` 已在 v3 建表，但无抓取写入接线 | `apps/pc/src/main/db/migrations/library.ts:45`「const SCHEMA_LIBRARY_V3 = \`」、`:54`「CREATE TABLE IF NOT EXISTS library_credit (」；`apps/pc/test/people.test.ts:26`「test('TC-B3-17 人物维度：演员/导演/角色/作者/歌手可写入并按人查询', () => {」 |
| 4 | 分片 `schemaVersion` 常量是 `'1'` | `apps/pc/src/main/library/shards.ts:7`「export const SHARD_SCHEMA_VERSION = '1'」 |
| 5 | 分片 `ip_node` 只查 4 列 | `apps/pc/src/main/library/shards.ts:44`「  const ipNode = db.prepare('SELECT id, kind, title, year FROM library_ip ORDER BY id').all()」 |
| 6 | `ip_edge / cast_pair / tag` 固定返回空数组 | `apps/pc/src/main/library/shards.ts:58`「  return { ip_node: ipNode, ip_edge: [], cast_pair: [], tag: [], material, material_binding: binding }」 |
| 7 | 8 MB 分桶只把 `ip_node / material / material_binding` 分下去 | `apps/pc/src/main/library/shards.ts:111`「  } else {」、`:124`「    for (const row of payload.ip_node) buckets[bucketOf(row)].ip_node.push(row)」 |
| 8 | 内容未变时 `dataVersion` 不动 | `apps/pc/src/main/library/shards.ts:88`「  if (previousHash === hash) {」 |
| 9 | `MergeItem` 只有 `title` / `year`；`UPDATE` 只写 `title` / `year` / `updated_at` | `apps/pc/src/main/library/merge.ts:8`「export interface MergeItem {」、`:85`「    const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')」 |
| 10 | 覆盖记录键前缀 `mergeOverride:`，`bindAll` 后会重放 | `apps/pc/src/main/library/merge.ts:4`「/** `library_meta` 里的覆盖键前缀：`mergeOverride:<ipId>`（S-38） */」、`:118`「export function reapplyMergeOverrides(db: DatabaseSync): number {」 |
| 11 | `bind.ts` 只按文件 upsert 终端 IP，`ipKind` 有季号即 `episode`、无季号即 `movie`，从不建 `tvseries` / `season` | `apps/pc/src/main/library/bind.ts:26`「  return season ? 'episode' : 'movie'」、`:85`「      const id = computeIpId({」 |
| 12 | 文件名解析只认 `SxxExx` | `apps/pc/src/main/library/identity.ts:60`「  const ep = base.match(/[Ss](\d{1,2})[Ee](\d{1,3})/)」 |
| 13 | IP id 只吃 `kind + 规范化标题 + 年份 + 季集号` | `apps/pc/src/main/library/identity.ts:25`「export function computeIpId(input: IpInput): string {」 |
| 14 | `NormalizedRecipe` 只有 6 个字段，无 `season / episode / overview / airDate / foreignName` | `apps/crawler/src/recipe/normalize.ts:3`「export interface NormalizedRecipe {」 |
| 15 | `targetOf` 只按 `episodes > 0` 判剧集，否则 `Movie` | `apps/crawler/src/recipe/normalize.ts:21`「  return typeof episodes === 'number' && episodes > 0 ? 'TVSeries' : 'Movie'」 |
| 16 | `characters` 走「演员名 → 空串」或同序配对 | `apps/crawler/src/recipe/normalize.ts:108`「      if (actor !== '') characters[actor] = characterNames[i] ?? ''」 |
| 17 | 匹配是「标题命中集恰好 1 个 + 综合分过门槛才 `matched`」，季集分需 season 与 episode 同时命中 | `apps/crawler/src/match/match.ts:60`「export function judgeMatch(item: MatchItem, candidates: MatchCandidate[]): MatchVerdict {」、`:39`「  const episode =」 |
| 18 | 候选取自 `library_ip` 三列，无季集号 | `apps/crawler/src/match/match.ts:93`「  const rows = libraryDb.prepare('SELECT id, title, year FROM library_ip ORDER BY id').all() as unknown as {」 |
| 19 | Android Room 版本是 1 | `apps/android/app/src/main/java/com/keeper/library/db/KeeperLibraryDatabase.kt:27`「    version = 1,」 |
| 20 | `IpNodeEntity` 字段到 `is_character` 为止，无 `year / overview / air_date` | `apps/android/app/src/main/java/com/keeper/library/db/IpNodeEntity.kt:17`「data class IpNodeEntity(」、`:25`「    @ColumnInfo(name = "is_character", defaultValue = "0") val isCharacter: Int,」 |
| 21 | `CastPairEntity` 只有三列，无 `role / ord` | `apps/android/app/src/main/java/com/keeper/library/db/CastPairEntity.kt:13`「data class CastPairEntity(」 |
| 22 | `ImportService` 的 `RejectCode` 只有四值，且 `importFragment` 无 `schemaVersion` 校验 | `apps/android/app/src/main/java/com/keeper/library/ImportService.kt:22`「enum class RejectCode { NOT_JSON, MISSING_IP_KEY, MATERIALS_NOT_ARRAY, CONSTRAINT_FAILED }」、`:44`「    suspend fun importFragment(type: FragmentType, version: String, json: String): ImportResult {」 |
| 23 | Android 现有 schema 断言锁死 `ip_node` 的 10 列清单 | `apps/android/app/src/test/java/com/keeper/library/db/LibrarySchemaTest.kt:84`「        assertEquals(」、`:85`「            listOf("id", "kind", "content_type", "zh_name", "foreign_name", "poster", "num", "is_character", "created_at", "updated_at"),」 |
| 24 | Android 详情测试已断言演职人员区存在 | `apps/android/app/src/test/java/com/keeper/library/LibraryDetailTest.kt:64`「        assertTrue("必须含演职人员区", episode.sections.any { it.kind == "credits" })」 |
| 25 | 5 个历史 PRD 尚无本 PRD 的修订指向（`rg` 只命中本 PRD 自身 1 个文件） | `docs/prds/20261225094535-ip-model-alignment/index.md:198`（V-1 期望 `5`）；本席 Grep `20261225094535-ip-model-alignment` 于 `docs/prds` → 命中 1 个文件（本 PRD `index.md`） |
| 26 | `roadmap.md` 记 P7「未开」，前置清单 6 条里没有本 PRD 出口 | `docs/prds/roadmap.md:119`「\| P7 \| 未开 \| — \| — \| — \|」、`:102`「- [ ] 前置 PRD 已合并，且其出口判据可复跑通过」 |
| 27 | 全量门末行固定串 | `tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」 |
| 28 | `apps/pc/test/identity.test.ts` 与 `apps/pc/test/merge.test.ts` **不存在**（PRD 出口命令点名了它们；现状对应断言在 `bind.test.ts` 与 `crawler-merge.test.ts`） | Glob `apps/pc/test/*.test.ts` 命中 36 个文件，无 `identity.test.ts`、无 `merge.test.ts`；现有：`apps/pc/test/bind.test.ts:33`「test('TC-B1-16 ip_ 稳定且有规范化：大小写/全角/空格不影响，拼音不参与', () => {」、`apps/pc/test/crawler-merge.test.ts:62`「test('P5 TC-B2-08 merge updates title only', () => {」 |
| 29 | 现有 P5 合并用例断言「只写 title」，与本 PRD Q-7 冲突 | `apps/pc/test/crawler-merge.test.ts:62`「test('P5 TC-B2-08 merge updates title only', () => {」、`docs/prds/20261225094535-ip-model-alignment/index.md:23`「Q-7 \| 确认后合并写回范围 \| **已裁：A（采用）**」 |
| 30 | 修复老库缺列 / 缺表的能力已在迁移后执行 | `apps/pc/src/main/db/migrate.ts:115`「        repairOptionalColumns(db, file)」、`:116`「        repairOptionalTables(db, file)」 |
| 31 | 迁移前备份只在「非新库且待升级」时做，最多留 3 份 | `apps/pc/src/main/db/migrate.ts:98`「          if (!isNew) backupDatabase(root, file, version)」、`:53`「/** 迁移前把库复制到 backup/<db>-v<旧版本>-<时间戳>.db，只留最近 3 份 */」 |
| 32 | 库版本高于程序支持时拒绝打开 | `apps/pc/src/main/db/migrate.ts:94`「        if (version > chain.target) {」 |
| 33 | `pc-web` 已有 parity 与安装版脚本 | `apps/pc/web/package.json:13`「    "test:parity": "vitest run test/parity.test.tsx",」、`:16`「    "e2e:installed": "pnpm run e2e:build && pnpm --workspace-root exec electron-builder --dir && playwright test tests/e2e/installed.spec.ts",」 |

---

## 1 R 表（需求点 → PRD 依据锚）

> 每条 R 的锚 ≥ 2 项、且来自 ≥ 2 个不同文件：一项是本 PRD `index.md`（V 编号 + 节号 + 原文短句），另一项是设计源或仓库代码 `path:line`（附该行原文子串）。
> 路径约定：`index.md` = `docs/prds/20261225094535-ip-model-alignment/index.md`（唯一需求源）；其余路径写仓库相对路径。
> R 与 V 不是一对一：同一 V 拆成多条 R（一条 R 只表达一个可机判点），全部 R 在 §2 被 V 收口。

| R | 需求点 | PRD 依据锚（V + 节 + 原文 + 设计源 / 代码） | 对应 TC |
|---|---|---|---|
| R-01 | 本 PRD 已定稿、Q-1..Q-10 全部已裁为 A、正文无模板占位符 | V-1；§0；`index.md:3`「> **状态**：已定稿」、`index.md:4`「> **定稿**：2026-12-25（用户确认 Q-1 至 Q-10 全部采用推荐项 A）」、`index.md:198`「本 PRD 无占位符且 Q 全部已裁；5 个原 PRD 含修订指向」 | TC-001、TC-005 |
| R-02 | 5 个历史 PRD（P3 / P5 / P5.1 / P5.2 / P6）各含「被本 PRD 修订」指向，且只增指向不改历史正文 | V-1；§4 B0 / B5；`index.md:170`「P3/P5/P5.1/P5.2/P6 五份文档都能搜到本 PRD 目录名」、`index.md:175`「`rg -l "20261225094535-ip-model-alignment" docs/prds` 命中 5 个原 PRD 目录」、`index.md:198`「5 个原 PRD 含修订指向」、`docs/prds/roadmap.md:115`「\| P3 \| 已定稿 \| 2026-12-23 \|…」 | TC-002、TC-003 |
| R-03 | Begin 设计源按 Q-2 / Q-3 / Q-4 / Q-5 / Q-6 回写（`IPBase` 加 `year?`/`overview?`、`CastMember` 加 `role?`/`ord?`、`Episode` 加 `airDate?`、`ip_node` 加 `year`/`overview`/`air_date`、虚拟季改落 `ip_node`） | V-1；§3.1 设计文档；`index.md:127`「修订 `types/ip.md`（`IPBase` 加 `year?` / `overview?`；`CastMember` 加 `role?` / `ord?`；`Episode` 加 `airDate?`…）」、`docs/prds/20261220220000_Begin/types/ip.md:63`「interface IPBase {」、`docs/prds/20261220220000_Begin/servcies/android/library/index.md:245`「季的「虚拟第 1 季」在查询层合成，不落 `ip_node`」 | TC-004 |
| R-04 | `library.db` 迁移链 `target` 从 3 升 4；v4 给 `library_ip` 加 `overview`/`air_date`/`num`/`is_character`/`foreign_name`/`poster`，并建 `library_edge` / `library_cast_pair` / `library_tag` / `library_ip_tag` | V-2；§5.1 功能 2；`index.md:199`「`library.db` 迁移从 v3 到 v4 后，`library_ip` 含 `overview` / `air_date` / `num` / `is_character` / `foreign_name` / `poster`」、`index.md:128`「`library_ip` 镜像列扩到 `ip_node` 同构…新增 `library_edge`、`library_cast_pair`、`library_tag`、`library_ip_tag`」、`apps/pc/src/main/db/migrations/library.ts:65`「  target: 3,」、`:21`「CREATE TABLE IF NOT EXISTS library_ip (」 | TC-006、TC-008 |
| R-05 | 空库可建 v4、v3 旧库可升 v4 且不丢行；旧行新列为 `NULL` 而非空串 | V-2、V-9；`index.md:199`「空库与旧库（v3）都能迁」、`index.md:206`「断言旧行 id 全等、新列为 `null`」、`index.md:25`「旧行新字段为 `NULL`」、`apps/pc/test/db-library.test.ts:56`「test('TC-B0-03 迁移幂等、四库版本各自递进、迁移前备份只留 3 份', () => {」 | TC-007、TC-008、TC-011 |
| R-06 | 迁移幂等与版本保护：二次打开版本不抖、迁移前备份最多 3 份、库版本高于程序支持时拒绝打开 | V-2；§4 B1 回滚；`index.md:171`「保留迁移前 `library.db` 备份（沿用 P3 备份策略）」、`apps/pc/src/main/db/migrate.ts:98`「          if (!isNew) backupDatabase(root, file, version)」、`:94`「        if (version > chain.target) {」、`apps/pc/test/db-library.test.ts:92`「test('TC-B0-04 库版本高于程序支持时拒绝打开', () => {」 | TC-010 |
| R-07 | 新增表与分片 / 手机表同构（`snake_case`，含 `role`/`ord`），`library_credit` 与 `library_cast_pair` 不得双权威 | V-2；§3.4 约束 6；`index.md:164`「历史 `library_person` / `library_credit` 与新增 `library_cast_pair` 二选一或在 spec 定清主从，禁止两套数据同时是权威」、`index.md:218`「测试断言两表派生一致或只保留一套写入口」、`docs/prds/20261220220000_Begin/servcies/android/library/index.md:92`「CREATE TABLE cast_pair (」 | TC-009 |
| R-08 | `parseMediaName` 支持 `S01E01`、`E01`、`第N集`；同片不同写法归一化为同一剧名 + 季 + 集；重复扫描不产生双份节点 | V-3；§5.1 功能 3；`index.md:200`「`S01E01`、`九门 E01`、`九门 第1集` 归一化为同一剧名 + 季 + 集（按 Q-8 规则）」、`index.md:24`「`parseMediaName` 支持 `S01E01`、`E01`、`第N集` 等（先只认无损格式）」、`apps/pc/src/main/library/identity.ts:60`「  const ep = base.match(/[Ss](\d{1,2})[Ee](\d{1,3})/)」 | TC-012、TC-017 |
| R-09 | `bind.ts` 生成 `tvseries` / `season` / `episode` 节点与 `series_season` / `season_episode` 两条边 | V-3；`index.md:200`「绑定后生成 `tvseries` / `season` / `episode` 节点与两条边」、`index.md:128`「`bind.ts` 增加分组节点与边生成」、`apps/pc/src/main/library/bind.ts:85`「      const id = computeIpId({」 | TC-013、TC-017 |
| R-10 | 无季剧集落真实虚拟第 1 季（`num=1`，id 按 `ip_` + hash(kind + 上级 id + 季号)），重扫 id 稳定 | V-3；§0 Q-2；`index.md:18`「PC 生成分片时落一个真实的 `season` 节点（`num=1`，id 按 `ip_` + hash(kind + 上级 id + 季号)）」、`index.md:200`「无季剧集按 Q-2 生成虚拟第 1 季」、`index.md:159`「旧 IP id 不重算；分组节点 id 按 `ip_` + hash(kind + 上级 id + 序号 / 名称) 生成；虚拟季也遵守同一规则」、`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:38`「\| 分组节点（季 / 专辑） \| `ip_` + hash(`kind` + 上级 id + 序号 / 名称) \| 季用剧 id + 季号 \|」 | TC-014、TC-019 |
| R-11 | 旧文件不重算旧 IP id；新解析只对新文件（或显式「重建剧集层级」命令）生效 | V-3、V-9；§0 Q-9；`index.md:25`「不重算已有 IP id」、`index.md:200`「旧文件不重算旧 IP id」、`index.md:213`「旧文件已绑定行不重算 id（Q-9）；新解析仅对新文件或显式「重建剧集层级」命令生效」、`apps/pc/src/main/library/identity.ts:25`「export function computeIpId(input: IpInput): string {」 | TC-018、TC-054、TC-056 |
| R-12 | 识别不到季集不猜：保持现状不建 `season` / `episode`；标题里的分辨率 / 编码 / 年份不得误判为集号 | V-3；§2 目标 3；`index.md:107`「`S01E01`、`E01`、`第N集` 按 Q-8 规则识别，识别不到就保持现状不猜」、`apps/pc/src/main/library/identity.ts:47`「/** 从文件名解析标题、年份、季集号与语言后缀；取不到就留空，不猜 */」、`apps/pc/src/main/library/identity.ts:68`「  const y = base.match(/[.(](\d{4})[).]?$/)」 | TC-015、TC-016 |
| R-13 | 抓取归一化增 `season` / `episode` / `overview` / `airDate` / `foreignName`；《权力的游戏 第七季》夹具输出 `season=7`、`target=Season`、`foreignName` 含 `Game of Thrones` | V-4；§5.1 功能 4；`index.md:201`「用《权力的游戏 第七季》抓取夹具跑 `normalizeRecipe`：`season=7`、`episodes=null`、`target=Season`、`foreignName` 含 `Game of Thrones`」、`index.md:22`「配方 / normalize 增加 `season`、`episode`、`overview`、`airDate`、`foreignName` 抽取」、`apps/crawler/src/recipe/normalize.ts:3`「export interface NormalizedRecipe {」 | TC-020 |
| R-14 | 标题季号拆分是纯函数：中文「第 N 季」与英文「Season N」拆出基础剧名与季号；电影无季 / 特别篇保留原标题并 `season=null` | V-4；§6 风险「标题格式多样」；`index.md:22`「标题带「第 N 季 / Season N」时拆出基础剧名与季号」、`index.md:215`「标题拆分写成纯函数并加夹具测试（中英文季标识、电影无季、特别篇）；解析不到就保留原标题并 `season=null`，不猜」、`index.md:77`「{"title":"权力的游戏 第七季 Game of Thrones Season 7","year":2017,"episodes":null,"target":"Movie",…}」 | TC-021、TC-025、TC-026、TC-027 |
| R-15 | `targetOf`：显式 `target` 优先；能从标题或字段解析出季 / 集标识判 `Season` / `Episode`；否则剧集判 `TVSeries`；无线索才 `Movie`；非法显式值抛错 | V-4；§0 Q-6；`index.md:22`「`targetOf` 改为「显式 `target` 优先；否则能从标题或字段解析出季 / 集标识时判 `Season` / `Episode`，否则剧集判 `TVSeries`、无线索才 `Movie`」」、`index.md:201`「无季剧集夹具 `target=TVSeries`；电影夹具 `target=Movie`」、`apps/crawler/src/recipe/normalize.ts:13`「export function targetOf(raw: Record<string, unknown>, explicit?: RecipeTarget \| 'auto'): RecipeTarget {」 | TC-022、TC-024 |
| R-16 | 缺字段不编造：无值留 `null` / `[]`；`characters` 有值才写入 `cast[].character`，没值留空串 | V-4、V-9；§3.4 约束 3；`index.md:160`「抓取结果无字段时留空（`null` / `[]`），不得用模型猜、不得继承旧行为把标题整串塞进剧名」、`index.md:106`「`characters` 有值则写入 `cast[].character`，没值就留空不编造」、`apps/crawler/src/recipe/normalize.ts:108`「      if (actor !== '') characters[actor] = characterNames[i] ?? ''」 | TC-023 |
| R-17 | 匹配按「基础标题 + 年份 + 季号 + 集号」；仍保持「唯一命中才算 confidence、≥ 0.8 才 `matched`」不放松 | V-5；§3.1 抓取端；`index.md:129`「匹配按「基础标题 + 年份 + 季号 + 集号」比较，仍保持「唯一命中才计算 confidence、≥0.8 才算 matched」不放松」、`index.md:202`「`node --test apps/pc/test/merge.test.ts apps/crawler/test/match.test.ts` exit 0」、`apps/crawler/src/match/match.ts:60`「export function judgeMatch(item: MatchItem, candidates: MatchCandidate[]): MatchVerdict {」 | TC-028 |
| R-18 | 低置信度不覆盖已有值、冲突进待确认；人工确认覆盖要写 `mergeOverride` 并把 `overview` / `airDate` / 关系纳入覆盖记录 | V-5；§0 Q-7；`index.md:161`「低置信度不覆盖已有值、冲突进待确认；人工确认覆盖要写进 `mergeOverride`」、`index.md:130`「覆盖保护沿用 `mergeOverride:*` 并把 `overview` / `airDate` / 关系纳入覆盖记录」、`index.md:202`「低置信度结果不覆盖已有值」、`apps/pc/src/main/library/merge.ts:4`「/** `library_meta` 里的覆盖键前缀：`mergeOverride:<ipId>`（S-38） */」 | TC-029、TC-035 |
| R-19 | 确认合并写 `title` / `year` / `overview` / `foreign_name` / `air_date` 及导演 / 演员 / 角色（含 `role` / `ord`）、季集关系；关系按 `(ip_id, person_id, role)` 幂等 upsert、不删旧值 | V-5；§0 Q-7；`index.md:23`「确认合并同时写 `title` / `year` / `overview` / `foreignName`，并把导演、出演 / 角色、季集关系、年份、简介写入 `library.db` 与分片」、`index.md:202`「`library_ip` 写 `title/year/overview/air_date` 等；`library_credit` 或 `library_cast_pair` 含导演、演员、角色与 `role` / `ord`；`library_edge` 含季集关系」、`index.md:216`「关系按 `(ip_id, person_id, role)` 幂等 upsert，新来源不删除旧值，冲突进待确认」、`apps/pc/src/main/library/merge.ts:85`「    const update = db.prepare('UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?')」 | TC-030、TC-034 |
| R-20 | 同一 `source_url` 二次确认幂等：不重复写、不新增人物 / 出演行 | V-5、V-9；`index.md:202`「同一 `source_url` 二次确认不重复写」、`index.md:206`「重复确认同一 `source_url` 不新增人物 / 出演行」、`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:114`「5. 同一 `source_url` 二次确认幂等，不重复写入。」 | TC-031、TC-032、TC-057 |
| R-21 | 合并失败整体回滚：`mergeOverride` 不写、`title` 不变、`dataVersion` 不前移 | V-5；§4 B3 回滚；`index.md:173`「分片原子写保留旧分片；新版本内容在未确认前不 bump」、`apps/pc/src/main/library/merge.ts:71`「 * 分片写失败整体 `ROLLBACK`，`dataVersion` 不前移、`title` 不变（S-38、S-39）。」、`apps/pc/test/crawler-merge.test.ts:103`「test('P5 TC-B2-09 failed merge rolls status back', () => {」 | TC-033 |
| R-22 | 分片 `schemaVersion` 从 `'1'` 升 `'2'`，`meta.json` 与每片头都写新版本 | V-6；§3.4 约束 1；`index.md:158`「分片 `schemaVersion` 从 `'1'` 升 `'2'`，`meta.json` 与每片头都写新版本」、`index.md:203`「分片产物 `meta.json` 与分片头 `schemaVersion == "2"`」、`apps/pc/src/main/library/shards.ts:7`「export const SHARD_SCHEMA_VERSION = '1'」 | TC-036、TC-038 |
| R-23 | 分片 `ip_node` 含新列；`ip_edge` / `cast_pair` / `tag` 输出真实数组，不再固定空数组 | V-6；§5.1 功能 6；`index.md:203`「`library.json`（或分桶）内 `ip_node` 含新列，`ip_edge` / `cast_pair` / `tag` 不再固定为空数组」、`index.md:108`「`ipinfo` 分片都包含 `ip_node` 扩展列、真实 `ip_edge`、带 `role` / `ord` 的 `cast_pair` 与 `tag`」、`apps/pc/src/main/library/shards.ts:58`「  return { ip_node: ipNode, ip_edge: [], cast_pair: [], tag: [], material, material_binding: binding }」 | TC-036、TC-038 |
| R-24 | `dataVersion` 只在分片内容变化时 +1；内容未变不涨、不换片 | V-6；§3.4 约束 1；`index.md:203`「内容未变时 `dataVersion` 不涨」、`index.md:158`「`dataVersion` 只在分片内容变化时 +1」、`apps/pc/src/main/library/shards.ts:88`「  if (previousHash === hash) {」 | TC-037 |
| R-25 | 8 MB 分桶路径下新数组同样分布；整片原子写、失败保留旧分片与旧 `dataVersion` | V-6；§6 风险「分片体积增长」；`index.md:217`「沿用现有 8 MB 分桶与整片原子写；测试用缩小 `maxBytes` 覆盖分桶路径」、`index.md:162`「分片仍按 8 MB 分桶、整片原子写；不改变 P4 同步协议与 manifest 结构」、`apps/pc/src/main/library/shards.ts:111`「  } else {」、`:124`「    for (const row of payload.ip_node) buckets[bucketOf(row)].ip_node.push(row)」 | TC-040、TC-041 |
| R-26 | 只有 `confirmed` 的抓取结果进 `ipinfo` 分片 | V-6；§3.1 合并；`index.md:108`「抓取确认合并后，`library.db` 与 `ipinfo` 分片都包含…」、`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:110`「1. 只消费 `crawl_result.match_status = confirmed` 的行（`pending` 不合并）。」、`apps/crawler/src/match/match.ts:103`「 * 只动 `crawl_result` 的 `match_status / matched_ip_id / confidence` 三列，永不写 `confirmed`（S-33）。」 | TC-039 |
| R-27 | Android Room 版本 +1；`ip_node` 加 `year` / `overview` / `air_date`，`cast_pair` 加 `role` / `ord` | V-7；§5.1 功能 7；`index.md:204`「Android Room 从上一版升级后 `ip_node` 含 `year` / `overview` / `air_date`，`cast_pair` 含 `role` / `ord`」、`index.md:131`「Room 数据库版本 +1，实体加字段（`IpNodeEntity` 加 `year` / `overview` / `air_date`，`CastPairEntity` 加 `role` / `ord`）」、`apps/android/app/src/main/java/com/keeper/library/db/KeeperLibraryDatabase.kt:27`「    version = 1,」、`apps/android/app/src/main/java/com/keeper/library/db/IpNodeEntity.kt:17`「data class IpNodeEntity(」 | TC-042 |
| R-28 | `ImportService` 校验 `schemaVersion`：`2` 成功，未知版本拒绝且不写半库 | V-7；§3.4 约束 7；`index.md:163`「Android 导入遇未知 `schemaVersion` 拒绝并保留旧库，不半片导入」、`index.md:204`「导入 `schemaVersion=2` 分片成功，遇到未知版本返回失败且不写半库」、`apps/android/app/src/main/java/com/keeper/library/ImportService.kt:44`「    suspend fun importFragment(type: FragmentType, version: String, json: String): ImportResult {」 | TC-043、TC-044 |
| R-29 | 旧版 App 收到 `schemaVersion=2` 分片拒绝并提示升级（PC 在 `meta.json` 提前写版本） | V-7；§6 风险「`schemaVersion=2` 分片被旧版 Android 导入」；`index.md:214`「`ImportService` 严格校验 `schemaVersion`，未知版本拒绝并保留旧库；PC 在 `meta.json` 提前写版本，让旧端在拉取前识别并在同步页提示升级」、`index.md:174`「旧版 App 收到 `schemaVersion=2` 分片应拒绝导入并提示升级，不写半库」、`apps/android/app/src/main/java/com/keeper/library/ImportService.kt:22`「enum class RejectCode { NOT_JSON, MISSING_IP_KEY, MATERIALS_NOT_ARRAY, CONSTRAINT_FAILED }」 | TC-045 |
| R-30 | Room 1→2 只向前迁移且保留旧行（新列 `NULL`）；同 `fragmentVersion` 重复导入幂等 | V-7；§4 B4 回滚；`index.md:174`「Room 迁移只向前」、`apps/android/app/src/test/java/com/keeper/library/db/LibrarySchemaTest.kt:85`「            listOf("id", "kind", "content_type", "zh_name", "foreign_name", "poster", "num", "is_character", "created_at", "updated_at"),」、`apps/android/app/src/main/java/com/keeper/library/ImportService.kt:64`「        if (dao.getMeta(versionKey) == version) {」 | TC-046、TC-047 |
| R-31 | 详情页「本集信息」显示简介、年份、导演、演员与角色（简介 3 行折叠）；缺失值不得显示编造值或 `null` | V-8；§2 目标 5；`index.md:205`「视频详情页夹具包含简介、年份、导演、演员、角色时，「本集信息」五类都有输出」、`index.md:109`「视频详情「本集信息」能显示简介、年份、导演、演员与角色」、`docs/prds/20261220220000_Begin/ui/android/pages/videoDetail/index.md:27`「\| Tab 内容 \| 选集 = 该季集列表；本集信息 = 简介 + IP 信息（导演 / 原著 / 演员） \|」、`:78`「- 简介：默认 3 行折叠，末尾「展开」；展开后「收起」。」 | TC-048、TC-051、TC-052 |
| R-32 | 季页 / 专辑页按季聚合；无季剧集显示虚拟第 1 季；每季一条、`Season.num` 进标题 | V-8；§2 目标 5；`index.md:205`「无季剧集显示虚拟第 1 季」、`index.md:109`「季页 / 专辑页按季聚合，无季剧集按 Q-2 裁定显示第 1 季」、`docs/prds/20261220220000_Begin/servcies/android/library/index.md:50`「\| 剧集粒度 \| **季**：列表与搜索每季一条，`Season.num` 进标题；无季合成虚拟第 1 季 \|」 | TC-049、TC-053 |
| R-33 | 季无人物时回退 `TVSeries` 人物；两者都无则该行不渲染 | V-8；`index.md:205`「季页无人物时回退 `TVSeries` 人物；…两者都无则不渲染该行」、`index.md:109`「季自身无人物时按 `ui/android/pages/album/index.md:84` 从 `TVSeries` 取」、`docs/prds/20261220220000_Begin/ui/android/pages/album/index.md:84`「- 字段来源：先取**当前节点**；季（Season）身上没有这些字段，就取所属的 `TVSeries`（剧集级人物与原著）；两者都没有时该行不渲染。」 | TC-050 |
| R-34 | v3 旧库升级后已绑定物料保留原 `ip_id`；旧行新字段为 `NULL`；重扫 / 重抓自然补齐、不回填历史 `crawl_result` | V-9；§0 Q-9；`index.md:25`「仅向前迁移：`library.db` 迁移到 v4、分片 `schemaVersion` 升 2、Android Room 升版；旧行新字段为 `NULL`，不回填历史 `crawl_result`，不重算已有 IP id」、`index.md:206`「用 v3 `library.db` 夹具升级后，已绑定物料仍保留原 `ip_id`」、`apps/pc/test/db-repair.test.ts:22`「test('TC-B3-18 老库版本号已到 2 但缺 lang / probe_error 时启动补齐', () => {」 | TC-054、TC-055、TC-058 |
| R-35 | 重复确认同一 `source_url` 不新增人物 / 出演行 | V-9；`index.md:206`「重复确认同一 `source_url` 不新增人物 / 出演行」、`index.md:216`「关系按 `(ip_id, person_id, role)` 幂等 upsert，新来源不删除旧值，冲突进待确认」、`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:114`「5. 同一 `source_url` 二次确认幂等，不重复写入。」 | TC-057 |
| R-36 | 旧 IP id 不得被重算：新解析不得让旧文件算出新 id（突变必红） | V-9；§6 风险「修改文件名解析后旧 IP id 变化」；`index.md:213`「Q-8 扩展 `E01` / `第N集` 后，`computeIpId` 对旧文件算出新 id」、`index.md:206`「断言旧行 id 全等」、`apps/pc/src/main/library/bind.ts:85`「      const id = computeIpId({」 | TC-056 |
| R-37 | `library_person` / `library_credit` 与新增 `library_cast_pair` 主从唯一，不能双权威 | V-9；§7 遗留 1；`index.md:240`「`library_credit` 与新增 `library_cast_pair` 的主从关系需在 spec 阶段确认（本 PRD 只约定不能双权威）」、`index.md:218`「测试断言两表派生一致或只保留一套写入口」、`apps/pc/src/main/db/migrations/library.ts:45`「const SCHEMA_LIBRARY_V3 = \`」 | TC-059 |
| R-38 | 全量门与三端测试全绿 | V-10；§2 目标 6；`index.md:110`「既有能力不回归：`pnpm check` 末行 `check 全部通过`，PC / crawler 测试与 Android JVM 单测全绿」、`index.md:207`「`pnpm check` 末行 `check 全部通过`」、`tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」 | TC-060 |
| R-39 | `roadmap.md` 含本 PRD 与 P7 前置；P7 按本 PRD 最终契约执行 | V-10；§0 Q-10；`index.md:26`「P7 按本 PRD 落地后的最终契约（新 `ip_node` 列、`schemaVersion=2`、分片重建与诊断规则）执行，不重新定义字段；`roadmap.md` 的 P7 前置补「本 PRD 出口通过」」、`index.md:207`「`rg "20261225094535-ip-model-alignment" docs/prds/roadmap.md` 至少 1 行」、`docs/prds/roadmap.md:119`「\| P7 \| 未开 \| — \| — \| — \|」 | TC-061、TC-064 |
| R-40 | PC parity 与安装版冒烟不回归 | V-10；§2 目标 6；`index.md:207`「`pnpm --filter @keeper/pc-web test:parity` → `missing=0`；`pnpm --filter @keeper/pc-web e2e:installed` → 2 passed」、`index.md:119`「不重做 PC 页面视觉与交互结构；Umi Max 迁移后的 parity 锚点与主题不变，只补字段展示」、`apps/pc/web/package.json:13`「    "test:parity": "vitest run test/parity.test.tsx",」、`:16`「    "e2e:installed": …」 | TC-062 |
| R-41 | 跨阶段回归：P3 / P5 / P5.1 / P5.2 / P6 既有用例与契约不回归 | V-10；§4 B5；`index.md:175`「跨阶段收尾：P3 / P5 / P5.1 / P5.2 / P6 的回归与文档修订指向」、`index.md:207`「`pnpm check` 末行 `check 全部通过`」、`apps/pc/test/db.test.ts:28`「test('TC-B2-03 迁移可重复执行且表数不变', () => {」、`apps/pc/test/crawler-merge.test.ts:62`「test('P5 TC-B2-08 merge updates title only', () => {」 | TC-063 |

**R 计数**：41 行（R-01..R-41），每行依据锚 ≥ 2 项且跨 ≥ 2 个不同文件（`index.md` + 设计源或代码），无游离 R（每条都在 §2 的 V 覆盖表里被收口）。

---

## 2 V 覆盖表（验收项 → 折成的 R → 对应 TC）

> 首列严格对齐 PRD §5.2 的 V 全集：`index.md:198-207` 共 10 行（V-1..V-10），一行不漏、不新增 PRD 没有的 V。

| V | 判据摘要（PRD 原文锚） | 折成的 R | 对应 TC |
|---|---|---|---|
| V-1 | 本 PRD 无占位符且 Q 全部已裁；5 个原 PRD 含修订指向（`index.md:198`） | R-01、R-02、R-03 | TC-001、TC-002、TC-003、TC-004、TC-005 |
| V-2 | `library.db` 迁移 v3→v4 后 `library_ip` 含 6 个新列且存在 4 张同构表；空库与旧库（v3）都能迁（`index.md:199`） | R-04、R-05、R-06、R-07 | TC-006、TC-007、TC-008、TC-009、TC-010、TC-011 |
| V-3 | `S01E01`、`九门 E01`、`九门 第1集` 归一化为同一剧名 + 季 + 集；生成 `tvseries` / `season` / `episode` 与两条边；无季剧集生成虚拟第 1 季；旧文件不重算旧 IP id（`index.md:200`） | R-08、R-09、R-10、R-11、R-12 | TC-012、TC-013、TC-014、TC-015、TC-016、TC-017、TC-018、TC-019 |
| V-4 | 《权力的游戏 第七季》夹具：`season=7`、`episodes=null`、`target=Season`、`foreignName` 含 `Game of Thrones`、`directors` / `cast` 保留；无季剧集 `TVSeries`；电影 `Movie`（`index.md:201`） | R-13、R-14、R-15、R-16 | TC-020、TC-021、TC-022、TC-023、TC-024、TC-025、TC-026、TC-027 |
| V-5 | `mergeConfirmed` 后写 `title/year/overview/air_date` 等；人物 / 角色含 `role` / `ord`；`library_edge` 含季集关系；低置信度不覆盖；同一 `source_url` 二次确认不重复写（`index.md:202`） | R-17、R-18、R-19、R-20、R-21 | TC-028、TC-029、TC-030、TC-031、TC-032、TC-033、TC-034、TC-035 |
| V-6 | 分片 `meta.json` 与分片头 `schemaVersion == "2"`；`ip_node` 含新列；`ip_edge` / `cast_pair` / `tag` 非空；内容未变 `dataVersion` 不涨（`index.md:203`） | R-22、R-23、R-24、R-25、R-26 | TC-036、TC-037、TC-038、TC-039、TC-040、TC-041 |
| V-7 | Android Room 升级后 `ip_node` 含 `year` / `overview` / `air_date`、`cast_pair` 含 `role` / `ord`；导入 `schemaVersion=2` 成功，未知版本失败且不写半库（`index.md:204`） | R-27、R-28、R-29、R-30 | TC-042、TC-043、TC-044、TC-045、TC-046、TC-047 |
| V-8 | 详情页「本集信息」五类都有输出；季页无人物回退 `TVSeries`；无季剧集显示虚拟第 1 季；两者都无则不渲染该行（`index.md:205`） | R-31、R-32、R-33 | TC-048、TC-049、TC-050、TC-051、TC-052、TC-053 |
| V-9 | v3 `library.db` 升级后已绑定物料保留原 `ip_id`；重复确认不新增人物 / 出演行；缺字段为 `NULL` 而非空串或猜测值（`index.md:206`） | R-34、R-35、R-36、R-37 | TC-054、TC-055、TC-056、TC-057、TC-058、TC-059 |
| V-10 | 全仓门禁与跨阶段回归通过；`roadmap.md` 含本 PRD 与 P7 前置；安装版与 PC parity 不回归（`index.md:207`） | R-38、R-39、R-40、R-41 | TC-060、TC-061、TC-062、TC-063、TC-064 |

**覆盖完整性**：10 行逐行对应 `index.md:198-207`，无缺项、无新增；41 个 R 全部被至少一行 V 收口（R-01..R-03→V-1，R-04..R-07→V-2，R-08..R-12→V-3，R-13..R-16→V-4，R-17..R-21→V-5，R-22..R-26→V-6，R-27..R-30→V-7，R-31..R-33→V-8，R-34..R-37→V-9，R-38..R-41→V-10），无幽灵行、无游离 R；64 个 TC 全部落在至少一个 R 与一行 V 里（逐条对账见 §5.1）。

---

## 3 用例明细

### 3.0 用例总览

| TC | 覆盖（V / R） | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|
| TC-001 | V-1 / R-01 | B0 | 正例 | 直引 |
| TC-002 | V-1 / R-02 | B0 | 负例 | 直引 |
| TC-003 | V-1 / R-02 | B0 | 边界 | 派生 |
| TC-004 | V-1 / R-03 | B0 | 负例 | 直引 |
| TC-005 | V-1 / R-01 | B0 | 边界 | 派生 |
| TC-006 | V-2 / R-04 | B1 | 正例 | 直引 |
| TC-007 | V-2 / R-05 | B1 | 正例 | 直引 |
| TC-008 | V-2 / R-04、R-05 | B1 | 负例 | 派生 |
| TC-009 | V-2 / R-07 | B1 | 负例 | 派生 |
| TC-010 | V-2 / R-06 | B1 | 边界 | 直引 |
| TC-011 | V-2 / R-05 | B1 | 边界 | 直引 |
| TC-012 | V-3 / R-08 | B1 | 正例 | 直引 |
| TC-013 | V-3 / R-09 | B1 | 正例 | 直引 |
| TC-014 | V-3 / R-10 | B1 | 正例 | 直引 |
| TC-015 | V-3 / R-12 | B1 | 负例 | 直引 |
| TC-016 | V-3 / R-12 | B1 | 负例 | 派生 |
| TC-017 | V-3 / R-08、R-09 | B1 | 边界 | 派生 |
| TC-018 | V-3 / R-11 | B1 | 边界 | 直引 |
| TC-019 | V-3 / R-10 | B1 | 边界 | 派生 |
| TC-020 | V-4 / R-13 | B2 | 正例 | 直引 |
| TC-021 | V-4 / R-14 | B2 | 正例 | 直引 |
| TC-022 | V-4 / R-15 | B2 | 正例 | 直引 |
| TC-023 | V-4 / R-16 | B2 | 负例 | 直引 |
| TC-024 | V-4 / R-15 | B2 | 负例 | 直引 |
| TC-025 | V-4 / R-14 | B2 | 边界 | 派生 |
| TC-026 | V-4 / R-14 | B2 | 边界 | 直引 |
| TC-027 | V-4 / R-14 | B2 | 边界 | 派生 |
| TC-028 | V-5 / R-17 | B2 | 正例 | 直引 |
| TC-029 | V-5 / R-18 | B3 | 负例 | 直引 |
| TC-030 | V-5 / R-19 | B3 | 正例 | 直引 |
| TC-031 | V-5 / R-20 | B3 | 正例 | 直引 |
| TC-032 | V-5 / R-20 | B3 | 负例 | 派生 |
| TC-033 | V-5 / R-21 | B3 | 负例 | 直引 |
| TC-034 | V-5 / R-19 | B3 | 边界 | 派生 |
| TC-035 | V-5 / R-18 | B3 | 边界 | 派生 |
| TC-036 | V-6 / R-22、R-23 | B3 | 正例 | 直引 |
| TC-037 | V-6 / R-24 | B3 | 正例 | 直引 |
| TC-038 | V-6 / R-22、R-23 | B3 | 负例 | 直引 |
| TC-039 | V-6 / R-26 | B3 | 负例 | 直引 |
| TC-040 | V-6 / R-25 | B3 | 边界 | 派生 |
| TC-041 | V-6 / R-25 | B3 | 边界 | 直引 |
| TC-042 | V-7 / R-27 | B4 | 正例 | 直引 |
| TC-043 | V-7 / R-28 | B4 | 正例 | 直引 |
| TC-044 | V-7 / R-28 | B4 | 负例 | 直引 |
| TC-045 | V-7 / R-29 | B4 | 负例 | 派生（人工 + 机判） |
| TC-046 | V-7 / R-30 | B4 | 边界 | 直引 |
| TC-047 | V-7 / R-30 | B4 | 边界 | 派生 |
| TC-048 | V-8 / R-31 | B4 | 正例 | 直引（人工 + 机判） |
| TC-049 | V-8 / R-32 | B4 | 正例 | 直引 |
| TC-050 | V-8 / R-33 | B4 | 负例 | 直引 |
| TC-051 | V-8 / R-31 | B4 | 负例 | 直引 |
| TC-052 | V-8 / R-31 | B4 | 边界 | 派生 |
| TC-053 | V-8 / R-32 | B4 | 边界 | 派生 |
| TC-054 | V-9 / R-34 | B3 | 正例 | 直引 |
| TC-055 | V-9 / R-34 | B3 | 正例 | 直引 |
| TC-056 | V-9 / R-36 | B3 | 负例 | 直引（突变） |
| TC-057 | V-9 / R-35 | B3 | 负例 | 直引 |
| TC-058 | V-9 / R-34 | B3 | 边界 | 派生 |
| TC-059 | V-9 / R-37 | B3 | 边界 | 派生（人工） |
| TC-060 | V-10 / R-38 | B5 | 正例 | 直引 |
| TC-061 | V-10 / R-39 | B5 | 正例 | 直引 |
| TC-062 | V-10 / R-40 | B5 | 负例 | 直引 |
| TC-063 | V-10 / R-41 | B5 | 边界 | 派生 |
| TC-064 | V-10 / R-39 | B5 | 边界 | 派生 |

合计 64 条：正例 22、负例 20、边界 22（负例 + 边界 = 42 ≥ 正例 22）；直引 43（含 TC-048 直引兼人工）、派生 21（含 TC-045、TC-059 派生兼人工）；人工判项共 3 条（TC-045、TC-048、TC-059）。逐条算式见 §5.1。TC 号从 `TC-001` 到 `TC-064` 连续无缺号无重号，按 V 顺序排。

---

### 3.1 V-1 明细（TC-001 .. TC-005）

> 本批对象：`docs/prds/20261225094535-ip-model-alignment/index.md`、5 个历史 PRD 顶部指向、Begin 设计源 4 份文件。本批多为文档与检索断言，**没有业务代码改动**，判据是纯命令可机判。

#### TC-001 PRD 定稿、Q-1..Q-10 全裁为 A、占位符 0 行
- 覆盖：V-1 / R-01（正例｜B0｜直引）
- 前置：本 PRD 已定稿（`index.md:3`「> **状态**：已定稿」）；本席无命令授权，以下命令由执行人复跑。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '<[^>]*填'`
  3. `(Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '^\| Q-\d+ \|').Count`
  4. `(Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '^\| Q-\d+ \|.*已裁：A（采用）').Count`
  5. `(Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '^\| Q-\d+ \|.*采用 A').Count`
  6. `Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '状态.*已定稿'`
- 预期：占位符 0 行；`| Q-N |` 表格行共 20 行（§0 裁决表 `index.md:17-26` 10 行 + §7 已裁表 `index.md:227-236` 10 行）；§0 的 10 行全是「已裁：A（采用）」；§7 的 10 行全是「采用 A」；状态行是「已定稿」。
- 判据：
  - 步骤 2 命中 = `0`
  - 步骤 3 输出 = `20`（两张 Q 表合计 20 行；少于 20 说明某张表缺行）
  - 步骤 4 输出 = `10`（§0 的 Q-1..Q-10 全部已裁；不是「9 行已裁 + 1 行待裁」）
  - 步骤 5 输出 = `10`（§7 的 Q-1..Q-10 全部「采用 A」；§0 行写作「**已裁：A（采用）**」，故不落这一步）
  - 步骤 6 命中 ≥ 1（`index.md:3`「> **状态**：已定稿」）
- 给开发的建议：B0 改定状态后别只改 §0，§7「已裁（2026-12-25，用户）」必须同步 10 行（`index.md:222-236`），否则 TC-005 会红。

#### TC-002 5 个历史 PRD 的修订指向缺一个即判红（负例）
- 覆盖：V-1 / R-02（负例｜B0｜直引）
- 前置：现状 `rg -l "20261225094535-ip-model-alignment" docs/prds` 只命中本 PRD 1 个文件（§0.1 第 25 条）；5 个目录已存在（Glob 命中 `20261223205731-p3-library-local-playback`、`20261224080625-p5-crawler-subtitle`、`20261224123941-p5-1-crawler-render`、`20261224193911-p5-2-pc-renderer-umi-spa`、`20261224070147-p6-android-playback-browse`）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `(rg -l "20261225094535-ip-model-alignment" docs/prds/20261223205731-p3-library-local-playback docs/prds/20261224080625-p5-crawler-subtitle docs/prds/20261224123941-p5-1-crawler-render docs/prds/20261224193911-p5-2-pc-renderer-umi-spa docs/prds/20261224070147-p6-android-playback-browse | Measure-Object -Line).Lines`
  3. `rg -c "20261225094535-ip-model-alignment" docs/prds/20261223205731-p3-library-local-playback/index.md docs/prds/20261224080625-p5-crawler-subtitle/index.md docs/prds/20261224123941-p5-1-crawler-render/index.md docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/index.md docs/prds/20261224070147-p6-android-playback-browse/index.md`
- 预期：5 个目录全部命中（每个 ≥ 1 行）；漏一个即判红。
- 判据：
  - 步骤 2 输出 = `5`
  - 步骤 3 输出 5 行，每行路径与计数一一对应，**不得有 `0` 或「文件未命中」**
  - 指向文本必须同时含本 PRD 目录名（`20261225094535-ip-model-alignment`）与「被本 PRD 修订」字样之一（`index.md:170`「P3/P5/P5.1/P5.2/P6 五份文档都能搜到本 PRD 目录名」）
  - 负例面：只命中 4 个或某文件 0 行 → 判失败，并指明缺哪个目录
- 给开发的建议：在 5 份 PRD 的顶部元信息块各加一行「> **被本 PRD 修订**：`docs/prds/20261225094535-ip-model-alignment/index.md`（Q-1 采用 A）」，不要改正文。

#### TC-003 历史 PRD 只增指向不改正文（边界）
- 覆盖：V-1 / R-02（边界｜B0｜派生）
- 前置：TC-002 通过；`index.md:17`「历史 PRD 正文不改写，只加「被本 PRD 修订」指向」。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `git diff --numstat -- docs/prds/20261223205731-p3-library-local-playback/index.md docs/prds/20261224080625-p5-crawler-subtitle/index.md docs/prds/20261224123941-p5-1-crawler-render/index.md docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/index.md docs/prds/20261224070147-p6-android-playback-browse/index.md`
  3. `git diff -- docs/prds/20261224080625-p5-crawler-subtitle/index.md | Select-String '^-[^-]'`
- 预期：5 份文档各有新增行，删除行为 0；diff 里只有指向行与（可选）状态注记。
- 判据：
  - 步骤 2 的 5 行第 2 列（删除数）全为 `0`；新增数全 ≥ 1
  - 步骤 3 命中 = 0（无删除行）
  - 若确需改某历史 PRD 的裁定表述，必须在交付说明里逐条列出被改行号，否则判失败（派生，见 §6 P-2 的同类口径）
- 给开发的建议：指向写成引用块，不插进正文表格，避免误触 177 id parity 台账与既有 TC 锚。

#### TC-004 Begin 设计源未按裁定回写即判红（负例）
- 覆盖：V-1 / R-03（负例｜B0｜直引）
- 前置：Q-2..Q-6 的裁定见 `index.md:18-22`；设计源现状：`types/ip.md:63`「interface IPBase {」段没有 `year` / `overview`，`servcies/android/library/index.md:63`「CREATE TABLE ip_node (」段没有 `year` / `overview` / `air_date`，`:245` 仍写虚拟季不落 `ip_node`。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Select-String -Path .\docs\prds\20261220220000_Begin\types\ip.md -Pattern 'year\?|overview\?|airDate\?|role\?|ord\?'`
  3. `Select-String -Path .\docs\prds\20261220220000_Begin\servcies\android\library\index.md -Pattern 'year\s+INTEGER|overview|air_date|role|ord'`
  4. `Select-String -Path .\docs\prds\20261220220000_Begin\servcies\android\library\index.md -Pattern '不落 ip_node|落 ip_node'`
  5. `Select-String -Path .\docs\prds\20261220220000_Begin\servcies\pc\library\index.md -Pattern 'overview'`
- 预期：B0 回写后四项都命中；现状全为 0 命中，故本 TC 在当前仓库为红，B0 完成后转绿。
- 判据：
  - 步骤 2 命中 ≥ 4（`year?`、`overview?`、`airDate?`、`role?`、`ord?` 至少 4 个键出现在 `IPBase` / `CastMember` / `Episode` 段内）
  - 步骤 3 命中 ≥ 3（`ip_node` 段含 `year INTEGER`、`overview`、`air_date`；`cast_pair` 段含 `role`、`ord`）
  - 步骤 4 命中 ≥ 1 且文本为「落 `ip_node`」口径，不得仍留「不落 `ip_node`」单独成句（`index.md:18`「同步修订 Begin `servcies/android/library/index.md:245` 的「不落 ip_node」」）
  - 步骤 5 命中 ≥ 1（PC 侧数据表 / 合并字段表同步写明 `overview`，`index.md:127`）
  - 现状基线：四项现状均 0 命中 → 当前判红，属预期
- 给开发的建议：4 份设计源一起改（`types/ip.md`、`android/library`、`pc/library`、`ui/pc/pages/crawler`）+ `ui/android/pages/{videoDetail,album}` 补字段落点（`index.md:127`）；改完跑一次 `pnpm check` 确认 parity 台账不受影响。

#### TC-005 §0 裁定表与 §7 已裁表一致、裁定均为 A（边界）
- 覆盖：V-1 / R-01（边界｜B0｜派生）
- 前置：TC-001 通过。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `(Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '^\| Q-\d+ \|').Count`
  3. `(Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '^\| Q-\d+ \|.*已裁：A（采用）').Count`
  4. `(Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '^\| Q-\d+ \|.*采用 A').Count`
  5. `Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '^\| R-1 \|'`
  6. `Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '采用 B|未裁|待定'`
- 预期：两张 Q 表各 10 行（合计 20）；§0 的 10 行都是「已裁：A（采用）」；§7 的 10 行都是「采用 A」；§7 有 R-1 总纲一行；全文无「未裁 / 待定」。
- 判据：
  - 步骤 2 输出 = `20`
  - 步骤 3 输出 = `10`；步骤 4 输出 = `10`（§0 与 §7 的 Q 编号集合相同：Q-1..Q-10）
  - 步骤 5 命中 ≥ 1（`index.md:226`「| R-1 | 整体实现以 `docs/prds/20261220220000_Begin` 原设计为准…」）
  - 步骤 6 命中 = `0`（「采用 B」只允许出现在「B（未采用）」被否定的语境里；若命中的是 `采用 B` 独立行 → 判失败，须人工确认是否误改）
  - 任意一行 Q 的推荐项与裁定结论相反（如 Q-2 写「B（采用）」）→ 判失败
- 给开发的建议：裁定表用复制而非手写，避免 §0 与 §7 漂移；B0 提交前跑一次本 TC。

---

### 3.2 V-2 明细（TC-006 .. TC-011）

> 本批测试文件：`apps/pc/test/db-library.test.ts`（现存，扩断言）、必要时新建 `apps/pc/test/db-v4.test.ts`（见 §6 P-1）。断言用 `node:sqlite` 的 `DatabaseSync` 直接读 `PRAGMA table_info` 与 `sqlite_master`（范式见 `apps/pc/test/db-library.test.ts:16`「test('TC-B0-01 四库分链：library.db 有资源表，user.db 查不到 library_file', () => {」）。

#### TC-006 迁移到 v4：扩展列 + 4 张同构表（空库）
- 覆盖：V-2 / R-04（正例｜B1｜直引）
- 前置：现状 `library.ts:65`「  target: 3,」；`library_ip` 7 列（§0.1 第 2 条）；v4 待建。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/db-library.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\src\main\db\migrations\library.ts -Pattern 'target: 4'`
  4. `Select-String -Path .\test\db-library.test.ts -Pattern 'migration v4'`
- 预期：空资源根首次启动后 `user_version = 4`；`library_ip` 含 `overview` / `air_date` / `num` / `is_character` / `foreign_name` / `poster`；`library_edge` / `library_cast_pair` / `library_tag` / `library_ip_tag` 四表存在。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`
  - 步骤 3 命中 = `1`（迁移链改到 `target: 4`，不是测试自己建表绕过迁移）
  - 测试断言名含 `migration v4`，且断言对象是 `PRAGMA table_info(library_ip)` 的列名集合 **包含** `overview`、`air_date`、`num`、`is_character`、`foreign_name`、`poster`；且仍含原 7 列（`title` 保持列名，`index.md:128`「`title` 保持列名」）
  - `sqlite_master WHERE type='table'` 含 `library_edge`、`library_cast_pair`、`library_tag`、`library_ip_tag` 四表；不得出现 `_v4` / `_new` 前缀替身表
  - `library_meta` 的版本键（如有 `schemaVersion`）与实际 `user_version` 一致，不得写死 `'1'`
- 给开发的建议：v4 用 `ALTER TABLE ... ADD COLUMN`（SQLite 不能一次加多列时逐条写）；迁移脚本里别用 `DEFAULT ''`，缺值就是 `NULL`（对齐 TC-011）。

#### TC-007 v3 旧库升级到 v4，旧行全保留
- 覆盖：V-2 / R-05（正例｜B1｜直引）
- 前置：准备 v3 夹具（`user_version = 3`，含 1 行 `library_ip`、1 行 `library_binding`、1 行 `library_file`、1 行 `library_credit`）；`apps/pc/src/main/db/migrate.ts:98`「          if (!isNew) backupDatabase(root, file, version)」只对非新库备份。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/db-library.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db-library.test.ts -Pattern 'v3.*v4','upgrade keeps rows'`
- 预期：旧库升级后 `user_version = 4`；旧 `library_ip` / `library_binding` / `library_file` / `library_credit` 行数与内容逐列相等；备份目录生成 1 份 `library.db-v3-*.db`。
- 判据：
  - 步骤 2 末值 = `0`
  - 断言名含 `upgrade keeps rows`（或同义），断言旧行 `id` 集合与升级前**全等**（`index.md:206`「断言旧行 id 全等」）
  - 升级后 `PRAGMA table_info(library_ip)` 含全部新列
  - `backup/` 下出现 `library.db-v3-*.db`，份数 ≤ 3（`apps/pc/src/main/db/migrate.ts:53`「只留最近 3 份」）
  - 旧 `library_credit` 行未被清空；
- 给开发的建议：迁移前备份沿用 `backupDatabase`，别另写备份逻辑；旧表若并入 `library_cast_pair`（§6 P-7），迁完要保证旧 `library_credit` 行可查，或给出映射视图。

#### TC-008 迁移丢行 / 缺列即判红（负例）
- 覆盖：V-2 / R-04、R-05（负例｜B1｜派生）
- 前置：TC-006、TC-007 通过。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/db-library.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db-library.test.ts -Pattern 'column set exact','no rows lost'`
  4. 突变（执行人手工）：在 v4 段临时删掉 `overview` 列，重跑步骤 2，再还原
- 预期：缺任一列或旧行数减少，测试必须红；还原后必绿。
- 判据：
  - 断言名含 `column set exact`（列集合告警，不是「子集包含」——只判「包含」会漏掉拼错列名）；断言名含 `no rows lost`（行数前后相等）
  - 步骤 4 突变态：末值 ≠ `0` 且输出命中 `column set exact` 或 `no rows lost`；还原态末值 = `0`
  - 若把 `overview` 写成 `desc` / `summary` 等别名，必须红（列名以 `index.md:199` 为准）
- 给开发的建议：列名一律按 `index.md:199` 的拼写；`overview` 不要用 `description`。

#### TC-009 同构表列与分片一致，且不得双权威（负例）
- 覆盖：V-2 / R-07（负例｜B1｜派生）
- 前置：TC-006 通过；设计 DDL 见 `docs/prds/20261220220000_Begin/servcies/android/library/index.md:81`「CREATE TABLE ip_edge (」、`:92`「CREATE TABLE cast_pair (」、`:102`「CREATE TABLE tag (」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/db-library.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db-library.test.ts -Pattern 'edge columns','castpair columns','single authority'`
  4. `Select-String -Path .\src\main\db\migrations\library.ts -Pattern 'library_edge|library_cast_pair|library_tag|library_ip_tag'`
- 预期：`library_edge` 至少含 `parent_id / child_id / relation / ord`；`library_cast_pair` 至少含 `id / ip_id / character_id / actor_id / role / ord`；四表都在迁移脚本里建，不在测试里建。
- 判据：
  - 断言名含 `edge columns`：`PRAGMA table_info(library_edge)` ⊇ `{parent_id, child_id, relation, ord}`（对齐设计 `ip_edge`，`docs/prds/20261220220000_Begin/servcies/android/library/index.md:82-86`）
  - 断言名含 `castpair columns`：`PRAGMA table_info(library_cast_pair)` ⊇ `{id, ip_id, character_id, actor_id, role, ord}`（`role` / `ord` 来自 Q-4，`index.md:20`）
  - 断言名含 `single authority`：`library_credit` 与 `library_cast_pair` 只能有一套写入口——用测试断言「同一 IP 的导演 / 演员关系在两张表里的行数要么相等（派生一致）、要么其中一张表行数恒为 0（只用一套）」；两表都有数据且不一致（如 credit 3 行、cast_pair 1 行）即判红
  - 步骤 4 命中 ≥ 4（四个表名都在迁移脚本里，不是只在测试夹具里）
- 给开发的建议：`library_ip_tag` 的列在 PRD 未给，按「`ip_id` + `tag_id`（+ `ord` 可选）」并在 spec 里写死；不要沿用 `dimension` / `tag_dimension` 与分片脱节。

#### TC-010 迁移幂等 / 备份上限 / 高版本拒绝（边界）
- 覆盖：V-2 / R-06（边界｜B1｜直引）
- 前置：`apps/pc/test/db-library.test.ts:56` 与 `:92` 现有断言必须继续绿。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/db-library.test.ts; $LASTEXITCODE`
  3. `node --test test/db.test.ts; $LASTEXITCODE`
  4. `Select-String -Path .\test\db-library.test.ts -Pattern 'idempotent open','backup keep 3','version above target rejects'`
- 预期：连续两次打开 `user_version` 恒 4、表数不变；备份最多 3 份；`user_version = 5` 的库被拒绝打开并报含路径的错误。
- 判据：
  - 步骤 2、3 末值均 = `0`（P3 的四库回归 `apps/pc/test/db.test.ts:17`「test('TC-B2-02 四库 user_version 可读且 >= 1', () => {」不得因 `target` 上升而红）
  - 断言名含 `idempotent open`（版本两次读数相等且 = 4）与 `backup keep 3`（写 4 次备份后只剩 3 份）与 `version above target rejects`（`apps/pc/src/main/db/migrate.ts:94`「        if (version > chain.target) {」触发）
  - 库版本 5 的拒绝消息必须含库路径与目标版本号，不得只写「迁移失败」
- 给开发的建议：`db-library.test.ts` 现有断言若写死了 `3`（如「四库版本各自递进」），同步改成 4 并在 TC 标题保留 `TC-B0-03` 以便回溯。

#### TC-011 旧行新列为 `NULL`，不是空串 / 默认值（边界）
- 覆盖：V-2 / R-05（边界｜B1｜直引）
- 前置：v3 夹具的 `library_ip` 行只有 7 列值；`index.md:25`「旧行新字段为 `NULL`」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/db-library.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db-library.test.ts -Pattern 'new cols null after upgrade'`
- 预期：升级后旧行 `overview` / `air_date` / `num` / `is_character` / `foreign_name` / `poster` 全为 `null`（`is_character` 若设 `DEFAULT 0` 需 spec 明确，见判据）。
- 判据：
  - 断言名含 `new cols null after upgrade`：6 个新列在旧行上的读数全为 `null`，**不得为空串 `''`、`'unknown'`、`0` 以外占位**；
  - `is_character` 若设 `DEFAULT 0`：允许 `0`，但必须与 `index.md:25` 的「旧行新字段为 `NULL`」冲突时在交付说明写明例外（派生）；否则判「应为 `NULL`」
  - 旧行 `title` / `year` 与升级前逐列相等
- 给开发的建议：新增列不要带 `DEFAULT ''`；`is_character` 的默认值在 spec 里定死并在测试里固定一条断言，别让两处写法打架。

---

### 3.3 V-3 明细（TC-012 .. TC-019）

> 本批测试文件：`apps/pc/test/bind.test.ts`（现存，扩断言）、`apps/pc/test/identity.test.ts`（待建，见 §6 P-1，可并入 `bind.test.ts`）。入口函数：`apps/pc/src/main/library/identity.ts` 的 `parseMediaName` / `computeIpId`，`apps/pc/src/main/library/bind.ts` 的 `bindAll`。

#### TC-012 `S01E01`、`九门 E01`、`九门 第1集` 归一化为同一剧名 + 季 + 集（正例）
- 覆盖：V-3 / R-08（正例｜B1｜直引）
- 前置：现状只识 `SxxExx`（`identity.ts:60`「  const ep = base.match(/[Ss](\d{1,2})[Ee](\d{1,3})/)」）；`九门 E01` 与 `九门 第1集` 现状分别解析为 `season=null`、`episode=null`（走不到该正则）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/bind.test.ts test/identity.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\bind.test.ts -Pattern 'TC-012'`
- 预期：三个文件名解析出同一 `title = 九门`、同一季号、同一集号；季号在 `E01` / `第1集` 两种写法下均落到虚拟第 1 季（`season=1`）。
- 判据：
  - 断言名含 `TC-012` 且断言三组解析结果 `deepEqual`：
    - `九门.S01E01.mkv` → `{ title: '九门', season: 1, episode: 1 }`
    - `九门 E01.mkv` → `{ title: '九门', season: 1, episode: 1 }`
    - `九门 第1集.mkv` → `{ title: '九门', season: 1, episode: 1 }`
  - 三个文件名 `computeIpId` 结果相等（同一 IP id）
  - 中文集号需支持 `第1集` 与 `第 01 集`（含空格 / 前导零）；`第1话` 等不支持格式**不在本 TC 判**（走 TC-015）
  - 步骤 2 末值 = `0`
- 给开发的建议：`parseMediaName` 的正则按「先 SxxExx → 再 `E\d+` → 再 `第\d+集`」顺序，统一把无季号的季置 1（Q-2 虚拟第 1 季），别无季号就留 `null` 导致 episode 无季可挂。

#### TC-013 绑定后生成 `tvseries` / `season` / `episode` 节点与两条边（正例）
- 覆盖：V-3 / R-09（正例｜B1｜直引）
- 前置：现状 `bind.ts:85`「      const id = computeIpId({」只 upsert 终端 IP，`:40`「     `INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at)`」无分组节点；`bind.ts:26`「  return season ? 'episode' : 'movie'」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\bind.test.ts -Pattern 'TC-013','kind=.tvseries','series_season','season_episode'`
- 预期：`library_ip` 出现 3 类节点（`tvseries` / `season` / `episode`）；`library_edge` 出现 `series_season` 与 `season_episode` 各一条；`library_binding` 仍按 `role='primary'` 绑定物料到 `episode` 节点。
- 判据：
  - 断言名含 `TC-013`；`SELECT kind, COUNT(*) FROM library_ip GROUP BY kind` 中 `tvseries` ≥ 1、`season` ≥ 1、`episode` ≥ 1（对应 `index.md:200`「绑定后生成 `tvseries` / `season` / `episode` 节点与两条边」）
  - `SELECT relation, COUNT(*) FROM library_edge GROUP BY relation` 含 `series_season` ≥ 1、`season_episode` ≥ 1
  - 边指向正确：`series_season` 的 `parent_id` 是 `tvseries` 节点 id、`child_id` 是 `season` 节点 id；`season_episode` 的 `parent_id` 是 `season` 节点 id、`child_id` 是 `episode` 节点 id（关系名与设计 `docs/prds/20261220220000_Begin/servcies/android/library/index.md:84`「  relation   TEXT NOT NULL,                    -- series_season \| season_episode \| album_item」一致）
  - `library_binding` 的 `ip_id` 仍指向 `episode` 节点，不指向 `tvseries` / `season`
  - 步骤 2 末值 = `0`
- 给开发的建议：`bindAll` 是单事务（`bind.ts:62`「  db.exec('BEGIN')」），分组节点与边要放进同一事务，避免半套节点；`upsert` 用 `ON CONFLICT(id) DO UPDATE` 保证重扫幂等。

#### TC-014 无季剧集生成虚拟第 1 季（`num=1`，id 按规则）（正例）
- 覆盖：V-3 / R-10（正例｜B1｜直引）
- 前置：`index.md:18`「PC 生成分片时落一个真实的 `season` 节点（`num=1`，id 按 `ip_` + hash(kind + 上级 id + 季号)）」；`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:38`「\| 分组节点（季 / 专辑） \| `ip_` + hash(`kind` + 上级 id + 序号 / 名称) \| 季用剧 id + 季号 \|」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\bind.test.ts -Pattern 'TC-014','virtual season 1'`
- 预期：只有 `九门 E01`（无显式季号）的文件也落一个 `kind='season'` 的节点，`num = 1`，其 id 等于 `ip_` + hash(`season` + 剧集 id + `1`) 的结果。
- 判据：
  - 断言名含 `TC-014`；`SELECT num, kind FROM library_ip WHERE kind='season'` 得 `num = 1`
  - 虚拟季节点 id 用 `computeIpId` 同族函数或明确的分组 id 函数算出，测试直接重算比对相等（不得写死字符串）
  - 该 `season` 节点被 `series_season` 边挂到 `tvseries` 节点下（TC-013 断言复用）
  - 步骤 2 末值 = `0`
- 给开发的建议：虚拟季必须是**真实行**（可被分片导出、被 Android 读到），不是查询期合成（`index.md:18` 已推翻 `docs/prds/20261220220000_Begin/servcies/android/library/index.md:245`）；分组 id 函数建议签名为 `computeGroupId(kind, parentId, ordOrName)` 并单测。

#### TC-015 识别不到季集就保持现状，不猜（负例）
- 覆盖：V-3 / R-12（负例｜B1｜直引）
- 前置：`index.md:107`「`S01E01`、`E01`、`第N集` 按 Q-8 规则识别，识别不到就保持现状不猜」；`identity.ts:47`「/** 从文件名解析标题、年份、季集号与语言后缀；取不到就留空，不猜 */」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/identity.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\identity.test.ts -Pattern 'TC-015','no guess on unknown'`
- 预期：`九门 花絮.mkv`、`九门.2024.1080p.mkv`、`九门 第1话.mkv`（不在 Q-8 白名单的格式）不得被猜出季 / 集；解析结果 `season=null`、`episode=null`。
- 判据：
  - 断言名含 `no guess on unknown`：三个夹具的 `season` 与 `episode` 均为 `null`
  - `九门 花絮.mkv` 的 `title` 保留「九门 花絮」（不得截成「九门」）
  - 上述文件绑定后**不新建** `tvseries` / `season` / `episode` 节点（与现状一致，可按 `movie` 处理），断言 `SELECT COUNT(*) FROM library_ip WHERE kind IN ('tvseries','season')` 不因这三个文件增加
  - 若某实现把 `第1话` 也认成集号 → 判失败（≯ 无损格式规则，`index.md:24`「先只认无损格式」）
- 给开发的建议：集号正则只认 `S\d{1,2}E\d{1,3}` / `(?<![A-Za-z])E\d{1,3}` / `第\d{1,3}集`，词边界要加，避免命中 `Season1`、`EP01`、`x264`。

#### TC-016 标题里的分辨率 / 编码 / 年份不得误判为集号（负例）
- 覆盖：V-3 / R-12（负例｜B1｜派生）
- 前置：现状年份正则 `identity.ts:68`「  const y = base.match(/[.(](\d{4})[).]?$/)」已把 4 位年份吃掉。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/identity.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\identity.test.ts -Pattern 'TC-016','resolution not episode'`
- 预期：`九门.2024.1080p.x264.mkv`、`九门.H.264.E10.mkv`（真集号在末尾，前有编码串）、`1917.2019.2160p.mkv` 的集号判定正确、不误吃编码串。
- 判据：
  - 断言名含 `resolution not episode`：`九门.2024.1080p.x264.mkv` → `episode = null`、`year = 2024`
  - `九门.H.264.E10.mkv` → `episode = 10`，`title` 不含 `H.264` 残留造成 `episode = 264`（出现 `episode = 264` 或 `264` 判红）
  - `1917.2019.2160p.mkv` → `episode = null`，不得把 `2160` 当集号或 `1917` 当年份误抛
  - 步骤 2 末值 = `0`
- 给开发的建议：优先在 `E` 前要求非字母 / 非数字边界；`2160p` / `1080p` 一类带 `p` 后缀的数字串在正则里先剔除。

#### TC-017 同片不同写法的两份文件落到同一节点（边界）
- 覆盖：V-3 / R-08、R-09（边界｜B1｜派生）
- 前置：TC-012、TC-013 通过。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\bind.test.ts -Pattern 'TC-017','no duplicate nodes'`
- 预期：同目录下同时存在 `九门 S01E01.mkv` 与 `九门 第1集.mkv` 时，只产生 1 个 `tvseries`、1 个 `season`、1 个 `episode`、1 条 `series_season`、1 条 `season_episode`；两个物料都绑到同一 `episode`。
- 判据：
  - 断言名含 `no duplicate nodes`：节点行数分别为 1 / 1 / 1，边行数分别为 1 / 1
  - `library_binding` 两条（两物料），`ip_id` 相等
  - 重跑一次 `bindAll`（幂等）：行数与 id 集合不变
  - `season.num` 为 `1`；`tvseries` 标题为 `九门`
- 给开发的建议：`library_edge` / `library_ip` 的主键或唯一索引要能兜住重复（`(parent_id, child_id, relation)` 作主键即可），别依赖内存去重。

#### TC-018 旧文件不重算旧 IP id（边界，突变必红）
- 覆盖：V-3 / R-11（边界｜B1｜直引）
- 前置：`index.md:159`「旧 IP id 不重算」；`index.md:25`「不重算已有 IP id」；`index.md:213` 说明风险。
- 步骤：
  1. 准备 v3 夹具：`library_ip` 中有旧 `movie` 行 `ip_xxx`（标题 `九门`，来自旧 `九门 E01.mkv`），`library_binding` 指向它
  2. `cd d:\Seed\video-keeper\apps\pc; node --test test/bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\bind.test.ts -Pattern 'TC-018','old id untouched'`
  4. 突变（执行人手工）：把 `bindAll` 改成对已存在 `library_file` 也按新规则重算 id，重跑步骤 2，再还原
- 预期：旧文件的 `library_ip.id` 与 `library_binding.ip_id` 在升级 + 重扫后**逐值相等**；旧 `movie` 行不被删除或改写 id。
- 判据：
  - 断言名含 `old id untouched`：旧 `id` 集合与升级前全等（`index.md:206`「断言旧行 id 全等」）
  - 步骤 4 突变态：末值 ≠ `0` 且输出命中 `old id untouched`；还原态末值 = `0`
  - 新文件（同一批新增的 `九门 S01E02.mkv`）允许按新规则建节点；旧文件不新增 `tvseries` / `season` 节点（是否允许「重建剧集层级」显式命令见 §6 P-9）
- 给开发的建议：`bindAll` 里对 `library_file` 已存在且有绑定的行走「跳过重建 id」分支（用 `SELECT 1 FROM library_binding WHERE material_id = ?` 判），显式命令单独走 `--rebuild-hierarchy` 路径并先输出新旧 id 对照。

#### TC-019 分组节点 id 稳定：重扫 / 有季与无季并存（边界）
- 覆盖：V-3 / R-10（边界｜B1｜派生）
- 前置：TC-014 通过；`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:38` 规定分组 id = `ip_` + hash(`kind` + 上级 id + 序号 / 名称)。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\bind.test.ts -Pattern 'TC-019','group id stable'`
- 预期：同一剧同时有 `S01E01`（真实第 1 季）与 `E02`（虚拟第 1 季）时，二者共用同一个 `season` 节点（`num=1`）；重扫两次节点 id 不变。
- 判据：
  - 断言名含 `group id stable`：`season` 节点数 = 1，`num = 1`，挂两个 `episode`
  - 重扫前后 `SELECT id FROM library_ip WHERE kind IN ('tvseries','season') ORDER BY id` 完全一致
  - `tvseries` 节点的 id 不含年份 / 季号（只由 `kind` + 规范化标题构成；若 spec 定死别）→ 以 spec 为准，测试断言两次一致即可
- 给开发的建议：分组 id 函数与终端 IP 的 `computeIpId` 分开命名，避免 `season` 与 `episode` 的 payload 撞车；把「第 N 季」的虚拟与真实统一成同一 `num` 值。

---

### 3.4 V-4 明细（TC-020 .. TC-027）

> 本批测试文件：`apps/crawler/test/normalize.test.ts`（现存，扩夹具与断言）、`apps/crawler/test/season-title.test.ts`（待建，若标题拆分独立成纯函数；也可并入 `normalize.test.ts`）。现状断言 `apps/crawler/test/normalize.test.ts:10`「test('P5.1 TC-B0-06 targetOf movie is Movie', () => {」等三条旧用例必须保留（`TC-024` 会同时守它们）。

#### TC-020 《权力的游戏 第七季》夹具归一化（正例）
- 覆盖：V-4 / R-13（正例｜B2｜直引）
- 前置：样本原始 payload 见 `index.md:77`（`{"title":"权力的游戏 第七季 Game of Thrones Season 7","year":2017,"episodes":null,"target":"Movie","directors":4,"cast":5,"characters":{...},"confidence":null,"match_status":"pending"}`）；现状 `normalize.ts:21` 判 `Movie`。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/normalize.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\normalize.test.ts -Pattern 'TC-020','season=7'`
  4. `pnpm --filter @keeper/crawler test; $LASTEXITCODE`
- 预期：`normalizeRecipe` 输出 `season = 7`、`episodes = null`、`target = 'Season'`、`foreignName` 含 `Game of Thrones`、`directors.length = 4`、`cast.length = 5`、`cast[].character` 按夹具取值或 `''`。
- 判据：
  - 断言名含 `TC-020` 与 `season=7`；`deepEqual` 校验上述 6 个字段（数字、字符串精确相等，不是「包含」）
  - `target === 'Season'`，且**不得**为 `'Movie'` 或 `'TVSeries'`（`index.md:201`「`target=Season`」）
  - `foreignName` 含 `Game of Thrones`（`index.md:201`「`foreignName` 含 `Game of Thrones`」）
  - `episodes === null`（不得写成 `0`）
  - 步骤 2、4 末值均 = `0`
- 给开发的建议：夹具用 `index.md:77` 的实测 JSON 原样入仓（脱敏后），别手写简化版；`foreignName` 取值优先英文标题（`Game of Thrones`），取不到可回落到完整原标题，但不得为空串。

#### TC-021 标题季号拆成纯函数：`第 N 季` 与 `Season N`（正例）
- 覆盖：V-4 / R-14（正例｜B2｜直引）
- 前置：`index.md:215`「标题拆分写成纯函数并加夹具测试（中英文季标识、电影无季、特别篇）」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/season-title.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\season-title.test.ts -Pattern 'TC-021'`
- 预期：`splitSeasonTitle`（或 spec 定的等价函数）对下列输入给出稳定拆分：

| 输入标题 | 基础剧名 | 季号 |
|---|---|---|
| `权力的游戏 第七季 Game of Thrones Season 7` | `权力的游戏 Game of Thrones`（或 spec 定的基础名） | `7` |
| `权力的游戏 第七季` | `权力的游戏` | `7` |
| `权力的游戏 Season 7` | `权力的游戏` | `7` |
| `权力的游戏 S07` | `权力的游戏` | `7` |

- 判据：
  - 断言名含 `TC-021`；四组夹具的 `{ title, season }` 全等比对
  - 函数必须是**纯函数**：同一输入调用两次结果相等，且不读全局状态（测试断言无外部依赖：`import` 里不含 fs / db）
  - 同一标题里中英各写一次季号（`第 7 季 … Season 7`）只保留一个 `season = 7`，`title` 不重复包含季号串（`TC-027` 细化）
  - 步骤 2 末值 = `0`
- 给开发的建议：中文数字要覆盖 `一..十` 与 `十一..九十九`（本仓现有样本只有「第七季」，但豆瓣另有「第十季」）；`第 1 季` 带空格与不带空格都要认。

#### TC-022 `targetOf` 三分：`Season` / `TVSeries` / `Movie`（正例）
- 覆盖：V-4 / R-15（正例｜B2｜直引）
- 前置：现状 `normalize.ts:13` 与 `apps/crawler/test/normalize.test.ts:10`、`:19`、`:25`、`:33` 四条旧用例（`movie is Movie` / `series is TVSeries` / `explicit target wins` / `missing episodes is Movie`）；`index.md:22` 的 Q-6 采用 A 后，其中「missing episodes is Movie」要按新判据改。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/normalize.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\normalize.test.ts -Pattern 'TC-022','targetOf'`
  4. `Select-String -Path .\src\recipe\normalize.ts -Pattern 'season|episode'`
- 预期：有季号 → `Season`；有集号无季号 → `Episode`；`episodes > 0` 但无季集标识 → `TVSeries`；无任何线索 → `Movie`；显式 `target` 仍覆盖自动判定。
- 判据：
  - 断言名含 `TC-022`，四条断言：
    - `{ title: '权力的游戏 第七季', episodes: null }` → `'Season'`
    - `{ title: '九门 第1集' }` → `'Episode'`
    - `{ title: '九门', episodes: 24 }` → `'TVSeries'`
    - `{ title: '九门' }`（无线索）→ `'Movie'`
  - 显式 `target: 'TVSeries'` 时输出 `'TVSeries'`（旧用例 `explicit target wins` 仍绿）
  - 旧用例「missing episodes is Movie」必须改为符合 Q-6 的形态（无季集且 `episodes` 缺失仍 `Movie`；有季集标识则不再是 `Movie`），并在测试标题保留 `TC-B0-09` 便于回溯
  - 步骤 2 末值 = `0`
- 给开发的建议：`targetOf` 改成「显式 → 季号 → 集号 → `episodes > 0` → `Movie`」的短路链，别把 `episodes` 判据删掉（旧抓取无季号但有集数时仍要落 `TVSeries`）。

#### TC-023 缺字段不编造：`null` / 空串 / 不猜（负例）
- 覆盖：V-4 / R-16（负例｜B2｜直引）
- 前置：`index.md:160`「抓取结果无字段时留空（`null` / `[]`），不得用模型猜、不得继承旧行为把标题整串塞进剧名」；`index.md:106`「`characters` 有值则写入 `cast[].character`，没值就留空不编造」；现状 `normalize.ts:108`「      if (actor !== '') characters[actor] = characterNames[i] ?? ''」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/normalize.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\normalize.test.ts -Pattern 'TC-023','missing stays null','character empty stays empty'`
- 预期：夹具只给 `title`（和 `year`）时，`season` / `episode` / `overview` / `airDate` / `episodes` 全为 `null`；`characters` 值为空时 `cast[].character` 为 `''`；`title` 不被整串塞进「剧名」字段。
- 判据：
  - 断言名含 `missing stays null`：缺字段的四个输出全 `null`（不是 `''`、不是 `0`、不是 `undefined`）
  - 断言名含 `character empty stays empty`：`index.md:77` 样本的 `characters` 全为空串 → 归一化后 `cast` 5 条且每条 `character === ''`（不得编造角色名）
  - `title` 不做「猜出来的基础名」改写：输入 `九门` 输出 `九门`；输入 `权力的游戏 第七季` 时 `season = 7` 且 `title` 不再是整串带季号的原标题（与 TC-021 一致）
  - 步骤 2 末值 = `0`
- 给开发的建议：新增字段在 `NormalizedRecipe` 里显式写 `null` 默认，别用 `undefined` 让 `JSON.stringify` 丢键；`overview` / `airDate` 空串一律归一成 `null`。

#### TC-024 显式 `target` 非法值必须抛错（负例）
- 覆盖：V-4 / R-15（负例｜B2｜直引）
- 前置：`normalize.ts:15-17` 现有非法值抛错分支；`apps/crawler/test/normalize.test.ts:40`「test('P5.1 TC-B0-09 unknown target keyPath', () => {」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/normalize.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\normalize.test.ts -Pattern 'TC-024','unknown target'`
- 预期：`normalize.target = 'Director'` 等七型以外的值抛错，错误消息列七型 + `auto`；新增 `Season` / `Episode` 后可接受的新值不得把 `auto` 判成非法。
- 判据：
  - 断言名含 `TC-024`：`assert.throws` 匹配 `normalize.target 只能是` 前缀
  - `targetOf(raw, 'auto')` 走自动分支（不抛错）
  - 七型枚举 = `RECIPE_TARGETS`（`MISSING`：`apps/crawler/src/recipe/schema.ts` 的 `RECIPE_TARGETS` 必须含 `Season` 与 `Episode`——Q-6 后 `Season` / `Episode` 要能作显式值）
  - 步骤 2 末值 = `0`
- 给开发的建议：`RECIPE_TARGETS` 若原本没有 `Season` / `Episode`，本批一起补；错误消息拼在 `schema.ts` 一处，别复制。

#### TC-025 标题含「第七季」但不是剧集、中文数字边界（边界）
- 覆盖：V-4 / R-14（边界｜B2｜派生）
- 前置：`index.md:215`「解析不到就保留原标题并 `season=null`，不猜」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/season-title.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\season-title.test.ts -Pattern 'TC-025'`
- 预期：`第七季`（整个标题就是季名）、`十四个季节`（非季号语境）、`第 7 集`（集号不是季号）、`Season`（无数字）都不被当成季号；`第十季` / `第十一季` / `第2季` 正确得 10 / 11 / 2。
- 判据：
  - 断言名含 `TC-025`；`第七季` → `{ title: '第七季', season: null }`；`Season` → `season: null`；`第 7 集` → `season: null`（集号走 episode 字段）
  - `第十季` → `season = 10`；`第十一季` → `season = 11`；`第2季` → `season = 2`
  - 解析不到时 `title` **保留原标题**（不裁剪、不置空）
  - 步骤 2 末值 = `0`
- 给开发的建议：中文数字转换写小表（一到九十九）而不是正则截数字；`第 N 集` 的截取在季拆之前判，避免和季正则打架。

#### TC-026 特别篇 / 番外 / OVA 保留原标题且 `season=null`（边界）
- 覆盖：V-4 / R-14（边界｜B2｜直引）
- 前置：`index.md:215`「（中英文季标识、电影无季、特别篇）」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/season-title.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\season-title.test.ts -Pattern 'TC-026'`
- 预期：`权力的游戏 特别篇` → `season = null`、`title` 保留原样；`权力的游戏 SP` / `权力的游戏 OVA` 同理。
- 判据：
  - 断言名含 `TC-026`：三个夹具 `season === null`
  - `title` 与输入完全相同（`assert.equal`）
  - `targetOf` 对这三个夹具不得返回 `Season`（应为 `TVSeries` 或 `Movie`，按是否有 `episodes` / 集号线索；测试只断言「不是 `Season`」）
  - 步骤 2 末值 = `0`
- 给开发的建议：不要为了「拿全季号」把 `特别篇` 猜成季号；若未来要支持特别篇，另开字段，别在本期改 `season`。

#### TC-027 全半角 / 大小写 / 多季标识并存只取一个季号（边界）
- 覆盖：V-4 / R-14（边界｜B2｜派生）
- 前置：TC-021 通过。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/season-title.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\season-title.test.ts -Pattern 'TC-027'`
- 预期：`权力的游戏 第 7 季 Season 7`（中英各一、带全角空格）只出一个 `season = 7`；`S07` / `s07` / `Ｓ０７` 均得 7；`Season7` 无空格也认。
- 判据：
  - 断言名含 `TC-027`：四个夹具 `season === 7`
  - `title` 里不残留 `第 7 季` 或 `Season 7` 片段（不区分大小写）
  - 步骤 2 末值 = `0`
- 给开发的建议：输入先做 `NFKC` + 去全角空格再拆，复用 `identity.ts` 的 `normalizeTitle` 思路，但**保留**原始标题给 `foreignName` 兜底。

---

### 3.5 V-5 明细（TC-028 .. TC-035）

> 本批测试文件：`apps/crawler/test/match.test.ts`（现存，扩断言）；`apps/pc/test/crawler-merge.test.ts`（现存，扩断言，**注意**现状 `apps/pc/test/crawler-merge.test.ts:62`「test('P5 TC-B2-08 merge updates title only', () => {」与 Q-7 冲突，见 §6 P-2）与待建 `apps/pc/test/merge.test.ts`（§6 P-1）。

#### TC-028 按基础标题 + 年份 + 季号匹配，门槛不放松（正例）
- 覆盖：V-5 / R-17（正例｜B2｜直引）
- 前置：`index.md:129`「匹配按「基础标题 + 年份 + 季号 + 集号」比较，仍保持「唯一命中才计算 confidence、≥0.8 才算 matched」不放松」；现状 `match.ts:93` 只取三列，`judgeMatch` 用整串比较。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\match.test.ts -Pattern 'TC-028','base title match'`
- 预期：候选 `{ title: '权力的游戏', year: 2017, season: 7 }` 对条目 `{ title: '权力的游戏', year: 2017, season: 7 }`（基础标题已拆出季号）→ 唯一命中且 `confidence ≥ 0.8` → `matched`；候选 2 个同基础标题不同季 → `pending`（不随便挑）。
- 判据：
  - 断言名含 `TC-028`：`judgeMatch` 返回 `{ status: 'matched', matchedIpId: <候选 id>, confidence >= 0.8 }`
  - 同标题两个候选（season 7 与 season 8）→ `status: 'pending'`，`confidence: null`（旧行为 `match.ts:66-68` 不放松）
  - 标题命中但年份不同（`2017` vs `2019`）→ `confidence` 按现公式 `1.0/1.5 ≈ 0.667 < 0.8` → `pending`（`match.ts:36` 的公式不改）
  - 候选列表查询必须带上 `season` / `episode`（`SELECT id, title, year, season, episode …`），测试断言 SQL 结果对象含 `season` 字段
  - 步骤 2 末值 = `0`
- 给开发的建议：候选取 `library_ip` 的 `season` / `episode` 新列（没有就 `null`）并保持 `season` 可选；季号是否单独计分见 §6 P-5，先在 spec 里定权重，别默默把 0.2 给到只命中季号的场景。

#### TC-029 低置信度不覆盖已有值、冲突进待确认（负例）
- 覆盖：V-5 / R-18（负例｜B3｜直引）
- 前置：`index.md:161`「低置信度不覆盖已有值、冲突进待确认」；现状 `merge.ts:85` 无条件 `UPDATE`；已有本地行带 `overview` / `year`。
- 步骤：
  1. 预置本地 `library_ip` 行（`title='九门'`、`year=2024`、`overview='本地简介'`）与一条低置信抓取（`confidence = 0.5` 或 `match_status = 'matched'` 但 `< 0.8`）
  2. `cd d:\Seed\video-keeper\apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-029','low confidence no overwrite'`
- 预期：低置信 / 冲突的抓取不写 `library_ip`；已有 `title` / `year` / `overview` 逐字段不变；冲突在结果里保留可查（待确认）。
- 判据：
  - 断言名含 `low confidence no overwrite`：三次读取 `SELECT title, year, overview FROM library_ip WHERE id = ?` 结果全等
  - 只有 `matchStatus === 'confirmed'` 且非低置信的条目才进 `UPDATE`（`merge.ts:74`「  const confirmed = opts.items.filter(」的过滤条件要加置信度判断）
  - 冲突条目在返回结构里可见（`applied` 不包含它，或返回 `conflicts` 数组；形态以 spec 为准，测试断言「applied 不含该 resultId」）
  - 步骤 2 末值 = `0`
- 给开发的建议：把阈值判定（`meetsThreshold`）复用到合并侧，别写两套 0.8；冲突记录形态（是否写 `library_meta` 冲突键）在 spec 定死并给测试一个可断言字段。

#### TC-030 确认合并写扩展列 + 人物 / 角色 + 季集关系（正例）
- 覆盖：V-5 / R-19（正例｜B3｜直引）
- 前置：`index.md:23` Q-7 采用 A；`MergeItem` 现状只有 `title` / `year`（§0.1 第 9 条）；`library_credit` / `library_cast_pair` / `library_edge` 三表待接写入。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-030','merge writes overview','cast pair rows'`
- 预期：`mergeConfirmed` 后 `library_ip` 的 `title / year / overview / air_date / foreign_name` 被写入；导演进 `library_credit`（或主从表）且 `role='director'`；演员 / 角色进 `library_cast_pair` 带 `role` / `ord`；季集关系进 `library_edge` 带 `series_season` / `season_episode`。
- 判据：
  - 断言名含 `TC-030`：`SELECT title, year, overview, air_date, foreign_name FROM library_ip WHERE id = ?` 五个字段与抓取值逐字相等
  - 断言名含 `merge writes overview`：`overview` 非空、`air_date` 符合 `YYYY-MM-DD`（夹具给值）
  - 断言名含 `cast pair rows`：`SELECT COUNT(*) FROM library_cast_pair WHERE ip_id = ?` > 0，且行内 `role` ∈ `{lead, supporting, guest, cameo, self, narrator}`、`ord` ≥ 1（`index.md:20`「`CastMember` 与 `cast_pair` 增加 `role`（`lead` / `supporting` / `guest` / `cameo` / `self` / `narrator`）与 `ord`（番位，1 起）」）
  - `library_edge` 的 `season_episode` 行存在（≤ 0 判失败）
  - 步骤 2 末值 = `0`
- 给开发的建议：`MergeItem` 扩展成完整 payload 时字段名与 `crawl_result.payload_json` 对齐（`season` / `episode` / `overview` / `airDate` / `foreignName`），别在合并层做二次翻译；`role` / `ord` 为空时按 spec 默认（`ord` 缺省 1，`role` 缺省 `supporting` 或 `null`，spec 要写死）。

#### TC-031 同一 `source_url` 二次确认幂等（正例）
- 覆盖：V-5 / R-20（正例｜B3｜直引）
- 前置：`index.md:202`「同一 `source_url` 二次确认不重复写」；`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:114`「5. 同一 `source_url` 二次确认幂等，不重复写入。」；现状 `apps/pc/test/crawler-merge.test.ts:157`「test('P5 TC-B2-11 idempotent merge keeps version', () => {」已有同名行为。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-031','idempotent confirm'`
- 预期：同一 `source_url` 连续确认两次：第二次不写新行、`dataVersion` 不涨、`applied` 或返回标记为「无变化」。
- 判据：
  - 断言名含 `TC-031`：两次确认后 `library_ip` / `library_credit` / `library_cast_pair` / `library_edge` 四表行数与第一次完成后逐表相等
  - `dataVersion` 第二次调用后与第一次相同（`shards.ts:88` 的 hash 短路生效）
  - 步骤 2 末值 = `0`
- 给开发的建议：幂等键用 `source_url`（让它进 `library_meta` 或 `mergeOverride` 记录），别用 `resultId` 做唯一性；确认入口重复点击要走同一路径。

#### TC-032 重复确认不得新增重复行（负例，突变必红）
- 覆盖：V-5 / R-20（负例｜B3｜派生）
- 前置：TC-031 通过；`index.md:206`「重复确认同一 `source_url` 不新增人物 / 出演行」。
- 步骤：
  1. 突变（执行人手工）：把人物 / 出演写入改成 `INSERT`（去掉 `ON CONFLICT` / 去重），重跑 `node --test test/crawler-merge.test.ts`
  2. 还原后重跑
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-032','no duplicate cast rows'`
- 预期：突变态必须红（行数翻倍或版本跳号），还原后必绿。
- 判据：
  - 断言名含 `no duplicate cast rows`：`SELECT COUNT(*) FROM library_cast_pair WHERE ip_id = ?` 在两次确认后仍等于第一次的计数
  - 步骤 1 突变态末值 ≠ `0` 且输出命中 `no duplicate cast rows`；步骤 2 末值 = `0`
  - `library_credit` 以 `(ip_id, person_id, role)` 主键兜底（`library.ts:54` 现有主键形态），`library_edge` 以 `(parent_id, child_id, relation)` 兜底
- 给开发的建议：所有关系写入都用 `INSERT … ON CONFLICT(...) DO UPDATE`，别靠调用方「先查再插」；冲突列与主键对齐。

#### TC-033 分片写失败整体回滚：`mergeOverride` 不写、版本不前移（负例）
- 覆盖：V-5 / R-21（负例｜B3｜直引）
- 前置：`apps/pc/test/crawler-merge.test.ts:103`「test('P5 TC-B2-09 failed merge rolls status back', () => {」现有回滚用例；`merge.ts:92-96` 传 `write` 注入抛错。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-033','rollback all'`
- 预期：写分片抛错时事务 `ROLLBACK`：`library_ip` 的 `title / overview` 未变、`mergeOverride:<ipId>` 不新增、`dataVersion` 未前移、返回 `ok:false` 且 `reverted` 列出结果 id。
- 判据：
  - 断言名含 `rollback all`：失败后 `library_meta` 中 `mergeOverride:` 前缀行数不变；`dataVersion:library` 值不变
  - `library_cast_pair` / `library_edge` 在失败后也没有新行（写关系也在同一事务内）
  - 返回对象 `ok === false` 且 `reason` 非空（`merge.ts:108` 的 `分片写入失败：` 前缀）
  - 步骤 2 末值 = `0`
- 给开发的建议：把「写字段 → 写关系 → 写 override → 建分片」全放在同一 `BEGIN/COMMIT`；`write` 注入路径别只作用于分片而漏掉关系表。

#### TC-034 关系幂等 upsert：新来源不删旧值、冲突进待确认（边界）
- 覆盖：V-5 / R-19（边界｜B3｜派生）
- 前置：`index.md:216`「关系按 `(ip_id, person_id, role)` 幂等 upsert，新来源不删除旧值，冲突进待确认；人工确认才替换」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-034','source2 keeps old'`
- 预期：源 A 写 2 个导演后源 B 只给 1 个导演：库中保留 2 个（不删旧值），源 B 的差异进待确认；人工确认替换才生效。
- 判据：
  - 断言名含 `source2 keeps old`：源 B 合并后 `library_credit` 导演行数仍为 2（不是 1）
  - 冲突可查：返回结构或 `library_meta` 出现冲突记录（形态以 spec 为准，测试断言「存在冲突标记且未自动覆盖」）
  - 人工确认替换后：行数按人工结论变化，且 `mergeOverride:*` 写入（`merge.ts:62`「function writeOverride(db: DatabaseSync, ipId: string, override: MergeOverride): void {」的扩展到关系）
  - 步骤 2 末值 = `0`
- 给开发的建议：`mergeOverride` 的值结构从 `{title, year, at}` 扩成含 `overview` / `airDate` / 关系快照，**旧值结构要能读**（向后兼容解析，别让旧记录崩）。

#### TC-035 `mergeOverride` 覆盖范围扩到 `overview` / `airDate` / 关系，不被重扫冲掉（边界）
- 覆盖：V-5 / R-18（边界｜B3｜派生）
- 前置：`index.md:130`「覆盖保护沿用 `mergeOverride:*` 并把 `overview` / `airDate` / 关系纳入覆盖记录」；现状 `merge.ts:118`「export function reapplyMergeOverrides(db: DatabaseSync): number {」只重放 `title` / `year`。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts test/bind.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\bind.test.ts -Pattern 'TC-035','override survives rebind'`
- 预期：确认合并写入的值在 `bindAll` 重扫后仍在（`overview` / `air_date` / 人物关系不被文件名解析冲掉）。
- 判据：
  - 断言名含 `override survives rebind`：`bindAll` 前后 `SELECT overview, air_date, foreign_name FROM library_ip WHERE id = ?` 结果相等
  - 关系表在 `bindAll` 后行数不变
  - 旧格式 `mergeOverride` 值（只有 `title` / `year`）能被 `reapplyMergeOverrides` 正常解析，不抛错
  - 步骤 2 末值 = `0`
- 给开发的建议：`reapplyMergeOverrides` 的 `UPDATE` 列随 `MergeOverride` 扩展同步；解析旧 JSON 用可选字段，缺字段时只更新存在的列。

---

### 3.6 V-6 明细（TC-036 .. TC-041）

> 本批测试文件：`apps/pc/test/shards.test.ts`（现存，扩断言，现有 `TC-B2-01..05` 见 `apps/pc/test/shards.test.ts:31`「test('TC-B2-01 meta.json 五字段齐全', () => {」… `:106`「test('TC-B2-05 分片六键同构、snake_case 与整片写', () => {」）。

#### TC-036 分片产物 `schemaVersion == "2"`，`ip_node` 新列，三数组非空（正例）
- 覆盖：V-6 / R-22、R-23（正例｜B3｜直引）
- 前置：现状 `shards.ts:7`「export const SHARD_SCHEMA_VERSION = '1'」、`:44` 四列、`:58` 空数组；`index.md:203` 判据原话。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/shards.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\shards.test.ts -Pattern 'TC-036','schemaVersion 2','ip_edge length'`
- 预期：`meta.json` 的 `schemaVersion` 是 `"2"`（字符串），每片头也写 `"2"`；`ip_node` 行含 `overview` / `air_date` / `num` / `is_character` / `foreign_name` / `poster`；夹具（已合并一位导演与一组出演）导出 `ip_edge.length > 0`、`cast_pair.length > 0`、`tag.length > 0`。
- 判据：
  - 断言名含 `schemaVersion 2`：`assert.equal(JSON.parse(meta).schemaVersion, '2')`（字符串，不是数字 `2`）
  - 断言名含 `ip_edge length`：`payload.ip_edge.length > 0` 与 `payload.cast_pair.length > 0` 与 `payload.tag.length > 0`（`index.md:203`「`ip_edge` / `cast_pair` / `tag` 不再固定为空数组」）
  - `ip_node[0]` 的键包含六个新列（≥ 6 个键），且值类型正确（`num` / `is_character` 数值，`overview` 字符串，`air_date` 字符串）
  - 分片头（每片 JSON 顶层）含 `schemaVersion: '2'`（落点见 §6 P-3；若 spec 定为「只在 `meta.json`」，本条改用 `meta.json` 且须在 spec 写明）
  - 步骤 2 末值 = `0`
- 给开发的建议：`SHARD_SCHEMA_VERSION` 升 2 时，`ShardPayload` 的 `ip_node` 类型从 `unknown[]` 收紧到具名接口，别让列名拼错；`tag` 产出要先在 PC 侧落 `library_tag` / `library_ip_tag`。

#### TC-037 `dataVersion` 只随内容变化 +1（正例）
- 覆盖：V-6 / R-24（正例｜B3｜直引）
- 前置：`shards.ts:88`「  if (previousHash === hash) {」已实现；现有 `apps/pc/test/shards.test.ts:45`「test('TC-B2-02 内容变一次 dataVersion+1；同版本内容绝不换', () => {」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/shards.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\shards.test.ts -Pattern 'TC-037','dataVersion only on change'`
- 预期：同内容重跑 `buildShards` 后 `dataVersion` 不变、不重写文件；写入一条新 `library_cast_pair` 后 +1；`schemaVersion` 升 2 本身不触发 `dataVersion` 暴涨。
- 判据：
  - 断言名含 `TC-037`：同内容两次 `buildShards` 的 `dataVersion` 相等且 `changed === false`
  - 内容变一次：`dataVersion` 恰好 +1（`assert.equal(v2, v1 + 1)`）
  - `meta.json` 的 `schemaVersion` 恒为 `"2"`，不随 `dataVersion` 变化
  - 步骤 2 末值 = `0`
- 给开发的建议：`hashOf(payload)` 覆盖新数组（`JSON.stringify` 已含），别把 `schemaVersion` 放进 hash；升级后第一次运行必然 hash 改变会 +1，测试要允许「首跑 +1、再跑不变」。

#### TC-038 `ip_edge` 仍为空数组或 `schemaVersion` 仍 `'1'` 即判红（负例，突变必红）
- 覆盖：V-6 / R-22、R-23（负例｜B3｜直引）
- 前置：TC-036 通过。
- 步骤：
  1. 突变 A（执行人手工）：把 `SHARD_SCHEMA_VERSION` 改回 `'1'`，跑 `node --test test/shards.test.ts`
  2. 还原；突变 B：把 `collectShardPayload` 的 `ip_edge` 改回 `[]`，重跑
  3. 还原后重跑
- 预期：两种突变都必须红；还原后绿。
- 判据：
  - 突变 A 末值 ≠ `0` 且输出命中 `schemaVersion 2`
  - 突变 B 末值 ≠ `0` 且输出命中 `ip_edge length`
  - 还原态末值 = `0`
  - 追加断言：`assert.notEqual(JSON.parse(meta).schemaVersion, '1')`（防止只断言 `'2'` 被改成同形字符串绕过）
- 给开发的建议：`SHARD_SCHEMA_VERSION` 只在一处定义，测试引用常量而不是字面量 `'2'`，避免「两边一起改错」也能过。

#### TC-039 只有 `confirmed` 的结果进分片（负例）
- 覆盖：V-6 / R-26（负例｜B3｜直引）
- 前置：`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:110`「1. 只消费 `crawl_result.match_status = confirmed` 的行（`pending` 不合并）。」；`apps/crawler/src/match/match.ts:103` 只动三列、永不写 `confirmed`。
- 步骤：
  1. 构造三条结果：`pending` / `matched`（未确认）/ `confirmed`，均带 `overview` 与出演
  2. `cd d:\Seed\video-keeper\apps\pc; node --test test/crawler-merge.test.ts test/shards.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-039','only confirmed reaches shards'`
- 预期：`pending` / `matched` 的字段不进 `library_ip` / `library_edge` / `library_cast_pair`，也不进分片；只有 `confirmed` 进。
- 判据：
  - 断言名含 `only confirmed reaches shards`：分片 `ip_node` 中该 IP 的 `overview` 等于 `confirmed` 的那个值，不是另两条
  - `mergeConfirmed` 返回的 `applied` 只含 `confirmed` 的 `resultId`（`merge.ts:74`「  const confirmed = opts.items.filter(」过滤结果数 = 1）
  - 步骤 2 末值 = `0`
- 给开发的建议：`MergeItem.matchStatus` 在合并层再判一次（别只信 sidecar 查询参数），与 `merge.ts:75` 现有的双重过滤保持一致。

#### TC-040 8 MB 分桶路径下新数组同样分布（边界）
- 覆盖：V-6 / R-25（边界｜B3｜派生）
- 前置：现状分桶只把 `ip_node / material / material_binding` 分下去（§0.1 第 7 条，`shards.ts:111`「  } else {」、`:124`）；`index.md:217`「测试用缩小 `maxBytes` 覆盖分桶路径」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/shards.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\shards.test.ts -Pattern 'TC-040','bucket carries edges'`
- 预期：把 `maxBytes` 调小到触发分桶后，16 个桶文件都包含 `ip_edge` / `cast_pair` / `tag` 键，且三数组总和等于整体 payload 的行数（不丢行）。
- 判据：
  - 断言名含 `bucket carries edges`：把所有桶的 `ip_edge` 拼接后 `length` 等于不分桶时的 `ip_edge.length`；`cast_pair` / `tag` 同理
  - `meta.json` 在分桶模式下 `shards.library` 是数组（现状形态 `shards.ts:140`「      shards: { library: names }」）且 `schemaVersion == '2'`
  - 分桶键仍按 id 末位（现状 `shards.ts:119-122` 的 `bucketOf`）——若 spec 改了键算法，测试同步；只要求「同一行不会同时出现在两个桶」
  - 步骤 2 末值 = `0`
- 给开发的建议：把 `ip_edge` 的分布键取 `child_id` 末位（`ip_edge` 行可能没有 `id` 字段，`bucketOf` 现只认 `id` / `material_id`，需要补）；否则会全部落 `'0'` 桶，失去分桶意义。

#### TC-041 整片原子写、写失败保留旧分片与旧版本（边界）
- 覆盖：V-6 / R-25（边界｜B3｜直引）
- 前置：`apps/pc/test/shards.test.ts:80`「test('TC-B2-04 生成中途失败：保留旧分片与旧 dataVersion', () => {」；`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:99`「\| 写入 \| 临时文件 → `fsync` → 原子改名；失败保留旧分片 \|」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/shards.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\shards.test.ts -Pattern 'TC-041','old shard kept'`
- 预期：注入写失败后，`library.json` 与 `meta.json` 保留旧内容、`dataVersion` 不变、无半截文件。
- 判据：
  - 断言名含 `old shard kept`：失败后 `meta.json` 的 `dataVersion` 等于失败前；`library.json` 字节内容与失败前一致
  - 目录内无残留临时文件（`write` 注入抛错后 `*.tmp` 计数 = 0）
  - 失败后再成功跑一次，`dataVersion` 从旧值 +1（回滚不吞掉版本语义）
  - 步骤 2 末值 = `0`
- 给开发的建议：新增字段不改 `atomicWriteJson` 的调用形态；分桶时 16 个桶是多次写，任何一次失败都不得先写 `meta.json`（现状顺序正确，改动时别提前）。

---

### 3.7 V-7 明细（TC-042 .. TC-047）

> 本批测试文件：`apps/android/app/src/test/java/com/keeper/library/db/LibrarySchemaTest.kt`（现存，改列清单断言）、`apps/android/app/src/test/java/com/keeper/library/ImportServiceTest.kt`（现存，扩断言）、`apps/android/app/src/test/java/com/keeper/library/LibrarySchemaMigrationTest.kt`（待建，若迁移测试独立）。开跑命令统一在 `apps/android` 下 `.\gradlew.bat testDebugUnitTest`。

#### TC-042 Room 版本 2、`ip_node` 三列、`cast_pair` 两列（正例）
- 覆盖：V-7 / R-27（正例｜B4｜直引）
- 前置：现状 `KeeperLibraryDatabase.kt:27`「    version = 1,」；`LibrarySchemaTest.kt:85` 锁死 10 列；schema JSON 只有 `1.json`（`LibrarySchemaTest.kt:140`「        assertTrue("schema JSON 未落盘（schemas/ 下找不到 1.json）", json.isNotEmpty())」）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\android`
  2. `.\gradlew.bat testDebugUnitTest --tests "*LibrarySchemaTest*"; $LASTEXITCODE`
  3. `Select-String -Path .\app\src\main\java\com\keeper\library\db\KeeperLibraryDatabase.kt -Pattern 'version = 2'`
  4. `Select-String -Path .\app\src\main\java\com\keeper\library\db\IpNodeEntity.kt -Pattern 'overview|air_date|year'`
- 预期：`version = 2`；`ip_node` 列清单含 `year`、`overview`、`air_date`；`cast_pair` 含 `role`、`ord`；`schemas/` 下出现 `2.json`。
- 判据：
  - 步骤 2 末值 = `0`（`BUILD SUCCESSFUL`）
  - `LibrarySchemaTest` 的 `ip_node` 断言列表变为 13 列（原 10 列 + 3 新列），断言名称含 `TC-042`
  - `cast_pair` 列断言含 `role`、`ord`（原 4 列 + 2 新列）
  - 步骤 3 命中 = 1；步骤 4 命中 ≥ 3（三个列名都在实体里）
  - `schemas/**/2.json` 存在（`KeeperLibraryDatabase.kt:28`「    exportSchema = true,」已开），`1.json` 保留不删
- 给开发的建议：列顺序按实体声明顺序即可，但 `LibrarySchemaTest` 现在用 `assertEquals(listOf(...), columnNames(...))`（`LibrarySchemaTest.kt:84-85`），**加列必须同步改这个列表**，否则既有 TC-B0-04 会红。

#### TC-043 导入 `schemaVersion = 2` 分片成功并写新字段（正例）
- 覆盖：V-7 / R-28（正例｜B4｜直引）
- 前置：现状 `ImportService.kt:44` 无版本校验、`RejectCode` 四值（§0.1 第 22 条）；分片顶层结构现状是 `ip` 数组（`ImportService.kt:51-53`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\android`
  2. `.\gradlew.bat testDebugUnitTest --tests "*ImportServiceTest*"; $LASTEXITCODE`
  3. `Select-String -Path .\app\src\test\java\com\keeper\library\ImportServiceTest.kt -Pattern 'TC-043','schemaVersion 2 accepted'`
- 预期：喂入含 `schemaVersion: "2"`、`ip_node` 新列、`ip_edge` / `cast_pair` 的分片 → `ImportResult.Accepted`；`ip_node` 的 `year` / `overview` / `air_date` 与 `cast_pair` 的 `role` / `ord` 落库。
- 判据：
  - 断言名含 `schemaVersion 2 accepted`：返回 `Accepted`，`written > 0`
  - 查询 `ip_node` 得 `year` / `overview` / `air_date` 与输入逐字相等；`cast_pair` 得 `role` / `ord` 相等
  - 既有 `ImportServiceTest` 断言保持绿（导入幂等按 `fragmentVersion` 比对，`ImportService.kt:64`「        if (dao.getMeta(versionKey) == version) {」）
  - 步骤 2 末值 = `0`
- 给开发的建议：`importFragment` 的 `json` 顶层若要把 `schemaVersion` 放进来，读的是整片对象（现状 `root.opt("ip")` 的同级键）；`role` / `ord` 缺列时按 `null` / `0` 写并保持 `CHECK (character_id IS NOT NULL OR actor_id IS NOT NULL)`（`docs/prds/20261220220000_Begin/servcies/android/library/index.md:97`）。

#### TC-044 未知 `schemaVersion` 拒绝导入且不写半库（负例）
- 覆盖：V-7 / R-28（负例｜B4｜直引）
- 前置：`index.md:163`「Android 导入遇未知 `schemaVersion` 拒绝并保留旧库，不半片导入」；`docs/prds/20261220220000_Begin/servcies/android/library/index.md:264`「\| 分片格式不合法 \| 整片拒绝，保留旧库，返回失败给同步服务；不写入半片数据 \|」；现状 `ImportService.kt:22` 无对应 `RejectCode`。
- 步骤：
  1. 预置库内 1 行 `ip_node` 与已写 `fragmentVersion:ipinfo`
  2. 喂入 `schemaVersion: "3"`、`schemaVersion: "0"`、`schemaVersion: null`、缺键四类分片
  3. `cd d:\Seed\video-keeper\apps\android; .\gradlew.bat testDebugUnitTest --tests "*ImportServiceTest*"; $LASTEXITCODE`
  4. `Select-String -Path .\app\src\test\java\com\keeper\library\ImportServiceTest.kt -Pattern 'TC-044','unknown schema rejected'`
- 预期：四类都返回 `Rejected`（新增或复用 `RejectCode`，spec 定名），库内容与 `fragmentVersion` 均不变。
- 判据：
  - 断言名含 `unknown schema rejected`：四个输入全部 `Rejected`，且 `RejectCode` 为明确值（不是 `CONSTRAINT_FAILED` 兜底）
  - 拒绝后 `SELECT COUNT(*) FROM ip_node` 与预置相等；`library_meta` 的 `fragmentVersion:*` 不变（不写半库）
  - 拒绝后再次喂入 `"2"` 仍可成功导入（不把库打成半残状态）
  - 步骤 3 末值 = `0`
- 给开发的建议：把版本校验放在 `JSONObject(json)` 解析之后、`withTransaction` 之前（与现状顶层校验同位置，`ImportService.kt:51-61`），这样天然不写半库；`RejectCode` 加一值并同步 `ImportServiceTest` 里的枚举断言（若存在）。

#### TC-045 旧版 App 收到 `schemaVersion=2` 分片拒绝并提示升级（负例，人工 + 机判）
- 覆盖：V-7 / R-29（负例｜B4｜派生）
- 前置：旧版已发布 APK 不含版本校验（§0.1 第 22 条），**无法回改**，故本条只判两件可做的事：PC 在 `meta.json` 提前写版本（`index.md:214`）与当前分支 `ImportService` 对未知版本拒绝（TC-044 已覆盖）。
- 步骤：
  1. 机判：`cd d:\Seed\video-keeper\apps\pc; node --test test/shards.test.ts; $LASTEXITCODE`，断言 `meta.json` 的 `schemaVersion == '2'`
  2. 机判：`Select-String -Path .\apps\android\app\src\main\java\com\keeper\library\ImportService.kt -Pattern 'schemaVersion'`
  3. 人工（谁看：测试负责人 + 前端联调人；看什么：同步页在拉取前识别 `meta.schemaVersion` 大于本机支持版本时给出「需升级 App」提示；留证据：截图 `sync-upgrade-hint.png` + 控制台文本）
  4. `Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\testcase.md -Pattern 'TC-045'`
- 预期：PC 侧 `meta.json` 已提前写 `"2"`；当前分支导入器对未知版本拒绝；旧版行为在交付说明留档。
- 判据：
  - 机判：步骤 1 末值 = `0`；`meta.json` 的 `schemaVersion` 为 `"2"`
  - 机判：步骤 2 命中 ≥ 1（当前分支确有版本校验代码）
  - 人工：步骤 3 截图存在且提示文案含「升级」，文件名固定为 `docs/prds/20261225094535-ip-model-alignment/evidence/sync-upgrade-hint.png`（证据目录由执行人建，本席不建）
  - 交付说明必须写明「旧版 APK 无法回改，本 PRD 的兜底是 `meta.json` 提前写版本 + 当前分支校验」，否则判失败
- 给开发的建议：同步页读 `meta.json` 的判定在服务端 / 主进程做（别在 renderer 只靠文案），并给一个可单测的函数 `isSupportedSchema(metaVersion)`。

#### TC-046 Room 1 → 2 迁移保留旧行（边界）
- 覆盖：V-7 / R-30（边界｜B4｜直引）
- 前置：`index.md:174`「Room 迁移只向前；旧版 App 收到 `schemaVersion=2` 分片应拒绝导入并提示升级，不写半库」；`1.json` 已落盘（§0.1 第 23 条对应测试断言）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\android`
  2. `.\gradlew.bat testDebugUnitTest --tests "*LibrarySchemaTest*"; $LASTEXITCODE`
  3. `Select-String -Path .\app\src\test\java\com\keeper\library\db\LibrarySchemaTest.kt -Pattern 'TC-046','migration 1 to 2 keeps rows'`
- 预期：用 `1.json` 建出的旧库升级到 2 后：`ip_node` / `cast_pair` 旧行保留，新列为 `null`（或 spec 定的默认），迁移不重建表、不丢行。
- 判据：
  - 断言名含 `migration 1 to 2 keeps rows`：旧行 `id` 集合与升级前全等；旧列值逐列相等
  - 新列在旧行上为 `null`（`ord` 若设默认 `0`，按 spec 例外并在交付说明写明）
  - `Room` 迁移路径只用 `Migration(1, 2)`（`ALTER TABLE … ADD COLUMN`），不写 `fallbackToDestructiveMigration()`；断言源码不含 `fallbackToDestructiveMigration`
  - 步骤 2 末值 = `0`
- 给开发的建议：`cast_pair` 加列同样 `ADD COLUMN`；`role` 不要设 `NOT NULL`，否则旧行没值会迁移失败。

#### TC-047 同 `fragmentVersion` 重复导入幂等（边界）
- 覆盖：V-7 / R-30（边界｜B4｜派生）
- 前置：`ImportService.kt:64`「        if (dao.getMeta(versionKey) == version) {」已实现；`ImportService.kt:22` 的 `ImportResult.Accepted(version, 0)` 表示跳过。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\android`
  2. `.\gradlew.bat testDebugUnitTest --tests "*ImportServiceTest*"; $LASTEXITCODE`
  3. `Select-String -Path .\app\src\test\java\com\keeper\library\ImportServiceTest.kt -Pattern 'TC-047','same version skipped'`
- 预期：同版本分片第二次导入返回 `Accepted(version, 0)`，行数不变；版本号变化后（即使内容相同）会重导。
- 判据：
  - 断言名含 `same version skipped`：第二次 `written === 0`，`ip_node` / `cast_pair` 行数不变
  - 版本号变一次 + 内容带新 `overview`：写入生效（`written > 0`）
  - 步骤 2 末值 = `0`
- 给开发的建议：`schemaVersion` 与 `fragmentVersion` 是两回事（前者格式版本、后者内容版本），别把 `schemaVersion` 当成 `version` 入参传进 `importFragment` 的第二个参数（`ImportService.kt:44` 的 `version: String` 是 fragment 版本）。

---

### 3.8 V-8 明细（TC-048 .. TC-053）

> 本批测试文件：`apps/android/app/src/test/java/com/keeper/library/LibraryDetailTest.kt`（现存，已断言「演职人员区」`LibraryDetailTest.kt:64`）、`LibraryRollupTest.kt`（现存，季聚合）、`LibraryBrowseTest.kt`（现存，季粒度列表）。入口：`LibraryService.getDetail` / 季列表聚合。

#### TC-048 本集信息五类都有输出（正例，人工 + 机判）
- 覆盖：V-8 / R-31（正例｜B4｜直引）
- 前置：`index.md:205`「视频详情页夹具包含简介、年份、导演、演员、角色时，「本集信息」五类都有输出」；`docs/prds/20261220220000_Begin/ui/android/pages/videoDetail/index.md:27`、`:78`。
- 步骤：
  1. 夹具：`ip_node(episode)` 带 `overview='本集简介文本'`、`year=2024`，`cast_pair` 一条（角色 + 演员），`ip_edge` 挂导演
  2. `cd d:\Seed\video-keeper\apps\android`
  3. `.\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"; $LASTEXITCODE`
  4. `Select-String -Path .\app\src\test\java\com\keeper\library\LibraryDetailTest.kt -Pattern 'TC-048','episode info five fields'`
  5. 人工（谁看：Android 负责人；看什么：详情页「本集信息」区依次有简介、年份、导演、演员、角色，简介默认 3 行折叠、有「展开」；留证据：截图 `videoDetail-episode-info.png`）
- 预期：详情数据层 `sections` 含 `overview` / `year` / `directors` / `cast`（含角色）五类；UI 按设计渲染且简介 3 行折叠。
- 判据：
  - 机判：断言名含 `episode info five fields`：`getDetail(...)` 返回的详情对象里五个字段都非空且与夹具逐字相等（`overview` 字符串、`year` 数值、导演 / 演员 / 角色条目）
  - 机判：`sections` 仍含 `credits`（既有断言 `LibraryDetailTest.kt:64` 不回归）
  - 人工：步骤 5 截图存在、文件名固定为 `videoDetail-episode-info.png`，且截图里「本集信息」区五行可见
  - 步骤 3 末值 = `0`
- 给开发的建议：五类字段从 `ip_node`（`overview` / `year`）与关系表读；「角色」要与「演员」成对显示（`角色 - 演员`，设计 `album/index.md:88`），单边缺失才单边显示。

#### TC-049 季页 / 专辑页按季聚合，无季剧集显示虚拟第 1 季（正例）
- 覆盖：V-8 / R-32（正例｜B4｜直引）
- 前置：`docs/prds/20261220220000_Begin/servcies/android/library/index.md:50`「\| 剧集粒度 \| **季**：列表与搜索每季一条，`Season.num` 进标题；无季合成虚拟第 1 季 \|」；Q-2 裁定后虚拟季是真实 `season` 节点（`index.md:18`）。
- 步骤：
  1. 夹具：一部剧 `tvseries` + 一个 `season(num=1)` + 3 个 `episode`，以及另一部「无季剧集」（`season(num=1)` 虚拟 + 2 个 `episode`）
  2. `cd d:\Seed\video-keeper\apps\android`
  3. `.\gradlew.bat testDebugUnitTest --tests "*LibraryRollupTest*"; $LASTEXITCODE`
  4. `Select-String -Path .\app\src\test\java\com\keeper\library\LibraryRollupTest.kt -Pattern 'TC-049','season rollup shows season 1'`
- 预期：列表每季一条、标题含季号；学校无季剧集显示「第 1 季」（或 spec 定的虚拟季标题格式）；两个 `season` 节点各一条。
- 判据：
  - 断言名含 `TC-049`：季聚合结果条数 = 2（各季一条），每条 `seasonNum = 1`，标题文本含 `1`
  - 虚拟季与真实季走同一渲染路径（同一函数产出，断言不出现 `if (virtual)` 分支判定；源码不得含 `virtualSeason` 合成字段，`index.md:18` 已否决查询层合成）
  - 步骤 3 末值 = `0`
- 给开发的建议：季页读真实 `season` 行与 `season_episode` 边（`docs/prds/20261220220000_Begin/servcies/android/library/index.md:84`），删除原来的「查询层合成虚拟季」逻辑（`:245` 被 Q-2 推翻）。

#### TC-050 季无人物回退 `TVSeries`；两者都无则该行不渲染（负例）
- 覆盖：V-8 / R-33（负例｜B4｜直引）
- 前置：`index.md:205`「季页无人物时回退 `TVSeries` 人物…两者都无则不渲染该行」；`docs/prds/20261220220000_Begin/ui/android/pages/album/index.md:84`「季（Season）身上没有这些字段，就取所属的 `TVSeries`（剧集级人物与原著）；两者都没有时该行不渲染。」
- 步骤：
  1. 夹具 A：`season` 无人物、`tvseries` 有 2 个导演 + 1 组出演
  2. 夹具 B：`season` 与 `tvseries` 都无人物
  3. `cd d:\Seed\video-keeper\apps\android; .\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"; $LASTEXITCODE`
  4. `Select-String -Path .\app\src\test\java\com\keeper\library\LibraryDetailTest.kt -Pattern 'TC-050','season falls back to series','no people no row'`
- 预期：夹具 A 的季详情人物字段取 `TVSeries` 的 2 个导演 + 1 组出演；夹具 B 的人物行不渲染（`sections` 里无 `credits` 行，不是空数组也不是占位行）。
- 判据：
  - 断言名含 `season falls back to series`：季详情的导演数 = 2、出演数 = 1（与剧集级一致）
  - 断言名含 `no people no row`：夹具 B 的季详情 `sections` 中**不存在** `credits` 项（不是空列表）
  - 空行 / 占位符（`-`、`暂无`）出现即判失败
  - 步骤 3 末值 = `0`
- 给开发的建议：取数按「先当前节点 → 再所属 `TVSeries` → 都没有返回 `null`」三层，`null` 时调用方不建该 section；不要让 UI 层自己判空。

#### TC-051 缺失值不得显示编造值或 `null`（负例）
- 覆盖：V-8 / R-31（负例｜B4｜直引）
- 前置：`index.md:160`「抓取结果无字段时留空（`null` / `[]`）…不得用模型猜」；`ui/android/pages/videoDetail/index.md:77` 副行是「年份 · 时长 · 规格」拼接。
- 步骤：
  1. 夹具：`overview = null`、`year = null`、无出演
  2. `cd d:\Seed\video-keeper\apps\android; .\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"; $LASTEXITCODE`
  3. `Select-String -Path .\app\src\test\java\com\keeper\library\LibraryDetailTest.kt -Pattern 'TC-051','no null literal rendered'`
- 预期：缺失简介 / 年份时，界面上不出现字符串 `null`，不出现占位年份（如 `0`、`2024` 之类编造值）。
- 判据：
  - 断言名含 `no null literal rendered`：渲染出的文本集合中不含 `null`、`undefined`、`NaN`
  - 副行拼接时缺值跳过（`year == null` 时副行不以 ` · ` 或 `null` 开头）
  - 简介缺失时该块不渲染；简介存在时默认 3 行折叠（`ui/android/pages/videoDetail/index.md:78`）
  - 步骤 2 末值 = `0`
- 给开发的建议：字符串模板里统一 `year?.let { "$it" }` 收口；不要在 ViewModel 用 `year ?: 0` 兜底。

#### TC-052 单集 `zhName` 缺失时展示「第 N 集」、`air_date` 缺失不渲染（边界）
- 覆盖：V-8 / R-31（边界｜B4｜派生）
- 前置：`index.md:21`「`zhName` 明确定义为单集标题（缺失时展示「第 N 集」）」；`docs/prds/20261220220000_Begin/ui/android/pages/videoDetail/index.md:79`「剧集上下文：`Episode` 显示所属「剧名 · 第 N 季 · 第 N 集」」。
- 步骤：
  1. 夹具：`episode` 的 `zh_name` 为 `''`，`num = 3`，`air_date = null`
  2. `cd d:\Seed\video-keeper\apps\android; .\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"; $LASTEXITCODE`
  3. `Select-String -Path .\app\src\test\java\com\keeper\library\LibraryDetailTest.kt -Pattern 'TC-052','episode fallback title'`
- 预期：标题 / 选集行显示「第 3 集」；`air_date` 缺失时日期段不渲染；`air_date` 有值时按 `YYYY-MM-DD` 渲染。
- 判据：
  - 断言名含 `episode fallback title`：标题文本等于「第 3 集」（或 spec 定的带空格形式，测试与 spec 一致并固定）
  - `air_date = null` 时文本不含 `:` 包裹的日期或 `null`
  - `air_date = '2024-05-01'` 时文本含 `2024-05-01`
  - 步骤 2 末值 = `0`
- 给开发的建议：兜底文案集中一个函数 `episodeDisplayTitle(node)`，供列表、详情、播放器控制层（`ui/android/pages/videoDetail/index.md:56`「`Episode` 显示「剧名 · 第 N 集」」）共用。

#### TC-053 有季与虚拟季并存：每季一条、不重复（边界）
- 覆盖：V-8 / R-32（边界｜B4｜派生）
- 前置：`docs/prds/20261220220000_Begin/servcies/android/library/index.md:50`；TC-049 通过。
- 步骤：
  1. 夹具：一部剧的 `season(num=1)` 与 `season(num=2)` 各挂 2 集，且其中第 1 季为「虚拟季」（来自 `E0x` 无季号文件）
  2. `cd d:\Seed\video-keeper\apps\android; .\gradlew.bat testDebugUnitTest --tests "*LibraryRollupTest*"; $LASTEXITCODE`
  3. `Select-String -Path .\app\src\test\java\com\keeper\library\LibraryRollupTest.kt -Pattern 'TC-053','season 1 and 2 once each'`
- 预期：列表 / 搜索各出现 2 条（第 1 季、第 2 季），第 1 季不因为虚拟 / 真实双份而重复。
- 判据：
  - 断言名含 `season 1 and 2 once each`：季条目标题集合为 `{…第 1 季…, …第 2 季…}`，无重复
  - 每季的集数正确（2 / 2）
  - 步骤 2 末值 = `0`
- 给开发的建议：列表聚合以 `season` 行 id 去重，不要以 `title + num` 拼接做 key（会与真实季撞）；搜索 `ip_fts` 的季片段按同一规则重建。

---

### 3.9 V-9 明细（TC-054 .. TC-059）

> 本批测试文件：`apps/pc/test/db-repair.test.ts`（现存，扩断言）、`apps/pc/test/db-library.test.ts`、`apps/pc/test/crawler-merge.test.ts`、`apps/pc/test/people.test.ts`（现存，`people.test.ts:26`「test('TC-B3-17 人物维度：演员/导演/角色/作者/歌手可写入并按人查询', () => {」）。

#### TC-054 v3 库升级后已绑定物料保留原 `ip_id`（正例）
- 覆盖：V-9 / R-34（正例｜B3｜直引）
- 前置：`index.md:206`「用 v3 `library.db` 夹具升级后，已绑定物料仍保留原 `ip_id`」；现状 `apps/pc/test/db-repair.test.ts:22` 只测缺列 / 缺表补齐。
- 步骤：
  1. 夹具：v3 库内 `library_file` 2 行、`library_ip` 2 行、`library_binding` 2 行（`ip_id` 为旧值）
  2. `cd d:\Seed\video-keeper\apps\pc; node --test test/db-repair.test.ts test/db-library.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db-repair.test.ts -Pattern 'TC-054','bound ip id kept'`
- 预期：升级 + 启动修复后 2 行绑定的 `ip_id` 与升级前逐字相等；`library_ip` 仍含这 2 个 id。
- 判据：
  - 断言名含 `bound ip id kept`：`SELECT material_id, ip_id FROM library_binding ORDER BY material_id` 升级前后全等（`deepEqual`）
  - `SELECT id FROM library_ip ORDER BY id` 升级后 ⊇ 升级前（旧 id 不丢）
  - 步骤 2 末值 = `0`
- 给开发的建议：v4 迁移只加列，别改 `library_ip.id` 的值；`repairOptionalColumns`（`migrate.ts:115`）只补列不重算。

#### TC-055 缺字段是 `NULL` 而非空串 / 猜测值（正例）
- 覆盖：V-9 / R-34（正例｜B3｜直引）
- 前置：`index.md:206`「抓取缺字段时 `overview` / `airDate` 为 `NULL` 而非空串或猜测值」。
- 步骤：
  1. 夹具：抓取 payload 只有 `title` / `year`，其余缺失
  2. `cd d:\Seed\video-keeper\apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-055','missing fields are null'`
- 预期：合并后 `overview` / `air_date` / `foreign_name` 为 `NULL`（`IS NULL` 成立），不是 `''`。
- 判据：
  - 断言名含 `missing fields are null`：`SELECT overview IS NULL, air_date IS NULL, foreign_name IS NULL FROM library_ip WHERE id = ?` 三列全为 1
  - `SELECT COUNT(*) FROM library_ip WHERE overview = ''` = 0（全库不得出现空串列值）
  - 步骤 2 末值 = `0`
- 给开发的建议：`MergeItem` 的可选字段用 `string | null`，写库前 `?? null`，别 `?? ''`。

#### TC-056 旧 IP id 被重算即判红（负例，突变必红）
- 覆盖：V-9 / R-36（负例｜B3｜直引）
- 前置：`index.md:213`「Q-8 扩展 `E01` / `第N集` 后，`computeIpId` 对旧文件算出新 id」；TC-018 已覆盖新文件；本条守全仓口径。
- 步骤：
  1. 突变（执行人手工）：在 `bindAll` 里去掉「已绑定则跳过」分支，让旧文件按新解析重算 id
  2. `cd d:\Seed\video-keeper\apps\pc; node --test test/bind.test.ts test/db-repair.test.ts; $LASTEXITCODE`
  3. 还原后重跑
- 预期：突变态必须红（旧 id 变了 / 绑定断链）；还原后绿。
- 判据：
  - 突变态末值 ≠ `0`，且输出命中 `bound ip id kept` 或 `old id untouched`
  - 还原态末值 = `0`
  - 附加断言：`computeIpId({kind:'movie', title:'九门', year:2024})` 与 `computeIpId({kind:'episode', title:'九门', year:2024, season:1, episode:1})` 必须不相等（旧 movie 与新 episode 不是同一 id；并存问题的处理见 §6 P-9）
- 给开发的建议：把「旧文件保护」做成一个有名字的函数（如 `shouldRebuildId(file, binding)`）并单测，别写散在循环里。

#### TC-057 重复确认不新增人物 / 出演行（负例）
- 覆盖：V-9 / R-35（负例｜B3｜直引）
- 前置：`index.md:206`「重复确认同一 `source_url` 不新增人物 / 出演行」；`docs/prds/20261220220000_Begin/servcies/pc/library/index.md:114`。
- 步骤：
  1. 对同一 `source_url` 的已确认结果连续执行 `mergeConfirmed` 两次（第二次带同样 payload）
  2. `cd d:\Seed\video-keeper\apps\pc; node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-057','repeat confirm no new rows'`
- 预期：`library_person` / `library_credit` / `library_cast_pair` / `library_edge` 四表行数与第一次完成后相等。
- 判据：
  - 断言名含 `repeat confirm no new rows`：四表 `COUNT(*)` 两次读数相等
  - 人物行按 `(ip_id, person_id, role)` 主键去重（`library.ts:54` 的建表形态）
  - 步骤 2 末值 = `0`
- 给开发的建议：`library_person` 用 `id`（person 规范 id）主键 + `ON CONFLICT DO UPDATE`；同一个中文名在角色 / 真人两处要分开（既有 `apps/pc/test/people.test.ts:79`「test('TC-B3-17b 同名的角色与真人分成两条，不会并成一个人', () => {」必须保留）。

#### TC-058 重扫 / 重抓自然补齐，不回填历史 `crawl_result`（边界）
- 覆盖：V-9 / R-34（边界｜B3｜派生）
- 前置：`index.md:25`「旧行新字段为 `NULL`，不回填历史 `crawl_result`，不重算已有 IP id；通过重新扫描 / 重新抓取自然补齐」。
- 步骤：
  1. 夹具：v3 库升级后旧行 `overview IS NULL`；再新抓一条 `confirmed` 结果含 `overview`
  2. `cd d:\Seed\video-keeper\apps\pc; node --test test/db-repair.test.ts test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db-repair.test.ts -Pattern 'TC-058','no backfill of crawl_result'`
- 预期：升级本身不改旧 `crawl_result`（其余库）；对旧行重新合并确认后 `overview` 才补齐；未重抓的旧行仍 `NULL`。
- 判据：
  - 断言名含 `TC-058`：升级后未重抓旧行 `overview IS NULL` 仍成立
  - 重抓确认后该行 `overview` 非空；其它未处理旧行仍 `NULL`（不批量填充）
  - 断言名含 `no backfill of crawl_result`：升级流程不写 `crawler.db`（`crawler.db` 文件 mtime / 行数在升级前后相等，或测试直接断言迁移只动 `library.db`）
  - 步骤 2 末值 = `0`
- 给开发的建议：迁移脚本只能碰 `library.db`；「补齐」入口放在重新抓取 / 合并路径，不要写一次性回填脚本。

#### TC-059 `library_credit` 与 `library_cast_pair` 主从唯一（边界，人工）
- 覆盖：V-9 / R-37（边界｜B3｜派生）
- 前置：`index.md:240`「`library_credit` 与新增 `library_cast_pair` 的主从关系需在 spec 阶段确认（本 PRD 只约定不能双权威）」；现状 `library.ts:45-61` 只有 `library_person` / `library_credit`（§0.1 第 3 条）。
- 步骤：
  1. 人工（谁看：spec 作者 + PC 负责人；看什么：`spec.md` 是否写明唯一权威表与另一表的角色（派生视图 / 迁移来源 / 只读），并给出「写入口只有一个」的结论；留证据：`spec.md` 对应章节行号 + 交付说明引用）
  2. 机判：`cd d:\Seed\video-keeper\apps\pc; node --test test/db-library.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\db-library.test.ts -Pattern 'TC-059','single authority'`
- 预期：只有一套权威写入；另一张要么为空表、要么与权威表派生一致。
- 判据：
  - 机判：断言名含 `single authority`：对同一 IP 的导演 / 演员关系，两表行数满足「相等（派生一致）」或「其中一表恒为 0（只用一套）」，否则判红（与 TC-009 同一断言的复用）
  - 人工：`spec.md` 中有明确一句「X 表为唯一权威、Y 表为 Z」；缺这句话 → 判失败并在交付说明记风险
  - 步骤 2 末值 = `0`
- 给开发的建议：推荐保留 `library_credit` 作为唯一权威（含 `character_name` / `role` / `ord`，`index.md:128` 的推荐做法），`library_cast_pair` 只作为分片导出时的视图，别两边都写。

---

### 3.10 V-10 明细（TC-060 .. TC-064）

> 本批为门禁与跨阶段回归，判据只认命令末行 / 退出码 / 指定输出串，不认「我本地跑过了」。

#### TC-060 全量门通过（正例）
- 覆盖：V-10 / R-38（正例｜B5｜直引）
- 前置：`index.md:207`「`pnpm check` 末行 `check 全部通过`」；`tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm check; $LASTEXITCODE`
  3. `cd apps\android; .\gradlew.bat testDebugUnitTest; $LASTEXITCODE`
- 预期：`pnpm check` 末行 `check 全部通过` 且 exit 0；Android `testDebugUnitTest` `BUILD SUCCESSFUL`。
- 判据：
  - 步骤 2 末值 = `0`，且**末行**（不是任意行）文本等于 `check 全部通过`
  - 步骤 2 输出含 `[check] test -> pnpm -r test` 且无 `失败` 字样
  - 步骤 3 末值 = `0`，输出含 `BUILD SUCCESSFUL`
  - 任何一条 PC / crawler / web 测试红即判失败（不接受「其他批次已通过」的历史结论）
- 给开发的建议：B1..B4 每个批次完成即跑，不要攒到 B5；`tools/dev/src/check.mjs` 不改（生成物目录白名单不动）。

#### TC-061 `roadmap.md` 含本 PRD 与 P7 前置（正例）
- 覆盖：V-10 / R-39（正例｜B5｜直引）
- 前置：现状 `docs/prds/roadmap.md:119`「\| P7 \| 未开 \| — \| — \| — \|」；`rg "20261225094535-ip-model-alignment" docs/prds/roadmap.md` 现状 0 行。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `rg "20261225094535-ip-model-alignment" docs/prds/roadmap.md`
  3. `Select-String -Path .\docs\prds\roadmap.md -Pattern 'P7|前置'`
- 预期：`roadmap.md` 至少 1 行含本 PRD 目录名；P7 前置 / 状态区提到本 PRD 出口。
- 判据：
  - 步骤 2 命中 ≥ 1 行（`index.md:207`「`rg "20261225094535-ip-model-alignment" docs/prds/roadmap.md` 至少 1 行」）
  - 步骤 3 中 P7 相关段落含「本 PRD 出口」或等价表述
  - 状态看板 P1..P6 行不得被本 PRD 改写为「未开」（历史状态只增注记）
- 给开发的建议：在 `roadmap.md` 状态看板追加一行「P7 前置：本 PRD（`20261225094535-ip-model-alignment`）出口通过」，并在 P7 行备注口径；别改 P1..P6 行。

#### TC-062 PC parity 与安装版冒烟不回归（负例）
- 覆盖：V-10 / R-40（负例｜B5｜直引）
- 前置：`index.md:207`「`pnpm --filter @keeper/pc-web test:parity` → `missing=0`；`pnpm --filter @keeper/pc-web e2e:installed` → 2 passed」；`apps/pc/web/package.json:13` 与 `:16` 脚本已存在。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm --filter @keeper/pc-web test:parity; $LASTEXITCODE`
  3. `pnpm --filter @keeper/pc-web e2e:installed; $LASTEXITCODE`
- 预期：parity 输出 `missing=0`；安装版 E2E `2 passed`。
- 判据：
  - 步骤 2 末值 = `0` 且输出含 `missing=0`（缺任一锚点即红，不接受「新页面不在台账里」）
  - 步骤 3 末值 = `0` 且输出含 `2 passed`
  - 因新增字段而调整锚点时，必须在交付说明写明「哪个 id 的文案 / 结构变了」，否则判失败
  - 负例面：parity 报 `missing=1` 或 installed 报 `1 failed` → 判红
- 给开发的建议：本 PRD 非目标「不重做 PC 页面视觉与交互结构」（`index.md:119`），只补字段展示；补字段若改了 `parity.json` 的 copy 文案要同步台账并留 diff。

#### TC-063 跨阶段既有用例不被改坏（边界）
- 覆盖：V-10 / R-41（边界｜B5｜派生）
- 前置：`index.md:175`「跨阶段收尾：P3 / P5 / P5.1 / P5.2 / P6 的回归与文档修订指向」；现存旧用例：`apps/pc/test/db.test.ts:17`、`:28`，`apps/pc/test/crawler-merge.test.ts:62`、`:157`，`apps/crawler/test/normalize.test.ts:10`、`:19`、`:25`、`:33`、`:40`，`apps/crawler/test/match.test.ts:57`、`:81`、`:121`，`apps/android` 下 `tc_b0_01`..`tc_b4_10`（`roadmap.md:118`）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Select-String -Path .\apps\pc\test\db.test.ts,.\apps\pc\test\crawler-merge.test.ts,.\apps\crawler\test\normalize.test.ts,.\apps\crawler\test\match.test.ts -Pattern "test\('" | Measure-Object -Line`
  3. `git diff --stat -- apps/pc/test apps/crawler/test apps/android/app/src/test`
  4. `Select-String -Path .\apps\pc\test\db.test.ts -Pattern 'TC-B2-03'`
- 预期：旧 `TC-B*` 用例名仍可检索到；改动只是「断言扩展」而非整段删除；被改的旧用例逐条有理由。
- 判据：
  - 步骤 2 输出 ≥ 30（与 §0.1 第 28 条的 36 个 PC 测试文件 + crawler 现存测试对得上：只多不少；若少于现状则判失败）
  - 步骤 3 的 diff 中，被删除的 `test(` 行数 ≤ 改动说明里列出的条数（每条都要写原因）
  - 步骤 4 命中 ≥ 1（`apps/pc/test/db.test.ts:28`「test('TC-B2-03 迁移可重复执行且表数不变', () => {」仍存在）
  - **冲突项**：`apps/pc/test/crawler-merge.test.ts:62`「test('P5 TC-B2-08 merge updates title only', () => {」与新 Q-7 冲突（§6 P-2）——必须改名或改断言，并在此处留一行「已改：<新名>」，否则判失败
  - Android 侧：`tc_b0_01`..`tc_b4_10` 方法名仍可检索（`Select-String -Path .\apps\android\app\src\test -Pattern 'fun tc_b'` 命中数 ≥ 现状）
- 给开发的建议：旧用例改名时保留原 `TC-B*` 编号前缀（如 `P5 TC-B2-08b merge writes overview`），别删除；`library_credit` 与 `library_cast_pair` 主从变更会影响 `apps/pc/test/people.test.ts`，改动前先看 `people.test.ts:26` 的现有断言。

#### TC-064 P7 前置清单与状态看板同步（边界）
- 覆盖：V-10 / R-39（边界｜B5｜派生）
- 前置：`docs/prds/roadmap.md:102-107` 的前置清单 6 条；`docs/prds/roadmap.md:119` P7 未开；`index.md:26` Q-10 采用 A。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Select-String -Path .\docs\prds\roadmap.md -Pattern 'P7'`
  3. `Select-String -Path .\docs\prds\roadmap.md -Pattern 'schemaVersion=2|本 PRD 出口|出口通过'`
  4. `Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\index.md -Pattern 'Q-10'`
- 预期：`roadmap.md` P7 相关行能查到「本 PRD 出口通过 / 新 `ip_node` 列 / `schemaVersion=2`」的口径指向；前置清单里的第 1 条（前置 PRD 已合并）未被删除。
- 判据：
  - 步骤 2 命中 ≥ 2（P7 状态行 + P7 前置引用行）
  - 步骤 3 命中 ≥ 1（`schemaVersion=2` 或「出口通过」任一字样）
  - 步骤 4 命中 ≥ 1（Q-10 裁定原文仍在 PRD，未被改写成 B）
  - `roadmap.md` 中原有 6 条前置条目（`:102`-`:107`）行数不减少
- 给开发的建议：Q-10 要求「P7 按本 PRD 最终契约执行，不重新定义字段」（`index.md:26`），roadmap 里写一句引用就够，不要把字段表复制进 roadmap（会漂移）。

---

## 4 不测项（PRD §2 非目标与 §3.2 / §3.3 不采用方案，出现即越界用例）

| # | 不测项 | 依据锚 |
|---|---|---|
| 1 | TMDB / TVmaze / DeepSeek 等外部元数据源接入与补全 | `index.md:114`「不接 TMDB / TVmaze / DeepSeek 等外部数据源」 |
| 2 | 「列表页 → 逐集详情页」批量分集抓取调度与每集各自导演 / 演员采集 | `index.md:115`「不做「列表页 → 逐集详情页」的批量分集抓取与每集各自导演 / 演员的采集调度」 |
| 3 | 图片下载、落盘、`poster` 实际获取 | `index.md:116`「不做图片下载与落盘（假设：`poster` 可先存原 URL 或空，抓图归后续）」 |
| 4 | 真实站点配方入仓 | `index.md:117`「不做真实站点配方入仓（沿用 P5 Q-5 与 P5.1 Q-5）」 |
| 5 | 播放器、转码、Range、同步传输协议、账号安全 | `index.md:118`「不改播放器、转码、Range、同步传输协议与账号安全」 |
| 6 | PC 页面视觉与交互重设计、主题换肤 | `index.md:119`「不重做 PC 页面视觉与交互结构」 |
| 7 | 方案 B（先扩字段、层级与人物留到下一期）的任何「不做层级」用例 | `index.md:134-136`（方案 B 未被采用） |
| 8 | 方案 C（接外部 API）的任何外部请求用例 | `index.md:138-140`（方案 C 未被采用） |
| 9 | `ip_writer` / `ip_producer` 等编剧 / 制片关系 | `index.md:20`「`ip_edge.relation` 暂不扩编剧 / 制片，文档明写本期不做」 |
| 10 | 单集 `still` / `backdrop` 字段与列 | `index.md:21`「B（未采用）：另加 `still` / `backdrop` 字段与列」 |
| 11 | `ip_extra` 扩展表方案 | `index.md:19`「B（未采用）：新建 `ip_extra` 扩展表保存」 |
| 12 | 逐集抓取的产品决策（是否下一份 PRD） | `index.md:241`「逐集抓取…是否作为下一份 PRD 启动…等本 PRD 实现完成后由用户决定」 |

---

## 5 覆盖账

### 5.1 计数与算式

| 项 | 数 | 算式 / 取数 |
|---|---|---|
| TC 总数 | 64 | `(Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\testcase.md -Pattern '^#### TC-').Count` |
| 正例 | 22 | V-1 1、V-2 2、V-3 3、V-4 3、V-5 3、V-6 2、V-7 2、V-8 2、V-9 2、V-10 2 |
| 负例 | 20 | V-1 2、V-2 2、V-3 2、V-4 2、V-5 3、V-6 2、V-7 2、V-8 2、V-9 2、V-10 1 |
| 边界 | 22 | V-1 2、V-2 2、V-3 3、V-4 3、V-5 2、V-6 2、V-7 2、V-8 2、V-9 2、V-10 2 |
| 负例 + 边界 | 42 | 20 + 22 = 42 ≥ 22（正例）✔ |
| R 总数 | 41 | `(Select-String -Path .\docs\prds\20261225094535-ip-model-alignment\testcase.md -Pattern '^\| R-\d+ \|').Count` |
| V 行数 | 10 | 逐行对应 `index.md:198-207` |
| 直引 / 派生 | 43 / 21 | 43 + 21 = 64；直引含 1 条人工（TC-048），派生含 2 条人工（TC-045、TC-059） |
| 人工判项 | 3 | TC-045、TC-048、TC-059（清单见 §5.3） |
| 突变用例 | 5 | TC-008（步骤 4）、TC-018（步骤 4）、TC-032、TC-038、TC-056 |

### 5.2 逐 V 计数（负例 + 边界 ≥ 正例 逐 V 成立）

> 说明：本表首列 `V` 是**计数键**，覆盖表在 §2；因此全文 `^\| V-\d+ \|` 会命中 20 行（§2 覆盖表 10 行 + 本表 10 行），属正常，不是重复。

| V | 正例 | 负例 | 边界 | 负+边 | 是否 ≥ 正 |
|---|---|---|---|---|---|
| V-1 | 1 | 2 | 2 | 4 | ✔ |
| V-2 | 2 | 2 | 2 | 4 | ✔ |
| V-3 | 3 | 2 | 3 | 5 | ✔ |
| V-4 | 3 | 2 | 3 | 5 | ✔ |
| V-5 | 3 | 3 | 2 | 5 | ✔ |
| V-6 | 2 | 2 | 2 | 4 | ✔ |
| V-7 | 2 | 2 | 2 | 4 | ✔ |
| V-8 | 2 | 2 | 2 | 4 | ✔ |
| V-9 | 2 | 2 | 2 | 4 | ✔ |
| V-10 | 2 | 1 | 2 | 3 | ✔ |
| 合计 | 22 | 20 | 22 | 42 | ✔ |

### 5.3 人工判项清单（谁看、看什么、留什么证据）

| TC | 谁看 | 看什么 | 留什么证据 |
|---|---|---|---|
| TC-045 | 测试负责人 + 前端联调人 | 同步页在拉取前识别 `meta.schemaVersion` 高于本机支持版本时给出「需升级 App」提示 | 截图 `docs/prds/20261225094535-ip-model-alignment/evidence/sync-upgrade-hint.png` + 控制台文本（提示文案含「升级」） |
| TC-048 | Android 负责人 | 详情页「本集信息」区依次有简介、年份、导演、演员、角色；简介默认 3 行折叠并有「展开」 | 截图 `docs/prds/20261225094535-ip-model-alignment/evidence/videoDetail-episode-info.png`（五行可见） |
| TC-059 | spec 作者 + PC 负责人 | `spec.md` 是否写明唯一权威表与另一表角色（「写入口只有一个」） | `spec.md` 对应章节行号引用 + 交付说明原文 |

### 5.4 判别力（突变清单）

| TC | 注入的缺陷 | 期望 |
|---|---|---|
| TC-008 | v4 段临时删掉 `overview` 列 | 必红（`column set exact`） |
| TC-018 | `bindAll` 对已存在绑定也重算 id | 必红（`old id untouched`） |
| TC-032 | 关系写入去掉 `ON CONFLICT` | 必红（`no duplicate cast rows`） |
| TC-038 | `SHARD_SCHEMA_VERSION` 回退 `'1'` / `ip_edge` 回退 `[]` | 必红（`schemaVersion 2` / `ip_edge length`） |
| TC-056 | 丢弃「旧文件保护」分支 | 必红（`bound ip id kept` / `old id untouched`） |

### 5.5 盲点雷达（本席主动找出的被忽视场景）

| # | 盲点 | 落在哪条 TC / §6 |
|---|---|---|
| 1 | 旧 `movie` 行与新 `episode` 节点并存时如何归档（Q-8 与 Q-9 未说） | §6 P-9、TC-018、TC-056 |
| 2 | 8 MB 分桶只分发 `ip_node / material / material_binding`，新数组落不进桶 | TC-040 |
| 3 | 季号在 `scoreMatch` 里需与集号同时命中才给 0.2，`Season` 目标永远拿不到这项 | §6 P-5、TC-028 |
| 4 | 既有 P5 合并用例断言「只写 title」，Q-7 后必然冲突 | §6 P-2、TC-063 |
| 5 | `library_ip` 是 `title` 列还是 `zh_name` 列（同构口径） | §6 P-4、TC-006 |
| 6 | 「每片头」里的 `schemaVersion` 到底写在哪个对象 | §6 P-3、TC-036 |
| 7 | 旧版 APK 无法回改，`schemaVersion=2` 的拒绝只能靠 `meta.json` 提前写版本 | §6 P-8、TC-045 |
| 8 | `library_credit` 与 `library_cast_pair` 双权威会写出两套数据 | §6 P-7、TC-009、TC-059 |
| 9 | 关系冲突的记录载体（PRD 说「冲突进待确认」但未给字段） | TC-034 |
| 10 | 旧 `mergeOverride` 记录与新扩展结构（`overview` / `airDate` / 关系）的兼容解析 | TC-035 |
| 11 | `bucketOf` 只认 `id` / `material_id`，`ip_edge` / `cast_pair` 行可能无 `id` | TC-040 |

---

## 6 问题项（与设计源 / 现状的冲突与未定义，交 spec 或开发确认；本席不裁决）

| # | 问题 | 依据锚 | 影响 / 本席建议 |
|---|---|---|---|
| P-1 | PRD 出口 / 判据点名的 `apps/pc/test/identity.test.ts`（`index.md:171`）与 `apps/pc/test/merge.test.ts`（`index.md:173`、`:202`、`:206`）现状**不存在**；对应断言在 `bind.test.ts`（`:33`）与 `crawler-merge.test.ts`（`:62`） | `index.md:171`「`node --test apps/pc/test/db-library.test.ts apps/pc/test/identity.test.ts` exit 0」、`index.md:173`「`node --test apps/pc/test/merge.test.ts apps/pc/test/shards.test.ts` exit 0」、`apps/pc/test/bind.test.ts:33`、`apps/pc/test/crawler-merge.test.ts:62`；本席 Glob `apps/pc/test/*.test.ts` 命中 36 个、无此两文件 | spec 二选一：新建两文件（把 TC-012/015/016/030/031/032 落进去）或改 PRD 出口命令为现有文件；本文命令按 PRD 字面写，执行人可按 spec 换成现有文件，判据不变 |
| P-2 | 既有 P5 用例断言「合并只写 title」，与新 Q-7 冲突 | `apps/pc/test/crawler-merge.test.ts:62`「test('P5 TC-B2-08 merge updates title only', () => {」、`index.md:23`「Q-7 \| 确认后合并写回范围 \| **已裁：A（采用）**」、`index.md:99`「P5 Q-3（`index.md:19`）与 P5.1 Q-4（`index.md:20`）明确把写回限制在 `title` / `year`」 | spec 明确改名或改断言（如 `P5 TC-B2-08b merge writes overview`），并在交付说明记一条；TC-063 已把「改旧用例须留说明」写成判据 |
| P-3 | `schemaVersion` 的「每片头」落点未定：PC 侧现状是 `meta.json` 的字段（`shards.ts:102-109`），Android `importFragment` 的入参是 `(type, version, json)` 且 `json` 顶层只有 `ip` / `materials` | `index.md:158`「`meta.json` 与每片头都写新版本」、`apps/pc/src/main/library/shards.ts:102`「    atomicWriteJson(join(dataDir, 'meta.json'), {」、`apps/android/app/src/main/java/com/keeper/library/ImportService.kt:51`「        val ipRaw = root.opt("ip")」 | spec 定「分片头」= `meta.json` 还是每片 JSON 顶层（建议两处都写）；TC-036 按「两处都写」判，若 spec 只写 `meta.json`，TC-036 本条相应放宽但要写明 |
| P-4 | V-2 的列清单写「`overview` / `air_date` / `num` / `is_character` / `foreign_name` / `poster`**等**」，「等」字使全量不可机判；且「`ip_node` 同构」与「`title` 保持列名」需要给出精确列名串 | `index.md:199`「`library_ip` 含 `overview` / `air_date` / `num` / `is_character` / `foreign_name` / `poster`」、`index.md:128`「`library_ip` 镜像列扩到 `ip_node` 同构（`title` 保持列名，另加 `overview`、`air_date`、`num`、`is_character`、`foreign_name`、`poster` 等）」、`apps/pc/src/main/db/migrations/library.ts:21-29` | spec 给出 v4 后 `library_ip` 的精确列名清单；TC-006/TC-008 现按「原 7 列 + 上述 6 列」判，出现额外列不判失败但须在 spec 列明 |
| P-5 | 季号计分：PRD 只说「匹配按基础标题 + 年份 + 季号 + 集号比较」，没说季号单独权重；现状 0.2 需 season 与 episode 同时命中 | `index.md:129`「匹配按「基础标题 + 年份 + 季号 + 集号」比较」、`apps/crawler/src/match/match.ts:39`「  const episode =」 | spec 定季号是否单独计分（含 `Episode` 为空时）；TC-028 现只判「标题 + 年份命中即 ≥ 0.8」，季号权重补上后再加一条夹具 |
| P-6 | V-8 说五类字段（「简介、年份、导演、演员、角色」），设计页写的「本集信息 = 简介 + IP 信息（导演 / 原著 / 演员）」，**原著**在 PRD 五类里没出现 | `index.md:205`「视频详情页夹具包含简介、年份、导演、演员、角色时，「本集信息」五类都有输出」、`docs/prds/20261220220000_Begin/ui/android/pages/videoDetail/index.md:27`「\| Tab 内容 \| 选集 = 该季集列表；本集信息 = 简介 + IP 信息（导演 / 原著 / 演员） \|」 | spec 明确原著算不算必判（本期 `originWork` 未入表）；TC-048 按 PRD 五类判，原著只作人工观察 |
| P-7 | `library_credit` 与 `library_cast_pair` 的主从由 PRD 留给 spec（遗留 1），V-9 未给机判形态 | `index.md:240`「`library_credit` 与新增 `library_cast_pair` 的主从关系需在 spec 阶段确认（本 PRD 只约定不能双权威）」、`index.md:164`「禁止两套数据同时是权威」 | spec 定唯一权威表；TC-009 / TC-059 的 `single authority` 断言按「两表派生一致或只一套」判 |
| P-8 | 「旧版 App 收到 `schemaVersion=2` 拒绝导入」不可自动化（已发布 APK 无法回改；现状 `ImportService` 无版本校验） | `index.md:174`「旧版 App 收到 `schemaVersion=2` 分片应拒绝导入并提示升级，不写半库」、`apps/android/app/src/main/java/com/keeper/library/ImportService.kt:22`「enum class RejectCode { NOT_JSON, MISSING_IP_KEY, MATERIALS_NOT_ARRAY, CONSTRAINT_FAILED }」 | 兜底只能靠 `meta.json` 提前写版本（`index.md:214`）；TC-045 判「PC 写版本 + 当前分支校验 + 人工截图 + 交付说明」 |
| P-9 | 旧文件（此前落 `movie`）在新解析下是否新建 `season` / `episode` 节点未定：Q-8 要建层级、Q-9 不重算旧 id，二者可能让 `movie` 行与 `episode` 新节点并存；PRD §6 风险提到「重建剧集层级」命令但没给判据 | `index.md:24`「旧数据不自动重算 id（见 Q-9）」、`index.md:25`「不重算已有 IP id」、`index.md:213`「新解析仅对新文件或显式「重建剧集层级」命令生效；命令先备份并输出新旧 id 对照，确认后再替换」 | spec 定：旧文件默认不动（本文 TC-018 口径）、重建命令另开 TC（需补一条「命令先备份 + 输出新旧 id 对照」的用例，PRD 未给 V 号，本文不擅自新增 V） |

**正文问题项**：共 9 条（P-1..P-9，非空），故正文不写「全过、无问题」；附录 A 的问题项为空，按约定在附录末写明「全过、无问题」。

---

## 7 自检

### 7.1 本席清单（逐条给判定与原文摘句）

| # | 条目 | 判定 | 原文摘句 / 锚 |
|---|---|---|---|
| 1 | 输入空间核对 | hit | 已核 PRD `index.md:17-26` 的 Q-1..Q-10 与 `index.md:198-207` 的 V-1..V-10；边界输入写成 TC-011 / TC-016 / TC-025 / TC-027 / TC-046 / TC-053（如「`九门.2024.1080p.x264.mkv`」） |
| 2 | 状态与转移核对 | hit | 迁移状态链 TC-006/007/010/011/046；库版本翻转 TC-010（`migrate.ts:94`「        if (version > chain.target) {」）；分片版本翻转 TC-037（`shards.ts:88`「  if (previousHash === hash) {」） |
| 3 | 失败面核对 | hit | 写失败回滚 TC-033（`merge.ts:71`「 * 分片写失败整体 `ROLLBACK`，`dataVersion` 不前移、`title` 不变（S-38、S-39）。」）；未知版本拒绝 TC-044（`index.md:163`「Android 导入遇未知 `schemaVersion` 拒绝并保留旧库，不半片导入」） |
| 4 | 判据来源核对 | hit | 每条 TC 标「直引」或「派生」（总览表第 5 列）；派生项已进 §6（P-3、P-4、P-5、P-9）并写明需开发确认 |
| 5 | 确定性核对 | hit | 时间不依赖真实时钟：合并用 `opts.now` 注入（`merge.ts:82`「  const now = opts.now ?? Date.now()」），分片用 `opts.now`（`shards.ts:106`「      updatedAt: opts.now,」）；轮询 / 超时类未引入 |
| 6 | 回归资产核对 | hit | TC-060（`pnpm check`）、TC-062（parity / installed）、TC-063（旧 TC 名保留）覆盖既有资产；既有断言点名 `apps/pc/test/db-library.test.ts:56`、`apps/android/.../LibrarySchemaTest.kt:85` |
| 7 | 判别力核对 | hit | §5.4 列 5 条突变（TC-008、TC-018、TC-032、TC-038、TC-056），每条写「突变必红、还原必绿」 |
| 8 | 盲点雷达核对 | hit | §5.5 列 11 条（含分桶未分发新数组、季号计分、旧 APK 不可回改、双权威），每条指向 TC 或 §6 |
| 9 | 覆盖账核对 | hit | §1 41 条 R 全被 §2 的 10 行 V 收口；§5.1 计数 22 + 20 + 22 = 64；§5.2 逐 V「负+边 ≥ 正」全 ✔ |
| 10 | 出题分支覆盖核对 | hit | 覆盖非空：§2 V 覆盖表 10 行、§3.0 总览 64 行、§5.1 与 §5.2 覆盖账全非空；本文为 testcase 交付，不含「出题」分支（出题只发 rule 理解度题，本席无该产物） |

### 7.2 校验

- **输出首行非空**：本文件第 1 行是 `# IP 元数据模型对齐与季集人物扩展 — 测试用例（testcase）`（非空）✔
- **测试用例行全在**：64 条 TC 每条含 6 个必填字段（覆盖 / 前置 / 步骤 / 预期 / 判据 / 给开发的建议）✔
- **R 表每行依据锚 ≥ 2 项、跨 ≥ 2 文件**：41 行逐行核对，均含 `index.md` + 设计源或代码路径 ✔
- **V 覆盖表 V-1..V-10 全在**：10 行，首列 `V`，含「折成的 R」列，双向无遗漏 ✔
- **无占位符**：本文件不含 `待填` / `<…填>` / `TODO` / `TBD` ✔
- **未改其他文件**：本席只新建/写入 `docs/prds/20261225094535-ip-model-alignment/testcase.md`，未改 PRD、未改设计源、未改代码与测试 ✔

---

## 附录 A 术语

| 术语 | 中文解释 |
|---|---|
| IP | 作品条目（电影 / 剧集 / 季 / 集 / 短视频 / 音乐 / 专辑 / 有声书等），本仓用 `ip_` 前缀的稳定 id 标识 |
| 终端 IP | 可直接播放的最末级 IP（电影、单集、短视频、歌曲、有声书），带 `content_type` |
| 分组节点 | 只做归类的 IP（剧集 `tvseries`、季 `season`、专辑 `album`），不挂文件、不带 `content_type` |
| `ip_node` | Android 与分片共用的 IP 表，可播 IP 与分组节点同表，用 `kind` 区分 |
| `ip_edge` | 层级与引用边表，`relation` 取值含 `series_season` / `season_episode` / `album_item` / `ip_origin` / `ip_director` / `ip_voicer` |
| `cast_pair` | 出演关系表：角色与演员成对，AI 作品可只有角色、本人出演可只有演员 |
| `ord` | 番位 / 同层排序序号，整数，一般从 1 起 |
| 虚拟第 1 季 | 无季号剧集在数据里落的一个真实 `season` 节点（`num = 1`），本 PRD 采用裁定 A（Q-2） |
| `library_ip` | PC `library.db` 里的 IP 查询镜像表，分片内容是权威，镜像可重建 |
| 分片 | PC 生成并同步给手机的 JSON 数据包（`ipinfo/data/*.json` + `meta.json`） |
| `schemaVersion` | 分片格式版本号，本 PRD 从 `'1'` 升 `'2'` |
| `dataVersion` | 分片内容版本号，只在内容变化时 +1 |
| `fragmentVersion` | Android `library_meta` 里记录的已导入分片版本，用于跳过重复导入 |
| `mergeOverride` | `library_meta` 里记录「人工 / 抓取确认覆盖了哪些字段」的键前缀（`mergeOverride:<ipId>`） |
| `source_url` | 抓取结果的来源地址，用作合并幂等键 |
| `confidence` | 抓取条目的匹配置信度，0–1 实数，≥ 0.8 才算高置信 |
| 突变（变更注入） | 先人为注入缺陷验证用例会红，再还原验证会绿，用来证明用例有判别力 |
| 直引 / 派生 | 判据来源标注：直引 = PRD 明文可机判；派生 = 本席按 PRD 意图补的可机判形态，需开发确认 |
| 五要素 | 本卡要求的 TC 字段：覆盖、前置（前置条件）、步骤、预期、判据（另加「给开发的建议」） |

**附录问题项：全过、无问题。**
