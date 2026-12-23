# P3 资源库与本地播放 — 测试用例（testcase）

> **设计档**：全量（PRD §5.1 的 14 个功能点 F-P3-01..F-P3-14 逐个展开，不做抽样，不留空档）
> **N=3**：每个功能点至少派生 3 条用例，按「正例 / 负例（失败面）/ 边界」三向展开；F 级实际条数 3–7 条，逐条列在 §5.1 覆盖账。
> **编写者**：senior-sdet
> **独立性声明**：本席未参与 P3 PRD 起草，也未参与 Q-1..Q-6 的六项裁定；本文件只依 `docs/prds/20261223205731-p3-library-local-playback/index.md`（已定稿）逐条折用例，只记录测试设计与判据，不改 PRD、不改上游设计稿、不裁决 PRD 与设计稿之间的口径分歧（发现的分歧记进 §6 问题项）。
> **被测件**：仓库 `d:\Seed\video-keeper` 的 P3 交付面——`apps/pc`（四库分链迁移、配置服务、资源库扫描/监听/探测/身份/绑定/分片/删除、Range 端点、概览页、资源管理页、登录后跳转）、`tools/bin`（`fetch-ffprobe.ps1` 与 `.gitignore` 条目）
> **依据件**：`docs/prds/20261223205731-p3-library-local-playback/index.md`（已定稿，唯一需求源）；口径只读参考 `docs/prds/20261220220000_Begin/` 下的 `servcies/pc/config/index.md`、`servcies/pc/library/index.md`、`ui/pc/pages/{overview,library}/index.md`、`types/pc/{index,pages}.md`、`types/file.md`、`types/ui.md`、`core/pc/index.md`、`architecture.md`（`:219-240`、`:325-341`）、`storage-migration.md`
> **执行环境**：Windows 10/11 + PowerShell 5（部分命令给出 PowerShell 7 兼容写法）；Node 24.x（`node --test` 直跑 TS，靠 Node 类型擦除）；pnpm 12.6.0；Electron 44.4.5；数据根 `%USERPROFILE%\.video-keeper\`；服务在主进程内 Fastify，开发端口 `7311`（`apps/pc/src/main/index.ts:41`「port: 7311,」）；测试入口 `pnpm --filter @keeper/pc test`（`apps/pc/package.json:18`「"test": "node --test"」）

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| 测试命令 | PC 侧统一 `pnpm --filter @keeper/pc test`（脚本体为 `node --test`） | 来自 `apps/pc/package.json:18`「"test": "node --test"」；判据里的「末行 = 0」指该命令的 `$LASTEXITCODE` |
| 测试名带 TC ID | 每条自动化用例要求在测试名内包含本文件 ID（如 `TC-B1-03`），实跑后 `pnpm --filter @keeper/pc test 2>&1 \| Select-String 'TC-B1-03'` 命中 ≥ 1 | 否则门禁只证明「没报错」，不证明「这条跑了」 |
| 服务地址 | 本文件所有 HTTP 模板用 `http://127.0.0.1:7311`；若实现端口不同，按同义替换，判据语义不变 | 端口取自 `apps/pc/src/main/index.ts:41`「port: 7311,」 |
| 媒体端点 | 播放入口按 Q-1 裁为「HTTP Range 端点 + 系统默认播放器」：端点约定名 `GET /api/media/file?path=<相对 resource 的路径>`；**全文不出现「页面里有 `<video>` 标签」这类正断言**，只有在 TC-B3-09 里出现「DOM 内不应存在 `<video>`」的反向断言 | Q-1；PRD `index.md:250`「PC 播放走 HTTP Range 端点 + 系统默认播放器」 |
| Range 模板 | `curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/api/media/file?path=<样本相对路径>&token=<token>"`；越界用 `-H "Range: bytes=<size>-"`；无 Range 用同一 URL 去掉 `-H`；不带 token 用同一 URL 去掉 `&token=` | 四态判据见 V-13（PRD `index.md:218`「接受 `x-keeper-token` 头或 `?token=` 查询参数（系统播放器只能用后者）……`206` + `Content-Range: bytes 0-1023/<size>`……完全不带 token → `401`」） |
| 库路径 | 四库固定为 `%USERPROFILE%\.video-keeper\{user,sync,library,crawler}.db`；dev 可用 `KEEPER_DATA_DIR` 改根 | 取自 `apps/pc/src/main/db/paths.ts:5`「export const DB_FILES = ['user.db', 'sync.db', 'library.db', 'crawler.db'] as const」与 `:8`「env.KEEPER_DATA_DIR ?? join(homedir(), '.video-keeper')」 |
| 读库模板 | `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\library.db');console.log(d.prepare('PRAGMA user_version').get().user_version)"` | 全文件复用这一形态，换 SQL 即可；`node:sqlite` 是既定选型（PRD `index.md:245`「本地库 `node:sqlite`，零原生编译」） |
| 时间类判据 | 一律「注入时钟 + 单测」，不靠真等（30 秒合并窗口、每小时对账、探测超时都走注入） | 真等只出现在人工项里，并写明等待时长 |
| 万级样本 | 造 10,000 个 **1 KB 占位** `.mp4`（非 0 字节）+ 20 个真实样本 → 断言 `library_file` 行数 = 10,020；**耗时只记日志，不做时间断言** | Q-4；PRD `index.md:253`「造 10,000 个 1 KB 占位 `.mp4`（非 0 字节）+ 20 个真实样本，断言库行数 10,020；耗时只记日志不断言」 |
| 缩略图落点 | `%USERPROFILE%\.video-keeper\cache\thumbs\`；`resource` 下不出现图片 | Q-6；PRD `index.md:255`「缓存进 `%USERPROFILE%\.video-keeper\cache\thumbs\`」 |
| 人工项的写法 | 每条人工判据写明「谁看、看什么、留什么证据」，并点名对照的预览文件 `docs/prds/20261220220000_Begin/ui/pc/pages/overview/preview.html` 或 `.../library/preview.html` | 见各条第 5 要素 |
| 判据来源标注 | 每条用例标「直引」或「派生」：直引 = PRD 明文可机判（V 判据或 F 描述原话，或 PRD 已裁的 Q-1..Q-6）；派生 = PRD 未写细节，由本席按 PRD 意图补的可机判形态，需开发确认 | 同 P2 范式 |
| 仓库现状基线（不得假设已有代码） | 渲染层只有 `login`、`onboarding` 两页；登录成功只置 `document.body.dataset.loggedIn`，无跳转；`tools/bin` 目录不存在、`.gitignore` 无该条目；`migrate.ts` 一份链跑四库；`schema-v2.ts` 只有账号五表；PC 侧 56 用例全绿 | 见下表逐条锚点 |
| 术语 | 见附录 A | 中文解释非空 |

仓库现状基线（逐条锚点，本席已读原文核实）：

| # | 事实 | 锚 |
|---|---|---|
| 1 | 渲染层页面目录只有 `login`、`onboarding` | `apps/pc/src/renderer/pages/`（Glob 结果：`onboarding/onboarding.js`、`onboarding/index.html`、`login/login.js`、`login/index.html`） |
| 2 | 登录成功只置标记、不导航 | `apps/pc/src/renderer/pages/login/login.js:29`「document.body.dataset.loggedIn = '1'」 |
| 3 | 页面选择由主进程 `loadFile` 决定，只有两页 | `apps/pc/src/main/index.ts:55`「const page = db && getProgress(db).completed ? 'login' : 'onboarding'」 |
| 4 | 一份迁移链跑四库，目标版本单值 | `apps/pc/src/main/db/migrate.ts:13`「const TARGET_VERSION = 2」、`:25`「for (const file of DB_FILES) {」 |
| 5 | 版本表现状叫 `meta`（Q-3 已裁：`user.db` 沿用 `meta`，`library.db` 改建 `library_meta`） | `apps/pc/src/main/db/migrate.ts:8`「CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);」；PRD `index.md:252`「`library.db` 建 `library_meta`，`user.db` 沿用 P2 的 `meta`」 |
| 6 | 已有库只有账号五表 | `apps/pc/src/main/db/schema-v2.ts:2`「CREATE TABLE IF NOT EXISTS accounts (」 |
| 7 | 根目录校验六条全返回 `null`，无码区分 | `apps/pc/src/main/onboarding/resource-root.ts:5`「export function validateResourceRoot(p: string): { ok: true } \| null {」 |
| 8 | `.gitignore` 13 行，无 `tools/bin`、无 `*.db` | `.gitignore:1-13`（末行 `*.apk`） |
| 9 | 测试入口是 `node --test` | `apps/pc/package.json:18`「"test": "node --test"」 |
| 10 | 现状 56 用例全绿 | PRD `index.md:86`「PC 56 用例全绿」 |

---

## 1 R 表（需求点 → PRD 依据锚）

> 每条 R 给三段式锚：**F 编号 + V 编号 + PRD 小节**，再补一条设计源 `path:line`（附该行原文子串）。依据锚 ≥ 2 项且来自 ≥ 2 个不同文件。

| R 编号 | 需求点 | PRD 依据锚（F + V + 小节 + 设计源） |
|---|---|---|
| R-01 | 四个库各自一份迁移链、各自 `TARGET_VERSION`；`user.db` 里不出现 `library_*` 表 | F-P3-01；V-1；§0 Q-3；`storage-migration.md:28`「每个库只认自己的版本号，不共享一个全局版本」 |
| R-02 | `library.db` 建 `library_file` / `library_ip` / `library_binding` / `library_meta` 四表且列齐（含 `probe_state` / `state` / `shard` / `ord`） | F-P3-01；V-1；§4 B0；`library/index.md:137`「CREATE TABLE library_file (」 |
| R-03 | 迁移幂等（连启两次结构不变）；四库 `user_version` 各自递进；迁移前备份最多留 3 份 | F-P3-01；V-1；§4 B0 回滚列；`storage-migration.md:35`「迁移前把对应库复制到」 |
| R-04 | 库版本高于程序支持时拒绝打开并提示升级，不读高版本表、不写入 | F-P3-01；V-1；§4 B0 回滚；`storage-migration.md:36`「程序拒绝打开该库并提示」 |
| R-05 | `library.db` 建 `library_meta` 并含 `schemaVersion` / `lastScanAt` / `dataVersion:{type}` 三个键；`user.db` 保留 P2 的 `meta`（`onboarding/progress.ts` 占用），不建 `auth_meta` 等同义表 | F-P3-01；V-1；§0 Q-3；`library/index.md:175`「CREATE TABLE library_meta (」；PRD `index.md:252`「`library.db` 建 `library_meta`，`user.db` 沿用 P2 的 `meta`」 |
| R-06 | `PCSettings` 六键读写；写入走「临时文件 → `fsync` → 原子替换」，保留 `config.json.bak` | F-P3-02；V-3；§1.1；`config/index.md:28`「临时文件 → `fsync` → 原子替换；保留 `config.json.bak` 上一次可用版本」 |
| R-07 | 根目录六条校验逐条拦，且错误可区分（不共用一句提示） | F-P3-02；V-2；§1.1；`config/index.md:74`「绝对路径、存在、可写、不在安装目录内、不是磁盘根、不是用户主目录本身」 |
| R-08 | 未设置目录 `getResourceRoot()` 抛 `E_NO_RESOURCE`（HTTP 409）；只读返回 `E_READONLY`（403） | F-P3-02；V-2；§1.1；`config/index.md:19`「未设置时返回 `E_NO_RESOURCE`」 |
| R-09 | 未知键保留不删；类型不符回退默认值并记一条告警，不静默改写文件 | F-P3-02；V-3；§1.1；`config/index.md:30`「回退默认值并记一条告警，不静默改写文件」 |
| R-10 | `config.json` 损坏用 `.bak` 恢复；`.bak` 也坏则用默认值并提示，不阻塞启动 | F-P3-02；V-3；§1.1；`config/index.md:100`「用 `.bak` 恢复；再失败用默认值并提示」 |
| R-11 | 白名单六项一处定义，资源库与同步读同一份常量，且不可编辑 | F-P3-02；V-2；§3.3；`config/index.md:78`「两处都读本服务的同一份常量，不各写一遍」 |
| R-12 | 配置写入成功才广播 `onConfigChanged`；失败保留旧值 | F-P3-02；V-3；§2 目标 1；`config/index.md:85`「校验失败不写入、保留旧值并记告警」 |
| R-13 | `tools/bin/fetch-ffprobe.ps1` 下载固定版本并校验 SHA-256；产物可执行且 `-version` 有输出 | F-P3-03；V-4；§0 Q-2；`architecture.md:240`「用 `tools/bin/fetch-ffprobe.ps1` 下载固定版本并校验 SHA-256」 |
| R-14 | 拉取脚本失败即非 0 退出，且不留半个文件 | F-P3-03；V-4；§6 风险；PRD `index.md:231`「脚本失败即报错退出，不留半个文件」 |
| R-15 | 解析顺序 `KEEPER_FFPROBE` > `tools/bin/win-x64/` > `PATH` | F-P3-03；V-4；§0 Q-2；`architecture.md:227`「开发：`tools/bin/win-x64/`；打包：`resources/bin/`」 |
| R-16 | 三级全缺时全部物料 `probe_state=failed` 且有提示，扫描不阻塞、进程不崩 | F-P3-03；V-4；§6 风险；`library/index.md:238`「全部物料 `probe_state=failed`」 |
| R-17 | `.gitignore` 覆盖 `tools/bin`，二进制不入仓库 | F-P3-03；V-4；§1.5；`architecture.md:239`「`.gitignore` 至少覆盖」 |
| R-18 | 启动时对 `media/{video,audio,subtitles}` 全量扫描，候选先落 `pending` | F-P3-04；V-5；§1.2；`library/index.md:48`「启动时一次；之后每小时对账一次」 |
| R-19 | 万级：10,000 个 1 KB 占位 `.mp4`（非 0 字节）+ 20 个真实样本 → `library_file` 行数 10,020；耗时只记日志 | F-P3-04；V-5；§0 Q-4；PRD `index.md:210`「10,000 个 1 KB 占位 `.mp4`（非 0 字节）+ 20 个真实样本 → `SELECT COUNT(*) FROM library_file` = 10,020」 |
| R-20 | 忽略 `.part` / `.conflict-*` / 隐藏文件 / `ipinfo/` 下文件等，不误收 | F-P3-04；V-6；§1.2；`library/index.md:50`「`.part`、`.conflict-*`、隐藏文件、`ipinfo/` 自身、临时目录」 |
| R-21 | 候选判定 = 扩展名白名单 + 大小 > 0；0 字节不入库、不做内容嗅探 | F-P3-04；V-6；§1.2；`library/index.md:51`「扩展名白名单 + 大小 > 0；不靠内容嗅探决定是否入库」 |
| R-22 | 未配置 `resource` 目录时不扫描，返回 `E_NO_RESOURCE` | F-P3-04；V-6；§6 风险；`library/index.md:19`「**没有 resource 目录就不扫描**」 |
| R-23 | 格式枚举映射齐全（视频 8 / 音频 6 / 字幕歌词 5）；未知编码保留原串并标 `unsupported` | F-P3-04；V-6；§1.2；`types/file.md:9`「type videoType = "MP4" \| "AVI" \| "MOV" \| "MKV" \| "WebM" \| "3GP" \| "FLV" \| "MPEG"」 |
| R-24 | 监听 `media/` 三子目录，30 秒合并窗口内多次变更合并为一次处理 | F-P3-05；V-7；§1.2；`library/index.md:49`「30 秒合并窗口后再处理」 |
| R-25 | 每小时对账补漏；watcher 静默失效不告警不崩溃，靠对账自愈 | F-P3-05；V-7；§6 风险；`library/index.md:57`「靠每小时对账自愈」 |
| R-26 | 磁盘上找不到的文件标 `state=missing`，不自动删行 | F-P3-05；V-7；§6 风险；PRD `index.md:234`「对账时把找不到的标 `state=missing`，不自动删行」 |
| R-27 | 探测并发 2；≥ 4 GB 单列队列，不阻塞小文件 | F-P3-05；V-7；§3.3；`library/index.md:52`「探测并发 2；大文件（≥ 4 GB）单列队列，不阻塞小文件」 |
| R-28 | 探测归一覆盖容器/时长/码率/编码/分辨率/帧率/HDR/音轨/字幕轨 | F-P3-06；V-8；§2 目标 3；`library/index.md:65`「`color_transfer`（`smpte2084` / `arib-std-b67`）」 |
| R-29 | 坏文件 `probe_state=failed` + 原因、`probe_json` 空；同批其余 `ok`；可单条重试 | F-P3-06；V-8；§1.2；`library/index.md:73`「`probe_state=failed` + 原因；不写分片，不算删除」 |
| R-30 | 探测缓存键 `path + size + mtime`，三者不变不重探（打桩计数 = 1） | F-P3-06；V-8；§1.2；`library/index.md:70`「**探测缓存键**：`path + size + mtime`；三者不变不重探」 |
| R-31 | `size` 或 `mtime` 变即重探 | F-P3-06；V-8；§1.2；`library/index.md:54`「修改（size 或 mtime 变）」 |
| R-32 | 内嵌音轨不单独建物料（进 `tracks`）；只有外挂音轨文件才建 `kind=audio` / `role=track` | F-P3-06；V-8；§1.2；`library/index.md:72`「**内嵌音轨不建 `material`**」 |
| R-33 | `ip_` = hash(kind + 规范化标题 + 年份 + 季集号)，同输入稳定；规范化不做拼音翻译 | F-P3-07；V-9；§1.2；`library/index.md:41`「去空格、全角转半角、统一大小写；**不做拼音或翻译**」 |
| R-34 | 外挂字幕与同目录视频同名或同前缀才自动绑 `role=subtitle`，`lang` 从后缀取 | F-P3-07；V-9；§1.2；`library/index.md:82`「与同目录视频**同名或同前缀**才自动绑定」 |
| R-35 | 找不到可绑 IP 的物料标 `orphan` 且不下发分片 | F-P3-07；V-9；§1.2；`library/index.md:85`「找不到可绑 IP 时保留、标 `orphan`，不下发」 |
| R-36 | `.lrc` 歌词绑同目录音频，`role=lyric` | F-P3-07；V-9；§1.2；`library/index.md:83`「`.lrc` 绑同目录音频，`role=lyric`」 |
| R-37 | 语言后缀取不到标 `und`；同语言重名字幕保留 `srt`，另一条标 `rejected` 但文件不删 | F-P3-07；V-9；§1.2；`library/index.md:90`「默认选 `srt`，另一条标 `rejected` 但文件不删」 |
| R-38 | `mat_` = hash(相对 `resource` 路径)；改名或移动 = 旧删新增 | F-P3-07；V-9；§1.2；`library/index.md:42`「改名或移动目录 = 删除旧物料 + 新增物料」 |
| R-39 | 打开详情抽屉时按需抽一帧，落 `%USERPROFILE%\.video-keeper\cache\thumbs\`，不进 `resource` | F-P3-08；V-10；§0 Q-6；PRD `index.md:255`「缓存进 `%USERPROFILE%\.video-keeper\cache\thumbs\`，不进 `resource`」 |
| R-40 | 再次打开命中缓存：`mtime` 不变，文件 < 200 KB | F-P3-08；V-10；§0 Q-6；PRD `index.md:215`「再次打开 mtime 不变」 |
| R-41 | 不做批量预热：扫描结束 `thumbs` 目录不增文件、无批量 `ffmpeg` 截帧 | F-P3-08；V-10；§2 非目标；PRD `index.md:127`「不做批量缩略图预热、不做海报墙」 |
| R-42 | `ipinfo/data/meta.json` 含 `schemaVersion` / `dataVersion` / `hash` / `updatedAt` / `producedBy` | F-P3-09；V-11；§1.3；`library/index.md:100`「分片头带 `producedBy`（本机 `deviceId`）、`updatedAt`、`hash`」 |
| R-43 | 内容变一次 `dataVersion+1`；同版本绝不换内容 | F-P3-09；V-11；§1.3；`library/index.md:98`「内容变一次 `dataVersion+1`；同版本绝不换内容」 |
| R-44 | 单分片超 8 MB 按 `id` 首字符分 16 桶 | F-P3-09；V-11；§1.3；`library/index.md:97`「按 `id` 首字符分 16 桶」 |
| R-45 | 分片原子写，失败保留旧分片与旧 `dataVersion` | F-P3-09；V-11；§6 风险；`library/index.md:99`「临时文件 → `fsync` → 原子改名；失败保留旧分片」 |
| R-46 | 分片字段 snake_case 且与手机表同构（六个顶层键）；整片写，不做条目级增量 | F-P3-09；V-11；§1.3；`library/index.md:104`「分片是**整片写**，不做条目级增量」 |
| R-47 | 存储汇总 = 已用 / 磁盘总量 / 可释放；可释放只算已入库物料（不含缓存与 `.part`） | F-P3-10；V-12；§1.3；`library/index.md:123`「只算已入库物料，不含缓存与 `.part`」 |
| R-48 | `deleteFiles` 顺序：删磁盘文件 → 删绑定与索引 → 重生成分片 | F-P3-10；V-12；§0 Q-5；`library/index.md:87`「删磁盘文件 → 删绑定与索引 → 重生成分片」 |
| R-49 | 删除失败不静默：失败路径进失败列表且可重试 | F-P3-10；V-12；§6 风险；`ui/pc/pages/library/index.md:161`「删除失败不静默：失败的路径进失败列表，可在同一页看到并重试」 |
| R-50 | 「从库中移除」只删索引不删文件，与「删除文件」文案不同 | F-P3-10；V-12；§1.4；`ui/pc/pages/library/index.md:124`「「从库中移除」只删索引不删文件」 |
| R-51 | P3 不建删除事件表（库内无 `library_delete_event`），事件由 P4 按 manifest 差异推导 | F-P3-10；V-12；§0 Q-5；`library/index.md:87`「删除事件不在本服务发出，由同步服务按 manifest 差异推导」 |
| R-52 | 带 `Range` 回 206 且 `Content-Range` 精确到请求区间 | F-P3-11；V-13；§2 目标 7；`architecture.md:337`「Range 206（否则拖进度条永远回 200 全量）」 |
| R-53 | 越界 `Range` 回 416，不返回全量 body | F-P3-11；V-13；§5.2 V-13；PRD `index.md:218`「`bytes=<size>-` → `416`」 |
| R-54 | 无 `Range` 回 200 且带 `Accept-Ranges: bytes` | F-P3-11；V-13；§5.2 V-13；PRD `index.md:218`「无 `Range` → `200` + `Accept-Ranges: bytes`」 |
| R-55 | suffix range（`bytes=-N`）与开放式（`bytes=N-`）解析正确 | F-P3-11；V-13；§2 目标 7；PRD `index.md:119`「带 `Range` 回 206 与精确字节区间」 |
| R-56 | 请求路径限定在 `resource` 白名单内；`../`、绝对路径、URL 编码穿越均被拒（派生） | F-P3-11；V-13；§2 非目标；`architecture.md:336`「本地 API token 守卫」 |
| R-57 | 概览四张统计卡（作品 / 文件 / 已用 / 待确认）；0 不置灰不隐藏；分类计数只在悬停 | F-P3-12；V-14；§1.4；`overview/index.md:53`「数字为 0 时不置灰、不隐藏，保持四张卡结构稳定」 |
| R-58 | 最近入库只含已探测成功物料、按更新时间倒序、最多 10 条 | F-P3-12；V-14；§1.4；`overview/index.md:65`「只展示**已探测成功**的物料」 |
| R-59 | 未配置目录时整页引导、隐去统计与右栏，不显示「0 个作品」 | F-P3-12；V-14；§5.2 V-14；`overview/index.md:109`「未配置目录 \| 整页引导，隐去统计与右栏」 |
| R-60 | 一块失败不拖垮整页（统计失败不拦最近入库） | F-P3-12；V-14；§6 风险；`overview/index.md:116`「一块失败不影响其它块」 |
| R-61 | 汇总条三组数字 + 类型 chip 带条数 + 按作品 / 按文件切换 | F-P3-13；V-15；§1.4；`ui/pc/pages/library/index.md:66`「类型 chip \| 全部 / 视频 / 音频 / 字幕 / 歌词，带条数」 |
| R-62 | 抽屉宽 420px；头图主操作「打开所在目录」，没有播放键 | F-P3-13；V-15；§1.4；`ui/pc/pages/library/index.md:118`「主操作是「打开所在目录」，没有播放键」 |
| R-63 | 删除确认文案含数量、合计字节、「会同时删除磁盘文件」、不可撤销 | F-P3-13；V-15；§8；`ui/pc/pages/library/index.md:159`「确认文案必须写：数量、合计字节、**会同时删除磁盘文件**、不可撤销」 |
| R-64 | 空库与目录丢失文案不同；未配置目录不显示「0 个作品」 | F-P3-13；V-15；§7；`ui/pc/pages/library/index.md:139`「目录丢失与「空库」文案必须不同」 |
| R-65 | 勾选条「已选 N 项 · 合计 X」、跨页不保留；双击开抽屉不预览；`Esc` 顺序 | F-P3-13；V-15；§9；`ui/pc/pages/library/index.md:106`「跨页不保留选择」 |
| R-66 | 登录成功后落到概览页；已登录启动默认落概览 | F-P3-14；V-16；§2 目标 8；`overview/index.md:11`「侧栏第一项「概览」；启动后默认落在这里」 |
| R-67 | 未登录直接打开 `overview/index.html` 时回到登录页 | F-P3-14；V-16；§5.2 V-16；`types/pc/pages.md:68`「interface PcOverviewPageData {」 |
| R-68 | 登录态判定不依赖渲染进程内存标记（现只置 `dataset.loggedIn`），刷新与重启后仍成立 | F-P3-14；V-16；§1.5；`apps/pc/src/renderer/pages/login/login.js:29`「document.body.dataset.loggedIn = '1'」 |

---

## 2 V 覆盖表（验收项 → 折成的 R）

| V | 折成的 R |
|---|---|
| V-1 | R-01、R-02、R-03、R-04、R-05 |
| V-2 | R-07、R-08、R-11 |
| V-3 | R-06、R-09、R-10、R-12 |
| V-4 | R-13、R-14、R-15、R-16、R-17 |
| V-5 | R-18、R-19 |
| V-6 | R-20、R-21、R-22、R-23 |
| V-7 | R-24、R-25、R-26、R-27 |
| V-8 | R-28、R-29、R-30、R-31、R-32 |
| V-9 | R-33、R-34、R-35、R-36、R-37、R-38 |
| V-10 | R-39、R-40、R-41 |
| V-11 | R-42、R-43、R-44、R-45、R-46 |
| V-12 | R-47、R-48、R-49、R-50、R-51 |
| V-13 | R-52、R-53、R-54、R-55、R-56 |
| V-14 | R-57、R-58、R-59、R-60 |
| V-15 | R-61、R-62、R-63、R-64、R-65 |
| V-16 | R-66、R-67、R-68 |

覆盖完整性：V-1..V-16 共 16 行，无缺项（对照 PRD `index.md:206-221` 的 16 条 V）；68 个 R 全部至少被一行 V 收口，无幽灵行、无游离 R。R-11（白名单）由 V-2 收口：Q-3 之后 PRD 的 V-2 已扩为「根目录六条校验逐条拦，白名单固定……`getWhitelist()` 恒为六项且不可写」（PRD `index.md:207`），白名单不再缺判据。

---

## 3 用例总览

| TC | R | F | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|---|
| TC-B0-01 | R-01 | F-P3-01 | B0 | 正例 | 直引 |
| TC-B0-02 | R-02、R-05 | F-P3-01 | B0 | 正例 | 直引 |
| TC-B0-03 | R-03 | F-P3-01 | B0 | 边界 | 派生 |
| TC-B0-04 | R-04 | F-P3-01 | B0 | 负例 | 派生 |
| TC-B0-05 | R-06 | F-P3-02 | B0 | 正例 | 直引 |
| TC-B0-06 | R-11 | F-P3-02 | B0 | 正例 | 直引 |
| TC-B0-07 | R-07 | F-P3-02 | B0 | 负例 | 直引 |
| TC-B0-08 | R-08 | F-P3-02 | B0 | 负例 | 直引 |
| TC-B0-09 | R-09 | F-P3-02 | B0 | 边界 | 直引 |
| TC-B0-10 | R-10、R-12 | F-P3-02 | B0 | 边界 | 直引 |
| TC-B0-11 | R-13 | F-P3-03 | B0 | 正例 | 直引 |
| TC-B0-12 | R-14 | F-P3-03 | B0 | 负例 | 直引 |
| TC-B0-13 | R-15 | F-P3-03 | B0 | 正例 | 直引 |
| TC-B0-14 | R-16 | F-P3-03 | B0 | 负例 | 直引 |
| TC-B0-15 | R-17 | F-P3-03 | B0 | 边界 | 直引 |
| TC-B1-01 | R-18 | F-P3-04 | B1 | 正例 | 直引 |
| TC-B1-02 | R-19 | F-P3-04 | B1 | 正例 | 直引 |
| TC-B1-03 | R-20 | F-P3-04 | B1 | 负例 | 直引 |
| TC-B1-04 | R-21 | F-P3-04 | B1 | 负例 | 直引 |
| TC-B1-05 | R-22 | F-P3-04 | B1 | 边界 | 直引 |
| TC-B1-06 | R-23 | F-P3-04 | B1 | 边界 | 直引 |
| TC-B1-07 | R-24 | F-P3-05 | B1 | 正例 | 直引 |
| TC-B1-08 | R-25 | F-P3-05 | B1 | 正例 | 直引 |
| TC-B1-09 | R-26 | F-P3-05 | B1 | 边界 | 直引 |
| TC-B1-10 | R-27 | F-P3-05 | B1 | 负例 | 直引 |
| TC-B1-11 | R-28 | F-P3-06 | B1 | 正例 | 直引 |
| TC-B1-12 | R-29 | F-P3-06 | B1 | 负例 | 直引 |
| TC-B1-13 | R-30 | F-P3-06 | B1 | 正例 | 直引 |
| TC-B1-14 | R-31 | F-P3-06 | B1 | 边界 | 派生 |
| TC-B1-15 | R-32 | F-P3-06 | B1 | 负例 | 派生 |
| TC-B1-16 | R-33 | F-P3-07 | B1 | 正例 | 直引 |
| TC-B1-17 | R-34、R-36 | F-P3-07 | B1 | 正例 | 直引 |
| TC-B1-18 | R-35 | F-P3-07 | B1 | 负例 | 直引 |
| TC-B1-19 | R-37 | F-P3-07 | B1 | 边界 | 派生 |
| TC-B1-20 | R-38 | F-P3-07 | B1 | 边界 | 派生 |
| TC-B1-21 | R-39 | F-P3-08 | B1 | 正例 | 直引 |
| TC-B1-22 | R-40 | F-P3-08 | B1 | 边界 | 直引 |
| TC-B1-23 | R-41 | F-P3-08 | B1 | 负例 | 直引 |
| TC-B2-01 | R-42 | F-P3-09 | B2 | 正例 | 直引 |
| TC-B2-02 | R-43 | F-P3-09 | B2 | 正例 | 直引 |
| TC-B2-03 | R-44 | F-P3-09 | B2 | 边界 | 直引 |
| TC-B2-04 | R-45 | F-P3-09 | B2 | 负例 | 直引 |
| TC-B2-05 | R-46 | F-P3-09 | B2 | 负例 | 派生 |
| TC-B2-06 | R-48 | F-P3-10 | B2 | 正例 | 直引 |
| TC-B2-07 | R-49 | F-P3-10 | B2 | 负例 | 直引 |
| TC-B2-08 | R-50 | F-P3-10 | B2 | 边界 | 派生 |
| TC-B2-09 | R-51 | F-P3-10 | B2 | 负例 | 直引 |
| TC-B2-10 | R-47 | F-P3-10 | B2 | 正例 | 直引 |
| TC-B2-11 | R-52 | F-P3-11 | B2 | 正例 | 直引 |
| TC-B2-12 | R-53 | F-P3-11 | B2 | 负例 | 直引 |
| TC-B2-13 | R-54 | F-P3-11 | B2 | 正例 | 直引 |
| TC-B2-14 | R-55 | F-P3-11 | B2 | 边界 | 派生 |
| TC-B2-15 | R-56 | F-P3-11 | B2 | 负例 | 派生 |
| TC-B3-01 | R-57 | F-P3-12 | B3 | 正例 | 直引 |
| TC-B3-02 | R-58 | F-P3-12 | B3 | 正例 | 直引 |
| TC-B3-03 | R-59 | F-P3-12 | B3 | 负例 | 直引 |
| TC-B3-04 | R-60 | F-P3-12 | B3 | 边界 | 直引 |
| TC-B3-05 | R-61 | F-P3-13 | B3 | 正例 | 直引 |
| TC-B3-06 | R-62 | F-P3-13 | B3 | 正例 | 直引 |
| TC-B3-07 | R-63 | F-P3-13 | B3 | 负例 | 直引 |
| TC-B3-08 | R-64 | F-P3-13 | B3 | 边界 | 直引 |
| TC-B3-09 | R-65 | F-P3-13 | B3 | 负例 | 直引 |
| TC-B3-10 | R-66 | F-P3-14 | B3 | 正例 | 直引 |
| TC-B3-11 | R-67 | F-P3-14 | B3 | 负例 | 直引 |
| TC-B3-12 | R-68 | F-P3-14 | B3 | 负例 | 派生 |
| TC-B3-13 | R-66 | F-P3-14 | B3 | 边界 | 派生 |

---

## 4 用例明细

### TC-B0-01 四库分链：`library.db` 有资源表、`user.db` 查不到 `library_file`

- 覆盖：R-01
- 批次：B0｜类型：正例｜判据来源：直引（§0 Q-3；V-1「单测断言 `PRAGMA table_info(library_file)` 在 `library.db` 有、`user.db` 无」）
- 前置：仓库现状是「一份链跑四库」——`migrate.ts:13`「const TARGET_VERSION = 2」+ `migrate.ts:25`「for (const file of DB_FILES) {」，`paths.ts:5` 列出四库文件名；服务未运行；先把四库复制到 `%TEMP%\p3-db-bak\` 作回滚点。
- 步骤：
  1. `New-Item -ItemType Directory -Force "$env:TEMP\p3-db-bak" | Out-Null; Get-ChildItem "$env:USERPROFILE\.video-keeper\*.db" | Copy-Item -Destination "$env:TEMP\p3-db-bak"`
  2. `pnpm dev` 启动，等窗口出现后托盘退出，记 `$LASTEXITCODE`
  3. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\library.db');console.log(d.prepare(\"SELECT name FROM sqlite_master WHERE type='table'\").all().map(r=>r.name).join(','))"`
  4. 同命令把库换成 `user.db`，再跑一次
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-01'`
- 预期：资源表只长在 `library.db`；`user.db` 不被污染；同名单测也跑过。
- 判据：
  - 步骤 2 末行 = `0`（迁移不报错）
  - 步骤 3 输出的逗号分列里同时出现 `library_file`、`library_ip`、`library_binding`（`library/index.md:137`「CREATE TABLE library_file (」、`:154`、`:166`）
  - 步骤 4 输出**不含** `library_file` / `library_ip` / `library_binding`（Q-3 的钉死断言；PRD `index.md:252`「四个库各自一份迁移链」）
  - 步骤 5 命中 ≥ `1`
  - 若步骤 4 仍出现 `library_file`，判失败（串库；Q-3 已裁为每库独立链，PRD `index.md:252`）

### TC-B0-02 `library.db` 四表列齐与 `library_meta` 键

- 覆盖：R-02、R-05
- 批次：B0｜类型：正例｜判据来源：直引（V-1 的 `PRAGMA table_info` 判据；`library/index.md:137-178` 表结构）
- 前置：TC-B0-01 通过，`library.db` 已建出资源表；版本表名已由 Q-3 定死：`library.db` 建 `library_meta`，`user.db` 保留 P2 的 `meta`（PRD `index.md:252`「`library.db` 建 `library_meta`，`user.db` 沿用 P2 的 `meta`」），因此本条按 `library_meta` 直接判，不再放宽。
- 步骤：
  1. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\library.db');console.log(d.prepare('PRAGMA table_info(library_file)').all().map(c=>c.name).join(','))"`
  2. 同法取 `PRAGMA table_info(library_binding)`、`PRAGMA table_info(library_ip)`、`PRAGMA table_info(library_meta)`
  3. 查版本表内容：`SELECT key,value FROM library_meta`
  4. 反查 `user.db`：`node -e "...const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare(\"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('meta','auth_meta','library_meta')\").all().map(r=>r.name).join(','))"`
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-02'`
- 预期：四表列与设计稿一致，`library_meta` 已有 `schemaVersion` 行；`user.db` 里只有 P2 的 `meta`。
- 判据：
  - 步骤 1 输出含 `id`、`path`、`kind`、`format`、`size_bytes`、`mtime`、`probe_state`、`probe_json`、`state`、`created_at`、`updated_at`（`library/index.md:137-150`）
  - 步骤 2 的 `library_binding` 含 `material_id`、`ip_id`、`role`、`ord`（`:166-171`）；`library_ip` 含 `shard`（`:160`）；`library_meta` 含 `key`、`value`（`:175-178`）——表名是 `library_meta`，不是 `meta`
  - 步骤 3 至少一行 `key = 'schemaVersion'`，且存在 `lastScanAt` 与至少一个 `dataVersion:<type>` 键（`library/index.md:176`「schemaVersion \| lastScanAt \| dataVersion:{type}」）
  - 步骤 4 输出 = `meta`（只这一张），既不含 `auth_meta` 也不含 `library_meta`（Q-3：`user.db` 沿用 P2 的 `meta`，不建同义表）
  - 步骤 5 命中 ≥ `1`

### TC-B0-03 迁移幂等、四库版本各自递进、迁移前备份最多 3 份

- 覆盖：R-03
- 批次：B0｜类型：边界｜判据来源：派生（V-1 只给「四库 `PRAGMA user_version` 可各自独立递增」；连启两次结构不变与备份轮转由 `storage-migration.md:35`「迁移前把对应库复制到」+ `:57` 验收清单推得）
- 前置：TC-B0-01 通过；已知要动的是 `migrate.ts` 的单链结构。
- 步骤：
  1. 记一次基线：`node -e "...console.log(d.prepare('PRAGMA user_version').get().user_version, d.prepare('PRAGMA table_info(library_file)').all().length)"`（对四库各跑一次）
  2. `pnpm dev` 再启动并退出（第二次），记末行
  3. 复取步骤 1 的两值
  4. 手工把 `library.db` 的 `user_version` 改回比目标小 1（`PRAGMA user_version = <n-1>`），只动这一个库，再启动一次
  5. `Get-ChildItem "$env:USERPROFILE\.video-keeper\backup" -ErrorAction SilentlyContinue`
- 预期：结构不抖；只让 library 需要升级时不牵动 user/sync/crawler；备份按份数轮转。
- 判据：
  - 步骤 2 末行 = `0`；步骤 1 与步骤 3 的四库 `user_version` 各自相同，`library_file` 列数相同
  - 步骤 4 之后 `library.db` 版本回到目标值，其余三库版本**不变**（`storage-migration.md:28`「每个库只认自己的版本号」）
  - 步骤 5 若目录存在，备份文件数 ≤ `3`，命名形如 `<db>-v<旧版本>-<时间戳>.db`（`storage-migration.md:35`）
  - 若第二步就让四库版本一起跳，判「仍是单链打四库」= 失败

### TC-B0-04 高版本库拒绝打开，不写入、不静默降级

- 覆盖：R-04
- 批次：B0｜类型：负例｜判据来源：派生（PRD §4 B0 只写「删 `library.db` 重建」的回滚；「高版本拒绝打开」来自 `storage-migration.md:36`「程序拒绝打开该库并提示」）
- 前置：TC-B0-03 通过；已备份 `library.db`。
- 步骤：
  1. `node -e "...d.exec('PRAGMA user_version = 99')"`（对 `library.db`）
  2. 记文件 mtime 与 size
  3. `pnpm dev` 启动
  4. 看窗口与日志；再取 mtime 与 size
  5. 复原：用 `%TEMP%\p3-db-bak` 的副本覆盖（由执行人执行）
- 预期：拒绝打开并给升级提示，不改库。
- 判据：
  - 步骤 3 后应用不进入正常主界面（或进入只读安全模式），日志含「升级」类字样（`storage-migration.md:36`）
  - 步骤 4 的 mtime 与 size 与步骤 2 相同（未写入）
  - 步骤 4 不得出现「自动降级成功」类行为（`storage-migration.md:36`「绝不尝试读高版本表」）

### TC-B0-05 `PCSettings` 六键读写、原子写、`.bak` 保留

- 覆盖：R-06
- 批次：B0｜类型：正例｜判据来源：直引（V-3「单测：写坏 `config.json` 后用 `.bak` 恢复」的前半；§1.1 六键与原子写）
- 前置：`config.json` 当前为合法 JSON；服务可起。
- 步骤：
  1. 单测（测试名含 `TC-B0-05`）：依次 `updateSettings({resourcePath,syncPort,maxLoginAttempts,lockoutMinutes,notifySync,notifyCrawl})` 并逐个读回
  2. 用 `fs` 打桩记录写路径调用顺序，断言出现「写临时文件 → fsync → rename 到 config.json」
  3. `Get-ChildItem "$env:USERPROFILE\.video-keeper\config.json*"`
  4. `Get-Content "$env:USERPROFILE\.video-keeper\config.json" -Raw | ConvertFrom-Json | Select-Object resourcePath,syncPort,maxLoginAttempts,lockoutMinutes,notifySync,notifyCrawl`
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-05'`
- 预期：六键写读一致；落盘是原子的；`.bak` 保存上一版。
- 判据：
  - 步骤 1 六键读回值 = 写入值；键名与 `config/index.md:27`「`resourcePath`、`syncPort`、`maxLoginAttempts`、`lockoutMinutes`、`notifySync`、`notifyCrawl`」逐字一致
  - 步骤 2 断言 rename 的目标是 `config.json`，中间产物文件名 ≠ `config.json`（`config/index.md:28`）
  - 步骤 3 同时存在 `config.json` 与 `config.json.bak`；`.bak` 内容 = 上一次写入前的版本
  - 步骤 5 命中 ≥ `1`

### TC-B0-06 白名单六项单一源、不可编辑

- 覆盖：R-11
- 批次：B0｜类型：正例｜判据来源：直引（§3.3「白名单常量一处定义，资源库与同步都读它」；§1.1 白名单固定不可编辑）
- 前置：`resources` 常量尚未抽出（现状无该模块）。
- 步骤：
  1. 单测（测试名含 `TC-B0-06`）：断言 `getWhitelist()` 返回集合
  2. `Select-String -Path .\apps\pc\src\**\*.ts -Pattern "'media'","`media`" -SimpleMatch | Select-Object Path,LineNumber`
  3. `Select-String -Path .\apps\pc\src -Recurse -Pattern 'updateWhitelist','setWhitelist' -SimpleMatch`
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-06'`
- 预期：白名单只有一处定义，没有编辑入口。
- 判据：
  - 步骤 1 返回集合 = `media/video`、`media/audio`、`media/subtitles`、`ipinfo/images`、`ipinfo/data`、`config`（`config/index.md:72`「`media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`」）
  - 步骤 2 命中的文件数 = `1`（`config/index.md:78`「两处都读本服务的同一份常量，不各写一遍」）
  - 步骤 3 命中数 = `0`（白名单不可编辑）
  - 步骤 4 命中 ≥ `1`

### TC-B0-07 根目录六条校验逐条被拦且错误可区分

- 覆盖：R-07
- 批次：B0｜类型：负例｜判据来源：直引（V-2「相对路径 / 不存在 / 只读 / 安装目录内 / 磁盘根 / 主目录本身，六例各返回对应错误码」）
- 前置：现状 `resource-root.ts:5-16` 六条全部 `return null`，无码区分——本条在未改造前必然红，这是预期。
- 步骤：
  1. 准备六输入：`KeeperMedia`（相对路径）、`D:\NoSuchDir-9527`（不存在）、一个 `icacls` 去掉写权限的目录（只读）、安装目录内路径（如 `%LOCALAPPDATA%\Programs\keeper\media`）、`D:\`（磁盘根）、`$env:USERPROFILE`（主目录本身）
  2. 单测（测试名含 `TC-B0-07`）逐个调 `validateResourceRoot`，记录返回的 `code`/`message`
  3. 六次之后读 `config.json` 的 `resourcePath`
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-07'`
- 预期：六条全拦，且原因可区分。
- 判据：
  - 六例全部返回拒绝（`ok !== true`），无一放行（V-2）
  - 六例的 `code` 或 `message` 至少能区分三类：不存在 / 不可写 / 位置不允许（`config/index.md:74` 六条口径）；六条同一句话判失败
  - 步骤 3 的 `resourcePath` 仍为空/未改（校验失败不写入，`config/index.md:85`）
  - 步骤 4 命中 ≥ `1`

### TC-B0-08 未设置目录：`E_NO_RESOURCE` 409 + 整页引导

- 覆盖：R-08
- 批次：B0｜类型：负例｜判据来源：直引（V-2「未设置时 `getResourceRoot()` 抛 `E_NO_RESOURCE`」；§1.1 错误码 409）
- 前置：`config.json` 里 `resourcePath` 为空；服务已起（`pnpm dev`）。
- 步骤：
  1. 单测（测试名含 `TC-B0-08`）：`getResourceRoot()` 应抛 `E_NO_RESOURCE`
  2. `curl.exe -s -o "$env:TEMP\p3-nores.json" -w "%{http_code}" http://127.0.0.1:7311/api/library/stats`
  3. `Get-Content "$env:TEMP\p3-nores.json"`
  4. 人工（执行人：QA）：打开概览页，看是否整页引导、统计与右栏是否隐去；截图存 `TC-B0-08-overview.png`；对照 `docs/prds/20261220220000_Begin/ui/pc/pages/overview/preview.html`
- 预期：服务层给码，界面给引导，不给假数据。
- 判据：
  - 步骤 1 抛出的码 = `E_NO_RESOURCE`（`config/index.md:19`「未设置时返回 `E_NO_RESOURCE`」）
  - 步骤 2 末行 = `409`（PRD `index.md:38`「`E_NO_RESOURCE` \| 409 \| PC 配置 / 资源库」）
  - 步骤 3 响应体含 `E_NO_RESOURCE` 且不含任何统计数字
  - 步骤 4 人工：统计卡与右栏不可见，出现「选择目录 / 新建目录」（`overview/index.md:109`）；截图文件名含 `TC-B0-08`

### TC-B0-09 未知键保留、类型不符回退默认值并告警

- 覆盖：R-09
- 批次：B0｜类型：边界｜判据来源：直引（V-3「未知键写入后仍在；类型不符回退默认值并留一条告警」）
- 前置：TC-B0-05 通过；已备份 `config.json`。
- 步骤：
  1. 手工把 `config.json` 改成：加一个未知键 `"futureKey": 1`，并把 `"maxLoginAttempts"` 写成字符串 `"5"`
  2. `pnpm dev` 启动
  3. `Get-Content "$env:USERPROFILE\.video-keeper\config.json" -Raw`
  4. 读服务内存里的 settings（单测或设置接口）
  5. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'futureKey','maxLoginAttempts','type','类型'`
- 预期：多出来的键不被抹掉，坏值被纠正，且留痕。
- 判据：
  - 步骤 3 输出仍含 `futureKey`（`config/index.md:29`「保留不删，向前兼容」）
  - 步骤 4 的 `maxLoginAttempts` 是数字且 = 默认值（`config/index.md:30`「回退默认值并记一条告警」）
  - 步骤 5 命中 ≥ `1`（有一条告警）
  - 应用能正常启动（不因多一个键拒绝启动，`config/index.md:29`）

### TC-B0-10 `config.json` 损坏的两级回退 + 只在写成功后广播

- 覆盖：R-10、R-12
- 批次：B0｜类型：边界｜判据来源：直引（V-3「写坏 `config.json` 后用 `.bak` 恢复」；§1.1 损坏用 `.bak`、再失败用默认值；§2 目标 1「写成功才触发 `onConfigChanged`」）
- 前置：TC-B0-05 通过（存在合法 `.bak`）。
- 步骤：
  1. 把 `config.json` 写成 `{`（非法 JSON）
  2. 启动，读 settings 与 `config.json`
  3. 再把 `config.json.bak` 也写成 `{`，启动，读 settings
  4. 单测（测试名含 `TC-B0-10`）：让 `updateSettings` 校验失败的调用来一次，断言 `onConfigChanged` 未被触发；再让一次成功的调用，断言被触发一次
- 预期：两级回退都能起，广播只在成功后。
- 判据：
  - 步骤 2 的 settings 值 = `.bak` 里的那版值；`config.json` 被修复为合法 JSON（`config/index.md:100`）
  - 步骤 3 的 settings = 默认值，且有提示，进程仍起（`config/index.md:100`「不阻塞启动到无法设置」）
  - 步骤 4 失败写广播次数 = `0`、成功写广播次数 = `1`（`config/index.md:85`「校验失败不写入」、`:91`「变更广播」）

### TC-B0-11 `fetch-ffprobe.ps1` 下载、校验 SHA-256、产物可执行

- 覆盖：R-13
- 批次：B0｜类型：正例｜判据来源：直引（V-4「`tools/bin/win-x64/ffprobe.exe -version` 首行含版本号」；§0 Q-2）
- 前置：现状 `tools/bin` 不存在、`.gitignore` 无该条目（PRD `index.md:83`「目录缺失，`.gitignore` 也没有 `tools/bin` 条目」）；有外网。
- 步骤：
  1. `Select-String -Path .\tools\bin\fetch-ffprobe.ps1 -Pattern 'Get-FileHash','SHA256','-Algorithm'`
  2. `powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\bin\fetch-ffprobe.ps1; $LASTEXITCODE`
  3. `Test-Path .\tools\bin\win-x64\ffprobe.exe`
  4. `& .\tools\bin\win-x64\ffprobe.exe -version | Select-Object -First 1`
- 预期：脚本落地、校验过、二进制能报版本。
- 判据：
  - 步骤 1 命中 ≥ `1`（`architecture.md:240`「下载固定版本并校验 SHA-256」）
  - 步骤 2 末行 = `0`
  - 步骤 3 输出 `True`
  - 步骤 4 首行匹配 `^ffprobe version \d+\.\d+`（V-4「首行含版本号」）

### TC-B0-12 SHA-256 不匹配即失败退出，不留半个文件

- 覆盖：R-14
- 批次：B0｜类型：负例｜判据来源：直引（§6 风险「脚本失败即报错退出，不留半个文件」）
- 前置：TC-B0-11 通过；工作区干净（`git status --porcelain` 为空）。
- 步骤：
  1. 把脚本里的期望 SHA-256 改掉一位（只改本地文件）
  2. 删掉已下载的 `tools\bin\win-x64\ffprobe.exe`
  3. `powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\bin\fetch-ffprobe.ps1; $LASTEXITCODE`
  4. `Get-ChildItem .\tools\bin -Recurse | Select-Object Name,Length`
  5. 复原（由执行人执行）：`git restore tools/bin/fetch-ffprobe.ps1`
- 预期：校验失败即退出，目录干净。
- 判据：
  - 步骤 3 末行 ≠ `0`，输出含「SHA」「校验」类字样（PRD `index.md:231`「SHA-256 不匹配」）
  - 步骤 4 清单里没有 `ffprobe.exe`，也没有 `.part` / `.tmp` / `.download` 残留（同一条风险对策）
  - 步骤 5 后 `git status --porcelain` 为空

### TC-B0-13 解析顺序：`KEEPER_FFPROBE` > `tools/bin/win-x64/` > `PATH`

- 覆盖：R-15
- 批次：B0｜类型：正例｜判据来源：直引（§0 Q-2 的顺序；V-4「`KEEPER_FFPROBE` 指向别的路径时优先用它（单测）」）
- 前置：TC-B0-11 通过（`tools/bin/win-x64/ffprobe.exe` 存在）；单测可注入 `process.env`。
- 步骤：
  1. 单测（测试名含 `TC-B0-13`）例 A：造一个假的 `ffprobe.exe`（随便一个 exe 或打桩），设 `KEEPER_FFPROBE=<假路径>`，断言解析结果 = 假路径
  2. 例 B：删 `KEEPER_FFPROBE`，断言解析结果落在 `tools/bin/win-x64/`
  3. 例 C：把 `tools/bin` 临时改名，断言解析结果来自 `PATH`（或返回「未找到」）
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-13'`
- 预期：三级优先级严格，不出现「环境变量在但被忽略」。
- 判据：
  - 三例断言都成立，且判定顺序与 PRD `index.md:251`「解析顺序 `KEEPER_FFPROBE` > `tools/bin/win-x64/` > `PATH`」一致
  - 例 A 命中：`KEEPER_FFPROBE` 优先于 `tools/bin` 的同名文件（这是最容易做错的一档）
  - 步骤 4 命中 ≥ `1`

### TC-B0-14 三级全缺：全部 `failed`、有提示、扫描不阻塞、进程不崩

- 覆盖：R-16
- 批次：B0｜类型：负例｜判据来源：直引（V-4「三者都缺时 `probe_state=failed` 且提示不崩溃」）
- 前置：TC-B0-13 通过；`resource` 根已配且有 ≥ 3 个样本。
- 步骤：
  1. 单测（测试名含 `TC-B0-14`）里把三级解析都打桩成「未找到」（不改真实环境变量）
  2. 触发一次扫描
  3. 查 `library_file` 行数与 `probe_state` 分布
  4. 查日志里的提示
- 预期：探测全失败但索引照建，扫描照结束。
- 判据：
  - 步骤 2 不抛未捕获异常，扫描函数正常返回
  - 步骤 3 的 `library_file` 行数 = 样本数（扫描不被探测失败阻塞，`library/index.md:20`「探测失败不阻塞入库」），且该批 `probe_state` 全为 `failed`
  - 步骤 4 命中「安装」「指定路径」类提示（`library/index.md:238`「提示安装或指定路径」）

### TC-B0-15 `.gitignore` 覆盖 `tools/bin`，二进制不入仓库

- 覆盖：R-17
- 批次：B0｜类型：边界｜判据来源：直引（§1.5 现状「`.gitignore` 也没有 `tools/bin` 条目」；§0 Q-2）
- 前置：TC-B0-11 通过（二进制已下载到工作区）。
- 步骤：
  1. `Select-String -Path .\.gitignore -Pattern 'tools/bin' -SimpleMatch`
  2. `git check-ignore -v tools/bin/win-x64/ffprobe.exe`
  3. `git status --porcelain`
  4. `Get-Content .\.gitignore | Measure-Object -Line`
- 预期：忽略规则生效，工作区不出二进制。
- 判据：
  - 步骤 1 命中 ≥ `1`（`architecture.md:239`「`.gitignore` 至少覆盖」）
  - 步骤 2 有输出且指向 `.gitignore`
  - 步骤 3 输出里不出现 `tools/bin`（二进制未入暂存/未跟踪）
  - 步骤 4 行数 > 现状 `13`（现状 `.gitignore:1-13` 无该条目）

### TC-B1-01 启动全量扫描 `media/` 三子目录，候选先 `pending`

- 覆盖：R-18
- 批次：B1｜类型：正例｜判据来源：直引（§1.2「全量扫描：启动一次」；V-5 前半）
- 前置：`resourcePath` = `D:\KeeperMedia`（已建 `media\video`、`media\audio`、`media\subtitles`）；video 下放 3 个真实样本；`library_file` 行数记为 `$n0`。
- 步骤：
  1. `pnpm dev` 启动，等托盘图标稳定
  2. 立刻查一次：`node -e "...console.log(d.prepare('SELECT COUNT(*) c FROM library_file').get().c)"`
  3. 等探测队列清空（日志出现探查完成或 `probe_state` 全部非 `pending`），再查一次 `SELECT path,kind,probe_state FROM library_file`
  4. 查是否扫到 `ipinfo`：`...WHERE path LIKE 'ipinfo/%'`
- 预期：三个文件各一行，`pending` 先出、`ok` 后到，`ipinfo` 不被扫。
- 判据：
  - 步骤 2 计数 = `$n0 + 3`（候选先落库，不等探测，`library/index.md:56`「扫描只产出「候选物料」」）
  - 步骤 3 三行 `kind = video`、`probe_state = ok`；`path` 是相对 `resource` 的路径（不带 `D:\KeeperMedia\` 前缀）
  - 步骤 4 计数 = `0`（`library/index.md:50`「`ipinfo/` 自身」在忽略清单里）

### TC-B1-02 万级扫描：10,000 个 1 KB 占位 + 20 个真实样本 → 10,020 行

- 覆盖：R-19
- 批次：B1｜类型：正例｜判据来源：直引（§0 Q-4；V-5）
- 前置：TC-B1-01 通过；本机有 ≥ 2 GB 空闲磁盘；`D:\KeeperPerf` 不存在。
- 步骤（造样本，PowerShell 思路）：
  1. `$root='D:\KeeperPerf'; $v="$root\media\video"; New-Item -ItemType Directory -Force $v,"$root\media\audio","$root\media\subtitles" | Out-Null`
  2. `1..10000 | ForEach-Object { $p = "$v\hold-$_.mp4"; [IO.File]::WriteAllBytes($p, (New-Object byte[] 1024)) }`（1 KB 占位、**非 0 字节**；等价 Node 写法：`node -e "const fs=require('fs');for(let i=1;i<=10000;i++)fs.writeFileSync('D:/KeeperPerf/media/video/hold-'+i+'.mp4',Buffer.alloc(1024))"`）
  3. `Copy-Item D:\samples\*.mp4 $v -Force`（20 个真实小样本，命名 `real-01.mp4`..`real-20.mp4`，与 `hold-*` 不冲突）
  4. 把 `config.json` 的 `resourcePath` 改成 `D:\KeeperPerf`，启动扫描，等扫描结束（日志出现 `scan` 完成行）
  5. 断言：`node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\library.db');console.log(d.prepare('SELECT COUNT(*) c FROM library_file').get().c)"`
  6. 清理：`Remove-Item -Recurse -Force D:\KeeperPerf`，并把 `resourcePath` 改回
- 预期：一次扫完、计数一致、耗时只入日志。
- 判据：
  - 步骤 5 输出 = `10020`（PRD `index.md:210`「10,000 个 1 KB 占位 `.mp4`（非 0 字节）+ 20 个真实样本 → `SELECT COUNT(*) FROM library_file` = 10,020」）
  - 日志里能看到扫描耗时（字段名不限，含 `ms` 或 `elapsed` 即可），但**不做任何时间阈值断言**（PRD `index.md:253`「耗时只记日志不断言」）
  - 20 个真实样本的 `probe_state` 全为 `ok`（探测与扫描解耦，PRD `index.md:229`）；10,000 个 1 KB 占位文件按候选判定入库、`probe_state` 可为 `failed`（内容非法），但**行必须在**——这正是 Q-4 用 1 KB 而不是 0 字节的原因（PRD `index.md:20`「占位文件必须非 0 字节，否则与「大小 > 0 才入库」的候选判定互斥」）

### TC-B1-03 忽略规则不误收、不误伤

- 覆盖：R-20
- 批次：B1｜类型：负例｜判据来源：直引（V-6「`.part`、`.conflict-*`、`.` 开头、`ipinfo/` 下文件各放一份，`library_file` 不增行」）
- 前置：TC-B1-01 通过；`resourcePath` = `D:\KeeperMedia`；当前 `library_file` 行数记为 `$n0`。
- 步骤：
  1. 在 `media\video` 放：`a.mp4.part`、`b.mp4.conflict-20261223`、`.hidden.mp4`、`tmp-x.mp4`
  2. 在 `ipinfo\data` 放 `x.mp4`
  3. 在 `media\video` 再放一个正常样本 `normal-01.mp4`
  4. 触发一次扫描（重启或等对账）
  5. 查 `SELECT COUNT(*)` 与 `SELECT path FROM library_file`
- 预期：四个干扰项都不进库，正常样本进库。
- 判据：
  - `library_file` 行数 = `$n0 + 1`
  - `path` 集合里不出现 `a.mp4.part`、`b.mp4.conflict-20261223`、`.hidden.mp4`、`tmp-x.mp4`、`ipinfo/data/x.mp4`（`library/index.md:50` 五类忽略）
  - `normal-01.mp4` 在库内且 `probe_state = ok`（不误伤）
  - 临时目录这一类：若实现把 `tmp-` 前缀视为临时目录，允许忽略 `tmp-x.mp4` 与「不误伤」冲突时以忽略为准，但必须在日志里留下「按临时目录忽略」的原因

### TC-B1-04 0 字节文件不入库、不触发探测

- 覆盖：R-21
- 批次：B1｜类型：负例｜判据来源：直引（V-6「0 字节文件不入库」；§1.2 候选判定「大小 > 0」）
- 前置：TC-B1-01 通过；`library_file` 行数记为 `$n0`；探测调用打桩计数记为 `$p0`（有单测注入点）。
- 步骤：
  1. 在 `media\video` 放一个 0 字节文件 `empty.mp4`：`[IO.File]::WriteAllBytes("D:\KeeperMedia\media\video\empty.mp4", @())`
  2. 触发一次扫描
  3. 查：`SELECT COUNT(*) FROM library_file WHERE path='media/video/empty.mp4'`
  4. 查探测调用计数
- 预期：该文件既不进库，也不烧一次探测。
- 判据：
  - 步骤 3 输出 = `0`（`library/index.md:51`「扩展名白名单 + 大小 > 0」）
  - 步骤 4 计数 = `$p0`（没为 0 字节文件调 `ffprobe`）
  - `library_file` 总行数 = `$n0`
  - 本条与 TC-B1-02 不再互斥：Q-4 已把万级样本改成 1 KB 占位（非 0 字节），V-5 与 V-6 各管一侧，两条应同时绿（PRD `index.md:20`）

### TC-B1-05 未配置目录不扫描、不增长、返回 `E_NO_RESOURCE`

- 覆盖：R-22
- 批次：B1｜类型：边界｜判据来源：直引（§6 风险「未配置 resource 目录 \| 不扫描，返回 `E_NO_RESOURCE`」）
- 前置：TC-B1-01 通过；已备份 `config.json`。
- 步骤：
  1. 把 `config.json` 的 `resourcePath` 置空
  2. `pnpm dev` 启动
  3. 记 `library_file` 行数 `$n1`，等 60 秒再记 `$n2`
  4. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'readdir','walk','scan'`
  5. `curl.exe -s -o NUL -w "%{http_code}" http://127.0.0.1:7311/api/library/stats`
- 预期：一行不增，日志无遍历痕迹，接口给 409。
- 判据：
  - `$n1 = $n2`（不空跑，`library/index.md:19`「不设默认目录，也不空跑」）
  - 步骤 4 命中数 = `0`
  - 步骤 5 末行 = `409`（`library/index.md:236`「不扫描，返回 `E_NO_RESOURCE`」）
  - 恢复 `resourcePath` 后再扫一次能正常建索引（证明是「不扫」不是「扫坏了」）

### TC-B1-06 格式枚举边界：8 / 6 / 5 全收，未知扩展名不收，未知编码不猜

- 覆盖：R-23
- 批次：B1｜类型：边界｜判据来源：直引（§1.2「视频 8 种、音频 6 种、字幕/歌词 5 种」；`library/index.md:71`「未知值保留原串并标 `unsupported`」）
- 前置：TC-B1-01 通过；`library_file` 行数记为 `$n0`；能构造 19 个样本（真实或最小可探测文件）。
- 步骤：
  1. `media\video` 放 `v1.mp4`、`v2.avi`、`v3.mov`、`v4.mkv`、`v5.webm`、`v6.3gp`、`v7.flv`、`v8.mpeg`
  2. `media\audio` 放 `a1.wav`、`a2.aiff`、`a3.flac`、`a4.alac`、`a5.mp3`、`a6.aac`
  3. `media\subtitles` 放 `s1.srt`、`s2.sub`、`s3.lrc`、`s4.ssa`、`s5.ass`
  4. 再放一个 `x.xyz`（扩展名不在白名单）
  5. 扫描后 `SELECT format FROM library_file`
  6. 单测（测试名含 `TC-B1-06`）喂一份编码为 `hevc_custom` 的伪造 `ffprobe` 输出，断言归一结果
- 预期：19 个进库、`x.xyz` 不进；未知编码原样保留并标 `unsupported`。
- 判据：
  - `library_file` 行数 = `$n0 + 19`；`x.xyz` 不在库
  - 步骤 5 的 `format` 值全部落在 `types/file.md:9`（8 个视频）、`:14`（6 个音频）、`:21`（5 个字幕歌词）三处枚举内
  - 步骤 6 的归一结果保留原串且 `probe_state = unsupported`（`library/index.md:71`「未知值保留原串并标 `unsupported`，不猜」）

### TC-B1-07 30 秒合并窗口：5 次变更合并为 1 次处理

- 覆盖：R-24
- 批次：B1｜类型：正例｜判据来源：直引（V-7「30 秒窗口内同一文件 5 次变更事件合并为 1 次处理」）
- 前置：TC-B1-01 通过；watcher 与时钟都可注入（单测）。
- 步骤：
  1. 单测（测试名含 `TC-B1-07`）：注入假 watcher 与假时钟；在 T0、T0+3s、T0+6s、T0+9s、T0+12s 对同一文件发 5 次 change
  2. 把时钟推到 T0+45s
  3. 记探测被调用次数与处理次数
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B1-07'`
- 预期：只处理一次，且处理发生在最后一次事件之后 ≥ 30 秒。
- 判据：
  - 处理次数 = `1`（V-7；`library/index.md:49`「30 秒合并窗口后再处理」）
  - 处理时刻 ≥ 最后一次事件 + 30 秒
  - 5 次事件未丢失（最终该文件 `probe_state = ok`，不是停在 `pending`）
  - 步骤 4 命中 ≥ `1`

### TC-B1-08 每小时对账补漏，watcher 失效也不崩

- 覆盖：R-25
- 批次：B1｜类型：正例｜判据来源：直引（V-7「删掉 watcher 事件后跑一次对账，索引与磁盘一致」）
- 前置：TC-B1-07 通过；可注入时钟与「watcher 停用」开关。
- 步骤：
  1. 单测（测试名含 `TC-B1-08`）：停用 watcher，在磁盘上新增 `new-01.mp4`（不经事件）
  2. 把时钟推进 1 小时，触发对账
  3. 断言 `library_file` 出现该行
  4. 让 watcher 抛一次异常，断言进程未崩、无 error 级告警
- 预期：对账把漏的补上，watcher 病态不放大。
- 判据：
  - 步骤 3 该行存在且 `probe_state` 进入 `ok`
  - 步骤 4 进程存活，日志无 `error` 级「watcher 崩溃」字样（`library/index.md:57`「watcher 丢失…不告警，靠每小时对账自愈」）
  - 对账耗时写进日志（无阈值断言）

### TC-B1-09 磁盘文件被绕过应用删除 → 标 `missing`，不自动删行

- 覆盖：R-26
- 批次：B1｜类型：边界｜判据来源：直引（§6 风险「对账时把找不到的标 `state=missing`，不自动删行」）
- 前置：TC-B1-01 通过；库内有一个样本 `media/video/gone.mp4`。
- 步骤：
  1. `Remove-Item D:\KeeperMedia\media\video\gone.mp4`
  2. 触发对账（等 1 小时或手动 `rebuildIndex`/对账接口）
  3. `node -e "...console.log(JSON.stringify(d.prepare(\"SELECT path,state FROM library_file WHERE path='media/video/gone.mp4'\").get()))"`
  4. 打开资源管理页（人工或 DOM 断言）看状态列
- 预期：行还在、状态是缺失。
- 判据：
  - 步骤 3 输出里 `state = 'missing'`，且该行未被物理删除（PRD `index.md:234`）
  - 步骤 3 的 `probe_state` 保持原值，不被改成 `failed`（缺失不等于探测失败）
  - 步骤 4 该行状态列显示「缺失」（`ui/pc/pages/library/index.md:85`「`缺失`（索引有、磁盘无）」）
  - 资源页顶部出现 danger `NoticeVM`（`:132`）

### TC-B1-10 探测并发 ≤ 2，≥ 4 GB 走单列队列不阻塞小文件

- 覆盖：R-27
- 批次：B1｜类型：负例｜判据来源：直引（§3.3「探测并发 2，≥ 4 GB 单列队列」）
- 前置：TC-B1-01 通过；磁盘有 ≥ 5 GB 空闲；探测函数可打桩统计并发。
- 步骤：
  1. 造大文件：`fsutil file createnew D:\KeeperMedia\media\video\big.mp4 4402341478`（≈4.1 GB）
  2. 再放 20 个小样本 `small-01.mp4`..`small-20.mp4`
  3. 单测（测试名含 `TC-B1-10`）在探测入口打桩：进函数 +1、出函数 -1，记录峰值；同时记录每个文件的开始/结束时刻
  4. 触发扫描
- 预期：并发不超 2；大文件在独立队列，20 个小样本先探完。
- 判据：
  - 并发峰值 ≤ `2`（`library/index.md:52`「探测并发 2」）
  - 20 个小样本的 `probe_state = ok` 时刻均早于 `big.mp4` 的处理结束时刻（`library/index.md:52`「不阻塞小文件」）
  - `big.mp4` 若超时，标 `failed` 且不拖住队列；`library_file` 中其余行不受影响（`library/index.md:239`「单条标 `failed`，不拖住队列」）
  - 清理：`Remove-Item D:\KeeperMedia\media\video\big.mp4`

### TC-B1-11 探测归一：九类字段齐全

- 覆盖：R-28
- 批次：B1｜类型：正例｜判据来源：直引（V-8 前半；§2 目标 3 的字段清单）
- 前置：TC-B1-01 通过；有一个多音轨 + HDR 标签的样本（或一份固定 `ffprobe` 输出快照用于单测）。
- 步骤：
  1. 扫描该样本，等 `probe_state = ok`
  2. `node -e "...const r=d.prepare(\"SELECT probe_json FROM library_file WHERE path=?\").get('media/video/hdr-sample.mkv');console.log(r.probe_json)"`
  3. 单测（测试名含 `TC-B1-11`）对同一份快照断言字段路径
- 预期：一次探测把展示需要的字段都归一进 `probe_json`。
- 判据：
  - `probe_json` 可 `JSON.parse`，且含容器、时长、总码率、视频编码、分辨率、帧率、位深、HDR 标记、音轨数组、字幕轨数组（PRD `index.md:115` 的九类）
  - HDR 由 `color_transfer` 判定：`smpte2084` 或 `arib-std-b67` → HDR 为真（`library/index.md:65`）
  - 音轨数组每条含 `index`、`codec_name`、`channels`、`language`、`disposition.default`（`library/index.md:66`）
  - 内嵌字幕轨只进数组，不单独建物料行（`:67`「不单独建物料」）

### TC-B1-12 坏文件 `failed` 不拖累同批，可单条重试

- 覆盖：R-29
- 批次：B1｜类型：负例｜判据来源：直引（V-8「坏文件 `probe_state=failed` 且 `probe_json` 为空，同批其余 `ok`」）
- 前置：TC-B1-11 通过；同批放 1 个坏文件 + 3 个好样本。
- 步骤：
  1. `[IO.File]::WriteAllBytes("D:\KeeperMedia\media\video\bad.mp4", (New-Object byte[] 1024))`（随机 1 KB，非法容器）
  2. 触发扫描，等队列清空
  3. `SELECT path,probe_state,probe_json FROM library_file`
  4. 对该行触发「重试探测」（接口或抽屉按钮）
  5. 查失败原因字段
- 预期：坏的就坏在它自己身上。
- 判据：
  - `bad.mp4` 的 `probe_state = failed`，`probe_json` 为空（V-8；`library/index.md:73`）
  - 3 个好样本 `probe_state = ok`
  - `bad.mp4` 不写分片、不算删除：`ipinfo/data/*.json` 里不出现该 path，`library_file` 行仍在（`:73`「不写分片，不算删除」）
  - 步骤 4 后行仍在且失败原因为非空字符串；重试不改变其他行

### TC-B1-13 缓存命中：同一文件第二次扫描不调 `ffprobe`

- 覆盖：R-30
- 批次：B1｜类型：正例｜判据来源：直引（V-8「同一文件第二次扫描不调 `ffprobe`（打桩计数 = 1）」）
- 前置：TC-B1-11 通过；探测入口有打桩计数点。
- 步骤：
  1. 单测（测试名含 `TC-B1-13`）：清空计数，跑第一次扫描
  2. 不改文件（`path`、`size`、`mtime` 都不变），跑第二次扫描
  3. 读计数与两次的 `updated_at`
- 预期：第二次只读缓存。
- 判据：
  - 计数 = `1`（V-8；`library/index.md:70`「三者不变不重探」）
  - 第二次扫描后 `library_file` 行数不变、该行 `updated_at` 不被刷新
  - 若实现把缓存放内存（重启失效），允许第二次进程内扫描命中；跨重启重探不算失败，但要在 §7 建议里写明缓存持久化位置

### TC-B1-14 `size` 或 `mtime` 变即重探；只动 `atime` 不重探

- 覆盖：R-31
- 批次：B1｜类型：边界｜判据来源：派生（V-8 只给「不变不重探」；`library/index.md:54`「修改（size 或 mtime 变）」给了变更判据，本席补两侧各一例）
- 前置：TC-B1-13 通过；可用 `fs.utimesSync` 精调时间戳。
- 步骤：
  1. 单测（测试名含 `TC-B1-14`）例 A：把某样本 `mtime` +1 秒，重扫，断言计数 +1
  2. 例 B：把文件追加 1 字节（`size` 变），重扫，断言计数再 +1
  3. 例 C：只改 `atime`（`mtime` 与 `size` 不变），重扫，断言计数不变
- 预期：缓存键三要素里只忽略 `atime`。
- 判据：
  - 例 A、例 B 各让探测计数 +1（`library/index.md:54`）
  - 例 C 计数不变（缓存键只含 `path + size + mtime`，`library/index.md:70`）
  - 例 A 之后 `probe_json` 内容更新（不是只改 `updated_at`）

### TC-B1-15 内嵌音轨不建物料，外挂音轨才建 `kind=audio`

- 覆盖：R-32
- 批次：B1｜类型：负例｜判据来源：派生（`library/index.md:72`「内嵌音轨不建 `material`；只有外挂音轨文件才建 `kind=audio`、`role=track`」是明文，但 PRD 未把它折成 V 判据）
- 前置：TC-B1-11 通过；有一个 2 音轨的 `mkv` 与一个外挂 `track.mka`。
- 步骤：
  1. 放 `media\video\dual.mkv`（内嵌 2 条音轨）与 `media\audio\dual.track.mka`
  2. 扫描后 `SELECT path,kind FROM library_file WHERE path LIKE '%dual%'`
  3. `SELECT probe_json FROM library_file WHERE path='media/video/dual.mkv'`
  4. `SELECT material_id,ip_id,role FROM library_binding`
- 预期：视频只一行，音轨在 `tracks` 里；外挂音轨单独一行并绑。
- 判据：
  - 步骤 2 结果里 `dual.mkv` 只有 `1` 行、`kind = video`；`dual.track.mka` 有 `1` 行、`kind = audio`
  - 步骤 3 的 `tracks` 长度 = `2`（内嵌音轨不建物料，`library/index.md:72`）
  - 步骤 4 里 `dual.track.mka` 对应的 `role = track`；一条物料只绑一个 IP（`library/index.md:86`）

### TC-B1-16 `ip_` 稳定且有规范化：大小写/全角/空格不影响，拼音不参与

- 覆盖：R-33
- 批次：B1｜类型：正例｜判据来源：直引（V-9「同一 `kind + 标题 + 年份 + 季集号` 两次算出的 `ip_` 相同」）
- 前置：身份计算函数可被单测直接调用（若无导出，允许通过两次扫描同一文件间接断言，但需在用例里写明）。
- 步骤：
  1. 单测（测试名含 `TC-B1-16`）：`computeIpId({kind:'movie',title:'The Matrix',year:1999})` 跑两次，断言相等
  2. 再算 `' the  MATRIX '`、全角 `'ＴＨＥ　ＭＡＴＲＩＸ'`，断言与前两个相等
  3. 再算 `{kind:'episode',title:'The Matrix',year:1999,season:1,episode:1}` 与 `season:1,episode:2`，断言二者不同
  4. 算 `'矩阵'`，断言与前一组不同（不做翻译）
- 预期：同内容同 id，不同内容不同 id，不猜。
- 判据：
  - 步骤 1 两次结果相同（V-9；`library/index.md:37`）
  - 步骤 2 三个写法算出同一 id（`library/index.md:41`「去空格、全角转半角、统一大小写」）
  - 步骤 3 集号不同则 id 不同（id 含季集号）
  - 步骤 4 中文名与英文名 id 不同（`:41`「**不做拼音或翻译**」）

### TC-B1-17 字幕按同名/同前缀自动绑定，`.lrc` 绑音频

- 覆盖：R-34、R-36
- 批次：B1｜类型：正例｜判据来源：直引（V-9「`Movie.zh.srt` 绑到同目录 `Movie.mp4`」；§1.2 歌词口径）
- 前置：TC-B1-16 通过；`media\video\Movie.mp4` 已入库。
- 步骤：
  1. 放 `media\video\Movie.zh.srt`、`media\video\Movie.en.ass`、`media\audio\Song.mp3`、`media\subtitles\Song.lrc`
  2. 扫描后 `SELECT f.path, b.ip_id, b.role FROM library_file f LEFT JOIN library_binding b ON b.material_id=f.id`
  3. 对比 `Movie.mp4` 的 `ip_id` 与两条字幕的 `ip_id`
- 预期：字幕挂到视频 IP，歌词挂到音频 IP。
- 判据：
  - `Movie.zh.srt` 的 `role = subtitle` 且 `ip_id` 与 `Movie.mp4` 相同（`library/index.md:82`）
  - `Movie.en.ass` 同样绑定，语言字段分别为 `zh` / `en`（`:68`「文件名解析 `*.zh.srt` / `*.en.ass`」）
  - `Song.lrc` 的 `role = lyric`，`ip_id` 与 `Song.mp3` 相同（`:83`）
  - 两条字幕没有各自变成 `orphan`

### TC-B1-18 无主字幕标 `orphan` 且不进分片

- 覆盖：R-35
- 批次：B1｜类型：负例｜判据来源：直引（V-9「无主的标 `orphan` 且不进分片」）
- 前置：TC-B1-17 通过；分片重建可用。
- 步骤：
  1. 放 `media\subtitles\Orphan.zh.srt`（同名视频不存在）
  2. 扫描，再触发一次分片重建
  3. `SELECT f.path,f.state,b.material_id FROM library_file f LEFT JOIN library_binding b ON b.material_id=f.id WHERE f.path LIKE '%Orphan%'`
  4. `Select-String -Path D:\KeeperMedia\ipinfo\data\*.json -Pattern 'Orphan' -SimpleMatch`
- 预期：留着、标孤立、不下发。
- 判据：
  - 步骤 3 的 `state = orphan` 且 `material_id` 为空（`library/index.md:85`）
  - 步骤 4 命中数 = `0`（不下发分片）
  - 资源页该行状态列显示「孤立」，抽屉里出现「绑定到作品」下拉（`ui/pc/pages/library/index.md:120`）
  - 该行不被删除（`:85`「用户手动指定 IP 或删除」才动）

### TC-B1-19 语言后缀取不到标 `und`；同语言重名字幕保留 `srt`

- 覆盖：R-37
- 批次：B1｜类型：边界｜判据来源：派生（`library/index.md:89-90` 给了「解析失败不猜」与「重名保留 `srt`」两条明文，PRD 未折成 V 判据）
- 前置：TC-B1-17 通过；`media\video\Film.mp4` 已入库。
- 步骤：
  1. 放 `media\video\Film.sub`（无语言段）、`media\video\Film.zh.srt`、`media\video\Film.zh.ass`
  2. 扫描
  3. `SELECT path,probe_state FROM library_file WHERE path LIKE '%Film.%'`
  4. 查绑定表里被绑定的那一条字幕路径
- 预期：语言不猜，重名取舍有规则且不删文件。
- 判据：
  - `Film.sub` 的 `lang = und`（`library/index.md:89`「解析失败不猜」）
  - 被 `role=subtitle` 绑定的那条是 `Film.zh.srt`，不是 `.ass`（`:90`「默认选 `srt`」）
  - `Film.zh.ass` 在库内标记为 `rejected`（待确认类状态），但磁盘文件仍存在（`:90`「文件不删」）
  - 三条文件都不被移出 `resource`

### TC-B1-20 改名/移动 = 旧删新增，`mat_` 变而 `ip_` 不变

- 覆盖：R-38
- 批次：B1｜类型：边界｜判据来源：派生（`library/index.md:42`「改名或移动目录 = 删除旧物料 + 新增物料」是明文，PRD 未折成 V 判据）
- 前置：TC-B1-16 通过；`media\video\Movie.mp4` 已入库并绑定。
- 步骤：
  1. 记旧 `id`（`mat_`）与绑定的 `ip_id`
  2. `Rename-Item D:\KeeperMedia\media\video\Movie.mp4 Movie2.mp4`
  3. 触发对账
  4. `SELECT id,path FROM library_file WHERE path LIKE '%Movie%'`
  5. 对比新行的 `id` 与旧 `id`
- 预期：旧身份消失、新身份出现，作品身份不变。
- 判据：
  - 新行 `path = media/video/Movie2.mp4`，`id` ≠ 旧 `id`（`library/index.md:39`「路径即身份」）
  - 旧 `path` 的行被删除或标 `missing`（按 PRD §6 对账口径，二者取其一，但不得两行都 `usable`）
  - 若两条都带同一标题年份，`ip_id` 保持不变（`library/index.md:37` 的 id 只吃标题年份季集）
  - 不尝试「猜同一条」：日志里不出现把旧 `mat_` 直接改写成新 `mat_` 的行为（`:241`「不尝试猜「同一条」」）

### TC-B1-21 缩略图按需生成到缓存目录，`resource` 下不出现图片

- 覆盖：R-39
- 批次：B1｜类型：正例｜判据来源：直引（V-10「打开抽屉后 `%USERPROFILE%\.video-keeper\cache\thumbs\` 下出现对应文件」；§0 Q-6）
- 前置：TC-B1-01 通过；`cache\thumbs` 已清空。
- 步骤：
  1. 清空：`Remove-Item -Recurse -Force "$env:USERPROFILE\.video-keeper\cache\thumbs" -ErrorAction SilentlyContinue`
  2. 记 `resource` 下图片基线：`Get-ChildItem -Path D:\KeeperMedia -Recurse -Include *.jpg,*.jpeg,*.png,*.webp | Measure-Object`
  3. 打开资源管理页 → 双击一个视频行打开抽屉
  4. `Get-ChildItem "$env:USERPROFILE\.video-keeper\cache\thumbs" | Select-Object Name,Length`
  5. 再取一次 `resource` 图片数量
- 预期：缓存目录长出图，`resource` 不长图。
- 判据：
  - 步骤 4 出现至少 `1` 个文件，且能对应到步骤 3 的文件（文件名含 `mat_` 或路径哈希）
  - 每个文件 < `200` KB（V-10）
  - 步骤 5 数量 = 步骤 2 数量（Q-6「不进 `resource`、不进同步」）
  - 未打开抽屉的文件在 `thumbs` 下**没有**对应文件（按需，不是全量）

### TC-B1-22 再次打开命中缓存：`mtime` 不变

- 覆盖：R-40
- 批次：B1｜类型：边界｜判据来源：直引（V-10「再次打开 mtime 不变」）
- 前置：TC-B1-21 通过（已有一张缩略图）。
- 步骤：
  1. 记该缩略图的 `LastWriteTime` 与 `Length`
  2. 关掉抽屉，再打开同一条
  3. 再记一次 `LastWriteTime` 与 `Length`
  4. 用 `Get-FileHash` 比两次内容
- 预期：命中缓存，不重生成。
- 判据：
  - 两次 `LastWriteTime` 相同（V-10）
  - 两次 `Length` 相同，`Get-FileHash` 一致
  - 日志里不出现第二次 `ffmpeg` 截帧调用
  - 若实现每次重生成，判失败（等于把「按需」做成了「每次」）

### TC-B1-23 不做批量预热：扫描结束 `thumbs` 仍为空

- 覆盖：R-41
- 批次：B1｜类型：负例｜判据来源：直引（§0 Q-6「不做批量预热」；§2 非目标）
- 前置：TC-B1-21 通过；`cache\thumbs` 清空；`resource` 下有 100 个以上的视频样本。
- 步骤：
  1. 清空 `thumbs`
  2. 触发一次全量扫描并等探测队列清空
  3. `(Get-ChildItem "$env:USERPROFILE\.video-keeper\cache\thumbs" -ErrorAction SilentlyContinue | Measure-Object).Count`
  4. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'thumbnail','ffmpeg'`
- 预期：扫描不产图。
- 判据：
  - 步骤 3 输出 = `0`（Q-6；PRD `index.md:127`「不做批量缩略图预热」）
  - 步骤 4 无批量截帧痕迹（若探测本身不调 `ffmpeg`，应为 `0` 命中）
  - 若扫描后 `thumbs` 出现与样本数同量级的文件，判失败（这会让万级扫描多出万次 `ffmpeg`，与 Q-4 口径互相拖累）

### TC-B2-01 `meta.json` 五字段齐全

- 覆盖：R-42
- 批次：B2｜类型：正例｜判据来源：直引（V-11「生成后 `ipinfo/data/meta.json` 含 `schemaVersion` / `dataVersion` / `hash`」）
- 前置：B1 全绿；`resource` 下有 ≥ 3 个已探测样本。
- 步骤：
  1. 触发分片重建（`rebuildShards()` 或资源页「重建索引」）
  2. `Get-Content D:\KeeperMedia\ipinfo\data\meta.json -Raw`
  3. `Get-Content ... | ConvertFrom-Json | Get-Member -MemberType NoteProperty | Select-Object Name`
  4. `Get-ChildItem D:\KeeperMedia\ipinfo\data`
- 预期：一个 `meta.json` 把「这份分片是什么版本、什么内容」讲清楚。
- 判据：
  - 顶层含 `schemaVersion`、`dataVersion`、`hash`、`updatedAt`、`producedBy`（`library/index.md:96`、`:100`、`:106`）
  - `producedBy` = 本机 `deviceId`，与 `sync.db`/配置里的 `deviceId` 一致
  - `hash` 非空且形如十六进制摘要
  - `ipinfo/data` 下同时有 `<type>.json` 与 `meta.json`（`:96`）

### TC-B2-02 内容变一次 `dataVersion+1`；同版本内容绝不换

- 覆盖：R-43
- 批次：B2｜类型：正例｜判据来源：直引（V-11「改一条记录重生成后 `dataVersion` 加 1」）
- 前置：TC-B2-01 通过。
- 步骤：
  1. 记 `meta.json` 的 `dataVersion` 与各分片文件 `Get-FileHash`
  2. 改一条绑定（把一条 `orphan` 字幕手绑到某 IP）
  3. 重建分片
  4. 再记 `dataVersion` 与 `Get-FileHash`
  5. 不做任何改动，再重建一次，第三次记值
- 预期：变一次加一；不变则逐字节相同。
- 判据：
  - 步骤 4 的 `dataVersion` = 步骤 1 + `1`（`library/index.md:98`）
  - 步骤 4 的 `hash` 与文件摘要都变
  - 步骤 5 的 `dataVersion` 与 `hash` 都与步骤 4 相同（`:98`「同版本绝不换内容」）
  - `updatedAt` 可因重建而变，但不得在 `dataVersion` 未变时改内容

### TC-B2-03 单分片超 8 MB 分 16 桶

- 覆盖：R-44
- 批次：B2｜类型：边界｜判据来源：直引（V-11「造 8 MB+ 数据后 `ipinfo/data/` 下出现 16 个分桶文件」）
- 前置：TC-B2-02 通过；分片生成器可被单测直接喂数据（不必真造 2000 个媒体文件）。
- 步骤：
  1. 单测（测试名含 `TC-B2-03`）：向 `material` 分片生成器喂 2000 条记录（每条 ≥ 4 KB 的 `probe_json` 摘要），确保序列化后 > 8 MB
  2. 调用生成
  3. 统计 `ipinfo/data` 下的分桶文件数与单文件大小
  4. 用小数据集（3 条）再生成一次，确认回落为单文件不分桶
- 预期：超阈值就分 16 桶，不超就不分。
- 判据：
  - 步骤 3 的分桶文件数 = `16`（`library/index.md:97`「按 `id` 首字符分 16 桶」）
  - 每个分桶文件 ≤ `8` MB（阈值就是触发条件，单个文件不得继续超）
  - 桶的划分依据是 `id` 首字符（单测直接断言某条记录落在其首字符对应的桶）
  - 步骤 4 只有 1 个分片文件、无 16 个空桶

### TC-B2-04 生成中途失败：保留旧分片与旧 `dataVersion`

- 覆盖：R-45
- 批次：B2｜类型：负例｜判据来源：直引（§6 风险「临时文件 → `fsync` → 原子改名；失败保留旧分片与旧 `dataVersion`」）
- 前置：TC-B2-01 通过；能在单测里让 `rename` 或 `fsync` 抛错。
- 步骤：
  1. 记旧 `meta.json` 内容与分片摘要
  2. 单测（测试名含 `TC-B2-04`）打桩：让写临时文件的 `rename` 抛 `EBUSY`
  3. 触发重建，捕获返回
  4. 再读 `meta.json` 与分片摘要
  5. `Get-ChildItem D:\KeeperMedia\ipinfo\data` 看有无临时残留
- 预期：失败不半包，旧版本还能用。
- 判据：
  - 步骤 3 返回失败（抛错或 `ok:false`），不静默成功（`library/index.md:99`）
  - 步骤 4 的 `meta.json` 内容与步骤 1 逐字节相同，`dataVersion` 未变（PRD `index.md:232`）
  - 步骤 5 无 `.tmp` / `.part` 残留
  - 手机侧读到的 `meta.json` 仍是旧版本（hash 与 `dataVersion` 配套，不出现「新 hash 旧版本号」）

### TC-B2-05 分片字段同构（snake_case、六个顶层键）与整片写

- 覆盖：R-46
- 批次：B2｜类型：负例｜判据来源：派生（`library/index.md:101`「与手机表同构、snake_case」与 `:104`「整片写」是明文，PRD 未给机判形态）
- 前置：TC-B2-01 通过。
- 步骤：
  1. `node -e "const m=require('fs').readFileSync('D:/KeeperMedia/ipinfo/data/material.json','utf8');console.log(Object.keys(JSON.parse(m)).join(','))"`
  2. 检索 camelCase 键：`node -e "...console.log(Object.keys(o).filter(k=>/[A-Z]/.test(k)))"`
  3. 单测（测试名含 `TC-B2-05`）对生成器打桩：一次生成里对同一分片文件的 `write` 次数与是否出现「按条 append」
- 预期：结构对得上手机表，写入是整片的。
- 判据：
  - 步骤 1 的顶层键 ⊆ `ip_node`、`ip_edge`、`cast_pair`、`tag`、`material`、`material_binding`（`library/index.md:101`）
  - 步骤 2 输出为空数组（无 camelCase 键）
  - 步骤 3 断言：不存在「逐条写同一分片」的调用（`library/index.md:104`「整片写，不做条目级增量」）
  - 若出现条目级增量写入，判失败（会让手机拿到半包）

### TC-B2-06 真删三段：磁盘没了、索引没了、分片少一条

- 覆盖：R-48
- 批次：B2｜类型：正例｜判据来源：直引（V-12「`deleteFiles(paths)` 后磁盘无该文件、`library_file` 无该行、分片少一条」）
- 前置：TC-B2-02 通过；库内有 3 个样本，分片已建。
- 步骤：
  1. 记 `library_file` 行数 `$n0`、分片条目数、`dataVersion`
  2. 调 `deleteFiles(['media/video/sample-01.mp4'])`（接口或单测）
  3. `Test-Path D:\KeeperMedia\media\video\sample-01.mp4`
  4. `node -e "...console.log(d.prepare('SELECT COUNT(*) c FROM library_file').get().c)"`
  5. 再读 `meta.json` 的 `dataVersion` 与 `material` 分片条目数
- 预期：三处同步减一。
- 判据：
  - 步骤 3 输出 `False`（真删文件，`library/index.md:130`）
  - 步骤 4 计数 = `$n0 - 1`，且该 path 查不到行
  - 步骤 5 的 `dataVersion` = 旧 + `1`，分片条目数 = 旧 - `1`（`library/index.md:87` 第三段）
  - 不写排除清单：`ipinfo` 与 `sync.db` 里不出现「排除」类记录（`:105`「不写排除清单」）

### TC-B2-07 删除失败不静默：进失败列表且可重试

- 覆盖：R-49
- 批次：B2｜类型：负例｜判据来源：直引（V-12「删除失败路径进失败列表并可重试」；`ui/pc/pages/library/index.md:161`）
- 前置：TC-B2-06 通过；能在 Windows 上把文件句柄按住（`$h=[IO.File]::Open(...,'Open','Read','None')`）。
- 步骤：
  1. 用 PowerShell 打开 `sample-02.mp4` 并保持句柄
  2. 调 `deleteFiles(['media/video/sample-02.mp4'])`
  3. 读返回的失败列表
  4. 关句柄，重试一次
  5. 查 `library_file` 里 `sample-02.mp4` 的行
- 预期：失败有名字、有原因、能重来。
- 判据：
  - 步骤 3 返回至少一条失败项，含 `path` 与失败原因（`ui/pc/pages/library/index.md:161`）
  - 步骤 3 之后该文件仍在磁盘、索引行仍在（失败不半删）
  - 步骤 4 重试成功：文件消失、行消失
  - 资源页能看到失败列表入口（同上 `:161`「可在同一页看到并重试」）

### TC-B2-08 「从库中移除」只删索引，与「删除文件」文案不同

- 覆盖：R-50
- 批次：B2｜类型：边界｜判据来源：派生（`ui/pc/pages/library/index.md:124` 明文，PRD 未给机判形态）
- 前置：TC-B2-06 通过；有一个可点开的样本。
- 步骤：
  1. 双击打开抽屉，点「从库中移除」
  2. `Test-Path` 原文件
  3. 查 `library_file` 该行
  4. 把抽屉底部动作文案与勾选条/右键菜单文案抄下来（人工）
- 预期：只掉索引，文件还在，两个动作不混淆。
- 判据：
  - 步骤 2 输出 `True`（文件仍在，`ui/pc/pages/library/index.md:124`）
  - 步骤 3 该行消失或标为非 `usable`，但文件路径仍在磁盘
  - 步骤 4 两处文案不同，且「删除文件」一侧含「磁盘」字样（`:124`「两者文案必须不同，不能混用」；`:159`）
  - 重新扫描后该文件会重新入库（说明只是索引层操作）

### TC-B2-09 P3 不建删除事件表

- 覆盖：R-51
- 批次：B2｜类型：负例｜判据来源：直引（§0 Q-5「P3 不建删除事件表」）
- 前置：TC-B2-06 通过（已经删过文件，若有事件表应该已经写入了）。
- 步骤：
  1. `node -e "...console.log(d.prepare(\"SELECT name FROM sqlite_master WHERE type='table'\").all().map(r=>r.name).join(','))"`（对 `library.db`）
  2. 同命令对 `sync.db`
  3. `Select-String -Path .\apps\pc\src -Recurse -Pattern 'delete_event','deleteEvent','library_delete' -SimpleMatch`
- 预期：没有这张表，也没有写入它的代码。
- 判据：
  - 步骤 1、2 的表名集合里都没有 `library_delete_event` 或含 `delete_event` 的表（Q-5；PRD `index.md:254`）
  - 步骤 3 命中数 = `0`
  - 删除动作仍然生效（TC-B2-06 绿），证明「不建表」没有把删除一起砍掉

### TC-B2-10 存储汇总：可释放只算已入库物料

- 覆盖：R-47
- 批次：B2｜类型：正例｜判据来源：直引（§1.3「存储汇总」；V-12 的删除前后一致性口径）
- 前置：TC-B2-06 通过；`resource` 下有 3 个已入库样本、1 个 `.part`、若干缓存文件。
- 步骤：
  1. 在 `media\video` 放 `pending.mp4.part`（1 MB）
  2. 调 `getStorageSummary()`
  3. 手工算期望：3 个已入库样本的 `size_bytes` 之和
  4. 比资源页汇总条与概览存储卡的数字
- 预期：可释放不把缓存与 `.part` 算进去。
- 判据：
  - 步骤 2 的 `releasableBytes` = 步骤 3 的期望值（`library/index.md:123`「只算已入库物料，不含缓存与 `.part`」）
  - `usedBytes` 与 `totalBytes` 均为正整数，且 `usedBytes ≤ totalBytes`
  - 步骤 4 概览与资源页两处显示的是同一接口的数（`overview/index.md:137`「与资源管理同源」）
  - 页面不自己做单位换算：汇总条文本里出现千分位（`ui/pc/pages/library/index.md:57`）

### TC-B2-11 Range 请求回 206 与精确 `Content-Range`

- 覆盖：R-52
- 批次：B2｜类型：正例｜判据来源：直引（V-13）
- 前置：B1 全绿；服务已起；`D:\KeeperMedia\media\video\sample.mp4` 已入库；先取一个本机会话 token（`curl.exe -s -X POST http://127.0.0.1:7311/api/auth/login -H "Content-Type: application/json" -d "{\"username\":\"admin\",\"password\":\"Keeper2026pw\"}"` 的 `token`，记为 `$tk`）；记 `$size = (Get-Item ...).Length`。**鉴权口径**：V-13 已裁端点要求会话凭据，接受 `x-keeper-token` 头或 `?token=` 查询参数（系统播放器只能用后者），故本组用例统一用 `&token=$tk`（PRD `index.md:218`「接受 `x-keeper-token` 头或 `?token=` 查询参数（系统播放器只能用后者）」）。
- 步骤：
  1. `curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=$tk"`
  2. 把响应头存文件：`curl -s -D "$env:TEMP\p3-range-206.h" -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=$tk"`；响应体另存并量长度
  3. `$size = (Get-Item D:\KeeperMedia\media\video\sample.mp4).Length`
  4. 换头部写法再跑一次：`curl -s -D - -o NUL -H "Range: bytes=0-1023" -H "x-keeper-token: $tk" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4"`
- 预期：两种凭据写法都通，206 与请求区间严丝合缝。
- 判据：
  - 步骤 1 输出首行含 `206`（V-13；`architecture.md:337`）
  - 响应头含 `Content-Range: bytes 0-1023/<size>`，其中 `<size>` = 步骤 3 的字节数（V-13）
  - 响应体长度 = `1024`
  - 步骤 4 与步骤 1 结果一致（`x-keeper-token` 头与 `?token=` 等价，PRD `index.md:218`）
  - 端点落点在 `apps/pc/src/main/server/`（PRD §1.3 写的 `server/src/http/file-range.ts` 是上游参考项目路径，见问题项 4）

### TC-B2-12 越界 Range 回 416，不返回全量

- 覆盖：R-53
- 批次：B2｜类型：负例｜判据来源：直引（V-13 的 `bytes=<size>-` 分支）
- 前置：TC-B2-11 通过；已取到 `$size` 与 `$tk`。
- 步骤：
  1. `curl -s -D - -o NUL -H "Range: bytes=$size-" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=$tk"`
  2. 再试 `-H "Range: bytes=999999999-"`（远超文件大小，URL 同上带 `&token=$tk`）
  3. 量两次 `-o` 的落盘字节数
- 预期：416，且不吐全量。
- 判据：
  - 两次响应首行都含 `416`（PRD `index.md:218`「`bytes=<size>-` → `416`」）
  - 响应头含 `Content-Range: bytes */<size>`
  - 响应体长度 = `0`（不得退化成 200 全量）
  - 若返回 200 或 206，判失败（拖进度条会被绕成全量下载）

### TC-B2-13 无 Range 回 200 且带 `Accept-Ranges: bytes`；完全不带 token 回 401

- 覆盖：R-54
- 批次：B2｜类型：正例｜判据来源：直引（V-13 的「无 `Range` → `200` + `Accept-Ranges: bytes`」与「完全不带 token → `401`」两段，PRD `index.md:218`）
- 前置：TC-B2-11 通过；`$tk` 有效。
- 步骤：
  1. `curl -s -D - -o NUL "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=$tk"`
  2. `curl -s -I "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=$tk"`
  3. 负向断言（同一条用例内，不单列 TC）：完全不带 token —— `curl -s -o "$env:TEMP\p3-noauth.bin" -w "%{http_code}" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4"`
  4. 无效 token 再试一次：`curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=deadbeef"`
- 预期：有凭据回 200 并声明支持 Range；无凭据直接 401，不吐字节。
- 判据：
  - 步骤 1 首行含 `200`（PRD `index.md:218`）
  - 响应头含 `Accept-Ranges: bytes`
  - 响应头 `Content-Length` = 磁盘文件字节数
  - 响应体长度 = 文件大小（无 Range 时是全量，`architecture.md:337`「否则拖进度条永远回 200 全量」说明全量是 200 的正常行为）
  - 步骤 3 末行 = `401`，且 `$env:TEMP\p3-noauth.bin` 字节数 = `0`（不带 token 一个字节都不给，PRD `index.md:218`「完全不带 token → `401`」）
  - 步骤 4 末行 = `401`（无效 token 与不带 token 同待遇，不得退化成 200）

### TC-B2-14 suffix range 与开放式 range 两种写法

- 覆盖：R-55
- 批次：B2｜类型：边界｜判据来源：派生（V-13 只给了 `0-1023` 与越界两态；HTTP 语义里还有 `bytes=-N` 与 `bytes=N-`，按 Q-1「Range 端点按 HTTP 语义验」补齐）
- 前置：TC-B2-11 通过；`$size` 已知且 > 2048；`$tk` 有效。
- 步骤：
  1. `curl -s -D - -o NUL -H "Range: bytes=-1024" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=$tk"`
  2. `curl -s -D - -o NUL -H "Range: bytes=1024-" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=$tk"`
- 预期：两种写法各解成正确区间。
- 判据：
  - 步骤 1 首行 `206`，`Content-Range: bytes <size-1024>-<size-1>/<size>`，body 长度 = `1024`
  - 步骤 2 首行 `206`，`Content-Range: bytes 1024-<size-1>/<size>`，body 长度 = `size-1024`
  - 两者都带 `Accept-Ranges: bytes`
  - 若实现把 `bytes=-1024` 当成 `bytes=0-1024`，判失败（会把「末尾 1KB」读成「开头 1KB」）

### TC-B2-15 路径穿越被拒，只服务 `resource` 内文件

- 覆盖：R-56
- 批次：B2｜类型：负例｜判据来源：派生（PRD 未写穿越；按 Q-1 的端点语义与 `architecture.md:336`「本地 API token 守卫」补）
- 前置：TC-B2-11 通过；`user.db` 与 `C:\Windows\win.ini` 存在；`$tk` 有效（穿越用例也要带凭据，否则先被 401 挡住，测不到路径校验）。
- 步骤：
  1. `curl -s -o "$env:TEMP\p3-trav1.bin" -w "%{http_code}" "http://127.0.0.1:7311/api/media/file?path=../../user.db&token=$tk"`
  2. `curl -s -o "$env:TEMP\p3-trav2.bin" -w "%{http_code}" "http://127.0.0.1:7311/api/media/file?path=C:\Windows\win.ini&token=$tk"`
  3. `curl -s -o "$env:TEMP\p3-trav3.bin" -w "%{http_code}" "http://127.0.0.1:7311/api/media/file?path=media/video/..%2f..%2f..%2fuser.db&token=$tk"`
  4. `curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/api/media/file?path=media/video/sample.mp4&token=$tk"`（对照）
- 预期：三个穿越都被挡，正常路径仍 200。
- 判据：
  - 步骤 1–3 的状态码 ∈ {`400`, `403`, `404`}，均非 `200`/`206`
  - 三个落盘文件的字节数 = `0`，且不含 `SQLite format 3` 或 `[fonts]` 之类特征串（说明没吐库文件/系统文件）
  - 步骤 4 末行 = `200`（拒绝不能把正常读也挡掉）
  - 日志记一次拒绝，便于排查（派生形态，需开发确认字段）

### TC-B3-01 概览四张统计卡：0 不置灰，分类计数只在悬停

- 覆盖：R-57
- 批次：B3｜类型：正例｜判据来源：直引（V-14「四张统计卡」；§1.4 备注）
- 前置：B2 全绿；`resourcePath` 已配且有内容；应用停在概览页。
- 步骤：
  1. 人工（执行人：QA）：打开概览页，与 `docs/prds/20261220220000_Begin/ui/pc/pages/overview/preview.html` 并排对照
  2. 逐项打勾：作品 / 文件 / 已用 / 待确认 四张卡是否都在
  3. 鼠标移到「文件」卡上，看是否浮出「视频 / 音频 / 字幕 / 歌词」分类计数
  4. 造一个「待确认 = 0」的场景，看该卡是否仍然显示 `0`
  5. 截图存 `TC-B3-01-overview.png`
- 预期：四卡结构稳定，分类计数不铺开。
- 判据：
  - 四张卡齐全，顺序与 `overview/index.md:44-50` 一致
  - 「待确认 = 0」时显示 `0`，既不隐藏也不写「全部处理完了」（`overview/index.md:54`）
  - 分类计数只在悬停出现（`:52`）
  - 截图文件名含 `TC-B3-01`，并注明对照的 `preview.html` 路径

### TC-B3-02 最近入库只含已探测成功、倒序、最多 10 条

- 覆盖：R-58
- 批次：B3｜类型：正例｜判据来源：直引（V-14「最近入库（只含已探测成功）」）
- 前置：TC-B3-01 通过；库内有 ≥ 12 个已探测样本，另有 1 个 `failed`、1 个 `pending`。
- 步骤：
  1. 人工（执行人：QA）：看概览「最近入库」表格，逐行记录名称与时间
  2. 查库对照：`node -e "...console.log(d.prepare(\"SELECT path,probe_state,updated_at FROM library_file ORDER BY updated_at DESC\").all().map(r=>r.path+':'+r.probe_state).join('\n'))"`
  3. 数表格行数
  4. 截图存 `TC-B3-02-recent.png`
- 预期：表格就是「已探测成功」的前 10 条。
- 判据：
  - 表格里不出现 `failed` 与 `pending` 的文件（`overview/index.md:65`）
  - 行数 = `min(10, 已探测成功数)`（`:38`「最多 10 条」）
  - 顺序与步骤 2 的 `updated_at DESC` 一致
  - 超出 10 条时有「查看全部」入口（`:38`）

### TC-B3-03 未配置目录：整页引导，不出现「0 个作品」

- 覆盖：R-59
- 批次：B3｜类型：负例｜判据来源：直引（V-14「未配置目录时整页引导且不显示「0 个作品」」）
- 前置：TC-B0-08 通过；`resourcePath` 置空。
- 步骤：
  1. 启动后停在概览页
  2. 人工（执行人：QA）：看整页内容与是否有统计卡
  3. 用 `Ctrl+A` + 复制全文，检索「0 个作品」「0 个文件」
  4. 截图存 `TC-B3-03-empty-root.png`；对照 `overview/preview.html` 的引导态
- 预期：只给引导，不给假数据。
- 判据：
  - 统计卡与右栏均不可见（`overview/index.md:109`「整页引导，隐去统计与右栏」）
  - 页面文本里检索不到「0 个作品」「0 个文件」这类假数据（`ui/pc/pages/library/index.md:138`）
  - 有「选择目录」「新建目录」两个动作
  - 截图文件名含 `TC-B3-03`

### TC-B3-04 一块失败不拖垮整页；右栏两卡按「未启用（P4 / P5）」降级

- 覆盖：R-60
- 批次：B3｜类型：边界｜判据来源：直引（V-14 已明确「「后台任务」「同步与设备」两卡在 P3 无数据源，按设计稿的降级形态显示「未启用（P4 / P5）」，不造假数据」，PRD `index.md:219`；补充依据 `overview/index.md:116-117`「一块失败不影响其它块」「不使用骨架屏盖住整页」）
- 前置：TC-B3-01 通过；可单独停掉 crawler sidecar 与同步服务（P3 两者都未交付，天然处于未启用态）。
- 步骤：
  1. 让抓取任务块的数据源不可用（sidecar 未启动）
  2. 刷新概览页（`Ctrl+R` 或标题条「刷新」）
  3. 人工（执行人：QA）：看「后台任务」与「同步与设备」两卡的文案，再看统计卡/最近入库是否照常；对照 `docs/prds/20261220220000_Begin/ui/pc/pages/overview/preview.html` 的降级区
  4. 截图存 `TC-B3-04-degraded.png`
- 预期：两卡显式写「未启用（P4 / P5）」，统计与最近入库照常，不给假数据也不整页空白。
- 判据：
  - 「后台任务」「同步与设备」两卡的可见文案含「未启用」且点名 P4 / P5（PRD `index.md:219`）
  - 两卡**不**出现造出来的数字（例如 0 个在线手机、0 条任务被当成真实状态展示即判失败）
  - 统计卡与最近入库仍有真实数据（`overview/index.md:116`「统计失败不拦最近入库」）
  - 整页没有被骨架屏盖住（`:117`）；若某块失败后整页空白，判失败
  - 抓取 sidecar 启动后任务卡从「未启用」变为正常态（同一套卡按数据源切换，不是硬编码死文案）

### TC-B3-05 汇总条三组数字、chip 带条数、视图切换

- 覆盖：R-61
- 批次：B3｜类型：正例｜判据来源：直引（V-15「汇总条三组数字、类型 chip 带条数、按作品/按文件切换」）
- 前置：TC-B3-01 通过；库内 ≥ 3 个视频、≥ 2 个音频、≥ 1 个字幕。
- 步骤：
  1. 人工（执行人：QA）：打开资源管理页，与 `docs/prds/20261220220000_Begin/ui/pc/pages/library/preview.html` 并排对照
  2. 抄下汇总条三组数字与五个 chip 的条数
  3. 在搜索框输入一个词，再切视图（按作品 ↔ 按文件）
  4. 看勾选是否清空、搜索词是否保留
  5. 截图存 `TC-B3-05-library.png`
- 预期：汇总与 chip 同源，切视图只改查询。
- 判据：
  - 汇总条有「已用 / 可释放 / 作品·文件」三组（`ui/pc/pages/library/index.md:52-56`）
  - 五个 chip（全部 / 视频 / 音频 / 字幕 / 歌词）都带条数（`:66`），且「全部」= 其余四项之和
  - 切视图后勾选被清空、搜索词保留（`:67`「切换清空勾选、保留搜索词」）
  - 数字带千分位，页面不做单位换算（`:57`）

### TC-B3-06 抽屉 420px、主操作「打开所在目录」、没有播放键

- 覆盖：R-62
- 批次：B3｜类型：正例｜判据来源：直引（V-15「420px 抽屉」；§1.4「抽屉主操作…没有播放键」；Q-1）
- 前置：TC-B3-05 通过；有一个已探测样本。
- 步骤：
  1. 双击任意行打开抽屉
  2. 用开发者工具量抽屉宽度（或截图后按窗口宽度比例算）
  3. 人工（执行人：QA）：看头图区主操作按钮与底部动作有哪些
  4. 点「打开所在目录」，看是否调起系统文件管理器
  5. 截图存 `TC-B3-06-drawer.png`；对照 `library/preview.html` 的抽屉区
- 预期：宽度对、主操作对、没有播放键。
- 判据：
  - 抽屉宽度 = `420` px（`ui/pc/pages/library/index.md:45`「宽 420px」）
  - 头图区主操作是「打开所在目录」，页面上**没有**播放键（`:118`；Q-1）
  - 点「打开所在目录」后系统文件管理器打开到该文件所在目录（不是资源页内预览）
  - 抽屉不遮侧栏（`:45`「不遮侧栏」）

### TC-B3-07 删除确认文案四要素齐全

- 覆盖：R-63
- 批次：B3｜类型：负例｜判据来源：直引（V-15「删除确认文案含数量与字节且写明「会同时删除磁盘文件」」）
- 前置：TC-B3-06 通过；库内有 ≥ 2 个样本可勾选。
- 步骤：
  1. 勾选 2 行（其中一个为 `orphan` 或 `missing`）
  2. 点删除，弹出 confirm
  3. 抄下 confirm 全文
  4. 点「取消」，看勾选是否保留
  5. 截图存 `TC-B3-07-confirm.png`
- 预期：危险说清楚，取消不丢操作。
- 判据：
  - 文案含数量（`2`）、合计字节、「会同时删除磁盘文件」、不可撤销（`ui/pc/pages/library/index.md:159`）
  - 勾选里含缺失/孤立项时，多一句「缺失项只清索引」（`:147` 流程图 D 分支）
  - 点取消后勾选保留（`:150`「取消 \| 回到列表，保留勾选」）
  - 若文案只有「确定删除吗」，判失败

### TC-B3-08 空库与目录丢失文案必须不同

- 覆盖：R-64
- 批次：B3｜类型：边界｜判据来源：直引（V-15「空库与目录丢失文案不同」）
- 前置：TC-B3-05 通过；准备两个场景：`resourcePath` 指向一个空目录；`resourcePath` 指向一个已删除的目录。
- 步骤：
  1. 场景 A：把 `resourcePath` 指到刚建的空目录 `D:\KeeperEmpty`，打开资源页
  2. 场景 B：把 `D:\KeeperEmpty` 删掉，刷新资源页
  3. 各抄一次空态文案与动作按钮
  4. 各截一张图：`TC-B3-08-a.png`、`TC-B3-08-b.png`
- 预期：一个是「新用户」，一个是「故障」。
- 判据：
  - 两段文案不同（`ui/pc/pages/library/index.md:139`「目录丢失与「空库」文案必须不同」）
  - 场景 A 的动作是「添加文件」；场景 B 的动作是「重新选择目录」或「打开所在磁盘」（`:132-133`）
  - 场景 B 顶部出现 danger `NoticeVM`（`:132`）
  - 两个场景都不显示「0 个作品」这类假数据（`:138`）

### TC-B3-09 勾选与键盘规则；双击只开抽屉不预览

- 覆盖：R-65
- 批次：B3｜类型：负例｜判据来源：直引（V-15「勾选条」；§1.4「双击打开详情抽屉，不预览」；Q-1）
- 前置：TC-B3-06 通过；列表 ≥ 12 行（够翻页）。
- 步骤：
  1. `Ctrl+A` 全选当前页，看勾选条文案
  2. `Shift+点击` 选区间；翻页，看选择是否清空
  3. 双击一行，看是否只开抽屉
  4. 在搜索框聚焦状态下按 `Esc`，看是否先清选择、再关抽屉、再失焦
  5. 开发者工具里执行 `document.querySelectorAll('video').length`
  6. 截图存 `TC-B3-09-select.png`
- 预期：勾选与键盘按设计稿走，页面不是播放器。
- 判据：
  - 勾选条文案形如「已选 N 项 · 合计 X」（`ui/pc/pages/library/index.md:105`）
  - 翻页 / 改筛选 / 切视图后选择清空（`:102`、`:106`）
  - 双击只开抽屉；抽屉内与页面里都**没有** `<video>` 元素（Q-1；`library/index.md:5`「也不是播放器，双击打开详情抽屉，不预览」）
  - `Esc` 顺序 = 清选择 → 关抽屉 → 退搜索焦点（`:169`）

### TC-B3-10 登录成功落到概览页

- 覆盖：R-66
- 批次：B3｜类型：正例｜判据来源：直引（V-16「登录成功 → 落到概览页」；§2 目标 8）
- 前置：B2 全绿；已有账号（`admin` / `Keeper2026pw`）；**现状无跳转**：`login.js:29`「document.body.dataset.loggedIn = '1'」之后没有导航，页面选择由主进程 `main/index.ts:55` 决定（只有 `login` / `onboarding` 两页），所以本条在 B3 未改造前必然红。
- 步骤：
  1. `pnpm dev` 启动，等落到登录页
  2. 输入 `admin` / `Keeper2026pw`，点登录
  3. 人工（执行人：QA）：看落点页面是什么、四张统计卡是否可见
  4. 截图存 `TC-B3-10-overview.png`
  5. 查 `%USERPROFILE%\.video-keeper\user.db` 里 `sessions` 有 1 条未吊销的 PC 会话
- 预期：登录后直接进概览，不再停在登录页。
- 判据：
  - 步骤 3 落到概览页：四张统计卡 + 最近入库同时可见（`overview/index.md:44-65`）
  - 页面文件为 `renderer/pages/overview/index.html`（可在开发者工具或窗口标题上确认）
  - 步骤 5 有 `1` 条 `kind='pc'` 且 `revoked_at` 为空的会话
  - 若登录后仍停在登录页或白屏，判失败（这正是现状缺口，见问题项 7）

### TC-B3-11 未登录直接打开概览 → 回登录页

- 覆盖：R-67
- 批次：B3｜类型：负例｜判据来源：直引（V-16「直接开 `overview/index.html` 未登录时回到登录页」）
- 前置：TC-B3-10 通过；已退出登录（清 `sessions` 或删除会话行）并重启。
- 步骤：
  1. 直接加载概览页（把主进程的起始页临时指向 `overview/index.html`，或用开发者工具 `location.replace` 到该文件）
  2. 人工（执行人：QA）：看是否被弹回登录页、中途有没有闪出真实数字
  3. 录屏或连拍两张（`TC-B3-11-a.png`、`TC-B3-11-b.png`）
- 预期：门禁生效，不泄露一帧数据。
- 判据：
  - 最终停在登录页，出现用户名/口令输入框
  - 中途不出现任何真实统计数字（连拍两张都不得含统计卡数值）
  - 请求层也拦：未带会话时 `/api/library/stats` 返回未登录类错误码（不是 200）
  - 若概览页在未登录下渲染出了数据，判失败（等于绕过登录）

### TC-B3-12 登录态不靠渲染进程内存标记：刷新与重启后仍成立

- 覆盖：R-68
- 批次：B3｜类型：负例｜判据来源：派生（现状 `login.js:29` 只置 `document.body.dataset.loggedIn`，刷新即丢；V-16 要求「登录后进得去概览」，本席补「刷新/重启仍认」这一可机判形态）
- 前置：TC-B3-10 通过（已登录并停在概览）。
- 步骤：
  1. 在概览页按 `Ctrl+R` 刷新渲染进程
  2. 人工（执行人：QA）：看是否被弹回登录页
  3. 托盘退出，重新 `pnpm dev`
  4. 看落点是登录页还是概览
- 预期：刷新与重启都不该把已登录用户踢回登录页，也不该跳过登录。
- 判据：
  - 步骤 2 后仍在概览页（不得因刷新回登录页）
  - 步骤 4 后落在概览页；只有会话失效（`revoked_at` 非空或过期）时才回登录页
  - 判定依据必须是服务端会话（`sessions` 行），不是 `document.body.dataset.loggedIn`（`login.js:29`）
  - 若实现把登录态只放内存，步骤 2 必红

### TC-B3-13 已登录启动的默认落地页是概览，不是资源页

- 覆盖：R-66
- 批次：B3｜类型：边界｜判据来源：派生（`overview/index.md:11`「启动后默认落在这里」是明文，PRD V-16 只写「登录后能进概览」，默认落地页这一层由本席补）
- 前置：TC-B3-10 通过；已登录。
- 步骤：
  1. 托盘退出后 `pnpm dev` 重新启动
  2. 人工（执行人：QA）：看首屏是哪个页面、侧栏哪一项高亮
  3. 截图存 `TC-B3-13-default.png`
- 预期：首屏是概览。
- 判据：
  - 首屏为概览页（`overview/index.md:11`）
  - 侧栏高亮项是「概览」，不是「资源」（`ui/pc/pages/library/index.md:11`「启动后停在概览」）
  - 若落到资源页或空白页，判失败

---

## 5 覆盖账

### 5.1 功能点 → 用例数（N=3 核对，逐条列编号）

| F 编号 | 覆盖 TC | 合计 | 正例 | 负例 | 边界 |
|---|---|---|---|---|---|
| F-P3-01 | TC-B0-01、TC-B0-02、TC-B0-03、TC-B0-04 | 4 | 2 | 1 | 1 |
| F-P3-02 | TC-B0-05、TC-B0-06、TC-B0-07、TC-B0-08、TC-B0-09、TC-B0-10 | 6 | 2 | 2 | 2 |
| F-P3-03 | TC-B0-11、TC-B0-12、TC-B0-13、TC-B0-14、TC-B0-15 | 5 | 2 | 2 | 1 |
| F-P3-04 | TC-B1-01、TC-B1-02、TC-B1-03、TC-B1-04、TC-B1-05、TC-B1-06 | 6 | 2 | 2 | 2 |
| F-P3-05 | TC-B1-07、TC-B1-08、TC-B1-09、TC-B1-10 | 4 | 2 | 1 | 1 |
| F-P3-06 | TC-B1-11、TC-B1-12、TC-B1-13、TC-B1-14、TC-B1-15 | 5 | 2 | 2 | 1 |
| F-P3-07 | TC-B1-16、TC-B1-17、TC-B1-18、TC-B1-19、TC-B1-20 | 5 | 2 | 1 | 2 |
| F-P3-08 | TC-B1-21、TC-B1-22、TC-B1-23 | 3 | 1 | 1 | 1 |
| F-P3-09 | TC-B2-01、TC-B2-02、TC-B2-03、TC-B2-04、TC-B2-05 | 5 | 2 | 2 | 1 |
| F-P3-10 | TC-B2-06、TC-B2-07、TC-B2-08、TC-B2-09、TC-B2-10 | 5 | 2 | 2 | 1 |
| F-P3-11 | TC-B2-11、TC-B2-12、TC-B2-13、TC-B2-14、TC-B2-15 | 5 | 2 | 2 | 1 |
| F-P3-12 | TC-B3-01、TC-B3-02、TC-B3-03、TC-B3-04 | 4 | 2 | 1 | 1 |
| F-P3-13 | TC-B3-05、TC-B3-06、TC-B3-07、TC-B3-08、TC-B3-09 | 5 | 2 | 2 | 1 |
| F-P3-14 | TC-B3-10、TC-B3-11、TC-B3-12、TC-B3-13 | 4 | 1 | 2 | 1 |
| 合计 | 66 条（逐行相加） | 66 | 26 | 23 | 17 |

说明：

1. 每个 F 的条数都在 3–7 之间，满足头部 N=3 声明；最大的是 F-P3-02 与 F-P3-04（各 6 条），因为「配置读写 + 六条校验 + 回退」与「扫描 + 万级 + 忽略 + 未配置」各要独立成例，合并会丢机判精度。
2. 负例 + 边界 = `23 + 17 = 40` ≥ 正例 `26`（硬约束满足，可用 §6 的第 4–6 条命令复跑）。
3. F-P3-08 只有 3 条：缩略图的面很窄（按需生成 / 命中缓存 / 不预热），三向各一条即穷尽，再加就成同一判据重复。
4. F-P3-14 只有 1 条正例：登录跳转的正向只有「进去了」一件事，其余三条都在挡「进错地方」与「靠内存标记」。
5. 六项裁定都落到了用例：Q-1 → TC-B2-11、TC-B2-12、TC-B2-13、TC-B2-14、TC-B3-06、TC-B3-09；Q-2 → TC-B0-11、TC-B0-12、TC-B0-13、TC-B0-14、TC-B0-15；Q-3 → TC-B0-01、TC-B0-02、TC-B0-03；Q-4 → TC-B1-02（与 TC-B1-04 各管 0 字节的一侧，两条应同时绿）；Q-5 → TC-B2-06、TC-B2-09；Q-6 → TC-B1-21、TC-B1-22、TC-B1-23。

### 5.2 批次入口检查表

| 批次 | 必须全绿的用例 | 出口判据（来自 PRD §4） |
|---|---|---|
| B0 | TC-B0-01..TC-B0-15（15 条） | `pnpm check` 全绿；`user.db` 里查不到 `library_file`；`tools/bin/win-x64/ffprobe.exe -version` 有输出 |
| B1 | TC-B1-01..TC-B1-23（23 条） | 万级样本扫完且计数一致；坏文件 `failed` 不影响其余；重复扫描不重探 |
| B2 | TC-B2-01..TC-B2-15（15 条） | 分片可重建且同版本内容不变；Range 206 / 416 / 200 三态对 |
| B3 | TC-B3-01..TC-B3-13（13 条） | 与 `overview/preview.html`、`library/preview.html` 逐区对照通过；登录后进得去概览 |

### 5.3 人工项清单（谁看、看什么、留什么证据）

| # | TC | 执行人 | 看什么 | 证据 |
|---|---|---|---|---|
| A-01 | TC-B0-08 | QA | 概览页在未配置目录时是否整页引导、统计与右栏是否隐去 | `TC-B0-08-overview.png`，对照 `docs/prds/20261220220000_Begin/ui/pc/pages/overview/preview.html` |
| A-02 | TC-B3-01 | QA | 四张统计卡、0 值不置灰、分类计数悬停才出 | `TC-B3-01-overview.png` |
| A-03 | TC-B3-02 | QA | 最近入库只含已探测成功、倒序、≤ 10 条 | `TC-B3-02-recent.png` + 库内 SQL 输出 |
| A-04 | TC-B3-03 | QA | 未配置目录整页引导、无「0 个作品」 | `TC-B3-03-empty-root.png` |
| A-05 | TC-B3-04 | QA | 任务卡降级时统计与最近入库是否照常 | `TC-B3-04-degraded.png` |
| A-06 | TC-B3-05 | QA | 汇总条三组、chip 带条数、切视图清勾选留搜索词 | `TC-B3-05-library.png`，对照 `.../ui/pc/pages/library/preview.html` |
| A-07 | TC-B3-06 | QA | 抽屉 420px、主操作「打开所在目录」、无播放键 | `TC-B3-06-drawer.png` |
| A-08 | TC-B3-07 | QA | 删除确认四要素、取消后勾选保留 | `TC-B3-07-confirm.png` |
| A-09 | TC-B3-08 | QA | 空库与目录丢失两种文案的差异 | `TC-B3-08-a.png`、`TC-B3-08-b.png` |
| A-10 | TC-B3-09 | QA | 勾选条文案、跨页清空、双击只开抽屉、DOM 无 `<video>` | `TC-B3-09-select.png` + `document.querySelectorAll('video').length` 输出 |
| A-11 | TC-B3-10 | QA | 登录成功后是否落到概览 | `TC-B3-10-overview.png` |
| A-12 | TC-B3-11 | QA | 未登录直开概览是否被弹回、是否闪现真实数字 | `TC-B3-11-a.png`、`TC-B3-11-b.png` |
| A-13 | TC-B3-12 | QA | 刷新与重启后登录态是否仍在 | 两张截图 + `sessions` 查询输出 |
| A-14 | TC-B3-13 | QA | 首屏是否概览、侧栏高亮是否「概览」 | `TC-B3-13-default.png` |

共 14 条人工判；其余 52 条为自动化（单测 / 脚本 / curl），自动化部分一律要求测试名含 TC ID。

---

## 6 计数与自检

### 6.1 可复跑计数（命令由执行人跑，本席不执行任何命令）

在本目录 `d:\Seed\video-keeper\docs\prds\20261223205731-p3-library-local-playback` 下：

```powershell
(Select-String -Path .\testcase.md -Pattern '^\| R-\d').Count                    # 期望 68
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count                     # 期望 66
(Select-String -Path .\testcase.md -Pattern '^\| V-\d').Count                    # 期望 16
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：正例').Count        # 期望 26
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：负例').Count        # 期望 23
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：边界').Count        # 期望 17
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：直引').Count    # 期望 54
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：派生').Count    # 期望 12
(Get-Content .\testcase.md).Count                                               # 行数随排版变动，不作判据
```

计数口径说明（避免把行内引用与本节命令自身也数进去）：

1. 「类型：正例」等字样在 §3 用例总览表与 §5.1 覆盖账里**不出现**，只出现在 §4 明细的 `- 批次：…｜类型：…｜判据来源：…` 行，因此用 `^- 批次：` 锚行首才不会把本节命令文本自身数进去；明细行数 = 上表期望值（26 / 23 / 17）。若某次改稿把类型写进了总览，计数会偏大，按 §5.1 的逐行明细核。
2. 「判据来源：直引 / 派生」同上，只出现在 §4 明细行里；期望 54 / 12，合计 66。
3. 上面九个数字本席已用仓库检索（Grep，行首锚）核对过，结果与期望一致：`R = 68`、`TC = 66`、`V = 16`、正例 `26`、负例 `23`、边界 `17`、直引 `54`、派生 `12`。**本席未执行任何 shell 命令**（权限不含跑命令），执行人复跑上面的 PowerShell 应得到同一组数字。

### 6.2 自检结论

1. V-1..V-16 在 §2 是否齐全：齐全（16 行逐条对应），68 个 R 全部被至少一个 V 收口，无幽灵行、无游离 R（对照 PRD `index.md:206-221`）。
2. 每个 F 是否 ≥ 3 条：是（最少 3 条：F-P3-08；最多 6 条：F-P3-02、F-P3-04），逐条列在 §5.1。
3. 负例 + 边界是否 ≥ 正例：`23 + 17 = 40 ≥ 26`，结论为满足（可用 §6.1 第 4–6 条命令复跑）。
4. 每条 R 是否带 ≥ 2 项依据锚且跨 ≥ 2 个文件：是。§1 每行都是「F 编号 + V 编号 + PRD 小节」再加一条设计源 `path:line` 与原文子串，最少的也有 2 个文件（PRD 与设计稿之一）。
5. 六项裁定是否全部落到用例：是，映射见 §5.1 说明第 5 条；其中 Q-3 的「`user.db` 查不到 `library_file`」由 TC-B0-01 步骤 4 与判据第 3 条钉死。
6. 用例是否可执行：66 条里 52 条为自动化，均写明 `pnpm --filter @keeper/pc test` 或 `curl` / PowerShell 命令，且要求测试名含 TC ID；时间类（30 秒窗口、每小时对账、探测超时）全部走注入时钟；Range 四态（206 / 416 / 200 / 401）给了可直接粘贴的 `curl` 模板（§0「Range 模板」行，含 `&token=<token>` 与「去掉 `&token=`」两种形态）。
7. 前置是否写成真实仓库状态：是，§0「仓库现状基线」10 行逐条给锚（`migrate.ts:13/25`、`migrate.ts:8`、`schema-v2.ts:2`、`login.js:29`、`main/index.ts:55`、`resource-root.ts:5`、`.gitignore:1-13`、`apps/pc/package.json:18`、PRD `index.md:86`），没有假设「已有 overview/library 页面或已有 library 服务」。

### 6.3 问题项（交 PRD 侧定，本席不裁决）

1. **已裁（2026-12-23，PRD 侧）：Q-4 改用 1 KB 占位，V-5 与 V-6 不再互斥。** V-5 现为「造 10,000 个 1 KB 占位 `.mp4`（非 0 字节）+ 20 个真实样本 → `library_file` 行数 = 10,020」（PRD `index.md:210`），Q-4 备注写明「占位文件必须非 0 字节，否则与「大小 > 0 才入库」的候选判定互斥」（PRD `index.md:20`）；V-6 的「0 字节文件不入库」保持不动（PRD `index.md:211`）。本席已把 TC-B1-02 的造样本命令改成 1 KB 写盘、删掉「按大小 > 0 排除则记冲突」的分支，TC-B1-04 改为「两条应同时绿」。条目编号保留，不再作为阻塞项。
2. **已裁（2026-12-23，PRD 侧）：V-2 已含白名单。** V-2 现为「根目录六条校验逐条拦，白名单固定……`getWhitelist()` 恒为六项且不可写」（PRD `index.md:207`），R-11 由 V-2 正常收口，§2 不再有「暂挂」说明；TC-B0-06 的判据与 V-2 新增句一致。
3. **已裁（2026-12-23，PRD 侧）：V-13 补了鉴权，端点要求会话凭据。** 端点接受 `x-keeper-token` 头或 `?token=` 查询参数（系统播放器只能用后者），完全不带 token 返回 401（PRD `index.md:218`）。本席已把 TC-B2-11..TC-B2-14 的 `curl` 模板统一补 `&token=$tk`（TC-B2-11 另加 `x-keeper-token` 头写法一条），并在 TC-B2-13 内新增「完全不带 token → `401` 且零字节」「无效 token → `401`」两条断言；TC-B2-15 的穿越请求也补了 token，避免先被 401 挡住而测不到路径校验。
4. **待确认：Range 端点落点写了上游参考项目的路径。** PRD §1.3 写「`server/src/http/file-range.ts`」（PRD `index.md:63`），而本仓库没有 `server/src/` 这一层——该路径出自 `architecture.md:337` 的「可直接对照实现的地方」表，指的是参考项目 `D:\Seed\bilibili_favorite_manager` 一类外部工程的目录结构（`architecture.md:327`「它是真 Electron，不是网页壳」）。本席在 TC-B2-11 里把落点写成 `apps/pc/src/main/server/`（现状该目录已有 `index.ts` 与 `routes/`），请 PRD 侧回写这一行的路径。
5. **已裁（2026-12-23，PRD 侧）：V-14 明确右栏两卡按「未启用（P4 / P5）」降级。** V-14 现为「「后台任务」「同步与设备」两卡在 P3 无数据源，按设计稿的降级形态显示「未启用（P4 / P5）」，不造假数据」（PRD `index.md:219`）。本席已把 TC-B3-04 改为直引 V-14，判据要求两卡文案含「未启用」且点名 P4 / P5、且不得造数字。
6. **已裁（2026-12-23，PRD 侧）：Q-3 细化版本表归属。** `library.db` 建 `library_meta`，`user.db` 沿用 P2 的 `meta`（被 `onboarding/progress.ts` 占用），不建 `auth_meta`（PRD `index.md:252`）。R-05 已按此改写；TC-B0-02 删掉「表名沿用 `meta` 则放宽」与「由问题项定」两段，改为确定判据：`library.db` 的表必须叫 `library_meta`，`user.db` 的版本表必须只有 `meta`。
7. **待开发确认：登录跳转没有实现形态，V-16 缺一半机判。** 现状 `login.js:29` 只置 `document.body.dataset.loggedIn = '1'`，页面选择由主进程 `main/index.ts:55`「const page = db && getProgress(db).completed ? 'login' : 'onboarding'」用 `loadFile` 决定，**没有路由**。V-16 只说「登录成功 → 落到概览页；直接开 `overview/index.html` 未登录时回到登录页」，没说跳转是「主进程换 `loadFile`」还是「渲染进程 `location.replace`」。本席按结果出判据（TC-B3-10、TC-B3-11、TC-B3-12、TC-B3-13），不指定实现；但 TC-B3-12 的「刷新/重启仍认」需要服务端会话判定，PRD 未写，属派生形态，需开发确认。

---

## 7 给开发的建议（按批次）

| 批次 | 建议 |
|---|---|
| B0 | 迁移先拆链再建表：`migrate.ts` 现在是 `TARGET_VERSION = 2` + `for (const file of DB_FILES)`（`migrate.ts:13`、`:25`），P3 要么按库给一张 `{ file: { target, migrations } }` 表，要么按库分文件。**别只把 `TARGET_VERSION` 加到 3**——那会让 `library_file` 长进 `user.db`，TC-B0-01 步骤 4 会立刻红。版本表按 Q-3 落：`library.db` 新建 `library_meta`，`user.db` 沿用 P2 的 `meta`（`onboarding/progress.ts` 在用），**不要**为凑「四库同名」再建 `auth_meta`（PRD `index.md:252`；TC-B0-02 步骤 4 会反查）。 |
| B0 | 根目录六条校验要把「拒绝」变成「带原因的拒绝」：现状 `resource-root.ts:5-16` 六条全 `return null`，连哪条错都看不出来（TC-B0-07 要求至少区分三类）。配置写入要真原子（临时文件 → `fsync` → `rename`），`.bak` 在**写之前**拷一份，否则 TC-B0-10 的两级回退没法测。白名单抽成一个导出常量数组，`getWhitelist()` 只读返回，别给写入口（TC-B0-06 会数命中文件数）。 |
| B0 | `fetch-ffprobe.ps1` 用 `Invoke-WebRequest -OutFile <临时名>` + `Get-FileHash -Algorithm SHA256` + 比对 + `Move-Item` 四步，任何一步失败就删临时文件并 `exit 1`；先在临时名上校验、后改名，天然满足「不留半个文件」（TC-B0-12）。解析顺序收成一个 `resolveFfprobe()` 且**三级都可注入**，否则 TC-B0-13 的例 A 只能靠改真实环境变量，跑在 CI 上会互相污染。 |
| B1 | 扫描只落 `pending`，探测走独立队列（并发 2，≥ 4 GB 单列）——这条不只是性能，是 TC-B1-01 与 TC-B1-10 的判据基础。万级样本按 Q-4 用 1 KB 占位（非 0 字节）：占位文件会被候选判定收下、探测大概率 `failed`，但**行必须在**，TC-B1-02 数与 TC-B1-04 的 0 字节排除是两条独立断言。代码里把「候选判定」抽成一个纯函数 `isCandidate(entry)`，别写死在 `readdir` 回调里。 |
| B1 | 30 秒合并窗口与每小时对账都要有可注入的时钟与可替换的 watcher：`setTimeout`/`setInterval` 直接写死会让 TC-B1-07、TC-B1-08 变成只能真等 30 秒与 1 小时。探测缓存键严格用 `path + size + mtime` 三者，别顺手加 `atime`（TC-B1-14 的例 C 会抓）。身份计算导出成纯函数，`ip_` 与 `mat_` 都只吃规范化后的输入（TC-B1-16）。 |
| B1 | 缩略图务必「打开抽屉才抽帧」，别在探测流水线上顺手生成——`ffmpeg` 每样本一次会让万级扫描多出万次子进程，TC-B1-23 就是专门盯这条的。缓存文件名建议 `mat_` 哈希，命中判断看文件是否存在且有内容，不要每次重写（TC-B1-22 比 `LastWriteTime`）。 |
| B2 | 分片按「整片写 + 临时文件 + `fsync` + 改名」实现，失败路径要**保留旧文件**而不是删了重来（TC-B2-04 会打桩让 `rename` 抛错）。`meta.json` 的 `hash` 与 `dataVersion` 必须配套更新：先算新内容与 hash、写临时分片、最后同时换 `meta.json`，否则手机会拿到「新 hash 旧版本号」（TC-B2-02 与 TC-B2-04 一起看）。分桶用 `id` 首字符哈希到 16 组，别用「条目数 / 16」均分，否则同一 id 换数据集会跳桶。 |
| B2 | 删除按 Q-5 的三段顺序写，**不要建 `library_delete_event`**（TC-B2-09 会查表名与代码字符串）；「从库中移除」与「删除文件」做成两个不同函数、两套文案（TC-B2-08）。Range 端点先过鉴权再过 Range：无 token 一律 `401`（零字节），有 token 才解析区间；`?token=` 与 `x-keeper-token` 两条取值路径都要接（系统播放器只能用前者，PRD `index.md:218`）。区间优先用现成库或严格按 RFC 7233 写：`bytes=-N` 是**末尾 N 字节**，不是开头（TC-B2-14 专抓这个）；越界要 `416` + `Content-Range: bytes */<size>`，别退化成 200。路径参数必须在 `realpath` 之后做前缀校验，`..` 与 URL 编码两种形态都要挡（TC-B2-15）；鉴权失败与穿越拒绝要用不同状态码（401 vs 400/403/404），否则 TC-B2-13 与 TC-B2-15 会互相误判。 |
| B3 | 登录跳转用主进程换页最省事（`main/index.ts:55` 已有 `loadFile` 分支，把 `completed ? 'login' : 'onboarding'` 扩成「有会话 → overview」即可），但**会话判定必须读服务端**，不能只看渲染进程的 `dataset.loggedIn`（`login.js:29`），否则 TC-B3-12 的刷新必红。概览页与资源页按 `preview.html` 逐区落，重点三处：抽屉 420px 且无播放键、删除确认四要素、空库与目录丢失两套文案（TC-B3-06、TC-B3-07、TC-B3-08）；右栏「后台任务」「同步与设备」按 V-14 直接写「未启用（P4 / P5）」，别填 0 冒充真实状态（TC-B3-04）。页面里不要自己格式化字节与百分比，一律用服务返回值（TC-B3-05 会看千分位）。 |
| 全批 | 每条自动化用例名带本文件 TC ID（`TC-B1-03` 这种），`pnpm --filter @keeper/pc test` 的输出才能证明「跑了哪条」；人工项截图统一按 TC ID 命名，验收时用文件名就能对账。P3 的 66 条里 52 条可自动化、14 条人工，人工项集中在 B3 与 TC-B0-08，建议 B3 一轮真机点验一次性走完（含 P2 遗留的三条人工项）。 |

---

## 附录 A 术语表（中文解释，必填非空）

| 术语 | 中文解释 |
|---|---|
| R（需求点） | 本席从 PRD 折出的最小可测需求单元，每条必须能追到 F 编号、V 编号与 PRD 小节，并另带一条设计源锚 |
| TC（测试用例） | 一条可独立执行、有明确期望输出的验证动作；本文件每条都含覆盖 / 前置 / 步骤 / 预期 / 判据五要素 |
| 正例 | 在合法输入与正常环境下，验证功能按 PRD 正面要求成立 |
| 负例 | 在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过 |
| 边界 | 处于正常与异常分界的取值或状态（临界时间、阈值两侧、上限第 N 个、空库与故障态、跨批的首启与二启） |
| 直引 | 判据直接来自 PRD 明文（V 判据、F 描述原话，或已裁的 Q-1..Q-6），不改写含义 |
| 派生 | PRD 未明写细节，由本席按 PRD 意图补出的可机判形态，需开发确认 |
| F / V | F 为 PRD §5.1 的功能编号（F-P3-01..14）；V 为 PRD §5.2 的验收判据编号（V-1..V-16） |
| 机判 | 用命令或测试名 + 期望输出自动判定的方式，区别于「人看着像对的」 |
| Range 端点 | 支持 HTTP `Range` 请求头的文件读取接口：带区间回 206 与 `Content-Range`，越界回 416，不带区间回 200 并声明 `Accept-Ranges: bytes`，**不带会话凭据回 401**。凭据可走 `x-keeper-token` 头或 `?token=` 查询参数（系统播放器只能用后者）。本项目的「本地播放」就是它加系统默认播放器，页面里不放播放器 |
| 206 / 416 | 206 = 部分内容（只回请求的那段字节）；416 = 请求范围不可满足（起点超出文件长度） |
| `Content-Range` | 响应头，格式 `bytes <起>-<止>/<总长>`；416 时用 `bytes */<总长>` |
| `probe_state` | 探测状态字段：`pending`（待探）/ `ok`（成功）/ `failed`（失败可重试）/ `unsupported`（格式未知但保留原串） |
| `state` | 物料状态字段：`usable`（可用）/ `orphan`（孤立，没绑到 IP）/ `missing`（索引有磁盘无）/ `duplicate`（同 hash 多路径）；与 `probe_state` 是两个维度，不能混用 |
| `mat_` / `ip_` | `mat_` 是物料 id（路径哈希，路径即身份）；`ip_` 是作品 id（kind + 规范化标题 + 年份 + 季集号哈希） |
| 分片（shard） | `ipinfo/data/` 下按类型切分的 JSON 元数据文件，手机按 `meta.json` 决定要不要拉；本项目「文件与分片是权威，`library_*` 是索引」 |
| `dataVersion` | 分片内容版本号；内容变一次加一，同版本绝不换内容 |
| 8 MB 分桶 | 单个分片序列化后超过 8 MB 时，按 `id` 首字符把条目分到 16 个桶文件里 |
| 合并窗口 | 文件系统变更事件的去抖窗口；本项目 30 秒，窗口内同一文件多次变更只处理一次 |
| 对账 | 定期（每小时）把磁盘真实情况与索引比一遍，补 watcher 漏掉的事件；找不到的文件标 `missing`，不自动删行 |
| 探测缓存键 | `path + size + mtime` 三者的组合；三者都没变就不重新调 `ffprobe` |
| orphan（孤立） | 找不到可绑作品 IP 的物料；保留在库里、标孤立、不下发分片，等用户手动指定或删除 |
| 缩略图缓存 | 打开详情抽屉时抽一帧存到 `%USERPROFILE%\.video-keeper\cache\thumbs\`；不进 `resource`、不进同步、不批量预热 |
| 顶替 / 替换（本文件未用） | 与 P2 的「顶下线」不是一回事：P4 才有双端会话顶替，P3 只有本机登录态 |
| 注入时钟 | 把「现在几点」收成一个可替换的函数，测试里直接改它，不用真等 30 秒 / 1 小时 |
| 不静默成功 | 该失败的时候必须有可观察的失败（非 0 退出、错误码、失败列表、告警日志），不允许「看起来成功了但没做到」 |

## 附录 B 本席自查（10 项，逐行结论）

| # | 条目 | 判定 | 原文摘句（证据） | 依据锚 |
|---|---|---|---|---|
| 1 | SDET 席卡：输入空间核对 | hit | 「每个功能点至少派生 3 条用例，按「正例 / 负例（失败面）/ 边界」三向展开」 | testcase.md:4（N=3 声明）；index.md:187-200（§5.1 十四个 F） |
| 2 | SDET 席卡：状态与转移核对 | hit | 「磁盘文件被绕过应用删除 → 标 `missing`，不自动删行」（本 PRD 的状态转移面：`pending`→`ok`/`failed`、`usable`→`missing`、`orphan` 不转出） | testcase.md TC-B1-09 标题行、TC-B1-12 判据行；index.md:234（§6 风险「索引与磁盘漂移」） |
| 3 | SDET 席卡：失败面核对 | hit | 「在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过」 | testcase.md 附录 A「负例」行；index.md:218（V-13 的 416 分支） |
| 4 | SDET 席卡：判据来源核对 | hit | 「直引 = PRD 明文可机判；派生 = PRD 未写细节，由本席按 PRD 意图补」 | testcase.md §0「判据来源标注」行；index.md:206-221（§5.2 全表） |
| 5 | SDET 席卡：确定性核对 | hit | 「耗时只记日志，不做时间断言」 | testcase.md §0「万级样本」行；index.md:20（§0 Q-4 行） |
| 6 | SDET 席卡：回归资产核对 | hit | 「每条自动化用例要能落到具体命令：PC 侧统一 `pnpm --filter @keeper/pc test`，并约定测试名里包含本用例 ID」 | testcase.md §0「测试名带 TC ID」行；apps/pc/package.json:18「"test": "node --test"」 |
| 7 | SDET 席卡：判别力核对 | hit | 「`bad.mp4` 的 `probe_state = failed`，`probe_json` 为空；3 个好样本 `probe_state = ok`」（判别力靠「同一批里好文件仍 ok」把「一刀切标 failed」挡掉） | testcase.md TC-B1-12 判据行；index.md:213（V-8） |
| 8 | SDET 席卡：盲点雷达核对 | hit | 「请求路径限定在 `resource` 白名单内；`../`、绝对路径、URL 编码穿越均被拒」 | testcase.md R-56 行；architecture.md:336「本地 API token 守卫…白名单豁免」 |
| 9 | SDET 席卡：覆盖账核对 | hit | 「负例 + 边界 = `23 + 17 = 40` ≥ 正例 `26`」 | testcase.md §5.1 说明第 2 条；index.md:204（§5.2 判据表） |
| 10 | SDET 席卡：出题分支覆盖核对 | hit | 「V-1..V-16 在 §2 是否齐全：齐全（16 行逐条对应）」 | testcase.md §6.2 自检第 1 条、§2 V 覆盖表；index.md:206-221（§5.2 全表） |

- 问题项（正文）：见 §6.3，共 7 条，最终状态 = 已裁 5 条（1 0 字节互斥、2 白名单无 V、3 Range 鉴权口径、5 概览右栏无数据源、6 版本表命名）+ 待确认 2 条（4 Range 落点路径错位、7 登录跳转缺实现形态）。
- 问题项（附录）：全过、无问题。
- 术语中文解释：非空（附录 A 共 26 行）。
- 越界处置：本轮无越界动作；只写了本文件，未改 PRD（`docs/prds/20261223205731-p3-library-local-playback/index.md` 只读）、未改上游设计稿、未写 `progress.md` / `gate-record.md` / `data/`，未执行任何命令（本席未授命令权限，§6.1 的计数命令交由执行人复跑）。
