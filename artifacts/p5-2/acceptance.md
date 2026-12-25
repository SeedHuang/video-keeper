# P5.2 验收记录（G-1 + V 判据）

> 仓库：`d:\Seed\video-keeper`｜分支：`p5-2-renderer-umi-spa`｜代码基线：`98be309`｜时区：Asia/Shanghai（UTC+8）
> 执行人：TraeCode（SDD controller — Task 21）
> 说明：按 R-29，`e2e` 只含冒烟 2 + 路由 4 = 6 条，安装版 2 条由 `e2e:installed` 单独跑，合计 8 条。

| 项 | 命令 | 输出末行 / 关键值 | 时间 | 执行人 |
|---|---|---|---|---|
| 全量门 | `pnpm check` | `check 全部通过`（退出码 0，耗时 16.7s；五步齐：typecheck → gen-dirty → gen → gen-diff → test） | 2026-12-25 01:11 | TraeCode（SDD controller） |
| 令牌 | `pnpm --filter @keeper/pc-web test:theme` | `72/72 accounted`（Test Files 1 passed / Tests 6 passed，退出码 0） | 2026-12-25 01:11 | TraeCode（SDD controller） |
| parity | `pnpm --filter @keeper/pc-web test:parity` | `parity summary: 177/177 (control/container/copy) · 177/177 (48/91/38) · missing=0`（Tests 26 passed，退出码 0） | 2026-12-25 01:12 | TraeCode（SDD controller） |
| E2E | `pnpm --filter @keeper/pc-web e2e` + `pnpm --filter @keeper/pc-web e2e:installed` | `e2e` 6 passed（8.9s，退出码 0）/ `e2e:installed` 2 passed（7.8s，退出码 0）（合计 8、failed 0） | 2026-12-25 01:12 / 01:13 | TraeCode（SDD controller） |
| 安装版截图 | `Get-ChildItem .\artifacts\ui-parity\*.png \| Select-Object Name, Length` | `7 张，最小 27.9 KB`（login.png 28556 B；最大 sync.png 108193 B；合计 396675 B） | 2026-12-25 01:13 | TraeCode（SDD controller） |
| 旧层已删 | `Test-Path apps\pc\src\renderer` | `False` | 2026-12-25 01:13 | TraeCode（SDD controller） |

## 命令与输出证据

| # | 命令 | 退出码 | 输出末行 / 关键值 | 时间 |
|---|---|---|---|---|
| 1 | `pnpm check` | 0 | 末行 `check 全部通过`；子套件：`[check] typecheck/gen-dirty/gen/gen-diff/test` 五步；`apps/pc test: ℹ pass 189`、`apps/crawler test: ℹ pass 134`、`apps/pc/web test: Tests 150 passed (150)`（14 files）、`tools/dev 2`、`packages/protocol 7`、`packages/tokens 1`、`tools/gen 5`；`[gen] errors changed=false outputs=2`、`[gen] tokens changed=false outputs=4` | 2026-12-25 01:11 |
| 2 | `pnpm --filter @keeper/pc-web typecheck` | 0 | `pretypecheck`（`max setup`）后 `$ tsc --noEmit` 无报错输出 | 2026-12-25 01:11 |
| 3 | `pnpm --filter @keeper/pc-web test` | 0 | `Test Files 14 passed (14)` / `Tests 150 passed (150)`，Duration 6.20s | 2026-12-25 01:11 |
| 4 | `pnpm --filter @keeper/pc-web test:theme` | 0 | stdout `72/72 accounted`；`Test Files 1 passed (1)` / `Tests 6 passed (6)` | 2026-12-25 01:11 |
| 5 | `pnpm --filter @keeper/pc-web test:parity` | 0 | stdout `parity summary: 177/177 (control/container/copy) · 177/177 (48/91/38) · missing=0`；`Tests 26 passed (26)` | 2026-12-25 01:12 |
| 6 | `pnpm -r test`（TC-050；`pnpm check` 的 `[check] test` 步同命令） | 0 | `tools/dev pass 2`、`packages/protocol pass 7`、`packages/tokens pass 1`、`tools/gen pass 5`、`apps/pc pass 189`、`apps/pc/web Tests 150 passed (150)`、`apps/crawler pass 134`，全 `fail 0`；耗时 11s | 2026-12-25 01:12 |
| 7 | `pnpm --filter @keeper/pc-web e2e` | 0 | `Running 6 tests using 1 worker` → `6 passed (8.9s)`（冒烟 2 + 路由 4） | 2026-12-25 01:12 |
| 8 | `pnpm --filter @keeper/pc-web e2e:installed` | 0 | electron-builder `--dir` 重打 `release\win-unpacked\守藏.exe` → `Running 2 tests using 1 worker` → `2 passed (7.8s)` | 2026-12-25 01:13 |
| 9 | `Get-ChildItem .\artifacts\ui-parity\*.png \| Select-Object Name, Length` | 0 | 7 个文件：`crawler.png 42074`、`library.png 57791`、`login.png 28556`、`onboarding.png 41341`、`overview.png 79448`、`recipes.png 39272`、`sync.png 108193`；最小 28556 B（27.9 KB）> 10240 | 2026-12-25 01:13 |

## 验收点复核

| # | 命令 | 结果 | 时间 |
|---|---|---|---|
| A1 | `Test-Path apps\pc\src\renderer` | `False` | 2026-12-25 01:13 |
| A2 | `Select-String -Path .\electron-builder.yml -Pattern 'apps/pc/web/dist/\*\*'` | 命中 `electron-builder.yml:8`：`- apps/pc/web/dist/**` | 2026-12-25 01:13 |
| A3 | `Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'import\.meta\.dirname'` | 命中 `apps/pc/src/main/index.ts:227`：`const indexPath = join(import.meta.dirname, '../../web/dist/index.html')` | 2026-12-25 01:13 |
| A4 | `(Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'app\.getAppPath').Count` | `0` | 2026-12-25 01:13 |
| A5 | `$env:PARITY_PAGES='crawler'; pnpm --filter @keeper/pc-web test:parity` | 退出码 0；`parity summary: 42/42 (control/container/copy) · 42/42 (13/25/4) · missing=0` | 2026-12-25 01:13 |
| A6 | `(Get-Content .\apps\pc\web\test\parity.json -Raw \| ConvertFrom-Json).Count` | `177` | 2026-12-25 01:13 |

## G-1 视觉签收

- 安装版截图 7 张均已由 `e2e:installed` 重新生成：`artifacts/ui-parity/{login,onboarding,overview,library,crawler,recipes,sync}.png`，全部 `Length > 10240`（最小 `login.png` 28556 B / 27.9 KB）。
- 差异例外表在 `docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/override-list.md`（历史值：1 条覆写行：`.btn` / Button；antd 全量替换后见本文件「补充验收：antd-first 全量替换」与 `override-list.md` 当前 37 行）。
- 人工逐项视觉签收（G-1 出口）由用户对照上述 7 张截图与 `override-list.md` 完成，本记录只提供可核的自动门证据。

## 交付签名基线

- spec 正文基线哈希口径：读 `spec.md` UTF-8 文本 → 删除以 `> **交付签名**：` 开头的那一行（含其换行）→ 其余文本按 UTF-8（无 BOM、LF）做 SHA-256 → 取前 16 位十六进制。
- 命令：`$raw=[IO.File]::ReadAllText(spec.md,UTF8); ($raw -split "`n" | ? { $_ -notmatch '^> \*\*交付签名\*\*：' }) -join "`n"` → `SHA256.Create().ComputeHash(UTF8.GetBytes($text))`
- 结果：`295cd0d5981f5c5e`（完整 64 位：`295cd0d5981f5c5e7d2ccde1f3e945e228de4f5c27f2b92e30e92da69764c0c9`，基线字节数 23464）

## 补充验收：antd-first 全量替换（2026-12-25）

> 背景：初版交付的 6 个业务页仍为手写原生 DOM/自写弹窗与 Toast，未落实 `docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/index.md:127` 的「antd-first」目标；本补充验收记录全量替换后的结果。
> 提交范围：`35c207b..82a80db`（`63c2ed1` 主题/覆写层、`648c01b` 概览+引导、`051f1ed` 资源、`8c3a3a4` 抓取、`82a80db` 配方+同步；后续含 `55d982f` 徽标/统计卡修补与侧栏对齐原设计）｜执行时间：2026-12-25 08:42–09:06（含徽标与统计卡修补、侧栏样式对齐复跑）｜执行人：TraeCode（SDD controller，子 agent 分页实现 + 本轮针对性修补）

| 项 | 命令 | 输出末行 / 关键值 | 退出码 |
|---|---|---|---|
| 全页 antd 化 | 7 个业务/登录页（不含 not-found）的 `pages/*/index.tsx` 统计 `from 'antd'`、原生 `<button>/<input>/<select>/<table>` 计数 | 7 页均 `antdImport>=1`；原生 `button/input/select/table` 计数全部为 `0`；引用 antd 的源码文件 17 个（含测试） | 0 |
| 主题与覆写 | `pnpm --filter @keeper/pc-web test:theme` | `72/72 accounted`；`Test Files 1 passed (1)` / `Tests 6 passed (6)`；`components.css` 的 `.ant-` 规则 519 处，`override-list.md` 覆写行 38 行 | 0 |
| 类型检查 | `pnpm --filter @keeper/pc-web typecheck` | `tsc --noEmit` 无报错 | 0 |
| 全量单测 | `pnpm --filter @keeper/pc-web test` | `Test Files 14 passed (14)` / `Tests 150 passed (150)` | 0 |
| parity | `pnpm --filter @keeper/pc-web test:parity` | `parity summary: 177/177 (control/container/copy) · 177/177 (48/91/38) · missing=0`；`Tests 26 passed (26)` | 0 |
| E2E | `pnpm --filter @keeper/pc-web e2e` | `6 passed (8.7s)`（冒烟 2 + 路由 4） | 0 |
| 安装版 E2E | `pnpm --filter @keeper/pc-web e2e:installed` | 重打 `release\win-unpacked\守藏.exe` 后 `2 passed (7.6s)` | 0 |
| 安装版截图 | `Get-ChildItem .\artifacts\ui-parity\*.png` | 7 张：`crawler.png 49444`、`library.png 59244`、`login.png 28275`、`onboarding.png 48372`、`overview.png 83833`、`recipes.png 46638`、`sync.png 105690`（合计 421496 B）；最小 28275 B（27.6 KB）> 10240 | 0 |
| 全量门 | `pnpm check` | 末行 `check 全部通过` | 0 |

- 替换范围：6 页全部按钮→antd `Button`；输入/文本域/下拉→`Input`/`Input.TextArea`/`Select`；6 张列表→`Table`（含 `rowSelection` 勾选与三视图列）；crawler 页签→`Tabs`、分页→`Pagination`；library/crawler/recipes 抽屉→`Drawer`（`forceRender` 保 parity 锚点）；自写弹窗→`Modal`；自写 Toast→`App.useApp().message`；空态/提示/进度/步骤条/筛选→`Empty`/`Alert`/`Progress`/`Steps`/`Segmented`/`Tag.CheckableTag`；状态/角色/类型徽标→`Tag`；同步与资源页统计卡→`Card` + `Statistic`；侧栏→antd `Menu` 保留组件、样式对齐原设计 `preview.html`（品牌「守/藏」分段配色、字形图标 `◈▤⌁⇄`、选中浅青底 `--cyan-soft` + 左侧 2px 青条）。
- 视觉：controller 已逐张查看重生成的 7 张安装版截图，深色赛博风格（深底、青色高亮、切角按钮、深色表格/弹窗/抽屉）保持，无默认亮色 antd 控件或明显错位。
- 差异例外表已同步：`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/override-list.md` 38 行（G-1 续签以该文件为准）。
