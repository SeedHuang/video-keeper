# P1 交付审计（delivery-audit）

> **批次**：P1 工程骨架与共享契约（全量档 / N=3）
> **审计对象**：`docs/prds/20261223193428-p1-foundation/` 下 PRD、testcase、spec、plan 四件
> **审计日期**：2026-12-23
> **结论**：设计件齐、门 1 与门 2 与认领闭闭合过；签名待回填（本仓尚无 commit 基线可引）

## 1 产物登记

| 件种 | 路径 | 行数 / 规模 | 状态 |
|---|---|---|---|
| PRD | `index.md` | 156 行 / 10247 B | 已定稿（Q-1..Q-5 已裁） |
| testcase | `testcase.md` | 914 行 / 45757 B | 39 条 TC，五要素 195 行，附录 A/B 齐 |
| spec | `spec.md` | 225 行 / 19559 B+ | 40 条 S 条款，§2.2 覆盖核对 8+5 行 |
| plan | `plan.md` | 1537 行 | 11 个 Task，附录 A 认领 39 行 |

## 2 签名登记

> spec = `docs/prds/20261223193428-p1-foundation/spec.md`｜申报人 待回填｜基线 待回填
> plan = `docs/prds/20261223193428-p1-foundation/plan.md`｜申报人 待回填｜基线 待回填

签名未回填的原因：本仓当前无 `package.json`、无 commit 基线，`pnpm check` 与 `check:signature` 均不可执行。按全量档放行判据，签名齐且基线可核才放行——本批次因此记为「设计完成、待实现后回填」。

## 3 门禁核对

| 门 | 判据 | 结果 | 证据 |
|---|---|---|---|
| 门 1 覆盖闭合 | TC 全集 ⊆ S 表引用；每行 S 有条款/TC/落点；无悬空 TC；单行 ≤3 条 | 过 | `spec_S_rows=40`、`tc_in_S=39 / universe=39`、`tc_missing_in_S=`、`tc_dangling_in_S=`、`bad_S=` |
| 门 2 需求点闭合 | PRD V ↔ V 覆盖表 ↔ R 集双向差集空；每行 R 有 TC 且可查、有落点 | 过（手工对表） | `spec_R=24 case_R=24`、`R_missing_in_spec=`、`R_dangling_in_spec=`、`R_dup=`、`bad_R=`、`case_V=9`、`prd_V=9`、`V_missing_in_case=`、`V_dangling_in_case=` |
| 认领闭合 | TC 全集 − 附录 A 认领 = ∅；第二列表头为 `验收命令` | 过 | `appendixA_rows=39`、`uniq_claimed=39`、`tc_missing_in_plan=`、`tc_dangling_in_plan=`、`tc_dup_in_plan=`、表头 `| TC | 验收命令 | 实现 / 执行 Task |` |

门 2 的机械脚本 `check-r-binding.mjs` 不在本仓（`npm run check:r-binding` 不可执行），按 `references/prd-point-binding.md` §4 改手工对表，数字行已抄在本节。

## 4 偏差与遗留

| # | 项 | 说明 | 处置 |
|---|---|---|---|
| 1 | spec 初稿无 F/Q 追溯 | 首版 spec 全文无 `F-P1-0x` 与 `Q-x`，只能靠 testcase 的 R 表间接证明 | 已补 spec §2.2 覆盖核对表（8 F + 5 Q），并修正 F-P1-02、Q-3、F-P1-01 三处 R/S 对应关系 |
| 2 | 表格竖线劈单元格 | S-07 的 `|| true`、S-28 的 `token|secret|…` 使该行字段错位，门 1 首轮报 `no-tc` | 已改写为不含竖线的表述，复跑门 1 全绿 |
| 3 | plan 初稿缺 B2-08/B2-09 用例 | 附录 A 认领了这两条，正文 Task 6 未写对应测试 | 已补「库被独占占用」「库只读」两条测试与 `rmSync`/`chmodSync` 导入，Task 6 期望改为 7 个测试 |
| 4 | 交付签名 | 无 commit 基线、`pnpm check` 不可跑 | 待 P1 代码落地后回填 spec 与 plan 头部签名行 |

## 5 放行结论

设计侧可进实现；交付侧暂不放行，卡在「签名齐 + 基线可核」这一条。
