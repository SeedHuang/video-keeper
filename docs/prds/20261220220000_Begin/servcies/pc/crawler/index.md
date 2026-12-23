# 爬虫服务 · PC 端

PC 端的**抓取 sidecar**：按「站点配方」抓取视频 / 音频条目，落成待合并的元数据；同时按 provider 抓外挂字幕。两者都先落 staging，等待确认后再进入 `ipinfo`。

它不嵌在 Electron 渲染进程里，也不直接写 Android 媒体库；Electron 只负责启动、守护和展示结果。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 抓取公开页面 / 官方 API，产出结构化条目 | 不绕过登录、DRM、付费墙 |
| 队列、去重、限速、重试、断点续跑 | 不播放、不转码、不生成缩略图 |
| 保存原始响应与来源 URL | 不直接写 `resource` / `ip_node` / 手机库 |
| 抓取外挂字幕并落盘为物料 | 不生成、不翻译、不处理内嵌硬字幕 |
| 提供本地 HTTP API 给 Electron | 不监听公网、不接受局域网外部请求 |
| 任务持久化与恢复 | 不替用户决定元数据覆盖 |

- **抓取与入库分离**：结果先落 staging 表，经匹配与确认后才进入 PC 的 `ipinfo` 生成流程。
- **单实例**：同一台 PC 只允许一个 crawler sidecar；Electron 用单实例锁 + 端口/令牌发现。
- **浏览器惰性启动**：sidecar 可以先起，Playwright/Chromium 在第一个任务时才启动；空跑不占大内存。
- **引擎可替换**：默认 Crawlee + Playwright；Firecrawl / Crawl4AI 可通过同一套 API 适配，不改变 Electron 与任务表的契约。

## 二、进程模型与生命周期

```text
Electron 主进程（CrawlerSupervisor）
  ├─ app.whenReady() 后 spawn sidecar（port=0，一次性 token）
  ├─ 读 stdout 握手：{ port, token }
  ├─ 健康检查 GET /health
  ├─ 崩溃重启（退避，最多 3 次）
  └─ 退出前 GET /jobs?state=running,queued，决定是否弹窗

crawler sidecar（Node/TS + Crawlee + Playwright）
  ├─ 本地 HTTP，仅 127.0.0.1
  ├─ SQLite：任务、配方、结果
  └─ 浏览器上下文按任务创建，任务结束释放
```

### 2.1 启动

1. `app.requestSingleInstanceLock()` 失败时，把已有窗口拉到前台，不再启动第二个 sidecar。
2. 设置好 `resource` 目录后再启动；未设置目录时只显示引导，不空跑爬虫。
3. 端口用 `0` 让系统分配，避免固定端口冲突；token 只保存在主进程内存。
4. 启动时把上次残留的 `running` 任务标为 `interrupted`，按检查点续跑或等用户确认。
5. 启动时清理孤儿进程：按上次记录的 PID / 端口探测，不重复起实例。

### 2.2 关闭

| 操作 | 行为 |
|---|---|
| 点窗口 X | **收起到托盘**，任务继续；不提供「关闭即退出」，退出只能走托盘右键 |
| 托盘 / 菜单「退出」 | 检查 `running + queued`：为 0 直接退出；> 0 弹窗 |
| 系统关机 / 注销 | 不保证弹窗；任务表持久化，下次启动恢复 |

弹窗不用「是 / 否」，用三个动词：

```text
还有 N 个抓取任务未完成
关闭守藏会停止抓取；已完成的数据已保存，未完成任务下次启动可继续。
[继续抓取]  [暂停并退出]  [强制退出]
```

- **继续抓取**：取消退出，窗口隐藏到托盘，任务继续。
- **暂停并退出**：把 `running` 置 `paused`，优雅停浏览器与服务，下次启动继续。
- **强制退出**：停进程树，`running` 置 `interrupted`，下次从检查点恢复。

`paused` 不计入「未完成」数量，否则用户每次退出都会被拦。

```mermaid
sequenceDiagram
    participant U as 用户
    participant E as Electron 主进程
    participant C as 爬虫 sidecar

    U->>E: 托盘「退出」
    E->>C: GET /jobs?state=running,queued
    C-->>E: N
    alt N = 0
        E->>C: POST /shutdown
        E-->>U: 退出
    else N > 0
        E-->>U: 弹窗（继续抓取 / 暂停并退出 / 强制退出）
        U->>E: 暂停并退出
        E->>C: POST /jobs/pause-all
        E->>C: POST /shutdown（等待 5s）
        E-->>U: 退出
    end
```

### 2.3 优雅停止与强杀

1. `POST /shutdown`，服务停止接新任务，等当前任务到检查点。
2. 最多等 5 秒；超时由 Electron 杀进程树。
3. Windows 下 `child.kill()` 不一定能杀掉 Playwright 子进程，需要 `taskkill /PID <pid> /T /F` 兜底。
4. 任何时候被强杀，任务表中的 `running` 都会在下次启动转为 `interrupted`，不假装成功。

### 2.4 完成与失败通知

sidecar 在任务进入 `done` / `failed` 时发一条事件，Electron 主进程转成 Windows 通知；通知失败不影响任务状态。

| 事件 | 通知标题 | 正文 |
|---|---|---|
| `job.finished` + `done` | 抓取完成 · 配方名 | 本次产生 N 条结果，待确认 |
| `job.finished` + `failed` | 抓取失败 · 配方名 | 失败原因（截断 60 字） |

- **合并**：5 秒窗口内同状态的多条任务合成一条「N 个抓取任务完成 / 失败」，不逐条轰炸。
- **点击**：聚焦窗口并跳抓取页，定位到对应任务；不直接确认或删除任何结果。
- 暂停、取消、强制退出不通知：这些是用户主动行为。
- 通知权限被系统关闭时静默降级，只在设置页状态里体现，不弹二次提示。

## 三、对外 API

| 接口 | 作用 |
|---|---|
| `GET /health` | 存活与版本；Electron 启动握手用 |
| `GET /sources` | 可用配方清单：`id`、`name`、`engine`、`enabled`、`match`、`version`；新建抓取与配方库共用 |
| `POST /sources` | 新建配方：YAML / JSON 正文 + `enabled`；`id` 重复返回 409，成功后 `version = 1` |
| `PUT /sources/:id` | 更新配方：校验通过才写，`version + 1`；运行中任务仍用创建时的快照 |
| `DELETE /sources/:id` | 删除配方：被运行中任务引用不阻止，任务用快照跑完 |
| `POST /sources/validate` | 干跑：`{ sourceId?, yaml?, url, overrides? }` → `{ ok, itemCount?, samples?, fieldErrors, selectorErrors, recipeErrors }`；不落库 |
| `POST /jobs` | 创建任务：`{ sourceId, url, overrides?, draftId }`；校验过期返回 422，同一 `sourceId + url` 幂等 |
| `GET /jobs?state=running,queued` | 退出前统计未完成任务 |
| `GET /jobs/:id` | 进度、当前 URL、失败原因 |
| `POST /jobs/:id/pause` / `resume` / `cancel` | 单任务控制 |
| `POST /jobs/pause-all` | 退出前批量暂停 |
| `GET /results?jobId=&status=` | 待确认 / 已合并结果 |
| `POST /subtitle-jobs` | 创建补字幕任务：`ipId` 或批量 `ipIds`，provider 默认 `assrt` |
| `GET /subtitle-jobs?state=&ipId=` | 字幕任务与候选、落盘状态 |
| `POST /subtitle-jobs/:id/retry` | 重试 `failed` / `no_match` 的一条 |
| `POST /shutdown` | 优雅停止 |

- 只监听 `127.0.0.1`；每次启动生成新 token，Electron 通过 `Authorization` 传入。
- 任务创建幂等：同一 `sourceId + url` 在 `queued/running` 时返回已有任务，不重复抓。
- **干跑不是必填步骤**：`POST /jobs` 只要求 `sourceId` 与 `url`；`draftId` 用于把「刚刚干跑通过」的结果绑定到这次提交，过期（10 分钟）返回 422，防止配方改过还拿旧结论提交。
- **配方版本快照**：任务创建时把 `recipe_json` 与 `version` 一并写入任务；之后改配方只影响新任务，运行中的任务不换配方。

## 四、表结构（SQLite / Room）

```sql
-- 站点配方：抓什么、怎么抓、字段怎么映射
CREATE TABLE crawl_source (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  recipe_json TEXT NOT NULL,               -- YAML/JSON 的规范化结果
  version     INTEGER NOT NULL DEFAULT 1,  -- 每次保存 +1
  enabled     INTEGER NOT NULL DEFAULT 1,
  updated_at  INTEGER NOT NULL
);

-- 任务：可暂停、可恢复、可中断
CREATE TABLE crawl_job (
  id              TEXT PRIMARY KEY,
  source_id       TEXT NOT NULL,
  source_version  INTEGER NOT NULL,        -- 创建时的配方版本；运行中不受编辑影响
  state           TEXT NOT NULL,           -- queued | running | paused | done | failed | interrupted | canceled
  entry_url       TEXT NOT NULL,
  total_items     INTEGER,
  done_items      INTEGER NOT NULL DEFAULT 0,
  checkpoint_json TEXT,                    -- 下一页游标 / 已处理 URL / 浏览器 storage 引用
  error           TEXT,
  created_at      INTEGER NOT NULL,
  started_at      INTEGER,
  finished_at     INTEGER
);
CREATE INDEX idx_job_state ON crawl_job(state, created_at);

-- 抓取结果：先 staging，匹配确认后才进 ipinfo
CREATE TABLE crawl_result (
  id             TEXT PRIMARY KEY,
  job_id         TEXT NOT NULL,
  source_url     TEXT NOT NULL,
  payload_json   TEXT NOT NULL,            -- 规范化后的字段
  confidence     REAL,                     -- 与本地文件的匹配置信度
  match_status   TEXT NOT NULL,            -- pending | matched | confirmed | rejected
  matched_ip_id  TEXT,                     -- 确认后指向本地 IP
  created_at     INTEGER NOT NULL
);
CREATE INDEX idx_result_job ON crawl_result(job_id, match_status);

-- 字幕任务：一个 IP 一条待办，按状态推进
CREATE TABLE subtitle_job (
  id          TEXT PRIMARY KEY,
  ip_id       TEXT NOT NULL,               -- 逻辑引用，指向 PC 媒体索引
  provider    TEXT NOT NULL DEFAULT 'assrt',
  query       TEXT NOT NULL,               -- 片名 + 年份，或原始文件名
  state       TEXT NOT NULL,               -- queued | running | no_match | done | failed | skipped
  attempts    INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  created_at  INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX idx_sjob_state ON subtitle_job(state, created_at);

-- 字幕候选：一条任务可有多条候选，只有 bound 的才成为物料
CREATE TABLE subtitle_result (
  id              TEXT PRIMARY KEY,
  job_id          TEXT NOT NULL,
  provider_sub_id TEXT NOT NULL,
  lang            TEXT,
  title           TEXT,
  score           REAL,
  state           TEXT NOT NULL,           -- candidate | downloaded | bound | rejected
  local_path      TEXT,                    -- 相对 resource/media/subtitles
  source_url      TEXT,
  created_at      INTEGER NOT NULL
);
CREATE INDEX idx_sres_job ON subtitle_result(job_id, state);

-- 元信息：schema 版本、上次清理时间
CREATE TABLE crawl_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

### 4.1 表关系

```mermaid
erDiagram
    crawl_source ||--o{ crawl_job : "source_id"
    crawl_job ||--o{ crawl_result : "job_id"
    subtitle_job ||--o{ subtitle_result : "job_id"
```

- 一个配方可产生多个任务；一个任务产生多条结果。
- `crawl_result.matched_ip_id` 是**逻辑引用**，指向 PC 的媒体索引，不建外键。
- 删除任务不级联删配方；结果保留到清理周期，便于回溯来源。
- 字幕任务与元数据任务**互不依赖**：`subtitle_job` 不引用 `crawl_job`，一条视频可以只补字幕不重抓元数据。
- `subtitle_result.state = bound` 的那条才对应磁盘上的字幕文件与 `material` 行，其余候选可随时清理。

## 五、抓取配方（通用「抓什么」）

不按站点写死代码，配方描述入口、分页、字段、限速与归一化：

```yaml
id: example-movie-site
name: 示例电影站
match: "https://example.com/movie/*"
engine: browser            # http | browser
list:
  url: "https://example.com/movies?page={page}"
  item: ".movie-item"
  pagination: { type: "page", max: 50 }
fields:
  title:  { from: "css", selector: ".title", type: "text" }
  year:   { from: "css", selector: ".year", type: "number" }
  poster: { from: "attr", selector: "img", attr: "src" }
  rating: { from: "jsonld", path: "aggregateRating.ratingValue" }
  tags:   { from: "css", selector: ".tags a", type: "list" }
normalize:
  target: "Movie"          # Movie / TVSeries / Season / Episode / Music / Album / Audiobook
  map: { title: "zhName", year: "releaseYear", poster: "poster" }
rate: { concurrency: 2, delayMs: 800 }
```

| 能力 | 约定 |
|---|---|
| 取数方式 | `css` / `xpath` / `jsonld` / `api`；有官方 API 优先 `api` |
| 字段类型 | `text` / `number` / `attr` / `list` / `html` |
| 分页 | `page` / `cursor` / `nextSelector`；必须能落检查点 |
| 限速 | 并发 ≤ 2、请求间隔可配；同一域名串行 |
| 归一化 | 只映射到项目类型，不直接生成库表 |
| 失败 | 单条目失败不终止任务；连续失败超阈值暂停任务 |
| 来源 | 每条结果带 `source_url`、抓取时间、引擎、置信度 |

### 5.1 内置模板

配方库新建时可从模板起步；模板只给结构，不含真实站点与选择器。

| 模板 | 适用 | 关键点 |
|---|---|---|
| `generic-list` | 普通列表页 | `page` 分页、css 取字段、最少必填 |
| `json-api` | 有公开 JSON API | `from: api`、路径映射、不启浏览器 |
| `jsonld-page` | 详情页带结构化数据 | 列表 css、字段 `from: jsonld` |
| `cursor-list` | 无限滚动 / 游标 | `cursor` 分页、必须有终止条件 |

- 内置示例 `example-movie-site` 只指向 `example.com`，**不预置真实影视站**。
- 「从模板新建」生成草稿后仍要试跑与保存；模板不替用户验证站点。
- 模板随应用升级，不覆盖用户已保存的配方。

## 六、字幕抓取（当前只接 assrt）

只做外挂字幕的「搜索 → 详情 → 下载 → 落盘 → 绑定」，不生成、不翻译、不做 OCR。第一版只接 assrt：中文覆盖最好且免费，接入成本最低；OpenSubtitles / SubDL 后续按同一套 provider 接口加，不改队列表和 UI。

### 6.1 provider 接口

每个 provider 只暴露三个方法，调用方不写 `if (provider === 'assrt')`：

| 方法 | 作用 | 关键参数 |
|---|---|---|
| `search(query)` | 拿候选列表 | 片名 / 文件名 / hash |
| `detail(subId)` | 拿语言、格式、下载地址 | provider 内部 ID |
| `download(url)` | 取压缩包或字幕文件 | 下载地址 |

- provider 自己声明：是否需要 token、限速、额度、支持语言。
- 凭证在 provider 内封装：assrt 用 `token=`，OpenSubtitles 用 `Api-Key` + `User-Agent`，上层不感知差异。

### 6.2 触发与顺序

| 触发 | 说明 |
|---|---|
| 入库后自动 | 新视频物料入库且没有中文字幕 → 入队 |
| 手动补 | 详情页 / 资源管理对单个 IP 发起 |
| 批量补 | 选中多个 IP 一次入队，仍逐条过限速 |

- 入队前先看本地：同目录 `*.zh.srt`、已绑定的字幕物料、内嵌字幕轨，有就 `skipped`。
- 「片名 + 年份」的搜索结果缓存 7 天，窗口内同一部片不重复请求。
- 只补视频，音频歌词不走这里。

### 6.3 流程

```mermaid
flowchart LR
    A["视频物料入库"] --> B{"已有中文字幕"}
    B -->|有| Z["skipped"]
    B -->|无| C{"搜索结果缓存命中"}
    C -->|是| D["取候选"]
    C -->|否| E["assrt /v1/sub/search"]
    E --> D
    D --> F["打分：片名 / 文件名 / hash"]
    F --> G{"分数达标"}
    G -->|否| Y["no_match，不自动重试"]
    G -->|是| H["/v1/sub/detail"]
    H --> I["下载 → 解出 srt / ass"]
    I --> J["落 resource/media/subtitles"]
    J --> K["写 material + material_binding"]
```

### 6.4 限速与配额

- **5 次/分钟**，取自账号面板实际值（官方文档写的 20 是初始档，不可依赖），且 token 与 IP 共享额度。
- 搜索、详情、下载**共用一个令牌桶**，不是每类各 5 次；并发固定为 1。
- 只能由 sidecar 出网：手机端不直连，避免两边互相偷额度。
- 余量写 `crawl_meta`：`assrt.quota.remaining`、`assrt.quota.resetAt`；重启后接着算，不重新开窗。
- 命中 `30900 exceeding request limits` → 任务退回 `queued`，按窗口退避，**不计失败**。
- token 存本机配置，不入仓库、不同步手机、不写日志；空 token 时字幕功能禁用而不是反复 401。

### 6.5 匹配与落盘

| 项 | 约定 |
|---|---|
| 打分 | 片名 + 年份命中 40、文件名（release 组 / 分辨率）命中 30、hash 精确 50 |
| 阈值 | ≥ 60 自动绑定；40–59 进待确认；< 40 丢弃 |
| 落盘 | `resource/media/subtitles/<ipId>/<lang>.<ext>`，压缩包只取与视频同名的字幕 |
| 多语言 | 每个语言留一份，不合并成双语文件 |
| 写库 | `material`（字幕、`lang` 有值、`duration_ms` 空）+ `material_binding`（`role=subtitle`） |
| 覆盖 | 已有同语种字幕不覆盖，除非用户在待确认里选替换 |
| 下发 | 手机不抓字幕，只按同步白名单 `media/subtitles` 拿文件 |

- 字幕文件与视频同 IP 绑定后，Android 侧只是多一条 `material`，播放器的字幕弹层自动多一项，不需要新接口。

### 6.6 失败分类

| 类型 | 记法 | 后续 |
|---|---|---|
| 没搜到 / 分数不够 | `no_match` | 不自动重试，用户可手动 `retry` |
| 配额超限（30900） | 保持 `queued` | 窗口退避，不计失败 |
| token 无效 / 空 | `failed` + `auth` | 提示配置，暂停队列 |
| 网络 / 5xx | `failed` | 退避重试 3 次后停下 |
| 包内无可用字幕 | `no_match` + 原因 | 不重试，记录来源 URL |
| 磁盘写失败 | `failed` | 停止队列并提示，不吞错 |

## 七、与 Electron 的契约

- **主进程**：`CrawlerSupervisor` 负责 spawn、握手、健康检查、重启、退出检查；renderer 只调主进程暴露的 IPC。
- **renderer 不直连 sidecar 端口**：避免 token 泄露到页面；所有请求经主进程转发。
- **状态展示**：任务列表、进度、失败原因、待确认结果由主进程推送；托盘图标显示运行中/暂停。
- **退出**：`before-quit` 拦截一次，异步弹窗；用 `isQuitting` 防止重复触发。
- **设置**：「关闭窗口时」= 收起到托盘 / 直接退出；默认收起。
- **更新**：sidecar 与 Electron 同版本号、随安装包一起替换；协议版本不兼容时拒绝启动并提示更新。

## 八、结果合并

1. 抓取结果落 `crawl_result`，状态 `pending`。
2. 按标题、年份、季集号、时长与本地文件匹配；能唯一命中则 `matched`，否则保持 `pending`。
3. UI 展示待确认列表，用户确认后写 `confirmed` 并关联 `matched_ip_id`。
4. PC 的元数据生成流程只消费 `confirmed` 的结果，生成 / 更新 `ipinfo` 分片。
5. 手机端通过既有同步链路拿到元数据；爬虫不直接写手机库。

- 低置信度不自动覆盖已有元数据；宁可让用户点一下。
- 抓取失败与「没匹配到」是两种状态，不能都记成 failed。

## 九、异常与恢复

| 场景 | 处理 |
|---|---|
| sidecar 崩溃 | Electron 退避重启，最多 3 次；任务表保留，`running` 转 `interrupted` |
| 浏览器崩溃 | 当前任务暂停，重建上下文后从检查点继续 |
| 端口被占 | 用 `port=0`；启动失败重试一次，再失败提示 |
| 孤儿进程 | 启动时按 PID / 端口探测并清理，不重复起实例 |
| 系统关机 / 断电 | 不保证弹窗；下次启动恢复 `interrupted` |
| 任务长期失败 | 连续失败达到阈值自动暂停，提示查看配方 |
| 登录态失效 | 任务暂停并提示重新授权，不反复重试 |
| 字幕配额超限 | 任务回 `queued`，按分钟窗口退避；不计失败、不弹错误 |
| 字幕 token 为空 | 字幕功能整体禁用，提示去设置里填，不发请求 |
| 字幕包损坏 / 无字幕 | 记 `no_match` 并留来源 URL，不重试 |

## 十、合规与风控

- 只抓公开页面，遵守 robots / ToS / 限速；不绕过登录、DRM、付费墙。
- 优先官方 API；站点禁止抓取时不做技术绕过。
- 抓取结果保留来源 URL 与时间，便于追溯与删除。
- 不把抓取到的封面、简介直接对外分发，除非确认授权。
- 字幕按 assrt 的要求标注来源（「字幕服务由 assrt.net 提供」），只在个人设备间使用，不再分发。

## 十一、与其它文档

| 文档 | 关系 |
|---|---|
| [core/pc](../../../core/pc/index.md) | PC 核心：资源、探测、转码、同步 |
| [PC 同步服务](../sync/index.md) | 消费 `ipinfo`，不直接消费爬虫结果 |
| [PC 用户服务](../user/index.md) | 独立于爬虫，不共享账号 |
| [资源管理](../../../resource-management.md) | `resource` 目录与配置 |
| [data-source.md](../../../data-source.md) | 信息来源与抓取能力的上游说明 |
| [错误码](../../../errors.md) | 配方、provider 与 sidecar 错误的文案与重试 |
| [安装与分发](../../../distribution.md) | sidecar 打包、版本握手与升级 |
