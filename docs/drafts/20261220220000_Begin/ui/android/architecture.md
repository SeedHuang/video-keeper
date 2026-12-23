# Android 客户端架构

播放器不从零写：**解码与播放交给 Media3，业务与界面自己写**。本文说明分几层、每层有哪些组件、各自负责什么，以及三条关键流程。

## 一、分层

```
UI 层
├─ 播放页（视频 / 音频）
├─ 曲库与列表页
├─ 设置页
└─ 门锁页
────────────────────────────
业务层
├─ 本地物料校验（文件 → sync_state）
├─ 播放控制（媒体会话、通知栏、音频焦点）
├─ 音轨与字幕选择
├─ 歌词引擎
├─ 手势控制
├─ 能力探测与降级
└─ 同步客户端（与 PC）
────────────────────────────
引擎层（第三方）
├─ Media3 / ExoPlayer
├─ ffmpeg 扩展（APE / AC3 / EAC3 / DTS / TrueHD）
└─ 系统音频（AudioEffect / Spatializer / 系统 Dolby）
────────────────────────────
数据层
├─ 本地数据库（Room：内容库、播放记录、同步账本、配置、会话）
├─ 三个素材目录 video/ audio/ subtitles/
└─ 设置与用户（Room 表，见 servcies/android/*）
```

**一条原则**：上层调下层，下层不知道上层；业务逻辑不写进引擎层，以后换引擎不用重写业务。

## 二、组件职责

| 组件 | 负责什么 | 不负责 |
|---|---|---|
| MediaLibraryScanner | 校验本地物料是否存在、算 hash、回写 `sync_state` | 不生成 IP、不解析业务元数据 |
| IPBinder | 把物料记录绑定到终端 IP（VideoIP / SoundIP） | 不读文件内容 |
| PlaybackService | 封装 ExoPlayer，处理媒体会话、通知栏、音频焦点、后台播放 | 不做界面 |
| TrackSelector | 列出当前 IP 下可用的音轨物料，切换音轨 | 不管理文件 |
| SubtitleSelector | 列出字幕物料，切换或关闭字幕 | 不解析歌词 |
| LyricEngine | 解析 lrc、维护时间轴、输出当前行 | 不负责滚动动画 |
| GestureController | 双击播放暂停、纵向调亮度/音量、横向拖进度、歌词区拖拽 | 不碰播放器状态机 |
| CapabilityProbe | 探测解码器、音效、空间音频、输出采样率 | 不决定界面怎么显示 |
| EffectChain | 把均衡器、低音增强绑定到播放会话 | 不做杜比处理 |
| LockGate | 进入 App 与后台回前台的生物识别验证 | 不管账号 |
| SyncClient | 与 PC 端配对、增量同步 | 不解析媒体 |

## 三、播放启动流程

```mermaid
flowchart TD
    A["用户点击物料"] --> B["读取物料记录"]
    B --> C["按 IPInfo 取终端 IP"]
    C --> D["CapabilityProbe 探测解码能力"]
    D --> E{"平台能解吗"}
    E -->|能| F["Media3 平台解码"]
    E -->|不能| G["ffmpeg 扩展解码"]
    F --> H["绑定字幕与音轨物料"]
    G --> H
    H --> I["PlaybackService 开始播放"]
    I --> J["通知栏与媒体会话就绪"]
```

要点：**先探测再决定解码路径**，不要等播放失败再回退；字幕和音轨是独立物料，绑定到同一个 IP 上，切换时只改轨道选择，不换文件来源。

## 四、能力探测与降级

```mermaid
flowchart TD
    A["启动或切换耳机"] --> B["CapabilityProbe"]
    B --> C["解码器：MediaCodecList"]
    B --> D["音效：AudioEffect 描述"]
    B --> E["空间音频：Spatializer"]
    B --> F["输出采样率：PROPERTY_OUTPUT_SAMPLE_RATE"]
    C --> G["能力清单 Capabilities"]
    D --> G
    E --> G
    F --> G
    G --> H{"能力存在吗"}
    H -->|存在| I["显示开关并启用"]
    H -->|不存在| J["隐藏开关并提示原因"]
```

两条规则：

- 系统杜比没有公开查询接口，界面只提供“前往系统音效设置”的入口，文案写“由系统控制”；
- 输出采样率低于文件采样率时，提示“将被重采样”，不假装是无损输出。

## 五、歌词与手势

```mermaid
flowchart TD
    A["播放音频"] --> B["按 SoundIP 找 lrc 物料"]
    B --> C{"有歌词吗"}
    C -->|没有| D["显示无歌词"]
    C -->|有| E["LyricEngine 解析时间轴"]
    E --> F["按播放进度取当前行"]
    F --> G["歌词区自动滚动"]
    G --> H["用户拖拽歌词"]
    H --> I["定位到对应时间点"]
```

歌词和字幕走同一套物料模型：都是 `subtitles/` 下的文件，非 lrc 绑视频 IP，lrc 绑音频 IP。

## 六、音轨与字幕切换（必须）

音轨切换是硬需求，不是可选项。实现上不换文件、不重建播放器，只改轨道选择。

```mermaid
flowchart TD
    A["用户打开音轨或字幕菜单"] --> B["TrackSelector / SubtitleSelector 查询该 VideoIP 下的物料"]
    B --> C["展示语种、是否评论轨、字幕格式"]
    C --> D["用户选择"]
    D --> E["Media3 设置轨道选择参数"]
    E --> F["播放继续，不重建播放器"]
```

要点：

- 音轨物料自带 `lang` 与 `isDirector`，菜单直接按这两个字段展示；
- 字幕物料按 `subTitlesType` 区分格式，非 lrc 绑 `VideoIP`；
- 切换只改轨道选择，文件和 IP 绑定都不变。

## 七、技术选型

| 用途 | 选择 | 许可 |
|---|---|---|
| 播放内核 | Media3 / ExoPlayer | Apache-2.0 |
| 特殊格式解码 | ffmpeg 扩展（参考 Just Player 的配置） | 取决于所选扩展 |
| 参考实现 | Just Player | Unlicense |
| 音效 | AudioEffect 子类（Equalizer / BassBoost / Virtualizer） | 系统 API |
| 空间音频 | Spatializer | 系统 API |

## 八、与其它文档的关系

- 物料与 IP 的类型定义：[types/ip.md](../../types/ip.md)、[types/file.md](../../types/file.md)
- 页面与组件的读取模型：[types/android/ui.md](../../types/android/ui.md)、[types/android/pages.md](../../types/android/pages.md)
- 媒体库、播放记录、配置服务：[library](../../servcies/android/library/index.md)、[playback](../../servcies/android/playback/index.md)、[config](../../servcies/android/config/index.md)
- 双端同步：[data-transfer.md](../../data-transfer.md)
- 门锁策略：[security.md](../../security.md)
- 播放能力清单：[video.md](video.md)、[music.md](music.md)
