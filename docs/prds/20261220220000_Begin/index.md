# 我要做一个视频和音频播放器Android App以及它的Electron管理系统，

## 命名

- **中文名**：守藏（shǒu zàng）
- **英文名**：Keeper

「守藏」是「守护所藏」的缩合，重心在守而不在藏：库里的东西不是待消费的内容，是托付保管的东西。这与「IP 是内容身份，文件是物理承载」的定位一致——应用守的是身份，文件只是副本。英文名 Keeper 与之同义，两个音节，拼写无歧义，可直接用作应用名与发布名。

落地约定：

| 场合 | 用名 |
|---|---|
| Android 应用名 / 桌面图标 | 守藏 |
| Electron 应用名 / 窗口标题 | 守藏（英文环境 Keeper） |
| 安装目录 / AUMID / 产物文件名 / mDNS 实例 | `Keeper`：`%LOCALAPPDATA%\Programs\Keeper`、`com.keeper.desktop`、`Keeper-Setup-<version>.exe`、`Keeper-<deviceName>` |
| 内部存储路径 | 沿用 `video-keeper`，属存储路径而非品牌露出，不随显示名更名 |

- 文档与预览里的品牌字一律写「守藏」，不再出现 `VIDEO KEEPER` 这类第三种写法。

## 设计理念

这是 IP 与文件管理的核心，后续功能都按这套结构生长。

### 一、IP 与文件分离

- **IP 是内容身份，文件是物理承载**。一部电影、一集剧、一首歌都是 IP，文件只是它在磁盘上的副本。
- 同一个 IP 可以有多个文件（不同码率、不同来源），但身份只有一个；换文件不换 IP。
- 文件被删除、移动、重新编码，IP 定义不受影响；IP 没有文件时只是「暂无可用文件」。

### 二、IP 是泛指，按挂载能力分三类

原作、剧集、季、集、电影、歌曲、有声书都可以是 IP，所以公共字段收在 `IPBase`（id、中英文名、海报）。

| 类别 | 成员 | contentType | 能否挂文件 |
|---|---|---|---|
| 分组节点 | TVSeries、Season、Album | 无 | 否 |
| 终端可播放 IP | Movie、Episode、ShortVideo、Music、Audiobook | 有 | 是 |
| 来源作品 | OriginWork | 无 | 否 |

`Person`（角色与真人）同样继承 `IPBase`，但只作为被引用对象；`CastMember` 是关系记录，不继承 `IPBase`。

终端可播放 IP 统一继承 `PlayableIPBase`（`IPBase` 的子接口），其下再分两支：`VideoIP`（Movie / Episode / ShortVideo）与 `SoundIP`（Music / Audiobook）。分组节点、来源作品、人员直接继承 `IPBase`。**终端与否、视频侧还是音频侧，在继承层就分开了。**

共有属性提升到中间基类：`VideoIP` 与 `SoundIP` 都持有出演关系、标签、原著；`VideoIP` 另有导演，`SoundIP` 另有专辑与声优/歌手。子类只保留差异化字段——`Episode` 的季与集号、`Music` / `Audiobook` 的专辑内序号、各类型的 `contentType` 字面量。原著至多一个，没有即原创；跨作品引用的 `relatedWorks` 暂不建模。

视频、音频、字幕是**物料**，不是 IP：没有 contentType、不能分组，只能通过 `IPInfo` 绑定终端 IP。

`contentType` 只属于终端可播放 IP，读视图靠它决定渲染成电影、某一集还是短视频。

### 三、绑定 1:1，共享靠同一个 IP

- 每个物料绑定**一个**终端 IP（1:1）。
- **视频、音轨、非 lrc 字幕绑定 `VideoIP`**：指向同一部电影或同一集，播放时即可互换字幕与音轨。
- **音乐/有声书物料、lrc 歌词绑定 `SoundIP`**：指向同一首歌或有声书。
- `Subtitles` 的绑定类型是 `VideoIP | SoundIP`，由文件格式决定走哪一侧。

### 四、引用一律子指向父

- `Episode → Season → TVSeries`、`Music / Audiobook → Album`，分组节点不持有子列表。
- 剧集类内容的**聚合单位是季**：一部剧多季就是多个 album，`TVSeries` 只承载作品级的人物与原著，不单独成页。
- 这样剧集、专辑、原著的统计只需要一种遍历方向（向上 rollup），不必为两种方向各写一套。
- **人物与原著挂在节点上，不靠聚合推导**：剧集（TVSeries）与专辑（Album）各自持有导演 / 演播、出演关系、原著；只有「曲目、集数、季度」这类集合仍是**派生视图**，查询时现算。

### 五、这份 JSON 是读视图

- 类型中的关联对象是**内嵌**的，因为它是读视图——读的时候用最新数据拼接，冗余只是渲染成本。
- 读视图只出不进：不拿它回写实体，否则内嵌副本会分叉。
- 落到关系型存储时，独占数据内嵌、共享实体存 id；分界是「独占还是共享」，不是「表还是 JSON」。
- **手机上运行时落 SQLite（Room）**：JSON 只作 PC → 手机的传输与校验载体，查询不读 JSON；`ipinfo/data` 按类型分片，导入器只重导变化的分片（详见 [syncCenter/index.md](ui/android/pages/syncCenter/index.md)）。
- 子类独有字段（目前只有 `Episode.season` / `num`）先按 `contentType` 用类型守卫收窄再读，禁止 `as unknown as` 直接绕过类型检查。

```typescript
/** 按 contentType 收窄到具体类型 */
function asEpisode(ip: VideoIP): ip is Episode {
  return ip.contentType === "episode";
}
```

### 六、文件层与目录对齐

- `FileBase` 统一 id、文件名、hash、路径与时间；物料四类：`Video`、`Track`、`Sound`、`Subtitles`，其中 `Track` 与 `Sound` 共用 `Audio` 基类。
- 拆分依据是**物理属性**，不是作品类型：`Track` 多了语种与评论标记；`Sound` 没有额外属性，是歌还是有声书由绑定的 IP 决定。
- 语言只作为物理属性出现在音轨与字幕上（播放切换用）；音乐、有声书的语言属于 IP 层元数据，当前不建模。
- 目录与类型对应：`media/video`、`media/audio`（音轨与音乐共用）、`media/subtitles`；同步白名单见下一条，其余路径一律不传。

### 七、类关系视图

IP 层：全部继承 `IPBase`；实线箭头是引用，方向一律子指向父（分组节点不持有子列表）。

```mermaid
classDiagram
    class IPBase {
        +string id
        +string zhName
        +string foreignName
        +string poster
    }
    class PlayableIPBase {
        +contentType
    }
    class VideoIP {
        +videoContentType contentType
        +directors
        +cast
        +tags
        +originWork
    }
    class SoundIP {
        +soundContentType contentType
        +album
        +voicers
        +cast
        +originWork
        +tags
    }
    class TVSeries {
        +directors
        +cast
        +originWork
    }
    class Season {
        +number num
    }
    class Album {
        +voicers
        +cast
        +originWork
    }
    class Movie
    class Episode {
        +number num
    }
    class ShortVideo
    class Music {
        +number num
    }
    class Audiobook {
        +number num
    }
    class OriginWork {
        +author
    }
    class Person {
        +boolean isACharacter
    }
    class Tag {
        +string id
        +string zhName
        +string foreignName
    }
    class Dimension {
        +string id
        +string zhName
        +string foreignName
    }
    class CastMember {
        +Person character
        +Person actor
    }

    IPBase <|-- TVSeries
    IPBase <|-- Season
    IPBase <|-- Album
    IPBase <|-- PlayableIPBase
    IPBase <|-- OriginWork
    IPBase <|-- Person

    PlayableIPBase <|-- VideoIP
    PlayableIPBase <|-- SoundIP
    VideoIP <|-- Movie
    VideoIP <|-- Episode
    VideoIP <|-- ShortVideo
    SoundIP <|-- Music
    SoundIP <|-- Audiobook

    Season --> TVSeries : series
    Episode --> Season : season
    Music --> Album : album
    Audiobook --> Album : album
    VideoIP --> OriginWork : originWork
    SoundIP --> OriginWork : originWork
    TVSeries --> OriginWork : originWork
    Album --> OriginWork : originWork

    VideoIP *-- CastMember : cast
    SoundIP *-- CastMember : cast
    TVSeries *-- CastMember : cast
    Album *-- CastMember : cast
    CastMember --> Person : character / actor
    VideoIP --> Person : directors
    TVSeries --> Person : directors
    SoundIP --> Person : voicers
    Album --> Person : voicers
    OriginWork --> Person : author

    Movie --> Tag : tags
    Episode --> Tag : tags
    ShortVideo --> Tag : tags
    Music --> Tag : tags
    Audiobook --> Tag : tags
    Tag --> Dimension : dimensions
```

文件层：四类物料都不是 IP；`Video`、`Track` 绑视频侧，`Sound` 绑音频侧，`Subtitles` 按格式走两侧。

```mermaid
classDiagram
    class FileBase {
        +string id
        +string name
        +string hash
        +string path
        +Date createTime
        +Date lastModifiedTime
    }
    class Multimedia {
        +number duration
    }
    class Video {
        +videoType type
    }
    class Audio {
        +audioType type
    }
    class Track {
        +string lang
        +boolean isDirector
    }
    class Sound
    class Subtitles {
        +subTitlesType type
        +string lang
    }

    FileBase <|-- Video
    FileBase <|-- Audio
    FileBase <|-- Subtitles
    Multimedia <|-- Video
    Multimedia <|-- Audio
    Audio <|-- Track
    Audio <|-- Sound
    Video --> VideoIP : IPInfo
    Track --> VideoIP : IPInfo
    Sound --> SoundIP : IPInfo
    Subtitles --> VideoIP : IPInfo（非 lrc）
    Subtitles --> SoundIP : IPInfo（lrc）
```

> 两图为 Mermaid 语法，GitHub 与支持 Mermaid 的编辑器可直接渲染；不支持时显示为代码块，按文本也能读出继承与引用关系。

### 为什么这样设计

- **身份唯一**：统计、去重、共享判断都只认 IP id。
- **类型自证**：终端与分组节点在继承层就分叉（`PlayableIPBase` vs `IPBase`），无需额外约定或运行时判断。
- **物料不冒充身份**：音轨不再单独建 IP，它就是绑到视频 IP 上的音频物料，与字幕同等地位。
- **可扩展**：新增内容类型（综艺、广播剧）只要继承 `IPBase` 并加入终端联合，绑定与统计自动可用。
- **一处定义**：分组、绑定、聚合各有唯一表达，不会出现两套遍历逻辑。
- **文件可替换**：升级画质、补字幕只动文件层，内容身份不变。

## 功能点

### 视频播放（Android App）
支持主流视频格式与编码；杜比与 HDR 按设备直通能力与 Media3 实测结果播放，不支持时降混；4K / 1080p / 720p 60 帧，双击与手势控制，声轨切换，在线与本地字幕。

[查看详情](ui/android/video.md)

### 音乐播放（Android App）
支持 wav / mp3 / flac 等无损格式，播放特效与封面切换，在线与本地歌词，均衡器与音量归一化，拖拽调整进度与查看歌词。

[查看详情](ui/android/music.md)

### 数据传输
Windows 与 Android 经 Wi-Fi 单向或双向同步，默认增量；白名单为 `media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`，其余路径一律不传。

[查看详情](data-transfer.md)（早期备忘，仅供溯源）

### 资源管理（Electron应用）
resource 目录选择、双端全量/增量同步、端口与防火墙策略；用户配置持久化在 `%USERPROFILE%\.video-keeper` 下，卸载重装不丢失。

[查看详情](resource-management.md)（早期需求备忘，仅供溯源）

### 信息来源
视频、音频与标签信息来自站点爬取，需要可扩展的爬取能力，以及通用的「抓取什么」的指定方式。

[查看详情](data-source.md)

### 安全
PC 是账号权威，手机只登录与扫码授权；密码哈希、生物识别门锁、会话、绑定、二维码与传输威胁边界各有一份说明。

[查看详情](security.md)

### 类型定义
跨端实体（IP、文件、用户与设置）放在根目录，平台专属的组件、视图模型与页面契约放在 `types/android`、`types/pc` 下；JSDoc 标准注释，数据层合并后可直接生成 JSON Schema。

| 文件 | 内容 |
|---|---|
| [IP 层](types/ip.md) | 内容类型枚举、维度与标签、IP 基类（PlayableIPBase / VideoIP / SoundIP）、原著与人物、出演关系，以及电影、剧集、季、集、短视频、专辑、歌曲、有声书；剧集与专辑节点也持有导演 / 演播、出演关系与原著 |
| [文件层](types/file.md) | 文件格式枚举、播放属性、文件基类，以及视频、音轨、音乐/有声书、字幕四类物料 |
| [用户与设置层](types/user.md) | 门锁延迟枚举、用户、验证状态，以及 Android 端与 PC 端设置（含通知开关） |
| [跨端视图基元](types/ui.md) | 分页、动作、分组、空错态、设置项、存储行、设备行、失败项、Toast 与 Dialog：两端唯一一份 |
| [Android 类型入口](types/android/index.md) | Android 专属类型的目录与约定，通用基元引用 `types/ui.md` |
| [卡片层（Android）](types/android/components/card.md) | 卡片栅格与媒体类型、卡片基类与进度层插槽、视频/音频卡与六种变体、紧凑行，以及同步卡 |
| [通用视图层（Android）](types/android/ui.md) | Android 专属：播放分类、播放记录与回卷、同步待确认、搜索建议 |
| [页面契约（Android）](types/android/pages.md) | 首页、媒体首页、聚合与播放详情、记录页、搜索、结果页、登录、配置、同步中心的组合契约 |
| [PC 类型入口](types/pc/index.md) | 资源库、抓取与字幕、同步状态、配对、通知、壳层状态 |
| [页面契约（PC）](types/pc/pages.md) | 概览、资源管理、抓取与待确认、配方库、同步与设备、设置、首次运行与登录 |
| [组件契约（PC）](types/pc/components/navigation.md) | 侧栏、标题条、表格、面板、抽屉、反馈与进度 |

> 三层不能独立编译：文件层的 `VideoIP` / `SoundIP` 引用 IP 层类型，生成 Schema 或代码前需先合并。

## 服务与页面

| 入口 | 内容 |
|---|---|
| [Android 服务总览](servcies/android/index.md) | 用户 / 配置 / 媒体库 / 播放记录 / 同步五个服务 |
| [PC 服务总览](servcies/pc/index.md) | 用户 / 配置 / 资源库 / 同步 / 抓取五个服务 |
| [Android 页面总览](ui/android/index.md) | 手机页面骨架与页面清单 |
| [PC 页面总览](ui/pc/index.md) | 侧栏、页面清单、跨页规则；[预览索引](ui/pc/index.html) 可直接点开 |
| [壳层与托盘](ui/pc/shell/index.md) | 关闭即收起、托盘退出、同步与抓取的系统通知 |
| [安装与分发](distribution.md) | 安装版 / 绿色版、AppUserModelID、sidecar 打包、升级与卸载 |
| [数据与迁移](storage-migration.md) | 本地库归属、备份、schema 升级与分片版本 |
| [日志与诊断](logging.md) | 日志位置、脱敏清单、诊断包 |
| [错误码](errors.md) | 全项目错误码、HTTP 状态、文案与重试约定 |
| [工程架构](architecture.md) | monorepo 结构、共享契约、三方库与安装位置 |
