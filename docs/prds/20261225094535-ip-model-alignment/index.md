# IP 元数据模型对齐与季集人物扩展（PRD）

> **状态**：已定稿
> **定稿**：2026-12-25（用户确认 Q-1 至 Q-10 全部采用推荐项 A）
> **创建**：2026-12-25 09:45:35
> **来源**：用户原话「你重新出一个prd……整体要根据我的设计来，如果有逻辑上缺失的你可以按照实际情况进行更改，但是你不能连原来的设计都不知道就开始改，这个点你要记住」；设计源 `docs/prds/20261220220000_Begin`（`types/ip.md`、`servcies/pc/library/index.md`、`servcies/android/library/index.md`、`ui/android/pages/{videoDetail,album}/index.md`、`ui/pc/pages/crawler/index.md`）与已定稿 P3 / P5 / P5.1 / P5.2 / P6
> **适用范围**：仓库 `d:\Seed\video-keeper`（当前分支 `p5-2-renderer-umi-spa`，合入后 master）；`docs/prds/20261220220000_Begin` 的待修订条款，`apps/pc`（library 迁移 / 扫描绑定 / 抓取合并 / 分片 / 页面展示）、`apps/crawler`（配方 schema / normalize / target / match / results）、`apps/android`（Room schema / 导入 / 详情展示），以及 P3 / P5 / P5.1 / P5.2 / P6 文档中的修订指向与 P7 开工前置
> **回答目标**：如何按 Begin 原设计把 IP 元数据、季 / 集层级、导演 / 演员 / 角色、年份 / 简介 / 播出日期真正贯通「抓取 → 合并入库 → ipinfo 分片 → Android 浏览详情」，并让已完成的阶段与后续 P7 口径对齐？
> **不适用**：不改播放内核、转码、Range、同步传输协议、账号安全、安装分发；不引入 TMDB / TVmaze / DeepSeek 等外部数据源作为本期抓取来源；不做真实站点配方入仓；不做 PC 页面视觉重设计

---

## 0 结论摘要（已裁）

| 编号 | 议题 | 裁定 | 前置 / 备注 |
|---|---|---|---|
| Q-1 | 本轮范围，以及历史 PRD 怎么处理 | **已裁：A（采用）**：本 PRD 作为 P3 / P5 / P5.1 / P5.2 / P6 之后的「数据模型对齐」专题，一次覆盖 Begin 类型修订 + 抓取抽取 / 匹配 / 合并 + PC 分片 + Android schema 与展示；历史 PRD 正文不改写，只加「被本 PRD 修订」指向。B（未采用）：只改 Begin 文档与类型，不动代码 | §1 列出四类差距；P7 尚未开工（`roadmap.md:119`），适合在此前一次对齐 |
| Q-2 | 无季剧集与「虚拟第 1 季」 | **已裁：A（采用）**：PC 生成分片时落一个真实的 `season` 节点（`num=1`，id 按 `ip_` + hash(kind + 上级 id + 季号)），正常写 `series_season` / `season_episode`；同步修订 Begin `servcies/android/library/index.md:245` 的「不落 ip_node」。B（未采用）：保留查询层合成，不落 `ip_node`；`Episode` 增加必填 `series`、`season` 改可选，新增 `series_episode` 边，Android 查询时合成虚拟季 | 设计自相矛盾：`Episode.season` 必填（`types/ip.md:195-202`）与「虚拟第 1 季查询层合成、不落 `ip_node`」（`servcies/android/library/index.md:245`）不能同时成立 |
| Q-3 | 年份与简介的字段落点 | **已裁：A（采用）**：`IPBase` 增加可选 `year?: number`、`overview?: string`；PC `library_ip` 增加 `overview TEXT`（`year` 已有）；Android `ip_node` 增加 `year INTEGER`、`overview TEXT`；分片 `schemaVersion` 升 2。B（未采用）：新建 `ip_extra` 扩展表保存 | 三处 UI 都需要它们（`types/ui.md:210-211`、`ui/android/pages/videoDetail/index.md:27`、`:78`、`ui/pc/pages/crawler/index.md:73`），但类与表都没有字段 |
| Q-4 | 出演关系的主配 / 客串 / 番位 | **已裁：A（采用）**：`CastMember` 与 `cast_pair` 增加 `role`（`lead` / `supporting` / `guest` / `cameo` / `self` / `narrator`）与 `ord`（番位，1 起）；`ip_edge.relation` 暂不扩编剧 / 制片，文档明写本期不做。B（未采用）：也扩展 `ip_writer` / `ip_producer` 等职能关系。C：维持现状，只保留演员与角色 | 现状 `CastMember` 只有两个可选字段（`types/ip.md:145-156`），`cast_pair` 只有三列（`servcies/android/library/index.md:91-99`） |
| Q-5 | 单集的播出日期与剧照 | **已裁：A（采用）**：`Episode` 增加 `airDate?: string`（`YYYY-MM-DD`）；单集剧照复用继承的 `poster`；`zhName` 明确定义为单集标题（缺失时展示「第 N 集」）；Android `ip_node` 增加 `air_date TEXT`。B（未采用）：另加 `still` / `backdrop` 字段与列 | 现状 `Episode` 只有 `season` / `num`（`types/ip.md:195-202`），`ip_node` 无相关列（`servcies/android/library/index.md:62-75`） |
| Q-6 | 抓取字段与 `target` 判定 | **已裁：A（采用）**：配方 / normalize 增加 `season`、`episode`、`overview`、`airDate`、`foreignName` 抽取；`targetOf` 改为「显式 `target` 优先；否则能从标题或字段解析出季 / 集标识时判 `Season` / `Episode`，否则剧集判 `TVSeries`、无线索才 `Movie`」；标题带「第 N 季 / Season N」时拆出基础剧名与季号。B（未采用）：只扩字段，不改 auto 判定，`target` 由配方显式写 | 现状 `normalize.ts:13-22` 只认 `episodes > 0 -> TVSeries`，否则 `Movie`；用户最新抓取《权力的游戏 第七季》被判成 `Movie`，季号只留在标题字符串里（§1.3） |
| Q-7 | 确认后合并写回范围 | **已裁：A（采用）**：确认合并同时写 `title` / `year` / `overview` / `foreignName`，并把导演、出演 / 角色、季集关系、年份、简介写入 `library.db` 与分片；延续「低置信度不覆盖已有值、冲突进待确认、同一 `source_url` 幂等」。B（未采用）：字段写入扩到 `overview`，人物与季集关系仍留到下一期 | 推翻 P5 Q-3（`index.md:19`）与 P5.1 Q-4（`index.md:20`）的「只写 title / year」；设计 `servcies/pc/library/index.md:108-118` 与 `ui/pc/pages/crawler/index.md:73` 本就要求合并更多字段 |
| Q-8 | 本地文件是否本轮补齐季 / 集层级 | **已裁：A（采用）**：本轮补：`parseMediaName` 支持 `S01E01`、`E01`、`第N集` 等（先只认无损格式），`bind.ts` 生成 `tvseries` / `season` / `episode` 节点与 `series_season` / `season_episode` 边；旧数据不自动重算 id（见 Q-9）。B（未采用）：本轮只做抓取 / 合并 / 分片，本地扫描层级下期再做 | 现状 `bind.ts:85-92` 只 upsert 终端 IP（有季号就算 episode，无季号就算 movie），从不建 `tvseries` / `season` 分组节点；`identity.ts:60-65` 只识 `SxxExx`，识不出 `九门 E01`；不补这一层，抓到的季信息没有可挂的节点 |
| Q-9 | 存量数据的迁移策略 | **已裁：A（采用）**：仅向前迁移：`library.db` 迁移到 v4、分片 `schemaVersion` 升 2、Android Room 升版；旧行新字段为 `NULL`，不回填历史 `crawl_result`，不重算已有 IP id；通过重新扫描 / 重新抓取自然补齐。B（未采用）：强制重建全部索引与分片，允许 IP id 变化 | PC 迁移链当前 `target: 3`（`apps/pc/src/main/db/migrations/library.ts:65`）；分片 `SHARD_SCHEMA_VERSION = '1'`（`apps/pc/src/main/library/shards.ts:7`）；旧 IP id 已同步到手机（`servcies/pc/library/index.md:37`），不能静默改名 |
| Q-10 | 后续 P7 与遗留步骤如何对齐 | **已裁：A（采用）**：P7 按本 PRD 落地后的最终契约（新 `ip_node` 列、`schemaVersion=2`、分片重建与诊断规则）执行，不重新定义字段；`roadmap.md` 的 P7 前置补「本 PRD 出口通过」。B（未采用）：P7 照原计划开工，不受影响 | `roadmap.md:119` 记 P7「未开」；P7 依赖 P5、P6、P4 的出口，而这三者都受本 PRD 影响 |

一句话结论：不是 Begin 没设计季 / 集 / 人物，而是 P3 / P5 / P5.1 分阶段把数据模型简化成了「`library_ip` 7 列 + 分片 4 列 + 合并只写 title / year」；本 PRD 按 Begin 原设计补齐 IP 公共字段、季集层级、出演关系与抓取合并链路，并把 PC 分片、Android 表和后续 P7 口径一次性对齐。

## 1 事实基线

### 1.1 Begin 设计基线（以原设计为准）

| 项 | 值 | 取数方式 |
|---|---|---|
| IP 公共基类 | `IPBase { id, zhName, foreignName?, poster? }`；只有终端可播放 IP 继承 `PlayableIPBase` 并带 `contentType` | `types/ip.md:63-72`「`interface IPBase {`」；`:80-83`「`interface PlayableIPBase extends IPBase {`」 |
| 视频 IP 字段 | `VideoIP` 持有 `directors?`、`cast?`、`tags`、`originWork?` | `types/ip.md:90-101`「`interface VideoIP extends PlayableIPBase {`」 |
| 出演关系 | `CastMember { character?, actor? }`，至少填一个，靠注释约束；`Person { isACharacter }` | `types/ip.md:139-156`「`interface CastMember {`」 |
| 剧集 / 季 / 集 | `TVSeries` 有导演、出演、原著；`Season { num: number; series?: TVSeries }`；`Episode extends VideoIP { season: Season; num: number; contentType: "episode" }` | `types/ip.md:171-202`「`interface Episode extends VideoIP {`」 |
| Android `ip_node` 表 | `id / kind / content_type / zh_name / foreign_name / poster / num / is_character / created_at / updated_at`，`kind` 覆盖 `movie / episode / shortVideo / music / audiobook / tvseries / season / album / origin / person` | `servcies/android/library/index.md:62-75`「`CREATE TABLE ip_node (`」 |
| 层级与人员引用 | `ip_edge` 一张边表覆盖 `series_season / season_episode / album_item / ip_origin / ip_director / ip_voicer`，带 `ord`；`cast_pair` 有 `ip_id / character_id / actor_id` 并用 `CHECK` 约束至少填一个 | `servcies/android/library/index.md:80-99`「`CREATE TABLE ip_edge (`」 |
| 剧集粒度 | 列表与搜索每季一条，`Season.num` 进标题；无季合成虚拟第 1 季 | `servcies/android/library/index.md:50`「**季**：列表与搜索每季一条，`Season.num` 进标题；无季合成虚拟第 1 季」 |
| 虚拟季位置 | 虚拟第 1 季在查询层合成，不落 `ip_node` | `servcies/android/library/index.md:245`「季的「虚拟第 1 季」在查询层合成，不落 `ip_node`」 |
| 季字段继承 | 季自身没有人物时从所属 `TVSeries` 取；两者都没有该行不渲染 | `ui/android/pages/album/index.md:84`「季（Season）身上没有这些字段，就取所属的 `TVSeries`」 |
| 本集信息页 | 「本集信息」= 简介 + IP 信息（导演 / 原著 / 演员）；简介 3 行折叠；副行含年份 / 时长 / 规格 | `ui/android/pages/videoDetail/index.md:27`「本集信息 = 简介 + IP 信息（导演 / 原著 / 演员）」；`:78`「简介：默认 3 行折叠」；`:25`「标题、副行（年份 · 时长 · 规格）」 |
| PC 库表定位 | `library_ip` 是分片内容的查询镜像，只有 7 列（`id / kind / content_type / title / year / shard / updated_at`）；分片才是完整数据 | `servcies/pc/library/index.md:153-162`「`-- IP 索引：分片内容的查询镜像，重建分片时同步刷新`」 |
| IP 身份规则 | 终端 IP：`ip_` + hash(`kind` + 规范化标题 + 年份 + 季集号)；分组节点：`ip_` + hash(`kind` + 上级 id + 序号 / 名称)，季用剧 id + 季号 | `servcies/pc/library/index.md:37-38`「电影用片名+年份；集用剧名+季+集」 |
| 抓取合并规则 | 只消费 `confirmed`；匹配顺序 `source_url` 已存在 → 跳过，路径精确 → hash 相同 → 标题 + 年份 + 季集号；低置信度不覆盖已有值，冲突进待确认 | `servcies/pc/library/index.md:108-118`「低置信度不覆盖已有值；冲突写进待确认」 |
| 抓取确认弹窗 | 与本地元数据冲突时写明「会覆盖 标题 / 年份 / 简介」的具体字段 | `ui/pc/pages/crawler/index.md:73`「会覆盖 标题 / 年份 / 简介」 |
| 分片内容契约 | 分片字段与手机表同构、snake_case：`ip_node / ip_edge / cast_pair / tag / material / material_binding` | `servcies/pc/library/index.md:101`「`ip_node` / `ip_edge` / `cast_pair` / `tag` / `material` / `material_binding`」 |

### 1.2 当前实现与 Begin 的差距（实测）

| 项 | 值 | 取数方式 |
|---|---|---|
| PC `library_ip` 列 | 与 Begin PC 设计一致仍为 7 列（无 `overview`），另有 `library_person` / `library_credit` 表已迁移到 v3，但抓取合并未写入 | `apps/pc/src/main/db/migrations/library.ts:21-29`「`CREATE TABLE IF NOT EXISTS library_ip (`」；`:45-61`「`CREATE TABLE IF NOT EXISTS library_person (`」；`:65`「`target: 3,`」 |
| 分片节点内容 | 只查询 `id, kind, title, year` 四列；`ip_edge / cast_pair / tag` 固定返回空数组 | `apps/pc/src/main/library/shards.ts:7`「`export const SHARD_SCHEMA_VERSION = '1'`」；`:44`「`SELECT id, kind, title, year FROM library_ip ORDER BY id`」；`:58`「`return { ip_node: ipNode, ip_edge: [], cast_pair: [], tag: [], material, material_binding: binding }`」 |
| 抓取合并写回 | `MergeItem` 只有 `title` / `year`；`UPDATE` 只写 `title`、`year`、`updated_at` | `apps/pc/src/main/library/merge.ts:8-14`「`export interface MergeItem {`」；`:85`「`UPDATE library_ip SET title = ?, year = ?, updated_at = ? WHERE id = ?`」 |
| 本地扫描绑定 | 只按文件算终端 IP 并 upsert，不建 `tvseries` / `season` 分组节点，也不写层级边；文件名只认 `SxxExx` | `apps/pc/src/main/library/bind.ts:85-92`「`const id = computeIpId({`」；`apps/pc/src/main/library/identity.ts:60-65`「`const ep = base.match(/[Ss](\\d{1,2})[Ee](\\d{1,3})/)`」 |
| 抓取归一化 | `NormalizedRecipe` 只有 `title / year / episodes / characters / directors / cast`；`targetOf` 只按 `episodes > 0` 判剧集，否则电影 | `apps/crawler/src/recipe/normalize.ts:3-10`「`export interface NormalizedRecipe {`」；`:13-22`「`export function targetOf(`」 |
| Android `ip_node` | 与 Begin 设计同构，字段到 `is_character` 为止，没有 `year` / `overview` / `air_date` | `apps/android/app/src/main/java/com/keeper/library/db/IpNodeEntity.kt:17-28`「`data class IpNodeEntity(`」 |
| Android `cast_pair` | 只有 `character_id` / `actor_id`，没有 `role` / `ord` | `apps/android/app/src/main/java/com/keeper/library/db/CastPairEntity.kt:13-17`「`data class CastPairEntity(`」 |
| P5 裁定的写回范围 | P5 Q-3 选 A：只覆盖 `library_ip` 现有 `title` / `year`，简介 / 海报留 v2 | `docs/prds/20261224080625-p5-crawler-subtitle/index.md:19`「Q-3 | 确认后写回 ipinfo 的字段范围 | A：**只覆盖 `library_ip` 现有列**（`title` / `year`）」 |
| P5.1 裁定的写回范围 | P5.1 Q-4 选 A：沿用 P5，人物关系入库留 P5.2，`addCredit` 已存在但未接 | `docs/prds/20261224123941-p5-1-crawler-render/index.md:20`「Q-4 | 本轮合并写回范围 | **A：沿用 P5 的 Q-3，只写 title/year**」 |

### 1.3 用户最新抓取样本（实测）

命令：

```powershell
node -e "const {DatabaseSync}=require('node:sqlite'); const {homedir}=require('node:os'); const {join}=require('node:path'); const db=new DatabaseSync(join(homedir(),'.video-keeper','crawler.db')); const p=db.prepare('SELECT payload_json,confidence,match_status FROM crawl_result ORDER BY created_at DESC LIMIT 1').get(); const o=JSON.parse(p.payload_json); console.log(JSON.stringify({title:o.title,year:o.year,episodes:o.episodes,target:o.target,directors:o.directors.length,cast:o.cast.length,characters:o.characters,confidence:p.confidence,match_status:p.match_status}))"
```

输出：

```text
{"title":"权力的游戏 第七季 Game of Thrones Season 7","year":2017,"episodes":null,"target":"Movie","directors":4,"cast":5,"characters":{"艾米莉亚·克拉克":"","基特·哈灵顿":"","彼特·丁拉基":"","苏菲·特纳":"","麦茜·威廉姆斯":""},"confidence":null,"match_status":"pending"}
```

- 豆瓣确实有「季」概念，且季名出现在条目标题中（「第七季 / Season 7」）；但系统没有 `season` 字段，季只作为标题文字存在，`target` 仍被判为 `Movie`。
- `characters` 的键是演员名、值是空串；现有示例配方未配角色取值，归一化走 `characters[actor] = characterNames[i] ?? ''`（`apps/crawler/src/recipe/normalize.ts:106-111`）。
- 结果 `confidence = null`、`match_status = pending`：本地库没有对得上的作品，标题匹配命中数为 0，`judgeMatch` 不计算分数（`apps/crawler/src/match/match.ts:60-74`）。

### 1.4 背景与根因

1. 用户先后抓了《九门》和《权力的游戏 第七季》，都卡在「待确认」且置信度为空；原因是本地作品的标题带集数后缀或分季标题，与豆瓣条目标题无法精确匹配。更深一层是要材料都没落库：数据模型设计有季 / 集 / 人物，但 P3 到 P6 的实现把每一层都裁窄了。
2. `servcies/pc/library/index.md:153` 早已写明 `library_ip` 只是分片查询镜像，所以 PC 侧只有 7 列本身不违背设计；真正的问题在生成 `ipinfo` 分片时 `ip_edge / cast_pair / tag` 是空数组（`apps/pc/src/main/library/shards.ts:58`），抓取归一化与合并也没有把季 / 集 / 简介 / 人物写进去。
3. 另一个根因是 Begin 本身有 4 处逻辑缺口（§1.5），P3–P6 没有裁定就按现状实现了，导致「设计有类、实现无字段」。本 PRD 先补设计缺口并记录裁定，再改实现。

### 1.5 上游一致性核对

与设计源逐条比对，发现 6 处冲突或未定义，前 5 处对应 §0，第 6 处为历史决策冲突：

1. **季必填 vs 虚拟季不落库**：`types/ip.md:195-202` 要求 `Episode.season` 必填，`servcies/android/library/index.md:245` 写「虚拟第 1 季在查询层合成，不落 `ip_node`」。两者不能同时成立，落 Q-2。
2. **年份 / 简介无实体字段**：`types/ip.md:63-72` 的 `IPBase` 没有 `year` / `overview`，`servcies/android/library/index.md:62-75` 的 `ip_node` 也没有；但 `types/ui.md:210-211`、`ui/android/pages/videoDetail/index.md:27`、`:78`、`ui/pc/pages/crawler/index.md:73` 都要求展示或覆盖它们。落 Q-3。
3. **出演关系缺角色定位**：`types/ip.md:145-156` 与 `servcies/android/library/index.md:91-99` 只有演员 / 角色两列，没有主演 / 配角 / 客串 / 番位。落 Q-4。
4. **单集缺播出日期 / 剧照**：`Episode` 只有 `season` / `num`（`types/ip.md:195-202`），`ip_node` 无对应列。落 Q-5。
5. **抓取字段与 auto 判定**：`NormalizedRecipe` 没有 `season` / `episode` / `overview` / `airDate`；`targetOf` 只认 `episodes > 0`，无法处理豆瓣带「第 N 季」的剧集页。落 Q-6。
6. **历史 PRD 有意简化**：P5 Q-3（`index.md:19`）与 P5.1 Q-4（`index.md:20`）明确把写回限制在 `title` / `year`、人物入库留后；本 PRD 选 A 则覆盖这两条裁定，已在 Q-7 与 §7 记录。

## 2 目标与非目标

**目标**

1. Begin 文档的 4 处缺口按 §0 裁定回写，形成唯一的新基线；P3 / P5 / P5.1 / P5.2 / P6 文档各自留下「被本 PRD 修订」的指向，后续 P7 开工前引用新基线。
2. 抓取端可产出并保存结构化字段：`title`（基础剧名）/ `foreignName` / `year` / `season` / `episode` / `overview` / `airDate` / `episodes` / `directors` / `cast`（含 `character`）/ `characters` / `target`；以《权力的游戏 第七季》为样本时，`season = 7`、`target` 不再落到 `Movie`，`characters` 有值则写入 `cast[].character`，没值就留空不编造。
3. 本地资源扫描可生成 `tvseries` / `season` / `episode` 节点与 `series_season` / `season_episode` 边；`S01E01`、`E01`、`第N集` 按 Q-8 规则识别，识别不到就保持现状不猜。
4. 抓取确认合并后，`library.db` 与 `ipinfo` 分片都包含 `ip_node` 扩展列、真实 `ip_edge`、带 `role` / `ord` 的 `cast_pair` 与 `tag`；分片 `schemaVersion` 为 2，`dataVersion` 只随内容变化递增。
5. Android 升级 Room schema 后能导入新版分片并展示：视频详情「本集信息」能显示简介、年份、导演、演员与角色；季页 / 专辑页按季聚合，无季剧集按 Q-2 裁定显示第 1 季；季自身无人物时按 `ui/android/pages/album/index.md:84` 从 `TVSeries` 取。
6. 既有能力不回归：`pnpm check` 末行 `check 全部通过`，PC / crawler 测试与 Android JVM 单测全绿，PC 页面 parity 锚点与安装版冒烟不回退。

**非目标**

- 不接 TMDB / TVmaze / DeepSeek 等外部数据源（假设：本期只修已有配方抓取结果的落库与展示，外部源与 AI 补充另立 PRD）。
- 不做「列表页 → 逐集详情页」的批量分集抓取与每集各自导演 / 演员的采集调度（假设：本期把季级人物与每集数据模型 / 写入 / 展示通道打通；逐集抓取需要新的任务编排，另开 PRD 或后续批次）。
- 不做图片下载与落盘（假设：`poster` 可先存原 URL 或空，抓图归后续）。
- 不做真实站点配方入仓（沿用 P5 Q-5 与 P5.1 Q-5）。
- 不改播放器、转码、Range、同步传输协议与账号安全。
- 不重做 PC 页面视觉与交互结构；Umi Max 迁移后的 parity 锚点与主题不变，只补字段展示。

## 3 技术方案

### 3.1 方案 A：全链路一次对齐（推荐）

按「设计文档修订 → 数据契约 → 抓取 → 合并 / 分片 → Android」一次做完：

- **设计文档**：修订 `types/ip.md`（`IPBase` 加 `year?` / `overview?`；`CastMember` 加 `role?` / `ord?`；`Episode` 加 `airDate?`、明确 `zhName` 为单集标题；按 Q-2 统一季 / 集关系），修订 `servcies/android/library/index.md`（`ip_node` 加 `year` / `overview` / `air_date`，`cast_pair` 加 `role` / `ord`，虚拟季落点按 Q-2），修订 `servcies/pc/library/index.md` 的合并字段表与 PC 侧数据表说明，修订 `ui/pc/pages/crawler/index.md` 的覆盖字段列表，并在 `ui/android/pages/{videoDetail,album}/index.md` 补字段落点。
- **PC 数据层**：`library_ip` 镜像列扩到 `ip_node` 同构（`title` 保持列名，另加 `overview`、`air_date`、`num`、`is_character`、`foreign_name`、`poster` 等），新增 `library_edge`、`library_cast_pair`、`library_tag`、`library_ip_tag`（同构于分片表），`library_person` / `library_credit` 继续作为人物索引或并入 `library_cast_pair`（二选一在 spec 阶段定，推荐保留 `library_credit` 作为导演 / 演员 / 角色关系并补 `character_name` / `role` / `ord`）；`bind.ts` 增加分组节点与边生成；`shards.ts` 查询全量表输出。
- **抓取端**：配方 schema 字段名不变（`fields` 是自由键），只加归一化白名单与默认值；`normalizeRecipe` 增加 `season` / `episode` / `overview` / `airDate` / `foreignName`；`targetOf` 按 Q-6 扩展；`characters` 按现有 scopeList / 同序配对逻辑填 `cast[].character`；匹配按「基础标题 + 年份 + 季号 + 集号」比较，仍保持「唯一命中才计算 confidence、≥0.8 才算 matched」不放松。
- **确认合并**：`mergeConfirmed` 接受完整 payload；写 `library_ip` 扩展列、写 `library_credit` / `library_cast_pair`（导演、演员、角色、编剧若启用）、写 `library_edge`（`season_episode` 等）；覆盖保护沿用 `mergeOverride:*` 并把 `overview` / `airDate` / 关系纳入覆盖记录；同一 `source_url` 幂等。
- **Android**：Room 数据库版本 +1，实体加字段（`IpNodeEntity` 加 `year` / `overview` / `air_date`，`CastPairEntity` 加 `role` / `ord`），`ImportService` 解析与 `library_meta.schemaVersion` 校验；DAO 与详情页读取新字段；`LibraryDetailTest` / `LibrarySchemaTest` 补断言。
- **取舍**：改动面跨 PC / crawler / Android 三端，一次性迁移与测试成本高；换来只升一次 `schemaVersion` / Room 版本，避免先写一版 `overview` 再改一版季集人物造成两次迁移。

### 3.2 方案 B：先扩字段、层级与人物留到下一期

只做 `overview` / `year` / `airDate` 三个字段与抓取合并，不做 `tvseries` / `season` / 人物关系 / 分片真实数组。改动小、回归面窄，但《权力的游戏 第七季》仍然只能把季名留在标题里，本地文件仍生成不了季节点，Android 本集信息仍没有导演 / 演员；下一期还要再升一次 Room 与分片版本。与用户「整体按 Begin 设计对齐」的目标不符，建议不采用。

### 3.3 方案 C：接外部元数据 API 补全

用 TMDB / TVmaze 按标题查季集与每集演职员，再用 DeepSeek 补中文角色名。能最快拿到每集数据，但与现有「用户配方抓取」链路是两套系统，且引入 API key、网络依赖与中文覆盖率问题；本期不采用，最多作为下一期独立 PRD 的补充通道。

**推荐**：方案 A。理由是 Begin 的类、表、分片与页面本就按完整模型设计，当前痛点全部来自中途裁剪；一次对齐能让后续 P7 与逐集抓取站在同一数据模型上。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| IP 类、继承、字段与季 / 集关系 | `docs/prds/20261220220000_Begin/types/ip.md` 全文（IPBase 至 Audiobook） |
| PC 身份规则、分片契约、抓取合并规则、表结构 | `docs/prds/20261220220000_Begin/servcies/pc/library/index.md` 第二、六、七、九、9.1 节 |
| Android 查询口径、`ip_node` / `ip_edge` / `cast_pair` 表结构与查询走法 | `docs/prds/20261220220000_Begin/servcies/android/library/index.md` 2.1、三、3.1、四节 |
| 单集详情「本集信息」、季字段继承规则 | `docs/prds/20261220220000_Begin/ui/android/pages/videoDetail/index.md` 第二、三节；`ui/android/pages/album/index.md` 字段来源段（`:84`） |
| 抓取确认弹窗的覆盖字段与抽屉内容 | `docs/prds/20261220220000_Begin/ui/pc/pages/crawler/index.md` 第四节 |

### 3.4 关键实现约束（拟）

| 约束 | 依据 |
|---|---|
| 分片 `schemaVersion` 从 `'1'` 升 `'2'`，`meta.json` 与每片头都写新版本；`dataVersion` 只在分片内容变化时 +1 | 现行 `apps/pc/src/main/library/shards.ts:7`、`:81-100` |
| 旧 IP id 不重算；分组节点 id 按 `ip_` + hash(kind + 上级 id + 序号 / 名称) 生成；虚拟季也遵守同一规则 | `servcies/pc/library/index.md:37-38` |
| 抓取结果无字段时留空（`null` / `[]`），不得用模型猜、不得继承旧行为把标题整串塞进剧名 | 用户强调「逻辑缺失按实际改、不能不了解原设计就改」；`types/ip.md:45` 原创至多一个原著等规则同源 |
| 低置信度不覆盖已有值、冲突进待确认；人工确认覆盖要写进 `mergeOverride` | `servcies/pc/library/index.md:112`；`apps/pc/src/main/library/merge.ts:4-5` |
| 分片仍按 8 MB 分桶、整片原子写；不改变 P4 同步协议与 manifest 结构 | `servcies/pc/library/index.md:96-104` |
| Android 导入遇未知 `schemaVersion` 拒绝并保留旧库，不半片导入 | `servcies/android/library/index.md:264` |
| 历史 `library_person` / `library_credit` 与新增 `library_cast_pair` 二选一或在 spec 定清主从，禁止两套数据同时是权威 | 本次实测 `apps/pc/src/main/db/migrations/library.ts:45-61` 已有两表但未接写入 |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | 用户裁定 Q-1 至 Q-10；按裁定回写 Begin 文档与本 PRD 状态；在 P3 / P5 / P5.1 / P5.2 / P6 文档顶部加「被本 PRD 修订」指向 | 本 PRD 状态改为已定稿、Q 全部有裁定；模板占位符残留 0 处；P3/P5/P5.1/P5.2/P6 五份文档都能搜到本 PRD 目录名 | 文档变更单独提交，`git revert` 即可 |
| B1 | PC 数据层：`library.db` 迁移 v4（扩展列 + 同构表）；`parseMediaName` / `bind.ts` 生成 `tvseries` / `season` / `episode` 与边；保留旧 IP id；单测覆盖 `九门 E01`、`S01E01`、无季虚拟季 | `node --test apps/pc/test/db-library.test.ts apps/pc/test/identity.test.ts` exit 0；迁移后 `PRAGMA table_info` 含新列、`library_edge` 等表存在 | 迁移向前、不回退；保留迁移前 `library.db` 备份（沿用 P3 备份策略）；代码 `git revert` 后旧库缺新列时由迁移探测跳过 |
| B2 | 抓取端：`normalize.ts` 增字段与标题季号拆分；`targetOf` 扩展；`characters` 写进 `cast[].character`；匹配支持基础标题 + 年份 + 季集号；干跑样本可见新字段 | `pnpm --filter @keeper/crawler test` exit 0；`《权力的游戏 第七季》` 夹具归一化输出 `season=7`、`target=Season`、`cast[].character` 有值 | crawler 只改归一化与匹配，配方 JSON 不变；可回退旧归一化 |
| B3 | PC 合并与分片：`MergeItem` 扩字段、`mergeConfirmed` 写扩展列与关系、`collectShardPayload` 输出真实 `ip_edge / cast_pair / tag`、`schemaVersion=2`、`dataVersion` 行为测试 | `node --test apps/pc/test/merge.test.ts apps/pc/test/shards.test.ts` exit 0；生成分片 JSON 含 `schemaVersion: "2"`、非空 `ip_edge` / `cast_pair` | 分片原子写保留旧分片；新版本内容在未确认前不 bump；代码回滚后由 `schemaVersion=1` 旧产物继续可用 |
| B4 | Android：Room 版本 +1 与迁移；`IpNodeEntity` / `CastPairEntity` 扩字段；`ImportService` 校验 `schemaVersion` 与解析新字段；详情 / 季页展示与回退规则 | `cd apps\android; .\gradlew.bat testDebugUnitTest` → `BUILD SUCCESSFUL`；`LibrarySchemaTest` 断言新列与 `role` / `ord`；详情夹具断言本集信息五类字段 | Room 迁移只向前；旧版 App 收到 `schemaVersion=2` 分片应拒绝导入并提示升级，不写半库 |
| B5 | 跨阶段收尾：P3 / P5 / P5.1 / P5.2 / P6 的回归与文档修订指向；`roadmap.md` 补本 PRD 与 P7 前置；PC parity / E2E / 安装版冒烟；输出交付签名 | `pnpm check` 末行 `check 全部通过`；PC / web / crawler / Android 测试全绿；`rg -l "20261225094535-ip-model-alignment" docs/prds` 命中 5 个原 PRD 目录 | 文档回退无副作用；代码按批次各自 revert |

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| 1 | Begin 设计条款修订与历史 PRD 修订指向 | V-1 | B0 |
| 2 | PC `library.db` v4：扩展列与 `library_edge` / `library_cast_pair` / `tag` 表 | V-2 | B1 |
| 3 | 本地文件命名解析与 `TVSeries` / `Season` / `Episode` 层级生成 | V-3 | B1 |
| 4 | 抓取字段抽取（季 / 集 / 简介 / 播出日期 / 外文名 / 角色）与 `target` 判定 | V-4 | B2 |
| 5 | 抓取匹配（标题 + 年份 + 季集）与确认合并（字段 + 人物 / 角色 / 边） | V-5 | B3 |
| 6 | `ipinfo` 分片：新 `ip_node` 列、真实 `ip_edge` / `cast_pair` / `tag`、`schemaVersion=2` | V-6 | B3 |
| 7 | Android Room 迁移与分片导入兼容 | V-7 | B4 |
| 8 | Android 详情 / 季页展示新字段与继承回退 | V-8 | B4 |
| 9 | 存量数据兼容：旧库升级、不重算旧 IP id、重复确认幂等、缺字段不编造 | V-9 | B3/B4 |
| 10 | 跨阶段回归与 P7 前置对齐 | V-10 | B5 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | 本 PRD 无占位符且 Q 全部已裁；5 个原 PRD 含修订指向 | `Select-String -Path docs\prds\20261225094535-ip-model-alignment\index.md -Pattern '<[^>]*填'` → 0 行；`(rg -l "20261225094535-ip-model-alignment" docs/prds/20261223205731-p3-library-local-playback docs/prds/20261224080625-p5-crawler-subtitle docs/prds/20261224123941-p5-1-crawler-render docs/prds/20261224193911-p5-2-pc-renderer-umi-spa docs/prds/20261224070147-p6-android-playback-browse | Measure-Object -Line).Lines` → `5` |
| V-2 | `library.db` 迁移从 v3 到 v4 后，`library_ip` 含 `overview` / `air_date` / `num` / `is_character` / `foreign_name` / `poster`，且存在 `library_edge` / `library_cast_pair` / `library_tag` / `library_ip_tag`；空库与旧库（v3）都能迁 | `node --test apps/pc/test/db-library.test.ts` exit 0 且输出含 `migration v4` 断言；旧库夹具迁移后 `PRAGMA table_info(library_ip)` 含 `overview` |
| V-3 | `S01E01`、`九门 E01`、`九门 第1集` 归一化为同一剧名 + 季 + 集（按 Q-8 规则）；绑定后生成 `tvseries` / `season` / `episode` 节点与两条边；无季剧集按 Q-2 生成虚拟第 1 季；旧文件不重算旧 IP id | `node --test apps/pc/test/identity.test.ts apps/pc/test/bind.test.ts` exit 0；夹具查询结果含 `kind='tvseries'`、`kind='season'`、`relation='series_season'`、`relation='season_episode'` |
| V-4 | 用《权力的游戏 第七季》抓取夹具跑 `normalizeRecipe`：`season=7`、`episodes=null`、`target=Season`、`foreignName` 含 `Game of Thrones`、`directors` / `cast` 保留、`cast[].character` 按夹具取值或空串；无季剧集夹具 `target=TVSeries`；电影夹具 `target=Movie` | `pnpm --filter @keeper/crawler test` exit 0；`rg "season=7\\|target.*Season" apps/crawler/test` 命中新增夹具断言文件 |
| V-5 | `mergeConfirmed` 后：`library_ip` 写 `title/year/overview/air_date` 等；`library_credit` 或 `library_cast_pair` 含导演、演员、角色与 `role` / `ord`；`library_edge` 含季集关系；低置信度结果不覆盖已有值；同一 `source_url` 二次确认不重复写 | `node --test apps/pc/test/merge.test.ts apps/crawler/test/match.test.ts` exit 0；新增断言覆盖 `overview` 与 `cast_pair` 行数 `> 0` |
| V-6 | 分片产物 `meta.json` 与分片头 `schemaVersion == "2"`；`library.json`（或分桶）内 `ip_node` 含新列，`ip_edge` / `cast_pair` / `tag` 不再固定为空数组；内容未变时 `dataVersion` 不涨 | `node --test apps/pc/test/shards.test.ts` exit 0；断言 `schemaVersion === '2'`、夹具载荷 `ip_edge.length > 0`、`cast_pair.length > 0` |
| V-7 | Android Room 从上一版升级后 `ip_node` 含 `year` / `overview` / `air_date`，`cast_pair` 含 `role` / `ord`；导入 `schemaVersion=2` 分片成功，遇到未知版本返回失败且不写半库 | `cd apps\android; .\gradlew.bat testDebugUnitTest` → `BUILD SUCCESSFUL`；`LibrarySchemaTest` 断言列清单含 `overview`、`role`、`ord` |
| V-8 | 视频详情页夹具包含简介、年份、导演、演员、角色时，「本集信息」五类都有输出；季页无人物时回退 `TVSeries` 人物；无季剧集显示虚拟第 1 季；两者都无则不渲染该行 | `cd apps\android; .\gradlew.bat testDebugUnitTest --tests "*LibraryDetailTest*"` → `BUILD SUCCESSFUL`；断言五项字段与回退分支 |
| V-9 | 用 v3 `library.db` 夹具升级后，已绑定物料仍保留原 `ip_id`；重复确认同一 `source_url` 不新增人物 / 出演行；抓取缺字段时 `overview` / `airDate` 为 `NULL` 而非空串或猜测值 | `node --test apps/pc/test/db-repair.test.ts apps/pc/test/merge.test.ts` exit 0；断言旧行 id 全等、新列为 `null` |
| V-10 | 全仓门禁与跨阶段回归通过；`roadmap.md` 含本 PRD 与 P7 前置；安装版与 PC parity 不回归 | `pnpm check` 末行 `check 全部通过`；`rg "20261225094535-ip-model-alignment" docs/prds/roadmap.md` 至少 1 行；`pnpm --filter @keeper/pc-web test:parity` → `missing=0`；`pnpm --filter @keeper/pc-web e2e:installed` → 2 passed |

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| 修改文件名解析后旧 IP id 变化，导致本地播放进度与绑定断开 | Q-8 扩展 `E01` / `第N集` 后，`computeIpId` 对旧文件算出新 id | 旧文件已绑定行不重算 id（Q-9）；新解析仅对新文件或显式「重建剧集层级」命令生效；命令先备份并输出新旧 id 对照，确认后再替换 |
| `schemaVersion=2` 分片被旧版 Android 导入 | 手机端未升级，同步拉到新分片 | `ImportService` 严格校验 `schemaVersion`，未知版本拒绝并保留旧库；PC 在 `meta.json` 提前写版本，让旧端在拉取前识别并在同步页提示升级 |
| 抓取来源字段缺失或标题格式多样，运行期解析错乱 | 豆瓣标题含「第七季 / Season 7 / 权力的游戏 第七季 Game of Thrones Season 7」等多种写法 | 标题拆分写成纯函数并加夹具测试（中英文季标识、电影无季、特别篇）；解析不到就保留原标题并 `season=null`，不猜；实测论文产出作为回归夹具 |
| 合并写入人物关系与低置信度覆盖规则冲突 | 多个抓取源对同一 IP 给出不同导演 / 演员 | 沿用「低置信度不覆盖」；关系按 `(ip_id, person_id, role)` 幂等 upsert，新来源不删除旧值，冲突进待确认；人工确认才替换 |
| 分片体积增长触发 8 MB 分桶，Android 导入路径变化 | 人物 / 角色节点与边写入后分片变大 | 沿用现有 8 MB 分桶与整片原子写；测试用缩小 `maxBytes` 覆盖分桶路径；`dataVersion` 只增；Android 只重导变化分片 |
| PC `library_credit` 与新增 `library_cast_pair` 出现两套权威 | B1 同时保留旧人物表与新增关系表，后续写入不一致 | spec 阶段定唯一权威表与视图关系；迁移脚本一次生成旧数据映射；测试断言两表派生一致或只保留一套写入口 |

## 7 已裁结论与遗留

**已裁（2026-12-25，用户）**

| 编号 | 结论 |
|---|---|
| R-1 | 整体实现以 `docs/prds/20261220220000_Begin` 原设计为准；发现设计逻辑缺失可按实际情况调整，但必须先通读原设计并记录调整依据，不得在未了解原设计时开改 |
| Q-1 | 采用 A：本 PRD 作为跨阶段数据模型对齐专题，覆盖 Begin 类型修订 + 抓取 + 合并 + 分片 + Android；历史 PRD 只加修订指向 |
| Q-2 | 采用 A：PC 生成分片时补真实 `Season(num=1)` 节点与 `series_season` / `season_episode` 边，修订 Begin 虚拟第 1 季「不落 `ip_node`」条款 |
| Q-3 | 采用 A：`IPBase` / PC `library_ip` / Android `ip_node` 补 `year`、`overview` |
| Q-4 | 采用 A：`CastMember` / `cast_pair` 补 `role` 与 `ord`；编剧 / 制片本期不扩 |
| Q-5 | 采用 A：`Episode` 补 `airDate`；单集剧照复用 `poster`；`zhName` 为单集标题；`ip_node` 补 `air_date` |
| Q-6 | 采用 A：抓取字段补 `season` / `episode` / `overview` / `airDate` / `foreignName`，`targetOf` 按季 / 集标识判定 |
| Q-7 | 采用 A：确认合并扩展写回字段，并把导演、出演 / 角色与季集关系写入库和分片 |
| Q-8 | 采用 A：本地扫描补 `tvseries` / `season` / `episode` 层级与边；文件名支持 `S01E01`、`E01`、`第N集` |
| Q-9 | 采用 A：存量只向前迁移，旧 IP id 不重算，新字段留空重扫 / 重抓补齐 |
| Q-10 | 采用 A：P7 按本 PRD 最终契约执行，`roadmap` 给 P7 前置补本 PRD 出口 |

**遗留待确认**

1. `library_credit` 与新增 `library_cast_pair` 的主从关系需在 spec 阶段确认（本 PRD 只约定不能双权威）。
2. 逐集抓取（豆瓣分集页 → 每集导演 / 演员 / 登场角色）是否作为下一份 PRD 启动，等本 PRD 实现完成后由用户决定；本期只保证模型与通道支持每集数据。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用。
