# 类型定义 · 页面契约

每个页面用到的数据结构。原则是**组合已有的块**：[通用视图层](ui.md) 提供分页、分组、动作、记录、设置项等；[卡片与列表组件](components/card.md) 提供卡片、紧凑行、图标按钮、同步卡；[IP 层](../ip.md) 与[文件层](../file.md) 提供内容实体。

页面之间能复用的先抽到「共享块」，页面只声明自己用到哪几块，不重新定义字段。

## 共享块

```typescript
/**
 * 轮播
 *
 * 视频首页与音频首页共用：最近 3 个、5 秒自动、手动后暂停。
 */
interface CarouselVM {
  /** 轮播项，复用大卡 */
  items: AnyCard[];
  /** 自动切换间隔（毫秒），0 表示不自动 */
  autoPlayMs: number;
}

/**
 * 歌词
 *
 * 音频详情与播放页共用；解析结果由歌词引擎给，页面只渲染。
 */
interface LyricLineVM {
  /** 起始时间（毫秒） */
  atMs: number;
  /** 该行文本；空行表示间奏 */
  text: string;
}

interface LyricVM {
  lines: LyricLineVM[];
  /** 全局偏移（毫秒），用户可调 */
  offsetMs: number;
  /** 是否只有纯文本、没有时间轴 */
  plain?: boolean;
}

/**
 * 分组节点结果
 *
 * 搜索结果里的季 / 专辑：不是可播 IP，没有时长，用「12 集 / 8 首」代替时长位。
 */
interface ResultGroupVM {
  /** 分组节点 id：seasonId / albumId */
  id: string;
  /** 节点类型 */
  kind: "season" | "album";
  /** 标题：剧名 · 第 N 季 / 专辑名 */
  title: string;
  /** 副行：剧集 · 2024 / 专辑 · 歌手 */
  meta: string;
  /** 封面 */
  poster?: string;
  /** 数量文案：12 集 / 8 首 / 12 章 */
  countLabel: string;
}

/**
 * 已绑定电脑
 *
 * 配置管理的「已绑定电脑」与登录后的绑定清单共用。
 */
interface BoundDeviceVM {
  deviceId: string;
  /** 电脑名，如 DESKTOP-VK */
  name: string;
  /** 最后在线，UTC 毫秒 */
  lastSeenAt?: number;
  /** 在线 / 失联 / 暂停 */
  status: "online" | "lost" | "paused";
  /** 是否已暂停同步（暂停时绑定保留） */
  suspended?: boolean;
}

/**
 * 详情页头图区
 *
 * 电影 / 单集 / 短视频 / 歌曲 / 章节 / 季 / 专辑共用。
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
  /** 主操作：播放 / 继续 / 恢复同步 */
  actions: ActionVM[];
}

/**
 * 详情页信息区
 *
 * `kind` 决定渲染成紧凑行列表还是卡片列表，不新增区类型。
 */
interface DetailSectionVM {
  id: string;
  /** episodes / tracks / chapters 用紧凑行；related / credits 用卡片或紧凑行 */
  kind: "episodes" | "tracks" | "chapters" | "credits" | "info" | "related";
  title?: string;
  /** 区标题右侧的计数或操作 */
  countLabel?: string;
  more?: ActionVM;
  rows: Array<CompactRow | AnyCard>;
}
```

## 一、首页

```typescript
/**
 * 综合首页
 *
 * 三块互相独立：同步卡可缺省、快捷入口固定 6 个、播放记录组可全空。
 */
interface HomePageData {
  /** 同步卡；无任务记录时缺省 */
  sync?: SyncCard;
  /** 六类快捷入口，顺序固定，0 值置灰 */
  quickEntries: IconButton[];
  /** 播放记录组：电影 / 电视剧 / 短视频 / 音乐 / 专辑 / 有声书 */
  playback: SectionVM<PlaybackGroupVM>[];
  /** 首次使用空态：三块都空时展示 */
  empty?: EmptyVM;
}
```

## 二、视频首页 / 音频首页

两页结构相同，共用一份契约，只是 Tab 与结果项不同：

```typescript
/**
 * 媒体库首页（视频 / 音频共用）
 */
interface MediaHomePageData {
  /** 顶部轮播，短视频不进轮播 */
  carousel: CarouselVM;
  /** 三个或四个 Tab，带未看新增角标 */
  tabs: TabVM[];
  /** 当前 Tab id */
  activeTab: string;
  /** 当前 Tab 的列表：普通卡片；音频「排行榜」Tab 为 RankRowVM */
  list: ListBlock<AnyCard | RankRowVM>;
}

/** 视频首页：电影 / 剧集（按季）/ 短视频 */
type VideoHomePageData = MediaHomePageData;

/** 音频首页：音乐 / 专辑 / 有声书 / 排行榜 */
type SoundHomePageData = MediaHomePageData;
```

## 三、聚合详情页（季 / 专辑 / 有声书）

```typescript
/**
 * 聚合详情页
 *
 * 一个聚合节点 + 一串可播子项：季 → 集、专辑 → 曲、有声书 → 章。
 * 子项统一用紧凑行，点一条播一条。
 */
interface AlbumPageData {
  hero: MediaHeroVM;
  /** 子项列表：集 / 曲 / 章，按序排列，支持分页 */
  items: ListBlock<CompactRow>;
  /** 信息区：人物、原著、简介等 */
  sections: DetailSectionVM[];
  /** 空态：该季 / 专辑下没有可播子项 */
  empty?: EmptyVM;
}
```

## 四、视频详情 / 音频详情

```typescript
/**
 * 播放详情页（视频 / 音频共用）
 */
interface DetailPageData {
  hero: MediaHeroVM;
  /** Tab：视频为「选集 / 本集信息」，音频为「信息 / 歌词」 */
  tabs?: TabVM[];
  activeTab?: string;
  /** 选集 / 播放列表 / 章节：紧凑行 */
  list: ListBlock<CompactRow>;
  /** 信息区 */
  sections: DetailSectionVM[];
  /** 音频详情才有：歌词 */
  lyric?: LyricVM;
}

type VideoDetailPageData = DetailPageData;
type SoundDetailPageData = DetailPageData;
```

## 五、播放记录页

```typescript
/**
 * 播放记录页
 *
 * 与首页的区别：这里看全部记录，按类别筛选，不限制每组 2 张。
 * 每一行仍是回卷后的组（季 / 专辑 / 单条），不是原始单集。
 */
interface RecordsPageData {
  /** 预选类别；「全部」为 all */
  scope: MediaCategory | "all";
  /** 顶部类别切换 chip：全部 + 六类 */
  chips: FilterChipVM[];
  /** 记录行，按最近播放时间倒序 */
  list: ListBlock<PlaybackGroupVM>;
  /** 空态：一条记录都没有 */
  empty?: EmptyVM;
}
```

## 六、搜索

```typescript
/**
 * 搜索页：只产出查询词，不展示结果
 */
interface SearchPageData {
  /** 进入时的范围，硬边界 */
  scope: MediaScope;
  /** 当前输入 */
  keyword: string;
  /** 当前范围的历史词（最多 10 条） */
  history: string[];
  /** 输入建议（最多 5 条）；无输入时缺省 */
  suggestions?: ListBlock<SearchSuggestionVM>;
}

/**
 * 搜索结果页
 *
 * 两种入口共用：搜索页带 query；首页快捷入口带空 query + category。
 */
interface SearchResultPageData {
  /** 查询词；快捷入口进入时为空串 */
  query: string;
  /** 范围；快捷入口进入时必填 */
  scope: MediaScope;
  /** 排序：搜索页进入默认 relevance，快捷入口进入默认 recent */
  sort: SortKey;
  /** 类型 chip：范围是细分类型时不渲染 */
  chips: FilterChipVM[];
  /** 结果列表：卡片 + 分组节点 */
  result: ListBlock<AnyCard | ResultGroupVM>;
  /** 计数行：「找到 42 个结果」；0 时不显示 */
  countLabel?: string;
  /** 空态：查询词有值但 0 结果 */
  empty?: EmptyVM;
}
```

## 七、登录

```typescript
/**
 * 登录方式
 */
type LoginMethod = "password" | "biometric" | "qr";

/**
 * 登录页
 *
 * 页面只表达「现在该显示什么」，锁定倒计时、许可倒计时都由服务给剩余毫秒，
 * 页面每秒本地递减，不自己算截止时间。
 */
interface LoginPageData {
  /** 当前形态：方式选择 / 密码 / 扫码 / 首次登录账号密码 / 解锁 / 锁定 */
  mode: "choose" | "password" | "scan" | "grant" | "biometric" | "locked";
  /** 进入原因：被顶下线 / 需要绑定 / 手动进入 */
  reason?: "sessionReplaced" | "needBind" | "manual";
  /** 进入来源，决定成功后返回哪里 */
  from: "config" | "sync" | "launch";
  /** 本机可用的登录方式：无本地会话时不出现 biometric */
  methods: LoginMethod[];
  /** 用户名，可预填上次成功登录的名字 */
  username?: string;
  /** 密码字段是否已有输入（页面不存明文） */
  hasPassword: boolean;
  /** 锁定剩余毫秒；> 0 时禁用输入与生物识别 */
  lockRemainingMs?: number;
  /** 首次登录许可剩余毫秒 */
  grantRemainingMs?: number;
  /** 表单错误 */
  error?: ErrorVM;
  /** 被顶下线的提示条文案 */
  notice?: string;
}
```

## 八、配置管理

```typescript
/**
 * 配置管理页
 *
 * 分组顺序：同步 / 播放 / 缓存 / 安全 / 已绑定电脑 / 排除清单 / 覆盖与重置。
 */
interface ConfigPageData {
  /** 设置分组，每组内是 SettingItemVM */
  groups: SectionVM<SettingItemVM>[];
  /** 已绑定电脑；未登录时为空并显示登录条 */
  boundDevices: BoundDeviceVM[];
  /** 是否已登录；false 时「添加电脑」置灰 */
  loggedIn: boolean;
  /** 排除清单条目数 */
  excludedCount: number;
  /** 被本机覆盖的配置键 */
  overriddenKeys: string[];
}
```

## 九、同步中心

```typescript
/**
 * 同步中心
 *
 * 连接、任务、待确认、失败、非同步列表、存储管理各占一块；块之间互不阻塞。
 */
interface SyncCenterPageData {
  /** 连接状态 */
  connection: {
    state: "connected" | "connecting" | "disconnected";
    deviceName?: string;
    ip?: string;
    /** 当前速度，字节/秒 */
    speedBps?: number;
  };
  /** 任务卡；无任务记录时缺省 */
  task?: SyncCard;
  /** 本次任务计数（与任务卡同源；conflict / keptLocal 来自 mergeSummary，不混入四项） */
  counts?: { added: number; updated: number; skipped: number; failed: number; conflict: number; keptLocal: number };
  /** 上次同步时间，UTC 毫秒 */
  lastSyncedAt?: number;
  /** 待确认条目：电脑删除 / 拒收 */
  pending: SyncPendingItemVM[];
  /** 失败项 */
  failures: SyncFailureVM[];
  /** 非同步列表 */
  excluded: SyncExcludedItemVM[];
  /** 存储管理 */
  storage: {
    summary: StorageSummaryVM;
    rows: ListBlock<StorageRowVM>;
  };
  /** 未登录 / 被顶下线时的替代内容 */
  gate?: EmptyVM;
}
```

## 十、布局（页面骨架）

```typescript
/**
 * 页面骨架
 *
 * 一级页面：标题栏（无返回）+ 底部导航；二级页面：标题栏（返回）+ 无底部导航。
 * 类型引用 [navigation.md](components/navigation.md) 的 TopBarVM / BottomNavVM。
 */
interface LayoutPageData {
  /** 页面层级：一级页面带底部导航，二级页面不带 */
  level: "primary" | "secondary";
  /** 标题栏：标题、返回键、右侧动作 */
  topBar: TopBarVM;
  /** 底部导航；二级页面缺省 */
  bottomNav?: BottomNavVM;
  /** 同步是否在跑：驱动同步 Tab 图标旋转，与任务状态同源 */
  syncRunning: boolean;
}
```

- 底部导航固定五项，`syncRunning` 只影响「同步」项的旋转，不改变颜色与选中底。
- 二级页面不渲染底部导航；返回键行为由 `topBar` 决定。
- 页面骨架不持有业务数据，业务块由各页面自己的契约提供。

## 十一、页面与块的复用关系

| 页面 | 复用到的块 | 不重复定义 |
|---|---|---|
| 首页 | `SyncCard`、`IconButton`、`SectionVM`、`PlaybackGroupVM` | 卡面、角标、进度层 |
| 视频 / 音频首页 | `CarouselVM`、`TabVM`、`ListBlock`、`AnyCard`、`RankRowVM` | 轮播、Tab、列表分页 |
| 聚合详情 / 播放详情 | `MediaHeroVM`、`DetailSectionVM`、`CompactRow`、`LyricVM` | 头图、信息区、歌词 |
| 搜索 / 搜索结果 | `MediaScope`、`PageQuery`、`FilterChipVM`、`ResultGroupVM` | 范围、分页、chip、分组行 |
| 登录 | `LoginPageData`、`ErrorVM` | 方式、倒计时、错误 |
| 配置管理 | `SettingItemVM`、`SectionVM`、`BoundDeviceVM` | 控件形态、绑定行 |
| 同步中心 | `SyncCard`、`SyncPendingItemVM`、`SyncExcludedItemVM`、`StorageRowVM` | 任务卡、条目、存储行 |
| 布局 | `LayoutPageData`、`TopBarVM`、`BottomNavVM` | 页面层级、导航项、同步运行态 |

## 十二、与其它文档

| 文档 | 关系 |
|---|---|
| [通用视图层](ui.md) | 本文件所有非实体字段的来源 |
| [卡片与列表组件](components/card.md) | `AnyCard` / `CompactRow` / `IconButton` / `SyncCard` |
| [IP 层](../ip.md) | `PlayableCategory`、季 / 专辑 / 单集等实体 |
| [文件层](../file.md) | 物料与时长、格式 |
| [servcies/android/library](../../servcies/android/library/index.md) | 首页、首页聚合、搜索、存储管理的查询与表结构 |
| [servcies/android/playback](../../servcies/android/playback/index.md) | 播放记录与进度的来源 |
| [servcies/android/config](../../servcies/android/config/index.md) | 设置项与配置覆盖的存储 |
