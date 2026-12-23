# P3 资源库与本地播放 — 技术设计（spec）

> **设计档**：全量｜**N**：3（全量 3 / 标准 2 / 轻量 1）
> **来源 PRD**：`docs/prds/20261223205731-p3-library-local-playback/index.md`（已定稿，Q-1..Q-6 已裁）
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261223205731-p3-library-local-playback/testcase.md`（66 TC / 68 R）
> **状态**：草案｜**创建**：2026-12-23
> **退回重做记录**：无
> **交付签名**：spec｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

---

## 1 结论与范围（结论先行）

P3 把「磁盘上的 `resource` 目录」变成「可查、可看、可播的库」：配置服务管住根目录与白名单；资源库负责扫描、`ffprobe` 探测、身份与绑定、`ipinfo` 分片、存储汇总与删除；HTTP 侧新增一个按 `Range` 取字节的媒体端点；渲染层新增概览页与资源管理页，并把 P2 登录成功后无处可去的死路接上。

不做：同步与 manifest（P4）、抓取与字幕下载（P5）、Android 页面（P6）、内嵌播放器与转码、批量缩略图预热。

**本 spec 对 testcase 遗留问题项的裁决**（testcase §6.3 编号）：

| 问题项 | 裁决 | 落点 |
|---|---|---|
| 1 0 字节互斥 | 已裁：样本改 1 KB 占位，V-5 与 V-6 不再互斥 | PRD §0 Q-4、§5.2 V-5 |
| 2 白名单无 V | 已裁：并入 V-2（`getWhitelist()` 恒六项且不可写） | PRD §5.2 V-2 |
| 3 Range 鉴权 | 已裁：端点要凭据，`x-keeper-token` 头或 `?token=` 查询参数；无凭据 401 | PRD §5.2 V-13；本 spec §3.1 |
| 4 Range 落点 | 定为 `apps/pc/src/main/server/file-range.ts` + `routes/media.ts`（与架构参考项目同层，不复刻上游仓路径） | 本 spec §2 R-52 行 |
| 5 概览右栏两卡 | 已裁：显示「未启用（P4 / P5）」降级，不造假数据 | PRD §5.2 V-14 |
| 6 版本表命名 | 已裁：`library.db` 建 `library_meta`；`user.db` 沿用 P2 的 `meta`，不建 `auth_meta` | PRD §0 Q-3；本 spec §3.2 |
| 7 登录跳转形态 | 定为两级：main 侧启动决策 + 渲染层 `location.href`；登录态以服务端会话为准，不认 `dataset.loggedIn` | 本 spec §3.1、§3.2 |

时间语义：所有「每小时对账」「30 秒合并窗口」「缩略图 mtime」判定都经注入的 `Clock`，不直接 `Date.now()`——沿用 P2 的 `apps/pc/src/main/clock.ts`。

## 2 R → testcase 承接表

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | 四库各一份迁移链，`user.db` 不出现 `library_*` 表 | TC-B0-01 | `apps/pc/src/main/db/migrate.ts`（已存在，改）+ `db/migrations/`（待建） |
| R-02 | `library.db` 建四表且列齐 | TC-B0-02 | `apps/pc/src/main/db/migrations/library.ts`（待建） |
| R-03 | 迁移幂等、四库版本各自递进、迁移前备份留 3 份 | TC-B0-03 | `apps/pc/src/main/db/migrate.ts`（已存在，改） |
| R-04 | 库版本高于程序支持时拒绝打开 | TC-B0-04 | `apps/pc/src/main/db/migrate.ts`（已存在，改） |
| R-05 | `library.db` 建 `library_meta` 存三键；`user.db` 保留 `meta` | TC-B0-02 | `apps/pc/src/main/db/migrations/library.ts`（待建） |
| R-06 | `PCSettings` 六键原子写 + `.bak` | TC-B0-05 | `apps/pc/src/main/config/settings.ts`（待建） |
| R-07 | 根目录六条校验逐条拦且错误可区分 | TC-B0-07 | `apps/pc/src/main/onboarding/resource-root.ts`（已存在，改） |
| R-08 | 未设置抛 `E_NO_RESOURCE` 409；只读 `E_READONLY` 403 | TC-B0-08 | `apps/pc/src/main/config/settings.ts`（待建） |
| R-09 | 未知键保留；类型不符回退默认值并告警 | TC-B0-09 | `apps/pc/src/main/config/settings.ts`（待建） |
| R-10 | `config.json` 损坏两级回退，不阻塞启动 | TC-B0-10 | `apps/pc/src/main/config/atomic-json.ts`（待建） |
| R-11 | 白名单六项一处定义、不可编辑 | TC-B0-06 | `apps/pc/src/main/config/whitelist.ts`（待建） |
| R-12 | 写成功才广播 `onConfigChanged` | TC-B0-10 | `apps/pc/src/main/config/settings.ts`（待建） |
| R-13 | `fetch-ffprobe.ps1` 下载 + 校验 SHA-256，产物可执行 | TC-B0-11 | `tools/bin/fetch-ffprobe.ps1`（待建） |
| R-14 | 脚本失败非 0 退出、不留半个文件 | TC-B0-12 | `tools/bin/fetch-ffprobe.ps1`（待建） |
| R-15 | 解析顺序 `KEEPER_FFPROBE` > `tools/bin/win-x64/` > `PATH` | TC-B0-13 | `apps/pc/src/main/media/ffprobe.ts`（待建） |
| R-16 | 三级全缺：全部 `failed`、有提示、不阻塞 | TC-B0-14 | `apps/pc/src/main/media/ffprobe.ts`（待建） |
| R-17 | `.gitignore` 覆盖 `tools/bin` | TC-B0-15 | `.gitignore`（已存在，改） |
| R-18 | 启动全量扫描三子目录，候选先 `pending` | TC-B1-01 | `apps/pc/src/main/library/scan.ts`（待建） |
| R-19 | 万级 1 KB 占位 + 20 样本 → 10,020 行 | TC-B1-02 | `apps/pc/src/main/library/scan.ts`（待建） |
| R-20 | 忽略 `.part` / `.conflict-*` / 隐藏 / `ipinfo/` | TC-B1-03 | `apps/pc/src/main/library/candidate.ts`（待建） |
| R-21 | 候选 = 扩展名白名单 + 大小 > 0，不做内容嗅探 | TC-B1-04 | `apps/pc/src/main/library/candidate.ts`（待建） |
| R-22 | 未配置目录不扫描 | TC-B1-05 | `apps/pc/src/main/library/scan.ts`（待建） |
| R-23 | 格式枚举 8 / 6 / 5；未知编码标 `unsupported` | TC-B1-06 | `apps/pc/src/main/library/format.ts`（待建） |
| R-24 | 30 秒合并窗口 | TC-B1-07 | `apps/pc/src/main/library/watch.ts`（待建） |
| R-25 | 每小时对账补漏，watcher 失效不崩 | TC-B1-08 | `apps/pc/src/main/library/reconcile.ts`（待建） |
| R-26 | 找不到的标 `missing`，不删行 | TC-B1-09 | `apps/pc/src/main/library/reconcile.ts`（待建） |
| R-27 | 探测并发 2；≥ 4 GB 单列队列 | TC-B1-10 | `apps/pc/src/main/media/probe-queue.ts`（待建） |
| R-28 | 探测归一覆盖九类字段 | TC-B1-11 | `apps/pc/src/main/media/probe.ts`（待建） |
| R-29 | 坏文件 `failed` 不拖累同批、可重试 | TC-B1-12 | `apps/pc/src/main/media/probe-queue.ts`（待建） |
| R-30 | 缓存键 `path+size+mtime` 命中不重探 | TC-B1-13 | `apps/pc/src/main/library/scan.ts`（待建） |
| R-31 | `size`/`mtime` 变即重探 | TC-B1-14 | `apps/pc/src/main/library/scan.ts`（待建） |
| R-32 | 内嵌音轨不建物料，外挂音轨才建 | TC-B1-15 | `apps/pc/src/main/library/identity.ts`（待建） |
| R-33 | `ip_` 稳定、规范化不做拼音翻译 | TC-B1-16 | `apps/pc/src/main/library/identity.ts`（待建） |
| R-34 | 字幕同名/同前缀自动绑 | TC-B1-17 | `apps/pc/src/main/library/bind.ts`（待建） |
| R-35 | 无主物料标 `orphan` 不进分片 | TC-B1-18 | `apps/pc/src/main/library/bind.ts`（待建） |
| R-36 | `.lrc` 绑同目录音频 | TC-B1-17 | `apps/pc/src/main/library/bind.ts`（待建） |
| R-37 | 语言取不到标 `und`；重名保留 `srt` | TC-B1-19 | `apps/pc/src/main/library/bind.ts`（待建） |
| R-38 | `mat_` = hash(相对路径)；改名旧删新增 | TC-B1-20 | `apps/pc/src/main/library/identity.ts`（待建） |
| R-39 | 缩略图按需落 `cache/thumbs` | TC-B1-21 | `apps/pc/src/main/media/thumbnails.ts`（待建） |
| R-40 | 二次打开命中缓存，< 200 KB | TC-B1-22 | `apps/pc/src/main/media/thumbnails.ts`（待建） |
| R-41 | 不做批量预热 | TC-B1-23 | `apps/pc/src/main/media/thumbnails.ts`（待建） |
| R-42 | `meta.json` 五字段 | TC-B2-01 | `apps/pc/src/main/library/shards.ts`（待建） |
| R-43 | 内容变 `dataVersion+1`，同版本不换 | TC-B2-02 | `apps/pc/src/main/library/shards.ts`（待建） |
| R-44 | 超 8 MB 分 16 桶 | TC-B2-03 | `apps/pc/src/main/library/shards.ts`（待建） |
| R-45 | 分片原子写，失败保旧 | TC-B2-04 | `apps/pc/src/main/library/shards.ts`（待建） |
| R-46 | 分片 snake_case 六键、整片写 | TC-B2-05 | `apps/pc/src/main/library/shards.ts`（待建） |
| R-47 | 存储汇总口径：可释放只算已入库 | TC-B2-10 | `apps/pc/src/main/library/storage.ts`（待建） |
| R-48 | 删除顺序：删文件 → 删索引 → 重生成分片 | TC-B2-06 | `apps/pc/src/main/library/storage.ts`（待建） |
| R-49 | 删除失败进失败列表可重试 | TC-B2-07 | `apps/pc/src/main/library/storage.ts`（待建） |
| R-50 | 「从库中移除」只删索引，文案不同 | TC-B2-08 | `apps/pc/src/main/library/storage.ts`（待建） |
| R-51 | 不建删除事件表 | TC-B2-09 | `apps/pc/src/main/db/migrations/library.ts`（待建） |
| R-52 | 带 `Range` 回 206 与精确 `Content-Range` | TC-B2-11 | `apps/pc/src/main/server/file-range.ts`（待建） |
| R-53 | 越界回 416 | TC-B2-12 | `apps/pc/src/main/server/file-range.ts`（待建） |
| R-54 | 无 `Range` 回 200 + `Accept-Ranges` | TC-B2-13 | `apps/pc/src/main/server/file-range.ts`（待建） |
| R-55 | suffix 与开放式 range 解析 | TC-B2-14 | `apps/pc/src/main/server/file-range.ts`（待建） |
| R-56 | 路径限定 `resource` 内，穿越被拒 | TC-B2-15 | `apps/pc/src/main/server/routes/media.ts`（待建） |
| R-57 | 概览四卡，0 不置灰，分类计数悬停 | TC-B3-01 | `apps/pc/src/renderer/pages/overview/`（待建） |
| R-58 | 最近入库只含已探测成功、倒序、≤10 | TC-B3-02 | `apps/pc/src/renderer/pages/overview/`（待建） |
| R-59 | 未配置目录整页引导 | TC-B3-03 | `apps/pc/src/renderer/pages/overview/`（待建） |
| R-60 | 一块失败不拖垮整页 | TC-B3-04 | `apps/pc/src/renderer/pages/overview/overview.js`（待建） |
| R-61 | 汇总条 + chip 带条数 + 视图切换 | TC-B3-05 | `apps/pc/src/renderer/pages/library/`（待建） |
| R-62 | 抽屉 420px，无播放键 | TC-B3-06 | `apps/pc/src/renderer/pages/library/library.js`（待建） |
| R-63 | 删除确认四要素 | TC-B3-07 | `apps/pc/src/renderer/pages/library/library.js`（待建） |
| R-64 | 空库与目录丢失文案不同 | TC-B3-08 | `apps/pc/src/renderer/pages/library/library.js`（待建） |
| R-65 | 勾选条、跨页不保留、双击只开抽屉 | TC-B3-09 | `apps/pc/src/renderer/pages/library/library.js`（待建） |
| R-66 | 登录成功落概览；已登录启动默认概览 | TC-B3-10, TC-B3-13 | `apps/pc/src/main/index.ts`（已存在，改）+ `login.js`（已存在，改） |
| R-67 | 未登录直接开概览回登录页 | TC-B3-11 | `apps/pc/src/renderer/pages/overview/overview.js`（待建） |
| R-68 | 登录态不靠渲染进程内存标记 | TC-B3-12 | `apps/pc/src/main/server/routes/pc-login.ts`（已存在，改）+ `login.js`（已存在，改） |

## 2.1 S 条款表（TC → 条款 → 落点）

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-01 | `migrate.ts` 改为按库名取迁移链与 `TARGET_VERSION`；`library.db` 的链只含资源四表，`user.db` 的链只含账号五表 | TC-B0-01 | 落点: `apps/pc/src/main/db/migrate.ts`（已存在） |
| S-02 | `library.db` 建 `library_file` / `library_ip` / `library_binding` / `library_meta` 四表，列含 `probe_state`、`state`、`shard`、`ord` | TC-B0-02 | 落点: `apps/pc/src/main/db/migrations/library.ts`（待建） |
| S-03 | 迁移循环幂等；每次迁移前把该库复制到 `backup/<db>-v<旧版本>-<时间戳>.db`，只留最近 3 份 | TC-B0-03 | 落点: `apps/pc/src/main/db/migrate.ts`（已存在） |
| S-04 | 库 `user_version` 大于程序支持的 `TARGET_VERSION` 时抛错拒绝打开，不写任何行 | TC-B0-04 | 落点: `apps/pc/src/main/db/migrate.ts`（已存在） |
| S-05 | `PCSettings` 六键读写；写入走临时文件 → `fsync` → 原子替换，并留 `config.json.bak` | TC-B0-05 | 落点: `apps/pc/src/main/config/settings.ts`（待建） |
| S-06 | `WHITELIST` 常量为六项固定值，`getWhitelist()` 返回副本，不提供写接口 | TC-B0-06 | 落点: `apps/pc/src/main/config/whitelist.ts`（待建） |
| S-07 | 根目录六条校验各返回可区分的失败原因（非布尔），只读判为 `E_READONLY` | TC-B0-07 | 落点: `apps/pc/src/main/onboarding/resource-root.ts`（已存在） |
| S-08 | 未设置根目录时 `getResourceRoot()` 抛 `E_NO_RESOURCE`，路由映射 409，页面进整页引导 | TC-B0-08 | 落点: `apps/pc/src/main/server/routes/config.ts`（待建） |
| S-09 | 读取时未知键原样保留；类型不符回退默认值并记一条 `warn`，不重写文件 | TC-B0-09 | 落点: `apps/pc/src/main/config/settings.ts`（待建） |
| S-10 | `config.json` 解析失败先用 `.bak`，再失败用默认值；只有写入成功才广播 `onConfigChanged` | TC-B0-10 | 落点: `apps/pc/src/main/config/atomic-json.ts`（待建） |
| S-11 | 脚本按固定 URL 下载固定版本，校验 SHA-256 后落 `tools/bin/win-x64/ffprobe.exe` 并打印版本 | TC-B0-11 | 落点: `tools/bin/fetch-ffprobe.ps1`（待建） |
| S-12 | 校验失败或下载中断时删除临时文件并非 0 退出，不留下半个可执行文件 | TC-B0-12 | 落点: `tools/bin/fetch-ffprobe.ps1`（待建） |
| S-13 | `resolveFfprobe()` 依次尝试 `KEEPER_FFPROBE`、`tools/bin/win-x64/ffprobe.exe`、`PATH`，返回首个可执行路径 | TC-B0-13 | 落点: `apps/pc/src/main/media/ffprobe.ts`（待建） |
| S-14 | 三者都找不到时 `resolveFfprobe()` 返回 null，探测队列把全部物料置 `probe_state=failed` 并只记一次告警 | TC-B0-14 | 落点: `apps/pc/src/main/media/ffprobe.ts`（待建） |
| S-15 | `.gitignore` 增加 `tools/bin` 行，`git status` 中不出现该目录下文件 | TC-B0-15 | 落点: `.gitignore`（已存在） |
| S-16 | 启动时对 `media/{video,audio,subtitles}` 递归扫描，候选先写 `probe_state='pending'` 再入探测队列 | TC-B1-01 | 落点: `apps/pc/src/main/library/scan.ts`（待建） |
| S-17 | 扫描不因文件数量改变行为：10,000 个 1 KB 占位与 20 个真实样本全部入库，行数等于文件数 | TC-B1-02 | 落点: `apps/pc/src/main/library/scan.ts`（待建） |
| S-18 | 忽略规则集中在 `isIgnored()`：`.part`、`.conflict-*`、`.` 开头、`ipinfo/` 下、临时目录 | TC-B1-03 | 落点: `apps/pc/src/main/library/candidate.ts`（待建） |
| S-19 | `isCandidate()` = 扩展名在白名单内且大小 > 0；0 字节直接跳过且不进探测队列 | TC-B1-04 | 落点: `apps/pc/src/main/library/candidate.ts`（待建） |
| S-20 | 根目录未设置时扫描整体跳过，返回 `E_NO_RESOURCE`，不建任何行 | TC-B1-05 | 落点: `apps/pc/src/main/library/scan.ts`（待建） |
| S-21 | 扩展名映射表覆盖视频 8 / 音频 6 / 字幕歌词 5；探测出的未知编码保留原串并标 `unsupported` | TC-B1-06 | 落点: `apps/pc/src/main/library/format.ts`（待建） |
| S-22 | 变更事件先进合并缓冲，30 秒窗口内同路径多次事件只处理一次 | TC-B1-07 | 落点: `apps/pc/src/main/library/watch.ts`（待建） |
| S-23 | 每小时跑一次对账：以磁盘为准补新增、标缺失；watcher 抛错只记日志不退出进程 | TC-B1-08 | 落点: `apps/pc/src/main/library/reconcile.ts`（待建） |
| S-24 | 对账发现索引有、磁盘无时写 `state='missing'`，不删行、不删绑定 | TC-B1-09 | 落点: `apps/pc/src/main/library/reconcile.ts`（待建） |
| S-25 | 探测队列并发 2；大小 ≥ 4 GB 的文件进独立队列，不阻塞普通队列 | TC-B1-10 | 落点: `apps/pc/src/main/media/probe-queue.ts`（待建） |
| S-26 | `probe()` 归一输出容器、时长、总码率、视频编码/profile/分辨率/帧率/位深、HDR、音轨数组、字幕轨数组 | TC-B1-11 | 落点: `apps/pc/src/main/media/probe.ts`（待建） |
| S-27 | 单条探测失败写 `probe_state='failed'` 与原因，同批其余照常；`retryProbe(path)` 可单条重跑 | TC-B1-12 | 落点: `apps/pc/src/main/media/probe-queue.ts`（待建） |
| S-28 | 扫描前读 `probe_json` 的缓存键（`path+size+mtime`），一致则跳过探测调用 | TC-B1-13 | 落点: `apps/pc/src/main/library/scan.ts`（待建） |
| S-29 | `size` 或 `mtime` 任一变化即视为需重探并清空旧探测结果；仅 `atime` 变化不触发 | TC-B1-14 | 落点: `apps/pc/src/main/library/scan.ts`（待建） |
| S-30 | 内嵌音轨只进主物料的 `probe_json.tracks`；只有外挂音频文件才建 `kind='audio'`、`role='track'` 的物料 | TC-B1-15 | 落点: `apps/pc/src/main/library/identity.ts`（待建） |
| S-31 | `ipId(kind, title, year, season, episode)` 先做去空格/全角转半角/小写再哈希，不做拼音或翻译 | TC-B1-16 | 落点: `apps/pc/src/main/library/identity.ts`（待建） |
| S-32 | 字幕与同目录视频同名或同前缀才绑 `role='subtitle'`；`.lrc` 只绑同目录音频 `role='lyric'` | TC-B1-17 | 落点: `apps/pc/src/main/library/bind.ts`（待建） |
| S-33 | 找不到可绑 IP 的物料保持 `state='orphan'`，且分片生成时过滤掉 | TC-B1-18 | 落点: `apps/pc/src/main/library/bind.ts`（待建） |
| S-34 | 语言后缀只认 `zh` / `chs` / `cht` / `en` / `ja` / `und`，取不到写 `und`；同语言重名保留 `srt`，另一条标 `rejected` 但文件不删 | TC-B1-19 | 落点: `apps/pc/src/main/library/bind.ts`（待建） |
| S-35 | 改名或移动表现为旧路径删行 + 新路径增行，`mat_` 变化而 `ip_` 不变 | TC-B1-20 | 落点: `apps/pc/src/main/library/identity.ts`（待建） |
| S-36 | `getThumb(path)` 首次调用抽一帧写 `cache/thumbs/<mat_>.jpg`，`resource` 下不写任何图片 | TC-B1-21 | 落点: `apps/pc/src/main/media/thumbnails.ts`（待建） |
| S-37 | 缓存命中直接返回已有文件，不重新调 ffmpeg，`mtime` 不变；单图 > 200 KB 时按质量降档重出 | TC-B1-22 | 落点: `apps/pc/src/main/media/thumbnails.ts`（待建） |
| S-38 | 扫描与对账都不调用缩略图生成；`thumbs` 目录只在请求时增长 | TC-B1-23 | 落点: `apps/pc/src/main/media/thumbnails.ts`（待建） |
| S-39 | `meta.json` 含 `schemaVersion` / `dataVersion` / `hash` / `updatedAt` / `producedBy` 五字段 | TC-B2-01 | 落点: `apps/pc/src/main/library/shards.ts`（待建） |
| S-40 | 分片内容哈希变化时 `dataVersion+1`；内容未变时版本与字节都不变 | TC-B2-02 | 落点: `apps/pc/src/main/library/shards.ts`（待建） |
| S-41 | 单分片序列化后超 8 MB 时按 `id` 首字符切成 16 个桶文件 | TC-B2-03 | 落点: `apps/pc/src/main/library/shards.ts`（待建） |
| S-42 | 分片写入用临时文件 + `fsync` + 原子改名；失败保留旧文件与旧 `dataVersion` | TC-B2-04 | 落点: `apps/pc/src/main/library/shards.ts`（待建） |
| S-43 | 分片顶层六键（`ip_node` / `ip_edge` / `cast_pair` / `tag` / `material` / `material_binding`），字段 snake_case，整片重写 | TC-B2-05 | 落点: `apps/pc/src/main/library/shards.ts`（待建） |
| S-44 | `deleteFiles(paths)` 按「删磁盘文件 → 删绑定与索引 → 重生成分片」顺序执行，任一步失败即停并回报 | TC-B2-06 | 落点: `apps/pc/src/main/library/storage.ts`（待建） |
| S-45 | 删除失败路径进 `failures` 数组返回给页面，页面可对同一批重试 | TC-B2-07 | 落点: `apps/pc/src/main/library/storage.ts`（待建） |
| S-46 | `removeFromIndex(paths)` 只删索引与绑定、不动磁盘；两个动作的按钮文案与确认文案必须不同 | TC-B2-08 | 落点: `apps/pc/src/main/library/storage.ts`（待建） |
| S-47 | `library.db` 不建 `library_delete_event` 之类事件表；删除的影响只体现在文件、索引、分片三处 | TC-B2-09 | 落点: `apps/pc/src/main/db/migrations/library.ts`（待建） |
| S-48 | `getStorageSummary()` 的 `reclaimableBytes` 只累加 `library_file` 里已入库物料，不含缓存与 `.part` | TC-B2-10 | 落点: `apps/pc/src/main/library/storage.ts`（待建） |
| S-49 | `parseRange(header, size)` 返回闭区间；合法区间回 206 且 `Content-Range` 精确到该区间，body 长度等于区间长度 | TC-B2-11 | 落点: `apps/pc/src/main/server/file-range.ts`（待建） |
| S-50 | 起止越界或 `start > end` 回 416，并带 `Content-Range: bytes */<size>`，不返回文件内容 | TC-B2-12 | 落点: `apps/pc/src/main/server/file-range.ts`（待建） |
| S-51 | 无 `Range` 时回 200 全量并带 `Accept-Ranges: bytes`；无凭据或凭据无效回 401 | TC-B2-13 | 落点: `apps/pc/src/main/server/routes/media.ts`（待建） |
| S-52 | `bytes=-N` 取末尾 N 字节、`bytes=N-` 取到文件尾，两者都回 206 且区间正确 | TC-B2-14 | 落点: `apps/pc/src/main/server/file-range.ts`（待建） |
| S-53 | 请求路径经 `resolve()` 后必须仍在资源根内，`../`、绝对路径、URL 编码穿越一律 403 | TC-B2-15 | 落点: `apps/pc/src/main/server/routes/media.ts`（待建） |
| S-54 | 概览渲染四张统计卡（作品 / 文件 / 已用 / 待确认），数字为 0 时照常显示不置灰 | TC-B3-01 | 落点: `apps/pc/src/renderer/pages/overview/`（待建） |
| S-55 | 最近入库只取 `probe_state='ok'` 的物料，按 `updated_at` 倒序取 10 条 | TC-B3-02 | 落点: `apps/pc/src/renderer/pages/overview/`（待建） |
| S-56 | 未配置目录时概览只渲染整页引导，隐去统计与右栏，不出现「0 个作品」 | TC-B3-03 | 落点: `apps/pc/src/renderer/pages/overview/`（待建） |
| S-57 | 每个块独立请求与独立错误态：统计失败不影响最近入库，反之亦然 | TC-B3-04 | 落点: `apps/pc/src/renderer/pages/overview/overview.js`（待建） |
| S-58 | 资源页汇总条三组数字来自服务；chip 显示分类条数；视图切换清勾选、保留搜索词 | TC-B3-05 | 落点: `apps/pc/src/renderer/pages/library/`（待建） |
| S-59 | 抽屉宽 420px，头图主操作是「打开所在目录」，全页不出现播放按钮 | TC-B3-06 | 落点: `apps/pc/src/renderer/pages/library/library.js`（待建） |
| S-60 | 删除确认文案含数量、合计字节、「会同时删除磁盘文件」、不可撤销四项 | TC-B3-07 | 落点: `apps/pc/src/renderer/pages/library/library.js`（待建） |
| S-61 | 空库文案与目录丢失文案是两句不同的话；目录丢失时顶部有 danger 提示条 | TC-B3-08 | 落点: `apps/pc/src/renderer/pages/library/library.js`（待建） |
| S-62 | 勾选条显示「已选 N 项 · 合计 X」，翻页清空；双击行只开抽屉；`Esc` 先清选择再关抽屉 | TC-B3-09 | 落点: `apps/pc/src/renderer/pages/library/library.js`（待建） |
| S-63 | 登录成功响应后渲染层跳 `../overview/index.html`，不依赖内存标记决定去向 | TC-B3-10 | 落点: `apps/pc/src/renderer/pages/login/login.js`（已存在） |
| S-64 | `overview.js` 启动先查会话，无有效会话即 `location.replace('../login/index.html')` | TC-B3-11 | 落点: `apps/pc/src/renderer/pages/overview/overview.js`（待建） |
| S-65 | 页面刷新后仍能进概览：登录态以 `GET /api/auth/session` 的服务端判定为准，不读 `dataset.loggedIn` | TC-B3-12 | 落点: `apps/pc/src/main/server/routes/pc-login.ts`（已存在） |
| S-66 | 启动落地页按「四步已完成 + 存在有效会话」判定：都满足直接 `loadFile` 概览，否则按 P2 规则落 login / onboarding | TC-B3-13 | 落点: `apps/pc/src/main/index.ts`（已存在） |

## 3 技术方案

### 3.1 接口

**HTTP（主进程 Fastify，前缀 `/api`，除 health 外都要凭据）**

| 方法 路径 | 入参 | 返回 | 依据 |
|---|---|---|---|
| `GET /api/config` | — | `{settings, resourceRoot, configVersion}` | F-P3-02 |
| `PUT /api/config` | `PCSettings` 子集 | `{settings, configVersion}`；校验失败 400 带原因 | F-P3-02 |
| `POST /api/config/resource-root` | `{path}` | `{ok}` / 409 `E_NO_RESOURCE` / 403 `E_READONLY` | F-P3-02 |
| `GET /api/library/summary` | — | `StorageSummaryVM` | F-P3-10 |
| `GET /api/library/files` | `keyword`、`kind`、`view`、`sort`、`page`、`pageSize` | `ListBlock<StorageRowVM>` + 分类计数 | F-P3-13 |
| `GET /api/library/ip/:id` | — | `LibraryIpDetailVM` | F-P3-13 |
| `GET /api/library/thumb` | `path` | `image/jpeg`（无则现生成） | F-P3-08 |
| `POST /api/library/delete` | `{paths[]}` | `{deleted[], failures[]}` | F-P3-10 |
| `POST /api/library/remove-from-index` | `{paths[]}` | `{removed[], failures[]}` | F-P3-10 |
| `POST /api/library/rebuild-shards` | `{type?}` | `{dataVersion}` | F-P3-09 |
| `GET /api/media/file` | `path`、`token`、`Range` 头 | 200 / 206 / 401 / 403 / 416 | F-P3-11 |

凭据载体：所有端点接受 `x-keeper-token: <token>` 头；`/api/media/file` 额外接受 `?token=`（系统播放器带不了自定义头）。

**模块函数（主进程内，签名级）**

```ts
// config
getSettings(): PCSettings
updateSettings(patch: Partial<PCSettings>): PCSettings        // 失败抛 AppError(E_READONLY|E_SPACE|E_INVALID)
getResourceRoot(): string                                     // 未设置抛 AppError(E_NO_RESOURCE)
getWhitelist(): readonly string[]                             // 六项，返回副本
regenerateConfig(): { configVersion: number; updatedAt: number }
onConfigChanged(cb: (e: ConfigChange) => void): () => void

// media
resolveFfprobe(): string | null
probe(filePath: string): Promise<ProbeResult>                 // 失败抛 ProbeError(reason)
enqueueProbe(ids: string[]): void
getThumb(relPath: string): Promise<string>                    // 返回缓存绝对路径

// library
scanAll(): Promise<{ scanned: number; pending: number }>
startWatcher(): () => void
reconcile(): Promise<{ added: number; missing: number }>
listFiles(q: LibraryQuery): ListBlock<StorageRowVM>
getIp(ipId: string): LibraryIpDetailVM
getStorageSummary(): StorageSummaryVM
deleteFiles(paths: string[]): Promise<DeleteResult>
removeFromIndex(paths: string[]): Promise<DeleteResult>
rebuildShards(type?: string): Promise<{ dataVersion: number }>
onLibraryChanged(cb: (e: LibraryChange) => void): () => void

// server
parseRange(header: string, size: number): { start: number; end: number } | 'unsatisfiable' | null
```

### 3.2 数据

**库与迁移**（Q-3 落地）

| 库 | 迁移链 | `TARGET_VERSION` | 版本表 |
|---|---|---|---|
| `user.db` | `db/migrations/user.ts` | 2（沿用 P2 的五表） | `meta`（P2 已在用，不动） |
| `library.db` | `db/migrations/library.ts` | 1 | `library_meta` |
| `sync.db` | `db/migrations/sync.ts` | 1（只建 `meta`，P4 填内容） | 无 |
| `crawler.db` | `db/migrations/crawler.ts` | 1（只建 `meta`，P5 填内容） | 无 |

`migrate.ts` 的 `DB_FILES` 改成 `{ file, chain, target }` 数组；`user_version` 是版本唯一真相，备份按 `storage-migration.md:35` 落 `backup/<db>-v<旧版本>-<时间戳>.db`，只留 3 份。

**`library.db` 四表**（照 `servcies/pc/library/index.md:137-179`，逐列不减）

```sql
CREATE TABLE IF NOT EXISTS library_file (
  id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, format TEXT NOT NULL,
  size_bytes INTEGER NOT NULL, mtime INTEGER NOT NULL, hash TEXT,
  probe_state TEXT NOT NULL DEFAULT 'pending', probe_json TEXT,
  state TEXT NOT NULL DEFAULT 'usable', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS library_ip (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, content_type TEXT, title TEXT NOT NULL,
  year INTEGER, shard TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS library_binding (
  material_id TEXT PRIMARY KEY, ip_id TEXT NOT NULL, role TEXT NOT NULL, ord INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS library_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
```

`library_meta` 的键：`schemaVersion`、`lastScanAt`、`dataVersion:<type>`。

**`config.json`**：`%USERPROFILE%\.video-keeper\config.json`，键集与 `PCSettings` 一致（`resourcePath` / `syncPort` / `maxLoginAttempts` / `lockoutMinutes` / `notifySync` / `notifyCrawl`）；写入留 `.bak`。

**分片**：`resource/ipinfo/data/<type>.json` + `meta.json`；`meta.json` 五字段；超 8 MB 时落 `ipinfo/data/<type>/<首字符>.json` 16 桶，`meta.json` 记录桶清单。

**缩略图缓存**：`%USERPROFILE%\.video-keeper\cache\thumbs\<mat_>.jpg`，不进 `resource`、不进分片、不进同步。

### 3.3 失败面

| 面 | 触发 | 行为 |
|---|---|---|
| 输入非法 | 根目录非绝对/不存在/只读/安装目录内/磁盘根/主目录本身 | 返回可区分原因；只读映射 `E_READONLY`(403)，未设置映射 `E_NO_RESOURCE`(409) |
| 输入非法 | `Range` 头语法错 | 按无 `Range` 处理回 200（HTTP 惯例），不报 5xx |
| 输入非法 | `Range` 起止越界 | 416 + `Content-Range: bytes */<size>` |
| 输入非法 | 媒体路径逃出资源根 | 403，记一条 warn，不泄露绝对路径 |
| 依赖缺失 | `ffprobe` 三级全找不到 | 全部物料 `probe_state='failed'`，只记一次告警；扫描照常完成 |
| 依赖缺失 | `ffmpeg` 缺失 | 缩略图请求返回 503 语义（路由回 503），列表与播放不受影响 |
| 并发 | 扫描与对账同时跑 | 单飞锁：后到者等待前一个完成，不并行写同一批行 |
| 并发 | 删除与分片生成同时跑 | 删除拿写锁；分片生成在锁内读快照，避免生成「已删条目」的分片 |
| 磁盘不足 | 分片或配置写入失败 | 保留旧文件与旧版本号，返回 `E_SPACE`，不写半成品 |
| 回滚 | 迁移中途失败 | 回滚事务并用备份恢复，库进入只读并提示；`library.db` 可整库删除重建（P3 无真实数据） |
| 回滚 | 页面渲染块失败 | 单块错误态 + 重试，不整页白屏 |

## 4 验收判据

| 批次 | 命令 | 期望 |
|---|---|---|
| B0 | `pnpm check` | 末行 `check 全部通过` |
| B0 | `node -e "…PRAGMA table_info(library_file)…"` 分别打 `library.db` 与 `user.db` | `library.db` 有四表；`user.db` 查不到 `library_file` |
| B0 | `tools/bin/win-x64/ffprobe.exe -version` | 首行含版本号 |
| B0 | `Select-String -Path .gitignore -Pattern 'tools/bin'` | 1 条命中 |
| B1 | `pnpm --filter @keeper/pc test`（含 `TC-B1-*`） | 全绿；打桩计数证明缓存命中只调 1 次 |
| B1 | 万级脚本造 10,000 个 1 KB 占位 + 20 个真实样本后查库 | `library_file` 计数 = 10,020；耗时在日志里 |
| B2 | `curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/api/media/file?path=<样本>&token=<token>"` | 首行 `206`，`Content-Range: bytes 0-1023/<size>` |
| B2 | 同上，`Range: bytes=<size>-` / 完全不带 `Range` / 完全不带 `token` | `416` / `200` + `Accept-Ranges: bytes` / `401` |
| B3 | 人工对照 `ui/pc/pages/overview/preview.html` 与 `.../library/preview.html` | 逐区打勾通过；两卡降级文案正确 |
| B3 | 人工：登录 → 概览；直接开 `overview/index.html`；重启 | 落概览 / 回登录 / 仍落概览 |
| 交付 | `pnpm check` | 末行 `check 全部通过` |

### 4.1 check 使用点表（命令 / 节点 / 出处）

| 命令 | 节点 | 出处 |
|---|---|---|
| `pnpm --filter @keeper/pc test`，exit 0 | 每次提交 / 批出口 | 本 spec §4；testcase §4 各条「判据」 |
| `pnpm check`，末行 `check 全部通过` | 批出口 / 交付 | 仓库根 `package.json` 的 `check` 脚本（五段：typecheck/gen-dirty/gen/gen-diff/test） |
| `curl -s -D - -o NUL -H "Range: …" "…/api/media/file?…"`，退出码 0 且首行 `206`（或 `416` / `200` / `401`） | B2 出口 | PRD §5.2 V-13 |
| `tools/bin/win-x64/ffprobe.exe -version`，exit 0 且首行含版本号 | B0 出口 | PRD §5.2 V-4 |
| `node -e "…PRAGMA table_info…"` 对 `library.db` / `user.db` | B0 出口 | PRD §5.2 V-1 |
| `Select-String -Path .gitignore -Pattern 'tools/bin'` → 1 命中 | B0 出口 | PRD §5.2 V-4；`architecture.md:239` |

> **应有档**（只读，机推）：本仓无 `check:signature` 与应有档机推脚本（与 P2 同口径），本节三列由人工维护；交付签名行按技能 SKILL.md 验证节手工回填。

## 5 修订记录

| 日期 | 版本 | 改了什么 | 原因 / 来源 |
|---|---|---|---|
| 2026-12-23 | 初稿 | 建立 R 承接表（68 行）、S 条款表（66 行）、技术方案与 check 使用点表 | PRD 定稿 + testcase 66 TC |
| 2026-12-23 | 初稿修订 1 | 裁决 testcase 问题项 1/2/3/5/6：改 Q-4 样本为 1 KB 占位、V-2 纳入白名单、V-13 加凭据、V-14 明确两卡降级、Q-3 定版本表命名 | testcase §6.3；PRD 同步回改 |
| 2026-12-23 | 初稿修订 2 | 问题项 4/7 在 spec 内定：Range 落 `apps/pc/src/main/server/{file-range,routes/media}.ts`；登录跳转定为「服务端会话判定 + `location.href`」 | 本 spec §1、§3.1 |
