# 类型定义 · Android 端

Android 客户端专属的读取模型。跨端实体不在本目录重复定义。

| 文件 | 内容 |
|---|---|
| [components/card.md](components/card.md) | 卡片、紧凑行、图标按钮、同步卡、列表栅格与生命周期信号 |
| [components/list.md](components/list.md) | 列表容器状态：首屏形态、底部加载、选中态 |
| [components/feedback.md](components/feedback.md) | 反馈组件：Toast / Alert / Confirm 的数据契约 |
| [components/icon.md](components/icon.md) | 图标使用契约：尺寸档、颜色态、`IconVM` |
| [components/navigation.md](components/navigation.md) | 底部导航与标题栏：`BottomNavItemVM` / `TopBarVM` |
| [ui.md](ui.md) | 通用视图层：分页、范围、排序、动作、分组、播放记录、设置项、同步中心条目、存储行 |
| [pages.md](pages.md) | 页面契约：覆盖 `ui/android/pages` 下 13 个页面目录（含布局与记录页） |

共享实体在上一层，两端共用：

- [IP 层](../ip.md)：内容类型、IP 基类、季 / 集 / 专辑 / 曲 / 章
- [文件层](../file.md)：物料与格式、时长
- [用户与设置层](../user.md)：用户、验证状态、两端设置

PC 端专属类型见 [../pc/index.md](../pc/index.md)。

## 约定

- 平台专属的组件、页面、视图模型只放本目录；跨端实体只放根目录，不在两端各写一份。
- 页面契约只做组合：卡片、紧凑行、图标按钮、同步卡沿用 [components/card.md](components/card.md)，公共字段沿用 [ui.md](ui.md)。
- 类型只描述「读出来是什么」，不描述表结构；存储见 `servcies/android/*`。

## 抽象原则（基类 vs 组合）

判断顺序：

1. **共同字段 ≥ 3 且语义相同** → 抽基类，用 `extends`；
2. **只共享 `id` 或一两个字段** → 不建基类，结构化类型直接写字段；
3. **字段名像但语义不同** → 用组合或泛型，不强行合并；
4. **不为「以后可能」预埋空基类**，继承链最多一层。

已有基类：`PlayableIPBase` / `VideoIP` / `SoundIP`（共享实体）、`FileBase` / `Audio`（文件）、`CardBase`（卡片）、`DialogBaseVM`（弹窗）。

| 候选 | 结论 | 理由 |
|---|---|---|
| `AlertVM` + `ConfirmVM` | **抽 `DialogBaseVM`** | 共用 `id` / `title` / `message` / `confirmLabel` / `tone`，只有「有无取消」和必填性不同 |
| `TabVM` + `BottomNavItemVM` | 不合并 | Tab 没有图标与运行态，Nav 有 `selected` / `running`；合并会产出一堆可选字段 |
| `IconButton` + `BottomNavItemVM` | 不合并 | 一个是列表节点（角标、置灰），一个是导航项（选中、运行态）；共同只有 icon/label |
| `FilterChipVM` + `TabVM` | 不合并 | chip 有 `count` / `disabled`，Tab 有 `badge` 与切换语义 |
| `CompactRow` + `CardBase` | 不合并 | 紧凑行没有封面与时长，继承会塞入空字段；两者都是列表节点，但不是同一种渲染 |
| `SyncPendingItemVM` + `SyncExcludedItemVM` + `FailureVM` | 不合并 | 交集只有 `path`；时间字段分别是 `eventAt` / `deletedAt` / 无，语义不同 |
| `StorageRowVM` + `CardBase` | 不合并 | 存储行可勾选、可展开，卡片只做展示 |
| 各 `*PageData` | 不建 `PageBase` | 页面之间没有共同业务字段；复用已由 `ListBlock` / `SectionVM` / `LayoutPageData` 组合完成 |
| `ToastVM` + `DialogVM` | 不合并 | Toast 不打断、无按钮；Dialog 是模态并必须回应，只共享 `id` / `message` |

## 组件类型关系

与根 [index.md](../../index.md) 的 IP / 文件图同一套记法：`<|--` 继承、`*--` 组合、`-->` 引用。字段只列判别性字段，完整定义见各组件文件。

`ActionVM` / `StorageRowVM` / `StorageSummaryVM` / `BoundDeviceVM` / `FailureVM` / `DialogBaseVM` / `ToastVM` / `MediaHeroVM` 已上移到 [跨端视图基元](../ui.md)，图中保留这些节点只为看关系，字段以基元文件为准。

```mermaid
classDiagram
    class CardBase {
        +string ipId
        +string title
        +number durationMs
    }
    class CardProgressLayer {
        +string text
        +number ratio
        +boolean done
    }
    class VideoCard {
        +boolean hdr
        +boolean dolby
        +string resolution
    }
    class AudioCard {
        +boolean dolby
        +string rate
    }
    class CompactRow {
        +string lead
        +string title
        +boolean current
    }
    class IconButton {
        +string icon
        +string label
        +number count
        +boolean disabled
    }
    class ListGridConfig {
        +ListLayout layout
        +number columns
        +number columnGap
        +number rowGap
    }
    class CardLifecycleSignal
    class SyncCard {
        +SyncState state
        +SyncPhase phase
        +number pendingCount
    }
    class ListChromeVM {
        +ListPhase phase
        +ListFooterVM footer
    }
    class ListFooterVM {
        +ListFooterState state
        +string text
    }
    class ListSelectionVM {
        +string mode
        +list selectedIds
    }
    class DialogBaseVM {
        +string id
        +string title
        +string message
        +string confirmLabel
    }
    class AlertVM {
        +string kind
    }
    class ConfirmVM {
        +string kind
        +string cancelLabel
    }
    class ToastVM {
        +FeedbackTone tone
        +string message
        +number durationMs
        +boolean dismissible
        +number count
    }
    class FeedbackRequest
    class IconVM {
        +string name
        +IconSize size
        +IconTone tone
    }
    class BottomNavItemVM {
        +NavId id
        +string label
        +boolean selected
        +boolean running
        +number badge
    }
    class BottomNavVM
    class TopBarVM {
        +string title
        +boolean showBack
    }
    class ActionVM {
        +string id
        +string label
    }
    class EmptyVM {
        +string title
    }
    class ErrorVM {
        +string message
        +boolean retryable
    }

    CardBase <|-- VideoCard
    CardBase <|-- AudioCard
    CardBase *-- CardProgressLayer : progress
    CardBase --> PlayableIPBase : ipId

    DialogBaseVM <|-- AlertVM
    DialogBaseVM <|-- ConfirmVM
    FeedbackRequest *-- ToastVM
    FeedbackRequest *-- AlertVM
    FeedbackRequest *-- ConfirmVM

    ListChromeVM *-- ListFooterVM
    ListChromeVM *-- ListSelectionVM
    ListChromeVM --> ListPhase
    ListChromeVM --> ListGridConfig
    ListChromeVM --> CardLifecycleSignal
    ListChromeVM --> EmptyVM
    ListChromeVM --> ErrorVM

    CompactRow --> ListGridConfig : grid
    IconButton --> ListGridConfig : grid
    IconButton --> IconVM : icon
    BottomNavItemVM --> IconVM : icon
    BottomNavVM *-- BottomNavItemVM : items
    TopBarVM *-- ActionVM : actions
    SyncCard *-- ActionVM : actions
```

读法：`CardBase` 只被视频卡 / 音频卡继承；`DialogBaseVM` 只被 Alert / Confirm 继承。列表、图标、导航、同步卡都靠引用组合，不共享空基类。

## 页面类型关系

页面契约只做组合：共享块 + 组件 + 通用视图，页面之间不互相继承。

```mermaid
classDiagram
    class HomePageData {
        +SyncCard sync
        +list quickEntries
        +SectionVM playback
    }
    class MediaHomePageData {
        +CarouselVM carousel
        +list tabs
        +ListBlock list
    }
    class AlbumPageData {
        +MediaHeroVM hero
        +ListBlock items
        +list sections
    }
    class DetailPageData {
        +MediaHeroVM hero
        +ListBlock list
        +LyricVM lyric
    }
    class RecordsPageData {
        +list chips
        +ListBlock list
    }
    class SearchPageData {
        +string keyword
        +list history
        +ListBlock suggestions
    }
    class SearchResultPageData {
        +string query
        +string scope
        +string sort
        +ListBlock result
    }
    class LoginPageData {
        +string mode
        +string reason
        +ErrorVM error
    }
    class ConfigPageData {
        +list groups
        +list boundDevices
    }
    class SyncCenterPageData {
        +SyncCard task
        +list pending
        +list excluded
        +StorageSummaryVM storage
    }
    class LayoutPageData {
        +TopBarVM topBar
        +BottomNavVM bottomNav
        +boolean syncRunning
    }

    class CarouselVM {
        +list items
    }
    class LyricVM {
        +list lines
        +number offsetMs
    }
    class ResultGroupVM {
        +string id
        +string kind
        +string countLabel
    }
    class BoundDeviceVM {
        +string deviceId
        +string status
    }
    class MediaHeroVM {
        +string ipId
        +string title
        +list actions
    }
    class DetailSectionVM {
        +string id
        +string kind
        +list rows
    }
    class PlaybackGroupVM {
        +string id
        +string kind
        +AnyCard card
        +PlaybackRecordVM last
    }

    class AnyCard
    class IconButton
    class SyncCard
    class SectionVM
    class ListBlock
    class FilterChipVM
    class ActionVM
    class EmptyVM
    class ErrorVM
    class TopBarVM
    class BottomNavVM
    class SyncPendingItemVM
    class SyncExcludedItemVM
    class FailureVM
    class StorageRowVM
    class SettingItemVM
    class StorageSummaryVM
    class PlaybackRecordVM

    HomePageData *-- SyncCard : sync
    HomePageData *-- IconButton : quickEntries
    HomePageData *-- SectionVM : playback
    HomePageData --> PlaybackGroupVM : items
    HomePageData --> EmptyVM : empty

    MediaHomePageData *-- CarouselVM : carousel
    MediaHomePageData *-- ListBlock : list
    MediaHomePageData --> AnyCard : items

    AlbumPageData *-- MediaHeroVM : hero
    AlbumPageData *-- ListBlock : items
    AlbumPageData --> DetailSectionVM : sections

    DetailPageData *-- MediaHeroVM : hero
    DetailPageData *-- ListBlock : list
    DetailPageData --> LyricVM : lyric
    DetailPageData --> DetailSectionVM : sections

    RecordsPageData *-- ListBlock : list
    RecordsPageData --> PlaybackGroupVM : items
    RecordsPageData --> FilterChipVM : chips

    SearchPageData --> ListBlock : suggestions
    SearchResultPageData *-- ListBlock : result
    SearchResultPageData --> ResultGroupVM : items
    SearchResultPageData --> FilterChipVM : chips

    LoginPageData --> ErrorVM : error

    ConfigPageData *-- SectionVM : groups
    ConfigPageData --> BoundDeviceVM : boundDevices
    ConfigPageData --> SettingItemVM : items

    SyncCenterPageData *-- SyncCard : task
    SyncCenterPageData --> SyncPendingItemVM : pending
    SyncCenterPageData --> SyncExcludedItemVM : excluded
    SyncCenterPageData --> FailureVM : failures
    SyncCenterPageData --> StorageRowVM : storage

    LayoutPageData *-- TopBarVM : topBar
    LayoutPageData --> BottomNavVM : bottomNav

    PlaybackGroupVM *-- AnyCard : card
```

读法：`HomePageData` 与 `RecordsPageData` 共用 `PlaybackGroupVM`；`MediaHomePageData` 被视频 / 音频首页复用；`DetailPageData` 被视频 / 音频详情复用；`LayoutPageData` 只引用导航类型，不持有业务块。页面之间没有继承边。
