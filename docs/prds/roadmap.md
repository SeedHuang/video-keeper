# 守藏 / Keeper 开发路径（roadmap）

> **状态**：草案（待评审）
> **创建**：2026-12-23 19:34:28
> **来源**：用户 2026-12-23「按照依赖确定谁先做谁后做，将相关性强的分成一个大的 PRD，然后交给 designing-testcase-first」
> **适用范围**：仓库 `d:\Seed\video-keeper`，设计源 `docs/prds/20261220220000_Begin`，新建 PRD 落在 `docs/prds/<时间戳>-<短名>/`
> **回答目标**：七份 PRD 的边界、顺序与交接条件是什么，如何证明功能没有被漏掉
> **不适用**：单个 PRD 的验收细节（在各 PRD 内）、实现计划（由 `designing-testcase-first` 之后的 plan 承接）

---

## 一、怎么用这份文件

1. 每份 PRD 从本文件的「功能矩阵」取料，不重新发明范围。
2. PRD 定稿并签字后，才交给 `designing-testcase-first`（该技能要求 PRD 已定稿），产出 testcase → spec → plan。
3. 前一份 PRD 的出口判据未通过，不开始下一份。
4. 本文件只做索引与顺序，不复制各 PRD 的验收判据。

## 二、依赖图

```mermaid
flowchart LR
    P1["P1 骨架与契约"] --> P2["P2 账号与会话"]
    P1 --> P3["P3 资源库与本地播放"]
    P2 --> P3
    P3 --> P4["P4 双端同步"]
    P4 --> P6["P6 Android 播放与浏览"]
    P3 --> P5["P5 抓取与字幕"]
    P5 --> P7["P7 设置·诊断·分发"]
    P6 --> P7
    P4 --> P7
```

依赖只有三条硬边，其余是可并行的软依赖：

- `P1 → 全部`：`protocol`、`tokens`、四个库的 schema、错误码、日志、preload 白名单只定义一次。
- `P2 → P3/P4`：没有会话，PC 页面与同步都没有鉴权上下文。
- `P3 → P4`：同步的 manifest 来自资源库索引；`P3 → P5`：抓取结果要并入 `ipinfo` 与 `library`。

## 三、七个 PRD

| # | 名称 | 一句话目标 | 主要输入 | 前置 | 出口 |
|---|---|---|---|---|---|
| P1 | 工程骨架与共享契约 | 空仓到「能起窗口、能起服务、能建空库、能跑检查」 | architecture、errors、logging、storage-migration、types/{ip,file,ui,user}、servcies/pc/index | 无 | `pnpm check` 全绿；空库可建；窗口与托盘可用 |
| P2 | 账号、会话与配对 | 注册、登录、锁定、配对手机 | security、servcies/pc/user、ui/pc/pages/{onboarding,login}、servcies/android/user、ui/android/pages/login | P1 | 首次运行四步走完；错 5 次锁定；扫码后可登录 |
| P3 | 资源库与本地播放 | 选目录→扫描→索引→列表→详情→播放 | servcies/pc/{config,library}、ui/pc/pages/{overview,library}、types/pc、data-source 的匹配规则 | P1,P2 | 万级文件可扫完；Range 206 可拖进度 |
| P4 | 双端同步 | 双向增量、断点、拒收、通知 | servcies/pc/sync、servcies/android/sync、ui/pc/pages/sync、ui/android/pages/syncCenter | P2,P3 | 断网续传；坏 hash 不动正式文件；拒收可解除 |
| P5 | 抓取与字幕 | 配方抓取→待确认→合并；字幕补齐 | servcies/pc/crawler、ui/pc/pages/{crawler,recipes}、data-source、errors | P3 | 干跑通过才可提交；确认后进 `ipinfo`；配额可复跑 |
| P6 | Android 播放与浏览 | 手机上能看、能听、能搜 | servcies/android/{library,playback}、ui/android/\*\*、types/android/\*\* | P4 | 断网可播已同步文件；页面与预览一致 |
| P7 | 设置·诊断·分发 | 可配置、可排障、可安装 | distribution、logging、servcies/pc/{config,user}、ui/pc/pages/settings、ui/android/pages/configManagment | P5,P6 | 安装/卸载/升级保留数据；诊断包可生成 |

**开发顺序（单人串行）**：P1 → P2 → P3 → P4 → P6 → P5 → P7。P6 早于 P5，因为「手机能播」是主价值，抓取是增强。

## 四、功能矩阵索引

功能编号在各自 PRD 内分配（`F-<PRD>-<两位序号>`），本表只记录域 → PRD → 状态，防止漏项。

| 域 | 功能面 | 归属 PRD | 状态 |
|---|---|---|---|
| 账号 | 注册、登录、会话、锁定、扫码配对、设备绑定 | P2 | 待开 |
| 资源库 | 目录选择与校验、扫描、ffprobe、索引、手工绑定、删除 | P3 | 已定稿 |
| 播放（PC） | 本地流式播放、预览图、字幕读取 | P3 | 已定稿（播放器外置，Range 端点验收） |
| 同步 | manifest、块传输、断点、校验、拒收、删除事件、通知、mDNS | P4 | 草案 |
| 抓取 | 配方、干跑、任务、待确认、合并、配额 | P5 | 待开 |
| 字幕 | provider 顺序、自动匹配、落盘、绑定 | P5 | 待开 |
| 浏览（Android） | 首页、视频/音频首页、详情、专辑、搜索、记录 | P6 | 草案 |
| 播放（Android） | Media3、后台播放、进度回写 | P6 | 待开 |
| 设置 | PC 设置七组、Android 配置八区、覆盖与重置 | P7 | 待开 |
| 诊断 | 日志、诊断包、托盘状态 | P7 | 待开 |
| 分发 | 安装版、绿色版、AUMID、卸载保留、升级 | P7 | 待开 |
| 地基 | 仓库、契约生成、四库 schema、错误码、日志、壳层 | P1 | 待开 |

**留 v2 项**（不计入本轮 PRD）：同步 `forked` 选基线 UI、`/sync/offer` 默认关闭、存储管理拆页、结果页 chips 收敛、中卡变体实现、多 PC 合并、ASS 特效渲染、画中画与投屏。

## 五、设计文档去向（75 篇）

| 目录 | 篇数 | 归属 |
|---|---|---|
| 根层（index、architecture、security、data-source、distribution、storage-migration、logging、errors、data-transfer、resource-management） | 10 | 按主题拆到 P1/P7；`data-transfer` 与 `resource-management` 仅作溯源 |
| `core/` | 2 | P1（架构约束）、P7（验收标准） |
| `servcies/pc/` | 6（含 index） | P1（index）、P2（user）、P3（config/library）、P4（sync）、P5（crawler） |
| `servcies/android/` | 6 | P2（user）、P4（sync）、P6（library/playback/config） |
| `types/` | 18 | P1（ip/file/ui/user 与 pc 契约）+ 各消费 PRD 引用 |
| `ui/pc/` | 10 | P2（onboarding/login）、P3（overview/library）、P5（crawler/recipes）、P4（sync）、P7（settings/shell） |
| `ui/android/` | 23 | P6（页面与组件）、P7（configManagment）、P2（login） |

规则：一篇文档如果被两个 PRD 引用，**归属给先实现的那个**，后一个只引用不复制。

## 六、预览基准（29 个 `.html`）

| 目录 | 数量 | 作为哪些 PRD 的验收基准 |
|---|---|---|
| `ui/pc/index.html` + `ui/pc/pages/*/preview.html`（8）+ `ui/pc/shell/preview.html` | 10 | 索引→P1；onboarding/login→P2；overview/library→P3；crawler/recipes→P5；sync→P4；settings/shell→P7 |
| `ui/android/index.html` + `components/*/preview.html`（5）+ `pages/*/preview.html`（13） | 19 | 组件与首页族→P6；login→P2；configManagment→P7 |

每个 PRD 的验收判据里必须逐个点名自己的预览文件；预览与实现不一致时，以设计稿为准并回写预览。

## 七、交接门检查清单

PRD 进入 `designing-testcase-first` 前逐条打勾：

- [ ] 前置 PRD 已合并，且其出口判据可复跑通过
- [ ] PRD 引用的契约字段在 `types/` 已存在（不是「待补」）
- [ ] PRD 引用的预览文件存在，且与页面规格同口径
- [ ] §5.1 每个功能至少挂一条 V，且 V 在 5.2 有命令与期望输出
- [ ] §0 待裁项已由用户裁定并签字
- [ ] 功能矩阵里属于本 PRD 的域全部有功能编号

## 八、状态看板

| PRD | 状态 | 定稿日期 | 交付 skill | 实现状态 |
|---|---|---|---|---|
| P1 | 已定稿 | 2026-12-23 | 全部完成：11 个 Task 已提交，`pnpm check` 全绿（19 测试）；托盘「显示 / 退出」已由用户人工点验通过 | 已完成 |
| P2 | 已定稿 | 2026-12-23 | 设计完成（45 TC / 35 S / 11 Task）；实现 B0–B3 已提交，PC 侧 56 用例全绿、`pnpm check` 通过；Android 工具链（JDK 17 / Gradle 8.9 / SDK 35）已补，`gradlew test` BUILD SUCCESSFUL（TC-B3-07/08/09） | 进行中（待人工点验四步引导与扫码登录） |
| P3 | 已定稿 | 2026-12-23 | 设计完成（66 TC / 68 R / 14 Task）；实现 14 个 Task 全部提交，PC 侧 122 用例全绿、`pnpm check` 通过 | 已完成（待人工按 preview 逐区对照） |
| P4 | 已定稿 | 2026-12-24 | 设计完成（72 TC / 73 R / 15 Task）；PC 侧 B0–B2 与同步页、Android 内核与 Room 六表、同步中心骨架均已提交；PC 126 用例、Android 19 个 JVM 单测全绿，`assembleDebug` 通过 | 实现完成（待真机联调与页面对照） |
| P5 | 已定稿 | 2026-12-24 | 设计完成（76 TC / 72 R / 21 Task）；21 个 Task 全部提交（B0 → B4），PC 侧 165 用例、`packages/protocol` 与 `apps/crawler` 全绿，`pnpm check` 末行 `check 全部通过` | 实现完成（自动化面；遗留人工 `TC-B4-09/10/11` 按两份 `preview.html` 逐区截图对照） |
| P6 | 已定稿 | 2026-12-24 | 14 个 Task 全部落地并提交（B0 `80813cb` → B4 `f746d5a`）；全量 `gradlew test` 18 个测试类 / 87 用例 / failures 0；`tc_b0_01`..`tc_b4_10` 命中 | 实现完成（自动化面）；遗留人工项 `TC-B3-14`、`TC-B4-01/04/07/08` 需真机对照九个 `preview.html` 截图 |
| P7 | 未开 | — | — | — |
| P7 前置 | 进行中 | 2026-12-25 | 本 PRD 出口通过：`docs/prds/20261225094535-ip-model-alignment/index.md`（Q-10 采用 A，P7 按最终契约 `schemaVersion=2` 与新 `ip_node` 列执行） | — |
