# P6 Android 播放与浏览 — 实施计划（plan）

> **For agentic workers:** REQUIRED SUB-SKILL：用 `subagent-driven-development`（推荐）或 `executing-plans` 逐 Task 实施；步骤用 `- [ ]` 勾选跟踪。
> **设计档**：全量｜**N**：3
> **来源 spec**：`docs/prds/20261224070147-p6-android-playback-browse/spec.md`
> **来源 PRD**：`docs/prds/20261224070147-p6-android-playback-browse/index.md`
> **Testcase**：`docs/prds/20261224070147-p6-android-playback-browse/testcase.md`（64 TC / 49 R）
> **状态**：草案｜**创建**：2026-12-24
> **交付签名**：plan｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

**Goal**：在 `apps/android` 新建两个 Room 库（媒体库 11 表 + `ip_fts`、播放记录 2 表）与分片导入器，落地读侧两个服务（`LibraryService` / `SearchService`）与播放记录服务，接 Media3 单实例播放器（含手势、字幕、后台会话）与九个页面，做到「断网只播 `synced` 且文件存在的物料、能看能听能搜」。

**Architecture**：写侧只有两处——`ImportService.importFragment`（单事务、失败整片回滚）与 `PlaybackRecordService.recordProgress`（5 秒/暂停节拍）；读侧只有 `LibraryService`（含 `isPlayable` 单点可播判定）与 `SearchService`；九个页面的 ViewModel 只调这两个服务、不碰 DAO 与内容表；播放只走一个 `PlayerController` 持一个 `ExoPlayer`，后台由 `PlaybackService`（`MediaSessionService` + 前台通知）承担。

**Tech Stack**：Kotlin 2.1 + Compose（BOM 2024.12.01）+ Room 2.6.1（KSP）+ Media3 1.5.0（`media3-exoplayer` / `media3-session` / `media3-ui`）+ JUnit 4.13.2 + Robolectric 4.14.1；测试入口 `apps/android/gradlew.bat test`（JDK 17 + `mirror-init.gradle`）。

**Spec**：`docs/prds/20261224070147-p6-android-playback-browse/spec.md`

## Global Constraints

- 播放内核只用 **Media3 ExoPlayer**：`ExoPlayer.Builder` 只在 `PlayerController` 出现；`app/src/main` 内 `android.media.MediaPlayer` / `VideoView` / `useMedia3` / `fallbackTo` 命中必须为 0，不留系统播放器降级分支（S-01、S-33）。
- 搜索索引只用 **Room `@Fts4`**：五列 `ip_id` / `zh_name` / `foreign_name` / `pinyin` / `initials`，源码不出现 `fts5` / `UNINDEXED` / `tokenize=`；`zh_name` 入库前按**单字空格切分**（`星 际 穿 越`），`pinyin` 按音节空格，`initials` 与 `foreign_name` 原样（S-06、S-07）。
- 可播口径只有一处实现 **`LibraryService.isPlayable`**：物料行存在 **且** 文件 `stat` 存在 **且** `material.sync_state` 字面量等于 `'synced'`；三条缺一不算，页面与服务不得各自解释，不得写成 `sync_state != 'missing'` 这类反向判断（S-05、S-45）。
- 页面不写内容表：`com/keeper/ui/pages` 包内 `Dao` / `ip_node` / `playback_record` / `material` 字面量命中必须为 0；页面只持 ViewModel 并调 `LibraryService` / `SearchService` / `PlaybackRecordService` / `PlayerController` 的接口（§3.1 ViewModel 边界表）。
- 进度只认 **终端 IP**：`recordProgress` 先查 `ip_node.content_type` 非空；分组节点 id（`season-*` / `album-*`）与物料 id 一律显式拒绝返回 `false`，不写行；`ip_node` 被删后 `playback_record` 行保留、不建跨库外键（S-28）。
- 写库节拍：播放中每 **5 秒**写一次，**暂停与退出各写一次**，其它时刻不写；节拍判据走注入的 `clock: () -> Long`，单测直接推时钟不真等（S-26）。
- 完成判定固定为 `positionMs * 100 >= durationMs * 95` 置 `finished = 1`；`durationMs = 0` 第一步跳过判定，不除零、不置完成；`play_count` 只在「本次播放首次跨过 95%」+1，暂停 / 续播 / 拖动都不加（S-24、S-25）。
- `dirty` 是**唯一**上传信号：写入置 1、`exportPending` 取走不清 0、`ackPending` 清 0 并写 `uploaded_at`、失败保持 1 等下轮；`com/keeper/sync` 内不得出现 `playback_record` 字面量与 `PlaybackDao`，只许调 `applyRemote` / `exportPending` / `ackPending`（S-30、S-32）。
- 字幕：SRT / VTT 完整显示；**ASS 只做纯文本降级**（剥 `{...}` 标记、按 `Dialogue` 行取文本），不引 `libass`、不渲染特效；编码走 BOM → UTF-8 严格 → GBK 兜底，全失败给「字幕无法解析」且视频继续播（S-40）。
- 手势只做 **进度 / 亮度 / 音量 / 倍速四项 + 按钮切横屏全屏**；**双指捏合不做**，长按加速与双击点赞本轮不注册（`setOnLongClickListener` / 双击 `GestureDetector` 在 `player` 包命中 0）（S-36、S-37、S-38）。
- 两个新库定名且导出 schema：`KeeperLibraryDatabase` → `keeper-library.db`、`PlaybackDatabase` → `keeper-playback.db`，均 `version = 1` 且 **`exportSchema = true`**，KSP `room.schemaLocation = "$projectDir/schemas"`，JSON 落在 `apps/android/app/schemas` 并随版本库提交；P4 的 `KeeperDatabase`（`exportSchema = false`）一字不改（S-03）。
- 时间一律 UTC 毫秒；测试名 / 类名必须含 **TC ID**（`TcB0_04SchemaTest` / `tc_b0_04_allTablesExist` 形态），跑完能在 `app/build/test-results/test/*.xml` 检索到该 ID。

## File Structure

| 端 | 路径 | 职责 |
|---|---|---|
| Android | `apps/android/app/build.gradle.kts` | 改：`media3Version = "1.5.0"` + media3 三构件、`robolectric:4.14.1`、`testOptions.unitTests.isIncludeAndroidResources = true`、KSP `room.schemaLocation` |
| Android | `.../library/db/{KeeperLibraryDatabase,IpNodeEntity,IpEdgeEntity,CastPairEntity,TagEntity,DimensionEntity,TagDimensionEntity,IpTagEntity,MaterialEntity,MaterialBindingEntity,SearchHistoryEntity,LibraryMetaEntity,IpFtsEntity}.kt` | 建：媒体库 11 张业务表 + `ip_fts`（`@Fts4`）、十个索引 |
| Android | `.../library/db/{LibraryDao,ImportDao,SearchDao}.kt` | 建：三 DAO 收口读写（页面不引） |
| Android | `.../playback/{PlaybackDatabase,PlaybackRecordEntity,PlaybackMetaEntity,PlaybackDao}.kt` | 建：`keeper-playback.db` 两表 + DAO |
| Android | `.../library/{ImportService,LibraryService,SearchService}.kt` | 建：导入器、读侧唯一入口（含 `isPlayable`）、搜索与历史 |
| Android | `.../playback/PlaybackRecordService.kt` | 建：写入 / `getResume` / `listRecent` / `dirty` 三件套 / `applyRemote` |
| Android | `.../player/{PlayerController,PlayerScreen,SubtitleSelector,PlaybackService}.kt` | 建：Media3 单实例、手势层、字幕解析、前台服务 + MediaSession |
| Android | `.../ui/pages/{PageScaffold,PageState}.kt` | 建：底部导航五项、`PageState<T>` 三态 |
| Android | `.../ui/pages/{home,videoHome,soundHome,videoDetail,soundDetail,album,search,searchResult,records}/` | 建：九页 Screen + ViewModel |
| Android | `.../ui/sync/` | 不改：首页同步卡只读 P4 快照的显隐与点击切 Tab |
| Android | `apps/android/app/src/main/AndroidManifest.xml` | 改：九页 activity、`PlaybackService`（`foregroundServiceType="mediaPlayback"`）、`POST_NOTIFICATIONS` |
| Android | `apps/android/app/src/test/java/com/keeper/{library,playback,player,ui}/` | 建：`LibrarySchemaTest` / `ImportServiceTest` / `LibraryBrowseTest` / `LibraryDetailTest` / `SearchServiceTest` / `PlaybackSchemaTest` / `PlaybackWriteTest` / `ResumeRollupTest` / `PlaybackSyncTest` / `PlayerControllerTest` / `PlayerGestureTest` / `SubtitleParserTest` / `PlaybackServiceTest` / `PageStateTest` |
| Android | `apps/android/app/schemas/` | 建（KSP 生成物）：两个库的 `1.json`，随版本库提交 |

> 路径前缀 `.../` = `apps/android/app/src/main/java/com/keeper/`；测试前缀 `app/src/test/java/com/keeper/`。

---

## Task 1: Media3 / Robolectric 依赖 + `KeeperLibraryDatabase` 11 表 + FTS4 实体与 DAO（B0）

**Files**：`apps/android/app/build.gradle.kts`（改）、`.../library/db/{KeeperLibraryDatabase,IpNodeEntity,IpEdgeEntity,CastPairEntity,TagEntity,DimensionEntity,TagDimensionEntity,IpTagEntity,MaterialEntity,MaterialBindingEntity,SearchHistoryEntity,LibraryMetaEntity,IpFtsEntity,LibraryDao,ImportDao,SearchDao}.kt`（建）、`apps/android/app/src/test/java/com/keeper/library/db/LibrarySchemaTest.kt`（建）

- [ ] `build.gradle.kts` 加 `media3Version = "1.5.0"` 单点常量与 `media3-exoplayer` / `media3-session` / `media3-ui` 三构件，加 `testImplementation("org.robolectric:robolectric:4.14.1")` 与 `testOptions.unitTests.isIncludeAndroidResources = true`，KSP 加 `room.schemaLocation = "$projectDir/schemas"`（S-01、S-02、S-03）
- [ ] 11 个 `@Entity` 照 spec §3.2 逐列建（`ip_node` / `ip_edge` / `cast_pair` / `tag` / `dimension` / `tag_dimension` / `ip_tag` / `material` / `material_binding` / `search_history` / `library_meta`），十个索引全建，`material.sync_state` 默认 `'pending'`，不写 `FOREIGN KEY`（S-04）
- [ ] `IpFtsEntity` 用 `@Fts4` + 五列 + `@PrimaryKey @ColumnInfo(name = "rowid")`；源码不出现 `fts5` / `UNINDEXED` / `tokenize=`（S-06）
- [ ] `KeeperLibraryDatabase`：`@Database(version = 1, exportSchema = true)`、`name = "keeper-library.db"`，暴露 `libraryDao()` / `importDao()` / `searchDao()`；`LibraryDao` 先只收 `ip_node` / `material` / `material_binding` 查询与 `library_meta` get/put（S-03）
- [ ] `LibrarySchemaTest`（Robolectric + `Room.inMemoryDatabaseBuilder` 跑真 SQLite）：断言 14 个对象中的媒体库 12 个、`ip_node` / `material` / `playback_record` 列集、十个索引名、`ip_fts` 建表语句含 `fts4` 不含三个禁用字面量、`sync_state` 默认值 `'pending'`、`PRAGMA user_version = 1`（测试名含 `TC-B0-01`..`TC-B0-09`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-0*'; $LASTEXITCODE` → 末值 `0`，报告 XML 里 `TC-B0-01`..`TC-B0-09` 各命中 ≥1 且 `failure` 0；`gci .\apps\android\app\schemas -Recurse -Filter *.json` → ≥1 个含 `1.json`。

## Task 2: `PlaybackDatabase` 两表 + DAO + `exportSchema`（B0）

**Files**：`.../playback/{PlaybackDatabase,PlaybackRecordEntity,PlaybackMetaEntity,PlaybackDao}.kt`（建）、`apps/android/app/src/test/java/com/keeper/playback/PlaybackSchemaTest.kt`（建）

- [ ] `PlaybackRecordEntity` 照 spec §3.2 逐列：`ip_id` PK、`position_ms` / `duration_ms` / `finished` / `play_count` / `dirty` / `uploaded_at`（可空）/ `updated_at` / `device_id`（可空）/ `origin` 默认 `'local'`（S-04）
- [ ] 两个索引 `idx_record_updated`（`updated_at DESC`）与 `idx_record_dirty`（`dirty, updated_at`）；`PlaybackMetaEntity` 只有 `key` / `value` 两列，不存标题封面集号（§3.2）
- [ ] `PlaybackDatabase`：`@Database(version = 1, exportSchema = true)`、`name = "keeper-playback.db"`、`abstract fun playbackDao(): PlaybackDao`；`PlaybackDao` 先收到 upsert / get / delete / clear 四条（S-03）
- [ ] `PlaybackSchemaTest`：两表列集与默认值、两个索引名、`user_version = 1`、关闭重开结构不变、空库可建（测试名含 `TC-B0-04`..`TC-B0-07`）
- [ ] `PlaybackDao` 不出现跨库 `@ForeignKey` 与 `@Relation` 到媒体库；`playback_meta` 只允许 `schemaVersion` / `lastCleanupAt` 两个键（硬编常量，不用魔法字符串散落）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-0*'; $LASTEXITCODE` → 末值 `0`；`gci .\apps\android\app\schemas -Recurse -Filter *.json` → 2 个 JSON，文件名分别含 `keeper-library` 与 `keeper-playback`（均 `1.json`）。

## Task 3: `ImportService`（分片版本比对、单事务、FTS 重建、坏片回滚）（B1）

**Files**：`.../library/ImportService.kt`（建）、`.../library/db/ImportDao.kt`（改）、`apps/android/app/src/test/java/com/keeper/library/ImportServiceTest.kt`（建）

- [ ] `FragmentType`（`IP` / `IPINFO` / `MATERIAL`）、`RejectCode`（`NOT_JSON` / `MISSING_IP_KEY` / `MATERIALS_NOT_ARRAY` / `CONSTRAINT_FAILED`）、`ImportResult.{Accepted,Rejected}` 按 spec §3.1 签名落地（S-12）
- [ ] 版本键固定 `library_meta['fragmentVersion:{type}']`；同版本直接 `Accepted` 早退——不写行、不动 `updated_at`、不重建 FTS；空分片 `Accepted` 只前移版本不删库（S-10、S-13）
- [ ] 单事务按序 `ip_node` / `ip_edge` → `material` / `material_binding` → 该类型 FTS 片段，任一步抛错整片 `ROLLBACK`（五个行数与版本值都不变）；schema 校验在进事务前做，三类非法输入 `code` 互不相同且不写 `sync_baseline`（S-11、S-12）
- [ ] FTS 写入前分词：`zh_name` 单字切分、`pinyin` 音节切分、`initials` / `foreign_name` 原样；`verifyFts()` 比对 `COUNT(ip_fts)` 与主表行数，不一致按类型重建该片段（S-07、S-09）
- [ ] `ImportServiceTest`：同版本二次导入时间戳不抖、坏片五表行数不变、三种非法输入 `Rejected`、空片 `v3`、删一行 FTS 后重建到行数一致（测试名含 `TC-B0-11`、`TC-B1-01`..`TC-B1-04`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-0*'; $LASTEXITCODE` → 末值 `0`；单测断言同版本二导后 `updated_at` max 不变、坏片后 `fragmentVersion:ip` 仍 `v1`。

## Task 4: `LibraryService`：快速入口 / 轮播 3 张 / `browse` 分页（B1）

**Files**：`.../library/LibraryService.kt`（建）、`apps/android/app/src/test/java/com/keeper/library/LibraryBrowseTest.kt`（建）

- [ ] `isPlayable` / `playableDecision` 单点实现三条口径（文件存在走注入的 `files: (relativePath: String) -> Boolean` 探针），`PlayableDecision` 四值；`LibraryService` 不出现 `listStorage` / `getStorageSummary`（S-05、S-14、S-45）
- [ ] `getQuickEntries()` 六项定序 电影 → 电视剧 → 短视频 → 音乐 → 专辑 → 有声书，计数按可播三条向下找子项，`count = 0` 时 `enabled = false` 且不返回可显示角标（S-16）
- [ ] `getCarousel(scope)` 上限写死 `CAROUSEL_LIMIT = 3`（Q-7 裁 A，不是 5），按子项最新添加时间倒序，1 张时 `autoPlayMs = 0`，0 张返回空列表，短视频不进视频轮播（S-17）
- [ ] `browse(scope, tab, sort, page)` 入参归一：`limit` 缺省或 ≤0 → 20、`offset` <0 → 0、越界空页 + `hasMore = false`、`total = COUNT(DISTINCT ip_id)`；`scope` 非法 / null 入口单点归一为 `all`，`tvseries` 每季一条且标题含「第 N 季」（S-14、S-15）
- [ ] `LibraryBrowseTest`：25 条样本下 `limit` 缺省 20、第 2 页 5 条、两页交集空、`total = 25`；`offset = 1000` 空页、`limit = -5` 不退化成全量；`tvseries` 2 条、`music` 12 条；轮播 `items.size = 3`；六入口 0 值置灰（测试名含 `TC-B0-05`、`TC-B1-05`..`TC-B1-08`、`TC-B3-17`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-0*'; $LASTEXITCODE` → 末值 `0`；单测断言轮播 `items.size = 3`、`browse` 默认页 `20` 条、`total = 25`。

## Task 5: `LibraryService`：`getDetail` 与 `getAlbumGroup`（季 / 专辑 / 有声书）（B1）

**Files**：`.../library/LibraryService.kt`（改）、`apps/android/app/src/test/java/com/keeper/library/LibraryDetailTest.kt`（建）

- [ ] `getDetail(ipId)` 返回 hero + 选集 / 曲目 `list` + `sections` + 只含可播物料；剧集两栏 Tab（默认选集），电影与短视频 `tabs` 为空；不可播物料不进返回；无效 id 返回 `null`（S-18）
- [ ] `getAlbumGroup(nodeId)` 按 `ip_edge.ord` 升序；无子项返回空页（`hero` 在、`items.list` 空、`empty` 非空）；无效 id / 空串 / 已删 id 三次同一形态整页空（S-19）
- [ ] 虚拟第 1 季只在查询层合成：`ip_node` 里 `kind='season'` 行数不因查询变化；`browse(scope='tvseries')` 里无季剧以「第 1 季」出现（S-15、S-19）
- [ ] 聚合页三形态只看子项 `content_type`（季 / 音乐专辑 / 有声书），`album` 与 `audiobook` 按 Album 出条且不重复出现（S-19）
- [ ] `LibraryDetailTest`：`ep-3` 的 `tabs.size = 2` 且 `activeTab = 'episodes'`、`mv-1` / `sv-1` 的 `tabs` 空、`mv-1` 不含 `pending` 物料、`season-empty` 空页、`series-x` 5 条 `ord` 升序、`not-exist` / 空串同形态（测试名含 `TC-B1-09`..`TC-B1-11`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-09*' --tests '*TC-B1-10*' --tests '*TC-B1-11*'; $LASTEXITCODE` → 末值 `0`；单测断言电影详情 `tabs` 为空且 `ip_node` 里 `kind='season'` 行数不变。

## Task 6: `SearchService`：FTS 查询、四档相关性、建议 5 条、历史（B1）

**Files**：`.../library/SearchService.kt`（建）、apps/android/app/src/test/java/com/keeper/library/SearchServiceTest.kt（建）

- [ ] `search(query, scope, sort, page)` 走 `ip_fts` `MATCH`，查询串一律参数化并转义 `"` / `*` / `AND` / `NOT` / 空串；脏输入返回 `PageResult(total = 0, hasMore = false)`，不抛 `SQLiteException`、不返回 null（S-08）
- [ ] 相关性用显式四档 `CASE`（标题开头 0 > 标题包含 1 > 拼音命中 2 > 其他字段 3），同档 `created_at` 降序；「其他字段」回表 `cast_pair` / `ip_tag` / `ip_edge` 后按 IP 去重（S-20）
- [ ] `scope` 写进 SQL 作硬边界：`video` / `sound` 按 `content_type` 大类、`MediaCategory` 按单类型；范围外不进结果不进 `total` 不进历史与建议；`bogus` / null 与 `all` 结果逐条相同（S-21）
- [ ] `suggest` 夹到 5 条（传 99 也 5 条）且只取标题 / 拼音命中；历史按 `(word, scope)` upsert 覆盖写、每 scope 留 10 条淘汰最旧、不同 scope 互不挤占；高亮只标 `zh_name` / `foreign_name`，拼音命中高亮原文，区间按 UTF-16 下标（S-22、S-23）
- [ ] `SearchServiceTest`：`MATCH 'xingjichuanyue'`（音节切分后）/ `'xj*'` / `'Interstellar'` 均命中 `ip-1`；脏 MATCH 五次全空；四档序列 `ip-b, ip-a, ip-c, ip-d, ip-e`；`bogus` = `all`；建议 5 条；`getHistory('video').size = 10` 且 `'沙丘'` 两 scope 各 1 条（测试名含 `TC-B0-08`、`TC-B0-10`、`TC-B1-12`..`TC-B1-15`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-1*'; $LASTEXITCODE` → 末值 `0`；单测断言四档 id 序列逐位相等、`suggest('沙','all',99).size = 5`。

## Task 7: `PlaybackRecordService`：写入、95%、次数去重、5 秒节拍（B2）

**Files**：`.../playback/PlaybackRecordService.kt`（建）、`apps/android/app/src/test/java/com/keeper/playback/PlaybackWriteTest.kt`（建）

- [ ] `recordProgress(ipId, positionMs, durationMs, sessionId)` 是唯一写入口：`durationMs = 0` 第一步跳过完成判定；`positionMs * 100 >= durationMs * 95` 置 `finished = 1`；同 IP `upsert` 只留一条（S-24）
- [ ] `play_count` 只在「本次播放首次跨过 95%」+1（内存记已计过的 `sessionId` 集合），`onPause` / `onExit` / 拖动只更新 `position_ms` 不加次数（S-25）
- [ ] 节拍由注入 `clock` 判定：播放中距上次写入 ≥5000ms 写一次，`onPause` / `onExit` 各必写一次，其它时刻不写；`updated_at` 一律 UTC 毫秒且递增；写失败内存保留最后一次进度，下次暂停 / 退出重试一次（S-26）
- [ ] 终端 IP 校验走注入的 `isTerminalIp: suspend (String) -> Boolean`（由 `LibraryService` 提供）：分组节点与物料 id 一律显式返回 `false`，不写行、不抛未捕获异常（S-28）
- [ ] `PlaybackWriteTest`：94% `finished = 0` / 95% `finished = 1` 且 `play_count = 1` / 99% 仍 1；暂停与拖动后次数不变而 `position_ms` 更新；4.9s 写 0 次、5.0s 1 次、暂停 +1、退出 +1；`duration_ms = 0` 不置完成无 NaN；`season-1` / `album-1` / `material-1` 行数不变（测试名含 `TC-B2-01`..`TC-B2-04`、`TC-B2-06`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-0*'; $LASTEXITCODE` → 末值 `0`；单测断言 4.9s 写库 0 次、5.0s 后 1 次、暂停与退出各再 +1（共 3 次）。

## Task 8: 恢复点 `getResume` 与记录回卷（B2）

**Files**：`.../playback/PlaybackRecordService.kt`（改）、`.../library/LibraryService.kt`（改：`rollup` / `getHomePlayback`）、`apps/android/app/src/test/java/com/keeper/playback/ResumeRollupTest.kt`（建）

- [ ] `getResume(ipId)` 无记录返回 `0L`（不是 -1、不是 null、不抛异常），有记录返回 `position_ms`，单位毫秒；记录被删后重回 `0L`（S-27）
- [ ] `listRecent(scope, limit)` 只返回终端 IP 记录、按 `updated_at` 倒序；`deleteRecord` / `clearAll(scope?)` 只删记录不动文件（S-29、S-55 的服务侧）
- [ ] `LibraryService.rollup(records)` 拼 `PlaybackGroupVM`：集→季、曲→专辑、章→有声书，组内 `last` 取 `updated_at` 最大；`getHomePlayback(perGroup = 2)` 每组夹到 ≤2（S-29）
- [ ] 回卷只做查询期派生：不新增 `playback_record` 行、不写组字段、不建跨库外键；已删 IP 的记录仍返回但标压暗（S-29、§3.3）
- [ ] `ResumeRollupTest`：`getResume` 三态（无记录 0 / 有记录 80000 / 删后 0）；`season-1` 组 `last.ipId = 'ep-2'`（`updated_at` 最大）；`getHomePlayback(2)` 每组 `items.size ≤ 2`；7 条原始记录全为终端 IP（测试名含 `TC-B2-05`、`TC-B2-07`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-05*' --tests '*TC-B2-07*'; $LASTEXITCODE` → 末值 `0`；单测断言 `getResume('ip-norec') = 0L` 且季组 `last.ipId = 'ep-2'`。

## Task 9: `dirty` 批次导出、`ackPending`、`applyRemote`（B2）

**Files**：`.../playback/PlaybackRecordService.kt`（改）、`apps/android/app/src/test/java/com/keeper/playback/PlaybackSyncTest.kt`（建）

- [ ] 写入置 `dirty = 1`；`exportPending(limit = 200)` 夹到 200、按 `updated_at` 稳定分批、取走**不清** `dirty`；同 IP 只占一个名额且取最新值（S-30）
- [ ] `ackPending(ids)` 清 0 并写 `uploaded_at`（UTC 毫秒），两个动作缺一判失败；未回执的 `dirty` 保持 1，下轮 `exportPending` 仍能取到（S-30）
- [ ] `applyRemote(entries)` 按 `ipId`：`updatedAt` 更早忽略、相等保留本地、更晚覆盖且计数类取大；`origin = 'remote'` 且本地未重播时 `dirty` 保持 0（不回流出境）；单批最多 200 条（S-31）
- [ ] `com/keeper/sync` 只加调用点：包内 `playback_record` 与 `PlaybackDao` 命中 0、`applyRemote` 命中 ≥1，不改表、不直写（S-32）
- [ ] `PlaybackSyncTest`：`dirty = 1` → `ackPending` 后 0 且 `uploaded_at` 非空、二次 `exportPending` 不含该 IP；250 条 `dirty` 下 `exportPending(1000)` = 200 且与 `exportPending(200)` 前 200 条一致；同时间远端不覆盖本地（`position_ms = 5000`）（测试名含 `TC-B2-08`..`TC-B2-11`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-0*' --tests '*TC-B2-1*'; $LASTEXITCODE` → 末值 `0`；`Select-String -Path .\apps\android\app\src\main\java\com\keeper\sync -Recurse -Pattern 'playback_record'` → 0 命中，`-Pattern 'applyRemote'` → ≥1。

## Task 10: `PlayerController`（Media3）+ 断点续播 + 缺失提示（B3）

**Files**：`.../player/PlayerController.kt`（建）、`apps/android/app/src/test/java/com/keeper/player/PlayerControllerTest.kt`（建）

- [ ] 一个 `PlayerController` 持一个 `ExoPlayer`，视频与音频只换 `MediaItem`（同一组控制方法），`createPlayer` 只有一处构造点；`open()` 内 `prepare()` + `play()`，`release()` 在退出页面时调（S-33）
- [ ] `open()` 先跑 `isPlayable` 与 `playableDecision`：未同步给 `BlockReason.NOT_SYNCED`（「未同步，去 PC 端同步」），`synced` 但文件缺失给 `BlockReason.FILE_MISSING`（「文件缺失，去 PC 端重新同步」），两段文案逐字不同且都不构造 Player（S-34）
- [ ] 续播：`getResume(ipId) > 0` 时在 `Player.STATE_READY` 之后 `seekTo`（早调会被忽略），无记录不 seek；`seekTo` 内部夹到 `[0, durationMs]`（S-35、S-36 的夹边界）
- [ ] 播放路径零网络：不发 HEAD、不探测、不下载字幕；`ExoPlaybackException` 捕获后转页内错误 + 重试、释放当前实例，不 FATAL（S-44、§3.3）
- [ ] `PlayerControllerTest`（fake `Player` 驱动）：视频与音频走同一控制入口；`NOT_SYNCED` / `FILE_MISSING` 不触 `createPlayer` 且文案不相等；`getResume = 80000` 时 `seekTo` 参数落 `[79000, 81000]`、`= 0` 时不 seek；真值表只 A 可播（测试名含 `TC-B3-01`..`TC-B3-03`、`TC-B3-15`..`TC-B3-17`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-0*' --tests '*TC-B3-1[5-7]*'; $LASTEXITCODE` → 末值 `0`；`Select-String -Path .\apps\android\app\src\main\java\com\keeper\player -Recurse -Pattern 'ExoPlayer\.Builder'` → 恰 1 处（`PlayerController`）。

## Task 11: 手势与倍速（四项 + 按钮切横屏）、字幕音轨切换（ASS 降级）（B3）

**Files**：`.../player/{PlayerScreen.kt,SubtitleSelector.kt,PlayerController.kt}`（建 / 改）、`apps/android/app/src/test/java/com/keeper/player/{PlayerGestureTest.kt,SubtitleParserTest.kt}`（建）

- [ ] `onGesture` 先算方向：`abs(dx) > abs(dy)`（严格大于）才走拖进度，否则按**起始半屏**分流（左亮度 / 右音量）；亮度只改窗口亮度不动铃声；拖动中只出目标时间气泡、松手才 seek，目标夹到 `[0, durationMs]`（S-36）
- [ ] 倍速走同一 `SpeedState` 离散六档 `0.5 / 0.75 / 1 / 1.25 / 1.5 / 2`（有声书常驻五档，无 0.5）；退出重建回 `1.0×`、页面存活期间不自动重置；全屏只走按钮转横屏、返回回竖屏（S-37）
- [ ] 本轮不注册长按与双击：`player` 包内 `setOnLongClickListener` / 双击 `GestureDetector` / 点赞动画命中 0（S-38）
- [ ] 音轨切换只改 `TrackSelectionParameters`，不调 `setMediaItem`、不重建 Player；无音轨时弹层至少一项「无」，无外挂字幕时弹层只剩「关闭」（S-39）
- [ ] `SubtitleParser.parse(bytes, fileName)`：BOM → UTF-8 严格 → GBK 兜底 → 仍失败返回 `Failed`（恒定文案「字幕无法解析」）；ASS 只剥 `{...}` 并按 `Dialogue` 行取文本，`libass` / `ass_` 命中 0；两份测试覆盖平局 / 越界手势、六档夹取、ASS 剥标记、坏字幕降级（测试名含 `TC-B3-04`..`TC-B3-10`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-0[4-9]*' --tests '*TC-B3-10*'; $LASTEXITCODE` → 末值 `0`；单测断言 `dx = dy` 走亮度 / 音量分支、越界 `seekTo = duration_ms` / `0`；`Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'libass','setOnLongClickListener'` → 0 命中。

## Task 12: `PlaybackService` 后台播放与 MediaSession 通知（B3）

**Files**：`.../player/PlaybackService.kt`（建）、`apps/android/app/src/main/AndroidManifest.xml`（改）、`apps/android/app/src/test/java/com/keeper/player/PlaybackServiceTest.kt`（建）

- [ ] `PlaybackService : MediaSessionService()`：`onGetSession` 回本进程会话，`metadata` 带曲名与封面，通知动作 ≥3（暂停 / 继续 / 下一首）；退出详情页不停播（S-41）
- [ ] 前台服务声明 `foregroundServiceType="mediaPlayback"` 与 `POST_NOTIFICATIONS` 权限；通知权限被拒时前台服务照起（捕获 `SecurityException` / `ForegroundServiceStartNotAllowed`，不 FATAL）（S-42）
- [ ] 权限被拒的降级说明：页面给「通知已关闭，锁屏无法控制」，不留静默无声（S-42）
- [ ] 被杀恢复：重进按 `getResume` 恢复到上次位置（容差 ±5s，即一个写入节拍），依赖被杀前最后一次 5 秒写入已落盘（S-43）
- [ ] `PlaybackServiceTest`：会话元数据与动作数、权限被拒分支不抛、`getResume` 恢复到 `[55000, 65000]` 的映射逻辑（假时钟）（测试名含 `TC-B3-11`..`TC-B3-13`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-1[1-3]*'; $LASTEXITCODE` → 末值 `0`；真机 `adb shell dumpsys media_session | Select-String 'com.keeper'` → 含 `state=3`。

## Task 13: 九个页面骨架与三态（加载 / 空 / 错）（B4）

**Files**：`.../ui/pages/{PageScaffold,PageState}.kt`（建）、`.../ui/pages/{home,videoHome,soundHome,videoDetail,soundDetail,album,search,searchResult,records}/`（建骨架 Screen + ViewModel）、`apps/android/app/src/main/AndroidManifest.xml`（改）、`apps/android/app/src/test/java/com/keeper/ui/pages/PageStateTest.kt`（建）

- [ ] `PageScaffold`：底部导航固定五项 首页 / 视频 / 音频 / 同步 / 设置；二级页（两个详情、聚合、搜索、结果、记录）不渲染底部导航；同步项转的是导航项本身（S-50）
- [ ] `PageState<T>` 三态：加载给骨架（不用整页 spinner）、空态给明确文案、错误内嵌一句说明 + 「重试」并保留已加载内容（不走 toast、不清屏）（S-46）
- [ ] 九页 ViewModel 只调 spec §3.1 表内服务接口：`ui/pages` 包内 `Dao` / `ip_node` / `playback_record` / `material` 字面量命中 0，不缓存全量、不自算计数（§3.1）
- [ ] 九页在 `AndroidManifest.xml` 注册（或单 activity 多路由），空态文案按页落：首页「还没有内容 · 去 PC 端同步」、记录页「还没有播放记录」、结果页「没有找到「关键词」」（S-47、S-55）
- [ ] `PageStateTest`：三态互斥、错误态保留旧数据、空态文案非空、二级页无导航项的判定函数（测试名含 `TC-B4-02`、`TC-B4-09`）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-*'; $LASTEXITCODE` → 末值 `0`；`Select-String -Path .\apps\android\app\src\main\java\com\keeper\ui\pages -Recurse -Pattern 'Dao','ip_node','playback_record'` → 0 命中。

## Task 14: 页面接线与 `preview.html` 逐区对照清单（人工项单列）（B4）

**Files**：`.../ui/pages/{home,videoHome,soundHome,videoDetail,soundDetail,album,search,searchResult,records}/`（改：接线 + Screen）、`.../library/LibraryService.kt`（改：`tabBadge` / `markTabSeen`）、`apps/android/app/src/test/java/com/keeper/ui/pages/PageWiringTest.kt`（建）

- [ ] 首页三块定序 同步卡 → 六入口（一行 6 列）→ 播放记录（每组 ≤2 张 + 组标题右侧「更多」）；同步卡只做显隐与点击切到同步 Tab，卡内进度归 P4；全空库给主操作按钮（S-47）
- [ ] 两端首页：轮播 3 张 + Tab 三层；视频 Tab 电影 → 剧集 → 短视频、音频四 Tab 且排行榜分「歌曲 / 有声书」两段（配色 `#F0B537` / `#5EF6FF` / `#F75049`）；三个浏览页都不显示播放进度（S-48）
- [ ] Tab 角标 `tabBadge` / `markTabSeen`：0 不显示、>99 显示 `99+`、切到即清零且只清被切那一个，上次查看落 `library_meta['tabSeenAt:{scope}']`，不落内容表（S-49）
- [ ] 详情 / 聚合 / 搜索 / 结果 / 记录接线：剧集两栏 Tab 而电影短视频整条 Tab 栏不渲染；聚合页 ≥51 集才出分段栏（`1-50` / `51-51`）、无效 id 整页「找不到这个专辑」；搜索页占位随 scope、300ms 防抖只刷建议、本页不出结果；结果页只列可播、0 计数行隐藏、chip 只列有结果的类型；记录页 chips 预选、单条删除只给 toast、清空走危险 confirm（S-51..S-55）
- [ ] 人工逐区对照九个 `preview.html` 并截图（文件名含 TC ID），差异以设计稿为准记入差异清单（任务后附「人工项」表，逐条打勾）

**验收**：`cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-*'; $LASTEXITCODE` → 末值 `0`；`Select-String -Path .\apps\android\app\src\main\java\com\keeper\ui\pages -Recurse -Pattern 'Dao','ip_node','playback_record','material'` → 0 命中；人工项 `TC-B4-01`..`TC-B4-10` 打勾齐。

**人工项（单列，按 TC ID 命名截图）**

| 对照文件 | TC | 看什么 | 证据文件名 |
|---|---|---|---|
| `docs/prds/20261220220000_Begin/ui/android/pages/home/preview.html` | `TC-B4-01`、`TC-B4-02` | 同步卡 / 六入口 / 三组播放记录（每组 ≤2）、全空库文案与置灰位 | `TC-B4-01-home.png`、`TC-B4-02-empty.png` |
| `…/videoHome/preview.html` | `TC-B4-01`、`TC-B4-03` | 轮播 **3 张**（预览为 3，Q-7 裁 A）、三 Tab 顺序、`99+` 与清零 | `TC-B4-01-video.png`、`TC-B4-03-a.png` |
| `…/soundHome/preview.html` | `TC-B4-01`、`TC-B4-02` | 四 Tab、排行榜两段与前三名配色、排行榜空态 | `TC-B4-01-sound.png`、`-b.png` |
| `…/videoDetail/preview.html` | `TC-B4-04` | 播放器在上 / 信息区在下、剧集两栏 Tab、电影无 Tab 栏 | `TC-B4-04-videodetail.png`、`-movie.png` |
| `…/soundDetail/preview.html` | `TC-B4-04` | 封面 1:1、音乐旋转 / 有声书不转、三主控、五档倍速与定时关闭 | `TC-B4-04-sounddetail.png`、`-audiobook.png` |
| `…/album/preview.html` | `TC-B4-05`、`TC-B4-06` | 无效 id 整页提示、空专辑介绍区 + 列表空态、50 / 51 / 120 集分段栏 | `TC-B4-05-*.png`、`TC-B4-06-*.png` |
| `…/search/preview.html` | `TC-B4-07` | 三套占位文案、历史按 scope 分池、建议 5 条带高亮 | `TC-B4-07-a/b/c/d.png` |
| `…/searchResult/preview.html` | `TC-B4-08`、`TC-B4-09` | 计数行、chip、三档排序、0 结果文案与失败内嵌重试 | `TC-B4-08-*.png`、`TC-B4-09-*.png` |
| `…/records/preview.html` | `TC-B4-10` | 空态 vs 「没有更多」、单条 toast、危险 confirm（含「只删记录，不动文件」）、二级页无底部导航 | `TC-B4-10-*.png` |

---

## 附录 A 用例认领表

| TC | 验收命令 | 实现 / 执行 Task |
|---|---|---|
| TC-B0-01 | `Select-String -Path .\apps\android\app\build.gradle.kts -Pattern 'media3-exoplayer','media3-session'` 各 ≥1 + `test --tests '*TC-B0-01*'` → 末值 `0` | Task 1 |
| TC-B0-02 | `Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'android\.media\.MediaPlayer','VideoView','useMedia3','fallbackTo'` → 0 命中；`ExoPlayer\.Builder` ≥1；`test --tests '*TC-B0-02*'` → `0` | Task 1 / Task 10 |
| TC-B0-03 | `Select-String -Path .\apps\android\app\build.gradle.kts -Pattern 'robolectric','isIncludeAndroidResources'` 各 ≥1 + `test --tests '*TC-B0-03*'` → `0`，报告 `skipped` 0 | Task 1 |
| TC-B0-04 | `test --tests '*TC-B0-04*'` → `0`；表集合含 14 个对象、十索引齐、`ip_fts` 建表含 `fts4` | Task 1 / Task 2 |
| TC-B0-05 | `test --tests '*TC-B0-05*'` → `0`；可播集合 = 1（`'SYNCED'` 不算、行数仍 4） | Task 1 / Task 4 |
| TC-B0-06 | `gci .\apps\android\app\schemas -Recurse -Filter *.json` → ≥2 且含 `1.json`；`test --tests '*TC-B0-06*'` → `0` | Task 1 / Task 2 |
| TC-B0-07 | `test --tests '*TC-B0-07*'` → `0`；`user_version` 三次同为 `1`、表名集合两次相同 | Task 1 / Task 2 |
| TC-B0-08 | `test --tests '*TC-B0-08*'` → `0`；`MATCH 'xingjichuanyue'` / `'xj*'` / `'Interstellar'` / `'星际*'` 各回 `ip-1` | Task 3 / Task 6 |
| TC-B0-09 | `Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'fts5','UNINDEXED','tokenize'` → 0 命中 + `test --tests '*TC-B0-09*'` → `0` | Task 1 |
| TC-B0-10 | `test --tests '*TC-B0-10*'` → `0`；五次脏 MATCH 全空、`SQLiteException` 0、`total = 0` 且 `hasMore = false` | Task 6 |
| TC-B0-11 | `test --tests '*TC-B0-11*'` → `0`；删行后重建，`COUNT(ip_fts) = COUNT(ip_node)`；`'xj*'` 命中集合 = {`ip-1`,`ip-2`} | Task 3 |
| TC-B1-01 | `test --tests '*TC-B1-01*'` → `0`；同版本二导三表行数与 `updated_at` max 不变、版本 `v1` | Task 3 |
| TC-B1-02 | `test --tests '*TC-B1-02*'` → `0`；坏片后五个行数与 `fragmentVersion:ip = v1` 全不变 | Task 3 |
| TC-B1-03 | `test --tests '*TC-B1-03*'` → `0`；三次 `Rejected` 的 `code` 互不相同、`sync_baseline` 行数不变 | Task 3 |
| TC-B1-04 | `test --tests '*TC-B1-04*'` → `0`；空片回 `Accepted(v3)`、`ip_node` / `ip_fts` 行数不变 | Task 3 |
| TC-B1-05 | `test --tests '*TC-B1-05*'` → `0`；首屏 20 条、第 2 页 5 条、交集空、`total = 25` | Task 4 |
| TC-B1-06 | `test --tests '*TC-B1-06*'` → `0`；`tvseries` 2 条含「第 1 季」/「第 2 季」、`music` 12 条、`album` 与 `audiobook` 各 1 条不重复 | Task 4 |
| TC-B1-07 | `test --tests '*TC-B1-07*'` → `0`；`offset = 1000` 空页 + `hasMore = false`；`limit = -5` 返回 ≤20 条 | Task 4 |
| TC-B1-08 | `test --tests '*TC-B1-08*'` → `0`；六入口 0 值置灰无角标、`items.size = 3`（Q-7 裁 A）、1 张时 `autoPlayMs = 0` | Task 4 |
| TC-B1-09 | `test --tests '*TC-B1-09*'` → `0`；剧集 `tabs.size = 2`、电影与短视频 `tabs` 空、`pending` 物料不返回 | Task 5 |
| TC-B1-10 | `test --tests '*TC-B1-10*'` → `0`；无效 / 空串 / 已删三次同形态整页空，不抛异常 | Task 5 |
| TC-B1-11 | `test --tests '*TC-B1-11*'` → `0`；空季 `items.list = []` 且 `empty` 非空；虚拟第 1 季不落表 | Task 5 |
| TC-B1-12 | `test --tests '*TC-B1-12*'` → `0`；id 序列前 5 = `ip-b, ip-a, ip-c, ip-d, ip-e` | Task 6 |
| TC-B1-13 | `test --tests '*TC-B1-13*'` → `0`；`bogus` / null 结果与 `all` 逐条相同、不抛异常 | Task 6 |
| TC-B1-14 | `test --tests '*TC-B1-14*'` → `0`；拼音命中高亮落在 `zh_name` 原文、区间按 UTF-16 | Task 6 |
| TC-B1-15 | `test --tests '*TC-B1-15*'` → `0`；建议两次均 5 条、`getHistory('video').size = 10`、两 scope 各 1 条 | Task 6 |
| TC-B2-01 | `test --tests '*TC-B2-01*'` → `0`；94% `finished = 0`、95% `finished = 1` 且 `play_count = 1`、行数 1 | Task 7 |
| TC-B2-02 | `test --tests '*TC-B2-02*'` → `0`；暂停 / 续播 / 拖动后 `play_count` 恒 1、`position_ms = 80000` | Task 7 |
| TC-B2-03 | `test --tests '*TC-B2-03*'` → `0`；`duration_ms = 0` 不置完成、无 `ArithmeticException` / NaN | Task 7 |
| TC-B2-04 | `test --tests '*TC-B2-04*'` → `0`；4.9s 写 0 次、5.0s 1 次、暂停 +1、退出 +1，`updated_at` 递增 | Task 7 |
| TC-B2-05 | `test --tests '*TC-B2-05*'` → `0`；`getResume` 三态 `0` / `80000` / `0`（毫秒） | Task 8 |
| TC-B2-06 | `test --tests '*TC-B2-06*'` → `0`；`season-1` / `album-1` / `material-1` 不落记录、行数不变 | Task 7 |
| TC-B2-07 | `test --tests '*TC-B2-07*'` → `0`；季组 `last.ipId = 'ep-2'`、`getHomePlayback(2)` 每组 ≤2 | Task 8 |
| TC-B2-08 | `test --tests '*TC-B2-08*'` → `0`；写入 `dirty = 1`、`ackPending` 后 0 且 `uploaded_at` 非空、二次导出不含该 IP | Task 9 |
| TC-B2-09 | `test --tests '*TC-B2-09*'` → `0`；未回执 `dirty` 仍 1、批次 1 条且 `position_ms = 9000` | Task 9 |
| TC-B2-10 | `test --tests '*TC-B2-10*'` → `0`；更早忽略、同时间取本地（`position_ms = 5000`）、更晚覆盖且计数取大 | Task 9 |
| TC-B2-11 | `test --tests '*TC-B2-11*'` → `0` 且 `exportPending(1000)` = 200；`Select-String -Path .\apps\android\app\src\main\java\com\keeper\sync -Recurse -Pattern 'playback_record'` → 0、`applyRemote` ≥1 | Task 9 |
| TC-B3-01 | `test --tests '*TC-B3-01*'` → `0`；人工真机视频 / 音频各 ≤2s 起播，`TC-B3-01-a.png` / `-b.png` / `-log.txt` | Task 10 |
| TC-B3-02 | `test --tests '*TC-B3-02*'` → `0`；人工点 `ip-broken` 弹「文件缺失」且日志无 `createPlayer`、`FATAL` 0 | Task 10 |
| TC-B3-03 | `test --tests '*TC-B3-03*'` → `0`；`seekTo` 落 `[79000, 81000]`；人工起点 ≈80s（±1s） | Task 10 |
| TC-B3-04 | `test --tests '*TC-B3-04*'` → `0`；人工五项（进度气泡 / 亮度 / 音量不动铃声 / 三档倍速与退出回 1× / 全屏转横屏），`TC-B3-04-a..d.png` | Task 11 |
| TC-B3-05 | `test --tests '*TC-B3-05*'` → `0`；人工长按 / 双击留痕（不出现 2x 与点赞动画）、倍速页面存活期不被重置 | Task 11 |
| TC-B3-06 | `test --tests '*TC-B3-06*'` → `0`；`dx = dy` 走亮度 / 音量、越界夹到 `duration_ms` / `0` | Task 11 |
| TC-B3-07 | `test --tests '*TC-B3-07*'` → `0`；人工音轨切换后 `createPlayer` 计数不变、SRT 与 VTT 同时刻差 ≤0.5s | Task 11 |
| TC-B3-08 | `test --tests '*TC-B3-08*'` → `0`；人工 ASS 纯文本无 `{\an8}` 残留；`Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'libass','ass_'` → 0 | Task 11 |
| TC-B3-09 | `test --tests '*TC-B3-09*'` → `0`；人工 BOM / GBK 正常、`junk.srt` 给「字幕无法解析」且 `FATAL` 0 | Task 11 |
| TC-B3-10 | `test --tests '*TC-B3-10*'` → `0`；人工音轨弹层 ≥1 项「无」、字幕弹层只剩「关闭」、点击不崩 | Task 11 |
| TC-B3-11 | `test --tests '*TC-B3-11*'` → `0`；人工按 Home 仍出声、`dumpsys media_session` 含 `com.keeper` 与 `state=3`、通知动作 ≥3 | Task 12 |
| TC-B3-12 | `test --tests '*TC-B3-12*'` → `0`；人工 `pm revoke POST_NOTIFICATIONS` 后仍后台出声、有「通知已关闭，锁屏无法控制」说明 | Task 12 |
| TC-B3-13 | `test --tests '*TC-B3-13*'` → `0`；人工 `am kill` 后重进起点落 `[55000, 65000]` | Task 12 |
| TC-B3-14 | `test --tests '*TC-B3-14*'` → `0`；人工飞行模式视频 / 音频各 30s 不断，`adb logcat -d` 检索 `UnknownHostException` / `ConnectException` → 0 | Task 10 |
| TC-B3-15 | `test --tests '*TC-B3-15*'` → `0`；人工两段文案逐字不同、两次都无 `createPlayer` | Task 10 |
| TC-B3-16 | `test --tests '*TC-B3-16*'` → `0`；人工 `synced` 但文件删后直接给「文件缺失」，巡检置 `missing` 不删行 | Task 10 |
| TC-B3-17 | `test --tests '*TC-B3-17*'` → `0`；真值表只 A 可播、B/C/D/E 全 false、无物料不 NPE | Task 4 / Task 10 |
| TC-B4-01 | `test --tests '*TC-B4-01*'` → `0`；人工对照 `home` / `videoHome` / `soundHome` 三份 preview，轮播以 3 张为准，截图 `TC-B4-01-*.png` | Task 14 |
| TC-B4-02 | `test --tests '*TC-B4-02*'` → `0`；人工三种库（全空 / 只有视频 / 只有音频）三页文案齐、置灰位不跳 | Task 13 / Task 14 |
| TC-B4-03 | `test --tests '*TC-B4-03*'` → `0`；人工 0 不显示 / 120 条显示 `99+` / 切到即清零只清一个 / 同步项跑时旋转 | Task 14 |
| TC-B4-04 | `test --tests '*TC-B4-04*'` → `0`；人工对照 `videoDetail` / `soundDetail` 两份 preview（剧集两栏 Tab、电影无 Tab、有声书五档 + 定时关闭） | Task 14 |
| TC-B4-05 | `test --tests '*TC-B4-05*'` → `0`；人工无效 id 整页「找不到这个专辑」、空专辑介绍区 + 列表空态 | Task 14 |
| TC-B4-06 | `test --tests '*TC-B4-06*'` → `0`；人工 50 集无分段栏、51 集两段 `1-50` / `51-51`、120 集三段且切段不跳页 | Task 14 |
| TC-B4-07 | `test --tests '*TC-B4-07*'` → `0`；人工三套占位文案、历史按 scope 分池、建议 ≤5 带高亮 | Task 14 |
| TC-B4-08 | `test --tests '*TC-B4-08*'` → `0`；人工计数按 IP 去重、`pending` 不带出、chip 只列有结果类型、三档排序即时生效 | Task 14 |
| TC-B4-09 | `test --tests '*TC-B4-09*'` → `0`；人工 0 结果三段建议 + 计数行隐藏 + 注明范围；失败内嵌重试保留旧结果 | Task 13 / Task 14 |
| TC-B4-10 | `test --tests '*TC-B4-10*'` → `0`；人工空态与「没有更多」两形态、单条 toast、危险 confirm、二级页无底部导航 | Task 14 |

## 附录 B 计划门记录（gate-record）

| 检查项 | 判据 | 结果 | 证据 | 核对人 | 日期 |
|---|---|---|---|---|---|
| spec 覆盖：每条 R 有 Task 承接 | 49 条 R 全部落 Task 1–14 | 通过 | spec §2 承接表 49 行逐条对应本文件 Task 的 Files 清单 | 待填 | 2026-12-24 |
| TC 认领闭合 | testcase 64 TC − 附录 A 认领集 = ∅，且附录 A 无多余行 | 通过 | `(Select-String -Path .\docs\prds\20261224070147-p6-android-playback-browse\plan.md -Pattern '^\| TC-').Count` → `64`；与 testcase §3 总览 64 行同集 | 待填 | 2026-12-24 |
| 附录 A 第二列为验收命令 | 表头字面等于 `验收命令` | 通过 | 本文件附录 A 表头第二列原文 = `验收命令` | 待填 | 2026-12-24 |
| 无占位符 | 检索 `TBD` / `TODO` / `待实现` 不命中正文（本行判据文字不计） | 通过 | `(Select-String -Path …\plan.md -Pattern 'TBD\|TODO\|待实现').Count` → `1`，唯一命中即本行判据列，正文 0 | 待填 | 2026-12-24 |
| 每 Task 可独立验收 | 14 个 Task 各有一行验收段，且含可跑命令与期望 | 通过 | `(Select-String -Path …\plan.md -Pattern '^\*\*验收\*\*').Count` → `14` | 待填 | 2026-12-24 |
| 门 1 覆盖闭合 | spec S 表 55 行；每行有条款 / TC / 落点；单行挂 TC ≤ 3；64 条 TC 全被引用、无幽灵 TC | 通过 | `(Select-String -Path …\spec.md -Pattern '^\| S-\d').Count` → `55`；`(… testcase.md -Pattern '^\| TC-').Count` → `64`；S 表最长挂 TC 为 3（仅 `S-34`）、S 表引用到的 TC 去重后 = `64` | 待填 | 2026-12-24 |
| 门 2 需求点闭合 | PRD V-1..V-18 ↔ testcase §2 V 表 ↔ spec §2 R 承接表 双向差集为空 | 通过 | `^\| V-\d` 在 testcase 计 18、PRD §5.2 为 V-1..V-18；`^\| R-\d` 计 49、spec §2 承接表 49 行，差集 0 | 待填 | 2026-12-24 |
| 排他项未进步骤 | Task 步骤不出现存储管理（`listStorage` / `getStorageSummary`）、画中画 / 投屏、ASS 特效渲染、双指捏合实现 | 通过 | `(Select-String -Path …\plan.md -Pattern 'listStorage\|getStorageSummary\|PictureInPicture\|libass').Count` → `6`，全部落在禁止句或检索命令（Global Constraints 第 9 条、Task 4「不出现」约束、Task 11「命中 0」约束、Task 11 验收、附录 A 的 `TC-B3-08` 行、本行命令自身）；无一条是实现步骤 | 待填 | 2026-12-24 |
| 库名与 `exportSchema` 一致 | 两个新库文件名与 `exportSchema = true` 在 spec §3.2、Task 1、Task 2、Global Constraints 四处同值 | 通过 | 四处均为 `keeper-library.db` / `keeper-playback.db` + `exportSchema = true`；P4 `KeeperDatabase` 标「不改」 | 待填 | 2026-12-24 |
| 轮播张数口径单值 | 全文轮播张数只写 `3`（`CAROUSEL_LIMIT = 3` 与 `items.size = 3`），不出现按 5 判的期望 | 通过 | `(Select-String -Path …\plan.md -Pattern 'CAROUSEL_LIMIT').Count` → `2`（Task 4 步骤的 `CAROUSEL_LIMIT = 3` + 本行命令自身）；`items.size = 3` 出现在 Task 4 验收与附录 A 的 `TC-B1-08` 行；`5 张` 检索 → `1` 命中，唯一命中即本行证据文字自身，正文 0 | 待填 | 2026-12-24 |
| 前置 PRD 出口 | P4 的真机联调（A-01）与 P2 / P3 人工点验未做；P6 的 B3 / B4 人工项建议与那一轮併做 | 未过 | P4 plan 附录 B「人工项」仍属人工；本文件 B0–B2 不依赖这些人工项 | 待填 | 2026-12-24 |

> `current.json` 条目：不适用——本仓无 superpowers 的 `current.json` 机制，进度以本文件勾选状态为准。

---

## 实施进度（2026-12-24）

| Task | 状态 | 落地文件 | 证据 | 备注 |
|---|---|---|---|---|
| Task 1（B0） | 完成 | `app/build.gradle.kts`（`media3Version = "1.5.0"` 三构件、`robolectric:4.14.1`、`testOptions.unitTests.isIncludeAndroidResources`、KSP `room.schemaLocation`）；`.../library/db/` 12 个实体 + `LibraryDao` / `ImportDao` / `SearchDao` + `KeeperLibraryDatabase`；`app/src/test/java/com/keeper/library/db/LibrarySchemaTest.kt` | `.\gradlew.bat -I … test` → `BUILD SUCCESSFUL`；`testDebugUnitTest` 报告 `tc_b0_01`..`tc_b0_09` 全部命中，`failures=0` | 媒体库 11 表 + `ip_fts`；`app/schemas/com.keeper.library.db.KeeperLibraryDatabase/1.json` 已生成 |
| Task 2（B0） | 完成 | `.../playback/{PlaybackDatabase,PlaybackRecordEntity,PlaybackMetaEntity,PlaybackDao}.kt`；`app/src/test/java/com/keeper/playback/PlaybackSchemaTest.kt` | 同一命令 `BUILD SUCCESSFUL`；`tc_b0_04` / `tc_b0_06` / `tc_b0_07` 命中，`failures=0` | `app/schemas/com.keeper.playback.PlaybackDatabase/1.json` 已生成 |
| Task 3（B1） | 完成 | `.../library/ImportService.kt`；`ImportDao` 扩 9 个方法；`app/src/test/java/com/keeper/library/ImportServiceTest.kt` | `testDebugUnitTest --tests '*ImportServiceTest*'` → `BUILD SUCCESSFUL`；`tc_b1_01`..`tc_b1_04` 与 `tc_b0_11` 命中 | 版本键 `fragmentVersion:{type}`；坏片单事务回滚；空片只前移版本 |
| Task 4（B1） | 完成 | `.../library/{LibraryVm,LibraryService}.kt`；`LibraryDao` 增 `browseRows` / `countBrowse` / `playableRows`；`app/src/test/java/com/keeper/library/LibraryBrowseTest.kt` | `testDebugUnitTest --tests '*LibraryBrowseTest*'` → `BUILD SUCCESSFUL`；`tc_b1_05`..`tc_b1_08` 与 `tc_b3_17` 命中 | `CAROUSEL_LIMIT = 3`（Q-7 裁 A）；`sync_state` 只认 `synced` 字面量 |
| Task 5（B1） | 完成 | `LibraryService` 增 `getDetail` / `getAlbumGroup` / `getMaterials`；`LibraryDao` 增 `childRows` / `syncedMaterials` / `seasonOfEpisode` / `virtualSeasonCandidates` / `creditsRows`；`app/src/test/java/com/keeper/library/LibraryDetailTest.kt` | `testDebugUnitTest --tests '*LibraryDetailTest*'` → `BUILD SUCCESSFUL`；`tc_b1_09`..`tc_b1_11` 命中 | 虚拟第 1 季只在查询层合成，`ip_node.kind='season'` 行数不变；无效 id 三次一致返回 null |
| Task 6（B1） | 完成 | `.../library/SearchService.kt`；`LibraryDao` 增搜索三源与历史四方法；`app/src/test/java/com/keeper/library/SearchServiceTest.kt` | `testDebugUnitTest --tests '*SearchServiceTest*'` → `BUILD SUCCESSFUL`；`tc_b1_12`..`tc_b1_15` 命中 | 中文走主表 LIKE（FTS4 丢弃 CJK），拼音用注入 `romanizer`；建议 ≤5 条且不带高亮；历史每 scope 10 条 |
| Task 7（B2） | 完成 | `.../playback/PlaybackRecordService.kt`；`PlaybackDao` 增 `listRecent` / `count`；`app/src/test/java/com/keeper/playback/PlaybackWriteTest.kt` | `testDebugUnitTest --tests '*PlaybackWriteTest*'` → `BUILD SUCCESSFUL`；`tc_b2_01`..`tc_b2_06` 命中 | 5 秒节拍由注入 `clock` 判；`play_count` 只在本次播放首次跨 95% +1；非终端 IP 显式返回 false 不写行 |
| Task 8（B2） | 完成 | `LibraryService` 增 `rollup` / `getHomePlayback`；`LibraryVm` 增 `PlaybackGroupVM`；`LibraryDao` 增 `groupOf` / `albumItemCount`；`app/src/test/java/com/keeper/library/LibraryRollupTest.kt` | `testDebugUnitTest --tests '*LibraryRollupTest*'` → `BUILD SUCCESSFUL`；`tc_b2_07` 命中 | 组内 `updatedAt` 最大者为 `lastIpId`；首页每组 ≤2；专辑组 `rollupLabel = 已听 X / Y 首` |
| Task 9（B2） | 完成 | `PlaybackRecordService` 增 `exportPending` / `ackPending` / `applyRemote` 与 `RemoteProgress`；`PlaybackDao` 增 `exportPending` / `ackPending`；`.../sync/ProgressSyncAdapter.kt`；`app/src/test/java/com/keeper/playback/PlaybackSyncTest.kt` | `testDebugUnitTest --tests '*PlaybackSyncTest*'` → `BUILD SUCCESSFUL`；`tc_b2_08`..`tc_b2_11` 命中，`failures=0` | 取走不清 `dirty`、回执同时清 0 与写 `uploaded_at`；`applyRemote` 晚者胜 / 同时间取本地 / 计数取大且 `dirty = 0` 不回流出境；单批夹 200；`sync` 包内 `playback_record` 与 `PlaybackDao` 命中 0、`applyRemote` 命中 1 |
| Task 10（B3） | 完成 | `.../player/PlayerController.kt`（含 `PlayerEngine` 接口与 `Media3Engine`）；`app/src/test/java/com/keeper/player/PlayerControllerTest.kt` | `testDebugUnitTest --tests '*PlayerControllerTest*'` → `BUILD SUCCESSFUL`；`tc_b3_01`..`tc_b3_03` 与 `tc_b3_15`..`tc_b3_17` 命中 | 单实例：`engineCreations` 两次 open 仍为 1；`READY` 之后才 `seekTo`（80000 落 `[79000, 81000]`）；`NOT_SYNCED` / `FILE_MISSING` 两段文案不相等且都不构造播放器；`player` 包内 `ExoPlayer.Builder` 命中 1、`android.media` / `VideoView` / `useMedia3` / `fallbackTo` 命中 0 |
| Task 11（B3） | 完成 | `.../player/PlayerScreen.kt`（`PlayerGestures` / `SpeedState` / `PlayerScreenState`）；`.../player/SubtitleSelector.kt`（`SubtitleParser` / `TrackMenus`）；`PlayerController` 增 `selectAudioTrack` / `selectSubtitle`；`app/src/test/java/com/keeper/player/{PlayerGestureTest,SubtitleParserTest}.kt` | `testDebugUnitTest --tests '*PlayerGestureTest*' --tests '*SubtitleParserTest*'` → `BUILD SUCCESSFUL`；`tc_b3_04`..`tc_b3_10` 命中 | 平局按起始半屏分流（左亮度 / 右音量）；`dx` 越界夹 `[0, duration]`；六档 0.5→2.0 循环、有声书五档无 0.5、退出 `reset()` 回 1.0×；切音轨不重建（`engineCreations` 仍 1、`mediaUris` 仍 1）；ASS 剥 `{…}`；BOM / GBK / 坏字幕三态齐；`player` 包内 `setOnLongClickListener` / `GestureDetector` / 双击 / 点赞命中 0，全 `src/main` 内 `libass` / `ass_` 命中 0 |
| Task 12（B3） | 完成 | `.../player/PlaybackService.kt`（`PlaybackService` / `PlaybackSessions` / `PlaybackNotification` / `ForegroundStartGuard`）；`PlayerController` 增 `title` 透传与内核登记；`AndroidManifest.xml` 加 `POST_NOTIFICATIONS` / `FOREGROUND_SERVICE*` 与 `mediaPlayback` 服务；`app/src/test/java/com/keeper/player/PlaybackServiceTest.kt` | `testDebugUnitTest --tests '*PlaybackServiceTest*'` → `BUILD SUCCESSFUL`；`tc_b3_11`..`tc_b3_13` 命中 | 通知标题即曲名、动作 3 个（暂停 / 继续 / 下一首）；`foregroundServiceType` 位含 `mediaPlayback`；权限被拒两异常都被 `ForegroundStartGuard` 吞掉且给「通知已关闭，锁屏无法控制」；被杀恢复落 `[55000, 65000]`；`player` 包内 `http(s)://` / `UnknownHost*` / `OkHttp` 命中 0（TC-B3-14 断网播部分） |
| Task 13（B4） | 完成 | `.../ui/pages/{PageState,PageScaffold,PageHostActivity}.kt`；`.../ui/pages/{home,videoHome,soundHome,videoDetail,soundDetail,album,search,searchResult,records}/*ViewModel.kt`（九个）；`AndroidManifest.xml` 加 `PageHostActivity`；`app/src/test/java/com/keeper/ui/pages/PageStateTest.kt` | `testDebugUnitTest --tests '*PageStateTest*'` → `BUILD SUCCESSFUL`；`tc_b4_02` / `tc_b4_09` / `tc_b4_10` 命中 | 单 Activity 多路由（`PageRoute` 九页）；底部导航五项且二级页 `showsBottomNav = false`；三态互斥、失败保留 `lastData`；空库四页文案各不相同且非空；`ui/pages` 包内 `Dao` / `ip_node` / `playback_record` 命中 0（仅 `material3` 库名导入） |
| Task 14（B4） | 自动化部分完成；人工对照未做 | `LibraryService` 增 `tabBadge` / `markTabSeen` / `segmentTabs`，`LibraryDao` 增 `countNewSince`；`AlbumPageData.segments`；`SearchService` 注入可播过滤（与 `isPlayable` 同一口径）；`HomeViewModel.sections`；`SearchResultData.chips` / `showCount`；`app/src/test/java/com/keeper/ui/pages/PageWiringTest.kt` | `gradlew test` → `BUILD SUCCESSFUL`（18 个测试类 / 87 用例 / failures 0）；`tc_b4_03` / `tc_b4_05` / `tc_b4_06` / `tc_b4_08` / `tc_b4_10` 命中 | 角标 0 不显示、>99 为 `99+`、只清被切那一个（`library_meta['tabSeenAt:{scope}']`）；分段栏 50 不出 / 51 两段 / 120 三段；占位按 scope、历史分池、建议夹 5；pending 物料不进结果（搜索与可播同口径）；记录页空态与「没有更多」两种形态。**人工项 TC-B4-01/04/07/08（preview 逐区截图）待真机执行** |
| 全 14 个 Task | 代码与自动化用例完成 | 见上 | 全量 `gradlew test` 绿 | 遗留：`TC-B3-14`、`TC-B4-01/04/07/08` 的人工判据需真机与九个 `preview.html` 逐区对照 |

实测两处与原文偏差，已同步：①`@Database` 注解是编译期保留，运行期反射取不到 `exportSchema`，`TC-B0-06` 改按源码文本 + schema JSON 判；②FTS4 默认 simple 分词丢弃 CJK，中文检索改走主表 `zh_name LIKE`（见 spec §3.2 实测修正）。
