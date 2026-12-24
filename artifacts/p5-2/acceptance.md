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
- 差异例外表在 `docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/override-list.md`（存在，1 条覆写行：`.btn` / Button）。
- 人工逐项视觉签收（G-1 出口）由用户对照上述 7 张截图与 `override-list.md` 完成，本记录只提供可核的自动门证据。

## 交付签名基线

- spec 正文基线哈希口径：读 `spec.md` UTF-8 文本 → 删除以 `> **交付签名**：` 开头的那一行（含其换行）→ 其余文本按 UTF-8（无 BOM、LF）做 SHA-256 → 取前 16 位十六进制。
- 命令：`$raw=[IO.File]::ReadAllText(spec.md,UTF8); ($raw -split "`n" | ? { $_ -notmatch '^> \*\*交付签名\*\*：' }) -join "`n"` → `SHA256.Create().ComputeHash(UTF8.GetBytes($text))`
- 结果：`295cd0d5981f5c5e`（完整 64 位：`295cd0d5981f5c5e7d2ccde1f3e945e228de4f5c27f2b92e30e92da69764c0c9`，基线字节数 23464）
