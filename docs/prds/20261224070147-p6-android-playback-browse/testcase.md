# P6 Android 播放与浏览 — 测试用例（testcase）

> **设计档**：全量（PRD §5.1 的 18 个功能点 F-P6-01..F-P6-18 逐个展开，不做抽样，不留空档；按「正例 / 负例（失败面）/ 边界」三向派生，F 级 3–4 条，逐条列在 §5.1 覆盖账）
> **N=3**：每个功能点至少 3 条；硬约束「负例 + 边界 ≥ 正例」逐 F 成立（F 级最紧的两处为 F-P6-05、F-P6-18 的 2 正 = 1 负 + 1 边），全局 26 + 18 = 44 ≥ 20。
> **编写者**：senior-sdet
> **独立性声明**：本席未参与 P6 PRD 起草，也未参与 Q-1..Q-8 的八项裁定；本文件只依 `docs/prds/20261224070147-p6-android-playback-browse/index.md`（已定稿，唯一需求源）逐条折用例，只记录测试设计与判据，不改 PRD、不改 `docs/prds/20261220220000_Begin/**` 设计稿、不改 `apps/android` 任何代码，不裁决 PRD 与设计稿之间的口径分歧（分歧一律进 §6.3 问题项）。
> **被测件**：仓库 `d:\Seed\video-keeper` 的 P6 交付面 —— `apps/android`（媒体库十一张普通表 + `ip_fts`、播放记录两表、分片导入器、`browse`/`getQuickEntries`/`getCarousel`/`getDetail`/`getAlbumGroup`/`search`/`suggest`/历史、播放记录服务、Media3 播放器与五项手势、音轨字幕切换、后台播放与媒体会话、九个页面与三态）
> **依据件**：`docs/prds/20261224070147-p6-android-playback-browse/index.md`（唯一需求源，已定稿）；口径只读参考 `docs/prds/20261220220000_Begin/` 下的 `servcies/android/library/index.md`、`servcies/android/playback/index.md`、`ui/android/pages/{home,videoHome,soundHome,videoDetail,soundDetail,album,search,searchResult,records,layout}/index.md`、`types/android/pages.md`、`types/android/ui.md`
> **执行环境**：Windows 10/11 + PowerShell 5；Android 侧 Gradle 包装器 `apps/android/gradlew.bat`；JVM 单测入口 `apps/android/gradlew.bat test`（Room/FTS 走 Robolectric 跑真 SQLite）；JDK 17 取 `$env:USERPROFILE\.keeper-toolchain\jdk-17`（**本席未跑命令，该目录是否存在需执行人先 `Test-Path` 确认**）；依赖镜像走 `$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle`（`mirror-init.gradle:1`「仅本机镜像加速：把 google / mavenCentral / gradlePluginPortal 指向阿里云镜像」）；真机类用例要求 Android 8.0（API 26）以上一台，USB 调试可用

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| Android 测试命令 | 每条自动化用例固定三段：`$env:JAVA_HOME="$env:USERPROFILE\.keeper-toolchain\jdk-17"` → `cd d:\Seed\video-keeper\apps\android` → `.\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-Bx-yy*'`，最后记 `$LASTEXITCODE` | 依赖镜像来自 `mirror-init.gradle:1`；`-I` 必须在 task 之前；期望末值 `0` |
| 测试名带 TC ID | 每个 JVM 单测的类名或方法名必须含本文件 ID（如 `class TcB0_04SchemaTest` / `fun tc_b0_04_allTablesExist()`），跑完用 `Select-String -Path .\app\build\test-results\test\*.xml -Pattern 'TC-B0-04'` 命中 ≥ 1 | 否则门禁只证明「没报错」，不证明「这条跑了」 |
| Room 跑真 SQLite | 单测用 `Room.inMemoryDatabaseBuilder(context, KeeperLibraryDatabase::class.java)`（Robolectric `ApplicationProvider.getApplicationContext()`），不开 `allowMainThreadQueries` 以外的桩；FTS 用例必须打在真虚拟表上，不许用内存 Map 模拟 | PRD V-2 明写「单测（Robolectric）」`index.md:186`；PRD §7 遗留 3 要求 B0 引入 Robolectric `index.md:241` |
| 可播口径（三条一起判） | 可播 = 物料记录存在 **且** 文件存在 **且** `material.sync_state = 'synced'`，缺一不算；搜索/首页/结果页/记录页同一口径，不得各写一套 | PRD `index.md:34`「物料记录存在、文件存在且 `sync_state = 'synced'`；页面与服务不得各自解释」；PRD §1.5 冲突二把搜索页按三条执行 `index.md:85` |
| 不测项（Q 裁定，出现即越界用例） | 不测系统 `MediaPlayer`/`VideoView`（Q-1）；不测存储管理列表与 `getStorageSummary`（Q-2）；不测 ASS 特效渲染（Q-3）；不测 FTS5（Q-5）；不测画中画与投屏（Q-6）；不测长按快进与双击点赞（Q-8）；不测 PC 侧、抓取、字幕补齐（P5）、设置与诊断（P7） | Q-1 `index.md:17`、Q-2 `index.md:18`、Q-3 `index.md:19`、Q-5 `index.md:21`、Q-6 `index.md:22`、Q-8 `index.md:24`；Q-2 另注「存储管理不在 P6」 |
| 数量口径 | 轮播上限 **3 张**（Q-7 已裁 A，与设计稿同值）；每 Tab 每页 **20 条**（Q-7） | PRD `index.md:23`「轮播 **3 张**（按设计 `videoHome/index.md:38`）…每 Tab 20 条分页」；`videoHome/index.md:38`「取**最近上传的 3 个对象**」 |
| 播放器口径 | 只用 **Media3 ExoPlayer**；出现 `androidx.media3` 以外的播放实现（系统 `MediaPlayer`、`VideoView`、自研解码）判失败；视频与音频共用同一套控制层 | Q-1 `index.md:17`；F-P6-11 `index.md:172`「播放器（Media3、视频/音频同一套控制）」 |
| 时间类判据 | 一律「注入时钟 + 单测」：5 秒写入节拍、30 秒同步卡残留、300ms 搜索防抖、20s 封面旋转都不真等；真等只出现在人工项并写明等待时长 | 见 TC-B2-04、TC-B4-01 判据；与 P4 范式一致 |
| 判据来源标注 | 每条标「直引」或「派生」：直引 = PRD 明文可机判（V 判据、F 描述原话、已裁的 Q-1..Q-8）；派生 = PRD 未写细节，由本席按 PRD 意图补的可机判形态，需开发确认 | 同 P3/P4 范式 |
| 人工项写法 | 每条人工判据写明「谁看、看什么、留什么证据（截图 / logcat / dumpsys 关键字）」，并点名对照的 `preview.html` | §5.3 清单逐条给 |
| 代码检索类判据 | 一律写死「命中 0」或「命中 ≥ 1」，命令给到 `Select-String -Path … -Recurse -Pattern …`，不用人眼代替 | 如 TC-B0-02、TC-B2-11 |
| 库与命名（派生） | 本文件按「B0 新建 `KeeperLibraryDatabase`（媒体库十一表 + `ip_fts`）」与「播放记录两表同库或独立 `KeeperPlaybackDatabase` 二选一」两种形态都判，判据只要求「表在、列对、可查」，不锁库名；库名由 B0 的 spec 定 | 现状库名 `KeeperDatabase` 只有六表（`KeeperDatabase.kt:132`「abstract class KeeperDatabase : RoomDatabase() {」），见 §6.3 第 9 条 |
| 术语 | 见附录 A | 中文解释非空 |

仓库现状基线（逐条带锚，本席已读原文核实；**不得把下列任何一项写成「已存在」**）：

| # | 事实 | 锚 |
|---|---|---|
| 1 | Android 依赖里**没有** Media3、**没有** Robolectric，测试只有 JUnit4 | `apps/android/app/build.gradle.kts:49`「testImplementation("junit:junit:4.13.2")」；全目录检索 `media3` / `robolectric` 命中 0 |
| 2 | Room 只有同步六表，且**不导出** schema | `apps/android/app/src/main/java/com/keeper/sync/db/KeeperDatabase.kt:130`「exportSchema = false,」、`:129`「version = 1,」 |
| 3 | **没有**媒体库表（`ip_node` / `material` …）、**没有**播放记录表 | `KeeperDatabase.kt:121-128` 实体清单只有 `SyncTaskEntity`…`SyncMetaEntity` 六项 |
| 4 | 只有两个 Activity（登录 + 同步中心），没有九个页面 | `apps/android/app/src/main/AndroidManifest.xml:12`「android:name=".ui.sync.SyncCenterActivity"」、`:15`「android:name=".auth.LoginActivity"」 |
| 5 | 同步内核是纯逻辑层，表与 IO 明写留给 P6 | `apps/android/app/src/main/java/com/keeper/sync/SyncCore.kt:5`「不含 Room / 网络：表结构与 IO 在 P6 接上，本层可全 JVM 单测。」 |
| 6 | 已有三个 JVM 单测文件，入口通 | `apps/android/app/src/test/java/com/keeper/sync/SyncCoreTest.kt`、`apps/android/app/src/test/java/com/keeper/ui/sync/SyncUiStateTest.kt`、`apps/android/app/src/test/java/com/keeper/auth/SessionStoreTest.kt` |
| 7 | Gradle wrapper 齐全；仓库源是 `google()` / `mavenCentral()`，离线靠 init script 加镜像 | `apps/android/gradlew.bat`（存在）；`apps/android/settings.gradle.kts:3`「google()」；`C:\Users\HuangChunhua\.keeper-toolchain\mirror-init.gradle:1`「仅本机镜像加速：把 google / mavenCentral / gradlePluginPortal 指向阿里云镜像」 |
| 8 | `minSdk 26` / `compileSdk 35`（Q-5 选 FTS4 的根因） | `apps/android/app/build.gradle.kts:10`「compileSdk = 35」、`:14`「minSdk = 26」 |
| 9 | 九页一页都没有；只有同步中心的 Compose 屏 | `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`；`AndroidManifest.xml` 两条 `<activity` |
| 10 | 九页的 `preview.html` 全在，可作人工对照基线 | `docs/prds/20261220220000_Begin/ui/android/pages/{home,videoHome,soundHome,videoDetail,soundDetail,album,search,searchResult,records,layout}/preview.html`（Glob 命中 10 个） |

---

## 1 R 表（需求点 → PRD 依据锚）

> 每条 R 给三段式锚：**F 编号 + V 编号 + PRD 小节**，再补一条设计源 `path:line`（附该行原文子串）。依据锚 ≥ 2 项且来自 ≥ 2 个不同文件。设计源路径前缀统一为 `docs/prds/20261220220000_Begin/`。

| R 编号 | 需求点 | PRD 依据锚（F + V + 小节 + 设计源） |
|---|---|---|
| R-01 | 播放器内核接 **Media3 ExoPlayer**（含 `media3-exoplayer` / `media3-session`），不引系统 `MediaPlayer` / `VideoView`，不留双实现分支 | F-P6-01；V-1；§0 Q-1、§5.2；`index.md:17`「已裁：**B**」；`videoDetail/index.md:3`「播放器承载所有手势（进度、亮度、音量、倍速、全屏）」 |
| R-02 | B0 引入 Robolectric 测试栈并开 `unitTests.isIncludeAndroidResources = true`，使 Room/FTS 可在无设备环境下跑真 SQLite | F-P6-01；V-1、V-2；§7 遗留 3；`index.md:241`「Robolectric 依赖需在 B0 引入（本机此前只有 JUnit4），用于 Room/FTS 的 JVM 单测」；`apps/android/app/build.gradle.kts:49`「testImplementation("junit:junit:4.13.2")」 |
| R-03 | 媒体库十一张普通表 + `ip_fts` + `playback_record` / `playback_meta` 全部落 Room，列名与设计 DDL 逐字一致 | F-P6-02；V-1；§4 B0、§5.1；`library/index.md:63`「CREATE TABLE ip_node (」；`playback/index.md:56`「CREATE TABLE playback_record (」 |
| R-04 | `material.sync_state` 默认 `pending`，值域 `pending` / `synced` / `missing`；`(kind, sync_state)` 有索引；查询侧只认 `synced` 字面量 | F-P6-02；V-1、V-15；§1.1；`library/index.md:135`「sync_state     TEXT NOT NULL DEFAULT 'pending'」；`library/index.md:139`「CREATE INDEX idx_material_kind ON material(kind, sync_state);」 |
| R-05 | 迁移可建空库、重复打开幂等、`exportSchema = true` 且 schema JSON 落盘（后续迁移测试的基线） | F-P6-02；V-1；§4 B0、§6 风险；`index.md:216`「导出 schema（本轮 `exportSchema=true`），迁移测试先行」；`KeeperDatabase.kt:130`「exportSchema = false,」 |
| R-06 | `ip_fts` 用 **FTS4**（Room `@Fts4`），五列 `ip_id` / `zh_name` / `foreign_name` / `pinyin` / `initials`，**不带** `UNINDEXED` 与 `tokenize` 修饰 | F-P6-03；V-2；§0 Q-5、§7 遗留 1；`index.md:239`「改为 `fts4` 并去掉 `UNINDEXED` 与 `tokenize`（FTS4 不支持这两个修饰），字段不变」；`library/index.md:168`「CREATE VIRTUAL TABLE ip_fts USING fts4(」 |
| R-07 | FTS 可查中文标题、全拼、首字母前缀（`xingjichuanyue` / `xj*` 命中「星际穿越」） | F-P6-03；V-2；§5.2 V-2；`index.md:186`「插入 `ip_node` 后 `MATCH '行'` 与 `MATCH 'xing'` 均命中；`initials` 前缀命中」；`search/index.md:69`「`xingji`、`xingjichuanyue`、`xj` 都能命中「星际」「星际穿越」」 |
| R-08 | FTS 与主表一致性：导入时重建对应片段；启动校验行数，不一致按类型重建 | F-P6-03；V-2；§6 风险；`index.md:211`「启动校验行数，不一致按类型重建片段」；`library/index.md:266`「启动时校验行数，不一致则重建该类型片段」 |
| R-09 | 分片导入按 `library_meta.fragmentVersion:{type}` 比对版本，同版本二次导入**不写行**、不重建 FTS | F-P6-04；V-3；§1.1、§4 B1；`index.md:187`「同 `fragmentVersion` 二次导入不写行」；`library/index.md:257`「同步导入只重导**变化的分片**：按 `library_meta.fragmentVersion:{type}` 比对，未变的分片不重建索引」 |
| R-10 | 导入在单事务内按序完成：`ip_node` / `ip_edge` → 物料与绑定 → 该类型 FTS 片段；任一步失败整片回滚（行数、版本、FTS 行数三者都不变） | F-P6-04；V-3；§4 B1；`library/index.md:258`「先写 `ip_node` / `ip_edge`，再写物料与绑定，最后重建该类型的 FTS 片段；失败整片回滚」；`index.md:187`「坏分片抛错且事务回滚（行数与版本都不变）」 |
| R-11 | 非法分片整片拒绝、保留旧库、返回 `Rejected(reason, code)`、**不写基线** | F-P6-04；V-3；§1.1；`library/index.md:264`「分片格式不合法 \| 整片拒绝，保留旧库，返回失败给同步服务；不写入半片数据」；`library/index.md:38`「`Rejected` 时不写基线」 |
| R-12 | `browse` 分页：默认 `limit = 20`、`offset` 越界返回空页且 `hasMore = false`、`total` 为去重总数 | F-P6-05；V-4；§1.1、§0 Q-7；`index.md:188`「`limit=20`、`total` 为去重总数」；`library/index.md:57`「分页 \| `offset/limit`，默认 20；`total` 为当前筛选下的去重总数」；`library/index.md:267`「分页 offset 越界 \| 返回空页与 `hasMore=false`，不报错」 |
| R-13 | `browse` 的 `scope` 语义：`tvseries` 按季一条、`music` 按曲、`album` 按专辑；非法 `scope` 按 `all` 不报错 | F-P6-05；V-4；§1.1；`index.md:188`「季节点一条；`scope` 非法按 `all`」；`library/index.md:41`「`browse` 的 `scope` 用 `MediaCategory`：`tvseries` 按**季**出条、`music` 按曲、`album` 按专辑」；`types/android/ui.md:44`「type MediaScope = "all" \| "video" \| "sound" \| MediaCategory;」 |
| R-14 | `getQuickEntries` 六类计数：分组节点向下找子项、按可播三条口径算、数量 0 时置灰且不显示 0 角标、顺序固定 | F-P6-05、F-P6-16；V-4、V-16；§1.3；`home/index.md:39`「分组节点向下找内容…空分组按 0 计」；`home/index.md:41`「数量为 0 时置灰：入口不隐藏、不换位…**不显示角标**」 |
| R-15 | `getCarousel` 上限 **3 张**（Q-7 裁 A），按「子项最新添加时间」倒序；视频首页轮播是电影 + 季混排、短视频不进；音频首页按专辑内可播子项最新时间 | F-P6-05；V-4、V-16；§0 Q-7；`index.md:23`「轮播 **3 张**」；`videoHome/index.md:38`「取**最近上传的 3 个对象**」；`soundHome/index.md:37`「按**专辑内可播子项的最新添加时间**倒序」 |
| R-16 | `getDetail` 返回 `DetailPageData`：hero + 选集 `list` + `sections` + 可播物料；电影 / 短视频 `tabs` 缺省 | F-P6-06；V-5；§5.2 V-5；`index.md:189`「`getDetail` 返回可播物料」；`types/android/pages.md:155`「interface DetailPageData {」；`videoDetail/index.md:87`「只有一个 Tab 时（电影、短视频）**整条 Tab 栏不渲染**」 |
| R-17 | `getAlbumGroup` 按 `ord` 升序；季无子项返回空页不报错；「虚拟第 1 季」在查询层合成、不落 `ip_node` | F-P6-06；V-5；§3.3；`index.md:189`「`getAlbumGroup` 按 `ord` 排序，季无子项时返回空页不报错」；`library/index.md:239`「聚合页子项 \| `ip_edge(parent_id=nodeId, relation='season_episode'/'album_item')` 按 `ord`」；`library/index.md:245`「季的「虚拟第 1 季」在查询层合成，不落 `ip_node`」 |
| R-18 | 聚合页类型判定**只看子项 `content_type`**（季 / 音乐专辑 / 有声书三形态）；无效 id 整页提示、不渲染半屏空壳 | F-P6-06、F-P6-17；V-5、V-17；§1.3；`album/index.md:29`「判定**只看子项的 `contentType`**」；`album/index.md:172`「`albumId` 无效 \| 整页「找不到这个专辑」+ 返回」 |
| R-19 | 搜索四档相关性：标题开头 > 标题包含 > 拼音命中 > 其他字段；同档按 `created_at` 降序 | F-P6-07；V-6；§1.1；`index.md:190`「标题开头 > 标题包含 > 拼音 > 其他；同档 `created_at` 降序」；`library/index.md:55`「`relevance` 档位 \| 标题开头 > 标题包含 > 拼音命中 > 其他字段…；同档按 `created_at` 降序」 |
| R-20 | `scope` 是硬边界：范围外不查、不进历史、不进建议；非法值按 `all` 不报错 | F-P6-07；V-6、V-7；§1.3；`search/index.md:25`「范围是**硬边界**：范围外的内容不参与搜索，也不会出现在历史与建议里」；`search/index.md:26`「无效值按「全部」处理，不报错、不出空页」 |
| R-21 | 搜索高亮只标标题（`zh_name` / `foreign_name`），拼音命中时高亮**原文**，区间按 UTF-16 下标 | F-P6-07；V-6；§3.3；`index.md:144`「搜索高亮只标标题字段」；`library/index.md:53`「搜索高亮 \| 只标 `zh_name` / `foreign_name`，不标副行；拼音命中时高亮原文」；`types/android/ui.md:161`「/** 高亮区间（按 UTF-16 下标），渲染层只染标题 */」 |
| R-22 | `suggest` 最多 5 条、只取标题与拼音命中、排序与结果页同规则、无建议不显示建议区 | F-P6-07；V-7；§1.3；`index.md:191`「建议 ≤5 条」；`library/index.md:54`「建议 \| 最多 5 条，只取标题与拼音命中，按 `relevance` 同规则排序」；`search/index.md:86`「输入建议（下拉最多 5 条）只取标题（含拼音）命中的前 5 条」 |
| R-23 | 搜索历史以 `(word, scope)` 为主键覆盖写、每 scope 各 10 条、不同 scope 互不影响、不上传 | F-P6-07；V-7；§1.1；`index.md:191`「历史按 `(word, scope)` 覆盖写；不同 scope 互不影响」；`library/index.md:156`「PRIMARY KEY (word, scope)」；`search/index.md:94`「保存最近 **10 条**…**按 scope 各自计数**，不是全局共 10 条」 |
| R-24 | 完成判定 `positionMs / durationMs ≥ 95%` 置 `finished`、不自动删除；`durationMs = 0` 时跳过判定不除零 | F-P6-08；V-8；§1.2；`index.md:192`「95% 置 `finished`」；`playback/index.md:43`「完成判定 \| `positionMs / durationMs ≥ 95%` 即 `finished`，不自动删除」；`playback/index.md:125`「时长缺失 \| 用 0 占位，完成判定跳过，避免 0 除」 |
| R-25 | 同一 IP 只有一条记录（upsert）；一次完整播放 `play_count + 1`；暂停 / 续播 / 拖动不加次数 | F-P6-08；V-8；§1.2；`index.md:192`「同一 IP 只一条；暂停/续播不加 `play_count`；拖动不加」；`playback/index.md:44`「播放次数 \| 一次完整播放（≥ 95% 或播完）计 1…拖动不计」；`playback/index.md:19`「**一条 IP 一条记录**：同一 IP 反复播放只更新，不追加历史」 |
| R-26 | 写入节奏：播放中每 5 秒或暂停 / 退出各写一次；时间基准全部 UTC 毫秒；写失败时内存保留并在下次暂停 / 退出重试一次 | F-P6-08；V-8；§1.2、§6 风险；`index.md:52`「每 5 秒或暂停/退出各写一次」；`playback/index.md:45`「最小写入间隔 \| 播放中每 5 秒或暂停 / 退出时各写一次」；`playback/index.md:128`「数据库写失败 \| 内存保留最后一次进度，下次暂停 / 退出时重试一次」 |
| R-27 | `getResume(ipId)` 无记录返回 `0`，有记录返回 `position_ms`；播放器据此断点续播 | F-P6-09；V-9；§1.2；`index.md:193`「`getResume` 无记录返回 0」；`playback/index.md:27`「`getResume(ipId)` \| 恢复位置（毫秒）；无记录返回 0」 |
| R-28 | 记录回卷：集→季、曲→专辑、章→有声书；组内取最近一条；首页每组最多 2 张 | F-P6-09；V-9；§1.3；`index.md:193`「季/专辑回卷取组内最近一条」；`home/index.md:69`「**分组回卷**…集→季（Season）、曲→专辑（Album）、章→有声书（Album）」；`playback/index.md:36`「`listRecent` 只返回记录本身；回卷成季 / 专辑由媒体库拼装 `PlaybackGroupVM`」 |
| R-29 | 记录粒度只落终端 IP：不给分组节点写记录、`listRecent` 不返回组；IP 被删后记录保留（不级联删） | F-P6-09；V-9；§1.2、§3.3；`index.md:140`「进度只认 IP，不认文件」；`playback/index.md:18`「**记录粒度**：只落终端 IP…不落表」；`playback/index.md:105`「IP 被删除后记录保留（展示时压暗），所以不建级联外键」 |
| R-30 | `dirty` 是唯一上传信号：写入置 1、`ackPending` 清 0 并写 `uploaded_at`、失败保持 1；`exportPending` 一次最多 200 条 | F-P6-10；V-10；§1.2；`index.md:194`「写入置 `dirty=1`；`ackPending` 清 0 并写 `uploaded_at`」；`index.md:53`「`dirty=1` 由同步服务取走并回执；失败保持 1」；`playback/index.md:79`「`dirty` 是唯一的上传信号…；失败保持 1」；`playback/index.md:126`「待上传积压 \| 按 `updated_at` 分批，最多 200 条一次」 |
| R-31 | `applyRemote` 按 `ipId` 合并：`updated_at` 晚者胜、**同时间取本地**、早于本地忽略；计数类字段取大 | F-P6-10；V-10；§1.2；`index.md:194`「晚者胜、同时间取本地」；`playback/index.md:80`「冲突合并只比较 `updated_at`，同时间取本地，避免同秒互相覆盖」；`playback/index.md:37`「`applyRemote` 按 `(ipId)` 合并，`updatedAt` 晚者胜；计数类字段取大」 |
| R-32 | 同步服务**不得直接改** `playback_record`，只能调 `applyRemote`（代码检索判） | F-P6-10；V-10；§3.3；`index.md:142`「同步服务不得直接改 `playback_record`，只能调 `applyRemote`」；`playback/index.md:118`「同步服务不得直接改 `playback_record`，只能调 `applyRemote`」 |
| R-33 | 播放器统一：视频与音频同一套控制层；进入即播、有恢复点从恢复点续播、无则从头；退出页面释放实例、全屏切换不重建 | F-P6-11；V-11、V-12；§2 目标 3；`index.md:172`「播放器（Media3、视频/音频同一套控制）」；`videoDetail/index.md:32`「进入即播放：竖屏默认从上次位置续播，没有记录则从头」；`soundDetail/index.md:124`「播放器实例在退出页面时释放；全屏切换不重建」 |
| R-34 | 五项手势（进度 / 亮度 / 音量 / 倍速 / 全屏）：落点先判方向（水平位移 > 垂直位移 = 拖进度），否则按起始半屏分亮度 / 音量；全屏点按钮转横屏；倍速 0.5×–2× 生效、退出恢复 1× | F-P6-12；V-12；§0 Q-8；`index.md:196`「横滑进度、竖滑亮度/音量、双指缩放全屏、倍速 0.5×–2× 生效且退出恢复 1×」；`videoDetail/index.md:50`「手指落点先判方向：**水平位移 > 垂直位移**就是拖进度；否则按起始半屏分流为亮度 / 音量」；`videoDetail/index.md:65`「点全屏：转横屏（系统方向锁定临时解除）」 |
| R-35 | 本轮**不做**长按快进 / 长按倍速与双击点赞（Q-8）；双击三分区（左退 10s / 中暂停 / 右进 10s）不在五项内，本轮不设判据 | F-P6-12；V-12；§0 Q-8；`index.md:24`「设计只点名这五项（`videoDetail/index.md:3`）；B 属 v2 增强」；`videoDetail/index.md:45`「长按画面 \| 2x 倍速 \| 松手回到原倍速」（排除项，见 §6.3 第 5 条） |
| R-36 | 音轨 / 字幕切换：多音轨可切、选中立即生效不重载视频（只换轨）；无音轨 / 无字幕时弹层显示「无」，不报错 | F-P6-13；V-13；§2 目标 3；`index.md:197`「多音轨文件可切」；`videoDetail/index.md:59`「弹层从**播放器底部升起、占下半部**…选中立即生效，不重载视频，只换轨」；`videoDetail/index.md:117`「音轨 / 字幕缺失 \| 弹层对应项显示「无」，不报错」 |
| R-37 | 字幕格式：SRT / VTT 完整显示；ASS **只做纯文本降级**、不渲染特效不崩；编码探测 BOM / GBK 兜底，解析失败给「字幕无法解析」 | F-P6-13；V-13；§0 Q-3、§6 风险；`index.md:197`「SRT/VTT 正常显示；ASS 以纯文本降级显示且不崩」；`index.md:213`「读取时探测 BOM 与 GBK 兜底，失败给「字幕无法解析」」 |
| R-38 | 后台播放：播放中按 Home 仍出声；MediaSession + 前台服务通知；锁屏可暂停 / 继续（音频退出页面不停播） | F-P6-14；V-14；§0 Q-4；`index.md:198`「播放中按 Home 仍出声；锁屏通知可暂停/继续/下一首」；`soundDetail/index.md:108`「退出页面是否停播 \| **不停**，音乐继续播」 |
| R-39 | 进程被杀后可恢复到上次位置；前台服务 + MediaSession 是恢复的前提 | F-P6-14；V-14；§6 风险；`index.md:214`「后台被系统杀 \| 省电策略 \| 前台服务 + MediaSession；被杀后恢复到上次位置」；`playback/index.md:27`「`getResume(ipId)` \| 恢复位置（毫秒）；无记录返回 0」 |
| R-40 | 断网可播判定与差异化提示：可播三条一起判；`sync_state != 'synced'` 与「文件缺失」两种文案不同；点击都不崩、不静默失败 | F-P6-15；V-11、V-15；§1.1、§1.5 冲突二、§2 目标 5；`index.md:34`「物料记录存在、文件存在且 `sync_state = 'synced'`；页面与服务不得各自解释」；`index.md:199`「`sync_state != synced` 与文件缺失两种文案不同，点击都不崩」；`searchResult/index.md:5`「只列本机可播内容（物料存在、文件存在且 `syncState = synced`）」 |
| R-41 | 首页三块：同步卡（显隐 + 点击切同步 Tab）+ 六类快捷入口 + 播放记录组（每组 ≤2）；空态是「还没有内容 · 去 PC 端同步」 | F-P6-16；V-16；§1.3；`index.md:60`「首页三块…播放记录（每组最多 2 张）」；`home/index.md:3`「内容区三块：**同步卡**、**快捷入口**、**播放记录**」；`home/index.md:73`「**每组最多 2 张大卡**」 |
| R-42 | 视频首页 / 音频首页：轮播 + Tab + 列表三层；Tab 角标 = 上次查看后新增（切到即清零、>99 显示 99+）；浏览页不显示播放进度 | F-P6-16；V-16；§1.3；`index.md:61-62`「轮播 + Tab + 三类/四类列表，不做播放记录」；`videoHome/index.md:78`「角标数 = 该维度下**上次查看该 Tab 之后新增的可播条数**」；`videoHome/index.md:167`「列表是否显示进度 \| **不显示**」 |
| R-43 | 视频详情：上播放器下手势、竖屏一屏滚动；电影 / 短视频无内容 Tab。音频详情：封面 / 歌词切换、三主控、有声书倍速与定时关闭 | F-P6-17；V-17；§1.3；`index.md:63-64`「视频详情：上播放器下手势，竖屏」「音频详情：上封面/歌词，下信息与三主控」；`soundDetail/index.md:77`「倍速 \| 不做 \| **0.75 / 1 / 1.25 / 1.5 / 2**」；`soundDetail/index.md:78`「定时关闭 \| 不做 \| 15 / 30 / 60 分钟、播完本章」 |
| R-44 | 聚合页按**季**一页、不做季切换；超过 50 集才出分段栏；子项物料缺失照常列出（压暗）不隐藏 | F-P6-17；V-17；§1.3；`index.md:65`「聚合页：剧集按**季**一页，不做季切换」；`album/index.md:5`「**剧集的聚合单位是季，不是整部剧**」；`album/index.md:153`「分段 tab 仅当条数 ≥ 51 时出现」；`album/index.md:174`「子项物料全部缺失 \| 列表照常列出（压暗），不隐藏、不合并」 |
| R-45 | 搜索页：占位随范围变、历史 ≤10 条按 scope 分池、建议 ≤5 条、300ms 防抖、空查询不查库、本页不出结果 | F-P6-18；V-7、V-18；§1.3；`index.md:66`「搜索：本机搜索，只搜已同步，不联网」；`search/index.md:52`「输入刷新建议：输入非空停 300ms 只刷新建议区」；`search/index.md:136`「空查询不触发数据库查询」 |
| R-46 | 搜索只列 `synced`（三条口径）；计数行 0 隐藏；chip 只列有结果的类型、范围是细分时不显示 chip；0 结果给「没有找到」+ 范围；不做按类型分组 | F-P6-18；V-18；§1.5 冲突二；`index.md:67`「只列 `syncState = synced`，与首页同口径」；`searchResult/index.md:33`「筛选只显示**有结果的类型**」；`searchResult/index.md:75`「有查询词、0 结果 \| 图标 + 「没有找到「关键词」」+ 三条建议」；`searchResult/index.md:49`「不做按类型分组」 |
| R-47 | 记录页：chips 预选来源组、按 `updated_at` 倒序、单条删除给 toast（无 confirm）、清空走**危险 confirm**、空态与「到底」不同、清空后首页对应组消失 | F-P6-18；V-18；§1.3；`index.md:68`「记录页：首页「更多」进，按最近播放倒序」；`records/index.md:33`「长按行 \| 删除这一条记录…**toast 成功**「已删除 1 条记录」」；`records/index.md:34`「清空全部 \| …**confirm（危险）**」；`records/index.md:48`「空态与「到底」不同」 |
| R-48 | 布局：底部导航固定五项（首页 / 视频 / 音频 / 同步 / 设置）；二级页无底部导航；同步项运行态旋转与任务状态**同源** | F-P6-16、F-P6-18；V-16、V-18；附录 B；`index.md:261`「`ui/android/pages/layout/preview.html` \| V-16/V-18 \| 标题栏、底部导航、页面切换」；`layout/index.md:7`「五项：**首页 / 视频 / 音频 / 同步 / 设置**」；`layout/index.md:38`「**与页面无关**：转的是导航项本身」 |
| R-49 | 九个页面都有加载 / 空 / 错三态：加载用骨架（不用整页 spinner）、空态有明确文案、失败内嵌一句说明 + 「重试」并保留已加载内容（不走 toast） | F-P6-16、F-P6-17、F-P6-18；V-16、V-17、V-18；§4 B4 出口；`index.md:154`「九个页面 + 三态（加载/空/错）与预览对照」；`videoHome/index.md:148`「加载失败 \| 列表底部一句说明 + 「重试」，已加载内容保留；**页面内嵌**，不走 toast」；`album/index.md:175`「加载中 \| 介绍区骨架…不用整页 spinner」 |

---

## 2 V 覆盖表（验收项 → 折成的 R）

| V | 折成的 R |
|---|---|
| V-1 | R-01、R-02、R-03、R-04、R-05 |
| V-2 | R-06、R-07、R-08 |
| V-3 | R-09、R-10、R-11 |
| V-4 | R-12、R-13、R-14、R-15 |
| V-5 | R-16、R-17、R-18 |
| V-6 | R-19、R-20、R-21 |
| V-7 | R-22、R-23 |
| V-8 | R-24、R-25、R-26 |
| V-9 | R-27、R-28、R-29 |
| V-10 | R-30、R-31、R-32 |
| V-11 | R-33、R-40 |
| V-12 | R-33、R-34、R-35 |
| V-13 | R-36、R-37 |
| V-14 | R-38、R-39 |
| V-15 | R-40 |
| V-16 | R-41、R-42、R-48、R-49 |
| V-17 | R-43、R-44、R-49 |
| V-18 | R-45、R-46、R-47、R-48、R-49 |

覆盖完整性：V-1..V-18 共 18 行，无缺项（对照 PRD `index.md:185-202` 的 18 条 V）；49 个 R 全部至少被一行 V 收口，无幽灵行、无游离 R。

三点说明：

1. **R-33（播放器统一）由 V-11 与 V-12 双收口**：V-11 判「断网能播」，V-12 判「手势与倍速」，两者都以「播放器已初始化且用 Media3」为前提，PRD 没给独立的「播放器本体」V，故挂在这两行，不算幽灵行。
2. **R-40（可播三条口径）由 V-11 与 V-15 双收口**：V-11 的「未同步条目点击给提示」就是 V-15 的一半，PRD 在两个 V 里各说了一次（`index.md:195`、`:199`），本席不重复造 R，只做双挂。
3. **R-49（三态）与 R-48（布局）由 V-16/V-17/V-18 三行共同收口**：三态与布局是九个页面共用的骨架，PRD 附录 B 把 `layout/preview.html` 同时挂给 V-16/V-18（`index.md:261`），故按行复用。

---

## 3 用例总览

| TC | R | F | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|---|
| TC-B0-01 | R-01 | F-P6-01 | B0 | 正例 | 直引 |
| TC-B0-02 | R-01 | F-P6-01 | B0 | 负例 | 直引 |
| TC-B0-03 | R-02 | F-P6-01 | B0 | 边界 | 派生 |
| TC-B0-04 | R-03、R-04 | F-P6-02 | B0 | 正例 | 直引 |
| TC-B0-05 | R-04 | F-P6-02 | B0 | 负例 | 派生 |
| TC-B0-06 | R-05 | F-P6-02 | B0 | 负例 | 直引 |
| TC-B0-07 | R-05 | F-P6-02 | B0 | 边界 | 派生 |
| TC-B0-08 | R-06、R-07 | F-P6-03 | B0 | 正例 | 直引 |
| TC-B0-09 | R-06 | F-P6-03 | B0 | 负例 | 直引 |
| TC-B0-10 | R-07 | F-P6-03 | B0 | 负例 | 派生 |
| TC-B0-11 | R-07、R-08 | F-P6-03 | B0 | 边界 | 派生 |
| TC-B1-01 | R-09 | F-P6-04 | B1 | 正例 | 直引 |
| TC-B1-02 | R-10 | F-P6-04 | B1 | 负例 | 直引 |
| TC-B1-03 | R-11 | F-P6-04 | B1 | 负例 | 直引 |
| TC-B1-04 | R-10 | F-P6-04 | B1 | 边界 | 派生 |
| TC-B1-05 | R-12 | F-P6-05 | B1 | 正例 | 直引 |
| TC-B1-06 | R-13 | F-P6-05 | B1 | 正例 | 直引 |
| TC-B1-07 | R-12 | F-P6-05 | B1 | 负例 | 派生 |
| TC-B1-08 | R-14、R-15 | F-P6-05 | B1 | 边界 | 直引 |
| TC-B1-09 | R-16 | F-P6-06 | B1 | 正例 | 直引 |
| TC-B1-10 | R-18 | F-P6-06 | B1 | 负例 | 派生 |
| TC-B1-11 | R-17 | F-P6-06 | B1 | 边界 | 直引 |
| TC-B1-12 | R-19 | F-P6-07 | B1 | 正例 | 直引 |
| TC-B1-13 | R-20 | F-P6-07 | B1 | 负例 | 直引 |
| TC-B1-14 | R-21 | F-P6-07 | B1 | 负例 | 直引 |
| TC-B1-15 | R-22、R-23 | F-P6-07 | B1 | 边界 | 直引 |
| TC-B2-01 | R-24、R-25 | F-P6-08 | B2 | 正例 | 直引 |
| TC-B2-02 | R-25 | F-P6-08 | B2 | 负例 | 直引 |
| TC-B2-03 | R-24 | F-P6-08 | B2 | 负例 | 派生 |
| TC-B2-04 | R-26 | F-P6-08 | B2 | 边界 | 派生 |
| TC-B2-05 | R-27 | F-P6-09 | B2 | 正例 | 直引 |
| TC-B2-06 | R-29 | F-P6-09 | B2 | 负例 | 派生 |
| TC-B2-07 | R-28 | F-P6-09 | B2 | 边界 | 直引 |
| TC-B2-08 | R-30 | F-P6-10 | B2 | 正例 | 直引 |
| TC-B2-09 | R-30 | F-P6-10 | B2 | 负例 | 直引 |
| TC-B2-10 | R-31 | F-P6-10 | B2 | 负例 | 直引 |
| TC-B2-11 | R-31、R-32 | F-P6-10 | B2 | 边界 | 派生 |
| TC-B3-01 | R-33 | F-P6-11 | B3 | 正例 | 直引 |
| TC-B3-02 | R-33 | F-P6-11 | B3 | 负例 | 直引 |
| TC-B3-03 | R-33、R-27 | F-P6-11 | B3 | 边界 | 直引 |
| TC-B3-04 | R-34 | F-P6-12 | B3 | 正例 | 直引 |
| TC-B3-05 | R-34、R-35 | F-P6-12 | B3 | 负例 | 直引 |
| TC-B3-06 | R-34 | F-P6-12 | B3 | 边界 | 派生 |
| TC-B3-07 | R-36、R-37 | F-P6-13 | B3 | 正例 | 直引 |
| TC-B3-08 | R-37 | F-P6-13 | B3 | 负例 | 直引 |
| TC-B3-09 | R-37 | F-P6-13 | B3 | 负例 | 直引 |
| TC-B3-10 | R-36 | F-P6-13 | B3 | 边界 | 派生 |
| TC-B3-11 | R-38 | F-P6-14 | B3 | 正例 | 直引 |
| TC-B3-12 | R-38、R-39 | F-P6-14 | B3 | 负例 | 派生 |
| TC-B3-13 | R-39 | F-P6-14 | B3 | 边界 | 直引 |
| TC-B3-14 | R-40 | F-P6-15 | B3 | 正例 | 直引 |
| TC-B3-15 | R-40 | F-P6-15 | B3 | 负例 | 直引 |
| TC-B3-16 | R-40 | F-P6-15 | B3 | 负例 | 直引 |
| TC-B3-17 | R-40 | F-P6-15 | B3 | 边界 | 直引 |
| TC-B4-01 | R-41、R-42 | F-P6-16 | B4 | 正例 | 直引 |
| TC-B4-02 | R-41、R-42 | F-P6-16 | B4 | 负例 | 直引 |
| TC-B4-03 | R-42、R-48 | F-P6-16 | B4 | 边界 | 派生 |
| TC-B4-04 | R-43 | F-P6-17 | B4 | 正例 | 直引 |
| TC-B4-05 | R-44 | F-P6-17 | B4 | 负例 | 派生 |
| TC-B4-06 | R-44 | F-P6-17 | B4 | 边界 | 派生 |
| TC-B4-07 | R-45 | F-P6-18 | B4 | 正例 | 直引 |
| TC-B4-08 | R-46 | F-P6-18 | B4 | 正例 | 直引 |
| TC-B4-09 | R-46、R-49 | F-P6-18 | B4 | 负例 | 直引 |
| TC-B4-10 | R-47、R-48 | F-P6-18 | B4 | 边界 | 派生 |

---

## 4 用例明细

### TC-B0-01 Media3 依赖接入且无系统播放器实现

- 覆盖：R-01
- 批次：B0｜类型：正例｜判据来源：直引（V-1「`app/build.gradle.kts` 含 `media3-exoplayer`」；§0 Q-1「已裁：**B**」）
- 前置：现状 `apps/android/app/build.gradle.kts` 依赖清单里没有 `media3`（`:35-49` 只有 security-crypto / biometric / appcompat / room / compose / junit）；本用例要求 B0 已加入 Media3（至少 `media3-exoplayer`、`media3-session`）并可解析（镜像可用）。
- 步骤：
  1. `Select-String -Path .\apps\android\app\build.gradle.kts -Pattern 'media3'`（仓库根下跑）
  2. `$env:JAVA_HOME="$env:USERPROFILE\.keeper-toolchain\jdk-17"; cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" dependencies --configuration debugRuntimeClasspath | Select-String 'media3'`
  3. `Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'android\.media\.MediaPlayer','VideoView','MediaPlayer\.create'`
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-01*'; $LASTEXITCODE`
- 预期：依赖清单含 Media3 三个以上构件，源码里找不到任何系统播放器实现。
- 判据：
  - 步骤 1 命中 ≥ `1`，且同时含 `media3-exoplayer` 与 `media3-session`（V-1 钉死 `media3-exoplayer`）
  - 步骤 2 输出含 `androidx.media3:media3-exoplayer:` 与 `androidx.media3:media3-session:` 的行，版本号一致（同一 BOM 或同一 `media3Version`）
  - 步骤 3 命中数 = `0`（Q-1 只许 Media3；出现 `VideoView` 即判失败）
  - 步骤 4 末值 = `0`，且测试报告 XML 里能检索到 `TC-B0-01`
  - 若同时引入 `media3-ui` 与传统 `VideoView` 兼容层，视为双实现，判失败

### TC-B0-02 源码中出现系统 MediaPlayer / 双实现开关即判失败

- 覆盖：R-01
- 批次：B0｜类型：负例｜判据来源：直引（§0 Q-1 裁 B；「不测系统 MediaPlayer」是任务交底与本席口径）
- 前置：TC-B0-01 通过；`apps/android/app/src/main` 下已有 B3 的播放器骨架（B0 阶段可只有 Media3 依赖，此条在 B3 复跑）。
- 步骤：
  1. `Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'android\.media\.'`
  2. `Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'useMedia3','fallbackTo','if \(Build\.VERSION'`
  3. `Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'ExoPlayer\.Builder'`
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-02*'; $LASTEXITCODE`
- 预期：播放实现单一路径，没有按系统版本降级到老 API 的分支。
- 判据：
  - 步骤 1 命中数 = `0`（`android.media.*` 一律不允许出现在播放路径）
  - 步骤 2 命中数 = `0`；命中即判失败（降级分支会让音轨 / 字幕 / 后台行为与 V-13/V-14 不一致）
  - 步骤 3 命中 ≥ `1`（证明真的在用 ExoPlayer，而不是只写在依赖里）
  - 步骤 4 末值 = `0`
  - 若确需 `android.media.AudioManager` 调音量，必须在测试报告里附豁免说明并注明行号，否则按失败处理（本席不预批）

### TC-B0-03 JVM 无设备环境下 Room + FTS 能起（Robolectric 边界）

- 覆盖：R-02
- 批次：B0｜类型：边界｜判据来源：派生（PRD `index.md:241` 只说「Robolectric 依赖需在 B0 引入」；`unitTests.isIncludeAndroidResources` 与 FTS 可用性是本席按 V-2「单测（Robolectric）」补的可机判形态）
- 前置：现状只有 `junit:junit:4.13.2`（`app/build.gradle.kts:49`），`apps/android/app/src/test` 下无 Room 测试；本用例要求 B0 已加 `org.robolectric:robolectric` 与 `testOptions.unitTests.isIncludeAndroidResources = true`。
- 步骤：
  1. `Select-String -Path .\apps\android\app\build.gradle.kts -Pattern 'robolectric','isIncludeAndroidResources'`
  2. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-03*'; $LASTEXITCODE`
  3. `Select-String -Path .\apps\android\app\build\test-results\test\*.xml -Pattern 'TC-B0-03','failure','skipped'`
  4. 断网复跑步骤 2（`adb` 不用；直接禁用网卡或断 Wi-Fi 后重跑，验证不依赖联网下载）
- 预期：无设备、无网络的 JVM 环境里，Room 建库与 FTS 建表都能跑通。
- 判据：
  - 步骤 1 两项各命中 ≥ `1`
  - 步骤 2 末值 = `0`；报告里该用例 `skipped` 数 = `0`（被跳过等于没测）
  - 步骤 3 中 `failure` 计数 = `0`
  - 步骤 4 与步骤 2 结果一致（末值 = `0`）
  - 若 Robolectric 自带 SQLite 不带 FTS4（建表抛 `no such module: fts4`），本条判「环境不成立」，必须在测试报告里显式记录，并改用「AndroidJUnit4 + 真机/模拟器 instrumentation」承接 V-2，不许用内存 Map 顶替

### TC-B0-04 媒体库十一表 + `ip_fts` + 播放记录两表全部到位、列名逐字对齐

- 覆盖：R-03、R-04
- 批次：B0｜类型：正例｜判据来源：直引（V-1「Room 生成 schema 含 `ip_node`…`ip_fts` 十表与 `playback_record` / `playback_meta`」；设计 DDL）
- 前置：现状 `KeeperDatabase` 只有六张 `sync_*` 表（`KeeperDatabase.kt:121-128`），`exportSchema = false`（`:130`）；本用例要求 B0 已建 `KeeperLibraryDatabase`（媒体库十一表 + `ip_fts`）与播放记录两表（同库或独立库均可）。
- 步骤：
  1. 单测内取 `Room.databaseBuilder(...).build().openHelper.readableDatabase`，跑 `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`
  2. 对 `ip_node`、`material`、`playback_record` 各跑 `PRAGMA table_info(<表>)`，取列名序列
  3. 跑 `SELECT name FROM sqlite_master WHERE type='index' AND name IN ('idx_ip_kind','idx_ip_content_type','idx_ip_created','idx_edge_child','idx_cast_ip','idx_material_kind','idx_binding_ip','idx_history_scope','idx_record_updated','idx_record_dirty')`
  4. 查 `SELECT sql FROM sqlite_master WHERE name='ip_fts'` 与 `SELECT sql FROM sqlite_master WHERE name='material'`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-04*'; $LASTEXITCODE`
- 预期：十二个内容对象 + 播放两表齐全，列名与设计 DDL 一字不差。
- 判据：
  - 步骤 1 的表名集合 ⊇ {`ip_node`,`ip_edge`,`cast_pair`,`tag`,`dimension`,`tag_dimension`,`ip_tag`,`material`,`material_binding`,`search_history`,`library_meta`,`ip_fts`,`playback_record`,`playback_meta`}（共 14 个对象；「十表」口径见 §6.3 第 6 条）
  - 步骤 2 的 `ip_node` = `id,kind,content_type,zh_name,foreign_name,poster,num,is_character,created_at,updated_at`（`library/index.md:63-75`）；`material` 含 `sync_state` 且 `dflt_value` = `'pending'`（`:135`）；`playback_record` = `ip_id,position_ms,duration_ms,finished,play_count,dirty,uploaded_at,updated_at,device_id,origin`（`playback/index.md:56-67`）
  - 步骤 3 十个索引名全部命中
  - 步骤 4 的 `ip_fts` 建表语句含 `fts4`、不含 `fts5`、不含 `UNINDEXED`、不含 `tokenize=`；`material` 建表语句不含 `FOREIGN KEY`
  - 步骤 5 末值 = `0`
  - 任一张表缺失、列名拼错、`sync_state` 默认值写成 `'synced'`，均判失败

### TC-B0-05 `sync_state` 非法值不得被当成可播

- 覆盖：R-04
- 批次：B0｜类型：负例｜判据来源：派生（PRD 未写 `sync_state` 三值以外如何处理；设计只给默认值与索引，见 `library/index.md:135`）
- 前置：TC-B0-04 通过；`material` 可写；有可播判定函数（B0 只需存在，可先返回 SQL 结果）。
- 步骤：
  1. 单测插入 3 行 `material`：`sync_state='synced'`、`'pending'`、`'done'`（第三个是非法值），`path` 各不相同
  2. 调可播查询 / 可播判定函数，取可播集合
  3. 再插入一行 `sync_state='SYNCED'`（大小写变体）并重跑
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-05*'; $LASTEXITCODE`
- 预期：只有 `'synced'` 字面量算可播，其余一律不算。
- 判据：
  - 步骤 2 的可播集合 = 1 条（只含第一行）
  - 步骤 3 之后可播集合仍 = 1 条（`'SYNCED'` 不算；不区分大小写即判失败）
  - 整个过程不抛异常、不因脏值删行（行数仍 = 4）
  - 步骤 4 末值 = `0`
  - 若实现用 `sync_state != 'missing'` 这类反向判断，本条会红——判失败，因为 `pending` 不可播

### TC-B0-06 `exportSchema` 仍是 false / schema JSON 未落盘即判失败

- 覆盖：R-05
- 批次：B0｜类型：负例｜判据来源：直引（§6 风险「导出 schema（本轮 `exportSchema=true`），迁移测试先行」）
- 前置：现状 `KeeperDatabase.kt:130`「exportSchema = false,」；本用例要求 B0 的两个库都改成 `exportSchema = true` 并配 `room.schemaLocation`。
- 步骤：
  1. `Select-String -Path .\apps\android\app\src\main\java -Include *.kt -Recurse -Pattern 'exportSchema'`
  2. `Select-String -Path .\apps\android\app\build.gradle.kts -Pattern 'schemaLocation','room.schemaLocation'`
  3. `gci .\apps\android\app\schemas -Recurse -Filter *.json | Select-Object FullName`（首次跑完测试后）
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-06*'; $LASTEXITCODE`
- 预期：两个 Room 库都导出 schema，JSON 落在版本库内可 diff 的位置。
- 判据：
  - 步骤 1 中每个 `@Database` 的 `exportSchema` 值均为 `true`，命中 `false` 即判失败
  - 步骤 2 命中 ≥ `1`，且 `schemaLocation` 指向仓库内目录（`.gradle` / `build` 下不算，会被清掉）
  - 步骤 3 至少两个 JSON（媒体库一个、播放记录一个或同库一个），文件名含版本号 `1.json`
  - 步骤 4 末值 = `0`
  - 若 JSON 落在 `.gitignore` 覆盖的路径，判失败（迁移基线随构建消失，等于没导出）

### TC-B0-07 空库可建、关闭重开结构不变、版本号不抖

- 覆盖：R-05
- 批次：B0｜类型：边界｜判据来源：派生（§4 B0 回滚列只写「删库重建」；幂等与版本稳定性是本席按 Room 迁移的常规失败面补）
- 前置：TC-B0-04、TC-B0-06 通过。
- 步骤：
  1. 单测用**文件库**（`Room.databaseBuilder` + 临时目录）第一次打开，记 `user_version` 与 `sqlite_master` 表名集合
  2. `close()` 后再打开一次，记同样三值
  3. 调 `openHelper.writableDatabase` 强触发一次 `onOpen`，再记
  4. 清空临时目录后从零再跑一遍步骤 1
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-07*'; $LASTEXITCODE`
- 预期：同一版本号重复打开不重建、不抛错；空目录能一次建全。
- 判据：
  - 步骤 1、2、3 的 `user_version` 三次相同（= 媒体库 schema 版本，B0 定为 `1`）
  - 步骤 1 与 2 的表名集合完全相同（顺序无关，用 `-join ','` 排序后比较）
  - 步骤 3 不抛 `IllegalStateException`（迁移重复执行即红）
  - 步骤 4 与步骤 1 结果一致（空库可建）
  - 步骤 5 末值 = `0`
  - 若第二次打开把 `user_version` 往上抬，判失败（版本必须由迁移声明，不由 onOpen 改）

### TC-B0-08 `ip_fts` 是 FTS4，中文 / 全拼 / 首字母三种 MATCH 都命中

- 覆盖：R-06、R-07
- 批次：B0｜类型：正例｜判据来源：直引（V-2「插入 `ip_node` 后 `MATCH '行'` 与 `MATCH 'xing'` 均命中；`initials` 前缀命中」；Q-5 裁 FTS4）
- 前置：TC-B0-04 通过；`ip_fts` 已建；样本数据由单测插入：`ip_id='ip-1'`、`zh_name='星际穿越'`、`foreign_name='Interstellar'`、`pinyin='xingjichuanyue'`、`initials='xjcy'`。
- 步骤：
  1. 单测跑 `SELECT ip_id FROM ip_fts WHERE ip_fts MATCH 'xingjichuanyue'`
  2. 跑 `... MATCH 'xj*'`
  3. 跑 `... MATCH 'xing*'`
  4. 跑 `... MATCH 'Interstellar'`
  5. 跑中文两条：`MATCH '星际穿越'`（整词）与 `MATCH '星际*'`（前缀），并记录 `MATCH '星'`（单字子串）的结果
  6. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-08*'; $LASTEXITCODE`
- 预期：全拼、首字母前缀、英文原名、中文整词四类查询都命中同一 `ip_id`。
- 判据：
  - 步骤 1、2、3、4、5 的「整词 / 前缀」四条各返回 `ip-1`（`search/index.md:69`「`xingji`、`xingjichuanyue`、`xj` 都能命中「星际」「星际穿越」」）
  - 步骤 5 的 `MATCH '星'` 结果必须被**显式记录**：命中或空都可接受，但要按 §6.3 第 2 条处理——PRD V-2 写的 `MATCH '行'` 在 FTS4 默认分词下对中文子串不成立；实现若要让单字命中，必须在导入时把 `zh_name` 按字切成多 token（判据以 `MATCH '星际*'` 为准，不以此条卡）
  - 步骤 6 末值 = `0`
  - 若建表语句写成 `fts5`，步骤 1..5 全红即判失败（Q-5）
  - 若把 `pinyin` / `initials` 塞进同一个 `zh_name` 列、靠逗号拼接，本条红（字段必须分列，`library/index.md:168-173`）

### TC-B0-09 建表语句出现 `fts5` / `UNINDEXED` / `tokenize=` 即判失败

- 覆盖：R-06
- 批次：B0｜类型：负例｜判据来源：直引（§7 遗留 1「改为 `fts4` 并去掉 `UNINDEXED` 与 `tokenize`」）
- 前置：TC-B0-08 通过。
- 步骤：
  1. `Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'fts5','UNINDEXED','tokenize'`
  2. `Select-String -Path .\docs\prds\20261224070147-p6-android-playback-browse\index.md -Pattern 'fts5'`（确认 PRD 侧已无 fts5 口径）
  3. 单测里对 `ip_fts` 跑一次插入 + 查询，确认不因修饰符报错
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-09*'; $LASTEXITCODE`
- 预期：源码里 `fts5` / `UNINDEXED` / `tokenize` 一律不出现。
- 判据：
  - 步骤 1 三个模式各命中 `0`
  - 步骤 2 命中 `0`（PRD 已把建表语句回写为 fts4，`index.md:239`）
  - 步骤 3 插入与查询都成功（FTS4 不接受 `UNINDEXED`，写上去会在建表时抛错）
  - 步骤 4 末值 = `0`
  - 若为了「让中文子串命中」而加 `tokenize=unicode61`，判失败（Q-5 + §7 遗留 1 明确去掉）

### TC-B0-10 非法 MATCH 语法不得让查询抛错、崩页面

- 覆盖：R-07
- 批次：B0｜类型：负例｜判据来源：派生（PRD 只写「无效 scope 按 `all`」（`library/index.md:268`），没写非法 FTS 语法；本条按同一「不静默崩」意图补）
- 前置：TC-B0-08 通过；FTS 有 ≥ 1 行数据。
- 步骤：
  1. 单测依次跑 `MATCH '"'`、`MATCH '*'`、`MATCH 'AND'`、`MATCH 'xing NOT'`、`MATCH ''`（空串）
  2. 每次断言「返回空集合且不抛异常」，并记录日志里是否有 `SQLiteException`
  3. 用搜索服务的入口（`search(query, scope, sort, page)`）再跑一遍 `query='"'`
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-10*'; $LASTEXITCODE`
- 预期：脏输入被吞成空结果，页面拿到空列表而不是崩溃。
- 判据：
  - 步骤 1 五次调用全部返回空集合，异常数为 `0`
  - 步骤 2 日志里 `SQLiteException` / `FATAL EXCEPTION` 命中 `0`
  - 步骤 3 返回 `PageResult` 且 `total = 0`、`hasMore = false`（不返回 `null`）
  - 步骤 4 末值 = `0`
  - 若实现把 `"` 直接拼进 `MATCH` 语句并抛 `unrecognized token`，判失败（必须参数化 + 转义）

### TC-B0-11 首字母前缀与 FTS / 主表行数一致性（边界）

- 覆盖：R-07、R-08
- 批次：B0｜类型：边界｜判据来源：派生（`initials` 前缀是 V-2 明文；「行数校验与重建」来自 `library/index.md:266`，PRD 只在 §6 风险提到，机判形态为本席补）
- 前置：TC-B0-08 通过；样本：`星际穿越`（`xjcy`）、`星际迷航`（`xjmh`）、`行尸走肉`（`xszr`）。
- 步骤：
  1. 跑 `MATCH 'xj*'`，记命中数
  2. 跑 `MATCH 'x'`（单字母）
  3. 跑 `MATCH 'xjc'`（部分前缀）
  4. 手工 `DELETE FROM ip_fts WHERE ip_id='ip-2'`（制造不一致），再跑启动校验逻辑
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B0-11*'; $LASTEXITCODE`
- 预期：前缀匹配按 token 起点生效；行数不一致能被发现并重建到一致。
- 判据：
  - 步骤 1 命中 = 3（`xjcy` / `xjmh` / 不命中 `xszr`——`xszr` 不以 `xj` 开头，故实际命中 2，按实现记录并断言「命中集合 = {`ip-1`,`ip-2`}`」）
  - 步骤 2 命中 ≥ `1`（单字母边界不抛错）
  - 步骤 3 命中 = 2（同 `xj*`，前缀不区分长度）
  - 步骤 4 之后 `SELECT COUNT(*) FROM ip_fts` 与 `SELECT COUNT(*) FROM ip_node` 相等（`library/index.md:266`「启动时校验行数，不一致则重建该类型片段」）
  - 步骤 5 末值 = `0`
  - 若首字母前缀要求写全 `xjcy` 才命中，判失败（V-2 明写「`initials` 前缀命中」）

### TC-B1-01 同 `fragmentVersion` 二次导入不写行、不重建 FTS

- 覆盖：R-09
- 批次：B1｜类型：正例｜判据来源：直引（V-3「同 `fragmentVersion` 二次导入不写行」）
- 前置：B0 已建 `KeeperLibraryDatabase`；`ip_node` / `material` / `ip_fts` 可写；有一份合法分片 JSON（≥ 3 节点、2 物料），`fragmentVersion = 'v1'`。
- 步骤：
  1. 单测调 `importFragment(fragment)` 第一次，记返回的 `Accepted.fragmentVersion` 与三张表行数
  2. 记 `ip_node.updated_at` 的 max 值与 `ip_fts` 行数
  3. 原样再调一次（同 `fragmentVersion`、同内容）
  4. 再取三张表行数、`updated_at` max、`ip_fts` 行数
  5. 读 `library_meta` 里 `fragmentVersion:ip` 的值
  6. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-01*'; $LASTEXITCODE`
- 预期：第二次导入是空操作，行与时间戳一字不动。
- 判据：
  - 步骤 1 返回 `Accepted` 且 `fragmentVersion = 'v1'`
  - 步骤 4 的三张表行数与步骤 1 完全相同（`index.md:187`「同 `fragmentVersion` 二次导入不写行」）
  - 步骤 4 的 `updated_at` max 与步骤 2 相同（时间戳不抖，证明没走 UPSERT）
  - 步骤 5 = `v1`
  - 步骤 6 末值 = `0`
  - 若第二次仍 `DELETE` + 重插（行数相同但 `updated_at` 变），判失败

### TC-B1-02 坏分片整片回滚：行数、版本、FTS 行数三者都不变

- 覆盖：R-10
- 批次：B1｜类型：负例｜判据来源：直引（V-3「坏分片抛错且事务回滚（行数与版本都不变）」；`library/index.md:258`「失败整片回滚」）
- 前置：TC-B1-01 通过（库里有 `v1` 的数据，行数已知）。
- 步骤：
  1. 记基线：`ip_node` / `ip_edge` / `material` / `material_binding` / `ip_fts` 行数，`library_meta` 里 `fragmentVersion:ip` 的值
  2. 构造坏分片：第 3 个节点 `zh_name` 为 `null`（违反 `NOT NULL`），`fragmentVersion = 'v2'`
  3. 调 `importFragment(坏分片)`，捕获返回值与异常
  4. 重取步骤 1 的五个行数与版本值
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-02*'; $LASTEXITCODE`
- 预期：整片不进，库停在导入前状态。
- 判据：
  - 步骤 3 返回 `Rejected`（带 `reason` 与 `code`），或抛出可捕获异常后由服务转成 `Rejected`；不得静默返回 `Accepted`
  - 步骤 4 的五个行数与步骤 1 全部相同（含 `ip_fts` 行数——前 2 个节点也不许留下）
  - 步骤 4 的 `fragmentVersion:ip` 仍为 `v1`（版本不许前移，否则下轮会跳过重导）
  - 步骤 5 末值 = `0`
  - 若只回滚 `ip_node` 而 `material` 留下半片，判失败（必须单事务）

### TC-B1-03 分片格式非法返回 `Rejected` 且不写基线

- 覆盖：R-11
- 批次：B1｜类型：负例｜判据来源：直引（`library/index.md:264`「整片拒绝，保留旧库」；`library/index.md:38`「`Rejected` 时不写基线」）
- 前置：TC-B1-02 通过；`sync_baseline`（P4 六表之一）可读。
- 步骤：
  1. 构造三种非法输入：非 JSON 文本、缺 `ip` 顶层键、`materials` 是字符串而不是数组
  2. 逐个调 `importFragment`，记返回值
  3. 每次之后查 `sync_baseline` 行数与 `ip_node` 行数
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-03*'; $LASTEXITCODE`
- 预期：三种输入都被判 `Rejected`，库与基线都不动。
- 判据：
  - 步骤 2 三次都返回 `Rejected`，`code` / `reason` 非空且三次可区分（便于同步服务日志定位）
  - 步骤 3 的 `sync_baseline` 行数三次都不变（`Rejected` 时不写基线）
  - 步骤 3 的 `ip_node` 行数三次都不变
  - 步骤 4 末值 = `0`
  - 若非法 JSON 直接抛未捕获异常穿透到同步服务，判失败（返回类型是 `Rejected`，不是崩溃）

### TC-B1-04 空分片（0 条）导入成功且只写版本、不动 FTS（边界）

- 覆盖：R-10
- 批次：B1｜类型：边界｜判据来源：派生（PRD 只写「同版本不写行」与「坏分片回滚」，没写 0 条分片；本条按「版本必须前移否则永远重导」的意图补）
- 前置：TC-B1-01 通过。
- 步骤：
  1. 记 `ip_fts` 行数与 `ip_node` 行数
  2. 导入合法但 `ip: []`、`materials: []` 的分片，`fragmentVersion='v3'`
  3. 再取两个行数与 `fragmentVersion:ip`
  4. 再导入一次同 `v3`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-04*'; $LASTEXITCODE`
- 预期：空片被接受、版本前移、已有数据不被清空。
- 判据：
  - 步骤 2 返回 `Accepted(v3)`（0 条不是错误）
  - 步骤 3 的 `ip_node` 与 `ip_fts` 行数与步骤 1 相同（空片不清库——若实现是「先 DELETE 该类型再插入」，本条立刻红）
  - 步骤 3 的 `fragmentVersion:ip` = `v3`
  - 步骤 4 无写入（行数、时间戳与步骤 3 相同）
  - 步骤 5 末值 = `0`

### TC-B1-05 `browse` 分页：`limit=20`、第 2 页 `offset=20`、`total` 按 IP 去重

- 覆盖：R-12
- 批次：B1｜类型：正例｜判据来源：直引（V-4「`limit=20`、`total` 为去重总数」）
- 前置：B1 已有媒体库查询接口；样本：25 部可播电影（`content_type='movie'`、`sync_state='synced'`、文件存在），其中 `ip-7` 挂两份物料（4K + 1080p），其余各一份。
- 步骤：
  1. 调 `browse(scope='movie', tab=null, sort='recent', page=0)`，不传 `limit`
  2. 调 `page=1`
  3. 取两页 `id` 集合求交集
  4. 查 `total` 与 `hasMore`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-05*'; $LASTEXITCODE`
- 预期：每页 20 条、第 2 页 5 条、两页不重叠、总数按 IP 算 25。
- 判据：
  - 步骤 1 返回条数 = `20`（默认 `limit` 生效，`library/index.md:57`）
  - 步骤 2 返回条数 = `5`，且 `hasMore = false`
  - 步骤 3 交集 = 空
  - 步骤 4 `total = 25`（`ip-7` 的两份物料只算 1 条，`searchResult/index.md:62`「按 IP 去重」口径同源）
  - 步骤 5 末值 = `0`
  - 若 `total` 返回 26，判失败（按物料计数而非按 IP）

### TC-B1-06 `scope` 出条口径：`tvseries` 按季、`music` 按曲、`album` 按专辑

- 覆盖：R-13
- 批次：B1｜类型：正例｜判据来源：直引（V-4「季节点一条」；`library/index.md:41`）
- 前置：样本含一部两季的剧（`season-1` 12 集、`season-2` 8 集，各有可播物料）、一张音乐专辑（12 首）、一本有声书（5 章）。
- 步骤：
  1. `browse(scope='tvseries', ...)`，取 `title` 列表
  2. `browse(scope='music', ...)`
  3. `browse(scope='album', ...)`
  4. `browse(scope='audiobook', ...)`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-06*'; $LASTEXITCODE`
- 预期：剧集只出 2 条（两季），不出 20 条（集）。
- 判据：
  - 步骤 1 返回 2 条，`title` 含「第 1 季」「第 2 季」（`library/index.md:50`「`Season.num` 进标题」）
  - 步骤 2 返回 12 条（按曲）
  - 步骤 3 返回 1 条（按专辑），且该条不重复出现在 `audiobook`
  - 步骤 4 返回 1 条（有声书按 Album，子项 `content_type='audiobook'`）
  - 步骤 5 末值 = `0`
  - 若 `tvseries` 返回 20 条（集合计），判失败（V-4 钉死「季节点一条」）

### TC-B1-07 `offset` 越界返回空页、`limit` 异常值不崩

- 覆盖：R-12
- 批次：B1｜类型：负例｜判据来源：派生（`library/index.md:267`「返回空页与 `hasMore=false`，不报错」；V-4 未写越界）
- 前置：TC-B1-05 通过（共 25 条）。
- 步骤：
  1. 用 `offset=1000, limit=20` 查
  2. 用 `limit=0` 查
  3. 用 `limit=-5` 查
  4. 用 `offset=-1` 查
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-07*'; $LASTEXITCODE`
- 预期：越界给空页；异常 `limit` 不退化成全表。
- 判据：
  - 步骤 1 返回 `list = []`、`hasMore = false`、`total = 25`，不抛异常
  - 步骤 2 返回条数 ≤ `20`（按默认值兜底，不许返回 25 条全量）
  - 步骤 3 同步骤 2，且不抛 `IllegalArgumentException`
  - 步骤 4 按 `offset = 0` 处理，返回 20 条（与步骤 2 同首条）
  - 步骤 5 末值 = `0`
  - 任一异常值把整库读进内存（返回 25 条），判失败（`library/index.md:20`「内存不缓存全量列表」）

### TC-B1-08 六类计数 0 值 + 轮播上限 3 张（边界）

- 覆盖：R-14、R-15
- 批次：B1｜类型：边界｜判据来源：直引（§0 Q-7「轮播 3 张」；`home/index.md:41`「数量为 0 时置灰…不显示角标」）
- 前置：样本 7 部可播电影、0 首音乐、1 张专辑（3 首可播）、0 短视频；视频首页轮播候选 7 个（电影 5 + 季 2）。
- 步骤：
  1. 调 `getQuickEntries()`，取六项 `count` 与 `enabled`
  2. 调 `getCarousel(scope='video')`，取 `items.size` 与 `autoPlayMs`
  3. 把样本减到 1 个轮播候选，重取
  4. 把候选清空，重取
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-08*'; $LASTEXITCODE`
- 预期：0 值入口置灰且不显示 0；轮播最多 3 张，1 张不自动播，0 张整块不渲染。
- 判据：
  - 步骤 1 的音乐、短视频两项 `count = 0` 且 `enabled = false`；movie = 7、album = 1（其余按样本）
  - 步骤 1 的六项顺序固定为 电影→电视剧→短视频→音乐→专辑→有声书（`home/index.md:46`）
  - 步骤 2 `items.size = 3`（PRD §0 Q-7 已裁 **A：轮播 3 张**，与设计 `videoHome/index.md:38` 同值）
  - 步骤 2 `autoPlayMs = 5000`（`types/android/pages.md:19`「自动切换间隔（毫秒），0 表示不自动」+ `videoHome/index.md:56`「5s 一次，循环」）
  - 步骤 3 `items.size = 1` 且 `autoPlayMs = 0`（只 1 个不自动、不显示指示器）
  - 步骤 4 `items` 为空且 `autoPlayMs = 0`
  - 步骤 5 末值 = `0`
  - 若返回 5 张，本条判失败（Q-7 已裁 3 张，PRD / spec / 设计三处同值）

### TC-B1-09 `getDetail` 返回可播物料 + 选集 + 信息区；电影 / 短视频 `tabs` 缺省

- 覆盖：R-16
- 批次：B1｜类型：正例｜判据来源：直引（V-5「`getDetail` 返回可播物料」；`videoDetail/index.md:87`）
- 前置：样本 `ep-3`（某季第 3 集，有可播视频物料）、`mv-1`（电影，2 份物料其中 1 份 `pending`）、`sv-1`（短视频）。
- 步骤：
  1. 调 `getDetail('ep-3')`，取 `hero`、`tabs`、`activeTab`、`list`、`sections`
  2. 调 `getDetail('mv-1')`
  3. 调 `getDetail('sv-1')`
  4. 查返回里物料路径是否只在可播集合内
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-09*'; $LASTEXITCODE`
- 预期：剧集有「选集 / 本集信息」两 Tab；电影与短视频无 Tab；物料只给可播的。
- 判据：
  - 步骤 1 `tabs.size = 2`、`activeTab = 'episodes'`、`list` 非空（`videoDetail/index.md:84`「一条两栏 Tab：**选集**（默认）/ **本集信息**」）
  - 步骤 2、3 的 `tabs` 为空且 `activeTab` 缺省（`:87`「整条 Tab 栏不渲染」）
  - 步骤 1 的 `sections` 含 `kind='credits'` 且演员行字段齐（`album/index.md:82` 的格式）
  - 步骤 4：`mv-1` 返回的物料不含那份 `pending` 的（V-15 三条口径的正面验证）
  - 步骤 5 末值 = `0`
  - 若电影详情也返回两 Tab，判失败

### TC-B1-10 无效 `albumId` 整页提示、不渲染半屏空壳

- 覆盖：R-18
- 批次：B1｜类型：负例｜判据来源：派生（`album/index.md:172`「`albumId` 无效 \| 整页「找不到这个专辑」+ 返回」；PRD 未写该失败面）
- 前置：TC-B1-09 通过。
- 步骤：
  1. 调 `getAlbumGroup('not-exist')`
  2. 调 `getAlbumGroup('')`
  3. 调 `getAlbumGroup('season-1')` 之后把它从库里删掉，再调一次
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-10*'; $LASTEXITCODE`
- 预期：三种情况都给「找不到」语义，不返回半个页面。
- 判据：
  - 步骤 1、2、3 返回 `null` 或 `AlbumPageData` 带整页 `EmptyVM`（二选一，但必须**同一种形态**，三次一致）
  - 三次都不得返回「`hero` 有值、`items` 为 null」的半成品
  - 三次都不抛异常
  - 步骤 4 末值 = `0`
  - 若空串被当成合法 id 去查并返回空 `hero`，判失败

### TC-B1-11 季无子项返回空页；无季数据的剧合成虚拟第 1 季（边界）

- 覆盖：R-17
- 批次：B1｜类型：边界｜判据来源：直引（V-5「季无子项时返回空页不报错」；`library/index.md:245` 虚拟季）
- 前置：样本 `season-empty`（0 集）、`series-x`（有 5 集但**没有** `season` 节点）。
- 步骤：
  1. 调 `getAlbumGroup('season-empty')`
  2. 调 `getAlbumGroup('series-x')`（接口允许把剧 id 交给虚拟季逻辑时）
  3. 查 `ip_node` 里 `kind='season'` 的行数（虚拟季不许落表）
  4. 调 `browse(scope='tvseries')`，看 `series-x` 是否以「第 1 季」出现
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-11*'; $LASTEXITCODE`
- 预期：空季给空页；无季剧以虚拟第 1 季出现且库里没有新行。
- 判据：
  - 步骤 1 返回非 null，`items.list = []`、`items.hasMore = false`、`empty` 非空（`album/index.md:173`「专辑没有任何可播子项 \| 介绍区照常显示…列表给「这个专辑下还没有可播放的内容」」）
  - 步骤 2 返回的 `items` 含 5 条且序号 1..5（`ord` 升序）
  - 步骤 3 行数与导入时相同（虚拟季不落表）
  - 步骤 4 里出现标题含「第 1 季」（`library/index.md:50`「无季合成虚拟第 1 季」）
  - 步骤 5 末值 = `0`

### TC-B1-12 四档相关性排序 + 同档 `created_at` 降序

- 覆盖：R-19
- 批次：B1｜类型：正例｜判据来源：直引（V-6「标题开头 > 标题包含 > 拼音 > 其他；同档 `created_at` 降序」）
- 前置：样本四组，都含关键词「沙丘」的关联：
  1. `ip-a`：`zh_name='沙丘'`（标题开头），`created_at=100`
  2. `ip-b`：`zh_name='沙丘之子'`（标题开头，`created_at=200`）
  3. `ip-c`：`zh_name='重返沙丘'`（标题包含）
  4. `ip-d`：`zh_name='行星'`、`pinyin='shaxing'`？——改用明确形态：`ip-d`：`zh_name='星轨'`、`pinyin='shaqiu'`（拼音命中）
  5. `ip-e`：`zh_name='异星'`、`cast_pair` 演员名含「沙丘」（其他字段命中）
- 步骤：
  1. 调 `search(query='沙丘', scope='all', sort='relevance', page=0)`
  2. 取 `id` 顺序
  3. 再看同档内 `ip-a` 与 `ip-b` 的先后（应 `ip-b` 在前，`created_at` 更大）
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-12*'; $LASTEXITCODE`
- 预期：`ip-b`、`ip-a`、`ip-c`、`ip-d`、`ip-e` 依次排列。
- 判据：
  - 步骤 2 的 `id` 序列前 5 = `ip-b, ip-a, ip-c, ip-d, ip-e`（四档严格降序）
  - 步骤 3 中 `ip-b` 下标 < `ip-a` 下标（同档 `created_at` 降序，`library/index.md:55`）
  - 结果里 `ip-e` 出现在最后且 `subtitle` 标出命中字段（人物）
  - 步骤 4 末值 = `0`
  - 若「拼音命中」与「其他字段」并列成同一档（顺序不稳），判失败

### TC-B1-13 `scope` 硬边界：范围外搜不到、非法值按 `all`

- 覆盖：R-20
- 批次：B1｜类型：负例｜判据来源：直引（`search/index.md:25` 硬边界、`:26` 非法值按全部；V-6 的范围约束）
- 前置：样本同时有电影「沙丘」与音乐曲「沙丘之歌」。
- 步骤：
  1. `search(query='沙丘', scope='video', ...)`
  2. `search(query='沙丘', scope='sound', ...)`
  3. `search(query='沙丘', scope='bogus', ...)`
  4. `search(query='沙丘', scope=null, ...)`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-13*'; $LASTEXITCODE`
- 预期：`video` 只出电影，`sound` 只出音乐，脏值与 null 等同「全部」。
- 判据：
  - 步骤 1 结果里没有 `content_type='music'` 的项
  - 步骤 2 结果里没有 `content_type='movie'` 的项
  - 步骤 3 与步骤 4 的结果集合完全相同，且 = `scope='all'` 的结果；不抛异常、不返回空页
  - 三步的 `total` 与各自集合大小一致（范围外不计数，`searchResult/index.md:18`）
  - 步骤 5 末值 = `0`
  - 若 `bogus` 返回 0 条（当成未知范围而非全部），判失败

### TC-B1-14 高亮只标标题、拼音命中高亮原文

- 覆盖：R-21
- 批次：B1｜类型：负例｜判据来源：直引（`index.md:144`「搜索高亮只标标题字段」；`library/index.md:53`）
- 前置：样本 `ip-d`（`zh_name='星轨'`、`pinyin='shaqiu'`）、`ip-c`（`zh_name='重返沙丘'`、副行含「沙丘」字样）。
- 步骤：
  1. `search(query='shaqiu', ...)`，取 `ip-d` 的 `highlights`
  2. `search(query='沙丘', ...)`，取 `ip-c` 的 `highlights`
  3. 用 `zh_name` 原文按 `highlights` 下标切片，对比命中的子串
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-14*'; $LASTEXITCODE`
- 预期：拼音搜到的高亮落在「星轨」原文上，不在拼音串上；副行不参与高亮。
- 判据：
  - 步骤 1 的 `highlights` 覆盖 `zh_name` 的 `[0,2)`（「星轨」两字），且高亮区间不越出 `zh_name` 长度（`types/android/ui.md:161`「按 UTF-16 下标」）
  - 步骤 2 的 `highlights` 覆盖 `zh_name` 中「沙丘」两字的位置
  - 两个 `SearchSuggestionVM` / 卡片副行（`meta`）都不带 `highlights`
  - 步骤 4 末值 = `0`
  - 若高亮下标是按字节而非 UTF-16 算（中文偏移错位），判失败

### TC-B1-15 建议 ≤5 条、历史第 11 条淘汰最旧、不同 scope 互不影响（边界）

- 覆盖：R-22、R-23
- 批次：B1｜类型：边界｜判据来源：直引（V-7「建议 ≤5 条；历史按 `(word, scope)` 覆盖写；不同 scope 互不影响」）
- 前置：样本有 7 个标题含「沙」的可播 IP；`search_history` 初始为空。
- 步骤：
  1. `suggest('沙', 'all', 5)` 与 `suggest('沙', 'all', 99)` 各调一次
  2. 连续 `addHistory(11 个不同词, scope='video')`
  3. `addHistory('沙丘', scope='sound')`，再 `addHistory('沙丘', scope='video')`
  4. 读 `getHistory('video')` 与 `getHistory('sound')`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B1-15*'; $LASTEXITCODE`
- 预期：建议封顶 5；历史每 scope 10 条；同词跨 scope 两条独立。
- 判据：
  - 步骤 1 两次返回都恰好 `5` 条（`limit=99` 也被夹到 5）
  - 步骤 2 后 `getHistory('video').size = 10`，且最旧那条已不在
  - 步骤 4 里 `'沙丘'` 在 `video` 与 `sound` 各出现 1 次（`library/index.md:156` 主键 `(word, scope)`）
  - `getHistory('sound')` 只有 1 条，不受 video 池影响
  - 步骤 5 末值 = `0`
  - 若历史是全局共 10 条（跨 scope 挤占），判失败

### TC-B2-01 95% 置 `finished`、`play_count + 1`、同 IP 只一条

- 覆盖：R-24、R-25
- 批次：B2｜类型：正例｜判据来源：直引（V-8「95% 置 `finished`；同一 IP 只一条」）
- 前置：B2 已落播放记录服务；`playback_record` 空；样本 `ip-1`（`duration_ms=100000`）。
- 步骤：
  1. `recordProgress('ip-1', 94000, 100000)` → 取记录
  2. `recordProgress('ip-1', 95000, 100000)` → 取记录
  3. `recordProgress('ip-1', 99000, 100000)` → 取记录
  4. `SELECT COUNT(*) FROM playback_record WHERE ip_id='ip-1'`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-01*'; $LASTEXITCODE`
- 预期：94% 未完成，95% 起完成且次数只加一次。
- 判据：
  - 步骤 1 `finished = 0`、`play_count = 0`
  - 步骤 2 `finished = 1`、`play_count = 1`（`playback/index.md:43`「≥ 95% 即 `finished`」）
  - 步骤 3 `finished = 1`、`play_count = 1`（同一次播放重复上报不重复计数）
  - 步骤 4 = `1`
  - 步骤 5 末值 = `0`
  - 若 94% 就置完成（用 `round` 而非比较），判失败

### TC-B2-02 暂停 / 续播 / 拖动不增 `play_count`

- 覆盖：R-25
- 批次：B2｜类型：负例｜判据来源：直引（V-8「暂停/续播不加 `play_count`；拖动不加」）
- 前置：TC-B2-01 通过（`ip-1` 已 `finished`、`play_count=1`）。
- 步骤：
  1. 模拟「重播」：`recordProgress('ip-1', 0, 100000)`（重新开始，未到 95%）
  2. `pause()` → `recordProgress('ip-1', 30000, 100000)` 两次
  3. `seekTo(80000)` → `recordProgress('ip-1', 80000, 100000)`
  4. 读 `play_count` 与 `position_ms`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-02*'; $LASTEXITCODE`
- 预期：只有一次「完整播放」被计数。
- 判据：
  - 步骤 2 之后 `play_count` 仍 = `1`
  - 步骤 3 之后 `play_count` 仍 = `1`（拖动不加）
  - 步骤 4 的 `position_ms` = `80000`（进度照常更新）
  - 步骤 5 末值 = `0`
  - 若实现把「每次写入且 ≥ 95%」都算一次完整播放，`play_count` 会变 2 以上，判失败

### TC-B2-03 `duration_ms = 0` 时跳过完成判定、不除零

- 覆盖：R-24
- 批次：B2｜类型：负例｜判据来源：派生（`playback/index.md:125`「时长缺失 \| 用 0 占位，完成判定跳过，避免 0 除」；PRD 未写）
- 前置：样本 `ip-nodur`（物料 `duration_ms` 为 null）。
- 步骤：
  1. `recordProgress('ip-nodur', 120000, 0)`
  2. 读记录
  3. 再 `recordProgress('ip-nodur', 5000, 0)`
  4. 检查是否有 `ArithmeticException` / `NaN` 写入
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-03*'; $LASTEXITCODE`
- 预期：进度照存，`finished` 不置位，`ratio` 不出 `NaN`。
- 判据：
  - 步骤 2 `duration_ms = 0`、`finished = 0`、`position_ms = 120000`
  - 步骤 3 后 `finished = 0`
  - 步骤 4 无异常、`playback_record` 里不存在 `ratio` 为 `NaN` / `Infinity` 的值（`ratio` 是派生视图，渲染层算）
  - 步骤 5 末值 = `0`
  - 若 `duration=0` 视为「已看完」或直接跳过整条写入，判失败

### TC-B2-04 5 秒节拍：4.9s 不写、5.0s 写一次；暂停 / 退出各写一次（边界）

- 覆盖：R-26
- 批次：B2｜类型：边界｜判据来源：派生（`playback/index.md:45`「每 5 秒或暂停 / 退出时各写一次」；PRD §1.2 有口径无节拍判据）
- 前置：B2 有时间可注入的节拍器（`clock` 可替换）；`playback_record` 空。
- 步骤：
  1. 注入时钟 `t0`，播放 `ip-1`，每 100ms 推进一次时钟，共推进 4.9s
  2. 查写库次数（用 `updated_at` 变化次数或 DAO 打桩计数）
  3. 再推进到 5.0s
  4. 触发 `pause()`；再触发 `exit()`（模拟退出页面）
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-04*'; $LASTEXITCODE`
- 预期：只在 5 秒整与暂停 / 退出时落盘。
- 判据：
  - 步骤 2 写库次数 = `0`（4.9s 未到节拍）
  - 步骤 3 写库次数 = `1`
  - 步骤 4 因暂停再 +1、因退出再 +1（累计 = 3）
  - 全部写入的 `updated_at` 为 UTC 毫秒且递增（`playback/index.md:49`）
  - 步骤 5 末值 = `0`
  - 若每 100ms 都写（节流失效），判失败（`index.md:210`「播放器与记录抢写」风险）

### TC-B2-05 `getResume` 无记录返回 0、有记录返回 `position_ms`

- 覆盖：R-27
- 批次：B2｜类型：正例｜判据来源：直引（V-9「`getResume` 无记录返回 0」）
- 前置：`ip-norec` 无记录；`ip-1` 有 `position_ms=80000`。
- 步骤：
  1. `getResume('ip-norec')`
  2. `getResume('ip-1')`
  3. 删除 `ip-1` 的记录后重取
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-05*'; $LASTEXITCODE`
- 预期：无记录给 0，有记录给毫秒数。
- 判据：
  - 步骤 1 返回 `0`（不是 `-1`、不是 `null`、不抛异常）
  - 步骤 2 返回 `80000`
  - 步骤 3 返回 `0`
  - 步骤 4 末值 = `0`
  - 若返回值单位是秒（80），判失败

### TC-B2-06 给分组节点写进度必须被拒（记录只落终端 IP）

- 覆盖：R-29
- 批次：B2｜类型：负例｜判据来源：派生（`playback/index.md:18`「记录粒度：只落终端 IP」；PRD `index.md:140`「进度只认 IP，不认文件」）
- 前置：库里有 `season-1`（`kind='season'`）、`album-1`（`kind='album'`）；`playback_record` 已知行数。
- 步骤：
  1. `recordProgress('season-1', 1000, 10000)`
  2. `recordProgress('album-1', 1000, 10000)`
  3. `recordProgress('material-1', 1000, 10000)`（传物料 id 而非 IP id）
  4. 查 `playback_record` 行数与 `ip_id` 集合
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-06*'; $LASTEXITCODE`
- 预期：三种非终端 IP 的写入都不产生记录。
- 判据：
  - 步骤 4 行数与步骤 1 之前相同
  - `ip_id` 集合里没有 `season-1` / `album-1` / `material-1`
  - 三次调用都不抛未捕获异常（返回 `false` / 抛受检业务异常均可，但必须是显式拒绝）
  - 步骤 5 末值 = `0`
  - 若静默写入（记录里出现 `season-1`），判失败——记录页回卷会因此出现幽灵组

### TC-B2-07 回卷取组内最近一条、首页每组 ≤2（边界）

- 覆盖：R-28
- 批次：B2｜类型：边界｜判据来源：直引（V-9「季/专辑回卷取组内最近一条」；`home/index.md:73` 每组 ≤2）
- 前置：`season-1` 下有 `ep-1`（`updated_at=100`）、`ep-2`（`updated_at=300`）、`ep-3`（`updated_at=200`）三条记录；`album-1` 下有 3 首；`ip-solo` 一条。
- 步骤：
  1. `listRecent('all', 100)` → 取原始记录
  2. 媒体库回卷 → 取 `PlaybackGroupVM` 列表
  3. 取 `season-1` 组的 `last.ipId`
  4. 取首页参数 `getHomePlayback(perGroup=2)` 的结果
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-07*'; $LASTEXITCODE`
- 预期：组取最近一条，首页每组最多 2 张。
- 判据：
  - 步骤 1 返回 7 条原始记录（3 + 3 + 1），每条都是终端 IP
  - 步骤 2 `kind='season'` 的组 `last.ipId = 'ep-2'`（`updated_at=300` 最大）
  - 步骤 2 `kind='album'` 的组 `rollupLabel` 形如「已听 3 / 12 首」（`types/android/ui.md:95`）
  - 步骤 4 每组 `items.size ≤ 2`
  - 步骤 5 末值 = `0`
  - 若回卷按 `created_at` 或按 id 字典序取，判失败

### TC-B2-08 写入置 `dirty=1`、`ackPending` 清 0 并写 `uploaded_at`

- 覆盖：R-30
- 批次：B2｜类型：正例｜判据来源：直引（V-10「写入置 `dirty=1`；`ackPending` 清 0 并写 `uploaded_at`」）
- 前置：`playback_record` 空。
- 步骤：
  1. `recordProgress('ip-1', 5000, 10000)`
  2. 读 `dirty` / `uploaded_at`
  3. `exportPending(200)` → 取批次
  4. `ackPending([ip-1])`
  5. 再读 `dirty` / `uploaded_at`，并再 `exportPending(200)`
  6. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-08*'; $LASTEXITCODE`
- 预期：一次写入产生一次待上传，回执后清零。
- 判据：
  - 步骤 2 `dirty = 1`、`uploaded_at` 为 null
  - 步骤 3 批次含 `ip-1` 且条数 ≤ `200`
  - 步骤 5 `dirty = 0`、`uploaded_at` 非空且 ≥ 写入时刻
  - 步骤 5 的第二次 `exportPending` 不再含 `ip-1`
  - 步骤 6 末值 = `0`
  - 若 `ackPending` 只清 `dirty` 不写 `uploaded_at`，判失败（PRD 两个动作都要）

### TC-B2-09 上传失败不 `ack`，`dirty` 保持 1 且下次仍导出

- 覆盖：R-30
- 批次：B2｜类型：负例｜判据来源：直引（`index.md:53`「`dirty=1` 由同步服务取走并回执；失败保持 1」）
- 前置：TC-B2-08 通过。
- 步骤：
  1. `recordProgress('ip-2', 1000, 10000)`
  2. `exportPending(200)`（模拟同步服务取走）
  3. 不调用 `ackPending`（模拟上传失败），再 `recordProgress('ip-2', 9000, 10000)`
  4. 再 `exportPending(200)`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-09*'; $LASTEXITCODE`
- 预期：没回执就一直待上传，且按 `updated_at` 取最新。
- 判据：
  - 步骤 3 后 `dirty` 仍 = `1`
  - 步骤 4 批次里 `ip-2` 的 `position_ms` = `9000`（取最新值，不重传旧值）
  - 步骤 4 条数 = `1`（同 IP 不重复占两个名额）
  - 步骤 5 末值 = `0`
  - 若 `exportPending` 一取走就清 `dirty`（乐观清），判失败

### TC-B2-10 `applyRemote` 早于本地忽略、同时间取本地

- 覆盖：R-31
- 批次：B2｜类型：负例｜判据来源：直引（V-10「`applyRemote` 晚者胜、同时间取本地」）
- 前置：本地 `ip-1` 记录 `position_ms=5000`、`updated_at=1000`、`play_count=1`、`origin='local'`。
- 步骤：
  1. `applyRemote([{ipId:'ip-1', positionMs:7000, updatedAt:900, playCount:9}])`（更早）
  2. 读记录
  3. `applyRemote([{ipId:'ip-1', positionMs:8000, updatedAt:1000, playCount:9}])`（同时间）
  4. 读记录
  5. `applyRemote([{ipId:'ip-1', positionMs:9000, updatedAt:2000, playCount:9, origin:'remote'}])`
  6. 读记录
  7. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-10*'; $LASTEXITCODE`
- 预期：早的丢弃，同时间保留本地，晚的覆盖且计数取大。
- 判据：
  - 步骤 2 `position_ms = 5000`、`play_count = 1`（忽略更早）
  - 步骤 4 `position_ms = 5000`、`updated_at = 1000`、`origin = 'local'`（同时间取本地）
  - 步骤 6 `position_ms = 9000`、`play_count = 9`（晚者胜 + 计数取大）
  - 三次调用都不抛异常；步骤 6 后 `dirty` 不进待上传队列（远端来的不该回流，`playback/index.md:79` 语义）
  - 步骤 7 末值 = `0`
  - 若同时间被远端覆盖（`position_ms` 变 8000），判失败

### TC-B2-11 批次上限 200；同步服务不得直接改 `playback_record`（边界）

- 覆盖：R-31、R-32
- 批次：B2｜类型：边界｜判据来源：派生（`playback/index.md:126` 200 条上限；`index.md:142` 只许调 `applyRemote`，PRD 未给机判形态）
- 前置：`playback_record` 有 250 条 `dirty=1` 记录（用单测批量插入）。
- 步骤：
  1. `exportPending(200)` → 取条数
  2. `exportPending(1000)` → 取条数
  3. `Select-String -Path .\apps\android\app\src\main\java\com\keeper\sync -Recurse -Pattern 'playback_record','PlaybackDao','recordProgress','applyRemote'`
  4. 人工看步骤 3 命中行的上下文是否为「调服务接口」而非「直接 UPDATE」
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B2-11*'; $LASTEXITCODE`
- 预期：单次最多 200 条；同步内核里没有直写播放表的代码。
- 判据：
  - 步骤 1 条数 = `200`、步骤 2 条数 = `200`（上限夹住，不因传 1000 就全量）
  - 步骤 2 的 200 条与步骤 1 的前 200 条一致（按 `updated_at` 分批稳定）
  - 步骤 3 中同步包内命中 `playback_record` 的次数 = `0`（表名不得出现在同步内核）
  - 步骤 3 中 `applyRemote` 命中 ≥ `1`（同步服务走接口）
  - 步骤 5 末值 = `0`
  - 若同步内核直接持有 `PlaybackDao` 并 `@Update`，判失败

### TC-B3-01 进入即播、视频与音频共用一套控制（Media3）

- 覆盖：R-33
- 批次：B3｜类型：正例｜判据来源：直引（F-P6-11「播放器（Media3、视频/音频同一套控制）」；`videoDetail/index.md:32`）
- 前置：B3 已接 Media3 与播放 Activity；真机上有 `ip-1`（视频，本地文件已 `synced`）与 `ip-music-1`（音频，已 `synced`）。
- 步骤：
  1. 单测：用 fake `Player`（Media3 `Player` 接口的测试实现）驱动控制层，断言「视频 / 音频两条路径调的是同一组控制方法」
  2. 真机：从视频列表点 `ip-1`，看是否 ≤2s 起播
  3. 真机：从音频列表点 `ip-music-1`，同样看起播
  4. `adb logcat -d -s KeeperPlayer | Select-String 'createPlayer','mediaId'`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-01*'; $LASTEXITCODE`
- 预期：两种媒体都进入同一播放器实例类型，且自动播放。
- 判据：
  - 步骤 1 单测断言：视频与音频的控制入口都是同一 `PlaybackController`（同一类、同一方法名），命中 ≥ `1`
  - 步骤 2、3 都起播（画面 / 声音出现），无「点两次才播」
  - 步骤 4 日志里 `ExoPlayer` 或 `createPlayer` 命中 ≥ `2` 次（两次进入各一次），且不含 `MediaPlayer`
  - 步骤 5 末值 = `0`
  - 证据：`TC-B3-01-a.png`（视频起播）、`TC-B3-01-b.png`（音频起播）、`TC-B3-01-log.txt`

### TC-B3-02 物料文件不存在时不初始化播放器、不崩

- 覆盖：R-33
- 批次：B3｜类型：负例｜判据来源：直引（`videoDetail/index.md:116`「物料缺失 \| 进入时弹 **alert**…不初始化播放器」；PRD §2 目标 5「不静默失败」）
- 前置：`ip-broken` 的 `material.sync_state='synced'` 但文件已从磁盘删掉（构造为不同步 `missing`，直接删文件）。
- 步骤：
  1. 真机点 `ip-broken` 的列表卡
  2. 看是否弹 alert、是否起播放器
  3. `adb logcat -d | Select-String 'ExoPlaybackException','FileNotFoundException','FATAL'`
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-02*'; $LASTEXITCODE`
- 预期：给明确提示，播放器不初始化。
- 判据：
  - 步骤 2 弹出 alert，文案含「无法播放」与「文件缺失」或「去电脑端重新同步」（`videoDetail/index.md:116`）
  - 步骤 2 后播放器未创建（日志无 `createPlayer`）；不出现黑屏无提示
  - 步骤 3 `FATAL` 命中 `0`；`FileNotFoundException` 允许出现但必须被捕获并转为提示（同一日志里能看到提示文案）
  - 步骤 4 末值 = `0`
  - 证据：`TC-B3-02-a.png`（alert）、`TC-B3-02-log.txt`
  - 若直接崩到桌面或静默返回列表，判失败

### TC-B3-03 有恢复点从恢复点续播（±1s），无恢复点从头（边界）

- 覆盖：R-33、R-27
- 批次：B3｜类型：边界｜判据来源：直引（V-9 恢复点；`videoDetail/index.md:32`「默认从上次位置续播」）
- 前置：`ip-1` 有记录 `position_ms=80000`；`ip-2` 无记录。
- 步骤：
  1. 单测：把 `getResume` 打桩成 `80000` / `0` 两种，驱动播放器初始化，断言 `seekTo` 调用参数
  2. 真机点 `ip-1`，播 3s 后看进度条起点
  3. 真机点 `ip-2`，看是否从 0 开始
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-03*'; $LASTEXITCODE`
- 预期：有记录就 seek，无记录不 seek（或 seek 到 0）。
- 判据：
  - 步骤 1：`getResume=80000` 时 `seekTo` 参数在 `[79000, 81000]`；`getResume=0` 时 `seekTo` 未被调用或参数 = `0`
  - 步骤 2 进度条起点 ≈ 80s（容差 ±1s），不是 0
  - 步骤 3 起点 = 0
  - 步骤 4 末值 = `0`
  - 若 `seekTo` 在 `onPlaybackStateChanged(READY)` 之前调用导致被忽略（起点仍是 0），判失败
  - 证据：`TC-B3-03-a.png`、`-b.png`

### TC-B3-04 五项手势与倍速（真机）

- 覆盖：R-34
- 批次：B3｜类型：正例｜判据来源：直引（V-12「横滑进度、竖滑亮度/音量…倍速 0.5×–2× 生效且退出恢复 1×」；§0 Q-8）
- 前置：真机装 B3 包；`ip-1` 可播；屏幕亮度与媒体音量记初值。
- 步骤：
  1. 竖屏播放中，水平拖动画面 → 看进度气泡与松手后 seek
  2. 在左半屏上下滑 → 看亮度百分比与系统亮度
  3. 在右半屏上下滑 → 看媒体音量（`adb shell settings get system volume_music_speaker` 前后对比）
  4. 打开倍速（视频侧控制层 / 有声书次控），切 0.5×、1.5×、2×，各听 5s；退出页面再进，看是否恢复 1×
  5. 点全屏按钮 → 看是否转横屏；返回 → 回竖屏且回到原滚动位置
  6. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-04*'; $LASTEXITCODE`
- 预期：五项都生效且互不串扰。
- 判据：
  - 步骤 1 拖动过程中出现目标时间气泡，松手才 seek（`videoDetail/index.md:59`「拖动时气泡显示目标时间，松手才 seek」）
  - 步骤 2 亮度随滑动变化，松手显示百分比；全屏高度滑满 = 0→100%
  - 步骤 3 媒体音量变化，**系统铃声不变**（`videoDetail/index.md:44`「只调媒体音量，不调系统铃声」）
  - 步骤 4 三档都生效（听感或 `dumpsys media_session` 里 `speed` 值），退出重进后 = `1.0`
  - 步骤 5 真的转横屏（`adb shell dumpsys activity | Select-String 'mOrientation'`）并只显示播放器
  - 步骤 6 末值 = `0`
  - 证据：`TC-B3-04-a.png`（进度气泡）、`-b.png`（亮度）、`-c.png`（音量）、`-d.png`（全屏）、`TC-B3-04-录音.m4a`（倍速听感，可选）

### TC-B3-05 长按不加速、双击不点赞、倍速松手回 1×（Q-8 排除项）

- 覆盖：R-34、R-35
- 批次：B3｜类型：负例｜判据来源：直引（§0 Q-8「五项手势，不测长按快进与双击点赞」）
- 前置：TC-B3-04 通过。
- 步骤：
  1. 播放中长按画面 2s 再松手，观察左上角是否出现「2x 播放中」、播放速度是否变化
  2. 双击画面中部，观察是否出现点赞动画 / 红心
  3. 打开倍速 1.5×，正常播放 10s 后不退出页面，看倍速是否被自动重置
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-05*'; $LASTEXITCODE`
- 预期：Q-8 已把长按快进与双击点赞划到 v2；若实现里仍带这两项，必须证明「不干扰五项」，否则视为超范围实现、本轮判不通过。
- 判据：
  - 步骤 1、2 若出现「2x 播放中」或点赞动画，本条判「超范围实现」，需 PRD 侧确认（记入 §6.3 第 5 条），不按失败计但必须留痕
  - 步骤 1 松手后播放速度回到当前设定倍速（不是停在 2×）
  - 步骤 3 倍速在页面存活期间**不被重置**（只在退出重建时回 1×）
  - 步骤 4 末值 = `0`
  - 证据：`TC-B3-05-a.png`（长按）、`-b.png`（双击）
  - 若长按被实现成「改变播放速度」且松手不回位，判失败（会与 V-12 的倍速判据冲突）

### TC-B3-06 手势方向平局与 seek 越界（边界）

- 覆盖：R-34
- 批次：B3｜类型：边界｜判据来源：派生（`videoDetail/index.md:50` 只写「水平位移 > 垂直位移」，未写相等与越界；本条按同一条判定规则补边界）
- 前置：TC-B3-04 通过；播放器单测可注入触摸序列（或真机上用开发者「指针位置」叠加层辅助）。
- 步骤：
  1. 构造位移 `dx=100, dy=100`（完全相等）的手势
  2. 构造 `dx=99, dy=100`
  3. 构造横向拖动到「总时长 + 30s」的位置
  4. 构造横向拖动到 `-30s`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-06*'; $LASTEXITCODE`
- 预期：平局归到亮度 / 音量分支；越界被夹到 `[0, duration]`。
- 判据：
  - 步骤 1、2 都走亮度 / 音量分支（`dx > dy` 才走进度；相等不满足严格大于）
  - 步骤 1 的亮度 / 音量取**起始半屏**（左亮度、右音量），不按终点
  - 步骤 3 的 `seekTo` 参数 = `duration_ms`（不溢出）
  - 步骤 4 的 `seekTo` 参数 = `0`（不出现负值）
  - 步骤 5 末值 = `0`
  - 若平局时走进度分支或越界抛出异常，判失败

### TC-B3-07 多音轨切换 + SRT / VTT 正常显示（真机）

- 覆盖：R-36、R-37
- 批次：B3｜类型：正例｜判据来源：直引（V-13「多音轨文件可切；SRT/VTT 正常显示」）
- 前置：样本 `ip-multi`（MKV，2 条音轨：国语 / 英语；外挂 `a.srt`、`a.vtt` 各一份，UTF-8）；`material_binding` 里字幕 `role='subtitle'` 两行。
- 步骤：
  1. 进入 `ip-multi`，点控制层「音轨」→ 切到英语轨，听 5s
  2. 观察是否重建播放器（`adb logcat -d -s KeeperPlayer | Select-String 'createPlayer'` 计数）
  3. 点「字幕」→ 选 SRT，看字幕出现
  4. 切到 VTT，看字幕出现且时间轴对得上（同一句出现时刻相差 ≤0.5s）
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-07*'; $LASTEXITCODE`
- 预期：音轨换了但不重载；两种字幕都能显示。
- 判据：
  - 步骤 1 声音变成英语轨，选中项青色打勾（`videoDetail/index.md:58`）
  - 步骤 2 `createPlayer` 计数在切换前后**不变**（只换轨，`videoDetail/index.md:59`「选中立即生效，不重载视频，只换轨」）
  - 步骤 3、4 字幕文字正确出现在画面底部，且 VTT 与 SRT 内容一致
  - 步骤 5 末值 = `0`
  - 证据：`TC-B3-07-a.png`（音轨弹层）、`-b.png`（SRT）、`-c.png`（VTT）、`TC-B3-07-log.txt`

### TC-B3-08 ASS 只做纯文本降级、不渲染特效、不崩

- 覆盖：R-37
- 批次：B3｜类型：负例｜判据来源：直引（§0 Q-3「ASS 只做纯文本降级」；V-13「ASS 以纯文本降级显示且不崩」）
- 前置：样本 `ip-ass`（外挂 `a.ass`，含 `{\an8}`、`{\pos()}`、`Dialogue` 与 `Style` 段）。
- 步骤：
  1. 进入 `ip-ass`，字幕选那个 ASS 文件
  2. 看画面：文字是否显示、是否出现定位 / 颜色 / 卡拉 OK 等特效
  3. `adb logcat -d | Select-String 'libass','ass_','FATAL'`
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-08*'; $LASTEXITCODE`
- 预期：只显示纯文本，`{\...}` 标记被剥掉。
- 判据：
  - 步骤 2 字幕出现且内容是纯文本（无着色、无位移特效、无卡拉 OK）
  - 步骤 2 画面上不出现 `{\an8}` 这类原始标记（必须被剥离，否则等于「没解析」也判失败）
  - 步骤 3 `libass` 命中 `0`（Q-3 不引第三方渲染库）；`FATAL` 命中 `0`
  - 步骤 4 末值 = `0`
  - 证据：`TC-B3-08-a.png`、`TC-B3-08-log.txt`
  - 若把 ASS 整个当二进制拒绝并显示「字幕无法解析」，判失败（Q-3 要求降级显示，不是拒绝）

### TC-B3-09 坏字幕给「字幕无法解析」、GBK 兜底成功、不崩

- 覆盖：R-37
- 批次：B3｜类型：负例｜判据来源：直引（§6 风险「读取时探测 BOM 与 GBK 兜底，失败给「字幕无法解析」」）
- 前置：样本三份：`bom.srt`（UTF-8 BOM）、`gbk.srt`（GBK 编码）、`junk.srt`（随机二进制 / 时间轴乱序）。
- 步骤：
  1. 依次加载三份字幕
  2. 看 BOM 与 GBK 两份是否中文正常
  3. 看 `junk.srt` 是否给「字幕无法解析」提示且不崩
  4. `adb logcat -d | Select-String 'UnsupportedEncoding','MalformedInput','FATAL'`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-09*'; $LASTEXITCODE`
- 预期：两份正常，坏的一份给提示。
- 判据：
  - BOM 与 GBK 两份中文字幕正常显示，无乱码（不能出现 `????` 或方块）
  - `junk.srt` 显示「字幕无法解析」类提示（文案含「字幕」与「解析」），且视频继续播
  - 步骤 4 `FATAL` 命中 `0`；编码探测相关异常被捕获
  - 步骤 5 末值 = `0`
  - 证据：`TC-B3-09-a.png`（BOM）、`-b.png`（GBK）、`-c.png`（坏字幕提示）

### TC-B3-10 无音轨 / 无字幕时弹层显示「无」（边界）

- 覆盖：R-36
- 批次：B3｜类型：边界｜判据来源：派生（`videoDetail/index.md:117`「音轨 / 字幕缺失 \| 弹层对应项显示「无」，不报错」；PRD 未写）
- 前置：样本 `ip-single`（单音轨 MP4、无外挂字幕）。
- 步骤：
  1. 进入 `ip-single`，打开音轨弹层
  2. 打开字幕弹层
  3. 点击「无」项，看是否崩
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-10*'; $LASTEXITCODE`
- 预期：两个弹层都能打开，只显示「无」，不报错。
- 判据：
  - 音轨弹层至少有 1 项且文案为「无」或含一条默认轨道（不出现空白弹层）
  - 字幕弹层只有「关闭」（`videoDetail/index.md:59`「字幕列表为「关闭 / 中文 / 英文 / 中英双语」」——无字幕时只剩关闭）
  - 步骤 3 不崩、不弹系统错误
  - 步骤 4 末值 = `0`
  - 证据：`TC-B3-10-a.png`、`-b.png`

### TC-B3-11 后台播放 + MediaSession 通知 + 锁屏可控（真机）

- 覆盖：R-38
- 批次：B3｜类型：正例｜判据来源：直引（V-14「播放中按 Home 仍出声；锁屏通知可暂停/继续/下一首」；§0 Q-4）
- 前置：真机 Android 8.0+；`ip-music-1`、`ip-music-2` 可播；通知权限已给。
- 步骤：
  1. 播放 `ip-music-1`，按 Home 键回桌面，听是否继续出声
  2. `adb shell dumpsys media_session | Select-String 'com.keeper'`，记 `state=` 与 `metadata`
  3. 下拉通知栏，看是否有播放通知（标题 / 封面 / 三个动作）
  4. 锁屏后点通知的「暂停」「继续」「下一首」
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-11*'; $LASTEXITCODE`
- 预期：退到后台不断播，通知与锁屏都能控。
- 判据：
  - 步骤 1 声音继续（≥ 10s 不停）
  - 步骤 2 输出含 `com.keeper` 且 `state=3`（PLAYING）；`metadata` 含曲名
  - 步骤 3 通知存在且动作按钮 ≥ 3
  - 步骤 4 三个动作都生效（暂停后 `state=2`，继续后 `state=3`，下一首后曲名变 `ip-music-2`）
  - 步骤 5 末值 = `0`
  - 证据：`TC-B3-11-a.png`（通知栏）、`-b.png`（锁屏）、`TC-B3-11-dumpsys.txt`
  - 若只有通知没有 MediaSession（锁屏不显示控件），判失败（Q-4 要求两者）

### TC-B3-12 通知权限被拒时仍能后台出声、不崩

- 覆盖：R-38、R-39
- 批次：B3｜类型：负例｜判据来源：派生（Q-4 只要求「做 MediaSession + 前台服务通知」，未写权限被拒的降级；本条按「不静默失败」意图补）
- 前置：真机 Android 13+（通知权限可运行时拒绝）；先 `adb shell pm revoke com.keeper android.permission.POST_NOTIFICATIONS`。
- 步骤：
  1. 删权限后启动 App，播放 `ip-music-1`
  2. 按 Home，听是否继续
  3. `adb logcat -d | Select-String 'ForegroundServiceStartNotAllowed','SecurityException','FATAL'`
  4. 回到 App 看是否有「通知已关闭，无法在锁屏控制」类说明
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-12*'; $LASTEXITCODE`
- 预期：不崩，后台播不断，用户知道为什么没有锁屏控件。
- 判据：
  - 步骤 2 声音继续（前台服务即便通知不可见也要跑）
  - 步骤 3 `FATAL` 命中 `0`；`SecurityException` 允许出现在日志但必须被捕获（同日志能看到降级说明）
  - 步骤 4 有明确说明（或在设置页给出入口），不是静默无声
  - 步骤 5 末值 = `0`
  - 证据：`TC-B3-12-a.png`（说明文案）、`TC-B3-12-log.txt`
  - 若播放直接停止且无任何提示，判失败（V-14 的失败面不能是静默）

### TC-B3-13 进程被杀后恢复到上次位置（边界）

- 覆盖：R-39
- 批次：B3｜类型：边界｜判据来源：直引（§6 风险「前台服务 + MediaSession；被杀后恢复到上次位置」）
- 前置：TC-B3-11 通过；`ip-music-1` 播放到约 60s（记录已写）。
- 步骤：
  1. 播放到 60s 后按 Home
  2. `adb shell am kill com.keeper`（模拟系统回收）
  3. 从最近任务重新打开 App，进入 `ip-music-1`
  4. 看进度条起点
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-13*'; $LASTEXITCODE`
- 预期：从 60s 附近继续，不从 0 开始。
- 判据：
  - 步骤 4 起点在 `[55000, 65000]`（5 秒写入节拍带来的 5s 误差可接受）
  - 步骤 2 之后 `playback_record` 里 `position_ms` 仍 ≈ 60000（进程被杀前的最后一次写入已落盘）
  - 步骤 3 重进不崩、不白屏
  - 步骤 5 末值 = `0`
  - 证据：`TC-B3-13-a.png`（重进后进度条）
  - 若回到 0（说明只在退出页面时写、被杀时丢进度），判失败

### TC-B3-14 飞行模式下播已同步视频与音频（真机）

- 覆盖：R-40
- 批次：B3｜类型：正例｜判据来源：直引（V-11「飞行模式下打开已同步视频与音频均可播」）
- 前置：真机已同步 `ip-1`（视频）与 `ip-music-1`（音频），两者 `sync_state='synced'` 且文件存在（进 App 后先用媒体库查询确认）。
- 步骤：
  1. `adb shell cmd connectivity airplane-mode enable`
  2. 播放 `ip-1`，看 30s
  3. 播放 `ip-music-1`，看 30s
  4. `adb logcat -d | Select-String 'UnknownHostException','ConnectException','FATAL'`
  5. 关飞行模式 `adb shell cmd connectivity airplane-mode disable`
  6. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-14*'; $LASTEXITCODE`
- 预期：断网照播，不发任何网络请求。
- 判据：
  - 步骤 2、3 都连续播放 ≥ 30s 不中断（无缓冲转圈）
  - 步骤 4 三个模式命中 `0`（播放路径不联网）
  - 步骤 1 之前 App 不因离线进入错误页（列表仍显示，可播项仍可点）
  - 步骤 6 末值 = `0`
  - 证据：`TC-B3-14-a.png`（飞行模式图标 + 视频播放）、`-b.png`（音频）、`TC-B3-14-log.txt`

### TC-B3-15 未同步条目点击给「未同步」提示，文案与「文件缺失」不同

- 覆盖：R-40
- 批次：B3｜类型：负例｜判据来源：直引（V-15「`sync_state != synced` 与文件缺失两种文案不同，点击都不崩」）
- 前置：`ip-pending`（物料 `sync_state='pending'`，文件**存在**——同步中留下的临时文件也算存在）、`ip-missing`（`synced` 但文件已删）。
- 步骤：
  1. 在列表里点 `ip-pending`
  2. 点 `ip-missing`
  3. 抄录两次提示的完整文案
  4. 两次之后都确认未起播放器
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-15*'; $LASTEXITCODE`
- 预期：两种提示文案可区分，且都不崩。
- 判据：
  - 步骤 1 文案含「未同步」或「同步中」之类字样，且**不含**「文件缺失」
  - 步骤 2 文案含「文件缺失」/「无法播放」
  - 两份文案不相等（逐字比对，V-15 的硬要求）
  - 步骤 4 两次都没有 `createPlayer` 日志
  - 步骤 5 末值 = `0`
  - 证据：`TC-B3-15-a.png`、`-b.png`，并把两段文案贴进报告

### TC-B3-16 `synced` 但文件被删 → 提示「文件缺失」、不启动播放器

- 覆盖：R-40
- 批次：B3｜类型：负例｜判据来源：直引（V-15；`library/index.md:265`「缺失则置 `missing`；查询侧过滤，不删记录」）
- 前置：`ip-x` 的 `sync_state='synced'`，文件已删；尚未跑同步巡检。
- 步骤：
  1. 点 `ip-x`
  2. 跑一次本地巡检（同步服务阶段 1.5 的 `stat` 巡检）
  3. 查 `material.sync_state`
  4. 再点一次 `ip-x`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-16*'; $LASTEXITCODE`
- 预期：巡检前后都给提示；巡检把状态改成 `missing` 但不删记录。
- 判据：
  - 步骤 1 直接给「文件缺失」提示（不因状态还是 `synced` 就去播）
  - 步骤 3 `sync_state = 'missing'` 且 `material` 行数不变（不删记录，`library/index.md:265`）
  - 步骤 4 与步骤 1 文案相同
  - 步骤 5 末值 = `0`
  - 证据：`TC-B3-16-a.png`、`TC-B3-16-db.txt`（巡检前后的 `sync_state` 输出）
  - 若巡检把物料行删掉（记录消失），判失败

### TC-B3-17 可播三条件的真值表：缺一条就不算可播（边界）

- 覆盖：R-40
- 批次：B3｜类型：边界｜判据来源：直引（`index.md:34` 三条口径；§1.5 冲突二「搜索页按三条执行」）
- 前置：单测可造 8 种组合（`material` 行有/无 × 文件有/无 × `synced`/`pending`）。
- 步骤：
  1. 造组合表：
     - A：有物料 + 有文件 + `synced` → 可播
     - B：有物料 + 有文件 + `pending` → 不可播
     - C：有物料 + 无文件 + `synced` → 不可播
     - D：有物料 + 无文件 + `pending` → 不可播
     - E：无物料 + 有文件 + — → 不可播
  2. 对每个组合调可播判定（媒体库 `isPlayable(ipId)` 与搜索过滤两处）
  3. 比对两处判定结果一致
  4. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B3-17*'; $LASTEXITCODE`
- 预期：只有 A 可播；媒体库与搜索页判定完全一致。
- 判据：
  - 步骤 2 只有 A 返回 `true`，B/C/D/E 返回 `false`
  - 步骤 3 两处结果逐条相同（`index.md:34`「页面与服务不得各自解释」）
  - 组合 E 不抛异常（无物料时返回 false，不是 NPE）
  - 步骤 4 末值 = `0`
  - 若 C（`synced` 无文件）被判可播，判失败——这正是 §1.5 冲突二里被漏掉的那一条

### TC-B4-01 三个首页与 preview 逐区一致（真机对照）

- 覆盖：R-41、R-42
- 批次：B4｜类型：正例｜判据来源：直引（V-16「人工逐区对照 `ui/android/pages/{home,videoHome,soundHome}/preview.html`」）
- 前置：B4 已出九页；库里有 7 部电影、2 部剧（各 2 季）、3 条短视频、12 首音乐、1 张专辑、1 本有声书，全部 `synced`。
- 步骤：
  1. 打开首页，逐区对照 `docs/prds/20261220220000_Begin/ui/android/pages/home/preview.html`
  2. 打开视频首页，对照 `videoHome/preview.html`
  3. 打开音频首页，对照 `soundHome/preview.html`
  4. 记录三页各自的差异清单（区域名 + 差异描述）
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-01*'; $LASTEXITCODE`
- 预期：三页区域顺序、数量、文案与预览一致。
- 判据：
  - 首页三块顺序 = 同步卡 → 快捷入口 → 播放记录；六入口一行 6 列、顺序固定（`home/index.md:46`）
  - 播放记录每组 ≤ 2 张，组标题右侧有「更多」（`home/index.md:76`）
  - 视频首页轮播张数 = `5`（Q-7；与 `videoHome/preview.html` 的 3 张差异记入 §6.3 第 1 条），Tab 三项顺序 电影→剧集→短视频
  - 音频首页 Tab 四项 + 排行榜分「歌曲 / 有声书」两段，第 1/2/3 名颜色 `#F0B537` / `#5EF6FF` / `#F75049`（`soundHome/index.md:125`）
  - 三页都不显示播放进度（`videoHome/index.md:167`）
  - 步骤 5 末值 = `0`
  - 证据：`TC-B4-01-home.png`、`-video.png`、`-sound.png` + 差异清单粘贴进报告

### TC-B4-02 零数据与半空状态下首页不崩、文案明确

- 覆盖：R-41、R-42
- 批次：B4｜类型：负例｜判据来源：直引（V-16；`home/index.md:168` 空态、`soundHome/index.md:155` 排行榜空态）
- 前置：清空媒体库与播放记录（保留同步六表），构造三种库：全空、只有视频、只有音频。
- 步骤：
  1. 全空库进首页 / 视频首页 / 音频首页
  2. 只有视频库进三页
  3. 只有音频库进三页
  4. 每页抄录空态文案与置灰项
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-02*'; $LASTEXITCODE`
- 预期：三页都能打开，空态有文案，置灰项位置不跳。
- 判据：
  - 全空库首页显示「还没有内容 · 去 PC 端同步」+ 主操作按钮（`home/index.md:168`）；同步卡不渲染；播放记录整块不渲染
  - 全空库视频首页：轮播整块不渲染、Tab 条保留、当前 Tab 显示「还没有视频内容 · 去 PC 端同步」（`videoHome/index.md:145`）
  - 全空库音频首页排行榜空态为「还没有播放记录」+ 说明（`soundHome/index.md:155`）
  - 只有视频时音频类入口置灰且无角标，位置保留（`home/index.md:170`）
  - 三页在三种库下都不崩、不白屏
  - 步骤 5 末值 = `0`
  - 证据：`TC-B4-02-empty.png`、`-videoonly.png`、`-soundonly.png`

### TC-B4-03 Tab 角标边界（0 / 99+ / 清零只清一个）与同步项运行态（边界）

- 覆盖：R-42、R-48
- 批次：B4｜类型：边界｜判据来源：派生（`videoHome/index.md:80-81` 角标规则与清零、`layout/index.md:38` 运行态；PRD 只写「页面与预览一致」）
- 前置：B4 页面可用；可注入「上次查看时间」。
- 步骤：
  1. 造「上次查看后新增 0 条」的 Tab，看角标
  2. 造新增 120 条，看角标
  3. 切到该 Tab，再切回，看角标
  4. 触发一次同步任务，在首页观察底部导航「同步」项是否旋转；暂停任务再看
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-03*'; $LASTEXITCODE`
- 预期：0 不显示；>99 显示 `99+`；切到即清零；同步项与任务状态同源。
- 判据：
  - 步骤 1 无角标（不显示 `0`）
  - 步骤 2 显示 `99+`
  - 步骤 3 该 Tab 角标消失，其它 Tab 角标不变（`videoHome/index.md:81`「只清被切到的这一个」）
  - 步骤 4 首页里「同步」项在跑时旋转、暂停时静止（`layout/index.md:33-35`），且与同步卡状态一致
  - 步骤 5 末值 = `0`
  - 证据：`TC-B4-03-a.png`（99+）、`-b.png`（清零前后对照）、`-c.png`（旋转态）

### TC-B4-04 视频详情 / 音频详情与 preview 一致（真机对照）

- 覆盖：R-43
- 批次：B4｜类型：正例｜判据来源：直引（V-17「人工对照 `{videoDetail,soundDetail}/preview.html`」）
- 前置：B4 两页可用；`ep-3`（剧集第 3 集）、`mv-1`（电影）、`ip-music-1`、`ip-audiobook-1` 可播。
- 步骤：
  1. 进 `ep-3` 视频详情，对照 `videoDetail/preview.html`
  2. 进 `mv-1` 视频详情，确认无内容 Tab
  3. 进 `ip-music-1` 音频详情，对照 `soundDetail/preview.html`
  4. 进 `ip-audiobook-1`，看倍速五档与定时关闭
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-04*'; $LASTEXITCODE`
- 预期：两页结构与预览一致，两处差异有记录。
- 判据：
  - `ep-3` 页：播放器在上、信息区在下；内容 Tab 两栏「选集（默认）/ 本集信息」（`videoDetail/index.md:84`）；选集行是紧凑行（集号 + 标题 + 时长 + 副行）
  - `mv-1` 页：**无** Tab 栏（`videoDetail/index.md:87`）
  - 音频详情：封面 1:1 居中、播放中旋转（音乐）、歌名 / 歌手 / 专辑、进度条、三主控（`soundDetail/index.md:24-30`）
  - 有声书详情：封面**不**旋转、倍速五档常驻、有定时关闭（`soundDetail/index.md:77-78`）
  - 步骤 5 末值 = `0`
  - 证据：`TC-B4-04-videodetail.png`、`-movie.png`、`-sounddetail.png`、`-audiobook.png`

### TC-B4-05 无效 `albumId` 与空专辑两种情况都给明确页面

- 覆盖：R-44
- 批次：B4｜类型：负例｜判据来源：派生（`album/index.md:172-173` 两种状态；PRD 只要求「空库与离线各有明确文案」）
- 前置：`season-empty`（0 集）、`album-empty`（0 子项）。
- 步骤：
  1. 用 `albumId='not-exist'` 直达 album 页
  2. 用 `season-empty` 进 album 页
  3. 用 `album-empty` 进 album 页
  4. 三页各截图并抄文案
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-05*'; $LASTEXITCODE`
- 预期：无效 id 整页提示；空专辑保留介绍区 + 列表空态。
- 判据：
  - 步骤 1 整页「找不到这个专辑」+ 返回，**不**渲染半屏空壳（`album/index.md:172`）
  - 步骤 2、3 介绍区照常显示，列表给「这个专辑下还没有可播放的内容」（`:173`）
  - 三页都不崩；返回键都能回到上一页
  - 步骤 5 末值 = `0`
  - 证据：`TC-B4-05-invalid.png`、`-empty.png`

### TC-B4-06 集数 50 vs 51 的分段栏出现条件（边界）

- 覆盖：R-44
- 批次：B4｜类型：边界｜判据来源：派生（`album/index.md:153`「分段 tab 仅当条数 ≥ 51 时出现」；`videoDetail/index.md:140`「条数 ≥ 51 才显示」）
- 前置：`season-50`（恰好 50 集可播）、`season-51`（51 集）、`season-120`（120 集）。
- 步骤：
  1. 进 `season-50` 的 album 页，看是否有分段栏
  2. 进 `season-51`，看分段栏是否只有一段「1-50」「51-51」两段
  3. 进 `season-120`，看是否有三段且可横滑
  4. 在 `season-120` 里切到第 3 段，看页面滚动位置是否停住（不跳回介绍区）
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-06*'; $LASTEXITCODE`
- 预期：50 条不显示分段；51 条起显示；切段不跳页。
- 判据：
  - 步骤 1 无分段栏（恰好 50 条只有一段）
  - 步骤 2 两段，标签文字为 `1-50`、`51-51`（`album/index.md:147`）
  - 步骤 3 三段且可横滑，不折行
  - 步骤 4 滚动位置不动（不回到顶部 / 介绍区）
  - 步骤 5 末值 = `0`
  - 证据：`TC-B4-06-50.png`、`-51.png`、`-120.png`

### TC-B4-07 搜索页与 preview 一致：占位、历史、建议（真机对照）

- 覆盖：R-45
- 批次：B4｜类型：正例｜判据来源：直引（V-18「人工对照 `search/preview.html`」；V-7 建议 ≤5）
- 前置：B4 搜索页可用；历史池已有 video 5 条、sound 3 条、all 2 条。
- 步骤：
  1. 从综合首页进搜索，看占位文案
  2. 从视频首页进搜索，看占位文案与历史
  3. 从音频首页进搜索，看占位文案与历史
  4. 输入「沙」停 300ms，看建议条数与内容
  5. 对照 `docs/prds/20261220220000_Begin/ui/android/pages/search/preview.html`
  6. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-07*'; $LASTEXITCODE`
- 预期：占位随范围变，历史按 scope 分池，建议 ≤5。
- 判据：
  - 步骤 1 占位「搜索电影、剧集、音乐…」（`search/index.md:33`）
  - 步骤 2 占位「搜索电影、剧集、短视频…」且历史只显示 video 池 5 条
  - 步骤 3 占位「搜索音乐、专辑、有声书…」且历史只显示 sound 池 3 条
  - 步骤 4 建议 ≤ 5 条且每条带类型图标与高亮标题（`search/index.md:106`）
  - 页面无历史时只有一句说明，不放大图（`search/index.md:45`）
  - 步骤 6 末值 = `0`
  - 证据：`TC-B4-07-a.png`（全部）、`-b.png`（视频）、`-c.png`（音频）、`-d.png`（建议）

### TC-B4-08 结果页与 preview 一致：计数、chip、排序、去重（真机对照）

- 覆盖：R-46
- 批次：B4｜类型：正例｜判据来源：直引（V-18；V-15「只列 synced」）
- 前置：B4 结果页可用；样本含 1 部电影（2 份物料，其中 1 份 `pending`）、1 季剧、2 首音乐。
- 步骤：
  1. 搜「沙丘」，看计数行、chip、结果条数
  2. 点 `ic_sort` 切「名称」「最近添加」「相关度」三档，各看顺序
  3. 从首页「电影」快捷入口进（空 query + `category=movie`），看计数与排序默认值
  4. 对照 `searchResult/preview.html`
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-08*'; $LASTEXITCODE`
- 预期：计数按 IP 去重，chip 只列有结果的类型，排序三档即时生效。
- 判据：
  - 步骤 1 计数行「找到 N 个结果」，N 与列表条数一致；同一 IP 的两份物料只 1 条，标签取分辨率最高的那份（`searchResult/index.md:62`）
  - 步骤 1 `pending` 那份物料不带出（只列 synced）
  - 步骤 2 三档各自生效，点档位立即应用并收起弹层（`searchResult/index.md:95`）
  - 步骤 3 空 query 进入时搜索条为空、占位随 `category`、默认「最近添加」（`searchResult/index.md:85`）
  - chip 只出现有结果的类型；范围是细分时改显示静态「范围：音乐」类标签（`:38`）
  - 步骤 5 末值 = `0`
  - 证据：`TC-B4-08-a.png`（结果列表）、`-b.png`（排序弹层）、`-c.png`（快捷入口进入）

### TC-B4-09 0 结果与查询失败两条失败面：有文案、可重试、保留旧结果

- 覆盖：R-46、R-49
- 批次：B4｜类型：负例｜判据来源：直引（V-18「空结果显示「没有找到」而不是空白页」；`searchResult/index.md:77` 查询失败）
- 前置：B4 结果页可用。
- 步骤：
  1. 搜一个库里肯定没有的词（如「不存在的片名」）
  2. 在 `scope='sound'` 下搜同一个词
  3. 用可注入的查询桩让下一次查询抛错，观察页面
  4. 点「重试」，看是否恢复
  5. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-09*'; $LASTEXITCODE`
- 预期：0 结果有完整文案，失败不清屏、可重试。
- 判据：
  - 步骤 1 显示「没有找到「不存在的片名」」+ 三条建议（减少关键词 / 检查错别字 / 去 PC 端同步），不是空白页（`searchResult/index.md:75`）
  - 步骤 1 计数行**不显示**（0 时隐藏，`:28`）
  - 步骤 2 文案下方注明「范围：音频」
  - 步骤 3 出现内嵌错误提示 + 「重试」，**上一次的结果仍在**（`searchResult/index.md:77`「保留上一次的结果；结果区内嵌，不走 toast」）
  - 步骤 4 重试后结果恢复，无整页白屏
  - 步骤 5 末值 = `0`
  - 证据：`TC-B4-09-a.png`（0 结果）、`-b.png`（带范围）、`-c.png`（失败 + 重试）

### TC-B4-10 记录页：空态 vs 到底、清空后果、二级页无底部导航（边界）

- 覆盖：R-47、R-48
- 批次：B4｜类型：边界｜判据来源：派生（`records/index.md:48` 空态与到底不同；`layout/index.md:16` 二级页无底部导航）
- 前置：记录页可用；造两组数据：一组 0 条（清空后）、一组 45 条（触发到底）。
- 步骤：
  1. 0 条时进记录页（从首页某组「更多」进）
  2. 45 条时进记录页，滚到底
  3. 长按一条删除，看提示
  4. 点「清空全部」，看 confirm 文案与按钮颜色；确认后回首页看对应组
  5. 看页面底部是否有底部导航
  6. `cd apps\android; .\gradlew.bat -I "$env:USERPROFILE\.keeper-toolchain\mirror-init.gradle" test --tests '*TC-B4-10*'; $LASTEXITCODE`
- 预期：两种「没有内容」形态可区分；清空只删记录；二级页无底部导航。
- 判据：
  - 步骤 1 显示「还没有播放记录」+「去同步」（`records/index.md:23`）
  - 步骤 2 底部是「没有更多」，**不是**空态文案（`:48`「空态是 0 条，到底是有数据但无更多」）
  - 步骤 3 删除后给 toast「已删除 1 条记录」，**无** confirm（`:37`「单条删除不弹确认」）
  - 步骤 4 confirm 为危险样式（确认键红色、文案「清空」，取消在左），正文含「只删记录，不动文件」；确认后首页对应组消失（`:35`）
  - 步骤 5 页面底部无底部导航（`layout/index.md:16`）；返回回首页且保留原滚动位置
  - 步骤 6 末值 = `0`
  - 证据：`TC-B4-10-empty.png`、`-end.png`、`-confirm.png`、`-after.png`

---

## 5 覆盖账

### 5.1 功能点 → 用例数（N=3 核对，逐条列编号）

| F 编号 | 覆盖 TC | 合计 | 正例 | 负例 | 边界 |
|---|---|---|---|---|---|
| F-P6-01 | TC-B0-01、TC-B0-02、TC-B0-03 | 3 | 1 | 1 | 1 |
| F-P6-02 | TC-B0-04、TC-B0-05、TC-B0-06、TC-B0-07 | 4 | 1 | 2 | 1 |
| F-P6-03 | TC-B0-08、TC-B0-09、TC-B0-10、TC-B0-11 | 4 | 1 | 2 | 1 |
| F-P6-04 | TC-B1-01、TC-B1-02、TC-B1-03、TC-B1-04 | 4 | 1 | 2 | 1 |
| F-P6-05 | TC-B1-05、TC-B1-06、TC-B1-07、TC-B1-08 | 4 | 2 | 1 | 1 |
| F-P6-06 | TC-B1-09、TC-B1-10、TC-B1-11 | 3 | 1 | 1 | 1 |
| F-P6-07 | TC-B1-12、TC-B1-13、TC-B1-14、TC-B1-15 | 4 | 1 | 2 | 1 |
| F-P6-08 | TC-B2-01、TC-B2-02、TC-B2-03、TC-B2-04 | 4 | 1 | 2 | 1 |
| F-P6-09 | TC-B2-05、TC-B2-06、TC-B2-07 | 3 | 1 | 1 | 1 |
| F-P6-10 | TC-B2-08、TC-B2-09、TC-B2-10、TC-B2-11 | 4 | 1 | 2 | 1 |
| F-P6-11 | TC-B3-01、TC-B3-02、TC-B3-03 | 3 | 1 | 1 | 1 |
| F-P6-12 | TC-B3-04、TC-B3-05、TC-B3-06 | 3 | 1 | 1 | 1 |
| F-P6-13 | TC-B3-07、TC-B3-08、TC-B3-09、TC-B3-10 | 4 | 1 | 2 | 1 |
| F-P6-14 | TC-B3-11、TC-B3-12、TC-B3-13 | 3 | 1 | 1 | 1 |
| F-P6-15 | TC-B3-14、TC-B3-15、TC-B3-16、TC-B3-17 | 4 | 1 | 2 | 1 |
| F-P6-16 | TC-B4-01、TC-B4-02、TC-B4-03 | 3 | 1 | 1 | 1 |
| F-P6-17 | TC-B4-04、TC-B4-05、TC-B4-06 | 3 | 1 | 1 | 1 |
| F-P6-18 | TC-B4-07、TC-B4-08、TC-B4-09、TC-B4-10 | 4 | 2 | 1 | 1 |
| 合计 | 逐行相加 | 64 | 20 | 26 | 18 |

说明：

1. 每个 F 的条数都在 3–4 之间（最少 3 条：F-P6-01、F-P6-06、F-P6-09、F-P6-11、F-P6-12、F-P6-14、F-P6-16、F-P6-17），满足头部 N=3 声明。
2. 负例 + 边界 = `26 + 18 = 44` ≥ 正例 `20`（硬约束满足，可用 §6.1 第 4–6 条命令复跑）；逐 F 也成立，最紧的两处是 F-P6-05 与 F-P6-18（2 正 = 1 负 + 1 边）。
3. 八项裁定都落到了用例：
   - Q-1（Media3）→ TC-B0-01、TC-B0-02、TC-B3-01
   - Q-2（九页全做、存储管理不在 P6）→ §0「不测项」行；B4 十条覆盖九页，没有存储管理用例
   - Q-3（ASS 纯文本降级）→ TC-B3-08（并断言 `libass` 命中 0）
   - Q-4（后台 + MediaSession）→ TC-B3-11、TC-B3-12、TC-B3-13
   - Q-5（FTS4）→ TC-B0-08、TC-B0-09
   - Q-6（不测画中画 / 投屏）→ §0「不测项」行；全文无相关断言
   - Q-7（轮播 5 张、每 Tab 20 条）→ TC-B1-05、TC-B1-08、TC-B4-01
   - Q-8（五项手势）→ TC-B3-04、TC-B3-05、TC-B3-06
4. 可播三条口径单独有两条用例钉住：TC-B3-17（真值表，含「`synced` 但无文件」这一被 §1.5 冲突二点名的坑）与 TC-B3-15/16（两种文案可区分）。

### 5.2 批次入口检查表

| 批次 | 必须全绿的用例 | 出口判据（来自 PRD §4） |
|---|---|---|
| B0 | TC-B0-01..TC-B0-11（11 条） | `gradlew test` 绿；Room 生成 schema 含十一表 + `ip_fts` + 播放两表；空库可建；FTS4 三列查询命中 |
| B1 | TC-B1-01..TC-B1-15（15 条） | 同版本二导不重建；坏分片整片回滚；`browse` 分页与计数对；详情 / 聚合 / 搜索四档成立 |
| B2 | TC-B2-01..TC-B2-11（11 条） | 95% 判定、次数去重、晚者胜、同时间取本地、`dirty` 回执闭环 |
| B3 | TC-B3-01..TC-B3-17（17 条） | 断网播已同步文件（V-11）；字幕可切（V-13）；锁屏可控（V-14）；缺失提示分两种（V-15） |
| B4 | TC-B4-01..TC-B4-10（10 条） | 九页逐页对照 preview；空库与离线各有明确文案；三态齐 |

出口三条（PRD `index.md:204`）：**V-11** → TC-B3-14（+ 人工 A-09 的断网部分）；**V-16/V-17/V-18** → TC-B4-01、TC-B4-04、TC-B4-07、TC-B4-08 及 A-10..A-16。这三组必须先绿，其余可分批。

### 5.3 人工项清单（谁看、看什么、留什么证据）

| # | TC | 执行人 | 看什么 | 证据 |
|---|---|---|---|---|
| A-01 | TC-B3-01 | QA（真机持有者） | 视频与音频两个入口都是同一播放器、都自动起播，没有「点两次才播」 | `TC-B3-01-a.png`、`-b.png`、`TC-B3-01-log.txt`（含 `createPlayer` 行） |
| A-02 | TC-B3-02 | QA | 文件被删的条目点进去弹 alert 且不起播放器，不出现黑屏无提示 | `TC-B3-02-a.png`、`TC-B3-02-log.txt` |
| A-03 | TC-B3-03 | QA | 有记录从 80s 续播（±1s）、无记录从 0 起 | `TC-B3-03-a.png`、`-b.png` |
| A-04 | TC-B3-04 | QA（真机持有者） | 五项手势逐项：进度气泡 / 亮度 / 媒体音量（铃声不变）/ 倍速三档 / 全屏转横屏 | `TC-B3-04-a..d.png`、`TC-B3-04-volume.txt`（`settings get system volume_music_speaker` 前后值） |
| A-05 | TC-B3-05 | QA | 长按与双击的表现（Q-8 划到 v2，若存在必须留痕）；倍速不被自动重置 | `TC-B3-05-a.png`、`-b.png` |
| A-06 | TC-B3-06 | QA | 手势平局走亮度 / 音量；拖动越界夹到 0 与总时长 | `TC-B3-06-a.png`（越界到片尾）、`-b.png`（越界到片头） |
| A-07 | TC-B3-07、TC-B3-10 | QA | 音轨切换不重建播放器（日志 `createPlayer` 计数不变）；SRT 与 VTT 都能显示且对得上；单音轨无字幕时两个弹层显示「无」且不报错 | `TC-B3-07-a..c.png`、`TC-B3-10-a.png`、`-b.png`、`TC-B3-07-log.txt` |
| A-08 | TC-B3-08、TC-B3-09 | QA | ASS 只出纯文本、`{\an8}` 被剥掉；BOM / GBK 字幕不乱码；坏字幕给「字幕无法解析」不崩 | `TC-B3-08-a.png`、`TC-B3-09-a..c.png`、两份 log |
| A-09 | TC-B3-14 | QA（真机持有者） | 飞行模式下视频与音频各连播 30s；播放路径不联网 | `TC-B3-14-a.png`、`-b.png`、`TC-B3-14-log.txt`（`UnknownHostException` 命中 0） |
| A-10 | TC-B3-15、TC-B3-16 | QA | 「未同步」与「文件缺失」两种文案逐字不同；巡检后 `sync_state` 变 `missing` 但行数不变 | 两张截图 + 两段文案原文 + `TC-B3-16-db.txt` |
| A-11 | TC-B3-11、TC-B3-12、TC-B3-13 | QA（真机持有者） | 按 Home 仍出声；`dumpsys media_session` 里 `com.keeper` `state=3`；锁屏三动作；通知权限被拒仍有降级说明；`am kill` 后回到 60s | `TC-B3-11-a.png`、`-b.png`、`TC-B3-11-dumpsys.txt`、`TC-B3-12-a.png`、`TC-B3-13-a.png` |
| A-12 | TC-B4-01、TC-B4-02 | QA | 三个首页逐区对照 preview；全空 / 只有视频 / 只有音频三种库的空态文案与置灰 | `TC-B4-01-home.png`、`-video.png`、`-sound.png`、`TC-B4-02-empty.png`、`-videoonly.png`、`-soundonly.png` + 差异清单 |
| A-13 | TC-B4-03 | QA | 角标 0 不显示、120 显示 `99+`、切到即清零且只清一个；同步项旋转与暂停静止 | `TC-B4-03-a..c.png` |
| A-14 | TC-B4-04 | QA | 两个详情页对照 preview；电影无 Tab；有声书不旋转封面 + 五档倍速 + 定时关闭 | `TC-B4-04-videodetail.png`、`-movie.png`、`-sounddetail.png`、`-audiobook.png` |
| A-15 | TC-B4-05、TC-B4-06 | QA | 无效 id 整页提示、空专辑保留介绍区；50 条无分段栏、51 条两段、120 条三段可横滑且切段不跳页 | `TC-B4-05-invalid.png`、`-empty.png`、`TC-B4-06-50.png`、`-51.png`、`-120.png` |
| A-16 | TC-B4-07、TC-B4-08、TC-B4-09、TC-B4-10 | QA | 搜索页占位与历史按 scope、建议 ≤5；结果页计数 / chip / 三档排序 / 去重；0 结果与失败重试；记录页空态 vs 到底、删除 toast、清空危险 confirm、无底部导航 | `TC-B4-07-a..d.png`、`TC-B4-08-a..c.png`、`TC-B4-09-a..c.png`、`TC-B4-10-empty.png`、`-end.png`、`-confirm.png`、`-after.png` |

共 16 条人工判，覆盖 26 条用例（TC-B3-01..16 共 16 条 + TC-B4-01..10 共 10 条）；其余 38 条以 `gradlew.bat test` 自动化为主，自动化部分一律要求测试名含 TC ID。人工项集中在 B3（设备能力）与 B4（预览对照），建议与 P4 遗留的真机联调併做一轮。

---

## 6 计数与自检

### 6.1 可复跑计数（命令由执行人跑，本席不执行任何命令）

在本目录 `d:\Seed\video-keeper\docs\prds\20261224070147-p6-android-playback-browse` 下：

```powershell
(Select-String -Path .\testcase.md -Pattern '^\| R-\d').Count                    # 期望 49
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count                     # 期望 64
(Select-String -Path .\testcase.md -Pattern '^\| V-\d').Count                    # 期望 18
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：正例').Count        # 期望 20
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：负例').Count        # 期望 26
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：边界').Count        # 期望 18
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：直引').Count    # 期望 45
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：派生').Count    # 期望 19
```

另两条「现状」计数（在仓库根 `d:\Seed\video-keeper` 下跑，B0 之前应分别为 0）：

```powershell
(Select-String -Path .\apps\android\app\src\main -Include *.kt -Recurse -Pattern 'media3').Count   # 现状 0，B0 之后应 > 0
(Select-String -Path .\apps\android\app\src\main\java -Include *.kt -Recurse -Pattern 'ip_node').Count  # 现状 0，B0 之后应 > 0
```

计数口径说明（避免把行内引用与本节命令自身也数进去）：

1. 「类型：正例」等字样只出现在 §4 明细的 `- 批次：…｜类型：…｜判据来源：…` 行，用 `^- 批次：` 锚行首才不会把本节命令文本数进去。
2. `^\| TC-` 只数 §3 总览表（§4 的标题是 `### TC-…`，不进这个正则），期望 64。
3. `^\| R-\d` 数 §1 的 R 表，期望 49；`^\| V-\d` 数 §2 的 V 表，期望 18。
4. 上面八个数字本席已用仓库检索（Grep，行首锚）核对过，结果与期望一致。**本席未执行任何 shell 命令**（权限不含跑命令），执行人复跑应得到同一组数字。

### 6.2 自检结论

1. V-1..V-18 在 §2 是否齐全：齐全（18 行逐条对应 PRD `index.md:185-202`）；49 个 R 全部被至少一个 V 收口，无幽灵行、无游离 R。
2. 每个 F 是否 ≥ 3 条：是（最少 3 条，最多 4 条），逐条列在 §5.1。
3. 负例 + 边界是否 ≥ 正例：全局 `26 + 18 = 44 ≥ 20`；逐 F 也成立（最紧两处 2 = 1 + 1）。
4. 每条 R 是否带 ≥ 2 项依据锚且跨 ≥ 2 个文件：是。§1 每行都是「F + V + PRD 小节 + 设计源 `path:line` + 原文子串」，部分行另带代码锚（`apps/android/app/build.gradle.kts`、`KeeperDatabase.kt`）；R-05、R-06、R-15、R-35 等还同时引用 PRD §6/§7 与设计稿两处，互为交叉。
5. 八项裁定是否全部落到用例：是，映射见 §5.1 说明第 3 条；Q-5 由 TC-B0-08/09 钉死 FTS4，Q-8 由 TC-B3-04/05/06 钉死五项并显式排除长按与双击。
6. 用例是否可执行：64 条里 38 条主判据为自动化（`gradlew.bat test` + `--tests '*TC-*'`，Room/FTS 在 Robolectric 上跑真 SQLite，时间类走注入时钟），26 条含人工判并写明谁看 / 看什么 / 留什么证据；人工项的截图命名与 logcat / dumpsys 关键字都给了。
7. 前置是否写成真实仓库状态：是。§0「仓库现状基线」10 行逐条给锚（`build.gradle.kts:49`、`KeeperDatabase.kt:129-130`、`AndroidManifest.xml:12/15`、`SyncCore.kt:5`、`gradlew.bat`、`settings.gradle.kts:3`、`mirror-init.gradle:1`），没有把媒体库表、播放器、Robolectric、九个页面任何一项写成「已存在」。

### 6.3 问题项（交 PRD 侧定，本席不裁决）

1. **轮播张数两处冲突：Q-7 裁 5 张，设计稿写 3 张。** Q-7 写「轮播 5 张、每 Tab 20 条分页」（PRD `index.md:23`），而 `videoHome/index.md:16` 写「轮播区 \| 最近上传的 top3」、`:38` 写「取**最近上传的 3 个对象**」；接口 `getCarousel(scope)` 也不带数量参数（`library/index.md:27`）。本席按 Q-7 判 5 张（TC-B1-08、TC-B4-01），请 PRD 与设计源二选一并回写。
2. **V-2 的 `MATCH '行'` 在 FTS4 默认分词下对中文子串不成立。** FTS4 的 simple / unicode61 分词器把整串 CJK 当一个 token，「行星」里查「行」不命中（PRD `index.md:186` 原文「`MATCH '行'` … 均命中」）。要么导入时把 `zh_name` 按字切成多 token，要么把 V-2 的判据改成前缀 `MATCH '星际*'` 或全拼。本席在 TC-B0-08 以「整词 / 前缀 / 全拼 / 首字母前缀」为准，单字子串只要求「显式记录」，不卡通过。
3. **V-12 写「双指缩放全屏」，设计明确不做捏合。** PRD `index.md:196` 写「双指缩放全屏」，而 `videoDetail/index.md:46` 写「双指捏合 \| 不做」、`:133`「捏合缩放 \| **不做**，避免与横向拖进度冲突」；设计的全屏是点按钮转横屏（`:65`）。本席按「点全屏按钮转横屏」判（TC-B3-04 步骤 5），请 PRD 改 V-12 措辞。
4. **倍速档位口径不一。** V-12 写「倍速 0.5×–2×」（`index.md:196`），音频详情的有声书倍速是「0.75 / 1 / 1.25 / 1.5 / 2」五档（`soundDetail/index.md:77`），视频侧的长按 2× 又被 Q-8 排除（`videoDetail/index.md:45`）。本席按「视频 0.5–2 连续 / 有声书五档」分别判（TC-B3-04），请 PRD 明确视频侧到底是不是连续档。
5. **双击三分区（左退 10s / 中暂停 / 右进 10s）落在 Q-8 的缝里。** 设计有这三条（`videoDetail/index.md:39-41`），但 Q-8 的五项里没有它、被排除的只有「长按快进、双击点赞」（`index.md:24`）。本轮测不测未定。本席按「不设判据、只留痕」处理（TC-B3-05），请 PRD 明确归属。
6. **「媒体库十表」与设计 DDL 的对象数不一致。** PRD §1.1、F-P6-02、V-1 都写「十表」（`index.md:42`、`:163`、`:185`，V-1 用「`ip_node`…`ip_fts` 十表」的省略号写法），设计 DDL 实际是 **11 张普通表 + 1 张 FTS**（`library/index.md:61-175`：`ip_node`/`ip_edge`/`cast_pair`/`tag`/`dimension`/`tag_dimension`/`ip_tag`/`material`/`material_binding`/`search_history`/`library_meta` + `ip_fts`）。机判无法点数。本席在 TC-B0-04 按 14 个对象（媒体库 12 + 播放 2）判，请 PRD 给准确数字。
7. **可播口径仍有两处两条件写法，§1.5 只回写了搜索页。** `library/index.md:48` 写「`material.sync_state = 'synced'` 且文件存在；两者缺一不算」、`home/index.md:38` 写「物料记录存在，且该文件已同步到本机（`syncState = synced`）」，都与 `library/index.md:19` 三条件不一致；PRD §7 遗留 2 只回写了 `searchResult/index.md:3`（`index.md:240`）。本席一律按三条判（TC-B3-17 专门钉「`synced` 但无文件」），请把另外两处也回写。
8. **`library/index.md:229` 仍写「FTS5 虚拟表」。** DDL 已改 `fts4`（`library/index.md:168`），但 §3.1 正文还写「`ip_fts` 不在图里：FTS5 虚拟表…（`ip_id UNINDEXED`）」；PRD §7 遗留 1 只回写了建表语句（`index.md:239`）。本席按 FTS4 判（TC-B0-09 会扫 `fts5` 字面量，扫的是代码不是文档，故不判红），请回写设计稿。
9. **库的个数与命名未定。** 现状是单个 `KeeperDatabase`（六表、`exportSchema=false`，`KeeperDatabase.kt:132`）；P6 要加 12 + 2 个对象，是「扩 `KeeperDatabase`」还是「新建 `KeeperLibraryDatabase` + 独立播放库」，PRD 与 V-1 都没写。本席在 §0「库与命名（派生）」里按两种形态都判，只锁「表在、列对、可查」，请 spec 定名并把 `exportSchema=true` 的 schema 目录一起定。
10. **首页同步卡属 P4 交付面，P6 只做挂载，边界没写。** F-P6-16 把「同步卡」列为首页三块之一（`index.md:177`），但 PRD §1.4 说同步中心骨架 P4 已入库（`index.md:76`）、Q-2 又说存储管理不在 P6。本席在 TC-B4-01/02 只测同步卡的**显隐与点击跳转**，卡内状态（进度 / 计数 / 失败列表）归 P4 的 V-15/V-16，不重复测；请 PRD 在非目标里点名这条边界。
11. **存储管理接口仍挂在媒体库接口表里。** Q-2 裁「存储管理不在 P6」，但 `library/index.md:35-36` 的 `listStorage` / `getStorageSummary` 仍在对外接口表中。本席全文不出这两条用例（§0「不测项」行已写）。建议设计稿给这两行加「本轮不做」标记，避免验收时被要求覆盖。

---

## 7 给开发的建议（按批次）

| 批次 | 建议 |
|---|---|
| B0 | 先改 `app/build.gradle.kts`：加 `media3-exoplayer` / `media3-session`（同一 `media3Version` 常量），加 `testImplementation("org.robolectric:robolectric:4.x")` 与 `testOptions.unitTests.isIncludeAndroidResources = true`。**Robolectric 的 SQLite 是否带 FTS4 必须第一天验**（TC-B0-03 步骤 2 就是这一条）：若报 `no such module: fts4`，立刻改走 instrumentation，别等到 B3 才发现 V-2 无处落地。 |
| B0 | 库建议新建 `KeeperLibraryDatabase` 而不是往 `KeeperDatabase` 里塞 14 个实体：P4 的同步六表与 P6 的内容表写方不同（`library/index.md:249-255` 单写多读），混库会让 `exportSchema` 的 JSON 一次跳很大、迁移不好测。两个库都开 `exportSchema = true`，`schemaLocation` 指到仓库内目录（TC-B0-06 会查 JSON 是否被 `.gitignore` 吃掉）。 |
| B0 | `ip_fts` 用 Room `@Fts4` 时注意两件事：一是 FTS4 实体必须声明 `@PrimaryKey @ColumnInfo(name = "rowid")`，二是**不要**写 `tokenize` / `UNINDEXED`（TC-B0-09 会扫）。中文子串命中问题（§6.3 第 2 条）建议在导入器里把 `zh_name` 按字拆成空格分隔的 token 再写入 FTS 的 `zh_name` 列，`pinyin` / `initials` 保持原样——这样 `MATCH '行'` 与 `MATCH 'xing'` 才能同时成立。 |
| B1 | 导入器抽成「`decideFragment(version)` → `transaction { nodes → edges → materials → fts }`」三段，版本键统一 `fragmentVersion:{type}`（`library/index.md:257`）。**FTS 重建要放在同一事务里**，否则 TC-B1-02 的 `ip_fts` 行数会红。分片解析先跑 schema 校验再进事务，`Rejected` 必须带可区分的 `code`（TC-B1-03）。 |
| B1 | `browse` 的 `total` 一定要单独写 `COUNT(DISTINCT ip_id)` 语义的 SQL，别拿 `list.size` 顶替（TC-B1-05 用「一 IP 两份物料」试）。`scope` 非法值的兜底写在入口一层，不要每个分支各判一次（TC-B1-13 会让 `bogus` 与 `null` 走同一条路）。搜索高亮用 UTF-16 下标（`types/android/ui.md:161`），中文按字节算一定错位（TC-B1-14）。 |
| B2 | 播放记录服务的写入入口只留一个 `recordProgress(ipId, positionMs, durationMs)`：完成判定、`play_count` 去重、`dirty=1`、5 秒节流全在这一个函数里，节流用可注入时钟（TC-B2-04）。**判断「是不是同一次播放」需要一个 `playingSessionId` 或在内存里记 `lastFinishedSession`**，否则重播一次就会被算成第二次完整播放（TC-B2-02）。`durationMs = 0` 的跳过判定写在最前面（TC-B2-03）。 |
| B2 | `applyRemote` 与 `exportPending` 之间要保证「远端进来的记录不回流出境」：`origin='remote'` 且未被本地重新播放时 `dirty` 保持 0（TC-B2-10 最后一条判据）。同步内核里只允许出现 `applyRemote` / `exportPending` / `ackPending` 三个调用点，**不许**注入 `PlaybackDao`（TC-B2-11 会扫 `playback_record` 字面量）。 |
| B3 | 播放器做成「一个 `PlaybackController` + 一个 `Player` 实例」，视频与音频只换 `MediaItem`（TC-B3-01 断言同一组方法）。`getResume` 的 `seekTo` 必须等 `Player.STATE_READY` 之后再调，否则会被忽略（TC-B3-03 最后一条判据就是这个坑）。音轨切换用 `TrackSelectionParameters`，**不要** `setMediaItem` 重建（TC-B3-07 会数 `createPlayer`）。 |
| B3 | 字幕统一走一个 `SubtitleParser`：先探测 BOM → 再试 UTF-8 严格解码 → 失败回退 GBK → 再失败给「字幕无法解析」（TC-B3-09）。ASS 只做「剥 `{...}` 标记 + 按 `Dialogue` 行取文本」，**不要**引 `libass`（TC-B3-08 会扫）。手势判定先算 `abs(dx) > abs(dy)` 再分半屏，平局归亮度 / 音量（TC-B3-06）；`seekTo` 前把目标夹到 `[0, duration]`。 |
| B3 | 后台播放三件套缺一不可：`MediaSessionService`（或 `MediaSession` + 前台服务）、`MediaSession` 的 `metadata`（曲名 / 封面）、通知的 ≥3 个 `MediaAction`（TC-B3-11 会 `dumpsys`）。通知权限被拒时前台服务仍要起（TC-B3-12），并在设置页给一句说明。断网播放前**不要**做任何 HEAD / 探测请求（TC-B3-14 会扫 `UnknownHostException`）。 |
| B4 | 九页按 preview 逐区落，先把骨架（`layout`：五项底部导航 + 二级页无导航 + 同步项旋转）做完再填内容，否则 TC-B4-10 的「无底部导航」会每个二级页都要改一次。三态做成一个 `PageState<T>` 组件（loading 骨架 / empty 文案 / error 内嵌重试），九个页面复用同一份（TC-B4-09 的最后一条判据就是「失败不清屏」）。 |
| B4 | 首页与两端首页的**派生值现算**（六类计数、Tab 角标、每组 2 张），不落字段、不缓存全量（`library/index.md:20`）。Tab 角标的「上次查看时间」存本地（DataStore 或 `library_meta`），切到即清零且只清一个（TC-B4-03）。有声音的专辑在排行榜里按「子章节 `play_count` 之和」排（`soundHome/index.md:122`），音乐专辑不进榜。 |
| 全批 | 每条自动化用例名带 TC ID（`TcB2_04WriteCadenceTest.tc_b2_04_...` 这种），否则 `gradlew.bat test` 的报告证明不了「跑了哪条」；人工项截图统一按 TC ID 命名（§5.3）。64 条里 38 条可自动化、26 条含人工判，人工项集中在 B3/B4，建议与 P4 遗留的真机联调併成一轮。 |

---

## 附录 A 术语表（中文解释，必填非空）

| 术语 | 中文解释 |
|---|---|
| R（需求点） | 本席从 PRD 折出的最小可测需求单元，每条能追到 F 编号、V 编号、PRD 小节，并另带一条设计源锚 |
| TC（测试用例） | 一条可独立执行、有明确期望输出的验证动作；本文件每条都含覆盖 / 前置 / 步骤 / 预期 / 判据五要素 |
| 正例 | 在合法输入与正常环境下，验证功能按 PRD 正面要求成立 |
| 负例 | 在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过 |
| 边界 | 处于正常与异常分界的取值或状态（50/51 集、0/1/120 条、95% 阈值、平局手势、空库、二启） |
| 直引 | 判据直接来自 PRD 明文（V 判据、F 描述原话，或已裁的 Q-1..Q-8），不改写含义 |
| 派生 | PRD 未明写细节，由本席按 PRD 意图补出的可机判形态，需开发确认 |
| F / V | F 为 PRD §5.1 的功能编号（F-P6-01..18）；V 为 PRD §5.2 的验收判据编号（V-1..V-18） |
| 机判 | 用命令或测试名 + 期望输出自动判定的方式，区别于「人看着像对的」 |
| Media3 ExoPlayer | Android 官方新一代播放器内核；本轮的播放器唯一实现（Q-1），提供音轨切换、外挂字幕、后台会话、位置回写 |
| FTS4 | SQLite 全文索引的第四版虚拟表；`minSdk 26` 上不保证有 FTS5，故 Room 用 `@Fts4`（Q-5） |
| 分词器（tokenizer） | FTS 把文本切成 token 的规则；默认规则把一串中文当**一个** token，所以单字子串查不到（§6.3 第 2 条） |
| 首字母（initials） | 标题拼音的首字母串（「星际穿越」→ `xjcy`），用于前缀搜索 |
| `sync_state` | 物料同步状态三值：`pending`（待同步）/ `synced`（已同步）/ `missing`（文件缺失）；只有 `synced` 可播 |
| 可播口径 | 三条一起判：物料记录存在 + 文件存在 + `sync_state='synced'`，缺一不算，页面与服务不得各自解释 |
| 分片（fragment） | PC 下发的 `ipinfo` 数据包，一个类型一份；按 `fragmentVersion` 判断要不要重导 |
| `fragmentVersion` | 分片版本号，存在 `library_meta` 的 `fragmentVersion:{type}` 键下；同版本二次导入不做任何写入 |
| 整片回滚 | 一次分片导入是一个事务：节点、边、物料、绑定、FTS 任一步失败，整片不落库，版本不前移 |
| 虚拟第 1 季 | 剧集没有 Season 数据时，查询层合成的「第 1 季」（`num=1`），不落 `ip_node` |
| 回卷（rollup） | 记录只落在最小可播单元（集 / 曲 / 章），展示时向上聚到季 / 专辑 / 有声书的派生视图 |
| 终端 IP | 真正对应文件的最小内容单元：电影、单集、短视频、单曲、章节；进度只按它记 |
| 恢复点 | `getResume(ipId)` 返回的毫秒位置；无记录返回 0，播放器据此断点续播 |
| `dirty` | `playback_record` 上的待上传标记；写入置 1，`ackPending` 清 0 并写 `uploaded_at`，失败保持 1 |
| `applyRemote` | 同步服务把 PC 回传的进度并进本机的唯一入口；按 `updated_at` 晚者胜、同时间取本地 |
| MediaSession | Android 的媒体会话对象，让锁屏 / 通知 / 蓝牙能控制播放；后台播放的必要件（Q-4） |
| 前台服务 | 带常驻通知的 Service，防止播放中被系统回收；与 MediaSession 配套 |
| ASS 纯文本降级 | 只剥掉 `{...}` 样式标记、按 `Dialogue` 行显示文本，不渲染定位 / 颜色 / 卡拉 OK 特效（Q-3） |
| 五项手势 | 进度 / 亮度 / 音量 / 倍速 / 全屏；长按快进与双击点赞不在本轮（Q-8） |
| 倍速 | 播放速度倍数；本轮 0.5×–2×（有声书为五档 0.75/1/1.25/1.5/2），退出页面恢复 1× |
| Tab 角标 | 视频 / 音频首页 Tab 上的「上次查看之后新增条数」；≥1 才显示，>99 显示 `99+`，切到即清零 |
| 轮播 | 首页顶部的自动翻页大卡位；本轮上限 5 张（Q-7），1 张不自动播，0 张整块不渲染 |
| 三态 | 每个页面的加载（骨架）/ 空（明确文案）/ 错（内嵌说明 + 重试，保留已加载内容）三种状态 |
| 注入时钟 | 把「现在几点」收成一个可替换的函数，测试里直接改它，不用真等 5 秒 / 30 秒 |
| 不静默失败 | 该失败的时候必须有可观察的失败（提示文案、错误态、日志），不允许「看起来播了但没播」 |
| 越界用例 | 断言落在 Q-1..Q-8 已排除范围（系统 MediaPlayer、FTS5、存储管理、画中画、ASS 特效、长按快进）里的用例，不计入覆盖账 |

## 附录 B 本席自查（10 项，逐行结论）

| # | 条目 | 判定 | 原文摘句（证据） | 依据锚 |
|---|---|---|---|---|
| 1 | SDET 席卡：输入空间核对 | hit | 「每个功能点至少派生 3 条用例，按「正例 / 负例（失败面）/ 边界」三向展开」；输入空间枚举了合法/非法/越界三类取值（`limit=0/-5`、`offset=-1/1000`、`scope=bogus`、`MATCH '"'`、`sync_state='done'`） | testcase.md:3（全量声明）、testcase.md §5.1；index.md:160-179（§5.1 十八个 F） |
| 2 | SDET 席卡：状态与转移核对 | hit | 「`sync_state` 默认 `pending`，值域 `pending` / `synced` / `missing`」；另覆盖 `finished` 0→1、`dirty` 1→0、`fragmentVersion` v1→v3、`uploadedAt` 空→有值 | testcase.md R-04 行、TC-B0-05 判据、TC-B2-01/08 判据、TC-B1-04 判据；library/index.md:135、playback/index.md:56-67 |
| 3 | SDET 席卡：失败面核对 | hit | 「在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过」；26 条负例覆盖坏分片、坏字幕、坏 SQL、权限被拒、文件被删、上传失败 | testcase.md 附录 A「负例」行、§5.1（负例 26）；index.md:187（V-3 回滚）、index.md:199（V-15 两种文案） |
| 4 | SDET 席卡：判据来源核对 | hit | 「直引 = PRD 明文可机判；派生 = PRD 未写细节，由本席按 PRD 意图补」；45 直引 / 19 派生，逐条标在 §4 的 `- 批次：` 行 | testcase.md §0「判据来源标注」行、§6.1 第 7–8 条；index.md:185-202（§5.2 全表） |
| 5 | SDET 席卡：确定性核对 | hit | 「一律「注入时钟 + 单测」：5 秒写入节拍、30 秒同步卡残留、300ms 搜索防抖、20s 封面旋转都不真等」 | testcase.md §0「时间类判据」行、TC-B2-04 判据；index.md:52（每 5 秒）、playback/index.md:45 |
| 6 | SDET 席卡：回归资产核对 | hit | 「每个 JVM 单测的类名或方法名必须含本文件 ID…跑完用 `Select-String` 命中 ≥ 1」 | testcase.md §0「测试名带 TC ID」行、§6.1；apps/android/app/build.gradle.kts:49、apps/android/gradlew.bat |
| 7 | SDET 席卡：判别力核对 | hit | 「步骤 4 的 `position_ms` = `80000`（进度照常更新）」与「`play_count` 仍 = `1`」两条一起判——把「拖动也计数」这类半实现挡掉 | testcase.md TC-B2-02 判据行；index.md:192（V-8 去重）、playback/index.md:44 |
| 8 | SDET 席卡：盲点雷达核对 | hit | 「`synced` 但文件被删 → 提示「文件缺失」、不启动播放器」与「可播三条件的真值表：缺一条就不算可播」——正是 §1.5 冲突二被漏掉的第三条 | testcase.md TC-B3-16/17 判据行；index.md:34、index.md:85（冲突二）、library/index.md:19 |
| 9 | SDET 席卡：覆盖账核对 | hit | 「负例 + 边界 = `26 + 18 = 44` ≥ 正例 `20`」，逐 F 也成立（最紧两处 2 = 1 + 1） | testcase.md §5.1 说明第 1–2 条、§6.1 第 4–6 条；index.md:160-179（§5.1） |
| 10 | SDET 席卡：出题分支覆盖核对 | hit | 「V-1..V-18 在 §2 是否齐全：齐全（18 行逐条对应）」；49 个 R 全部被 V 收口 | testcase.md §2 V 覆盖表、§6.2 自检第 1 条；index.md:185-202（§5.2 全表） |

- 问题项（正文）：见 §6.3，共 11 条，最终状态 = 待确认 11 条（1 轮播 5 vs 3、2 FTS4 单字子串、3 双指缩放全屏、4 倍速档位、5 双击三分区、6 十表口径、7 可播口径另两处、8 FTS5 残留文字、9 库名与 exportSchema、10 首页同步卡归属、11 存储管理接口未标不做）。本席不裁决，只记录。
- 问题项（附录）：全过、无问题。
- 术语中文解释：非空（附录 A 共 35 行，逐行中文解释无空值）。
- 越界处置：本轮**无越界动作**——只写了本文件 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md`；未改 PRD（`index.md` 只读）、未改 `docs/prds/20261220220000_Begin/**` 任何设计稿、未写 `progress.md` / `gate-record.md` / `data/`、未跑任何命令（本席未授命令权限，§6.1 的计数命令交由执行人复跑）。若后续有人改写本文件以外的产物，越权清单（文件 + 改前/改后 sha256 + 是否可复原 + 命令原文）须由越权者写进其本人产物，并由另一席复算，本席不自证。
