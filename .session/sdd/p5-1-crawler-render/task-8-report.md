# Task 8 报告：干跑的字段诊断与超时上限（B2）

- 提交：`91c4acd feat(p5.1): 干跑字段诊断与超时预算放大`（只提交本任务 4 个文件；工作区里 P5 轮的未提交改动原样未动）
- 批次 / TC：B2｜TC-B2-01、TC-B2-03、TC-B2-04
- 环境：Windows + PowerShell 5.1，Node v24.22.2，`node --test`（无第三方依赖新增）

## 1 实现

### 1.1 `dryRunTimeoutFor`（`apps/crawler/src/engine/runner.ts:31`）

```ts
export function dryRunTimeoutFor(recipe: Recipe | RecipeV2, queuedMs?: number): number {
  const engine = recipe.engine
  if (typeof engine !== 'object' || engine === null || engine.type !== 'browser') return DRY_RUN_TIMEOUT_MS
  return engine.wait.timeoutMs + (queuedMs ?? 0) + 5000
}
```

- 公式按控制方裁定：`wait.timeoutMs + queuedMs + 5000`，`queuedMs` 缺省 0。
- v1 / v2-http 仍回 `DRY_RUN_TIMEOUT_MS`（15000），不再有「browser 也硬套 15s」的问题。
- 落 `runner.ts` 而非 `browser.ts`，避免 `runner ↔ browser` 循环 import（brief 指定）。
- **与 brief 代码的差异**：brief 写 `if (!('entry' in recipe) || ...)`，但 TC-B2-03 公式用例传的是 `{ engine: { type: 'browser', wait: {...} } }`（**没有 `entry`**）且期望 25000；按 brief 原文会落 `15000` 而红。改用「`engine` 是对象且 `type === 'browser'`」判据，三种入参（`0` / `8000` / `undefined`）全绿，v1 的字符串 `engine` 与 v2-http 仍 15000。
- `dryRun()` 新增 `queuedMs?: number` 入参，预算改走 `dryRunTimeoutFor(opts.recipe, opts.queuedMs)`（`runner.ts:249-255`）。
- `Ruling 3`（`progress.md` 里「`queuedMs` 必填」）与 brief 的 `queuedMs?` 冲突：本任务按父任务正文「`queuedMs` 缺省 0」与 brief 实现成**可选**——TC-B2-03 显式调 `dryRunTimeoutFor(recipe, undefined)`，必填签名会直接过不了 `tsc`。

### 1.2 `buildFields`（`apps/crawler/src/engine/browser.ts:106`）

按 brief 逐字实现：每个字段键必现；`values.length === 0` → `{ value: null }` + `fieldErrors` 里一条 `fields.<key>：没有取到值（selector=…）`；单值且非 `list`/`scopeList` → `{ value }`；其余 → `{ count, sample: values.slice(0, 3) }`。取值一律复用 Task 2 的 `readFieldValues(field, raw, key)`（`sources`/`unique`/`drop`/`scopeList`/`where` 的语义只有一份）。

### 1.3 `runBrowser` 的两处加固（`browser.ts:78-101`）

1. **JSON 保护**（承接 Task 7 的 Important-1）：`JSON.parse(await res.text())` 包进 `try`，非 JSON / 非对象 / 空体 → `{ ok: false, code: 'E_RENDER_FAILED', message: '渲染桥响应不是 JSON（<前 80 字>…）（HTTP 200）' }`；空体走 `'渲染桥响应空响应体（HTTP …）'`。不再抛异常落 500 `E_INTERNAL`。
2. **`queuedMs` 透传**：成功体新增 `queuedMs: Number(body.queuedMs ?? 0)`（`browser.ts:101`），`RenderOutcome` 成功分支加可选 `queuedMs`。桥本来就回这个字段（`apps/pc/src/main/crawler/render-bridge.ts:276` 起），此前被丢弃，导致预算公式拿不到排队时长。桥自身的超时口径没动：`createRender` 仍传 `recipe.engine.wait.timeoutMs`。

### 1.4 `compileRecipeScript` 产出行对象（承接 Task 7 的 Important-2，`browser.ts:37-52`）

每个带 `scopeList` 的字段，除原有 `out[key]` 外额外产出 `out[scopeList.selector] = 行对象数组`，行对象的键约定：

- 行整体文本登记在 `scopeList.item` 名下；
- 行内元素（含行本身）按 **class 名**逐个登记文本（`.name` → `row.name`、`.role` → `row.role`）；
- `key` 名若没被任何 class 命中，退回登记行整体文本（有值总比空好）。

这样 `normalizeRecipe` 的行级分支（`row[key]` / `row[value]` / `row[where.scope]`，见 `apps/crawler/src/recipe/normalize.ts:49-53`、`:92-99`）能取到值，`where` 过滤也能生效——此前 browser 路径下 `rows` 恒空，`characters`/`cast` 静默为空。同时给顶层选择器数组加了 `typeof s === 'string' && s !== ''` 过滤（纯 `scopeList` 字段的 `selector` 为 `null`）。

### 1.5 干跑响应（`apps/crawler/src/http/routes/validate.ts:59-86`）

- 成功与失败统一一条返回：`ok / itemCount / samples / selectorErrors / fieldErrors / recipeErrors / fields / normalized / timedOut / durationMs / budget / draftId`（失败多一个 `renderCode`）。
- `fieldErrors` 换成机判形态 `{ keyPath, message }`（`keyPath` 取 `message` 里 `：` 之前的部分，如 `fields.directors`）；桥失败时先插一条 `{ keyPath: 'engine.render', message: <桥的可读原因> }`，保留 Task 7 的可读失败面（TC-B2-05 走的是这条）。
- `budget = dryRunTimeoutFor(recipe, outcome.queuedMs)`（`validate.ts:67`）——响应里能直接看到上限，排队样本 8000ms 时为 33000。
- `draftId` 改成**恒有**（`validate.ts:83`）：控制方裁定「v1 七键一个不删」比 brief 的「仅成功时给」更严，且 `DraftStore.put` 只写内存（`apps/crawler/src/draft/store.ts:21`），不影响「干跑不写库」。
- `normalized` 仍是 `normalizeRecipe` 的原样输出（`title` / `year` / `episodes` / `characters` / `directors` / `cast`），失败时 `{}`。

## 2 TDD RED / GREEN

### RED（先跑，后实现）

1. 只写用例时：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → 首行 `SyntaxError: The requested module '../src/engine/runner.ts' does not provide an export named 'dryRunTimeoutFor'`，`ℹ fail 1`，退出码 `1`（brief Step 2 预期的那条）。
2. 只补上 `dryRunTimeoutFor` 再跑：`ℹ tests 15 / pass 10 / fail 5`，退出码 `1`，红点正是待实现的行为：
   - `bridge HTML body is readable failure`：`SyntaxError: Unexpected token '<', "<html><bod"... is not valid JSON`（`browser.ts:59` 旧代码）；
   - `scopeList rows feed characters`：`false !== 3`（`脚本按 scopeList.selector 产出行对象数组`）；
   - `fields directors count 1`：`TypeError: Cannot read properties of undefined (reading 'directors')`（`res.body.fields` 为 `undefined`）；
   - `queued sample counted in budget`：`undefined !== 33000`；
   - `fields all keys present`：`Cannot convert undefined or null to object`（`Object.keys(undefined)`）。

### GREEN

- 单文件：`cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` → `ℹ tests 15` / `ℹ pass 15` / `ℹ fail 0`，末行 `0`。
- 全量：`cd apps\crawler; node --test; $LASTEXITCODE` → `ℹ tests 96` / `ℹ pass 96` / `ℹ fail 0`，末行 `0`。
- 类型：仓库根没有 `tsconfig.json`，按包跑 `cd apps\crawler; npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` → `0`；另跑 `cd apps\pc; npx tsc --noEmit -p tsconfig.json` → `0`（`RenderOutcome` 加的是可选字段，pc 侧 `render-bridge.ts` 不受影响）。

## 3 改了哪些文件

| 文件 | 改动 |
|---|---|
| `apps/crawler/src/engine/runner.ts` | 新增 `dryRunTimeoutFor`；`dryRun` 增 `queuedMs` 入参并改走预算函数 |
| `apps/crawler/src/engine/browser.ts` | `compileRecipeScript` 产出行对象；`runBrowser` 加 JSON 保护与 `queuedMs`；新增 `buildFields`；`RenderOutcome` 成功分支加 `queuedMs?` |
| `apps/crawler/src/http/routes/validate.ts` | browser 干跑响应补 `fields`/`normalized`/`timedOut`/`durationMs`/`budget`，`fieldErrors` 变 `{ keyPath, message }`，`draftId` 恒有 |
| `apps/crawler/test/validate-browser.test.ts` | 追加 7 条用例（见下），文件顶部补 3 个 import |

新增用例（全部 `P5.1 ` 开头并含 TC 编号）：

- `P5.1 TC-B2-01 fields directors count 1`（brief 逐字）
- `P5.1 TC-B2-01 bridge HTML body is readable failure`（承接项 1 的用例）
- `P5.1 TC-B2-01 scopeList rows feed characters`（承接项 2 的用例）
- `P5.1 TC-B2-03 timeout budget formula`（brief 逐字）
- `P5.1 TC-B2-03 slow sample not timed out`（brief 逐字，真等 16s）
- `P5.1 TC-B2-03 queued sample counted in budget`（brief 缺的「排队样本仍 ok:true」+ `budget === 33000`）
- `P5.1 TC-B2-04 fields all keys present`（brief 逐字）

## 4 两条承接项的处置

1. **`JSON.parse` 保护**：已做，`browser.ts:78-93`；用例 `bridge HTML body is readable failure` 覆盖 HTML 与空体两种，判 `ok === false` / `code === 'E_RENDER_FAILED'` / `message` 含 `不是 JSON`、`HTTP 200`、`空响应体`。
2. **`scopeList` / `where` 不静默取空**：已做，脚本按 `scopeList.selector` 产出行对象数组，行内文本按 class 名登记；用例 `scopeList rows feed characters` 用 `new Function('document', script)` 在桩 DOM 上真跑一遍生成脚本，再 `normalizeRecipe` 断言 `characters['蒂姆·罗宾斯'] === '安迪·杜佛兰'`、导演行被 `where.startsWith:饰` 剔掉、`cast` 只留两名演员并配上角色。**限制**：键映射只认 class 名 + `item` + `key` 兜底，够跑通 `key`/`value`/`where.scope` 都是 class 名的配方；豆瓣 `#info span.actor` 那种「演员名在没有 class 的 `<a>` 里、角色在同级文本节点」的形态还需一次真站点抽检（见顾虑 2）。

## 5 自查发现

1. **brief 内部矛盾：TC-B2-03 与 TC-B2-04 的 `ok` 口径互斥。** 两条用例的 fake 桥都只回 `title`（v2 配方声明 `title`/`directors`/`cast` 三个字段），TC-B2-03 断言 `ok === true`、TC-B2-04 断言 `ok === false`。按 demo-code `:134`「判定 `ok`：`itemCount > 0` 且 `selectorErrors` 与 `fieldErrors` 均为空」只能二者取一。处置：**保留语义口径**（缺字段就 `ok:false`，与 TC-B2-04 一致），把 TC-B2-03 的 fake 桥样本补全成 `title`+`directors`+`cast`（用例意图是「慢样本不判超时」，与缺字段无关）。同理修了 Task 7 遗留的 `browser dry run writes nothing`（它断言 `ok:true` 但 fake 只回 `title`），只补 fixture、断言一字未改。
2. **`ok` 现在是 `outcome.ok && fieldErrors.length === 0`**（`validate.ts:71`），比 Task 7 的「渲染成功即 ok」严。这是 demo-code 的口径，也是 TC-B2-04 的判据；副作用是「渲染成功但字段全空」的配方在页面上会被判不合格——与干跑的本意一致。
3. ~~**`slow sample not timed out` 的判别力有限**~~ → **fix round 1 已修（§7.2）**：原先路由只回报 `budget`、不竞速，该用例即便预算写错也照样绿；现在补了竞速（§7.1）+ `budget >= 16000 + 5000` 下界断言，预算退回 15s 必红。
4. **`sample ≤ 3`**：`buildFields` 用 `slice(0, 3)`，用例断 `fields.cast.sample.length <= 3` + `directors.count === 1`（`list: true` 走 count 分支而不是 value 分支）两处都验到了。
5. 未新增第三方依赖；命令全用 `;` 串联；未触碰 `apps/pc` 与 P5 轮的未提交改动。

## 6 顾虑

1. ~~**预算没有在路由层强制**~~ → **fix round 1 已修（§7.1）**：原先 `budget` 只是「算出来、回报出去」，没有竞速，超时上限对真干跑没有约束力。
2. **scopeList 行键约定是我定的**（class 名 + `item`；~~`key` 兜底~~ 已在 fix round 1 按 §7.3 删掉），schema 里没有「行内字段 → 选择器」的映射位。真站点（豆瓣 `.celebrities .celebrity` 里 `name` 挂在无 class 的 `<a>`、`role` 是 `span.role` 文本）能否一次取对，需要 Task 12/13 的真站点抽检确认；若不成立，最小扩展是给 `scopeList` 加 `fields: { name: '<css>', role: '<css>' }` 之类的行内选择器表。
3. **`scopeList rows feed characters` 用 `new Function` 在桩 DOM 上跑生成脚本**：覆盖的是「脚本产出的行对象形状」这一层，不是真浏览器 DOM 语义（`querySelectorAll('*')`、`classList` 都是桩）。真实选择器引擎的差异（大小写、`:scope` 之类）测不到。
4. ~~**`validate-browser.test.ts` 现在要真等 ~16s**~~ → **fix round 1 已修（§7.2）**：原 `while (Date.now() - at < 16000)` 已删，改由 fake 桥直接回 `durationMs: 16000`；全量 `ℹ duration_ms` 由 `17723.3741` 降到 `7169.787`。
5. **`fields` 里 `characters` 的形态与 demo 不一致**：demo-code `:117` 期望 `{ value: { 演员: 角色 } }`，brief 的 `buildFields` 对 `scopeList` 字段走 `count`+`sample`。按 brief 实现（brief 是逐字要求），页面若想拿映射得读 `normalized.characters`。

---

## 7 fix round 1（评审 3 条 Important）

- 提交：`26082d5 fix(p5.1): 干跑预算真竞速、慢样本去真等、行对象不兜整行`（只含允许的 4 个文件）
- 逐条覆盖命令与输出见 §7.4；三条都做了「造红 → 复原」的判别力验证

### 7.1 Important 1：预算真参与竞速

改了什么：

- `apps/crawler/src/engine/runner.ts:230` 把既有的私有 `withTimeout` 导出（同一实现，无新逻辑），注释写明「光算不竞速等于没约束」。
- `apps/crawler/src/http/routes/validate.ts:63-65`：`const limitMs = dryRunTimeoutFor(recipe)` → `await withTimeout(render(recipe, url), limitMs)`；`outcome === 'timeout'` 时回 HTTP 200 + `ok:false` / `timedOut:true` / `itemCount:0` / `fields` 每键 `value: null`（`buildFields(recipe, {})` 产出）/ `fieldErrors[0] = { keyPath: '', message: '干跑超预算（5001ms）' }`（`validate.ts:75`）+ `renderCode: 'E_RENDER_TIMEOUT'` + `budget` + `draftId`（v1 七键仍齐）。
- 竞速用的上限是 `dryRunTimeoutFor(recipe)`（入队前拿不到 `queuedMs`，按 0 算）；成功返回后报告里的 `budget` 仍按 `wait.timeoutMs + queuedMs + 5000` 重算（`validate.ts:94`），两处口径差异见 §7.5。

新用例 `P5.1 TC-B2-03 over budget is timed out`（`apps/crawler/test/validate-browser.test.ts:342`）：fake `render: () => new Promise<never>(() => {})` 永不 resolve，配方 `wait.timeoutMs: 1`（预算 `1 + 0 + 5000 = 5001ms`），断言 `status 200` / `timedOut === true` / `ok === false` / `itemCount === 0` / `budget === 5001` / `elapsed < budget + 1000` / `fields` 键集齐且 `directors.value === null` / `fieldErrors[0].keyPath === ''` 且 message 含「干跑超预算」。单测复跑该条 `5150.7889ms`（≈ 预算，不真等大数）。

**判别力（实测造红）**：把 `dryRunTimeoutFor` 临时改成两条分支都 `return DRY_RUN_TIMEOUT_MS`（即退回固定 15s）→ `node --test test/validate-browser.test.ts` 输出 `✖ P5.1 TC-B2-03 timeout budget formula`、`✖ slow sample not timed out`、`✖ over budget is timed out`（该条涨到 `15123.3865ms`）、`✖ queued sample counted in budget`，`ℹ pass 14 / ℹ fail 4`，退出码 `1`；还原后 `ℹ pass 18 / ℹ fail 0`，退出码 `0`。

### 7.2 Important 2：删掉 16s 真等

改了什么：`apps/crawler/test/validate-browser.test.ts:321` 的 `while (Date.now() - at < 16000)` 删除，fake 桥立即返回 `durationMs: 16000`；断言改为 `res.body.durationMs === 16000`、`ok === true`、`timedOut !== true`、`budget >= 16000 + 5000`（真实值为 `20000 + 0 + 5000 = 25000`）。该条用例耗时由 `16275.2009ms` 降到 `146.9346ms`（单测复跑：`node --test --test-name-pattern "slow sample not timed out" test/validate-browser.test.ts`）；全量 `ℹ duration_ms` `17723.3741` → `7169.787`。

**判别力（实测造红）**：同上一条预算 mutation → `✖ slow sample not timed out`（`budget >= 21000` 断死固定 15000 的实现）。这一条把「预算写错会红」从「靠 16s 真等碰运气」变成「靠数值下界必红」。

### 7.3 Important 3：行对象不再兜整行文本

改了什么（取裁定里的第一种：不打标、直接判缺失）：

- `apps/crawler/src/engine/browser.ts:36-37`：`readRows` 删掉 `put(keyName, textOf(rowNode))`，脚本不再把整行文本当成缺失 key 的值；`FIELDS` 里的 `key` 也随之删掉（脚本侧不再需要）。行内元素仍按 class 名登记，`scope.item` 仍登记行整体文本（那是显式声明的键名，不是缺失兜底）。
- `apps/crawler/src/engine/browser.ts:114`：`buildFields` 对空值的 `scopeList` 字段给专门原因 `fields.<名>：行内找不到 <key>（scopeList.selector=<选择器>）`，配合 `value: null` 让 `ok` 落 `false`。
- 两条新用例：
  - 脚本层 `P5.1 TC-B2-01 scopeList row does not fall back to whole row text`（`validate-browser.test.ts:269`）：行内只有 `class=role`，断言 `row.name === undefined`、`row.role` 正常。
  - 路由层 `P5.1 TC-B2-01 scopeList row missing key class makes dry run fail`（`validate-browser.test.ts:367`）：raw 是脚本产出的行（没有 `name` 这一格），断言 `ok === false`、`fields.cast.value === null`、`fields.cast.count === undefined`、`fieldErrors` 有 `keyPath === 'fields.cast'` 且 message 含「行内找不到 name」。

**判别力（实测造红）**：临时在 `readRows` 里加回 `put('name', textOf(rowNode))`（旧兜底，用例 key 为 `name`）→ `✖ P5.1 TC-B2-01 scopeList row does not fall back to whole row text`，`ℹ pass 17 / ℹ fail 1`，退出码 `1`；还原后 `ℹ pass 18 / ℹ fail 0`，退出码 `0`。路由层那条断的是 `ok`/`value`/`keyPath`，把 §7.3 的 `buildFields` 专用原因改回通用文案会红。

### 7.4 复跑（三段式）

| 命令 | 输出（首行/末值） |
|---|---|
| `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | `ℹ tests 18` / `ℹ pass 18` / `ℹ fail 0` / `ℹ duration_ms 6118.8761`，末值 `0` |
| `cd apps\crawler; node --test; $LASTEXITCODE` | `ℹ tests 99` / `ℹ pass 99` / `ℹ fail 0` / `ℹ duration_ms 7169.787`，末值 `0`（上轮同为 99 条时 `17723.3741`） |
| `cd apps\crawler; npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` | 末值 `0` |
| `cd apps\pc; npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` | 末值 `0`（`RenderOutcome` 未改形状，只多导出 `withTimeout`） |

### 7.5 新增顾虑（fix round 1 引入）

1. **竞速上限与报告的 `budget` 口径不一致**：竞速用 `dryRunTimeoutFor(recipe)`（`queuedMs` 按 0），报告的 `budget` 用桥回的 `queuedMs` 重算。排队 8000ms 时报告 33000/竞速 25000——理论上一次重度排队（`queuedMs` 逼近 5000 以上）会在桥还没渲染完时被判「干跑超预算」。桥自身仍按 `wait.timeoutMs` 回 `E_RENDER_TIMEOUT`，所以不会给出错结论，只会提前放弃。要根治需把排队时长改由 sidecar 侧计时或在请求里带预估，属契约改动。
2. **超预算 body 的 `fieldErrors` 比裁定多**：裁定给的最小形状是单条 `{ keyPath:'', message:'干跑超预算（<budget>ms）' }`，实现里在其后追加了逐字段「没有取到值」（与 §5 第 1 轮裁定「没取到要在 fieldErrors 补 keyPath」一致）。若判据要求 `fieldErrors.length === 1`，需回退成只留预算那条。
3. **`over budget` 用例真等约 5s**：预算公式里的 `+5000` 常量决定了最小可测预算就是 5001ms（`wait.timeoutMs` 最小取 1），这条用例单条占用约 5s，是全量时长的主要来源。想降到毫秒级得让预算可注入（如 `EngineDeps` 加字段），但那要改 `apps/crawler/src/http/types.ts`，超出本轮允许改动的 4 个文件。
