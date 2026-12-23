# 类型定义 · 通用视图层

页面与组件共用的**读取模型**：加载状态、分页、分组、动作、播放记录、设置项、同步中心条目。它们不落表，由服务层查询结果映射而来。

已有的 [卡片与列表组件](components/card.md)、[IP 层](../ip.md)、[文件层](../file.md)、[用户与设置层](../user.md) 不在这里重复定义，本文件只补「页面之间反复出现、但没有单一归属」的结构。

```typescript
/**
 * 异步块状态
 *
 * 一个页面由多个块组成（同步卡、列表、计数…），每块独立进入这四个状态，互不阻塞。
 */
type LoadState = "idle" | "loading" | "ready" | "error";

/**
 * 分页参数
 *
 * 列表页、搜索结果、文件列表共用；统一 offset/limit，不用页码，避免删除后页码漂移。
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
 * 搜索结果三档排序与列表排序共用同一套取值。
 */
type SortKey = "relevance" | "recent" | "name";

/**
 * 终端可播 IP 的类型
 *
 * 与 [IP 层](../ip.md) 的 contentType 一致：只有终端 IP 有值，分组节点没有。
 */
type PlayableCategory = "movie" | "episode" | "shortVideo" | "music" | "audiobook";

/**
 * 展示分类
 *
 * 首页快捷入口、搜索范围、筛选 chip 共用这一套「用户能看懂的类型」：
 * 剧集按季看，所以这里用 `tvseries` 表示「剧集入口」，粒度由页面按季展开。
 */
type MediaCategory = "movie" | "tvseries" | "shortVideo" | "music" | "album" | "audiobook";

/**
 * 查询范围
 *
 * - `all`：全部类型
 * - `video` / `sound`：大类范围（视频首页 / 音频首页的搜索入口）
 * - `MediaCategory`：单一类型（首页快捷入口、筛选 chip）
 */
type MediaScope = "all" | "video" | "sound" | MediaCategory;

/**
 * 统一操作
 *
 * 卡片按钮、空态按钮、设置行操作、详情页主操作都复用它，不再各定义一套 label/disabled。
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
 * 首页播放记录、音频首页排行榜、设置分组、详情页信息区共用。
 * `items` 的类型由使用方决定，分组本身不关心。
 */
interface SectionVM<T> {
  /** 稳定 id */
  id: string;
  /** 组标题；不传则不渲染标题行 */
  title?: string;
  /** 组内计数，如「2 条」「已听 3 / 12 首」 */
  countLabel?: string;
  /** 右侧「更多」，不传则不渲染 */
  more?: ActionVM;
  /** 组内条目 */
  items: T[];
}

/**
 * Tab
 *
 * 视频首页、音频首页、详情页共用；角标与未看新增量同源。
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
 * 搜索结果与存储管理共用：`id` 是 MediaCategory 或物料类型，`count` 为有结果的条数。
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
 * 播放记录
 *
 * 一条记录只对应**一个终端 IP**（电影 / 单集 / 短视频 / 单曲 / 章节），
 * 展示时向上回卷到季或专辑（见 PlaybackGroupVM）。同一 IP 只保留最新一条。
 */
interface PlaybackRecordVM {
  /** 终端 IP id */
  ipId: string;
  /** 内容类型，决定回卷目标与卡片图标 */
  category: PlayableCategory;
  /** 标题，取 IP 名称；剧集取「剧名 · 第 N 季 · 第 N 集」 */
  title: string;
  /** 副行，如「看到第 3 集 · 42%」 */
  subtitle?: string;
  /** 封面 */
  poster?: string;
  /** 已播位置（毫秒） */
  positionMs: number;
  /** 总时长（毫秒） */
  durationMs: number;
  /** 进度比例，0–1 */
  ratio: number;
  /** 是否已看完（进度 ≥ 95%） */
  finished: boolean;
  /** 最后播放时间，UTC 毫秒 */
  updatedAt: number;
  /** 物料缺失：卡面压暗 + 「文件缺失」 */
  missing?: boolean;
}

/**
 * 播放记录组
 *
 * 集→季、曲→专辑、章→有声书（同一 Album）；只有单条记录时 kind 为 `single`。
 * `card` 直接复用已有卡片，不重复定义标题、封面、时长。
 */
interface PlaybackGroupVM {
  /** 回卷后的分组 id：seasonId / albumId / ipId */
  id: string;
  /** 回卷类型 */
  kind: "single" | "season" | "album";
  /** 组内卡片（大卡），进度层由 progress 提供 */
  card: AnyCard;
  /** 进度层：单条为百分比，专辑/有声书为「已听 X / Y」 */
  progress: CardProgressLayer;
  /** 剧集组的「看到第 3 集」；其他类型缺省 */
  episodeLabel?: string;
  /** 专辑组 / 有声书组的「已听 3 / 12 首 / 章」；单条缺省 */
  rollupLabel?: string;
  /** 最近播放的那一条，点卡从它继续 */
  last: PlaybackRecordVM;
}

/**
 * 排行榜行
 *
 * 音频首页「排行榜」Tab 专用：名次 + 复用卡片 + 名次变化。
 */
interface RankRowVM {
  /** 名次，1 起 */
  rank: number;
  /** 卡片：歌曲用列表卡，有声书用列表卡 */
  card: AnyCard;
  /** 名次变化：上升 / 下降 / 新上榜 / 持平（缺省） */
  delta?: "up" | "down" | "new";
}

/**
 * 设置项控件
 *
 * 配置管理页的每一行只从这里选一种控件，不新增行类型。
 */
type SettingControl =
  | { type: "switch"; value: boolean }
  | { type: "select"; value: string; options: Array<{ value: string; label: string }> }
  | { type: "readonly"; value: string; reason: string }
  | { type: "action"; action: ActionVM };

/**
 * 设置项
 *
 * 可改项、固定项、每设备项共用一行结构；`key` 只在可改项上有值。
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
 * 同步中心 · 待确认条目
 *
 * 电脑删除 / 拒收都进这里，未处理前该路径上下行都跳过。
 */
interface SyncPendingItemVM {
  /** 相对路径 */
  path: string;
  /** 类型：电脑删了源文件 / 电脑拒收我上传的 */
  kind: "pcDeleted" | "uploadRejected";
  /** 文件大小（字节） */
  sizeBytes: number;
  /** 事件时间，UTC 毫秒 */
  eventAt: number;
  /** 可选操作，按顺序渲染 */
  actions: ActionVM[];
}

/**
 * 同步中心 · 非同步列表条目
 *
 * 与 `sync_exclude` 表一一对应，`restored` 表示等待恢复。
 */
interface SyncExcludedItemVM {
  path: string;
  sizeBytes: number;
  /** 删除时间，UTC 毫秒 */
  deletedAt: number;
  /** 哪一端发起的删除 */
  source: "phone" | "pc";
  /** 已排除 / 待恢复 */
  state: "excluded" | "restored";
  updatedAt: number;
}

/**
 * 同步中心 · 失败项
 */
interface SyncFailureVM {
  path: string;
  /** 失败原因，如「校验失败」「空间不足」 */
  reason: string;
  /** 是否可单条重试 */
  retryable: boolean;
}

/**
 * 存储管理 · 行
 *
 * 按作品与按文件两种视图共用：按作品时 `children` 是子物料，按文件时为空。
 */
interface StorageRowVM {
  /** 行 id：作品为 IP id，文件为 material id */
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
 * 存储管理 · 汇总
 */
interface StorageSummaryVM {
  usedBytes: number;
  totalBytes: number;
  /** 可释放空间：只算已同步的物料，不含缓存 */
  releasableBytes: number;
}

/**
 * 搜索建议
 *
 * 建议行只描述「标题 + 副文案 + 高亮」，点按行为由页面决定（进详情或进结果页）。
 */
interface SearchSuggestionVM {
  /** 目标 IP 或分组节点 id */
  id: string;
  /** 建议标题，已按命中位置切好高亮 */
  title: string;
  /** 副文案：电影「电影 · 年份」、剧集「剧集 · 第 N 季」、专辑「专辑 · N 首」 */
  meta: string;
  /** 高亮区间（按 UTF-16 下标），渲染层只染标题 */
  highlights: HighlightRange[];
}

/**
 * 文本高亮区间
 *
 * 搜索结果卡的标题高亮与建议行共用同一结构。
 */
interface HighlightRange {
  start: number;
  end: number;
}
```

## 复用约定

- **卡片不在这里重定义**：凡是「看内容」的列表与轮播一律用 [components/card.md](components/card.md) 的 `AnyCard` / `CompactRow` / `IconButton` / `SyncCard`。
- **一个结构只定义一次**：分页、排序、范围、动作、分组、设置项、同步条目都在本文件，页面文档只做组合。
- **不落表**：本文件全部是读取模型；对应的存储结构见 `servcies/android/*` 的表结构一节。
