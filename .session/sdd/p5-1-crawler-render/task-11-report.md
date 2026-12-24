# Task 11 报告：结果字段与待确认页（P5.1 / B3）

基线 HEAD：`dd3bcb0`（未新建分支、未 push）。仓库 `d:\Seed\video-keeper`，分支 master。

## 实现了什么（逐文件）

1. `apps/crawler/src/http/routes/results.ts`
   - 新增 `parseObject(raw)`：`JSON.parse` + 既有 `asRecord`，坏 JSON / 非对象回 `{}`（唯一 try/catch 点）。
   - 新增 `payloadArrays(raw)`：从整份 normalized 里取 `directors` / `cast`，非数组或坏 JSON 一律回 `[]`，绝不回 `undefined`。
   - 新增 `payloadFailure(raw)`：`failed: obj.failed === true`，`error` / `message` 是字符串才透出、否则 `null`。
   - `toResultVM` 追加 5 个键：`directors`、`cast`、`failed`、`error`、`message`；默认筛选（`pending,matched`）与 `willOverwrite: ['title','year']` 未动。

2. `apps/pc/src/renderer/pages/crawler/crawler.js`
   - 新增 `peopleCell(row)`：导演取 `d.name`、演员取 `` c.character ? `${c.actor} · ${c.character}` : c.actor ``，空值 `filter(Boolean)`；两段都空回 `—`，否则「导演：…；演员：…」用 `；` 拼接。
   - `loadPending` 行模板插入 `<td>${escapeHtml(peopleCell(row))}</td>`（年份与置信度之间）；标题改为 `row.title || '—'`（失败行 `title: ''` 回落 `—`）。
   - 失败占位行（`row.failed` 为真）不给确认按钮，改渲染 `<span class="muted">抓取失败：${escapeHtml(row.error ?? '')}</span>`。
   - 该文件本就带 P5 新建抓取抽屉的未提交改动，随行保留、未回退。

3. `apps/pc/src/renderer/pages/crawler/index.html`
   - 待确认表头由「标题 / 年份 / 置信度 / 操作」改为「标题 / 年份 / 导演 / 演员 / 置信度 / 操作」（Ruling 22，5 列对 5 个 `<td>`）。

4. `apps/crawler/test/job-detail.test.ts`（追加 2 条）
   - `P5.1 TC-B3-02 results vm has directors and cast`：`directors` 长度 1（消息逐字保留 `results vm has directors and cast`）、`cast` 长度 5、`willOverwrite` 深等于 `['title','year']`；按 Ruling 24 用 `createJob` → `settled(h, jobId)` 等终态后再 `GET /results`，不用固定 sleep，断言 `items[0]`。
   - `P5.1 TC-B3-05 failed result vm carries error and empty arrays`：fake 桥回 `{ ok:false, code:'E_RENDER_TIMEOUT', message:'等待 #info 超时' }` 跑一条失败任务，`GET /results?jobId=<id>` 断言 `failed === true`、`error === 'E_RENDER_TIMEOUT'`、`matchStatus === 'pending'`、`directors` / `cast` 深等于 `[]`（Ruling 23）。
   - 两个新 URL 常量 `URL_RESULTS_VM` / `URL_FAILED_ROW`：本文件有按 `sourceId:entryUrl` 记的模块级连续失败计数，用独立入口避免污染既有 5 次阈值用例。

5. `apps/pc/test/crawler-confirm.test.ts`（新建）
   - `P5.1 TC-B3-03 pending row shows actors`：直接读 `crawler.js` 文本，断言含 `row.directors`（消息逐字 `pending row shows actors`）、`row.cast`、`导演`、`peopleCell(row)`、`` c.character ? `${c.actor} · ${c.character}` : c.actor ``、`parts.length === 0 ? '—'`，且不含 `'undefined'|undefined</td>`。
   - 读文件方式与 `apps/pc/test/crawler-pages.test.ts` 首两行完全一致（`readFileSync` + `join(root, ...)`）。

## TDD 证据

### RED（先写用例，未改实现）

```
PS> cd apps\crawler; node --test test/job-detail.test.ts
✔ P5.1 TC-B2-05 dry run surfaces render code
✖ P5.1 TC-B3-02 results vm has directors and cast
✖ P5.1 TC-B3-05 failed result vm carries error and empty arrays
ℹ pass 9
ℹ fail 2
  AssertionError [ERR_ASSERTION]: results vm has directors and cast
    actual: false, expected: 1
  AssertionError [ERR_ASSERTION]: failed row is visible in default filter
    + actual: undefined, - expected: true
EXIT=1
```

红因：`toResultVM` 不回 `directors`/`cast`（`item.directors` 为 `undefined`，`Array.isArray` 假），也不回 `failed`/`error`，所以两条断言按预期失败；同时反向确认新用例确实打到 `/results` 这份 VM 而非只测 payload。

```
PS> cd apps\pc; node --test test/crawler-confirm.test.ts
✖ P5.1 TC-B3-03 pending row shows actors
ℹ pass 0 ℹ fail 1
AssertionError [ERR_ASSERTION]: pending row shows actors
    expected: /row\.directors/, operator: 'match'
EXIT=1
```

红因：`crawler.js` 里检索不到 `row.directors`（行模板还没有导演/演员列）。

### GREEN（最小实现后）

```
PS> cd apps\crawler; node --test test/job-detail.test.ts
✔ ...（11 条全绿，含 TC-B3-02、TC-B3-05 failed row）
ℹ tests 11 ℹ pass 11 ℹ fail 0
EXIT=0

PS> cd apps\pc; node --test test/crawler-confirm.test.ts
✔ P5.1 TC-B3-03 pending row shows actors (0.6799ms)
ℹ tests 1 ℹ pass 1 ℹ fail 0
EXIT=0
```

## 全量测试与 tsc

| 命令 | 末行输出 | exit |
| --- | --- | --- |
| `cd apps\crawler; node --test` | `ℹ tests 115 / ℹ pass 115 / ℹ fail 0`（基线 113 + 新 2） | 0 |
| `cd apps\crawler; npx tsc --noEmit` | 无输出 | 0 |
| `cd apps\pc; node --test` | `ℹ tests 211 / ℹ pass 211 / ℹ fail 0`（基线 210 + 新 1） | 0 |
| `cd apps\pc; npx tsc --noEmit` | 无输出 | 0 |

说明：实现后第一次 pc 全量跑出现过 `pass 210 / fail 1`（未捕获到具体用例名），随后连续 6 次全量重跑均 `211/211`；该抖动与本次改动无关（我对 pc 只改了静态文本与静态 HTML，且新用例是纯文本断言），详见「顾虑」。

## 改动文件清单

- `apps/crawler/src/http/routes/results.ts`（改）
- `apps/pc/src/renderer/pages/crawler/crawler.js`（改，含随行的 P5 抽屉改动）
- `apps/pc/src/renderer/pages/crawler/index.html`（改，含随行的 P5 抽屉改动 + 新表头）
- `apps/crawler/test/job-detail.test.ts`（改，追加 2 条用例 + 2 个 URL 常量）
- `apps/pc/test/crawler-confirm.test.ts`（新建）

提交只 `git add` 以上 5 个路径，未用 `git add -A/.`；工作区里其他未提交文件（`apps/pc/src/main/db/migrate.ts`、`apps/pc/test/crawler-pages.test.ts`、`apps/pc/test/db-repair.test.ts`、`apps/pc/test/crawler-supervisor.test.ts` 等）未纳入本次提交。

## 自审

- 未多写：没有加 `role`、没有加失败重试入口、没有改默认筛选与 `OVERWRITE_FIELDS`，也没顺手重构 `loadPending` 的其他部分。
- 解析只留一个 try/catch 入口（`parseObject`），`payloadArrays` / `payloadFailure` 各一行取值，避免把同一份 JSON 解析三遍的临时方案。
- 断言确实验证行为：TC-B3-02 打的是真实 HTTP `/results` 响应体，而不是直接读 DB payload；失败行用例同理，验证 VM 层真的透出了 `failed`/`error` 与空数组。
- 测试输出干净：无 unhandled rejection、无告警噪音，新用例无固定 sleep（`settled` 轮询终态）。

## 顾虑

1. pc 全量第一次跑出现 1 条失败且未抓到用例名，之后 6 次全量均全绿。工作区有多处其他任务的未提交改动（`db-repair.test.ts`、`crawler-supervisor.test.ts` 等，含时间/文件监听类用例），最可能的抖动源在那里，但未复现，无法定位到具体用例。
2. brief 的 pc 测试片段用 `new URL('../../../', import.meta.url).pathname.replace(/^\//, '')`，而任务说明要求「不要自创该路线」；实际 `crawler-pages.test.ts` 第 6 行用的就是这一行，故逐字照抄该文件的写法（Windows 下 `join` 处理 `D:/...` 正常，测试已绿）——按「照它的写法」执行，未自创。
3. `index.html` 表头新增列后，行模板与表头均为 5 列；未做响应式/列宽样式处理（brief 未要求）。
