# 图标

全项目图标的**唯一清单**。新增图标先查本表；表里没有的，先补表再用。

可视图：[preview.html](preview.html)（51 个，含尺寸三档与颜色四态演示）。

## 一、来源

| 项 | 约定 |
|---|---|
| 通用图标 | MDI（Material Design Icons）`7.4.47`，Apache-2.0 |
| 品牌标志 | Simple Icons（`dolby`；Dolby 商标归杜比实验室） |
| 取数方式 | `https://cdn.jsdelivr.net/npm/@mdi/svg@7.4.47/svg/<name>.svg`，只取 `<path d>` |
| 形态 | 全部实心 `fill`，不混描边版 |
| `viewBox` | 通用 `0 0 24 24`；HDR 用 `3 9 18 6`、杜比用 `0 3.564 24 16.872`（按字形裁剪） |
| 着色 | 一律 `currentColor` / `android:tint`，不在 SVG 内写死颜色 |

> HDR 与杜比必须保留裁剪后的 viewBox：按 24×24 原框缩到 8–9dp 时，字形只占中间一小条，等于白缩。

## 二、命名与尺寸

| 项 | 规则 |
|---|---|
| 资源名 | `ic_<用途>`，与 Android `drawable` 同名，与 24×24 的 `pathData` 一一对应 |
| 16dp | 行内图标、标签框内（卡片类型图标 14–16dp，HDR/杜比高 8.5–9dp） |
| 20dp | 按钮、播放设置弹层、状态指示 |
| 24dp | 底部导航、播放器主控、标题栏 |
| 间距 | 图标与文字 6–8dp（按钮内 5dp）；图标按钮热区不小于 44dp |

颜色四态：默认 `--icon`（60% 白）→ 激活青（`#5EF6FF`）→ 危险红（`#F75049`）→ 禁用 `--icon-disabled`（40%）。

## 三、清单

### 媒体类型与内容

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_type_video` | MDI `video` | 卡片左上角类型图标（大卡 / 中卡 / 列表卡） | 14–16 |
| `ic_type_audio` | MDI `headphones` | 同上，音频 | 14–16 |
| `ic_movie` | MDI `movie-open` | 电影详情、内容类型 | 24 |
| `ic_series` | MDI `television-classic` | 剧集 TVSeries 入口 | 24 |
| `ic_short` | MDI `movie-roll` | 短视频 | 24 |
| `ic_music` | MDI `music` | 音乐 | 24 |
| `ic_audiobook` | MDI `book-open-page-variant` | 有声书 | 24 |
| `ic_album` | MDI `album` | 专辑 Album 入口 | 24 |
| `ic_group` | MDI `folder-multiple` | 首页标题栏「分组快捷入口」 | 20–24 |

### 品牌标签

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_hdr` | MDI `hdr` | HDR 标签框内，青色 | 高 8.5–9 |
| `ic_dolby` | Simple Icons `dolby` | 杜比标签框内，红色 | 高 8.5–9 |

### 顶栏与导航

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_back` | MDI `arrow-left` | 二级页面标题栏返回 | 24 |
| `ic_search` | MDI `magnify` | 首页标题栏搜索入口 | 24 |
| `ic_more` | MDI `dots-vertical` | 标题栏更多 | 24 |
| `ic_settings` | MDI `cog` | 底部导航「设置」 | 24 |
| `ic_chevron_right` | MDI `chevron-right` | 列表卡 / 紧凑行跳转箭头 | 16 |
| `ic_check` | MDI `check` | 紧凑行当前项勾选 | 12 |

### 反馈

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_toast_success` | MDI `check-circle` | 提示 · 成功 | 16 |
| `ic_toast_warning` | MDI `alert` | 提示 · 警告 | 16 |
| `ic_toast_error` | MDI `close-circle` | 提示 · 错误 | 16 |
| `ic_toast_info` | MDI `information` | 提示 · 消息 | 16 |

### 播放器控制

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_play` | MDI `play` | 播放；同步卡「继续」 | 24（按钮 12） |
| `ic_pause` | MDI `pause` | 暂停；同步卡「暂停」 | 24（按钮 12） |
| `ic_prev` | MDI `skip-previous` | 上一集 / 上一首 | 24 |
| `ic_next` | MDI `skip-next` | 下一集 / 下一首 | 24 |
| `ic_rewind_10` | MDI `rewind-10` | 快退 10 秒 | 24 |
| `ic_forward_10` | MDI `fast-forward-10` | 快进 10 秒 | 24 |
| `ic_fullscreen` | MDI `fullscreen` | 进入全屏 | 20 |
| `ic_fullscreen_exit` | MDI `fullscreen-exit` | 退出全屏 | 20 |

### 播放设置（音轨 / 字幕 / 画质 / 倍速）

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_subtitle` | MDI `subtitles` | 字幕切换菜单（必须） | 20 |
| `ic_track` | MDI `waveform` | 音轨切换菜单（必须） | 20 |
| `ic_quality` | MDI `video-high-definition` | 画质 | 20 |
| `ic_speed` | MDI `speedometer` | 倍速 | 20 |

### 手势与播放状态

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_volume` | MDI `volume-high` | 音量手势指示 | 20 |
| `ic_volume_off` | MDI `volume-off` | 静音 | 20 |
| `ic_brightness` | MDI `brightness-6` | 亮度手势指示 | 20 |
| `ic_lock` | MDI `lock` | 播放页防误触锁 | 20 |
| `ic_history` | MDI `history` | 继续观看 / 播放历史 | 20 |

### 音频页

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_playlist` | MDI `playlist-music` | 播放列表 | 24 |
| `ic_repeat` | MDI `repeat` | 循环模式 | 20 |
| `ic_shuffle` | MDI `shuffle` | 随机播放 | 20 |
| `ic_heart` | MDI `heart` | 收藏 | 20 |

### 安全 / 同步 / 通用动作

| 资源名 | 来源名 | 用在哪 | 尺寸 |
|---|---|---|---|
| `ic_fingerprint` | MDI `fingerprint` | 指纹解锁 | 24 |
| `ic_face` | MDI `face-recognition` | 人脸识别 | 24 |
| `ic_sync` | MDI `sync` | 同步（主操作，配合外发光）；同步卡「重新同步」 | 24（按钮 12） |
| `ic_wifi` | MDI `wifi` | Wi-Fi 同步入口 | 24 |
| `ic_sort` | MDI `sort` | 排序 | 20 |
| `ic_filter` | MDI `filter-variant` | 筛选 | 20 |
| `ic_close` | MDI `close` | 关闭弹层；同步卡「取消」按钮 | 20（按钮 12） |
| `ic_refresh` | MDI `refresh` | 重试（同步失败、加载失败）；同步卡「重试」 | 20（按钮 12） |
| `ic_delete` | MDI `delete` | 删除（危险，红） | 20 |

## 四、约定

- **一图一义**：同一含义只保留一个图标，不因页面不同换构图；确需两个形态时在本表里并列说明。
- **品牌标志不改色、不加粗、不改比例**，只允许放在标签框内并整体着色（HDR 青、杜比红）。
- **不造描边版**：主题零圆角、硬朗，实心图标与切角框更配；描边版会削弱对比。
- **按钮内图标**：统一 12dp、放在文字左侧、间距 5dp；按钮高度 28dp 时图标不放大到 16dp。
- **图标不承载状态文字**，状态用颜色与勾选表达。
- 图标尺寸、颜色改动属于 `designtoken/index.md` 的范畴，本文件只登记「用哪个、放哪、多大」。

## 五、与其它文档的关系

| 文档 | 关系 |
|---|---|
| [designtoken/index.md](../../designtoken/index.md) | 颜色、尺寸、动效令牌；本文件的颜色与尺寸取值都来自它 |
| [types/android/components/icon.md](../../../../types/android/components/icon.md) | 图标使用契约：`IconSize` / `IconTone` / `IconVM` |
| [Card/index.md](../card/index.md) | 卡片里用到的类型图标、品牌标签与同步卡按钮图标 |
| [layout/index.md](../../pages/layout/index.md) | 可点击组件的按住 / 松开两态 |
