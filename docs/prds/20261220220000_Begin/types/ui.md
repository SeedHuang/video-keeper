# 类型定义 · 跨端视图基元

Android 与 PC 的页面都在用的**读取模型基元**：加载状态、分页、动作、分组、空错态、设置项、存储行、设备行、反馈与弹窗。它们不落表、不含业务字段。

一份定义，两端引用：平台专属类型放 [android/ui.md](android/ui.md) 与 [pc/index.md](pc/index.md)，本文件只收「两边语义完全一致」的结构。

## 一、基元

```typescript
/**
 * 异步块状态
 *
 * 一个页面由多个块组成，每块独立进入这四个状态，互不阻塞。
 */
type LoadState = "idle" | "loading" | "ready" | "error";

/**
 * 分页参数
 *
 * 列表、搜索结果、文件列表共用；统一 offset/limit，不用页码，避免删除后页码漂移。
 */
interface PageQuery {
  /** 偏移量，从 0 开始 */
  offset: number;
  /** 单页条数，默认 20 */
  limit: number;
}

/**
 * 分页结果
 *
 * `total` 是当前筛选条件下的总数，用于「找到 N 个结果」与「共 N 项」。
 */
interface PageResult<T> {
  items: T[];
  total: number;
  hasMore: boolean;
}

/**
 * 排序键
 *
 * 搜索与列表共用的取值：相关度 / 最近 / 名称。
 */
type SortKey = "relevance" | "recent" | "name";

/**
 * 统一操作
 *
 * 卡片按钮、空态按钮、设置行操作、详情页主操作都复用它。
 */
interface ActionVM {
  /** 稳定 id，用于分发命令 */
  id: string;
  /** 按钮文案 */
  label: string;
  /** 语义色调：默认 / 主操作 / 危险 */
  tone?: "default" | "primary" | "danger";
  /** 是否可用；缺省为可用 */
  enabled?: boolean;
}

/**
 * 分组节
 *
 * 首页区、设置分组、详情信息区、资源分组共用；`items` 类型由使用方决定。
 */
interface SectionVM<T> {
  /** 稳定 id */
  id: string;
  /** 组标题；不传则不渲染标题行 */
  title?: string;
  /** 组内计数，如「2 条」「12 项」 */
  countLabel?: string;
  /** 右侧「更多」，不传则不渲染 */
  more?: ActionVM;
  /** 组内条目 */
  items: T[];
}

/**
 * Tab
 *
 * 首页、详情页、资源视图共用；角标表示未看新增量。
 */
interface TabVM {
  /** 稳定 id，同时是路由参数值 */
  id: string;
  /** Tab 文案 */
  label: string;
  /** 未看新增数：≥ 1 才显示，`> 99` 显示 `99+` */
  badge?: number;
}

/**
 * 筛选 chip
 *
 * 搜索结果、存储管理、任务列表共用；`count` 为有结果的条数。
 */
interface FilterChipVM {
  id: string;
  label: string;
  count?: number;
  selected?: boolean;
  disabled?: boolean;
}

/**
 * 空态
 *
 * 列表与页面的空态共用；`action` 用于「去同步」「去登录」这类去处。
 */
interface EmptyVM {
  title: string;
  description?: string;
  action?: ActionVM;
}

/**
 * 错误态
 *
 * `retryable` 决定是否渲染「重试」；`code` 只用于排查，不直接展示给用户。
 */
interface ErrorVM {
  message: string;
  retryable: boolean;
  code?: string;
}

/**
 * 异步块
 *
 * 页面里的每个数据块都包一层，避免一个块失败拖垮整页。
 */
interface AsyncBlock<T> {
  state: LoadState;
  data?: T;
  error?: ErrorVM;
  empty?: EmptyVM;
}

/**
 * 列表块
 *
 * 分页列表的通用形态：查询参数 + 结果 + 加载更多状态。
 */
interface ListBlock<T> extends AsyncBlock<PageResult<T>> {
  query: PageQuery;
  /** 是否正在加载下一页（首屏加载看 state） */
  loadingMore?: boolean;
}

/**
 * 文本高亮区间
 *
 * 搜索结果与建议行共用；下标按 UTF-16 计。
 */
interface HighlightRange {
  start: number;
  end: number;
}

/**
 * 设置项控件
 *
 * 手机配置页与 PC 设置页共用：每行只从这里选一种控件。
 */
type SettingControl =
  | { type: "switch"; value: boolean }
  | { type: "select"; value: string; options: Array<{ value: string; label: string }> }
  | { type: "readonly"; value: string; reason: string }
  | { type: "action"; action: ActionVM };

/**
 * 设置项
 *
 * 可改项、固定项、每设备项共用一行结构；`overridden` 只在可改项上可能为真。
 */
interface SettingItemVM {
  /** 稳定 id，同时是配置键 */
  id: string;
  /** 行标题 */
  label: string;
  /** 一行说明；固定项写「为什么不能改」 */
  description?: string;
  /** 控件 */
  control: SettingControl;
  /** 是否被本机覆盖过（可改项才可能为真） */
  overridden?: boolean;
  /** 是否禁用 */
  disabled?: boolean;
}

/**
 * 详情页头图区
 *
 * 电影 / 单集 / 短视频 / 歌曲 / 章节 / 季 / 专辑复用；PC 资源详情也用它。
 */
interface MediaHeroVM {
  /** 当前 IP 或分组节点 id */
  ipId: string;
  /** 标题 */
  title: string;
  /** 外文名 */
  originalTitle?: string;
  /** 海报 */
  poster?: string;
  /** 背景图，详情页顶部用；缺省用 poster */
  backdrop?: string;
  /** 一行元信息：年份 · 类型 · 时长 / 集数 */
  metaLine: string;
  /** 标签框：HDR / 杜比 / 4K / FLAC 等，按顺序渲染 */
  badges: string[];
  /** 主操作：播放 / 继续 / 恢复同步；PC 侧为打开目录 */
  actions: ActionVM[];
}

/**
 * 存储行
 *
 * 手机存储管理与 PC 资源管理共用：按作品时 `children` 是子物料，按文件时为空。
 */
interface StorageRowVM {
  /** 行 id：作品为 IP id，文件为 material / file id */
  id: string;
  /** 主标题：作品名或文件名 */
  title: string;
  /** 副行：类型拆解、时长、所属作品 */
  subtitle?: string;
  /** 占用字节；按作品时为子项合计 */
  sizeBytes: number;
  /** 勾选状态 */
  selected?: boolean;
  /** 物料缺失（如文件被删） */
  missing?: boolean;
  /** 子行（按作品视图展开后才有） */
  children?: StorageRowVM[];
}

/**
 * 存储汇总
 */
interface StorageSummaryVM {
  usedBytes: number;
  totalBytes: number;
  /** 可释放空间：只算已同步的物料，不含缓存 */
  releasableBytes: number;
}

/**
 * 对端设备
 *
 * 手机看「已绑定电脑」，PC 看「已绑定手机」，字段一致、称呼由页面决定。
 */
interface BoundDeviceVM {
  deviceId: string;
  /** 设备名，如 DESKTOP-VK / Pixel 8 */
  name: string;
  /** 最后在线，UTC 毫秒 */
  lastSeenAt?: number;
  /** 在线 / 失联 / 暂停 */
  status: "online" | "lost" | "paused";
  /** 是否已暂停同步（暂停时绑定保留） */
  suspended?: boolean;
}

/**
 * 失败项
 *
 * 同步、抓取、导入共用一条形状：路径 / 对象 + 原因 + 能否单条重试。
 */
interface FailureVM {
  /** 相对路径或对象 id */
  path: string;
  /** 失败原因，如「校验失败」「空间不足」 */
  reason: string;
  /** 是否可单条重试 */
  retryable: boolean;
}

/**
 * 反馈色调
 *
 * 与视觉四态一一对应：成功（绿）、警告（黄）、错误（红）、消息（青）。
 */
type FeedbackTone = "success" | "warning" | "error" | "info";

/**
 * 提示（消息浮层）
 *
 * 不打断、不拦截操作；两端的位置与停留时长各自实现，结构一致。
 */
interface ToastVM {
  /** 稳定 id；同类合并时沿用最早一条的 id */
  id: string;
  tone: FeedbackTone;
  /** 单行优先，最多两行 */
  message: string;
  /** 停留时长（毫秒）；`0` 表示常驻，等用户关闭 */
  durationMs: number;
  /** 是否显示关闭键；错误态为 true */
  dismissible: boolean;
  /** 同类合并计数，如「已删除 3 个文件」；缺省不显示数量 */
  count?: number;
}

/**
 * Dialog 基类
 *
 * Alert 与 Confirm 共用外壳：id、标题、正文、确认按钮文案与色调。
 */
interface DialogBaseVM {
  /** 稳定 id，用于替换与关闭 */
  id: string;
  /** 标题；Alert 可缺省，Confirm 必填 */
  title?: string;
  /** 正文：原因与下一步，或后果与不可逆性 */
  message: string;
  /** 确认按钮文案，写具体动作或去处 */
  confirmLabel: string;
  /** 按钮色调：主色 / 危险色 */
  tone?: "primary" | "danger";
}

/**
 * 告知弹窗（单按钮）
 *
 * 用于「告知 + 点头」；按钮文案写具体去处（知道了 / 去同步 / 去设置）。
 */
interface AlertVM extends DialogBaseVM {
  kind: "alert";
}

/**
 * 确认取消弹窗（双按钮）
 *
 * 用于「做不做」：取消永远在左、永远不变红。
 */
interface ConfirmVM extends DialogBaseVM {
  kind: "confirm";
  /** 要做的动作，如「删除 3 个文件」 */
  title: string;
  /** 取消按钮文案；缺省「取消」 */
  cancelLabel?: string;
  /** 危险操作为 `danger`，普通操作为 `primary` */
  tone: "primary" | "danger";
}

/**
 * 任一 Dialog
 *
 * 同一时刻只允许一个；后到替换先到，被替换的按取消处理。
 */
type DialogVM = AlertVM | ConfirmVM;

/**
 * 一次反馈请求
 *
 * 页面只产出这个结构，由反馈容器决定渲染与排队。
 */
type FeedbackRequest =
  | { kind: "toast"; toast: ToastVM }
  | { kind: "alert"; alert: AlertVM }
  | { kind: "confirm"; confirm: ConfirmVM };
```

## 二、使用约定

| 约定 | 说明 |
|---|---|
| 先判归属 | 新结构先问「两端是否同语义」；同语义进本文件，否则进平台文件 |
| 不重复声明 | 平台文件只列「用到哪些基元」，不再抄一遍字段 |
| 不含业务字段 | 本文件不出现 `ipId`、`sync_state`、`dataVersion` 这类归属明确的值（例外：`MediaHeroVM.ipId` 是路由参数） |
| 升级路径 | 平台结构被第二端复用时，上移到本文件，原处改为引用 |
| 命名 | 基元不带平台前缀；平台专属才带 `Android` / `Pc` 语义 |
| 不用平台词 | 不写 dp、snackbar、sheet 这类实现词；只描述语义与顺序 |
| 反馈共用 | `ToastVM` / `DialogVM` 结构两端共用，停留时长与出现位置由平台各自实现 |

## 三、谁在用

| 基元 | Android | PC |
|---|---|---|
| `LoadState` / `AsyncBlock` / `ListBlock` | 各页面块 | 资源库、任务、同步状态 |
| `PageQuery` / `PageResult` / `SortKey` | 搜索、列表 | 资源列表、任务列表 |
| `ActionVM` / `EmptyVM` / `ErrorVM` | 大多数页面 | 设置、空态、错误提示 |
| `SectionVM` / `TabVM` / `FilterChipVM` | 首页、详情、搜索 | 资源分组、视图切换 |
| `SettingItemVM` | 配置管理 | PC 设置页 |
| `StorageRowVM` / `StorageSummaryVM` | 存储管理 | 资源管理 |
| `BoundDeviceVM` | 已绑定电脑 | 已绑定手机 |
| `FailureVM` | 同步失败项 | 抓取 / 导入失败项 |
| `ToastVM` / `DialogVM` / `FeedbackRequest` | Toast / 弹窗 | 提示与对话框 |
| `HighlightRange` | 搜索结果高亮 | 资源搜索高亮 |

## 四、与其它文档

| 文档 | 关系 |
|---|---|
| [IP 层](ip.md) | 内容实体，基元不重复定义 IP 字段 |
| [文件层](file.md) | 物料实体与格式 |
| [用户与设置层](user.md) | 账号、`PCSettings`、安全状态 |
| [android/ui.md](android/ui.md) | Android 专属：播放分类、播放记录、同步待确认 |
| [pc/index.md](pc/index.md) | PC 专属：资源库、抓取任务、设备 |
