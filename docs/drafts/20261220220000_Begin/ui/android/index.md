# Android 页面总览

手机端的页面地图：外壳怎么分、有哪几页、每页对应哪份契约与预览。页面规格在 `ui/android/pages/*`，读取模型在 [types/android/pages.md](../../types/android/pages.md)，本文件只做索引与跨页规则。

## 一、外壳

```text
┌──────────────────────────────┐
│ 标题栏（一级无返回 / 二级有返回）│
├──────────────────────────────┤
│ 内容区                        │
│                              │
├──────────────────────────────┤
│ 首页 · 视频 · 音频 · 同步 · 设置 │
└──────────────────────────────┘
```

| 项 | 约定 |
|---|---|
| 底部导航 | 固定五项：首页 / 视频 / 音频 / 同步 / 设置 |
| 一级页面 | 带底部导航，标题栏无返回 |
| 二级页面 | 详情、记录、搜索、结果、登录、配置、聚合页；不带底部导航 |
| 同步运行态 | 只让「同步」图标旋转，不改变颜色与选中底 |
| 主题 | 深色、零圆角、切角；令牌见 [designtoken](designtoken/index.md) |

## 二、页面清单

| 页面 | 路由 id | 一句话职责 | 契约 | 规格 | 预览 |
|---|---|---|---|---|---|
| 首页 | `home` | 同步卡、六个快捷入口、播放记录组 | `HomePageData` | [规格](pages/home/index.md) | [预览](pages/home/preview.html) |
| 视频首页 | `video` | 电影 / 剧集（按季）/ 短视频 | `MediaHomePageData` | [规格](pages/videoHome/index.md) | [预览](pages/videoHome/preview.html) |
| 音频首页 | `sound` | 音乐 / 专辑 / 有声书 / 排行榜 | `MediaHomePageData` | [规格](pages/soundHome/index.md) | [预览](pages/soundHome/preview.html) |
| 视频详情 | `videoDetail` | 单集 / 电影播放与选集 | `DetailPageData` | [规格](pages/videoDetail/index.md) | [预览](pages/videoDetail/preview.html) |
| 音频详情 | `soundDetail` | 歌曲 / 章节播放与歌词 | `DetailPageData` | [规格](pages/soundDetail/index.md) | [预览](pages/soundDetail/preview.html) |
| 聚合详情 | `album` | 季 / 专辑 / 有声书的子项列表 | `AlbumPageData` | [规格](pages/album/index.md) | [预览](pages/album/preview.html) |
| 播放记录 | `records` | 全部记录、按类别筛选、清空 | `RecordsPageData` | [规格](pages/records/index.md) | [预览](pages/records/preview.html) |
| 搜索 | `search` | 只产出查询词与历史 | `SearchPageData` | [规格](pages/search/index.md) | [预览](pages/search/preview.html) |
| 搜索结果 | `searchResult` | 结果列表、类型 chip、排序 | `SearchResultPageData` | [规格](pages/searchResult/index.md) | [预览](pages/searchResult/preview.html) |
| 登录 | `login` | 密码 / 生物识别 / 扫码授权 | `LoginPageData` | [规格](pages/login/index.md) | [预览](pages/login/preview.html) |
| 配置管理 | `config` | 配置快照、本机覆盖、已绑定电脑 | `ConfigPageData` | [规格](pages/configManagment/index.md) | [预览](pages/configManagment/preview.html) |
| 同步中心 | `sync` | 任务、待确认、失败、存储管理 | `SyncCenterPageData` | [规格](pages/syncCenter/index.md) | [预览](pages/syncCenter/preview.html) |
| 页面骨架 | — | 标题栏 + 底部导航的组合 | `LayoutPageData` | [规格](pages/layout/index.md) | [预览](pages/layout/preview.html) |

## 三、跨页跳转

| 从 | 到 | 带什么 |
|---|---|---|
| 首页 · 快捷入口 | 视频首页 / 音频首页 | 类型范围（电影 / 剧集 / 音乐…） |
| 首页 · 播放记录组 | 记录页 | 组类别 |
| 视频 / 音频首页 · 卡片 | 视频 / 音频详情 | IP id |
| 剧集卡 / 季入口 | 聚合详情 | 季 id |
| 详情 · 选集 | 同一详情 | 切换当前集，不跳页 |
| 搜索 · 提交 | 搜索结果页 | 查询词 + 范围 |
| 同步卡 / 导航 | 同步中心 | 当前任务或待确认 Tab |

- 跳转只带「查看哪个对象 / 哪个筛选」，不带页面状态与服务快照。
- 二级页返回回到进入前的一级页与滚动位置；不回首页。

## 四、跨页规则

| 规则 | 说明 |
|---|---|
| UI 只调服务 | 页面不读写表、不拼同步与搜索逻辑，只渲染服务给的读取模型 |
| 状态不复制 | 同步进度、播放进度只在服务里维护，页面不各存一份 |
| 记录只落终端 IP | 季 / 专辑是查询时回卷，不写入 `playback_record` |
| 空态说清原因 | 未登录、未绑定、真的为空，三种文案不同 |
| 危险操作必确认 | 清空记录、删除文件、解绑、退出登录 |
| 上滑加载 | 列表分页用 offset/limit，不显示页码 |

## 五、组件与类型

| 层 | 文件 |
|---|---|
| 卡片、紧凑行、同步卡 | [components/card.md](../../types/android/components/card.md) |
| 列表状态与选择 | [components/list.md](../../types/android/components/list.md) |
| 导航与标题栏 | [components/navigation.md](../../types/android/components/navigation.md) |
| 图标 | [components/icon.md](../../types/android/components/icon.md) |
| 提示与弹窗 | [components/feedback.md](../../types/android/components/feedback.md) |
| 跨端基元 | [types/ui.md](../../types/ui.md) |
| 页面契约 | [types/android/pages.md](../../types/android/pages.md) |

## 六、与其它文档

| 文档 | 关系 |
|---|---|
| [Android 服务总览](../../servcies/android/index.md) | 页面背后的五个服务 |
| [页面契约](../../types/android/pages.md) | 所有页面读取模型的唯一定义 |
| [设计令牌](designtoken/index.md) | 颜色、间距、切角与动效 |
| [PC 页面总览](../pc/index.md) | 对端的页面地图 |
| [根 index](../../index.md) | 项目定位与类型分层 |
