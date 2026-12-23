# Android 播放核心（core）

> 定位：**播放内核的能力契约**。这里只回答「什么文件能播、靠什么解、播不了怎么办」，不写页面、不写同步、不写媒体库。
> 相关：播放器接入 [architecture.md](../../ui/android/architecture.md)、源格式 [types/file.md](../../types/file.md)、业务特性 [video.md](../../ui/android/video.md) / [music.md](../../ui/android/music.md)。

## 一、结论

**视频与音乐共用一套 Media3 / ExoPlayer，不引第二套播放器。**

- 主链路格式由 Media3 原生容器 + 平台解码器覆盖；音频补充 FFmpeg 扩展。
- 不支持的文件不硬扛：在 PC 入库时转码 / 重封装，手机端只提示「需在电脑端转换后同步」。
- HDR、4K/60、杜比视界、Atmos 直通属于**设备能力**，core 只探测与降级，不承诺全部设备可播。

## 二、需求与来源

| 需求 | 来源 |
|---|---|
| 视频 `MP4 / AVI / MOV / MKV / WebM / 3GP / FLV / MPEG` | [types/file.md](../../types/file.md) |
| 音频 `WAV / AIFF / FLAC / ALAC / MP3 / AAC`，另提 APE / AC3 / EAC3 / DTS / TrueHD | [types/file.md](../../types/file.md)、[architecture.md](../../ui/android/architecture.md) |
| 4K/60、1080p/60、720p/60、HDR、杜比、音轨切换 | [video.md](../../ui/android/video.md) |
| 音乐、歌词、无缝播放 | [music.md](../../ui/android/music.md) |

> 文件类型清单比播放内核实际能覆盖的范围宽；本文件负责把「扩展名」翻译成「容器 + 编码 + 设备能力」，不能直接拿后缀当承诺。

## 三、事实边界

以下结论来自 Media3 官方「支持的格式」页（见文末 Sources）：

1. **渐进式容器**：MP4 / M4A / FMP4 / WebM / Matroska(MKV) / MP3 / Ogg / WAV / MPEG-TS / MPEG-PS / FLV / ADTS / FLAC / AMR 明确支持；**AVI 不在列表**，MOV、3GP、AIFF 也未单独列出。
2. **采样格式**：视频解码默认走 Android 平台解码器，能解什么由设备决定；官方软件扩展只提供 AV1、VP9、FLAC、Opus、FFmpeg、MIDI、IAMF、MPEG-H。
3. **FFmpeg 扩展只解音频**：官方解码表覆盖 Vorbis / Opus / FLAC / ALAC / PCM / MP1-3 / AMR / AAC / AC-3 / E-AC-3 / DTS / DTS-HD / TrueHD；**不提供视频解码器**，也没有列出 APE。
4. **HDR**：Media3 能从 MP4 提取杜比视界、从 MKV/WebM 提取 HDR10+；实际解码与显示取决于平台和屏幕。
5. **4K/60**：不是播放器库保证项，取决于设备硬解与显示链路；core 必须先探测再决定。

## 四、格式矩阵

### 4.1 容器

| 容器 | 支持级别 | 说明 |
|---|---|---|
| MP4 / M4A / FMP4 | 原生 | 主力格式 |
| MKV / WebM | 原生 | 多音轨、字幕、HDR10+ 的主要载体 |
| MPEG-TS | 原生 | 直播/录制流常用 |
| MPEG-PS | 原生 | `.mpg` 的 PS 封装 |
| FLV | 原生 | 不支持跳转，进度条需按「不可精确 seek」处理 |
| MP3 / FLAC / WAV / Ogg / ADTS / AMR | 原生 | 音乐与音频物料 |
| AVI | **不支持** | 官方渐进式列表没有；Xvid/DivX 视频尤其不要承诺 |
| MOV / 3GP | **待实测** | 未在官方列表；3GP 属 MP4 家族但不保证，MOV 需样本验证 |
| MPEG-ES / 裸流 | **待实测** | MPEG-PS 可，纯 ES 与 MPEG-2 视频看平台解码器 |
| AIFF | **不支持** | 官方容器未列；PC 转 WAV/FLAC |
| APE | **待验证** | 架构提到，但官方 FFmpeg 解码表未列；确认自定义编译+提取器前按「需转码」处理 |

### 4.2 编码

| 类型 | 支持级别 | 条件 |
|---|---|---|
| H.264 / H.265 | 设备解码 | 平台 `MediaCodec`；4K60 需设备硬解 |
| VP9 / AV1 | 设备或软件扩展 | 官方提供 VP9 / AV1 软件扩展 |
| MPEG-2 / VC-1 / Xvid / DivX / RMVB | **不保证** | FFmpeg 扩展不提供视频解码；只能靠设备或转码 |
| AAC / MP3 / FLAC / ALAC / WAV(PCM) | 原生 | 音乐主链路 |
| AC-3 / E-AC-3 / DTS / DTS-HD / TrueHD | FFmpeg 音频扩展 | 软解为 PCM；Atmos 元数据不保留 |
| Dolby Atmos | **直通或设备解码** | 要保留 Atmos 必须走 passthrough，不能默认软解 |
| AIFF / APE / WMA | **需转码** | 容器或解码不在官方范围 |

## 五、设备能力与降级

| 能力 | 探测方式 | 不满足时 |
|---|---|---|
| 4K/60、H.265 10bit | `MediaCodecList` + `MediaFormat` | 降到 1080p/60 或提示「设备不支持」 |
| HDR10 / HLG / 杜比视界 | `Display.getHdrCapabilities()` + 解码器能力 | SDR 输出或提示「当前屏幕不支持 HDR」 |
| Atmos / DTS 直通 | `AudioCapabilities` / `AudioDeviceInfo` | 软解为 PCM，并提示「已转码，非直通」 |
| 杜比视界 | 平台解码器 + 容器 | 不支持的设备按 HDR10 基线播或提示 |
| 4K 屏幕 | `Display.Mode` | 降分辨率，不拉伸糊屏 |

- **先探测再起播**：不要等 `Player.error` 再回退。
- **降级要可见**：UI 能拿到「当前为什么不是 4K/HDR/Atmos」，不能静默变差。
- **能力清单缓存**：同一设备能力不随每次播放重查；耳机/HDMI 变化时失效。

## 六、core 的模块边界

| 模块 | 职责 |
|---|---|
| `PlayerCore` | 创建/复用 ExoPlayer，视频 Surface 与纯音频两条渲染路径 |
| `CapabilityProbe` | 解码器、HDR、显示模式、音频直通能力 |
| `SourceFactory` | 按容器选择提取器；本地 `content://` / 文件路径 |
| `TrackSelector` | 音轨切换、默认语种、评论轨 |
| `SubtitleSelector` | 外挂 SRT/SSA/ASS，字幕开关 |
| `LyricEngine` | LRC 解析与时间轴（音频） |
| `AudioSession` | MediaSession、音频焦点、耳机拔出、来电打断 |
| `FallbackPolicy` | 不支持格式的统一失败与提示，不崩溃 |

**不做**：媒体库扫描/入库、同步、播放进度落库、账号与门锁、页面 UI。进度通过回调交给 [播放记录服务](../../servcies/android/playback/index.md)，内容由 [媒体库服务](../../servcies/android/library/index.md) 提供。

## 七、PC 侧兜底（关键）

这个项目的文件从 PC 同步而来，PC 是资源源，最适合做格式规范化：

1. 入库扫描时判断容器/编码是否在 core 白名单内；
2. 不在白名单的：转封装（如 AVI → MKV/MP4）或转码（Xvid → H.264、AIFF → FLAC、APE → FLAC）；
3. 需要 Atmos/DTS 的保留原始音轨，不做软转 PCM；
4. 手机端只收到受控矩阵内的文件，core 不需要为冷门格式引入第二套引擎。

这样做的成本远低于在手机里嵌 libVLC/mpv，也不会把 HDR/4K/音频焦点/MediaSession 的集成再写一遍。

## 八、什么时候才考虑 VLC / mpv

| 方案 | 适合 | 代价 |
|---|---|---|
| libVLC | 必须离线播放任意冷门格式、不接受 PC 转码 | APK 大；HDR/4K/音频直通与系统集成弱；双引擎 |
| mpv | 极致画质、着色器、字幕渲染 | Android 集成与后台播放成本高 |
| 当前方案 | 主流格式 + PC 转码兜底 | 仅对「白名单外格式」有限制 |

**触发换引擎的条件**：产品明确要求「用户把任意本地视频丢进手机就能播」，且不接受 PC 预处理。否则不换。

## 九、验收标准

- 格式矩阵逐项跑通：MP4/MKV/TS/WebM/FLV + H.264/H.265/VP9/AV1；FLAC/ALAC/WAV/MP3/AAC；AC3/EAC3/DTS/TrueHD（软解）。
- H.264 / H.265 的 1080p60 在现有设备跑通；HDR10 与杜比视界只做能力展示、不作验收门槛；不支持时走降级并提示。
- 多音轨切换、外挂字幕、LRC 歌词、后台播放、耳机拔出、来电打断。
- 白名单外文件（AVI、AIFF、APE、MOV/3GP 未验证样本）必须**可控失败**：不崩溃、给出去处。
- 同一设备能力探测结果与 UI 展示一致；不出现「UI 说支持、播放失败」或反之。

Sources:
- [Media3 ExoPlayer 支持的格式（官方）](https://developer.android.google.cn/media/media3/exoplayer/supported-formats?hl=zh-cn)
- [Media3 FFmpeg 解码扩展（官方仓库）](https://github.com/androidx/media/tree/release/libraries/decoder_ffmpeg)
