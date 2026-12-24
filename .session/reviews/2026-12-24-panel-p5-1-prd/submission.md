# P5.1 PRD 轻量三方评审（配方 v2 + 渲染桥）

> 目标清单（用户给的）：`docs/prds/20261224123941-p5-1-crawler-render/index.md`、`docs/prds/20261224123941-p5-1-crawler-render/demo-code.md`
> 目标类型：PRD → 修 P0（实际按「导致交付不可核」从高处理，P1 一并修完）
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | 0/6/1、0/6/5、0/4/2（合并去重后 0/15/8） | QA PASS（但列 6 张 P1）、AU FAIL、ACT FAIL | 见下「问题卡」中「已修」各条：§1.1/§1.3 取数命令重写、§3.1 改动面改逐文件清单并加 `Renderer` 注入缝与干跑上限、§4 B0/B1/B3 判据重写、§5.2 拆 V-3a–V-3d 与新增 V-5b/V-5c、V-6 降为抽检、§6 补两行风险、§7 遗留 3/4、demo-code §1.1/§2/§3/§5 |
| 2 | 三席定向复核 | 0/0/2（2 处交叉引用/落点漏项） | QA 未一致（卡 6）、AU 未一致（卡 2、6）、ACT 未一致（卡 1） | §4 B3 出口补 V-5c；F-6 批次改「上线前」；V-5b 拆出 pc 侧 V-5c 并给用例文件；§3.1 补 `recipe/schema.ts`；demo-code B2 补 `jobs.ts`、待确认列移到 B3；V-4 加慢样本断言；§7 遗留 3 注明 expect 文件 B0 才建 |
| 3 | 三席定向复核 | 0/0/1 | QA / AU / ACT 均「无未闭合 P0/P1」 | V-6 行内交叉引用补 V-5c（两席同报的 P2，顺手改一处字面） |

## 问题卡

| 编号 | 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 | 状态 |
|---|---|---|---|---|---|---|---|
| C-01 | P1 | index.md:183（原） | 「断言无 token → 401、`wait` 超时 → `E_RENDER_TIMEOUT`、挑战页 → `E_RENDER_BLOCKED`、同时 2 个请求时第二个在第一个结束后才开始」 | §5.2 V-3；`apps/pc/package.json:20` `"test": "node --test"` | 一条判据打包 4 个独立断言；且 `node --test` 下没有 Electron 运行时，真 `BrowserWindow` 起不来，判据不可执行 | 拆 V-3a–V-3d；§3.1 增加 `createRenderBridge({ renderer })` 可注入接口，用例注入 fake | 已修 |
| C-02 | P1 | index.md:186（原） | 「手工：在应用内用 `https://movie.douban.com/subject/1292052/` 与 …各跑一遍，记录 4 张截图」 | §5.2 V-6；§1.3 实测 | B3 唯一验收依赖豆瓣实时站点，无降级路径；§6 只豁免 B0–B2 | B3 出口改离线快照 + fake 桥（V-5/V-5b/V-5c）；V-6 降「上线前抽检，不作 B3 出口」 | 已修 |
| C-03 | P1 | index.md:184（原） | 「断言 `body.status === 200`、`body.fields.directors.count === 1`」 | §5.2 V-4；既有约定 `res.status` + 正文 | 响应正文没有 `status` 键；「不再 415」未落成断言 | 改 `res.status === 200`、`res.body.error === undefined` | 已修 |
| C-04 | P1 | index.md:185（原） | 「`payload.characters['蒂姆·罗宾斯'] === '安迪·杜佛兰'`」 | demo-code §2 与 §4 自比 | 契约示例的 `normalized` 没有 `characters`，payload 存哪些键未定 | demo-code §2 补 `characters`，写明 payload = 整份 normalized | 已修 |
| C-05 | P1 | index.md:181-182（原） | 「`validateRecipe(v1Sample).ok === true`」「`targetOf(seriesRaw, 'Movie')`」 | 仓内实际导出为 `checkRecipeObject`/`checkRecipeText` | 被断言的两个函数不存在，判据无法复跑 | V-1 改用仓内函数并加「解析→回显→再解析」；V-2 注明 `targetOf` 由 B0 在 `recipe/normalize.ts` 新增 | 已修 |
| C-06 | P1 | index.md:172（原） | 「F-5 … 待确认列表能看到导演/演员/角色 | V-5」 | §5.1 F-5 | V-5 只断言 DB payload，待确认列表渲染无机判，漏做也能过 | 增 V-5b（crawler 侧 `/results`）与 V-5c（pc 侧页面用例） | 已修 |
| C-07 | P1 | index.md:33-34（原） | 「命令 `Get-ChildItem … \| Measure-Object` → 输出首行 `crawler_src_files=38`」 | §1.1 取数方式 | `Measure-Object` 首行是 `Count : 38`，按所写命令复跑不出该输出 | 改贴真实命令（`$n = (…).Count; "crawler_src_files=$n"`）与输出 | 已修 |
| C-08 | P1 | index.md:64（原） | 「值：0 命中 / 证据：仅 `artifacts/spike/recipe-douban-subject.json` 一个文件」 | §1.2 | 值与证据互斥；命令未限定目录 | 改为「`apps/` 下 0 文件；`docs` 下 3 文件」并给命令 | 已修 |
| C-09 | P1 | index.md:70（原） | 「输出首行 `last=HTTP:200 URL:https://sec.douban.com/c?r=...&a=1`」 | §1.3 | curl `-w` 写在 body 之后是末行；命令省略号导致不可复跑 | 贴完整命令与实测输出（`bytes=2964 info=0 celeb=0 h1=0 title=0`） | 已修 |
| C-10 | P1 | index.md:122（原） | 「sidecar 4 个文件（…`http/routes/{validate,jobs}.ts`…）」 | §3.1 改动面 vs §2 目标 5、§4 B3 | 实列 5 个却写 4；漏 `recipe/schema.ts`、`recipe/validate.ts`、`http/routes/results.ts` 与页面 | 改四组逐文件清单（主进程 2 / sidecar 6 / 配方层 2 / 渲染层 2） | 已修 |
| C-11 | P1 | demo-code.md:28 | 「`"poster": { "from": "attr", …}`」 | demo-code §1.1 与 `runner.ts:146` | v1 已用 `type:'attr'`，同一语义两套写法，B0 双形态解析会歧义返工 | §1.1 增行：两种写法等价并存，同写按 `from` 生效 | 已修 |
| C-12 | P1 | index.md:83-88（原） | 「与 P5 的 Q-2（「不装 Playwright…」）：本 PRD 不推翻」 | P5 §7 遗留 1 | P5 遗留明确要求「接 browser 引擎时再定 Chromium 下载源」，本轮 Q-1 方向相反却未声明作废 | 上游核对加第 7 条；§7 增遗留 4（B0 回写 P5） | 已修 |
| C-13 | P1 | index.md:99（原） | 「保存后能直接用于「新建抓取」」 | `recipe/validate.ts:34` `lines.push(\`engine: ${recipe.engine}\`)` | 回显只写 v1 键，v2 配方编辑保存会静默丢 `transforms`/`sources`/`entry` | B0 给 `renderRecipeYaml` 加 v2 分支；V-1 加「解析→回显→再解析」等价断言；§6 补风险行 | 已修 |
| C-14 | P1 | index.md:119（原） | 「并发 1、单页上限 20s」 | `runner.ts:25` `DRY_RUN_TIMEOUT_MS = 15000` | 干跑上限比配方 `wait.timeoutMs=20000` 短，慢站第一步就超时 | 干跑上限改 `max(桥单页上限, wait.timeoutMs) + 5s`；V-4 加 16s 慢样本断言 | 已修 |
| C-15 | P2 | index.md:119（原） | 「失败回 `{ ok:false, code:'E_RENDER_TIMEOUT'\|'E_RENDER_BLOCKED'\|'E_RENDER_FAILED' }`」 | §5.2 V-3a | 缺 `E_RENDER_UNAUTHORIZED`，验收判据无依据 | §3.1 补「鉴权失败 401 + `E_RENDER_UNAUTHORIZED`」 | 已修 |
| C-16 | P2 | demo-code.md:164（原） | 「失败响应（状态码一律 200…）」 | 同节 :172 的 401 行 | 契约自相矛盾 | 改「业务错误 200；鉴权失败 401」 | 已修 |
| C-17 | P2 | index.md:71（原） | 「输出 `code=HTTP:302 len=0`（脚本在 `Substring` 处报索引异常…）」 | §1.3 | 数字出自自认报错的脚本 | 换不报错命令重取：`http_code=302` | 已修 |
| C-18 | P2 | index.md:222（原） | 「B0 落地时按 Q-7 修正 `artifacts/spike/recipe-run-series.json` 的 `target`」 | demo-code §4 与 `schema.ts:3` 枚举 | 就地改基线会失去独立性；电影 `movie` 同不合枚举却未提 | 不改原件，B0 另存 `recipe-run-series.expect.json`，并列出电影同样问题 | 已修 |
| C-19 | P2 | index.md:154（原） | 「保留 v1 解析分支，v2 语法校验开关关闭即回旧行为」 | §4 B0 回滚列 | 开关无名字；`targetOf` 无落点 | 命名 `KEEPER_RECIPE_V2=0`；demo-code §5 补 `recipe/normalize.ts` | 已修 |
| C-20 | P2 | index.md:186（原） | 「记录 4 张截图（干跑字段、任务、待确认、资源库页）」 | §5.2 V-6 | 双站点 × 4 图手工量与收益不匹配 | 电影 4 图 + 剧集只 1 张干跑图；V-6 已降为抽检 | 部分采纳，见残余 P2 |

## 未闭合项

无。三席在第 3 轮均签「无未闭合 P0/P1」。

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 3 轮复核：上轮唯一未闭合的卡 6（V-5b 跨侧无命令）已拆成 V-5b/V-5c，B3 出口与 F-5 同步挂接 |
| reviewer-audit | 无未闭合 P0/P1 | 第 3 轮复核：卡 2（F-6 与「不作 B3 出口」冲突）与卡 6 均已闭合；仅剩 V-6 行内交叉引用漏 V-5c 的 P2，已顺手改 |
| reviewer-actuary | 无未闭合 P0/P1 | 第 3 轮复核：卡 1（改动面清单漏 `recipe/schema.ts`、`jobs.ts`）已闭合，卡 4 残留（V-4 无慢样本断言）已补，卡 5 转残余 P2 |

## 残余 P2

- C-20 · 剧集侧仍留 1 张干跑截图：B3 出口已改离线判据，截图只用于上线前抽检，再压缩收益有限，记账不修。
- §7 遗留 3 的 `recipe-run-series.expect.json` 当前不存在（B0 建）：V-6 抽检前无对照件，属交付顺序问题，不阻塞机判门，记账不修。
