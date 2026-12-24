# Task 1 报告：配方 schema 双形态与字段级语法（B0）

- 提交：`b92d227 feat(p5.1): 配方 schema 收 v1/v2 双形态与字段级白名单`（只含本任务 4 个文件）
- 工作目录：`d:\Seed\video-keeper`；Node v24.22.2；PowerShell 5

## 1 实现了什么

| 文件 | 动作 | 要点 |
|---|---|---|
| `apps/crawler/src/flags.ts` | 新建 | `isRecipeV2Enabled()`（`KEEPER_RECIPE_V2 !== '0'`）与 `isBrowserEngineEnabled()`（`KEEPER_BROWSER_ENGINE !== '0'`）两个只读开关，按控制方裁定两个都导出 |
| `apps/crawler/src/recipe/schema.ts` | 改 | 新增 `RecipeEngineV2` / `RecipeFieldV2` / `RecipeV2` / `isRecipeV2`（`'entry' in recipe`）；`SchemaResult` 与 `validateRecipe` 返回 `Recipe \| RecipeV2`；engine 收 `{type,wait}` 形态；`entry` 与 `list` 互斥；v2 字段级白名单（`from` / `transforms[i]` / `pattern` / `type` / `scopeList` / `where`）逐项给 `keyPath`；`normalize.target` 收 `auto` |
| `apps/crawler/src/recipe/errors.ts` | 改 | `keyPath` 注释补 v2 形态（`entry` / `engine.wait.selector` / `fields.cast.where.role` / `fields.title.transforms[0]`） |
| `apps/crawler/test/recipe-v2.test.ts` | 新建 | 9 条用例，标题全部以 `P5.1 TC-B0-0x` 开头，断言名与 brief 一致 |

v1 判据、四模板、限速/分页/回显均未改动一行（`Recipe` 接口保持原名原形）。

## 2 测试与结果（TDD）

RED（实现前）：

```
cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE
→ tests 9 / pass 4 / fail 5；末值 1
失败项：TC-B0-02 keyPath entry（首条 keyPath 是 'engine'）、TC-B0-02 unknown transform、TC-B0-04 两条、TC-B0-05 v2 on by default
```

GREEN（实现后）：

```
cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE
→ tests 9 / pass 9 / fail 0 / duration_ms 120.1；末值 0
```

全量回归（证明 v1 零改动）：

```
cd apps\crawler; node --test; $LASTEXITCODE
→ tests 66 / pass 66 / fail 0；末值 0
（改造前基线同命令：tests 57 / pass 57 / fail 0，57 + 9 = 66，无旧用例被删）
```

类型检查（`pnpm --filter @keeper/crawler typecheck`）只剩 1 条**控制方已裁定允许**的红：

```
src/recipe/validate.ts(11,22): error TS2322: Type 'Recipe | RecipeV2' is not assignable to type 'Recipe'.
```

`apps/crawler/src/recipe/schema.ts` 自身 0 报错（首轮曾有一条 `RecipeFieldV2` 断言过窄，已改成 `as unknown as`）。

## 3 与 brief 的三处偏差（都有据，请评审重点看）

1. **v2 形态判据不能只看开关**。brief 的 `entryOk = v2 && …` + `if (v2 && !entryOk) add('entry', …)` 会让**每个 v1 配方**都多报一条 `entry`（RED 第二轮实测：TC-B0-01 的 v1 样例与四个模板全红）。改为
   `const v2Form = v2 && (entryRaw !== undefined || isRecord(engine))`，
   即「写了 `entry` 或把 `engine` 写成对象」才算 v2 形态；`useList` / 字段白名单 / 返回体一律改用 `v2Form`。TC-B0-02「缺 entry 也要报 keyPath entry」靠 `engine` 为对象这一信号满足（engine 对象是 v2 独有形态，v1 的 engine 恒为字符串）。
2. **`FIELD_V2_TYPES` 必须含 v1 的五个取值**。brief 写 `['text','number','minutes']`，但 TC-B0-04 要求 `{from:'css', type:'attr'}` 判 `ok:true`（v1 写法在 v2 分支下照收）。最终取 `['text','number','minutes','attr','list','html']`（v2 新增只在 `minutes`，其余为「v2 是 v1 超集」的落地）。
3. **测试数据两处微调（断言名与判据未改）**：
   - TC-B0-04 快照 `'<img … />'` → `'<img …></img>'`：`findElements` 只认有闭合标签的元素，实测 `<img …/>` 与 `<img …>` 都返回 `[]`（探针：`findElements('<img id="mainpic" src="…" />','img')` → `[]`；加 `</img>` → 命中 1）。这是 `runner.ts` 极简选择器的既有边界，不在本任务授权改动范围内，故改夹具而不是改引擎。
   - TC-B0-02 transforms 夹具 `'removePattern:\\('` → `'removePattern:('`：`\(` 在 JS 正则是**合法**的（转义后的字面括号），编译校验抓不到；`(` 是未闭合分组，`new RegExp('(')` 抛 `SyntaxError`，才真正落在 `fields.title.transforms[0]`。索引从 0 起的口径已写进用例注释。

另按 spec S-02（未知 `pattern` 也要给 `keyPath`）补了 `fields.<名>.pattern` 的合法正则校验；brief 代码块未写这一条，但 spec 的 S 清单是本任务约束来源之一。

## 4 自查

- 完整性：brief 的 9 条用例全部落地（TC-B0-01 ×2、TC-B0-02 ×3、TC-B0-04 ×2、TC-B0-05 ×2）；控制方裁定的两个开关函数都已导出；`isRecipeV2` / `RecipeV2` 已导出供 Task 2、Task 3 使用。
- 质量：v2 分支只做“认形态 + 白名单”，不复刻 v1 判据；v1 的 list/fields/normalize/rate 判据逐行保留（仅整体缩进进 `if (useList)`）。
- YAGNI：未加 `split` / `sources` / `list` 与 `type:'attr'` 的冲突校验（brief 与 spec 未给判据、Task 2 才消费），未动 `runner.ts` / `validate.ts` / `sources.ts`，未加依赖（`apps/crawler/package.json` 未碰）。
- 测试真实性：RED 记录见 §2；`KEEPER_RECIPE_V2=0` 用例走 `try/finally` 清理 env；全量 66 条证明 v1 与四模板无回归。

## 5 遗留顾虑（移交控制方裁决）

1. **spec §3.3 与 TC-B0-05 口径冲突**：`spec.md:216` 写「v2 关闭时 `entry` 不识别，报 `keyPath: 'entry'`」，而 `testcase.md:282` 要求 v2 关闭时报 `keyPath === 'list'`（v1 语义）。本任务按 TC-B0-05 实现（v2 关闭 → 只报 `list`），未额外补 `entry`。
2. **`transforms` 清单与 demo-code 不一致**：`demo-code.md:84` 列 `removePattern` / `takeBeforeLatin` / `takeLatin` / `stripPrefix:<前缀>`，而 brief 与 Task 2 的 `normalize.ts` 实现的是 `trim` / `strip` / `takeBeforeLatin` / `removePattern`。本任务照 brief + Task 2 实现取后者；`takeLatin` / `stripPrefix` 会被判「未知变换」，若 PRD 要收需在 Task 2 补实现并同步白名单。
3. **v1 形态配方写 `normalize.target: auto` 的缝隙**：v2 开启时 `auto` 对 v1 形态也放行（brief 的「normalize.target 收 auto」），此时 v1 返回体里的 `target` 运行期值可能是 `'auto'`（类型仍是 `RecipeTarget`）。当前无消费者按枚举查表，暂不影响；若评审要收紧，可把放行条件改成 `v2Form`。
4. **`from: 'attr'` 缺 `attr` 未判**：demo-code 说默认 `href`，本层不报错，留给取值层（`runner.ts:146`）兜底。

## 6 修复轮 1（评审 4 条）

改动面严格限制在两个文件：`apps/crawler/src/recipe/schema.ts`、`apps/crawler/test/recipe-v2.test.ts`。未动 `recipe/validate.ts` / `db/sources.ts` / `runner.ts` / `flags.ts` / `errors.ts`。

### Important 1：v2 形态下字符串 `engine: 'browser'` 通过校验

- 修法（取更小的一条）：v2 形态下 `engine` 为字符串时，`'browser'` 直接拒，`keyPath: 'engine.wait'`（与对象形态缺 `wait` 同一文案），只有 `'http'` 能过。这样返回体里的 `{ type: engine }` 合成只剩 `{ type: 'http' }`，不再出现缺 `wait` 的 `{ type: 'browser' }`。
- 落点：`apps/crawler/src/recipe/schema.ts:148-150`（`} else if (v2Form && engine === 'browser') {` + `add('engine.wait', 'browser 引擎必须给 wait.selector 与 wait.timeoutMs')`）。
- 覆盖用例：`P5.1 TC-B0-02 string browser engine rejected in v2`（`apps/crawler/test/recipe-v2.test.ts:94`），断言 `errors` 里有 `keyPath === 'engine' || 'engine.wait'`。

### Important 2：`KEEPER_RECIPE_V2=0` 时对象 engine 仍全量生效

- 修法：engine 的对象分支加 `if (!v2)` 守卫，关闭开关时对象形态一律报 `engine 只能是 http / browser`（字符串口径），不再被 `as RecipeEngine` 塞进 v1 `Recipe`。
- 落点：`apps/crawler/src/recipe/schema.ts:152-155`。
- 覆盖用例：`P5.1 TC-B0-05 v2 off rejects object engine`（`apps/crawler/test/recipe-v2.test.ts:137`），开关设为 `'0'` + 对象 engine + 完整 v1 `list` + v1 字段，断言 `ok === false` 且 `errors` 含 `keyPath === 'engine'`，`try/finally` 里删 env。

### Important 3：缺「一次收齐多条、同字段不短路」用例

- 实现改动：v2 字段分支里 `from` 出错后的 `continue` 已删（`apps/crawler/src/recipe/schema.ts:218-221`），同一字段的 `from` / `transforms[i]` / `pattern` / `type` / `scopeList` / `where` 全会跑完再进入下一字段；v1 分支的 `continue` 保持原样（v1 判据零改动）。
- 覆盖用例：`P5.1 TC-B0-02 multi errors collected`（`apps/crawler/test/recipe-v2.test.ts:77`），样本让 `fields.title` 同时犯 `from` / `transforms[0]` / `pattern` / `type` 四处错，断言 `errors.length >= 3` 且四条 `keyPath` 全部出现。

### Important 4：白名单外的变换名零覆盖

- 修法：新增 `transforms: ['takeLatin']`（不在 `FIELD_V2_TRANSFORMS`）用例，断言命中 `fields.title.transforms[0]`；原「`removePattern` 正则不合法」用例保留，两条各测各的。
- 落点：`apps/crawler/test/recipe-v2.test.ts:67`（`P5.1 TC-B0-02 unknown transform name keyPath`）。

### 复查与命令

```
cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE
→ tests 13 / pass 13 / fail 0 / duration_ms 129.6；末值 0

cd apps\crawler; node --test 2>&1 | Select-String -Pattern '^ℹ (tests|pass|fail)|^✖'; $LASTEXITCODE
→ ℹ tests 70 / ℹ pass 70 / ℹ fail 0；末值 0（修复前 66 条，新增 4 条用例，基线一条未减）

pnpm --filter @keeper/crawler typecheck
→ 仅剩 src/recipe/validate.ts(11,22) TS2322（控制方裁定允许，Task 3 收口），schema.ts 0 报错
```

判别力探针（临时脚本，跑完已删）：

```
string-browser-v2        ["engine.wait"]
string-http-v2           OK
multi                    ["fields.title.from","fields.title.transforms[0]","fields.title.pattern","fields.title.type"]
v2-off-object-engine     ["engine","normalize.target"]
v2-on-object-engine-v1shape ["entry"]
```

- `string-browser-v2` 无修复时是 `OK`（用例必红），`multi` 无修复时只有 `fields.title.from` 一条（`>= 3` 必红），`v2-off-object-engine` 无修复时只剩 `normalize.target` 一条（`keyPath === 'engine'` 必红）——三条新用例都能真红。
- 新提交只含这两个文件；工作区里 P5 既有的未提交改动（`apps/pc/*` 等）仍未动。

