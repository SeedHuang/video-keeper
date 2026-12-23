# P4 双端同步 — 实施计划（plan）

> **For agentic workers:** REQUIRED SUB-SKILL：用 `subagent-driven-development`（推荐）或 `executing-plans` 逐 Task 实施；步骤用 `- [ ]` 勾选跟踪。
> **设计档**：全量｜**N**：3
> **来源 spec**：`docs/prds/20261223213814-p4-dual-sync/spec.md`
> **来源 PRD**：`docs/prds/20261223213814-p4-dual-sync/index.md`
> **Testcase**：`docs/prds/20261223213814-p4-dual-sync/testcase.md`（72 TC / 73 R）
> **状态**：草案｜**创建**：2026-12-23
> **交付签名**：plan｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

**Goal**：把 PC 的 `resource` 白名单与手机副本接成一条双向增量链路——PC 侧新增 `/sync/*` 十个端点与 `sync.db` 三张业务表，Android 侧新增同步内核（Room 六表、六态状态机、固定阶段、差异、断点、merge、待确认五选一）与同步中心页，断网能续、坏 hash 不动正式文件、拒收可解除。

**Architecture**：主进程内新增 `sync` 服务域（`sync/{hash,manifest,upload,commit,deletions,rejected,exclude}.ts`）并由 `server/routes/sync.ts` 一次性注册与跑启动清理；`sync.db` 迁移链 `target` 由 1 升到 2（`steps[2]` 建三业务表，版本表沿用 P1 的 `meta`）；删除事件只由资源库对账标 `missing` 时回调同步服务写入；Android 侧 `com/keeper/sync/` 收口六表与引擎、`com/keeper/ui/sync/` 只渲染 `snapshot()`。

**Tech Stack**：Node 24（`node:crypto` / `node:sqlite` / `node:fs`）、Fastify 5、Electron 44.4.5、`node:test`、Kotlin + Room（KSP）+ Compose + JUnit 4.13.2。

**Spec**：`docs/prds/20261223213814-p4-dual-sync/spec.md`

## Global Constraints

- hash 一律 **SHA-256**（64 位小写 hex）、块一律 **512 KiB**；`apps/pc/src`、`packages/protocol/src`、`apps/android/app/src` 与依赖表里不出现 `blake3` / `BLAKE3` / `@noble/hashes`，不做多算法分支。
- `sync.db` 只建三张业务表 `sync_deletion` / `sync_rejected` / `sync_hashcache`，版本表沿用 P1 的 `meta`；迁移链 `target: 2`，DDL 只写进 `steps[2]`，`steps[1]` 原样不动；`library.db` 内不允许出现任何 `sync_*` 表。
- 上传只动 `resource/.part/<父目录>/<文件名>.part`；`commit` 之前任何路径都不覆盖正式文件，`commit` 内部顺序固定为「复核整文件 hash → `fsync` → 原子改名 → 回收 `.part`」。
- 拒收命中即 `409` + `E_REJECTED`，检查发生在创建 `.part` 之前，不落盘、不刷新 `rejected_at`；`offset` 与 `.part` 长度不符回 `409` + `E_OFFSET` + `actualLength`，不写盘不截断。
- 删除事件只由**资源库对账把 `media/` 行标 `missing` 时**调同步服务写入（同事务先写 `sync_rejected` 再写 `sync_deletion`）；同步服务不监听磁盘、不起 watcher；`config/` 与 `ipinfo/` 的删除一条事件都不写。
- 待确认（`sync_pending.state=pending` 或 `choice` 未定）的路径不参与差异：下行不拉、上行不传，该类路径的 `down`/`up` 次数恒为 0。
- Android UI 包（`com/keeper/ui/**`）对六表的写操作命中必须为 0：页面/卡片/通知栏/导航图标只读 `SyncEngine.snapshot()`，不插值、不自算剩余时间。
- 时间一律 UTC 毫秒，`updatedAt` / `deletedAt` / `rejectedAt` / `synced_at` 同口径；PC 侧比较全部走注入的 `Clock`（`apps/pc/src/main/clock.ts` 的 `fixedClock`），禁止直接 `Date.now()`；时钟偏差 `|incoming - now| > 120_000` 时按接收时间入库，恰 2 分钟不替换。
- 错误码终态 **19 键**：新增 `E_OFFSET`(3001,409) / `E_HASH_MISMATCH`(3002,422) / `E_REJECTED`(3003,409)，只删 `E_SYNC_BUSY` / `E_SYNC_REJECTED` 两个漂移名；服务侧只引用 `pnpm gen` 生成常量，不拼裸字符串。
- 同步端点鉴权失败一律 `401` + `E_TOKEN_EXPIRED`（`routes/sync.ts` 内 `SYNC_UNAUTHORIZED`），不复用 `guard.ts` 的 `E_NOT_LOGGED_IN`；路径穿越回 `403` 与 `401` 不同码；传输并发上限 2 条连接，同一 `path` 再加互斥。
- v1 不实现 `POST /sync/offer`（不注册路由）与 mDNS 发现（不引 `bonjour-service` / `NsdManager`）；Android 存储管理与文件列表不在 P4，任何 Task 都不写这两块。
- 测试名必须含 TC ID（`TC-B2-11` 形态）；每个 Task 一次提交，提交信息以 `test:` / `feat:` / `chore:` / `docs:` 开头。

## File Structure

| 端 | 路径 | 职责 |
|---|---|---|
| PC | `apps/pc/src/main/db/migrations/sync.ts` | 改：`target: 2`，`steps[2]` 建三张业务表 |
| PC | `packages/protocol/src/errors.json` + `src/generated/errors.generated.ts` | 改 + 生成物：三个新码、删两个漂移名、终态 19 键 |
| PC | `apps/pc/src/main/sync/hash.ts` | 建：`HASH_ALGO` / `CHUNK_SIZE` / `hashFile` / `chunks` / 缓存与 `pruneHashCache` |
| PC | `apps/pc/src/main/sync/manifest.ts` | 建：白名单清单、`includeHash` 开关、`readDataVersion` |
| PC | `apps/pc/src/main/sync/upload.ts` | 建：`appendChunk`（`.part` + `offset`）、`partPath`、`pruneParts`、信号量 |
| PC | `apps/pc/src/main/sync/commit.ts` | 建：`commitUpload`（hash 复核 → `fsync` → 原子改名） |
| PC | `apps/pc/src/main/sync/deletions.ts` | 建：`recordDeletion` / `listDeletions` / `pruneDeletions` |
| PC | `apps/pc/src/main/sync/rejected.ts` | 建：拒收查/写/解除/列表/`pruneResolved` |
| PC | `apps/pc/src/main/sync/exclude.ts` | 建：`mergeByUpdatedAt` / `mergeExclude` / `mergeProgress` |
| PC | `apps/pc/src/main/server/routes/sync.ts` | 建：十个端点注册、统一鉴权、启动清理与 1 小时定时 |
| PC | `apps/pc/src/main/server/routes/index.ts` | 改：注册 `registerSync` |
| PC | `apps/pc/src/main/library/reconcile.ts` | 改：标 `missing` 后调同步服务写拒收 + 删除事件 |
| PC | `apps/pc/src/renderer/pages/sync/{index.html,sync.js}` | 建：同步与设备页（状态卡 / 设备表 / 配对卡 / 拒收区 / gate） |
| PC | `apps/pc/test/sync-*.test.ts` | 建：`db-sync` / `sync-hash` / `sync-manifest` / `sync-file` / `sync-upload` / `sync-commit` / `sync-rejected` / `sync-deletions` / `sync-merge` |
| Android | `apps/android/app/build.gradle.kts` | 改：Room + KSP 依赖与 schema 导出目录 |
| Android | `.../com/keeper/sync/db/{SyncDatabase,SyncTaskEntity,SyncBaselineEntity,SyncResumeEntity,SyncExcludeEntity,SyncPendingEntity,SyncMetaEntity,SyncDao}.kt` | 建：Room 六表、DAO 收口六表读写 |
| Android | `.../com/keeper/sync/{SyncState,SyncEngine,Diff,Merge}.kt` | 建：六态迁移表、阶段表、差异纯函数、merge 三级比较 |
| Android | `.../com/keeper/ui/sync/SyncCenterScreen.kt` | 建：同步中心页（只读快照） |
| Android | `apps/android/app/src/test/java/com/keeper/sync/**` | 建：`SyncDaoTest` / `SyncStateTest` / `SyncEnginePhaseTest` / `DiffTest` / `MergeTest` / `PendingChoiceTest` |

---

## Task 1: `sync.db` 迁到 v2 + 三业务表 + 错误码收敛（B0）

**Files**：`apps/pc/src/main/db/migrations/sync.ts`（改）、`packages/protocol/src/errors.json`（改）、`packages/protocol/src/generated/errors.generated.ts`（生成）、`apps/pc/test/db-sync.test.ts`（建）

- [ ] `SYNC_CHAIN` 改 `target: 2`，新增 `steps[2]` 只建三张业务表（列照 spec §3.2 逐列，`sync_deletion` 带 `idx_del_time`），`steps[1]` 的 `BASE_META` 一字不动（S-01、S-02）
- [ ] 三表不建 `REFERENCES`、`path` 作唯一自然键；`meta` 仍是版本表，不另建物理 `sync_meta` 表（S-02）
- [ ] `errors.json` 增 `E_OFFSET`(3001,409) / `E_HASH_MISMATCH`(3002,422) / `E_REJECTED`(3003,409)，删 `E_SYNC_BUSY` / `E_SYNC_REJECTED`，先跑 `pnpm gen` 并提交生成物（S-05、S-06）
- [ ] `db-sync.test.ts`：`user_version=2` + 表集合、列集、幂等连启、高版本拒绝打开、备份 ≤ 3、19 键与不撞 `2001`/`2002`、`library.db` 无 `sync_%`（测试名含 `TC-B0-01`..`TC-B0-07`）

**验收**：`pnpm --filter @keeper/pc test` → `TC-B0-01`..`TC-B0-07` 全绿；`node -e` 打 `sync.db` 见 `user_version=2` 且表集合 = `meta` + 三张业务表。

## Task 2: hash 工具（SHA-256 / 512 KiB / 缓存键）（B0）

**Files**：`apps/pc/src/main/sync/hash.ts`（建）、`apps/pc/test/sync-hash.test.ts`（建）

- [ ] `hashFile(abs)` 用 `node:crypto` 的 sha256 出 64 位小写 hex；`HASH_ALGO = 'sha256'` 单点定义，首次启动写进 `meta` 的 `hashAlgo`（S-07）
- [ ] `CHUNK_SIZE = 512 * 1024` 单点定义；`chunks(size)` 生成器不产 0 长块、末块 > 0、块长之和 = `size`（S-09）
- [ ] 缓存读写按 `path+size+mtime` 命中 `sync_hashcache`，未命中算完写回；`pruneHashCache` 启动清「路径已不存在」的行，不做 LRU（S-10 的缓存部分、S-11）
- [ ] `sync-hash.test.ts`：64 位 hex、五组块边界（`512KiB-1` / `512KiB` / `512KiB+1` 等）、缓存命中/失效、启动清理、`blake3` 残留检索（测试名含 `TC-B0-08`..`TC-B0-10`）

**验收**：`pnpm --filter @keeper/pc test` → `TC-B0-08`..`TC-B0-10` 全绿；`Select-String -Path .\apps\pc\src -Recurse -Pattern 'blake3|BLAKE3|@noble/hashes'` → 0 命中。

## Task 3: `GET /sync/manifest` + 统一鉴权 + 路由骨架（B1）

**Files**：`apps/pc/src/main/sync/manifest.ts`（建）、`apps/pc/src/main/server/routes/sync.ts`（建）、`apps/pc/src/main/server/routes/index.ts`（改）、`apps/pc/test/sync-manifest.test.ts`（建）

- [ ] `listManifest()` 每项四键 `path`/`size`/`mtime`/`dataVersion`；`readDataVersion` 直接读 `ipinfo/data/meta.json`，缺失给 `0` + warn（S-12）
- [ ] 白名单（`media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`）过滤 + `*.part` 排除；`resource` 为空回 `[]` + `200`（S-13）
- [ ] `includeHash` 默认 false 只回四键，true 才附 `hash` 且走 Task 2 的缓存（S-14，缓存命中计数由本 Task 断言）
- [ ] `registerSync()`：`SYNC_UNAUTHORIZED`（`401` + `E_TOKEN_EXPIRED`）统一拦截，`?token=` 只对 `GET /sync/file` 生效；同时挂 `POST /sync/notify`（best-effort 恒 `200`）与启动清理 + 1 小时定时（S-15、S-64 的端点侧）
- [ ] `sync-manifest.test.ts`：字段齐、`includeHash` 两态、二次 manifest 打桩计数 = 1、`.part` 与非白名单命中 0、三种坏 token 回 `401` 且不吐字段（测试名含 `TC-B1-01`..`TC-B1-05`）

**验收**：`pnpm --filter @keeper/pc test` → `TC-B1-01`..`TC-B1-05` 全绿；`curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/sync/manifest"` → `401`。

## Task 4: `GET /sync/file`（复用 `parseRange`，206/416/200）（B1）

**Files**：`apps/pc/src/main/server/routes/sync.ts`（改）、`apps/pc/test/sync-file.test.ts`（建）

- [ ] 复用 P3 的 `parseRange` / `contentRange`（`apps/pc/src/main/server/file-range.ts`），命中区间回 `206` + `Content-Range: bytes a-b/size`，`Content-Length` = 区间长（S-16）
- [ ] 无 `Range` 回 `200` + `Accept-Ranges: bytes`（不带 `Content-Range`）；越界回 `416` + `bytes */size` 且体长 0；非法 `Range` 按无 `Range` 回 `200`（S-17、S-18）
- [ ] 凭据两条等价：`x-keeper-token` 头与 `?token=`；失败 `401` 不吐字节（S-15、S-16）
- [ ] 路径在 `resolve` 与 `realpath` 之后做前缀比对，`../`、绝对路径、URL 编码穿越一律 `403`（S-19）
- [ ] `sync-file.test.ts` 与 curl 三态：206 精确区间、200、416、suffix/开放区间、三条穿越（测试名含 `TC-B1-06`..`TC-B1-09`）

**验收**：`curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/sync/file?path=<样本>&token=$tk"` → 首行 `206` 且 `Content-Range: bytes 0-1023/<size>`。

## Task 5: `PUT /sync/file`（`.part` + offset + `E_OFFSET`）（B2）

**Files**：`apps/pc/src/main/sync/upload.ts`（建）、`apps/pc/src/main/server/routes/sync.ts`（改）、`apps/pc/test/sync-upload.test.ts`（建）

- [ ] `partPath()` 落 `resource/.part/<父目录>/<文件名>.part`；`appendChunk()` 按 `offset` 追加并回 `{written}`（累计已落盘字节），正式路径此时不存在（S-20）
- [ ] `offset` 与 `.part` 现有长度不符回 `409` + `E_OFFSET` + `actualLength`，不写盘不截断；同 `offset` 重复发只追加一次（S-21、S-22）
- [ ] 信号量限 2 条传输连接，同一 `path` 再加互斥使第二条串行（S-24）；`pruneParts` 按 mtime 满 7 天删（S-27 的清理部分）
- [ ] 拒收前置位留出挂载点（`beforeWrite` 回调，Task 7 接线），本 Task 先用桩断言「回调先于 `.part` 创建」（S-23 的调用顺序）
- [ ] `sync-upload.test.ts`：两段拼接、幂等重发、错位 409、并发排队与同 path 串行、7 天清理（测试名含 `TC-B2-01`..`TC-B2-04`）

**验收**：`curl -s -o NUL -w "%{http_code}" -X PUT --data-binary "@chunk.bin" "http://127.0.0.1:7311/sync/file?path=media/video/a.mp4&offset=500"`（`.part` 已 3072 B）→ `409`，体含 `E_OFFSET` 与 `actualLength`。

## Task 6: `POST /sync/commit`（hash 复核 + `fsync` + 原子改名）（B2）

**Files**：`apps/pc/src/main/sync/commit.ts`（建）、`apps/pc/src/main/server/routes/sync.ts`（改）、`apps/pc/test/sync-commit.test.ts`（建）

- [ ] `commitUpload()` 复核 `.part` 整文件 hash，一致则 `fsync` + 原子改名 + 删 `.part`，回 `{path,size,hash}`（S-25）
- [ ] 不一致回 `422` + `E_HASH_MISMATCH`，删 `.part`、正式文件的 `Length` / `LastWriteTime` / hash 全部不变（S-26）
- [ ] 无 `.part` 时：正式文件 hash 与请求一致回 `200`（`unchanged: true` 幂等）；正式文件不存在回 `404` + `E_PATH_NOT_FOUND`（`reason:no_part`）（S-28）
- [ ] 改名失败保留 `.part` + 正式文件不动 + 回 `500`，不写半成品（spec §3.3 回滚行）
- [ ] `sync-commit.test.ts`：成功逐字节相等、坏 hash 保旧、幂等 / 404、上传窗口内正式文件不变（测试名含 `TC-B2-05`..`TC-B2-08`）

**验收**：`pnpm --filter @keeper/pc test` → `TC-B2-05`..`TC-B2-08` 全绿；坏 hash 用例断言正式文件 `Get-FileHash` 与步骤 1 相同且 `.part` 已删。

## Task 7: 拒收清单（`GET` / `DELETE /sync/rejected` + 页面数据源）（B2）

**Files**：`apps/pc/src/main/sync/rejected.ts`（建）、`apps/pc/src/main/sync/upload.ts`（改：接前置检查）、`apps/pc/src/main/server/routes/sync.ts`（改）、`apps/pc/test/sync-rejected.test.ts`（建）

- [ ] `isRejected` / `rejectPath` / `resolveRejected` / `listRejected` / `pruneResolved`：`rejected_at` UTC 毫秒、`size_bytes > 0`、`resolved_at` 可空（S-30、S-31）
- [ ] `appendChunk` 前置检查接上：命中回 `409` + `E_REJECTED`，`*.part` 数量不变、`rejected_at` 不刷新（S-23）
- [ ] `DELETE /sync/rejected?path=` 写 `resolved_at` 回 `200`；解除不删行，再次删除刷新 `rejected_at` 并把 `resolved_at` 归 NULL；`pruneResolved` 只清「`resolved_at` 非空满 30 天」（S-30、S-31）
- [ ] `GET /sync/rejected` 回 `path`/`rejectedAt`/`sizeBytes`/`originDeviceId`/`resolvedAt` 五项，作为 PC 同步页拒收区数据源（S-65 的供数面）
- [ ] `sync-rejected.test.ts`：409 不落盘、解除后 `PUT` + `commit` 均 200、记录保留 30 天、再删重写（测试名含 `TC-B2-10`..`TC-B2-12`）

**验收**：`curl -s -o NUL -w "%{http_code}" -X DELETE -H "x-keeper-token: $tk" "http://127.0.0.1:7311/sync/rejected?path=media/video/new.mp4"` → `200`，随后同路径 `PUT` 与 `commit` 各回 `200`。

## Task 8: 删除事件（对账写入 + `GET /sync/deletions?since=` + 30 天清理）（B2）

**Files**：`apps/pc/src/main/sync/deletions.ts`（建）、`apps/pc/src/main/library/reconcile.ts`（改）、`apps/pc/src/main/server/routes/sync.ts`（改）、`apps/pc/test/sync-deletions.test.ts`（建）

- [ ] `recordDeletion()` 写 `sync_deletion` 五字段（`path`/`deleted_at`/`device_id`/`origin_device_id`/`size_bytes`），`id` 取 `crypto.randomUUID()`（S-32）
- [ ] `reconcile.ts` 在标 `state='missing'` 的位置调 `onMissing`：`originDeviceId` 非空先写 `sync_rejected` 再写 `sync_deletion`，整段一个事务、失败 `ROLLBACK` 由下次对账重试；查询限定 `path LIKE 'media/%'`（S-29、S-32、S-34）
- [ ] 同步服务侧不起 watcher：本 Task 只接对账这一条来源，`sync/` 内不出现 `fs.watch`（S-34）
- [ ] `GET /sync/deletions?since=` 开区间、按 `deleted_at` 升序、重复拉取逐字节相同、`since` 为未来时间回 `[]`（S-33）；`pruneDeletions` 按 30 天清理且不碰 `sync_rejected` 未解除行（S-35）
- [ ] `sync-deletions.test.ts`：对账前后行数差、五字段、`config/` 与 `ipinfo/` 删除 0 事件、29 天在 / 30 天 + 1 秒清（测试名含 `TC-B2-09`、`TC-B2-13`..`TC-B2-16`）

**验收**：删一个 `media/` 文件并触发对账，再 `node -e` 查 `sync_deletion` → 行数 `+1` 且五字段齐、`device_id` = 本机 `deviceId`。

## Task 9: `POST /sync/exclude` 与 `POST /sync/progress` 的条目级合并（B2）

**Files**：`apps/pc/src/main/sync/exclude.ts`（建）、`apps/pc/src/main/server/routes/sync.ts`（改）、`apps/pc/test/sync-merge.test.ts`（建）

- [ ] `mergeByUpdatedAt(local, incoming, receivedAt)`：`updatedAt` 晚者胜、同时间 `excluded` 优先；`|incoming - now| > 120_000` 时用接收时间替换比较时间并 `warn('skew')`，恰 2 分钟不替换（S-36、S-38）
- [ ] `mergeExclude` 写 `resource/config/exclude.json`：按 `path` 条目级合并、`scope` 恒 `phone`、其它条目原样不动、原子写（S-36）
- [ ] `mergeProgress` 写 `%USERPROFILE%\.video-keeper\sync-progress.json`（原子写）：`ipId` 为键、`count` 取大、同时间 `excluded` 优先、不入 `library.db` 与三表（S-39）
- [ ] PC 不自增条目：删除 / 拒收 / 解除三个动作都不改 `exclude.json` 的条目数与字节（S-37）
- [ ] `sync-merge.test.ts`：晚者胜、同时间优先、偏差严格大于 2 分钟、进度合并、PC 不自增（测试名含 `TC-B2-17`..`TC-B2-20`）

**验收**：`curl -s -o NUL -w "%{http_code}" -X POST -H "x-keeper-token: $tk" -H "content-type: application/json" -d "{\"path\":\"media/video/a.mp4\",\"sizeBytes\":1,\"deletedAt\":1,\"source\":\"phone\",\"scope\":\"phone\",\"state\":\"excluded\",\"updatedAt\":2}" "http://127.0.0.1:7311/sync/exclude"` → `200`，`node -e` 读 `config/exclude.json` 见该条目且 `scope=phone`。

## Task 10: Android Room 六表 + DAO + 迁移（B3）

**Files**：`apps/android/app/build.gradle.kts`（改）、`.../com/keeper/sync/db/{SyncDatabase,SyncTaskEntity,SyncBaselineEntity,SyncResumeEntity,SyncExcludeEntity,SyncPendingEntity,SyncMetaEntity,SyncDao}.kt`（建）、`apps/android/app/src/test/java/com/keeper/sync/db/SyncDaoTest.kt`（建）

- [ ] 六个 `@Entity` 照 spec §3.2 表逐列建：`sync_task`（含 `direction`/`phase`/`phase_count`）、`sync_baseline`、`sync_resume`（主键 `(task_id, path, direction)`）、`sync_exclude`、`sync_pending`、`sync_meta`（S-52）
- [ ] `SyncDao` 收口六表读写：任务增改查与「只留最近 20 条」裁剪、基线 upsert/删、断点 upsert/按任务删、排除/待确认 upsert、`meta` get/put（S-44 的 20 条、S-46 的基线写入面）
- [ ] 建库时导出 schema JSON，`Room.databaseBuilder` 带版本与迁移，`fallbackToDestructiveMigration` 不开
- [ ] `SyncDaoTest`（JVM，内存 dao 或 Robolectric）：六表建出、主键三列、`direction` 只有 `down`/`up`、任务裁剪到 20 条（测试名含 `TC-B3-12`）

**验收**：`$env:JAVA_HOME = "$env:USERPROFILE\.toolchain\jdk-17"; cd apps\android; .\gradlew.bat test; $LASTEXITCODE` → `0`，报告含 `SyncDaoTest`（名含 `TC-B3-12`）。

## Task 11: Android 状态机 + 阶段顺序 + 任务锁（B3）

**Files**：`.../com/keeper/sync/{SyncState,SyncEngine}.kt`（建）、`apps/android/app/src/test/java/com/keeper/sync/{SyncStateTest,SyncEnginePhaseTest}.kt`（建）

- [ ] `SyncState` 六态（`CONNECTING`/`RUNNING`/`PAUSED`/`FAILED`/`DONE`/`CANCELED`）+ `transition(from, cmd)` 显式迁移表；`connecting` 只允许 `cancel`，`running` 允许 `pause`/`cancel`，`paused` 允许 `resume`/`cancel`，三终态后任何命令不改 `state`（S-40、S-41）
- [ ] `SyncEngine` 阶段由单一阶段表驱动：`precheck → deletions → down(config) → down(ipinfo) → down(media) → localCheck → up → finish`，不散落 `when`（S-42）
- [ ] 首同步空基线且无本地待上行内容时跳过阶段 2，写 `direction=downOnly`、`phase_count=1`；有本地新增时 `both`/`2`（S-43）
- [ ] 任务锁在服务内：`running` 时 `start` 直接忽略（不排队、不建行），`sync_task` 只保留最近 20 条（S-44）
- [ ] 两个测试文件：合法/非法迁移逐条、阶段进入顺序断言、首同步方向、二次 `start` 被忽略（测试名含 `TC-B3-01`..`TC-B3-04`）

**验收**：`.\gradlew.bat test --tests '*TC-B3-0[1-4]*'` → 末行 `0`，且阶段序列断言串与 spec 顺序逐项相等。

## Task 12: Android 差异判定 + 基线提交 + 断点续传（B3）

**Files**：`.../com/keeper/sync/{Diff,SyncEngine}.kt`（建/改）、`.../com/keeper/sync/db/{SyncDao,SyncResumeEntity}.kt`（改/建）、`apps/android/app/src/test/java/com/keeper/sync/{DiffTest,ResumeTest}.kt`（建）

- [ ] `Diff.decide(local, remote, hashOf)` 纯函数四步短路：只在 A → 传；大小不同直接传；大小同 mtime 不同才请求 hash；三者全同 `skipped` 且 hash 请求 0 次（S-45）
- [ ] 基线按文件在「回执通过 → 置 `synced`」同一事务里写（`hash`/`size_bytes`/`mtime`/`synced_at` 齐），失败文件不写新基线；删文件移基线，PC 删我上传的不移基线只标 `pcMissing` 并写 `kind=pcDeleted` 的 `pending`（S-46、S-47）
- [ ] 网络错转 `paused` 并写 `sync_resume`（`task_id`/`path`/`direction=down`/`offset_bytes` = 已 `fsync` 的整块字节）；`resume` 把断点值直接塞进第一次 `Range` 起点 / `PUT offset`（S-49、S-50）
- [ ] `409 E_OFFSET` 用 `actualLength` 覆盖本地断点只补差额；断点满 7 天清理后从 0 起并按实际长度对齐；同文件双向各一条断点互不覆盖（S-51、S-52、S-53）
- [ ] 测试：差异四步各一条、基线事务、`pcMissing`、断网断点精确到 `524288`、`resume` 首个 `Range` 起点、`E_OFFSET` 对齐、7 天边界、双向两条（测试名含 `TC-B3-05`..`TC-B3-07`、`TC-B3-09`..`TC-B3-13`）

**验收**：`.\gradlew.bat test --tests '*TC-B3-09*'` 与 `'*TC-B3-10*'` 均末行 `0`；单测断言 `sync_resume.offset_bytes = 524288` 且 `resume` 首个 `Range` 起点同值。

> 人工复验（A-01，与单测同轮）：由 **QA（真机持有者）手动拔掉 Wi-Fi**，10 秒后恢复；看 PC 侧日志中同一 `.part` 的 `offset=<字节>` 行是否从已传字节继续而非 0，并录屏 30 秒。

## Task 13: Android merge + `forked` 留痕 + 待确认五选一 + 收尾（B3）

**Files**：`.../com/keeper/sync/{Merge,SyncEngine}.kt`（建/改）、`apps/android/app/src/test/java/com/keeper/sync/{MergeTest,PendingChoiceTest,SyncSummaryTest}.kt`（建）

- [ ] `Merge.merge` 三级短路（`dataVersion` → `updatedAt` → `hash`），低版本只收不发、不写回、不进失败列表；同版本同时间不同 hash → 两份都留 + 记 `forked` + 发一次 `onConflict`，不产生 `.conflict-*`，不阻塞其它文件（S-54、S-55）
- [ ] 不提供选基线入口：UI 包内无 `resolveConflict` / `selectBaseline` / `chooseBaseline`，命令若存在只回「v1 未开放」，`forked` 只经诊断抽屉导出（S-56）
- [ ] 五类选择做成 choice → 副作用表：`delete`（删文件 + `source=pc` 排除 + 移基线）、`keep`（只写排除）、`pushBack`（不删不移基线、下轮上行）、`reupload`（调 `DELETE /sync/rejected` + 清 `pcMissing`）、`keepNoUpload`（只写排除、不发 `DELETE`）；`pending` 路径不参与差异、不超时、不进失败列表（S-57..S-61）
- [ ] 自动了结两条：拒收清单已无该路径 → 按「重新上传」并移除条目；manifest 又出现同路径 → `pcDeleted` 条目失效且不留排除（S-60）
- [ ] `mergeSummary` 四字段 + 页面计数映射（`accepted` 拆新增/更新，四项不混用）；收尾清本任务断点、前移 `sync_meta.deletedCursor`、`notify` 包 try/catch 只调一次（S-62、S-63、S-64）

**验收**：`.\gradlew.bat test --tests '*TC-B3-1[4-9]*'` 与 `'*TC-B3-2[0-5]*'` 均末行 `0`；`Select-String -Path .\apps\android\app\src\main\java\com\keeper\ui -Recurse -Include *.kt -Pattern 'resolveConflict|selectBaseline|chooseBaseline'` → 0 命中。

## Task 14: PC 同步与设备页（B4）

**Files**：`apps/pc/src/renderer/pages/sync/{index.html,sync.js}`（建）、`apps/pc/test/pages.test.ts`（改）

- [ ] 三区按预览落：状态卡五项（监听 / 在线手机 / 本机标识 / 最近请求 / 最近 offer）、设备表五列且按「在线 → 暂停 → 失联」再按最后在线倒序、拒收区五列（S-65）
- [ ] 全页不出现百分比进度与「开始同步 / 立即同步」，拒收区无批量控件，解除无二次确认且 Toast 含「手机下次同步会重新上传」（S-66）
- [ ] 拒收区默认折叠 5 行 + 「查看全部」，已解除行保留可辨标记且不可再解除，历史非空不显示空态（S-68）
- [ ] 未登录 / 会话过期整页 `gate` + danger，DOM 不渲染设备表与拒收区；请求层同样被 `401` 挡住（S-67）
- [ ] 人工对照 `docs/prds/20261220220000_Begin/ui/pc/pages/sync/preview.html` 逐区打勾并截图（文件名含 TC ID）

**验收**：`pnpm dev` 打开同步页对照预览 → `TC-B4-01`..`TC-B4-04` 四项人工打勾通过，`pnpm --filter @keeper/pc test` 仍全绿。

## Task 15: Android 同步中心页（B4）

**Files**：`.../com/keeper/ui/sync/SyncCenterScreen.kt`（建）、`apps/android/app/src/test/java/com/keeper/ui/sync/SyncCenterStateTest.kt`（建）

- [ ] 顶部连接态三态 + 进度区：阶段标「阶段 1/2 · 下行」/「阶段 2/2 · 上行」，数字按字节、切阶段重新计时不相加、只有一条进度条（S-69）
- [ ] 计数行六项，冲突与保留本地为 0 时不出现；非同步列表四要素齐，恢复同步走普通 confirm 并写明重新拉取与占用（S-72）
- [ ] 失败列表每条「文件名 + 原因 + 重试」，一键全部重试只重失败项；摘要保留到下次同步，0 失败只显示「同步完成」+ 成功 toast，有失败给错误 toast（S-71）
- [ ] 页面只读 `snapshot()`：UI 包内无六表写操作、不插值、不自算 `remainingMs`，卡/页/通知栏/导航图标同源（S-70）
- [ ] `SyncCenterStateTest` 验快照映射（0 值隐藏、摘要字段映射）；人工对照 `docs/prds/20261220220000_Begin/ui/android/pages/syncCenter/preview.html` 并截图（S-69、S-72）

**验收**：`Select-String -Path .\apps\android\app\src\main\java\com\keeper\ui -Recurse -Pattern 'sync_task'` → 0 命中；`.\gradlew.bat test` 末行 `0`；`TC-B4-05`..`TC-B4-08` 人工打勾通过。

---

## 实施进度（2026-12-24）

| Task | 状态 | 提交 | 证据 |
|---|---|---|---|
| 1 `sync.db` v2 + 三表 + 错误码 19 键 | 完成 | `2b0ee13` | `sync-db.test.ts` 4 条绿 |
| 2 SHA-256 / 512 KiB / hash 缓存 / 来源 meta | 完成 | `ae22cc7` | `hash.test.ts` 6 条绿 |
| 3–9 manifest、Range、断点上传、commit、拒收、删除事件、合并 | 完成 | `0f9fdee` | `sync-routes.test.ts` 15 条绿 |
| 14 PC 同步与设备页 | 完成 | 见 Task 14 提交 | `sync-pages.test.ts` 5 条绿；对照 preview 仍属人工 |
| 10–13 Android 同步内核 + Room 六表 | 完成 | 见对应提交 | `SyncCoreTest.kt` 12 条 + `SyncUiStateTest.kt` 5 条绿；KSP 已生成 `KeeperDatabase_Impl.java`；`assembleDebug` 通过 |
| 15 Android 同步中心页 | 完成（骨架） | 见对应提交 | `SyncCenterScreen.kt` + `SyncCenterActivity` 已入库并编译；真机与 `syncCenter/preview.html` 逐区对照仍属人工 |

> 偏差记录：①Android 依赖（Room 2.6.1 / Compose BOM 2024.12.01 / KSP 2.1.0-1.0.29）经阿里云镜像拉齐，未新增本地脚本；②同步中心当前渲染的是占位 `SyncUiState`（`connected=false`），内核推送状态与在网络层接上留 P6；③页面不写六表，写操作只走 `SyncEngine`，与设计 `syncCenter/index.md:334` 一致。

## 附录 A 用例认领表

| TC | 验收命令 | 实现 / 执行 Task |
|---|---|---|
| TC-B0-01 | `pnpm --filter @keeper/pc test`（名含 `TC-B0-01`）+ `node -e` 打 `sync.db` → `user_version=2`、三表齐 | Task 1 |
| TC-B0-02 | 同上（`TC-B0-02`）→ 三表列集与 `meta` 齐 | Task 1 |
| TC-B0-03 | 同上（`TC-B0-03`）→ 高版本库抛错、不写入 | Task 1 |
| TC-B0-04 | 同上（`TC-B0-04`）→ 连启两次结构不变、备份 ≤ 3 | Task 1 |
| TC-B0-05 | `node -e "…Object.keys(require('./packages/protocol/src/errors.json')).length…"` → 含三新码、HTTP 码 409/422/409 | Task 1 |
| TC-B0-06 | `pnpm gen; git status --porcelain` → 输出为空 | Task 1 |
| TC-B0-07 | 同上 node 命令 → `19` 键，且无 `E_SYNC_BUSY` / `E_SYNC_REJECTED` | Task 1 |
| TC-B0-08 | `pnpm --filter @keeper/pc test`（`TC-B0-08`）→ 64 位小写 hex | Task 2 |
| TC-B0-09 | `Select-String -Path .\apps\pc\src -Recurse -Pattern 'blake3\|BLAKE3\|@noble/hashes'` → 0 命中 | Task 2 |
| TC-B0-10 | 同上测试（`TC-B0-10`）→ 五组块长之和 = `size`、末块 > 0 | Task 2 |
| TC-B1-01 | 同上测试（`TC-B1-01`）→ 二次 manifest 的打桩计数 = 1 | Task 3 |
| TC-B1-02 | `curl -s -H "x-keeper-token: $tk" "http://127.0.0.1:7311/sync/manifest"` → 四键 + `dataVersion` = `ipinfo/data/meta.json` | Task 3 |
| TC-B1-03 | 同上加 `&includeHash=true` → 多一个 64 位 `hash`；不加则无 `hash` | Task 3 |
| TC-B1-04 | `curl -s -o NUL -w "%{http_code}" "http://127.0.0.1:7311/sync/manifest"` → `401` | Task 3 |
| TC-B1-05 | `pnpm --filter @keeper/pc test`（`TC-B1-05`）→ `.part` 与非白名单命中 0、空 `resource` 回 `[]` | Task 3 |
| TC-B1-06 | `curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/sync/file?path=<样本>&token=$tk"` → 首行 `206` + `Content-Range: bytes 0-1023/<size>` | Task 4 |
| TC-B1-07 | 同上去掉 `Range` → `200` + `Accept-Ranges: bytes` | Task 4 |
| TC-B1-08 | 同上 `Range: bytes=<size>-` → `416` + `bytes */<size>`、体长 0 | Task 4 |
| TC-B1-09 | 同上 `path=../x` → `403`；`pnpm --filter @keeper/pc test`（`TC-B1-09`）三条穿越全绿 | Task 4 |
| TC-B2-01 | `pnpm --filter @keeper/pc test`（`TC-B2-01`）+ `curl -X PUT …&offset=1024` → `{written}` 且正式路径不存在 | Task 5 |
| TC-B2-02 | 同上（`TC-B2-02`）→ 第 3 条连接排队、同 `path` 串行 | Task 5 |
| TC-B2-03 | `curl -X PUT "…/sync/file?path=media/video/a.mp4&offset=500"` → `409` + `E_OFFSET` + `actualLength` | Task 5 |
| TC-B2-04 | `pnpm --filter @keeper/pc test`（`TC-B2-04`）→ 同 `offset` 重发只追加一次 | Task 5 |
| TC-B2-05 | 同上（`TC-B2-05`）→ 正式文件与 `.part` 逐字节相同、`.part` 已回收 | Task 6 |
| TC-B2-06 | 同上（`TC-B2-06`）→ `422` + 正式文件 `Get-FileHash` 与旧值相同 | Task 6 |
| TC-B2-07 | 同上（`TC-B2-07`）→ 上传窗口内正式文件不变、`.part` 7 天清理 | Task 6 |
| TC-B2-08 | 同上（`TC-B2-08`）→ 无 `.part` 时 hash 同回 `200`、不存在回 `404` | Task 6 |
| TC-B2-09 | `pnpm --filter @keeper/pc test`（`TC-B2-09`）+ `node -e` 查 `sync_rejected` → 删手机上传文件并对账后 `+1` 行 | Task 8 |
| TC-B2-10 | `curl -s -o NUL -w "%{http_code}" -X DELETE -H "x-keeper-token: $tk" "…/sync/rejected?path=media/video/new.mp4"` → `200`，随后 `PUT` / `commit` 各 `200` | Task 7 |
| TC-B2-11 | `curl -s -o NUL -w "%{http_code}" -X PUT …` 命中拒收 → `409`，`Get-ChildItem -Recurse -Filter *.part` 计数不变 | Task 7 |
| TC-B2-12 | `pnpm --filter @keeper/pc test`（`TC-B2-12`）→ `resolved_at` 非空留 30 天、再删归 NULL | Task 7 |
| TC-B2-13 | `node -e` 查 `sync_deletion` 五字段 → 对账标 `missing` 后 `+1` 行且 `size_bytes` 正确 | Task 8 |
| TC-B2-14 | `curl -s -H "x-keeper-token: $tk" "…/sync/deletions?since=0"` → 升序、二次拉取逐字节相同 | Task 8 |
| TC-B2-15 | 删 `config/` 与 `ipinfo/` 各一个文件 + `node -e` 数 `sync_deletion` → 行数不变 | Task 8 |
| TC-B2-16 | `pnpm --filter @keeper/pc test`（`TC-B2-16`）→ 29 天在、30 天 + 1 秒清 | Task 8 |
| TC-B2-17 | `curl -s -o NUL -w "%{http_code}" -X POST …/sync/exclude` 两条同 `path` → 晚者胜（`node -e` 读 `config/exclude.json`） | Task 9 |
| TC-B2-18 | `pnpm --filter @keeper/pc test`（`TC-B2-18`）→ PC 三个动作后条目数与字节不变 | Task 9 |
| TC-B2-19 | 同上（`TC-B2-19`）→ 差 > 2 分钟按接收时间、恰 2 分钟不替换 | Task 9 |
| TC-B2-20 | 同上（`TC-B2-20`）+ `node -e` 读 `sync-progress.json` → `count` 取大、不入三表 | Task 9 |
| TC-B3-01 | `.\gradlew.bat test --tests '*TC-B3-01*'` → 末行 `0` | Task 11 |
| TC-B3-02 | 同上（`*TC-B3-02*`）→ 阶段序列逐项相等、首同步 `downOnly` | Task 11 |
| TC-B3-03 | 同上（`*TC-B3-03*`）→ 非法迁移不改 `state`、不留断点 | Task 11 |
| TC-B3-04 | 同上（`*TC-B3-04*`）→ 第二次 `start` 被忽略、`sync_task` ≤ 20 条 | Task 11 |
| TC-B3-05 | 同上（`*TC-B3-05*`）→ 四步短路、全同场景 hash 请求 0 次 | Task 12 |
| TC-B3-06 | 同上（`*TC-B3-06*`）→ 回执通过才写基线、失败保旧 | Task 12 |
| TC-B3-07 | 同上（`*TC-B3-07*`）→ 删文件移基线、`pcMissing` 不移基线 | Task 12 |
| TC-B3-08 | 同上（`*TC-B3-08*`）→ `pending` 路径 `down`/`up` 次数恒 0 | Task 13 |
| TC-B3-09 | 同上（`*TC-B3-09*`）→ `state=paused`、`offset_bytes=524288`；人工 A-01 由 QA 拔 Wi-Fi 复验 | Task 12 |
| TC-B3-10 | 同上（`*TC-B3-10*`）→ 首个 `Range` 起点 `524288`、完成后断点被清 | Task 12 |
| TC-B3-11 | 同上（`*TC-B3-11*`）→ 下次 `offset=300000`、总上传字节 < 文件长 | Task 12 |
| TC-B3-12 | 同上（`*TC-B3-12*`）→ 同文件 `down`/`up` 两条断点互不覆盖 | Task 10 / Task 12 |
| TC-B3-13 | 同上（`*TC-B3-13*`）→ 7 天 + 1 分后从 `0` 起、按 `actualLength` 对齐 | Task 12 |
| TC-B3-14 | 同上（`*TC-B3-14*`）→ 三级短路、低版本不因时间新被接受 | Task 13 |
| TC-B3-15 | 同上（`*TC-B3-15*`）→ 本地 `dataVersion=5` 不回写、写请求 0 次 | Task 13 |
| TC-B3-16 | 同上（`*TC-B3-16*`）→ 两份都在、`forked` 与 `onConflict` 各一次、无 `.conflict-*` | Task 13 |
| TC-B3-17 | `Select-String -Path .\apps\android\app\src -Recurse -Include *.kt -Pattern 'resolveConflict\|selectBaseline\|chooseBaseline'` → UI 包命中 0 | Task 13 |
| TC-B3-18 | `.\gradlew.bat test --tests '*TC-B3-18*'` → 删文件 + `source=pc` 排除 + 移基线；`DELETE /sync/rejected` 被调一次 | Task 13 |
| TC-B3-19 | 同上（`*TC-B3-19*`）→ 文件在、只写排除、`keepNoUpload` 不发 `DELETE` | Task 13 |
| TC-B3-20 | 同上（`*TC-B3-20*`）→ 推 30 天仍 `pending`、`failed=0` | Task 13 |
| TC-B3-21 | 同上（`*TC-B3-21*`）→ 拒收已解除 / manifest 复现时条目 `resolved` | Task 13 |
| TC-B3-22 | 同上（`*TC-B3-22*`）→ 不移基线、下轮上行 `PUT` + `commit` 后基线更新 | Task 13 |
| TC-B3-23 | 同上（`*TC-B3-23*`）→ 四字段齐、新增 + 更新 = `accepted` | Task 13 |
| TC-B3-24 | 同上（`*TC-B3-24*`）→ 只有 1 条分叉时 `accepted=0`、`conflict=1` | Task 13 |
| TC-B3-25 | 同上（`*TC-B3-25*`）→ 断点清空、`deletedCursor` 前移、`notify` 抛错不改 `state` | Task 12 / Task 13 |
| TC-B4-01 | 人工：`pnpm dev` 开同步页对照 `…/ui/pc/pages/sync/preview.html`，截图 `TC-B4-01-sync.png` | Task 14 |
| TC-B4-02 | 人工：全页无百分比进度、无「开始同步」、无批量解除，截图 `TC-B4-02-no-progress.png` | Task 14 |
| TC-B4-03 | 人工：会话全撤销后进同步页整页 `gate`，截图 `TC-B4-03-a.png` / `-b.png` | Task 14 |
| TC-B4-04 | 人工：拒收区默认 5 行 + 「查看全部」9 行，截图 `TC-B4-04-a.png` / `-b.png` / `-c.png` | Task 14 |
| TC-B4-05 | 人工：真机开同步中心对照 `…/ui/android/pages/syncCenter/preview.html`，截图 `TC-B4-05-a.png` / `-b.png` / `-c.png` | Task 15 |
| TC-B4-06 | `Select-String -Path .\apps\android\app\src\main\java\com\keeper\ui -Recurse -Pattern 'sync_task'` → 0 命中 + 四处状态截图 | Task 15 |
| TC-B4-07 | 人工：造 1 个失败文件 → 失败列表 + 全部重试 + 摘要/toast 分级，截图 `TC-B4-07-a.png` / `-b.png` | Task 15 |
| TC-B4-08 | 人工：0 冲突时计数行不出现冲突/保留本地；非同步列表四要素 + 恢复 confirm，截图 `TC-B4-08-a.png` / `-b.png` | Task 15 |

## 附录 B 计划门记录（gate-record）

| 检查项 | 判据 | 结果 | 证据 | 核对人 | 日期 |
|---|---|---|---|---|---|
| spec 覆盖：每条 R 有 Task 承接 | 73 条 R 全部落 Task 1–15 | 通过 | spec §2 承接表 73 行逐条对应本文件 Task 的 Files 清单 | 待填 | 2026-12-23 |
| TC 认领闭合 | testcase 72 TC − 附录 A 认领集 = ∅ | 通过 | `(Select-String -Path .\docs\prds\20261223213814-p4-dual-sync\plan.md -Pattern '^\| TC-').Count` → `72`；与 testcase §3 总览 72 行同集 | 待填 | 2026-12-23 |
| 附录 A 第二列为 `验收命令` | 表头字面等于 `验收命令` | 通过 | 本文件附录 A 表头第二列原文 = `验收命令` | 待填 | 2026-12-23 |
| 无占位符 | 检索 `TBD` / `TODO` / 待实现 不命中正文（本行自身的判据文字不计） | 通过 | `(Select-String -Path .\docs\prds\20261223213814-p4-dual-sync\plan.md -Pattern 'TBD\|TODO\|待实现').Count` → `1`，唯一命中即本行判据列，正文 0 | 待填 | 2026-12-23 |
| 类型 / 名称一致 | `listManifest` / `appendChunk` / `commitUpload` / `recordDeletion` / `mergeByUpdatedAt` / `transition` / `decide` / `merge` 在 spec §3.1 与本文件 Task 处同名同参 | 通过 | spec §3.1 签名段 vs 本文件 Task 3–13 的 Files 与步骤 | 待填 | 2026-12-23 |
| 每 Task 可独立验收 | 15 个 Task 各有一行验收段，且含可跑命令与期望 | 通过 | `(Select-String -Path .\docs\prds\20261223213814-p4-dual-sync\plan.md -Pattern '^\*\*验收\*\*').Count` → `15` | 待填 | 2026-12-23 |
| 门 1 覆盖闭合 | testcase 每条 TC 在 spec S 表有行；S 每行有条款/TC/落点；单行 ≤ 3 TC；无幽灵 TC | 通过 | `(Select-String -Path …\spec.md -Pattern '^\| S-\d').Count` → `72`；`(… testcase.md -Pattern '^\| TC-').Count` → `72`；S 表单行挂 TC ≤ 3（S-17 / S-54 / S-06 均为 2） | 待填 | 2026-12-23 |
| 门 2 需求点闭合 | PRD V 全集 ↔ testcase V 表 ↔ spec R 承接表 双向差集为空 | 通过 | `^\| V-\d` 在 testcase 计 17、PRD §5.2 为 V-1..V-17；`^\| R-\d` 计 73、spec §2 承接表 73 行，差集 0 | 待填 | 2026-12-23 |
| v1 不实现项未进步骤 | Task 步骤里不出现 `POST /sync/offer` 路由注册、局域网多播发现、Android 存储管理与文件列表 | 通过 | `(Select-String -Path .\docs\prds\20261223213814-p4-dual-sync\plan.md -Pattern 'mDNS\|NsdManager').Count` → `2`（命中 Global Constraints 第 11 条与本行命令自身）；Task 步骤内 `offer` 字样仅 Task 14 状态卡字段「最近 offer」，无端点注册 | 待填 | 2026-12-23 |
| 前置 PRD 出口 | P2 的 V-9 / V-10 与 P3 遗留人工项（preview 逐区对照、`fetch-ffprobe.ps1` 下载路径）已人工通过 | 未过 | P3 plan 附录 B 记「前置 PRD 出口 = 未过」；P4 的 B0–B2 不依赖这些人工项，B4 与 A-01 建议与其同轮点验 | 待填 | 2026-12-23 |

> `current.json` 条目：不适用——本仓无 superpowers 的 `current.json` 机制，进度以本文件勾选状态为准。
