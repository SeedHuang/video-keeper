# P5.2 spec + testcase 轻量评审

> 目标清单（用户给的）：`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/spec.md`、同目录 `testcase.md`
> 目标类型：spec（含 testcase 交付物）→ 修 P0+P1
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa | 3 / 3 / 1 | FAIL | C1、C2、C3、C4、C5、C6 |
| 1 | reviewer-audit | 1 / 3 / 2 | FAIL | C7、C8、C9 |
| 1 | reviewer-actuary | 4 / 2 / 0 | FAIL | C11、C12、C13、C14、C15、C16 |
| 2 | reviewer-qa | 1 / 0 / 0 | FAIL | C1 仍差 replace / 跨态残留断言；补 TC-021、TC-022、S-11 |
| 2 | reviewer-audit | 0 / 0 / 1 | PASS | C7/C8/C9 闭合；C10 留 P2 |
| 2 | reviewer-actuary | 0 / 0 / 3 | PASS | C11/C12/C13/C15/C16 闭合；C14 留 P2 |
| 3 | reviewer-qa | 0 / 0 / 1 | PASS | C1 闭合；TC-022 步骤与判据同步留 P2 |

## 问题卡

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P0·C1 | spec.md:53-55 | 「S-9 … `replace` 到 overview」「S-11 … 四类反馈互不覆盖」 | 门 1 条款→TC 可验收 | S-9 的 replace、S-11 的跨态不残留无断言；S-11 缺 TC-024 | TC-021 加 `history.length` 不 +1；TC-022 加先锁定再错误的跨态断言；S-11 收窄为成功/错误/锁定三类，过期态归 S-10 |
| P1·C2 | spec.md:58-59 | 「S-15 … TC-034, TC-035」 | 门 1 追溯链 | TC-034 是抓取页字幕批量，挂在同步页 S-15；S-14 漏 TC-034 | S-14 改 TC-032/033/034；S-15 只留 TC-035 |
| P1·C3 | testcase.md:480 | 「若实现选了 `#/login`，本 TC 记…不自行判红」 | 判据必须可判红 | 守卫顺序条款无任何可红断言 | 改为「输出 `#/login` 即 fail」，引 spec.md:18 / S-7 |
| P1·C4 | spec.md:74 | `e2e:smoke: playwright test -g "login smoke"` | 命令与 TC-007 `passed=2` 一致 | 标题不含 `login smoke` 时选中 0 条，V-3a 恒红 | 脚本改 `playwright test tests/e2e/smoke.spec.ts`，spec/testcase 同步 |
| P1·C5 | spec.md:50 | S-6 声明请求头/四函数导出，但 TC 只验 401 与 token | 条款每项至少一条断言 | 无断言的实现要求 | S-6 收窄为「401 清 token + replace；无 token 不发业务请求」 |
| P2·C6 | testcase.md:979 | 「routes 恰好 7 项」 | 兜底口径一致 | 与 `path:'*'` 兜底方案冲突 | spec 改为 7 业务 + `/` redirect + `*`；TC-046 按业务路由计数 |
| P1·C7 | testcase.md:827 | 「现状注释 `index.md:223`」 | 引用必须可打开 | 本目录 PRD:223 是 import-card 表格，原句在 p5-1:223 | 改锚 `p5-1/index.md:223` |
| P1·C8 | spec.md:67-70 | 无门 1/门 2 留痕 | 交付审计须有凭据 | 本仓无 check:r-binding，未写人工对表 | 补「门 1/门 2 留痕（手工）」：V 16 / R 16 / TC 53 / missing 0 / dangling 0 |
| P1·C9 | spec.md:31 | `tests/login.test.tsx` | 落点须唯一可指认 | testcase 用 `src/pages/login/login.test.tsx` | R7 落点统一到 `src/pages/login/login.test.tsx` |
| P2·C10 | spec.md:6 | 「语义等同 binding-check §1」 | 引用件存在 | 仓内无 binding-check 文档 | 改为 `references/prd-point-binding.md` §4（P2 记账） |
| P0·C11 | spec.md:28 | R4 落点只有 theme.tsx 与 gen 产物 | 成本项须有 R/S/落点/验收 | 1527 行 / 279 class 的 antd 覆写层与差异例外表无落点 | R4/S-4 增加 `src/styles/components.css`、`override-list.md`；§4 加 G-1 人工签收 |
| P0·C12 | spec.md:156 | 「一次性从台账解析，产出 parity.json」 | 可施工性 | 177 行含容器/文案混类，kind/testid 不可机判 | 写死 testid 规则；gen 只抽 page/oldId + 计数；kind 人工一次、testid 页面组回填 |
| P1·C13 | spec.md:191 | §4 验收表无回滚/降级 | 风险成本须有退路 | 三风险叠加无降级路径 | 新增 §4.2 回滚与降级（B0–B4） |
| P1·C14 | spec.md:241 | 突变证据行 | 判据成本一致 | 未进 check 表、无上限、含 asar 重命令 | 加「每批 ≤1 条重命令」行；TC-052 改 asar list + 可选手工 |
| P1·C15 | spec.md:208 | V-15 只写「不白屏」 | 交付物完整 | 缺 `artifacts/ui-parity` 截图与签收 | V-15 加 7 图；G-1 签收；§4.1 加截图节点 |
| P1·C16 | testcase.md:1073 | 「重跑 electron-builder --dir 并启动」 | 判据成本 | 重命令证已被 asar list 覆盖的事 | 改为 asar list 机判 + 可选手工留档 |

## 未闭合项

无。C1–C16 全部闭合或经原席接受为 P2；第二轮 QA 的 C1 已在第三轮闭合。

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 3 轮复核，C1 的 replace/跨态不残留已落判据，S-11 口径自洽；剩 TC-022 步骤同步为 P2 |
| reviewer-audit | 无未闭合 P0/P1 | 第 2 轮复核，C7/C8/C9 闭合；C10 为引用名 P2 |
| reviewer-actuary | 无未闭合 P0/P1 | 第 2 轮复核，C11/C12 两个 P0 与 C13/C15/C16 闭合；C14 为措辞 P2 |

## 残余 P2

- C2 · S-15 的「失败有原因」未写进 TC-035 判据；PRD V-10 只要求成功 Toast，可删句或补 500 判据。
- C3 · testcase §6 P-4 仍写「优先级未定义」，未标注 spec.md:18 已裁定。
- C5 · PRD 的 `x-keeper-token` / `content-type` 要求从 S-6 移出后仅留在 spec §3.1，未单独设断言。
- C6 · TC-046 的 `#/login` 兜底分支已删，路由计数正则已按业务路由口径。
- C10 · spec 头部仍写 `binding-check`，未改指 `prd-point-binding.md` §4。
- C14 · spec §4.1 突变行已改指 testcase.md:1243 并去掉 asar；「上表 12 条」已同步。
- QA 第 3 轮 · TC-022 的步骤未显式写「先造锁定态」，判据已写；执行时按判据补一步即可。
