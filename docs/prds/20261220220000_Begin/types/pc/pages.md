# 类型定义 · PC 页面契约

Electron 每个页面的读取模型。原则与 Android 相同：**只组合已有块**——基元来自 [跨端视图基元](../ui.md)，实体来自 [IP 层](../ip.md) / [文件层](../file.md)，PC 专属读取模型来自 [pc/index.md](index.md)。

页面之间能复用的先抽到「共享块」，页面只声明用到哪几块，不重新定义字段。

## 共享块

```typescript
// 侧栏导航项、标题条、全局提示条：定义在 components/navigation.md，这里只组合。

/**
 * 页面骨架
 *
 * 左侧固定导航 + 顶部标题条 + 内容区；不做二级页面返回栈，详情一律右侧抽屉。
 */
interface PcLayoutPageData {
  /** 侧栏：五项固定，可折叠为图标轨 */
  sideNav: SideNavVM;
  /** 当前路由 id，与侧栏选中项同源 */
  activeId: string;
  /** 顶部条：标题、副标题、右侧动作 */
  topBar: PcTopBarVM;
  /** 全局提示条：目录缺失、防火墙拦截、会话失效 */
  notice?: NoticeVM;
}

/**
 * 资源列表查询
 *
 * 在通用分页上补三个筛选维度；排序只用于按文件视图。
 */
interface LibraryQuery extends PageQuery {
  /** 关键字：作品名或文件名 */
  keyword?: string;
  /** 物料类型；缺省为全部 */
  kind?: "video" | "audio" | "subtitle" | "lyric";
  /** 物料状态：可用 / 孤立 / 缺失 / 重复 */
  state?: "usable" | "orphan" | "missing" | "duplicate";
  /** 按更新时间或名称 */
  sort?: "recent" | "name" | "size";
}

/**
 * 勾选工具条
 *
 * 资源列表与待确认列表共用：选中后浮在列表底部，显示数量、占用与可执行动作。
 */
interface SelectionBarVM {
  count: number;
  /** 选中项合计字节 */
  sizeBytes?: number;
  actions: ActionVM[];
}
```

- 详情不用独立页面：`LibraryIpDetailVM`、`CrawlResultVM` 都从右侧抽屉展示，路由不变。
- 头图区复用 [跨端视图基元](../ui.md) 的 `MediaHeroVM`，PC 侧主操作是「打开所在目录」，没有播放键。

## 一、概览

```typescript
/**
 * 概览页
 *
 * 四块独立：库统计、最近入库、后台任务、同步与设备；任何一块失败不拖垮整页。
 */
interface PcOverviewPageData {
  /** 资源根目录状态；未配置时整页只显示引导 */
  root: ResourceRootVM;
  /** 计数卡：作品 / 文件 / 占用 */
  stats: {
    ipCount: number;
    fileCount: number;
    totalBytes: number;
    /** 按类型拆的计数，顺序固定为 视频 / 音频 / 字幕 / 歌词 */
    byKind: Array<{ kind: string; label: string; count: number }>;
  };
  /** 最近入库：按更新时间倒序，最多 10 条 */
  recent: ListBlock<StorageRowVM>;
  /** 后台任务摘要；缺省等价于全部为 0（含 pendingResults） */
  tasks?: {
    running?: CrawlJobVM;
    queuedCount: number;
    failedCount: number;
    /** 待确认抓取结果数 */
    pendingResults: number;
  };
  /** 本机监听与手机在线 */
  sync: PcSyncStatusVM;
  /** 已绑定手机，最多展示 3 台 */
  devices: BoundDeviceVM[];
  /** 磁盘占用 */
  storage: StorageSummaryVM;
  /** 快捷动作：添加文件、开始抓取、打开资源目录、导出诊断 */
  quickActions: ActionVM[];
  /** 首次使用且目录为空时的引导 */
  empty?: EmptyVM;
}
```

- `stats` 由资源库算好，页面不再遍历列表；计数与「按作品 / 按文件」口径一致。
- 快捷动作只有四个，不随状态增减；不可用的动作置灰而不是消失。

## 二、资源管理

```typescript
/**
 * 资源管理页
 *
 * 两种视图共用一套查询与列表：按作品（IP + 子物料）、按文件（一条物料一行）。
 */
interface PcLibraryPageData {
  root: ResourceRootVM;
  /** 顶部汇总：已用 / 可用 / 可释放 */
  summary: StorageSummaryVM;
  /** 类型 chip：全部 / 视频 / 音频 / 字幕 / 歌词，带条数 */
  chips: FilterChipVM[];
  /** 视图切换 */
  view: "byIp" | "byFile";
  /** 当前查询，回填搜索框与筛选 */
  query: LibraryQuery;
  /** 列表；按作品时行可展开子物料 */
  list: ListBlock<StorageRowVM>;
  /** 勾选后出现 */
  selection?: SelectionBarVM;
  /** 右侧抽屉：点开作品或文件时填充 */
  detail?: LibraryIpDetailVM;
  /** 孤立物料：有文件但没绑到 IP，需要用户处理 */
  orphans?: { count: number; action: ActionVM };
  /** 目录为空 / 筛选无结果，两种文案由服务区分 */
  empty?: EmptyVM;
}
```

| 规则 | 约定 |
|---|---|
| 两种视图 | 切换只改 `view` 与查询，不跳路由；勾选状态清空 |
| 展开行 | 按作品视图展开才拉子物料，不预加载全部 |
| 删除 | 必须走危险 confirm，文案写明「会同时删除磁盘文件」 |
| 缺失 / 重复 | 行内标 `missing` / `duplicate`，不自动清理 |
| 详情 | 抽屉里可改绑定（孤立物料指定 IP）、重试探测、打开所在目录 |

## 三、抓取与待确认

```typescript
/**
 * 抓取页
 *
 * 四个 Tab：任务、待确认结果、字幕、配方库；配额条只在字幕 Tab 出现。
 */
interface PcCrawlerPageData {
  tabs: TabVM[];
  activeTab: "jobs" | "results" | "subtitles" | "recipes";
  /** 任务列表 */
  jobs?: {
    list: ListBlock<CrawlJobVM>;
    actions: ActionVM[];
  };
  /** 待确认结果 */
  results?: {
    /** 全部 / 待确认 / 已匹配 / 已确认 / 已忽略 */
    chips: FilterChipVM[];
    list: ListBlock<CrawlResultVM>;
    /** 批量确认 / 批量忽略 */
    selection?: SelectionBarVM;
  };
  /** 字幕任务 */
  subtitles?: {
    quota: ProviderQuotaVM;
    list: ListBlock<SubtitleTaskVM>;
    /** 抽屉里展示某条任务的候选 */
    candidates?: ListBlock<SubtitleCandidateVM>;
  };
  /** 配方库：清单 + YAML 编辑草稿 */
  recipes?: RecipesPanelVM;
  /** 新建抓取弹层；关闭时缺省 */
  newJob?: NewCrawlVM;
  /** 没有配方 / 没有任务时的引导 */
  empty?: EmptyVM;
}
```

- 配额条常驻：`remaining` 为 0 时按钮置灰并显示重置时间，不让用户白点。
- `token` 未配置时整个字幕 Tab 进入禁用态，只留「去设置」。
- 任务与结果都只读服务算好的状态；页面不重算进度与置信度。

## 四、同步与设备

```typescript
/**
 * 同步与设备页
 *
 * PC 只看「我在听、谁连过我」，任务进度仍在手机侧，不在这里镜像。
 */
interface PcSyncPageData {
  status: PcSyncStatusVM;
  /** 本机登录的账号摘要 */
  session: PcSessionVM;
  /** 已绑定手机 */
  devices: ListBlock<BoundDeviceVM>;
  /** 正在展示的配对卡：添加手机 / 扫码登录 / 配对码 */
  pairing?: PairingVM;
  /** 拒收记录：删过手机上传的文件后生成 */
  rejected: ListBlock<RejectedPathVM>;
  /** offer 记录，只在排查抽屉展示 */
  offerLog?: PcOfferLogVM;
  /** 请求失败、校验失败等，最多 5 条 */
  failures?: FailureVM[];
  /** 防火墙未放行时的提示与动作 */
  firewall?: {
    allowed: boolean;
    action: ActionVM;
  };
  /** 未登录时整页只显示登录引导 */
  gate?: EmptyVM;
}
```

| 规则 | 约定 |
|---|---|
| 会话失效 | 整页进 `gate`，不显示半截的设备列表 |
| 端口 | 展示「实际端口」，并说明重启会变；不承诺固定 |
| 配对卡 | 一张卡按 `kind` 切换内容，倒计时由服务给剩余毫秒 |
| 拒收记录 | 可逐条解除，解除后提示「手机下次同步会重新上传」 |
| 不镜像任务 | 不显示手机侧速度 / 剩余时间 / 失败列表，避免两套进度 |

## 五、设置

```typescript
/**
 * 设置页
 *
 * 分组顺序：资源目录 / 网络与端口 / 同步策略 / 抓取与字幕 / 通知 / 账号与安全 / 关于。
 */
interface PcSettingsPageData {
  groups: SectionVM<SettingItemVM>[];
  /** 资源目录状态，随分组一起展示 */
  root: ResourceRootVM;
  /** 敏感项：只回答「是否已配置」，永不回显明文 */
  secrets: Array<{
    /** 配置键，如 assrt.token */
    key: string;
    label: string;
    configured: boolean;
    /** 设置 / 替换 / 清除 */
    actions: ActionVM[];
  }>;
  /** 关于：版本与协议 */
  about: {
    version: string;
    /** crawler sidecar 版本；未启动缺省 */
    sidecarVersion?: string;
    /** 本地库 schema 版本 */
    schemaVersion: number;
  };
  /** 系统通知能力与权限；未检测时缺省 */
  notification?: NotificationStatusVM;
}
```

- 设置项全部复用 `SettingItemVM`，控件只有开关 / 下拉 / 只读 / 动作四种。
- 白名单、端口类型这类固定项用 `readonly` 并写明「为什么不能改」。
- 改目录是危险操作：先停同步与抓取，失败要能回退到旧路径。

## 六、首次运行与登录

```typescript
/**
 * 首次运行引导
 *
 * 四步线性，不做跳过：选目录 → 建本机账号 → 配手机 → 完成。
 */
interface OnboardingPageData {
  step: "chooseRoot" | "createAccount" | "pairPhone" | "done";
  root?: ResourceRootVM;
  accountCreated: boolean;
  pairing?: PairingVM;
  error?: ErrorVM;
}

/**
 * 登录页
 *
 * 密码与扫码并列；锁定倒计时由服务给剩余毫秒，页面每秒本地递减。
 */
interface PcLoginPageData {
  mode: "password" | "qr" | "locked";
  /** 上次成功的用户名，可预填 */
  username?: string;
  /** 密码是否已有输入（页面不存明文） */
  hasPassword: boolean;
  /** 锁定剩余毫秒 */
  lockRemainingMs?: number;
  /** 扫码登录二维码 */
  qr?: PairingVM;
  error?: ErrorVM;
  /** 会话失效的提示条 */
  notice?: string;
}
```

- 首次运行没有「跳过」：没有本机账号，手机就无法登录；没有 resource 目录，同步没有内容可发。
- 登录页只出现 PC 能用的方式：密码、扫码；生物识别是手机能力，不在 PC 出现。

## 七、复用关系

| 页面 | 复用的块 | 不重复定义 |
|---|---|---|
| 骨架 | `PcLayoutPageData`、`SideNavVM`、`PcTopBarVM`、`NoticeVM` | 侧栏、标题条、全局提示 |
| 概览 | `StorageRowVM`、`StorageSummaryVM`、`PcSyncStatusVM`、`BoundDeviceVM`、`CrawlJobVM` | 计数卡、最近入库、任务摘要 |
| 资源管理 | `LibraryQuery`、`ListBlock`、`StorageRowVM`、`LibraryIpDetailVM`、`SelectionBarVM` | 列表、筛选、勾选条、详情 |
| 抓取与待确认 | `CrawlJobVM`、`CrawlResultVM`、`SubtitleTaskVM`、`ProviderQuotaVM`、`FilterChipVM` | 任务行、结果行、配额条 |
| 同步与设备 | `PcSyncStatusVM`、`PcSessionVM`、`BoundDeviceVM`、`RejectedPathVM`、`FailureVM`、`PairingVM` | 状态卡、设备行、拒收行 |
| 设置 | `SettingItemVM`、`SectionVM`、`ResourceRootVM` | 分组、密钥行、关于 |
| 首次运行 / 登录 | `PairingVM`、`ErrorVM`、`ResourceRootVM` | 步骤、倒计时、错误 |

## 八、与其它文档

| 文档 | 关系 |
|---|---|
| [pc/index.md](index.md) | 本文件所有 PC 专属字段的来源 |
| [components/navigation.md](components/navigation.md) | 侧栏、标题条、全局提示条 |
| [components/table.md](components/table.md) | 列表区的表格、排序、勾选 |
| [components/panel.md](components/panel.md) | 面板、统计卡、工具条、抽屉 |
| [components/feedback.md](components/feedback.md) | 提示、对话框、长任务进度 |
| [../ui.md](../ui.md) | 跨端基元：分页、动作、分组、空错态、设置项、存储行、设备行、头图区 |
| [../ui.md](../ui.md) | `MediaHeroVM`（跨端视图基元） |
| [../../servcies/pc/index.md](../../servcies/pc/index.md) | 五个服务与依赖方向 |
| [../../servcies/pc/library/index.md](../../servcies/pc/library/index.md) | 资源列表、详情、存储汇总的查询来源 |
| [../../servcies/pc/crawler/index.md](../../servcies/pc/crawler/index.md) | 任务、结果、字幕与配额 |
| [../../servcies/pc/sync/index.md](../../servcies/pc/sync/index.md) | 监听状态、设备、拒收记录 |
| [资源管理页规格](../../ui/pc/pages/library/index.md) | 本契约的第一个落地页面，含可交互预览 |
| [抓取与待确认页规格](../../ui/pc/pages/crawler/index.md) | 任务 / 待确认 / 字幕 / 配方库四个 Tab 的落地页面 |
| [同步与设备页规格](../../ui/pc/pages/sync/index.md) | 监听、绑定手机、配对卡、拒收记录 |
| [设置页规格](../../ui/pc/pages/settings/index.md) | 资源目录、端口、同步基线、字幕 token、账号安全 |
| [概览页规格](../../ui/pc/pages/overview/index.md) | 统计、最近入库、任务摘要、同步与存储 |
| [首次运行与登录页规格](../../ui/pc/pages/onboarding/index.md) | 引导四步、密码与扫码登录、锁定 |
| [PC 页面总览](../../ui/pc/index.md) | 外壳、页面清单、跨页跳转与规则 |
| [配方库规格](../../ui/pc/pages/recipes/index.md) | YAML 解析、结构校验、试跑与版本冲突 |
