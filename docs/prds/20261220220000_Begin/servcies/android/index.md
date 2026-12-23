# Android 服务总览

Android 端有五个服务，边界按**职责**切，不按页面切：

| 服务 | 一句话职责 | 拥有的表 | 上游依赖 |
|---|---|---|---|
| [用户服务](user/index.md) | 会话、绑定、准入结论 | `auth_session` / `bound_device` / `auth_attempt` / `auth_grant` / `auth_meta` | PC 用户服务 |
| [配置服务](config/index.md) | 配置快照、本机覆盖、安全开关、浏览态 | `config_snapshot` / `config_override` / `security_flag` / `ui_state` / `config_meta` | 无 |
| [媒体库服务](library/index.md) | IP / 物料入库、查询、搜索、存储管理 | `ip_node` / `ip_edge` / `cast_pair` / `tag` / `dimension` / `tag_dimension` / `ip_tag` / `material` / `material_binding` / `search_history` / `library_meta` / `ip_fts` | 读 `playback_record` |
| [播放记录服务](playback/index.md) | 进度、恢复点、待上传标记 | `playback_record` / `playback_meta` | 读 `material` |
| [同步服务](sync/index.md) | 任务、分片导入、差异、merge、删除 | `sync_task` / `sync_baseline` / `sync_resume` / `sync_exclude` / `sync_pending` / `sync_meta` | 用户 / 配置 / 媒体库 / 播放记录 / PC 同步 |

## 服务关系

```mermaid
flowchart LR
    UI["页面与组件（UI）"]

    subgraph ANDROID["Android 服务"]
        USER["用户服务"]
        CONFIG["配置服务"]
        LIB["媒体库服务"]
        PLAY["播放记录服务"]
        SYNC["同步服务"]
    end

    subgraph PC["PC 端服务"]
        PUSER["PC 用户服务"]
        PSYNC["PC 同步服务"]
        PLIB["PC 资源库服务"]
        PCONF["PC 配置服务"]
        PCRAWL["PC 抓取服务"]
    end

    UI --> USER
    UI --> CONFIG
    UI --> LIB
    UI --> PLAY
    UI --> SYNC

    SYNC -->|"verifySession 准入"| USER
    SYNC -->|"getEffective 策略"| CONFIG
    SYNC -->|"importFragment / getMaterials"| LIB
    SYNC -->|"exportPending / ack / applyRemote"| PLAY
    LIB -->|"只读播放记录（回卷）"| PLAY
    PLAY -->|"只读物料的时长 / 路径"| LIB

    USER -->|"登录 / 绑定 / 许可"| PUSER
    SYNC -->|"manifest / file / 进度 / 删除"| PSYNC
```

## 关系规则

- **UI 只调服务**：页面不直接读写表，也不自己拼同步或搜索逻辑；状态由服务广播，页面只渲染。
- **写走接口，读可跨表**：跨服务写只走接口；只读互查只有两处（媒体库读 `playback_record` 做回卷，播放记录读 `material` 取时长 / 路径）。唯一跨服务写是 `material.sync_state`，由同步服务维护，媒体库查询侧只读。
- **双向只读不构成写循环**：媒体库与播放记录互相只读，但都不写对方表；同步服务是唯一同时驱动两者的服务。
- **配置不反向依赖同步**：同步启动时取一次 `getEffective()`，任务期间不重读；配置变更只广播，不直接改任务。
- **用户服务不碰内容**：只给同步服务一个 `Grant / Denial`，不读媒体库、不读同步表。
- **PC 端是外部边界**：Android 服务不读 PC 数据库，只按 [PC 同步服务](../pc/sync/index.md) 与 [PC 用户服务](../pc/user/index.md) 的端点交互；PC 侧的资源库与抓取服务不直接对手机开放，只影响下发内容。

## 一次同步任务的依赖链

```mermaid
sequenceDiagram
    participant UI as 页面
    participant SYNC as 同步服务
    participant USER as 用户服务
    participant CONFIG as 配置服务
    participant LIB as 媒体库服务
    participant PLAY as 播放记录服务

    UI->>SYNC: start
    SYNC->>USER: verifySession(deviceId)
    USER-->>SYNC: Grant / Denial
    SYNC->>CONFIG: getEffective()
    CONFIG-->>SYNC: 生效策略（本次任务冻结）
    SYNC->>LIB: importFragment / getMaterials
    LIB-->>SYNC: 库状态与物料清单
    SYNC->>PLAY: exportPending()
    PLAY-->>SYNC: 待上传进度
    SYNC-->>UI: 状态快照（进度 / 计数 / 待确认）
```

- 顺序不能换：先准入、再取策略、再算差异；进度上传在阶段 2，失败不回滚已完成文件。
- 任一服务失败只影响自己那块：用户拒绝 → 任务不开始；库导入失败 → 保留旧库；进度失败 → 保持 `dirty` 标记重试。

## 与其它文档

| 文档 | 关系 |
|---|---|
| [types/android/pages.md](../../types/android/pages.md) | 页面契约：服务返回的读取模型 |
| [types/android/ui.md](../../types/android/ui.md) | 通用视图块：分页、分组、记录、同步条目 |
| [ui/android/pages/layout/index.md](../../ui/android/pages/layout/index.md) | 页面骨架与底部导航 |
| [PC 端同步服务](../pc/sync/index.md) | Android 同步服务的对端 |
| [PC 端用户服务](../pc/user/index.md) | Android 用户服务的对端 |
| [PC 服务总览](../pc/index.md) | PC 五个服务的边界与依赖方向 |
| [错误码](../../errors.md) | 全项目错误码与重试约定 |
