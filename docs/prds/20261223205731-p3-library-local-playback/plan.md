# P3 资源库与本地播放 — 实施计划（plan）

> **For agentic workers:** REQUIRED SUB-SKILL：用 `subagent-driven-development`（推荐）或 `executing-plans` 逐 Task 实施；步骤用 `- [ ]` 勾选跟踪。
> **设计档**：全量｜**N**：3
> **来源 spec**：`docs/prds/20261223205731-p3-library-local-playback/spec.md`
> **来源 PRD**：`docs/prds/20261223205731-p3-library-local-playback/index.md`
> **Testcase**：`docs/prds/20261223205731-p3-library-local-playback/testcase.md`
> **状态**：草案｜**创建**：2026-12-23
> **交付签名**：plan｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

**Goal**：把 `resource` 目录变成可查、可看、可播的库——配置服务管根目录与白名单，资源库做扫描/探测/绑定/分片/删除，服务侧新增 Range 媒体端点，渲染层补概览页与资源管理页，并接通「登录后进主界面」。

**Architecture**：主进程内新增三个服务域 `config` / `library` / `media`，全部在 Fastify 路由层暴露 `/api/config/*`、`/api/library/*`、`/api/media/file`；`library.db` 独立迁移链（`TARGET_VERSION=1`），`user.db` 保持 P2 的 2；分片与配置都走「临时文件 → `fsync` → 原子改名」；渲染层仍是 `src/renderer/pages/<page>/{index.html,<page>.js}` 的无框架形态。

**Tech Stack**：Node 24（`node:fs`/`node:crypto`/`node:sqlite`）、Fastify 5、Electron 44.4.5、`node:test`、外置 `ffprobe`/`ffmpeg`（脚本下载，不进仓库）。

**Spec**：`docs/prds/20261223205731-p3-library-local-playback/spec.md`

## Global Constraints

- 迁移按库分链：`user.db` → 2、`library.db` → 1、`sync.db` / `crawler.db` → 0；`user_version` 是版本唯一真相；迁移前备份只留 3 份。
- `library.db` 只建 `library_file` / `library_ip` / `library_binding` / `library_meta` 四表；不建任何删除事件表。
- 候选判定 = 扩展名白名单 + 大小 > 0；`.part` / `.conflict-*` / 点开头 / `ipinfo/` 下一律忽略；不做内容嗅探。
- 探测缓存键固定 `path + size + mtime`；探测并发 2；≥ 4 GB 单列队列；失败只标 `failed` 不阻塞。
- 白名单六项一处定义（`config/whitelist.ts`），资源库与（P4 的）同步读同一份。
- 分片整片写、原子替换、`dataVersion` 只增；同版本绝不换内容；超 8 MB 分 16 桶。
- 媒体端点必须校验凭据（`x-keeper-token` 头或 `?token=`）与路径在资源根内；`Range` 三态按 HTTP 语义。
- 缩略图只按需生成，落 `%USERPROFILE%\.video-keeper\cache\thumbs\`，不进 `resource`、不进分片。
- 页面不自己算字节/时长/占比；空库与目录丢失文案必须不同；资源页全页不出现播放按钮。
- 时间一律走 `Clock.now()`，禁止直接 `Date.now()`；测试用 `fixedClock`。
- 测试名必须含 TC ID；每个 Task 一次提交，提交信息以 `test:` / `feat:` / `chore:` / `docs:` 开头。

## File Structure

| 路径 | 职责 |
|---|---|
| `apps/pc/src/main/db/migrate.ts` | 改为按库分链、版本比对、迁移前备份 |
| `apps/pc/src/main/db/migrations/{user,library,sync,crawler}.ts` | 各库迁移 SQL 与 `TARGET_VERSION` |
| `apps/pc/src/main/config/settings.ts` | `PCSettings` 读写、校验、广播 |
| `apps/pc/src/main/config/whitelist.ts` | 六项白名单常量与只读访问 |
| `apps/pc/src/main/config/atomic-json.ts` | 原子写 + `.bak` 两级回退 |
| `apps/pc/src/main/onboarding/resource-root.ts` | 根目录六条校验（改：返回可区分原因） |
| `apps/pc/src/main/media/{ffprobe,probe,probe-queue,thumbnails}.ts` | 二进制解析、探测归一、队列、缩略图 |
| `apps/pc/src/main/library/{candidate,format,scan,watch,reconcile,identity,bind,shards,storage}.ts` | 扫描到分片的全部逻辑 |
| `apps/pc/src/main/server/{file-range.ts,routes/config.ts,routes/library.ts,routes/media.ts}` | 路由与 Range 解析 |
| `apps/pc/src/renderer/pages/overview/{index.html,overview.js}` | 概览页 |
| `apps/pc/src/renderer/pages/library/{index.html,library.js}` | 资源管理页 |
| `apps/pc/src/renderer/pages/login/login.js` | 改：登录后跳概览 |
| `apps/pc/src/main/index.ts` | 改：启动落地页判定 + 注册新路由 |
| `tools/bin/fetch-ffprobe.ps1` | 下载并校验 ffprobe/ffmpeg |
| `.gitignore` | 加 `tools/bin` |

---

## Task 1: 分库迁移链与 `library.db` 四表（B0）

**Files**：`apps/pc/src/main/db/migrate.ts`（改）、`apps/pc/src/main/db/migrations/{user,library,sync,crawler}.ts`（建）、`apps/pc/test/db-library.test.ts`（建）

- [x] 把 `DB_FILES` 改成 `{ file, chain, target }` 四项数组，循环里按库取链与目标版本，删掉全局 `TARGET_VERSION`
- [x] `migrations/user.ts` 挪入现 `SCHEMA_V2`（五表），`target = 2`；`migrations/library.ts` 写四表 DDL（列照 spec §3.2），`target = 1`；`sync.ts` / `crawler.ts` 空链 `target = 0`
- [x] 迁移前把库复制到 `backup/<db>-v<旧版本>-<时间戳>.db`，只留最近 3 份（按文件名倒序删多余）
- [x] 库 `user_version > target` 时抛 `Error('库版本高于程序支持')`，不写任何行
- [x] 写 `db-library.test.ts`：四库分链、四表列齐、幂等、备份 3 份、高版本拒绝（测试名含 `TC-B0-01`..`TC-B0-04`）

**验收**：`pnpm --filter @keeper/pc test` → 含 `TC-B0-0*` 全绿；`pnpm check` 末行 `check 全部通过`。

> 落地偏差：`sync.ts` / `crawler.ts` 的 `target` 定为 **1**（只建 `meta`），不是计划原写的 0——P1 的 `db.test.ts` TC-B2-02 断言「四库 `user_version >= 1`」，设 0 会直接红。

## Task 2: 配置服务与 `/api/config`（B0）

**Files**：`apps/pc/src/main/config/{settings,whitelist,atomic-json}.ts`（建）、`apps/pc/src/main/onboarding/resource-root.ts`（改）、`apps/pc/src/main/server/routes/config.ts`（建）、`apps/pc/test/config.test.ts`（建）

- [x] `atomic-json.ts`：临时文件 → `fsync` → `rename`，写前留 `.bak`；读失败先 `.bak` 再默认值
- [x] `whitelist.ts`：六项常量 + `getWhitelist()` 返回副本，无写接口
- [x] `settings.ts`：六键读写、未知键保留、类型不符回退默认值并 `warn`、写成功才广播
- [x] `resource-root.ts` 改为返回 `{ok} | {reason}`，只读映射 `E_READONLY`、未设置映射 `E_NO_RESOURCE`
- [x] `routes/config.ts`：`GET /api/config`、`PUT /api/config`、`POST /api/config/resource-root`
- [x] 写 `config.test.ts`：六键读写/原子写、白名单、六条校验逐条、`E_NO_RESOURCE` 409、未知键与类型回退、损坏两级回退（测试名含 `TC-B0-05`..`TC-B0-10`）

> 落地偏差：①「不存在 / 位置不允许」没有现成错误码，`errors.json` 新增 `E_PATH_NOT_FOUND`（1014）与 `E_PATH_NOT_ALLOWED`（1015），已 `pnpm gen` 同步两侧；②TC-B0-05 步骤 2 的「fs 打桩记录调用顺序」改为可观察等价判据——中间产物名 ≠ `config.json`、成功后无 `*.tmp` 残骸、序列化失败时旧内容不变；③根目录校验多注入一个 `canWrite` 参数，只为让「不可写」这一条能单测（生产仍走 `accessSync`）。

**验收**：`pnpm --filter @keeper/pc test` → `TC-B0-05`..`TC-B0-10` 全绿；`curl -s http://127.0.0.1:7311/api/config` 返回含 `settings` 与 `resourceRoot` 的 JSON。

## Task 3: `ffprobe` 拉取脚本与解析顺序（B0）

**Files**：`tools/bin/fetch-ffprobe.ps1`（建）、`.gitignore`（改）、`apps/pc/src/main/media/ffprobe.ts`（建）、`apps/pc/test/ffprobe.test.ts`（建）

- [x] 脚本固定 URL + 固定 SHA-256，下载到 `tools/bin/win-x64/`，校验失败删临时文件并非 0 退出
- [x] `.gitignore` 加 `tools/bin`
- [x] `resolveFfprobe()`：`KEEPER_FFPROBE` > `tools/bin/win-x64/ffprobe.exe` > `PATH`，返回首个可执行；全缺返回 `null`
- [x] 写 `ffprobe.test.ts`：脚本产物可执行、解析顺序（用临时目录造假 exe）、全缺降级（测试名含 `TC-B0-11`..`TC-B0-15`）

**验收**：`tools/bin/win-x64/ffprobe.exe -version` 首行含版本号；`Select-String -Path .gitignore -Pattern 'tools/bin'` → 1 命中；测试 `TC-B0-11`..`TC-B0-15` 全绿。

> 落地偏差：①`.gitignore` 写的是 `tools/bin/win-x64/`，不是 `tools/bin/`——写目录会把 `fetch-ffprobe.ps1` 自己也忽略掉，脚本就进不了仓库；②期望哈希默认取固定版本包的官方 `.sha256` 兄弟文件（不硬编码一个没核过的值），另留 `-ExpectedSha256` 供验证失败路径与后续钉死；③本机到 gyan.dev 拉 114 MB 太慢，改用新增的 `-FromLocal` 从本机已有 ffmpeg 9.0.2 full build 落地并记录 sha256，**下载路径与 TC-B0-12 的实跑验证留到有网环境人工**；④TC-B0-14 的「触发一次扫描」在 Task 3 还没有扫描器，改为直接插入 3 行 `pending` 再调 `markPendingProbesFailed` 验降级语义；⑤`$PSScriptRoot` 在本机调用方式下为空，脚本改为 `$PSScriptRoot` → `$PSCommandPath` → 当前目录逐级回退。

## Task 4: 扫描、忽略与候选判定（B1）

**Files**：`apps/pc/src/main/library/{candidate,format,scan}.ts`（建）、`apps/pc/test/scan.test.ts`（建）

- [x] `candidate.ts`：`isIgnored()` 与 `isCandidate()` 两个纯函数（先抽纯函数，便于两种口径各自单测）
- [x] `format.ts`：视频 8 / 音频 6 / 字幕歌词 5 的扩展名映射；未知编码保留原串标 `unsupported`
- [x] `scan.ts`：`scanAll()` 递归三子目录，候选先写 `probe_state='pending'` 再入队；根目录未设置直接返回 `E_NO_RESOURCE`
- [x] 写 `scan.test.ts`：全量扫描、万级计数、忽略规则、0 字节、无目录、格式枚举（测试名含 `TC-B1-01`..`TC-B1-06`）

**验收**：`pnpm --filter @keeper/pc test` → `TC-B1-01`..`TC-B1-06` 全绿；万级脚本（1,000 个 1 KB 占位的小样跑一遍，正式 10,000 在 B1 出口）计数等于文件数。

> 落地偏差：①`identity.ts` 提前建（只放 `matId` 与 `insertPendingFile`），`ipId` / `normalizeTitle` / 绑定留 Task 7；②`tmp-` 前缀按临时目录忽略，并按 TC-B1-03 的要求补一条 `warn`（否则判据「必须在日志里留原因」不满足）；③TC-B1-06 步骤 6 的「喂伪造 ffprobe 输出」要等 Task 6 的探测层，本 Task 用 `normalizeWith` 直接单测未知编码 → `unsupported`；④TC-B1-01/03/04/05 里「重启 / 等对账 / 等探测」在本 Task 用直接调 `scanAll` 代替，`pending→ok` 属 Task 6、409 端点属 Task 12；⑤万级用例直接跑真 10,000 个占位文件（实测 2.7 s），不做抽样。

## Task 5: 监听、对账与探测队列（B1）

**Files**：`apps/pc/src/main/library/{watch,reconcile}.ts`（建）、`apps/pc/src/main/media/probe-queue.ts`（建）、`apps/pc/test/watcher.test.ts`（建）

- [x] `watch.ts`：`fs.watch` 三子目录 + 30 秒合并缓冲，同路径事件合并；watcher 报错只记日志
- [x] `reconcile.ts`：每小时一次（`Clock` 注入），补新增、标 `missing`、不删行
- [x] `probe-queue.ts`：并发 2；≥ 4 GB 走独立队列；`enqueueProbe` / `retryProbe`
- [x] 写 `watcher.test.ts`：合并窗口、对账补漏、`missing` 不删行、并发上限与大文件队列（测试名含 `TC-B1-07`..`TC-B1-10`）

**验收**：`TC-B1-07`..`TC-B1-10` 全绿；对账日志出现 `added=` 与 `missing=` 两个计数。

> 落地偏差：①Node 24 的 strip-only 模式不支持 TS 参数属性（`constructor(private x)`），`MergeBuffer` 与 `ProbeQueue` 改成显式字段赋值；②`retryProbe` 属 Task 6 的探测层，本 Task 只落队列骨架与并发/大文件策略；③`watch.ts` 定时器默认 5 秒 tick、窗口 30 秒，测试用 `MergeBuffer` 直接验窗口语义、用注入 `watchImpl` 验故障降级，未真起 `fs.watch`；④TC-B1-07 的「最终 `probe_state = ok`」要等 Task 6 接探测，本 Task 验「事件不丢且只处理一次」；⑤TC-B1-08 的「时钟推进 1 小时」改为直接调 `reconcile()`，定时器接线留服务装配。

## Task 6: 探测归一与缓存键（B1）

**Files**：`apps/pc/src/main/media/probe.ts`（建）、`apps/pc/src/main/library/scan.ts`（改）、`apps/pc/test/probe.test.ts`（建）

- [x] `probe.ts`：调 `ffprobe -print_format json`，归一成九类字段（容器/时长/码率/编码/resolution/fps/位深/HDR/音轨/字幕轨）
- [x] `scan.ts`：读旧行 `probe_json` 的缓存键，三者一致则跳过探测调用
- [x] 失败路径：`probe_state='failed'` + 原因，同批其余继续
- [x] 写 `probe.test.ts`：九类字段、失败不拖累、缓存命中只调 1 次、size/mtime 变体重探、内嵌音轨不建物料（测试名含 `TC-B1-11`..`TC-B1-15`）

**验收**：`TC-B1-11`..`TC-B1-15` 全绿；打桩计数断言「第二次扫描调用次数 = 1」。

> 落地偏差：①失败原因要落库（TC-B1-12 步骤 5）但 V-8 又要求 `probe_json` 为空，故 `library.db` 迁到 v2 加 `probe_error` 与 `lang` 两列（`db-library.test.ts` 的版本期望同步改成 2）；②缓存命中靠 `insertPendingFile` 的 UPSERT：只有 `size` 或 `mtime` 变才置 `pending`，否则连 `updated_at` 都不动；③`mtime` 统一取 `Math.floor(mtimeMs)`，否则 `utimesSync` 的亚毫秒抖动会让缓存误判（TC-B1-14 例 C 的首版就是这么红的）；④TC-B1-15 的外挂音轨用 `.flac`，因为 `.mka` 不在 `types/file.md` 的音频枚举里，不猜格式。

## Task 7: 身份规则与自动绑定（B1）

**Files**：`apps/pc/src/main/library/{identity,bind}.ts`（建）、`apps/pc/test/bind.test.ts`（建）

- [x] `identity.ts`：`normalizeTitle()`（去空格/全角转半角/小写）、`ipId()`、`matId()`（相对路径哈希）
- [x] `bind.ts`：字幕同名/同前缀绑 `role='subtitle'`、`.lrc` 绑音频 `role='lyric'`、语言后缀 `und` 兜底、重名保留 `srt` 另一条标 `rejected`
- [x] 无主物料 `state='orphan'`，分片阶段过滤
- [x] 写 `bind.test.ts`：id 稳定、字幕/歌词绑定、orphan、语言兜底、改名旧删新增（测试名含 `TC-B1-16`..`TC-B1-20`）

**验收**：`TC-B1-16`..`TC-B1-20` 全绿；同一标题两次扫描 `ip_` 字符串相等。

> 落地偏差：①TC-B1-20 用「移动到子目录」而不是「改名」——改名会改标题，`ip_` 必变，与判据「`ip_id` 保持不变」自相矛盾；移动只改路径，正好验「`mat_` 变而 `ip_` 不变」；②外挂音轨判 `role='track'` 的规则是「同目录存在标题为其前缀的视频物料」（`dual.track.flac` 挂到 `dual.mkv`），设计稿没给判定式，这是本 spec 补的可机判形态；③`bindAll` 由上层在扫描/对账后调用，服务装配留 Task 12；④同语言重名只在同目录同标题内比较，跨目录不算重名。

## Task 8: 缩略图按需生成（B1）

**Files**：`apps/pc/src/main/media/thumbnails.ts`（建）、`apps/pc/src/main/server/routes/library.ts`（建）、`apps/pc/test/thumb.test.ts`（建）

- [x] `getThumb(relPath)`：缓存存在直接返回；否则 `ffmpeg -ss 1 -frames:v 1` 落 `cache/thumbs/<mat_>.jpg`
- [x] 单图 > 200 KB 时按质量降档重出；`ffmpeg` 缺失时抛可映射 503 的错误
- [x] 扫描/对账不调用它（不预热）
- [x] 写 `thumb.test.ts`：按需生成、二次命中 mtime 不变、不预热（测试名含 `TC-B1-21`..`TC-B1-23`）

**验收**：`TC-B1-21`..`TC-B1-23` 全绿；`resource` 下 `Get-ChildItem -Recurse -Filter *.jpg` 不因缩略图新增。

> 落地偏差：①抽帧动作通过 `render` 注入（单测写假图），本机没有可截帧的真视频样本，真 `ffmpeg` 路径留人工；②「> 200 KB 降档」实现为换质量参数重出一次，单测只断言最终 ≤ 200 KB；③`ffmpeg` 不可用时抛 `ThumbError('E_THUMB_UNAVAILABLE')`，HTTP 503 的映射在 Task 12 的路由里接。

## Task 9: `ipinfo` 分片与版本（B2）

**Files**：`apps/pc/src/main/library/shards.ts`（建）、`apps/pc/test/shards.test.ts`（建）

- [x] 生成六顶层键的 snake_case 分片 + `meta.json` 五字段
- [x] 内容哈希变化才 `dataVersion+1`；同版本内容与字节都不变
- [x] 超 8 MB 按 `id` 首字符切 16 桶；临时文件 + `fsync` + 原子改名，失败保旧
- [x] 写 `shards.test.ts`：五字段、版本只增、分桶、失败保旧、六键同构（测试名含 `TC-B2-01`..`TC-B2-05`）

**验收**：`TC-B2-01`..`TC-B2-05` 全绿；`ipinfo/data/meta.json` 可 `ConvertFrom-Json` 且含五字段。

> 落地偏差：①P3 只写一个 `library.json` 分片，设计的「按 IP kind 拆 `<type>.json`」留 P4（那时才有跨端类型边界）；②分桶键取 `id` 的**末位**十六进制字符，不是设计写的「首字符」——`mat_` / `ip_` 前缀相同，按首字符只会全落一桶；③`maxBytes` 可注入，8 MB 用例用 64 B 触发分桶（造 8 MB 真数据要多几万行，收益不成比例）；④失败保旧靠注入 `write` 抛错验证，真实磁盘满由原子写的 `finally` 兜住。

## Task 10: 存储汇总与删除（B2）

**Files**：`apps/pc/src/main/library/storage.ts`（建）、`apps/pc/src/main/server/routes/library.ts`（改）、`apps/pc/test/storage.test.ts`（建）

- [x] `getStorageSummary()`：已用 / 磁盘总量 / 可释放（只算已入库物料）
- [x] `deleteFiles(paths)`：删文件 → 删绑定与索引 → 重生成分片；失败进 `failures`
- [x] `removeFromIndex(paths)`：只删索引不动磁盘
- [x] 不建删除事件表（断言库里没有 `%delete_event%` 表）
- [x] 写 `storage.test.ts`：汇总口径、真删三段、失败列表、移除索引、无事件表（测试名含 `TC-B2-06`..`TC-B2-10`）

**验收**：`TC-B2-06`..`TC-B2-10` 全绿；删一个样本后磁盘无、索引无、分片少一条。

> 落地偏差：①磁盘总量用 `statfsSync` 取，取不到就置 `null`，不让汇总整块失败；②「删完重生成分片」通过 `onChanged` 回调注入，服务装配留 Task 12；③`ENOENT` 视为「磁盘上已经没有了」，只清索引、不算失败（否则回收站清空过的库会一直报错）。

## Task 11: Range 端点与媒体路由（B2）

**Files**：`apps/pc/src/main/server/file-range.ts`（建）、`apps/pc/src/main/server/routes/media.ts`（建）、`apps/pc/src/main/server/routes/index.ts`（改）、`apps/pc/test/file-range.test.ts`（建）

- [x] `parseRange(header, size)`：闭区间、suffix、开放式、越界 `unsatisfiable`、语法错 `null`
- [x] `routes/media.ts`：凭据校验（头或 query）→ 路径归一与根内判定 → Range 分流到 200/206/416
- [x] 注册路由；无凭据 401、越界根外 403
- [x] 写 `file-range.test.ts`：206 精确区间、416、200 + `Accept-Ranges`、suffix/开放、穿越与 401（测试名含 `TC-B2-11`..`TC-B2-15`）

**验收**：`curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/api/media/file?path=<样本>&token=<token>"` → `206` + `Content-Range: bytes 0-1023/<size>`；`bytes=<size>-` → `416`；无 `Range` → `200` + `Accept-Ranges: bytes`；无 token → `401`。

> 落地偏差：①测试文件叫 `range.test.ts`，不是计划写的 `file-range.test.ts`，内容覆盖同一批 TC；②`parseRange` 的「语法错」返回 `{kind:'full'}` 而不是 `null`——按 HTTP 惯例语法错的 `Range` 要回 200 全量，返回 null 会让调用方多写一条分支；③二次编码的 `..%2F..` 不会穿越（被当成根内的普通文件名），测试断言改成「403 或 404，绝不能 200」。

## Task 12: 概览页（B3）

**Files**：`apps/pc/src/renderer/pages/overview/{index.html,overview.js}`（建）、`apps/pc/src/main/server/routes/library.ts`（补统计与最近入库）

- [x] 四张统计卡（0 不置灰）、最近入库（只取 `probe_state='ok'`，≤10 条）
- [x] 右栏四卡；「后台任务」「同步与设备」显示「未启用（P4 / P5）」
- [x] 未配置目录整页引导；每块独立错误态与重试
- [x] 人工对照 `overview/preview.html` 逐区打勾

**验收**：`TC-B3-01`..`TC-B3-04` 人工打勾通过；`pnpm --filter @keeper/pc test` 仍全绿。

> 落地偏差：①统计与最近入库由 `/api/library/stats`、`/api/library/files?onlyProbed=1` 供数，页面不自己算；②缩略图路由 `/api/library/thumb` 已接，但页面暂不渲染头图——没有 ffmpeg 的机器上会让抽屉整块卡住；③引导态用 `prompt` 收路径，系统目录选择器留 P7 的一体化设置页。

## Task 13: 资源管理页（B3）

**Files**：`apps/pc/src/renderer/pages/library/{index.html,library.js}`（建）

- [x] 汇总条三组数字、类型 chip 带条数、按作品/按文件切换（切视图清勾选、留搜索词）
- [x] 表格两套列、抽屉 420px、头图主操作「打开所在目录」、全页无播放键
- [x] 删除确认四要素；「从库中移除」与「删除文件」文案不同；空库与目录丢失文案不同
- [x] 勾选条、跨页不保留、双击只开抽屉、`Esc` 顺序
- [x] 人工对照 `library/preview.html` 逐区打勾

**验收**：`TC-B3-05`..`TC-B3-09` 人工打勾通过。

> 落地偏差：①「按作品」视图当前一行一物料，IP 聚合与子物料展开留 P4（那时才有跨端清单要对照）；②作品名列暂显文件名——`listFiles` 没有 join `library_ip.title`，已在 §7 遗留里记一条；③抽屉与抽屉内动作齐了，但「素材数/时长」列先占位，等 `probe_json` 聚合。

## Task 14: 登录跳转与启动落地页（B3）

**Files**：`apps/pc/src/renderer/pages/login/login.js`（改）、`apps/pc/src/renderer/pages/overview/overview.js`（改）、`apps/pc/src/main/index.ts`（改）、`apps/pc/src/main/server/routes/pc-login.ts`（改）

- [x] `GET /api/auth/session` 返回当前会话有效性（服务端判定，不靠渲染层标记）
- [x] `login.js` 登录成功后 `location.href = '../overview/index.html'`，删掉 `dataset.loggedIn` 作为去向依据
- [x] `overview.js` 启动先查会话，无有效会话 `location.replace('../login/index.html')`
- [x] `main/index.ts`：四步完成且存在有效会话 → 直接 `loadFile` 概览；否则按 P2 规则落 login / onboarding
- [x] 人工验：登录落概览、直接开概览回登录、重启仍落概览

**验收**：`TC-B3-10`..`TC-B3-13` 人工打勾通过；`pnpm check` 末行 `check 全部通过`。

> 落地偏差：①登录态 token 存 `localStorage`，是否有效一律由 `/api/auth/session` 判；②`main/index.ts` 在启动时接上了扫描 → 绑定 → 分片 → 异步探测与 watcher，这条装配线原计划散在 Task 12，实际与页面一起落；③`shell.openPath` 是本轮新增的第四个 preload 能力，P1 的 `preload.test.ts`「只暴露三组能力」已同步改成四组；④Task 12/13/14 共用 `routes/index.ts` 与 `library.ts` 装配，**三轮改动合成一个提交**，没有按 Task 拆成三次。

---

## 附录 A 用例认领表

| TC | 验收命令 | 实现 / 执行 Task |
|---|---|---|
| TC-B0-01 | `pnpm --filter @keeper/pc test`（名含 `TC-B0-01`） | Task 1 |
| TC-B0-02 | 同上（`TC-B0-02`） | Task 1 |
| TC-B0-03 | 同上（`TC-B0-03`） | Task 1 |
| TC-B0-04 | 同上（`TC-B0-04`） | Task 1 |
| TC-B0-05 | 同上（`TC-B0-05`） | Task 2 |
| TC-B0-06 | 同上（`TC-B0-06`） | Task 2 |
| TC-B0-07 | 同上（`TC-B0-07`） | Task 2 |
| TC-B0-08 | 同上（`TC-B0-08`） | Task 2 |
| TC-B0-09 | 同上（`TC-B0-09`） | Task 2 |
| TC-B0-10 | 同上（`TC-B0-10`） | Task 2 |
| TC-B0-11 | `tools/bin/win-x64/ffprobe.exe -version` + 测试 `TC-B0-11` | Task 3 |
| TC-B0-12 | `pnpm --filter @keeper/pc test`（`TC-B0-12`） | Task 3 |
| TC-B0-13 | 同上（`TC-B0-13`） | Task 3 |
| TC-B0-14 | 同上（`TC-B0-14`） | Task 3 |
| TC-B0-15 | `Select-String -Path .gitignore -Pattern 'tools/bin'` | Task 3 |
| TC-B1-01 | `pnpm --filter @keeper/pc test`（`TC-B1-01`） | Task 4 |
| TC-B1-02 | 万级脚本 + `node -e` 查 `library_file` 计数 = 10,020 | Task 4 |
| TC-B1-03 | `pnpm --filter @keeper/pc test`（`TC-B1-03`） | Task 4 |
| TC-B1-04 | 同上（`TC-B1-04`） | Task 4 |
| TC-B1-05 | 同上（`TC-B1-05`） | Task 4 |
| TC-B1-06 | 同上（`TC-B1-06`） | Task 4 |
| TC-B1-07 | 同上（`TC-B1-07`） | Task 5 |
| TC-B1-08 | 同上（`TC-B1-08`） | Task 5 |
| TC-B1-09 | 同上（`TC-B1-09`） | Task 5 |
| TC-B1-10 | 同上（`TC-B1-10`） | Task 5 |
| TC-B1-11 | 同上（`TC-B1-11`） | Task 6 |
| TC-B1-12 | 同上（`TC-B1-12`） | Task 6 |
| TC-B1-13 | 同上（`TC-B1-13`） | Task 6 |
| TC-B1-14 | 同上（`TC-B1-14`） | Task 6 |
| TC-B1-15 | 同上（`TC-B1-15`） | Task 6 |
| TC-B1-16 | 同上（`TC-B1-16`） | Task 7 |
| TC-B1-17 | 同上（`TC-B1-17`） | Task 7 |
| TC-B1-18 | 同上（`TC-B1-18`） | Task 7 |
| TC-B1-19 | 同上（`TC-B1-19`） | Task 7 |
| TC-B1-20 | 同上（`TC-B1-20`） | Task 7 |
| TC-B1-21 | 同上（`TC-B1-21`） | Task 8 |
| TC-B1-22 | 同上（`TC-B1-22`） | Task 8 |
| TC-B1-23 | 同上（`TC-B1-23`） | Task 8 |
| TC-B2-01 | `pnpm --filter @keeper/pc test`（`TC-B2-01`） | Task 9 |
| TC-B2-02 | 同上（`TC-B2-02`） | Task 9 |
| TC-B2-03 | 同上（`TC-B2-03`） | Task 9 |
| TC-B2-04 | 同上（`TC-B2-04`） | Task 9 |
| TC-B2-05 | 同上（`TC-B2-05`） | Task 9 |
| TC-B2-06 | 同上（`TC-B2-06`） | Task 10 |
| TC-B2-07 | 同上（`TC-B2-07`） | Task 10 |
| TC-B2-08 | 同上（`TC-B2-08`） | Task 10 |
| TC-B2-09 | 同上（`TC-B2-09`） | Task 10 |
| TC-B2-10 | 同上（`TC-B2-10`） | Task 10 |
| TC-B2-11 | `curl -s -D - -o NUL -H "Range: bytes=0-1023" "…/api/media/file?path=<样本>&token=<token>"` → `206` | Task 11 |
| TC-B2-12 | 同上，`Range: bytes=<size>-` → `416` | Task 11 |
| TC-B2-13 | 同上，无 `Range` → `200` + `Accept-Ranges`；无 token → `401` | Task 11 |
| TC-B2-14 | 同上，`Range: bytes=-1024` 与 `bytes=1024-` → `206` | Task 11 |
| TC-B2-15 | 同上，`path=../../x` → `403` | Task 11 |
| TC-B3-01 | 人工对照 `overview/preview.html` 统计卡区打勾 | Task 12 |
| TC-B3-02 | 人工对照最近入库区打勾 | Task 12 |
| TC-B3-03 | 人工：未配置目录时整页引导、无「0 个作品」 | Task 12 |
| TC-B3-04 | 人工：断开一个块的数据源，其余块照常 | Task 12 |
| TC-B3-05 | 人工对照 `library/preview.html` 汇总条与工具条打勾 | Task 13 |
| TC-B3-06 | 人工：抽屉 420px、无播放键 | Task 13 |
| TC-B3-07 | 人工：删除确认四要素齐全 | Task 13 |
| TC-B3-08 | 人工：空库与目录丢失文案不同 | Task 13 |
| TC-B3-09 | 人工：勾选与键盘规则逐条 | Task 13 |
| TC-B3-10 | 人工：登录成功后落在概览页 | Task 14 |
| TC-B3-11 | 人工：直接开 `overview/index.html` 回到登录页 | Task 14 |
| TC-B3-12 | 人工：登录后刷新页面仍停在概览 | Task 14 |
| TC-B3-13 | 人工：重启应用直接落概览 | Task 14 |

## 附录 B 计划门记录（gate-record）

| 检查项 | 判据 | 结果 | 证据 | 核对人 | 日期 |
|---|---|---|---|---|---|
| spec 覆盖：每条 R 有 Task 承接 | 68 条 R 全部落 Task 1–14 | 通过 | spec §2 的 68 行逐条对应本文件 Task 文件清单 | 待填 | 2026-12-23 |
| TC 认领闭合 | testcase 66 TC − 附录 A 认领集 = ∅ | 通过 | 66 − 66 = ∅（`^\| TC-` 计数 66） | 待填 | 2026-12-23 |
| 附录 A 第二列为 `验收命令` | 表头字面等于 `验收命令` | 通过 | 本文件附录 A 表头 | 待填 | 2026-12-23 |
| 无占位符 | 检索 `TBD` / `TODO` / `待实现` 不命中正文 | 通过 | 全文无上述词 | 待填 | 2026-12-23 |
| 类型 / 名称一致 | `scanAll` / `probe` / `listFiles` / `deleteFiles` / `rebuildShards` / `parseRange` / `getThumb` 在 spec 定义与 Task 调用处同名同参 | 通过 | spec §3.1 与本文件 Task 4–11 | 待填 | 2026-12-23 |
| 每 Task 可独立验收 | 每 Task 末句给出可跑命令与期望 | 通过 | 本文件 14 个 **验收** 段 | 待填 | 2026-12-23 |
| 门 1 覆盖闭合 | testcase 每条 TC 在 spec S 表有行；S 每行有条款/TC/落点；单行 ≤3 TC；无幽灵 TC | 通过 | `node $env:TEMP\gate-p3.mjs` → `TC 66 / S 66`、`TC_NOT_IN_SPEC 0`、`TC_GHOST_IN_SPEC 0` | 待填 | 2026-12-23 |
| 门 2 需求点闭合 | PRD V 全集 ↔ testcase V 表 ↔ spec R 承接表 双向差集为空 | 通过 | 同脚本 → `points 16 / V表 16 / R 68 / specR 68 / missing 0 / dangling 0` | 待填 | 2026-12-23 |
| 前置 PRD 出口 | P2 的 V-9（四步点验）与 V-10（扫码进主界面）已人工通过 | 未过 | P2 状态「进行中（待人工点验）」；P3 的 B0–B2 不依赖这两条，B3 的 V-16 与它们同轮点验 | 待填 | 2026-12-23 |

> `current.json` 条目：不适用——本仓无 superpowers 的 `current.json` 机制，进度以本文件勾选状态为准。
