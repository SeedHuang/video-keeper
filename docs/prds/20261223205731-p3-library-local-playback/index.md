# P3 资源库与本地播放（PRD）

> **被本 PRD 修订**：`docs/prds/20261225094535-ip-model-alignment/index.md`（Q-1 采用 A；本文件正文不改写，仅增本指向）

> **状态**：已定稿
> **定稿**：2026-12-23（用户确认 Q-1 至 Q-6 全部按推荐项裁定）
> **创建**：2026-12-23 20:57:31
> **来源**：`docs/prds/roadmap.md` 第三节 P3 行（「选目录→扫描→索引→列表→详情→播放」）；设计源 `docs/prds/20261220220000_Begin` 的 `servcies/pc/config/index.md`、`servcies/pc/library/index.md`、`ui/pc/pages/{overview,library}/index.md`、`types/pc/{index,pages}.md`、`types/file.md`、`core/pc/index.md`、`data-source.md`、`architecture.md`、`storage-migration.md`
> **适用范围**：仓库 `d:\Seed\video-keeper`，`apps/pc`（配置服务、资源库、Range 端点、概览页、资源管理页）、`tools/bin`（ffprobe / ffmpeg 拉取脚本与 .gitignore）、`packages/protocol`（错误码如需扩列）；不含同步、抓取、Android、安装包
> **回答目标**：P3 要做到「选目录 → 扫描 → 探测 → 索引 → 列表/详情 → Range 可拖」，需要哪些功能、按什么批次做、如何机判
> **不适用**：双端同步与拒收（P4）、抓取与字幕获取（P5）、Android 播放与浏览（P6）、设置七组与诊断包（P7）

---

## 0 结论摘要（已裁）

| 编号 | 议题 | 选项 | 裁定（2026-12-23 用户确认） | 影响面 / 备注 |
|---|---|---|---|---|
| Q-1 | PC 的「本地播放」落在哪 | A：只做 HTTP Range 端点（`GET /api/media/file`），播放入口用系统默认播放器（`shell.openPath`），不在渲染层内嵌 `<video>`<br>B：详情抽屉内嵌 `<video>` + Range 拖进度 | **A** | 上游四处口径不一致（§1.6 冲突一）。A 与 `core/pc` 的「不引入播放器核心」一致，改动面只有端点与一个按钮；roadmap 出口「Range 206 可拖进度」本就是端点能力。选 A 需回写 `architecture.md:337` 的措辞 |
| Q-2 | `ffprobe` / `ffmpeg` 从哪来 | A：按 `architecture.md` 落地 `tools/bin/fetch-ffprobe.ps1`（固定版本 + SHA-256），解析顺序 `KEEPER_FFPROBE` 环境变量 > `tools/bin/win-x64/` > `PATH`<br>B：只读 `PATH`，让用户自己装 | **A** | 现在 `tools/bin` 不存在、`.gitignore` 也没有这一条（§1.5），选 B 等于把「探测全失败」甩给用户 |
| Q-3 | 四个库的迁移怎么组织 | A：每库一份独立迁移链（`db/migrations/{user,sync,library,crawler}.ts`），各自 `TARGET_VERSION`，版本以 `PRAGMA user_version` 为准；库内版本表按设计命名（`library_meta`），`user.db` 沿用 P2 的 `meta` 表<br>B：沿用现状，一份链打到四个库 | **A** | 现状 `migrate.ts:25-52` 是「一个 `TARGET_VERSION` 循环跑所有 `DB_FILES`」（§1.5），P3 一旦加 `library_file`，`user.db` 里也会长出资源表。设计稿 `storage-migration.md:23-26` 要求每库各自 `schemaVersion`；`user.db` 的 `meta` 表被 `onboarding/progress.ts:13` 占用，故不改成 `auth_meta` |
| Q-4 | 「万级文件可扫完」怎么判 | A：临时目录造 10,000 个 1 KB 占位 `.mp4` + 20 个真实小样本，断言库行数 = 10,020；耗时只记日志不断言<br>B：设硬时间阈值（如 ≤ 3 分钟） | **A** | 占位文件必须非 0 字节，否则与「大小 > 0 才入库」的候选判定互斥（`library/index.md:51`）。时间阈值随机器浮动，进 CI 就是偶发红；A 可机判、可复跑 |
| Q-5 | 删除是否在 P3 建删除事件表 | A：不建。P3 只做「删磁盘文件 + 删索引 + 重生成分片」，删除事件由 P4 拿 manifest 差异推导<br>B：P3 建 `library_delete_event` 表给 P4 消费 | **A** | `library/index.md:87` 原写「先删绑定与索引，再通知同步服务发删除事件」，但 P3 里同步服务还不存在；建表等于先造一个没人消费的表。已按 A 回写该行 |
| Q-6 | 预览图（缩略图）做到什么程度 | A：按需生成（打开详情抽屉时抽一帧），缓存进 `%USERPROFILE%\.video-keeper\cache\thumbs\`，不进 `resource`、不进同步、不做批量预热<br>B：扫描时批量预生成 | **A** | 批量预热会让万级扫描多出万次 ffmpeg 调用，与 Q-4 的扫完口径互相拖累；A 的成本只在用户真正点开时付一次 |

一句话结论：P3 交付「配置服务 + 资源库（扫描/探测/索引/绑定/分片）+ Range 端点 + 概览页 + 资源管理页」，播放器外置，同步与抓取后置。

## 1 事实基线

### 1.1 目录与配置

| 项 | 值 | 取数方式 |
|---|---|---|
| 无默认资源目录 | 未设置时 `E_NO_RESOURCE`，界面进引导 | `servcies/pc/config/index.md:19`「**没有默认 resource 目录**：未设置时返回 `E_NO_RESOURCE`」 |
| 本机配置结构 | `PCSettings`：`resourcePath`、`syncPort`、`maxLoginAttempts`、`lockoutMinutes`、`notifySync`、`notifyCrawl` | `servcies/pc/config/index.md:27`「`resourcePath`、`syncPort`、`maxLoginAttempts`、`lockoutMinutes`、`notifySync`、`notifyCrawl`」 |
| 写入方式 | 临时文件 → `fsync` → 原子替换，保留 `config.json.bak` | `servcies/pc/config/index.md:28`「临时文件 → `fsync` → 原子替换；保留 `config.json.bak` 上一次可用版本」 |
| 白名单 | `media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`，固定不可编辑 | `servcies/pc/config/index.md:72`「`media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`」 |
| 根目录校验 | 绝对路径、存在、可写、不在安装目录内、不是磁盘根、不是用户主目录本身 | `servcies/pc/config/index.md:74`「绝对路径、存在、可写、不在安装目录内、不是磁盘根、不是用户主目录本身」 |
| 配置损坏 | 用 `.bak` 恢复；再失败用默认值并提示，不阻塞启动 | `servcies/pc/config/index.md:100`「`config.json` 损坏 | 用 `.bak` 恢复；再失败用默认值并提示」 |
| 错误码 | `E_NO_RESOURCE` 409、`E_READONLY` 403、`E_SPACE` 507 | `errors.md:40`「`E_NO_RESOURCE` | 409 | PC 配置 / 资源库」 |

### 1.2 扫描、探测与身份

| 项 | 值 | 取数方式 |
|---|---|---|
| 权威来源 | 磁盘文件与 `ipinfo` 分片是真相，`library_*` 是查询索引 | `servcies/pc/library/index.md:18`「**文件与分片是权威**」 |
| 物料 id | `mat_` + hash(相对 `resource` 的路径)，路径即身份 | `servcies/pc/library/index.md:39`「`mat_` + hash(相对 `resource` 的路径)」 |
| IP id | `ip_` + hash(kind + 规范化标题 + 年份 + 季集号) | `servcies/pc/library/index.md:37`「`ip_` + hash(`kind` + 规范化标题 + 年份 + 季集号)」 |
| 全量扫描 | 启动一次，之后每小时对账 | `servcies/pc/library/index.md:48`「启动时一次；之后每小时对账一次」 |
| 增量监听 | 监听 `media/` 三子目录，30 秒合并窗口 | `servcies/pc/library/index.md:49`「30 秒合并窗口后再处理」 |
| 忽略规则 | `.part`、`.conflict-*`、隐藏文件、`ipinfo/` 自身、临时目录 | `servcies/pc/library/index.md:50`「`.part`、`.conflict-*`、隐藏文件、`ipinfo/` 自身、临时目录」 |
| 候选判定 | 扩展名白名单 + 大小 > 0，不做内容嗅探 | `servcies/pc/library/index.md:51`「扩展名白名单 + 大小 > 0」 |
| 探测缓存键 | `path + size + mtime`，三者不变不重探 | `servcies/pc/library/index.md:70`「**探测缓存键**：`path + size + mtime`」 |
| 探测失败 | `probe_state=failed` + 原因，不写分片，不算删除 | `servcies/pc/library/index.md:73`「`probe_state=failed` + 原因；不写分片，不算删除」 |
| 格式枚举 | 视频 8 种、音频 6 种、字幕/歌词 5 种 | `types/file.md:9`「type videoType = "MP4" …」；`types/file.md:14`「type audioType = "WAV" …」；`types/file.md:21`「type subTitlesType = "srt" …」 |

### 1.3 分片、存储与播放

| 项 | 值 | 取数方式 |
|---|---|---|
| 分片产物 | `ipinfo/data/<type>.json` + `meta.json`（含 `schemaVersion`） | `servcies/pc/library/index.md:96`「`ipinfo/data/<type>.json`、`ipinfo/images/*`、`ipinfo/data/meta.json`（含 `schemaVersion`）」 |
| 分桶 | 单分片超 8 MB 按 id 首字符分 16 桶 | `servcies/pc/library/index.md:97`「单分片超过 8 MB 时按 `id` 首字符分 16 桶」 |
| 版本 | 内容变一次 `dataVersion+1`，同版本绝不换内容 | `servcies/pc/library/index.md:98`「内容变一次 `dataVersion+1`；同版本绝不换内容」 |
| 删除语义 | 真删磁盘文件，不是只删索引 | `servcies/pc/library/index.md:130`「删除是**真删文件**，不是只删索引」 |
| Range 落点 | `server/src/http/file-range.ts`，无 Range 会回 200 全量 | `architecture.md:337`「Range 206（否则拖进度条永远回 200 全量）」 |
| 播放定位 | 不引入播放器核心，不在 Electron 页面内嵌 `<video>` 当播放器 | `core/pc/index.md:9`「不引入播放器核心，用 `ffprobe` 探测、`ffmpeg` 转码/截帧即可」；`core/pc/index.md:10`「不在 Electron 页面里内嵌 `<video>` 当播放器」 |
| 二进制落点 | 开发 `tools/bin/win-x64/`，打包 `resources/bin/`；脚本下载并校验 SHA-256 | `architecture.md:227`「开发：`tools/bin/win-x64/`；打包：`resources/bin/`」；`architecture.md:240`「用 `tools/bin/fetch-ffprobe.ps1` 下载固定版本并校验 SHA-256」 |

### 1.4 两个页面的硬约束

| 项 | 值 | 取数方式 |
|---|---|---|
| 资源页不是播放器 | 双击开详情抽屉，不预览 | `ui/pc/pages/library/index.md:5`「也不是播放器，双击打开详情抽屉，不预览」 |
| 抽屉主操作 | 「打开所在目录」，没有播放键 | `ui/pc/pages/library/index.md:118`「主操作是「打开所在目录」，没有播放键」 |
| 添加文件 | 复制到 `media/` 对应子目录，不移动用户原文件 | `ui/pc/pages/library/index.md:68`「复制到 `media/` 对应子目录后扫描；**不移动**用户原文件」 |
| 最近入库口径 | 只展示已探测成功的物料，`pending` / `failed` 不进 | `ui/pc/pages/overview/index.md:65`「只展示**已探测成功**的物料」 |
| 页面契约 | 资源页 `PcLibraryPageData` + `LibraryQuery`；概览页 `PcOverviewPageData` | `types/pc/pages.md:113`「interface PcLibraryPageData {」 |

### 1.5 仓库现状（P2 交付后）

| 项 | 值 | 取数方式 |
|---|---|---|
| 渲染层只有两页 | `apps/pc/src/renderer/pages/` 下仅 `login`、`onboarding` | `Get-ChildItem apps\pc\src\renderer\pages -Directory` → `login`、`onboarding` |
| 登录成功不跳转 | 只置 `document.body.dataset.loggedIn`，没有导航 | `apps/pc/src/renderer/pages/login/login.js:29`「document.body.dataset.loggedIn = '1'」 |
| `tools/bin` 不存在 | 目录缺失，`.gitignore` 也没有 `tools/bin` 条目 | `Test-Path tools\bin` → `False`；`Select-String .gitignore -Pattern 'bin|ffprobe|tools'` → 无命中 |
| 迁移一份链打四库 | 一个 `TARGET_VERSION` 循环跑所有 `DB_FILES` | `apps/pc/src/main/db/migrate.ts:25`「for (const file of DB_FILES) {」；`:45`「while (version < TARGET_VERSION) {」 |
| 已有库仅账号表 | v2 只有 `accounts` / `sessions` / `binds` / `grants` / `login_failures` | `apps/pc/src/main/db/schema-v2.ts:2`「CREATE TABLE IF NOT EXISTS accounts (」 |
| 现状测试量 | PC 56 用例全绿 | `docs/prds/20261223202306-p2-account-session-pairing/plan.md:1658`「`pnpm --filter @keeper/pc test` → `pass 56 / fail 0`」 |

### 1.6 上游一致性核对（三处冲突）

**冲突一：PC 到底放不播放，播放在哪**

| 出处 | 说法 |
|---|---|
| `roadmap.md` P3 出口 | 「Range 206 可拖进度」 |
| `architecture.md:337` | 「Range 206…」的用途写「资源详情的本地播放」 |
| `ui/pc/pages/library/index.md:5` 与 `:118` | 「不是播放器…不预览」「没有播放键」 |
| `core/pc/index.md:9-10` | 「不引入播放器核心」「不在 Electron 页面里内嵌 `<video>` 当播放器」 |

四条里只有 `architecture.md:337` 暗示内嵌播放；另外三条都指向「播放器外置」。落 Q-1，已按 A 回写 `architecture.md:337`（现为「Range 端点（播放器外置）」）。

**冲突二：四个库的迁移边界**

`storage-migration.md:23-26` 要求每库各自 `schemaVersion`（`auth_meta` / `sync_meta` / `library_meta` / `crawl_meta`），而 `migrate.ts:25-52` 是单链打四库。P3 加资源表必然把表灌进 `user.db`。落 Q-3，裁定为每库独立迁移链，代码改造在 B0。

**冲突三：`ffprobe` 落点只写在架构里，仓里没有**

`architecture.md:227` 与 `:240` 定了 `tools/bin/win-x64/` 与 `fetch-ffprobe.ps1`，但 P1/P2 都没落这个脚本，`tools/bin` 目录与 `.gitignore` 条目都不存在。落 Q-2。

## 2 目标与非目标

**目标**

1. 配置服务：`PCSettings` 读写（原子写 + `.bak` 回退 + 未知键保留），资源根目录六条校验，白名单常量一份供资源库与同步共用。
2. 资源库：白名单目录全量扫描 + 增量监听 + 每小时对账，万级文件能扫完且计数一致。
3. `ffprobe` 探测归一（容器 / 时长 / 码率 / 编码 / 分辨率 / 帧率 / HDR / 音轨 / 字幕轨），失败不阻塞入库，缓存键不变不重探。
4. 身份与绑定：`ip_` / `mat_` 稳定 id，外挂字幕按同名同前缀自动绑，找不到 IP 的物料标 `orphan`。
5. `ipinfo` 分片 + `meta.json`（`schemaVersion` / `dataVersion` / `hash`），超 8 MB 分 16 桶，原子写。
6. 存储汇总与删除（真删文件 + 删索引 + 重生成分片）。
7. 本地 Range 端点：带 `Range` 回 206 与精确字节区间，越界 416，无 `Range` 回 200 且带 `Accept-Ranges`。
8. 概览页与资源管理页按设计稿落地，与两份 `preview.html` 同口径；登录成功后跳概览。

**非目标**

- 不做双端同步、manifest、拒收（P4）；不做抓取与字幕下载（P5）；不做 Android 页面（P6）。
- 不做内嵌播放器、不引 `libmpv` / VLC（Q-1 选 A 时）。
- 不做转码与转封装（`core/pc` 能力矩阵里有，但本 PRD 不验收，留到 Android 可播性真出问题时）。
- 不做批量缩略图预热、不做海报墙（Q-6 选 A）。
- 不做手工绑定的批量导入 / 导出（设计稿未要求）。

## 3 技术方案

### 3.1 方案 A：只做服务层，页面留到 P4 之后

P3 只交付配置服务、资源库、分片与 Range 端点，用单测与脚本验收；概览页与资源管理页推迟。
取舍是核心风险（扫描与探测）先落地，但 roadmap P3 的入口判据「选目录 → 列表 → 详情」没有界面就无法走通，且 P2 登录后无处可去（现状只置 `loggedIn` 标记）。

### 3.2 方案 B：服务 + 两页闭环（推荐）

P3 一次交付「配置服务 → 扫描探测 → 索引分片 → Range 端点 → 概览页 + 资源管理页」。
改动面：`apps/pc/src/main/{config,library,server/routes/media}`、`apps/pc/src/renderer/pages/{overview,library}`、`tools/bin/fetch-ffprobe.ps1`、`db/migrations/*`。
取舍是首轮改动面最大，但 P2 留下的「登录后无去处」在这里闭环，P4 的同步也有 manifest 可读。

**推荐**：方案 B。理由：roadmap P3 的出口两条（万级扫完、Range 206）都是服务侧能力，但 P3 的价值判据是「用户能看见自己的库」，只做服务等于把验收推给人工脚本。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| 配置读写、根目录校验、白名单 | `servcies/pc/config/index.md` 第二、四节 |
| 扫描、监听、探测、归一 | `servcies/pc/library/index.md` 第三、四节 |
| 身份规则与绑定 | `servcies/pc/library/index.md` 第二、五节 |
| 分片格式与版本 | `servcies/pc/library/index.md` 第六节 |
| 删除与存储 | `servcies/pc/library/index.md` 第八节 |
| 表结构 | `servcies/pc/library/index.md` 第九节 |
| 概览页布局与降级 | `ui/pc/pages/overview/index.md` 第二至八节 |
| 资源页布局、表格、抽屉、删除确认 | `ui/pc/pages/library/index.md` 第二至九节 |
| 页面数据类型 | `types/pc/pages.md` 的 `PcLibraryPageData`、`PcOverviewPageData`、`LibraryQuery` |
| 播放定位与预览 | `core/pc/index.md` 第一、三节 |
| 二进制与打包落点 | `architecture.md:220-240` |

### 3.3 关键实现约束（不另立设计，只抄准则）

| 约束 | 依据 |
|---|---|
| 探测并发 2，≥ 4 GB 单列队列 | `servcies/pc/library/index.md:52` |
| 分片整片写，不做条目级增量 | `servcies/pc/library/index.md:104` |
| 分片头带 `producedBy` / `updatedAt` / `hash` | `servcies/pc/library/index.md:100` |
| 页面不自己算字节、时长、占比 | `ui/pc/pages/library/index.md:190` |
| 目录丢失与空库文案必须不同 | `ui/pc/pages/library/index.md:139` |
| 白名单常量一处定义，资源库与同步都读它 | `servcies/pc/config/index.md:78` |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | 迁移分库（Q-3 选 A）、`library.db` 建四表、配置服务（读写/校验/白名单）、`fetch-ffprobe.ps1` + `.gitignore` | `pnpm check` 全绿；`user.db` 里查不到 `library_file`；`tools/bin/win-x64/ffprobe.exe -version` 有输出 | 删 `library.db` 重建；删 `tools/bin` |
| B1 | 全量扫描 + 忽略规则 + 增量监听（30 秒窗口）+ 每小时对账 + `ffprobe` 探测与归一 + 身份与自动绑定 + 缩略图按需生成 | 万级样本扫完且计数一致；坏文件 `failed` 不影响其余；重复扫描不重探 | 关掉 watcher 与定时器，退回 B0 |
| B2 | `ipinfo` 分片 + `meta.json` + 8 MB 分桶、存储汇总与删除、Range 端点 | 分片可重建且同版本内容不变；Range 206 / 416 / 200 三态对 | 停用分片生成，删除退化为只删索引 |
| B3 | 概览页 + 资源管理页 + 登录成功跳转 | 与 `overview/preview.html`、`library/preview.html` 逐区对照通过；登录后进得去概览 | 路由回退到 login 页 |

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| F-P3-01 | 迁移分库与 `library.db` 四表 | V-1 | B0 |
| F-P3-02 | 配置服务读写、根目录六条校验、白名单 | V-2、V-3 | B0 |
| F-P3-03 | `ffprobe` / `ffmpeg` 拉取脚本与解析顺序 | V-4 | B0 |
| F-P3-04 | 全量扫描与忽略规则 | V-5、V-6 | B1 |
| F-P3-05 | 增量监听（30 秒合并窗口）与每小时对账 | V-7 | B1 |
| F-P3-06 | 探测与归一、失败降级、缓存命中 | V-8 | B1 |
| F-P3-07 | 身份规则与自动绑定（含 `orphan`） | V-9 | B1 |
| F-P3-08 | 缩略图按需生成与缓存 | V-10 | B1 |
| F-P3-09 | `ipinfo` 分片、`meta.json`、8 MB 分桶 | V-11 | B2 |
| F-P3-10 | 存储汇总与删除 | V-12 | B2 |
| F-P3-11 | Range 端点（206 / 416 / 200） | V-13 | B2 |
| F-P3-12 | 概览页 | V-14 | B3 |
| F-P3-13 | 资源管理页（两视图、筛选、抽屉、删除确认、键盘） | V-15 | B3 |
| F-P3-14 | 登录成功跳转概览 | V-16 | B3 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | 四库各自迁移，表不串库 | `pnpm --filter @keeper/pc test` 用例 `TC-P3-MIG-*` 全绿；单测断言 `PRAGMA table_info(library_file)` 在 `library.db` 有、`user.db` 无；四库 `PRAGMA user_version` 可各自独立递增 |
| V-2 | 根目录六条校验逐条拦，白名单固定 | 单测：相对路径 / 不存在 / 只读 / 安装目录内 / 磁盘根 / 主目录本身，六例各返回对应错误码；未设置时 `getResourceRoot()` 抛 `E_NO_RESOURCE`；`getWhitelist()` 恒为六项且不可写 |
| V-3 | 配置原子写与回退 | 单测：写坏 `config.json` 后用 `.bak` 恢复；未知键写入后仍在；类型不符回退默认值并留一条告警；写成功才触发 `onConfigChanged` |
| V-4 | 二进制可解析且能探测 | `tools/bin/win-x64/ffprobe.exe -version` 首行含版本号；`KEEPER_FFPROBE` 指向别的路径时优先用它（单测）；三者都缺时 `probe_state=failed` 且提示不崩溃 |
| V-5 | 万级文件扫完且计数一致 | 脚本在临时目录造 10,000 个 1 KB 占位 `.mp4`（非 0 字节）+ 20 个真实样本 → `SELECT COUNT(*) FROM library_file` = 10,020；耗时写日志（不断言时间） |
| V-6 | 忽略规则不误收 | 单测：`.part`、`.conflict-*`、`.` 开头、`ipinfo/` 下文件各放一份，`library_file` 不增行；0 字节文件不入库 |
| V-7 | 增量合并与对账补漏 | 单测：30 秒窗口内同一文件 5 次变更事件合并为 1 次处理；删掉 watcher 事件后跑一次对账，索引与磁盘一致 |
| V-8 | 探测归一、失败降级、缓存命中 | 单测：坏文件 `probe_state=failed` 且 `probe_json` 为空，同批其余 `ok`；同一文件第二次扫描不调 `ffprobe`（打桩计数 = 1） |
| V-9 | 身份稳定、绑定正确、孤立可辨 | 单测：同一 `kind + 标题 + 年份 + 季集号` 两次算出的 `ip_` 相同；`Movie.zh.srt` 绑到同目录 `Movie.mp4`；无主的标 `orphan` 且不进分片 |
| V-10 | 缩略图按需生成一次 | 打开抽屉后 `%USERPROFILE%\.video-keeper\cache\thumbs\` 下出现对应文件且 < 200 KB；再次打开 mtime 不变；`resource` 下不出现图片 |
| V-11 | 分片可复现且分桶正确 | 生成后 `ipinfo/data/meta.json` 含 `schemaVersion` / `dataVersion` / `hash`；改一条记录重生成后 `dataVersion` 加 1；造 8 MB+ 数据后 `ipinfo/data/` 下出现 16 个分桶文件 |
| V-12 | 删除是真删且索引同步 | 单测：`deleteFiles(paths)` 后磁盘无该文件、`library_file` 无该行、分片少一条；删除失败路径进失败列表并可重试 |
| V-13 | Range 三态 | 端点要求会话凭据，接受 `x-keeper-token` 头或 `?token=` 查询参数（系统播放器只能用后者）：`curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:<port>/api/media/file?path=<样本>&token=<token>"` → `206` + `Content-Range: bytes 0-1023/<size>`；`bytes=<size>-` → `416`；无 `Range` → `200` + `Accept-Ranges: bytes`；完全不带 token → `401` |
| V-14 | 概览页与预览同口径 | 人工对照 `docs/prds/20261220220000_Begin/ui/pc/pages/overview/preview.html`：四张统计卡、最近入库（只含已探测成功）、右栏四卡；「后台任务」「同步与设备」两卡在 P3 无数据源，按设计稿的降级形态显示「未启用（P4 / P5）」，不造假数据；未配置目录时整页引导且不显示「0 个作品」 |
| V-15 | 资源管理页与预览同口径 | 人工对照 `.../ui/pc/pages/library/preview.html`：汇总条三组数字、类型 chip 带条数、按作品/按文件切换、420px 抽屉、勾选条；删除确认文案含数量与字节且写明「会同时删除磁盘文件」；空库与目录丢失文案不同 |
| V-16 | 登录后能进概览 | 人工：登录成功 → 落到概览页；直接开 `overview/index.html` 未登录时回到登录页 |

**出口判据（roadmap P3 行）**：V-5（万级文件可扫完）与 V-13（Range 206 可拖进度）两条必须通过，其余可分批。

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| 探测拖垮扫描 | 万级文件逐个 `ffprobe`，扫描长时间不结束 | 探测与扫描解耦：扫描只落 `pending`，探测走独立队列（并发 2）；列表可先展示 `pending` |
| 大文件阻塞队列 | 单个 20 GB 文件探测超时 | ≥ 4 GB 单列队列 + 单条超时标 `failed` 可重试 |
| `ffprobe` 拉取失败 | 镜像不可达、SHA-256 不匹配 | 脚本失败即报错退出，不留半个文件；运行期走 V-4 的三级回退 |
| 分片写坏 | 生成中途崩溃留下半包 | 临时文件 → `fsync` → 原子改名；失败保留旧分片与旧 `dataVersion` |
| watcher 静默失效 | 休眠唤醒、网络盘断连 | 每小时对账自愈；watcher 异常不告警不崩溃 |
| 索引与磁盘漂移 | 用户绕过应用删文件 | 对账时把找不到的标 `state=missing`，不自动删行（设计稿状态列有「缺失」） |
| 页面自己算数 | 渲染层重复实现字节格式化，与移动端口径不一致 | 字节 / 时长 / 占比一律由服务格式化，页面拿到即显示（`library/index.md:190`） |
| 迁移污染账号库 | Q-3 选 B 时 `user.db` 长出资源表 | 选 A，并用 V-1 的断言把「不串库」钉死 |

## 7 已裁结论与遗留

**已裁（继承 P1、P2）**

| 编号 | 结论 |
|---|---|
| — | monorepo + pnpm workspaces，Android 不进 workspace |
| — | 本地库 `node:sqlite`，零原生编译 |
| — | 只有爬虫是独立子进程，其余服务在主进程内 |
| — | 数据根 `%USERPROFILE%\.video-keeper\`，四库分文件 |
| — | 渲染层无框架，页面是 `src/renderer/pages/<page>/{index.html,<page>.js}` |
| — | 每页实现后与设计稿 `preview.html` 逐区对照，以设计稿为准并回写预览 |
| Q-1 | PC 播放走 HTTP Range 端点 + 系统默认播放器，不在渲染层内嵌 `<video>`；`architecture.md:337` 已回写为「Range 端点（播放器外置）」 |
| Q-2 | `ffprobe` / `ffmpeg` 由 `tools/bin/fetch-ffprobe.ps1` 下载并校验 SHA-256；解析顺序 `KEEPER_FFPROBE` > `tools/bin/win-x64/` > `PATH` |
| Q-3 | 四个库各自一份迁移链，各自 `TARGET_VERSION`（`PRAGMA user_version` 为准）；`library.db` 建 `library_meta`，`user.db` 沿用 P2 的 `meta`；`migrate.ts` 在 B0 改造 |
| Q-4 | 万级判据 = 造 10,000 个 1 KB 占位 `.mp4`（非 0 字节）+ 20 个真实样本，断言库行数 10,020；耗时只记日志不断言 |
| Q-5 | P3 不建删除事件表；删除只做「删文件 → 删索引 → 重生成分片」，事件由 P4 按 manifest 差异推导；`servcies/pc/library/index.md:87`、`:126` 已回写 |
| Q-6 | 缩略图按需生成一帧，缓存进 `%USERPROFILE%\.video-keeper\cache\thumbs\`，不做批量预热 |

**遗留待确认**

1. ~~Q-1 回写 `architecture.md:337`~~ 已回写（2026-12-23）：用途列改为「Range 端点（播放器外置）」。
2. ~~Q-5 回写 `servcies/pc/library/index.md:87` 与 `:126`~~ 已回写（2026-12-23）：删除顺序改为「删磁盘文件 → 删绑定与索引 → 重生成分片」，删除事件标注由 P4 按 manifest 差异推导。
3. Q-3 的代码侧无文档要改：`storage-migration.md:23-26` 已是对的，改造落在 B0 的 `apps/pc/src/main/db/migrate.ts`。
4. P2 遗留的人工项（首次运行四步点验、扫码后进主界面、错 5 次看锁定文案）不阻塞 P3 编码，但 P3 的 V-16 要在同一轮真机点验里一起做。
5. 实现期新增（2026-12-23）：`listFiles` 没有 join `library_ip.title`，「按作品」视图的作品名列暂显文件名；IP 聚合与子物料展开留 P4。
6. 实现期新增（2026-12-23）：V-14 与 V-15 的「与 preview 逐区对照」仍是人工项，未打勾；`tools/bin/fetch-ffprobe.ps1` 的下载路径与 TC-B0-12 的实跑验证也要在有网环境补一次。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用。本 PRD 无预先设计代码；交互原型见 `docs/prds/20261220220000_Begin/ui/pc/pages/overview/preview.html` 与 `.../library/preview.html`。

## 附录 B Preview 对照清单

| 预览文件 | 覆盖本 PRD 的哪条验收 | 对照要点 |
|---|---|---|
| `ui/pc/pages/overview/preview.html` | V-14 | 统计卡四张、最近入库表格列、右栏四卡、标题条三动作 |
| `ui/pc/pages/library/preview.html` | V-15 | 汇总条、类型 chip、视图切换、表格两套列、420px 抽屉、勾选条、删除确认 |
