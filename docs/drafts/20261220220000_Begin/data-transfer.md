# 数据传输

> **状态：早期备忘，已并入服务文档。** 现行规则以 [PC 同步服务](servcies/pc/sync/index.md) 与 [Android 同步服务](servcies/android/sync/index.md) 为准；本文只保留最初的需求描述。

| 早期说法 | 现在的位置 |
|---|---|
| Wi-Fi 单向 / 双向、默认增量 | PC 同步：offer、manifest、两阶段；Android 同步：差异、断点、merge |
| 只允许三个目录 | 白名单扩为 `media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config`，见 [配置服务](servcies/pc/config/index.md) |
| 文件夹限于 video-keeper | `resource` 根目录由用户选择，见 [resource-management.md](resource-management.md) |

以下是原始备忘，不再维护：

+ windows指定文件夹，和android文件夹机器内容通过wifi进行单向，或双向文件的全量和增量同步（默认增量）；
+ 上述文件夹只限于video-keeper文件夹，以及下辖的video/video文件，以及audio/音频文件，以及subtitles/字幕文件，其他文件夹其下文件均不可以传输；
