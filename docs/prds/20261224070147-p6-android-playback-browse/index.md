# P6 Android 播放与浏览（PRD）

> **被本 PRD 修订**：`docs/prds/20261225094535-ip-model-alignment/index.md`（Q-1 采用 A；本文件正文不改写，仅增本指向）

> **状态**：已定稿
> **定稿**：2026-12-24（用户确认 Q-1 至 Q-8）
> **创建**：2026-12-24 07:01:47
> **来源**：`docs/prds/roadmap.md` 第三节 P6 行（「手机上能看、能听、能搜」）；设计源 `docs/prds/20261220220000_Begin` 的 `servcies/android/library/index.md`、`servcies/android/playback/index.md`、`ui/android/pages/{home,videoHome,soundHome,videoDetail,soundDetail,album,search,searchResult,records}/index.md`、`ui/android/pages/layout/index.md`、`types/android/{pages,ui}.md`、`architecture.md`
> **适用范围**：仓库 `d:\Seed\video-keeper`，`apps/android`（媒体库、播放记录、播放器、九个页面）；不含 PC 侧改动、不含抓取与字幕补齐（P5）、不含设置与诊断（P7）、不含存储管理（P4 已在同步中心落地）
> **回答目标**：P6 要做到「断网可播已同步文件、能浏览能搜」，需要哪些功能、按什么批次做、如何机判
> **不适用**：PC 资源库与 Range（P3/P4）、双端同步协议（P4）、抓取与字幕补齐（P5）、配置八区与诊断包（P7）

---

## 0 结论摘要（已裁）

| 编号 | 议题 | 选项 | 裁定 | 影响面 / 备注 |
|---|---|---|---|---|
| Q-1 | 播放器内核 | A：系统 `MediaPlayer` + `VideoView`<br>B：**Media3 ExoPlayer** | 已裁：**B** | 设计要求的音轨切换、外挂字幕、后台播放、播放位置回写，用系统 API 都要自己拼；Media3 一套给全，且是官方长期维护方向。代价是新增依赖（可走镜像） |
| Q-2 | 页面范围 | A：九个页面全做（首页、视频首页、音频首页、视频详情、音频详情、专辑、搜索、搜索结果、记录）<br>B：先做首页 + 两端首页 + 两个详情 + 播放，搜索/记录/专辑后补 | 已裁：**A** | P6 是主价值，「能看能听能搜」缺搜索就不算完成；专辑聚合页是剧集/音乐/有声书的公共入口，跳过会让详情页无处可进 |
| Q-3 | 字幕渲染范围 | A：SRT/VTT 完整、ASS 只做纯文本降级<br>B：ASS 特效也渲染 | 已裁：**A** | ASS 特效要引第三方渲染库（libass），包体与崩溃面都不小；B 留 v2 |
| Q-4 | 后台播放与媒体通知 | A：做 MediaSession + 前台服务通知<br>B：只前台播放 | 已裁：**A** | 音频场景没后台播放等于不可用；设计 `soundDetail` 的锁屏控制也依赖它 |
| Q-5 | 搜索索引 | A：FTS5（设计稿写法）<br>B：**Room `@Fts4`**，字段不变 | 已裁：**B** | `minSdk 26` 上 FTS5 不保证可用（系统 SQLite 版本不一），Room 官方只给 FTS3/FTS4 注解；FTS4 同样支持前缀匹配与高亮区间，够用 |
| Q-6 | 画中画 / 投屏 | A：不做，留 v2<br>B：做画中画 | 已裁：**A** | 两者都要额外适配与真机回归；出口判据不依赖 |
| Q-7 | 首页轮播与列表上限 | A：轮播 **3 张**（按设计 `videoHome/index.md:38`「取最近上传的 3 个对象」）、每 Tab 20 条分页<br>B：轮播 5 张、每 Tab 50 条 | 已裁：**A** | 与 `browse` 默认 `limit=20` 一致；首屏 SQL 分页，不把整库读进内存（`library/index.md:20`） |
| Q-8 | 手势全集 | A：进度 / 亮度 / 音量 / 倍速 四项 + **按钮切横屏全屏**（双指捏合不做）<br>B：再加长按快进、双击点赞区 | 已裁：**A** | 设计明确「双指捏合：不做」（`videoDetail/index.md`），全屏走按钮；B 属 v2 增强 |

一句话结论：P6 交付「Android 媒体库十表 + 播放记录两表 + 分片导入 + 九页浏览与搜索 + Media3 播放（含后台与字幕）」，断网只播 `synced` 且文件存在的物料。

## 1 事实基线

### 1.1 媒体库服务（读侧唯一入口）

| 项 | 值 | 取数方式 |
|---|---|---|
| 可播口径 | 物料存在且 `sync_state='synced'` 且文件存在，三者缺一不算 | `servcies/android/library/index.md:19`「物料记录存在、文件存在且 `sync_state = 'synced'`；页面与服务不得各自解释」 |
| 单写多读 | IP / 物料 / 标签只由同步导入器写 | `library/index.md:18`「**单写多读**」 |
| 不缓存全量 | 分页与计数都走 SQL | `library/index.md:20`「内存不缓存全量列表」 |
| 剧集粒度 | 列表与搜索每季一条；无季合成虚拟第 1 季 | `library/index.md:50`「**季**：列表与搜索每季一条」 |
| 排序 | `recent` = `created_at` 降序；`name` = `zh_name` 拼音升序 | `library/index.md:52` |
| 搜索相关性 | 标题开头 > 标题包含 > 拼音命中 > 其他字段 | `library/index.md:55` |
| 分页 | `offset/limit`，默认 20 | `library/index.md:57` |
| 导入 | 只重导变化分片，事务内写节点与物料并重建 FTS | `library/index.md:257-258` |
| 表 | 业务表 11 张（`ip_node` / `ip_edge` / `cast_pair` / `tag` / `dimension` / `tag_dimension` / `ip_tag` / `material` / `material_binding` / `search_history` / `library_meta`）+ 1 个 FTS 虚拟表 | `library/index.md:61-175` |

### 1.2 播放记录服务

| 项 | 值 | 取数方式 |
|---|---|---|
| 记录粒度 | 只落终端 IP；一本/一季是查询时回卷 | `servcies/android/playback/index.md:18` |
| 完成判定 | `position / duration ≥ 95%` 即 `finished`，不自动删除 | `playback/index.md:43` |
| 播放次数 | 一次完整播放计 1；暂停/续播/拖动不计 | `playback/index.md:44` |
| 写入节奏 | 每 5 秒或暂停/退出各写一次 | `playback/index.md:45` |
| 合并 | 只比 `updated_at`，同时间取本地 | `playback/index.md:80` |
| 上传信号 | `dirty=1` 由同步服务取走并回执；失败保持 1 | `playback/index.md:79` |
| 表 | `playback_record` / `playback_meta` | `playback/index.md:56-75` |

### 1.3 页面口径

| 项 | 值 | 取数方式 |
|---|---|---|
| 首页三块 | 同步卡 + 六类快捷入口 + 播放记录（每组最多 2 张） | `ui/android/pages/home/index.md:3`、`:5` |
| 视频首页 | 轮播 + Tab + 三类列表，不做播放记录 | `videoHome/index.md:3`、`:5` |
| 音频首页 | 轮播 + Tab + 四类列表（含排行榜），不做播放记录 | `soundHome/index.md:3`、`:5` |
| 视频详情 | 上播放器下手势，竖屏 | `videoDetail/index.md:3` |
| 音频详情 | 上封面/歌词，下信息与三主控 | `soundDetail/index.md:3` |
| 聚合页 | 剧集按**季**一页，不做季切换 | `album/index.md:3`、`:5` |
| 搜索 | 本机搜索，只搜已同步，不联网 | `search/index.md:3`、`:7` |
| 搜索结果 | 只列 `syncState = synced`，与首页同口径 | `searchResult/index.md:3` |
| 记录页 | 首页「更多」进，按最近播放倒序 | `records/index.md:3` |

### 1.4 仓库现状（P4 交付后）

| 项 | 值 | 取数方式 |
|---|---|---|
| Android 工程 | Room 2.6.1 + Compose BOM 2024.12.01 + KSP 已接通 | `apps/android/app/build.gradle.kts:28-40` |
| 同步六表与 DAO | 已建（`sync_*`），19 个 JVM 单测绿 | `apps/android/app/src/main/java/com/keeper/sync/db/KeeperDatabase.kt` |
| 同步中心 | 骨架已入库，渲染占位态 | `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterActivity.kt` |
| 媒体库 / 播放记录 | **不存在**：无 `ip_node`、无 `playback_record`、无导入器 | 仓内无对应文件 |
| 播放器 | **不存在**：无 Media3 依赖、无播放 Activity | `app/build.gradle.kts` 依赖清单 |
| 页面 | 只有登录与同步中心两个 Activity | `AndroidManifest.xml` 两条 activity |

### 1.5 上游一致性核对（两处要落 Q）

**冲突一：FTS5 与 `minSdk 26`。** 设计稿写 `CREATE VIRTUAL TABLE ip_fts USING fts5(...)`（`library/index.md:167`），但 Android 系统 SQLite 在 API 26 上不保证编入 FTS5，Room 也只提供 `@Fts3` / `@Fts4`。落 Q-5。

**冲突二：可播口径有两处措辞。** `library/index.md:19` 要求「记录存在 + 文件存在 + `synced`」三条；`searchResult/index.md:3` 只写「物料存在且 `syncState = synced`」两条，漏了「文件存在」。以 `library/index.md:19` 为准（它自己写了「页面与服务不得各自解释」），搜索页按三条执行，不按两条。

## 2 目标与非目标

**目标**

1. Android 媒体库（11 张业务表 + 1 个 FTS 虚拟表）与导入器落地：分片版本比对、事务导入、FTS 重建、失败整片回滚。
2. 九个页面可用：首页、视频首页、音频首页、视频详情、音频详情、季/专辑/有声书聚合页、搜索、搜索结果、记录页。
3. 播放器：Media3 播视频与音频，支持进度/亮度/音量/倍速/全屏五项手势、音轨与字幕切换、断点恢复。
4. 后台播放：MediaSession + 前台服务通知，锁屏可控。
5. 断网可播：只播 `synced` 且文件存在；缺失给明确提示，不静默失败。
6. 播放记录：95% 完成判定、次数去重、5 秒/暂停写入、`dirty` 待上传。
7. 搜索：本机 FTS + 拼音 + 相关性四档 + 建议 5 条 + 历史（`word+scope`）。

**非目标**

- 不做存储管理（P4 同步中心已落骨架，列表留 P7 与设置一起）。
- 不做在线播放、不做转码、不做投屏与画中画（Q-6）。
- 不做 ASS 特效渲染（Q-3）。
- 不做多语言界面（当前只有简体中文）。

## 3 技术方案

### 3.1 方案 A：先做「能播」，页面后补

只做媒体库同步 + 播放器 + 视频详情，浏览页与搜索留到下一轮。
取舍是能最快看到画面，但「能搜」这条出口判据落空，且专辑/季的层级关系没地方验。

### 3.2 方案 B：九页一起，播放器与记录同步落（推荐）

一轮把浏览（首页/两端首页/聚合/详情）、搜索（页 + 结果）、记录页与播放器全做完，媒体库与播放记录两张底表一次建对。
改动面大，但页面之间的跳转关系（列表→详情→播放→记录回卷）能在同一轮里闭环。

**推荐**：方案 B。理由：P6 的验收是「页面与预览一致」，页面少一个就不一致；分两轮做反而要两次对齐同一份契约。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| 媒体库接口与查询口径 | `servcies/android/library/index.md` 第二、四节 |
| 媒体库十表与所有权 | `library/index.md` 第三、五节 |
| 播放记录规则与两表 | `servcies/android/playback/index.md` 第三、四节 |
| 首页三块 | `ui/android/pages/home/index.md` |
| 两端首页的轮播与 Tab | `videoHome/index.md`、`soundHome/index.md` |
| 两个详情页 | `videoDetail/index.md`、`soundDetail/index.md` |
| 聚合页（季 / 专辑 / 有声书） | `album/index.md` |
| 搜索与结果 | `search/index.md`、`searchResult/index.md` |
| 记录页 | `records/index.md` |
| 骨架与导航 | `ui/android/pages/layout/index.md` |

### 3.3 关键实现约束

| 约束 | 依据 |
|---|---|
| 页面不写内容表，写只走服务接口 | `library/index.md:18` |
| 进度只认 IP，不认文件 | `playback/index.md:18` |
| 记录页回卷成季/专辑由媒体库拼 | `playback/index.md:36` |
| 同步服务不得直接改 `playback_record`，只能调 `applyRemote` | `playback/index.md:118` |
| 季的虚拟第 1 季在查询层合成，不落表 | `library/index.md:245` |
| 搜索高亮只标标题字段 | `library/index.md:53` |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | Media3 依赖、媒体库十表 + 播放记录两表迁移、FTS（FTS4） | `gradlew test` 绿；Room 生成 schema 含十表 + FTS；空库可建 | 删库重建 |
| B1 | 分片导入器（版本比对、事务、FTS 重建）+ 媒体库查询接口 | 导入两次同版本不重建；坏分片整片回滚 | 关闭导入入口 |
| B2 | 播放记录服务（写入、完成判定、次数、dirty、合并） | 单测覆盖 95%、去重、晚者胜、同时间取本地 | 清 `playback_record` |
| B3 | 播放器（Media3、五项手势、音轨字幕切换、断点、后台会话） | 断网播已同步文件；字幕可切；锁屏可控 | 关后台服务 |
| B4 | 九个页面 + 三态（加载/空/错）与预览对照 | 逐页对照 preview；空库与离线各有明确文案 | 路由回退到同步中心 |

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| F-P6-01 | Media3 与 Compose 导航依赖接入 | V-1 | B0 |
| F-P6-02 | 媒体库 11 张业务表 + 播放记录 2 表迁移 | V-1 | B0 |
| F-P6-03 | FTS 索引（FTS4）与标题/拼音字段 | V-2 | B0 |
| F-P6-04 | 分片导入器（版本比对、事务、整片回滚） | V-3 | B1 |
| F-P6-05 | `browse` / `getQuickEntries` / `getCarousel` | V-4 | B1 |
| F-P6-06 | `getDetail` / `getAlbumGroup`（季、专辑、有声书） | V-5 | B1 |
| F-P6-07 | 搜索、建议、历史（`word+scope`）与四档相关性 | V-6、V-7 | B1 |
| F-P6-08 | 播放记录写入（5 秒/暂停、95%、次数去重） | V-8 | B2 |
| F-P6-09 | 恢复点 `getResume` 与记录回卷 | V-9 | B2 |
| F-P6-10 | `dirty` 待上传与 `applyRemote` 合并 | V-10 | B2 |
| F-P6-11 | 播放器（Media3、视频/音频同一套控制） | V-11、V-12 | B3 |
| F-P6-12 | 五项手势与倍速 | V-12 | B3 |
| F-P6-13 | 音轨与字幕切换（SRT/VTT 完整、ASS 降级） | V-13 | B3 |
| F-P6-14 | 后台播放与媒体会话通知 | V-14 | B3 |
| F-P6-15 | 断网可播判定与缺失提示 | V-15 | B3 |
| F-P6-16 | 首页 / 视频首页 / 音频首页 | V-16 | B4 |
| F-P6-17 | 视频详情 / 音频详情 / 聚合页 | V-17 | B4 |
| F-P6-18 | 搜索页 / 搜索结果页 / 记录页 | V-18 | B4 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | 依赖与两库表到位 | `apps/android/gradlew.bat test` 绿；Room 生成 schema 含 `ip_node`…`ip_fts` 十表与 `playback_record` / `playback_meta`；`app/build.gradle.kts` 含 `media3-exoplayer` |
| V-2 | FTS 可查标题与拼音 | 单测（Robolectric）：`zh_name` 入库前按**单字空格切分**，`MATCH '行'` 命中单字、`MATCH 'xing'` 命中拼音、`initials` 前缀命中；连续两字用 `MATCH '行 者'` 判邻近 |
| V-3 | 导入幂等与回滚 | 单测：同 `fragmentVersion` 二次导入不写行；坏分片抛错且事务回滚（行数与版本都不变） |
| V-4 | browse 分页与计数 | 单测：`limit=20`、`total` 为去重总数；季节点一条；`scope` 非法按 `all` |
| V-5 | 详情与聚合 | 单测：`getDetail` 返回可播物料；`getAlbumGroup` 按 `ord` 排序，季无子项时返回空页不报错 |
| V-6 | 搜索四档相关性 | 单测：标题开头 > 标题包含 > 拼音 > 其他；同档 `created_at` 降序 |
| V-7 | 建议与历史 | 单测：建议 ≤5 条；历史按 `(word, scope)` 覆盖写；不同 scope 互不影响 |
| V-8 | 记录写入与判定 | 单测：95% 置 `finished`；同一 IP 只一条；暂停/续播不加 `play_count`；拖动不加 |
| V-9 | 恢复点与回卷 | 单测：`getResume` 无记录返回 0；季/专辑回卷取组内最近一条 |
| V-10 | dirty 与远端合并 | 单测：写入置 `dirty=1`；`ackPending` 清 0 并写 `uploaded_at`；`applyRemote` 晚者胜、同时间取本地 |
| V-11 | 断网播已同步文件 | 人工：飞行模式下打开已同步视频与音频均可播；未同步条目点击给提示 |
| V-12 | 手势与倍速 | 人工：横滑进度、竖滑亮度/音量、倍速 0.5×–2× 生效且退出恢复 1×、点全屏按钮切横屏；**双指捏合不响应**（设计明确不做） |
| V-13 | 音轨与字幕切换 | 人工：多音轨文件可切；SRT/VTT 正常显示；ASS 以纯文本降级显示且不崩 |
| V-14 | 后台播放与锁屏控制 | 人工：播放中按 Home 仍出声；锁屏通知可暂停/继续/下一首 |
| V-15 | 缺失与未同步的差异化提示 | 单测 + 人工：`sync_state != synced` 与文件缺失两种文案不同，点击都不崩 |
| V-16 | 三个首页与预览一致 | 人工逐区对照 `ui/android/pages/{home,videoHome,soundHome}/preview.html` |
| V-17 | 详情与聚合页一致 | 人工对照 `{videoDetail,soundDetail,album}/preview.html` |
| V-18 | 搜索、结果、记录页一致 | 人工对照 `{search,searchResult,records}/preview.html`；空结果显示「没有找到」而不是空白页 |

**出口判据（roadmap P6 行）**：V-11（断网可播已同步文件）与 V-16/V-17/V-18（页面与预览一致）必须通过。

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| 播放器与记录抢写 | 每 5 秒写库 + 拖动频繁 | 只在 5 秒节拍与暂停/退出写；拖动不写 `play_count` |
| FTS 与主表不一致 | 导入中断、重建失败 | 启动校验行数，不一致按类型重建片段（`library/index.md:266`） |
| 大库首屏卡顿 | 万级物料 | 计数与列表全走 SQL 分页（`library/index.md:20`）；不预载封面 |
| 字幕编码乱码 | 外挂 SRT 非 UTF-8 | 读取时探测 BOM 与 GBK 兜底，失败给「字幕无法解析」 |
| 后台被系统杀 | 省电策略 | 前台服务 + MediaSession；被杀后恢复到上次位置 |
| 页面与预览漂移 | 多人并行改 UI | 每页验收必须点名 preview 文件，漂移以设计稿为准并回写预览 |
| Room 迁移出错 | 后续加字段 | 导出 schema（本轮 `exportSchema=true`），迁移测试先行 |

## 7 已裁结论与遗留

**已裁（继承 P1–P5）**

| 编号 | 结论 |
|---|---|
| — | Android 不进 pnpm workspace，Gradle 独立工程 |
| — | Android 侧 Compose；无 XML 布局 |
| — | 同步六表与 `SyncEngine` 已在 P4 落地，本 PRD 只读它写好的 `sync_state` |
| — | 存储管理不在 P6（P4 已落同步中心骨架） |
| Q-1 | 播放器内核用 Media3 ExoPlayer |
| Q-2 | 九个页面全做 |
| Q-3 | SRT/VTT 完整，ASS 只做纯文本降级 |
| Q-4 | 做 MediaSession + 前台服务通知 |
| Q-5 | 搜索索引用 Room `@Fts4`（字段不变） |
| Q-6 | 不做画中画与投屏，留 v2 |
| Q-7 | 轮播 3 张（设计口径）、每 Tab 20 条分页 |
| Q-8 | 进度 / 亮度 / 音量 / 倍速四项手势 + 按钮切横屏全屏（双指捏合不做） |

**遗留待确认**

1. ~~Q-5 若选 B，回写 FTS 建表语句~~ 已回写（2026-12-24）：`servcies/android/library/index.md:167` 改为 `fts4` 并去掉 `UNINDEXED` 与 `tokenize`（FTS4 不支持这两个修饰），字段不变。
2. ~~可播口径两处措辞不一致~~ 已回写（2026-12-24）：`ui/android/pages/searchResult/index.md:3` 补成三条（物料存在、文件存在、`syncState = synced`）。
3. Robolectric 依赖需在 B0 引入（本机此前只有 JUnit4），用于 Room/FTS 的 JVM 单测。
4. P4 遗留的真机联调与 P2/P3 的人工点验仍未做，P6 的 V-11..V-14 建议与那一轮併做。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用。本 PRD 无预先设计代码；交互原型见各页面目录下的 `preview.html`。

## 附录 B Preview 对照清单

| 预览文件 | 覆盖验收 | 对照要点 |
|---|---|---|
| `ui/android/pages/home/preview.html` | V-16 | 同步卡、六类入口、三组播放记录（每组 ≤2） |
| `ui/android/pages/videoHome/preview.html` | V-16 | 轮播 5 张、三个 Tab、卡片列表 |
| `ui/android/pages/soundHome/preview.html` | V-16 | 轮播、四个 Tab（含排行榜行） |
| `ui/android/pages/videoDetail/preview.html` | V-17 | 播放器与手势提示、信息区 |
| `ui/android/pages/soundDetail/preview.html` | V-17 | 封面/歌词切换、三个主控 |
| `ui/android/pages/album/preview.html` | V-17 | 季/专辑/有声书三种子项形态 |
| `ui/android/pages/search/preview.html` | V-18 | 输入、历史、建议 5 条 |
| `ui/android/pages/searchResult/preview.html` | V-18 | 结果组、范围切换、空结果 |
| `ui/android/pages/records/preview.html` | V-18 | 类别切换、单条删除、清空确认 |
| `ui/android/pages/layout/preview.html` | V-16/V-18 | 标题栏、底部导航、页面切换 |
