# 守藏 / Keeper 设计稿 · 第二批（服务层 13 + 类型层 18）

> 目标清单（用户给的）：`docs/prds/20261220220000_Begin` 下 `core/pc`、`core/android`、`servcies/pc/*`（config、crawler、library、sync、user）、`servcies/android/*`（index、config、library、playback、sync、user）、`types/ip.md`、`types/file.md`、`types/ui.md`、`types/user.md`、`types/android/*`（index、pages、ui + components 5 篇）、`types/pc/*`（index、pages + components 4 篇），合计 31 个 `.md`
> 目标类型：spec → 修 P0 + P1
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格
> 范围说明：本批不含 `ui/android/**`（23 篇）与 `ui/pc/**`（10 篇），留待第三批。

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary（服务层） | 2 / 8 / 4（去重后） | 三席 FAIL | 8 处：commit 顺序、offset 续传口径、锁定时长、可播口径、config 失败分支、importFragment 返回形状、字幕三处路径、sidecar 打包口径 |
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary（类型层） | 0 / 9 / 4 | 三席 FAIL | 7 处：物料 id 口径、finishedAt 类型、主物料依据、MediaHeroVM 出处两处、ipId 例外、SettingItemVM 注释、Tab 数与分组顺序 |
| 2 | 同上 6 席（定向复核） | 未闭合 P1 = 4（服务）/ 1（类型）/ 0（服务成本）/ 2（类型成本） | QA、Audit、Actuary(类型) FAIL；Actuary(服务) PASS | 9 处：sequenceDiagram 顺序、android 锁定时长两处、巡检写入方、config 失败分支措辞、pc/index:561、settings 分组顺序、kind 收窄、counts 注释 |
| 3 | 同上 | 未闭合 P1 = 1 / 0 / 1 | Audit PASS；QA、Actuary(类型) FAIL | 6 处：android/sync 新增「1.5 本地巡检」、user 流程图残留、list.md 删死类型、index.md 类图删节点、counts 注释修字面量、library 阶段号 |
| 4–5 | reviewer-qa / reviewer-actuary(类型) 定向复核 | 未闭合 P1 = 0 / 0 | 两席 PASS | 无新增改动 |

## 问题卡

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P0 | servcies/pc/sync:102 | `PC->>PC: fsync 后原子改名` | 同文件 2.2 恰好顺序 + 六节「commit 时 fsync，再原子改名 / 复核整文件 hash」 | 改名在 hash 复核之前，失败时已无「旧文件」可保留，坏 hash 验收无法复跑 | 改为「复核 .part hash → 不一致删 .part、正式文件未动 → 一致才 fsync + 改名」；已修（流程图、sequenceDiagram、六节表格三处） |
| P0 | servcies/pc/crawler:344 | `resource/subtitles/<ipId>/<lang>.<ext>` | index.md:274 白名单只含 `media/*`；library:28 目录表为 `resource/media/subtitles` | 字幕落白名单外，手机永远拿不到；同文件 :348 又写 `media/subtitles` | 三处（:203、:325、:344）统一为 `resource/media/subtitles`；已修 |
| P0 | servcies/android/sync:146 | `两台电脑各自产出更高版本时，手机两份都留，标 forked` | v1 个人自用（一台 PC）；pc/sync §八「PC 不合并」 | 分叉链、resolveConflict、冲突副本 30 天、配置页选基线全部无消费方 | 挂起—待用户裁定（会改已签字的同步协议与页面） |
| P0 | servcies/pc/sync:144 | `手机监听 HTTP，PC 直推 POST /sync/offer` | 同文件 §3.3 已写明正确性来源是定时同步 | 为「可选加速」常驻端口服务、重试表与 mDNS，成本高收益低 | 挂起—待用户裁定（删减会改两端协议） |
| P1 | servcies/pc/sync:319 | `返回 E_OFFSET + 实际长度，手机取较小值续传` | 同文件 :112「以 PC 返回的实际长度为准」 | 同一失败分支两套判决，联调无法给唯一期望 | 统一为「以 PC 返回的实际长度为准」；已修 |
| P1 | servcies/pc/user:130 | `密码失败 5 次锁 1 分钟、10 次锁 5 分钟` | types/user.md `maxLoginAttempts` 5 / `lockoutMinutes` 5 | 文档两档阈值在 `PCSettings` 里没有字段，配置无法表达 | 改为「达到 maxLoginAttempts 后锁 lockoutMinutes」；android/user 同步改；已修 |
| P1 | servcies/android/library:19 | `物料存在且 sync_state = 'synced'` | 同文件 :48「`sync_state='synced'` 且文件存在」 | 同一条可播判据两处不一致 | 统一为「记录存在、文件存在且 synced」；已修 |
| P1 | servcies/pc/config:85 | `校验后写入并广播` | 同文件六节失败处置 | 接口只写成功路径，失败无返回码、是否广播未定义 | 补「校验失败保留旧值记告警；写入失败 E_READONLY / E_SPACE；成功才广播」；已修 |
| P1 | servcies/android/library:38 | `importFragment(fragment)` → `导入结果` | 同文件 :264「整片拒绝」；sync 3.1 阶段独立提交 | 返回形状未定义，同步服务无法判断是否写基线 | 改为 `Accepted(fragmentVersion)` / `Rejected(reason, code)`，Rejected 不写基线；已修 |
| P1 | servcies/pc/crawler:370 | `sidecar 与 Electron 分开打包与升级` | distribution.md:36「与主程序同版本号」、:37「随安装包替换」 | 与分发文档冲突，会分叉出两套升级通道 | 改为同版本号、随安装包替换；已修 |
| P1 | servcies/pc/index.md:53 | `resource/config` 只由 `config` 写 | pc/sync:31/241 写 `config/exclude.json` | 同一目录两个写方 | 细化为 `config.json` 归 config、`exclude.json` 归 sync；已修 |
| P1 | servcies/pc/sync:242 | `拒绝清单永久保留` | 同文件 :289 / :309「保留 30 天后清理」 | 同一表两种保留期，清理任务无法判定 | 改为「未解除永久拦截，resolved_at 非空后 30 天清理」；已修 |
| P1 | core/android:118 | `4K60、HDR10、杜比视界在至少一台支持设备上验证` | 同文件 §五 设备能力；v1 一台手机 | 验收挂在买不到的设备条件上 | 降为「H.264/H.265 1080p60 跑通；HDR/杜比只做能力展示不作门槛」；已修 |
| P1 | servcies/android/user:31 | `密码连续错误 5 次锁 1 分钟、10 次锁 5 分钟` | pc/user:130 已改单档 | 与 PC 端锁定口径冲突 | 改为与 PC 同阈值；account 级以 PC 的 E_LOCKED 为准；已修（含 :59 流程图、:210-212 注释） |
| P1 | servcies/android/library:265 | `同步服务的阶段 1 对本地已 synced 物料做 stat 巡检` | android/sync 阶段表无该步骤 | 写入方指向的步骤不存在，缺失巡检无落点 | sync 新增「1.5 本地巡检」行；library 改指阶段 1.5；已修 |
| P1 | types/pc/index.md:32 | `mat_ 前缀的物料 id` | file.md `FileBase.id` 为 UUID；ui.md 「文件为 material / file id」 | 物料标识三种写法，去重与夹具无法对齐 | 改为「沿用 FileBase.id（UUID）」；已修 |
| P1 | types/android/components/card.md:318 | `finishedAt?: string;` | pc/index.md `finishedAt?: number;`；Android 时间字段均为 UTC 毫秒 | 同名字段两种表示 | 改为 `number`，注释注明 UTC 毫秒；已修 |
| P1 | types/android/components/card.md:341 | `同一 IP 有多个物料时取当前主物料` | 物料类型无主物料标记；android/library:227 `role = primary` | 「主物料」无字段可判 | 改为「取 `material_binding.role = primary` 的那条」；已修 |
| P1 | types/pc/pages.md:326 | `[../android/pages.md] 暂借 MediaHeroVM` | 同文件 :58 与 ui.md:199 均定义在 ui.md | 引用指向错误文件 | 改指 `../ui.md`；types/pc/index.md:77、:561 同步改；已修 |
| P1 | types/ui.md:373 | `本文件不出现 ipId …` | 同文件 :201 `ipId: string;` | 约定与正文直接冲突 | 加例外「MediaHeroVM.ipId 是路由参数」；已修 |
| P1 | types/ui.md:177 | `` `key` 只在可改项上有值 `` | 同文件 `SettingItemVM` 无 `key` 字段 | 注释引用不存在的字段 | 改为「`overridden` 只在可改项上可能为真」；已修 |
| P1 | types/pc/pages.md:332 | `任务 / 待确认 / 字幕三个 Tab` | ui/pc/pages/crawler 有四个 Tab（含配方库） | 契约与规格 Tab 数不一致 | 改为四个 Tab；已修 |
| P1 | types/android/pages.md:277 | `分组顺序：同步 / 播放 / 缓存 / 安全 / 已绑定电脑 / 排除清单 / 覆盖与重置` | 配置管理页规格为 8 区 | 组数与组名都不一致 | 按规格 8 区重写；已修 |
| P1 | types/pc/pages.md:232 | `分组顺序：… 同步策略 / 抓取与字幕 / 账号与安全 / 关于` | 设置页规格 7 组，含「通知」 | 漏「通知」组 | 补「通知」并调整顺序；已修 |
| P1 | types/android/ui.md:27 | `type PlayableCategory = "movie" \| …` | ip.md 两个 contentType 字面量 | 枚举手抄副本，改一处即漂移 | 改为 `videoContentType \| soundContentType` 派生；已修 |
| P1 | types/android/components/list.md:18 | `type ListPhase = "skeleton" \| …` | 全仓无页面消费；ListBlock 已承载状态 | 死类型 + 两套状态机 | 删 ListPhase / ListChromeVM，清理 index.md 类图；已修 |
| P1 | types/android/pages.md:313 | `counts?: { added…keptLocal }` | card.md 已有六个同义字段 | 同一份计数两处存 | 挂起（有真实消费面），已写 by-reference 注释 |
| P1 | types/android/pages.md:74 | `kind: "episodes" \| … \| "related";` | 实际在用的只有 credits / info / related | 六 kind 组合爆炸，三值无页面引用 | 收窄为 `"credits" \| "info" \| "related"`；已修 |
| P2 | core/pc:90 | `ffprobe 能覆盖现有 types/file.md 的全部容器/编码` | 验收标准不可观测 | 未指样本集与字段表 | 记账不修 |
| P2 | servcies/pc/config:55 | `phaseOrder`、`blockSize`、`hashAlgo` | 配置管理页键名为 `sync.*` | 三个固定键漏前缀 | 记账不修 |
| P2 | servcies/pc/crawler:137 | `表结构（SQLite / Room）` | sidecar 无 Room | 标题照搬 Android | 记账不修 |
| P2 | servcies/pc/config:31 | `user.json` / `security.json` 归用户服务 | 已被 `user.db` 取代 | 引用不存在的文件 | 记账不修 |
| P2 | servcies/android/sync:119 | `hash 用 BLAKE3（受限平台退 SHA-256…）` | LAN 已有三重校验 | 双实现 + 巡检成本高 | 记账不修 |
| P2 | servcies/pc/crawler:21 | `引擎可替换…Firecrawl / Crawl4AI` | v1 个人自用 | 为不存在的换引擎预埋抽象 | 记账不修 |
| P2 | types/android/components/icon.md:44 | `按钮内图标：统一 12dp` | `IconSize = 16 \| 20 \| 24` | 12dp 不在枚举内 | 记账不修 |
| P2 | types/android/pages.md:376 | `PlayableCategory` 归 IP 层 | 定义在 android/ui.md | 出处指向错误（已随派生别名一并修正口径） | 记账不修 |
| P2 | types/pc/components/table.md:97 | `StorageRowVM` 出处 | 定义在 `../../ui.md` | 表内出处写错 | 记账不修 |
| P2 | types/android/components/card.md:154 | `是否选中（预留…当前版本未使用）` | list.md 选中由列表持有 | 无消费方字段 | 记账不修 |
| P2 | types/pc/index.md:511 | `focusAssist: "off" \| "priority" \| "alarms" \| "unknown"` | 注释称无接口时一律 unknown | 三个取值不可达 | 记账不修 |

## 未闭合项

- servcies/android/sync:146 · actuary 主张删分叉链（`forked` / `resolveConflict` / 冲突副本） · 分歧：会改已签字的同步协议与配置页交互 · 待用户裁定
- servcies/pc/sync:144 · actuary 主张删 `POST /sync/offer` 推送与重试表 · 分歧：同上，属产品与协议范围 · 待用户裁定
- servcies/pc/user:54（及上一批 security.md:12）· actuary 主张改多设备同时在线 · 分歧：已落「被顶下线」交互 · 待用户裁定
- types/android/pages.md:313 · `counts` 与任务卡六字段去重 · 已接受挂起，挂起期按 by-reference 注释约束；真正去重待实现时定

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 5 轮复核，服务层最后一张卡（巡检步骤）闭合 |
| reviewer-audit | 无未闭合 P0/P1 | 第 3 轮复核，服务层与类型层全部闭合；P2 记账 |
| reviewer-actuary | 无未闭合 P0/P1（服务层 2 张 P0 挂起，按其本人确认不计阻塞） | 第 4 轮复核，类型层卡 1/2/4 全部闭合 |

## 残余 P2

见「问题卡」中 10 张 P2：core/pc:90、config:55、crawler:137、config:31、android/sync:119、crawler:21、icon:44、android/pages:376、table:97、card:154、pc/index:511。

## 下一批

`ui/android/**` 23 篇 + `ui/pc/**` 10 篇，共 33 个 `.md`（预览 HTML 不在评审范围）。
