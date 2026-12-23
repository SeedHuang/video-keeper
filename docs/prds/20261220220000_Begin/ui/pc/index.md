# PC 端页面总览

Electron 端的页面地图：外壳怎么分、有哪几页、每页对应哪份契约与预览。页面规格在 `ui/pc/pages/*`，读取模型在 [types/pc/pages.md](../../types/pc/pages.md)，本文件只做索引与跨页规则。

> 可交互入口：[预览索引 index.html](index.html)，九张页面缩略图，点开即用。

## 一、外壳

```text
┌──────────────────────────────────────────────────────────────┐
│ 标题条（窗口控制）                                            │
├──────────┬───────────────────────────────────────────────────┤
│ 侧栏      │ 页面标题条：标题 + 副标题 + 右侧动作                │
│ 概览      ├───────────────────────────────────────────────────┤
│ 资源      │ 内容区                          ┌───────────────┐ │
│ 抓取 ●    │   …                            │ 详情抽屉 420px │ │
│ 同步      │                                └───────────────┘ │
│ 设置      │                                                   │
└──────────┴───────────────────────────────────────────────────┘
```

| 项 | 约定 |
|---|---|
| 导航 | 侧栏五项，固定顺序：概览 / 资源 / 抓取 / 同步 / 设置 |
| 底部导航 | 没有；桌面端不做移动端式 Tab |
| 层级 | 单层路由；详情、编辑、候选一律右侧抽屉，不进二级页 |
| 抽屉 | 宽 420–440px，覆盖内容区但不遮侧栏；同一时刻只有一个 |
| 提示条 | 全局提示（目录缺失、防火墙、会话失效）放在标题条下方，不遮挡内容 |
| 响应式 | 窄于 1100px 时侧栏折叠为图标轨，右栏落到主区下方 |
| 托盘 | 点窗口 X 只收起到托盘；退出只能走托盘右键 |
| 通知 | 同步 / 抓取完成或失败发 Windows 通知，点击回到对应页面 |

## 二、页面清单

| 页面 | 路由 id | 一句话职责 | 契约 | 规格 | 预览 |
|---|---|---|---|---|---|
| 概览 | `overview` | 库有多大、最近进了什么、后台在跑什么、手机连没连上 | `PcOverviewPageData` | [规格](pages/overview/index.md) | [预览](pages/overview/preview.html) |
| 资源管理 | `library` | 看清 resource、修绑定、删文件 | `PcLibraryPageData` | [规格](pages/library/index.md) | [预览](pages/library/preview.html) |
| 抓取与待确认 | `crawler` | 跑抓取、确认结果、补字幕 | `PcCrawlerPageData` | [规格](pages/crawler/index.md) | [预览](pages/crawler/preview.html) |
| 配方库（抓取子视图） | `crawler/recipes` | YAML 配方的新增、编辑、试跑与版本 | `RecipesPanelVM` | [规格](pages/recipes/index.md) | [预览](pages/recipes/preview.html) |
| 同步与设备 | `sync` | 在听、谁被绑定、拒收了什么 | `PcSyncPageData` | [规格](pages/sync/index.md) | [预览](pages/sync/preview.html) |
| 设置 | `settings` | 目录、端口、同步基线、密钥、账号 | `PcSettingsPageData` | [规格](pages/settings/index.md) | [预览](pages/settings/preview.html) |
| 首次运行 | —（壳外） | 选目录 → 建账号 → 配对 → 完成 | `OnboardingPageData` | [规格](pages/onboarding/index.md) | [预览](pages/onboarding/preview.html) |
| 登录 | —（壳外） | 密码或手机扫码授权本机 | `PcLoginPageData` | [规格](pages/login/index.md) | [预览](pages/login/preview.html) |
| 壳层 / 托盘 | —（系统） | 收起、托盘菜单、退出、系统通知 | `TrayStateVM` | [规格](shell/index.md) | [预览](shell/preview.html) |

- 首次运行与登录都不显示侧栏，是独立的一层；完成或登录成功后才进主壳。
- 页面之间没有父子关系，跳转一律带上下文参数（如筛选或选中的 IP），不靠全局状态。

## 三、跨页跳转

| 从 | 到 | 带什么 |
|---|---|---|
| 概览 · 统计卡 | 资源管理 | 视图（按作品 / 按文件） |
| 概览 · 最近入库 | 资源管理 | 打开对应详情抽屉 |
| 概览 · 任务卡 | 抓取与待确认 | Tab + 失败筛选 |
| 概览 · 同步卡 | 同步与设备 | — |
| 资源管理 · 补字幕 | 抓取与待确认 | 字幕 Tab + 预填该作品 |
| 抓取 · 确认结果 | 留在本页 | 由资源库异步合并，不跳转 |
| 设置 · 更改目录 | 留在本页 | 完成后回概览刷新 |

- 跳转参数只用于「带过去一个筛选或选中项」，不在页面之间传业务状态。
- 从抽屉返回不改变列表位置与勾选（勾选仅在翻页、改筛选、切视图时清空）。

## 四、跨页规则

| 规则 | 说明 |
|---|---|
| 任务只在手机 | PC 任何页面都不显示手机侧同步进度、速度、剩余时间 |
| 删除只有一处 | 只有资源管理能删文件；概览、设置只给跳转 |
| 密钥只回答有无 | 设置页永远不回显 token 明文，其它页面不出现密钥 |
| 危险操作必确认 | 删文件、改目录、解绑、退出所有设备、删账号 |
| 状态不复制 | 同一数据只由一个页面负责展示，其它页面给入口不给副本 |
| 空态说清原因 | 未配置、故障、真的为空，三种文案必须不同 |
| 关闭不等于退出 | 点 X 只收起；托盘右键退出才结束进程 |
| 通知只做路由 | 点通知只聚焦窗口并跳页，不执行确认、删除、重试 |

## 五、组件与令牌

| 层 | 文件 |
|---|---|
| 导航、标题条、提示条 | [components/navigation.md](../../types/pc/components/navigation.md) |
| 表格、排序、勾选 | [components/table.md](../../types/pc/components/table.md) |
| 面板、统计卡、工具条、抽屉 | [components/panel.md](../../types/pc/components/panel.md) |
| 提示、对话框、长任务进度 | [components/feedback.md](../../types/pc/components/feedback.md) |
| 跨端基元 | [types/ui.md](../../types/ui.md) |
| 设计令牌 | [Android 设计令牌](../android/designtoken/index.md)（两端共用同一套颜色、间距、切角与动效） |

- 页面文档只写「用哪块、怎么排」，不重新定义按钮、卡片、空错态。
- 预览统一用同一套深色令牌与切角；窗口外框只是画布，不属于组件。

## 六、与其它文档

| 文档 | 关系 |
|---|---|
| [types/pc/pages.md](../../types/pc/pages.md) | 所有页面契约的唯一定义 |
| [types/pc/index.md](../../types/pc/index.md) | PC 专属读取模型 |
| [servcies/pc/index.md](../../servcies/pc/index.md) | 页面背后的服务边界 |
| [core/pc](../../core/pc/index.md) | 探测、转码、预览能力 |
| [Android 页面总览](../android/index.md) | 对端页面地图 |
