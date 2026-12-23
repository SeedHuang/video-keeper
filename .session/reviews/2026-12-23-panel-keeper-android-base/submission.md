# 守藏 / Keeper 设计稿 · 第四批（Android 基础 12 篇）

> 目标清单：`ui/android/{index,architecture,video,music}.md`、`ui/android/designtoken/index.md`、`ui/android/components/{card,FeedBack,iconButton,icons,list}/index.md`、`ui/android/pages/{layout,home}/index.md`
> 目标类型：spec → 修 P0 + P1
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格
> 范围说明：`ui/android/pages/**` 其余 11 篇页面规格未审。

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | 0 / 14 / 4（去重后 0 / 14 / 4） | 三席 FAIL | 17 处：视频/音频格式与编码白名单、杜比与 HDR 口径、图标令牌拆分、分隔线改 `--line`、列数枚举统一、热区外扩、首页流程图终点、layout 补「页面切换」与「按住/松开」小节、切角改 `--cut-md`、图标 22dp→20dp、扫光改 240ms |
| 2 | 同上 | 未闭合 P1 = 1（QA）/ 0（Audit）/ 0（Actuary） | Audit、Actuary PASS；QA FAIL | 3 处：视频编码清单、动效令牌「待合并」注记、中卡标注「先不实现」 |
| 3 | reviewer-qa | 0 | PASS | 无新增改动 |

## 问题卡

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P1 | ui/android/video.md:2 | `支持市面上主流的视频格式，包括但不限于 mp4，mkv，ts等文件` | 验收须可枚举 | 「主流」「等」无边界，写不出 PASS/FAIL | 改容器白名单 + 失败态；已修 |
| P1 | ui/android/video.md:3 | `支持主流视频，音频编码；` | 同上 | 编码无清单、无越界终态 | 改枚举清单 + 「不支持该编码」；已修 |
| P1 | ui/android/video.md:4 | `要支持杜比音效，支持hdr` | architecture.md 的降级口径 | 与架构「由系统控制」不一致 | 改为按设备能力 + 系统音效设置入口；已修 |
| P1 | ui/android/video.md:8 | `支持4k/60帧，1080p/60帧，720p/60帧` | 验收须写降级表现 | 未写不可用时降到哪档 | 补自动降级与标实际档位；已修 |
| P1 | ui/android/music.md:2 | `支持市面上主流的是音频格式，wav，mp3，flac，等无损格式` | 同 video:2 | 开放词 + 语病 | 改格式白名单 + 失败提示；已修 |
| P1 | ui/android/music.md:5 | `支持杜比音效增强；无损播放` | architecture.md:48「不做杜比处理」、:90 系统控制 | 应用内增强与系统控制两说 | 改为只给系统入口 + 重采样提示；已修 |
| P1 | ui/android/designtoken:34/38 | `--text-2 … 次要文字、默认图标` | 令牌一处定义、他处引用 | 图标 60% 无令牌，且与 `--text-2` 72% 混用 | 拆 `--icon` 60% / `--icon-disabled` 40%；icons:30 改引；已修 |
| P1 | ui/android/components/list:63 | `紧凑行 1dp rgba(255,255,255,0.06)` | designtoken `--line` = .08 | 裸值且与令牌不同值 | 改用 `--line`；已修 |
| P1 | ui/android/components/list:57 | `1 / 2 / 3 / 6 列` | 四处枚举须一致 | 4、5 档在各文件互不相同 | 统一为 1/2/3/4/6（list:57、:70、types card:175、iconButton:26）；已修 |
| P1 | ui/android/components/card:147 | `按钮热区 ≥ 32×24dp` | designtoken `--touch-min` 44dp | 同屏两套最小热区 | 改为视觉 32×24 + 热区外扩 44×44；已修 |
| P1 | ui/android/components/card:181 | `切角 12dp（--cyber-clip）` | 令牌表为 `--cut-md` 12px | 令牌名与单位两处不同 | 改为 `--cut-md`（12px）；已修 |
| P1 | ui/android/components/iconButton:11 | `图标 22dp` | `IconSize` 仅 16/20/24 | 22dp 不在任何档位 | 改 20dp；已修 |
| P1 | ui/android/pages/home:120 | `点卡面 → 传输列表` | 同文件 :14 与 index.md:54 | 三种终点并存，「传输列表」无路由 | 改为「同步 Tab · 当前任务」；已修 |
| P1 | ui/android/pages/layout:18 | `参数见下文「页面切换」` | 引用可打开 | 该小节不存在，六处引用落空 | 新增「页面切换（共享轴 X）」小节；已修 |
| P1 | ui/android/components/card:132 | `按住 / 松开两态按 layout` | 引用可打开 | layout 无按住/松开参数 | 同上小节补 0.985/0.94、90/240ms；已修 |
| P1 | ui/android/designtoken:73-74 | `--dur-210 / --dur-220` | 相邻档差 10–20ms | 令牌过细，引用要选档 | 挂起—待用户裁定（已加「待合并」注记） |
| P1 | ui/android/components/card:37 | `可容纳一行两列` | 本批无页面用 2 列 | 中卡变体无落点 | 挂起（已标注「暂无页面使用，先不实现」） |
| P1 | ui/android/components/card:70 | `扫光一次，460ms cubic-bezier(0.23,1,0.32,1)` | designtoken 无 460ms 与该曲线 | 非令牌值，且比全站按压长 5 倍 | 改 240ms `--ease-out`；已修 |
| P2 | ui/android/components/card:120 | `「已取消 · 已传完的文件保留」，随后收起` | 同文件 :93 / :140 | 取消后有无卡片三处相反 | 记账不修 |
| P2 | ui/android/pages/layout:36-37 | `减少动态效果…6dp 青色小圆点` | designtoken 已全局兜底 | 同一件事两套规则 | 记账不修 |
| P2 | ui/android/components/FeedBack:51-52 | `最多同时 3 条…同类合并计数` | 单人场景不可达 | 三条堆叠 + 合并计数成本高 | 记账不修 |

## 未闭合项

- ui/android/designtoken:73-78 · actuary 主张 8 档动效合并为 3 档 · 分歧：属视觉体系取舍，需你签字 · 待用户裁定（已加「210/220/280 为待合并候选」注记，新引用取 200/240）
- ui/android/components/card:37 · actuary 主张中卡「先不实现」写进正文 · 分歧：卡片六变体结构是否保留 · 已按建议标注，**保留结构**，待你最终确认

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 3 轮复核，video.md:3 编码清单闭合 |
| reviewer-audit | 无未闭合 P0/P1 | 第 2 轮复核，5 张 P1 全闭合 |
| reviewer-actuary | 无未闭合 P0/P1（2 张挂起经其确认可接受） | 第 2 轮复核，扫光闭合、列数枚举闭合 |

## 残余 P2

- card:120 · 取消后是否留卡三处相反
- layout:36-37 · 减少动态/省电两套规则
- FeedBack:51-52 · 三条堆叠 + 合并计数

## 进度

已完成 64 / 75 篇。剩余 `ui/android/pages/**` 11 篇页面规格。
