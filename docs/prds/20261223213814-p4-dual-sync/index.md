# P4 双端同步（PRD）

> **状态**：已定稿
> **定稿**：2026-12-24（用户确认 Q-1 至 Q-8）
> **创建**：2026-12-23 21:38:14
> **来源**：`docs/prds/roadmap.md` 第三节 P4 行（「双向增量、断点、拒收、通知」）；设计源 `docs/prds/20261220220000_Begin` 的 `servcies/pc/sync/index.md`、`servcies/android/sync/index.md`、`ui/pc/pages/sync/index.md`、`ui/android/pages/syncCenter/index.md`、`types/pc/pages.md`、`errors.md`、`architecture.md`
> **适用范围**：仓库 `d:\Seed\video-keeper`，`apps/pc`（同步服务、`sync.db` 三表、同步与设备页）、`apps/android`（同步内核、Room 六表、同步中心页）、`packages/protocol`（同步错误码）；不含抓取（P5）、Android 浏览与播放（P6）、设置与诊断包（P7）
> **回答目标**：P4 要做到「双向增量、断网续传、坏 hash 不动正式文件、拒收可解除」，需要哪些功能、按什么批次做、如何机判
> **不适用**：抓取与字幕（P5）、Android 首页/专辑/搜索/播放（P6）、存储管理列表与设置页（P6/P7）、安装与诊断包（P7）

---

## 0 结论摘要（已裁）

| 编号 | 议题 | 选项 | 裁定 | 影响面 / 备注 |
|---|---|---|---|---|
| Q-1 | Android 端本轮做到什么程度 | A：全套（同步内核 + Room 六表 + 同步中心页 + 存储管理/文件列表）<br>B：同步内核 + 同步中心页，**存储管理与文件列表留 P6** | 已裁：**B** | 出口三条（续传 / 坏 hash / 拒收）都不依赖文件列表；把它塞进 P4 会让 P4 变成一个含 P6 范围的巨型批次 |
| Q-2 | 两端 hash 算法取哪个 | A：PC BLAKE3（`@noble/hashes`）+ Android 系统 SHA-256 降级（设计现状）<br>B：两端统一 **SHA-256**，把 BLAKE3 当后置优化 | 已裁：**B** | A 要求两端都实现「同文件同算法」的协商与降级分支，还要在基线里记算法；B 一套算法、零依赖、`node:crypto` 与 `MessageDigest` 都有。代价是大文件 hash 慢一点，P4 阶段可接受 |
| Q-3 | 传输块大小 | A：4 MiB（BLAKE3 口径）<br>B：**512 KiB**（SHA-256 降级口径） | 已裁：**B** | 与 Q-2 选 B 后设计里「SHA-256 时块降到 512 KiB」的约束一致；块小一点也让断点粒度更细，续传损失更少 |
| Q-4 | 是否本轮做 mDNS 发现 | A：做（`bonjour-service` / `NsdManager`）<br>B：不做，用「上次绑定 IP:端口 + 手动填地址」 | 已裁：**B** | 发现只是便利；引入 `bonjour-service` 会带原生依赖与防火墙调试成本。出口判据不依赖发现，P7 的诊断页再补 |
| Q-5 | 通知面走哪条 | A：手机监听端口接 `POST /sync/offer`<br>B：**纯定时（设计里的方案 C）**，PC 不主动推 offer | 已裁：**B** | 设计 `pc/sync/index.md:148` 本身就把 C 定为第一版默认；B 让 P4 少一整个「手机 HTTP 服务 + 端口生命周期 + 退避」分支，正确性由定时与手动同步保证 |
| Q-6 | 删除事件与拒收表放哪 | A：落 `sync.db`：三张业务表（`sync_deletion` / `sync_rejected` / `sync_hashcache`）+ 沿用 P1 的 `meta` 作版本表，共四表<br>B：塞进 `library.db` | 已裁：**A** | P3 已裁「P3 不建删除事件表，事件由 P4 按 manifest 差异推导」；到 P4 该建了，且按 `pc/sync/index.md:269` 的分库口径落 `sync.db`，不污染资源库。版本表沿用 `meta` 与 P3 对 `user.db` 的处理一致 |
| Q-7 | Android 待确认的五类选择是否全做 | A：全做（`pcDeleted` 删/留/传回、`uploadRejected` 重传/保留不再上传）<br>B：只做「删除副本」与「重新上传」 | 已裁：**A** | 「拒收可解除」是 P4 出口之一，解除就是 `uploadRejected → 重新上传`；`pcDeleted` 的两条反向选择不做会让「保留副本」无路可走 |
| Q-8 | 分叉（`forked`）本轮做到哪 | A：只记录 + 诊断抽屉展示，不提供选基线<br>B：做选基线 UI | 已裁：**A** | 设计 `android/sync/index.md:148` 明确 v1 不提供选基线入口；多 PC 合并本就是 roadmap 的 v2 项 |

一句话结论：P4 交付「PC 同步服务十个端点（offer 不启用）+ `sync.db` 三业务表（版本表沿用 `meta`）+ Android 同步内核与同步中心页」，用 SHA-256 与 512 KiB 块，纯定时、无 mDNS、无 offer；分叉只留痕不裁决。

## 1 事实基线

### 1.1 PC 侧端点与鉴权

| 项 | 值 | 取数方式 |
|---|---|---|
| 端点全集 | `POST /sync/offer`（v1 不启用）、`GET /sync/manifest`、`GET /sync/file`、`PUT /sync/file`、`POST /sync/commit`、`GET /sync/deletions`、`POST /sync/progress`、`POST /sync/notify`、`POST /sync/exclude`、`GET /sync/rejected`、`DELETE /sync/rejected`；扣除 offer 后**实际实现 10 个** | `servcies/pc/sync/index.md:23-33` 端点表 |
| 鉴权 | 除 offer 预检外，其余端点都要求会话 token，缺失/过期/伪造一律 401 | `servcies/pc/sync/index.md:37`「其余端点都要求带会话 token；缺失、过期、伪造一律 401 + `E_TOKEN_EXPIRED`」 |
| 上行顺序 | 拒绝清单 → 新增媒体 → 排除清单 → 进度，由手机串行 | `servcies/pc/sync/index.md:38`「拉 `GET /sync/rejected` → 新增媒体…→ `POST /sync/exclude` → `POST /sync/progress`」 |
| 下行无回执 | PC 不记录「手机是否已同步」 | `servcies/pc/sync/index.md:39`「下行无回执」 |

### 1.2 传输、校验与拒收

| 项 | 值 | 取数方式 |
|---|---|---|
| 上传落盘 | `.part` + offset 校验，不符返回 `E_OFFSET` 与实际长度 | `servcies/pc/sync/index.md:225`「`offset` 与现有长度不符返回 `E_OFFSET`；命中拒绝清单返回 409 + `E_REJECTED`」 |
| 校验 | 对 `.part` 复核整文件 hash，不一致返回 `E_HASH_MISMATCH`，正式文件未动 | `servcies/pc/sync/index.md:227`「对 `.part` 复核整文件 hash；不一致返回 `E_HASH_MISMATCH`，正式文件一字未动」 |
| `.part` 保留 | 7 天未完成清理，不参与扫描与 manifest | `servcies/pc/sync/index.md:229`「上传中的 `.part` 7 天未完成清理」 |
| 删除事件字段 | `path` / `deletedAt` / `deviceId` / `originDeviceId` / `sizeBytes` | `servcies/pc/sync/index.md:237`「写删除事件：`path`、`deletedAt`、`deviceId`、`originDeviceId`、`sizeBytes`」 |
| 拒绝清单语义 | 只在 `media/` 白名单文件被删且 `originDeviceId` 非空时生成；解除后才允许再传 | `servcies/pc/sync/index.md:239`「删的是手机上传的文件（`originDeviceId` 非 `null`）→ 同路径写一条拒绝记录」 |
| 保留期 | 删除事件 30 天；拒收未解除永久拦截 | `servcies/pc/sync/index.md:242`「删除事件保留 30 天…拒绝清单未解除时永久拦截」 |
| 时间基准 | `updatedAt` / `deletedAt` 一律 UTC 毫秒；对端偏差超 2 分钟按接收时间入库 | `servcies/pc/sync/index.md:198`「写出的 `updatedAt` / `deletedAt` 一律 UTC 毫秒」 |

### 1.3 Android 侧阶段与差异

| 项 | 值 | 取数方式 |
|---|---|---|
| 阶段顺序 | 0 预检 → 0.5 删除事件 → 1 下行（config → ipinfo → media）→ 1.5 巡检 → 2 上行 → 3 收尾 | `servcies/android/sync/index.md:69-76` 阶段表 |
| 首同步 | 只下行，进度为空 | `servcies/android/sync/index.md:81`「**首同步 = 只下行**」 |
| 差异判定 | 只在 A → 传；都有 → 比大小 → 比 mtime → 比 hash | `servcies/android/sync/index.md:114`「判定：路径只在 A → 传；都有 → 比大小 → 比 mtime → 比 hash」 |
| 基线 | 按文件提交，删除文件时移除基线 | `servcies/android/sync/index.md:116-117`「基线**按文件提交**」「删除文件后**移除其基线**」 |
| 校验四道 | 分块清单 → 块级比对 → `fsync` 落盘 → 整文件 hash 回执 | `servcies/android/sync/index.md:120`「**校验四道**」 |
| 待确认 | `pcDeleted` / `uploadRejected`；未处理前该路径上下行都跳过 | `servcies/android/sync/index.md:166-170` 表与条目结构 |
| 分叉 | v1 只列 `forked` 记录，不提供选基线 | `servcies/android/sync/index.md:148`「v1 只在诊断抽屉列出 `forked` 记录」 |
| 表 | `sync_task` / `sync_baseline` / `sync_resume` / `sync_exclude` / `sync_pending` / `sync_meta` | `servcies/android/sync/index.md:279-346` 六表 DDL |

### 1.4 两个页面的硬约束

| 项 | 值 | 取数方式 |
|---|---|---|
| PC 不显示任务进度 | 同步由手机发起，PC 只给连接与授权 | `ui/pc/pages/sync/index.md:3`「它不显示手机侧任务进度，也不提供「开始同步」」 |
| PC 拒收区 | 路径 / 大小 / 来源手机 / 时间 / 解除；不批量解除 | `ui/pc/pages/sync/index.md:100-102` |
| Android 进度按字节 | 大文件不能让进度卡在 99% | `ui/android/pages/syncCenter/index.md:275`「进度条按**字节**算，不按文件个数」 |
| Android 单一状态源 | 卡、页面、通知栏、导航图标任一不一致按 bug 处理 | `ui/android/pages/syncCenter/index.md:339`「**状态只有一个源**」 |
| UI 不写库 | 六表只由服务写 | `ui/android/pages/syncCenter/index.md:334`「UI **不写** `sync_task` …」 |

### 1.5 仓库现状（P3 交付后）

| 项 | 值 | 取数方式 |
|---|---|---|
| `sync.db` 只有 `meta` | 迁移链 `SYNC_CHAIN` 的 `target=1`，只建 `meta` | `apps/pc/src/main/db/migrations/sync.ts:4`「target: 1」 |
| 已有 Range 端点 | `/api/media/file` 支持 206/416/200/401，凭据头或 `?token=` | `apps/pc/src/main/server/routes/media.ts:10`「export function registerMedia(」 |
| 已有会话校验 | `requireSession` + `hasActiveSession` | `apps/pc/src/main/server/routes/guard.ts:15`「export function requireSession(」 |
| 已有分片与版本 | `buildShards` 写 `ipinfo/data/library.json` + `meta.json`，内容哈希变才 `dataVersion+1` | `apps/pc/src/main/library/shards.ts:71`「export function buildShards(」 |
| Android 只有登录壳 | `apps/android` 有登录与会话存储，无同步/媒体库/Room | P2 交付范围；`apps/android/app/src/main/java/com/keeper/auth/SessionStore.kt` |
| 错误码 | 现有 **18** 个键；`E_OFFSET` / `E_HASH_MISMATCH` / `E_REJECTED` 三个尚未建；另有 `E_SYNC_BUSY` / `E_SYNC_REJECTED` 与设计稿 `errors.md` 的 `E_REJECTED` 命名漂移，需一并收敛 | `packages/protocol/src/errors.json` 实名 18 键 |

### 1.6 上游一致性核对（两处要落 Q）

**冲突一：hash 算法两端不对称。** `servcies/pc/sync/index.md:134` 写 PC 用 BLAKE3、Android 退 SHA-256 且块降到 512 KiB；但基线表 `sync_baseline` 只有一个 `hash` 列，没有算法列。两端一旦各用一套，同一个文件会算出两个 hash，基线永远对不上。落 Q-2。

**冲突二：删除事件的产生方错位。** P3 已裁「P3 不建删除事件表，事件由 P4 按 manifest 差异推导」并回写了 `servcies/pc/library/index.md:87`；但 `servcies/pc/sync/index.md:236` 仍写「用户或外部程序删除了 `media/` 白名单文件…写删除事件」，语义是由监听/扫描发现删除。两者不矛盾，但**谁在什么时候写事件**要定死：本轮采用「资源库对账发现缺失 → 调同步服务写事件」，落 Q-6。

## 2 目标与非目标

**目标**

1. PC 同步服务十个端点全部可用（offer 不启用），鉴权与 P2 会话体系一致。
2. 下行：`manifest` 给白名单清单（路径 / 大小 / mtime / 按需 hash）+ 分片版本；`GET /sync/file` 复用 Range 语义支持续传。
3. 上行：`PUT /sync/file` 带 offset 写 `.part`，`POST /sync/commit` 复核整文件 hash 后原子改名；坏 hash 正式文件一字不动。
4. 拒收：删手机上传的文件 → 写拒收 → 上传被 409 挡 → 解除后放行；PC 页面可逐条解除。
5. 删除事件：源文件被删 → 写事件 → 手机按游标拉取 → 进待确认，不自动删。
6. 排除清单与播放进度按 `updatedAt` 条目级合并，时钟偏差超 2 分钟按接收时间。
7. Android 同步内核：六表、状态机、阶段顺序、差异、断点、基线、待确认；同步中心页只渲染快照。
8. 两端不把「收到 offer」当前置条件（本轮不实现 offer）。

**非目标**

- 不做 mDNS 发现、不做手机监听端口、不做 WebSocket（Q-4、Q-5）。
- 不做分叉选基线 UI（Q-8）。
- 不做 Android 存储管理/文件列表/首页浏览（P6）。
- 不做多 PC 合并与 `.conflict-*` 回传（v2）。
- 不做公网穿透与 TLS（P7 之前都不做）。

## 3 技术方案

### 3.1 方案 A：只做 PC 侧，Android 用脚本模拟

P4 交付 PC 的九端点 + `sync.db` 三表 + 同步与设备页，Android 侧用 Node 脚本扮演「手机」跑通上下行。
取舍是 PC 侧能早验收，但「断网续传」「待确认四选一」这两条只有真手机能验，会整体推迟到 P6。

### 3.2 方案 B：两端一起，Android 只做同步内核 + 同步中心（推荐）

P4 同时交付 PC 九端点与 Android 同步内核（Kotlin + Room 六表）与同步中心页；文件列表、存储管理、播放全部留 P6。
改动面是两者之和，但出口三条（续传 / 坏 hash / 拒收解除）能在真机上闭环，P6 只需在已有内核上加浏览与播放。

**推荐**：方案 B。理由：P4 的核心风险是「两端对同一份 manifest 的理解不一致」，脚本模拟只能证明协议自洽，证明不了实现自洽。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| PC 端点与流程图 | `servcies/pc/sync/index.md` 第二、二.二节 |
| 传输层选型与通知面 | `servcies/pc/sync/index.md` 第三节 |
| 删除事件与拒绝清单 | `servcies/pc/sync/index.md` 第六、七节 |
| `sync.db` 表结构 | `servcies/pc/sync/index.md` 第九节 |
| Android 阶段与差异 | `servcies/android/sync/index.md` 第三、四节 |
| Android merge 决策 | `servcies/android/sync/index.md` 第五节 |
| Android 待确认与排除 | `servcies/android/sync/index.md` 第六节 |
| Android 六表 | `servcies/android/sync/index.md` 第九节 |
| PC 同步页布局 | `ui/pc/pages/sync/index.md` 第二至六节 |
| Android 同步中心 | `ui/android/pages/syncCenter/index.md` 第四、五节 |

### 3.3 关键实现约束（不另立设计，只抄准则）

| 约束 | 依据 |
|---|---|
| 并发上限 2 条传输连接，同一文件只允许一条进行中传输 | `servcies/pc/sync/index.md:224`；`android/sync/index.md:83` |
| 上传期间不覆盖正式文件，`commit` 前只动 `.part` | `pc/sync/index.md:230` |
| 拒绝清单命中即 409，不落盘 | `pc/sync/index.md:225` |
| 删除事件只进待确认，不自动删 | `android/sync/index.md:166` |
| 待确认路径不参与差异 | `android/sync/index.md:119` |
| 排除清单 `scope` 恒为「手机」 | `android/sync/index.md:185` |
| 页面不做进度插值、不自己算剩余时间 | `syncCenter/index.md:336` |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | `sync.db` 迁到 v1（四表）、错误码扩列（`E_OFFSET` / `E_HASH_MISMATCH` / `E_REJECTED`）、hash 工具（SHA-256 + 512 KiB 分块） | `pnpm check` 全绿；`library.db` 不出现 `sync_*` 表；错误码可生成 | 删 `sync.db` 重建 |
| B1 | `manifest`、`GET /sync/file`（复用 Range）、hash 缓存 | 清单字段齐；同一文件二次请求不再算 hash | 关闭 `/sync/*` 路由 |
| B2 | `PUT /sync/file`、`POST /sync/commit`、拒收清单与解除、删除事件 | 坏 hash 正式文件未动；拒收 409 → 解除后 200 | 同上 |
| B3 | Android 同步内核（六表、状态机、阶段、差异、断点、基线、merge、待确认） | `gradlew test` 全绿；首同步只下行 | 关同步开关，回退到登录壳 |
| B4 | Android 同步中心页 + PC 同步与设备页 | 两份 preview 逐区对照通过 | 路由回退 |

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| F-P4-01 | `sync.db` 三业务表 + 沿用 `meta`（共四表），迁移链升到 v2 | V-1 | B0 |
| F-P4-02 | 错误码扩列（`E_OFFSET` / `E_HASH_MISMATCH` / `E_REJECTED`） | V-1 | B0 |
| F-P4-03 | SHA-256 分块 hash 与缓存（`path+size+mtime`） | V-2 | B0、B1 |
| F-P4-04 | `GET /sync/manifest` | V-2 | B1 |
| F-P4-05 | `GET /sync/file`（Range 206 / 416） | V-3 | B1 |
| F-P4-06 | `PUT /sync/file`（`.part` + offset + `E_OFFSET`） | V-4 | B2 |
| F-P4-07 | `POST /sync/commit`（坏 hash 不动正式文件） | V-5 | B2 |
| F-P4-08 | 拒收清单与解除（`E_REJECTED` 409 → `DELETE` 放行） | V-6 | B2 |
| F-P4-09 | 删除事件（游标拉取、30 天、`originDeviceId`） | V-7 | B2 |
| F-P4-10 | 排除清单与进度合并（`updatedAt` 晚者胜、2 分钟偏差） | V-8 | B2 |
| F-P4-11 | Android 状态机与阶段顺序 | V-9、V-10 | B3 |
| F-P4-12 | Android 差异判定与基线提交 | V-11 | B3 |
| F-P4-13 | Android 断点与续传（阶段独立） | V-12 | B3 |
| F-P4-14 | Android merge 与 `forked` 记录 | V-13 | B3 |
| F-P4-15 | Android 待确认四选一 | V-14 | B3 |
| F-P4-16 | PC 同步与设备页 | V-15 | B4 |
| F-P4-17 | Android 同步中心页 | V-16 | B4 |
| F-P4-18 | 完成后摘要与计数口径 | V-17 | B3 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | `sync.db` 四表与错误码到位 | `pnpm --filter @keeper/pc test` 用例 `TC-P4-B0-*` 全绿；单测断言 `sync.db` 有 `sync_deletion` / `sync_rejected` / `sync_hashcache` 与沿用的 `meta`，且 `library.db` 一张 `sync_*` 都没有；`errors.json` 含三个新码且 `pnpm gen` 无 diff |
| V-2 | manifest 字段齐、hash 缓存命中 | 单测：返回项含 `path` / `size` / `mtime` / `dataVersion`；同一文件二次请求打桩计数 = 1 |
| V-3 | Range 下载 206 / 416 | `curl -s -D - -o NUL -H "Range: bytes=0-1023" "…/sync/file?path=<样本>&token=<token>"` → `206` + `Content-Range`；越界 → `416` |
| V-4 | 上传断点与 offset 校验 | 单测：先传 1024 字节再传 offset=1024 通过；offset=500 返回 `E_OFFSET` 且带实际长度；`.part` 长度等于已落盘字节 |
| V-5 | 坏 hash 不动正式文件 | 单测：先写正式文件旧内容 → 传新内容但 commit 报错 hash → 正式文件字节不变、`.part` 被删、返回 `E_HASH_MISMATCH` |
| V-6 | 拒收拦截与解除 | 单测：删手机上传文件后 `PUT` 返回 409 `E_REJECTED`；`DELETE /sync/rejected?path=` 后同一请求 200 并可 commit |
| V-7 | 删除事件与保留期 | 单测：删源文件后 `sync_deletion` 增 1 行且 `origin_device_id` 符合；`GET /sync/deletions?since=0` 返回该行；超 30 天的行被清理 |
| V-8 | 排除与进度合并 | 单测：两条同路径条目 `updatedAt` 晚者胜；对端时间与本机差 > 2 分钟时按接收时间入库 |
| V-9 | Android 状态机与阶段顺序 | `apps/android/gradlew.bat test` 全绿；单测断言阶段序列 `precheck → deletions → down(config,ipinfo,media) → localCheck → up → finish`，非法迁移被拒 |
| V-10 | 首同步只下行 | Android 单测：空基线 + 无本地上行内容 → 阶段 2 跳过，`direction=downOnly` |
| V-11 | 差异四步与基线 | Android 单测：只在 A → 传；大小不同 → 传；大小同 mtime 不同 → 算 hash；hash 同 → 跳过；commit 成功才写基线，删文件移除基线 |
| V-12 | 断网续传 | 单测 + 人工：单测注入「第 3 个文件传输中抛网络错」→ 状态 `paused`、`sync_resume` 有该文件 offset；`resume` 后从 offset 续而非从 0。人工：真机拔 Wi-Fi 再恢复，PC 日志显示续传同一文件 |
| V-13 | merge 版本比较与 forked | Android 单测：`dataVersion` 高者胜；同版本比 `updatedAt`；同版本同时间不同 hash → 记 `forked` 且两份都留 |
| V-14 | 待确认五选一 | Android 单测：`pcDeleted` 选删除 → 文件删 + 写 `source=pc` 排除 + 移基线；选保留 → 只写排除，文件留且下次不再拉；选传回 → 不移基线且下轮进上行；`uploadRejected` 选重传 → 调 `DELETE /sync/rejected` 且清 `pcMissing`；选保留不再上传 → 不删文件、写 `source=pc` 排除 |
| V-15 | PC 同步页与预览同口径 | 人工对照 `docs/prds/20261220220000_Begin/ui/pc/pages/sync/preview.html`：状态卡五项、设备表五列、配对卡、拒收区、危险 confirm 文案 |
| V-16 | Android 同步中心与预览同口径 | 人工对照 `.../ui/android/pages/syncCenter/preview.html`：顶部连接态、进度区（阶段标注 + 字节）、计数行、失败列表、非同步列表、完成后摘要 |
| V-17 | 完成摘要口径 | Android 单测：`mergeSummary` 的 `accepted` 拆新增/更新、`skipped` 原样、`conflict` 与 `keptLocal` 单独、失败取 `failureList`，四项不混用 |

**出口判据（roadmap P4 行）**：V-12（断网续传）、V-5（坏 hash 不动正式文件）、V-6（拒收可解除）三条必须通过，其余可分批。

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| 两端 hash 不一致 | 一端 SHA-256、一端 BLAKE3 | Q-2 选 B 统一 SHA-256，基线只存一种 hash；算法名写进 `sync_meta` 便于以后升级 |
| 大文件传输把 UI 拖死 | 单文件 20 GB，进度条长时间不动 | 进度按字节 + 512 KiB 块，块级进度回写；`.part` 断点续传 |
| 断点与排除同时命中 | 用户排除后又有断点 | 排除优先：命中排除的路径直接跳过，断点行保留但不使用 |
| 待确认堆积 | 用户不处理，清单一直挂着 | 入口常驻 + 计数角标；不超时、不自动选；其余路径照常同步 |
| 时钟漂移导致旧数据胜出 | 手机与 PC 时间差 > 2 分钟 | 设计已定：偏差超 2 分钟按接收时间入库，单测覆盖 |
| Android 工作量失控 | Room + 状态机 + 页面一起上 | Q-1 选 B：存储管理与文件列表出 P4；同步中心只渲染快照 |
| 拒收解除后又被删 | 用户反复操作 | 解除只清拦截、不删记录；再次删除会重新写拒收 |

## 7 已裁结论与遗留

**已裁（继承 P1–P3）**

| 编号 | 结论 |
|---|---|
| — | monorepo + pnpm workspaces，Android 不进 workspace |
| — | 本地库 `node:sqlite`，零原生编译；Android 用 Room |
| — | 数据根 `%USERPROFILE%\.video-keeper\`，四库分文件 |
| — | 每库一份迁移链（P3 Q-3），`sync.db` 本轮从 1 升到 2 并建三张业务表（版本表沿用 `meta`） |
| — | P3 不建删除事件表；P4 起由 `sync.db` 承担（Q-6） |
| — | 渲染层无框架；Android 侧 Compose |
| Q-1 | Android 本轮只做同步内核 + 同步中心页；存储管理与文件列表留 P6 |
| Q-2 | 两端统一 SHA-256（BLAKE3 降为后置优化） |
| Q-3 | 传输块 512 KiB |
| Q-4 | 不做 mDNS 发现，用上次绑定地址 + 手填 |
| Q-5 | 纯定时，`POST /sync/offer` v1 不实现 |
| Q-6 | 事件与拒收落 `sync.db` 三业务表，版本表沿用 `meta` |
| Q-7 | 待确认五类选择全做 |
| Q-8 | 分叉只记 `forked`，不做选基线 UI |

**遗留待确认**

1. ~~Q-2 选 B 后需回写 hash 口径~~ 已回写（2026-12-24）：`servcies/pc/sync/index.md:134` 与 `servcies/android/sync/index.md:120` 均改为「两端统一 SHA-256、块 512 KiB」。
2. ~~Q-5 选 B 后需回写 offer~~ 已回写（2026-12-24）：`servcies/pc/sync/index.md:149` 增一条「`POST /sync/offer` v1 不实现」，端点表该行按未实现处理。
3. 删除事件的产生方已定死：**资源库对账把行标 `missing` 时调用同步服务写 `sync_deletion`**，不由同步服务自己监听磁盘；spec 里要写清调用顺序与失败重试。
4. `errors.json` 里 `E_SYNC_BUSY` / `E_SYNC_REJECTED` 与设计稿的 `E_REJECTED` 命名漂移，B0 一并收敛（保留 `E_REJECTED`，删掉两个 `E_SYNC_*`），并同步 `errors.md`。
5. Android 删除事件游标「30 天无同步则重置并全量补拉」本轮不进 V 判据，留 P7 诊断项。
4. P3 遗留的人工项（preview 逐区对照、`fetch-ffprobe.ps1` 下载路径）与 P2 的两条人工验收仍悬着，不阻塞 P4 设计，但要在同一轮真机点验里一起做。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用。本 PRD 无预先设计代码；交互原型见 `docs/prds/20261220220000_Begin/ui/pc/pages/sync/preview.html` 与 `.../ui/android/pages/syncCenter/preview.html`。

## 附录 B Preview 对照清单

| 预览文件 | 覆盖本 PRD 的哪条验收 | 对照要点 |
|---|---|---|
| `ui/pc/pages/sync/preview.html` | V-15 | 状态卡五项、设备表五列、配对卡、拒收区五列、危险 confirm |
| `ui/android/pages/syncCenter/preview.html` | V-16 | 顶部连接态、进度区（阶段 + 字节）、计数行、失败列表、非同步列表、完成摘要 |
| `ui/android/components/card/preview.html` | V-16 的同步卡部分 | 卡面三态（进行中 / 暂停 / 失败），点击进同步中心 |
