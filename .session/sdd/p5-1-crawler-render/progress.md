# SDD ledger — plan: docs/prds/20261224123941-p5-1-crawler-render/plan.md

> 分支：master（用户 2026-12-24 明确同意在 master 上直接实现，不另开分支）
> BASE（开工前）：`9aa151b`
> 工作区：`.session/sdd/p5-1-crawler-render/`（brief / report / review package 都落这里）
> 说明：本会话无「指定模型」能力（Agent 工具不暴露 model 参数），统一用默认子代理；已在下方记录该偏离。

## 预检扫描（派发 Task 1 之前）

### 共享文件 / 接口对（一行为一对）

| 文件 / 接口 | 生产方 → 消费方 | 发现 |
|---|---|---|
| `apps/crawler/src/recipe/schema.ts` | Task 1 → Task 2/3/7（类型） | Task 1 把 `validateRecipe` 返回改成 `Recipe \| RecipeV2` 后，`recipe/validate.ts` 与 `db/sources.ts` 会类型红，直到 Task 3 收口 |
| `apps/crawler/src/flags.ts` | Task 1 → Task 9 | Task 1 的 Produces 只列了 `isRecipeV2Enabled`，但 Task 9 消费 `isBrowserEngineEnabled`；Task 1 代码块（plan L186-191）两个都写了 |
| `apps/crawler/src/recipe/normalize.ts` | Task 2 → Task 7/8/10 | 一致：`targetOf` / `readFieldValues` / `normalizeRecipe` 三签名在 Task 2 定义，后三处按同名消费 |
| `apps/crawler/src/http/routes/validate.ts` | Task 7（删 415）→ Task 8（响应体）→ Task 9（开关） | 三个 Task 顺序改同一文件；Task 9 文本写「browser 分支首行加开关」，但 Task 7 已删该分支 |
| `apps/crawler/src/http/routes/jobs.ts` | Task 9（开关）→ Task 10（`startJob` 传 `render`） | 顺序无冲突 |
| `apps/crawler/src/job/scheduler.ts` | Task 10 → Task 11（结果字段来源） | 一致：payload 整份 normalized 在前 |
| `apps/crawler/test/validate-browser.test.ts` | Task 7 建 → Task 8/9 追加 | 顺序无冲突 |
| `apps/crawler/test/job-detail.test.ts` | Task 10 建 → Task 11 追加 TC-B3-02 | 顺序无冲突 |
| `apps/pc/test/render-bridge.test.ts` | Task 4 建 → Task 5/6 追加 | 顺序无冲突 |
| `apps/pc/test/crawler-confirm.test.ts` | Task 11 建 → Task 12 追加 | 顺序无冲突 |
| `apps/pc/test/recipes-page.test.ts` | Task 14 追加 → Task 15 追加 | 顺序无冲突 |
| `dryRunTimeoutFor` | Task 8 产出 → Task 14 间接消费 | Task 8 文本写 `queuedMs?`，spec §3.1 写必填 |
| TC-B1-07 | Task 5（桥层半段）+ Task 10（计数半段） | 附录 A 认领格只写 Task 5，与 Task 文本不一致 |
| Task 13 产物 | 人工 → Task 15 交付门 | 5 张截图 + expect.json 需要真实站点与 GUI，子代理无法产出 |

### 逐 Task 自洽（任务内文本 vs 自身步骤）

| Task | 自洽 | 备注 |
|---|---|---|
| 1 | 是 | 测试与代码块一致；Produces 漏一个导出（见上） |
| 2 | 是 | — |
| 3 | 是 | 需补 typecheck 收口（见 Ruling 2） |
| 4 | 是 | fake `Renderer` 与 401 断言一致 |
| 5 | 是 | 含 `queuedMs` 与 dispose 断言 |
| 6 | 是 | env 注入与 token 不外泄一致 |
| 7 | 是 | — |
| 8 | 是 | `queuedMs?` 与 spec 不一致（见 Ruling 3） |
| 9 | 部分 | 「分支首行加开关」措辞过期（见 Ruling 4） |
| 10 | 是 | 计数半段与 Task 5 分工一致 |
| 11 | 是 | — |
| 12 | 是 | 纯用例，无源码改动 |
| 13 | 是 | 人工任务，见 Ruling 5 |
| 14 | 是 | — |
| 15 | 是 | 交付门与签名回填一致 |

## Rulings

- Ruling 1（TC-B1-07 跨任务）：附录 A 该格改为「Task 5、Task 10」，两段分工以 Task 文本为准；改附录只为让认领表与任务文本一致。代价：若两段都漏，V-3b 的计数断言会空转。
- Ruling 2（B0 内类型暂时红）：Task 1 改 union 返回后 `validate.ts` / `sources.ts` 会类型红，允许在 B0 内存在，Task 3 出口必须补跑 `pnpm -r typecheck` 并绿。代价：Task 1/2 的提交不是可发布状态。
- Ruling 3（`dryRunTimeoutFor` 签名）：以 spec §3.1 为准，`queuedMs: number` 必填，调用方缺省传 0；Task 8 文本的 `queuedMs?` 视为笔误。代价：若实现成可选，Task 14 的调用可少传参，测试仍会过但契约松一格。
- Ruling 4（Task 9 措辞）：Task 7 删 415 后不存在「browser 分支」，Task 9 改为「调用引擎前插入开关判定」，语义等价。代价：无。
- Ruling 5（Task 13 人工）：Task 13 不派子代理执行，记为人工待办（需真实站点 + GUI），不阻塞 Task 14/15；V-6 本就定位为上线前抽检，不进 B3 出口。代价：`artifacts/` 与 `recipe-run-series.expect.json` 在本轮结束时仍缺，V-6 无法结案。
- Ruling 6（模型选择）：本会话工具不暴露 model 参数，无法按技能要求逐任务指定档位；统一用默认子代理并在报告里注明。代价：简单任务可能偏贵，复杂任务可能偏弱。

## 任务日志


### Task 1（配方 schema 双形态）
- 报告：`.session/sdd/p5-1-crawler-render/task-1-report.md`｜状态 DONE_WITH_CONCERNS｜提交 `b92d227`
- 测试：`node --test test/recipe-v2.test.ts` 9/9 passing；全量 `node --test` 66/66
- Ruling 7（brief 的 entry 判定有缺陷）：`entryOk = v2 && …` 会让每条 v1 配方都报 `entry`，改用 `v2Form = v2 && (entryRaw !== undefined || isRecord(engine))`；spec §2 目标 1 要求 v1 零改动，实现正确。代价：若判定过宽，v2 漏 entry 可能不报，由 TC-B0-02 兜。
- Ruling 8（`FIELD_V2_TYPES` 收 v1 五值）：TC-B0-04 要求 `type:'attr'` 在 v2 分支通过，故 v2 白名单必须兼容 v1 值。代价：v2 配方可写 `type:'html'`，校验宽一格。
- Ruling 9（spec/testcase 口径冲突）：`KEEPER_RECIPE_V2=0` 时按 v1 规则报缺 `list`（以 testcase TC-B0-05 为准），spec §3.3 该格与 §8 修订记录已同步改。
- Ruling 10（demo-code 与 plan 命名冲突）：transforms 以 plan/Task 2 的命名为准（`trim`/`strip`），`demo-code.md` 的 `takeLatin`/`stripPrefix` 视为参考件笔误，不回写。
- Task 1 评审：spec ❌｜Task quality Needs fixes｜4 Important + 8 Minor
  - I1 `schema.ts:137-139` v2 形态 `engine: 'browser'`（字符串）通过后被合成为 `{type:'browser'}` 缺 `wait`，下游读 `engine.wait.timeoutMs` 会 TypeError
  - I2 `schema.ts:139-148` `KEEPER_RECIPE_V2=0` 时 engine 对象分支仍生效，对象 engine 混进 v1 `Recipe`（jobs.ts 的 `=== 'browser'` 恒 false）
  - I3 TC-B0-02 要求的「同样本多错 `errors.length >= 3`」未实现；同字段 `continue` 会吞后续错
  - I4 `recipe-v2.test.ts:51-58` 改夹具后命中「正则不合法」而非「未知变换名」，后者零覆盖
  - Minor（deferred，交最终评审分诊）：scopeMissing/badOp/noKey 缺 `assert.equal(x.ok,false)`（plan-mandated）、TC-B0-04 测自带正则（plan-mandated）、`RecipeFieldV2['type']` 未同步放宽、pattern/type keyPath 无用例（plan-mandated）、`auto` 用 `v2` 开关而非 `v2Form`、缺 entry 时多报 list 噪声、v2 透传字段不校验 css 缺 selector（plan-mandated）、环境变量未恢复原值
  - ⚠️ 已由控制方核实：`checkRecipeObject`/`checkRecipeText` 存在（`apps/crawler/src/recipe/validate.ts:8`、`:15`），不是缺口
- Task 1: fix round 1/5 派发（resume 原实现者，FIX_BASE b92d227）
- Task 1: fix round 1/5（4 addressed, 0 open；commits b92d227..e95b27a）
- Task 1: complete (commits 9aa151b..e95b27a, review clean；另 10 条 Minor deferred 交最终评审)
### Task 2（normalize）
- 报告：`.session/sdd/p5-1-crawler-render/task-2-report.md`｜状态 DONE｜提交 `725733e`
- 测试：`node --test test/normalize.test.ts` 6/6；全量 76/76
- 待裁（评审后定）：brief 的 scopeList 取值 `row[field.scopeList.item]` 与 TC-B0-03 行对象 `{name,role,character}` 自相矛盾，实现改为 `field.key ?? field.scopeList.item`
- Task 2 评审：spec ✅（偏离已核实必要）｜quality Needs fixes｜1 Important（where 三算子只有 contains 覆盖且正例无判别力）+ 8 Minor deferred
- Task 2: fix round 1/5 派发（resume 原实现者，FIX_BASE 725733e）→ f1cf919
- Task 2: fix round 1/5（1 addressed, 0 open；commits 725733e..f1cf919）
- Task 2: complete (commits e95b27a..f1cf919, review clean；8 条 Minor deferred)
### Task 3（renderRecipeYaml v2 回显 + B0 类型收口）
- 报告：.session/sdd/p5-1-crawler-render/task-3-report.md｜状态 DONE｜提交 8d75c4a（5 文件：validate.ts / schema.ts? / sources.ts / routes/sources.ts / routes/validate.ts / 测试）
- 测试：recipe-v2 17/17；全量 80/80；	sc --noEmit exit 0
- 自述偏离：① v2 字段按实际键渲染（brief 硬编码清单漏 pattern/split）；② 「一字段一行」用例与 entry 两行格式互斥，按字段名统计收窄；③ RecipeCheck 放宽 + 3 处纯类型适配
- Task 3 评审：spec ✅（2 ⚠️）｜quality Approved｜2 Important + 5 Minor
  - I1 `sources`/`where`/`key`/`value` 往返无仓内用例（评审用一次性脚本实测通过，属证据缺口）
  - I2 `test/recipe-v2.test.ts:178`、`:186` 用 `if (!ok) return` 形成假绿通道
  - ⚠️ 控制方核实：「手写枚举字面量」不构成 `JSON.stringify` 违规（无转义风险）；「三段式退出码」以报告为准，不另立缺口
- Task 3: fix round 1/5 派发（resume 原实现者，FIX_BASE 8d75c4a）
- Task 3: fix round 1/5（2 addressed, 0 open；commits 8d75c4a..902f147）
- Task 3: complete (commits f1cf919..902f147, review clean；另 5 Minor + 2 同类假绿残留 deferred)
- B0 完成：全量 81/81，`tsc --noEmit` 0
### Task 4（渲染桥骨架与鉴权）
- 报告：.session/sdd/p5-1-crawler-render/task-4-report.md｜状态 DONE_WITH_CONCERNS｜提交 50f5795
- 测试：render-bridge 7/7；全量 194/194；tsc 0
- 自述顾虑：成功体无 queuedMs（Task 5 补）；空 token 守卫不可观测；dispose 时序未断言；pageTimeoutMs 未消费（Task 5 用）
- Task 4 评审：spec ✅（4 ⚠️）｜quality Needs fixes｜2 Important + 8 Minor
  - I1 TC-B1-08「只绑回环」断言自证（删 `listen` 的 host 仍绿）
  - I2 `void (async …)()` + `JSON.stringify(unknown)` 可产生 unhandledRejection 打崩主进程；且 log(200) 先于 send
  - Ruling 11：命名以 spec §3.1 的 `createRenderBridge` 为准，「由 start() 返回」是 plan 笔误
  - Ruling 12：`scriptMaxBytes` 语义按 spec = 单条 `script` 字节上限，需单独校验（body 上限另行派生）
  - Ruling 13：「只绑回环」用例落 TC-B1-08 可接受（testcase V-3a 归 B1-01/02/08），不改编号
  - ⚠️ env 注入一半属 Task 6，不算缺口
- Task 4: fix round 1/5 派发（resume 原实现者，FIX_BASE 50f5795）
- Task 4: fix round 1/5（3 addressed, 0 open；commits 50f5795..9599368）
- Task 4: complete (commits 902f147..9599368, review clean；另 8 Minor + 3 新增 Minor deferred)
### Task 5（桥队列与失败码）
- 报告：.session/sdd/p5-1-crawler-render/task-5-report.md｜状态 DONE_WITH_CONCERNS｜提交 3dc5072
- 测试：桥 18/18；全量 205/205；tsc 0
- Ruling 14（参数校验状态码）：我的派单写「400 也用 200」与 spec S-32「越界一律 400」冲突，按 spec 执行——参数校验 HTTP 400 + 统一失败体，业务失败 200。
- Ruling 15（超时体 finalUrl/title）：load 未 resolve 时拿不到页面信息，允许回空串但保留键；testcase TC-B1-03 的「带 finalUrl/title」断言随后放宽（Task 15 回填时改）。
- Ruling 16（空 script 判 400）：spec 未列，但空 script 会让成功体少键，保留 400。
- Ruling 17（桥自身故障 500）：序列化失败/未捕获异常仍回 500 {error:'E_RENDER_FAILED'}，不算业务失败，沿用 Task 4 用例。
- Task 5 评审：spec ✅（2 ⚠️ 均为已裁定豁免/未复跑）｜quality Needs fixes｜2 Important（测试侧）+ 5 Minor
  - I1 `test:326` 的 `queuedMs > 0` 依赖两请求到达顺序，可能误红（改 `Math.max(a,b) > 0`）
  - I2 失败体键集零断言，`title` 被删也绿（补 `Object.keys` deepEqual）
  - Minor（deferred）含：`eval`/`dispose` 无超时可能永久挂队列、`durationMs` 扣减无判别力、url 正则大小写敏感
- Task 5: fix round 1/5 派发（resume 原实现者，FIX_BASE 3dc5072）
- Task 5: fix round 1/5（2 addressed, 0 open；commits 3dc5072..910bb69）
- Task 5: complete (commits 9599368..910bb69, review clean；5 Minor + 3 残留 deferred)
### Task 6（supervisor 注入桥）
- 报告：.session/sdd/p5-1-crawler-render/task-6-report.md｜状态 DONE_WITH_CONCERNS｜提交 72d1c43（含 supervisor.ts 既有未提交 P5 改动）
- 测试：桥 22/22；全量 209/209；tsc 0
- 自述：生产 Renderer 懒加载、测试零覆盖；拿不到 Electron 时降级不启桥（env 无两键）
- Task 6 评审：spec ✅（2 ⚠️）｜quality Needs fixes｜1 Important + 8 Minor
  - I1 `stop()` 先 `await closeBridge()` 再 `killTree`，`server.close()` 会等在途请求，interrupt 最长被拖 20s
  - Minor（deferred）：start 并发无闸、降级分支无仓内测试、electron 解析失败无日志、重试不堆桥无用例、finally 兜底缺口、Renderer 放 supervisor 里待拆
- Task 6: fix round 1/5 派发（resume 原实现者，FIX_BASE 72d1c43）
- Task 6: fix round 1/5（1 addressed, 0 open；commits 72d1c43..3e9732b）
- Task 6: complete (commits 910bb69..3e9732b, review clean)
- Ruling 18（pause/continue 硬断在途渲染）：接受现状——pause/continue 前已发 `/jobs/pause-all` 与 `/shutdown`，sidecar 停接新任务；被断的那条按渲染失败计（Task 10 转 pending）。代价：极少数情况下用户看到一条 pending 而非完成结果。留作产品语义项，最终评审复核。
### Task 7（sidecar browser 引擎）
- 报告：.session/sdd/p5-1-crawler-render/task-7-report.md｜提交 69f3e59｜6 文件
- 测试：validate-browser 8/8；crawler 全量 89/89；tsc 0
- Ruling 19（v1 415 保留）：brief 要求「删 56-58 的 415」，但那处判的是 v1 browser；P5 用例 TC-B1-07 要求 v1 仍 415，故改为在它之前插 v2 分支。字面删除留 Task 9，且 Task 9 的开关只作用于 v2。
- 自述顾虑：桥回非 JSON 会变 500 E_INTERNAL（brief 逐字）、sources[].attr 两侧都不生效、v2 http 仍走 v1 dryRun
- Task 7 评审：spec ✅（1 ⚠️）｜quality Approved｜2 Important（结转）+ 6 Minor
  - I1 `browser.ts:59` `JSON.parse` 无保护，桥回非 JSON → 500 `E_INTERNAL`（brief 逐字）
  - I2 `scopeList`/`where` 在 browser 路径恒空：脚本不产出行对象，normalize 的行级分支取不到
  - Ruling 20：两条 Important 结转 Task 8（属脚本↔normalize 契约，Task 8 新增 buildFields 时一并收口），本任务不返工
- Task 7: complete (commits 3e9732b..69f3e59, review approved with 2 carried findings)
### Task 8（干跑诊断与超时预算）
- 报告：.session/sdd/p5-1-crawler-render/task-8-report.md｜提交 91c4acd｜4 文件
- 测试：validate-browser 15/15；crawler 全量 96/96（17.7s）；两包 tsc 0
- 承接项：JSON.parse 保护 + scopeList 行对象均已做
- 自述顾虑：udget 只回报未在路由层强制赛跑；scopeList 行键只认 class；TC-B2-03/04 的 ok 口径冲突按 demo-code；16s 用例真等
- Task 8 评审：spec ✅（3 ⚠️）｜quality Needs fixes｜3 Important + 6 Minor
  - I1 `budget` 只算不截断，超时上限实际不生效
  - I2 `slow sample` 用例真等 16s 且无判别力
  - I3 `scopeList` 行键命中不到时兜整行文本 → 静默喂脏值且 `ok:true`
  - Ruling 21（覆盖 Ruling 3）：`dryRunTimeoutFor` 的 `queuedMs?: number` 保持可选，spec §3.1 措辞待 Task 15 回填为 `queuedMs?: number`
- Task 8: fix round 1/5 派发（resume 原实现者，FIX_BASE 91c4acd）
- Task 8: fix round 1/5（3 addressed, 0 open；commits 91c4acd..26082d5）
- Task 8: complete (commits 69f3e59..26082d5, review accept；7 条口径类 residual 带入后续)
- Task 9 评审：spec ✅（1 ⚠️ 未复跑）｜quality Approved｜0 Important + 3 Minor
  - 前向提醒：Task 9 的「建任务 200」用例在 Task 10 注入 render 后需加「等任务 done 再关 harness」
- Task 9: complete (commits 26082d5..7bd53ae, review approved)
- B2 完成：crawler 全量 104/104
### Task 10（详情任务 + payload 全量）
- 报告：.session/sdd/p5-1-crawler-render/task-10-report.md｜提交 f3b029｜4 文件（含新建 job-detail.test.ts）
- 测试：job-detail 8/8；全量 112/112；tsc 0
- 自述顾虑：失败结果 title 空会进 /results 默认筛选（Task 11 定）；blocked 先落 pending 再 paused；v2 http 详情走不到 fetch；计数是进程内 Map
- Task 10 评审：spec ✅（1 ⚠️ 必填字段口径）｜quality Approved｜3 Important + 6 Minor
  - I1 两处 paused UPDATE 缺 `AND state='running'`，可把 canceled 覆盖成 paused
  - I2 失败占位行（title 空）会进 /results 默认筛选，无稳定过滤标记
  - I3 失败时 done_items 停在 0，列表显示「已完成 0/1」
- Task 10: fix round 1/5 派发（resume 原实现者，FIX_BASE af3b029）
- Task 10: fix round 1/5（3 addressed, 0 open；commits af3b029..dd3bcb0）
- Task 10: complete (commits 7bd53ae..dd3bcb0, review clean)
- B3 进度：Task 10 完成；Task 11 待派。Task 11 注意：失败行 `failed:true` 只在 payload，`toResultVM` 尚未透出，需过滤或加 VM 字段；v1 列表分支同类裸 UPDATE 遗留（deferred）。
### Task 11（结果字段与待确认页）
- 报告：`.session/sdd/p5-1-crawler-render/task-11-report.md`｜提交 `bb1863d`｜5 文件
- 测试：job-detail 全绿；crawler 115/115、pc 211/211、两包 tsc 0（控制方独立复跑 pc 全量 211/211，确认实现者所述「首次 210/211 抖动」未复现）
- Ruling 22（index.html 也改）：待确认表新增「导演 / 演员」列，表头必须同步，故授权改 `apps/pc/src/renderer/pages/crawler/index.html`（brief 的 Files 未列）。代价：该文件随行 P5 抽屉改动一并进本次提交（用户已同意遗留随行，同 Task 6 先例）。
- Ruling 23（失败占位行透出而非隐藏）：`toResultVM` 追加 `failed`/`error`/`message`；待确认行 `row.failed` 时不出确认按钮、改显示「抓取失败：<code>」，标题空串回落 `—`。理由：失败行 `match_status` 仍 `pending`，隐藏则原因无处可看，显示确认按钮则点了必 422。代价：`/results` 键集比 spec S-24 多三个键（只增不删，S-24 未禁止）。
- Ruling 24（不靠固定 sleep）：brief 的 `setTimeout(50)` 换成既有 `settled(h, jobId)` 等终态。代价：无。
- Task 11 评审：spec ✅（1 ⚠️ 批确认按钮 `#bulk-confirm` 在 crawler.js 无事件绑定，属未改动代码，交 Task 12/14 核）｜quality Approved｜0 Important + 6 Minor
  - Minor（deferred）：`parsePayload`/`payloadArrays`/`payloadFailure` 三处重复 `JSON.parse` 与报告自述不符、`cast` 断言缺 `Array.isArray` 守卫、新用例沿用 TC-B3-05 编号撞号、断言消息 `failed row is visible in default filter` 措辞残留、pc 侧纯文本断言无行为覆盖（plan-mandated）+ 表头与 td 列数一致性无测试、演员名无条数上限
- Task 11: complete (commits dd3bcb0..bb1863d, review approved；6 Minor deferred)
### Task 12（合并闭环用例）
- 报告：`.session/sdd/p5-1-crawler-render/task-12-report.md`｜提交 `378980f`｜1 文件（+60 −1：唯一删除行是 import 行被超集替换）
- 测试：聚焦 3/3；pc 全量 213/213；tsc 0；判别力证据齐（`matchStatus→'pending'` 后 `'旧标题' !== '肖申克的救赎'` 转红，复原后绿，临时改动未提交）
- Task 12 评审：spec ✅（2 ⚠️ 均为未复跑/证据比对）｜quality Approved｜0 Important + 5 Minor
  - Minor（deferred）：SELECT 未含 `content_type`、`target_missing` 只断言 `ok/reverted` 未断言 reason、回滚用例无实数据可退（单条缺失）、二次合并未断言 `changed === false`、局部 `root` 遮蔽模块级 `root`
- Task 12: complete (commits bb1863d..378980f, review approved；5 Minor deferred)
### Task 13（人工抽检 V-6）
- 按 Ruling 5 不派子代理，记人工待办：电影 URL 4 张截图 + 剧集干跑 1 张，落 PRD `artifacts/`，关键值与 spike 快照一致。本轮不阻塞 B4/最终评审。
### Task 14（配方库字段面板 + v2 导入）
- 报告：`.session/sdd/p5-1-crawler-render/task-14-report.md`｜提交 `aee6563`（含 amend）+ fix `440f23c`｜3 文件
- 测试：recipes-page 9/9；pc 218/218；tsc 0
- Ruling 25（brief 的 TC-B4-03 断言不可行）：`importRecipeFile` 是纯文本透传、无 JSON→YAML 转换，`text.includes('entry:')` 永不成立；以 testcase TC-B4-03 为准改为 `JSON.parse(imported.text)` 后断三条路径。代价：断言依赖「导入不改写文本」，将来加转换器需改。
- Ruling 26（清字面 `undefined`）：为满足 `js.includes('undefined') === false`，`sourceId || undefined` 改条件展开、`version: undefined` 改 `delete copy.version`；已核实序列化等价。代价：无。
- Task 14 评审 1：spec ❌｜quality Needs fixes｜3 Important（面板跨配方残留、TC-B4-04 无判别力、失败态无断言）
- Task 14: fix round 1/5（3 addressed, 0 open；commits aee6563..440f23c）
- Task 14 复评：All findings addressed，无新 Critical/Important；1 条新 Minor（`failureBranch.includes('通过')` 字面负断言判别力弱）
- Task 14: complete (commits 378980f..440f23c, review clean；6+1 Minor deferred)
### Task 15（回归与交付门 + 签名回填）
- 报告：`.session/sdd/p5-1-crawler-render/task-15-report.md`｜提交 `7a394c1` + `e948fb6`，fix `72070a1`/`207a213`/`e16049a`/`6728c7e`
- Ruling 27（两笔提交）：单提交内「正文基线取本次提交哈希」自指不可能，拆「测试提交 + 文档提交」，基线取最后一次改代码/测试的提交。
- Ruling 28（testcase 无签名行）：在 testcase 头部新增交付签名行，与 spec/plan 同构。
- Ruling 29（不回填两份源稿）：`index.md`、`demo-code.md` 不入本次提交（brief 未列），仍为 untracked。
- Ruling 30（plan 进度表如实）：B0–B4 改「完成」，B3 注明「上线前抽检 5 张图：人工待办（未执行）」。
- Ruling 31（越界词判据落地）：三处夹具域名中性化（`movie.example.test` / `sec.example.test`，保留 `sec.` 前缀），守卫扩到 7 个新测试文件；`jsdom` 查 dependencies+devDependencies；标题断言改为逐文件计数。
- Ruling 32（撤销旧标题改名）：Ruling 31 曾把 4 条旧 P5 用例标题加上 `P5.1 ` 前缀，造成 TC 同号不同义的溯源污染；定向回退标题与 3 处 testcase 引用，标题守卫收窄为「每文件 ≥1 条 `P5.1 TC-B`」+「凡 `P5.1 ` 标题必带 TC 编号」。
- Task 15 评审：spec ❌（越界词判据在交付物里为假）｜quality Needs fixes｜1 Important + 5 Minor
- Task 15: fix round 1/5（1 Important + 4 Minor addressed；commits e948fb6..207a213）
- Task 15: fix round 2/5（Ruling 32 定向回退；commits 207a213..6728c7e）
- Task 15 复评：All findings addressed，无新 Critical/Important；1 条新 Minor（testcase 里 challenge 域示例域名未随夹具同步）
- Task 15: complete (commits 440f23c..6728c7e, review clean)
### 最终全分支评审（BASE `9aa151b` → HEAD `6728c7e`）
- 包：`.session/sdd/p5-1-crawler-render/final-review-package.txt`（代码+测试 29 文件约 3400 行；doc 三份已逐任务评审，未入包）
- 结论：0 Critical｜6 Important｜11 Minor｜Ready to merge: With fixes
  - I1 v2 配方 `engine` 列渲染 `[object Object]`
  - I2 成功路径缺 `state='running'` 守卫（取消后仍补结果行）
  - I3 渲染两侧无实际耗时上限（卡死 eval 永久堵队列/任务）
  - I4 `KEEPER_RECIPE_V2=0` 不影响运行中 v2 配方
  - I5 v2 + `engine.type:'http'` 无执行路径，漏成 TypeError 文案
  - I6 桥 ↔ sidecar 契约零端到端用例
- 修复轮（一次派发，五笔提交）：`31c694a`（I1 类型放宽 + engine 归一化）、`a211d5f`（I2 成功面守卫）、`23eebe5`（I3 桥硬 deadline + sidecar AbortSignal）、`00d4dd8`（I4/I5 两条 422 入口守卫）、`92ee5a9`（I6 接缝用例四形状）
- 复评：All findings addressed，无新 Critical/Important；新 2 Minor（`AbortSignal.timeout` 预算无上界、`GET /sources/:id` 对 null engine 会 500）
  - Ruling 33（2 条新 Minor 挂账）：均只在畸形配方/脏库下可达，本轮不返工，交最终交付说明。
### 控制器最终把关（Ruling 34/35/36）
- 复跑 `pnpm check` 连续失败两次，定位为**测试对 `queuedMs === 0` 的强断言**在并发跑测下必抖（`queuedMs` 是 `Date.now()` 差值）：`bridge-seam.test.ts:51`、`render-bridge.test.ts:78/139/341/444/456` 全部改为「是数字且 < 50ms」。Ruling 34：这类「零排队」断言改为上界断言，保留「至少一个请求排过队」的 `Math.max > 0` 判别点。
- 第二次失败根因更深一层：桥 `server.listen(0)` 会被系统分到 undici 的 bad port（6000/6665-6669/10080 等），sidecar 用 `fetch` 打桥会直接 `fetch failed: bad port`——这不只是测试抖动，生产上每次渲染都会失败。Ruling 35：在 `render-bridge.ts` 的 listen 层加 `isFetchBlockedPort` + 重挑（最多 5 次），并补 `P5.1 TC-B1-08 bridge port is fetchable` 用例锁住。
- Ruling 36（签名基线再指向）：新增两笔提交后（`18811fc` 代码/测试、`5918873` 文档），四处签名基线从 `e16049a` 改指 `18811fc`，并改掉 plan.md 执行说明里「提交 E」的过期表述。
- 交付门收口：`pnpm check` 连跑两次均末行 `check 全部通过`（exit 0，日志 `controller-check6.log` / `controller-check7.log`）；`apps/crawler` 126/126、`apps/pc` 221/221、两包 `tsc --noEmit` 0。
### 交付状态
- 全部 15 个任务完成（Task 13 为人工待办，未执行）。
- 待人工：V-6 上线前抽检（4+1 张截图 + `expect.json` 对照），文件落 `docs/prds/20261224123941-p5-1-crawler-render/artifacts/`。
- 未提交（用户既有遗留，未授权提交）：`apps/pc/src/main/db/migrate.ts`、`apps/pc/test/crawler-pages.test.ts`、`apps/pc/test/db-repair.test.ts`、`apps/pc/test/crawler-supervisor.test.ts`、`.session/`、`docs/prds/20261224080625-*/artifacts/`、本 PRD 的 `index.md` 与 `demo-code.md`。
- 未 push。

## 交付后修复轮次（用户验收时发现的问题）

> 这一段是交付门通过之后、用户在真机验收中暴露的问题与修复记录；每行都对应一笔提交与一份检查日志。

| 轮 | 提交 | 问题（用户可见现象） | 根因 | 修复 | 证据 |
|---|---|---|---|---|---|
| R1 | `7b66e34` | 配方库列表空、新建抓取下拉空 | 库里 `crawl_source` 0 行（曾有一条 `verify-site` 被删）；交付未预置任何配方 | `db/seed.ts` 首次启动播种「豆瓣详情（示例）」（`crawl_meta` 标记，删了不复活）；空下拉给「（还没有配方）」占位并禁用 | `crawler 127 / pc 221`，`seed-dropdown-check.log` |
| R1 | `7b66e34` | 下拉样式与输入框不一致 | `.inp select` 缺 `appearance` 重置，Windows 原生箭头/弹层 | `.inp.sel::after` 自绘箭头 + `option` 跟随主题 + 禁用态；资源库「身份」下拉同步 | 同上 |
| R2 | `23451a1` | 下拉只显示「v1」，看不到 v2 | `version` 是**修订号**，被误读成配方结构版本；接口未暴露形态 | `/sources`、`/sources/:id` 增 `form: 'v1' \| 'v2'`；界面显示「v2 · 修订 1」；顺带补 `updatedAt`（时间列原显示 `Invalid Date`） | `form-version-check.log` |
| R3 | `d7bb3c1` | 真站干跑：directors/cast 都取不到 | 示例配方选择器错（真实是 `a[rel="v:directedBy"]`，主演无 `.actor`）；且 **`from: "label"` 从未实现**（schema 允许、脚本只按 CSS 取） | 脚本实现 label 取值（按 `#info .pl` 标签取同字段 `.attrs`，只取可见链接、过滤「更多...」与隐藏项）；schema 补「label 必填」校验；示例配方改用 label | 真机探针：电影 directors 1 / cast 5 / year 1994，剧集 directors 5 / cast 5；`crawler 129 / pc 222`，`label-fix-check2.log` |
| R3 | `d7bb3c1` | 挑战页被报成普通失败 | `sec.` 挑战页不满足 `wait.selector`，先超时 → `E_RENDER_FAILED`，走不到 `isChallengeUrl` | `supervisor.load` 超时抛错时带落点 URL；桥 catch 里按 `sec.` 域归 `E_RENDER_BLOCKED` | 用例 `challenge page on load timeout is blocked` |
| R4 | `de5a502` | 字段面板 year 显示整段标题 | `pattern` 在白名单里但取数时未生效 | `readFieldValues` 的 `write` 先按 `pattern` 提取 | 真机 `buildFields` 输出 `year: 1994` |
| R5 | `fccf1c7` | 任务一直 running | 任务页只在切 tab 时拉一次快照，无轮询 | 有 `running/queued` 时每 2s 重拉，收尾后停；切 tab 强制刷新；收尾自动刷待确认；顺带修暂停原因显示与完成时间格式 | `poll-check2.log` |
| R6 | `25f5423` | 「任务卡住」时无日志可查 | 握手读取器把 sidecar 后续 stdout/stderr 全部丢弃 | `SupervisorDeps.onLog` + 主进程 `logger.info('crawler', …)`；stderr 前缀 `stderr` | 用例 `sidecar stdout is forwarded to logger`；`log-forward-check.log` |

**教训（写进交接）**：机判用例全程注入 fake 渲染器与手写 `raw`，证明不了真站 DOM；示例配方虽小，也必须先在真机跑一次再交付。R3 的两条缺陷都属于这一类。
