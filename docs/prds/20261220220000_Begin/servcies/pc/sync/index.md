# 同步服务 · PC 端

PC 端是**资源与元数据的源**：负责监听、扫描、生成分片、响应下行、接收上行、发出删除事件。任务由手机执行，PC 可发「提议」但不替手机发起传输。

两端独立设计：本文只写 PC 侧；手机侧的阶段执行、断点、基线、merge 决策见 [Android 端](../../android/sync/index.md)。账号与准入在 [PC 端用户服务](../../pc/user/index.md)。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 局域网监听、握手、校验会话（调用户服务） | 不执行任务、不算差异、不写手机基线 |
| **主动推送下行提议**（文件变动 / 定时 / 手动），受手机策略与任务锁约束 | 不替手机决定接不接受 |
| 扫描 `resource`、生成 `ipinfo` 分片与 `meta.json` | 不做断点续传的一方（只配合 Range） |
| 响应 manifest / 文件下载（Range） | 不维护手机端的基线 |
| 接收手机上行（媒体、排除清单、进度） | 不删手机上的文件 |
| 源文件删除时发出删除事件 | 不做 UI、不弹窗 |
| 生成版本戳、清理临时文件 | 不判断「哪台手机该收什么」 |

## 二、协议端点

| 端点 | 方向 | 说明 |
|---|---|---|
| `POST /sync/offer` | PC → 手机 | 主动推一次下行提议：本机 `deviceId`、原因、变更摘要、`since`；手机回接受 / 延后 / 忙 |
| `GET /sync/manifest` | 手机拉 | 白名单清单：路径、大小、mtime、hash（按需）、分片版本 |
| `GET /sync/file?path=&range=` | 手机拉 | 按 Range 返回块，支持续传 |
| `PUT /sync/file?path=&offset=` | 手机推 | 接收上行块，返回已落盘长度 |
| `POST /sync/commit` | 手机 → PC | 提交文件回执（整文件 hash），PC 复核后置 synced |
| `GET /sync/deletions?since=` | 手机拉 | 自 `since` 游标以来的源文件删除事件（含 `originDeviceId`） |
| `POST /sync/progress` | 手机推 | 进度批（按 `updatedAt` 合并） |
| `POST /sync/notify` | 手机推 | 任务收尾上报：`taskId`、`state`(`done` / `failed`)、计数摘要；只用于桌面通知，不落任务表 |
| `POST /sync/exclude` | 手机推 | 排除清单条目合并；PC → 手机方向不走此端点，随 `config/exclude.json` 下行 |
| `GET /sync/rejected` | 手机拉 | 本机拒绝接收的路径清单：`path`、`rejectedAt`、`sizeBytes` |
| `DELETE /sync/rejected?path=` | 手机推 | 用户确认「重新上传」后解除该路径的拒绝，允许再次上传 |

- PC 不主动连手机做传输；但可以主动发「提议」，传输仍由手机发起。
- `manifest` 里 `includeHash=false` 时只给大小与 mtime，手机按需再要 hash。
- **统一鉴权**：除 offer 先做「会话有效 + 已绑定」预检外，其余端点都要求带会话 token；缺失、过期、伪造一律 401 + `E_TOKEN_EXPIRED`，不返回任何清单或文件内容。
- **上行顺序由手机串行**：拉 `GET /sync/rejected` → 新增媒体（`PUT /sync/file` + `POST /sync/commit`）→ `POST /sync/exclude` → `POST /sync/progress`；PC 不主动向手机索取这些数据。
- **下行无回执**：PC 不记录「手机是否已同步」，`commit` 只表示「这个文件在 PC 侧可信」；任务是否完成以手机侧基线为准。
- **完成通知是单向事件**：`POST /sync/notify` 只把「手机这次跑完了 / 失败了」转给 Electron 壳层弹 Windows 通知，PC 不因此建任务表、不保存进度、不影响下次 manifest。

### 2.1 主动推送（offer）

PC 可以主动推，但推的是**提议**，不是任务本身：

| 项 | 约定 |
|---|---|
| 触发 | 白名单目录文件变动（30 秒合并窗口）/ 定时 / 用户在 PC 点「立即同步到手机」 |
| 前提 | 手机在线、同 Wi-Fi、会话有效、设备已绑定 |
| 报文 | `POST /sync/offer`：`deviceId`、原因、变更摘要、`since` |
| 手机决定 | 按 `sync.auto`、`sync.chargeOnly`、任务锁判断：接受 / `E_DEFERRED` / `E_BUSY` |
| 被拒 | 指数退避重试 1 / 2 / 5 / 15 分钟，最多 5 次，不无限重试 |
| 执行 | 接受后仍由手机发起下行、算差异、写断点与基线；PC 只提供 manifest 与文件 |
| 范围 | 只推下行；上行（手机新增媒体、进度）只能手机发起 |

- 主动推不等于替手机做决定：自动同步关掉、未充电、任务进行中时手机都会拒绝，PC 只是提醒。
- 定时提议与手机的 `sync.intervalMin` 不互相替代：以手机定时为准，PC 定时只用于「电脑端想尽早推」的补充；重复触发会被任务锁与退避吃掉。
- offer 是**可选加速**，不是正确性来源：手机不在线或推不到时，等手机下一轮定时同步即可（选型见第三节）。
- 安全：offer 必须带会话 token，手机走 `verifySession` 校验，不能只凭同 Wi-Fi。

### 2.2 流程总览

请求分流（PC 只响应，不主动传输文件）：

```mermaid
flowchart TD
    A["服务启动"] --> B["加载白名单与配置，打开监听端口"]
    B --> C{"收到请求"}
    C -->|"POST /sync/offer"| O1{"会话有效且设备已绑定"}
    O1 -->|否| O2["拒绝：E_NOT_BOUND / E_TOKEN_EXPIRED"]
    O1 -->|是| O3{"手机可接任务"}
    O3 -->|"忙 / 未充电 / 自动同步关"| O4["返回 E_BUSY / E_DEFERRED，PC 退避 1/2/5/15 分钟"]
    O3 -->|可接| O5["接受，等手机发起下行"]
    C -->|"GET /sync/manifest"| M1["扫描白名单，按需算 hash 并缓存"]
    M1 --> M2["返回路径 / 大小 / mtime / 分片版本"]
    C -->|"GET /sync/file（Range）"| D1["读指定块"]
    D1 --> D2["返回 206 与块数据；越界返回 416"]
    C -->|"PUT /sync/file"| U1["写入 .part，校验 offset"]
    U1 --> U2{"offset 匹配"}
    U2 -->|否| U3["返回 E_OFFSET 与实际长度"]
    U2 -->|是| U4["追加写入，返回已落盘长度"]
    C -->|"POST /sync/commit"| K2{"对 .part 整文件 hash 一致"}
    K2 -->|是| K1["fsync 后原子改名"]
    K2 -->|否| K3["返回 E_HASH_MISMATCH，删 .part，正式文件未动"]
    K1 --> K4["置 synced，回收 .part"]
    C -->|"GET /sync/deletions"| X1["返回 since 之后的删除事件"]
    C -->|"GET /sync/rejected"| R1["返回本机拒绝接收的路径清单"]
    C -->|"DELETE /sync/rejected"| R2["解除该路径的拒绝，允许再次上传"]
    C -->|"POST /sync/progress 或 exclude"| P1["按 updatedAt 合并入库"]
```

一次上传的落盘与校验：

```mermaid
sequenceDiagram
    participant PH as 手机
    participant PC as PC服务
    PH->>PC: PUT /sync/file 带 path 与 offset
    PC->>PC: 写入 .part 并校验 offset
    PC-->>PH: 返回已落盘字节数
    PH->>PC: POST /sync/commit 带整文件 hash
    PC->>PC: 复核 .part 整文件 hash
    alt hash 不一致
        PC-->>PH: E_HASH_MISMATCH，删 .part，正式文件未动
    else hash 一致
        PC->>PC: fsync 后原子改名
        PC-->>PH: 200，置 synced
    end
```

- 下行（PC → 手机）永远由手机拉：`manifest` 定差异、`file` 按块取、`commit` 由手机在接收端完成。
- 上传中断时 `.part` 保留 7 天，手机带 `offset` 续传；`offset` 与现有长度不符时以 PC 返回的实际长度为准。

## 三、传输层选型

**结论**：不引入 Syncthing / LocalSend 这类同步框架；数据面用 HTTP；通知面第一版不做 WebSocket，靠手机定时 + offer 加速；手机收到 offer 的 HTTP 服务保留，但只算加速通道，不是正确性来源。

### 3.1 为什么不用现成同步框架

| 方案 | 结论 | 原因 |
|---|---|---|
| Syncthing | 不采用 | 目录镜像 + 自有协议 + 自带冲突策略；与本项目「手机算差异、手机做 merge、待确认清单」是两套真相，协议也不可插拔 |
| LocalSend | 不采用 | 点对点一次性传文件，没有任务、断点、基线、删除事件 |
| WebRTC | 不采用 | 需要信令与 NAT 穿透；同 Wi-Fi 直连场景没有收益 |

### 3.2 库只做零件

| 层 | PC | Android | 说明 |
|---|---|---|---|
| HTTP 服务端 | `fastify` 或 `node:http` | 仅在接 offer 时监听，可关 | PC 必须监听；手机监听属可选加速 |
| Range / 分块 | 手写 206 或 `range-parser` | OkHttp 带 `Range` 头 | 按块取，不做整包 POST |
| 服务发现 | `bonjour-service`（mDNS） | `NsdManager`（系统自带） | 找不到就退回上次 IP 或手动填 |
| WebSocket（可选） | `ws` | OkHttp WebSocket | 只传信号 |
| hash | `node:crypto` 的 SHA-256 | 系统 SHA-256（`MessageDigest`） | 两端统一 SHA-256，块 512 KiB（P4 2026-12-24 裁定，取代原 BLAKE3 + 降级方案；BLAKE3 作为后置优化） |
| 队列 / 限速 | `p-queue` 或自写令牌桶 | WorkManager | 定时与重试 |

- 数据面的语义（块、hash 回执、断点、基线、删除事件）自己实现，库只负责搬字节与发现。
- 引入库只允许替换实现，不允许改变第 2 节的端点语义。

### 3.3 通知面：三条路

| 方案 | 做法 | 优点 | 代价 |
|---|---|---|---|
| A 手机当服务端 | 手机监听 HTTP，PC 直推 `POST /sync/offer` | 无长连接、实现最省 | 手机要开端口；IP 变化、进程被杀就推不到 |
| B 长连接注册 | 手机只当客户端，前台连 WS/SSE 到 PC，PC 反向推 | 手机不开端口；IP 变化无影响；能秒级到达 | 心跳、重连、Doze 断链、耗电；后台仍靠定时兜底 |
| C 纯定时 | 只靠手机定时任务 | 最简单、最稳 | 变更要等一个周期 |

- **第一版默认 C**：定时同步是正确性来源；A 作为可选加速，默认关闭，由用户在同步页手动开启，接不到就等下一轮。
- **P4 裁定（2026-12-24）：`POST /sync/offer` v1 不实现**。第二节点点表里该行按「未实现」处理，手机会话也不监听端口；到达率完全由定时与手动同步保证。
- B 只在确实需要秒级到达时再加，且只升级通知，不动数据面。
- 手机是否长期监听端口是可逆选择：关掉监听不影响同步，只影响 offer 的到达率。

### 3.4 若启用 WebSocket 的约定

- 手机只当 WS 客户端，连到 PC；不为 WS 新增任何公网暴露。
- 只在前台连接；心跳 30 秒；断线指数退避重连；后台交给 WorkManager，不靠长连接。
- 消息只带信号：`{ type: "changed", since, summary }`，**不带文件、不带清单**。
- 手机收到信号后仍走原来的 `GET /sync/manifest`，通知不替代任何传输端点。
- 通知可丢、可重复：丢了等定时补齐，重复按 `since` 幂等，不因通知触发两次完整任务。

### 3.5 与现有端点的关系

- `POST /sync/offer` 方向不变（PC → 手机），但它是**可选加速**，不是任务发起方；接受后仍由手机拉取与计算。
- 下行永远由手机拉取（见 2.2），WebSocket 不承担文件与清单的传输。
- 发现失败时（mDNS 不可用、跨网段），退回手动填 IP；不为了「自动发现」引入中继服务器。

### 3.6 发现与防火墙

| 项 | 约定 |
|---|---|
| 服务类型 | `_keeper-sync._tcp`（DNS-SD） |
| 实例名 | `Keeper-<deviceName>`；同一局域网重名时追加短码 |
| TXT | `id=<deviceId 短码>`、`v=1`、`proto=1`、`path=/sync` |
| 端口 | 取实际监听端口；端口变化后重新广播，不缓存旧值 |
| 生命周期 | 开始监听才广播；停止监听 / 退出时撤回记录 |
| Android 发现 | `NsdManager` 浏览 `_keeper-sync._tcp.`，列出候选让用户选 |

- **mDNS 只做发现，不做信任**：TXT 可被伪造，连接后仍要 token + 设备签名；发现结果不能替代配对。
- 手机优先用上次绑定的 `IP:端口` 直连；失败再走发现；再失败让用户手输。
- 同网段多台电脑时全部列出，按设备名区分；不自动连「看起来像」的那台。
- 网络切换（Wi-Fi 换网、休眠恢复）后重新广播，避免手机拿到失效地址。
- 防火墙只为本程序放行**专用网络**入站；不开放公用网络。
- 用户拒绝放行时，同步页状态标红并给「打开防火墙设置」，不反复弹系统框。
- 卸载时删除本应用创建的防火墙规则，不改用户其它规则。

## 四、扫描与分片生成

| 项 | 约定 |
|---|---|
| 扫描范围 | 白名单：`media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`（清单由配置服务提供，本服务只读） |
| 分片 | `ipinfo/data` 按类型一个文件；超过 8 MB 按 id 首字符分 16 桶 |
| `meta.json` | 分片清单：文件名、hash、`updatedAt`、条目数、`dataVersion`、`schemaVersion` |
| 版本戳 | 每次内容变化 `dataVersion+1`；同版本不同内容必须换版本，不允许原地改 |
| 生产标记 | 分片头带 `producedBy`（本机 `deviceId`）、`updatedAt`、`hash` |
| 删除条目 | 重新生成分片（版本+1），不写排除清单 |

- 分片生成是**整片写**：不做条目级增量写，避免 JSON 重排导致手机端块级增量失效。
- 生成后先落临时文件、`fsync`、再原子改名；失败保留旧分片。
- **时间基准**：写出的 `updatedAt` / `deletedAt` 一律 UTC 毫秒；合并手机回传的排除与进度条目时，若对端时间与本机时钟偏差超过 2 分钟，按接收时间入库，避免时钟不一致让旧条目胜出。

文件变动与删除事件的产生路径：

```mermaid
flowchart LR
    W["白名单文件变动"] --> S["30 秒合并窗口扫描"]
    S --> G{"是 ipinfo/data 分片"}
    G -->|是| H["重新生成该分片，dataVersion+1"]
    G -->|否| I["只更新 manifest 的 mtime 与 hash 缓存"]
    H --> J["临时文件 fsync 后原子改名"]
    J --> K["更新 meta.json 的分片清单"]
    R["源文件被删除"] --> E["写删除事件，保留 30 天"]
    E --> L["等手机拉 /sync/deletions"]
```

## 五、差异（服务端视角）

- PC 不算「该传什么」，只如实给出 manifest；差异由手机侧计算。
- 两端都有该路径时，手机可能要求 hash：PC 按需计算并缓存，缓存键 `path + size + mtime`。
- 同一路径 PC 侧被改：mtime 与 hash 变化，manifest 自然反映。

## 六、传输与校验

| 层 | PC 侧动作 |
|---|---|
| 下载 | 按 `Range` 读块；越界返回 416；并发限制 2 条连接 |
| 上传 | 按 `offset` 写入 `.part`，返回实际落盘长度；`offset` 与现有长度不符返回 `E_OFFSET`；命中拒绝清单返回 409 + `E_REJECTED`，不落盘 |
| 落盘 | hash 校验通过后 `fsync`，再原子改名 |
| 校验 | 对 `.part` 复核整文件 hash；不一致返回 `E_HASH_MISMATCH`，正式文件一字未动 |

- 上传中的 `.part` 7 天未完成清理。
- `commit` 前不覆盖正式文件；冲突副本命名统一为 `原名.conflict-<设备>-<日期>`，与手机侧 `.conflict-设备-日期` 同一套规则。

## 七、删除事件

| 项 | 约定 |
|---|---|
| 触发 | 用户或外部程序删除了 `media/` 白名单文件；`config/`、`ipinfo/` 的删除走整片/版本替换，不发删除事件 |
| 记录 | 写删除事件：`path`、`deletedAt`、`deviceId`、`originDeviceId`、`sizeBytes` |
| 下发 | 手机拉 `/sync/deletions` 后只进「待确认」清单，**不自动删**；用户在手机上逐条选删除 / 保留 / 传回电脑 |
| 拒绝清单 | 删的是手机上传的文件（`originDeviceId` 非 `null`）→ 同路径写一条拒绝记录，之后上传一律 409 + `E_REJECTED`，直到被解除 |
| 解除 | 两个入口：手机在待确认里选「重新上传」→ `DELETE /sync/rejected?path=`；或用户在 Electron 端「资源管理」手动解除 |
| 不写 | PC 不写手机的排除清单（`config/exclude.json` 只落手机推来的条目，PC 不自行新增）；也不替手机决定是否删 |
| 保留 | 删除事件保留 30 天，供离线手机补拉；拒绝清单未解除时永久拦截，`resolved_at` 非空后保留 30 天清理 |

- 删除事件与「手机主动删本机」是两件事：后者只写 `source=phone` 排除，PC 文件保留。
- 手机必须在算差异**之前**拉本接口（Android 侧阶段 0.5）：先在 0.5 处理删除事件再比对，否则 PC 已删的文件会被当成「手机缺失」重新拉回。
- **事件语义是「本机不再持有」，不是「全网删除」**：`originDeviceId` 记该路径首次进入本机的来源设备（PC 自己放进 `resource` 的为 `null`）。手机不会因此自动删任何文件，等用户在清单里确认。
- **拒绝清单防回流**：手机每次上行前拉 `GET /sync/rejected`，命中的路径只进待确认，不自动重传；即便没拉到，`PUT` 也会被 `E_REJECTED` 挡住并转待确认。这条记录只在本机，不进 `config/exclude.json`、不随同步传播。
- **媒体与条目一起删**：删掉的若是 `media/` 白名单文件，同一次变动窗口内把引用它的 `ipinfo` 条目一并删掉并重新生成分片（`dataVersion+1`），避免手机侧留下「有条目、没文件」的孤儿记录。

## 八、版本与分叉（生成侧）

- 只保证「自己产出的分片版本单调递增」，不判断全网谁最新——比较在手机侧做。
- 两台 PC 各自新增会产生同分片两个更高版本：PC 不合并，等手机选基线。
- 被手机选为落选方时，PC 收到 `.conflict-*` 副本并保留，不覆盖自己的当前分片。
- 配置 `config.json` 同理：PC 只写自己的版本，不做跨机合并。

## 九、数据与存储

| 数据 | 位置 |
|---|---|
| `resource` 白名单内容 | 磁盘；不写进任何库 |
| 分片与 `meta.json` | `resource/ipinfo/data` |
| 上传中的 `.part` | `resource` 内临时目录；7 天未完成清理，不参与扫描与 manifest |
| 删除事件、拒绝清单、hash 缓存 | PC 本地库；不参与同步 |
| 会话校验结果 | 内存；不落盘 |

### 9.1 本地库（SQLite）

库文件：`%USERPROFILE%\.video-keeper\sync.db`，与账号库分开；删库只丢缓存与事件，不动 `resource`。

```sql
-- 删除事件：供离线手机补拉，保留 30 天
CREATE TABLE sync_deletion (
  id               TEXT PRIMARY KEY,
  path             TEXT NOT NULL,             -- 相对 resource
  deleted_at       INTEGER NOT NULL,          -- UTC 毫秒
  device_id        TEXT NOT NULL,             -- 删除发生的电脑
  origin_device_id TEXT,                      -- 该文件首次进入本机的来源；PC 自己放入为 NULL
  size_bytes       INTEGER NOT NULL
);
CREATE INDEX idx_del_time ON sync_deletion(deleted_at);

-- 拒绝清单：删了手机上传的文件后生成，解除即失效
CREATE TABLE sync_rejected (
  path             TEXT PRIMARY KEY,
  rejected_at      INTEGER NOT NULL,
  size_bytes       INTEGER NOT NULL,
  origin_device_id TEXT,
  resolved_at      INTEGER                   -- 非空表示已解除，保留 30 天后清理
);

-- hash 缓存：path + size + mtime 不变则复用
CREATE TABLE sync_hashcache (
  path        TEXT PRIMARY KEY,
  size_bytes  INTEGER NOT NULL,
  mtime       INTEGER NOT NULL,
  hash        TEXT NOT NULL,
  computed_at INTEGER NOT NULL
);

-- 元信息：schema 版本、上次清理时间、配置版本
CREATE TABLE sync_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

- 三张业务表互不关联，`path` 是唯一自然键；不建跨表外键，删除事件与拒绝清单各自独立生效。
- `sync_rejected` 命中即 409 + `E_REJECTED`；`resolved_at` 非空后不再拦截，记录留 30 天便于回溯。
- 删除事件只增不改，手机按 `since` 游标取；超过 30 天由清理任务删除，手机长期离线则回退全量比对。
- `sync_hashcache` 启动时清理「路径已不存在」的项；不做 LRU 上限，缓存条目只与文件数同量级。

## 十、异常

| 场景 | 处理 |
|---|---|
| 磁盘不足 | 拒绝上传/生成，返回 `E_SPACE`，不写半成品 |
| 分片生成失败 | 保留旧分片，返回失败；下次再试 |
| 上传 offset 不符 | 返回 `E_OFFSET` + 实际长度，手机以 PC 返回的实际长度为准续传（见 2.2） |
| 上传命中拒绝清单 | 409 + `E_REJECTED`，不落盘；手机转成待确认，等用户选重传或保留 |
| 整文件 hash 不符 | 返回 `E_HASH_MISMATCH`，保留旧文件，手机重传一次 |
| 请求未带 token 或 token 伪造 | 401 + `E_TOKEN_EXPIRED`，不返回清单与文件内容 |
| 准入预检不通过 | 原样透传用户服务错误码：`E_NOT_BOUND` / `E_ACCOUNT_MISMATCH` / `E_NOT_SAME_NETWORK` / `E_VERSION_MISMATCH`；`E_NOT_LOGGED_IN` 属手机本机状态，PC 侧不产生；本服务不另造码、不进入 offer 判断 |
| 手机会话失效 | 返回 `E_TOKEN_EXPIRED`；手机重新登录 |
| 手机拒收 offer | 按 `E_BUSY` / `E_DEFERRED` 退避重试（1/2/5/15 分钟），5 次后停，不反复打扰 |
| 端口被占用 | 换端口并在 mDNS/广播里更新，旧端口拒绝连接 |

## 十一、与其它文档

| 文档 | 关系 |
|---|---|
| [Android 端同步服务](../../android/sync/index.md) | 对端：发起任务、算差异、执行 merge、写基线 |
| [PC 端用户服务](../../pc/user/index.md) | 会话校验；本服务不读账号表 |
| [PC 配置服务](../config/index.md) | 白名单、配置版本、端口回写 |
| [PC 资源库服务](../library/index.md) | `ipinfo` 分片的生成方；本服务只读 |
| [同步中心](../../../ui/android/pages/syncCenter/index.md) | 手机侧展示层，PC 不渲染 |
| [错误码](../../../errors.md) | 传输与准入错误的文案与重试 |
