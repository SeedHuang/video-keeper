# P4 双端同步 — 技术设计（spec）

> **设计档**：全量｜**N**：3（全量 3 / 标准 2 / 轻量 1）
> **来源 PRD**：`docs/prds/20261223213814-p4-dual-sync/index.md`（草案；Q-1..Q-8 按 §0 推荐值视为已裁）
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261223213814-p4-dual-sync/testcase.md`（72 TC / 73 R）
> **状态**：草案｜**创建**：2026-12-23
> **退回重做记录**：无
> **交付签名**：spec｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

---

## 1 结论与范围（结论先行）

P4 把「PC 的 `resource` 白名单」与「手机上的副本」接成一条双向增量链路：PC 侧新增同步服务十个 HTTP 端点（`POST /sync/offer` 不实现）与 `sync.db` 三张业务表（`sync_deletion` / `sync_rejected` / `sync_hashcache`，版本表沿用 P1 的 `meta`，迁移链 `target` 由 1 升到 2），下行用 `manifest` + `Range` 取块、上行用 `.part` + `offset` 追加 + `commit` 复核整文件 hash 后原子改名；两端统一 **SHA-256**、块 **512 KiB**（算法名写 `meta.hashAlgo`）；手机侧新增同步内核（Room 六表、六态状态机、固定阶段序列、差异四步、断点续传、merge 与 `forked` 留痕、待确认五类选择）与同步中心页；PC 侧新增同步与设备页。删除事件只由**资源库对账把 `media/` 行标 `missing` 时**调同步服务写入，同步服务自己不监听磁盘。

不做：mDNS 发现（Q-4）、`POST /sync/offer` 与手机监听端口（Q-5，端点标「v1 不实现」，不注册路由）、Android 存储管理与文件列表及其它 P6 页面（Q-1）、分叉选基线 UI 与 `resolveConflict` 执行（Q-8）、多 PC 合并与 `.conflict-*` 回传（v2）、公网穿透与 TLS（P7 之前不做）。

**本 spec 对 testcase 遗留问题项的裁决**（testcase §6.3 编号，10 条逐条）：

| 问题项 | 裁决 | 落点 |
|---|---|---|
| 1 「三表」与「四表」口径并存 | 已裁：`sync.db` = 三张业务表 + 沿用 P1 的 `meta` 作版本表，**共四张表**；F-P4-01 与 §7 里的「四表」按此读、「迁移链 v1」按 v2 读，不新增第四张业务表 | PRD §0 Q-6、§5.1 F-P4-01、§7 已裁表（回写）；本 spec §3.2 |
| 2 §7「从 1 升到 1 并建四表」自相矛盾 | 已裁：迁移链 `target` 由 **1 → 2**，三张表写在 `steps[2]`，`steps[1]` 不动（`migrate.ts:53` 每次启动重跑 step 1，把 DDL 塞进去会让 `user_version` 永远停在 1） | PRD §7 已裁表（回写）；本 spec §3.2、S-01 |
| 3 「九个端点」与端点表对不上 | 已裁：**实现 10 个**（`manifest` / `file` GET / `file` PUT / `commit` / `deletions` / `progress` / `notify` / `exclude` / `rejected` GET / `rejected` DELETE），`offer` 标「v1 不实现」不计 | PRD §2 目标 1（回写为「十个端点」）；本 spec §3.1 |
| 4 hash 口径未回写设计稿 | 已裁：以 Q-2/Q-3 为准（SHA-256 / 512 KiB），设计稿 `pc/sync/index.md:134`、`android/sync/index.md:120` 的 BLAKE3 措辞按 PRD §7 遗留 1 回写，**不改设计稿本体**；本 spec 与代码一律不出现 BLAKE3 | PRD §7 遗留 1；本 spec §3.2、S-07、S-08 |
| 5 `errors.json` 键数与命名漂移 | 已裁：新增 `E_OFFSET`(409/3001) / `E_HASH_MISMATCH`(422/3002) / `E_REJECTED`(409/3003)，删除 `E_SYNC_BUSY` / `E_SYNC_REJECTED` 两个漂移名，终态 **19 键**。TC-B0-06「旧键一个不删」与 TC-B0-07「18 → 21」两处期望值按本裁决收紧为「除两个漂移名外不删」「终态 19」，**下一版 testcase 回写，本 spec 不越权改 testcase**（理由：testcase §6.3 第 5 条自己写明「需 PRD 定谁删、谁留」） | PRD §7 遗留 4；本 spec §3.1 错误码表、S-06 |
| 6 删除事件产生方未定死 | 已裁：**资源库对账把 `media/` 行标 `missing` 时调同步服务写 `sync_deletion`**（同一次变动里若 `originDeviceId` 非空再写 `sync_rejected`，来源设备落两表各自的 `origin_device_id` 列）；同步服务不监听磁盘、不做 watcher；调用顺序与失败重试写进 §3.2 | PRD §1.6 冲突二、§7 遗留 3；本 spec §3.2「删除事件的产生路径」、S-29、S-32 |
| 7 V-14 漏第五种选择 | 已裁：V-14 补齐「`uploadRejected` 选保留不再上传 → 不删文件、写 `source=pc` 排除」；五类选择全做（Q-7） | PRD §5.2 V-14（回写）；本 spec S-57、S-58、S-61 |
| 8 Android 删除事件游标过期重置无 V 判据 | 已裁：本轮只做「收尾前移 `sync_meta.deletedCursor`」，**30 天无同步则重置并全量补拉不进 P4 判据**，留 P7 诊断项（`servcies/android/sync/index.md:237`） | PRD §5.2 V-7 旁注、§7（回写）；本 spec §3.2、S-64 |
| 9 Q-1 与设计稿范围重叠 | 已裁：V-16 只对照 `ui/android/pages/syncCenter/index.md` 第二、四、五节；第三节「文件列表（存储管理）」整节出范围，不写进 spec、不出用例；PRD §2 非目标点名该节 | PRD §2 非目标（回写）；本 spec §1 首段、S-69..S-72 |
| 10 锚点错位一处 | 已裁：「并发上限 2 条传输连接」的正式锚是 `pc/sync/index.md:224`，PRD §3.3 的 `:83` 按 `:224` 改 | PRD §3.3 表（回写）；本 spec S-24 |

时间语义：`.part` 7 天清理、删除事件与拒收 30 天保留、时钟偏差 2 分钟、断点 7 天、`updatedAt` 比较全部走注入的 `Clock`（`apps/pc/src/main/clock.ts` 的 `fixedClock`），不直接 `Date.now()`；所有 `updatedAt` / `deletedAt` / `rejectedAt` 一律 UTC 毫秒。

## 2 R → testcase 承接表

> 承接列逐行抄 testcase §3「用例总览」；落点里的「（已存在，改）」= 本轮必须改该文件，「（待建）」= P4 新建。

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | 迁移链 1→2 建三张业务表、沿用 `meta`，`library.db` 无 `sync_*` | TC-B0-01 | `apps/pc/src/main/db/migrations/sync.ts`（已存在，改） |
| R-02 | 三表列齐（六 / 五 / 五列），`meta` 仍是版本表 | TC-B0-02 | `apps/pc/src/main/db/migrations/sync.ts`（已存在，改） |
| R-03 | 三表互不关联、`path` 唯一自然键、不建跨表外键 | TC-B0-02 | `apps/pc/src/main/db/migrations/sync.ts`（已存在，改） |
| R-04 | 迁移幂等、高版本拒绝打开、备份 ≤ 3 份 | TC-B0-03、TC-B0-04 | `apps/pc/src/main/db/migrations/sync.ts`（已存在，改；`db/migrate.ts` 不动） |
| R-05 | 三个新码入 `errors.json`，HTTP 码 409 / 422 / 409 | TC-B0-05、TC-B0-07 | `packages/protocol/src/errors.json`（已存在，改） |
| R-06 | 扩列后 `pnpm gen` 无 diff、只删两个漂移名（终态 19 键） | TC-B0-06、TC-B0-07 | `packages/protocol/src/errors.json`（已存在，改）+ `packages/protocol/src/generated/errors.generated.ts`（生成物） |
| R-07 | 两端统一 SHA-256，算法名入 `meta.hashAlgo`，无 BLAKE3 分支 | TC-B0-08、TC-B0-09 | `apps/pc/src/main/sync/hash.ts`（待建）+ `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-08 | 块 512 KiB，边界三档与末块计算正确 | TC-B0-08、TC-B0-10 | `apps/pc/src/main/sync/hash.ts`（待建） |
| R-09 | hash 缓存键 `path+size+mtime`，二次请求不重算 | TC-B1-01 | `apps/pc/src/main/sync/hash.ts`（待建）+ `apps/pc/src/main/sync/manifest.ts`（待建） |
| R-10 | 启动清理 hashcache 中路径已不存在的行，不做 LRU | TC-B1-01 | `apps/pc/src/main/sync/hash.ts`（待建） |
| R-11 | manifest 回 `path`/`size`/`mtime`/`dataVersion`，不含 `.part` 与非白名单 | TC-B1-02、TC-B1-05 | `apps/pc/src/main/sync/manifest.ts`（待建） |
| R-12 | `includeHash=false` 只给大小与 mtime，`=true` 才附 hash 且走缓存 | TC-B1-03 | `apps/pc/src/main/sync/manifest.ts`（待建） |
| R-13 | 同步端点统一鉴权，缺 / 过期 / 伪造一律 401 + `E_TOKEN_EXPIRED` | TC-B1-04 | `apps/pc/src/main/server/routes/sync.ts`（待建） |
| R-14 | `dataVersion` 取 `ipinfo/data/meta.json`，分片未变版本不动 | TC-B1-02 | `apps/pc/src/main/sync/manifest.ts`（待建） |
| R-15 | 带 Range 回 206 且 `Content-Range` 精确、体长 = 区间长 | TC-B1-06 | `apps/pc/src/main/server/routes/sync.ts`（待建；复用 `server/file-range.ts`） |
| R-16 | 越界 Range 回 416 + `Content-Range: bytes */<size>`、体长 0 | TC-B1-08 | `apps/pc/src/main/server/routes/sync.ts`（待建） |
| R-17 | 无 Range 回 200 + `Accept-Ranges: bytes` + `Content-Length` | TC-B1-07 | `apps/pc/src/main/server/routes/sync.ts`（待建） |
| R-18 | 路径限定 `resource` 内，穿越被拒且与 401 不同码 | TC-B1-09 | `apps/pc/src/main/server/routes/sync.ts`（待建） |
| R-19 | `PUT` 按 offset 追加写 `.part` 并回已落盘长度 | TC-B2-01、TC-B2-04 | `apps/pc/src/main/sync/upload.ts`（待建） |
| R-20 | offset 与 `.part` 长度不符回 409 `E_OFFSET` + 实际长度 | TC-B2-03 | `apps/pc/src/main/sync/upload.ts`（待建） |
| R-21 | 命中拒收先于落盘：409 `E_REJECTED`，不建 `.part` | TC-B2-11 | `apps/pc/src/main/sync/upload.ts`（待建）+ `apps/pc/src/main/sync/rejected.ts`（待建） |
| R-22 | 并发上限 2 条连接，同一文件只允许一条进行中传输 | TC-B2-02 | `apps/pc/src/main/sync/upload.ts`（待建） |
| R-23 | `commit` hash 一致 → `fsync` + 原子改名 + 回收 `.part` | TC-B2-05 | `apps/pc/src/main/sync/commit.ts`（待建） |
| R-24 | hash 不符 → 422 `E_HASH_MISMATCH`，正式文件一字未动、`.part` 删 | TC-B2-06 | `apps/pc/src/main/sync/commit.ts`（待建） |
| R-25 | `commit` 前不覆盖正式文件；`.part` 7 天清理且不进 manifest | TC-B2-07、TC-B2-08 | `apps/pc/src/main/sync/commit.ts`（待建）+ `apps/pc/src/main/sync/upload.ts`（待建） |
| R-26 | 删 `media/` 白名单且 `originDeviceId` 非空 → 写一条 `sync_rejected` | TC-B2-09 | `apps/pc/src/main/library/reconcile.ts`（已存在，改）+ `apps/pc/src/main/sync/rejected.ts`（待建） |
| R-27 | 拒收生效期间该路径 `PUT` 一律 409 + `E_REJECTED` | TC-B2-11 | `apps/pc/src/main/sync/rejected.ts`（待建）+ `apps/pc/src/main/sync/upload.ts`（待建） |
| R-28 | `DELETE /sync/rejected?path=` 之后同路径可 `PUT` 且可 `commit` | TC-B2-10 | `apps/pc/src/main/sync/rejected.ts`（待建）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |
| R-29 | 解除只清拦截不删记录，`resolved_at` 非空留 30 天，再删重写 | TC-B2-12 | `apps/pc/src/main/sync/rejected.ts`（待建） |
| R-30 | 对账发现缺失 → `sync_deletion` 五字段齐、可追责 | TC-B2-13 | `apps/pc/src/main/library/reconcile.ts`（已存在，改）+ `apps/pc/src/main/sync/deletions.ts`（待建） |
| R-31 | `GET /sync/deletions?since=` 游标开区间、升序、幂等 | TC-B2-14 | `apps/pc/src/main/sync/deletions.ts`（待建）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |
| R-32 | 删除事件 30 天清理；离线超期回退全量比对 | TC-B2-16 | `apps/pc/src/main/sync/deletions.ts`（待建） |
| R-33 | `config/`、`ipinfo/` 删除不发删除事件，走分片版本替换 | TC-B2-15 | `apps/pc/src/main/sync/deletions.ts`（待建） |
| R-34 | `POST /sync/exclude` 条目级合并，`updatedAt` 晚者胜 | TC-B2-17 | `apps/pc/src/main/sync/exclude.ts`（待建） |
| R-35 | 对端时间偏差 > 2 分钟时按接收时间入库 | TC-B2-19 | `apps/pc/src/main/sync/exclude.ts`（待建） |
| R-36 | `POST /sync/progress` 同口径：`ipId` 为键、计数取大 | TC-B2-20 | `apps/pc/src/main/sync/exclude.ts`（待建）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |
| R-37 | PC 不自行新增排除条目，`exclude.json` 只落手机推来的 | TC-B2-18 | `apps/pc/src/main/sync/exclude.ts`（待建） |
| R-38 | Android 六态状态机，非法迁移被拒 | TC-B3-01、TC-B3-03 | `apps/android/app/src/main/java/com/keeper/sync/SyncState.kt`（待建） |
| R-39 | 阶段序列固定：`precheck → deletions → down(config,ipinfo,media) → localCheck → up → finish` | TC-B3-02 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-40 | 首同步只下行：`direction=downOnly`、阶段 2 跳过 | TC-B3-02 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-41 | 任务锁：已有任务时 `start` 忽略，不排队 | TC-B3-04 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-42 | 差异四步：只在 A → 传；比大小 → 比 mtime → 比 hash | TC-B3-05 | `apps/android/app/src/main/java/com/keeper/sync/Diff.kt`（待建） |
| R-43 | 基线按文件提交：回执通过才写，失败保旧 | TC-B3-06 | `apps/android/app/src/main/java/com/keeper/sync/db/SyncDao.kt`（待建）+ `.../sync/SyncEngine.kt`（待建） |
| R-44 | 删文件移基线；PC 删我上传的不移基线只标 `pcMissing` | TC-B3-07 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-45 | 待确认路径不参与差异：下行不拉、上行不传 | TC-B3-08 | `apps/android/app/src/main/java/com/keeper/sync/Diff.kt`（待建） |
| R-46 | 断网转 `paused`，`sync_resume` 写 `offset_bytes` | TC-B3-09 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建）+ `.../sync/db/SyncResumeEntity.kt`（待建） |
| R-47 | `resume` 从 `offset_bytes` 续传，只续当前阶段 | TC-B3-10 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-48 | 断点按「任务 + 文件 + 方向」唯一，双向互不覆盖 | TC-B3-12 | `apps/android/app/src/main/java/com/keeper/sync/db/SyncResumeEntity.kt`（待建） |
| R-49 | 断点 7 天过期；`E_OFFSET` 时按 PC 实际长度续 | TC-B3-11、TC-B3-13 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-50 | merge 三级比较；低版本只收不发 | TC-B3-14、TC-B3-15 | `apps/android/app/src/main/java/com/keeper/sync/Merge.kt`（待建） |
| R-51 | 分叉两份都留、标 `forked`、发 `onConflict` | TC-B3-16 | `apps/android/app/src/main/java/com/keeper/sync/Merge.kt`（待建） |
| R-52 | v1 不提供选基线入口，`forked` 只进诊断抽屉 | TC-B3-17 | `apps/android/app/src/main/java/com/keeper/sync/Merge.kt`（待建） |
| R-53 | `pcDeleted` 选删除 → 删文件 + 写 `source=pc` 排除 + 移基线 | TC-B3-18 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-54 | `pcDeleted` 选保留 → 不删、只写 `source=pc` 排除 | TC-B3-19 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-55 | `pcDeleted` 选传回 → 不移基线，下轮上行传回 | TC-B3-22 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-56 | `uploadRejected` 选重传 → 调 `DELETE /sync/rejected` + 清 `pcMissing` | TC-B3-18 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-57 | `uploadRejected` 选保留 → 不删、写 `source=pc` 排除 | TC-B3-19 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-58 | 未处理 `pending` 不超时、不自动选、不进失败列表 | TC-B3-20 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-59 | 自动了结两条：拒收已解除 / manifest 又出现同路径 | TC-B3-21 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| R-60 | PC 状态卡五项：监听、在线手机、本机标识、最近请求、最近 offer | TC-B4-01 | `apps/pc/src/renderer/pages/sync/index.html`（待建）+ `apps/pc/src/renderer/pages/sync/sync.js`（待建） |
| R-61 | 设备表五列与「在线 → 暂停 → 失联」排序 | TC-B4-01 | `apps/pc/src/renderer/pages/sync/sync.js`（待建） |
| R-62 | 拒收区五列、逐条解除、不批量、解除后标记不删 | TC-B4-01、TC-B4-04 | `apps/pc/src/renderer/pages/sync/sync.js`（待建）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |
| R-63 | 页面不显示任务进度、无「开始同步」、配对卡一次性 + 倒计时 | TC-B4-02 | `apps/pc/src/renderer/pages/sync/index.html`（待建） |
| R-64 | 未登录 / 会话过期整页 `gate` + danger，端口与防火墙给提示 | TC-B4-03 | `apps/pc/src/renderer/pages/sync/sync.js`（待建） |
| R-65 | 同步中心顶部连接态三态 + 进度区（阶段、字节、当前文件、速度、剩余） | TC-B4-05 | `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建） |
| R-66 | 计数行六项，为 0 时隐藏冲突与保留本地 | TC-B4-08 | `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建） |
| R-67 | 失败列表每条「文件名 + 原因 + 重试」，支持一键全部重试 | TC-B4-07 | `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建） |
| R-68 | 非同步列表四要素 + 逐条恢复同步（普通 confirm） | TC-B4-08 | `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建） |
| R-69 | 完成后摘要一行 + 失败数，toast 按有无失败分级 | TC-B4-07 | `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建） |
| R-70 | UI 不写六表、不做插值、不自算剩余、状态单源 | TC-B4-06 | `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建）+ `.../sync/SyncState.kt`（待建） |
| R-71 | `mergeSummary` 四字段 `accepted` / `keptLocal` / `conflict` / `skipped` | TC-B3-23 | `apps/android/app/src/main/java/com/keeper/sync/Merge.kt`（待建）+ `.../sync/SyncEngine.kt`（待建） |
| R-72 | 计数映射：`accepted` 拆新增 / 更新，四项不混用 | TC-B3-23、TC-B3-24 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建）+ `.../ui/sync/SyncCenterScreen.kt`（待建） |
| R-73 | 收尾：清断点、前移 `sync_meta.deletedCursor`、best-effort `notify` | TC-B3-25 | `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |

## 2.1 S 条款表（TC → 条款 → 落点）

> 每行挂 TC 不超过 3 条；72 条 TC 逐条至少被一行引用。

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-01 | `SYNC_CHAIN` 改 `target: 2` 并新增 `steps[2]`（只在里面建三张业务表），`steps[1]` 原样不动 | TC-B0-01 | 落点: `apps/pc/src/main/db/migrations/sync.ts`（已存在，改） |
| S-02 | 三表按设计稿逐列建：`sync_deletion` 六列 + `idx_del_time`、`sync_rejected` 五列、`sync_hashcache` 五列，不建 `REFERENCES`，`meta` 仍作版本表 | TC-B0-02 | 落点: `apps/pc/src/main/db/migrations/sync.ts`（已存在，改） |
| S-03 | 库 `user_version` 高于 2 时抛错拒绝打开、不写入、不自动降级，其余三库版本不受影响 | TC-B0-03 | 落点: `apps/pc/src/main/db/migrations/sync.ts`（已存在，改；`db/migrate.ts` 不动） |
| S-04 | 连启两次表集合与 `user_version` 不变；老库（`user_version=1`）升级只走一次；迁移前备份 `sync.db-v*` ≤ 3 份 | TC-B0-04 | 落点: `apps/pc/src/main/db/migrations/sync.ts`（已存在，改） |
| S-05 | `errors.json` 增 `E_OFFSET`(3001,409)、`E_HASH_MISMATCH`(3002,422)、`E_REJECTED`(3003,409)；服务侧只引用生成常量，不拼裸字符串 | TC-B0-05 | 落点: `packages/protocol/src/errors.json`（已存在，改）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-06 | 扩列后仅剩 19 键（删 `E_SYNC_BUSY` / `E_SYNC_REJECTED`），新码不与 2001 / 2002 撞号；先跑一次 `pnpm gen` 并提交生成物，复跑后 `git status --porcelain` 输出为空 | TC-B0-06、TC-B0-07 | 落点: `packages/protocol/src/errors.json`（已存在，改）+ `packages/protocol/src/generated/errors.generated.ts`（生成物） |
| S-07 | `hashFile(abs)` 用 `node:crypto` 的 sha256 出 64 位小写 hex；算法名写 `sync.db` 的 `meta` 表 `hashAlgo=sha256` | TC-B0-08 | 落点: `apps/pc/src/main/sync/hash.ts`（待建） |
| S-08 | `apps/pc/src`、`packages/protocol/src`、`apps/android/app/src` 里不出现 `blake3` / `BLAKE3` / `@noble/hashes`，依赖表也不引入 | TC-B0-09 | 落点: `apps/pc/src/main/sync/hash.ts`（待建）+ `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-09 | `CHUNK_SIZE = 512 * 1024` 单点定义；`chunks(size)` 不产 0 长块、末块 > 0，五组输入块长之和 = `size` | TC-B0-10 | 落点: `apps/pc/src/main/sync/hash.ts`（待建） |
| S-10 | 取 hash 先查 `sync_hashcache`（键 `path+size+mtime`），命中直接复用，未命中算完写回；删掉缓存行后会重算 | TC-B1-01 | 落点: `apps/pc/src/main/sync/hash.ts`（待建）+ `apps/pc/src/main/sync/manifest.ts`（待建） |
| S-11 | 启动清理 `sync_hashcache` 中「路径已不存在」的行，不做 LRU 上限 | TC-B1-01 | 落点: `apps/pc/src/main/sync/hash.ts`（待建） |
| S-12 | manifest 每项四键 `path`/`size`/`mtime`/`dataVersion`，`dataVersion` 直接读 `ipinfo/data/meta.json`，不自己维护 | TC-B1-02 | 落点: `apps/pc/src/main/sync/manifest.ts`（待建） |
| S-13 | manifest 只列白名单（`media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`）且排除 `*.part`；`resource` 为空时回空数组 + 200 | TC-B1-05 | 落点: `apps/pc/src/main/sync/manifest.ts`（待建） |
| S-14 | `includeHash` 默认 false 只回四键；true 才附 `hash`（64 位 hex）且走缓存，两次的 `path`/`size`/`mtime` 完全一致 | TC-B1-03 | 落点: `apps/pc/src/main/sync/manifest.ts`（待建） |
| S-15 | 同步端点鉴权失败一律 `401` + `{"error":"E_TOKEN_EXPIRED"}` 且不吐任何清单字段与文件字节，正常请求不受影响 | TC-B1-04 | 落点: `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-16 | `GET /sync/file` 命中区间回 `206` + `Content-Range: bytes a-b/size`，`Content-Length` = 区间长度，头与 `?token=` 两种凭据等价 | TC-B1-06 | 落点: `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-17 | 无 `Range` 回 `200` + `Accept-Ranges: bytes` + `Content-Length`（不带 `Content-Range`）；越界回 `416` + `bytes */size` 且体长 0 | TC-B1-07、TC-B1-08 | 落点: `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-18 | 非法 `Range` 头（`bytes=abc`）按「无 `Range`」处理回 `200`（沿用 `server/file-range.ts:12` 的既有口径，写死不再两解） | TC-B1-08 | 落点: `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-19 | 请求路径 `resolve` 后必须仍在 `resource` 根内：`../`、绝对路径、URL 编码穿越一律 `403`（与未鉴权 `401` 区分），正常读仍 200 | TC-B1-09 | 落点: `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-20 | `PUT /sync/file` 按 `offset` 追加写 `.part` 并回 `{written}`（累计已落盘字节），正式路径此时不存在 | TC-B2-01 | 落点: `apps/pc/src/main/sync/upload.ts`（待建） |
| S-21 | 同一 `offset` 重复发只追加一次；`offset=0` 回退时回 `409 E_OFFSET`（不截断、不静默丢弃） | TC-B2-04 | 落点: `apps/pc/src/main/sync/upload.ts`（待建） |
| S-22 | `offset` 与 `.part` 现有长度不符回 `409` + `E_OFFSET` + `actualLength`，不写盘、不截断 | TC-B2-03 | 落点: `apps/pc/src/main/sync/upload.ts`（待建） |
| S-23 | 拒收检查发生在创建 `.part` 之前：命中回 `409` + `E_REJECTED`，`resource` 下 `*.part` 数量不变、`rejected_at` 不被刷新 | TC-B2-11 | 落点: `apps/pc/src/main/sync/upload.ts`（待建）+ `apps/pc/src/main/sync/rejected.ts`（待建） |
| S-24 | 传输并发用信号量限制 2 条，同一 `path` 再加一把互斥：第二条串行等前一条结束，不出现两个写入器同写一个 `.part` | TC-B2-02 | 落点: `apps/pc/src/main/sync/upload.ts`（待建） |
| S-25 | `commit` 复核 `.part` 整文件 hash，一致则 `fsync` + 原子改名 + 删 `.part`，回 `200`，正式文件字节与 `.part` 逐字节相同 | TC-B2-05 | 落点: `apps/pc/src/main/sync/commit.ts`（待建） |
| S-26 | hash 不一致回 `422` + `E_HASH_MISMATCH`，删 `.part`、正式文件 `Length`/`LastWriteTime`/hash 全部不变 | TC-B2-06 | 落点: `apps/pc/src/main/sync/commit.ts`（待建） |
| S-27 | 上传窗口内正式文件不变（只动 `.part`）；`.part` 满 7 天清理，清理前后 manifest 都不含该路径 | TC-B2-07 | 落点: `apps/pc/src/main/sync/upload.ts`（待建） |
| S-28 | 无 `.part` 时：正式文件 hash 与请求一致回 `200`（幂等，不动文件）；正式文件不存在回 `404` + `E_PATH_NOT_FOUND`（`reason:no_part`）；已有正式文件遇错 hash 只回 422、不删旧文件 | TC-B2-08 | 落点: `apps/pc/src/main/sync/commit.ts`（待建） |
| S-29 | 对账把 `media/` 行标 `missing` 时调同步服务：`originDeviceId` 非空则写 `sync_rejected`（`rejected_at` UTC 毫秒、`size_bytes>0`、`resolved_at` 为 NULL），同时写一条 `sync_deletion` | TC-B2-09 | 落点: `apps/pc/src/main/library/reconcile.ts`（已存在，改）+ `apps/pc/src/main/sync/rejected.ts`（待建） |
| S-30 | `DELETE /sync/rejected?path=` 回 `200` 并写 `resolved_at`；之后同路径 `PUT` 与 `commit` 均回 `200` | TC-B2-10 | 落点: `apps/pc/src/main/sync/rejected.ts`（待建）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-31 | 解除只写 `resolved_at` 不删行；再次删除刷新 `rejected_at` 并把 `resolved_at` 归 NULL；`resolved_at` 非空满 30 天清理、未解除永不清理 | TC-B2-12 | 落点: `apps/pc/src/main/sync/rejected.ts`（待建） |
| S-32 | 删除事件在对账标 `missing` 之后写：`path`/`deleted_at`/`device_id`/`origin_device_id`/`size_bytes` 五字段齐；不触发对账就不写；`origin_device_id` 对 PC 自己放入的文件为 NULL | TC-B2-13 | 落点: `apps/pc/src/main/library/reconcile.ts`（已存在，改）+ `apps/pc/src/main/sync/deletions.ts`（待建） |
| S-33 | `GET /sync/deletions?since=` 是开区间、按 `deleted_at` 升序、重复拉取逐字节相同、`since` 为未来时间回空数组 + 200 | TC-B2-14 | 落点: `apps/pc/src/main/sync/deletions.ts`（待建）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-34 | 对账只扫 `media/%`：`config/`、`ipinfo/` 的删除一条事件都不写（走分片重建、`dataVersion+1`），也不写拒收 | TC-B2-15 | 落点: `apps/pc/src/main/sync/deletions.ts`（待建） |
| S-35 | 删除事件保留期按 30 天判：29 天的在、30 天 + 1 秒的清；清理不碰 `sync_rejected` 未解除的行，清理条数进日志 | TC-B2-16 | 落点: `apps/pc/src/main/sync/deletions.ts`（待建） |
| S-36 | `exclude.json` 按 `path` 条目级合并：`updatedAt` 晚者胜、同时间 `excluded` 优先、`scope` 恒 `phone`，其它路径条目原样不动 | TC-B2-17 | 落点: `apps/pc/src/main/sync/exclude.ts`（待建） |
| S-37 | PC 不写手机排除清单：删除、拒收、解除三个动作都不改 `exclude.json` 的条目数与文件字节 | TC-B2-18 | 落点: `apps/pc/src/main/sync/exclude.ts`（待建） |
| S-38 | `mergeByUpdatedAt` 在对端与本机时间差绝对值大于 2 分钟（严格大于）时用接收时间做比较时间，替换写一条含 `skew` 的日志；差值恰 2 分钟不替换 | TC-B2-19 | 落点: `apps/pc/src/main/sync/exclude.ts`（待建） |
| S-39 | 进度按 `ipId` 合并、计数取大、同时间 `excluded` 优先；落 `%USERPROFILE%\.video-keeper\sync-progress.json`（原子写），不写 `library.db`、不入三表 | TC-B2-20 | 落点: `apps/pc/src/main/sync/exclude.ts`（待建） |
| S-40 | 状态机六态用显式迁移表驱动；`connecting` 只允许 `cancel`，`running` 允许 `pause`/`cancel`，`paused` 允许 `resume`/`cancel`，三终态后任何命令不改 `state` | TC-B3-01 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncState.kt`（待建） |
| S-41 | 非法迁移（终态后发命令、`paused` 直接进阶段）一律被忽略且不留半条 `sync_resume` | TC-B3-03 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncState.kt`（待建） |
| S-42 | 阶段进入顺序严格为 `precheck → deletions → down(config) → down(ipinfo) → down(media) → localCheck → up → finish`，由单一阶段表驱动而非散落 `when` | TC-B3-02 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-43 | 空基线 + 无本地待上行内容时跳过阶段 2 并写 `direction=downOnly`、`phase_count=1`；有本地新增时 `direction=both`、`phase_count=2` | TC-B3-02 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-44 | 任务锁在服务内：`running` 时 `start` 直接忽略（不排队、不并发），`sync_task` 只保留最近 20 条 | TC-B3-04 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-45 | `Diff.decide(local, remote)` 纯函数四步短路：只在 A → 传；大小不同直接传；大小同 mtime 不同才请求 hash；三者全同 `skipped` 且 hash 请求次数 0 | TC-B3-05 | 落点: `apps/android/app/src/main/java/com/keeper/sync/Diff.kt`（待建） |
| S-46 | 基线在「回执通过 → 置 `synced`」同一事务里按文件写（`hash`/`size_bytes`/`mtime`/`synced_at` 齐），失败文件不写新基线也不写半条 | TC-B3-06 | 落点: `apps/android/app/src/main/java/com/keeper/sync/db/SyncDao.kt`（待建）+ `.../sync/SyncEngine.kt`（待建） |
| S-47 | `deleteLocal` 删文件后移基线；PC 删掉我上传的文件不移基线，只标 `pcMissing` 并写 `kind=pcDeleted` 的 `pending` 条目，不产生 `forked` | TC-B3-07 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-48 | `pending` 状态路径的 `down`/`up` 次数恒为 0，其它路径照常传；条目 `resolved` 后重新参与差异 | TC-B3-08 | 落点: `apps/android/app/src/main/java/com/keeper/sync/Diff.kt`（待建） |
| S-49 | 传输中抛出网络错转 `paused`，把「已 `fsync` 的整块字节」写 `sync_resume`（`task_id`/`path`/`direction=down`/`offset_bytes`），未完成文件不提交基线 | TC-B3-09 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建）+ `.../sync/db/SyncResumeEntity.kt`（待建） |
| S-50 | `resume` 把断点值直接塞进第一次 `Range` 起点 / `PUT offset`，不从 0；完成后清该任务断点 | TC-B3-10 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-51 | 收到 `409 E_OFFSET` 时用 `actualLength` 覆盖本地断点并只补差额，不整文件重传；仅 `E_HASH_MISMATCH` 才允许整文件重传一次 | TC-B3-11 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-52 | `sync_resume` 主键 `(task_id, path, direction)`，`direction` 只有 `down` / `up`，同文件双向各一条互不覆盖 | TC-B3-12 | 落点: `apps/android/app/src/main/java/com/keeper/sync/db/SyncResumeEntity.kt`（待建） |
| S-53 | 断点满 7 天清理；过期后从 0 起传，PC 回 `E_OFFSET` 时按实际长度对齐 | TC-B3-13 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-54 | `Merge` 三级短路（`dataVersion` → `updatedAt` → `hash`），低版本只收不发、不向 PC 写回、不报错也不进失败列表 | TC-B3-14、TC-B3-15 | 落点: `apps/android/app/src/main/java/com/keeper/sync/Merge.kt`（待建） |
| S-55 | 同版本同时间不同 hash → 两份都留、记 `forked`、发一次 `onConflict`，不产生 `.conflict-*` 文件，且不阻塞其它文件 | TC-B3-16 | 落点: `apps/android/app/src/main/java/com/keeper/sync/Merge.kt`（待建） |
| S-56 | 不提供选基线入口：UI 包内 `resolveConflict`/`selectBaseline`/`chooseBaseline` 命中 0；命令存在时返回「v1 未开放」；`forked` 只经诊断抽屉导出 | TC-B3-17 | 落点: `apps/android/app/src/main/java/com/keeper/sync/Merge.kt`（待建） |
| S-57 | `resolvePending(path,'delete')` = 删文件 + 写 `source=pc`/`scope=phone`/`state=excluded` 排除 + 移基线；`'reupload'` = 调 `DELETE /sync/rejected?path=<path>` + 清 `pcMissing` + 条目 `resolved`，原件不删 | TC-B3-18 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-58 | `'keep'` 与 `'keepNoUpload'` 都只写 `source=pc` 排除：文件在、`keep` 不动基线、`keepNoUpload` 不发 `DELETE` | TC-B3-19 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-59 | 未处理条目恒为 `state=pending`、`choice=NULL`，推 30 天也不超时、不进 `failureList`、不计入 `failed`，其余路径基线照常增长 | TC-B3-20 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-60 | 阶段 0.5/1 自动了结：拒收清单已无该路径 → 按「重新上传」并移除条目；manifest 又出现同路径 → `pcDeleted` 条目失效且不留 `source=pc` 排除 | TC-B3-21 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-61 | `'pushBack'` 不删文件、不移基线、不写排除，下轮进上行完成 `PUT`+`commit` 后把基线更新为新 hash | TC-B3-22 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-62 | `mergeSummary` 四字段齐且为数字；`accepted` 可拆成「新增 + 更新」且两者之和 = `accepted`；失败数 = `failureList.length` | TC-B3-23 | 落点: `apps/android/app/src/main/java/com/keeper/sync/Merge.kt`（待建）+ `.../sync/SyncEngine.kt`（待建） |
| S-63 | `conflict` / `keptLocal` 单列：只有 1 条分叉时 `accepted=0`、`skipped=0`、`conflict=1`；只有 1 条保留本地时 `keptLocal=1` 其余为 0 | TC-B3-24 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建） |
| S-64 | 收尾清本任务断点、把 `sync_meta.deletedCursor` 前移到本次最大 `deletedAt`、`notify` 包 try/catch 且只调一次（失败不改 `state`、不进失败列表） | TC-B3-25 | 落点: `apps/android/app/src/main/java/com/keeper/sync/SyncEngine.kt`（待建）+ `apps/pc/src/main/server/routes/sync.ts`（待建） |
| S-65 | 同步页三区按预览落：状态卡五项、设备表五列且按「在线 → 暂停 → 失联」再按最后在线倒序、拒收区五列 | TC-B4-01 | 落点: `apps/pc/src/renderer/pages/sync/index.html`（待建）+ `apps/pc/src/renderer/pages/sync/sync.js`（待建） |
| S-66 | 全页不出现百分比进度与「开始同步 / 立即同步」，拒收区无批量控件，解除无二次确认且成功后 Toast 含「手机下次同步会重新上传」 | TC-B4-02 | 落点: `apps/pc/src/renderer/pages/sync/sync.js`（待建） |
| S-67 | 未登录或会话过期整页 `gate` + danger 提示，DOM 里不渲染设备表与拒收区，不闪真实设备名与路径 | TC-B4-03 | 落点: `apps/pc/src/renderer/pages/sync/sync.js`（待建） |
| S-68 | 拒收区默认折叠 5 行并给「查看全部」；已解除行保留可辨标记且不可再解除；列表历史非空时不显示空态 | TC-B4-04 | 落点: `apps/pc/src/renderer/pages/sync/sync.js`（待建） |
| S-69 | 同步中心顶部连接态三态；进度区标「阶段 1/2 · 下行」「阶段 2/2 · 上行」，数字按字节、切阶段重新计时不相加、只有一条进度条 | TC-B4-05 | 落点: `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建） |
| S-70 | UI 包内对六表写操作命中 0；卡/页/通知栏/导航图标订阅同一份快照；不插值、不自算 `remainingMs` | TC-B4-06 | 落点: `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建）+ `.../sync/SyncState.kt`（待建） |
| S-71 | 失败列表每条「文件名 + 原因 + 重试」、一键全部重试只重失败项、清除记录走普通 confirm；摘要保留到下次同步，失败 0 只显示「同步完成」+ 成功 toast，有失败给错误 toast | TC-B4-07 | 落点: `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建） |
| S-72 | 计数行六项，冲突与保留本地为 0 时不出现；非同步列表四要素齐；恢复同步走普通 confirm 并写明重新拉取与占用，失败留在列表并入失败列表 | TC-B4-08 | 落点: `apps/android/app/src/main/java/com/keeper/ui/sync/SyncCenterScreen.kt`（待建） |

## 3 技术方案

### 3.1 接口

**HTTP（主进程 Fastify，P4 新增 `routes/sync.ts`，由 `routes/index.ts` 注册）**

| 方法 路径 | 入参 | 返回 | 失败 |
|---|---|---|---|
| `GET /sync/manifest` | `includeHash?` | `{files:[{path,size,mtime,dataVersion,hash?}],dataVersion}` | 401 `E_TOKEN_EXPIRED`；409 `E_NO_RESOURCE` |
| `GET /sync/file` | `path`、`token?`、`Range` 头 | 200 全量 / 206 区间 | 401；403 穿越；404；416 越界 |
| `PUT /sync/file` | `path`、`offset`、body 字节流 | `{path,written}` | 409 `E_REJECTED`（先查）；409 `E_OFFSET` + `actualLength`；507 `E_SPACE` |
| `POST /sync/commit` | `{path, hash}` | `{path,size,hash,unchanged?}` | 422 `E_HASH_MISMATCH`；404 `E_PATH_NOT_FOUND`（`reason:no_part`） |
| `GET /sync/deletions` | `since` | `[{path,deletedAt,deviceId,originDeviceId,sizeBytes}]` | 401 |
| `POST /sync/progress` | `{items:[{ipId,positionMs,count,updatedAt}]}` | `{merged}` | 401；400 条目缺字段 |
| `POST /sync/notify` | `{taskId,state,summary}` | `{ok:true}` | 401；转壳层通知失败也回 200（best-effort） |
| `POST /sync/exclude` | `{path,sizeBytes,deletedAt,source,scope,state,updatedAt}` | `{entry}` | 401；400 字段非法 |
| `GET /sync/rejected` | — | `[{path,rejectedAt,sizeBytes,originDeviceId,resolvedAt}]` | 401 |
| `DELETE /sync/rejected` | `path` | `{ok:true}` | 401；404 无该行 |
| `POST /sync/offer` | — | **v1 不实现**：不注册路由，请求落 Fastify 默认 404 | — |

凭据：除 `GET /sync/file` 额外接受 `?token=`（复用 `guard.ts:7` 的 `readToken`）外，其余只认 `x-keeper-token` 头；鉴权失败常量在 `routes/sync.ts` 内定义 `SYNC_UNAUTHORIZED = { error: 'E_TOKEN_EXPIRED' }`，**不复用** `guard.ts:25` 的 `UNAUTHORIZED`（其值为 `E_NOT_LOGGED_IN`，P3 端点行为保持不变）。

**模块函数（PC 主进程内，签名级）**

```ts
// sync/hash.ts
export const HASH_ALGO = 'sha256'
export const CHUNK_SIZE = 512 * 1024
export function hashFile(absPath: string): Promise<string>              // 64 位小写 hex
export function* chunks(sizeBytes: number): Generator<{ start: number; end: number }>
export function pruneHashCache(db: DatabaseSync, resourceRoot: string): number

// sync/manifest.ts
export function listManifest(deps: SyncDeps, opts: { includeHash: boolean }): Promise<ManifestPage>
export function readDataVersion(resourceRoot: string): number            // 读 ipinfo/data/meta.json

// sync/upload.ts
export function appendChunk(deps: SyncDeps, rel: string, offset: number, body: AsyncIterable<Buffer>):
  Promise<{ written: number }>                                          // 拒收 → E_REJECTED；错位 → E_OFFSET(+actualLength)
export function partPath(resourceRoot: string, rel: string): string
export function pruneParts(deps: SyncDeps, now: number): number          // 7 天

// sync/commit.ts
export function commitUpload(deps: SyncDeps, rel: string, expectedHash: string):
  Promise<{ path: string; size: number; hash: string; unchanged?: true }>

// sync/deletions.ts
export function recordDeletion(deps: SyncDeps, e: { rel: string; sizeBytes: number; originDeviceId: string | null }): void
export function listDeletions(db: DatabaseSync, since: number): DeletionRow[]
export function pruneDeletions(db: DatabaseSync, now: number): number    // 30 天

// sync/rejected.ts
export function isRejected(db: DatabaseSync, rel: string): boolean
export function rejectPath(deps: SyncDeps, e: { rel: string; sizeBytes: number; originDeviceId: string }): void
export function resolveRejected(db: DatabaseSync, rel: string, now: number): boolean
export function listRejected(db: DatabaseSync): RejectedRow[]
export function pruneResolved(db: DatabaseSync, now: number): number     // 30 天

// sync/exclude.ts
export function mergeByUpdatedAt<T extends { updatedAt: number }>(local: T | null, incoming: T, receivedAt: number): T
export function mergeExclude(deps: SyncDeps, entry: ExcludeEntry): ExcludeEntry     // 写 resource/config/exclude.json
export function mergeProgress(deps: SyncDeps, items: ProgressItem[]): number        // 写 sync-progress.json

// server/routes/sync.ts
export function registerSync(app: FastifyInstance, deps: SyncRouteDeps): void       // 注册时跑一次启动清理
```

启动清理与定时：`registerSync()` 内先跑 `pruneHashCache` / `pruneParts` / `pruneDeletions` / `pruneResolved`，再挂 1 小时定时（`Clock` 可注入，单测里手动触发）。

**Android 同步内核（Kotlin，签名级）**

```kotlin
// sync/SyncState.kt
enum class SyncState { CONNECTING, RUNNING, PAUSED, FAILED, DONE, CANCELED }
enum class SyncCommand { START, CONNECTED, PAUSE, RESUME, CANCEL, FAIL }
fun transition(from: SyncState, cmd: SyncCommand): SyncState?   // 非法迁移返回 null

// sync/Diff.kt
sealed interface Decision { data class Down(val needHash: Boolean) : Decision; data class Up(val needHash: Boolean) : Decision; object Skip : Decision }
fun decide(local: LocalStat?, remote: ManifestItem?, hashOf: (String) -> String?): Decision

// sync/Merge.kt
data class MergeResult(val accept: Boolean, val keptLocal: Boolean, val forked: Boolean)
fun merge(local: ShardMeta, remote: ShardMeta, byteEqual: (String, String) -> Boolean): MergeResult
data class MergeSummary(val accepted: Int, val keptLocal: Int, val conflict: Int, val skipped: Int)

// sync/SyncEngine.kt
class SyncEngine(deps: SyncDeps) {
  fun start(origin: String, requestedBy: String?)
  fun pause(reason: String); fun resume(); fun cancel(); fun retryFailed()
  fun resolvePending(path: String, choice: PendingChoice)
  fun snapshot(): SyncSnapshot            // 唯一状态源；UI/通知栏/卡片都读它
}
enum class PendingChoice { DELETE, KEEP, PUSH_BACK, REUPLOAD, KEEP_NO_UPLOAD }
```

### 3.2 数据

**`sync.db` 迁移与表**（Q-6 落地）

| 项 | 值 |
|---|---|
| 迁移链 | `apps/pc/src/main/db/migrations/sync.ts`：`target: 2`，`steps[1]` 沿用 `BASE_META`（只建 `meta`），`steps[2]` 建三张业务表 |
| 版本表 | 沿用 P1 的 `meta`（`key TEXT PRIMARY KEY, value TEXT NOT NULL`）；设计稿里的 `sync_meta` 是**逻辑名**，不另建物理表 |
| `meta` 键 | `hashAlgo`（值 `sha256`）、`schemaVersion`、`lastCleanupAt`、`lastDeletionCleanupAt`、`origin:<相对路径>`（手机上传过的路径才写） |

```sql
-- steps[2]：三张业务表（照 servcies/pc/sync/index.md:271-306 逐列，不建外键）
CREATE TABLE IF NOT EXISTS sync_deletion (
  id TEXT PRIMARY KEY, path TEXT NOT NULL, deleted_at INTEGER NOT NULL,
  device_id TEXT NOT NULL, origin_device_id TEXT, size_bytes INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_del_time ON sync_deletion(deleted_at);
CREATE TABLE IF NOT EXISTS sync_rejected (
  path TEXT PRIMARY KEY, rejected_at INTEGER NOT NULL, size_bytes INTEGER NOT NULL,
  origin_device_id TEXT, resolved_at INTEGER
);
CREATE TABLE IF NOT EXISTS sync_hashcache (
  path TEXT PRIMARY KEY, size_bytes INTEGER NOT NULL, mtime INTEGER NOT NULL,
  hash TEXT NOT NULL, computed_at INTEGER NOT NULL
);
```

- 三表互不关联，`path` 是唯一自然键；`sync_deletion.id` 取 `crypto.randomUUID()`。
- `origin_device_id` 落在 `sync_deletion` 与 `sync_rejected` 两表（DDL 已含该列，可空）；PC 自己放进 `resource` 的文件为 `NULL`，手机上传的写上传方 `deviceId`。
- 来源还要「按路径」记住才能在删文件时填进表：用 `meta` 的 `origin:<相对路径>` 键（只记手机上传过的路径，PC 自建的不写），`reconcile` 标 `missing` 时读它。
- TC-B2-09 步骤 1 里查 `sync_hashcache` 的那条断言，实现期按「拒收/删除两表各取 `origin_device_id`」改写；这是 testcase 的表述偏差，不改列集。
- `hashAlgo` 的写入时机：B0 的迁移后首次启动写一次；读取方是 `sync/hash.ts`，值不为 `sha256` 时按 `E_INTERNAL` 拒绝服务（不做多算法兼容）。

**`.part` 目录**：`resource/.part/<相对路径父目录>/<文件名>.part`（镜像白名单路径）。该目录不在 `media/` 扫描范围、不进 manifest、不参与对账；`pruneParts` 按 mtime 满 7 天删除。

**删除事件的产生路径**（问题项 6 的裁决落点，顺序固定）

1. `reconcile()` 每小时跑，`SELECT id, path, state, size_bytes FROM library_file WHERE path LIKE 'media/%'`；
2. 磁盘缺失且当前 `state != 'missing'` 的行：先 `UPDATE … SET state='missing'`，再回调 `onMissing({ rel, sizeBytes, originDeviceId })`（`originDeviceId` 从 `meta` 的键读）；
3. 回调内：先写一条 `sync_rejected`（`originDeviceId` 非空才写），再写一条 `sync_deletion`（`device_id` = 本机 `deviceId`）；
4. 整段在一个事务里，失败整批 `ROLLBACK` 并由下一次对账重试（事件只增不改，重试不会写重：以 `(path, deleted_at)` 之外用「行已 `missing` 则跳过」天然去重）；
5. `config/`、`ipinfo/` 的删除不进这条路径（查询里就限定 `media/%`），走分片重建 + `dataVersion+1`。

**排除与进度**

| 数据 | 位置 | 合并口径 |
|---|---|---|
| 排除清单 | `resource/config/exclude.json`（白名单目录，随下行发给手机） | 按 `path` 条目级合并，`updatedAt` 晚者胜，同时间 `excluded` 优先，`scope` 恒 `phone` |
| 播放进度 | `%USERPROFILE%\.video-keeper\sync-progress.json`（PC 本地，不入库、不参与同步） | 按 `ipId` 条目级合并，`positionMs` 晚者胜，`count` 取大 |

时间偏差：`|incoming.updatedAt - now| > 120_000` 时把该条目的比较时间替换为 `now`（`Clock` 注入），替换写一条 `warn('skew', ...)`。

**Android Room 六表**（`.../sync/db/`，表名与设计稿一致）

| 实体文件 | 表 | 关键列 / 主键 |
|---|---|---|
| `SyncTaskEntity.kt` | `sync_task` | `id` PK、`state`、`phase`、`phase_count`、`direction`（`both`/`downOnly`/`upOnly`）、`done_bytes`、`total_bytes`、`current_file`、`failed_count`、`origin`、`requested_by`、`started_at`、`finished_at`；`idx_task_started`，只留最近 20 条 |
| `SyncBaselineEntity.kt` | `sync_baseline` | `path` PK、`hash`、`size_bytes`、`mtime`、`synced_at` |
| `SyncResumeEntity.kt` | `sync_resume` | 主键 `(task_id, path, direction)`、`offset_bytes`、`updated_at`；`idx_resume_task` |
| `SyncExcludeEntity.kt` | `sync_exclude` | `path` PK、`size_bytes`、`deleted_at`、`source`（`phone`/`pc`）、`scope` 默认 `phone`、`state`（`excluded`/`restored`）、`updated_at` |
| `SyncPendingEntity.kt` | `sync_pending` | `path` PK、`kind`（`pcDeleted`/`uploadRejected`）、`size_bytes`、`event_at`、`state` 默认 `pending`、`choice`、`resolved_at`；`idx_pending_state` |
| `SyncMetaEntity.kt` | `sync_meta` | `key` PK、`value`；键含 `schemaVersion`、`lastCleanupAt`、`deletedCursor` |

`SyncDao.kt` 收口六表的读写：任务增改查与裁剪、基线 upsert/删、断点 upsert/按任务删、排除 upsert、待确认 upsert/删、meta get/put。UI 只调 `snapshot()` 与命令，不直接调 DAO 的写方法（R-70 / TC-B4-06）。

### 3.3 失败面

| 面 | 触发 | 行为 |
|---|---|---|
| 输入非法 | `path` 非白名单 / `resource` 外 / URL 编码穿越 | 403，记 warn，不回绝对路径；与 401 不同码 |
| 输入非法 | `offset` 为负、非整数，或与 `.part` 长度不符 | 409 + `E_OFFSET` + `actualLength`，不写盘不截断 |
| 输入非法 | `commit` 的 `hash` 不是 64 位 hex | 400 `E_HASH_MISMATCH` 语义前置：按 422 回，不触碰文件 |
| 输入非法 | `commit` 无 `.part` 且正式文件不存在 | 404 `E_PATH_NOT_FOUND`（`reason:no_part`）；正式文件 hash 恰好相等则 200 幂等 |
| 输入非法 | `exclude` / `progress` 条目缺 `path`/`ipId`/`updatedAt` | 400 并指明字段，整批不落 |
| 输入非法 | 非法 `Range` 头 | 按无 `Range` 回 200（HTTP 惯例），不报 5xx |
| 依赖缺失 | 未设置 `resource` | 409 `E_NO_RESOURCE`，manifest 与上传都拒绝，页面走引导 |
| 依赖缺失 | `ipinfo/data/meta.json` 不存在 | `dataVersion=0` 并记 warn，manifest 照常给文件清单（手机按文件粒度比对） |
| 依赖缺失 | 磁盘不足 / 目录只读 | 507 `E_SPACE` / 403 `E_READONLY`，不写半成品，`.part` 不增长 |
| 依赖缺失 | 手机侧 PC 不可达 | 转 `paused`（可恢复）而非 `failed`；`failed` 只用于「服务在但拒绝」（4xx） |
| 并发 | 两条以上上传连接 | 信号量限 2，多余请求在事件循环里排队；同一 `path` 再串行，`*.part` 长度 = 各段之和 |
| 并发 | 上传与对账同时命中同一路径 | 对账只写事件表、不删 `.part`；上传只动 `.part`，两者目标文件不同，靠事务隔离 |
| 并发 | Android 已有任务时再 `start` | 直接忽略，不排队、不建行；终态后才允许新任务 |
| 回滚 | 迁移中途失败 | 事务 `ROLLBACK` 并用 `backup/sync.db-v1-*.db` 恢复，库降为只读并提示升级；`sync.db` 可整库删重建（只丢缓存与事件） |
| 回滚 | `commit` 改名失败 | 保留 `.part`、正式文件不动，回 500 `E_INTERNAL`，手机重试一次 |
| 回滚 | Android 任务失败 | 已回执的文件保留基线与 `synced`，失败项进 `failureList`，旧文件不删；断点保留供 `resume` |
| 回滚 | 分片重建失败 | 保留旧分片与旧 `dataVersion`，下次再试（P3 既有行为，本轮不改） |

## 4 验收判据

| 批次 | 命令 | 期望 |
|---|---|---|
| B0 | `pnpm --filter @keeper/pc test`（含 `TC-B0-*`） | 全绿，`$LASTEXITCODE = 0` |
| B0 | `node -e "…PRAGMA user_version / sqlite_master…"` 打 `sync.db` | `2`；表集合含 `sync_deletion`、`sync_rejected`、`sync_hashcache`、`meta` |
| B0 | 同一命令把库换成 `library.db`，查 `sync_%` | 命中 0 张表 |
| B0 | `node -e "…Object.keys(require('./packages/protocol/src/errors.json')).length…"` | `19`，且含三个新码、不含 `E_SYNC_BUSY` / `E_SYNC_REJECTED` |
| B0 | 先 `pnpm gen` 并提交生成物，再复跑 `pnpm gen; git status --porcelain` | 复跑后输出为空（生成稳定，无 diff） |
| B1 | `pnpm --filter @keeper/pc test`（含 `TC-B1-*`） | 全绿；打桩计数证明同一文件二次 manifest 只算 1 次 hash |
| B1 | `curl -s -D - -o NUL -H "Range: bytes=0-1023" "http://127.0.0.1:7311/sync/file?path=<样本>&token=$tk"` | 首行 `206`，`Content-Range: bytes 0-1023/<size>` |
| B1 | 同上把 `Range` 换成 `bytes=<size>-` / 去掉 `Range` / 去掉 `token` | `416` + `bytes */<size>` / `200` + `Accept-Ranges: bytes` / `401` |
| B2 | `pnpm --filter @keeper/pc test`（含 `TC-B2-*`） | 全绿；坏 hash 用例断言正式文件 hash 不变、`.part` 已删 |
| B2 | `curl -X PUT … "…/sync/file?path=media/video/new.mp4&offset=500"` | `409`，体含 `E_OFFSET` 与 `actualLength=3072`，`.part` 仍 3072 B |
| B2 | `curl -X DELETE -H "x-keeper-token: $tk" "…/sync/rejected?path=media/video/new.mp4"` 后再 `PUT` + `commit` | `200` / `200` / `200`，`resolved_at` 非空 |
| B2 | `node -e "…SELECT path,deleted_at,device_id,origin_device_id,size_bytes FROM sync_deletion…"` | 删 `media/` 文件并触发对账后恰好 +1 行，五字段齐 |
| B3 | `$env:JAVA_HOME = "$env:USERPROFILE\.toolchain\jdk-17"; cd apps\android; .\gradlew.bat test; $LASTEXITCODE` | `0`；报告含 `TC-B3-*` |
| B3 | Android 单测断言 | 阶段序列 = `precheck → deletions → down(config) → down(ipinfo) → down(media) → localCheck → up → finish`；首同步 `direction=downOnly` |
| B3 | Android 单测断言 | 第 3 个文件传输中抛错 → `paused` + `sync_resume.offset_bytes = 524288`；`resume` 首个 `Range` 起点 = 524288 |
| B4 | 人工对照 `docs/prds/20261220220000_Begin/ui/pc/pages/sync/preview.html` | 状态卡五项、设备表五列与排序、配对卡、拒收区五列逐区打勾；截图命名含 `TC-B4-01` |
| B4 | 人工对照 `docs/prds/20261220220000_Begin/ui/android/pages/syncCenter/preview.html` | 连接态三态、阶段标注、字节口径、单条进度条、计数 0 隐藏逐区打勾；截图命名含 `TC-B4-05` |
| B4 | `Select-String -Path .\apps\android\app\src\main\java\com\keeper\ui -Recurse -Pattern 'sync_task'` | UI 包内对六表写操作命中 0 |
| 交付 | `pnpm check` | 末行 `check 全部通过` |

### 4.1 check 使用点表（命令 / 节点 / 出处）

| 命令 | 节点 | 出处 |
|---|---|---|
| `pnpm --filter @keeper/pc test`，exit 0 | 每次提交 / 批出口 | 本 spec §4；testcase §0「PC 测试命令」 |
| `apps/android/gradlew.bat test`（`JAVA_HOME` 指 JDK 17），末行 0 | B3 出口 | 本 spec §4；testcase §0「Android 测试命令」 |
| `pnpm check`，末行 `check 全部通过` | 批出口 / 交付 | 仓库根 `package.json:7`「"check": "node tools/dev/src/check.mjs"」（五段：typecheck/gen-dirty/gen/gen-diff/test） |
| `curl -s -D - -o NUL -H "Range: …" "…/sync/file?…"`，首行 `206` / `416` / `200` 三态 | B1 出口 | PRD §5.2 V-3 |
| `node -e "…PRAGMA user_version + sqlite_master…"` 对 `sync.db` / `library.db` | B0 出口 | PRD §5.2 V-1；本 spec §1 裁决 1、2 |
| `node -e "…Object.keys(errors.json).length…"` → `19`；`pnpm gen` 提交后复跑 + `git status --porcelain` 空 | B0 出口 | PRD §5.2 V-1；本 spec §1 裁决 5 |
| `curl -X PUT "…/sync/file?path=…&offset=…"` 回 `409` + `E_OFFSET` + `actualLength` | B2 出口 | PRD §5.2 V-4 |
| 人工对照两份 `preview.html` + 截图按 TC ID 命名 | B4 出口 | PRD §5.2 V-15、V-16；testcase §5.3 |

> **应有档**（只读，机推）：本仓无 `check:signature` 与应有档机推脚本（与 P2/P3 同口径），本节三列由人工维护。

## 5 修订记录

| 日期 | 版本 | 改了什么 | 原因 / 来源 |
|---|---|---|---|
| 2026-12-23 | 初稿 | 建立 R 承接表（73 行）、S 条款表（72 行）、技术方案（接口 / 数据 / 失败面）、验收判据与 check 使用点表；逐条裁掉 testcase §6.3 的 10 条问题项 | PRD 草案（Q-1..Q-8）+ testcase 72 TC / 73 R |
