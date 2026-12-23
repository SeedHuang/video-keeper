# 卡片

卡片的渲染契约。与 IP / 文件层不同，**卡片是读取视图，不落表**：它由「可播 IP + 其物料属性」现算得到，只描述渲染所需字段。

> 本文件同时收纳紧凑行、图标按钮、同步卡与列表栅格——它们同属「列表节点 / 卡片族」的读取契约；纯卡片字段仍以 `CardBase` 为准，列表容器状态见 [list.md](list.md)，图标使用见 [icon.md](icon.md)。

对应说明见 [android/components/card/index.md](../../../ui/android/components/card/index.md)。

```ts
/**
 * 卡片栅格
 *
 * - `large`：大卡，一行一列
 * - `medium`：中卡，一行两列
 * - `list`：列表卡，一行一列（96×54 缩略图 + 右侧三行）
 */
export type CardSize = "large" | "medium" | "list";

/**
 * 媒体类型
 *
 * 决定卡片左上角的类型图标：`video` → ic_type_video，`audio` → ic_type_audio。
 */
export type CardMedia = "video" | "audio";

/**
 * 进度层
 *
 * 可选插槽。播放记录复用大卡时追加：底部一条进度文案 + 3px 进度条。
 * 大卡本体不写这类业务文案，统一由使用方传入。
 */
export interface CardProgressLayer {
  /** 进度文案，如「看到 42%」「已听 3 / 12 首」 */
  text: string;
  /** 进度比例，0–1 */
  ratio: number;
  /** 是否已看完：为真时进度条转绿 */
  done?: boolean;
}

/**
 * 卡片基类
 *
 * 只描述「一个可播内容 + 它的物料属性」，不绑定具体业务场景。
 * 三个尺寸共用同一套字段，差异由 `size` 驱动渲染。
 */
export interface CardBase<S extends CardSize, M extends CardMedia> {
  /** 栅格尺寸 */
  size: S;
  /** 媒体类型 */
  media: M;
  /** 关联的可播 IP，点击跳对应详情页；路由由 media 推导 */
  ipId: string;
  /** 标题，单行显示，超出由 UI 省略 */
  title: string;
  /** 时长（毫秒），显示在底部一行右侧 */
  durationMs: number;
  /** 封面；缺省时用占位图 */
  poster?: string;
  /** 可选进度层，播放记录场景使用 */
  progress?: CardProgressLayer;
}

/**
 * 视频卡
 *
 * 右上角按 HDR → 杜比 → 分辨率 的顺序渲染标签框，缺哪项就不渲染哪项。
 */
export interface VideoCard<S extends CardSize = CardSize> extends CardBase<S, "video"> {
  /** 是否有 HDR，对应 ic_hdr（青色标签框） */
  hdr: boolean;
  /** 是否有杜比，对应 ic_dolby（红色标签框） */
  dolby: boolean;
  /** 分辨率标签，如 `4K`、`1080P`、`720P`（黄色标签框） */
  resolution: string;
}

/**
 * 音频卡
 *
 * 右上角按 杜比 → 码率 的顺序渲染标签框。
 */
export interface AudioCard<S extends CardSize = CardSize> extends CardBase<S, "audio"> {
  /** 是否有杜比，对应 ic_dolby（红色标签框） */
  dolby: boolean;
  /** 码率标签，如 `FLAC 24/96`、`ALAC`、`AAC`（青色标签框） */
  rate: string;
}
```

## 六种卡片变体

文档里的「大卡 / 中卡 / 列表卡 × 视频 / 音频」是同一套字段与栅格的组合，用别名表达，不重复定义：

```ts
/** 大卡 · 视频 */
export type VideoLargeCard = VideoCard<"large">;
/** 大卡 · 音频 */
export type AudioLargeCard = AudioCard<"large">;

/** 中卡 · 视频 */
export type VideoMediumCard = VideoCard<"medium">;
/** 中卡 · 音频 */
export type AudioMediumCard = AudioCard<"medium">;

/** 列表卡 · 视频 */
export type VideoListCard = VideoCard<"list">;
/** 列表卡 · 音频 */
export type AudioListCard = AudioCard<"list">;

/** 任意视频卡 / 任意音频卡，便于写通用组件 */
export type AnyVideoCard = VideoCard;
export type AnyAudioCard = AudioCard;
export type AnyCard = AnyVideoCard | AnyAudioCard;
```

## 列表转发给卡片的生命周期信号

卡片不自己算可见性；列表算出可见区后，把下面这些信号转发给对应的卡片节点，由卡片决定加载、释放与动效。

```ts
/**
 * 列表转发给卡片节点的生命周期信号
 *
 * - `appear`：进入可见区或预取区 → 卡片开始加载封面、启动进度动画
 * - `disappear`：离开可见区 → 卡片释放图片、暂停动效
 * - `scrollIdle`：滚动停止 → 卡片补加载、允许解码
 * - `lowMemory`：系统低内存 → 卡片丢弃缓存图，保留占位
 */
export type CardLifecycleSignal = "appear" | "disappear" | "scrollIdle" | "lowMemory";
```

## 图标按钮

图标 + 一行文案的复合组件，用作入口型列表项（首页六类快捷入口）。说明见 [android/components/iconButton/index.md](../../../ui/android/components/iconButton/index.md)。

```ts
/**
 * 图标按钮
 *
 * 无边框、无底色；按压走缩放两态，列数由列表决定。
 */
export interface IconButton {
  /** 稳定 id，列表用作 key */
  id: string;
  /** 图标资源名，如 `ic_movie`、`ic_type_video` */
  icon: string;
  /** 文案，单行，建议 ≤ 4 个汉字 */
  label: string;
  /** 角标数量：≥ 1 才显示，`> 99` 显示 `99+`；为 0 或缺省时整项置灰且无角标 */
  count?: number;
  /** 是否禁用（与 count 为 0 表现一致） */
  disabled?: boolean;
  /** 是否选中（预留：图标转青、文案转白；当前版本未使用） */
  selected?: boolean;
}
```

## 列表栅格

列数由列表配置，不由节点写死。上下平铺一行一项；左右平铺按容器宽度排、排满换行。

```ts
/**
 * 列表平铺方式
 *
 * - `vertical`：上下平铺，一行一项，纵向排列
 * - `wrap`：左右平铺，一行多项，按容器宽度排、超出自动换行（无横向滚动）
 */
export type ListLayout = "vertical" | "wrap";

/**
 * 列表栅格配置
 *
 * 列数可配置：1 / 2 / 3 / 4 / 6 列按需选；`auto` 表示按容器宽度与项宽自动算列。
 */
export interface ListGridConfig {
  /** 平铺方式 */
  layout: ListLayout;
  /** 列数：固定值或 `auto` */
  columns: number | "auto";
  /** 列间距（dp），常用 10；图标网格可 4 */
  columnGap: number;
  /** 行间距（dp），通常与列间距一致 */
  rowGap: number;
}
```

## 列表项准入要求

节点要进列表，必须满足 [android/components/list/index.md](../../../ui/android/components/list/index.md) 的六条：稳定 id、接收生命周期信号、不假设位置与列数、可上报高度、按压反馈自管、复用安全。

## 紧凑行

紧凑行不是卡片：无封面、无卡片底，靠 1dp 分隔线组织，用于「选一项」的场景（剧集、音轨、字幕、设置、分组入口）。

```ts
/**
 * 紧凑行尾部形式
 *
 * - `none`：只有文字
 * - `chevron`：右箭头，表示可进入下一级
 * - `check`：勾选，表示当前项
 */
export type RowTrailing = "none" | "chevron" | "check";

/**
 * 紧凑行语义色调
 *
 * - `default`：常规行
 * - `danger`：删除类操作，标题红色
 */
export type RowTone = "default" | "danger";

/**
 * 紧凑行
 *
 * 与卡片的分工：卡片用于「看内容」，紧凑行用于「选一项」。
 */
export interface CompactRow {
  /** 左侧前置标识，如 `E01`、`TR1`、`CC`；不传则正文左对齐 */
  lead?: string;
  /** 主标题，单行显示，超出由 UI 省略 */
  title: string;
  /** 副标题，单行显示，如「播放至 00:42:18」 */
  subtitle?: string;
  /** 尾部次要信息，如时长 `01:32:10`、`SRT · 外挂` */
  meta?: string;
  /** 是否当前项：左侧 2dp 青条 + 淡青渐变 + 勾选，标题转白 */
  current?: boolean;
  /** 是否禁用：整行 40% 透明，不响应点击 */
  disabled?: boolean;
  /** 语义色调，缺省为 `default` */
  tone?: RowTone;
  /** 尾部形式，缺省为 `none` */
  trailing?: RowTrailing;
}
```

## 同步卡

同步卡不是卡片浏览类组件：不带封面、不叠标签、不支持长按删除，只表达任务状态与操作。

```ts
/**
 * 同步任务状态
 *
 * - `connecting`：连接中（只在同步中心出现，首页卡不渲染）
 * - `running`：进行中（青）
 * - `paused`：已暂停（黄）
 * - `done`：已完成（绿）
 * - `failed`：失败（红）
 * - `canceled`：用户取消（红）
 */
export type SyncState = "connecting" | "running" | "paused" | "done" | "failed" | "canceled";

/**
 * 同步卡上的操作
 *
 * - `pause`：暂停（主按钮，外发光）
 * - `resume`：继续（主按钮，外发光）
 * - `cancel`：取消（危险，内层填充转红，需二次确认）
 * - `resync`：重新同步（主按钮）
 * - `retry`：重试（主按钮）
 */
export type SyncAction = "pause" | "resume" | "cancel" | "resync" | "retry";

/**
 * 暂停原因
 *
 * - `manual`：手动暂停
 * - `wifiLost`：Wi-Fi 断开
 * - `killed`：应用被系统回收 / 断电
 */
export type SyncPauseReason = "manual" | "wifiLost" | "killed";

/**
 * 同步阶段
 *
 * - `down`：阶段 1，PC → 手机
 * - `up`：阶段 2，手机 → PC
 */
export type SyncPhase = "down" | "up";

/**
 * 同步卡
 *
 * 首页内容区最上方，最多一张；没有任务记录时整卡不渲染。
 */
export interface SyncCard {
  /** 任务状态 */
  state: SyncState;
  /** 当前阶段（进行中 / 暂停 / 失败时有值；完成态不写阶段） */
  phase?: SyncPhase;
  /** 本次任务要跑几个阶段：单向为 1，默认双向为 2 */
  phaseCount?: 1 | 2;
  /** 目标设备名，如 `DESKTOP-VK` */
  deviceName: string;
  /** 已传字节（按当前阶段算，与 sync_task.done_bytes 同源） */
  bytesTransferred: number;
  /** 当前阶段总字节（与 sync_task.total_bytes 同源；不是两阶段之和） */
  bytesTotal: number;
  /** 已传文件数（仅辅助计数，不参与进度条） */
  transferred: number;
  /** 文件总数（仅辅助计数） */
  total: number;
  /** 当前文件（进行中时显示） */
  currentFile?: string;
  /** 速度，字节/秒（进行中时显示） */
  speedBps?: number;
  /** 剩余时间，毫秒（进行中时显示） */
  remainingMs?: number;
  /** 暂停原因（paused 时显示） */
  pauseReason?: SyncPauseReason;
  /** 失败文件数（failed 时显示） */
  failedFiles?: number;
  /** 结束时间，UTC 毫秒（已完成/失败时用于「X 分钟前完成」） */
  finishedAt?: number;
  /** 本次新增文件数（已完成时显示） */
  addedFiles?: number;
  /** 本次更新文件数（已完成时显示） */
  updatedFiles?: number;
  /** 本次跳过文件数（已完成时显示） */
  skippedFiles?: number;
  /** 失败原因（失败时显示） */
  errorMessage?: string;
  /** 分叉冲突数（来自 mergeSummary，单独展示，不混入四项计数） */
  conflictFiles?: number;
  /** 保留本地数（来自 mergeSummary，单独展示） */
  keptLocalFiles?: number;
  /** 待确认条目数：> 0 时明细行下方显示「N 项待确认」，点击进同步中心 */
  pendingCount?: number;
  /** 该状态下可用的操作，按数组顺序从左到右渲染 */
  actions: SyncAction[];
}
```

## 约束

- **卡片不落表**：`CardBase` 的字段全部由 IP 与物料派生，不新增存储字段。
- **标签来源是物料**：HDR / 杜比 / 分辨率取自视频物料；杜比 / 码率取自音频物料；同一 IP 有多个物料时取 `material_binding.role = primary` 的那条。
- **标题与时长不由卡片改写**：截断、省略、格式化（如 `01:32:10`）都在渲染层做，卡片只给原始值。
- **进度层是插槽**：`progress` 缺省即普通卡片；播放记录传入后成为记录卡。
- **同步卡独立**：不与 `AnyCard` 混用，避免误加封面或标签。

## 与其它类型的关系

| 类型 | 关系 |
|---|---|
| [IP 层](../../ip.md) | `ipId` 指向 PlayableIPBase 的某个终端 IP；`title` 取 IP 名称 |
| [文件层](../../file.md) | `hdr` / `dolby` / `resolution` / `rate` / `durationMs` 来自绑定的物料 |
