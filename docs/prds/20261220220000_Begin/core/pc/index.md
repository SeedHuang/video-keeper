# PC 播放核心（core）

> 定位：PC 的核心不是「再做一个播放器」，而是**资源与同步引擎**：扫描、探测、规范化、缩略图、同步服务。
> 播放只在需要预览时出现，且优先用独立播放器，不默认塞进 Electron。
> 相关：[core/android](../android/index.md)、[资源管理](../../resource-management.md)、[PC 同步服务](../../servcies/pc/sync/index.md)。

## 一、结论

1. **只做资源管理与同步**：不引入播放器核心，用 `ffprobe` 探测、`ffmpeg` 转码/截帧即可。
2. **需要预览**：优先调系统默认播放器，或起一个独立的 `mpv` 窗口；不在 Electron 页面里内嵌 `<video>` 当播放器。
3. **必须内嵌播放 + HDR/4K/多格式**：才引入 `libmpv`，以子进程或 native addon 方式接；不选 VLC，除非「任意冷门格式」优先于体积与集成成本。
4. **播放器不参与同步判定**：PC 只负责把文件整理成 Android core 能播的矩阵，同步仍走 [PC 同步服务](../../servcies/pc/sync/index.md)。

## 二、为什么 PC 不需要「第二个播放器」

- PC 的角色是**源**：扫描 `resource`、生成 `ipinfo`、算 hash、提供 manifest / Range / 上传落盘。播放器不产出这些。
- Electron 的 `<video>` 基于 Chromium，能播什么取决于 Electron 的 ffmpeg 构建；H.264/AAC/VP9/Opus 之外，HEVC、AC3/EAC3、DTS/TrueHD、HDR 都不能当作产品承诺，必须按目标构建实测。
- 在 Electron 里做播放器要自己补：音频焦点（系统混音）、HDR 输出、硬件解码、音轨/字幕切换、窗口全屏与置顶；这些正是 mpv 已经做好的。
- 引入 VLC/mpv 都要处理打包、签名、升级、许可证与进程生命周期；能不做就不做。

## 三、能力矩阵

| 能力 | 方案 | 说明 |
|---|---|---|
| 扫描目录、识别格式/时长/码率 | `ffprobe` | 生成物料记录与 `ipinfo` 的唯一入口 |
| 算 hash、生成缩略图 | `ffmpeg` | 缩略图写缓存，不进同步 |
| 转封装 / 转码 | `ffmpeg` | 只处理 Android core 白名单外的文件 |
| 预览播放 | 系统默认播放器 / 独立 `mpv` 窗口 | 成本最低，不侵入 Electron |
| 内嵌播放 + HDR/4K | `libmpv` | 需要子进程/IPC、窗口嵌入、硬件解码配置 |
| 任意冷门格式 | `mpv` / `VLC` | 体积与集成成本最高，非必要不选 |

## 四、建议的 PC core 模块

| 模块 | 职责 | 是否必需 |
|---|---|---|
| `ResourceScanner` | 监听白名单目录，30 秒合并窗口扫描 | 必需 |
| `MediaProbe` | `ffprobe` 读容器、编码、时长、音轨、字幕、HDR 元数据 | 必需 |
| `Normalizer` | 按 Android core 矩阵转封装/转码，保留 HDR 与杜比原始音轨 | 必需 |
| `Thumbnailer` | 抽帧、缓存海报/缩略图 | 必需 |
| `SyncServer` | manifest / Range / 上传 / 删除事件 / 拒绝清单 | 必需 |
| `PreviewLauncher` | 调系统播放器或起独立 mpv 窗口 | 可选 |
| `EmbeddedPlayer` | libmpv 子进程 + IPC + 窗口嵌入 | 仅内嵌需求时 |

**不做**：Android 的媒体库表、播放进度、账号会话；这些分别在手机端服务里。

## 五、PC 与 Android 的格式分工

两边共用一份「可播矩阵」，避免各写一套：

| 文件 | PC 入库处理 | Android core |
|---|---|---|
| MP4/MKV/TS/WebM/FLV + H.264/H.265/VP9/AV1 | 原样保留 | 直接播 |
| AVI / Xvid / DivX / VC-1 / RMVB | 转封装或转 H.264/H.265 | 只收到转好的文件 |
| MOV / 3GP 未验证样本 | 先探测；不能保证就转 MP4 | 只收标准 MP4 |
| AIFF / APE / WMA | 转 FLAC/AAC | 只收标准音频 |
| AC3/EAC3/DTS/TrueHD | **保留原始音轨**，不软转 PCM | 直通或 FFmpeg 软解 |
| HDR10 / 杜比视界 | 保留 HDR 元数据，不做 SDR 映射 | 设备支持才 HDR，否则降级 |

原则：**转码只做一次，且在 PC 做**；手机不再二次转码，避免画质与 HDR 元数据损失。

## 六、决策树

```mermaid
flowchart TD
    A["PC 端需要播放能力吗"] -->|不需要，只管理/同步| B["不引入播放器：ffprobe + ffmpeg"]
    A -->|需要预览| C["系统默认播放器 / 独立 mpv 窗口"]
    A -->|必须内嵌 + HDR/4K/多格式| D["libmpv 子进程 + IPC"]
    C --> E["仍不满足任意格式"]
    E -->|是| F["再评估 VLC / mpv 全量集成"]
    E -->|否| G["保持轻量"]
```

- 先问「播放是不是核心功能」；不是就不做。
- 预览能外置就外置：独立窗口不阻塞同步、不参与 Electron 渲染进程。
- 只有「内嵌 + HDR + 多音轨 + 字幕」同时成立，才值得引入 libmpv。

## 七、风险与边界

| 风险 | 处理 |
|---|---|
| Electron 构建的编解码差异 | 以目标构建实测为准，不把 HEVC/AC3/DTS 当默认能力 |
| 内嵌播放器崩溃 | 子进程隔离，主进程只做 IPC；崩溃可重启，不拖垮同步 |
| HDR 输出 | 依赖 Windows 显示与 mpv 配置；不支持时降 SDR 并提示 |
| 转码耗时 | 队列化、限并发、可暂停；不阻塞扫描与同步 |
| 许可证/分发 | mpv/VLC/FFmpeg 的许可证与打包方式在引入前确认 |
| 体积 | 不把完整 VLC 塞进安装包；优先外置播放器 |

## 八、验收标准

- `ffprobe` 能覆盖现有 `types/file.md` 的全部容器/编码，输出统一结构。
- 白名单外文件能自动转封装/转码，且不破坏 HDR/杜比原始音轨。
- 预览用系统播放器或 mpv 独立窗口可打开，不阻塞同步服务。
- 若做内嵌：4K60、HDR、音轨切换、字幕、全屏、退出清理均有验证。
- PC 不写 Android 的 `playback_record` / 媒体库表；同步与播放互不阻塞。

## 九、与其它文档

| 文档 | 关系 |
|---|---|
| [core/android](../android/index.md) | 手机端播放矩阵与降级；PC 按它做规范化 |
| [资源管理](../../resource-management.md) | resource 目录、配置、端口与防火墙 |
| [PC 同步服务](../../servcies/pc/sync/index.md) | manifest / Range / 上传 / 删除事件 |
| [PC 用户服务](../../servcies/pc/user/index.md) | 账号、二维码、设备授权 |
| [types/file.md](../../types/file.md) | 容器与编码枚举 |
