# PC 设置页 / DeepSeek 接入配置 / 待确认页去置信度 PRD 小组评审

> 目标清单（用户给的）：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md`
> 目标类型：PRD → 按技能口径只修 P0；本轮把「交付即不可用」的阻断性卡按严重度口径取高者升为 P0 后修复
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | 3 席 / 0 / 18 / 22（原始 40 张，去重合并 17 张 + P2 若干） | QA FAIL、AUDIT FAIL、ACT FAIL（均无 P0，主 agent 将阻断性 P1 升级为 P0） | B0 范围、§3.1 落点与漏文件、§3.2 契约矛盾、§3.3 迁移/引用/merge 口径、§4 批次、§5.1/§5.2 验收命令与用例编号约定、§6 降级风险、§7 遗留时机，均在目标文件内修复 |
| 2 | reviewer-qa / reviewer-audit / reviewer-actuary | 3 席 / 0 / 0 / 0 | QA PASS、AUDIT PASS、ACT PASS | 无新增修改；三席定向复评确认第 1 轮全部卡（QA 17/17、AUDIT 14/14、ACTUARY 9/9）闭合，未闭合 P0/P1/P2 = 0 |

## 问题卡

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P0 | index.md:216-226（§5.2 V-1..V-6） | `输出含 \`TC-SET-01\``（同表 V-2..V-6 的 `TC-DS-STORE` / `TC-DS-TEST` / `TC-CF-01` 同理） | 可验证性：V 行依赖的用例编号须在文内定义并要求测试标题携带 | 正文未定义这些 TC 编号，按 PRD 写出的测试不会产出这些字符串，V-1..V-6 必然判负 | 在 §5.2 增「测试编号约定」段，并要求 B1/B2/B3/B4 新增用例标题含对应编号；已改 §5.2 |
| P0 | index.md:127-131（§3.1 方案 A） | `改动面：web 新增 1 页 + 3 文件小改（路由、侧栏菜单、样式复用）` | 仓库事实 `app-shell.tsx:9` `NAV_ICONS: Record<NavGroup, string>` 穷举四组；`check.mjs:11` 跑 typecheck | 漏掉 `app-shell.tsx` 的 `NAV_ICONS` / `SHELL_PAGES`，加 `settings` 后 typecheck 必红 | 把 `app-shell.tsx` 列入 §3.1 与 B3 改动面，V-1 增 `nav.settings` 断言；已改 §3.1、§4 B3、V-1 |
| P0 | index.md:176-177（§3.3 第 4 步） | `新增 v3 步骤执行 \`ALTER TABLE crawl_result DROP COLUMN confidence\`` | 仓库事实 `db-repair.test.ts:43-63` 造 version=2 缺 crawl_* 表的库并断言 version 2；`crawler/test/db.test.ts:42` 断言 user_version=2；`migrate.ts:37` 修复 DDL 用含 confidence 的 `CRAWLER_V2` | v3 迁移会让缺表老库抛 `no such table`、修复路径把 confidence 列补回、既有测试全红且未列批次 | v3 步骤先查 `PRAGMA table_info` 缺表/缺列跳过；`migrate.ts` 修复 DDL 改 v3 形态；既有断言更新并新增 `crawler-db-v3.test.ts`；已改 §3.3 第 4/7 步、§4 B2、V-8 |
| P0 | index.md:159（§3.2 PUT 行） | `\`apiKey\` 出现时必须为非空字符串，空串忽略` | 同一句自相矛盾；页面文案「已配置，留空保持不变」 | 空串是 400 还是忽略未定义，实现与测试会互判失败 | 写死：`apiKey` 省略 / 空串 / 纯空白 → 不改 Key；非字符串 → 400；V-4 增空串不覆盖断言；已改 §3.2、V-4 |
| P0 | index.md:127-128（§3.1 方案 A） | `改目录复用系统目录选择器 + \`POST /api/config/resource-root\`，前置 confirm 文案按 Begin 3.1（停同步与抓取、不迁移、不删除旧目录）` | Begin `settings/index.md:54-57` 要求先停同步与抓取、成功后启动扫描；`routes/config.ts:45-62` 只校验并 updateSettings；`main/index.ts:159` watcher 捕获旧根 | 只写 confirm 文案，没有停抓取 / 停旧 watcher / 新根扫描与重启 watcher 的承接步骤，行为未定义 | §3.1 补切换序列：暂停抓取 `POST /api/crawler/jobs/pause-all` → `POST /api/config/resource-root` → `onConfigChanged(kind:'root')` 停旧 `Watcher.stop()` → 新根 scan/bind/shards/probe → 重启 watcher；同步路由每次读 `getResourceRoot()`；增 `test/settings-root.test.ts`；已改 §3.1、§4 B3、V-2 |
| P0 | index.md:23（§0 Q-8） | `\`conflicts\` 只由字段差异（如导演列表不同）与目标缺失 / 分片失败产生` | 仓库事实 `merge.ts:185` 目标缺失 throw、`:273-278` 返回 `{ ok:false, reverted }`，`MergeFailure` 无 conflicts 字段；`:205-215` 仅导演差异 push conflicts | Q-8 推荐口径与现有代码相反，照此写 B2 测试必失败 | 改为：`conflicts` 只由字段差异触发；目标缺失 / 分片失败整批 `ok:false` + `reverted`；已改 §0 Q-8、§3.3 第 5 步、V-9、§7 |
| P0 | index.md:188（§4 B0） | `Begin \`ui/pc/pages/crawler/index.md\`、\`types/pc/index.md\`、\`types/pc/pages.md\` 删改置信度条款；P5 \`index.md\` 加被本 PRD 修订指向` | Begin 其他置信度出处：`crawler/preview.html:408/544/625`、`servcies/pc/crawler/index.md:173/264/380`、`data-source.md:26/70`、`servcies/pc/library/index.md:112`、`ui/pc/index.html:159`、P5 `spec.md:167-171/243/268`；V-10 只扫一个文件且依赖仓外 `scs doc tree` | B0 文档范围漏项；V-10 机判覆盖不到残留且 `scs doc tree` 在仓内无脚本 / 输出出处 | B0 补全清单（历史 P5 两份文件只加「被本 PRD 修订」指向），V-10 改为仓内 `Test-Path` + 多文件 `Select-String` `.Count` 判据；已改 §3.3 第 7 步、§4 B0、V-10 |
| P0 | index.md:219（V-4） | `\`Select-String -Path apps\pc\src\main\config\deepseek.ts -Pattern 'sk-'\` → 0 命中` | PowerShell 同一会话 `cd apps\pc` 后根相对路径失效；且扫实现模块证明不了「测试密钥不进产物」 | 命令路径失效且验证对象错位 | 删该 `sk-` 扫描，改为测试断言写盘文件不含明文测试 Key；模块路径固定 `config/deepseek.ts`；已改 §3.2、V-4 |
| P0 | index.md:202 / 218（§5.1 #3、V-3） | `\| 3 \| 抓取与字幕… \| V-3 \| B3 + B1 \|` 与 `\`cd apps\pc; node --test test/crawler-confirm.test.ts test/routes.test.ts\` → \`# fail 0\`（含 \`DELETE /api/crawler/subtitle-token\` 用例）` | §4 B1 未承接 DELETE 接口与 `test/routes.test.ts` 用例，B3 出口只跑 vitest | 新增 DELETE 接口与单测无批次承接，§5.1 批次与 §4 矛盾 | B1 内容与出口加入 DELETE 接口 + `test/routes.test.ts` 用例；§5.1 #3 批次改为 B1 + B3；V-3 命令改为 `node --test test/routes.test.ts`；已改 §3.2 备注、§4 B1、§5.1、V-3 |
| P0 | index.md:17-24（§0 Q-2/Q-5/Q-6/Q-9） | `用户确认「只做三组」（2026-12-25）` / `用户选择「GET /models 验连通（推荐）」（2026-12-25）` / `用户选择「前后端置信度一并移除」（2026-12-25）` / `用户要求 token 也要进设置页` | 来源栏只录两段用户原话，无这些表述，已裁缺可核出处 | 已裁项的用户确认无出处，存在把未裁写成已裁风险 | 来源栏与 §0 备注补「会话内用户确认（2026-12-25，选项答复）」原句（目录 ~/.Keeper、只做三组含伪射手网 token、GET /models、前后端置信度一并移除）；已改头部来源、§0 |
| P0 | index.md:274-276（§7 遗留 2、3） | `——待用户签字。` | §7 遗留项须写清谁解何时解 | Q-8、Q-9 缺解结时机 | 两条补「进 `designing-testcase-first` 前定」；已改 §7 |
| P0 | index.md:173-177（§3.3 第 1、5 步） | `\`matchPending\` 的 UPDATE 只写 \`match_status / matched_ip_id\`` / `\`apps/pc/src/main/server/routes/crawler.ts:259\` 转发结果去掉 confidence` | 仓库事实 `match.ts:115` SELECT confidence、`:123` 回退 `row.confidence`；`routes/crawler.ts:51` `SidecarResultRow.confidence`；V-7/V-9 要求源码 0 命中 | 改动清单漏 SELECT 与 PC 类型字段，v3 删列后 SELECT 直接报错，V-7/V-9 0 命中必挂 | §3.3 第 1 步补 SELECT / UPDATE 两列三参；第 5 步补 `SidecarResultRow.confidence`（:51）；§1.5 基线补 :51；已改 |
| P0 | index.md:22-23 / 219-221（Q-7/Q-8 与 V-7/V-9） | `**待裁**：A（推荐）` 与 V-7 `仅标题同 → \`pending\`` | 验收冻结了未签字裁定；若选 B/C 需整套返写 | Q-7/Q-8 未签字却已在 V-7/V-9 与 B2 写死推荐 A 口径 | §0 备注、§3.3 第 1/5 步、§4 B2、V-7/V-9、§7 均标注「按推荐 A 暂写，开工前需签字；改选需同步改写」；已改 |
| P2 | index.md:71（§1.4） | `全仓 Grep \`deepseek\` 只命中 ip-model-alignment PRD 的 2 个文件` | 复跑含本 PRD 自身共 3 个文件 | 计数差 1 | 已改「除本 PRD 自身外只命中 …2 个文件」 |
| P2 | index.md:39（§1.1） | `已设置时工具栏只有一行纯文本` | overview 工具栏同时有刷新按钮 | 措辞与页面不符 | 已改「只有资源目录只读文本与「刷新」按钮，无修改目录入口」并补 `:411-416` 引用 |
| P2 | index.md:174-175（§3.3 第 2/3 步） | `的 \`ResultVM\` 去 \`confidence\`` / `INSERT 去掉 \`confidence\` 列与参数` | results.ts 的类型是 `ResultRow` + `toResultVM`；scheduler 的 confidence 值是字面量 `NULL` 不在占位参数 | 类型名错、参数描述不准 | 已改为 `ResultRow` + `toResultVM`；INSERT 去列与 `NULL` 字面量、占位符数量不变 |

## 未闭合项

- 无

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 2 轮复核：第 1 轮 17 张卡（P1 10 + P2 7）17/17 闭合，结论 PASS（P0=0 P1=0 P2=0） |
| reviewer-audit | 无未闭合 P0/P1 | 第 2 轮复核：第 1 轮 14 张卡（P1 5 + P2 9）14/14 闭合，结论 PASS（P0=0 P1=0 P2=0） |
| reviewer-actuary | 无未闭合 P0/P1 | 第 2 轮复核：第 1 轮 9 张卡（P1 3 + P2 6）9/9 闭合，结论 PASS（P0=0 P1=0 P2=0） |

## 残余 P2

- 无
