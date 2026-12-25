# PC 设置页、DeepSeek 接入配置与待确认页去置信度 — 交付审计（delivery-audit）

> **批次**：PC 设置页 / DeepSeek / 去置信度（全量档 / N=3）
> **审计对象**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/` 下 PRD、testcase、spec、plan 四件
> **审计日期**：2026-12-25
> **结论**：设计件齐、门 1 与门 2 与认领闭合过、三方评审 PASS、三份交付签名齐（正文基线 `fc036ba`，`pnpm check` 末行 `check 全部通过`）

## 1 产物登记

| 件种 | 路径 | 行数 / 规模 | 状态 |
|---|---|---|---|
| PRD | `index.md` | 282 行 / 57135 B | 已定稿（Q-1..Q-9 全裁 A） |
| testcase | `testcase.md` | 1601 行 / 223371 B | 49 R、63 TC（正 17 / 负 24 / 边 22）、11 行 V 覆盖表 |
| spec | `spec.md` | 216 行 / 39839 B | 49 R、41 行 S 条款（覆盖 63 TC，单行 ≤3）、技术方案 + 验收 + check 使用点表 + 修订记录 R-1 |
| plan | `plan.md` | 290 行 / 36121 B | 10 个 Task（T1..T10）+ gate-record + 附录 A 63 行认领 |

## 2 签名登记

> spec = `docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/spec.md`｜申报人 执行人（designing-testcase-first 代回填）｜基线 fc036ba｜证据 `pnpm check` 末行 `check 全部通过`
> plan = `docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/plan.md`｜申报人 执行人（designing-testcase-first 代回填）｜基线 fc036ba｜证据 `pnpm check` 末行 `check 全部通过`
> testcase = `docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/testcase.md`｜申报人 senior-sdet｜基线 fc036ba｜证据 `pnpm check` 末行 `check 全部通过`

三份交付签名行均已写入各自文件头部（`<件种>｜<申报人>｜正文基线 fc036ba｜证据 pnpm check 末行 check 全部通过`）。本仓未提供 `check:signature` 脚本，按人工核验签名行字面与基线 `git rev-parse --short HEAD` 一致。

## 3 门禁核对

| 门 | 判据 | 结果 | 证据 |
|---|---|---|---|
| 门 1 覆盖闭合 | TC 全集 ⊆ S 表引用；每行 S 有条款 / TC / 落点；无悬空 TC；单行 ≤3 条 | 过 | `S 行数=41`、`TC 全集=63`、`tcMissingInS=`、`tcExtraInS=`、`sOver3=0`（PowerShell 逐行解析对表，执行人核） |
| 门 2 需求点闭合 | PRD V 全集（V-1..V-11）↔ testcase V 覆盖表 ↔ R 集双向差集空；每行 R 有 TC 且可查、有落点 | 过（手工对表） | `V 覆盖表行数=11`、`V 全集=11`、`overviewV=V-1..V-11`、`overviewRBad=`、`tcR=49 / spR=49`、`spRmissingFromTc=`、`tcRmissingFromSp=`、`r-binding ok（points 11 / R 49 / TC 63 / missing 0 / dangling 0）` |
| 认领闭合 | TC 全集 − 附录 A 认领 = ∅；第二列表头字面 `验收命令` | 过 | `appendix=63`、`missing=`、`extra=`、表头 `\| TC \| 验收命令 \| 实现 / 执行 Task \|` |
| 三方评审 | testcase / spec / plan 送轻量三方评审后 P0/P1=0 | 过 | 第 1 轮 FAIL（0 P0）→ 第 2 轮 FAIL（0 P0）→ 第 3 轮 reviewer-qa / reviewer-audit / reviewer-actuary 三席 PASS（P0=0 / P1=0）；账本 `.session/reviews/2026-12-25-panel-pc-settings-design/submission.md` |
| 交付门 | `pnpm check` exit 0，末行 `check 全部通过` | 过 | 执行人 2026-12-25 复跑，输出末行 `check 全部通过` |

门 2 的机械脚本 `check-r-binding` 不在本仓（`package.json` 无 `check:r-binding` 脚本），按 `references/prd-point-binding.md` 改人工对表，数字行已抄在本节。

## 4 偏差与遗留

| # | 项 | 说明 | 处置 |
|---|---|---|---|
| 1 | 设计文档评审 3 轮 | 第 1 轮合并 16 项 P1、第 2 轮 5 项 P1 残留（均 0 P0），逐项修复并复核 | 第 3 轮三席 PASS，残余 P2 清零，详见评审账本 |
| 2 | testcase 双名条目 | testcase 与 spec 对「人员列」的括注、突变用例计数曾不一致 | 已统一为「人员（导演·演员）」与 8 条突变（TC-SET-02 补入 §5.4） |
| 3 | `TC-DOC-05` / `types/pc` 两文件 | 不在 V-10 六文件机判范围内 | 已在 testcase TC-DOC-05 与 spec S-37 / R-45 单列，plan T1 承接 |
| 4 | 交付签名基线 | 当前分支 HEAD 为 `fc036ba`（上一提交 `bf820b6`） | 三份签名统一写 `fc036ba`，`pnpm check` 已实跑通过 |

## 5 放行结论

全量档设计放行：门 1 / 门 2 / 认领闭合、testcase / spec / plan P0/P1=0、三份交付签名齐且基线可核。可进入 plan 的 T1..T10 实现批次。
