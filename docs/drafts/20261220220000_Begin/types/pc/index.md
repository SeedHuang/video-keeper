# 类型定义 · PC 端

PC（Electron）端的类型落点。分三层，越往下越具体：

| 层 | 位置 | 内容 |
|---|---|---|
| 跨端视图基元 | [../ui.md](../ui.md) | 分页、动作、分组、空错态、设置项、存储行、设备行、失败项 |
| 跨端实体 | [../ip.md](../ip.md) / [../file.md](../file.md) / [../user.md](../user.md) | IP、物料、账号与 `PCSettings` |
| PC 专属 | 本目录 | 资源库、抓取、同步状态、配对与设置的读取模型 |

**PC 没有播放类**：不定义播放记录、进度、恢复点、歌词。预览交给系统播放器或独立 mpv（见 [core/pc](../../core/pc/index.md)），预览状态不回写任何表。

## 一、命名与归属

| 规则 | 说明 |
|---|---|
| 跨端同名只留一份 | 两端语义一致的基元放 [../ui.md](../ui.md)，PC 不另写 |
| 平台专属带语义前缀 | PC 侧用 `Pc` / `Library` / `Crawl` 等前缀，避免与 Android 同名混淆 |
| 不带表字段 | 读取模型不出现 `dataVersion`、`sync_state` 这类存储细节，除非页面要展示 |
| 不预埋空基类 | 只有两个以上类型真共享字段时才抽父类型 |

## 二、资源库

```typescript
/**
 * 物料详情
 *
 * 资源管理展开一行、详情抽屉都复用它；`tracks` 是容器内音轨，
 * 不是独立物料（外挂音轨才单独成 material）。
 */
interface LibraryMaterialVM {
  /** mat_ 前缀的物料 id */
  id: string;
  /** 物料类型 */
  kind: "video" | "audio" | "subtitle" | "lyric";
  /** 文件名，不含目录 */
  name: string;
  /** 相对 resource 的路径 */
  path: string;
  /** 容器或字幕格式 */
  format: string;
  sizeBytes: number;
  /** 字幕与歌词为空 */
  durationMs?: number;
  /** 字幕 / 音轨语种 */
  lang?: string;
  /** 探测状态；pending 时不展示编码徽标 */
  probeState: "pending" | "ok" | "failed" | "unsupported";
  /** 编码徽标：HDR / 杜比 / 4K / FLAC …，按顺序渲染 */
  badges: string[];
  /** 容器内音轨；无音轨或未探测为空 */
  tracks?: AudioTrackVM[];
  /** 物料状态 */
  state: "usable" | "orphan" | "missing" | "duplicate";
}

/**
 * 容器内音轨
 *
 * 与手机端的音轨展示同构；PC 只描述，不做切换。
 */
interface AudioTrackVM {
  /** 容器内的流序号 */
  index: number;
  codec: string;
  channels: number;
  lang?: string;
  /** 是否默认轨 */
  isDefault?: boolean;
  /** 导演评论等特殊轨 */
  isCommentary?: boolean;
}

/**
 * IP 详情
 *
 * 资源库详情页头图区复用 [Android 页面契约](../android/pages.md) 的 `MediaHeroVM`；
 * 这里只补「文件视角」独有的字段，不重复标题、封面、徽标。
 */
interface LibraryIpDetailVM {
  /** IP id */
  ipId: string;
  /** 该 IP 的物料，主物料在前 */
  materials: LibraryMaterialVM[];
  /** 未绑定到任何 IP 的物料（孤立项），供用户手动指定 */
  orphans?: LibraryMaterialVM[];
  /** 分片文件名与版本，排查用 */
  shard?: { file: string; dataVersion: number; updatedAt: number };
}

/**
 * 资源根目录状态
 *
 * 未配置时整页进入引导态，不显示空列表。
 */
interface ResourceRootVM {
  path?: string;
  exists: boolean;
  writable: boolean;
  /** 磁盘总量与可用量，字节 */
  totalBytes?: number;
  freeBytes?: number;
  /** 未配置原因：首次使用 / 目录被移走 / 无权限 */
  reason?: "firstRun" | "missing" | "denied";
}
```

- 列表行不在这里重定义：资源列表用 [../ui.md](../ui.md) 的 `StorageRowVM`，按作品 / 按文件两种视图共用。
- `badges` 是展示串，不承载判断；能不能播由 Android 播放核心决定。

## 三、抓取与字幕

```typescript
/**
 * 抓取任务行
 *
 * 任务列表一行；进度与失败原因都由服务算好，页面不重算。
 */
interface CrawlJobVM {
  id: string;
  /** 配方名，如「示例电影站」 */
  sourceName: string;
  /** 本次抓取的入口 */
  entryUrl: string;
  state: "queued" | "running" | "paused" | "done" | "failed" | "interrupted" | "canceled";
  /** 已完成 / 总数；总数未知时缺省 */
  doneItems: number;
  totalItems?: number;
  /** 失败原因，仅 failed / interrupted 有值 */
  error?: string;
  createdAt: number;
  finishedAt?: number;
}

/**
 * 抓取结果行
 *
 * 待确认列表一行：一条结果对应一个候选 IP 或一次元数据更新。
 */
interface CrawlResultVM {
  id: string;
  jobId: string;
  /** 候选标题与年份，用于人工比对 */
  title: string;
  year?: number;
  /** 匹配到的本地 IP；未匹配为空 */
  matchedIpId?: string;
  /** 匹配置信度，0–1 */
  confidence?: number;
  matchStatus: "pending" | "matched" | "confirmed" | "rejected";
  sourceUrl: string;
  createdAt: number;
}

/**
 * 抓取配方
 *
 * 新建抓取的下拉项；只看元信息，不展开配方正文。
 */
interface CrawlSourceVM {
  id: string;
  name: string;
  /** 取数引擎：接口 / 浏览器 */
  engine: "http" | "browser";
  enabled: boolean;
  /** 站点匹配模式，给用户判断选哪个配方 */
  match?: string;
  /** 配方版本，每次保存 +1 */
  version: number;
  updatedAt: number;
}

/**
 * 新建抓取的草稿
 *
 * 页面只维护这三项；`overrides` 是配方允许覆盖的参数，键值都来自配方定义。
 */
interface CrawlJobDraftVM {
  /** 选中的配方 */
  sourceId?: string;
  /** 入口 URL */
  url: string;
  /** 可选覆盖参数，如列表最大页数 */
  overrides?: Array<{ key: string; value: string }>;
}

/**
 * 干跑结果
 *
 * `validating` 时禁用提交；`ready` 才允许创建任务；失败要能指出是哪个字段。
 */
interface CrawlValidateVM {
  state: "idle" | "validating" | "ready" | "invalid";
  /** 校验通过时预估的条目数；未知缺省 */
  itemCount?: number;
  /** 字段级错误：sourceId / url / overrides */
  fieldErrors?: Array<{ field: string; message: string }>;
  /** 选择器 / 分页错误，来自干跑 */
  selectorErrors?: string[];
  /** 完成时间，UTC 毫秒；超过 10 分钟视为过期 */
  checkedAt?: number;
}

/**
 * 新建抓取弹层
 *
 * 打开、草稿、配方清单与校验状态放在一起；提交中禁止重复点击。
 */
interface NewCrawlVM {
  open: boolean;
  sources: CrawlSourceVM[];
  draft: CrawlJobDraftVM;
  validation: CrawlValidateVM;
  /** 正在创建任务 */
  submitting?: boolean;
}

/**
 * 配方解析状态
 *
 * 只描述 YAML 文本能否被解析、规范化目标是什么；不判断站点能不能抓。
 */
interface RecipeParseVM {
  state: "idle" | "parsing" | "ok" | "error";
  /** 解析错误，带行号 */
  errors?: Array<{ line: number; message: string }>;
  /** 归一化目标，如 Movie / TVSeries */
  normalizeTarget?: string;
  /** 声明了多少个字段 */
  fieldCount?: number;
}

/**
 * 配方草稿
 *
 * 新建时 `id` 为空；编辑时带 `baseVersion`，保存时与最新版本不一致返回 409。
 */
interface RecipeDraftVM {
  id?: string;
  /** YAML 正文；不合法时不允许保存 */
  yaml: string;
  enabled: boolean;
  /** 载入时的版本，用于冲突检测 */
  baseVersion?: number;
  parse: RecipeParseVM;
  /** 试跑结果，含样本 */
  validation?: CrawlValidateVM & { samples?: RecipeSampleVM[] };
  dirty: boolean;
}

/**
 * 试跑样本
 *
 * 只展示「抓到了什么」，最多 5 条，不入 staging。
 */
interface RecipeSampleVM {
  title: string;
  year?: number;
}

/**
 * 配方导入
 *
 * 文件在本地读，不上传；解析出摘要给用户确认，再决定覆盖还是另存。
 */
interface RecipeImportVM {
  open: boolean;
  /** 选中的文件名；未选缺省 */
  fileName?: string;
  sizeBytes?: number;
  /** 主进程检测出的编码；非 UTF-8 时 state 为 error */
  encoding?: "utf-8" | "utf-8-bom" | "other";
  /** 文件从哪来：系统对话框 / 拖拽 */
  pickSource?: "dialog" | "drop";
  /** 读取与解析状态 */
  state: "idle" | "reading" | "ready" | "error";
  error?: string;
  /** 解析出的摘要；`state = ready` 才有 */
  preview?: {
    id: string;
    name: string;
    engine: "http" | "browser";
    fieldCount: number;
    normalizeTarget?: string;
  };
  /** 与已有配方 id 冲突；需要用户选覆盖或另存 */
  conflict?: { existingName: string; existingVersion: number };
  /** 原文，确认后带进编辑器 */
  yaml?: string;
}

/**
 * 配方库面板
 *
 * 抓取页的第四个 Tab：左边清单，右边/抽屉里编辑 YAML。
 */
interface RecipesPanelVM {
  list: ListBlock<CrawlSourceVM>;
  /** 正在编辑的草稿；关闭时缺省 */
  draft?: RecipeDraftVM;
  /** 导入弹层；关闭时缺省 */
  import?: RecipeImportVM;
}

/**
 * 字幕任务行
 *
 * 一个视频 IP 一条；no_match 不自动重试。
 */
interface SubtitleTaskVM {
  id: string;
  ipId: string;
  /** 当前 provider，第一版只有 assrt */
  provider: "assrt";
  query: string;
  state: "queued" | "running" | "no_match" | "done" | "failed" | "skipped";
  attempts: number;
  error?: string;
  createdAt: number;
}

/**
 * 字幕候选
 *
 * 一条任务可有多条候选，只有 bound 的会落成物料。
 */
interface SubtitleCandidateVM {
  id: string;
  jobId: string;
  lang?: string;
  title: string;
  /** 匹配分，≥ 60 自动绑定；40–59 待确认 */
  score?: number;
  state: "candidate" | "downloaded" | "bound" | "rejected";
  /** 已落盘时的相对路径 */
  localPath?: string;
  sourceUrl: string;
}

/**
 * provider 配额
 *
 * 设置页与任务页共用；窗口余量由服务写 `crawl_meta`，页面只展示。
 */
interface ProviderQuotaVM {
  provider: "assrt";
  /** 每分钟上限，取自账号面板实际值 */
  limitPerMin: number;
  /** 当前窗口剩余次数 */
  remaining: number;
  /** 窗口重置时间，UTC 毫秒 */
  resetAt: number;
  /** token 是否已配置；未配置时字幕功能整体禁用 */
  configured: boolean;
}
```

## 四、同步与设备

```typescript
/**
 * PC 同步状态
 *
 * 只表达「PC 这侧在听、手机在不在线」，不表达任务进度（任务在手机）。
 */
interface PcSyncStatusVM {
  /** 监听是否开启 */
  listening: boolean;
  /** 实际端口；未监听为空 */
  port?: number;
  /** 本机 deviceId 与显示名 */
  deviceId: string;
  deviceName: string;
  /** 最近一次收到手机请求的时间，UTC 毫秒 */
  lastSeenAt?: number;
  /** 最近一次 offer 的结果，排查用 */
  lastOffer?: { at: number; result: "accepted" | "busy" | "deferred" | "unreachable" };
}

/**
 * 拒收记录
 *
 * 用户删过手机上传的文件后生成；解除后手机可重新上传。
 */
interface RejectedPathVM {
  /** 相对 resource 的路径 */
  path: string;
  /** 首次拒收时间，UTC 毫秒 */
  rejectedAt: number;
  sizeBytes: number;
  /** 来源手机设备名，便于判断 */
  deviceName?: string;
}

/**
 * 本机会话
 *
 * PC 登录后的会话摘要；不存 token 明文，只给界面判断「登没登」。
 */
interface PcSessionVM {
  username: string;
  accountId: string;
  /** 会话到期时间，UTC 毫秒 */
  expiresAt: number;
  /** 在线手机数，0 表示还没绑定 */
  onlinePhones: number;
}

/**
 * 配对展示
 *
 * 添加手机 / 扫码登录共用一张卡：二维码内容 + 核对码 + 倒计时。
 * 页面每秒本地递减，不自己算截止时间。
 */
interface PairingVM {
  /** 二维码载荷，由服务生成，不携带密码与 token */
  payload: string;
  /** 2 位核对码，同时显示在 PC 屏幕 */
  checkCode: string;
  /** 剩余毫秒 */
  remainingMs: number;
  /** 用途：添加手机 / 扫码登录 / 配对码 */
  kind: "addPhone" | "pcLogin" | "pairCode";
  /** 6 位配对码，仅 pairCode 有值 */
  pairCode?: string;
}

/**
 * 托盘状态
 *
 * 主进程维护，页面不直接读写；状态只影响图标与菜单文案。
 */
interface TrayStateVM {
  /** 空闲 / 同步中 / 抓取中 / 需要处理（失败或待确认） */
  state: "idle" | "syncing" | "crawling" | "attention";
  /** 悬停提示，如「Keeper · 抓取中 1 个任务」 */
  tooltip: string;
  /** 右键菜单项；「退出」固定最后一项 */
  menu: ActionVM[];
}

/**
 * 系统通知
 *
 * 同步与抓取共用一条形状；点击后聚焦窗口并跳对应页面，不执行危险动作。
 */
interface SystemNotificationVM {
  id: string;
  /** 来源：同步 / 抓取 */
  source: "sync" | "crawl";
  result: "done" | "failed";
  title: string;
  body: string;
  /** 产生时间，UTC 毫秒 */
  at: number;
  /** 点击去处 */
  route?: "sync" | "crawler";
  /** 对应任务 / 手机任务 id，用于定位 */
  refId?: string;
}

/**
 * 同步结束上报
 *
 * 手机在收尾阶段推给 PC，只用于桌面通知；PC 不落任务表。
 */
interface SyncResultNotifyVM {
  taskId: string;
  state: "done" | "failed";
  added?: number;
  updated?: number;
  failed?: number;
  conflicts?: number;
  /** 失败原因，仅 failed 有值 */
  error?: string;
}

/**
 * 一次 offer 尝试
 *
 * 只用于排查到达率：成功 / 忙 / 延后 / 不可达，带时间与原因。
 */
interface OfferAttemptVM {
  at: number;
  result: "accepted" | "busy" | "deferred" | "unreachable";
  /** 失败原因或手机返回码，成功时缺省 */
  reason?: string;
}

/**
 * offer 历史
 *
 * 每台手机最近 N 次尝试；不参与同步决策，只在排查抽屉里展示。
 */
interface PcOfferLogVM {
  deviceId: string;
  attempts: OfferAttemptVM[];
}

/**
 * 系统通知状态
 *
 * 能力可检测，开关不一定读得到：读不到就是 `unknown`，不猜。
 */
interface NotificationStatusVM {
  /** Electron `Notification.isSupported()` */
  supported: boolean;
  /** 系统/应用通知是否开启；读不到为 unknown */
  permission: "granted" | "denied" | "unknown";
  /** 专注助手：无稳定公开接口时一律 unknown */
  focusAssist: "off" | "priority" | "alarms" | "unknown";
  /** 最近一次测试通知时间，UTC 毫秒 */
  lastTestAt?: number;
}
```

- 设备列表用 [../ui.md](../ui.md) 的 `BoundDeviceVM`（PC 看「已绑定手机」），不另写。
- `PcSyncStatusVM` 不含速度、剩余时间、失败列表：那些属于手机侧任务快照，PC 不镜像。

## 五、目录约定

```
types/
├─ ui.md                    跨端视图基元（唯一一份）
├─ ip.md / file.md / user.md 跨端实体
├─ android/                 Android 专属（已建）
└─ pc/
   ├─ index.md              本文件：资源库 / 抓取 / 同步状态 / 配对
   ├─ pages.md              页面契约：概览、资源管理、抓取、同步、设置、首次运行与登录
   └─ components/
      ├─ navigation.md      侧栏、标题条、全局提示条
      ├─ table.md           数据表格：列、排序、勾选
      ├─ panel.md           面板、统计卡、工具条、抽屉
      └─ feedback.md        提示、对话框、长任务进度
```

- 新增 PC 页面或组件时在本目录建文件，**不往 `types/android` 里塞**。
- 若某结构两端确实一致，先上移到 [../ui.md](../ui.md) 或根实体，再各自引用。

## 六、待建清单

| 待建 | 触发条件 |
|---|---|
| — | 当前没有未闭合的类型；新增结构先判断是否应进 [../ui.md](../ui.md) |

## 七、与其它文档

| 文档 | 关系 |
|---|---|
| [../ui.md](../ui.md) | 跨端基元：`StorageRowVM`、`SettingItemVM`、`BoundDeviceVM`、`FailureVM` |
| [pages.md](pages.md) | PC 页面契约：骨架、概览、资源管理、抓取、同步、设置、登录 |
| [components/navigation.md](components/navigation.md) | 侧栏、标题条、全局提示条 |
| [components/table.md](components/table.md) | 数据表格 |
| [components/panel.md](components/panel.md) | 面板、统计卡、抽屉 |
| [components/feedback.md](components/feedback.md) | 提示、对话框与进度 |
| [../ip.md](../ip.md) / [../file.md](../file.md) | IP 与物料实体 |
| [../user.md](../user.md) | `PCSettings`、账号与安全状态 |
| [../../servcies/pc/index.md](../../servcies/pc/index.md) | 五个服务与依赖方向 |
| [../../servcies/pc/library/index.md](../../servcies/pc/library/index.md) | 资源库服务的表与接口 |
| [../../servcies/pc/crawler/index.md](../../servcies/pc/crawler/index.md) | 抓取任务、字幕任务的表与接口 |
| [../android/pages.md](../android/pages.md) | Android 页面契约（PC 详情复用其中的 `MediaHeroVM`） |
