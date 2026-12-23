# 守藏 / Keeper 设计稿 · 第五批（Android 页面规格 11 篇）

> 目标清单：`ui/android/pages/` 下 album、configManagment、login、records、search、searchResult、soundDetail、soundHome、syncCenter、videoDetail、videoHome 的 `index.md`
> 目标类型：spec → 修 P0 + P1
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | 0 / 12 / 4（去重后 0 / 12 / 4） | 三席 FAIL | 18 处：搜索页触发口径、记录页点击终态、配置来源字段、计数行补冲突项、登录锁定改单档与倒计时示例、播放器吸顶矛盾、分段边界 ≥51 三页统一、soundHome 落点改 album、详情页 Tab 口径、`scope` 字段名、行高与扫光参数、删除无落点的语音入口、图标名 |
| 2 | 同上 | 未闭合 P1 = 2（QA）/ 2（Audit）/ 0（Actuary） | QA、Audit FAIL；Actuary PASS | 8 处：搜索标题与触发收敛、`lastFetchOk`、白名单承载说明、soundHome 另三处落点、入参标题与契约名、结果页与同步页「已知成本留 v2」承接句、删除行造成的表格断行 |
| 3 | reviewer-qa / reviewer-audit | 1 / 0 | QA FAIL；Audit PASS | 1 处：契约里字面量 `` `n `` 修正为真换行 |
| 4 | reviewer-qa | 0 | PASS | 无新增改动 |

## 问题卡

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P1 | pages/search:52 | `输入即搜：停止输入 300ms 后触发查询` | 同文件第九节「本页不显示结果列表」 | 300ms 后产物两说，验收不知出现建议还是结果 | 改为「输入刷新建议；本页不发起查询」；已修 |
| P1 | pages/records:32 | `点击行 \| 进对应详情 / 从上次位置继续` | 同一操作须唯一终态 | 一次点击两种结果 | 改为「带 positionMs 进详情页并续播」；已修 |
| P1 | pages/configManagment:20 | `配置来源 \| 电脑设备名、配置版本 dataVersion…` | ConfigPageData 无对应字段 | 四个来源值无字段承载，白名单 8 行亦无 | 契约补 `source?`（含 `lastFetchOk`），白名单声明用 groups 只读项承载；已修 |
| P1 | pages/syncCenter:266 | `计数行 \| 新增 N · 更新 N · 跳过 N · 失败 N` | types 的 counts 含 conflict / keptLocal | 两项无展示位，验收无从判断 | 计数行补「冲突 N · 保留本地 N（为 0 时隐藏）」；已修 |
| P1 | pages/login:105 | `主按钮变倒计时「04:37 后可重试」` | 同文件 5 次锁 1 分钟、10 次锁 5 分钟 | 1 分钟档不可能出现 04:37 | 阈值改单档 5 次 / 5 分钟，示例改 04:59；已修 |
| P1 | pages/videoDetail:30 | `播放器吸顶（滚动时缩为小窗？**不缩**，直接滚走）` | 同文件 :131「顶部固定、随页面滚走」 | 「吸顶」与「滚走」互斥，正文留疑问句 | 改为「不吸顶、不缩小，随内容滚出」；已修 |
| P1 | pages/album:153 | `不足 50 集的季不出现分段 tab` | 同文件 :147「超过 50 集」 | 恰好 50 条无判据，三页同漏 | 三页统一为「条数 ≥ 51 才显示」；已修 |
| P1 | pages/soundHome:55 等四处 | `进该专辑详情页（音乐专辑 → 专辑详情…）` | ui/android/index.md 聚合路由只有 `album` | 四处落点指向不存在的页面 | 统一改为「进 album 页」；已修 |
| P1 | pages/soundDetail:40 | `点击封面区：切换「封面 ↔ 歌词」` | types/android/pages.md:157 音频 Tab 为「信息 / 歌词」 | 契约与页面两套分区 | 契约改为「音频不分区，用封面 ↔ 歌词切换」；已修 |
| P1 | pages/searchResult:17 | `category（可选，限定搜索范围）` | 契约字段为 `scope` 且注释称必填 | 字段名与必填性双不一致 | 页面注明契约名 `scope`；契约注释改「可选，缺省全部」；已修 |
| P1 | pages/syncCenter:246 | `主行 44dp，展开的子行 38dp；行间 4dp` | list:29 紧凑行 48dp / 双行 58dp / 行间 0 | 同组件两套规格，且本页自称与预览一致 | 改为 48 / 58 / 0 + 1dp 分隔线；已修 |
| P1 | pages/syncCenter:253 | `扫光一次 460ms（与 layout 的紧凑行一致）` | card:70 已改 240ms；layout 无扫光参数 | 同一动效两个数字 | 改为 240ms 并指向 layout「按住 / 松开」；已修 |
| P1 | pages/soundDetail:13 | `语音搜索建议 / 结果 \| 带 soundId 进入` | 全库「语音」仅此一处，无落点页 | 为不存在的页面留入口 | 删除该行；已修 |
| P1 | pages/login:29 | `仅 reason=sessionReplaced 时出现` | 前提「一台手机」 | 第二台手机场景分支 | 挂起—待用户裁定（单机在线已裁定保留） |
| P1 | pages/syncCenter:73 | `同步中心内容区的「存储管理」` | 同页已承载三条流程 | 四条流程同页，布局耦合 | 挂起（已加「v1 已知成本、拆页留 v2」承接句） |
| P1 | pages/searchResult:49 | `本机库结果量小，同一类型常常只有 1 条` | 同文件 :36 七类 chips、:50 三档排序 | 用「量小」砍分组却不砍筛选 | 挂起（已加「成本自认、收敛留 v2」承接句） |
| P2 | pages/searchResult:93 | `切完不回到顶部…从「全部」切到某类型时回到顶部` | 同文件 :40 | 类型→类型、类型→全部未定义 | 记账不修 |
| P2 | pages/album:229 | `ic_chevron` | icons 清单无该名 | 图标名不存在 | 已改 `ic_chevron_right` |
| P2 | pages/records:10 | `电视剧` | 其余页面与 `tvseries` 显示为「剧集」 | 同一类型两个显示名 | 记账不修 |
| P2 | pages/album:57 | `视频类最多 3 个…从右往左舍` | HDR/杜比不作验收门槛 | 四处标签取数口径各一套 | 记账不修 |
| P2 | pages/configManagment:81 | `固定项在页面里是灰字 + 一行原因` | 单人自用 | 16 条只读解释成本高 | 记账不修 |

## 未闭合项

- pages/login:29 · actuary 主张删 `sessionReplaced` 分支 · 分歧：单机在线为你已裁定保留 · 待用户裁定
- pages/syncCenter:73 · actuary 主张存储管理拆独立页 · 分歧：已出预览与规格，拆页改交互 · 已加承接句，待裁定
- pages/searchResult:49 · actuary 主张 chips 与排序收敛 · 分歧：同上 · 已加承接句，待裁定

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 4 轮复核，契约字面量换行修复后闭合 |
| reviewer-audit | 无未闭合 P0/P1 | 第 3 轮复核，落点与字段名闭合 |
| reviewer-actuary | 无未闭合 P0/P1（3 张挂起经其确认可接受） | 第 2 轮复核 |

## 残余 P2

- pages/searchResult:93 · chip 切换后滚动位置两档未写死
- pages/records:10 · 「电视剧」与「剧集」两种显示名
- pages/album:57 · 标签取数四处口径不一
- pages/configManagment:81 · 只读项 16 条解释成本
