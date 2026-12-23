# 同步服务 · Android 端

手机侧是**任务执行器**：发起任务、算差异、执行两阶段、落断点与基线、做 merge 决策、执行删除，并把状态快照推给页面与同步卡。

两端独立设计：本文只写手机侧；监听、扫描、分片生成、删除事件在 [PC 端](../../pc/sync/index.md)。账号与准入由 [Android 端用户服务](../user/index.md) 提供。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 发起 / 暂停 / 继续 / 取消任务 | 不注册账号、不校验密码（调用户服务） |
| 接受或拒绝 PC 发起的下行提议（offer） | 不主动连 PC 拉文件，除任务执行外不建连 |
| 阶段顺序、差异、断点、基线 | 不生成 PC 分片、不写 PC 文件 |
| merge 决策（接受更新、分叉、冲突副本） | 不替 PC 决定它的分片版本 |
| 删除本机副本、写排除清单、执行 PC 删除事件 | 不删 PC 上的文件 |
| 状态快照、命令处理、清理 | 不渲染 UI、不决定弹窗类型 |

## 二、任务生命周期

| 状态 | 进入条件 | 可用命令 |
|---|---|---|
| `connecting` | 调 `start`，正在握手与准入 | `cancel` |
| `running` | 准入通过，进入阶段 | `pause` / `cancel` |
| `paused` | 手动暂停 / Wi-Fi 断开 / 进程被杀 | `resume` / `cancel` |
| `failed` | 有失败项或预检失败 | `retryFailed` / 新任务 |
| `done` | 两阶段完成 | 新任务 |
| `canceled` | 主动取消 | 新任务 |

- 任务锁在服务内：已有任务时 `start` 直接忽略。
- 页面卸载、切后台不影响任务；只有关掉守藏或用户停用同步才结束。

```mermaid
stateDiagram-v2
    [*] --> connecting: start
    connecting --> running: 准入通过
    connecting --> failed: 准入拒绝或预检失败
    running --> paused: 暂停 / 断网 / 进程被杀
    paused --> running: resume
    running --> done: 两阶段完成
    running --> failed: 有失败项
    running --> canceled: cancel
    paused --> canceled: cancel
    done --> [*]
    failed --> [*]
    canceled --> [*]
```

## 三、阶段执行

### 3.0 任务来源

| 来源 | 发起方 | 进入条件 |
|---|---|---|
| 手动 | 手机 UI | 用户点「开始同步」 |
| 自动 | 手机定时 | `sync.auto` 开且到间隔 |
| PC 提议 | PC `POST /sync/offer` | `sync.auto` 开、未触发 `chargeOnly`、无进行中任务 |

- 无论谁发起，**任务一律由手机执行**：差异、断点、基线都在手机侧；PC 只提供 manifest 与文件。
- 快照记 `origin`（`phone` / `pc`）与 `requestedByDeviceId`；UI 可选展示来源，本版不强制出现在卡面。
- 手机正在跑任务时返回 `E_BUSY`；自动同步关或未充电（`chargeOnly`）返回 `E_DEFERRED`；PC 按退避重试。
- **offer 只是加速**：收不到 offer 不代表同步失败，下一轮定时或手动同步照常；不能把「收到 offer」当作同步的前置条件。
- **监听端口是可选项**：为接收 offer 起的本地 HTTP 服务默认只在前台或同步窗口内监听；关掉它只影响 offer 到达率，不改变任务语义与结果。
- **传输层与 PC 对齐**：数据面仍走 HTTP 拉取 / 上传，第一版不引入 WebSocket；若以后改成「手机只当客户端、长期向 PC 注册」，需同时调整本节与 8.2 的 offer 响应约定（选型见 [PC 端第三节](../../pc/sync/index.md)）。
- **电脑发现**：优先用上次绑定的 `IP:端口` 直连；失败再浏览 mDNS `_keeper-sync._tcp`；仍失败让用户手输。发现只用于找到电脑，不替代登录与绑定。
- **多电脑摆渡**：两台电脑在不同 Wi-Fi 时互不可见，手机分别在两边同步，把元数据、排除清单与进度搬过去；因此链路必须双向（见 [PC 端](../../pc/sync/index.md) 与 [用户管理服务](../user/index.md)）。

### 3.1 阶段

| 阶段 | 方向 | 顺序 |
|---|---|---|
| 0 预检 | — | 调用户服务 `verifySession` + 空间 / 目录 / 任务锁 |
| 0.5 删除事件 | PC → 手机 | 拉 `/sync/deletions` → 写入「待确认」清单，**不自动删**；未确认前这些路径上下行都跳过；必须在算差异之前 |
| 1 下行 | PC → 手机 | `config/` → `ipinfo/` → `media/` |
| 1.5 本地巡检 | — | 对本地已 `synced` 的物料做 `stat`，缺失置 `missing`，查询侧过滤、不删记录 |
| 2 上行 | 手机 → PC | 拉拒绝清单 → 手机新增媒体 → `exclude.json` → 播放进度 |
| 3 收尾 | — | 摘要、清断点、刷新任务账本、前移删除事件游标、best-effort 上报完成事件 |

- 下行内部顺序不可换：先拿白名单与排除清单，再拿元数据，最后传大文件。
- 每阶段各算差异、各自提交文件级基线；阶段失败不影响另一阶段已完成文件。
- 断点按阶段独立：断在下行只续下行。
- **首同步 = 只下行**：新设备没有可上行内容，跑完 0.5 与下行即可用，进度为空。
- **下行没有回执**：PC 不记录「手机已同步」，是否完成以手机侧基线为准；PC 只负责给 manifest 与文件。
- **并发上限**：同时最多 2 条传输连接（与 PC 侧限制一致），同一文件只允许一条进行中的传输。
- **破坏性变更先确认**：PC 删除事件、被 PC 拒收的上传都进「待确认」清单，默认挂起；处理前这些路径既不下行也不上行，其余文件照常同步。用户确认后才删、保留或重传（见 6.1）。

一次完整任务的路径：

```mermaid
flowchart TD
    A["触发：手动 / 定时 / PC offer"] --> B{"已有任务"}
    B -->|是| B1["回 E_BUSY 或忽略 start"]
    B -->|否| C["调用户服务 verifySession"]
    C -->|拒绝| C1["按错误码 alert，结束"]
    C -->|放行| D["预检：空间 / 目录 / 任务锁"]
    D -->|不通过| D1["alert 说明原因，结束"]
    D -->|通过| E0["阶段 0.5：拉 /sync/deletions，进待确认清单（不自动删）"]
    E0 --> E["阶段 1 下行：config → ipinfo → media"]
    E --> F["merge：比 dataVersion → updatedAt，接受新分片"]
    F --> G{"分片分叉"}
    G -->|是| G1["保留两份，onConflict；按 ask / autoNewest 处理"]
    G -->|否| H
    G1 --> H["阶段 2 上行：拒绝清单 → 新增媒体 → exclude → 进度"]
    H --> I["收尾：mergeSummary、清断点、刷新账本"]
    I --> J["done"]
    E -->|中断| K["paused：写断点"]
    H -->|中断| K
    K -->|resume| E
    E -->|失败| L["failed：保留旧文件，进失败列表"]
    H -->|失败| L
```

## 四、差异与基线

- 判定：路径只在 A → 传；都有 → 比大小 → 比 mtime → 比 hash。
- hash 只在大小相同、时间不同时才算；PC 侧按需计算。
- 基线**按文件提交**：回执通过、置 `synced` 的同时写该文件基线；失败保持旧基线。
- 删除文件后**移除其基线**，否则下次比对会把「手机少了」当成「手机改过」产生假冲突。
- 手机上传的文件被 PC 侧删掉时**不移除基线**，只标 `pcMissing`：仍算「手机有、PC 没有」，进待确认，等用户决定重传还是保留。
- **待确认路径不参与差异**：清单里 `pending` 的路径，下行不拉、上行不传，直到用户处理；避免「删了又回来」或反复被拒。
- **校验四道**：分块清单 → 块级比对（只重传坏块）→ `fsync` 落盘确认 → 整文件 hash 回执；两端统一 **SHA-256**，块 **512 KiB**（P4 2026-12-24 裁定），另做每周约 1% 的静默损坏巡检。

## 五、Merge 决策

### 5.1 五类数据

| 数据 | 键 | 粒度 | 冲突 |
|---|---|---|---|
| `ipinfo/data` 分片 | 分片路径 | 整片替换 | 保留两份，人工选基线 |
| `config/config.json` | 文件 | 整文件取新 | 保留两份，人工选 |
| `config/exclude.json` | `path` | 条目级合并 | `updatedAt` 晚者胜 |
| 播放进度 | `ipId` | 条目级合并 | `updatedAt` 晚者胜；计数取大 |
| 媒体文件 | 相对路径 | hash / mtime | 旧的改名 `.conflict-*` |

### 5.2 比较与接受

1. `dataVersion` 高者胜；
2. 相同比 `updatedAt`；
3. 再相同比 `hash`，相同跳过、不同按字节比对。

- 只接受比本地更新的版本；低版本只收不发。
- **时间基准**：所有 `updatedAt` / `deletedAt` 一律按 UTC 毫秒写入与解析（不带时区后缀也按 UTC 解释）；对端时间与本机时钟偏差超过 2 分钟时，该条目的比较时间取**本机接收时间**，避免两端时钟不一致把新数据判成旧。
- 不合并、不回写 JSON：持有最新分片并转发给落后的电脑。
- 最近用的电脑自动成为来源，不设主电脑。

### 5.3 分叉

- 两台电脑各自产出更高版本时，手机两份都留，标 `forked`，发 `onConflict`。
- v1 只在诊断抽屉列出 `forked` 记录，不提供选基线入口；`resolveConflict` 与 `.conflict-*` 回传留到多 PC 场景再开放。
- 基线只是「上次选定的版本」，可被更高版本正常取代，不是角色。

### 5.4 结果

每次任务给 `mergeSummary`：`accepted` / `keptLocal` / `conflict` / `skipped`。页面只展示数字与冲突入口，不重算。

- 页面计数映射：`accepted` 拆成「新增 / 更新」，`skipped` 原样，失败取 `failureList`，`conflict` 单独展示；四项计数不混用。

## 六、删除执行

### 6.1 删除与待确认

PC 侧的删除与拒收都不自动执行，先落成「待确认」条目，由用户在同步中心逐条决定。

| 对象 | 手机侧动作 | 是否影响 PC |
|---|---|---|
| 手机本地副本（用户主动删） | confirm 确认 → 写排除（`source=phone`）→ 删文件 → 移除基线 | 不删 PC 文件 |
| PC 源文件被删 | 进「待确认」（`pcDeleted`），**不自动删**；未处理前该路径上下行都跳过 | PC 已删，事件由它发出 |
| PC 侧删掉我上传的文件 | 进「待确认」（`uploadRejected`），原件保留、不自动回流 | PC 已写入拒绝清单 |
| 元数据条目被删 | 整片替换导入，条目自然消失 | PC 已重新生成分片 |

待确认条目：`{ path, kind, sizeBytes, eventAt, state, choice, resolvedAt }`，`state` 为 `pending` / `resolved`，存本地账本。

- 类型判定：删除事件的 `originDeviceId` 是本机 → `uploadRejected`（我上传后被电脑删），否则 → `pcDeleted`（电脑源文件被删）；这决定清单里给哪组选项。

| 情形 | 用户可选 | 选了之后 |
|---|---|---|
| `pcDeleted` | 删除副本 | 删文件 → 写 `source=pc` 排除 → 移除基线 |
| `pcDeleted` | 保留副本 | 不删 → 写 `source=pc` 排除，阻止再拉与回流 |
| `pcDeleted` | 传回电脑 | 不删 → 不移除基线 → 下轮上行把这份传回 PC |
| `uploadRejected` | 保留不再上传 | 不删 → 写 `source=pc` 排除 |
| `uploadRejected` | 重新上传 | 调 `DELETE /sync/rejected?path=` 解除 → 清 `pcMissing` → 下轮上传 |

- 未处理就一直是 `pending`：不超时、不自动选、不进失败列表；其余文件正常同步，只有这些路径被跳过。
- 自动了结：`uploadRejected` 在下次拉拒绝清单时若路径已不在清单（电脑那边先解除了），自动按「重新上传」处理并移除条目；`pcDeleted` 若下次 manifest 里又出现同一路径（电脑把文件放回来了），条目自动失效。
- 支持全选批量「删除」「保留」；批量删除走危险 confirm，写明文件数与释放字节。
- 排除的 `scope` 恒为「手机」：表达「这台手机不要这个文件」，不是全网删除。
- 先留痕再删文件，顺序反了会被下一轮同步拉回来。
- PC 删除事件只表达「这台 PC 不再持有该文件」，不对手机自动生效——删还是留由用户在清单里选；自己上传的文件永远不会因为 PC 删除而丢原件。

### 6.2 排除清单

- 条目：`{ path, sizeBytes, deletedAt, source, scope, state, updatedAt }`。
- 与 PC 的 `exclude.json` 按 `path` 条目级合并，`updatedAt` 晚者胜；同时间 `excluded` 优先。
- `restored` 表示待恢复：下次同步拉取，成功删条目；失败保持。若 PC 侧已无该文件、手机还留着副本，则改为上行传回电脑，成功后删条目。
- 命中排除的路径**双向都跳过**（不拉也不传）：用户在待确认里选「保留」后，文件留在手机但不会被上行搬回电脑。

### 6.3 竞态

| 情况 | 处理 |
|---|---|
| 正在传的文件被删 | 任务项取消，不计失败 |
| 拉取前命中排除 | 直接跳过，不发请求 |
| 排除记录丢失 | 下次差异会重新拉取，属自愈，不告警 |
| 上传途中该文件被 PC 删除 | 下一次 `PUT` 返回 `E_REJECTED`，该项结束，转成 `uploadRejected` 待确认条目，原件保留 |
| 待确认一直没处理 | 该路径上下行都跳过，不进失败列表；清单继续挂着，其余文件照常同步 |

删除与恢复的路径：

```mermaid
flowchart TD
    A["删除来源"] --> B{"哪一类"}
    B -->|手机删本机| C["confirm 后写排除 source=phone"]
    C --> D["删文件"] --> E["移除基线"] --> F["toast 成功，入非同步列表"]
    B -->|PC 源文件删除| G["拉 /sync/deletions"] --> G1["进待确认 pcDeleted，挂起不自动删"]
    G1 --> G2{"用户选择"}
    G2 -->|删除副本| H["删文件 → 写 source=pc 排除 → 移除基线"]
    G2 -->|保留副本| H1["不删 → 写 source=pc 排除，阻止回流"]
    G2 -->|传回电脑| H3["不删 → 下轮上行把这份传回 PC"]
    G2 -->|未处理| H2["该路径上下行都跳过，清单继续挂起"]
    B -->|PC 拒收我的上传| R1["进待确认 uploadRejected"] --> R2{"用户选择"}
    R2 -->|重新上传| R3["DELETE /sync/rejected 解除 → 下轮上传"]
    R2 -->|保留不再上传| R4["不删 → 写 source=pc 排除"]
    B -->|元数据条目删除| K["整片替换导入"] --> L["条目从库中消失"] --> M["孤儿记录标内容已移除，30 天后清"]
    F --> N{"用户恢复"}
    N -->|是| O["state=restored，下次同步拉取"] --> P{"拉取成功"}
    P -->|是| Q["删排除条目"]
    P -->|否| R["保持 restored，进失败列表"]
```

## 七、清理

| 对象 | 保留期 |
|---|---|
| `.part` 临时分片 | 7 天 |
| 冲突副本 | 30 天，到期提示后删 |
| 断点记录 | 7 天 |
| 失败项 | 不自动删，用户手动清除（confirm） |
| 删除事件游标 | 存 `sync_meta.deletedCursor`，随任务账本保留，30 天无同步则重置并全量补拉 |
| 待确认清单 | 不自动清理，随任务账本保留；用户处理或对应文件消失后移除 |
| 日志 | 5 MB 滚动，保留 7 天 |
| 海报缓存 | 500 MB LRU |
| 白名单内容与分片 | 永不清理 |

## 八、对外契约

### 8.1 给 UI（只读快照 + 命令）

| 快照字段 | 用途 |
|---|---|
| `taskId` / `state` | 状态机 |
| `phase` / `phaseCount` | 阶段 1/2 下行、2/2 上行 |
| `bytesDone` / `bytesTotal` | 当前阶段字节 |
| `currentFile` / `speedBps` / `remainingMs` | 进行中展示 |
| `counts` / `failureList` | 计数与失败 |
| `pendingCount` / `pendingItems` | 待确认条目数与列表（路径、类型、大小、事件时间） |
| `mergeSummary` | 采用 / 保留本地 / 冲突 |
| `pauseReason` / `lastSyncedAt` | 暂停原因、上次同步 |
| `origin` / `requestedByDeviceId` | 本次任务由谁发起（手机 / 哪台 PC） |

命令：`start` / `pause` / `resume` / `cancel` / `retryFailed` / `deleteLocal` / `restoreExcluded` / `resolveConflict` / `resolvePending(path, choice)`；全部幂等。

### 8.2 调 PC

`GET /sync/manifest`、`GET /sync/file`、`PUT /sync/file`、`POST /sync/commit`、`GET /sync/deletions`（带 `since` 游标）、`GET /sync/rejected`（上行前对齐拒绝清单）、`DELETE /sync/rejected?path=`（用户选「重新上传」时解除该路径拒绝）、`POST /sync/progress`、`POST /sync/exclude`、`POST /sync/notify`（任务结束上报，best-effort）；并**响应** PC 的 `POST /sync/offer`（接受 / `E_BUSY` / `E_DEFERRED`）。

- 除 offer 的预检外，上面每次调用都带会话 token；PC 侧校验失败返回 401，手机按 `E_TOKEN_EXPIRED` 处理（提示重新登录，不重试本任务）。
- offer 是**可选的入站请求**：未监听端口时 PC 当作「这次提醒没送到」，不重试到死；手机也不因此丢变更——下一轮定时按 manifest 重新比对即可。
- `POST /sync/notify` 只在任务收尾调用一次，失败直接忽略：桌面通知少一条不影响同步结果，不重试、不进失败列表。

### 8.3 调用户服务

`verifySession(deviceId) → Grant | Denial`，只拿结论，不读账号表。错误码沿用用户服务：`E_NOT_LOGGED_IN`、`E_NOT_BOUND`、`E_ACCOUNT_MISMATCH`、`E_NOT_SAME_NETWORK`、`E_TOKEN_EXPIRED`、`E_VERSION_MISMATCH`。

## 九、表结构（SQLite / Room）

同步服务独占这几张表；页面与其它服务只读快照或调命令，不直接写。

```sql
-- 任务账本：一次任务一行，只保留最近 N 条
CREATE TABLE sync_task (
  id             TEXT PRIMARY KEY,
  state          TEXT NOT NULL,               -- connecting | running | paused | failed | done | canceled
  phase          TEXT,                        -- down | up
  phase_count    INTEGER NOT NULL DEFAULT 2,  -- 单向为 1
  direction      TEXT NOT NULL,               -- both | downOnly | upOnly
  device_id      TEXT NOT NULL,               -- 对端电脑
  done_bytes     INTEGER NOT NULL DEFAULT 0,  -- 当前阶段已传
  total_bytes    INTEGER NOT NULL DEFAULT 0,  -- 当前阶段总量
  current_file   TEXT,
  failed_count   INTEGER NOT NULL DEFAULT 0,
  origin         TEXT NOT NULL,               -- phone | pc
  requested_by   TEXT,                        -- 发起任务的设备 id
  error_message  TEXT,
  started_at     INTEGER NOT NULL,            -- UTC 毫秒
  finished_at    INTEGER
);
CREATE INDEX idx_task_started ON sync_task(started_at DESC);

-- 文件级基线：回执通过才写，删除文件时移除
CREATE TABLE sync_baseline (
  path       TEXT PRIMARY KEY,                -- 相对 resource 的路径
  hash       TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  mtime      INTEGER NOT NULL,                -- UTC 毫秒
  synced_at  INTEGER NOT NULL
);

-- 断点：按任务 + 文件 + 方向记录已传字节
CREATE TABLE sync_resume (
  task_id      TEXT NOT NULL,
  path         TEXT NOT NULL,
  direction    TEXT NOT NULL,                 -- down | up
  offset_bytes INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (task_id, path, direction)
);
CREATE INDEX idx_resume_task ON sync_resume(task_id);

-- 排除清单：与 PC 的 config/exclude.json 条目级合并
CREATE TABLE sync_exclude (
  path       TEXT PRIMARY KEY,
  size_bytes INTEGER NOT NULL,
  deleted_at INTEGER NOT NULL,
  source     TEXT NOT NULL,                   -- phone | pc
  scope      TEXT NOT NULL DEFAULT 'phone',   -- 恒为 phone：只表达这台手机
  state      TEXT NOT NULL,                   -- excluded | restored
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_exclude_state ON sync_exclude(state, updated_at DESC);

-- 待确认：电脑删除 / 拒收，未处理前该路径上下行都跳过
CREATE TABLE sync_pending (
  path        TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,                  -- pcDeleted | uploadRejected
  size_bytes  INTEGER NOT NULL,
  event_at    INTEGER NOT NULL,
  state       TEXT NOT NULL DEFAULT 'pending',-- pending | resolved
  choice      TEXT,                           -- delete | keep | reupload | pushBack
  resolved_at INTEGER
);
CREATE INDEX idx_pending_state ON sync_pending(state, event_at DESC);

-- 同步元信息：schema 版本、上次清理时间、offer 退避、删除事件游标
CREATE TABLE sync_meta (
  key   TEXT PRIMARY KEY,                     -- schemaVersion | lastCleanupAt | offerBackoff:{deviceId} | deletedCursor
  value TEXT NOT NULL
);
```

- `sync_task` 只保留最近 20 条，旧的随清理删除；`sync_resume` 随任务删除。
- 页面读的快照（`pendingItems`、`failureList`、`counts`）全部由这几张表现算，不另存 UI 表。
- `sync_baseline` 与 `sync_exclude` 是「不重复拉取」的两道保险：前者判增量，后者判用户意愿。

### 9.1 表关系

只有任务与断点是真正的父子关系；其余表按路径或单行独立存在，靠业务规则关联：

```mermaid
erDiagram
    sync_task {
        TEXT id PK
        TEXT state
    }
    sync_resume
    sync_baseline {
        TEXT path PK
        TEXT hash
    }
    sync_exclude {
        TEXT path PK
        TEXT state
    }
    sync_pending {
        TEXT path PK
        TEXT kind
    }
    sync_meta {
        TEXT key PK
    }

    sync_task ||--o{ sync_resume : "task_id（逻辑）"
    sync_pending |o--o| sync_exclude : "path（处理结果，逻辑）"
    sync_baseline |o--o| sync_exclude : "path（删除后移除基线）"
```

- **`sync_task → sync_resume`**：一个任务可有多条断点，任务删除时断点一起删；不建 SQL 外键，靠服务在同一事务里清。
- **`sync_pending → sync_exclude`**：用户选「删除 / 保留」会写一条排除；选「重新上传」不写。两者都按 `path` 命中，可各自独立存在。
- **`sync_baseline ↔ sync_exclude`**：同一路径的两种保险——基线判增量，排除判用户意愿；删除文件时移除基线，但不互相级联。
- **`sync_meta` 独立**：键值元信息，删除事件游标以 `deletedCursor` 键存，不单独建表。

## 十、异常

| 场景 | 处理 |
|---|---|
| 准入被拒 | 按错误码给 alert，说明缺哪一项，不重试 |
| PC 提议但已有任务 | 回 `E_BUSY`，不排队；PC 退避后再来 |
| PC 提议但自动同步关 / 未充电 | 回 `E_DEFERRED`，PC 退避重试，最多 5 次 |
| 传一半断网 | 转 `paused`，写断点；恢复只重校验网络 |
| 分片分叉 | 保留两份，`onConflict`；按策略询问或自动取新 |
| 空间不足 | 预检拒绝，给缺口数值 |
| 校验失败 | 重传一次，仍失败进失败列表，保留旧文件 |
| 上传 offset 不符 | 按 PC 返回的实际长度续传，不从头重来（`E_OFFSET`） |
| 整文件回执不符 | 整文件重传一次，仍不符进失败（`E_HASH_MISMATCH`） |
| 上传的文件被电脑拒绝 | 收到 `E_REJECTED`：转成 `uploadRejected` 待确认，不重试、不静默跳过，原件保留 |
| 待确认超过一轮未处理 | 不报错、不影响其它文件；入口常驻同步中心并带计数角标 |
| 目标磁盘不足 | 预检拒绝或 PC 返回 `E_SPACE` 时中止该项，不写半成品 |
| 删除中同步在跑 | 取消该任务项，其余继续 |

## 十一、与其它文档

| 文档 | 关系 |
|---|---|
| [PC 端同步服务](../../pc/sync/index.md) | 对端：manifest、Range、commit、删除事件 |
| [媒体库服务](../library/index.md) | 分片导入、`material.sync_state`、库重建 |
| [播放记录服务](../playback/index.md) | 进度通道的数据来源与回执 |
| [配置服务](../config/index.md) | `config.json` 快照与生效值 |
| [Android 端用户服务](../user/index.md) | 准入校验，只消费结论 |
| [同步中心](../../../ui/android/pages/syncCenter/index.md) | 展示层：进度、失败、存储管理、非同步列表 |
| [配置管理](../../../ui/android/pages/configManagment/index.md) | 策略值、分叉选择、绑定清单的界面 |
