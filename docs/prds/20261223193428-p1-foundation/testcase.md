# P1 工程骨架与共享契约 — 测试用例（testcase）

> **设计档**：全量
> **N=3**：每个功能点（F-P1-01..08）至少派生 3 条用例，按「正例 / 负例（失败面）/ 边界」三向展开；F 级分布见 §5 覆盖账。
> **编写者**：senior-sdet
> **独立性声明**：本席未参与 P1 PRD 起草，独立依 `docs/prds/20261223193428-p1-foundation/index.md` 逐条折用例；本文件只记录测试设计与判据，不改 PRD、不裁决 PRD 内部分歧。
> **被测件**：仓库 `d:\Seed\video-keeper`，P1 骨架（`apps/pc`、`apps/crawler`、`packages/{protocol,tokens,tsconfig}`、`tools/{gen,dev}`）
> **依据件**：`docs/prds/20261223193428-p1-foundation/index.md`（已定稿）；口径补充只读参考 `docs/prds/20261220220000_Begin/ui/pc/shell/index.md`
> **执行环境**：Windows 10/11 + PowerShell 5；Node 24.22.2；pnpm 12.6.0；Electron 钉 44.4.5；数据根 `%USERPROFILE%\.video-keeper\`；health 端口 7311

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| `pnpm dev` | 「启动桌面壳（含主进程 Fastify 服务）唯一入口」的约定名 | PRD §4/§5 未固定脚本名；实现若用别的名字，按同义入口替换，判据不变。这是命名约定，不是新增接口 |
| `pnpm check` / `pnpm gen` / `pnpm clean` | 来自 PRD F-P1-01「monorepo 与统一脚本（`check` / `gen` / `clean`）」 | 三个脚本名是 PRD 原文列出的 |
| `/api/health`、`7311` | PRD §5.2 V-5 原文 | 本文件不新增路径与端口 |
| 三组 preload 能力 | 文件选择、窗口/托盘、通知（PRD §5.1 F-P1-07 括号内三组） | `pickRecipeFile` 是 V-7 原文出现的成员名 |
| 判据来源标注 | 每条用例标「直引」或「派生」 | 直引 = PRD 明文可机判；派生 = PRD 未明写细节，由本席按 PRD 意图补的可机判形态，供开发确认 |
| 用例 ID | 每条需要自动化的用例，要求对应测试名内包含该 TC ID | 让「是否真跑了」可机判（`pnpm -r test` 输出检索 TC ID） |
| 术语 | 见附录 A | 中文解释非空 |

---

## 1 R 表（需求点 → PRD 依据锚）

| R 编号 | 需求点 | PRD 依据锚（F + V + 小节） |
|---|---|---|
| R-01 | monorepo + pnpm workspaces 骨架落成，Android 不进 workspace | F-P1-01；V-1；§1.2 上游已定口径「仓库形态」；§4 B0；§7 已裁结论「仓库形态」；§3.2 方案 B |
| R-02 | 根脚本 `check` / `gen` / `clean` 齐备且可执行 | F-P1-01；V-9；§5.1 F-P1-01 行；§2 目标 1 |
| R-03 | 全仓类型检查通过（门禁有判别力，不是空跑） | F-P1-01；V-1；§4 B0 出口判据 |
| R-04 | `protocol` 是错误码与协议版本的唯一源 | F-P1-02；V-2；§5.1 F-P1-02 行；§6 风险「契约生成器过早复杂化」 |
| R-05 | `tokens` 是唯一视觉源，产出 CSS 变量与 `Tokens.kt` | F-P1-03；V-2；§1.2「`tokens` 是唯一视觉源」；§2 目标 5 |
| R-06 | `pnpm gen` 在 TS 与 Kotlin 两侧产出错误码枚举与设计令牌常量 | F-P1-02、F-P1-03；V-2；§2 目标 5 |
| R-07 | `pnpm gen` 幂等：重复执行无 diff；生成物被手改后能被重生成复原 | F-P1-02、F-P1-03；V-2；§2 目标 5；§4 B1 出口判据 |
| R-08 | 生成范围只含 errors 与 tokens；DTO 与 Room 实体手写、不被生成器覆盖 | Q-4（§0 已裁）；§6 风险表第 1 行；§7 已裁结论 Q-4 |
| R-09 | 空数据目录首次启动建出四库空 schema | F-P1-04；V-3；Q-2（§0 已裁）；§2 目标 2 |
| R-10 | 四库齐全（`user.db` / `sync.db` / `library.db` / `crawler.db`），无第五个库文件 | F-P1-04；V-3；Q-2；§1.2「数据根」「四库分文件」；§2 非目标「不做业务表」 |
| R-11 | 四库 `PRAGMA user_version` 有值且可读 | F-P1-04；V-3；§5.1 F-P1-04 行 |
| R-12 | 迁移可重复执行：连续启动两次 exit 0 且表数量不变 | F-P1-04；V-4；§2 目标 2；§4 B2 出口判据 |
| R-13 | 数据根固定 `%USERPROFILE%\.video-keeper\`，四库分文件 | F-P1-04；V-3；§1.2「数据根」；§2 目标 2 |
| R-14 | 主进程内 Fastify 起在 7311，端口冲突可有观察记录 | F-P1-05；V-5；§1.2「独立进程」（只有爬虫独立）；§5.2 V-5 |
| R-15 | `GET /api/health` 返回 `{"ok":true}` | F-P1-05；V-5；§2 目标 3；§4 B2 出口判据 |
| R-16 | 日志落盘到 `%USERPROFILE%\.video-keeper\logs\` | F-P1-06；V-6；Q-5（§0 已裁）；§7 已裁结论 Q-5 |
| R-17 | 日志不含明文密钥（`token=` 0 命中） | F-P1-06；V-6；§5.2 V-6；§3.2「日志字段与脱敏」指针 |
| R-18 | preload 只暴露三组能力，不多暴露 Node 原生句柄 | F-P1-07；V-7；§5.1 F-P1-07 行 |
| R-19 | preload 异常不外抛：非法入参返回 `null` | F-P1-07；V-7；§5.2 V-7 |
| R-20 | 点窗口 X 收进托盘，窗口隐藏、进程存活 | F-P1-08；V-8；Q-3（§0 已裁）；§2 目标 4；§4 B3 出口判据 |
| R-21 | 托盘右键「退出」是唯一真退出入口，进程消失且 exit 0 | F-P1-08；V-8；§2 目标 4；§4 B3 出口判据 |
| R-22 | 无托盘时点 X 直接退出 | F-P1-08；§2 目标 4；Q-3（§0 已裁） |
| R-23 | `pnpm check` 一条命令依次跑 typecheck → test → gen diff，末行通过 | F-P1-01；V-9；§2 目标 1；§5.2 V-9 |
| R-24 | P1 不产安装包，只留 electron-builder 配置 | Q-1（§0 已裁）；§2 非目标第 2 条；§7 已裁结论 Q-1 |

---

## 2 V 覆盖表（验收项 → 折成的 R）

| V | 折成的 R |
|---|---|
| V-1 | R-01、R-03 |
| V-2 | R-04、R-05、R-06、R-07、R-08 |
| V-3 | R-09、R-10、R-11、R-13 |
| V-4 | R-12 |
| V-5 | R-14、R-15 |
| V-6 | R-16、R-17 |
| V-7 | R-18、R-19 |
| V-8 | R-20、R-21、R-22 |
| V-9 | R-02、R-23 |

---

## 3 用例总览

| TC | R | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|
| TC-B0-01 | R-01 | B0 | 正例 | 直引 |
| TC-B0-02 | R-02 | B0 | 正例 | 直引 |
| TC-B0-03 | R-03 | B0 | 正例 | 直引 |
| TC-B0-04 | R-23 | B0 | 正例 | 直引 |
| TC-B0-05 | R-03 | B0 | 负例 | 派生 |
| TC-B0-06 | R-24 | B0 | 边界 | 直引 |
| TC-B0-07 | R-02 | B0 | 边界 | 派生 |
| TC-B1-01 | R-04、R-06 | B1 | 正例 | 直引 |
| TC-B1-02 | R-05、R-06 | B1 | 正例 | 直引 |
| TC-B1-03 | R-07 | B1 | 正例 | 直引 |
| TC-B1-04 | R-07 | B1 | 边界 | 派生 |
| TC-B1-05 | R-07、R-23 | B1 | 负例 | 直引 |
| TC-B1-06 | R-06、R-23 | B1 | 负例 | 派生 |
| TC-B1-07 | R-08 | B1 | 边界 | 直引 |
| TC-B1-08 | R-08 | B1 | 边界 | 派生 |
| TC-B2-01 | R-09、R-10、R-13 | B2 | 正例 | 直引 |
| TC-B2-02 | R-11 | B2 | 正例 | 直引 |
| TC-B2-03 | R-12 | B2 | 正例 | 直引 |
| TC-B2-04 | R-14、R-15 | B2 | 正例 | 直引 |
| TC-B2-05 | R-16 | B2 | 正例 | 直引 |
| TC-B2-06 | R-17 | B2 | 正例 | 直引 |
| TC-B2-07 | R-17 | B2 | 负例 | 派生 |
| TC-B2-08 | R-11、R-12 | B2 | 负例 | 派生 |
| TC-B2-09 | R-09、R-12 | B2 | 负例 | 派生 |
| TC-B2-10 | R-14 | B2 | 负例 | 派生 |
| TC-B2-11 | R-13 | B2 | 负例 | 派生 |
| TC-B2-12 | R-10 | B2 | 边界 | 派生 |
| TC-B2-13 | R-16 | B2 | 边界 | 派生 |
| TC-B2-14 | R-15 | B2 | 边界 | 派生 |
| TC-B3-01 | R-18 | B3 | 正例 | 直引 |
| TC-B3-02 | R-19 | B3 | 正例 | 直引 |
| TC-B3-03 | R-19 | B3 | 负例 | 派生 |
| TC-B3-04 | R-18 | B3 | 负例 | 派生 |
| TC-B3-05 | R-20 | B3 | 正例 | 直引 |
| TC-B3-06 | R-21 | B3 | 正例 | 直引 |
| TC-B3-07 | R-22 | B3 | 负例 | 派生 |
| TC-B3-08 | R-23 | B3 | 正例 | 直引 |
| TC-B3-09 | R-20 | B3 | 边界 | 派生 |
| TC-B3-10 | R-21 | B3 | 边界 | 派生 |

---

## 4 用例明细

### TC-B0-01 骨架目录与 workspace 清单

- 覆盖：R-01
- 批次：B0
- 类型：正例
- 判据来源：直引（PRD §适用范围目录清单；§4 B0；§7「Android 不进 workspace」）
- 前置：仓库根 `d:\Seed\video-keeper`；已执行 `pnpm install` 且 exit 0；无未提交改动（`git status --porcelain` 为空）。
- 步骤：
  1. `Get-Content .\pnpm-workspace.yaml`
  2. `@('apps\pc','apps\crawler','packages\protocol','packages\tokens','packages\tsconfig','tools\gen','tools\dev') | ForEach-Object { "$_ = $(Test-Path $_)" }`
  3. `Select-String -Path .\pnpm-workspace.yaml -Pattern 'android' -SimpleMatch`
- 预期：workspace 文件存在且列出 apps/packages/tools 三类；7 个目录全部存在；workspace 清单不含 android。
- 判据：
  - 步骤 1 输出非空，且 `Select-String -Path .\pnpm-workspace.yaml -Pattern 'apps','packages','tools'` 每组命中 ≥ 1
  - 步骤 2 输出 7 行全部以 `= True` 结尾
  - 步骤 3 命中数 = 0

### TC-B0-02 根脚本 check / gen / clean 齐备

- 覆盖：R-02
- 批次：B0
- 类型：正例
- 判据来源：直引（F-P1-01 脚本名；§2 目标 1）
- 前置：TC-B0-01 通过；根 `package.json` 存在。
- 步骤：
  1. `node -e "const s=require('./package.json').scripts;console.log(JSON.stringify(['check','gen','clean'].filter(k=>!(k in s))))"`
  2. `pnpm -r exec node -e "console.log(process.cwd())"`
- 预期：缺失脚本列表为空数组；`pnpm -r exec` 能在每个 workspace 包内执行。
- 判据：
  - 步骤 1 stdout 严格等于 `[]`，`$LASTEXITCODE` = 0
  - 步骤 2 `$LASTEXITCODE` = 0

### TC-B0-03 全仓类型检查通过

- 覆盖：R-03
- 批次：B0
- 类型：正例
- 判据来源：直引（V-1「`pnpm -r typecheck` → exit 0」）
- 前置：TC-B0-02 通过。
- 步骤：
  1. `pnpm -r typecheck; $LASTEXITCODE`
  2. `pnpm -r typecheck 2>&1 | Select-String 'error TS'`
- 预期：exit 0；无 TS 错误行。
- 判据：
  - 步骤 1 末行 = `0`
  - 步骤 2 命中数 = 0

### TC-B0-04 `pnpm check` 在 B0 阶段可跑完

- 覆盖：R-23
- 批次：B0
- 类型：正例
- 判据来源：直引（§2 目标 1；V-9 的阶段组成）
- 前置：TC-B0-03 通过。
- 步骤：
  1. `pnpm check; $LASTEXITCODE`
  2. `pnpm check 2>&1 | Select-String 'ERR_PNPM_NO_SCRIPT'`
- 预期：B0 阶段 test / gen 可空跑，但不得因脚本缺失而失败；exit 0。
- 判据：
  - 步骤 1 末行 = `0`
  - 步骤 2 命中数 = 0

### TC-B0-05 类型检查门禁有判别力（注入错误必红）

- 覆盖：R-03
- 批次：B0
- 类型：负例
- 判据来源：派生（PRD 只要求「通过」，本席补「能红」以防空跑门禁）
- 前置：TC-B0-03 通过；`packages/tsconfig` 已被任一包引用。
- 步骤：
  1. 新建 `packages\protocol\src\__probe_bad.ts`，内容一行：`const n: number = "x";`
  2. `pnpm -r typecheck; $LASTEXITCODE`
  3. `pnpm -r typecheck 2>&1 | Select-String '__probe_bad.ts'`
  4. 删除 `packages\protocol\src\__probe_bad.ts`
  5. `pnpm -r typecheck; $LASTEXITCODE`
- 预期：注入错误后必红且指出该文件；删除后恢复绿。
- 判据：
  - 步骤 2 末行 ≠ `0`
  - 步骤 3 命中数 ≥ 1，且 `Select-String 'TS2322'` 命中数 ≥ 1
  - 步骤 5 末行 = `0`

### TC-B0-06 P1 不产安装包

- 覆盖：R-24
- 批次：B0
- 类型：边界
- 判据来源：直引（Q-1「只留 electron-builder 配置，P1 不产安装包」；§2 非目标第 2 条）
- 前置：TC-B0-04 通过（含跑过一次 `pnpm check`）。
- 步骤：
  1. `pnpm check; $LASTEXITCODE`
  2. `Get-ChildItem -Path . -Recurse -File | Where-Object { $_.FullName -notmatch '\\node_modules\\' -and $_.Extension -in '.exe','.msi','.msix','.appx' } | Select-Object -ExpandProperty FullName`
- 预期：跑完门禁后仓库内仍无安装包类产物。
- 判据：
  - 步骤 1 末行 = `0`
  - 步骤 2 输出行数 = 0

### TC-B0-07 `pnpm clean` 不删受控文件

- 覆盖：R-02
- 批次：B0
- 类型：边界
- 判据来源：派生（PRD 只列脚本名，本席补「clean 不得伤及 tracked 文件」）
- 前置：TC-B0-04 通过；工作区干净。
- 步骤：
  1. `git status --porcelain`
  2. `pnpm clean; $LASTEXITCODE`
  3. `git status --porcelain | Select-String '^ D '`
- 预期：clean 只清构建产物，不删受版本控制文件。
- 判据：
  - 步骤 1 输出为空
  - 步骤 2 末行 = `0`
  - 步骤 3 命中数 = 0

### TC-B1-01 `protocol` 为唯一源且产出 TS 侧

- 覆盖：R-04、R-06
- 批次：B1
- 类型：正例
- 判据来源：直引（F-P1-02；§2 目标 5「TS 与 Kotlin 两侧」）
- 前置：B0 全绿；工作区干净。
- 步骤：
  1. `(Get-ChildItem .\packages\protocol -Recurse -Filter *.ts).Count`
  2. `pnpm gen; $LASTEXITCODE`
  3. `git status --porcelain`
  4. `pnpm gen 2>&1 | Select-String 'error'`
- 预期：协议包有 TS 源；gen 成功且生成后无未跟踪/已改动文件；无报错。
- 判据：
  - 步骤 1 输出 ≥ 1
  - 步骤 2 末行 = `0`
  - 步骤 3 输出行数 = 0
  - 步骤 4 命中数 = 0

### TC-B1-02 `tokens` 产出 CSS 变量与 `Tokens.kt`

- 覆盖：R-05、R-06
- 批次：B1
- 类型：正例
- 判据来源：直引（F-P1-03「设计令牌 → CSS 变量与 `Tokens.kt`」；§1.2「tokens 是唯一视觉源」）
- 前置：TC-B1-01 通过。
- 步骤：
  1. `pnpm gen; $LASTEXITCODE`
  2. `Select-String -Path (Get-ChildItem .\packages\tokens -Recurse -Filter *.css).FullName -Pattern '--'`
  3. `Get-ChildItem -Path . -Recurse -Filter 'Tokens.kt' | Where-Object { $_.FullName -notmatch '\\node_modules\\' } | Select-Object -ExpandProperty FullName`
- 预期：CSS 侧出现自定义属性变量；Kotlin 侧存在 `Tokens.kt`；两者均由 gen 产出（因此 gen 后 `git status --porcelain` 为空）。
- 判据：
  - 步骤 1 末行 = `0`
  - 步骤 2 命中数 ≥ 1
  - 步骤 3 输出行数 ≥ 1，且该文件出现在 `git ls-files` 结果中（`git ls-files | Select-String 'Tokens.kt'` 命中数 ≥ 1）

### TC-B1-03 `pnpm gen` 幂等（V-2 原判据）

- 覆盖：R-07
- 批次：B1
- 类型：正例
- 判据来源：直引（V-2「`pnpm gen && git diff --exit-code` → exit 0」；§2 目标 5「重复执行无 diff」）
- 前置：TC-B1-02 通过；工作区干净。
- 步骤：
  1. `pnpm gen; $LASTEXITCODE`
  2. `pnpm gen; $LASTEXITCODE`
  3. `git diff --exit-code; $LASTEXITCODE`
  4. `git status --porcelain`
- 预期：两次 gen 均成功；第二次不产生任何差异。
- 判据：
  - 步骤 1、2 末行均为 `0`
  - 步骤 3 末行 = `0`
  - 步骤 4 输出行数 = 0

### TC-B1-04 生成物被手改后重生成复原

- 覆盖：R-07
- 批次：B1
- 类型：边界
- 判据来源：派生（V-2 只说「无手改残留」，本席补「手改能被清除」）
- 前置：TC-B1-03 通过；记下 `Tokens.kt` 路径。
- 步骤：
  1. 在 `Tokens.kt` 末尾追加一行 `// handedit-probe`
  2. `pnpm gen; $LASTEXITCODE`
  3. `Select-String -Path <Tokens.kt 路径> -Pattern 'handedit-probe' -SimpleMatch`
  4. `git diff --exit-code; $LASTEXITCODE`
- 预期：重生成把手工改动覆盖掉，回到干净状态。
- 判据：
  - 步骤 2 末行 = `0`
  - 步骤 3 命中数 = 0
  - 步骤 4 末行 = `0`

### TC-B1-05 生成物手改未重生成时门禁必红

- 覆盖：R-07、R-23
- 批次：B1
- 类型：负例
- 判据来源：直引（V-2 的比对意图；V-9 的 gen diff 阶段）
- 前置：TC-B1-03 通过；工作区干净。
- 步骤：
  1. 在 `Tokens.kt` 末尾追加一行 `// handedit-probe`
  2. `git diff --exit-code; $LASTEXITCODE`
  3. `pnpm check; $LASTEXITCODE`
  4. `pnpm gen; $LASTEXITCODE`（复原）
- 预期：手改残留必须被 diff 与门禁同时拦住。
- 判据：
  - 步骤 2 末行 ≠ `0`
  - 步骤 3 末行 ≠ `0`，且输出含 diff 失败信息（`Select-String 'diff'` 命中数 ≥ 1）
  - 步骤 4 末行 = `0`

### TC-B1-06 只改源不重生成时门禁必红

- 覆盖：R-06、R-23
- 批次：B1
- 类型：负例
- 判据来源：派生（PRD 要求「生成物与源一致」，此处验反向路径）
- 前置：TC-B1-03 通过；工作区干净。
- 步骤：
  1. 在 `packages\tokens` 的令牌源文件中改动一个已存在的值（如颜色或字号），不跑 gen
  2. `pnpm check; $LASTEXITCODE`
  3. `git diff --exit-code; $LASTEXITCODE`
  4. `pnpm gen; $LASTEXITCODE` 后 `git status --porcelain`（复原）
- 预期：生成物落后于源时门禁失败，而不是「绿着留旧产物」。
- 判据：
  - 步骤 2 末行 ≠ `0`
  - 步骤 3 末行 ≠ `0`
  - 步骤 4 后 `git status --porcelain` 输出行数 = 0

### TC-B1-07 手写 DTO 不被生成器覆盖

- 覆盖：R-08
- 批次：B1
- 类型：边界
- 判据来源：直引（Q-4「只生成 errors 与 tokens；DTO 与 Room 实体手写」）
- 前置：TC-B1-03 通过。
- 步骤：
  1. 新建 `packages\protocol\src\__handwritten_dto.ts`，内容 `export interface ProbeDto { id: string }`
  2. `(Get-FileHash .\packages\protocol\src\__handwritten_dto.ts -Algorithm SHA256).Hash`
  3. `pnpm gen; $LASTEXITCODE`
  4. 再取一次 SHA256
  5. 删除该文件
- 预期：手写文件既不被删除也不被改写。
- 判据：
  - 步骤 3 末行 = `0`
  - 步骤 2 与步骤 4 的哈希字符串相同
  - 步骤 3 后 `Test-Path` 该文件仍为 `True`

### TC-B1-08 生成范围只含 errors 与 tokens

- 覆盖：R-08
- 批次：B1
- 类型：边界
- 判据来源：派生（Q-4 限定范围；以 Kotlin 产物件数守恒为机判形态）
- 前置：TC-B1-01、TC-B1-02 通过；工作区干净。
- 步骤：
  1. `pnpm gen; $LASTEXITCODE`
  2. `Get-ChildItem .\packages -Recurse -Filter *.kt | Where-Object { $_.FullName -notmatch '\\node_modules\\' } | Select-Object -ExpandProperty FullName`
- 预期：Kotlin 侧只有「错误码枚举」与「令牌常量」两类产物（PRD §2 目标 5 的两类），出现第三类即超出 Q-4 范围。
- 判据：
  - 步骤 1 末行 = `0`
  - 步骤 2 输出行数 = 2；若 > 2，需列出文件名并判定为超范围（本席记问题项，交 PRD 侧确认，不在本席裁决）

### TC-B2-01 空数据目录首次启动建出四库

- 覆盖：R-09、R-10、R-13
- 批次：B2
- 类型：正例
- 判据来源：直引（§2 目标 2；V-3；Q-2「四库全建」；§1.2 数据根）
- 前置：B1 全绿；无运行中实例；`%USERPROFILE%\.video-keeper` 若存在先整体删除并确认 `Test-Path` 为 `False`。
- 步骤：
  1. `Remove-Item "$env:USERPROFILE\.video-keeper" -Recurse -Force -ErrorAction SilentlyContinue`
  2. `Test-Path "$env:USERPROFILE\.video-keeper"`
  3. `pnpm dev`，等待窗口出现后按 R-21 的方式退出（或等 20 秒后托盘退出），记录 exit code
  4. `@('user.db','sync.db','library.db','crawler.db') | ForEach-Object { "$_ = $(Test-Path "$env:USERPROFILE\.video-keeper\$_")" }`
  5. `(Get-ChildItem "$env:USERPROFILE\.video-keeper" -Filter *.db -File).Count`
- 预期：空目录首启后四库齐建，且只有这四个库文件。
- 判据：
  - 步骤 2 输出 `False`
  - 步骤 3 exit code = `0`
  - 步骤 4 四行全部以 `= True` 结尾
  - 步骤 5 输出 = `4`

### TC-B2-02 四库 `user_version` 可读

- 覆盖：R-11
- 批次：B2
- 类型：正例
- 判据来源：直引（V-3 的 `node -e` 取数命令；§5.1 F-P1-04「`schemaVersion`」）
- 前置：TC-B2-01 通过。
- 步骤：
  1. 对四个库分别执行：`node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare('PRAGMA user_version').get())"`（把 `user.db` 依次换成另三库名）
  2. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare('PRAGMA user_version').get().user_version)"`
- 预期：四次输出都含 `user_version` 键；值为 ≥ 1 的整数（PRD「有值」）。
- 判据：
  - 步骤 1 每次 `$LASTEXITCODE` = `0`，输出含 `user_version`
  - 步骤 2 stdout 可解析为整数且 ≥ 1

### TC-B2-03 迁移可重复执行（V-4 原判据）

- 覆盖：R-12
- 批次：B2
- 类型：正例
- 判据来源：直引（V-4「连续启动两次 → 两次 exit 0，库内无重复表」）
- 前置：TC-B2-01、TC-B2-02 通过。
- 步骤：
  1. 首次启动并退出，记录 exit code 与各库表数：`node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare(\"SELECT count(*) c FROM sqlite_master WHERE type='table'\").get().c)"`（四库各一次）
  2. 再次启动并退出，记录 exit code
  3. 再取一次四库表数
  4. 再取一次 `PRAGMA user_version`
- 预期：两次启动都成功，表数与版本号不随启动次数增长。
- 判据：
  - 两次启动 exit code 均为 `0`
  - 步骤 1 与步骤 3 每库表数相同（四个库逐一相等）
  - 步骤 4 每库 `user_version` 与 TC-B2-02 记录值相同

### TC-B2-04 health 返回 `{"ok":true}`

- 覆盖：R-14、R-15
- 批次：B2
- 类型：正例
- 判据来源：直引（V-5「`curl.exe -s http://127.0.0.1:7311/api/health` → 包含 `"ok":true`」；§2 目标 3）
- 前置：TC-B2-01 通过；`pnpm dev` 已起且窗口出现。
- 步骤：
  1. `curl.exe -s http://127.0.0.1:7311/api/health`
  2. `curl.exe -s -o NUL -w "%{http_code}" http://127.0.0.1:7311/api/health`
  3. `Get-NetTCPConnection -LocalPort 7311 -State Listen | Select-Object -ExpandProperty OwningProcess`
- 预期：返回体含 `"ok":true`；HTTP 200；监听进程是 Electron 主进程（`Get-Process -Id <pid>` 的 `ProcessName` 为 `electron`）。
- 判据：
  - 步骤 1 输出含 `"ok":true`
  - 步骤 2 输出 = `200`
  - 步骤 3 输出的 PID 在 `Get-Process -Id <pid>` 中 ProcessName = `electron`

### TC-B2-05 日志落盘

- 覆盖：R-16
- 批次：B2
- 类型：正例
- 判据来源：直引（V-6「`Get-ChildItem "$env:USERPROFILE\.video-keeper\logs"` → 至少 1 个文件」；Q-5）
- 前置：TC-B2-04 通过（应用已产生一次启动）。
- 步骤：
  1. `Test-Path "$env:USERPROFILE\.video-keeper\logs"`
  2. `(Get-ChildItem "$env:USERPROFILE\.video-keeper\logs" -File).Count`
  3. `Get-ChildItem "$env:USERPROFILE\.video-keeper\logs" -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1 | Select-Object -ExpandProperty Length`
- 预期：日志目录存在、至少 1 个文件、最新文件非空。
- 判据：
  - 步骤 1 输出 `True`
  - 步骤 2 输出 ≥ `1`
  - 步骤 3 输出 > `0`

### TC-B2-06 日志无 `token=` 明文

- 覆盖：R-17
- 批次：B2
- 类型：正例
- 判据来源：直引（V-6「日志检索 `token=` → 0 命中」）
- 前置：TC-B2-05 通过。
- 步骤：
  1. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'token=' -SimpleMatch`
  2. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'Bearer ' -SimpleMatch`
- 预期：日志里不出现 `token=` 形态，也不出现 Bearer 头原值。
- 判据：
  - 步骤 1 命中数 = `0`
  - 步骤 2 命中数 = `0`

### TC-B2-07 敏感字段进入 logger 后仍无明文

- 覆盖：R-17
- 批次：B2
- 类型：负例
- 判据来源：派生（V-6 只给检索判据；本席补「主动喂敏感字段」以防只在安静路径上不写密钥）
- 前置：TC-B2-05 通过；`logs` 目录可写。
- 步骤：
  1. 在 B2 交付的日志单测文件中新增用例，测试名含 `TC-B2-07`：向 logger 写一条含 `{ token: 'secret-probe-123', authorization: 'Bearer secret-probe-456' }` 的记录，输出指向临时日志文件
  2. `pnpm -r test; $LASTEXITCODE`
  3. `pnpm -r test 2>&1 | Select-String 'TC-B2-07'`
  4. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'secret-probe' -SimpleMatch`
- 预期：用例被执行且通过；磁盘日志文件中不存在探针明文。
- 判据：
  - 步骤 2 末行 = `0`
  - 步骤 3 命中数 ≥ `1`（证明该用例真的跑了）
  - 步骤 4 命中数 = `0`

### TC-B2-08 库文件被独占占用时不静默成功

- 覆盖：R-11、R-12
- 批次：B2
- 类型：负例
- 判据来源：派生（PRD 未写占用场景；本席要求「不静默成功 + 不损坏既有库」）
- 前置：TC-B2-03 通过；记录四库基线哈希与 `user_version`；无运行中实例。
- 步骤：
  1. `$h0 = (Get-FileHash "$env:USERPROFILE\.video-keeper\user.db" -Algorithm SHA256).Hash`
  2. `$lock = Start-Process node -ArgumentList '-e',"const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');d.exec('BEGIN EXCLUSIVE');setTimeout(()=>{},90000)" -PassThru`
  3. `Start-Sleep 3` 后 `Get-Process -Id $lock.Id`（确认占位进程存活）
  4. `pnpm dev`，等 20 秒，记录 exit code 与控制台输出
  5. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'ERROR','SQLITE_BUSY','locked'`
  6. 关闭占位进程：`Stop-Process -Id $lock.Id -Force`
  7. `$h1 = (Get-FileHash "$env:USERPROFILE\.video-keeper\user.db" -Algorithm SHA256).Hash`
- 预期：启动必须留下可观察失败（非 0 退出或错误日志），且不把已锁库写成半成品。
- 判据：
  - 步骤 4 exit code ≠ `0`，或步骤 5 命中数 ≥ `1`（二者至少一条成立；都不成立即判「静默成功」= 失败）
  - 步骤 7 的 `$h1` 与 `$h0` 相同（库内容未被破坏）
  - 步骤 6 之后 `pnpm dev` 可正常启动且 health 返回 `"ok":true`

### TC-B2-09 库文件只读时不静默成功

- 覆盖：R-09、R-12
- 批次：B2
- 类型：负例
- 判据来源：派生（同 TC-B2-08，换只读维度）
- 前置：TC-B2-03 通过；无运行中实例。
- 步骤：
  1. `attrib +R "$env:USERPROFILE\.video-keeper\user.db"`
  2. `pnpm dev`，等 20 秒，记录 exit code
  3. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'ERROR','readonly','SQLITE_READONLY'`
  4. `attrib -R "$env:USERPROFILE\.video-keeper\user.db"`
  5. `pnpm dev` 后 `curl.exe -s http://127.0.0.1:7311/api/health`
- 预期：只读时启动有可观察失败；复位后一切恢复。
- 判据：
  - 步骤 2 exit code ≠ `0`，或步骤 3 命中数 ≥ `1`
  - 步骤 4 后 `attrib` 查询不含 `R`（`(Get-ItemProperty "$env:USERPROFILE\.video-keeper\user.db").Attributes` 不含 `ReadOnly`）
  - 步骤 5 输出含 `"ok":true`

### TC-B2-10 health 端口被占时不假成功

- 覆盖：R-14
- 批次：B2
- 类型：负例
- 判据来源：派生（PRD 未写端口冲突；本席要求「不出现健康检查假通过」）
- 前置：TC-B2-04 通过；无运行中实例。
- 步骤：
  1. `$hold = Start-Process node -ArgumentList '-e',"require('net').createServer(s=>{s.end()}).listen(7311,'127.0.0.1');setTimeout(()=>{},90000)" -PassThru`
  2. `Start-Sleep 3; curl.exe -s -m 3 http://127.0.0.1:7311/api/health`
  3. `pnpm dev`，等 25 秒，记录 exit code
  4. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'EADDRINUSE','ERROR'`
  5. `Stop-Process -Id $hold.Id -Force`
  6. 重新 `pnpm dev` 后 `curl.exe -s http://127.0.0.1:7311/api/health`
- 预期：端口被占时应用要么退出非 0，要么在日志里明确记录绑定失败；不得让调用方看到 `"ok":true` 且以为是自己起的服务。
- 判据：
  - 步骤 2 输出不含 `"ok":true`
  - 步骤 3 exit code ≠ `0`，或步骤 4 命中数 ≥ `1`
  - 步骤 6 输出含 `"ok":true`（占位进程清理后恢复）

### TC-B2-11 数据根不可写时有可观察失败

- 覆盖：R-13
- 批次：B2
- 类型：负例
- 判据来源：派生（§1.2 数据根固定；不可写属失败面）
- 前置：TC-B2-01 通过；无运行中实例。
- 步骤：
  1. `icacls "$env:USERPROFILE\.video-keeper" /deny "$($env:USERNAME):(W)"`
  2. `pnpm dev`，等 20 秒，记录 exit code
  3. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'ERROR','EACCES','EPERM','denied'`
  4. `Get-ChildItem "$env:USERPROFILE\.video-keeper" -Filter *.db -File | Where-Object { $_.Length -eq 0 }`
  5. `icacls "$env:USERPROFILE\.video-keeper" /remove:d "$env:USERNAME"`
- 预期：写不进去时不能假装成功，且不留 0 字节库文件。
- 判据：
  - 步骤 2 exit code ≠ `0`，或步骤 3 命中数 ≥ `1`
  - 步骤 4 输出行数 = `0`
  - 步骤 5 执行后 `pnpm dev` 可正常启动

### TC-B2-12 缺一个库时启动只补建该库

- 覆盖：R-10
- 批次：B2
- 类型：边界
- 判据来源：派生（Q-2「四库全建」+ V-4「迁移可重复」的组合面）
- 前置：TC-B2-03 通过；记录 `user.db`、`library.db`、`crawler.db` 的 `user_version`。
- 步骤：
  1. `Remove-Item "$env:USERPROFILE\.video-keeper\sync.db" -Force`
  2. `Test-Path "$env:USERPROFILE\.video-keeper\sync.db"`
  3. `pnpm dev` 后退出，记录 exit code
  4. 复查四库存在性
  5. 复查另三库 `user_version`
  6. `(Get-ChildItem "$env:USERPROFILE\.video-keeper" -Filter *.db -File).Count`
- 预期：只补建缺失库，不动其它库的版本号，库总数回到 4。
- 判据：
  - 步骤 2 输出 `False`
  - 步骤 3 exit code = `0`
  - 步骤 4 四个库 `Test-Path` 全 `True`
  - 步骤 5 三库 `user_version` 与前置记录逐一相同
  - 步骤 6 输出 = `4`

### TC-B2-13 日志跨启动追加而非覆盖

- 覆盖：R-16
- 批次：B2
- 类型：边界
- 判据来源：派生（Q-5 只定落盘位置；本席要求启动不抹掉上一轮日志）
- 前置：TC-B2-05 通过。
- 步骤：
  1. `$f = Get-ChildItem "$env:USERPROFILE\.video-keeper\logs" -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1`
  2. 记录 `$f.FullName` 与 `(Get-Content $f.FullName).Count`
  3. 记录该文件首行文本片段
  4. `pnpm dev` 后退出
  5. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern '<步骤 3 的首行片段>' -SimpleMatch`
  6. `(Get-ChildItem "$env:USERPROFILE\.video-keeper\logs" -File).Count`
- 预期：上一轮日志内容仍可检索到，文件数不减少。
- 判据：
  - 步骤 5 命中数 ≥ `1`
  - 步骤 6 输出 ≥ 步骤 1 的文件数

### TC-B2-14 health 响应体不含敏感字段

- 覆盖：R-15
- 批次：B2
- 类型：边界
- 判据来源：派生（V-5 只要求含 `"ok":true`；本席加「不多吐」）
- 前置：TC-B2-04 通过。
- 步骤：
  1. `curl.exe -s http://127.0.0.1:7311/api/health`
  2. `curl.exe -s http://127.0.0.1:7311/api/health | Select-String 'USERPROFILE','token','C:\\','.video-keeper'`
- 预期：响应体只有健康语义字段，不泄露本地路径与凭据。
- 判据：
  - 步骤 1 输出含 `"ok":true`
  - 步骤 2 命中数 = `0`

### TC-B3-01 preload 只暴露三组能力

- 覆盖：R-18
- 批次：B3
- 类型：正例
- 判据来源：直引（V-7「渲染层 `Object.keys(window.keeper)` → 恰为约定三组」）
- 前置：B2 全绿；`pnpm dev` 已起；能开 DevTools Console（F12）。
- 步骤：
  1. Console 执行 `Object.keys(window.keeper)`
  2. Console 执行 `Object.keys(window.keeper).length`
  3. `Select-String -Path .\apps\pc\src\preload\*.ts -Pattern 'exposeInMainWorld'`
- 预期：键集合恰为三组（文件选择、窗口/托盘、通知），不多不少；preload 源里只调用一次 `exposeInMainWorld`。
- 判据：
  - 步骤 1 输出为三个键名，且与 F-P1-07 括号内三组语义一一对应
  - 步骤 2 输出 = `3`
  - 步骤 3 命中数 = `1`

### TC-B3-02 不存在的路径返回 `null` 而非异常

- 覆盖：R-19
- 批次：B3
- 类型：正例
- 判据来源：直引（V-7「对不存在的路径调用 `pickRecipeFile` → 返回 `null` 而非异常」）
- 前置：TC-B3-01 通过。
- 步骤：
  1. Console 执行 `await window.keeper.<文件选择组>.pickRecipeFile('Z:\\not-exist\\a.recipe')`
  2. 观察 Console 是否出现 `Uncaught`
- 预期：返回 `null`；不抛未捕获异常。
- 判据：
  - 步骤 1 输出 `null`
  - 步骤 2 无 `Uncaught`（Console 检索 `Uncaught` 命中数 = `0`）

### TC-B3-03 非法入参一律返回 `null`

- 覆盖：R-19
- 批次：B3
- 类型：负例
- 判据来源：派生（V-7 的「异常不外抛」推广到类型错误入参）
- 前置：TC-B3-02 通过。
- 步骤：
  1. `await window.keeper.<文件选择组>.pickRecipeFile(null)`
  2. `await window.keeper.<文件选择组>.pickRecipeFile(123)`
  3. `await window.keeper.<文件选择组>.pickRecipeFile()`
  4. `await window.keeper.<文件选择组>.pickRecipeFile({ path: 'x' })`
- 预期：四次都走「返回 null」路径，主进程不崩、渲染层不抛。
- 判据：
  - 四次输出均为 `null`
  - Console 无 `Uncaught`，`Get-Process electron` 仍命中（进程未崩）

### TC-B3-04 未暴露的 Node 能力取不到

- 覆盖：R-18
- 批次：B3
- 类型：负例
- 判据来源：派生（V-7「只暴露三组」的否定面）
- 前置：TC-B3-01 通过。
- 步骤：
  1. `typeof window.keeper.require`
  2. `typeof window.keeper.ipcRenderer`
  3. `typeof window.keeper.process`
  4. `typeof window.require`
- 预期：均为 `undefined`，且访问本身不抛异常。
- 判据：
  - 四行输出均为 `undefined`
  - Console 无 `Uncaught`

### TC-B3-05 点 X 后窗口隐藏且进程存活

- 覆盖：R-20
- 批次：B3
- 类型：正例
- 判据来源：直引（V-8「点 X 后 `Get-Process` 仍命中主进程」；§2 目标 4；Q-3）
- 前置：B2 全绿；用 `$p = Start-Process <启动命令> -PassThru` 起应用并记录 `$p.Id`。
- 步骤：
  1. 记录点 X 前 `$p.Id`
  2. 鼠标点击窗口右上角 X
  3. `Start-Sleep 3`
  4. `Get-Process -Id $p.Id -ErrorAction SilentlyContinue | Select-Object Id,ProcessName`
  5. `curl.exe -s http://127.0.0.1:7311/api/health`
  6. 检查托盘区是否存在图标（截图或 `Get-Process` 中 explorer 子窗口计数，人眼确认）
- 预期：窗口不可见但进程仍在，服务仍在跑，托盘图标仍在。
- 判据：
  - 步骤 4 输出非空（`$p.Id` 仍存在）
  - 步骤 5 输出含 `"ok":true`
  - 步骤 6 人眼确认托盘图标存在（记录截图路径）

### TC-B3-06 托盘退出是唯一真退出且 exit 0

- 覆盖：R-21
- 批次：B3
- 类型：正例
- 判据来源：直引（V-8「托盘退出后进程消失且 exit code 0」；§4 B3 出口判据）
- 前置：TC-B3-05 通过（应用处于收纳态，`$p` 为启动进程句柄）。
- 步骤：
  1. 右键托盘图标 → 点「退出」
  2. `Start-Sleep 5`
  3. `Get-Process -Id $p.Id -ErrorAction SilentlyContinue`
  4. `$p.WaitForExit(10000); $p.ExitCode`
  5. `Get-Process electron -ErrorAction SilentlyContinue | Measure-Object | Select-Object -ExpandProperty Count`
  6. `curl.exe -s -m 3 http://127.0.0.1:7311/api/health`
- 预期：进程消失、退出码 0、端口释放。
- 判据：
  - 步骤 3 无输出（进程已不存在）
  - 步骤 4 输出 = `0`
  - 步骤 5 输出 = `0`
  - 步骤 6 输出为空或连接失败（不含 `"ok":true`）

### TC-B3-07 无托盘时点 X 直接退出

- 覆盖：R-22
- 批次：B3
- 类型：负例
- 判据来源：派生（PRD §2 目标 4 只写行为；实现路径为单测桩，判据落在用例执行）
- 前置：TC-B3-05 通过；`apps/pc` 已有 main 侧单测。
- 步骤：
  1. 在 main 侧单测文件中新增用例，测试名含 `TC-B3-07`：桩使托盘创建返回 `null`（托盘不可用），触发主窗口 `close` 事件
  2. 用例内断言：`app.quit` 被调用 1 次、`window.hide` 未被调用
  3. `pnpm -r test; $LASTEXITCODE`
  4. `pnpm -r test 2>&1 | Select-String 'TC-B3-07'`
- 预期：托盘缺失时不进入收纳分支，直接走退出。
- 判据：
  - 步骤 3 末行 = `0`
  - 步骤 4 命中数 ≥ `1`
  - 若用例同时调用 `hide`，用例应失败（判据要求 `hide` 调用次数 = `0`）

### TC-B3-08 终验：`pnpm check` 三段跑完且末行通过（V-9）

- 覆盖：R-23
- 批次：B3
- 类型：正例
- 判据来源：直引（V-9「`pnpm check` → 末行通过（依次 typecheck → test → gen diff）」）
- 前置：B0–B3 全部用例已执行；工作区干净；无运行中实例。
- 步骤：
  1. `pnpm check 2>&1 | Tee-Object -FilePath $env:TEMP\p1-check.log; $LASTEXITCODE`
  2. `Get-Content $env:TEMP\p1-check.log | Select-String 'typecheck','test','gen'`
  3. `Get-Content $env:TEMP\p1-check.log | Select-Object -Last 1`
  4. `git status --porcelain`
- 预期：三段都真实跑到（不是跳过），末行是成功标记，跑完不弄脏工作区。
- 判据：
  - 步骤 1 末行 = `0`
  - 步骤 2 中 typecheck、test、gen 各命中 ≥ 1，且首次出现顺序为 typecheck → test → gen
  - 步骤 3 输出行不含 `ERR`、`failed`、`error`
  - 步骤 4 输出行数 = `0`

### TC-B3-09 收纳后窗口可恢复

- 覆盖：R-20
- 批次：B3
- 类型：边界
- 判据来源：派生（§2 目标 4 只写收纳；恢复面由本席补，需开发确认）
- 前置：TC-B3-05 通过（已收纳）。
- 步骤：
  1. 托盘图标单击（或双击，按实现）
  2. `Start-Sleep 2`
  3. `Get-Process -Id $p.Id -ErrorAction SilentlyContinue | Select-Object Id`
  4. `curl.exe -s http://127.0.0.1:7311/api/health`
- 预期：窗口回到前台，PID 不变，服务仍可用。
- 判据：
  - 窗口可见（人眼/截图记录，判据要求「窗口出现在前台且可交互」）
  - 步骤 3 输出 PID = 步骤 1 前的 `$p.Id`
  - 步骤 4 输出含 `"ok":true`

### TC-B3-10 先收纳再托盘退出仍 exit 0

- 覆盖：R-21
- 批次：B3
- 类型：边界
- 判据来源：派生（V-8 的顺序变体）
- 前置：重新用 `$p2 = Start-Process ... -PassThru` 起应用。
- 步骤：
  1. 点窗口 X 收纳
  2. `Start-Sleep 3`
  3. 托盘右键 → 退出
  4. `$p2.WaitForExit(10000); $p2.ExitCode`
  5. `Get-Process electron -ErrorAction SilentlyContinue | Measure-Object | Select-Object -ExpandProperty Count`
- 预期：退出不依赖窗口可见性，退出码仍为 0。
- 判据：
  - 步骤 4 输出 = `0`
  - 步骤 5 输出 = `0`
  - 退出后 `%USERPROFILE%\.video-keeper` 四库仍存在（`Test-Path` 四库全 `True`）

---

## 5 覆盖账

### 5.1 功能点 → 用例数（N=3 核对）

| F 编号 | 覆盖 TC | 正例 | 负例 | 边界 |
|---|---|---|---|---|
| F-P1-01 | TC-B0-01、TC-B0-02、TC-B0-03、TC-B0-04、TC-B0-05、TC-B0-07、TC-B3-08 | 5 | 1 | 1 |
| F-P1-02 | TC-B1-01、TC-B1-05、TC-B1-06、TC-B1-07、TC-B1-08 | 1 | 2 | 2 |
| F-P1-03 | TC-B1-02、TC-B1-03、TC-B1-04 | 2 | 0 | 1 |
| F-P1-04 | TC-B2-01、TC-B2-02、TC-B2-03、TC-B2-08、TC-B2-09、TC-B2-11、TC-B2-12 | 3 | 3 | 1 |
| F-P1-05 | TC-B2-04、TC-B2-10、TC-B2-14 | 1 | 1 | 1 |
| F-P1-06 | TC-B2-05、TC-B2-06、TC-B2-07、TC-B2-13 | 2 | 1 | 1 |
| F-P1-07 | TC-B3-01、TC-B3-02、TC-B3-03、TC-B3-04 | 2 | 2 | 0 |
| F-P1-08 | TC-B3-05、TC-B3-06、TC-B3-07、TC-B3-09、TC-B3-10 | 2 | 1 | 2 |

- 说明：F-P1-03 无独立负例，其失败面由共享用例 TC-B1-05（手改未重生成）、TC-B1-06（只改源不 gen）覆盖，故 F-P1-03 的负例记在 F-P1-02/F-P1-01 行内，不重复计数。
- 说明：F-P1-07 无独立边界用例，异常面由 TC-B3-03（非法入参）承担，边界维度并入负例。
- 说明：TC-B0-06（不产安装包）挂 Q-1 约束、TC-B1-03/04 属 B1 门禁，不独属某个 F，故 5.1 表合计 38 条，另有 TC-B0-06 一条对 Q-1，总数 39。

### 5.2 批次入口检查表

| 批次 | 必须全绿的用例 | 出口判据（来自 PRD §4） |
|---|---|---|
| B0 | TC-B0-01..07 | `pnpm -r typecheck` exit 0 |
| B1 | TC-B1-01..08 | `pnpm gen && git diff --exit-code` exit 0 |
| B2 | TC-B2-01..14 | `curl /api/health` 返回 `{"ok":true}`；四库存在 |
| B3 | TC-B3-01..10 + TC-B3-08 终验 | 点 X 窗口隐藏且进程存活；托盘退出 exit 0 |

---

## 6 计数与自检（可复跑）

在工作目录 `d:\Seed\video-keeper\docs\prds\20261223193428-p1-foundation` 下执行：

```powershell
(Select-String -Path .\testcase.md -Pattern '^\| R-\d').Count            # R 数，期望 24
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count             # TC 数，期望 39
(Select-String -Path .\testcase.md -Pattern '^\| V-\d').Count            # V 覆盖行数，期望 9
(Select-String -Path .\testcase.md -Pattern '^- 类型：正例').Count        # 正例数，期望 18
(Select-String -Path .\testcase.md -Pattern '^- 类型：负例').Count        # 负例数，期望 11
(Select-String -Path .\testcase.md -Pattern '^- 类型：边界').Count        # 边界数，期望 10
```

自检结论：

1. V-1..V-9 在 §2 是否齐全：齐全（9 行，逐条对应），每条 V 至少折成 1 个 R。
2. 每个 R 是否有 PRD 依据：§1 每行均带 F 编号 + V 编号 + PRD 小节。
3. 负例 + 边界是否 ≥ 正例：11 + 10 = 21 ≥ 18（复跑上面第 4–6 条命令）。
4. 边界清单是否覆盖用户指定 8 项：空数据目录首启（TC-B2-01）、二次启动幂等（TC-B2-03）、库被占用/只读（TC-B2-08/09）、health 端口被占（TC-B2-10）、无托盘点 X（TC-B3-07）、preload 非法入参（TC-B3-03）、生成物被手改（TC-B1-04/05）、日志含敏感字段（TC-B2-07）。

---

## 7 给开发的建议（按批次）

| 批次 | 建议 |
|---|---|
| B0 | `typecheck` 每个 workspace 包都要有同名脚本，否则 `pnpm -r typecheck` 会因缺脚本半途失败；`clean` 只删构建产物，别碰 tracked 文件（TC-B0-07）。 |
| B1 | 生成器写「确定性输出」：键序、换行符、末尾空行固定，否则 V-2 永远抖；生成目录与手写目录物理分开（TC-B1-07）。Kotlin 侧只出两类文件，多出即超 Q-4（TC-B1-08）。 |
| B2 | 建库走「先建目录 → 逐个 `DatabaseSync` → `PRAGMA user_version` → 幂等迁移」；端口 7311 绑定失败必须记日志并让启动失败，不要吞掉（TC-B2-10）；logger 输出即脱敏，别在调用点靠自觉（TC-B2-07）。 |
| B3 | 托盘创建包一层「失败可降级」：成功走收纳、失败走直接退出（TC-B3-07）；preload 用单一 `exposeInMainWorld`，内部再用 `try/catch + 返回 null` 收口（TC-B3-01/03）。 |
| 全批 | 每条自动化用例名带 TC ID，`pnpm check` 的 test 段才能证明「跑了哪条」，否则门禁只能证明「没报错」。 |

---

## 附录 A 术语表（中文解释，必填非空）

| 术语 | 中文解释 |
|---|---|
| R（需求点） | 本席从 PRD 折出的最小可测需求单元，每条必须能追到 F/V 编号与小节 |
| TC（测试用例） | 一条可独立执行、有明确期望输出的验证动作 |
| 正例 | 在合法输入与正常环境下，验证功能按 PRD 正面要求成立 |
| 负例 | 在非法输入或故障环境下，验证系统给出可观察的拒绝/失败，而不是静默通过 |
| 边界 | 处于正常与异常分界的取值或状态（首个、缺失、重复、临界资源） |
| 直引 | 判据直接来自 PRD 明文（V 判据或 F 描述），不改写 |
| 派生 | PRD 未明写细节，由本席按 PRD 意图补的可机判形态，需开发确认 |
| 幂等 | 同一操作重复执行多次，结果与执行一次相同（此处指 `pnpm gen` 无 diff、迁移不重复建表） |
| 脱敏 | 敏感字段在落盘前被遮蔽或丢弃，使日志中检索不到明文 |
| 收纳 | 点窗口关闭按钮只隐藏窗口到托盘，进程继续存活 |
| 门禁 | 一条命令串起类型检查、测试、生成物比对，任一环节失败即整体失败 |
| V / F | V 为 PRD §5.2 验收判据编号；F 为 PRD §5.1 功能编号 |

## 附录 B 本席自查（10 项，逐行结论）

| # | 条目 | 判定 | 原文摘句（证据） | 依据锚 |
|---|---|---|---|---|
| 1 | 输入空间核对 | hit | 「每个功能点（F-P1-01..08）至少派生 3 条用例」 | testcase.md:4（N=3 声明）；index.md:101-108（§5.1 功能映射表） |
| 2 | 状态与转移核对 | hit | 「点窗口 X 收进托盘，窗口隐藏、进程存活」 | testcase.md:50（R-20）；index.md:121（V-8） |
| 3 | 失败面核对 | hit | 「在非法输入或故障环境下，验证系统给出可观察的拒绝/失败」 | testcase.md:886（附录 A 负例行）；index.md:119（V-6） |
| 4 | 判据来源核对 | hit | 「直引 = PRD 明文可机判；派生 = PRD 未明写细节」 | testcase.md:21（§0 判据来源标注行）；index.md:114-122（§5.2 验收判据表） |
| 5 | 确定性核对 | hit | 「(Select-String -Path .\testcase.md -Pattern '^- 类型：边界').Count        # 边界数，期望 10」 | testcase.md:849-856（§6 可复跑计数命令）；index.md:116（V-3 取数命令） |
| 6 | 回归资产核对 | hit | 「每条需要自动化的用例，要求对应测试名内包含该 TC ID」 | testcase.md:22（§0 用例 ID 约定行）；index.md:122（V-9 门禁） |
| 7 | 判别力核对 | hit | 「注入错误必红」用例 TC-B0-05 要求 exit ≠ 0 且命中 TS2322 | testcase.md:184-200（TC-B0-05）；index.md:114（V-1） |
| 8 | 盲点雷达核对 | hit | 「派生（PRD 未写占用场景；本席要求「不静默成功 + 不损坏既有库」）」 | testcase.md:497-520（TC-B2-08）；index.md:117（V-4） |
| 9 | 覆盖账核对 | hit | 「F-P1-03 无独立负例，其失败面由共享用例…覆盖」 | testcase.md:817-831（§5.1 覆盖账）；index.md:103（F-P1-03） |
| 10 | 出题分支覆盖核对 | hit | 「V-1..V-9 在 §2 是否齐全：齐全（9 行，逐条对应）」 | testcase.md:860（§6 自检第 1 条）、testcase.md:62-70（§2 V 覆盖表）；index.md:112-122（§5.2 全表） |

- 问题项（正文）：全过、无问题。
- 问题项（附录）：全过、无问题。
- 术语中文解释：非空（附录 A 共 12 行）。
- 越界处置：本轮无越界动作；未修改 PRD（`docs/prds/20261223193428-p1-foundation/index.md` 只读）、未写 `progress.md` / `gate-record.md` / `data/`，未执行任何命令。
