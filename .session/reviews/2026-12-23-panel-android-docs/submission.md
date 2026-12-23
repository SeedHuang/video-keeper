# Android 文档小组评审：服务 / 类型 / UI 三目录

> 目标清单（用户给的）：`servcies/android/`（6 份）、`types/`（12 份）、`ui/android/`（22 份），共 40 份 .md；评审后新增 `ui/android/pages/records/index.md`。
> 目标类型：spec / 记录型文档 → 修 P0 + P1。
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格。

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | QA 4/7/1、AUD 2/9/1、ACT 2/8/3 | QA FAIL、AUD FAIL、ACT FAIL | —（首轮只出卡） |
| 2 | reviewer-qa / reviewer-audit / reviewer-actuary | 定向复核上轮卡 | QA 7 闭合 / 4 部分 / 1 未闭合；AUD 6 闭合 / 3 部分 / 3 未闭合；ACT 2 闭合 / 3 部分 / 8 未闭合 | 修掉 SQL 表名列名、排行榜载体、门锁语义、扫描写方、导航四项、方向枚举、续播单位、搜索档位、SyncState、命令表、配置块数、页面计数、生物识别默认、material 主键、链接大小写、BLAKE3 单一来源、记录页、conflict 字段、令牌表；未修项见「未闭合项」 |

> 第 2 轮后仍有未闭合 P1，按技能停止，未进入第 3 轮；未闭合项交用户裁定。

## 问题卡

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P0 | `ui/android/pages/syncCenter/index.md`（查询 SQL） | `FROM media_file m` | 表名/列名唯一来源是媒体库 DDL | SQL 使用不存在的 `media_file`、`fts_ip`、camelCase 列；照此不可执行 | 【已修】改 `material JOIN material_binding`、`ip_fts`、snake_case；library 补 `material.name` |
| P0 | `ui/android/pages/soundHome/index.md` 5.4 / 七 | `本地播放统计累加，派生现算、不落字段` | 同一取值只能有一个数据载体 | 排行榜播放次数无落点，且「不落字段 / 写统计表 / PC 同步」三种说法互斥 | 【已修】`playback_record.play_count` + 计数规则；专辑次数按子章节求和；空态改为本机生成 |
| P0 | `ui/android/pages/login/index.md` 4.1 | `取消解锁 / 取消生物识别 → 回首页，以「未解锁」浏览本地内容` | security.md 门锁「验证通过前不渲染任何内容」 | 门锁语义两套，首帧与可访问边界不可判定 | 【已修】取消即退出 App；user 文档改为「通过门锁后未登录可本地使用」 |
| P0 | `ui/android/architecture.md` 组件表 | `扫描三个目录…生成物料记录` | library 声明导入是唯一写入口 | 物料记录写方判成两个主体 | 【已修】改为「校验本地物料、回写 sync_state」，不生成 IP |
| P1 | `ui/android/pages/videoHome/index.md`、`soundHome/index.md` 导航行 | `四项中的「视频」` / `四项中的「音频」` | layout 与 navigation 固定五项 | 导航项数 4 / 5 并存 | 【已修】两处改「五项」 |
| P1 | `ui/android/pages/configManagment/index.md` 3.1 | `both / down / up` | sync 表 `both / downOnly / upOnly` | 同一枚举两套取值 | 【已修】改为 `both / downOnly / upOnly` |
| P1 | `ui/android/pages/videoDetail/index.md`、`soundDetail/index.md` 形参 | `position（续播秒数）` | playback 接口与视图模型用毫秒 | 跨层传参差 1000 倍 | 【已修】统一 `positionMs` |
| P1 | `servcies/android/library/index.md` 2.1 / `pages/search`、`SearchResult` 排序 | `标题开头 > 标题包含 > 其他字段` | relevance 只能有一个档位表 | 搜索页 4 档、结果页 3 档；人物/标签/剧名无检索落点 | 【已修】library 定唯一档位与辅助匹配路径，两页改为引用 |
| P1 | `types/android/components/card.md` SyncState | `"running" \| "paused" \| …` | 状态机以 sync 文档为唯一来源 | 5 / 6 / 7 三套状态集合 | 【已修】补 `connecting`；syncCenter「空闲」改为派生状态 |
| P1 | `ui/android/designtoken/index.md` | 文件为空 | 被 11 份文档声明为令牌唯一来源 | 颜色、时长、曲线无可核出处 | 【已修】补颜色 / 间距 / 形状 / 动效 / 反馈令牌；硬编码引用仍未全部换名（见未闭合） |
| P1 | `servcies/android/sync/index.md` 5.4；`types/android/pages.md` SyncCenter | `mergeSummary`：accepted / keptLocal / conflict / skipped | 页面要展示冲突入口就必须有承载字段 | 只有四项计数，conflict / keptLocal 无字段 | 【已修】`counts` 增 conflict / keptLocal；SyncCard 增对应字段；写明映射 |
| P1 | `ui/android/pages/syncCenter/index.md` 命令表 | 表内 7 条命令 | 本节声明 9 条 | `resolveConflict` / `resolvePending` 漏表 | 【已修】补两行 |
| P1 | `ui/android/pages/configManagment/index.md` 开头 | `页面自上而下五块` | 紧随表格行数 | 声明 5、表 8 行；2.9 / 2.11 章节不存在 | 【已修】改「八块」；引用改真实章节 |
| P1 | `types/android/index.md` pages 行 | `12 个页面全覆盖` | 列举项与目录数必须可复算 | 11 / 12 / 13 三个数并存 | 【已修】改为「13 个页面目录（含布局与记录页）」 |
| P1 | `types/user.md` AndroidSettings | `@default true` | 配置管理 `security.biometric` 默认 false | 同一开关两个默认值 | 【已修】改 false，注明以配置管理为准 |
| P1 | `servcies/android/library/index.md` material_binding | `PRIMARY KEY (material_id, ip_id, role)` | types/file.md 物料与 IP 一对一 | 主键允许一个物料挂多个 IP | 【已修】主键收为 `material_id`；正文由「多对多」改「单向绑定」 |
| P1 | 多处 Markdown 链接 | `../Search/index.md` | 目录实际是 `search` / `searchResult` | Windows 可开、Git 断链 | 【已修】链接路径改小写 |
| P1 | `ui/android/pages/syncCenter/index.md` 七 | `四道 / BLAKE3 / 日志保留` | 声明 sync 服务为唯一来源 | 服务文档原先没有这些定义 | 【已修】sync 服务补校验四道、BLAKE3、1% 巡检、日志 7 天；UI 改为引用 |
| P1 | `servcies/android/playback/index.md` 关系表 | `[记录页](…/home/index.md)` | 有 RecordsPageData 就应有页面文档 | 记录页无文档，链接指首页 | 【已修】新增 `ui/android/pages/records/index.md`，链接改指该文 |
| P1 | `servcies/android/library/index.md`、`sync`、`user`、`config`、`playback` 的 `*_meta` 表 | `CREATE TABLE *_meta` | 成本与单一 schemaVersion | 5 张同构表，版本可各自漂移 | 【未修】需裁定是否合并为 `app_meta`，涉及 5 个服务与 ER 图 |
| P1 | `servcies/android/sync/index.md` `sync_deleted_cursor` | `CREATE TABLE sync_deleted_cursor` | 单行单列不值得建表 | 可并入元信息键值 | 【未修】与上一条一起裁定 |
| P1 | `servcies/android/playback/index.md` `playback_outbox` | `同一 IP 可以有多条待上传行` | 合并规则已按 IP 最新胜 | 全量日志无消费者，维护成本高 | 【未修】可改 `dirty / uploaded_at` 标记；已补 `play_count` 到队列 |
| P1 | `types/user.md` `PCSettings` | `interface PCSettings` | config.json 实际 18 键 | 两套配置模型，默认值与存储位置易冲突 | 【未修】建议改 `ConfigFile` + `PcRuntime`，需产品确认 |
| P1 | `ui/android/video.md` 特性 | `本地上传字幕` | library 单写多读、唯一导入入口 | 本地字幕会引入第二个 material 写方 | 【未修】需裁定是否本期删除或补 `origin=local` 与上行规则 |
| P1 | `ui/android/pages/home/index.md` 等 5 处 | `物料记录存在，且该文件已同步到本机` | library 声明可播口径唯一 | 口径复制 5 份，camelCase 与 snake_case 漂移 | 【未修】应统一改为引用 library 2.1，并统一命名 |
| P2 | `ui/android/pages/album/index.md` 图标表 | `ic_chevron` | icons 清单只有 `ic_chevron_right` | 图标名不存在 | 【未修】改 `ic_chevron_right` |
| P2 | `ui/android/pages/syncCenter/index.md` 预览链接 | `preivew.html` | 文件名拼写 | 预览文件名本身拼错 | 【未修】改名并同步链接 |
| P2 | `ui/android/pages/album/index.md` 分段 tab | `一季超过 50 集…分段 tab` | 列表已有 20/页懒加载 | 两套分页 | 【未修】建议合并为跳段快捷入口 |
| P2 | `servcies/android/user/index.md` `bound_device` | `suspended INTEGER` | state 已含 suspended | 一个语义两列 | 【未修】只留 state 或改独立 `paused` |
| P2 | `servcies/android/library/index.md` | `CREATE TABLE dimension` | 无查询、无接口 | 先建表后找用途 | 【未修】本期可删，按维度筛选时再加 |

## 未闭合项

- 20 · ACTUARY 主张 · 5 张 `*_meta` 是否合并为 `app_meta`（涉及 schemaVersion 单一化）· 待用户裁定
- 21 · ACTUARY 主张 · `sync_deleted_cursor` 是否并入元信息键值 · 待用户裁定
- 22 · ACTUARY 主张 · `playback_outbox` 是否改为 `dirty / uploaded_at` 标记 · 待用户裁定
- 23 · ACTUARY 主张 · `PCSettings` 是否重构为 `ConfigFile` + `PcRuntime` · 待产品确认
- 24 · ACTUARY 主张 · `video.md` 本地上传字幕是否本期保留（会引入第二个物料写方）· 待用户裁定
- 25 · ACTUARY 主张 · 「可播」口径与卡片生命周期信号是否统一收敛到单一来源 · 待用户裁定
- 26 · ACTUARY 主张 · 令牌引用是否全量替换（令牌表已补，正文仍有硬编码）· 待用户裁定

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | **未签**：仍有未闭合 P1（可播口径重复、令牌硬编码引用等） | 第 2 轮复核，上轮 12 张卡 7 闭合 / 4 部分 / 1 未闭合 |
| reviewer-audit | **未签**：未闭合 P1 见 20-26 | 第 2 轮复核，上轮 12 张卡 6 闭合 / 3 部分 / 3 未闭合 |
| reviewer-actuary | **未签**：未闭合 P1 见 20-26 | 第 2 轮复核，上轮 13 张卡 2 闭合 / 3 部分 / 8 未闭合 |

## 残余 P2

- `ic_chevron` 图标名与 `preivew.html` 拼写：改名会牵动预览链接，暂不修。
- 专辑分段 tab、bound_device 双列、dimension 表：属交互/建模取舍，等 P1 裁定后一起改。

## 用户裁定（2026-12-23）

| 项 | 决定 | 落点 |
|---|---|---|
| 1 · `playback_outbox` 改 `dirty / uploaded_at` | **做** | [playback/index.md](../../../docs/drafts/20261220220000_Begin/servcies/android/playback/index.md)：删 outbox，`playback_record` 增 `dirty` / `uploaded_at`；`exportPending` 取 `dirty=1`，`ackPending` 清零；ER 图同步 |
| 2 · `sync_deleted_cursor` 并入 meta | **做** | [sync/index.md](../../../docs/drafts/20261220220000_Begin/servcies/android/sync/index.md)：删表，游标存 `sync_meta.deletedCursor`；ER 图与清理规则同步 |
| 3 · 可播口径 / 生命周期信号收敛 | **不做，以后也不做** | 保持现状，不再评审此项 |
| 4 · `PCSettings` 拆 `ConfigFile` + `PcRuntime` | **不做** | 保持 `PCSettings` 现状 |
| 5 · 本地上传字幕 | 未裁定 | 仍列为未闭合 |
| 6 · 合并所有 `*_meta` / 全量替换预览十六进制 | 未选择 | 保持现状 |

> 第 1、2 项已闭合；第 3、4 项按用户裁定关闭（不修）；剩余未闭合项为：本地上传字幕、meta 合并、令牌硬编码引用。

