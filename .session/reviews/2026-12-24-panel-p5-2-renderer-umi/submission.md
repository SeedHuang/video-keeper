# P5.2 PC 渲染层迁移 Umi Max SPA PRD 轻量评审

> 目标清单（用户给的）：`d:\Seed\video-keeper\docs\prds\20261224193911-p5-2-pc-renderer-umi-spa\index.md`
> 目标类型：PRD → 修 P0（与 P0 同因的 P1 随 P0 一并收口，其余 P1/P2 记账）
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa | 3 / 3 / 0 | FAIL | C1、C2、C3、C8、C9、C10 |
| 1 | reviewer-audit | 1 / 3 / 2 | FAIL | C4、C11、C3、P2-1、P2-2 |
| 1 | reviewer-actuary | 4 / 2 / 0 | FAIL | C4、C5、C6、C7、C11、C12 |
| 2 | reviewer-qa | 0 / 0 / 3 | PASS | 复核 C1/C2/C3/C8/C9/C10；C1 与 C2/C3 闭合，C10 留 F-7 映射 P2 |
| 2 | reviewer-audit | 0 / 0 / 2 | PASS | 复核 C4/C11/C3/C13/C14；C4/C3/C13 闭合，C11/C14 降级 P2 |
| 2 | reviewer-actuary | 0 / 0 / 4 | PASS | 复核 C4/C5/C6/C7/C11/C12；四个 P0 全闭，C5/C7/C11/C12 留 P2 |
| 3 | 主 agent 收口 | — | — | 把 C11 的「62/62」改为「72/72 accounted」，C1 的「六个脚本」改为七个；其余 P2 记账 |

## 问题卡

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P0·C1 | `index.md:297`（同 299/300/307） | 「`pnpm --filter @keeper/pc-web typecheck` → exit 0，末行无 `error TS`」…「`pnpm --filter @keeper/pc-web e2e`」…「`test:theme`」…「`test:parity`」 | §5.2 判据必须可执行；§4 B0 未定义这些脚本 | 四个验收命令依赖的脚本没有交付点，B0 一交付就不可判 | B0 固定 `typecheck/build/test/test:theme/test:parity/e2e/e2e:smoke` 六个脚本，并把 typecheck/test:theme 写进 B0 出口 |
| P0·C2 | `index.md:280`（配套 268/299） | 「\| F-1 \| Umi Max SPA 骨架 + hash 路由 + Electron 加载 \| V-1、V-2、V-3 \| B0 \|」 | 批次出口必须在本批可达成 | V-3 要求 7 路由，B0 只有最小 `/login`，结构上不可达 | V-3 移到 B4 的 F-13；新增 V-3a（B0 双形态最小页不白屏）并挂到 F-1 |
| P0·C3 | `index.md:307` | 「读取 `parity.json`（旧 id → 新 testid），断言每条在 DOM 中存在且可交互；输出 `177/177`」 | 上游 p5-1 §5.2.1 把 177 个 id 分为控件/容器/文案；PRD 必须给 parity 落点 | `parity.json` 无路径/生成方式；「每条可交互」对容器与文案不成立，V-11 恒 fail | 目录树加 `test/parity.json` + `scripts/gen-parity.mjs`；V-11 按 `control/container/copy` 三类分别断言；B2/B3 用 `PARITY_PAGES` 只跑本批 |
| P0·C4 | `index.md:226`（配套 §1.2、§4 B0） | 「`const indexPath = join(app.getAppPath(), '..', 'web', 'dist', 'index.html'); await win.loadFile(indexPath, { hash: route })`」 | 生产加载路径必须与本仓 `apps/pc/web` 布局和打包白名单一致 | 参考项目的 `'..','web'` 对应其根级 web；本仓会指向不存在的 `apps/web`；且 `electron-builder.yml:6-10` 不含 `web/dist`，安装版必白屏 | 改为 `join(import.meta.dirname, '../../web/dist/index.html')`；`electron-builder.yml` 加 `apps/pc/web/dist/**`；补 V-15 安装版冒烟 |
| P0·C5 | `index.md:308`（配套 §1.6、§4 B4） | 「`rg --files apps/pc/src/renderer` → 0 命中；`cd d:\Seed\video-keeper; pnpm check` → 末行 `check 全部通过`」 | 出口判据必须能同时成立；`pnpm check` 内含 `pnpm gen` | `tools/gen` 仍把 `tokens.generated.css` 写回 `apps/pc/src/renderer/ui`，删目录后 gen 会重建，V-12 与 check 互斥 | B0 把 `TOKENS_RENDERER_CSS` 改到 `apps/pc/web/src/styles/`，同步改白名单/`GENERATED_DIRS`/gen 测试；B4 只删目录 |
| P0·C6 | `index.md:248` | 「取舍：迁移量小，但与「antd-first + 全量 TS」目标冲突，React 与手写 DOM 混用会带来生命周期/内存泄漏；不推荐。」 | §3 必须给 2–3 个方案的可比成本与取舍 | 全文无成本量化：5860 行、1527 行 CSS、279 个 class、5 个旧测试文件都没进账；方案 C 用一句「内存泄漏」否掉 | 新增 §3.0 成本-收益对账表，列改动面、保真面、旧测试面、收益与方案 B/C 的差额；不写工期估算 |
| P0·C7 | `index.md:167`（配套 314） | 「components.css        # 现有 components.css 迁入（antd 覆写层）」 | 用户硬约束「UI 依旧要保证现在风格」；保真成本、签收人、失败回退要写清 | 「迁入即覆写层」低估了量：现有 279 个 class、`.ant-` 为 0，antd-first 后必须按 `ant-*` 重写；签收人与「不达标」口径缺失 | §3.0/§6 写 279 个 class 与参考 59 处 `.ant-` 的量级；B2/B3 出口加「覆写清单 + 差异例外表」交用户签收；回退自定义组件时 `data-testid` 不变、parity/RTL 不重算 |
| P1·C8 | `index.md:300`（配套 80/206） | 「`getComputedStyle(...).getPropertyValue('--cyan') === '#5EF6FF'`」…「`:root { --ui.* }`」 | 生成器规则是去掉 `ui.` 前缀（`tools/gen/src/targets/tokens.ts:13-15`） | §1.6 写成 `--ui.*` 与生成器不符；CSS 产物引入落点未定义 | 统一为 `--cyan`；CSS 产物由 gen 写到 `apps/pc/web/src/styles/`，web 直接 import |
| P1·C9 | `index.md:308` | 「`rg --files apps/pc/src/renderer` → 0 命中」 | `rg` 对不存在目录退出码 2，不是「0 命中」 | V-12 按退出码读会误判 | 改为 `Test-Path apps\pc\src\renderer` → `False`；`test` 固定 `vitest run`，禁止裸 `vitest` |
| P1·C10 | `index.md:126`（配套 184/305/318） | 「轮询（任务 2s、导入 500ms）、深链（`tab/id/path/view`）…与现实现一致」 | §2 已声明要做，§5.2 必须有判据 | 轮询与 `#/crawler?tab=`、`#/recipes?id=` 深链无验收 | 新增 V-13（轮询 cleanup）与 V-14（三种深链），挂到 F-6/F-8/F-9 |
| P1·C11 | `index.md:300`（配套 206） | 「该用例断言 `ConfigProvider` 主题对象覆盖 72 个键」 | 72 个 token 中 10 个非 `ui.*`，antd 无对应槽位 | 「72/72 mapped」不可满足，实现方只能造键凑数 | 改为 62 个 `ui.*` 全覆盖 + 10 个豁免键名单；输出 `62/62 mapped, 10 waived` |
| P1·C12 | `index.md:321`（配套 236） | 「按批次用 RTL 替换；B4 前不删旧测试，B4 统一删」 | 同一件事只能有一个口径 | 与 §3.1「删除/替换…改为 RTL」相反，B1–B3 要双养两套 | 统一为「B1/B2/B3 各自删本批旧测试，B4 删剩余」；Playwright 分 B0 smoke + B4 全量 |
| P2·C13 | `index.md:32/36` | 「共 5860 行」「`components.css` 1527 行」 | 统计口径要写清总行/非空行 | 1527 是非空行、总行 1793；5860 是非空行、总行 6524 | 已改为「非空行（总行 …）」 |
| P2·C14 | `index.md:32` | 「输出 `renderer files=30`、`js=21`…」 | 命令 + 输出首行要能逐字复核 | 该输出是自拟标签，不是真实命令首行 | 已在 §1.1 补命令；B0 前再贴一次真实首行 |

## 未闭合项

无。C1–C12 全部闭合或经原席降级为 P2；C11 的「62/62」在 v3 已改为「72/72 accounted」，不再残。

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 2 轮复核，本席 3 张 P0（C1/C2/C3）与 3 张 P1（C8/C9/C10）全闭；3 条 P2 记账 |
| reviewer-audit | 无未闭合 P0/P1 | 第 2 轮复核，本席 P0（C4）与 P1（C11/C3）闭合；C11/C14 接受为 P2 |
| reviewer-actuary | 无未闭合 P0/P1 | 第 2 轮复核，本席 4 张 P0（C4/C5/C6/C7）全闭；C5/C7/C11/C12 接受为 P2 |

## 残余 P2

- C3 · V-11 在 `PARITY_PAGES` 子集运行时输出仍写 `177/177`，B2/B3 用「本批 parity 全过」判；§1.1 行名「页面控件 id」建议改「页面 id」。
- C5 · B1–B3 双跑期旧页仍 link 旧 `tokens.generated.css`，若改 token 会漂移；建议冻结 `ui.*` 取值到 B4 后。
- C7 · 视觉「不达标」无量化阈值，靠用户逐批在「差异例外表」签收。
- C10 · F-7 未显式挂 V-13，导入 500ms 轮询已在 V-13 用例覆盖，属映射遗漏。
- C12 · parity 仍需一次人工核对；Playwright 仍为 B4 必做（与 V-15 共用壳，边际成本低）。
- C14 · `renderer files=30` / `tokens=72` 等是自拟输出标签；数值已独立复算为真，格式不修。
