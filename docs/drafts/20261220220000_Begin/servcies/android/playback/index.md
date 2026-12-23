# 播放记录服务 · Android 端

手机侧的**播放状态账本**：记录每个可播 IP 的进度、给首页与记录页提供列表、维护恢复点、维护待上传标记。它不播放、不查内容详情、不做网络传输。

播放器只上报「播到哪了」，同步服务只负责把进度批次搬去 PC；本服务是两者之间唯一的数据源。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 记录进度、时长、完成标记 | 不控制播放器、不解码 |
| 首页播放记录、记录页列表、回卷数据 | 不查 IP 详情（读 [媒体库](../library/index.md)） |
| 恢复点 `getResume(ipId)` | 不写 `material` / `ip_node` |
| 删除单条、清空全部 | 不删文件、不写排除清单 |
| 维护待上传标记（供同步服务取） | 不发网络请求、不算差异 |
| 进度合并（按 `updatedAt`） | 不写同步基线 |

- **记录粒度**：只落终端 IP——电影、单集、短视频、单曲、章节；「一本 / 一季」是查询时回卷，不落表。
- **一条 IP 一条记录**：同一 IP 反复播放只更新，不追加历史。
- 首页最多每组 2 张、记录页按更新时间倒序，都由查询参数决定，不存字段。

## 二、对外接口

| 接口 | 返回 / 作用 | 调用方 |
|---|---|---|
| `recordProgress(ipId, positionMs, durationMs)` | 写入或更新一条记录 | 播放器 |
| `getResume(ipId)` | 恢复位置（毫秒）；无记录返回 0 | 详情页、播放器 |
| `listRecent(scope, limit)` | `PlaybackRecordVM[]` | 首页、记录页 |
| `deleteRecord(ipId)` | 删除一条 | 首页长按、记录页 |
| `clearAll(scope?)` | 清空全部或某类 | 记录页「清空全部」 |
| `exportPending(limit)` | 待上传批次（`dirty = 1` 的记录） | **同步服务**（进度通道） |
| `ackPending(ids)` | 清 `dirty` 并写 `uploaded_at` | **同步服务** |
| `applyRemote(entries)` | 合并 PC 回传的进度 | **同步服务** |
| `onProgressChanged` | 变更广播 | 首页、记录页 |

- `listRecent` 只返回记录本身；回卷成季 / 专辑由媒体库拼装 `PlaybackGroupVM`。
- `applyRemote` 按 `(ipId)` 合并，`updatedAt` 晚者胜；计数类字段取大（与同步服务的进度合并规则一致）。

## 三、记录规则

| 项 | 约定 |
|---|---|
| 完成判定 | `positionMs / durationMs ≥ 95%` 即 `finished`，不自动删除 |
| 播放次数 | 一次完整播放（≥ 95% 或播完）计 1，写入 `play_count`；同一次播放的暂停 / 续播不重复计，拖动不计 |
| 最小写入间隔 | 播放中每 5 秒或暂停 / 退出时各写一次，避免高频写库 |
| 时长来源 | 优先物料 `duration_ms`；缺失时用播放器上报值 |
| 删除记录 | 只删记录，不动文件；下次播放会重新生成 |
| 清空 | 只清 `playback_record`，不动媒体库表 |
| 时间基准 | 全部 UTC 毫秒，与同步服务一致 |
| 文件缺失 | 记录保留；展示时由媒体库补 `missing`，点击给 alert |

## 四、表结构（SQLite / Room）

```sql
-- 每个终端 IP 一条，主键即 IP
CREATE TABLE playback_record (
  ip_id        TEXT PRIMARY KEY,
  position_ms  INTEGER NOT NULL DEFAULT 0,
  duration_ms  INTEGER NOT NULL DEFAULT 0,
  finished     INTEGER NOT NULL DEFAULT 0,
  play_count   INTEGER NOT NULL DEFAULT 0,     -- 完整播放次数，排行用
  dirty        INTEGER NOT NULL DEFAULT 0,     -- 1 = 待上传，同步服务取走并回执
  uploaded_at  INTEGER,                        -- 最近一次上传成功时间
  updated_at   INTEGER NOT NULL,               -- UTC 毫秒，冲突比较用
  device_id    TEXT,                           -- 产生该条进度的设备（本机或对端）
  origin       TEXT NOT NULL DEFAULT 'local'   -- local | remote
);
CREATE INDEX idx_record_updated ON playback_record(updated_at DESC);
CREATE INDEX idx_record_dirty ON playback_record(dirty, updated_at);

-- 服务元信息：schema 版本、上次清理时间
CREATE TABLE playback_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

- `playback_record` 不存标题、封面、集号：这些来自媒体库，避免同一内容两处维护。
- `dirty` 是唯一的上传信号：写入进度时置 1，`ackPending` 清零并写 `uploaded_at`；失败保持 1，下次按 `updated_at` 取最新。
- 冲突合并只比较 `updated_at`，同时间取本地，避免同秒互相覆盖。

### 4.1 表关系

`ip_node` 属于媒体库，这里是**跨服务的逻辑引用**，不建 SQL 外键：

```mermaid
erDiagram
    ip_node {
        TEXT id PK
    }
    playback_record {
        TEXT ip_id PK
        INTEGER position_ms
        INTEGER play_count
        INTEGER updated_at
    }
    playback_meta {
        TEXT key PK
        TEXT value
    }

    ip_node ||--o| playback_record : "ip_id（逻辑）"
```

- **`playback_record` 与 `ip_node` 是一对零或一**：一个可播 IP 最多一条记录；IP 被删除后记录保留（展示时压暗），所以不建级联外键。
- **`dirty` 不是一张表**：它是 `playback_record` 上的待上传标记；`exportPending` 取 `dirty=1`，`ackPending` 清零，失败保持 1，自然按 `updated_at` 取最新。
- **`playback_meta` 独立**：只放 schema 版本、上次清理时间，不与任何表关联。
- 两张表都不引用 `material` / `sync_baseline`：进度只认 IP，文件是否在本机由媒体库的 `sync_state` 判断。

## 五、数据所有权

| 表 | 写方 | 读方 |
|---|---|---|
| `playback_record` | 播放记录服务（播放器上报、同步回传、删除命令） | 媒体库聚合、首页、记录页、同步服务（`dirty=1`） |
| `playback_meta` | 播放记录服务 | 播放记录服务 |

- 媒体库只读 `playback_record` 拼 `PlaybackGroupVM`，不写进度。
- 同步服务不得直接改 `playback_record`，只能调 `applyRemote`。

## 六、异常

| 场景 | 处理 |
|---|---|
| IP 已被删除 | 记录保留，展示时压暗；用户删除记录或清空时清掉 |
| 时长缺失 | 用 0 占位，完成判定跳过，避免 0 除 |
| 待上传积压 | 按 `updated_at` 分批，最多 200 条一次；上传成功才清 `dirty` |
| 回传时间戳早于本地 | 忽略，不覆盖较新进度 |
| 数据库写失败 | 内存保留最后一次进度，下次暂停 / 退出时重试一次 |

## 七、与其它文档

| 文档 | 关系 |
|---|---|
| [通用视图层](../../../types/android/ui.md) | `PlaybackRecordVM` / `PlaybackGroupVM` |
| [媒体库服务](../library/index.md) | 提供 IP、物料与回卷所需的季 / 专辑 |
| [同步服务](../sync/index.md) | 进度通道的搬运方；只调本服务接口 |
| [首页](../../../ui/android/pages/home/index.md) | 播放记录的展示规则 |
| [记录页](../../../ui/android/pages/records/index.md) | 清空全部、单条删除的交互 |
