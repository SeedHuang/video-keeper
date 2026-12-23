# 类型定义 · Android 通用视图层

Android 页面与组件共用的**读取模型**：播放分类、播放记录、回卷组、排行榜行、同步待确认与非同步列表、搜索建议。它们不落表，由服务层查询结果映射而来。

通用基元（分页、动作、分组、空错态、设置项、存储行、设备行）已上移到 [跨端视图基元](../ui.md)，本文件不再重复声明；卡片与列表组件见 [components/card.md](components/card.md)，内容实体见 [IP 层](../ip.md) 与 [文件层](../file.md)。

| 基元 | 定义位置 | 本文件用法 |
|---|---|---|
| `LoadState` / `AsyncBlock` / `ListBlock` | [../ui.md](../ui.md) | 每块包一层，互不阻塞 |
| `PageQuery` / `PageResult` / `SortKey` | [../ui.md](../ui.md) | 搜索与列表分页 |
| `ActionVM` / `EmptyVM` / `ErrorVM` | [../ui.md](../ui.md) | 操作、空态、错误 |
| `SectionVM` / `TabVM` / `FilterChipVM` | [../ui.md](../ui.md) | 分组、Tab、筛选 |
| `SettingItemVM` | [../ui.md](../ui.md) | 配置管理 |
| `StorageRowVM` / `StorageSummaryVM` | [../ui.md](../ui.md) | 存储管理 |
| `BoundDeviceVM` | [../ui.md](../ui.md) | 已绑定电脑 |
| `FailureVM` | [../ui.md](../ui.md) | 同步失败项 |
| `HighlightRange` | [../ui.md](../ui.md) | 搜索高亮 |

## 一、Android 专属

```typescript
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
```

## 二、复用约定

- **基元只有一份**：分页、动作、分组、空错态、设置项、存储行、设备行都在 [../ui.md](../ui.md)；Android 侧只做组合。
- **卡片不在这里重定义**：凡是「看内容」的列表与轮播一律用 [components/card.md](components/card.md) 的 `AnyCard` / `CompactRow` / `IconButton` / `SyncCard`。
- **一个结构只定义一次**：页面文档只声明用到哪几块，不抄字段。
- **不落表**：本文件全部是读取模型；对应的存储结构见 `servcies/android/*` 的表结构一节。
