# P6 Android 播放与浏览 — 技术设计（spec）

> **设计档**：全量｜**N**：3（全量 3 / 标准 2 / 轻量 1）
> **来源 PRD**：`docs/prds/20261224070147-p6-android-playback-browse/index.md`（已定稿；Q-1..Q-8 已裁）
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261224070147-p6-android-playback-browse/testcase.md`（64 TC / 49 R）
> **状态**：草案｜**创建**：2026-12-24
> **退回重做记录**：无
> **交付签名**：spec｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

---

## 1 结论与范围（结论先行）

P6 在 `apps/android` 新建**两个 Room 库**：`KeeperLibraryDatabase`（`keeper-library.db`，11 张业务表 + `ip_fts` FTS4 虚拟表）与 `PlaybackDatabase`（`keeper-playback.db`，`playback_record` / `playback_meta` 两表）；P4 交付的 `KeeperDatabase`（同步六表）与 `SyncCore` 一字不改，P6 只读它写好的 `material.sync_state`。

读侧只有一个入口：`LibraryService`（`isPlayable` / `browse` / `getCarousel` / `getQuickEntries` / `getDetail` / `getAlbumGroup` / `getHomePlayback` / `getMaterials`）与 `SearchService`（`search` / `suggest` / 历史）；播放记录侧只有 `PlaybackRecordService`（`recordProgress` / `getResume` / `listRecent` / `dirty` 三件套 / `applyRemote`）。九个页面只持有 ViewModel 并调这两个服务的接口，不碰 DAO、不写内容表。

写入侧只有两个：`ImportService.importFragment`（分片导入，单事务，失败整片回滚）与 `PlaybackRecordService.recordProgress`（进度写，5 秒节拍）。播放只走 Media3：一个 `PlayerController` 持一个 `ExoPlayer`，视频与音频只换 `MediaItem`；后台由 `PlaybackService`（`MediaSessionService` + 前台通知）承担。可播口径三条（物料存在 + 文件存在 + `sync_state = 'synced'`）由 `LibraryService.isPlayable` 单点实现，页面与服务不得各自解释。

不做：存储管理与 `listStorage` / `getStorageSummary`（P7）、画中画与投屏（Q-6）、ASS 特效渲染（Q-3）、长按快进与双击点赞、双指捏合（Q-8）、在线播放与转码、PC 侧任何改动。

**本 spec 对 testcase 遗留问题项的裁决**（testcase §6.3，11 条逐条）：

| 问题项 | 裁决 | 落点 |
|---|---|---|
| 1 轮播张数：Q-7 记 5 张 vs 设计稿 3 张 | 已裁：**3 张**。PRD §0 Q-7 的原文是「A：轮播 **3 张**（按设计 `videoHome/index.md:38`「取最近上传的 3 个对象」）、每 Tab 20 条分页」并「已裁：**A**」，裁定值本就是 3；testcase §0「数量口径」与 TC-B1-08 / TC-B4-01 里的「5 张」是把选项 B 的数值当成了裁定值。`getCarousel` 不需要数量入参，上限写死在 `LibraryService` 常量 `CAROUSEL_LIMIT = 3` | PRD §0 Q-7（原文即 3，无需回写）；本 spec §3.1、S-17；**testcase 下一版回写 TC-B1-08 / TC-B4-01** |
| 2 `MATCH '行'` 在 FTS4 默认分词下不成立 | 已裁：**导入时改写入内容**，不改判据。`zh_name` 入库前按单字空格切分（`星 际 穿 越`），`pinyin` 按音节空格切分（`xing ji chuan yue`），`initials` 原样（`xjcy`），`foreign_name` 原样。由此 `MATCH '行'`、`MATCH '星'`、`MATCH 'Interstellar'`、`MATCH 'xj*'` 全部成立；全拼查询由 `SearchService` 先把连续串切音节再做短语匹配，故 `xingji` / `xingjichuanyue` 同样命中 | 本 spec §3.2「FTS 分词规则」、S-07、S-08；**testcase 下一版把 TC-B0-08 步骤 1 的 `MATCH 'xingjichuanyue'` 改为「按音节切分后查」** |
| 3 V-12 写「双指缩放全屏」vs 设计明确不做 | 已裁：**五项 = 进度 / 亮度 / 音量 / 倍速 + 点按钮切横屏全屏**；双指捏合本轮不实现（`videoDetail/index.md:46`、`:133`）。PRD §0 Q-8 原文即「四项 + **按钮切横屏全屏**（双指捏合不做）」，V-12 的「双指缩放全屏」措辞按 Q-8 读 | PRD §0 Q-8（原文即此）；本 spec S-36、S-37；TC-B3-04 步骤 5 的判法正确，不用改 |
| 4 倍速档位口径不一 | 已裁：视频侧与有声书**共用同一组离散档** `0.5 / 0.75 / 1 / 1.25 / 1.5 / 2`（落在 PRD V-12 的「0.5×–2×」区间内，不做连续拖动），有声书常驻五档 `0.75 / 1 / 1.25 / 1.5 / 2`（无 0.5，取 `soundDetail/index.md:77`）；退出重建回 `1.0×`，页面存活期间不自动重置 | 本 spec §3.1 `setSpeed`、S-37；**PRD V-12 下一版补一句「离散六档」** |
| 5 双击三分区落在 Q-8 的缝里 | 已裁：**本轮不实现**。Q-8 的五项里没有它，Q-8 的选项 B 又只写「再加深…双击点赞」属 v2；双击三分区既未进五项也未进排除项，按「不进本轮判据、不实现」处理，代码里不注册双击手势，若实现必须不影响五项并留痕 | PRD §0 Q-8（口径已足，补一句「双击三分区同列 v2」）；本 spec S-38；TC-B3-05 的「只留痕」判法正确 |
| 6 「十表」与设计 DDL 对象数不一致 | 已裁：媒体库 = **11 张普通表 + 1 张 FTS 虚拟表**，播放记录 = **2 张表**，合计 14 个对象（TC-B0-04 的判法正确）。PRD §1.1 / F-P6-02 / V-1 的「十表」按 11 读，「`ip_node`…`ip_fts` 十表」按 12 个对象读 | **PRD §1.1、§5.1 F-P6-02、§5.2 V-1 回写**；本 spec §3.2 |
| 7 可播口径仍有两处两条件写法 | 已裁：**一律三条**。`library/index.md:48` 现已回写为「三者缺一不算」，`ui/android/pages/home/index.md:38` 仍是「物料记录存在，且该文件已同步到本机（`syncState = synced`）」——缺「文件存在」一项，按三条执行；判定集中到 `LibraryService.isPlayable` 单点，页面不得自写过滤 | **PRD §1.5 冲突二补点名 `home/index.md:38`**；本 spec S-05、S-45；设计稿待回写（本 spec 不改设计稿） |
| 8 `library/index.md:229` 仍写 FTS5 | 已核：该行现文为「**`ip_fts` 不在图里**：FTS4 虚拟表（P6 裁定，2026-12-24）」，已无 FTS5 残留，**无待办**。本条只保留一条代码约束：源码不得出现 `fts5` 字面量 | 无（testcase 该条已过期）；本 spec S-06 |
| 9 库的个数与命名未定 | 已裁：**三库并存**。新建 `KeeperLibraryDatabase`（`keeper-library.db`，`version = 1`，11 表 + `ip_fts`，`exportSchema = true`）与 `PlaybackDatabase`（`keeper-playback.db`，`version = 1`，2 表，`exportSchema = true`），两者 `schemaLocation` 同指 `apps/android/app/schemas` 并随版本库提交；P4 的 `KeeperDatabase` **不回改**（仍 `exportSchema = false`）。TC-B0-06 的「每个 `@Database` 的 `exportSchema` 均为 true」按「P6 新建的两个库」执行 | 本 spec §3.2「三个库」、S-03；**testcase 下一版把 TC-B0-06 判据收紧为「P6 新建的两个库」** |
| 10 首页同步卡属 P4 交付面 | 已裁：P6 首页只做同步卡的**显隐与点击切到同步 Tab**，卡内进度 / 计数 / 失败列表归 P4（`SyncCenterScreen` 那条线），P6 不重写；存储管理整节不进 P6 | **PRD §2 非目标点名这条边界**；本 spec S-47；TC-B4-01 / TC-B4-02 的判法正确 |
| 11 存储管理接口仍挂媒体库接口表 | 已裁：`listStorage` / `getStorageSummary` **本轮不实现**，`LibraryService` 不出现这两个方法（出现即越界），留 P7 与设置一起做；设计稿 `library/index.md:35-36` 建议加「本轮不做」标记（手改设计稿，本 spec 不越权） | 本 spec §3.1 接口表、S-14；设计稿待标记 |

**已裁口径（继承 PRD §0，不得违反）**

| 编号 | 口径 | 本 spec 落点 |
|---|---|---|
| Q-1 | 播放内核只用 Media3 ExoPlayer，不留系统 `MediaPlayer` / `VideoView` 双实现 | S-01、§3.1 |
| Q-2 | 九个页面全做；存储管理不做 | §3.1 ViewModel 表、S-47..S-55、S-14 |
| Q-3 | SRT / VTT 完整，ASS 只做纯文本降级 | S-40 |
| Q-4 | 后台播放 + MediaSession + 前台服务通知 | S-41、S-42 |
| Q-5 | 搜索索引 Room `@Fts4`（非 FTS5），字段不变 | S-06、§3.2 |
| Q-6 | 不做画中画与投屏 | §1 首段「不做」 |
| Q-7 | 轮播 **3 张**、每 Tab 20 条分页 | S-16、S-17、§3.2 |
| Q-8 | 进度 / 亮度 / 音量 / 倍速四项 + 按钮切横屏全屏，双指捏合不做 | S-36、S-37、S-38 |

时间语义：所有时间戳一律 UTC 毫秒；5 秒写入节拍、上次查看时间、巡检时刻全部走可注入的 `clock: () -> Long`，单测里直接改它，不真等。

## 2 R → testcase 承接表

> 承接列逐行抄 testcase §3「用例总览」；落点里的「（已存在，改）」= 本轮必须改该文件，「（待建）」= P6 新建。路径前缀 `.../` = `apps/android/app/src/main/java/com/keeper/`。

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | 播放内核只接 Media3 ExoPlayer（`media3-exoplayer` / `media3-session`），不引系统播放器、不留降级分支 | TC-B0-01、TC-B0-02 | `apps/android/app/build.gradle.kts`（已存在，改）+ `.../player/PlayerController.kt`（待建） |
| R-02 | B0 引入 Robolectric 与 `unitTests.isIncludeAndroidResources = true`，Room / FTS 在无设备环境跑真 SQLite | TC-B0-03 | `apps/android/app/build.gradle.kts`（已存在，改）+ `apps/android/app/src/test/java/com/keeper/library/`（待建） |
| R-03 | 媒体库 11 表 + `ip_fts` + 播放记录 2 表全部落 Room，列名与设计 DDL 逐字一致 | TC-B0-04 | `.../library/db/KeeperLibraryDatabase.kt`（待建）+ `.../playback/PlaybackDatabase.kt`（待建） |
| R-04 | `sync_state` 默认 `pending`、值域三值、`(kind, sync_state)` 有索引，查询侧只认 `synced` 字面量 | TC-B0-04、TC-B0-05 | `.../library/db/KeeperLibraryDatabase.kt`（待建）+ `.../library/LibraryService.kt`（待建） |
| R-05 | 空库可建、重开幂等、`exportSchema = true` 且 schema JSON 落在版本库内 | TC-B0-06、TC-B0-07 | `.../library/db/KeeperLibraryDatabase.kt`（待建）+ `.../playback/PlaybackDatabase.kt`（待建）+ `apps/android/app/build.gradle.kts`（已存在，改） |
| R-06 | `ip_fts` 用 `@Fts4`，五列，不带 `UNINDEXED` 与 `tokenize` 修饰 | TC-B0-08、TC-B0-09 | `.../library/db/KeeperLibraryDatabase.kt`（待建） |
| R-07 | 中文单字 / 全拼 / 首字母前缀都能命中；非法 `MATCH` 语法吞成空结果不抛错 | TC-B0-08、TC-B0-10、TC-B0-11 | `.../library/ImportService.kt`（待建）+ `.../library/SearchService.kt`（待建） |
| R-08 | FTS 与主表行数一致性校验，不一致按类型重建该片段 | TC-B0-11 | `.../library/LibraryService.kt`（待建）+ `.../library/ImportService.kt`（待建） |
| R-09 | 按 `library_meta.fragmentVersion:{type}` 比对，同版本二导不写行、不重建 FTS | TC-B1-01 | `.../library/ImportService.kt`（待建） |
| R-10 | 单事务按序导入（节点/边 → 物料/绑定 → FTS 片段），任一步失败整片回滚 | TC-B1-02、TC-B1-04 | `.../library/ImportService.kt`（待建） |
| R-11 | 非法分片整片拒绝、保留旧库、返回 `Rejected(reason, code)` 且不写基线 | TC-B1-03 | `.../library/ImportService.kt`（待建） |
| R-12 | `browse` 默认 `limit = 20`、`offset` 越界返回空页、`total` 为按 IP 去重总数 | TC-B1-05、TC-B1-07 | `.../library/LibraryService.kt`（待建） |
| R-13 | `scope` 出条粒度：`tvseries` 按季、`music` 按曲、`album` 按专辑；非法 `scope` 按 `all` | TC-B1-06 | `.../library/LibraryService.kt`（待建） |
| R-14 | 六类快捷入口计数按可播三条算，0 置灰且不显示角标，顺序固定 | TC-B1-08 | `.../library/LibraryService.kt`（待建）+ `.../ui/pages/home/`（待建） |
| R-15 | 轮播上限 3 张（Q-7）、按子项最新添加时间倒序、1 张不自动播、0 张整块不渲染 | TC-B1-08 | `.../library/LibraryService.kt`（待建）+ `.../ui/pages/videoHome/`、`.../ui/pages/soundHome/`（待建） |
| R-16 | `getDetail` 返回 hero + 选集 `list` + `sections` + 可播物料；电影 / 短视频 `tabs` 缺省 | TC-B1-09 | `.../library/LibraryService.kt`（待建）+ `.../ui/pages/videoDetail/`（待建） |
| R-17 | `getAlbumGroup` 按 `ord` 升序、季无子项返回空页、虚拟第 1 季只在查询层合成 | TC-B1-11 | `.../library/LibraryService.kt`（待建） |
| R-18 | 聚合页三形态只看子项 `content_type`；无效 id 整页提示、不渲染半屏空壳 | TC-B1-10 | `.../library/LibraryService.kt`（待建）+ `.../ui/pages/album/`（待建） |
| R-19 | 搜索四档相关性（标题开头 > 包含 > 拼音 > 其他），同档 `created_at` 降序 | TC-B1-12 | `.../library/SearchService.kt`（待建） |
| R-20 | `scope` 是硬边界：范围外不查、不进历史与建议；非法值按 `all` | TC-B1-13 | `.../library/SearchService.kt`（待建） |
| R-21 | 高亮只标标题字段，拼音命中高亮原文，区间按 UTF-16 下标 | TC-B1-14 | `.../library/SearchService.kt`（待建） |
| R-22 | `suggest` 最多 5 条、只取标题与拼音命中、无建议不显示建议区 | TC-B1-15 | `.../library/SearchService.kt`（待建） |
| R-23 | 搜索历史以 `(word, scope)` 覆盖写、每 scope 10 条、不同 scope 互不影响、不上传 | TC-B1-15 | `.../library/SearchService.kt`（待建）+ `.../library/db/KeeperLibraryDatabase.kt`（待建） |
| R-24 | `positionMs / durationMs ≥ 95%` 置 `finished`；`durationMs = 0` 跳过判定不除零 | TC-B2-01、TC-B2-03 | `.../playback/PlaybackRecordService.kt`（待建） |
| R-25 | 同一 IP 只一条记录；一次完整播放 `play_count + 1`；暂停 / 续播 / 拖动不加 | TC-B2-01、TC-B2-02 | `.../playback/PlaybackRecordService.kt`（待建） |
| R-26 | 播放中每 5 秒或暂停 / 退出各写一次；时间基准 UTC 毫秒；写失败下次重试一次 | TC-B2-04 | `.../playback/PlaybackRecordService.kt`（待建） |
| R-27 | `getResume(ipId)` 无记录返回 `0`，有记录返回 `position_ms`，播放器据此续播 | TC-B2-05、TC-B3-03 | `.../playback/PlaybackRecordService.kt`（待建）+ `.../player/PlayerController.kt`（待建） |
| R-28 | 记录回卷：集→季、曲→专辑、章→有声书，组内取最近一条；首页每组最多 2 张 | TC-B2-07 | `.../playback/PlaybackRecordService.kt`（待建）+ `.../library/LibraryService.kt`（待建） |
| R-29 | 记录只落终端 IP：分组节点与物料 id 一律显式拒绝；IP 被删后记录保留 | TC-B2-06 | `.../playback/PlaybackRecordService.kt`（待建） |
| R-30 | `dirty` 是唯一上传信号：写入置 1、`ackPending` 清 0 并写 `uploaded_at`、失败保持 1 | TC-B2-08、TC-B2-09 | `.../playback/PlaybackRecordService.kt`（待建） |
| R-31 | `applyRemote` 晚者胜、同时间取本地、更早忽略、计数取大；单批最多 200 条 | TC-B2-10、TC-B2-11 | `.../playback/PlaybackRecordService.kt`（待建） |
| R-32 | 同步服务不得直接改 `playback_record`，只能调 `applyRemote`（代码检索判） | TC-B2-11 | `.../playback/PlaybackRecordService.kt`（待建）（`.../sync/` 只加调用点，不改表） |
| R-33 | 视频与音频同一套控制层；进入即播、有恢复点续播、退出释放、全屏切换不重建 | TC-B3-01、TC-B3-02、TC-B3-03 | `.../player/PlayerController.kt`（待建）+ `.../ui/pages/videoDetail/`（待建） |
| R-34 | 四项手势 + 全屏按钮：先判方向、按起始半屏分流亮度 / 音量、倍速生效、seek 夹边界 | TC-B3-04、TC-B3-05、TC-B3-06 | `.../player/PlayerScreen.kt`（待建）+ `.../player/PlayerController.kt`（待建） |
| R-35 | 本轮不做长按快进 / 长按倍速与双击点赞 | TC-B3-05 | `.../player/PlayerScreen.kt`（待建） |
| R-36 | 音轨切换立即生效不重载（只换轨）；无音轨 / 无字幕时弹层显示「无」不报错 | TC-B3-07、TC-B3-10 | `.../player/PlayerController.kt`（待建）+ `.../player/SubtitleSelector.kt`（待建） |
| R-37 | SRT / VTT 完整显示；ASS 只做纯文本降级；编码 BOM / GBK 兜底，失败给「字幕无法解析」 | TC-B3-07、TC-B3-08、TC-B3-09 | `.../player/SubtitleSelector.kt`（待建） |
| R-38 | 后台播放：MediaSession + 前台服务通知，按 Home 仍出声，锁屏可暂停 / 继续 / 下一首 | TC-B3-11、TC-B3-12 | `.../player/PlaybackService.kt`（待建） |
| R-39 | 进程被杀后可恢复到上次位置；前台服务 + MediaSession 是恢复前提 | TC-B3-12、TC-B3-13 | `.../player/PlaybackService.kt`（待建）+ `.../playback/PlaybackRecordService.kt`（待建） |
| R-40 | 可播三条一起判；「未同步」与「文件缺失」两种文案不同，点击不崩、断网可播 | TC-B3-14、TC-B3-15、TC-B3-16、TC-B3-17 | `.../library/LibraryService.kt`（待建）+ `.../player/PlayerController.kt`（待建） |
| R-41 | 首页三块：同步卡显隐 + 六类入口 + 播放记录（每组 ≤2）；空态给「还没有内容 · 去 PC 端同步」 | TC-B4-01、TC-B4-02 | `.../ui/pages/home/`（待建） |
| R-42 | 两端首页：轮播 + Tab + 列表三层；Tab 角标为上次查看后新增；浏览页不显示播放进度 | TC-B4-01、TC-B4-02、TC-B4-03 | `.../ui/pages/videoHome/`、`.../ui/pages/soundHome/`（待建） |
| R-43 | 视频详情两栏 Tab、电影 / 短视频无 Tab；音频详情封面 / 歌词切换与三主控；有声书倍速与定时关闭 | TC-B4-04 | `.../ui/pages/videoDetail/`、`.../ui/pages/soundDetail/`（待建） |
| R-44 | 聚合页按季一页、≥51 集才出分段栏、子项缺失压暗不隐藏 | TC-B4-05、TC-B4-06 | `.../ui/pages/album/`（待建） |
| R-45 | 搜索页：占位随范围、历史按 scope 分池、建议 ≤5、300ms 防抖、空查询不查库、本页不出结果 | TC-B4-07 | `.../ui/pages/search/`（待建） |
| R-46 | 结果页只列 `synced`（三条口径）、计数 0 隐藏、chip 只列有结果类型、0 结果给「没有找到」 | TC-B4-08、TC-B4-09 | `.../ui/pages/searchResult/`（待建） |
| R-47 | 记录页：chips 预选、`updated_at` 倒序、单条删除 toast、清空走危险 confirm、空态与到底不同 | TC-B4-10 | `.../ui/pages/records/`（待建） |
| R-48 | 底部导航固定五项、二级页无底部导航、同步项旋转与任务状态同源 | TC-B4-03、TC-B4-10 | `.../ui/pages/PageScaffold.kt`（待建） |
| R-49 | 九页都有加载 / 空 / 错三态：骨架、明确文案、内嵌说明 + 重试并保留已加载内容 | TC-B4-09 | `.../ui/pages/PageState.kt`（待建） |

## 2.1 S 条款表（TC → 条款 → 落点）

> 每行挂 TC 不超过 3 条；64 条 TC 逐条至少被一行引用。落点里 `.../` = `apps/android/app/src/main/java/com/keeper/`，测试落点 `app/src/test/java/com/keeper/`。

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-01 | `app/build.gradle.kts` 只留一处 `media3Version = "1.5.0"` 常量并引 `media3-exoplayer` / `media3-session` / `media3-ui`；源码不出现 `android.media.MediaPlayer`、`VideoView`、`useMedia3` / `fallbackTo` 这类降级分支，`ExoPlayer.Builder` 只在 `PlayerController` 出现且命中 ≥1 | TC-B0-01、TC-B0-02 | `apps/android/app/build.gradle.kts`（已存在，改）+ `.../player/PlayerController.kt`（待建） |
| S-02 | `testImplementation("org.robolectric:robolectric:4.14.1")` 与 `testOptions.unitTests.isIncludeAndroidResources = true` 一起加；Room 用例一律 `Room.inMemoryDatabaseBuilder` 跑真 SQLite；若 Robolectric 报 `no such module: fts4`，本条判「环境不成立」并在报告留痕，改由 `AndroidJUnit4` instrumentation 承接，**不许**用内存 Map 顶替 | TC-B0-03 | `apps/android/app/build.gradle.kts`（已存在，改）+ `apps/android/app/src/test/java/com/keeper/library/`（待建） |
| S-03 | 两个 `@Database` 分开建：`KeeperLibraryDatabase`（`keeper-library.db`，`version = 1`）与 `PlaybackDatabase`（`keeper-playback.db`，`version = 1`），均 `exportSchema = true`，KSP `room.schemaLocation = "$projectDir/schemas"` 且该目录随版本库提交；P4 的 `KeeperDatabase`（`exportSchema = false`）一字不改 | TC-B0-06、TC-B0-07 | `.../library/db/KeeperLibraryDatabase.kt`（待建）+ `.../playback/PlaybackDatabase.kt`（待建）+ `apps/android/app/build.gradle.kts`（已存在，改） |
| S-04 | 十四个对象与列名逐字照设计 DDL：`ip_node` / `ip_edge` / `cast_pair` / `tag` / `dimension` / `tag_dimension` / `ip_tag` / `material` / `material_binding` / `search_history` / `library_meta` / `ip_fts` / `playback_record` / `playback_meta`；十个索引全建；`material.sync_state` 默认 `'pending'`；不写 `FOREIGN KEY` | TC-B0-04 | `.../library/db/KeeperLibraryDatabase.kt`（待建）+ `.../playback/PlaybackDatabase.kt`（待建） |
| S-05 | 可播判定只有一处 `LibraryService.isPlayable(ipId)`：物料行存在 + 文件 `stat` 存在 + `sync_state` 字面量等于 `'synced'`（区分大小写）；非法值不算可播、不删行、不抛异常 | TC-B0-05、TC-B3-17 | `.../library/LibraryService.kt`（待建） |
| S-06 | `ip_fts` 用 `@Fts4`，五列 `ip_id` / `zh_name` / `foreign_name` / `pinyin` / `initials`，实体带 `@PrimaryKey @ColumnInfo(name = "rowid")`；源码不出现 `fts5` / `UNINDEXED` / `tokenize=` 三个字面量 | TC-B0-08、TC-B0-09 | `.../library/db/KeeperLibraryDatabase.kt`（待建） |
| S-07 | FTS 写入前分词：`zh_name` 按单字空格切分（`星 际 穿 越`）、`pinyin` 按音节空格（`xing ji chuan yue`）、`initials` 原样（`xjcy`）、`foreign_name` 原样；`initials` 前缀 `MATCH 'xj*'` 命中集合 = 以 `xj` 开头的全部行 | TC-B0-08、TC-B0-11 | `.../library/ImportService.kt`（待建）+ `.../library/SearchService.kt`（待建） |
| S-08 | MATCH 一律参数化并对 `"` / `*` / `AND` / `xing NOT` / 空串做转义兜底：返回空 `PageResult(total = 0, hasMore = false)`，不抛 `SQLiteException`、不返回 null、日志无 `FATAL EXCEPTION` | TC-B0-10 | `.../library/SearchService.kt`（待建） |
| S-09 | 启动与每次导入后各跑一次 FTS / 主表行数校验，不一致就按类型重建该片段；重建后 `COUNT(ip_fts) = COUNT(ip_node)` | TC-B0-11 | `.../library/LibraryService.kt`（待建）+ `.../library/ImportService.kt`（待建） |
| S-10 | 版本键固定 `library_meta['fragmentVersion:{type}']`；同版本直接返回 `Accepted` 早退——不写行、不动 `updated_at`、不重建 FTS | TC-B1-01 | `.../library/ImportService.kt`（待建） |
| S-11 | 导入单事务按序 `ip_node` / `ip_edge` → `material` / `material_binding` → 该类型 FTS 片段；任一步抛错整片 `ROLLBACK`，五个行数与版本值都不变 | TC-B1-02 | `.../library/ImportService.kt`（待建） |
| S-12 | 进事务之前先做 schema 校验（非 JSON 文本、缺 `ip` 顶层键、`materials` 非数组），三类各返回 `Rejected(reason, code)` 且 `code` 互不相同；`Rejected` 不写 `sync_baseline`、不写半片数据 | TC-B1-03 | `.../library/ImportService.kt`（待建） |
| S-13 | 空分片（`ip: []`、`materials: []`）返回 `Accepted` 且只前移版本，不清库、不动 `ip_fts` 行数；同版本二导无任何写入 | TC-B1-04 | `.../library/ImportService.kt`（待建） |
| S-14 | `browse` 入参归一：`limit` 缺省或 ≤0 → 20、`offset` <0 → 0、越界返回空列表且 `hasMore = false`；`total` 必须是 `COUNT(DISTINCT ip_id)`；`LibraryService` 不出现 `listStorage` / `getStorageSummary`（P7） | TC-B1-05、TC-B1-07 | `.../library/LibraryService.kt`（待建） |
| S-15 | `scope` 出条粒度：`tvseries` 每季一条且标题含「第 N 季」、`music` 按曲、`album` 与 `audiobook` 按 Album 并按子项 `content_type` 分流不重复；非法 / null `scope` 在入口单点归一为 `all` | TC-B1-06 | `.../library/LibraryService.kt`（待建） |
| S-16 | `getQuickEntries()` 六项定序 电影 → 电视剧 → 短视频 → 音乐 → 专辑 → 有声书，计数按可播三条向下找子项，`count = 0` 时 `enabled = false` 且不返回可显示角标 | TC-B1-08 | `.../library/LibraryService.kt`（待建） |
| S-17 | `getCarousel(scope)` 上限写死 `CAROUSEL_LIMIT = 3`（Q-7 裁 A），按子项最新添加时间倒序；1 张时 `autoPlayMs = 0`，0 张返回空列表；短视频不进视频轮播 | TC-B1-08 | `.../library/LibraryService.kt`（待建） |
| S-18 | `getDetail(ipId)` 返回 `hero` + `list`（选集 / 曲目）+ `sections` + 可播物料；剧集两栏 Tab（默认选集），电影与短视频 `tabs` 为空；不可播物料不进返回 | TC-B1-09 | `.../library/LibraryService.kt`（待建） |
| S-19 | `getAlbumGroup(nodeId)` 按 `ip_edge.ord` 升序；无子项返回空页（`hero` 在、`items.list` 空、`empty` 非空）；无效 id、空串、已删除 id 三次同一形态整页空；虚拟第 1 季只在查询层合成、`ip_node` 行数不变 | TC-B1-10、TC-B1-11 | `.../library/LibraryService.kt`（待建） |
| S-20 | 搜索相关性用显式四档 `CASE`（标题开头 0 > 标题包含 1 > 拼音命中 2 > 其他字段 3），同档按 `created_at` 降序；「其他字段」走 `cast_pair` / `ip_tag` / `ip_edge` 回表后按 IP 去重 | TC-B1-12 | `.../library/SearchService.kt`（待建） |
| S-21 | `scope` 过滤写进 SQL：`video` / `sound` 按 `content_type` 大类、`MediaCategory` 按单类型；范围外不进结果、不进 `total`、不进历史与建议；`bogus` 与 null 的结果集与 `all` 逐条相同 | TC-B1-13 | `.../library/SearchService.kt`（待建） |
| S-22 | 高亮按 UTF-16 下标算，只给 `zh_name` / `foreign_name`；拼音命中时高亮原文；卡片副行与建议 `meta` 不带 `highlights` | TC-B1-14 | `.../library/SearchService.kt`（待建） |
| S-23 | `suggest` 夹到 5 条（传 99 也返回 5）且只取标题 / 拼音命中；历史按 `(word, scope)` upsert 覆盖写，每 scope 只留最近 10 条并淘汰最旧，不同 scope 互不挤占 | TC-B1-15 | `.../library/SearchService.kt`（待建）+ `.../library/db/KeeperLibraryDatabase.kt`（待建） |
| S-24 | `recordProgress(ipId, positionMs, durationMs, sessionId)` 是唯一写入口：`durationMs = 0` 第一步就跳过完成判定；`positionMs * 100 >= durationMs * 95` 置 `finished = 1`；同 IP `upsert` 只留一条 | TC-B2-01、TC-B2-03 | `.../playback/PlaybackRecordService.kt`（待建） |
| S-25 | `play_count` 只在「本次播放首次跨过 95%」+1（内存记 `sessionId` 已计过的集合），暂停、续播、拖动都不加，`position_ms` 照常更新 | TC-B2-02 | `.../playback/PlaybackRecordService.kt`（待建） |
| S-26 | 写库节拍由注入 `clock` 判定：播放中距上次写入 ≥5000ms 写一次，暂停与退出各写一次，其它时刻不写；`updated_at` 一律 UTC 毫秒且递增 | TC-B2-04 | `.../playback/PlaybackRecordService.kt`（待建） |
| S-27 | `getResume(ipId)` 无记录返回 `0L`（不是 -1、不是 null、不抛异常），有记录返回 `position_ms`，单位毫秒 | TC-B2-05 | `.../playback/PlaybackRecordService.kt`（待建） |
| S-28 | `recordProgress` 先查 `ip_node.content_type` 非空才算终端 IP；分组节点 id、物料 id 一律显式拒绝（返回 `false`）且不写行、不抛未捕获异常 | TC-B2-06 | `.../playback/PlaybackRecordService.kt`（待建） |
| S-29 | `listRecent` 只返回终端 IP 记录；回卷由媒体库拼 `PlaybackGroupVM`（集→季、曲→专辑、章→有声书，组内 `last` 取 `updated_at` 最大）；`getHomePlayback(perGroup)` 夹到 ≤2 | TC-B2-07 | `.../playback/PlaybackRecordService.kt`（待建）+ `.../library/LibraryService.kt`（待建） |
| S-30 | 写入置 `dirty = 1`；`exportPending(limit)` 夹到 200 并按 `updated_at` 稳定分批，取走不清 `dirty`；`ackPending(ids)` 清 0 并写 `uploaded_at`（UTC 毫秒），两个动作缺一判失败 | TC-B2-08、TC-B2-09 | `.../playback/PlaybackRecordService.kt`（待建） |
| S-31 | `applyRemote` 按 `ipId`：`updatedAt` 更早忽略、相等保留本地、更晚覆盖且计数类取大；`origin = 'remote'` 且本地未重播时 `dirty` 保持 0（不回流出境） | TC-B2-10 | `.../playback/PlaybackRecordService.kt`（待建） |
| S-32 | 同步包只允许 `applyRemote` / `exportPending` / `ackPending` 三个调用点：`com/keeper/sync` 内 `playback_record` 字面量与 `PlaybackDao` 命中 0，`applyRemote` 命中 ≥1 | TC-B2-11 | `.../playback/PlaybackRecordService.kt`（待建）（`.../sync/` 只加调用不改表） |
| S-33 | 一个 `PlaybackController` 持一个 `ExoPlayer`，视频与音频只换 `MediaItem`（同一组控制方法）；进入即 `prepare()` + `play()`，`createPlayer` 只有一处构造点 | TC-B3-01 | `.../player/PlayerController.kt`（待建） |
| S-34 | 进播放器前先跑 `isPlayable` 与 `stat`：未同步给「未同步，去 PC 端同步」，`synced` 但文件缺失给「文件缺失，去 PC 端重新同步」，两段文案逐字不同，且都不构造 Player（日志无 `createPlayer`）、不崩 | TC-B3-02、TC-B3-15、TC-B3-16 | `.../player/PlayerController.kt`（待建）+ `.../library/LibraryService.kt`（待建） |
| S-35 | 恢复点 `seekTo` 必须在 `Player.STATE_READY` 之后调（早调会被忽略）；无记录不 seek 或 seek 0；有记录落点容差 ±1s | TC-B3-03 | `.../player/PlayerController.kt`（待建）+ `.../playback/PlaybackRecordService.kt`（待建） |
| S-36 | 手势先算方向：`abs(dx) > abs(dy)`（严格大于）才走拖进度，否则按**起始半屏**分流（左亮度 / 右音量）；亮度只改窗口亮度不动铃声；拖动中只出目标时间气泡、松手才 seek，目标夹到 `[0, durationMs]` | TC-B3-04、TC-B3-06 | `.../player/PlayerScreen.kt`（待建）+ `.../player/PlayerController.kt`（待建） |
| S-37 | 倍速走同一 `SpeedState` 离散六档 `0.5 / 0.75 / 1 / 1.25 / 1.5 / 2`（有声书常驻五档，无 0.5）；退出重建回 `1.0×`，页面存活期间不被自动重置；全屏只走按钮转横屏，返回回竖屏并保留滚动位置 | TC-B3-04、TC-B3-05 | `.../player/PlayerController.kt`（待建）+ `.../player/PlayerScreen.kt`（待建） |
| S-38 | 本轮不注册长按加速与双击：`setOnLongClickListener`、双击 `GestureDetector`、点赞动画在 `player` 包命中 0；若长按存在必须松手回原倍速且不与五项冲突 | TC-B3-05 | `.../player/PlayerScreen.kt`（待建） |
| S-39 | 音轨切换只改 `TrackSelectionParameters`，不调 `setMediaItem`、不重建 Player（`createPlayer` 计数不变）；无音轨时弹层至少一项「无」，无外挂字幕时弹层只剩「关闭」，点击都不崩 | TC-B3-07、TC-B3-10 | `.../player/PlayerController.kt`（待建）+ `.../player/SubtitleSelector.kt`（待建） |
| S-40 | 字幕统一走一个 `SubtitleParser`：BOM → UTF-8 严格解码 → GBK 兜底 → 仍失败返回「字幕无法解析」（视频继续播、不崩）；ASS 只剥 `{...}` 标记并按 `Dialogue` 行取文本，`libass` / `ass_` 命中 0 | TC-B3-08、TC-B3-09 | `.../player/SubtitleSelector.kt`（待建） |
| S-41 | 前台服务 + `MediaSession`：`metadata` 带曲名与封面、通知动作 ≥3 个；播放态 `dumpsys media_session` 里 `com.keeper` 为 `state=3`；退出详情页不停播 | TC-B3-11 | `.../player/PlaybackService.kt`（待建） |
| S-42 | 通知权限被拒时前台服务照起（捕获 `SecurityException` / `ForegroundServiceStartNotAllowed`，不 FATAL），并给「通知已关闭，锁屏无法控制」说明，不留静默无声 | TC-B3-12 | `.../player/PlaybackService.kt`（待建） |
| S-43 | 进程被杀后按 `getResume` 恢复到上次位置（容差 ±5s，即一个写入节拍），被杀前最后一次 5 秒写入已落盘 | TC-B3-13 | `.../player/PlaybackService.kt`（待建）+ `.../playback/PlaybackRecordService.kt`（待建） |
| S-44 | 播放路径零网络：不发 HEAD、不做探测、不下载字幕，`UnknownHostException` / `ConnectException` 命中 0；离线时列表照常展示、可播项照常可点 | TC-B3-14 | `.../player/PlayerController.kt`（待建）+ `.../player/SubtitleSelector.kt`（待建） |
| S-45 | 可播真值表由同一个 `isPlayable` 承担（有物料 + 有文件 + `synced` 才 true，其余四种组合 false），详情过滤与搜索过滤都调它；无物料返回 false 而不是 NPE | TC-B3-17 | `.../library/LibraryService.kt`（待建） |
| S-46 | 九页共用 `PageState<T>`：加载骨架（不用整页 spinner）、空态明确文案、错误内嵌一句说明 + 「重试」并保留已加载内容（不走 toast、不清屏） | TC-B4-02、TC-B4-09 | `.../ui/pages/PageState.kt`（待建） |
| S-47 | 首页三块定序 同步卡 → 六类入口（一行 6 列）→ 播放记录（每组 ≤2 张 + 组标题右侧「更多」）；同步卡只做显隐与点击切到同步 Tab，卡内进度归 P4；全空库给「还没有内容 · 去 PC 端同步」+ 主操作按钮 | TC-B4-01、TC-B4-02 | `.../ui/pages/home/`（待建） |
| S-48 | 视频首页 Tab 定序 电影 → 剧集 → 短视频、音频首页四 Tab 且排行榜分「歌曲 / 有声书」两段（前三名配色 `#F0B537` / `#5EF6FF` / `#F75049`）；三个浏览页都不显示播放进度 | TC-B4-01 | `.../ui/pages/videoHome/`、`.../ui/pages/soundHome/`（待建） |
| S-49 | Tab 角标 = 上次查看该 Tab 后新增的可播条数：0 不显示、>99 显示 `99+`、切到即清零且只清被切的那一个；上次查看时间落本地（`library_meta` 键 `tabSeenAt:{scope}`），不落内容表、不缓存全量 | TC-B4-03 | `.../ui/pages/videoHome/`、`.../ui/pages/soundHome/`（待建）+ `.../library/LibraryService.kt`（待建） |
| S-50 | 底部导航固定五项 首页 / 视频 / 音频 / 同步 / 设置；二级页（两个详情、聚合、搜索、结果、记录）不渲染底部导航；同步项旋转只跟同步任务状态（跑就 1.4s linear 匀速转、暂停即停），与同步卡同源 | TC-B4-03、TC-B4-10 | `.../ui/pages/PageScaffold.kt`（待建） |
| S-51 | 视频详情：播放器在上、信息区在下、竖屏一屏滚动，剧集两栏 Tab「选集（默认）/ 本集信息」，电影与短视频整条 Tab 栏不渲染；音频详情封面 1:1 居中（音乐播放中旋转、有声书不旋转）、三主控齐、有声书常驻五档倍速与 15 / 30 / 60 分钟定时关闭 | TC-B4-04 | `.../ui/pages/videoDetail/`、`.../ui/pages/soundDetail/`（待建） |
| S-52 | 聚合页三形态只看子项 `content_type`：无效 id 整页「找不到这个专辑」+ 返回；空子项保留介绍区 + 「这个专辑下还没有可播放的内容」；子项 ≥51 才出分段栏（`1-50` / `51-51`），切段不跳页；物料缺失压暗不隐藏 | TC-B4-05、TC-B4-06 | `.../ui/pages/album/`（待建） |
| S-53 | 搜索页：占位随 scope（全部 / 视频 / 音频三套文案）、历史按 scope 分池（每池 10 条）、建议 ≤5、输入停 300ms 只刷建议、空查询不查库、本页不出结果（按搜索键才进结果页） | TC-B4-07 | `.../ui/pages/search/`（待建） |
| S-54 | 结果页：只列可播（三条口径）、计数行 0 时隐藏、chip 只列有结果的类型（细分范围改显示静态「范围：X」标签）、三档排序即时生效并收起弹层、同一 IP 多物料只 1 条（取分辨率最高）、空 query 从快捷入口进默认「最近添加」 | TC-B4-08 | `.../ui/pages/searchResult/`（待建） |
| S-55 | 记录页：chips 进入时预选来源组、按 `updated_at` 倒序、单条删除只给 toast「已删除 1 条记录」不弹 confirm、清空走危险 confirm（正文含「只删记录，不动文件」）、空态与「没有更多」两种形态分开、清空后首页对应组消失 | TC-B4-10 | `.../ui/pages/records/`（待建） |

## 3 技术方案

### 3.1 接口

**媒体库服务（Kotlin，签名级）**

```kotlin
// library/db/KeeperLibraryDatabase.kt
@Database(
    entities = [
        IpNodeEntity::class, IpEdgeEntity::class, CastPairEntity::class,
        TagEntity::class, DimensionEntity::class, TagDimensionEntity::class, IpTagEntity::class,
        MaterialEntity::class, MaterialBindingEntity::class,
        SearchHistoryEntity::class, LibraryMetaEntity::class, IpFtsEntity::class,
    ],
    version = 1,
    exportSchema = true,
)
abstract class KeeperLibraryDatabase : RoomDatabase() {
    abstract fun libraryDao(): LibraryDao
    abstract fun importDao(): ImportDao
    abstract fun searchDao(): SearchDao
}

// library/ImportService.kt
enum class FragmentType { IP, IPINFO, MATERIAL }
enum class RejectCode { NOT_JSON, MISSING_IP_KEY, MATERIALS_NOT_ARRAY, CONSTRAINT_FAILED }
sealed interface ImportResult {
    data class Accepted(val fragmentVersion: String, val written: Int) : ImportResult
    data class Rejected(val reason: String, val code: RejectCode) : ImportResult
}
class ImportService(db: KeeperLibraryDatabase, clock: () -> Long) {
    suspend fun importFragment(type: FragmentType, version: String, json: String): ImportResult
    suspend fun verifyFts(): FtsCheck                       // 行数一致返回 ok，否则触发重建
}

// library/LibraryService.kt
sealed interface PlayableDecision { object Playable; object NotSynced; object FileMissing; object NoMaterial }

class LibraryService(
    db: KeeperLibraryDatabase,
    files: (relativePath: String) -> Boolean,               // 可注入的文件存在性探针
    clock: () -> Long,
) {
    suspend fun isPlayable(ipId: String): Boolean
    suspend fun playableDecision(ipId: String): PlayableDecision
    suspend fun getQuickEntries(): List<IconButtonVM>                        // 六项定序
    suspend fun getCarousel(scope: MediaScope): CarouselVM                   // 上限 CAROUSEL_LIMIT = 3
    suspend fun browse(scope: MediaScope, tab: String?, sort: SortKey, page: PageQuery): PageResult<AnyCard>
    suspend fun getHomePlayback(perGroup: Int = 2): List<SectionVM<PlaybackGroupVM>>
    suspend fun getDetail(ipId: String): DetailPageData?                      // 无效 id 返回 null
    suspend fun getAlbumGroup(nodeId: String): AlbumPageData?                 // 无效 id 返回 null
    suspend fun getMaterials(ipId: String): List<MaterialVM>                  // 只含可播物料
    suspend fun rollup(records: List<PlaybackRecordRow>): List<PlaybackGroupVM>
    suspend fun tabBadge(scope: MediaScope): Int
    suspend fun markTabSeen(scope: MediaScope)
}

// library/SearchService.kt
class SearchService(db: KeeperLibraryDatabase, clock: () -> Long) {
    suspend fun search(query: String, scope: MediaScope?, sort: SortKey, page: PageQuery): PageResult<AnyCard>
    suspend fun suggest(keyword: String, scope: MediaScope?, limit: Int = 5): List<SearchSuggestionVM>
    suspend fun getHistory(scope: MediaScope): List<String>
    suspend fun addHistory(word: String, scope: MediaScope)
    suspend fun removeHistory(word: String, scope: MediaScope)
    suspend fun clearHistory(scope: MediaScope)
}
```

`LibraryService` 与 `SearchService` 都**不**提供 `listStorage` / `getStorageSummary`（问题项 11 的裁决）；分页统一收 `PageQuery(offset, limit)`，`limit` 归一与 `total` 去重都在服务内，页面不重算。

**播放记录服务（Kotlin，签名级）**

```kotlin
// playback/PlaybackDatabase.kt
@Database(entities = [PlaybackRecordEntity::class, PlaybackMetaEntity::class], version = 1, exportSchema = true)
abstract class PlaybackDatabase : RoomDatabase() { abstract fun playbackDao(): PlaybackDao }

// playback/PlaybackRecordService.kt
data class PendingProgress(val ipId: String, val positionMs: Long, val playCount: Int, val updatedAt: Long)
data class RemoteProgress(val ipId: String, val positionMs: Long, val durationMs: Long, val playCount: Int, val updatedAt: Long)

class PlaybackRecordService(
    db: PlaybackDatabase,
    clock: () -> Long,
    isTerminalIp: suspend (ipId: String) -> Boolean,        // 由 LibraryService 注入，只认终端 IP
) {
    suspend fun recordProgress(ipId: String, positionMs: Long, durationMs: Long, sessionId: String): Boolean
    suspend fun onPause(ipId: String, positionMs: Long, durationMs: Long, sessionId: String)  // 必写一次
    suspend fun onExit(ipId: String, positionMs: Long, durationMs: Long, sessionId: String)   // 必写一次
    suspend fun getResume(ipId: String): Long                                                // 无记录 0L
    suspend fun listRecent(scope: MediaScope, limit: Int): List<PlaybackRecordRow>
    suspend fun deleteRecord(ipId: String)
    suspend fun clearAll(scope: MediaScope? = null)
    suspend fun exportPending(limit: Int = 200): List<PendingProgress>
    suspend fun ackPending(ids: List<String>)
    suspend fun applyRemote(entries: List<RemoteProgress>): Int
}
```

**播放器（Kotlin，签名级）**

```kotlin
// player/PlayerController.kt
sealed interface OpenResult { object Playing : OpenResult; data class Blocked(val reason: BlockReason) : OpenResult }
enum class BlockReason { NOT_SYNCED, FILE_MISSING, NO_MATERIAL }

class PlayerController(
    context: Context,
    library: LibraryService,
    records: PlaybackRecordService,
    clock: () -> Long,
) {
    suspend fun open(ipId: String): OpenResult        // 先 isPlayable + stat，再 createPlayer
    fun togglePlay()
    fun seekTo(positionMs: Long)                      // 内部夹到 [0, durationMs]
    fun setSpeed(speed: Float)                        // 离散六档
    fun selectAudioTrack(trackId: String)             // 只改 TrackSelectionParameters
    fun selectSubtitle(subtitleId: String?)           // null = 关闭
    fun enterFullscreen(); fun exitFullscreen()
    fun release()                                     // 退出页面时释放实例
    fun onGesture(start: GestureStart, dx: Float, dy: Float, widthPx: Int, heightPx: Int): GestureEffect
    val state: StateFlow<PlayerUiState>
}

// player/PlayerScreen.kt
@Composable fun PlayerScreen(ipId: String, controller: PlayerController, onBack: () -> Unit)

// player/SubtitleSelector.kt
enum class SubtitleFlavor { SRT, VTT, ASS_PLAIN }
sealed interface SubtitleParse {
    data class Parsed(val cues: List<Cue>, val flavor: SubtitleFlavor) : SubtitleParse
    data class Failed(val reason: String) : SubtitleParse            // 恒定文案「字幕无法解析」
}
object SubtitleParser { fun parse(bytes: ByteArray, fileName: String): SubtitleParse }

// player/PlaybackService.kt
class PlaybackService : MediaSessionService() {          // 前台服务 + MediaSession + 通知三动作
    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession?
}
```

**页面 ViewModel 边界**

| 页面（`ui/pages/`） | ViewModel | 只调这些服务 | 状态与禁止项 |
|---|---|---|---|
| `home` | `HomeViewModel` | `LibraryService.getQuickEntries` / `getHomePlayback`，同步卡读 P4 的同步状态 | 三块分别包 `PageState`；不写内容表、不算计数 |
| `videoHome` / `soundHome` | `VideoHomeViewModel` / `SoundHomeViewModel` | `LibraryService.getCarousel` / `browse` / `tabBadge` / `markTabSeen` | 分页 `offset/limit` 透传；不显示播放进度、不缓存全量 |
| `videoDetail` | `VideoDetailViewModel` | `LibraryService.getDetail` / `getMaterials`，`PlaybackRecordService.getResume`，`PlayerController.open` | 先 `playableDecision` 再起播；Tab 由 `detail.tabs` 空/null 决定 |
| `soundDetail` | `SoundDetailViewModel` | 同 `VideoDetailViewModel`，另读倍速与定时关闭的本地设置 | 封面旋转只在 `category = music` 且播放中 |
| `album` | `AlbumViewModel` | `LibraryService.getAlbumGroup` | `null` → 整页空态；分段栏阈值 51 在 VM 算，不落库 |
| `search` | `SearchViewModel` | `SearchService.suggest` / `getHistory` / `addHistory` / `removeHistory` / `clearHistory` | 300ms 防抖在 VM；空查询不调库；本页不出结果 |
| `searchResult` | `SearchResultViewModel` | `SearchService.search`，`LibraryService.isPlayable` | 计数与 chip 由 `PageResult` 派生；不自行过滤 `synced` |
| `records` | `RecordsViewModel` | `PlaybackRecordService.listRecent` / `deleteRecord` / `clearAll`，`LibraryService.rollup` | 倒序与 chips 只是查询参数；不做插值 |
| 共用骨架 | `PageScaffold` + `PageState<T>` | — | 底部导航五项、二级页无导航、三态统一 |

页面层唯一的写入口是 `PlaybackRecordService` 的播放命令与 `SearchService` 的历史命令；`ui/pages` 包内不得出现 `Dao`、`ip_node`、`playback_record`、`material` 字面量（机判命中 0）。

### 3.2 数据

**三个库（问题项 9 的裁决，定死不再改）**

| 库 | 文件名 | 版本 | 表 | `exportSchema` | `schemaLocation` |
|---|---|---|---|---|---|
| `KeeperLibraryDatabase`（新） | `keeper-library.db` | 1 | 11 张业务表 + `ip_fts` | `true` | `apps/android/app/schemas` |
| `PlaybackDatabase`（新） | `keeper-playback.db` | 1 | `playback_record`、`playback_meta` | `true` | `apps/android/app/schemas` |
| `KeeperDatabase`（P4，不动） | 沿用 P4 | 1 | 同步六表 | 保持 `false` | — |

- 两个新库都开 `exportSchema = true` 并配 KSP `room.schemaLocation = "$projectDir/schemas"`；JSON 必须落在版本库内（`.gradle` / `build` 下不算、被 `.gitignore` 覆盖判失败）。
- 分库理由：内容表由导入器单写多读，播放表由播放记录服务写，写方不同；混库会让 schema JSON 一次跳很大、迁移不好测。

**媒体库 11 张业务表 + FTS4**（列与设计 DDL 逐字一致，不建 `FOREIGN KEY`）

| 实体文件（`library/db/`） | 表 | 主键 / 关键列 | 索引 |
|---|---|---|---|
| `IpNodeEntity.kt` | `ip_node` | `id` PK；`kind`、`content_type`、`zh_name`、`foreign_name`、`poster`、`num`、`is_character`、`created_at`、`updated_at` | `idx_ip_kind`、`idx_ip_content_type`、`idx_ip_created` |
| `IpEdgeEntity.kt` | `ip_edge` | `(parent_id, child_id, relation)` PK；`ord` | `idx_edge_child` |
| `CastPairEntity.kt` | `cast_pair` | `id` PK；`ip_id`、`character_id`、`actor_id`（二者至少一个非空） | `idx_cast_ip` |
| `TagEntity.kt` | `tag` | `id` PK；`zh_name`、`foreign_name` | — |
| `DimensionEntity.kt` | `dimension` | `id` PK；`zh_name`、`foreign_name` | — |
| `TagDimensionEntity.kt` | `tag_dimension` | `(tag_id, dimension_id)` PK | — |
| `IpTagEntity.kt` | `ip_tag` | `(ip_id, tag_id)` PK | — |
| `MaterialEntity.kt` | `material` | `id` PK；`kind`、`format`、`name`、`path` UNIQUE、`size_bytes`、`duration_ms`、`hash`、`lang`、`is_director`、`sync_state` 默认 `'pending'`、`created_at`、`updated_at` | `idx_material_kind` |
| `MaterialBindingEntity.kt` | `material_binding` | `material_id` PK；`ip_id`、`role`、`ord` | `idx_binding_ip` |
| `SearchHistoryEntity.kt` | `search_history` | `(word, scope)` PK；`at` | `idx_history_scope` |
| `LibraryMetaEntity.kt` | `library_meta` | `key` PK；`value` | — |
| `IpFtsEntity.kt` | `ip_fts`（`@Fts4`） | `rowid` PK；`ip_id`、`zh_name`、`foreign_name`、`pinyin`、`initials` | — |

`library_meta` 的键：`schemaVersion`、`fragmentVersion:{type}`（`ip` / `ipinfo` / `material`）、`lastImportAt`、`tabSeenAt:{scope}`（Tab 角标用，按 scope 一条）。

**FTS4 建表与分词规则**（问题项 2 的裁决）

```sql
-- Room @Fts4 生成，源码不写 tokenize / UNINDEXED（FTS4 不支持）
CREATE VIRTUAL TABLE IF NOT EXISTS ip_fts USING fts4(ip_id, zh_name, foreign_name, pinyin, initials);
```

| 列 | 入库前处理 | 例（「星际穿越」） |
|---|---|---|
| `zh_name` | **单字空格切分** | `星 际 穿 越` |
| `pinyin` | **音节空格切分** | `xing ji chuan yue` |
| `initials` | 原样（首字母连写） | `xjcy` |
| `foreign_name` | 原样 | `Interstellar` |

查询侧三档：中文查询原样 `MATCH`（单字、多字都成立，多字用 `'星 际'` 短语）；全拼先把连续串切成音节再拼短语（`xingjichuanyue` → `pinyin:"xing ji chuan yue"`，`xingji` → `pinyin:"xing ji"*`）；首字母加 `*` 前缀（`xj*`）。所有 MATCH 串参数化并转义 `"`、`*`、`AND`、`NOT`。

> **实测修正（2026-12-24，B0 落地）**：SQLite FTS4 默认 simple 分词把 CJK 字符当分隔符，中文 token 不入索引，`MATCH '星'` 与 `MATCH '星 际'` 恒为空。落地口径：中文检索在 `SearchService` 走主表参数化 `ip_node.zh_name LIKE '%词%'`（`LibraryDao.searchByZhName`），`ip_fts` 承担**拼音 / 首字母 / 外文名**三档；`zh_name` 仍按单字切分入库，结构不变。B0 已用 `tc_b0_08_fts4MatchHits` 固定该行为防回归。

**播放记录两表**

```sql
CREATE TABLE playback_record (
  ip_id       TEXT PRIMARY KEY,
  position_ms INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  finished    INTEGER NOT NULL DEFAULT 0,
  play_count  INTEGER NOT NULL DEFAULT 0,
  dirty       INTEGER NOT NULL DEFAULT 0,
  uploaded_at INTEGER,
  updated_at  INTEGER NOT NULL,
  device_id   TEXT,
  origin      TEXT NOT NULL DEFAULT 'local'      -- local | remote
);
CREATE INDEX idx_record_updated ON playback_record(updated_at DESC);
CREATE INDEX idx_record_dirty ON playback_record(dirty, updated_at);

CREATE TABLE playback_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);   -- schemaVersion、lastCleanupAt
```

`playback_meta` 的键只有 `schemaVersion` 与 `lastCleanupAt`；不存标题、封面、集号（这些来自媒体库），不建跨库外键。

**导入事务与派生视图**

- 导入顺序固定：`ip_node` / `ip_edge` → `material` / `material_binding` → 该类型 `ip_fts` 片段；全程单事务，失败整片 `ROLLBACK`（行数、版本、FTS 行数三者都不变）。
- 空分片只前移版本，不清库；同版本早退。
- 虚拟第 1 季、六类计数、Tab 角标、每组 2 张、回卷组全部是查询期派生，不落字段。
- 播放记录只落终端 IP（`ip_node.content_type` 非空的行）；分组回卷在 `LibraryService.rollup` 拼。

### 3.3 失败面

| 面 | 触发 | 行为 |
|---|---|---|
| 导入坏片回滚 | 分片某节点违反 `NOT NULL`、或写 FTS 时抛错 | 单事务 `ROLLBACK`，`ip_node` / `ip_edge` / `material` / `material_binding` / `ip_fts` 行数与 `fragmentVersion` 全不变，返回 `Rejected(CONSTRAINT_FAILED)`；不清旧库 |
| 导入非法输入 | 非 JSON、缺 `ip` 顶层键、`materials` 不是数组 | 进事务前即 `Rejected`，`code` 三类互不相同，`sync_baseline` 行数不变 |
| 文件缺失 | `sync_state = 'synced'` 但 `stat` 不存在 | 不构造播放器，给「文件缺失，去 PC 端重新同步」；同步巡检把该行改成 `missing`，行不删；查询侧按三条口径过滤 |
| 未同步 | `sync_state ∈ {pending, missing}` | 不构造播放器，给「未同步，去 PC 端同步」；与「文件缺失」文案逐字不同 |
| 字幕解析失败 | 编码探测三档都失败、或时间轴全乱 | `SubtitleParse.Failed` → 页内提示「字幕无法解析」，视频继续播，不崩、不换轨 |
| 字幕编码异常 | BOM / GBK 但非 UTF-8 | 按 BOM → UTF-8 严格 → GBK 顺序解码，乱码判失败；解码异常必须被捕获 |
| 后台被杀 | 系统回收进程 | 前台服务 + MediaSession 降低被回收概率；被杀后重进按 `getResume` 恢复到 ±5s 内，不回到 0 |
| 通知权限被拒 | Android 13+ 拒绝 `POST_NOTIFICATIONS` | 前台服务照起、后台继续出声；捕获 `SecurityException`，页面给降级说明，不静默 |
| 记录写失败 | 数据库写异常 / 磁盘满 | 内存保留最后一次进度，下次暂停 / 退出重试一次；不抛到播放器、不中断播放 |
| FTS 与主表不一致 | 导入中断、手工删行 | 启动校验行数，不一致按类型重建片段；重建只动 `ip_fts` |
| 非法 `MATCH` / 非法 `scope` | `"`、`*`、`AND`、空串；`scope = bogus` | 前者返回空 `PageResult`，后者按 `all`；都不抛异常、不出空页 |
| 无效 id | `getDetail` / `getAlbumGroup` 收到不存在或空串 | 返回 `null`，页面整页空态 + 返回，不渲染半屏空壳 |
| 分页越界 / 异常参数 | `offset = 1000`、`limit = 0` / `-5`、`offset = -1` | 空页 + `hasMore = false`；异常值按默认兜底，绝不返回全量（不把整库读进内存） |
| 播放器异常 | `ExoPlaybackException`、解码失败 | 捕获后给页内错误 + 「重试」，释放当前实例；不 FATAL、不黑屏无提示 |

## 4 验收判据

| 批次 | 命令 | 期望 |
|---|---|---|
| B0 | `$env:JAVA_HOME="$env:USERPROFILE\.keeper-toolchain\jdk-17"; cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-*'; $LASTEXITCODE` | `0`；报告 XML 里 `TC-B0-01`…`TC-B0-11` 各命中 ≥1，`failure` 计数 0、`skipped` 0 |
| B0 | `.\gradlew.bat assembleDebug` | 末行 `BUILD SUCCESSFUL` |
| B0 | `gci .\app\schemas -Recurse -Filter *.json` | ≥2 个 JSON，文件名含 `1.json`（媒体库一个、播放记录一个），路径在 `app/schemas` 内 |
| B0 | 单测内 `SELECT name FROM sqlite_master WHERE type='table'` | 表集合含 14 个对象（11 业务表 + `ip_fts` + 播放 2 表）；`ip_fts` 建表语句含 `fts4`、不含 `fts5` / `UNINDEXED` / `tokenize=` |
| B1 | 同上跑 `--tests '*TC-B1-*'` | `0`；同版本二导后行数与 `updated_at` 不变；坏分片后五个行数与版本不变；`limit` 缺省 20、`total = 25`；轮播 `items.size = 3`（Q-7 裁 A） |
| B2 | 同上跑 `--tests '*TC-B2-*'` | `0`；94% 未完成 / 95% 完成且 `play_count = 1`；5 秒前 0 次写入、5 秒后 1 次、暂停与退出各 +1；`applyRemote` 同时间取本地；`exportPending(1000)` 仍 200 条 |
| B3 | 同上跑 `--tests '*TC-B3-*'` | `0`；`Select-String -Path .\app\src\main -Include *.kt -Recurse -Pattern 'android\.media\.MediaPlayer','VideoView','libass','fts5','playback_record'` 在 `player` / `library` 包命中 0；`com\keeper\sync` 内 `playback_record` 命中 0 |
| B3 | 真机（人工，`testcase §5.3` A-01..A-11） | 飞行模式播已同步视频与音频各 30s 不间断、日志 `UnknownHostException` 命中 0；按 Home 仍出声、`dumpsys media_session` 见 `com.keeper` `state=3`；字幕可切、ASS 纯文本、坏字幕给「字幕无法解析」；两种缺失文案逐字不同 |
| B4 | 同上跑 `--tests '*TC-B4-*'` | `0`；九页三态齐、空态文案与 `preview.html` 一致；`ui/pages` 包内 `Dao` / `ip_node` / `playback_record` 命中 0 |
| B4 | 真机（人工，A-12..A-16）逐页对照 `docs/prds/20261220220000_Begin/ui/android/pages/{home,videoHome,soundHome,videoDetail,soundDetail,album,search,searchResult,records}/preview.html` | 区域顺序、数量、文案逐区打勾；截图按 TC ID 命名；轮播张数以 3 为准并记入差异清单 |
| 交付 | `pnpm check` 末行 `check 全部通过` 且 `apps/android/gradlew.bat test` BUILD SUCCESSFUL | 两者同时成立才算交付：`pnpm check` 末行 `check 全部通过`、`gradlew.bat test` 末行 `BUILD SUCCESSFUL` |

## 4.1 check 使用点表（命令 / 节点 / 出处）

| 命令 | 节点 | 出处 |
|---|---|---|
| `apps/android/gradlew.bat test`（`JAVA_HOME` 指 JDK 17，带 `-I mirror-init.gradle`），末值 `0` | 每批出口 / 交付 | 本 spec §4；testcase §0「Android 测试命令」 |
| `apps/android/gradlew.bat assembleDebug`，末行 `BUILD SUCCESSFUL` | B0 后每次提交 | 本 spec §4；`apps/android/gradlew.bat`（存在） |
| `pnpm check`，末行 `check 全部通过` | 批出口 / 交付 | 仓库根 `package.json:7`「"check": "node tools/dev/src/check.mjs"」；`tools/dev/src/check.mjs:35`「console.log('check 全部通过')」 |
| Robolectric Room 用例 `.\gradlew.bat test --tests '*TC-B0-04*'`，报告 XML 命中 `TC-B0-04` | B0 表结构出口 | PRD §5.2 V-1；`apps/android/app/build.gradle.kts:49`「testImplementation("junit:junit:4.13.2")」（本轮要改） |
| 代码检索 `Select-String -Path .\app\src\main -Include *.kt -Recurse -Pattern 'media3','ip_node'`，命中 ≥1 | B0 落地点验 | testcase §6.1「现状 0，B0 之后应 > 0」 |
| 代码检索 `-Pattern 'android\.media\.MediaPlayer','VideoView','libass','fts5','playback_record'`，`player` / `library` / `sync` 包内命中 0 | B3 出口 | Q-1、Q-3、Q-5；R-32（`index.md:142`） |
| 真机人工项清单：A-01..A-16（`testcase §5.3`），逐条按 TC ID 命名截图与 logcat / dumpsys | B3 / B4 出口 | PRD §5.2 V-11..V-18；testcase §5.3 |

> **应有档**（只读，机推）：本仓无 `check:signature` 与应有档机推脚本（与 P2–P4 同口径），本节三列由人工维护。

## 5 修订记录

| 日期 | 版本 | 改了什么 | 原因 / 来源 |
|---|---|---|---|
| 2026-12-24 | 初稿 | 建立 R 承接表（49 行）、S 条款表（55 行）、技术方案（接口 / 数据 / 失败面）、验收判据与 check 使用点表；逐条裁掉 testcase §6.3 的 11 条问题项，并把 Q-7 轮播张数按 PRD 原文收敛为 3 张 | PRD 已定稿（Q-1..Q-8）+ testcase 64 TC / 49 R |
