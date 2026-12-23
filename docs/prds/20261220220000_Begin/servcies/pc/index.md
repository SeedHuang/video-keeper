# PC 服务总览

PC 端有五个服务，边界按**职责**切，不按页面切。与 Android 的差别只有两处：没有播放记录服务（PC 不内置播放器，预览交给系统播放器或 mpv），多一个抓取服务；另外 PC 同时是**账号权威**与**资源源头**。

| 服务 | 一句话职责 | 拥有 | 上游依赖 |
|---|---|---|---|
| [用户服务](user/index.md) | 注册登录、会话、二维码、设备绑定、准入结论 | 账号 / 会话 / 绑定 / 许可（`user.db`） | 无（账号权威） |
| [配置服务](config/index.md) | `PCSettings`、`config.json` 生成、白名单与端口、资源根目录 | `%USERPROFILE%\.video-keeper\config.json`、`resource/config/` | 无 |
| [资源库服务](library/index.md) | 扫描、探测、物料、分片生成、爬虫结果合并 | `resource/{media,ipinfo}`、`library_*`（见该文第九节） | 配置服务 |
| [同步服务](sync/index.md) | 监听、manifest、传输、删除事件、拒收清单 | 本地库：删除事件 / 拒收清单 / hash 缓存（见该文 9.1） | 用户 / 配置 / 资源库 |
| [抓取服务](crawler/index.md) | 站点元数据抓取、字幕抓取、待确认结果 | `crawl_*` / `subtitle_*`（独立 sidecar 库） | 配置服务 |

## 服务关系

```mermaid
flowchart LR
    UI["Electron 页面（UI）"]

    subgraph PCSVC["PC 服务"]
        USER["用户服务"]
        CONFIG["配置服务"]
        LIB["资源库服务"]
        SYNC["同步服务"]
        CRAWL["抓取服务"]
    end

    subgraph PHONE["Android 端"]
        AUSER["Android 用户服务"]
        ASYNC["Android 同步服务"]
    end

    UI --> USER
    UI --> CONFIG
    UI --> LIB
    UI --> SYNC
    UI --> CRAWL

    SYNC -->|"verifySession 准入"| USER
    SYNC -->|"读策略 / 白名单"| CONFIG
    SYNC -->|"只读 manifest 数据"| LIB
    LIB -->|"文件变动 / 删除通知"| SYNC
    CRAWL -->|"confirmed 结果交合并"| LIB
    LIB -->|"读资源根目录"| CONFIG

    AUSER -->|"登录 / 绑定 / 许可"| USER
    ASYNC -->|"manifest / file / 进度 / 删除"| SYNC
```

## 关系规则

- **文件系统是唯一权威**：`resource` 上的文件才是真相；`library_*` 是可随时重建的索引，`ipinfo` 分片是**权威元数据、不可重建**，重建索引不得覆盖它。任何服务不得只改库不改盘。
- **写走接口，读可跨表**：跨服务写只走对方接口；`sync` 读 `ipinfo` 与白名单，`library` 读配置，都是只读。
- **只有一个写方**：`resource/media` 由用户与 `library` 写，`resource/ipinfo` 只由 `library` 写，`resource/config/config.json` 只由 `config` 写、`resource/config/exclude.json` 只由 `sync` 写，删除事件与拒收清单只由 `sync` 写。
- **抓取不直接入库**：`crawler` 只产出 `pending` 结果，确认后由 `library` 合并；它不写 `ipinfo`、不写媒体文件（字幕除外，落 `media/subtitles` 后同样经 `library` 建物料）。
- **配置不反向依赖**：服务启动时读一次配置，变更走广播；配置服务不去指挥同步任务。
- **用户只给结论**：`sync` 只拿 `Grant / Denial`，不读账号表；账号表不进 `resource`、不参与同步。
- **没有播放服务**：PC 不做进度、不做恢复点；预览用系统播放器或独立 mpv（见 [core/pc](../../core/pc/index.md)），预览状态不回写媒体库。

## 一次入库的依赖链

```mermaid
sequenceDiagram
    participant U as 用户
    participant L as 资源库服务
    participant S as 同步服务
    participant P as 手机

    U->>L: 把文件放进 resource/media
    L->>L: 扫描（30 秒合并窗口）→ ffprobe → 物料与绑定
    L->>L: 生成 ipinfo 分片，dataVersion+1
    L-->>S: 文件变动通知（新增 / 修改）
    P->>S: GET /sync/manifest
    S-->>P: 路径 / 大小 / mtime / 分片版本
    P->>S: GET /sync/file（Range）
    S-->>P: 206 分块
```

- 顺序不能换：先落盘再扫描，先探测再生成分片，先有分片才谈 manifest。
- `library` 只通知「哪些路径变了」，不驱动同步；要不要传、什么时候传由手机决定。
- 探测失败不阻塞分片：物料先以 `probe_state=pending` 入库，后续补探。

## 与 Android 服务的对应

| 职责 | Android | PC |
|---|---|---|
| 账号与会话 | 登录、生物识别、扫码授权 | 注册、密码、二维码、绑定（权威） |
| 配置 | 快照 + 本机覆盖 | 源配置 + 白名单 + 端口 |
| 媒体库 | 导入分片、查询、搜索 | 扫描、探测、生成分片 |
| 播放进度 | 记录与待上传 | 无 |
| 同步 | 执行任务、算差异、merge | 响应请求、发删除事件 |
| 抓取 | 无 | 元数据 + 字幕 |

## 与其它文档

| 文档 | 关系 |
|---|---|
| [core/pc](../../core/pc/index.md) | 核心能力：探测、转码、预览，不做业务状态 |
| [resource-management.md](../../resource-management.md) | 资源目录、端口、配置文件的约定 |
| [types/pc/index.md](../../types/pc/index.md) | PC 读取模型与页面契约 |
| [types/ui.md](../../types/ui.md) | 跨端视图基元 |
| [Android 服务总览](../android/index.md) | 对端服务边界 |
| [错误码](../../errors.md) | 全项目错误码与重试约定 |
| [安装与分发](../../distribution.md) | 安装版、sidecar 打包与升级 |
