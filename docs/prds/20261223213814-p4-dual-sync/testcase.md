# P4 双端同步 — 测试用例（testcase）

> **设计档**：全量（PRD §5.1 的 18 个功能点 F-P4-01..F-P4-18 逐个展开，不做抽样，不留空档）
> **N=3**：每个功能点至少派生 3 条用例，按「正例 / 负例（失败面）/ 边界」三向展开；F 级实际条数 3–5 条，逐条列在 §5.1 覆盖账。
> **编写者**：senior-sdet
> **独立性声明**：本席未参与 P4 PRD 起草，也未参与 Q-1..Q-8 的八项裁定；本文件只依 `docs/prds/20261223213814-p4-dual-sync/index.md`（草案，未定稿）逐条折用例，只记录测试设计与判据，不改 PRD、不改上游设计稿、不裁决 PRD 与设计稿之间的口径分歧（发现的分歧与 PRD 内部自相矛盾记进 §6.3 问题项）。
> **被测件**：仓库 `d:\Seed\video-keeper` 的 P4 交付面——`apps/pc`（`sync.db` 迁移链 v2 与三张业务表、`/sync/*` 十个端点、SHA-256 分块 hash 与缓存、删除事件、拒收清单、排除与进度合并、同步与设备页）、`apps/android`（同步内核六表与状态机、阶段执行、差异与基线、断点续传、merge 与 `forked`、待确认四选一、同步中心页）、`packages/protocol`（三个新错误码）
> **依据件**：`docs/prds/20261223213814-p4-dual-sync/index.md`（唯一需求源，草案）；口径只读参考 `docs/prds/20261220220000_Begin/` 下的 `servcies/pc/sync/index.md`、`servcies/android/sync/index.md`、`ui/pc/pages/sync/index.md`、`ui/android/pages/syncCenter/index.md`、`errors.md`、`types/pc/pages.md`、`types/android/ui.md`
> **执行环境**：Windows 10/11 + PowerShell 5（部分命令给 PowerShell 7 兼容写法）；Node 24.x（`node --test` 直跑 TS，靠 Node 类型擦除）；pnpm 12.6.0；Electron 44.4.5；数据根 `%USERPROFILE%\.video-keeper\`（`apps/pc/src/main/db/paths.ts:8`「return env.KEEPER_DATA_DIR ?? join(homedir(), '.video-keeper')」）；服务在主进程内 Fastify，开发端口 `7311`（`apps/pc/src/main/index.ts:57`「port: 7311,」）；PC 测试入口 `pnpm --filter @keeper/pc test`（`apps/pc/package.json:18`「"test": "node --test"」）；Android 测试入口 `apps/android/gradlew.bat test`（JVM 单测，JDK 17 在 `%USERPROFILE%\.toolchain\jdk-17`）

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| PC 测试命令 | 统一 `pnpm --filter @keeper/pc test`（脚本体为 `node --test`） | 来自 `apps/pc/package.json:18`「"test": "node --test"」；判据里的「末行 = 0」指该命令的 `$LASTEXITCODE` |
| Android 测试命令 | 先 `$env:JAVA_HOME = "$env:USERPROFILE\.toolchain\jdk-17"`，再 `cd apps\android; .\gradlew.bat test; $LASTEXITCODE` | 单测依赖已有 `apps/android/app/build.gradle.kts:32`「testImplementation("junit:junit:4.13.2")」；Room 可用 Robolectric 或内存 dao（本文件不指定实现，只要求断言落在 JVM 单测里） |
| 测试名带 TC ID | 每条自动化用例要求在测试名内包含本文件 ID（如 `TC-B2-03`），实跑后 `pnpm --filter @keeper/pc test 2>&1 \| Select-String 'TC-B2-03'` 命中 ≥ 1；Android 侧用 `.\gradlew.bat test --tests '*TC-B3-05*'` 或看测试报告文件名 | 否则门禁只证明「没报错」，不证明「这条跑了」 |
| 服务地址 | 本文件所有 HTTP 模板用 `http://127.0.0.1:7311`；若实现端口不同，按同义替换，判据语义不变 | 端口取自 `apps/pc/src/main/index.ts:57`「port: 7311,」 |
| 取 token | `$tk = (curl.exe -s -X POST http://127.0.0.1:7311/api/auth/login -H "Content-Type: application/json" -d "{\"username\":\"admin\",\"password\":\"Keeper2026pw\"}" \| ConvertFrom-Json).token` | `apps/pc/src/main/server/routes/auth.ts:12`「app.post('/api/auth/login'」+ `apps/pc/src/main/auth/session.ts:17`「return { token, expiresAt }」；账号口令取 P2 既有验收账号 |
| 鉴权口径 | `POST /sync/offer` 本轮不启用（Q-5），其余 10 个端点在无 token / 过期 / 伪造时一律 `401` + `E_TOKEN_EXPIRED`，**不返回任何清单或文件字节** | `pc/sync/index.md:37`「其余端点都要求带会话 token；缺失、过期、伪造一律 401 + `E_TOKEN_EXPIRED`」 |
| 上行 curl 模板 | `curl -s -o NUL -w "%{http_code}" -X PUT -H "x-keeper-token: $tk" -H "content-type: application/octet-stream" --data-binary "@chunk.bin" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&offset=1024"` | 全文复用这一形态：换 `offset`、换样本名；`commit` 用 `-X POST .../sync/commit -H "content-type: application/json" -d "{\"path\":\"media/video/a.mp4\",\"hash\":\"<64位hex>\"}"` |
| Range 模板 | `curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`；越界用 `-H "Range: bytes=<size>-"`；无 Range 去掉 `-H`；无凭据去掉 `&token=` | 三态判据见 V-3（PRD `index.md:193`「`curl -s -D - -o NUL -H "Range: bytes=0-1023" "…/sync/file?path=<样本>&token=<token>"` → `206` + `Content-Range`；越界 → `416`」） |
| 读库模板 | `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\sync.db');console.log(JSON.stringify(d.prepare(\"SELECT name FROM sqlite_master WHERE type='table'\").all()))"` | 换库名与 SQL 即可；`node:sqlite` 是既定选型（PRD `index.md:230`「本地库 `node:sqlite`，零原生编译；Android 用 Room」） |
| 算法与块尺寸 | 全文按 **SHA-256** 与 **512 KiB** 判（Q-2、Q-3）；出现「BLAKE3」「4 MiB」的断言一律判失败 | Q-2（PRD `index.md:17`）、Q-3（PRD `index.md:18`）；设计稿 `pc/sync/index.md:134` 仍写 BLAKE3，属待回写项（见问题项 4） |
| 不测项（Q 裁定） | 不测 mDNS 发现（Q-4）、不测 `POST /sync/offer`（Q-5）、不测 BLAKE3（Q-2）、不测 Android 存储管理/文件列表（Q-1）、不测分叉选基线 UI（Q-8） | 出现这些断言即为越界用例，不计入覆盖账 |
| 连接方式 | 用「上次绑定 IP:端口」直连或手填地址，用例里不出现 mDNS/`NsdManager` 断言 | Q-4；`android/sync/index.md:64`「优先用上次绑定的 `IP:端口` 直连」 |
| 时间类判据 | 一律「注入时钟 + 单测」，不靠真等（7 天清理、30 天保留、2 分钟偏差都走注入） | 真等只出现在人工项里，并写明等待时长；注入点现状 `apps/pc/src/main/clock.ts:12`「export function fixedClock(」 |
| 人工项的写法 | 每条人工判据写明「谁看、看什么、留什么证据」，并点名对照的预览文件 | 见 §4 各条第 5 要素与 §5.3 清单 |
| 判据来源标注 | 每条用例标「直引」或「派生」：直引 = PRD 明文可机判（V 判据或 F 描述原话，或已裁的 Q-1..Q-8）；派生 = PRD 未写细节，由本席按 PRD 意图补的可机判形态，需开发确认 | 同 P3 范式 |
| 仓库现状基线（不得假设已有同步代码） | 见下表 10 行，逐条带锚 | 本席已读原文核实 |
| 术语 | 见附录 A | 中文解释非空 |

仓库现状基线（逐条锚点，本席已读原文核实）：

| # | 事实 | 锚 |
|---|---|---|
| 1 | `sync.db` 只有 `meta` 一张表，链目标版本是 1 | `apps/pc/src/main/db/migrations/sync.ts:5`「target: 1」、`:6`「steps: { 1: BASE_META }」 |
| 2 | 四库已分链，每库一张链表 | `apps/pc/src/main/db/migrations/index.ts:10`「export const CHAINS: Record<string, MigrationChain> = {」 |
| 3 | 版本 1 每次启动重跑（幂等），版本高于 `target` 直接抛错拒绝打开 | `apps/pc/src/main/db/migrate.ts:54`「db.exec(chain.steps[1])」、`:60`「if (version > chain.target) {」 |
| 4 | 迁移前备份，只留最近 3 份 | `apps/pc/src/main/db/migrate.ts:13`「const BACKUP_KEEP = 3」 |
| 5 | 已有 Range 端点，可直接复用的语义（206/416/200/401 + 穿越 403） | `apps/pc/src/main/server/routes/media.ts:16`「app.get('/api/media/file', async (req, reply) => {」 |
| 6 | 已有会话校验与取 token 的两条路径 | `apps/pc/src/main/server/routes/guard.ts:15`「export function requireSession(」、`:7`「export function readToken(」 |
| 7 | 仓库里还没有 `/sync/*` 路由，也没有任何 `sync_deletion` / `sync_rejected` / `sync_hashcache` 代码（`apps/pc/src` 全目录检索 `/sync/` 命中 0） | `apps/pc/src/main/server/routes/index.ts:28`「export function registerRoutes(」共 8 个 register，无 sync；检索式见 §6.1 末尾的 `/sync/` 命令 |
| 8 | `errors.json` 现有 **18** 个键（含 `E_SYNC_BUSY` / `E_SYNC_REJECTED`），还没有 `E_OFFSET` / `E_HASH_MISMATCH` / `E_REJECTED` | `packages/protocol/src/errors.json:2-19`（首键 `"E_BAD_CREDENTIAL"`，末键 `"E_INTERNAL"`）；键数由 §6.1 第 9 条复跑 |
| 9 | Android 只有登录壳与会话存储，**无 Room**（依赖里只有 security-crypto / biometric / appcompat / junit） | `apps/android/app/build.gradle.kts:28-33`；`apps/android/app/src/main/java/com/keeper/auth/SessionStore.kt` |
| 10 | Android 的 JVM 单测入口已存在（`gradlew.bat` + `src/test/java`） | `apps/android/gradlew.bat`（Glob 命中）；`apps/android/app/src/test/java/com/keeper/auth/SessionStoreTest.kt` |

---

## 1 R 表（需求点 → PRD 依据锚）

> 每条 R 给三段式锚：**F 编号 + V 编号 + PRD 小节**，再补一条设计源 `path:line`（附该行原文子串）。依据锚 ≥ 2 项且来自 ≥ 2 个不同文件。设计源路径前缀统一为 `docs/prds/20261220220000_Begin/`。

| R 编号 | 需求点 | PRD 依据锚（F + V + 小节 + 设计源） |
|---|---|---|
| R-01 | `sync.db` 迁移链由 `target=1` 升到 `target=2`，新增三张业务表（`sync_deletion` / `sync_rejected` / `sync_hashcache`）并复用既有 `meta` 作版本表；**`library.db` 不出现任何 `sync_*` 表** | F-P4-01；V-1；§1.5、§4 B0、§7；`apps/pc/src/main/db/migrations/sync.ts:5`「target: 1」；`pc/sync/index.md:273`「CREATE TABLE sync_deletion (」 |
| R-02 | 三表列齐：`sync_deletion` 六列（含 `origin_device_id` 可空）、`sync_rejected` 五列（含 `resolved_at`）、`sync_hashcache` 五列（`hash` / `computed_at`） | F-P4-01；V-1；§1.2；`pc/sync/index.md:284`「CREATE TABLE sync_rejected (」；`apps/pc/src/main/db/migrations/base.ts:9`「CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);」 |
| R-03 | 三张业务表互不关联，`path` 是唯一自然键，不建跨表外键 | F-P4-01；V-1；§1.2；`pc/sync/index.md:308`「三张业务表互不关联，`path` 是唯一自然键；不建跨表外键」 |
| R-04 | 迁移幂等（连启两次结构不变、版本不抖）、高版本库拒绝打开不写入、迁移前备份 ≤ 3 份 | F-P4-01；V-1；§4 B0 回滚列；`apps/pc/src/main/db/migrate.ts:60`「if (version > chain.target) {」；`pc/sync/index.md:269`「库文件：`%USERPROFILE%\.video-keeper\sync.db`，与账号库分开」 |
| R-05 | 三个新码写入 `errors.json`，HTTP 码与 `errors.md` 一致：`E_OFFSET` 409、`E_HASH_MISMATCH` 422、`E_REJECTED` 409 | F-P4-02；V-1；§4 B0；`errors.md:36`「`E_OFFSET` \| 409 \| PC 同步服务」；`packages/protocol/src/errors.json:18`「"E_SYNC_REJECTED": { "code": 2002, "message": "文件被拒收" }」 |
| R-06 | 扩列后 `pnpm gen` 无 diff、旧码一个不删（键数 18 → 21）、新码 code 段不与既有 `2001` / `2002` 冲突 | F-P4-02；V-1；§4 B0 出口判据；`errors.md:3`「服务文档只引用这里的码，不另造」；`packages/protocol/src/errors.json:2`「"E_BAD_CREDENTIAL": { "code": 1001」 |
| R-07 | 两端口径统一 **SHA-256**，算法名写入 `sync_meta`；产物与代码里不出现 BLAKE3 分支 | F-P4-03；V-2；§0 Q-2、§6 风险；`pc/sync/index.md:134`「hash \| `@noble/hashes`（BLAKE3） \| 系统 SHA-256 降级」；`android/sync/index.md:120`「hash 用 BLAKE3（受限平台退 SHA-256，块降到 512 KiB）」 |
| R-08 | 分块尺寸 **512 KiB**；块边界三档（512KiB-1 / 512KiB / 512KiB+1）与末块计算正确 | F-P4-03；V-2；§0 Q-3；`android/sync/index.md:120`「块降到 512 KiB」；`pc/sync/index.md:131`「Range / 分块 \| 手写 206 或 `range-parser`」 |
| R-09 | hash 缓存键 `path + size + mtime`；三者不变时同一文件二次请求的打桩计数 = 1 | F-P4-03；V-2；§4 B1 出口；`pc/sync/index.md:292`「CREATE TABLE sync_hashcache (」；`pc/sync/index.md:217`「PC 按需计算并缓存，缓存键 `path + size + mtime`」 |
| R-10 | 启动时清理 `sync_hashcache` 里「路径已不存在」的项；不做 LRU 上限 | F-P4-03；V-2；§1.2；`pc/sync/index.md:311`「`sync_hashcache` 启动时清理「路径已不存在」的项；不做 LRU 上限」；`apps/pc/src/main/db/migrate.ts:53`「版本 1 每次启动都重跑」 |
| R-11 | `GET /sync/manifest` 返回白名单项的 `path` / `size` / `mtime` / `dataVersion`；不返回 `.part`、不返回非白名单目录 | F-P4-04；V-2；§2 目标 2；`pc/sync/index.md:24`「白名单清单：路径、大小、mtime、hash（按需）、分片版本」；`android/sync/index.md:73`「1 下行 \| PC → 手机 \| `config/` → `ipinfo/` → `media/`」 |
| R-12 | `includeHash=false` 只给大小与 mtime；`=true` 时附 hash 且走缓存 | F-P4-04；V-2；§1.1；`pc/sync/index.md:36`「`manifest` 里 `includeHash=false` 时只给大小与 mtime，手机按需再要 hash」 |
| R-13 | 同步端点统一鉴权：缺 / 过期 / 伪造 token → `401` + `E_TOKEN_EXPIRED`，且不返回清单或文件字节 | F-P4-04、F-P4-05；V-2、V-3；§1.1；`pc/sync/index.md:37`「其余端点都要求带会话 token；缺失、过期、伪造一律 401 + `E_TOKEN_EXPIRED`」；`apps/pc/src/main/server/routes/guard.ts:15`「export function requireSession(」 |
| R-14 | `dataVersion` 取自 `ipinfo/data/meta.json` 且与分片内容配套：分片内容未变时版本不动 | F-P4-04；V-2；§1.4、§2 目标 2；`apps/pc/src/main/library/shards.ts:88`「if (previousHash === hash) {」；`pc/sync/index.md:191`「`meta.json` \| 分片清单：文件名、hash、`updatedAt`、条目数、`dataVersion`、`schemaVersion`」 |
| R-15 | `GET /sync/file` 带 Range 回 `206` 且 `Content-Range` 精确到请求区间，体长 = 区间长度 | F-P4-05；V-3；§5.2 V-3；`pc/sync/index.md:224`「按 `Range` 读块；越界返回 416；并发限制 2 条连接」；`apps/pc/src/main/server/routes/media.ts:71`「reply.header('Content-Range', contentRange(parsed.start, parsed.end, size))」 |
| R-16 | 越界 Range 回 `416` + `Content-Range: bytes */<size>`，体长 = 0，不退化 200 全量 | F-P4-05；V-3；§5.2 V-3；`apps/pc/src/main/server/routes/media.ts:59`「reply.code(416)」；`apps/pc/src/main/server/file-range.ts:10`「export function parseRange(」 |
| R-17 | 无 Range 回 `200` + `Accept-Ranges: bytes` + `Content-Length` = 文件字节数 | F-P4-05；V-3；§5.2 V-3；`apps/pc/src/main/server/routes/media.ts:64`「reply.header('Accept-Ranges', 'bytes')」 |
| R-18 | 请求路径限定在 `resource` 白名单内；`../`、绝对路径、URL 编码穿越被拒（`403`），且与 `401` 不同码 | F-P4-05；V-3；§2 非目标；`apps/pc/src/main/server/routes/media.ts:42`「if (abs !== rootAbs && !abs.startsWith(rootAbs + sep)) {」 |
| R-19 | `PUT /sync/file` 按 `offset` 追加写 `.part` 并返回已落盘长度；`.part` 长度 = 累计字节 | F-P4-06；V-4；§5.2 V-4；`pc/sync/index.md:225`「按 `offset` 写入 `.part`，返回实际落盘长度」；`pc/sync/index.md:263`「上传中的 `.part` \| `resource` 内临时目录」 |
| R-20 | `offset` 与现有 `.part` 长度不符回 `E_OFFSET`（409）+ 实际长度 | F-P4-06；V-4；§1.2；`errors.md:36`「`E_OFFSET` \| 409 \| PC 同步服务 \| 上传偏移与落盘长度不符」 |
| R-21 | 命中拒收清单先于落盘：`409` + `E_REJECTED`，不创建 `.part` | F-P4-06；V-4、V-6；§1.2；`pc/sync/index.md:225`「命中拒绝清单返回 409 + `E_REJECTED`，不落盘」 |
| R-22 | 传输并发上限 2 条连接，同一文件只允许一条进行中传输 | F-P4-06；V-4；§3.3；`pc/sync/index.md:224`「并发限制 2 条连接」；`android/sync/index.md:83`「**并发上限**：同时最多 2 条传输连接」 |
| R-23 | `POST /sync/commit` hash 一致 → `fsync` + 原子改名 → 置 `synced` 并回收 `.part` | F-P4-07；V-5；§2 目标 3；`pc/sync/index.md:226`「hash 校验通过后 `fsync`，再原子改名」 |
| R-24 | hash 不一致 → `422` + `E_HASH_MISMATCH`，正式文件一字未动，`.part` 被删 | F-P4-07；V-5；§1.2；`pc/sync/index.md:227`「对 `.part` 复核整文件 hash；不一致返回 `E_HASH_MISMATCH`，正式文件一字未动」 |
| R-25 | `commit` 前不覆盖正式文件；`.part` 7 天未完成清理且不参与扫描与 manifest | F-P4-07；V-5；§1.2；`pc/sync/index.md:230`「`commit` 前不覆盖正式文件」；`pc/sync/index.md:229`「上传中的 `.part` 7 天未完成清理」 |
| R-26 | 删除 `media/` 白名单内且 `originDeviceId` 非空的文件 → 同路径写一条 `sync_rejected` | F-P4-08；V-6；§1.2；`pc/sync/index.md:239`「删的是手机上传的文件（`originDeviceId` 非 `null`）→ 同路径写一条拒绝记录」 |
| R-27 | 拒收生效期间该路径 `PUT` 一律 `409` + `E_REJECTED` | F-P4-08；V-6；§1.2；`errors.md:38`「`E_REJECTED` \| 409 \| PC 同步服务 \| 路径在拒收清单里」；`pc/sync/index.md:309`「`sync_rejected` 命中即 409 + `E_REJECTED`」 |
| R-28 | `DELETE /sync/rejected?path=` 之后同一路径的 `PUT` 回 200 且可 `commit` | F-P4-08；V-6；§1.1；`pc/sync/index.md:33`「`DELETE /sync/rejected?path=` \| 手机推 \| 用户确认「重新上传」后解除该路径的拒绝」 |
| R-29 | 解除只清拦截、不删记录（`resolved_at` 非空后不再拦，记录留 30 天后清理）；再次删除会重新写拒收 | F-P4-08；V-6；§6 风险「拒收解除后又被删」；`pc/sync/index.md:242`「拒绝清单未解除时永久拦截，`resolved_at` 非空后保留 30 天清理」 |
| R-30 | 源文件被删 → `sync_deletion` 增一行，字段 `path` / `deleted_at` / `device_id` / `origin_device_id` / `size_bytes` | F-P4-09；V-7；§1.2；`pc/sync/index.md:237`「写删除事件：`path`、`deletedAt`、`deviceId`、`originDeviceId`、`sizeBytes`」 |
| R-31 | `GET /sync/deletions?since=` 只返回游标之后的行，可重复拉取（幂等），按 `deleted_at` 升序 | F-P4-09；V-7；§1.2；`pc/sync/index.md:310`「删除事件只增不改，手机按 `since` 游标取」 |
| R-32 | 超 30 天的删除事件被清理；离线超期的手机回退全量比对 | F-P4-09；V-7；§1.2；`pc/sync/index.md:242`「删除事件保留 30 天，供离线手机补拉」 |
| R-33 | `config/`、`ipinfo/` 的删除不发删除事件（走整片/版本替换） | F-P4-09；V-7；§1.2；`pc/sync/index.md:236`「`config/`、`ipinfo/` 的删除走整片/版本替换，不发删除事件」 |
| R-34 | `POST /sync/exclude` 按 `path` 条目级合并，`updatedAt` 晚者胜 | F-P4-10；V-8；§2 目标 6；`android/sync/index.md:192`「与 PC 的 `exclude.json` 按 `path` 条目级合并，`updatedAt` 晚者胜；同时间 `excluded` 优先」 |
| R-35 | 对端时间与本机偏差 > 2 分钟时按接收时间入库 | F-P4-10；V-8；§1.2；`pc/sync/index.md:198`「若对端时间与本机时钟偏差超过 2 分钟，按接收时间入库」 |
| R-36 | `POST /sync/progress` 与 exclude 同一合并口径（`ipId` 为键、计数取大） | F-P4-10；V-8；§2 目标 6；`android/sync/index.md:131`「播放进度 \| `ipId` \| 条目级合并 \| `updatedAt` 晚者胜；计数取大」 |
| R-37 | PC 不自行新增排除条目（`config/exclude.json` 只落手机推来的） | F-P4-10；V-8；§1.1 上行顺序；`pc/sync/index.md:241`「PC 不写手机的排除清单」 |
| R-38 | Android 状态机六态（`connecting` / `running` / `paused` / `failed` / `done` / `canceled`）；非法迁移被拒 | F-P4-11；V-9；§1.3；`android/sync/index.md:24`「`paused` \| 手动暂停 / Wi-Fi 断开 / 进程被杀」 |
| R-39 | 阶段序列 `precheck → deletions → down(config,ipinfo,media) → localCheck → up → finish`，下行内部顺序不可换 | F-P4-11；V-9；§1.3；`android/sync/index.md:78`「下行内部顺序不可换：先拿白名单与排除清单，再拿元数据，最后传大文件」 |
| R-40 | 首同步只下行：`direction=downOnly`，阶段 2 跳过，进度为空 | F-P4-11；V-10；§1.3；`android/sync/index.md:81`「**首同步 = 只下行**」 |
| R-41 | 任务锁：已有任务时 `start` 直接忽略（不排队、不并发） | F-P4-11；V-9；§1.3；`android/sync/index.md:29`「任务锁在服务内：已有任务时 `start` 直接忽略」 |
| R-42 | 差异四步：路径只在 A → 传；都有 → 比大小 → 比 mtime → 比 hash；hash 只在大小同、时间不同时算 | F-P4-12；V-11；§1.3；`android/sync/index.md:114`「判定：路径只在 A → 传；都有 → 比大小 → 比 mtime → 比 hash」；`:115`「hash 只在大小相同、时间不同时才算」 |
| R-43 | 基线按文件提交：回执通过、置 `synced` 的同时写；失败保持旧基线 | F-P4-12；V-11；§1.3；`android/sync/index.md:116`「基线**按文件提交**」；`android/sync/index.md:299`「CREATE TABLE sync_baseline (」 |
| R-44 | 删除文件移除其基线；PC 删掉我上传的文件不移基线、只标 `pcMissing` | F-P4-12；V-11；§1.3；`android/sync/index.md:117`「删除文件后**移除其基线**」；`:118`「只标 `pcMissing`」 |
| R-45 | 待确认（`pending`）路径不参与差异：下行不拉、上行不传 | F-P4-12；V-11；§1.3；`android/sync/index.md:119`「**待确认路径不参与差异**」 |
| R-46 | 传输中网络中断 → 状态 `paused`，`sync_resume` 写入 `task_id` / `path` / `direction` / `offset_bytes` | F-P4-13；V-12；§5.2 V-12；`android/sync/index.md:397`「传一半断网 \| 转 `paused`，写断点；恢复只重校验网络」；`android/sync/index.md:308`「CREATE TABLE sync_resume (」 |
| R-47 | `resume` 从 `offset_bytes` 续传，不从 0；只续当前阶段 | F-P4-13；V-12；§5.2 V-12；`android/sync/index.md:80`「断点按阶段独立：断在下行只续下行」 |
| R-48 | 断点按「任务 + 文件 + 方向」唯一，不同方向两条互不覆盖 | F-P4-13；V-12；§1.3；`android/sync/index.md:314`「PRIMARY KEY (task_id, path, direction)」 |
| R-49 | 断点 7 天过期；PC 返回的实际长度与断点不符时按 PC 长度续传，不从头重来 | F-P4-13；V-12；§1.3；`android/sync/index.md:235`「断点记录 \| 7 天」；`:401`「按 PC 返回的实际长度续传，不从头重来（`E_OFFSET`）」 |
| R-50 | merge 三级比较：`dataVersion` 高者胜 → 相同比 `updatedAt` → 再相同比 `hash`；低版本只收不发 | F-P4-14；V-13；§1.3；`android/sync/index.md:136`「`dataVersion` 高者胜；」；`:138`「再相同比 `hash`，相同跳过、不同按字节比对」 |
| R-51 | 分叉两份都留、标 `forked`、发 `onConflict` | F-P4-14；V-13；§0 Q-8；`android/sync/index.md:147`「两台电脑各自产出更高版本时，手机两份都留，标 `forked`，发 `onConflict`」 |
| R-52 | v1 不提供选基线入口：`forked` 只进诊断抽屉，`resolveConflict` 不开放 | F-P4-14；V-13；§0 Q-8；`android/sync/index.md:148`「v1 只在诊断抽屉列出 `forked` 记录，不提供选基线入口」 |
| R-53 | `pcDeleted` 选「删除副本」→ 删文件 → 写 `source=pc` 排除 → 移基线 | F-P4-15；V-14；§0 Q-7；`android/sync/index.md:176`「`pcDeleted` \| 删除副本 \| 删文件 → 写 `source=pc` 排除 → 移除基线」 |
| R-54 | `pcDeleted` 选「保留副本」→ 不删、只写 `source=pc` 排除（阻止再拉与回流） | F-P4-15；V-14；§0 Q-7；`android/sync/index.md:177`「`pcDeleted` \| 保留副本 \| 不删 → 写 `source=pc` 排除，阻止再拉与回流」 |
| R-55 | `pcDeleted` 选「传回电脑」→ 不删、不移基线、下轮上行把这份传回 | F-P4-15；V-14；§0 Q-7；`android/sync/index.md:178`「`pcDeleted` \| 传回电脑 \| 不删 → 不移除基线 → 下轮上行把这份传回 PC」 |
| R-56 | `uploadRejected` 选「重新上传」→ 调 `DELETE /sync/rejected` → 清 `pcMissing` → 下轮上传 | F-P4-15；V-14；§0 Q-7；`android/sync/index.md:180`「`uploadRejected` \| 重新上传 \| 调 `DELETE /sync/rejected?path=` 解除 → 清 `pcMissing`」；`types/android/ui.md:123`「kind: "pcDeleted" \| "uploadRejected";」 |
| R-57 | `uploadRejected` 选「保留不再上传」→ 不删、写 `source=pc` 排除 | F-P4-15；V-14；§0 Q-7；`android/sync/index.md:179`「`uploadRejected` \| 保留不再上传 \| 不删 → 写 `source=pc` 排除」 |
| R-58 | 未处理的 `pending` 条目：上下行都跳过、不超时、不自动选、不进失败列表，其余文件照常同步 | F-P4-15；V-14；§6 风险「待确认堆积」；`android/sync/index.md:182`「未处理就一直是 `pending`：不超时、不自动选、不进失败列表」 |
| R-59 | 自动了结两条：拒绝清单里已无该路径 → 按重新上传处理并移除条目；manifest 又出现同路径 → `pcDeleted` 条目失效 | F-P4-15；V-14；§1.3；`android/sync/index.md:183`「自动了结」 |
| R-60 | PC 状态卡五项：监听（开/关 + 实际端口）、在线手机、本机标识、最近请求、最近 offer | F-P4-16；V-15；§1.4；`ui/pc/pages/sync/index.md:46`「\| 监听 \| 开 / 关 + 实际端口 \|」 |
| R-61 | 设备表五列（设备 / 状态 / 最后在线 / 绑定时间 / 操作），排序「在线 → 暂停 → 失联」，同状态按最后在线倒序 | F-P4-16；V-15；§1.4；`ui/pc/pages/sync/index.md:60`「\| 设备 \| 手机名 + 系统版本；本机配对时写入的名称 \|」；`:73`「列表按「在线 → 暂停 → 失联」排序」 |
| R-62 | 拒收区五列（路径 / 大小 / 来源手机 / 时间 / 解除），逐条解除、不批量、解除后标记而非删除 | F-P4-16；V-15；§1.4；`ui/pc/pages/sync/index.md:102`「**不批量解除**：逐条处理」；`types/pc/pages.md:205`「rejected: ListBlock<RejectedPathVM>;」 |
| R-63 | 页面不显示手机侧任务进度、不提供「开始同步」；配对卡一次性 + 倒计时 | F-P4-16；V-15；§1.4；`ui/pc/pages/sync/index.md:3`「它不显示手机侧任务进度，也不提供「开始同步」」；`:80`「二维码 + 2 位核对码 \| 2 分钟、一次性」 |
| R-64 | 未登录 / 会话过期整页 `gate` + danger 提示；端口被占与防火墙未放行给提示与动作 | F-P4-16；V-15；§1.4；`ui/pc/pages/sync/index.md:109`「未登录 \| 整页 `gate`：说明需要账号才能配对」 |
| R-65 | 同步中心顶部连接态三态（未连接 / 已连接（电脑名 + IP）/ 连接中）+ 进度区（阶段标注、字节、当前文件、速度、剩余） | F-P4-17；V-16；§1.4；`ui/android/pages/syncCenter/index.md:264`「\| 顶部 \| 连接状态：未连接 / 已连接（电脑名 + IP）/ 连接中 \|」 |
| R-66 | 计数行六项（新增 / 更新 / 跳过 / 失败 / 冲突 / 保留本地），为 0 时隐藏冲突与保留本地 | F-P4-17；V-16；§1.4；`ui/android/pages/syncCenter/index.md:266`「新增 N · 更新 N · 跳过 N · 失败 N · 冲突 N · 保留本地 N（为 0 时隐藏冲突与保留本地）」 |
| R-67 | 失败列表每条「文件名 + 原因 + 重试」，支持一键全部重试；清除记录走普通 confirm | F-P4-17；V-16；§1.4；`ui/android/pages/syncCenter/index.md:268`「失败列表 \| 每条「文件名 + 原因 + 重试」，支持一键全部重试」 |
| R-68 | 非同步列表（路径 / 大小 / 删除时间 / 来源）+ 逐条恢复同步（普通 confirm，写明将重新拉取与占用） | F-P4-17；V-16；§1.4；`ui/android/pages/syncCenter/index.md:269`「非同步列表」；`:63`「恢复前弹 **confirm（普通）**」 |
| R-69 | 完成后摘要一行结论 + 失败数；失败为 0 只显示「同步完成」+ 成功 toast，有失败给错误 toast | F-P4-17；V-16；§1.4；`ui/android/pages/syncCenter/index.md:270`「完成后摘要 \| 一行结论 + 失败数」 |
| R-70 | UI 硬边界：不写六表、不做进度插值、不自算剩余时间、卡 / 页 / 通知栏 / 导航图标状态单源 | F-P4-17；V-16；§1.4；`ui/android/pages/syncCenter/index.md:334`「UI **不写** `sync_task` …」；`:336`「UI **不做进度插值**」；`:339`「**状态只有一个源**」 |
| R-71 | `mergeSummary` 四字段 `accepted` / `keptLocal` / `conflict` / `skipped` | F-P4-18；V-17；§5.2 V-17；`android/sync/index.md:153`「每次任务给 `mergeSummary`：`accepted` / `keptLocal` / `conflict` / `skipped`」 |
| R-72 | 计数映射：`accepted` 拆「新增 / 更新」、`skipped` 原样、失败取 `failureList`、`conflict` 单独；四项不混用 | F-P4-18；V-17；§5.2 V-17；`android/sync/index.md:155`「页面计数映射：`accepted` 拆成「新增 / 更新」」 |
| R-73 | 收尾三件事：清断点、前移删除事件游标（`sync_meta.deletedCursor`）、best-effort 上报 `POST /sync/notify` | F-P4-18；V-17；§1.3 阶段 3；`android/sync/index.md:76`「3 收尾 \| — \| 摘要、清断点、刷新任务账本、前移删除事件游标、best-effort 上报完成事件」；`pc/sync/index.md:40`「`POST /sync/notify` 只把「手机这次跑完了 / 失败了」转给 Electron 壳层弹 Windows 通知」 |

---

## 2 V 覆盖表（验收项 → 折成的 R）

| V | 折成的 R |
|---|---|
| V-1 | R-01、R-02、R-03、R-04、R-05、R-06 |
| V-2 | R-07、R-08、R-09、R-10、R-11、R-12、R-13、R-14 |
| V-3 | R-13、R-15、R-16、R-17、R-18 |
| V-4 | R-19、R-20、R-22 |
| V-5 | R-23、R-24、R-25 |
| V-6 | R-21、R-26、R-27、R-28、R-29 |
| V-7 | R-30、R-31、R-32、R-33 |
| V-8 | R-34、R-35、R-36、R-37 |
| V-9 | R-38、R-39、R-41 |
| V-10 | R-40 |
| V-11 | R-42、R-43、R-44、R-45 |
| V-12 | R-46、R-47、R-48、R-49 |
| V-13 | R-50、R-51、R-52 |
| V-14 | R-53、R-54、R-55、R-56、R-57、R-58、R-59 |
| V-15 | R-60、R-61、R-62、R-63、R-64 |
| V-16 | R-65、R-66、R-67、R-68、R-69、R-70 |
| V-17 | R-71、R-72、R-73 |

覆盖完整性：V-1..V-17 共 17 行，无缺项（对照 PRD `index.md:189-207` 的 17 条 V）；73 个 R 全部至少被一行 V 收口，无幽灵行、无游离 R。

两点说明：

1. **R-13（统一鉴权）由 V-2 与 V-3 双收口**：V-2 的 manifest 与 V-3 的 Range 都要先过鉴权，PRD 只把「401 不返回内容」写进 §1.1（`index.md:34`），没给独立 V，故本席把它挂到两个相关 V 上，不算幽灵行。
2. **R-21（拒收先于落盘）由 V-6 收口**（拒收是本轮出口之一），同时在 V-4 的用例 TC-B2-11 里断言 `.part` 未被创建，避免「先落盘再拒」这种半实现混过 V-6。

---

## 3 用例总览

| TC | R | F | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|---|
| TC-B0-01 | R-01 | F-P4-01 | B0 | 正例 | 直引 |
| TC-B0-02 | R-02、R-03 | F-P4-01 | B0 | 正例 | 直引 |
| TC-B0-03 | R-04 | F-P4-01 | B0 | 负例 | 派生 |
| TC-B0-04 | R-04 | F-P4-01 | B0 | 边界 | 派生 |
| TC-B0-05 | R-05 | F-P4-02 | B0 | 正例 | 直引 |
| TC-B0-06 | R-06 | F-P4-02 | B0 | 负例 | 派生 |
| TC-B0-07 | R-05、R-06 | F-P4-02 | B0 | 边界 | 派生 |
| TC-B0-08 | R-07、R-08 | F-P4-03 | B0 | 正例 | 直引 |
| TC-B0-09 | R-07 | F-P4-03 | B0 | 负例 | 直引 |
| TC-B0-10 | R-08 | F-P4-03 | B0 | 边界 | 派生 |
| TC-B1-01 | R-09、R-10 | F-P4-03 | B1 | 正例 | 直引 |
| TC-B1-02 | R-11、R-14 | F-P4-04 | B1 | 正例 | 直引 |
| TC-B1-03 | R-12 | F-P4-04 | B1 | 正例 | 直引 |
| TC-B1-04 | R-13 | F-P4-04 | B1 | 负例 | 直引 |
| TC-B1-05 | R-11 | F-P4-04 | B1 | 边界 | 派生 |
| TC-B1-06 | R-15 | F-P4-05 | B1 | 正例 | 直引 |
| TC-B1-07 | R-17 | F-P4-05 | B1 | 正例 | 直引 |
| TC-B1-08 | R-16 | F-P4-05 | B1 | 负例 | 直引 |
| TC-B1-09 | R-18 | F-P4-05 | B1 | 边界 | 派生 |
| TC-B2-01 | R-19 | F-P4-06 | B2 | 正例 | 直引 |
| TC-B2-02 | R-22 | F-P4-06 | B2 | 正例 | 直引 |
| TC-B2-03 | R-20 | F-P4-06 | B2 | 负例 | 直引 |
| TC-B2-04 | R-19 | F-P4-06 | B2 | 边界 | 派生 |
| TC-B2-05 | R-23 | F-P4-07 | B2 | 正例 | 直引 |
| TC-B2-06 | R-24 | F-P4-07 | B2 | 负例 | 直引 |
| TC-B2-07 | R-25 | F-P4-07 | B2 | 负例 | 直引 |
| TC-B2-08 | R-25 | F-P4-07 | B2 | 边界 | 派生 |
| TC-B2-09 | R-26 | F-P4-08 | B2 | 正例 | 直引 |
| TC-B2-10 | R-28 | F-P4-08 | B2 | 正例 | 直引 |
| TC-B2-11 | R-21、R-27 | F-P4-08 | B2 | 负例 | 直引 |
| TC-B2-12 | R-29 | F-P4-08 | B2 | 边界 | 直引 |
| TC-B2-13 | R-30 | F-P4-09 | B2 | 正例 | 直引 |
| TC-B2-14 | R-31 | F-P4-09 | B2 | 正例 | 直引 |
| TC-B2-15 | R-33 | F-P4-09 | B2 | 负例 | 直引 |
| TC-B2-16 | R-32 | F-P4-09 | B2 | 边界 | 派生 |
| TC-B2-17 | R-34 | F-P4-10 | B2 | 正例 | 直引 |
| TC-B2-18 | R-37 | F-P4-10 | B2 | 负例 | 直引 |
| TC-B2-19 | R-35 | F-P4-10 | B2 | 负例 | 直引 |
| TC-B2-20 | R-36 | F-P4-10 | B2 | 边界 | 直引 |
| TC-B3-01 | R-38 | F-P4-11 | B3 | 正例 | 直引 |
| TC-B3-02 | R-39、R-40 | F-P4-11 | B3 | 正例 | 直引 |
| TC-B3-03 | R-38 | F-P4-11 | B3 | 负例 | 派生 |
| TC-B3-04 | R-41 | F-P4-11 | B3 | 边界 | 直引 |
| TC-B3-05 | R-42 | F-P4-12 | B3 | 正例 | 直引 |
| TC-B3-06 | R-43 | F-P4-12 | B3 | 正例 | 直引 |
| TC-B3-07 | R-44 | F-P4-12 | B3 | 负例 | 直引 |
| TC-B3-08 | R-45 | F-P4-12 | B3 | 边界 | 直引 |
| TC-B3-09 | R-46 | F-P4-13 | B3 | 正例 | 直引 |
| TC-B3-10 | R-47 | F-P4-13 | B3 | 正例 | 直引 |
| TC-B3-11 | R-49 | F-P4-13 | B3 | 负例 | 直引 |
| TC-B3-12 | R-48 | F-P4-13 | B3 | 负例 | 派生 |
| TC-B3-13 | R-49 | F-P4-13 | B3 | 边界 | 直引 |
| TC-B3-14 | R-50 | F-P4-14 | B3 | 正例 | 直引 |
| TC-B3-15 | R-50 | F-P4-14 | B3 | 负例 | 派生 |
| TC-B3-16 | R-51 | F-P4-14 | B3 | 边界 | 直引 |
| TC-B3-17 | R-52 | F-P4-14 | B3 | 边界 | 直引 |
| TC-B3-18 | R-53、R-56 | F-P4-15 | B3 | 正例 | 直引 |
| TC-B3-19 | R-54、R-57 | F-P4-15 | B3 | 正例 | 直引 |
| TC-B3-20 | R-58 | F-P4-15 | B3 | 负例 | 直引 |
| TC-B3-21 | R-59 | F-P4-15 | B3 | 负例 | 直引 |
| TC-B3-22 | R-55 | F-P4-15 | B3 | 边界 | 直引 |
| TC-B3-23 | R-71、R-72 | F-P4-18 | B3 | 正例 | 直引 |
| TC-B3-24 | R-72 | F-P4-18 | B3 | 负例 | 直引 |
| TC-B3-25 | R-73 | F-P4-18 | B3 | 边界 | 派生 |
| TC-B4-01 | R-60、R-61、R-62 | F-P4-16 | B4 | 正例 | 直引 |
| TC-B4-02 | R-63 | F-P4-16 | B4 | 负例 | 直引 |
| TC-B4-03 | R-64 | F-P4-16 | B4 | 负例 | 直引 |
| TC-B4-04 | R-62 | F-P4-16 | B4 | 边界 | 派生 |
| TC-B4-05 | R-65 | F-P4-17 | B4 | 正例 | 直引 |
| TC-B4-06 | R-70 | F-P4-17 | B4 | 负例 | 直引 |
| TC-B4-07 | R-67、R-69 | F-P4-17 | B4 | 负例 | 直引 |
| TC-B4-08 | R-66、R-68 | F-P4-17 | B4 | 边界 | 直引 |

---

## 4 用例明细

### TC-B0-01 `sync.db` 升到 v2 建出三张业务表，`library.db` 查不到 `sync_*`

- 覆盖：R-01
- 批次：B0｜类型：正例｜判据来源：直引（V-1「单测断言 `library.db` 查不到 `sync_deletion`」；§4 B0 出口「`library.db` 不出现 `sync_*` 表」）
- 前置：仓库现状是 `sync.db` 只有 `meta`、链目标 1（`apps/pc/src/main/db/migrations/sync.ts:5`「target: 1」、`:6`「steps: { 1: BASE_META }」）；四库已分链（`apps/pc/src/main/db/migrations/index.ts:10`「export const CHAINS: Record<string, MigrationChain> = {」）；先把四库复制到 `%TEMP%\p4-db-bak\` 作回滚点。
- 步骤：
  1. `New-Item -ItemType Directory -Force "$env:TEMP\p4-db-bak" | Out-Null; Get-ChildItem "$env:USERPROFILE\.video-keeper\*.db" -ErrorAction SilentlyContinue | Copy-Item -Destination "$env:TEMP\p4-db-bak"`
  2. `pnpm dev` 启动，等窗口出现后托盘退出，记 `$LASTEXITCODE`
  3. 查 `sync.db`：`node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\sync.db');console.log(d.prepare('PRAGMA user_version').get().user_version, d.prepare(\"SELECT name FROM sqlite_master WHERE type='table' ORDER BY name\").all().map(r=>r.name).join(','))"`
  4. 同命令把库换成 `library.db`，再跑一次，查 `sync_` 前缀表
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-01'`
- 预期：`sync.db` 版本前进到 2 并长出三张业务表；`library.db` 完全不被同步表污染。
- 判据：
  - 步骤 2 末行 = `0`（迁移不报错；`apps/pc/src/main/db/migrate.ts:34`「export function ensureDatabases(」是入口）
  - 步骤 3 的 `user_version` = `2`，表名集合同时含 `sync_deletion`、`sync_rejected`、`sync_hashcache`、`meta`（`pc/sync/index.md:273`「CREATE TABLE sync_deletion (」）
  - 步骤 4 的表名集合里**不含**任何以 `sync_` 开头的表（V-1 的钉死断言）
  - 步骤 5 命中 ≥ `1`
  - 若实现把三表建在 `meta` 旁边却不动 `user_version`（仍是 1），判失败：链版本与结构必须同步（`apps/pc/src/main/db/migrations/base.ts:2`「该库支持的最终版本；`PRAGMA user_version` 不允许超过它」）

### TC-B0-02 三表列齐、无跨表外键、`meta` 仍是版本表

- 覆盖：R-02、R-03
- 批次：B0｜类型：正例｜判据来源：直引（V-1 的「四表与错误码到位」；`pc/sync/index.md:271-306` 的 DDL）
- 前置：TC-B0-01 通过，`sync.db` 已建出三表。
- 步骤：
  1. `node -e "...console.log(d.prepare('PRAGMA table_info(sync_deletion)').all().map(c=>c.name).join(','))"`（库换 `sync.db`）
  2. 同法取 `PRAGMA table_info(sync_rejected)`、`PRAGMA table_info(sync_hashcache)`
  3. 查外键：`SELECT name, sql FROM sqlite_master WHERE type='table' AND name LIKE 'sync_%'`，人看有没有 `REFERENCES`
  4. 查索引：`SELECT name FROM sqlite_master WHERE type='index' AND name IN ('idx_del_time')`
  5. 查 `PRAGMA foreign_key_list(sync_rejected)`
  6. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-02'`
- 预期：列与设计稿逐字对齐，表之间没有数据库级关联。
- 判据：
  - 步骤 1 = `id,path,deleted_at,device_id,origin_device_id,size_bytes`（`pc/sync/index.md:274-280`）
  - 步骤 2 的 `sync_rejected` = `path,rejected_at,size_bytes,origin_device_id,resolved_at`（`:285-289`）；`sync_hashcache` = `path,size_bytes,mtime,hash,computed_at`（`:293-299`）
  - 步骤 3 的建表 SQL 里 `REFERENCES` 命中数 = `0`（`:308`「不建跨表外键」）
  - 步骤 4 命中 `idx_del_time`（`:281`「CREATE INDEX idx_del_time ON sync_deletion(deleted_at);」）
  - 步骤 5 返回空数组；`origin_device_id` 与 `resolved_at` 必须可空（`PRAGMA table_info` 的 `notnull` = 0）
  - 步骤 6 命中 ≥ `1`

### TC-B0-03 高版本 `sync.db` 拒绝打开、不写入、不静默降级

- 覆盖：R-04
- 批次：B0｜类型：负例｜判据来源：派生（PRD §4 B0 回滚只写「删 `sync.db` 重建」；「高版本拒绝打开」来自现状实现 `migrate.ts:60`）
- 前置：TC-B0-01 通过；已备份 `sync.db`。
- 步骤：
  1. `node -e "...d.exec('PRAGMA user_version = 99')"`（只动 `sync.db`）
  2. 记 `sync.db` 的 `LastWriteTime` 与 `Length`
  3. `pnpm dev` 启动，看窗口与日志
  4. 再取 `LastWriteTime`、`Length` 与 `user_version`
  5. 复原（由执行人执行）：用 `%TEMP%\p4-db-bak\sync.db` 覆盖
- 预期：拒绝打开并提示升级，其它三库照常可用。
- 判据：
  - 步骤 3 进程不进入正常主界面或进入只读安全模式，日志含「升级」类字样（`apps/pc/src/main/db/migrate.ts:61`「库版本 ${version} 高于程序支持的 ${chain.target}，请升级程序」）
  - 步骤 4 的 `user_version` 仍为 `99`、`Length` 与步骤 2 相同（未写入、未被自动改回）
  - `user.db` / `library.db` / `crawler.db` 三库版本不受影响（每库独立链）
  - 不得出现「已自动降级到 2」类行为

### TC-B0-04 迁移幂等、连启两次结构不变、备份 ≤ 3 份

- 覆盖：R-04
- 批次：B0｜类型：边界｜判据来源：派生（V-1 只要求表到位；幂等与备份轮转来自 `migrate.ts:53`「版本 1 每次启动都重跑」+ `:13`「const BACKUP_KEEP = 3」）
- 前置：TC-B0-01 通过（`sync.db` 已是 v2）。
- 步骤：
  1. 记基线：`node -e "...console.log(d.prepare('PRAGMA user_version').get().user_version, d.prepare('PRAGMA table_info(sync_deletion)').all().length, d.prepare(\"SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name LIKE 'sync_%'\").get().c)"`
  2. `pnpm dev` 启动并退出（第二次），记末行
  3. 复取步骤 1 三个值
  4. 手工把 `sync.db` 的 `user_version` 改回 `1`，删掉三张表后启动一次（模拟「老库升级」）
  5. `Get-ChildItem "$env:USERPROFILE\.video-keeper\backup" -Filter 'sync.db-v*' | Measure-Object`
- 预期：结构不抖、升级只走一次、备份按份数轮转。
- 判据：
  - 步骤 2 末行 = `0`
  - 步骤 3 三个值与步骤 1 完全相同（幂等；`migrate.ts:54`「db.exec(chain.steps[1])」只重跑版本 1 的 `IF NOT EXISTS`）
  - 步骤 4 之后 `user_version` 回到 `2`、三张表回来，且**其它三库版本不变**
  - 步骤 5 的 `sync.db-v*` 文件数 ≤ `3`（`migrate.ts:13`「const BACKUP_KEEP = 3」）
  - 若第二次启动就让 `user_version` 继续往上跳，判失败（说明迁移脚本不是幂等的）

### TC-B0-05 三个新码写入 `errors.json` 且 HTTP 码与 `errors.md` 一致

- 覆盖：R-05
- 批次：B0｜类型：正例｜判据来源：直引（V-1「`errors.json` 含三个新码」；§4 B0「错误码扩列」）
- 前置：现状 `errors.json` 有 18 个键、没有这三个码（`packages/protocol/src/errors.json:2-19`）。
- 步骤：
  1. `Select-String -Path .\packages\protocol\src\errors.json -Pattern 'E_OFFSET','E_HASH_MISMATCH','E_REJECTED'`
  2. `node -e "const e=require('./packages/protocol/src/errors.json');console.log(['E_OFFSET','E_HASH_MISMATCH','E_REJECTED'].map(k=>k+'='+(e[k]?e[k].code:'MISSING')).join(','))"`
  3. `Select-String -Path .\apps\pc\src -Recurse -Pattern "'E_OFFSET'","'E_HASH_MISMATCH'","'E_REJECTED'" | Select-Object Path,LineNumber`
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-05'`
- 预期：三个码进单一源，服务里用数字码而不是裸字符串拼。
- 判据：
  - 步骤 1 三处命中各 ≥ `1`
  - 步骤 2 三个键都存在且 `code` 为数字，**互不相同**（`errors.md:36-38`）
  - 三码的 HTTP 语义与 `errors.md:36-38` 一致：`E_OFFSET` 409、`E_HASH_MISMATCH` 422、`E_REJECTED` 409（HTTP 码落在服务实现里，步骤 3 要能在 `apps/pc/src` 找到引用点）
  - 步骤 4 命中 ≥ `1`

### TC-B0-06 旧码一个不删、码值不重复、生成物无 diff

- 覆盖：R-06
- 批次：B0｜类型：负例｜判据来源：派生（§4 B0 出口「错误码可生成」；`errors.md:3`「服务文档只引用这里的码，不另造」给的是约束，不是机判形态）
- 前置：TC-B0-05 通过；工作区干净（`git status --porcelain` 为空）。
- 步骤：
  1. 记扩列前的键集：`node -e "const e=require('./packages/protocol/src/errors.json');console.log(Object.keys(e).length)"`（期望 18）
  2. 跑生成：`pnpm gen; $LASTEXITCODE`
  3. `git status --porcelain`
  4. 查重复码：`node -e "const e=require('./packages/protocol/src/errors.json');const v=Object.entries(e).map(([k,o])=>[k,o.code]);const d=v.filter(([k,c],i)=>v.findIndex(([k2,c2])=>c2===c)!==i);console.log(JSON.stringify(d))"`
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-06'`
- 预期：只增不改，生成稳定。
- 判据：
  - 步骤 1 = `18`（`packages/protocol/src/errors.json:2-19`）
  - 步骤 3 输出为空（生成物与源一致，无 diff）
  - 步骤 2 末行 = `0`
  - 步骤 4 输出 `[]`（无重复 code；若把 `E_REJECTED` 复用到既有 `E_SYNC_REJECTED` 的 `2002`，这里会红——见问题项 6）
  - 若某个既有键在扩列时被删或改名，判失败（旧码删除会打断 P2/P3 已发布的文案映射）

### TC-B0-07 键数边界：18 → 21，且 `code` 段不撞已有的 `2001` / `2002`

- 覆盖：R-05、R-06
- 批次：B0｜类型：边界｜判据来源：派生（V-1 只要求「含三个新码」；键数与 code 段冲突由现状 `errors.json:17-18` 的两个同步码推得）
- 前置：TC-B0-06 通过。
- 步骤：
  1. `node -e "const e=require('./packages/protocol/src/errors.json');console.log(Object.keys(e).length, JSON.stringify(Object.entries(e).filter(([k])=>/SYNC|OFFSET|HASH|REJECT/.test(k)).map(([k,o])=>k+':'+o.code)))"`
  2. 查三个新码的 `code` 是否落在既有段：`node -e "const e=require('./packages/protocol/src/errors.json');console.log([e.E_OFFSET.code,e.E_HASH_MISMATCH.code,e.E_REJECTED.code].sort((a,b)=>a-b).join(','))"`
  3. 查是否有别名共存：`Select-String -Path .\packages\protocol\src\errors.json -Pattern 'E_SYNC_BUSY','E_SYNC_REJECTED'`
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-07'`
- 预期：键数精确 +3，新码自占段位，不出现同义双码。
- 判据：
  - 步骤 1 的键数 = `21`（18 + 3；若同时保留 `E_SYNC_REJECTED` 与 `E_REJECTED` 则 = `22`，判失败或按问题项 6 结论处理）
  - 步骤 2 三个值互不相同，且不与 `2001` / `2002` 重复
  - 步骤 3 若两个同义码同时存在，本条判「待裁决」，不计通过（问题项 6）
  - 步骤 4 命中 ≥ `1`

### TC-B0-08 SHA-256 全文件 hash + 512 KiB 分块

- 覆盖：R-07、R-08
- 批次：B0｜类型：正例｜判据来源：直引（§0 Q-2「两端统一 SHA-256」、Q-3「块大小 512 KiB」）
- 前置：有 ≥ 3 个样本（1 B、512 KiB、1.5 MiB）；hash 工具可被单测直接调用。
- 步骤：
  1. 单测（测试名含 `TC-B0-08`）：对同一文件分别调「整文件 hash」与「分块枚举」两个入口
  2. 断言整文件 hash = `node -e "console.log(require('crypto').createHash('sha256').update(require('fs').readFileSync('<样本>')).digest('hex'))"` 的输出
  3. 断言分块数与块长：1 B → 1 块；512 KiB → 1 块；1.5 MiB → 3 块（512K + 512K + 512K）
  4. 查算法名落库：`node -e "...console.log(d.prepare(\"SELECT value FROM sync_meta WHERE key='hashAlgo'\").get())"`
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-08'`
- 预期：算法与块尺寸都是裁定值，可复算。
- 判据：
  - 步骤 2 两侧字符串相同且长度 = `64`（SHA-256 hex）
  - 步骤 3 块数与块长符合 512 KiB 口径（`android/sync/index.md:120`「块降到 512 KiB」）；末块 ≤ 512 KiB 且 > 0
  - 步骤 4 输出 `hashAlgo = sha256`（PRD `index.md:202`「算法名写进 `sync_meta` 便于以后升级」）
  - 步骤 5 命中 ≥ `1`
  - 全文不得出现 BLAKE3 分支（Q-2）

### TC-B0-09 代码与产物里没有 BLAKE3 残留

- 覆盖：R-07
- 批次：B0｜类型：负例｜判据来源：直引（§0 Q-2「两端统一 SHA-256，不测 BLAKE3」；§6 风险「一端 SHA-256、一端 BLAKE3」）
- 前置：TC-B0-08 通过。
- 步骤：
  1. `Select-String -Path .\apps\pc\src,.\packages\protocol\src -Include *.ts,*.json -Recurse -Pattern 'blake3','BLAKE3','@noble/hashes'`
  2. `Get-ChildItem .\apps\android\app\src -Recurse -Include *.kt | Select-String -Pattern 'BLAKE3','blake3'`
  3. 查依赖：`Select-String -Path .\apps\pc\package.json,.\package.json -Pattern 'noble'`
  4. 单测（测试名含 `TC-B0-09`）：喂同一份字节给两端实现（PC 单测 + Android 单测各一条同名断言），比对 hex 相同
- 预期：两端同一份字节算出同一个 hex，且没有第二套算法。
- 判据：
  - 步骤 1 命中数 = `0`
  - 步骤 2 命中数 = `0`
  - 步骤 3 命中数 = `0`（不引入 `@noble/hashes`）
  - 步骤 4 两端 hex 相同（这是「两端 hash 一致」的唯一机判证法；`pc/sync/index.md:134` 的 BLAKE3 属待回写，不作为判据）

### TC-B0-10 块边界三档与末块：512KiB-1 / 512KiB / 512KiB+1

- 覆盖：R-08
- 批次：B0｜类型：边界｜判据来源：派生（Q-3 只定 512 KiB；边界三档与末块是分块函数的标准边界）
- 前置：TC-B0-08 通过；分块函数可注入。
- 步骤：
  1. 单测（测试名含 `TC-B0-10`）造三个内存缓冲：`524287`、`524288`、`524289` 字节
  2. 分别枚举块，记块数与每块长度
  3. 再造 `1048576`（2 × 512 KiB）与 `1048577` 字节，各枚举一次
  4. 断言「块长之和 = 文件长度」对五个输入都成立
- 预期：临界点不出现空块、不出现 0 长末块、不出现半块拼整块。
- 判据：
  - `524287` → 1 块（524287）；`524288` → 1 块（524288）；`524289` → 2 块（524288 + 1）
  - `1048576` → 2 块；`1048577` → 3 块（块长 524288 / 524288 / 1）
  - 任何输入下都不产生长度 `0` 的块
  - 块长之和 = 输入长度（五例全部成立）

### TC-B1-01 hash 缓存命中：同一文件在多轮 manifest 之间只算一次

- 覆盖：R-09、R-10
- 批次：B1｜类型：正例｜判据来源：直引（V-2「同一文件二次请求打桩计数 = 1」；§4 B1 出口「同一文件二次请求不再算 hash」）
- 前置：TC-B0-08 通过；`resource` 下有一个 1 MiB 样本；hash 计算入口有打桩计数点；`sync_hashcache` 可用。
- 步骤：
  1. 单测（测试名含 `TC-B1-01`）：清计数 → 调 `GET /sync/manifest?includeHash=true`（或直接调服务函数）
  2. 不改文件，再调一次同样请求
  3. 读计数与 `SELECT path,size_bytes,mtime,hash FROM sync_hashcache`
  4. 手工把该行删掉，再请求一次，断言计数 +1（缓存缺失会重算）
  5. 造一个已不存在的路径行（`INSERT` 一条假 path），重启一次，断言该行被清
  6. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B1-01'`
- 预期：缓存键命中即复用，坏缓存行启动即清。
- 判据：
  - 步骤 2 之后计数 = `1`（V-2；`pc/sync/index.md:217`「缓存键 `path + size + mtime`」）
  - 步骤 3 恰好一行，`size_bytes` / `mtime` 与磁盘一致，`hash` 为 64 位 hex
  - 步骤 4 计数 = `2`（删缓存必须重算，不允许内存兜底冒充持久缓存）
  - 步骤 5 假 path 行不存在（`pc/sync/index.md:311`「启动时清理「路径已不存在」的项」）
  - 步骤 6 命中 ≥ `1`

### TC-B1-02 manifest 字段齐、`dataVersion` 与分片配套

- 覆盖：R-11、R-14
- 批次：B1｜类型：正例｜判据来源：直引（V-2「返回项含 `path` / `size` / `mtime` / `dataVersion`」）
- 前置：TC-B1-01 通过；`resource\ipinfo\data\meta.json` 已由 P3 分片流程生成；`$tk` 有效。
- 步骤：
  1. `curl -s -H "x-keeper-token: $tk" "http://127.0.0.1:7311/sync/manifest" -o "$env:TEMP\p4-manifest.json"; Get-Content "$env:TEMP\p4-manifest.json" -Raw | ConvertFrom-Json | Select-Object -ExpandProperty files | Select-Object -First 3`
  2. `Get-Content <resource>\ipinfo\data\meta.json -Raw | ConvertFrom-Json | Select-Object dataVersion,hash,producedBy`
  3. 改一条绑定后重建分片，再请求一次 manifest
  4. 不改任何东西，再重建一次分片，再请求
- 预期：字段齐、版本与分片同源、分片未变时版本不动。
- 判据：
  - 步骤 1 每项含 `path`、`size`、`mtime`、`dataVersion` 四个键（V-2）
  - 步骤 1 的 `dataVersion` = 步骤 2 的 `meta.json.dataVersion`（`pc/sync/index.md:191`「`dataVersion`、`schemaVersion`」）
  - 步骤 3 之后 `dataVersion` = 旧 + 1（内容变一次加一）
  - 步骤 4 之后 `dataVersion` 与步骤 3 相同（`apps/pc/src/main/library/shards.ts:88`「if (previousHash === hash) {」直接返回旧版本）
  - 步骤 1 的 `path` 都是相对 `resource` 的斜杠路径，不带盘符

### TC-B1-03 `includeHash` 开关：默认只给大小与 mtime

- 覆盖：R-12
- 批次：B1｜类型：正例｜判据来源：直引（`pc/sync/index.md:36`「`includeHash=false` 时只给大小与 mtime，手机按需再要 hash」）
- 前置：TC-B1-02 通过。
- 步骤：
  1. `curl -s -H "x-keeper-token: $tk" "http://127.0.0.1:7311/sync/manifest" -o "$env:TEMP\p4-m1.json"`
  2. `curl -s -H "x-keeper-token: $tk" "http://127.0.0.1:7311/sync/manifest?includeHash=true" -o "$env:TEMP\p4-m2.json"`
  3. 两个文件各取第一项，比较键集
  4. 计数打桩：两次调用后 hash 计算次数
- 预期：默认不带 hash，显式要求才带，且仍走缓存。
- 判据：
  - 步骤 1 的项键集 = `path` / `size` / `mtime` / `dataVersion`（无 `hash` 键）
  - 步骤 2 的项额外含 `hash` 且为 64 位 hex
  - 步骤 4 的 hash 计算次数在 `includeHash=true` 那次 = 文件数（首次），再请求一次不再增加
  - 两次的 `path` / `size` / `mtime` 完全一致（开关不改变文件清单本身）

### TC-B1-04 无 token / 伪造 token / 过期 token 一律 401 且不吐清单

- 覆盖：R-13
- 批次：B1｜类型：负例｜判据来源：直引（§1.1「缺失/过期/伪造一律 401」；V-2 的字段判据只在有凭据时成立）
- 前置：服务已起；`$tk` 有效；另备：无 token、`token=deadbeef`、已吊销会话的 token（用 `POST /api/auth/refresh` 后手工置 `revoked_at`）。
- 步骤：
  1. `curl -s -o "$env:TEMP\p4-noauth.json" -w "%{http_code}" "http://127.0.0.1:7311/sync/manifest"`
  2. `curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/sync/manifest?token=deadbeef"`
  3. `curl -s -o NUL -w "%{http_code}" -H "x-keeper-token: $tk" "http://127.0.0.1:7311/sync/deletions?since=0"`（对照，应 200）
  4. `Get-Content "$env:TEMP\p4-noauth.json" -Raw`
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B1-04'`
- 预期：无凭据一个字段都不给。
- 判据：
  - 步骤 1、2 末行都 = `401`
  - 步骤 4 响应体不含 `path` / `files` / `dataVersion` 任何清单字段，且不含文件字节（`pc/sync/index.md:37`「不返回任何清单或文件内容」）
  - 步骤 3 末行 = `200`（拒绝不能把正常请求也挡掉）
  - 错误码按 `E_TOKEN_EXPIRED` 透出（`errors.md:17`）；不得返回 `E_NOT_LOGGED_IN` 冒充（`apps/pc/src/main/server/routes/guard.ts:25` 现状返回的是 `E_NOT_LOGGED_IN`，同步端点需按 PRD 口径换成 `E_TOKEN_EXPIRED`）
  - 步骤 5 命中 ≥ `1`

### TC-B1-05 manifest 不含 `.part`、不含非白名单目录、空 `resource` 给空清单

- 覆盖：R-11
- 批次：B1｜类型：边界｜判据来源：派生（V-2 只说字段齐；`.part` 不参与 manifest 来自 `pc/sync/index.md:263`，非白名单来自 `:189`）
- 前置：TC-B1-02 通过；`resource` 下有正常样本。
- 步骤：
  1. 在 `media\video` 放一个 `uploading.mp4.part`（1 MiB）
  2. 在 `resource\notthere\x.mp4` 与 `resource\config\config.json` 各放一份
  3. 请求 manifest，取全部 `path`
  4. 把 `resource` 换成一个空目录，重启后请求 manifest
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B1-05'`
- 预期：`.part` 与白名单外路径都不出现；空库给空数组而不是报错。
- 判据：
  - 步骤 3 的 `path` 集合不含 `*.part`（`pc/sync/index.md:263`「不参与扫描与 manifest」）
  - 步骤 3 的 `path` 集合不含 `notthere/` 前缀
  - `config/config.json` 属于白名单（`pc/sync/index.md:189`「白名单：`media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`」），出现在清单里且 `size` / `mtime` 正确
  - 步骤 4 返回空数组且 HTTP 200（空库不是错误）
  - 步骤 5 命中 ≥ `1`

### TC-B1-06 Range 下载回 206 且 `Content-Range` 精确

- 覆盖：R-15
- 批次：B1｜类型：正例｜判据来源：直引（V-3 的 curl 判据）
- 前置：TC-B1-02 通过；`media\video\a.mp4` 已入库且 > 4096 B；`$tk` 有效；`$size = (Get-Item <resource>\media\video\a.mp4).Length`。
- 步骤：
  1. `curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`
  2. `curl -s -o "$env:TEMP\p4-chunk.bin" -H "Range: bytes=1024-2047" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`
  3. `(Get-Item "$env:TEMP\p4-chunk.bin").Length`
  4. 用 `x-keeper-token` 头再跑一次步骤 1
- 预期：两种凭据写法都通，区间严丝合缝。
- 判据：
  - 步骤 1 首行含 `206`，响应头含 `Content-Range: bytes 0-1023/<size>`（V-3；`apps/pc/src/main/server/routes/media.ts:71`）
  - 步骤 3 = `1024`
  - 步骤 4 结果与步骤 1 一致（`apps/pc/src/main/server/routes/guard.ts:7` 头优先、查询参数次之）
  - 块尺寸 512 KiB 口径下，`bytes=0-524287` 也回 `206` 且体长 524288
  - 若首行是 `200`，判失败（会把块下载退化为整包）

### TC-B1-07 无 Range 回 200 + `Accept-Ranges: bytes`

- 覆盖：R-17
- 批次：B1｜类型：正例｜判据来源：直引（V-3 的「无 Range」分支，PRD `index.md:193` 同族判据）
- 前置：TC-B1-06 通过。
- 步骤：
  1. `curl -s -D "$env:TEMP\p4-full.h" -o NUL "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`
  2. `Select-String -Path "$env:TEMP\p4-full.h" -Pattern 'HTTP/','Accept-Ranges','Content-Length'`
  3. `curl -s -o "$env:TEMP\p4-full.bin" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`，量体长
- 预期：整包下载是「明确声明的能力」，不是意外行为。
- 判据：
  - 步骤 2 首行含 `200`
  - 响应头含 `Accept-Ranges: bytes`（`apps/pc/src/main/server/routes/media.ts:64`）
  - `Content-Length` = `$size`，步骤 3 体长 = `$size`
  - 响应头不带 `Content-Range`（无区间请求不应出现该头）

### TC-B1-08 越界 Range 回 416 且不吐全量

- 覆盖：R-16
- 批次：B1｜类型：负例｜判据来源：直引（V-3「越界 → `416`」）
- 前置：TC-B1-06 通过；`$size` 已知。
- 步骤：
  1. `curl -s -D - -o NUL -H "Range: bytes=$size-" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`
  2. `curl -s -D - -o "$env:TEMP\p4-416.bin" -H "Range: bytes=999999999-" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`
  3. 量步骤 2 落盘字节数
  4. 试非法头 `-H "Range: bytes=abc"`
- 预期：不可满足就明说，别偷偷回整包。
- 判据：
  - 步骤 1、2 首行都含 `416`
  - 响应头含 `Content-Range: bytes */<size>`（`apps/pc/src/main/server/routes/media.ts:60`）
  - 步骤 3 = `0`
  - 步骤 4 不得返回 `200` 全量（非法 Range 按忽略或 `416` 处理，二者取其一，但必须可预测且写进 spec）
  - 若任何一例回 `200`/`206`，判失败

### TC-B1-09 路径穿越与 suffix range 两种边界

- 覆盖：R-18
- 批次：B1｜类型：边界｜判据来源：派生（PRD 未写穿越；按 V-3 的端点语义与 `apps/pc/src/main/server/routes/media.ts:39-45` 的既有实现补齐）
- 前置：TC-B1-06 通过；`$tk` 有效；`user.db` 存在。
- 步骤：
  1. `curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/sync/file?path=../../user.db&token=$tk"`
  2. `curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/sync/file?path=C:\Windows\win.ini&token=$tk"`
  3. `curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/sync/file?path=media/video/..%2f..%2f..%2fuser.db&token=$tk"`
  4. `curl -s -D - -o NUL -H "Range: bytes=-1024" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`
  5. `curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&token=$tk"`（对照）
- 预期：三个穿越都挡在 200 之外，正常读与末尾区间仍可用。
- 判据：
  - 步骤 1–3 状态码 ∈ {`400`, `403`, `404`}，均非 `200`/`206`（`apps/pc/src/main/server/routes/media.ts:42`）
  - 穿越拒绝的码与未鉴权的 `401` 不同（否则无法区分「没登录」与「越界」）
  - 步骤 4 首行 `206`，`Content-Range: bytes <size-1024>-<size-1>/<size>`（suffix range 是末尾 N 字节，不是开头）
  - 步骤 5 = `200`（拒绝不能误伤正常读）

### TC-B2-01 两段 PUT 拼接 `.part`，返回已落盘长度

- 覆盖：R-19
- 批次：B2｜类型：正例｜判据来源：直引（V-4「先传 1024 字节再传 offset=1024 通过；`.part` 长度等于已落盘字节」）
- 前置：TC-B1-06 通过；准备 `chunk1.bin`（1024 B）与 `chunk2.bin`（2048 B）；`resource` 内 `.part` 目录已存在或自动创建。
- 步骤：
  1. `curl -s -X PUT -H "x-keeper-token: $tk" -H "content-type: application/octet-stream" --data-binary "@chunk1.bin" "http://127.0.0.1:7311/sync/file?path=media/video/new.mp4&offset=0"`
  2. `curl -s -X PUT -H "x-keeper-token: $tk" -H "content-type: application/octet-stream" --data-binary "@chunk2.bin" "http://127.0.0.1:7311/sync/file?path=media/video/new.mp4&offset=1024"`
  3. `Get-ChildItem <resource> -Recurse -Filter '*new.mp4*' | Select-Object Name,Length`
  4. `Test-Path <resource>\media\video\new.mp4`
- 预期：`.part` 按 offset 追加，正式文件还没出现。
- 判据：
  - 步骤 1 返回的已落盘长度 = `1024`；步骤 2 = `3072`（`pc/sync/index.md:225`「返回实际落盘长度」）
  - 步骤 3 里 `.part` 文件 `Length` = `3072`（V-4「`.part` 长度等于已落盘字节」）
  - 步骤 4 = `False`（`pc/sync/index.md:230`「`commit` 前不覆盖正式文件」）
  - `.part` 落在 `resource` 内的临时位置，不出现在 `media/` 正常扫描结果里

### TC-B2-02 并发上限 2、同一文件只允许一条进行中传输

- 覆盖：R-22
- 批次：B2｜类型：正例｜判据来源：直引（§3.3「并发上限 2 条传输连接，同一文件只允许一条进行中传输」）
- 前置：TC-B2-01 通过；可用于并发的样本 ≥ 3 个（各 ≥ 4 MiB，便于观察并发窗口）。
- 步骤：
  1. 单测（测试名含 `TC-B2-02`）：在传输入口打桩，进函数 +1 / 出函数 -1，记录峰值
  2. 同时发起 4 条 `PUT`（3 个不同 path + 1 个与第 1 条同 path 的重复）
  3. 记峰值与「同 path 被拒/串行」的结果
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B2-02'`
- 预期：峰值不超过 2，同文件第二条不并行。
- 判据：
  - 峰值 ≤ `2`（`pc/sync/index.md:224`「并发限制 2 条连接」）
  - 同一 `path` 的第二条请求要么被串行化，要么返回明确的拒绝码，不得两个写入器同时写同一个 `.part`
  - `.part` 最终长度 = 各段之和，不出现交错写坏（长度不等于任意单段）
  - 步骤 4 命中 ≥ `1`

### TC-B2-03 offset 与 `.part` 长度不符回 `E_OFFSET` + 实际长度

- 覆盖：R-20
- 批次：B2｜类型：负例｜判据来源：直引（V-4「offset=500 返回 `E_OFFSET` 且带实际长度」；§1.2）
- 前置：TC-B2-01 通过（已存在一个 3072 B 的 `.part`）。
- 步骤：
  1. `curl -s -o "$env:TEMP\p4-offset.json" -w "%{http_code}" -X PUT -H "x-keeper-token: $tk" --data-binary "@chunk1.bin" "http://127.0.0.1:7311/sync/file?path=media/video/new.mp4&offset=500"`
  2. `Get-Content "$env:TEMP\p4-offset.json" -Raw`
  3. 量 `.part` 长度
  4. `curl -s -o NUL -w "%{http_code}" -X PUT -H "x-keeper-token: $tk" --data-binary "@chunk1.bin" "http://127.0.0.1:7311/sync/file?path=media/video/new.mp4&offset=3072"`（对齐，对照）
- 预期：错位就报错并告知实际位置，别悄悄覆盖。
- 判据：
  - 步骤 1 末行 = `409`（`errors.md:36`「`E_OFFSET` \| 409」）
  - 步骤 2 含错误码 `E_OFFSET` 与当前 `.part` 实际长度 `3072`（V-4「带实际长度」）
  - 步骤 3 仍为 `3072`（错位请求不写盘、不截断）
  - 步骤 4 末行 = `200`（对齐后继续可写）

### TC-B2-04 offset 等于实际长度时幂等重传不损坏 `.part`

- 覆盖：R-19
- 批次：B2｜类型：边界｜判据来源：派生（V-4 只给「对齐通过」；「同一段重复发」是断点续传最常见的边界）
- 前置：TC-B2-03 通过。
- 步骤：
  1. 记 `.part` 的 `Length` 与 `Get-FileHash`
  2. 用同一个 `offset=3072`、同一份 `chunk2.bin` 连发两次
  3. 再记 `Length` 与 `Get-FileHash`
  4. 用 `offset=0` 重发 `chunk1.bin`（回到开头）
- 预期：重复对齐写不产生重复拼接；回退到 0 要么报 `E_OFFSET`，要么明确截断重写。
- 判据：
  - 步骤 3 的 `Length` = 步骤 1 + `2048`（只加一次）
  - 步骤 3 的 `Get-FileHash` 与「只发一次」的期望内容一致
  - 步骤 4 的行为必须可预测：`409 E_OFFSET`（不截断）或截断重写（`Length` = 1024），二者取其一并在 spec 写明；不得出现「静默丢弃前 3072 字节但长度仍变大」
  - 结果写进本轮 spec 的传输章节

### TC-B2-05 hash 一致 → `fsync` + 原子改名 + 置 `synced`

- 覆盖：R-23
- 批次：B2｜类型：正例｜判据来源：直引（V-5 的成功分支；§2 目标 3）
- 前置：TC-B2-01 通过；`new.mp4` 的 `.part` 已完整（3072 B）；记下其 SHA-256。
- 步骤：
  1. `$h = (Get-FileHash <resource 内 .part 路径> -Algorithm SHA256).Hash.ToLower()`
  2. `curl -s -o "$env:TEMP\p4-commit.json" -w "%{http_code}" -X POST -H "x-keeper-token: $tk" -H "content-type: application/json" -d "{\"path\":\"media/video/new.mp4\",\"hash\":\"$h\"}" "http://127.0.0.1:7311/sync/commit"`
  3. `Test-Path <resource>\media\video\new.mp4`
  4. `Get-ChildItem <resource> -Recurse -Filter '*new.mp4*'`
  5. 下一次 manifest 里该路径出现且 `size` = 3072
- 预期：正式文件出现，`.part` 消失，清单同步反映。
- 判据：
  - 步骤 2 末行 = `200`
  - 步骤 3 = `True`，文件字节与 `.part` 拼出的内容逐字节相同（`Get-FileHash` 比对）
  - 步骤 4 不再有 `.part` 残留（`pc/sync/index.md:226`「回收 `.part`」）
  - 步骤 5 的 manifest 含 `media/video/new.mp4` 且 `size` = `3072`
  - 「原子改名」可判：改名前正式路径不存在，改名后 `.part` 不存在，中间不出现半长正式文件

### TC-B2-06 坏 hash：正式文件一字未动、`.part` 被删、回 422

- 覆盖：R-24
- 批次：B2｜类型：负例｜判据来源：直引（V-5「正式文件字节不变、`.part` 被删、返回 `E_HASH_MISMATCH`」）
- 前置：TC-B2-05 通过；有一个已存在的正式文件 `media/video/keep.mp4`（旧内容，记 `Get-FileHash` 为 `$old`）；另有一个完整 `.part` 装的是新内容。
- 步骤：
  1. 记 `keep.mp4` 的 `Length`、`LastWriteTime`、`Get-FileHash`
  2. `curl -s -o "$env:TEMP\p4-hash.json" -w "%{http_code}" -X POST -H "x-keeper-token: $tk" -H "content-type: application/json" -d "{\"path\":\"media/video/keep.mp4\",\"hash\":\"0000000000000000000000000000000000000000000000000000000000000000\"}" "http://127.0.0.1:7311/sync/commit"`
  3. 再记三个值
  4. `Get-ChildItem <resource> -Recurse -Filter '*keep.mp4*'`
  5. `Get-Content "$env:TEMP\p4-hash.json" -Raw`
- 预期：坏回执只能毁掉 `.part`，不能碰正式文件。
- 判据：
  - 步骤 2 末行 = `422`（`errors.md:37`「`E_HASH_MISMATCH` \| 422」）
  - 步骤 5 含 `E_HASH_MISMATCH`
  - 步骤 3 的 `Length` 与 `Get-FileHash` = 步骤 1（`pc/sync/index.md:227`「正式文件一字未动」）
  - 步骤 4 里 `.part` 已不存在（坏回执删 `.part`）
  - 正式文件未被改成新内容（内容哈希仍 = `$old`）

### TC-B2-07 commit 前不覆盖正式文件；`.part` 7 天未完成清理

- 覆盖：R-25
- 批次：B2｜类型：负例｜判据来源：直引（§1.2「上传期间不覆盖正式文件」「`.part` 7 天未完成清理」）
- 前置：TC-B2-06 通过；注入时钟可用（`apps/pc/src/main/clock.ts:12`「export function fixedClock(」）。
- 步骤：
  1. 对已有正式文件 `keep.mp4` 发两次 `PUT`（`offset=0`、`offset=1024`），不 `commit`
  2. 查正式文件哈希与 `.part` 长度
  3. 单测（测试名含 `TC-B2-07`）：把时钟推到 7 天 + 1 分钟后触发清理
  4. 查 `.part` 是否被清、`manifest` 是否曾列出它
- 预期：正式文件在整个上传窗口内不变；过期 `.part` 被清且从不进清单。
- 判据：
  - 步骤 2 正式文件 `Get-FileHash` 未变，`.part` 长度 = 2048
  - 步骤 4 `.part` 已不存在（`pc/sync/index.md:229`「7 天未完成清理」）
  - 清理前后 manifest 都不含该 `.part` 路径（`pc/sync/index.md:263`）
  - 未到 7 天的 `.part` 不被清（用注入时钟取「7 天 - 1 分钟」验一次）

### TC-B2-08 无 `.part` 直接 commit / 重复 commit 的边界

- 覆盖：R-25
- 批次：B2｜类型：边界｜判据来源：派生（V-5 只覆盖「有 `.part` 且 hash 不符」；「没有 `.part`」与「已 commit 再 commit」是同一入口的两种边界）
- 前置：TC-B2-05 通过（已有一个成功 commit 的文件）。
- 步骤：
  1. 对一个从未上传过的路径 `media/video/ghost.mp4` 直接 `POST /sync/commit`（hash 随便给 64 位 hex）
  2. 对已成功 commit 的 `new.mp4` 再 commit 一次（hash 用正确值）
  3. 对已成功 commit 的 `new.mp4` commit 一次错误 hash
  4. 记录三次的状态码与响应体
- 预期：三种边界各有明确结论，且第 3 步不能毁掉已落地的正式文件。
- 判据：
  - 步骤 1 不得返回 `200`（没有 `.part` 就没有可信内容，应给 4xx 并说明原因）
  - 步骤 2 幂等：`200`，正式文件哈希不变
  - 步骤 3 回 `422` + `E_HASH_MISMATCH`，且**已存在的正式文件不被删除**（`pc/sync/index.md:321`「返回 `E_HASH_MISMATCH`，保留旧文件」）
  - 三次行为写进 spec 的 commit 章节（本条判据依赖 spec 落定，属派生）

### TC-B2-09 删掉手机上传的文件 → 同路径写一条拒收

- 覆盖：R-26
- 批次：B2｜类型：正例｜判据来源：直引（V-6 前半；§1.2「`originDeviceId` 非空 → 同路径写一条拒绝记录」）
- 前置：TC-B2-05 通过（`new.mp4` 是经 `PUT`+`commit` 上传的，`origin_device_id` 非空）。
- 步骤：
  1. `node -e "...console.log(JSON.stringify(d.prepare(\"SELECT path,origin_device_id FROM sync_hashcache WHERE path='media/video/new.mp4'\").get()))"`（先确认来源设备可查）
  2. 在 PC 上删除 `media\video\new.mp4`（走资源库删除入口，让对账发现缺失）
  3. 触发一次对账（或重启）
  4. `node -e "...console.log(JSON.stringify(d.prepare(\"SELECT path,rejected_at,size_bytes,origin_device_id,resolved_at FROM sync_rejected\").all()))"`
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B2-09'`
- 预期：删了手机给的东西，就要防它回流。
- 判据：
  - 步骤 4 恰有一行 `path = media/video/new.mp4`，`rejected_at` 为 UTC 毫秒，`size_bytes` > 0，`origin_device_id` 非空（`pc/sync/index.md:239`）
  - `resolved_at` 为 `NULL`（尚未解除）
  - 同一次变动里 `sync_deletion` 也有一行（见 TC-B2-13），两表各自独立成立
  - 步骤 5 命中 ≥ `1`

### TC-B2-10 `DELETE /sync/rejected?path=` 之后同一路径恢复可传

- 覆盖：R-28
- 批次：B2｜类型：正例｜判据来源：直引（V-6「`DELETE /sync/rejected?path=` 后同一请求 200 并可 commit」）
- 前置：TC-B2-09 通过（拒收已存在）。
- 步骤：
  1. `curl -s -o NUL -w "%{http_code}" -X DELETE -H "x-keeper-token: $tk" "http://127.0.0.1:7311/sync/rejected?path=media/video/new.mp4"`
  2. 重新 `PUT` 同一路径（`offset=0`，`chunk1.bin`）
  3. `POST /sync/commit`（hash 用 `.part` 的实际哈希）
  4. 查 `sync_rejected` 的 `resolved_at`
- 预期：解除即放行，落盘与 commit 都能走通。
- 判据：
  - 步骤 1 末行 = `200`
  - 步骤 2 末行 = `200`（不再是 409）
  - 步骤 3 末行 = `200`，正式文件重新出现
  - 步骤 4 的 `resolved_at` 非空（记录保留、只标记）
  - 解除前必须先 409（顺序见 TC-B2-11），本条只证「解除后能过」

### TC-B2-11 拒收期间 `PUT` 回 409 且不创建 `.part`

- 覆盖：R-21、R-27
- 批次：B2｜类型：负例｜判据来源：直引（§1.2「命中拒绝清单返回 409 + `E_REJECTED`，不落盘」；V-6）
- 前置：先按 TC-B2-09 造出一条未解除的拒收（本条在其之前执行，或重新造一条）。
- 步骤：
  1. 记 `resource` 下 `*.part` 的数量 `$p0`
  2. `curl -s -o "$env:TEMP\p4-rej.json" -w "%{http_code}" -X PUT -H "x-keeper-token: $tk" --data-binary "@chunk1.bin" "http://127.0.0.1:7311/sync/file?path=media/video/new.mp4&offset=0"`
  3. 再记 `*.part` 数量与 `Get-Content "$env:TEMP\p4-rej.json" -Raw`
  4. 查 `sync_rejected` 该行是否被改写（`rejected_at` 不应变）
- 预期：被拒的路径连一个字节都不该落地。
- 判据：
  - 步骤 2 末行 = `409`（`errors.md:38`）
  - 步骤 3 的响应体含 `E_REJECTED`
  - 步骤 3 的 `*.part` 数量 = `$p0`（`pc/sync/index.md:225`「不落盘」——这条同时钉住 V-6 与 V-4 的边界）
  - 步骤 4 的 `rejected_at` 未变（重试不刷新拒收时间）

### TC-B2-12 解除只清拦截、记录留 30 天、再次删除重新写拒收

- 覆盖：R-29
- 批次：B2｜类型：边界｜判据来源：直引（§6 风险「解除只清拦截、不删记录；再次删除会重新写拒收」；§1.2 保留期）
- 前置：TC-B2-10 通过（该路径已解除过一次）。
- 步骤：
  1. 查 `sync_rejected` 该行是否仍在（`resolved_at` 非空）
  2. 再删一次同一路径（走资源库删除），触发对账
  3. 查该行的 `rejected_at` 与 `resolved_at`
  4. 单测（测试名含 `TC-B2-12`）：注入时钟推 30 天 + 1 分钟，触发清理，查该行
  5. 推 29 天 23 小时，再查一次（未到期不清）
- 预期：解除不是删除；反复删除会重新拦截；到期才清理。
- 判据：
  - 步骤 1 行仍在，`resolved_at` 非空（`ui/pc/pages/sync/index.md:103`「记录永久保留，解除后标记而非删除」）
  - 步骤 3 的 `rejected_at` 更新为新的 UTC 毫秒、`resolved_at` 回到 `NULL`（重新拦截）
  - 步骤 4 该行被清理（`pc/sync/index.md:242`「`resolved_at` 非空后保留 30 天清理」）
  - 步骤 5 该行仍在（保留期是 30 天，不是 29 天）
  - 未解除的行永不清理（另造一条未解除记录，推 365 天后仍在）

### TC-B2-13 删除事件五字段齐、按对账发现缺失写入

- 覆盖：R-30
- 批次：B2｜类型：正例｜判据来源：直引（V-7「删源文件后 `sync_deletion` 增 1 行且 `origin_device_id` 符合」；§1.2 字段表）
- 前置：TC-B2-05 通过；`resource` 下有 PC 自己放入的 `pcput.mp4`（`origin_device_id` 应为 `NULL`）与手机上传的 `new.mp4`（非空）。
- 步骤：
  1. 记 `sync_deletion` 行数 `$n0`
  2. 手工删 `media\video\pcput.mp4`，触发对账
  3. `node -e "...console.log(JSON.stringify(d.prepare(\"SELECT path,deleted_at,device_id,origin_device_id,size_bytes FROM sync_deletion ORDER BY deleted_at DESC LIMIT 1\").get()))"`
  4. 再删 `media\video\new.mp4`，触发对账，查两行
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B2-13'`
- 预期：事件由「对账发现缺失」产生，字段可追责。
- 判据：
  - 步骤 3 的行数 = `$n0 + 1`，五字段齐全且 `deleted_at` 为 UTC 毫秒（`pc/sync/index.md:237`）
  - `pcput.mp4` 的 `origin_device_id` = `NULL`（PC 自己放入，`:278`）
  - `new.mp4` 的 `origin_device_id` 非空且等于上传它的设备
  - `size_bytes` = 删除前的文件字节数（不是 0）
  - 事件在**对账发现缺失之后**写入：删文件后不触发对账时行数不变（PRD §1.6「资源库对账发现缺失 → 调同步服务写事件」）
  - 步骤 5 命中 ≥ `1`

### TC-B2-14 `GET /sync/deletions?since=` 游标语义与幂等

- 覆盖：R-31
- 批次：B2｜类型：正例｜判据来源：直引（V-7「`GET /sync/deletions?since=0` 返回该行」）
- 前置：TC-B2-13 通过（已有 ≥ 2 条事件，`deleted_at` 不同）。
- 步骤：
  1. `curl -s -H "x-keeper-token: $tk" "http://127.0.0.1:7311/sync/deletions?since=0" -o "$env:TEMP\p4-del0.json"`
  2. 取第一条的 `deletedAt` 记为 `$t1`，再请求 `since=$t1`
  3. 用同一 `since=$t1` 再请求一次
  4. 请求 `since=<未来时间>`
- 预期：游标之后才算新事件；重复拉不重复消费也不丢。
- 判据：
  - 步骤 1 返回全部事件且按 `deletedAt` 升序
  - 步骤 2 返回的条目 `deletedAt` 都 > `$t1`（游标是开区间，`pc/sync/index.md:310`「手机按 `since` 游标取」）
  - 步骤 3 与步骤 2 结果逐字节相同（幂等，不因重复拉取而删行）
  - 步骤 4 返回空数组且 HTTP 200
  - 返回项含 `path` / `deletedAt` / `deviceId` / `originDeviceId` / `sizeBytes` 五字段

### TC-B2-15 `config/`、`ipinfo/` 的删除不发删除事件

- 覆盖：R-33
- 批次：B2｜类型：负例｜判据来源：直引（§1.2「`config/`、`ipinfo/` 的删除走整片/版本替换，不发删除事件」）
- 前置：TC-B2-14 通过；`resource` 下有 `config/config.json` 与 `ipinfo/data/*.json`。
- 步骤：
  1. 记 `sync_deletion` 行数 `$n0`
  2. 删 `config\config.json`，触发对账
  3. 删 `ipinfo\data\material.json`，重建分片，触发对账
  4. 查行数与 `path` 前缀分布
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B2-15'`
- 预期：这两类删除绝不进「手机待确认」。
- 判据：
  - 步骤 4 行数 = `$n0`（两次删除一条事件都不产生）
  - `sync_deletion` 里没有任何 `config/%` 或 `ipinfo/%` 的 `path`（历史行也扫一遍）
  - 分片重建后 `dataVersion` + 1（删除走版本替换，`pc/sync/index.md:194`「重新生成分片（版本+1），不写排除清单」）
  - `sync_rejected` 行数不变（条目删除不产生拒收）
  - 步骤 5 命中 ≥ `1`

### TC-B2-16 30 天保留期边界：29 天在、31 天清

- 覆盖：R-32
- 批次：B2｜类型：边界｜判据来源：派生（V-7 只写「超 30 天的行被清理」；两侧边界由 `pc/sync/index.md:242` 推得）
- 前置：TC-B2-13 通过；注入时钟可用。
- 步骤：
  1. 单测（测试名含 `TC-B2-16`）：造 3 条事件，`deleted_at` 分别为「现在 - 29 天」「现在 - 30 天 - 1 秒」「现在」
  2. 触发清理任务
  3. 查剩余行
  4. 把时钟推 1 天，再清理一次
- 预期：只清过期的，不多清也不少清。
- 判据：
  - 步骤 3 剩 2 行：29 天的与「现在」的都在，`- 30 天 - 1 秒` 的被清（`pc/sync/index.md:242`「删除事件保留 30 天」）
  - 步骤 4 之后 29 天那条也被清
  - 清理不触碰 `sync_rejected` 未解除的行
  - 清理次数写进日志（无阈值断言）

### TC-B2-17 `POST /sync/exclude` 条目级合并，`updatedAt` 晚者胜

- 覆盖：R-34
- 批次：B2｜类型：正例｜判据来源：直引（V-8「两条同路径条目 `updatedAt` 晚者胜」）
- 前置：TC-B2-15 通过；`$tk` 有效；`config/exclude.json` 可写。
- 步骤：
  1. `curl -s -X POST -H "x-keeper-token: $tk" -H "content-type: application/json" -d "{\"path\":\"media/video/x.mp4\",\"sizeBytes\":100,\"deletedAt\":1790000000000,\"source\":\"phone\",\"scope\":\"phone\",\"state\":\"excluded\",\"updatedAt\":1790000000000}" "http://127.0.0.1:7311/sync/exclude"`
  2. 同路径再推一条更晚的 `updatedAt` 与 `state=restored`
  3. 同路径再推一条更早的 `updatedAt` 与 `state=excluded`（必须被忽略）
  4. `Get-Content <resource>\config\exclude.json -Raw | ConvertFrom-Json`
- 预期：最后生效的是「最新那条」，旧条目不能翻盘。
- 判据：
  - 步骤 4 中该 `path` 只有一条，`state` = `restored` 且 `updatedAt` = 步骤 2 的值（V-8；`android/sync/index.md:192`）
  - 步骤 3 没有把它改回 `excluded`
  - 条目字段齐：`path` / `sizeBytes` / `deletedAt` / `source` / `scope` / `state` / `updatedAt`，`scope` 恒为 `phone`（`android/sync/index.md:185`）
  - 其它路径的条目未被顺手重写（条目级合并，不是整片覆盖）

### TC-B2-18 PC 不自行新增排除条目

- 覆盖：R-37
- 批次：B2｜类型：负例｜判据来源：直引（§1.2「不写」行；§1.1 上行顺序「由手机串行」）
- 前置：TC-B2-17 通过。
- 步骤：
  1. 记 `exclude.json` 的条目数与 `Get-FileHash`
  2. 在 PC 上删一个 `media/` 文件并触发对账（会写删除事件 + 可能写拒收）
  3. 再记条目数与文件哈希
  4. 在 PC 页面上执行一次「解除拒收」，再记一次
  5. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B2-18'`
- 预期：排除清单只从手机来，PC 的手脚不进去。
- 判据：
  - 步骤 3 的条目数与 `Get-FileHash` = 步骤 1（删除与拒收都不写 `exclude.json`）
  - 步骤 4 之后仍然不变
  - `sync_rejected` 与 `sync_deletion` 有变化（证明删除真发生了，只是没写排除）
  - 步骤 5 命中 ≥ `1`

### TC-B2-19 时钟偏差 > 2 分钟按接收时间入库

- 覆盖：R-35
- 批次：B2｜类型：负例｜判据来源：直引（V-8「对端时间与本机差 > 2 分钟时按接收时间入库」；§1.2 时间基准）
- 前置：TC-B2-17 通过；注入时钟可用；`$tk` 有效。
- 步骤：
  1. 单测（测试名含 `TC-B2-19`）：把本机时钟固定为 `T`，推一条 `updatedAt = T - 10 分钟` 的 exclude（模拟手机慢）
  2. 再推一条同路径、`updatedAt = T - 3 分钟`（晚于前一条但都超 2 分钟）
  3. 再推一条 `updatedAt = T + 5 分钟`（手机快 5 分钟）
  4. 查最终入库的 `updatedAt` 与 `state`
  5. 推一条偏差恰 2 分钟的（边界内）
- 预期：漂移的时间不做比较依据，用接收时间替代。
- 判据：
  - 步骤 4 生效条目的比较时间 = 本机接收时间（不是对端给的 `updatedAt`），`state` 取后到的那条（`pc/sync/index.md:198`）
  - 步骤 3 的快时钟条目不会因「未来时间」永久胜出（后续正常条目仍能更新）
  - 步骤 5 偏差 = 2 分钟时**不**替换（边界是「超过 2 分钟」）
  - 替换行为写进日志（含 `skew` 或 `drift` 字样，无阈值断言）

### TC-B2-20 播放进度同口径：`ipId` 为键、计数取大、同时间 `excluded` 优先

- 覆盖：R-36
- 批次：B2｜类型：边界｜判据来源：直引（`android/sync/index.md:131` 的进度合并口径与 `:192` 的同时间优先级）
- 前置：TC-B2-19 通过；`$tk` 有效。
- 步骤：
  1. `curl -s -X POST -H "x-keeper-token: $tk" -H "content-type: application/json" -d "{\"items\":[{\"ipId\":\"ip_aaa\",\"positionMs\":1000,\"count\":3,\"updatedAt\":1790000000000}]}" "http://127.0.0.1:7311/sync/progress"`
  2. 同 `ipId` 推进度 `positionMs=2000, count=2, updatedAt` 更晚
  3. 同 `ipId` 推 `positionMs=500, count=9, updatedAt` 更早（应被忽略）
  4. 两条 exclude 同 `updatedAt`，一条 `excluded` 一条 `restored`
  5. 查落库结果
- 预期：进度按 `ipId` 合并、计数取大；同时间排除优先。
- 判据：
  - 步骤 5 的 `ip_aaa` 只有一条，`positionMs` = `2000`（晚者胜），`count` = `3`（取大，不是取最后）
  - 步骤 3 未覆盖任何字段
  - 步骤 4 生效的是 `excluded`（`android/sync/index.md:192`「同时间 `excluded` 优先」）
  - 进度不写进 `library.db`（Q-6 的分库口径：同步侧数据只落 `sync.db`）

---

### TC-B3-01 Android 状态机六态与合法迁移

- 覆盖：R-38
- 批次：B3｜类型：正例｜判据来源：直引（V-9「单测断言阶段序列…非法迁移被拒」的状态面；§1.3 状态表）
- 前置：`apps/android` 现状只有登录壳（`apps/android/app/build.gradle.kts:28-33` 依赖里无 Room），本轮新增 `sync_task` 六表与状态机；单测跑 `apps/android/gradlew.bat test`，`JAVA_HOME` 指向 JDK 17。
- 步骤：
  1. 在 `apps/android/app/src/test/java/com/keeper/sync/` 下新增单测，测试名含 `TC-B3-01`
  2. 依次驱动 `start → running → paused → running → done`，每步断言 `sync_task.state`
  3. 再驱动 `start → connecting → failed`（准入拒绝）
  4. 再驱动 `running → canceled` 与 `paused → canceled`
  5. `cd apps\android; .\gradlew.bat test --tests '*TC-B3-01*'; $LASTEXITCODE`
- 预期：六态都能到达，`done` / `failed` / `canceled` 是终态。
- 判据：
  - 步骤 2–4 的每步 `state` 与 `android/sync/index.md:21-27` 六态一致
  - `connecting` 只允许 `cancel`；`running` 允许 `pause` / `cancel`；`paused` 允许 `resume` / `cancel`
  - 终态（`done` / `failed` / `canceled`）之后任何命令都不改变 `state`（只能起新任务）
  - 步骤 5 末行 = `0`，且测试报告里出现 `TC-B3-01`

### TC-B3-02 阶段顺序：`precheck → deletions → down(config,ipinfo,media) → localCheck → up → finish`

- 覆盖：R-39、R-40
- 批次：B3｜类型：正例｜判据来源：直引（V-9 的阶段序列判据；V-10「空基线 + 无本地上行内容 → 阶段 2 跳过，`direction=downOnly`」）
- 前置：TC-B3-01 通过；可注入的「假 PC」（用内存 stub 返回 manifest/deletions/rejected，不打真网络）。
- 步骤：
  1. 单测（测试名含 `TC-B3-02`）记录阶段进入顺序
  2. 空基线 + 本地无待上行内容，跑一次完整任务
  3. 断言 `sync_task.direction` 与 `phase_count`
  4. 再造有本地新增文件的场景，跑一次，断言阶段 2 出现
  5. `.\gradlew.bat test --tests '*TC-B3-02*'`
- 预期：顺序不可换，首同步不硬跑上行。
- 判据：
  - 步骤 1 的顺序严格等于 `precheck` → `deletions` → `down(config)` → `down(ipinfo)` → `down(media)` → `localCheck` → `up` → `finish`（V-9；`android/sync/index.md:78`）
  - `deletions` 在 `down` 之前（`:72`「必须在算差异之前」）
  - 步骤 3 为 `direction = downOnly`、`phase_count = 1`（V-10；`:81`「首同步 = 只下行」）
  - 步骤 4 有本地新增时 `direction = both`、`phase_count = 2`
  - 步骤 5 末行 = `0`

### TC-B3-03 非法迁移被拒：`done → running`、`paused → down` 一律不生效

- 覆盖：R-38
- 批次：B3｜类型：负例｜判据来源：派生（V-9 只说「非法迁移被拒」；具体哪些算非法由状态表 `android/sync/index.md:32-46` 的状态图推得）
- 前置：TC-B3-01 通过。
- 步骤：
  1. 单测（测试名含 `TC-B3-03`）：把任务推到 `done`，再发 `pause` / `resume` / `cancel`
  2. 把任务推到 `paused`，直接调「进入下行阶段」的内部入口
  3. 把任务推到 `failed`，发 `resume`
  4. 断言 `sync_task.state` 与阶段都未变
  5. `.\gradlew.bat test --tests '*TC-B3-03*'`
- 预期：终态与暂停态都拒绝跳阶段。
- 判据：
  - 三个终态后的命令全部被忽略，`state` 不变（`ui/android/pages/syncCenter/index.md:323`「已有任务在跑时忽略，不排队、不并发」同族约束）
  - `paused` 下直接进 stage 被拒，必须先 `running`（`:24`「`paused` 可用命令 `resume` / `cancel`」）
  - 被拒时不留半条 `sync_resume`（不能「拒了但写了断点」）
  - 步骤 5 末行 = `0`

### TC-B3-04 任务锁：已有任务时 `start` 忽略，不排队

- 覆盖：R-41
- 批次：B3｜类型：边界｜判据来源：直引（§1.3「任务锁在服务内：已有任务时 `start` 直接忽略」；`syncCenter:323`）
- 前置：TC-B3-02 通过。
- 步骤：
  1. 单测（测试名含 `TC-B3-04`）：任务在 `running` 时连发 3 次 `start`
  2. 断言 `sync_task` 行数不增、`taskId` 不变
  3. 等任务 `done` 后再发一次 `start`
  4. 断言新任务 `taskId` 不同且 `sync_task` 只保留最近 20 条
  5. `.\gradlew.bat test --tests '*TC-B3-04*'`
- 预期：并发启动被吃掉，不产生并行任务。
- 判据：
  - 步骤 2 行数不变、`taskId` 不变、无排队记录（`android/sync/index.md:29`）
  - 步骤 3 之后产生新任务且 `taskId` ≠ 旧（`done` 是终态，允许新任务）
  - `sync_task` 行数 ≤ `20`（`:349`「只保留最近 20 条」）
  - 步骤 5 末行 = `0`

### TC-B3-05 差异四步：只在 A → 传；比大小 → 比 mtime → 比 hash

- 覆盖：R-42
- 批次：B3｜类型：正例｜判据来源：直引（V-11「只在 A → 传；大小不同 → 传；大小同 mtime 不同 → 算 hash；hash 同 → 跳过」）
- 前置：TC-B3-02 通过；假 PC 可返回定制的 manifest。
- 步骤：
  1. 单测（测试名含 `TC-B3-05`）造四组：仅 PC 有 / 仅手机有 / 都有且大小不同 / 都有且大小同但 mtime 不同 / 都有且三者全同
  2. 跑一次差异计算，记录每组的动作与是否请求 hash
  3. 断言 hash 请求次数
  4. `.\gradlew.bat test --tests '*TC-B3-05*'`
- 预期：四步短路，不多算也不少算。
- 判据：
  - 仅 PC 有 → `down`；仅手机有 → `up`（`android/sync/index.md:114`）
  - 大小不同 → 直接 `down`/`up`，**不请求 hash**（`:115`「hash 只在大小相同、时间不同时才算」）
  - 大小同、mtime 不同 → 请求 hash 且按结果决定
  - 三者全同 → `skipped`，且 hash 请求次数 = 0
  - 步骤 4 末行 = `0`

### TC-B3-06 基线按文件提交：commit 成功才写，失败保持旧基线

- 覆盖：R-43
- 批次：B3｜类型：正例｜判据来源：直引（V-11「commit 成功才写基线」；§1.3）
- 前置：TC-B3-05 通过。
- 步骤：
  1. 单测（测试名含 `TC-B3-06`）：一个文件下行成功、另一个文件在 commit 阶段失败
  2. 查 `sync_baseline` 行数与该两路径
  3. 再跑一次差异，看失败那个是否被重新拉取
  4. `.\gradlew.bat test --tests '*TC-B3-06*'`
- 预期：成功的进基线，失败的留空，下一轮自愈。
- 判据：
  - 成功文件在 `sync_baseline` 有行，`hash` / `size_bytes` / `mtime` / `synced_at` 齐全（`android/sync/index.md:299-305`）
  - 失败文件无行（`:116`「失败保持旧基线」；无旧基线则无行）
  - 步骤 3 失败文件被重新列入待传，成功文件不在列表
  - 基线写入与「置 `synced`」在同一事务/同一时机（不允许先写基线后传文件）

### TC-B3-07 删文件移除基线；PC 删我上传的不移基线、只标 `pcMissing`

- 覆盖：R-44
- 批次：B3｜类型：负例｜判据来源：直引（§1.3「删除文件后移除其基线」「只标 `pcMissing`」；V-11）
- 前置：TC-B3-06 通过；有两条已同步文件：`local-del.mp4`（手机删）、`pc-del.mp4`（PC 删）。
- 步骤：
  1. 单测（测试名含 `TC-B3-07`）：对 `local-del.mp4` 执行 `deleteLocal`，对 `pc-del.mp4` 模拟 PC 侧删除（manifest 消失 + 删除事件 `originDeviceId` 是本机）
  2. 查 `sync_baseline` 两条路径
  3. 查 `sync_pending` 里 `pc-del.mp4` 的 `kind`
  4. 再跑一次差异，看 `pc-del.mp4` 是否被判成「手机改过」
  5. `.\gradlew.bat test --tests '*TC-B3-07*'`
- 预期：两种删除的后果完全不同。
- 判据：
  - `local-del.mp4` 的基线行被删（`:117`）
  - `pc-del.mp4` 的基线行**仍在**（`:118`「不移除基线」）
  - `sync_pending` 里 `pc-del.mp4` 的 `kind = pcDeleted`、`state = pending`
  - 步骤 4 不产生假冲突（不出现 `forked`，不出现「手机改过」判定）
  - 步骤 5 末行 = `0`

### TC-B3-08 待确认路径不参与差异：下行不拉、上行不传

- 覆盖：R-45
- 批次：B3｜类型：边界｜判据来源：直引（§1.3「待确认路径不参与差异」；`syncCenter:29`「这些路径既不下载也不上传」）
- 前置：TC-B3-07 通过（已有一条 `pending` 条目）。
- 步骤：
  1. 单测（测试名含 `TC-B3-08`）：让 PC manifest 继续列出该路径，同时本地也保留同路径文件
  2. 跑差异，统计该路径的 `down` / `up` 请求次数
  3. 把该条目 `state` 改成 `resolved` 后再跑一次
  4. `.\gradlew.bat test --tests '*TC-B3-08*'`
- 预期：挂起就两边都不动，处理完才恢复正常比对。
- 判据：
  - 步骤 2 该路径的 `down` 次数 = `0`、`up` 次数 = `0`（`:119`）
  - 步骤 2 其它路径照常传（挂起不阻塞全局）
  - 步骤 3 之后该路径重新参与差异（按结果决定拉/传/跳）
  - 步骤 4 末行 = `0`

### TC-B3-09 断网：状态转 `paused` 且 `sync_resume` 写入 offset

- 覆盖：R-46
- 批次：B3｜类型：正例｜判据来源：直引（V-12 前半「单测注入「第 3 个文件传输中抛网络错」→ 状态 `paused`、`sync_resume` 有该文件 offset」）
- 前置：TC-B3-05 通过；假 PC 可让第 3 个文件的第 2 块抛 `IOException`。
- 步骤：
  1. 单测（测试名含 `TC-B3-09`）：3 个文件依次下行，第 3 个在第 2 块（512 KiB）时抛网络错
  2. 断言 `sync_task.state`
  3. 查 `sync_resume`：`SELECT task_id,path,direction,offset_bytes FROM sync_resume`
  4. 断言前两个文件已进基线
  5. `.\gradlew.bat test --tests '*TC-B3-09*'`
- 预期：断点精确到字节，前两个文件不白传。
- 判据：
  - 步骤 2 的 `state = paused`（`android/sync/index.md:397`「转 `paused`，写断点」）
  - 步骤 3 仅一行，`path` = 第 3 个文件，`direction = down`，`offset_bytes` = `524288`（正好已落盘的整块字节）
  - 该文件在 `sync_baseline` 无行（未完成不提交基线）
  - 步骤 5 末行 = `0`
  - 断点不写在内存：进程重建后从 `sync_resume` 能读回同一条

### TC-B3-10 `resume` 从 offset 续传，不从 0

- 覆盖：R-47
- 批次：B3｜类型：正例｜判据来源：直引（V-12「`resume` 后从 offset 续而非从 0」；`syncCenter:277`「暂停时保留已传进度，继续从断点接」）
- 前置：TC-B3-09 通过（`sync_resume` 里有 `offset_bytes = 524288`）。
- 步骤：
  1. 单测（测试名含 `TC-B3-10`）：恢复网络后调 `resume`，记录第一次 `GET /sync/file` 的 `Range` 头
  2. 断言 `Range` 起点 = `524288`
  3. 断言最终文件字节 = 完整内容、`sync_baseline` 有行
  4. 断言 `sync_resume` 该行在完成后被清
  5. `.\gradlew.bat test --tests '*TC-B3-10*'`
- 预期：续传只补缺口。
- 判据：
  - 步骤 2 的 `Range` 起点 = `524288`（不是 0；`android/sync/index.md:80`「断点按阶段独立」+ `:401` 口径）
  - 步骤 3 文件内容哈希 = PC 侧同文件哈希（不出现拼接错位）
  - 步骤 4 完成后断点行不存在（收尾清断点，`:76`）
  - 步骤 5 末行 = `0`

### TC-B3-11 断点与 PC 实际长度不符：按 PC 返回长度续，不从头重来

- 覆盖：R-49
- 批次：B3｜类型：负例｜判据来源：直引（§1.3「上传 offset 不符 → 按 PC 返回的实际长度续传，不从头重来」）
- 前置：TC-B3-10 通过；假 PC 可让 `PUT` 回 `409 E_OFFSET` 并带实际长度（如 `300000`）。
- 步骤：
  1. 单测（测试名含 `TC-B3-11`）：上行第 2 个文件时注入 `E_OFFSET + actualLength=300000`
  2. 断言下一次 `PUT` 的 `offset` = `300000`
  3. 断言没有把整文件从 0 重传（统计总上传字节）
  4. 断言 `sync_resume` 的 `offset_bytes` 被改成 `300000`
  5. `.\gradlew.bat test --tests '*TC-B3-11*'`
- 预期：以 PC 的实际长度为准，只补差额。
- 判据：
  - 步骤 2 的 `offset` = PC 返回的实际长度（`android/sync/index.md:401`）
  - 步骤 3 总上传字节 < 文件长度（不是从头重传）
  - 步骤 4 断点被更新为实际长度（旧值不残留）
  - 若实现选择「整文件重传一次」（`:402` 的 `E_HASH_MISMATCH` 口径才允许整文件重传），必须在日志里明确是 hash 不符而非 offset 不符；offset 不符走整文件重传即判失败

### TC-B3-12 方向不串用：下行断点不被上行复用

- 覆盖：R-48
- 批次：B3｜类型：负例｜判据来源：派生（主键三列是明文 `android/sync/index.md:314`，但 PRD 未给机判形态）
- 前置：TC-B3-09 通过。
- 步骤：
  1. 单测（测试名含 `TC-B3-12`）：同一 `task_id` + 同一 `path` 先写下行断点 `offset=524288`，再写上行断点 `offset=1024`
  2. 查 `sync_resume`
  3. 分别 `resume(down)` 与 `resume(up)`，记录各自起始 offset
  4. `.\gradlew.bat test --tests '*TC-B3-12*'`
- 预期：两个方向两条记录，互不覆盖。
- 判据：
  - 步骤 2 有两条行，`direction` 分别为 `down` / `up`（`:314` 主键三列）
  - 步骤 3 的 `down` 起始 = `524288`、`up` 起始 = `1024`
  - 不存在 `direction` 为空或 `both` 的断点行（方向只有 `down` / `up`）
  - 若上行断点把下行断点覆盖掉，判失败（会让下行从头重传）

### TC-B3-13 断点 7 天过期：回全量重传，不拿旧断点硬续

- 覆盖：R-49
- 批次：B3｜类型：边界｜判据来源：直引（`android/sync/index.md:235`「断点记录 \| 7 天」）
- 前置：TC-B3-10 通过；注入时钟可用。
- 步骤：
  1. 单测（测试名含 `TC-B3-13`）：写一条断点，把时钟推到 7 天 - 1 分钟，`resume`，断言从断点续
  2. 写一条断点，时钟推到 7 天 + 1 分钟，触发清理
  3. 再 `resume`，断言从头开始（`offset=0`）且 PC 侧 `.part` 被对齐或重建
  4. `.\gradlew.bat test --tests '*TC-B3-13*'`
- 预期：过期断点不硬用，避免「续到错误的偏移」。
- 判据：
  - 步骤 1 起始 offset = 断点值（未过期续传）
  - 步骤 2 清理后该行不存在（`:235`「断点记录 \| 7 天」）
  - 步骤 3 起始 offset = `0`，且 PC 侧对该文件回 `E_OFFSET` + 实际长度时手机按实际长度对齐（不会两边都以为自己是 0）
  - `.\gradlew.bat test --tests '*TC-B3-13*'` 末行 = `0`

### TC-B3-14 merge 三级比较：`dataVersion` → `updatedAt` → `hash`

- 覆盖：R-50
- 批次：B3｜类型：正例｜判据来源：直引（V-13「`dataVersion` 高者胜；同版本比 `updatedAt`」；§1.3 5.2）
- 前置：TC-B3-02 通过；假 PC 可返回不同版本的分片。
- 步骤：
  1. 单测（测试名含 `TC-B3-14`）三组：A 组版本高、B 组版本同但 `updatedAt` 晚、C 组版本与时间都同但 `hash` 不同
  2. 各跑一次 merge，记录"接受/跳过"与最终本地分片内容
  3. `.\gradlew.bat test --tests '*TC-B3-14*'`
- 预期：三级短路，顺序不能反。
- 判据：
  - A 组接受高版本（`android/sync/index.md:136`「`dataVersion` 高者胜」）
  - B 组在同版本上按 `updatedAt` 晚者胜（`:137`）
  - C 组走到 `hash` 比较（`:138`「再相同比 `hash`，相同跳过、不同按字节比对」）
  - 任一组都不出现「版本低但因时间新被接受」

### TC-B3-15 低版本只收不发：本地更高时不回写

- 覆盖：R-50
- 批次：B3｜类型：负例｜判据来源：派生（`android/sync/index.md:140`「只接受比本地更新的版本；低版本只收不发」是明文，PRD 未折成 V 判据）
- 前置：TC-B3-14 通过。
- 步骤：
  1. 单测（测试名含 `TC-B3-15`）：本地分片 `dataVersion=5`，PC 给 `dataVersion=3`
  2. 断言本地内容未被替换
  3. 断言没有向 PC 发送任何写请求（不出现 `PUT /sync/file` 打给该分片）
  4. `.\gradlew.bat test --tests '*TC-B3-15*'`
- 预期：落后的一侧不会把新的覆盖回去。
- 判据：
  - 本地分片内容与版本仍是 5（`:140`）
  - 步骤 3 的写请求次数 = `0`
  - 日志记一条「低版本忽略」，不报错、不进失败列表
  - `.\gradlew.bat test --tests '*TC-B3-15*'` 末行 = `0`

### TC-B3-16 分叉：两份都留、标 `forked`、发 `onConflict`

- 覆盖：R-51
- 批次：B3｜类型：边界｜判据来源：直引（V-13「同版本同时间不同 hash → 记 `forked` 且两份都留」）
- 前置：TC-B3-14 通过。
- 步骤：
  1. 单测（测试名含 `TC-B3-16`）：造「同 `dataVersion` + 同 `updatedAt` + 不同 `hash`」
  2. 跑 merge，查本地两份文件是否都在
  3. 查是否记录 `forked` 标记与 `onConflict` 事件
  4. 断言没有一份被删、没有一份被改名成 `.conflict-*`（v1 不回传）
  5. `.\gradlew.bat test --tests '*TC-B3-16*'`
- 预期：不猜、不删，只留痕。
- 判据：
  - 两份内容都在（`android/sync/index.md:147`）
  - 标记为 `forked`，且 `onConflict` 被记录一次
  - 不产生 `.conflict-*` 文件名（`:148`「`.conflict-*` 回传留到多 PC 场景再开放」）
  - 分叉不阻塞其它文件同步（其余文件照常进基线）

### TC-B3-17 v1 不提供选基线入口

- 覆盖：R-52
- 批次：B3｜类型：边界｜判据来源：直引（§0 Q-8「不测选基线 UI」；`android/sync/index.md:148`）
- 前置：TC-B3-16 通过（已有一条 `forked`）。
- 步骤：
  1. `Select-String -Path .\apps\android\app\src -Recurse -Include *.kt -Pattern 'resolveConflict','selectBaseline','chooseBaseline'`
  2. 单测（测试名含 `TC-B3-17`）：尝试调 `resolveConflict`（若存在则断言其为未实现/抛错）
  3. 查诊断抽屉数据源里是否有 `forked` 列表
  4. `.\gradlew.bat test --tests '*TC-B3-17*'`
- 预期：只有留痕，没有裁决入口。
- 判据：
  - 步骤 1 在 UI 层命中数 = `0`（不得有选基线按钮/入口）
  - 步骤 2 若命令存在，必须返回「v1 未开放」而不是执行裁决（§0 Q-8）
  - 步骤 3 能列出 `forked` 记录（诊断抽屉是唯一出口，`:148`）
  - 本条不测任何选基线 UI 行为（Q-8 明确出范围）

### TC-B3-18 `pcDeleted` 选删除 + `uploadRejected` 选重新上传

- 覆盖：R-53、R-56
- 批次：B3｜类型：正例｜判据来源：直引（V-14「`pcDeleted` 选删除 → 文件删 + 写 `source=pc` 排除 + 移基线」「`uploadRejected` 选重传 → 调 `DELETE /sync/rejected` 且清 `pcMissing`」；§0 Q-7）
- 前置：TC-B3-07 通过；`sync_pending` 里有两条：`pcDeleted` 的 `a.mp4` 与 `uploadRejected` 的 `b.mp4`；假 PC 记录收到的 `DELETE /sync/rejected`。
- 步骤：
  1. 单测（测试名含 `TC-B3-18`）对 `a.mp4` 调 `resolvePending(path,'delete')`
  2. 断言文件被删、`sync_exclude` 有 `source=pc` / `scope=phone` / `state=excluded` 的行、`sync_baseline` 该行被删
  3. 对 `b.mp4` 调 `resolvePending(path,'reupload')`
  4. 断言假 PC 收到 `DELETE /sync/rejected?path=b.mp4`、`pcMissing` 标记被清、条目 `state=resolved`
  5. `.\gradlew.bat test --tests '*TC-B3-18*'`
- 预期：两条「处置」都落地到可观察的副作用。
- 判据：
  - 步骤 2 三件事同时成立（`android/sync/index.md:176` 一行写死）
  - 步骤 4 的请求路径与查询参数精确为 `/sync/rejected?path=b.mp4`（`:180`）
  - `b.mp4` 原件**未被删除**（`:167`「原件保留、不自动回流」）
  - 两条条目 `state` 都是 `resolved` 且 `resolved_at` 非空（`:170` 条目结构）
  - 步骤 5 末行 = `0`

### TC-B3-19 `pcDeleted` 选保留 + `uploadRejected` 选保留不再上传

- 覆盖：R-54、R-57
- 批次：B3｜类型：正例｜判据来源：直引（V-14「`pcDeleted` 选保留 → 只写排除」；`android/sync/index.md:179`「`uploadRejected` 选保留 → 写 `source=pc` 排除」，后者 V-14 未写，见问题项 7）
- 前置：TC-B3-18 通过；另造两条 `pending`：`c.mp4`（`pcDeleted`）、`d.mp4`（`uploadRejected`）。
- 步骤：
  1. 单测（测试名含 `TC-B3-19`）对 `c.mp4` 调 `resolvePending(path,'keep')`
  2. 断言文件仍在、`sync_exclude` 有 `source=pc` 行、`sync_baseline` 该行**未被动**
  3. 对 `d.mp4` 调 `resolvePending(path,'keepNoUpload')`
  4. 断言假 PC 未收到任何 `DELETE /sync/rejected`，且本地写了 `source=pc` 排除
  5. `.\gradlew.bat test --tests '*TC-B3-19*'`
- 预期：保留就是不删、只留「别再来」的记录。
- 判据：
  - 步骤 2 文件存在，排除行 `state=excluded`、`source=pc`、`scope=phone`（`:177`、`:185`）
  - 步骤 2 基线未被删（与「删除副本」的唯一差别）
  - 步骤 4 的 `DELETE` 请求次数 = `0`（`:179`）
  - `d.mp4` 原件仍在
  - 步骤 5 末行 = `0`

### TC-B3-20 未处理 `pending`：不超时、不自动选、不进失败列表

- 覆盖：R-58
- 批次：B3｜类型：负例｜判据来源：直引（§1.3「未处理就一直是 `pending`」；§6 风险「不超时、不自动选」）
- 前置：TC-B3-19 通过；有一条一直没处理的 `pending`。
- 步骤：
  1. 单测（测试名含 `TC-B3-20`）：注入时钟推 30 天，跑 3 次完整任务
  2. 断言该条 `state` 仍是 `pending`、`choice` 仍为空
  3. 断言 `failureList` 不含该路径、`counts.failed` 不受影响
  4. 断言其余文件正常同步（基线增长）
  5. `.\gradlew.bat test --tests '*TC-B3-20*'`
- 预期：挂着就挂着，不打扰别的文件。
- 判据：
  - 步骤 2 `state = pending`、`choice = NULL`（`android/sync/index.md:182`）
  - 步骤 3 失败列表里无该路径，`failed` 计数不含它
  - 步骤 4 其它路径基线正常增长（不阻塞）
  - 该路径上下行仍为 0 次（与 TC-B3-08 一致）
  - 步骤 5 末行 = `0`

### TC-B3-21 自动了结两条：拒绝清单已解除 / manifest 又出现同行

- 覆盖：R-59
- 批次：B3｜类型：负例｜判据来源：直引（§1.3「自动了结」；`android/sync/index.md:183`）
- 前置：TC-B3-20 通过；造两条：`e.mp4`（`uploadRejected`，PC 侧已被用户从页面解除）、`f.mp4`（`pcDeleted`，PC 把文件放回来了）。
- 步骤：
  1. 单测（测试名含 `TC-B3-21`）：让 `GET /sync/rejected` 不再含 `e.mp4`，让 manifest 重新含 `f.mp4`
  2. 跑一次任务的阶段 0.5 与阶段 1
  3. 断言两条 `sync_pending` 记录被移除
  4. 断言 `e.mp4` 按「重新上传」处理（下轮进上行）而不是继续挂起
  5. `.\gradlew.bat test --tests '*TC-B3-21*'`
- 预期：对端先动手时，本机不僵在待确认。
- 判据：
  - 步骤 3 两条记录都不在 `sync_pending`（`:183`）
  - `e.mp4` 进入上行队列（按重新上传处理）
  - `f.mp4` 条目失效后恢复正常差异比对（可下行覆盖）
  - 不因为自动了结而写多余排除条目（`pcDeleted` 失效不应留下 `source=pc` 排除）
  - 步骤 5 末行 = `0`

### TC-B3-22 `pcDeleted` 选「传回电脑」：不移基线、下轮进上行

- 覆盖：R-55
- 批次：B3｜类型：边界｜判据来源：直引（V-14「选传回 → 不移基线且下轮进上行」；§0 Q-7 要求四类选择全测）
- 前置：TC-B3-18 通过；造一条 `pcDeleted` 的 `g.mp4`（本地副本仍在）。
- 步骤：
  1. 单测（测试名含 `TC-B3-22`）调 `resolvePending(path,'pushBack')`
  2. 断言本地文件仍在、`sync_baseline` 该行仍在、不写 `source=pc` 排除
  3. 跑下一轮差异，断言 `g.mp4` 进入上行队列并完成 `PUT` + `commit`
  4. 断言完成后基线被更新为新 hash
  5. `.\gradlew.bat test --tests '*TC-B3-22*'`
- 预期：把「我这边还有」这件事搬回电脑。
- 判据：
  - 步骤 2 三件事：文件在、基线在、排除表无该路径（`android/sync/index.md:178`）
  - 步骤 3 出现一次完整上行（`PUT` + `commit`）
  - 步骤 4 基线 `hash` = 上传后 PC 侧文件的 hash
  - 与「保留副本」的区别可判：保留时不会出现上行请求（TC-B3-19 对照）
  - 步骤 5 末行 = `0`

### TC-B3-23 `mergeSummary` 四字段与页面计数映射

- 覆盖：R-71、R-72
- 批次：B3｜类型：正例｜判据来源：直引（V-17「`mergeSummary` 的 `accepted` 拆新增/更新、`skipped` 原样、`conflict` 与 `keptLocal` 单独、失败取 `failureList`，四项不混用」）
- 前置：TC-B3-14 通过；一次任务里有新增、更新、跳过、冲突、保留本地、失败各 ≥ 1。
- 步骤：
  1. 单测（测试名含 `TC-B3-23`）：跑该任务，取 `mergeSummary` 与 `counts` / `failureList`
  2. 断言四个字段都存在且为数字
  3. 断言 `accepted` 可拆成「新增 / 更新」两个数且两者之和 = `accepted`
  4. 断言 `conflict` / `keptLocal` 不并入 `accepted` 或 `skipped`
  5. `.\gradlew.bat test --tests '*TC-B3-23*'`
- 预期：摘要字段可对账、不重不漏。
- 判据：
  - `mergeSummary` 键集含 `accepted` / `keptLocal` / `conflict` / `skipped`（`android/sync/index.md:153`）
  - 新增 + 更新 = `accepted`（`:155`「`accepted` 拆成「新增 / 更新」」）
  - `skipped` 原样输出，不被拆、不被并
  - `conflict` 与 `keptLocal` 单独字段，不进 `accepted`
  - 失败数 = `failureList.length`（不是另算一个 `failed` 字段与列表打架）
  - 步骤 5 末行 = `0`

### TC-B3-24 四项混用即失败：`conflict` 不得计入 `accepted`

- 覆盖：R-72
- 批次：B3｜类型：负例｜判据来源：直引（§1.3「四项计数不混用」；`ui/android/pages/syncCenter/index.md:312`「分叉冲突与保留本地数，单独展示，不混入四项计数」）
- 前置：TC-B3-23 通过。
- 步骤：
  1. 单测（测试名含 `TC-B3-24`）：造「只有 1 条分叉、0 新增、0 更新、0 跳过」的最小场景
  2. 断言 `accepted` / `skipped` 都为 `0`、`conflict` 为 `1`
  3. 再造「只有 1 条保留本地」场景，断言 `keptLocal = 1` 其余为 `0`
  4. `.\gradlew.bat test --tests '*TC-B3-24*'`
- 预期：分叉与保留本地既不冒充成功也不冒充跳过。
- 判据：
  - 步骤 2 的 `accepted = 0`、`conflict = 1`（若 `accepted` 变成 1，判失败）
  - 步骤 3 的 `keptLocal = 1`、`accepted = 0`、`skipped = 0`
  - 计数行显示「冲突 1」而不是「新增 1」（`ui/android/pages/syncCenter/index.md:266`）
  - 步骤 4 末行 = `0`

### TC-B3-25 收尾：清断点、前移 `deletedCursor`、best-effort `notify`

- 覆盖：R-73
- 批次：B3｜类型：边界｜判据来源：派生（阶段 3 的五个动作是明文 `android/sync/index.md:76`，PRD V-17 只写摘要口径）
- 前置：TC-B3-10 通过；假 PC 记录 `POST /sync/notify`。
- 步骤：
  1. 单测（测试名含 `TC-B3-25`）：任务带 2 条下行断点与 3 条删除事件跑完
  2. 断言该任务的 `sync_resume` 行被清
  3. 断言 `sync_meta` 的 `deletedCursor` 前移到本次最大 `deletedAt`
  4. 让 `notify` 抛错，再跑一次，断言任务仍 `done`、不进失败列表
  5. `.\gradlew.bat test --tests '*TC-B3-25*'`
- 预期：收尾只做清理与上报，上报失败不污染结果。
- 判据：
  - 步骤 2 该 `task_id` 的断点行数 = `0`（`:76`「清断点」）
  - 步骤 3 `deletedCursor` = 本次拉到的最大 `deletedAt`（`:237`「存 `sync_meta.deletedCursor`」）
  - 步骤 4 的 `notify` 失败被忽略：`state` 仍 `done`，`failureList` 不含它（`android/sync/index.md:267`「失败直接忽略」）
  - `notify` 只调一次（`:267`「只在任务收尾调用一次」）

---

### TC-B4-01 PC 同步与设备页三区与预览同口径（人工）

- 覆盖：R-60、R-61、R-62
- 批次：B4｜类型：正例｜判据来源：直引（V-15「人工对照 `docs/prds/20261220220000_Begin/ui/pc/pages/sync/preview.html`：状态卡五项、设备表五列、配对卡、拒收区、危险 confirm 文案」）
- 前置：B2 全绿；已登录（`$tk` 有效）；已有一台绑定手机（可造）；拒收清单有 ≥ 1 条未解除记录（TC-B2-09 产物）。
- 步骤：
  1. `pnpm dev` 启动，侧栏点「同步」，与 `docs/prds/20261220220000_Begin/ui/pc/pages/sync/preview.html` 并排对照
  2. 逐项打勾：状态卡五个字段、设备表五列、配对卡（二维码 + 2 位核对码 / 6 位配对码 + 倒计时）、拒收区五列
  3. 鼠标悬停超长路径，看是否出完整路径
  4. 点「复制地址」，粘到记事本看是不是 `IP:端口`
  5. 截图存 `TC-B4-01-sync.png`
- 预期：五区齐、字段对、复制的是局域网地址。
- 判据：
  - 状态卡五项：监听（开/关 + 实际端口）、在线手机（在线/已绑定）、本机标识（`deviceId` 短码 + 电脑名）、最近请求（时间 + 结果）、最近 offer（`ui/pc/pages/sync/index.md:46-50`）
  - 设备表五列：设备 / 状态 / 最后在线 / 绑定时间 / 操作（`:60-64`）；排序「在线 → 暂停 → 失联」（`:73`）
  - 拒收区五列：路径 / 大小 / 来源手机 / 时间 / 解除（`:94-98`）；路径超长截断且悬停看全
  - 配对卡两种类型都在：二维码 + 2 位核对码（2 分钟）、6 位配对码（5 分钟）（`:80-81`）
  - 步骤 4 粘出的是 `IP:端口` 且**不含** `http://` 与公网地址（`:53`）
  - 截图文件名含 `TC-B4-01`，并注明对照的 `preview.html` 路径

### TC-B4-02 PC 页面不显示任务进度、没有「开始同步」、不批量解除（人工）

- 覆盖：R-63
- 批次：B4｜类型：负例｜判据来源：直引（§1.4「它不显示手机侧任务进度，也不提供「开始同步」」；`:102`「不批量解除」）
- 前置：TC-B4-01 通过；拒收清单 ≥ 3 条。
- 步骤：
  1. 在同步页全页搜索文本「%」「进度」「同步中」
  2. 找有没有「开始同步」「立即同步」按钮
  3. 看拒收区有没有「全选 / 批量解除」这类入口
  4. 点「解除」一条，看是否弹二次确认、是否给 Toast
  5. 截图存 `TC-B4-02-no-progress.png`
- 预期：PC 只管连接与授权，不冒充任务控制台。
- 判据：
  - 页面任何位置都不出现百分比进度或「同步中 68%」类文案（`ui/pc/pages/sync/index.md:3`、`:17`）
  - 没有「开始同步 / 立即同步」按钮（`:18`「不提供「立即同步」按钮」）
  - 拒收区无批量选择控件，解除只能逐条（`:102`）
  - 解除**无**二次确认，成功后 Toast 文案含「手机下次同步会重新上传」（`:101`）
  - 截图文件名含 `TC-B4-02`

### TC-B4-03 未登录与会话过期：整页 `gate`，不给半截设备列表（人工）

- 覆盖：R-64
- 批次：B4｜类型：负例｜判据来源：直引（§1.4「未登录时整页进 `gate`，不显示半截设备列表」；`:109-110`）
- 前置：TC-B4-01 通过；已备份 `user.db`。
- 步骤：
  1. 清掉会话（`sessions` 全置 `revoked_at`）后重启，直接点侧栏「同步」
  2. 看是否整页 `gate`、有无设备行闪现
  3. 复原登录后再把某条会话手工置过期，刷新同步页
  4. 截图两张：`TC-B4-03-a.png`（未登录）、`TC-B4-03-b.png`（会话过期）
- 预期：没账号就不给看设备与拒收数据。
- 判据：
  - 步骤 2 整页只有 gate 文案与「登录 / 注册」动作，设备表与拒收区都不渲染（`ui/pc/pages/sync/index.md:109`）
  - 中途不闪出真实设备名或拒收路径（连拍两张都不得含）
  - 步骤 3 出现顶部 danger `NoticeVM` + 整页 gate（`:110`）
  - 请求层也拦：不带凭据请求 `/sync/rejected` 返回 `401`（TC-B1-04 对照）

### TC-B4-04 拒收区折叠 5 行、解除后标记不删、空态文案（人工）

- 覆盖：R-62
- 批次：B4｜类型：边界｜判据来源：派生（V-15 只要求「拒收区五列」；折叠与「标记不删」来自 `:40`「默认折叠到 5 行，超出「查看全部」」与 `:103`）
- 前置：TC-B4-02 通过；造 7 条未解除拒收 + 2 条已解除。
- 步骤：
  1. 打开同步页，数拒收区默认可见行数
  2. 点「查看全部」，数总行数
  3. 查已解除的两条是否还在列表里、显示为什么状态
  4. 把 7 条全部解除后再看一次
  5. 截图三张：`TC-B4-04-a.png`（折叠）、`-b.png`（全部）、`-c.png`（清空后）
- 预期：折叠不藏关键信息，解除不等于删除。
- 判据：
  - 步骤 1 可见行数 = `5`，且出现「查看全部」（`ui/pc/pages/sync/index.md:40`）
  - 步骤 2 总行数 = `9`（7 未解除 + 2 已解除；记录不删，`:103`）
  - 已解除的行有可辨标记（如「已解除」文案或弱化样式），且**不再可点解除**
  - 步骤 4 之后列表不空（历史记录仍在），空态只在从未有过拒收时出现
  - 三张截图文件名含 `TC-B4-04`

### TC-B4-05 同步中心顶部连接态三态 + 进度区（阶段标注 + 字节）（人工）

- 覆盖：R-65
- 批次：B4｜类型：正例｜判据来源：直引（V-16「人工对照 `.../ui/android/pages/syncCenter/preview.html`：顶部连接态、进度区（阶段标注 + 字节）…」）
- 前置：B3 全绿；一台真机（或模拟器）已绑定 PC；真机与 PC 在同一 Wi-Fi（Q-4：不用 mDNS，用上次绑定 `IP:端口` 或手填）。
- 步骤：
  1. 断开电脑（关 PC 服务），打开同步中心，看顶部连接态
  2. 起 PC 服务，回同步中心，看连接态是否变「已连接（电脑名 + IP）」
  3. 点「开始同步」，在阶段 1 与阶段 2 各截一张
  4. 记录「已传 X / 共 Y」两段数字与阶段标注
  5. 截图存 `TC-B4-05-a.png` / `-b.png` / `-c.png`，对照 `docs/prds/20261220220000_Begin/ui/android/pages/syncCenter/preview.html`
- 预期：三态明确，进度按字节、阶段标注清楚。
- 判据：
  - 步骤 1 显示「未连接电脑」+ 去连接入口（`ui/android/pages/syncCenter/index.md:264`、`:357`）
  - 步骤 2 显示电脑名 + IP（`:264`）
  - 步骤 3 阶段 1 标注形如「阶段 1/2 · 下行」，阶段 2 形如「阶段 2/2 · 上行」（`:275`）
  - 进度数字是字节口径（「已传 128.4 MB / 共 1.2 GB」），切阶段时重新计时、两段字节**不相加**（`:275`、`:308`）
  - 只有一条进度条，不按方向拆两条（`:275`）
  - 截图文件名含 `TC-B4-05`，并注明对照的 `preview.html` 路径

### TC-B4-06 UI 不写库、状态单源、无进度插值（人工 + 代码检索）

- 覆盖：R-70
- 批次：B4｜类型：负例｜判据来源：直引（§1.4「UI 不写库」「状态只有一个源」；`:336`「不做进度插值」）
- 前置：TC-B4-05 通过；真机任务正在跑。
- 步骤：
  1. `Select-String -Path .\apps\android\app\src\main -Recurse -Include *.kt -Pattern 'sync_task','sync_baseline','sync_resume','sync_pending' | Select-Object Path,LineNumber`
  2. 人看命中处是否都在服务层（`sync/` 包）内，UI 包里是否只有读取
  3. 任务进行中同时看：同步卡、同步中心、通知栏、底部导航图标四处状态
  4. 在同步中心下拉刷新几次，看进度数字是否出现「跳变到比服务更靠前」
  5. 截图两张：`TC-B4-06-a.png`（四处状态）、`-b.png`（刷新前后）
- 预期：只有一个源，UI 不改数据也不编数字。
- 判据：
  - 步骤 1 的 UI 包（页面/卡/composable）内对四张表的写操作命中数 = `0`（`ui/android/pages/syncCenter/index.md:334`）
  - 步骤 3 四处状态一致（任务在跑 → 卡有进度、页有进度、通知栏有进度、导航图标转）（`:339`）
  - 步骤 4 数字不超前于服务快照（不播「假进度」；`:336`「进度条宽度过渡只是 CSS 240ms，数字必须是服务给的百分比」）
  - 页面里没有「算剩余时间」的实现（`remainingMs` 只读服务值；`:310`）
  - 两处不一致时按 bug 记录（`:339`）

### TC-B4-07 失败列表落到列表里、完成摘要与 toast 分级

- 覆盖：R-67、R-69
- 批次：B4｜类型：负例｜判据来源：直引（§1.4 失败列表与完成摘要两行；`:270`、`:268`）
- 前置：TC-B4-06 通过；能造一个必然失败的文件（如 PC 侧拒收某路径，或让某文件 hash 不符）。
- 步骤：
  1. 跑一次任务，令 1 个文件失败
  2. 看失败列表是否出现「文件名 + 原因 + 重试」
  3. 点「全部重试」，看是否只重试失败项
  4. 点「清除记录」，看是否弹普通 confirm（不是危险 confirm）
  5. 再跑一次全成功的任务，看摘要与 toast
- 预期：失败不只是一闪而过的 Toast。
- 判据：
  - 步骤 2 失败项在列表里且带原因文案（不是裸 HTTP 码；`ui/pc/pages/sync/index.md:116` 同族口径）（`:268`）
  - 步骤 3 只重试失败项，成功项不重传（`:326`「只重试失败项，成功项不重传」）
  - 步骤 4 是普通 confirm；确认后列表清空
  - 步骤 5 摘要一行 + 失败数 = 0 时只显示「同步完成」，并给成功 toast（`:270`）；有失败时给错误 toast（4s，带 ×）
  - 摘要保留到下次同步，不因切页消失（`:363`「摘要保留到下次同步」）

### TC-B4-08 计数行为 0 时隐藏冲突与保留本地；非同步列表可恢复

- 覆盖：R-66、R-68
- 批次：B4｜类型：边界｜判据来源：直引（§1.4 计数行「为 0 时隐藏冲突与保留本地」；非同步列表「每条可「恢复同步」」）
- 前置：TC-B4-07 通过；有 ≥ 1 条排除记录（TC-B3-18 产物）。
- 步骤：
  1. 跑一次「无冲突、无保留本地」的任务，看计数行
  2. 造一条分叉，再跑一次，看计数行是否出现「冲突 1」
  3. 打开非同步列表，看每行四要素（路径 / 大小 / 删除时间 / 来源）
  4. 点「恢复同步」，看 confirm 文案（普通 confirm，写明将重新拉取与占用）
  5. 截图两张：`TC-B4-08-a.png`（计数行）、`-b.png`（非同步列表 + confirm）
- 预期：0 值不占位，恢复有明确代价说明。
- 判据：
  - 步骤 1 计数行只显示「新增 / 更新 / 跳过 / 失败」，冲突与保留本地两项**不出现**（`ui/android/pages/syncCenter/index.md:266`）
  - 步骤 2 出现「冲突 1」，且不与「新增」混（与 TC-B3-24 对照）
  - 步骤 3 四要素齐全（`:269`）
  - 步骤 4 是普通 confirm 且写明重新拉取与占用（`:63`）
  - 恢复成功后该条目离开非同步列表；失败则留在列表并进失败列表（`:39`）

---

## 5 覆盖账

### 5.1 功能点 → 用例数（N=3 核对，逐条列编号）

| F 编号 | 覆盖 TC | 合计 | 正例 | 负例 | 边界 |
|---|---|---|---|---|---|
| F-P4-01 | TC-B0-01、TC-B0-02、TC-B0-03、TC-B0-04 | 4 | 2 | 1 | 1 |
| F-P4-02 | TC-B0-05、TC-B0-06、TC-B0-07 | 3 | 1 | 1 | 1 |
| F-P4-03 | TC-B0-08、TC-B0-09、TC-B0-10、TC-B1-01 | 4 | 2 | 1 | 1 |
| F-P4-04 | TC-B1-02、TC-B1-03、TC-B1-04、TC-B1-05 | 4 | 2 | 1 | 1 |
| F-P4-05 | TC-B1-06、TC-B1-07、TC-B1-08、TC-B1-09 | 4 | 2 | 1 | 1 |
| F-P4-06 | TC-B2-01、TC-B2-02、TC-B2-03、TC-B2-04 | 4 | 2 | 1 | 1 |
| F-P4-07 | TC-B2-05、TC-B2-06、TC-B2-07、TC-B2-08 | 4 | 1 | 2 | 1 |
| F-P4-08 | TC-B2-09、TC-B2-10、TC-B2-11、TC-B2-12 | 4 | 2 | 1 | 1 |
| F-P4-09 | TC-B2-13、TC-B2-14、TC-B2-15、TC-B2-16 | 4 | 2 | 1 | 1 |
| F-P4-10 | TC-B2-17、TC-B2-18、TC-B2-19、TC-B2-20 | 4 | 1 | 2 | 1 |
| F-P4-11 | TC-B3-01、TC-B3-02、TC-B3-03、TC-B3-04 | 4 | 2 | 1 | 1 |
| F-P4-12 | TC-B3-05、TC-B3-06、TC-B3-07、TC-B3-08 | 4 | 2 | 1 | 1 |
| F-P4-13 | TC-B3-09、TC-B3-10、TC-B3-11、TC-B3-12、TC-B3-13 | 5 | 2 | 2 | 1 |
| F-P4-14 | TC-B3-14、TC-B3-15、TC-B3-16、TC-B3-17 | 4 | 1 | 1 | 2 |
| F-P4-15 | TC-B3-18、TC-B3-19、TC-B3-20、TC-B3-21、TC-B3-22 | 5 | 2 | 2 | 1 |
| F-P4-16 | TC-B4-01、TC-B4-02、TC-B4-03、TC-B4-04 | 4 | 1 | 2 | 1 |
| F-P4-17 | TC-B4-05、TC-B4-06、TC-B4-07、TC-B4-08 | 4 | 1 | 2 | 1 |
| F-P4-18 | TC-B3-23、TC-B3-24、TC-B3-25 | 3 | 1 | 1 | 1 |
| 合计 | 逐行相加 | 72 | 29 | 24 | 19 |

说明：

1. 每个 F 的条数都在 3–5 之间（最少 3 条：F-P4-02、F-P4-18；最多 5 条：F-P4-13、F-P4-15），满足头部 N=3 声明与「F 级 3–7 条」的硬上限。
2. 负例 + 边界 = `24 + 19 = 43` ≥ 正例 `29`（硬约束满足，可用 §6.1 第 4–6 条命令复跑）。
3. F-P4-03 横跨 B0/B1 两批（PRD §5.1 就把它的批次写成「B0、B1」）：B0 三条管算法与块尺寸，B1-01 管「二次请求不再算 hash」的缓存行为。
4. F-P4-15 是唯一必须拆到 5 条的：Q-7 要求五类选择全测（`pcDeleted` 删/留/传回 + `uploadRejected` 重传/留），本席用「两条正例各覆盖两类选择 + 一条边界专测传回 + 两条负例测挂起与自动了结」，合并会丢判据精度。
5. 八项裁定都落到了用例：
   - Q-1（Android 只做内核 + 同步中心）→ §0「不测项」行；B4 不出存储管理用例
   - Q-2（统一 SHA-256）→ TC-B0-08、TC-B0-09
   - Q-3（512 KiB）→ TC-B0-08、TC-B0-10、TC-B1-06
   - Q-4（不测 mDNS）→ §0「连接方式」行；TC-B4-05 用「上次绑定 IP:端口」
   - Q-5（不测 offer）→ §0「不测项」行；端点用例只覆盖 10 个
   - Q-6（三表落 `sync.db`，不落 `library.db`）→ TC-B0-01 步骤 4、TC-B2-20 最后一条判据
   - Q-7（五类选择全测）→ TC-B3-18、TC-B3-19、TC-B3-22
   - Q-8（分叉只留痕）→ TC-B3-16、TC-B3-17

### 5.2 批次入口检查表

| 批次 | 必须全绿的用例 | 出口判据（来自 PRD §4） |
|---|---|---|
| B0 | TC-B0-01..TC-B0-10（10 条） | `pnpm check` 全绿；`library.db` 不出现 `sync_*` 表；三个错误码可生成（TC-B0-06 的 `pnpm gen` 无 diff） |
| B1 | TC-B1-01..TC-B1-09（9 条） | 清单字段齐；同一文件二次请求不再算 hash；`206`/`416`/`200` 三态对 |
| B2 | TC-B2-01..TC-B2-20（20 条） | 坏 hash 正式文件未动；拒收 409 → 解除后 200；删除事件可拉、30 天清 |
| B3 | TC-B3-01..TC-B3-25（25 条） | `gradlew.bat test` 全绿；首同步只下行；续传从 offset 续；五类选择都落地 |
| B4 | TC-B4-01..TC-B4-08（8 条） | 两份 preview 逐区对照通过；状态单源、无假进度 |

出口三条（roadmap P4 行）在本文件的对应：**V-12 断网续传** → TC-B3-09、TC-B3-10、TC-B3-11、TC-B3-13 + 人工项 A-01；**V-5 坏 hash 不动正式文件** → TC-B2-06；**V-6 拒收可解除** → TC-B2-09、TC-B2-10、TC-B2-11、TC-B2-12。这三组必须先绿，其余可分批。

### 5.3 人工项清单（谁看、看什么、留什么证据）

| # | TC | 执行人 | 看什么 | 证据 |
|---|---|---|---|---|
| A-01 | TC-B3-09、TC-B3-10（人工复验层） | QA（真机持有者） | 断网续传：真机传大文件到一半时由 QA **手动拔掉 Wi-Fi**，10 秒后恢复；看同步中心是否转「暂停」并在「继续」后从断点接；同时看 PC 日志里同一个 `.part` 的 `offset` 是否从已传字节继续而非 0 | 录屏 30 秒 + PC 日志片段（含 `offset` 与文件名的行）+ `sync_resume` 查询输出 |
| A-02 | TC-B4-01 | QA | PC 同步页五区（状态卡五项、设备表五列、配对卡、拒收区五列、复制地址） | `TC-B4-01-sync.png`，对照 `docs/prds/20261220220000_Begin/ui/pc/pages/sync/preview.html` |
| A-03 | TC-B4-02 | QA | 无进度、无「开始同步」、无批量解除、解除无二次确认且有 Toast | `TC-B4-02-no-progress.png` + Toast 文案抄录 |
| A-04 | TC-B4-03 | QA | 未登录 / 会话过期的整页 gate，且不闪真实设备与拒收路径 | `TC-B4-03-a.png`、`TC-B4-03-b.png` |
| A-05 | TC-B4-04 | QA | 拒收区折叠 5 行、查看全部、解除后标记不删、空态文案 | `TC-B4-04-a.png`、`-b.png`、`-c.png` |
| A-06 | TC-B4-05 | QA（真机持有者） | 同步中心顶部连接态三态、阶段标注、字节口径、单条进度条 | `TC-B4-05-a.png`、`-b.png`、`-c.png`，对照 `docs/prds/20261220220000_Begin/ui/android/pages/syncCenter/preview.html` |
| A-07 | TC-B4-06 | QA | 卡 / 页 / 通知栏 / 导航图标四处状态是否一致；刷新后数字是否超前 | `TC-B4-06-a.png`、`-b.png` + 代码检索输出（UI 包内写表命中 0） |
| A-08 | TC-B4-07 | QA | 失败项是否真的在列表里、全部重试只重失败项、清除记录是普通 confirm、摘要与 toast 分级 | `TC-B4-07-a.png`（失败列表）、`-b.png`（摘要 + toast） |
| A-09 | TC-B4-08 | QA | 计数行 0 值隐藏冲突与保留本地；非同步列表四要素与恢复 confirm | `TC-B4-08-a.png`、`-b.png` |
| A-10 | TC-B3-16、TC-B3-17（人工旁证） | QA（真机持有者） | 分叉后两份都在、诊断抽屉能看到 `forked`、界面上找不到选基线入口 | 诊断抽屉截图 + 搜索「选基线」无结果的截图 |

共 10 条人工判；其余 62 条以自动化为主（PC 侧 `pnpm --filter @keeper/pc test` / curl / PowerShell，Android 侧 `gradlew.bat test`），自动化部分一律要求测试名含 TC ID。人工项与 P3 遗留的人工验收（preview 逐区对照等）建议在同一轮真机点验里一起走完。

---

## 6 计数与自检

### 6.1 可复跑计数（命令由执行人跑，本席不执行任何命令）

在本目录 `d:\Seed\video-keeper\docs\prds\20261223213814-p4-dual-sync` 下：

```powershell
(Select-String -Path .\testcase.md -Pattern '^\| R-\d').Count                    # 期望 73
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count                     # 期望 72
(Select-String -Path .\testcase.md -Pattern '^\| V-\d').Count                    # 期望 17
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：正例').Count        # 期望 29
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：负例').Count        # 期望 24
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*类型：边界').Count        # 期望 19
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：直引').Count    # 期望 57
(Select-String -Path .\testcase.md -Pattern '^- 批次：.*判据来源：派生').Count    # 期望 15
(Get-Content .\testcase.md).Count                                               # 行数随排版变动，不作判据
```

另两条「现状与产物」计数（在仓库根 `d:\Seed\video-keeper` 下跑）：

```powershell
(Get-Content .\packages\protocol\src\errors.json -Raw | ConvertFrom-Json).PSObject.Properties.Count   # 期望 18（扩列后 21）
(Select-String -Path .\apps\pc\src -Include *.ts -Recurse -Pattern '/sync/').Count                     # 现状期望 0（B1 之后应 > 0）
```

计数口径说明（避免把行内引用与本节命令自身也数进去）：

1. 「类型：正例」等字样在 §3 用例总览与 §5.1 覆盖账里**不出现**，只出现在 §4 明细的 `- 批次：…｜类型：…｜判据来源：…` 行，因此用 `^- 批次：` 锚行首才不会把命令文本自身数进去。
2. 「判据来源：直引 / 派生」同上，期望 `57 / 15`，合计 72。
3. `^\| TC-` 只数 §3 总览表的行（§4 的标题是 `### TC-…`，不进这个正则），期望 72。
4. `^\| R-\d` 数 §1 的 R 表，期望 73；`^\| V-\d` 数 §2 的 V 表，期望 17。
5. 上面十一个数字本席已用仓库检索（Grep，行首锚）核对过，结果与期望一致。**本席未执行任何 shell 命令**（权限不含跑命令），执行人复跑应得到同一组数字。

### 6.2 自检结论

1. V-1..V-17 在 §2 是否齐全：齐全（17 行逐条对应，对照 PRD `index.md:189-207`）；73 个 R 全部被至少一个 V 收口，无幽灵行、无游离 R。
2. 每个 F 是否 ≥ 3 条：是（最少 3 条：F-P4-02、F-P4-18；最多 5 条：F-P4-13、F-P4-15），逐条列在 §5.1。
3. 负例 + 边界是否 ≥ 正例：`24 + 19 = 43 ≥ 29`，结论为满足（可用 §6.1 第 4–6 条复跑）。
4. 每条 R 是否带 ≥ 2 项依据锚且跨 ≥ 2 个文件：是。§1 每行都是「F 编号 + V 编号 + PRD 小节」再加设计源 `path:line` 与原文子串；R-01、R-04、R-09、R-10、R-14 等还额外带本仓库代码锚（`apps/pc/src/main/...`），因此每行至少来自 PRD 与设计稿两个文件。
5. 八项裁定是否全部落到用例：是，映射见 §5.1 说明第 5 条；其中 Q-3 的 512 KiB 由 TC-B0-08/TC-B0-10 钉死，Q-5 的「不测 offer」由 §0 不测项行钉死。
6. 用例是否可执行：72 条里 62 条为自动化，均写明 `pnpm --filter @keeper/pc test` / `apps/android/gradlew.bat test` / `curl` / PowerShell，且要求测试名含 TC ID；时间类（7 天清理、30 天保留、2 分钟偏差、30 天无同步）全部走注入时钟；上行给了可直接粘贴的 `curl` 模板（§0「上行 curl 模板」行，含 `x-keeper-token` 与 `offset`）。
7. 前置是否写成真实仓库状态：是，§0「仓库现状基线」10 行逐条给锚（`sync.ts:5`、`migrations/index.ts:10`、`migrate.ts:54/60/13`、`media.ts:16`、`guard.ts:15/7`、`errors.json:2-19`、`app/build.gradle.kts:28-33`、`gradlew.bat`），没有假设「已有 sync 路由或已有 Room」。

### 6.3 问题项（交 PRD 侧定，本席不裁决）

1. **「三表」与「四表」两种口径并存。** Q-6 写「落 `sync.db` 三表（`sync_deletion` / `sync_rejected` / `sync_hashcache`）」（PRD `index.md:21`），而 F-P4-01 写「`sync.db` 四表与迁移链 v1」（`index.md:168`）、§7 写「建四表」（`index.md:232`）。设计源只有三张业务表 + `sync_meta`（`pc/sync/index.md:271-306`）。本席按「三业务表 + 复用既有 `meta`」出 R-01/R-02，TC-B0-01 的判据写成「三业务表 + `meta`」；请 PRD 统一措辞。
2. **§7「`sync.db` 本轮从 1 升到 1 并建四表」自相矛盾。** 现状 `target: 1` 且只建 `meta`（`apps/pc/src/main/db/migrations/sync.ts:5`「target: 1」），要长出新表必须 `target: 2`。本席在 R-01 与 TC-B0-01 按 `user_version = 2` 判。
3. **「九个端点」与端点表对不上。** §2 目标 1 写「PC 同步服务九个端点全部可用」（`index.md:94`），但 §1.1 列了 11 个（`index.md:33`），扣掉 Q-5 不启用的 `POST /sync/offer` 仍是 10 个。本席按 10 个端点出用例（B1/B2 共覆盖 manifest/file/commit/deletions/progress/notify/exclude/rejected 的 GET 与 DELETE），请 PRD 改数字或改表。
4. **hash 口径未回写设计稿。** Q-2 裁 SHA-256，但 `pc/sync/index.md:134` 仍写 BLAKE3、`android/sync/index.md:120` 仍写「BLAKE3（受限平台退 SHA-256，块降到 512 KiB）」。§7 遗留 1 已列出但未执行。本席一律按 Q-2/Q-3 判（TC-B0-08、TC-B0-09 会抓 BLAKE3 残留）。
5. **`errors.json` 键数与命名已漂移。** 任务交底说「现有 17 个键」，实测 **18** 个（`packages/protocol/src/errors.json:2-19`）；且 `errors.md:37-38` 用 `E_HASH_MISMATCH` / `E_REJECTED`，而 JSON 里已有 `E_SYNC_BUSY` / `E_SYNC_REJECTED`（`:17-18`）。本席按 `errors.md` 的名字判，TC-B0-06/TC-B0-07 会把「同义双码」判红，需 PRD 定谁删、谁留。
6. **删除事件的产生方仍未定死。** §1.6 冲突二的结论（「资源库对账发现缺失 → 调同步服务写事件」）被挂在 Q-6 名下，而 Q-6 的议题是「表放哪」（`index.md:21`）；§7 遗留 3 仍写「需在资源库对账里接一条…并在 spec 里写清顺序」（`index.md:241`）。本席在 TC-B2-13 用「不触发对账则行数不变」这一条判据钉住「由对账触发」，若实现改成 watcher 即时写，该判据需同步改。
7. **V-14 判据漏了第五种选择。** Q-7 要求「`uploadRejected` 的重传/留」全测（`index.md:22`），但 V-14 只写了「选重传 → 调 `DELETE /sync/rejected` 且清 `pcMissing`」，没写「选保留不再上传 → 写 `source=pc` 排除」（设计 `android/sync/index.md:179` 有）。本席在 TC-B3-19 按设计稿补了判据并标「派生」，请 PRD 补进 V-14。
8. **Android 侧删除事件游标的过期重置没有 V 判据。** 设计 `android/sync/index.md:237`「30 天无同步则重置并全量补拉」，PRD V-7 只写 PC 侧 30 天保留（`index.md:197`）。本席只在 TC-B3-25 断言游标前移，**不测**「30 天重置 + 全量补拉」；该分支本轮无判据，请 PRD 明确补 V 或明确出范围。
9. **Q-1 与设计稿范围重叠。** `ui/android/pages/syncCenter/index.md` 第三节整节是「文件列表（存储管理）」（`:67-256`），Q-1 明确本轮不做。本席只按第二、四、五节出 V-16 用例（TC-B4-05..08），第三节不出用例；请 PRD 在 §2 非目标里点名这一节，避免验收时被要求对照整页。
10. **锚点错位一处。** §3.3 把「并发上限 2」锚到 `pc/sync/index.md:83`（`index.md:144`），该行实际是上传时序图里的一行箭头；真正的「并发限制 2 条连接」在 `pc/sync/index.md:224`。本席按 `:224` 出 TC-B2-02，请 PRD 改正锚。

---

## 7 给开发的建议（按批次）

| 批次 | 建议 |
|---|---|
| B0 | 迁移走「加一条 step 2」而不是改 step 1：现状 `migrate.ts:54` 每次启动都重跑 step 1，把三张业务表塞进 step 1 会让「已升级的库」每次都执行一遍 DDL（虽然 `IF NOT EXISTS` 不报错，但 `user_version` 会永远停在 1，TC-B0-01 的判据就是 2）。三张表按 `pc/sync/index.md:271-306` 原样抄，`sync_hashcache` 别省 `computed_at`（TC-B0-02 会数列）。**别把 `sync_*` 建进 `library.db`**——P3 已经分链，`CHAINS` 表在 `apps/pc/src/main/db/migrations/index.ts:10`，加错位置 TC-B0-01 步骤 4 立刻红。错误码三个新键建议占 `3001`/`3002`/`3003`（`2001`/`2002` 已被 `E_SYNC_BUSY`/`E_SYNC_REJECTED` 占用，TC-B0-07 会查撞号）。 |
| B0 | hash 工具做成纯函数 + 可注入读流：`hashFile(path)` 与 `chunks(size)` 分开，块尺寸常量只定义一次（TC-B0-10 会对同一常量喂 5 种长度）。算法名写 `sync_meta.hashAlgo = 'sha256'`，**不要**为了兼容留 BLAKE3 分支（TC-B0-09 会扫 `blake3` 字面量与 `@noble/hashes` 依赖）。 |
| B1 | manifest 别在请求里现算 hash：默认 `includeHash=false` 只回 `path/size/mtime/dataVersion`，要 hash 时先查 `sync_hashcache`（键 `path+size+mtime`），未命中才算并写回（TC-B1-01 会数计算次数）。`dataVersion` 从 `meta.json` 读，别自己维护一份（`apps/pc/src/main/library/shards.ts:88` 已有「内容没变不动版本」的行为，读它就够，TC-B1-02 会比对两处）。`.part` 必须从 manifest 与扫描里排除（TC-B1-05 会放一个 1 MiB 的 `.part` 试探）。 |
| B1 | `/sync/file` 建议直接复用 `routes/media.ts` 的 `parseRange`/`contentRange`（`file-range.ts:10`、`:32`），只把 `registerMedia` 的鉴权换成同步服务的 `requireSession`。**鉴权失败码要按 PRD 换成 `E_TOKEN_EXPIRED`**（现状 `guard.ts:25` 返回 `E_NOT_LOGGED_IN`，TC-B1-04 会查）。路径校验放在读文件之前、`realpath` 之后做前缀比对（TC-B1-09 三条穿越）。 |
| B2 | 上传三段式：`PUT` 只写 `.part`（先查拒收 → 再校验 offset → 再追加），`commit` 只做「复核 hash → `fsync` → 改名」（TC-B2-01/06/07 各盯一段）。**拒收检查必须发生在创建 `.part` 之前**，否则 TC-B2-11 的 `*.part` 计数会红。`E_OFFSET` 的响应体务必带 `actualLength`（TC-B2-03 会读）。并发用信号量限制 2，并对同一 `path` 加互斥（TC-B2-02）。 |
| B2 | 删除事件与拒收都是「对账发现缺失」的下游：在对账把文件标 `missing` 的那个位置调同步服务（`apps/pc/src/main/library/reconcile.ts:57` 已是标 `missing` 的地方），并把「调同步服务」写进 spec 的顺序说明（TC-B2-13 最后一条判据依赖它）。**`config/` 与 `ipinfo/` 的删除走版本替换、不走事件**（TC-B2-15 会删这两类各一次）。排除与进度的合并要抽成同一个函数 `mergeByUpdatedAt(entry, incoming, receivedAt)`，2 分钟偏差与「同时间 `excluded` 优先」都在里面（TC-B2-19/20）。 |
| B3 | 六表与状态机先落地、再落页面：`sync_task` 的 `direction` 必须能表达 `downOnly`（TC-B3-02 会查），`sync_resume` 主键三列一个不能少（TC-B3-12 会让同文件双向各写一条）。状态机用显式迁移表驱动，别用 `when (state)` 散在业务里（TC-B3-01/03 会连驱动合法与非法两条路径）。差异计算抽 `decide(local, remote)` 纯函数，返回动作 + 是否需 hash，TC-B3-05 直接对它断言。 |
| B3 | 断点续传的关键是「offset 只有一个来源」：写断点时记「已 `fsync` 落盘的整块字节」，恢复时把该值直接塞进 `Range`/`offset`，**不要**重算（TC-B3-10 比的是第一次请求的 `Range` 起点）。遇到 `E_OFFSET` 用 PC 回的实际长度覆盖本地断点，不要整文件重传（TC-B3-11 会计总上传字节）。7 天过期靠注入时钟测，别写 `Date.now() - 7*86400000` 硬编码（TC-B3-13）。 |
| B3 | 待确认五类选择建议做成一张 choice → 副作用表，一次实现：`delete`（删文件 + 写排除 + 移基线）、`keep`（只写排除）、`pushBack`（不移基线、下轮上行）、`reupload`（调 `DELETE /sync/rejected` + 清 `pcMissing`）、`keepNoUpload`（只写排除）。**`pushBack` 与 `keep` 的唯一差别是基线**，实现时别把两者写成同一个分支（TC-B3-19 与 TC-B3-22 各查一侧）。收尾里的 `notify` 一定包 try/catch（TC-B3-25 会让它抛错）。 |
| B4 | 两个页面都按 `preview.html` 逐区落，重点四处：PC 侧「五区齐 + 无进度 + 不批量解除 + 解除有 Toast」（TC-B4-01/02/04），Android 侧「连接态三态 + 阶段标注 + 字节口径 + 计数 0 隐藏」（TC-B4-05/08）。**页面只读服务快照**：Android 侧不要在 composable 里直接 `dao.update(...)`（TC-B4-06 会扫 UI 包内写表命中数），PC 侧不要在渲染层算百分比。四处状态（卡 / 页 / 通知栏 / 导航图标）订阅同一份快照对象，别各自订阅不同字段（TC-B4-06 步骤 3 会四处对照）。 |
| 全批 | 每条自动化用例名带本文件 TC ID（`TC-B2-11` 这种），PC 侧 `pnpm --filter @keeper/pc test` 的输出、Android 侧 `gradlew.bat test` 的报告才能证明「跑了哪条」；人工项截图统一按 TC ID 命名。72 条里 62 条可自动化、10 条人工，人工项集中在 B4 与断网复验（A-01），建议 B3 收尾与 B4 合并成一轮真机点验，连同 P3/P2 遗留的人工项一次走完。 |

---

## 附录 A 术语表（中文解释，必填非空）

| 术语 | 中文解释 |
|---|---|
| R（需求点） | 本席从 PRD 折出的最小可测需求单元，每条必须能追到 F 编号、V 编号与 PRD 小节，并另带一条设计源锚 |
| TC（测试用例） | 一条可独立执行、有明确期望输出的验证动作；本文件每条都含覆盖 / 前置 / 步骤 / 预期 / 判据五要素 |
| 正例 | 在合法输入与正常环境下，验证功能按 PRD 正面要求成立 |
| 负例 | 在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过 |
| 边界 | 处于正常与异常分界的取值或状态（块边界、保留期两侧、并发上限、空库与故障态、跨批的首启与二启） |
| 直引 | 判据直接来自 PRD 明文（V 判据、F 描述原话，或已裁的 Q-1..Q-8），不改写含义 |
| 派生 | PRD 未明写细节，由本席按 PRD 意图补出的可机判形态，需开发确认 |
| F / V | F 为 PRD §5.1 的功能编号（F-P4-01..18）；V 为 PRD §5.2 的验收判据编号（V-1..V-17） |
| 机判 | 用命令或测试名 + 期望输出自动判定的方式，区别于「人看着像对的」 |
| 同步内核 | Android 侧只做协议、状态机、六表与文件读写的部分，不含浏览/播放/存储管理界面（Q-1） |
| `sync.db` 三表 | 本轮 PC 侧新增的三张业务表：`sync_deletion`（删除事件）、`sync_rejected`（拒收清单）、`sync_hashcache`（hash 缓存）；版本表复用既有 `meta` |
| `.part` | 上传中的临时文件；`commit` 前只动它，7 天未完成被清理，且从不参与扫描与 manifest |
| `commit` | 上行收尾端点：复核整文件 hash，一致才 `fsync` + 原子改名并置 `synced`；不一致删 `.part`、正式文件不动 |
| `E_OFFSET` | 上传偏移与 `.part` 实际长度不符的错误码（HTTP 409），响应带实际长度供续传 |
| `E_HASH_MISMATCH` | 整文件 hash 不符的错误码（HTTP 422），正式文件保留旧内容，手机重传一次 |
| `E_REJECTED` | 路径在拒收清单里的错误码（HTTP 409），不落盘，手机转成待确认 |
| 拒收清单 | 用户删掉手机上传的文件后写下的拦截记录；未解除时该路径上传永久 409，解除后放行且记录保留 30 天 |
| 删除事件 | 「这台 PC 不再持有某文件」的记录，手机按 `since` 游标拉取后只进待确认，不自动删；PC 保留 30 天 |
| `originDeviceId` | 该路径首次进入本机的来源设备；PC 自己放进 `resource` 的为空，用来区分「手机上传被删」与「PC 源文件被删」 |
| 基线（`sync_baseline`） | 手机侧「上次同步成功」的文件指纹（路径 → hash/size/mtime）；只在回执通过时提交，删文件时移除 |
| 断点（`sync_resume`） | 「任务 + 文件 + 方向」三元组记下的已传字节；断网转 `paused` 时写，恢复时从该偏移续 |
| `E_OFFSET` 续传 | 手机按 PC 返回的实际长度调整偏移，而不是从头重传 |
| 校验四道 | 分块清单 → 块级比对（只重传坏块）→ `fsync` 落盘确认 → 整文件 hash 回执（`android/sync/index.md:120`） |
| 待确认（`sync_pending`） | PC 删除与 PC 拒收两类事件在手机侧的挂起清单；未处理时该路径上下行都跳过，不超时不自动选 |
| `pcDeleted` / `uploadRejected` | 待确认条目的两种类型：电脑删了源文件 / 电脑拒收了我上传的；由 `originDeviceId` 是否为本机判定 |
| 五类选择 | `pcDeleted` 的删 / 留 / 传回，`uploadRejected` 的重传 / 留（Q-7 要求全测） |
| `forked`（分叉） | 两台 PC 各自产出更高版本、手机两份都留的标记；v1 只留痕、不提供选基线入口（Q-8） |
| `mergeSummary` | 一次任务的结果摘要四字段：`accepted` / `keptLocal` / `conflict` / `skipped`；页面计数只做映射不重算 |
| 字节口径 | 进度按已传/总字节算，不按文件个数；阶段切换时重新计时，不把两段相加 |
| 状态单源 | 同步卡、同步中心、通知栏、导航图标读同一份服务快照；任一处不一致按 bug 处理 |
| 注入时钟 | 把「现在几点」收成一个可替换的函数，测试里直接改它，不用真等 7 天 / 30 天 / 2 分钟 |
| 不静默成功 | 该失败的时候必须有可观察的失败（错误码、`.part` 不落地、失败列表、告警日志），不允许「看起来成功了但没做到」 |

## 附录 B 本席自查（10 项，逐行结论）

| # | 条目 | 判定 | 原文摘句（证据） | 依据锚 |
|---|---|---|---|---|
| 1 | SDET 席卡：输入空间核对 | hit | 「每个功能点至少派生 3 条用例，按「正例 / 负例（失败面）/ 边界」三向展开」 | testcase.md:4（N=3 声明）；index.md:168-185（§5.1 十八个 F） |
| 2 | SDET 席卡：状态与转移核对 | hit | 「六态（`connecting` / `running` / `paused` / `failed` / `done` / `canceled`）；非法迁移被拒」（本 PRD 的状态面：任务六态、`pending→resolved`、`excluded→restored`、拒收 `resolved_at` 标记） | testcase.md R-38 行、TC-B3-01/TC-B3-03 判据行；index.md:176（V-9）、android/sync/index.md:21-27 |
| 3 | SDET 席卡：失败面核对 | hit | 「在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过」 | testcase.md 附录 A「负例」行；index.md:194（V-4 的 `E_OFFSET`）、index.md:196（V-6 的 409） |
| 4 | SDET 席卡：判据来源核对 | hit | 「直引 = PRD 明文可机判；派生 = PRD 未写细节，由本席按 PRD 意图补」 | testcase.md §0「判据来源标注」行；index.md:189-207（§5.2 全表） |
| 5 | SDET 席卡：确定性核对 | hit | 「一律「注入时钟 + 单测」，不靠真等（7 天清理、30 天保留、2 分钟偏差都走注入）」 | testcase.md §0「时间类判据」行、TC-B2-16/TC-B2-19 判据行；apps/pc/src/main/clock.ts:12「export function fixedClock(」 |
| 6 | SDET 席卡：回归资产核对 | hit | 「PC 侧统一 `pnpm --filter @keeper/pc test`，Android 侧统一 `apps/android/gradlew.bat test`，测试名含 TC ID」 | testcase.md §0「PC 测试命令」「Android 测试命令」「测试名带 TC ID」三行；apps/pc/package.json:18「"test": "node --test"」；apps/android/app/build.gradle.kts:32 |
| 7 | SDET 席卡：判别力核对 | hit | 「步骤 3 的 `Length` 与 `Get-FileHash` = 步骤 1（正式文件一字未动）」（把「commit 报错但已经偷偷改名」这类半实现挡掉） | testcase.md TC-B2-06 判据行；index.md:195（V-5）、pc/sync/index.md:227 |
| 8 | SDET 席卡：盲点雷达核对 | hit | 「请求路径限定在 `resource` 白名单内；`../`、绝对路径、URL 编码穿越被拒（`403`）」 | testcase.md R-18 行、TC-B1-09 判据行；apps/pc/src/main/server/routes/media.ts:42 |
| 9 | SDET 席卡：覆盖账核对 | hit | 「负例 + 边界 = `24 + 19 = 43` ≥ 正例 `29`」 | testcase.md §5.1 说明第 2 条；index.md:189-207（§5.2 判据表） |
| 10 | SDET 席卡：出题分支覆盖核对 | hit | 「V-1..V-17 在 §2 是否齐全：齐全（17 行逐条对应）」 | testcase.md §6.2 自检第 1 条、§2 V 覆盖表；index.md:189-207（§5.2 全表） |

- 问题项（正文）：见 §6.3，共 10 条，最终状态 = 待确认 10 条（1 三表/四表口径、2 迁移版本自相矛盾、3 端点数目、4 hash 口径未回写、5 错误码键数与命名漂移、6 删除事件产生方未定死、7 V-14 漏第五种选择、8 Android 游标重置无判据、9 Q-1 与设计稿范围重叠、10 锚点错位）。本席不裁决，只记录。
- 问题项（附录）：全过、无问题。
- 术语中文解释：非空（附录 A 共 32 行，逐行中文解释无空值）。
- 越界处置：本轮**无越界动作**——只写了本文件 `docs/prds/20261223213814-p4-dual-sync/testcase.md`；未改 PRD（`index.md` 只读）、未改 `docs/prds/20261220220000_Begin/**` 任何设计稿、未写 `progress.md` / `gate-record.md` / `data/`、未跑任何命令（本席未授命令权限，§6.1 的计数命令交由执行人复跑）。若后续有人改写本文件以外的产物，越权清单（文件 + 改前/改后 sha256 + 是否可复原 + 命令原文）须由越权者写进其本人产物，并由另一席复算，本席不自证。
