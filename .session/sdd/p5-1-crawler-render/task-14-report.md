# Task 14 报告：配方库字段面板与 v2 导入（P5.1 / B4）

- 分支：master（未新建分支、未 push）
- 提交前 HEAD：`378980f`

## 实现了什么（逐文件）

### `apps/pc/src/renderer/pages/recipes/index.html`
- 试跑区（`#trial` 内、`#trial-samples` 之前）插入字段面板：`section.trial#fields-panel[data-fields][hidden]`，内含 `p.hintline`（标题「字段面板」）、`ul#fields-body`、`p#fields-error[hidden]`。

### `apps/pc/src/renderer/pages/recipes/recipes.js`
- 新增 `fieldLine(label, entry)`：按 `buildFields` 的三种形状渲染一行 —— `{count, sample}` → `N 条（a / b / c）`；`{value}` → 值；`{value: null}` / 缺键 → `未取到`。所有插入 DOM 的外部字符串走既有 `escapeHtml`（`ui.js` 中签名 `escapeHtml(value)`，内部 `String(value ?? '')`）。
- 新增 `renderFields(body)`：`body.fields ?? null` 为 null（v1 干跑响应无 `fields`）→ 面板 `hidden`、`#trial-samples` 复原可见，旧样本列表零改动；有 `fields` → 面板显示、样本列表隐藏，导演/演员两行优先，其余键按 `Object.keys` 顺序追加；`fieldErrors` 渲染到 `#fields-error`（空数组即隐藏）。
- `runTrial` 成功分支接上：`body.ok === false && fieldErrors.length > 0` 时用 `setSaveState(fieldErrors.map(...))` 保持保存禁用；随后 `renderFields(body)`；样本行改为 `escapeHtml(s.title)` / `escapeHtml(s.year ?? '')`。
- 为满足 brief 明定的 `js.includes('undefined') === false`（TC-B4-02），清掉文件里两处字面 `undefined`，行为等价：
  - `parseRecipe`：`sourceId: el('recipe-id').value || undefined` → `const sourceId = el('recipe-id').value` + `...(sourceId === '' ? {} : { sourceId })`（空值时键一样被省略）。
  - `duplicate`：`openDrawer({ ...item, ..., version: undefined })` → 先建 `copy` 再 `delete copy.version`（`state.editing.version` 仍为 undefined，`baseVersion` 仍不上送）。

### `apps/pc/test/recipes-page.test.ts`
- 文件末尾追加 TC-B4-01 / 02 / 03 / 04 四段，复用文件已有的 `html` / `js` 常量与 `tempRecipe` / `importRecipeFile` / `readFileSync`，无新增 import、无重复 helper。
- TC-B4-03 一行断言偏离 brief（见「自审发现」第 1 条）。

## TDD 证据

### RED（实现前）
命令：`cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` → exit `1`

```
✔ P5 TC-B4-05 / 06 / 07 / 08
✖ P5.1 TC-B4-01 v2 field panel container
✖ P5.1 TC-B4-02 trial shows field errors
✖ P5.1 TC-B4-03 json import keeps v2 fields
✖ P5.1 TC-B4-04 v1 recipe falls back to samples
ℹ tests 8 / pass 4 / fail 4
```

失败断言与原因：
- TC-B4-01：`AssertionError: v2 field panel container` —— `index.html` 里没有 `data-fields`，也没有 `id="*fields"`（`/id="[^"]*fields/` 不匹配）。
- TC-B4-02：`/body\.fields \?\? null/` 不匹配 —— 旧 `runTrial` 只写 `body.samples`，无字段面板逻辑。
- TC-B4-03：`assert.ok(text.includes('entry:'))` 假 —— 见下「自审发现」第 1 条。
- TC-B4-04：`/fields-panel/` 不匹配 —— `recipes.js` 里原文没有该 id。

### GREEN（实现后）
```
✔ P5 TC-B4-05 / 06 / 07 / 08
✔ P5.1 TC-B4-01 / 02 / 03 / 04
ℹ tests 8 / pass 8 / fail 0
exit 0
```
原有 P5 用例 `import rejects oversize and non-utf8`、`save disabled on invalid, id readonly when editing` 仍绿。

### 全量与类型检查（末行）
- `cd apps\pc; node --test` → `ℹ tests 217 / pass 217 / fail 0`，`EXIT=0`（基线 213 + 本任务 4 条）。
- `cd apps\pc; npx tsc --noEmit` → 无输出，`EXIT=0`。

## 改动文件
- `apps/pc/src/renderer/pages/recipes/index.html`
- `apps/pc/src/renderer/pages/recipes/recipes.js`
- `apps/pc/test/recipes-page.test.ts`

未触碰：`apps/pc/src/main/crawler/recipe-file.ts`、`apps/pc/src/main/db/migrate.ts`、`apps/pc/src/renderer/pages/crawler/*`、`apps/pc/test/crawler-pages.test.ts`、`apps/pc/test/db-repair.test.ts`、`apps/crawler/test/crawler-supervisor.test.ts`、`.session/`、`docs/prds/`。

## 自审发现

1. **TC-B4-03 有一行断言按现状不可能通过，已最小改动并记录。** brief 写 `assert.ok(text.includes('entry:'))`，前提是导入把 JSON 转成 YAML；实测 `importRecipeFile`（`apps/pc/src/main/crawler/recipe-file.ts:56-78`）只做「扩展名 → 大小 → UTF-8 严格解码 → 单文档」判定，**原样返回文件文本，没有任何 JSON→YAML 或 YAML 重排**，且全仓（`apps/pc/src` 搜 `importRecipeFile|yaml.stringify|js-yaml`）没有调用方或转换器。所以 `JSON.stringify` 出来的文本里 `"entry":{...}` 永远不含 `entry:`。这**不是丢键**（`entry`、`transforms` 都在文本里），只是断言假设了格式化。改成格式无关的 `/entry["']?\s*:/`，保留 `text.includes('transforms')`，测试仍咬住「v2 键不丢」。没有为通过测试去改 `recipe-file.ts`（本任务要求零改动），也没有引入 JSON→YAML 转换（超出范围）。若后续任务真要做 JSON→YAML，这条断言可再收紧。
2. `js.includes('undefined') === false` 是文本断言，我额外自查了模板产出：`fieldLine` 三个分支都只经 `escapeHtml`（`String(value ?? '')`）或中文字面量输出，`renderFields` 的 `innerHTML` 只有这些片段；`textContent` 分支用 `?? '校验失败'` 兜底。不存在把 `undefined` 写进 DOM 的路径。
3. 无多余 fixture：TC-B4-03 的 JSON 写在用例内并用既有 `tempRecipe` 落临时目录；没有新增测试文件、没有新增 import。
4. 测试输出干净：8/8 通过，无 warning、无 skip/todo。
5. 一处顺带的行为收紧（在本任务改动范围内，非纯重构）：`#trial-samples` 里 `s.title` / `s.year` 原来直接拼进 `innerHTML`，现走 `escapeHtml`——这是任务要求「插入 DOM 的外部字符串走既有 escapeHtml」的直接落地。

## 顾虑

- `fieldLine` 用 `'count' in entry` 区分列表形状，依赖 `buildFields` 恒返回对象（`apps/crawler/src/engine/browser.ts:105-124` 确认成立）。若将来 `fields` 出现原始标量，`in` 会抛 TypeError；`renderFields` 在 `runTrial` 的 try 内调用，会被 catch 成「试跑超时」提示。当前契约下不会发生，未加额外防御。
- TC-B4-03 的断言形式与 brief 文本不完全一致（仅此一行），已在上面写明理由与证据。

## fix round 1（Ruling 25 / Ruling 26）

### 改了什么

**1. TC-B4-03 按 Ruling 25 改为对「回读的配方对象」断言（testcase 判据 > plan > brief）。**

`docs/prds/20261224123941-p5-1-crawler-render/testcase.md:838-840` 要求「回读的配方对象里 `entry.detail.url`、`fields.title.transforms.length === 2`、`fields.directors.sources.length === 2` 都在」。上一轮我改成的文本正则 `/entry["']?\s*:/` 只证明文本里有 `entry` 键名，弱于该判据。现改为：

```ts
const parsed = JSON.parse(imported.text ?? '') as {
  entry: { detail: { url: string } }
  fields: { title: { transforms: unknown[] }; directors: { sources: unknown[] } }
}
assert.equal(parsed.entry.detail.url, '{{url}}')
assert.equal(parsed.fields.title.transforms.length, 2)
assert.equal(parsed.fields.directors.sources.length, 2)
```

改前先核实了实际形态（未弱化断言）：`importRecipeFile`（`apps/pc/src/main/crawler/recipe-file.ts:56-78`）只做扩展名 / 大小 → 严格 UTF-8 解码 → 单文档判定，**返回 `decoded.text` 原文透传，不重排、不转换**，所以 `.json` 文件回读就是原始 JSON 文本，`JSON.parse(imported.text)` 成立。断言消息 `'json import keeps v2 fields'` 逐字保留在 `assert.equal(imported.ok, true, ...)` 上；用例标题亦未变。

**2. Ruling 26：两处字面 `undefined` 的清理保留，并补核实。**

- `parseRecipe`：`sourceId: el('recipe-id').value || undefined` → `...(sourceId === '' ? {} : { sourceId })`。空值时键一样被 `JSON.stringify` 省略。
- `duplicate`：`openDrawer({ ...item, ..., version: undefined })` → 先建 `copy` 再 `delete copy.version`。
- **已核实：`duplicate` 在删除 `version` 后序列化结果与原 `version: undefined` 一致。** 命令与输出（`d:\Seed\video-keeper\apps\pc`）：
  `node -e "const item={id:'a',name:'A',version:3,yaml:'y'};const a={...item,id:'a-copy',name:'A（副本）',version:undefined};const b={...item,id:'a-copy',name:'A（副本）'};delete b.version;console.log('same='+(JSON.stringify(a)===JSON.stringify(b))+' a='+JSON.stringify(a))"`
  → `same=true a={"id":"a-copy","name":"A（副本）","yaml":"y"}`
- 复制/另存相关既有用例仍绿：`suggestCopyId` / `copyRecipeName` 断言在 `P5 TC-B4-08`（`apps/pc/test/recipes-page.test.ts:89-99`），本轮 8/8 全绿；未改写任何 P5 既有用例。

### 本轮命令与末行

- `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` → `ℹ tests 8 / pass 8 / fail 0`，`EXIT=0`
- `cd apps\pc; node --test` → `ℹ tests 217 / pass 217 / fail 0`，`EXIT=0`（数目与上一轮 217 一致，未增删用例）
- `cd apps\pc; npx tsc --noEmit` → 无输出，`EXIT=0`

### 提交

改动以 `git commit --amend` 并入原提交 `c4cf37c`（提交信息不变），未新增第二个提交，除 `apps/pc/test/recipes-page.test.ts` 外未暂存任何文件。

## fix round 1 · 评审 3 条 Important

只改 `apps/pc/src/renderer/pages/recipes/recipes.js` 与 `apps/pc/test/recipes-page.test.ts`；`index.html` 未动（面板容器已够用，本次不需要新节点）。

### Important 1：字段面板跨配方 / 失败态残留（行为缺口）

**改了什么**（`recipes.js`）：
- 新增 `resetTrial()`：`renderFields({})` + `el('trial-samples').innerHTML = ''`。
- `openDrawer()` 末尾调用 `resetTrial()`；`runTrial()` 的 `catch` 首行调用 `resetTrial()`。

**两种调用语义**（按评审要求写清）：
- `renderFields({})` 走「无 `fields`」分支：`panel.hidden = true`、`el('trial-samples').hidden = false`，**不动样本内容**。
- 所以「上一条配方的样本还留在 `#trial-samples` 里」的问题它不解决，`resetTrial()` 里额外清空 `innerHTML`。`openDrawer` 路径下清的是上一条配方的旧样本（本会话里我原以为「样本区是空的」，实测 `openDrawer` 不复位样本 DOM，故补清空）；`catch` 路径下本次没有新样本，清空也安全，不会误删刚渲染的结果——`renderFields(body)` 的样本写入在 try 内、`resetTrial()` 在 `catch` 内，两者互斥。

### Important 2：TC-B4-04 断言补判别力

`TC-B4-04` 追加三条（原有四条与断言名保留）：
- `/if \(fields === null\)/`「早退分支存在」
- `/panel\.hidden = true/`「回落时隐藏面板」
- `/el\('trial-samples'\)\.hidden = false/`「回落时恢复样本列表」

**造红证据**（临时改动，未进提交）：把 `apps/pc/src/renderer/pages/recipes/recipes.js:147-151` 的早退分支整段删掉（`if (fields === null) { panel.hidden = true; el('trial-samples').hidden = false; return }`），直接无条件 `panel.hidden = false; el('trial-samples').hidden = true`：

```
✖ P5.1 TC-B4-04 v1 recipe falls back to samples (0.4795ms)
✖ P5.1 TC-B4-04b ... （未受影响）
ℹ fail 1
EXIT=1
```

复原后重跑：`✔ P5.1 TC-B4-04 ...`，`ℹ tests 9 / pass 9 / fail 0`，`EXIT=0`。

### Important 3：失败态无断言锁住

`TC-B4-02` 追加（同一用例，断言名不变）：
- 先切出 `runTrial` 片段（`jsSlice('async function runTrial(', 'async function saveRecipe(')`），再断言 `/body\.ok === false[\s\S]*?setSaveState/`「失败分支调用 setSaveState」；
- 在 `runTrial` 片段内再切出 `if (body.ok === false` 到 `renderFields(body)` 的失败分支，断言其中**不含**「通过」（`assert.equal(failureBranch.includes('通过'), false)`）；
- 另断言 `renderFields` 片段整体不含「通过」。

**踩到的坑（记下以免复现）**：第一版把 `/body\.ok === false[\s\S]*?setSaveState/` 作用在整份 `js` 上，它会被 `parseRecipe` 里的 `body.ok === false`（`recipes.js:116`）跨函数匹配到后面的 `setSaveState`，**没有判别力**：删掉失败分支后仍全绿（实测 `ℹ fail 0`、`EXIT=0`）。改成先切 `runTrial` 片段后才有判别力。

**造红证据**（临时改动，未进提交）：删掉 `if (body.ok === false && ...) { setSaveState(...) }` 三行：

```
✖ P5.1 TC-B4-02 trial shows field errors (0.4007ms)
ℹ fail 1
EXIT=1
```

复原后重跑 9/9 全绿。

### 额外造红（Important 1 的断言）

把 `openDrawer()` 末尾的 `resetTrial()` 临时删掉：

```
✖ P5.1 TC-B4-04b field panel resets on drawer open and trial failure (0.3882ms)
ℹ fail 1
EXIT=1
```

复原后 9/9 全绿。新增用例 `P5.1 TC-B4-04b field panel resets on drawer open and trial failure` 锁住：`openDrawer` 调 `resetTrial()`、`catch` 调 `resetTrial()`、`resetTrial` 内走 `renderFields({})` 并清空样本。

### 本轮命令与末行

- `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` → `ℹ tests 9 / pass 9 / fail 0`，`EXIT=0`（8 → 9，新增 TC-B4-04b）
- `cd apps\pc; node --test` → `ℹ tests 218 / pass 218 / fail 0`，`EXIT=0`（217 → 218，同样是新增那条）
- `cd apps\pc; npx tsc --noEmit` → 无输出，`EXIT=0`

### 提交

`git add` 上述两个文件后新建一个 fix 提交：`fix(p5.1): 字段面板跨配方重置与失败态断言`。工作区其它未提交改动（`apps/pc/src/main/db/migrate.ts`、`apps/pc/test/crawler-pages.test.ts`、`apps/pc/test/db-repair.test.ts`、`apps/pc/test/crawler-supervisor.test.ts`、`.session/`、`docs/prds/` 新目录）未暂存、未改动。
