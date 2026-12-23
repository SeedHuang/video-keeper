# 守藏 / Keeper 设计稿 · 第三批（PC 界面 10 篇）

> 目标清单（用户给的范围内的第三批）：`ui/pc/index.md`、`ui/pc/shell/index.md`、`ui/pc/pages/{overview,library,crawler,recipes,sync,settings,onboarding,login}/index.md`
> 目标类型：spec → 修 P0 + P1
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格
> 范围说明：不含预览 HTML；`ui/android/**` 23 篇尚未开始。

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | 0 / 14 / 4（去重后 0 / 14 / 3） | 三席 FAIL | 11 处：概览待确认口径与快捷动作、抓取 chips 五档与跳过干跑请求体、同步页 offerLog 字段、设置分组补齐通知、登录锁定改取配置、缩略图数量、已用字段、字幕 token 指引 |
| 2 | 同上 | 未闭合 P1 = 2（QA）/ 0（Audit）/ 2（Actuary） | Audit PASS；QA、Actuary FAIL | 4 处：tasks 缺省口径、设置页前言补通知、删除同步页「扫码登录」独立行、管理员措辞统一（6 个文件） |
| 3 | reviewer-qa / reviewer-actuary | 0 / 1 | QA PASS；Actuary FAIL | 3 处：合上被空行打断的配对表、清除字面量 `n、扫码登录措辞对齐 |
| 4 | reviewer-actuary | 0 | PASS | 无新增改动 |

## 问题卡

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P1 | ui/pc/pages/overview:50 | `抓取结果数 + 字幕未找到数` | types/pc/pages.md 的 `tasks` 只有 `pendingResults` | 字幕无字段可读；`tasks` 缺省时该卡取值无定义 | 口径收窄为 `tasks.pendingResults`，契约注明「缺省等价 0」；已修 |
| P1 | ui/pc/pages/overview:100 | `添加文件、开始抓取、打开资源目录、导出诊断` | types/pc/pages.md:95 写「同步到手机」 | 契约与页面四项不一致，且与本页「不做同步按钮」冲突 | 契约改为「导出诊断」；已修 |
| P1 | ui/pc/pages/crawler:70 | `默认筛选：pending + matched` | 状态含 `rejected`，契约 chips 只有四档 | 「已忽略」无筛选入口 | chips 补第五档「已忽略」；已修 |
| P1 | ui/pc/pages/crawler:159 | `直接提交也允许` | 提交流程固定带 `draftId` | 跳过干跑时请求体缺 `draftId`，终态未定义 | 补「不带 draftId、只做结构校验」；已修 |
| P1 | ui/pc/pages/sync:139 | `offerLog` | PcSyncPageData 无该字段 | 页面展示字段在契约缺失 | 契约补 `offerLog?: PcOfferLogVM`；已修 |
| P1 | ui/pc/pages/settings:3 | `资源目录、网络与端口、…、关于` | 同文件 :12「七个分组顺序固定」 | 前言只列六项、布局漏「通知」，数不出七组 | 前言与布局补「通知」；已修 |
| P1 | ui/pc/pages/login:66 | `连续失败 5 次锁 1 分钟、10 次锁 5 分钟` | 设置页把阈值做成可配项；用户服务已改单档 | 三处锁定口径不一致，改设置后文案失真 | 改为取 `PCSettings.maxLoginAttempts` / `lockoutMinutes`；已修 |
| P1 | ui/pc/index.md:5 | `六张页面缩略图` | index.html 有 9 个预览 iframe；同文件清单 9 行 | 计数与实际不符 | 改为「九张」；已修 |
| P1 | ui/pc/pages/overview:49 | `已用 \| totalBytes + 磁盘可用` | 资源页同项用 `usedBytes`；`totalBytes` 在 StorageSummaryVM 指磁盘总量 | 同名字段两种语义，逐页映射不同 | 概览改用 `usedBytes`；已修 |
| P1 | ui/pc/pages/sync:81 | `扫码登录 \| 二维码 + 2 位核对码 + 电脑名` | 同页 :87「『添加手机』一张两用…PC 不区分」 | 页内两套配对流程，有效期与文案各一套 | 删除独立「扫码登录」行，补「6 位配对码与二维码并列」；已修。跨页 login 的 `pcLogin` 属另一 grant，挂起 |
| P1 | ui/pc/pages/settings:124 | `登录失败阈值 \| 数字：3 / 5 / 10` | 单人自用；login 已改引用配置 | 锁定策略可配项是纯成本，自用无此需求 | 挂起—待用户裁定（删除时只需同步 login 一处引用） |
| P1 | ui/pc/pages/onboarding:13/39 | `创建管理员` | 全仓唯一账号、无角色字段 | 引入不存在的「管理员」角色词，六处不一致 | 统一为「创建本机账号 / 注册本机账号」；已修 |
| P1 | ui/pc/pages/recipes:96 | `首次冲突后缀 -copy；仍冲突依次为 -copy-2` | v1 个人自用 | 编码判定 + 256KB 双处校验 + -copy-99 + 12 条异常，成本高收益低 | 挂起—待用户裁定（属页面能力删减） |
| P1 | ui/pc/pages/settings:94 | `字幕源 token \| 动作：设置 / 替换 / 清除` | crawler:88 token 未配置时整 Tab 禁用 | 唯一外部依赖无获取指引，新用户第一次点字幕就撞墙 | 补「如何获取」入口与「暂不补字幕」兜底；已修 |
| P2 | ui/pc/index:60 | `完成后回概览刷新` | settings:57 写「成功后再启动扫描」 | 改目录后的终态两说 | 记账不修 |
| P2 | ui/pc/pages/crawler:130 | `### 8.1 字段` | 所属章节为「## 九、新建抓取」 | 子标题编号与章节错位 | 记账不修 |
| P2 | ui/pc/pages/settings:30 | 布局图仅列六组 | 正文七组 | 布局图漏「通知」 | 已随 P1 一并修复 |

## 未闭合项

- ui/pc/pages/sync:81 跨页部分 · actuary 主张 v1 只保留二维码一张码 · 分歧：登录页 `pcLogin` 与同步页「添加手机」是两套 grant，合并要改登录流程 · 待用户裁定（页内矛盾已修）
- ui/pc/pages/settings:124 · actuary 主张删锁定阈值可配项 · 分歧：属产品配置范围 · 待用户裁定
- ui/pc/pages/recipes:96 · actuary 主张压缩导入健壮性 · 分歧：会删已出预览的导入弹层能力 · 待用户裁定

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 3 轮复核，`tasks` 缺省口径与设置分组闭合 |
| reviewer-audit | 无未闭合 P0/P1 | 第 2 轮复核，5 张 P1 全部闭合 |
| reviewer-actuary | 无未闭合 P0/P1（3 张挂起，其中卡 1 页内矛盾已修） | 第 4 轮复核，表格与换行修复闭合 |

## 残余 P2

- ui/pc/index.md:60 · 改目录后的终态两说
- ui/pc/pages/crawler:130 · 8.x 子标题编号错位

## 进度

已完成 52 篇：根层 11 + 服务层 13 + 类型层 18 + PC 界面 10。剩余 `ui/android/**` 23 篇。
