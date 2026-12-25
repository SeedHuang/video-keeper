# PC 设置页 / DeepSeek / 去置信度——testcase·spec·plan 设计评审

> 目标清单：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/{testcase,spec,plan}.md`
> 目标类型：设计三件套（designing-testcase-first）→ P0/P1 必须清零
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | QA 0/12/8、AUDIT 0/3/5、ACT 0/5/5（原始 20 张 P1，合并去重 16 项） | QA FAIL、AUDIT FAIL、ACT FAIL（均无 P0） | 合并不合格项逐个修复：`-SimpleMatch` 正则误用、`cd apps\pc` 路径错位、hooks 命名与 `registerSettings`、T7 用例名与 `onBatch` 新根、文案常量/字面计数冲突、`requireSession` 计数、T4 出口移除 `db.test.ts`、`MatchVerdict` 统一为 `matchedIpId` + `唯一命中`、`RouteDeps` 注入与 `test/helpers/server.ts`、`rootSwitchError` 通道、`migrate.ts:88` 收窄、`secrets.json` 删除语义、spec 待建/已存在分标、`types/pc` 两文件、TC-DS-STORE-04/05 归属与来源、base64 判据、TC-CF-01/05 扫描范围、`Select-String -Recurse`、`configureToken`、`=` 与 `≥` 二义、计划附录描述对齐 |
| 2 | reviewer-qa / reviewer-audit / reviewer-actuary | QA 0/2/8、AUDIT 0/5/9、ACT 0/3/2（新增项按上轮修复残留计） | QA FAIL、AUDIT FAIL、ACT FAIL（均无 P0） | 修 R2 全部 P1 与可快速闭合的 P2：`testcase.md:474` 去 `SimpleMatch` 反斜杠、`testcase.md:1158` 补 `cd apps\pc`、TC-SCHED-01 夹具扫描收窄为 `INSERT INTO crawl_result[^)]*confidence`、spec §4 人工项对齐 testcase §5.3 四条、plan 附录 TC-SCHED-01 / TC-DB-02..06 / TC-GATE-03/04 与 testcase 对齐、spec P-9 落点改 §3.2、spec §4.1 B2 补 `test/routes.test.ts`、R-41 路径补前缀、testcase §5.1/§5.4 突变用例统一为 8 条、§6 P-1 Grep 计数修正、TC-DB-03 建议按 P-8 定稿、spec §5 增修订记录 R-1、plan 附录描述对齐 |
| 3 | reviewer-qa / reviewer-audit / reviewer-actuary | 3 席 / 0 / 0 / 0（残余 P2 共 4 项均顺手修或确认已对齐） | QA PASS、AUDIT PASS、ACT PASS | 无新增 P0/P1；顺手修 testcase §7.2 突变 7→8、spec S-22 与 testcase 列名统一为「人员（导演·演员）」 |

## 问题卡（第 1 轮合并摘要）

| 严重度 | 位置 | 原文（摘要） | 判据 | 问题 | 修改意见（已执行） |
|---|---|---|---|---|---|
| P1 | testcase.md 多处 `Select-String` | `-Pattern 'a\|b' -SimpleMatch` / `'clear\('` / `'\.confidence'` | PowerShell 5 `-SimpleMatch` 按字面匹配，正则转义与 `\|` 失效 | 计数恒错或恒真 | 含元字符/`|` 的模式去掉 `-SimpleMatch`；字面数组保留；命令逐条复跑语义核对 |
| P1 | testcase.md TC-CF-02/03、TC-PC-02 | `cd d:\Seed\video-keeper\apps\pc` 后用 `-Path apps\pc\web\...` | PowerShell 相对路径按当前目录解析 | 路径不存在导致命令报错 | 三条用例改为 `cd d:\Seed\video-keeper` |
| P1 | testcase vs spec P-5/S-7 | `scanAll / bindAll` vs `scan / bind`；`registerSettings` | 两侧命名不一致 | 开发按 spec 写 hooks 与测试 grep 互斥 | hooks 全统一为 `scanAll` / `bindAll`；spec §3.1 写明 `registerSettings` 与 `RouteDeps.deepseek` |
| P1 | plan T7 | 缺「扫描失败只记日志不回滚路径」「同根幂等/旧根」用例名 | testcase TC-SET-08/12 要求 | T7 交不出对应验收 | T7 Step 1 增明确用例名与断言；S-7 同步 |
| P1 | testcase TC-CF-03 | 判据 `步骤 3 = 3` 与建议提常量 `NO_MATCH_TEXT` 冲突 | 提常量后字面命中 1 | 两种实现二选一必错 | 判据改 `≥ 1` 且测试断言三处调用点；建议说明常量/内联均可 |
| P1 | testcase TC-DS-STORE-05 | `requireSession` 命中 `= 4` | import 行也含 `requireSession` | 实际命中 5 导致永远失败 | 改 `≥ 5`（四端点调用 + import） |
| P1 | plan T4 | 出口运行 `test/db.test.ts`（依赖 T5 的 user_version=3） | T4 出口命令应可在本任务后转绿 | T4 出口必然红 | T4 只跑 `match.test.ts` / `confirm.test.ts`，`db.test.ts` 移 T5；Files/Step1 同步 |
| P1 | spec S-25/S-26、plan T4 | `MatchVerdict` 写 `ipId` / 未定义形状 | testcase 断言 `matchedIpId` 与 `reason === '唯一命中'` | 开发按 plan 写 `ipId`，TC 必红 | 统一 `{ status:'matched'; matchedIpId: string; reason:'唯一命中' }` / `{ status:'pending'; matchedIpId: null; reason: string }` |
| P1 | spec §3.1、plan T2 | `routes/settings.ts` 未定义依赖注入与 test helper | 测试需隔离 `~/.Keeper` | 测试无法注入临时 dir/假 cipher | spec 写 `RouteDeps.deepseek?`、`helpers/server.ts` 透传；T2 Files/Steps 补 `test/helpers/server.ts` |
| P1 | spec S-7、plan T7 | `GET /api/config` 如何拿到 main 内存的 `rootSwitchError` 未定义 | `registerConfigRoutes` 无通道 | 页面行内提示无法实现/验收 | 增 `RouteDeps.getRootSwitchError?`，`GET /api/config` 可选字段，无错误不出键；T7 补 `routes/config.ts`、`routes/index.ts`、`test/helpers/server.ts` |
| P1 | spec P-8/§3.2、plan T5 | 未提 `migrate.ts:88` 的 `db.exec(chain.steps[1])` | steps 放宽为函数后此处类型收窄 | typecheck 必红 | P-8/§3.2/T5 Step2 写 `typeof step1 !== 'function'` 分支 |
| P1 | spec §3.2 | `<dataRoot>/secrets.json`「写 `{ token: null }` 或按既有 clear() 语义」 | 与 testcase TC-SET-16「secrets.json 不存在」冲突 | 二义导致实现与断言矛盾 | 固定 `clear()` 的 `rmSync(file,{force:true})` 删除语义，移除占位分支 |
| P1 | spec R/S 落点栏 | 待建 `pages/settings/index.tsx` 与已存在文件合标「（已存在）」/ `app/test/...` | 落点状态误标 | 开发误以为页面已存在 / 路径错 | R-06/08/11/12/13/16、S-5/6/7/8/10/12/15 拆标（待建）；`app/test` 改 `apps/pc/test`；`root-switch.ts` 标待建 |
| P1 | spec R-45/S-37 | 漏 `types/pc/index.md`、`types/pc/pages.md` 删 `confidence?: number` | PRD B0 包含两文件 | 文档残留 | R-45/S-37 与 plan T1 Files 已成文含两文件 |
| P1 | testcase TC-DS-STORE-04/05 | 概览表 R 归属错位、判据来源 `派生` | 正文为 V-4 / R-18 与 R-22，来源直引 | 覆盖表与正文不一致 | 概览表改 `TC-DS-STORE-04→R-18/直引`、`TC-DS-STORE-05→R-22`；spec R-18/20/22 与 S-12/15 同步 |
| P1 | testcase TC-DS-STORE-02 | 步骤 5 `deepseek.ts -Pattern 'base64' → 0` | PRD 要求 `key.value` 为密文 base64，模块必有该词 | 与 PRD 自相矛盾 | 改扫 `"encoding: 'base64'"` 字面量 0 命中，判据改写 |
| P1 | testcase TC-CF-01 vs TC-CF-05 | 前者 `queryByText('置信度')`、后者要求测试文件 `置信度 = 0` | 两条判据互斥 | 无法同时满足 | TC-CF-05 扫描对象改为组件源码 `index.tsx`；测试文件可保留断言文本 |

## 第 2 轮卡（均已修）

| 严重度 | 席位 | 位置 | 问题 | 修改 |
|---|---|---|---|---|
| P1 | QA | spec §4 人工项 | 括号四条与 testcase §5.3 不对应 | 改为 TC-SET-14 / TC-DOC-04 / TC-DOC-05 / TC-GATE-03 |
| P1 | QA | plan 附录 TC-GATE-03/04 | 命令与 testcase 判据错配 | 按三包测试计数对照 / parity+e2e 命令改写 |
| P1 | AUDIT/ACT | testcase:474 | `\(` + `-SimpleMatch` 恒 0 | 去掉反斜杠，按字面匹配 |
| P1 | AUDIT/ACT | testcase:1158 | TC-PC-02 步骤 4 无 `cd apps\pc` | 命令前补 `cd d:\Seed\video-keeper\apps\pc` |
| P1 | AUDIT | plan 附录 TC-SCHED-01 | 误跑 `db.test.ts` | 改为 `match.test.ts test/confirm.test.ts` + `SELECT` 自查 |
| P1 | AUDIT | plan 附录 TC-DB-05/06 | 命令与 testcase 不一致 | 按 testcase 命令补齐两侧 `cd` |
| P1 | ACT | testcase TC-SCHED-01 | 扫测试文件 `confidence` 与断言字段缺失互斥 | 收窄为 `INSERT INTO crawl_result[^)]*confidence` 正则 0 命中 |
| P2 | QA/AUDIT | spec P-9、§4.1、R-41、§5；testcase §5.1/§5.4/§6 P-1/TC-DB-03/608；plan 附录描述 | 落点、命令、计数、描述与正文不一致 | 逐项对齐，补修订记录 R-1 |

## 未闭合项

- 无

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 3 轮复核：第 2 轮 2 张 P1（Q-2-1/Q-2-2）+ 8 张 P2 全闭合，结论 PASS（P0=0 P1=0） |
| reviewer-audit | 无未闭合 P0/P1 | 第 3 轮复核：第 2 轮 5 张 P1 + 9 张 P2 全闭合，结论 PASS（P0=0 P1=0） |
| reviewer-actuary | 无未闭合 P0/P1 | 第 3 轮复核：第 2 轮 3 张 P1 + 2 张 P2 全闭合，结论 PASS（P0=0 P1=0） |

## 残余 P2

- 已清零（QA/AUDIT 注的 testcase §7.2 突变计数与 spec S-22 列名口径已同步；QA 对 plan TC-SCHED-01 附录命令范围偏窄的备注与 testcase:990 已改后的正则一致，无需再改）
