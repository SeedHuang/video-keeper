# Task 2 报告：`recipe/normalize.ts`（批次 B0）

## 实现了什么

新建 `apps/crawler/src/recipe/normalize.ts`，导出三件（供 Task 7/8/10 消费）：

- `targetOf(raw, explicit?: RecipeTarget | 'auto'): RecipeTarget`——显式优先（`'auto'` 视为无显式）；白名单外取值抛 `normalize.target …` 错误；无显式时 `typeof episodes === 'number' && episodes > 0` 判 `TVSeries`，否则 `Movie`。不写回 `raw`。
- `readFieldValues(field, raw, key?): string[]`——`sources` 顺序合并（无 `sources` 时退化为单 `selector`）→ `transforms` 链 → `drop` 剔除 → `unique` 去重保序；`scopeList` 分支按 `where` 过滤后逐行取值。
- `normalizeRecipe(recipe, raw): NormalizedRecipe`——返回 `{ title; year; episodes; characters; directors; cast }`，`characters` 为「演员→角色」映射（先按 `fields.characters` 的 `scopeList` + `key`/`value`，无结果时按 cast↔characters 同序配对），`episodes` 只认纯数字串，否则 `null`。

新建 `apps/crawler/test/normalize.test.ts`，按 brief 原文落 6 个用例：TC-B0-06、TC-B0-07、TC-B0-08、TC-B0-09（含 unknown target keyPath）、TC-B0-03。用例标题均以 `P5.1 ` 开头并含 TC 编号，断言名与 brief 一致。

## TDD 的 RED / GREEN

RED（实现文件不存在）：

```
cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE
Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'D:\...\src\recipe\normalize.ts'
✖ test\normalize.test.ts
ℹ pass 0 / ℹ fail 1 / 退出码 1
```

与 brief 预测的「`# fail >= 6`」有差异：用例根本没加载到，模块解析阶段就整文件失败，故只有 `fail 1`；失败类别（缺模块）一致。

GREEN（最小实现后）：

```
cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE
✔ P5.1 TC-B0-06 … ✔ P5.1 TC-B0-07 … ✔ P5.1 TC-B0-08 … ✔ P5.1 TC-B0-09 ×2 … ✔ P5.1 TC-B0-03
ℹ tests 6 / ℹ pass 6 / ℹ fail 0 / 退出码 0
```

全量（`cd apps\crawler; node --test; $LASTEXITCODE`）：`ℹ tests 76 / ℹ pass 76 / ℹ fail 0`，退出码 `0`。

## 与 brief 的一处必要偏离（已实证）

brief / plan 的实现片段里 `readFieldValues` 的 `scopeList` 分支写的是 `row[field.scopeList.item]`；而同一份 brief 的 TC-B0-03 里行对象是 `{ name, role, character }`、`item` 是 `'li'`，按原文取值恒为空串，用例必红。实证：

```
# 临时改回 row[field.scopeList.item]
✖ P5.1 TC-B0-03 sources merged and cast mapped
AssertionError … ℹ fail 1 / 退出码 1
```

故落成 `const rowKey = field.key ?? field.scopeList.item`，即「`scopeList.item` 是桥枚举行的选择器，行内取值键是 `key`」，与同一 brief 中 `normalizeRecipe` 写 `castField.key ?? castField.scopeList.item` 的口径自洽。改回该写法后单文件与全量都绿。

其余按 brief 原文：`transforms` 命名用 `trim` / `strip` / `takeBeforeLatin` / `removePattern`（未用 `demo-code.md` 的 `takeLatin` / `stripPrefix`，遵控制方裁定 1）。

## 改了哪些文件

- `apps/crawler/src/recipe/normalize.ts`（新增）
- `apps/crawler/test/normalize.test.ts`（新增）

提交：`725733e feat(p5.1): 新增 normalize（targetOf / sources / scopeList）`，`2 files changed, 190 insertions(+)`。未触碰 `apps/pc/...`、`docs/prds/...`、`.session/...` 等既有未提交改动（未 `git add -A`）。

## 自查

- 完整性：三个导出齐、`NormalizedRecipe` 六键齐、`characters` 为演员→角色映射、`episodes` 为 `number | null`。
- 质量：`npx tsc -p tsconfig.json --noEmit` 只剩 `src/recipe/validate.ts(11,22): error TS2322`（`Recipe | RecipeV2` 不可赋给 `Recipe`），属 Task 1 交接、Task 3 收口的已知类型红，按裁定 3 未改；新增的 `normalize.ts` 与 `normalize.test.ts` 零类型错误（`tsconfig.json` 的 `include` 含 `test`）。
- YAGNI：无新依赖（`apps/crawler/package.json` 的 `dependencies` 仍未声明）；`flatten` / `applyOne` / `asRows` / `matchesWhere` 四个内部函数全部被调用；未加未用参数或额外分支。
- 测试真实咬住行为：除 RED/GREEN 外，另做了「把实现改坏必须变红」的反向验证（上节 `fail 1` 的实测即证据），断言非恒真。
- 数值/类型边界均有覆盖：`episodes` 为 `null` / `0` / 负数 / 字符串 `'30'` 都判 `Movie`；`targetOf` 不修改入参（`JSON.stringify` 前后比对）。

## 遗留顾虑

1. `readFieldValues` 的 `scopeList` 分支依赖「行对象以 `key` 为属性名」这一约定；Task 7/8 的浏览器桥如改成把整行塞在 `item` 选择器键下，需回头对齐（当前只用 TC-B0-03 的形态做锚）。
2. `readFieldValues` 的 `key` 回退（`raw[source.selector] ?? raw[key]`）只在「按字段名取键」的桥形态下生效；真实抓取把值塞在 `raw[selector]` 时走前一支，两条路径目前都由 TC-B0-03 间接覆盖。
3. `normalizeRecipe` 未调用 `targetOf`（S-20 只要求六键组装）；若 Task 10 期望 normalized 带 `target`，需在 Task 10 里补，本任务未擅自加字段。

---

# 评审修复轮 1（Important 1）

## 发现

`where` 的 `notContains` / `startsWith` 零断言；`contains` 的正例也不具区分性——`raw.ul` 两行 `role` 都是 `'演员'`，删掉 `where` 过滤后 `cast.length === 2` 仍成立。

## 改了什么

只改 `apps/crawler/test/normalize.test.ts`（`apps/crawler/src/recipe/normalize.ts` 语义一字未动，`git diff` 对该文件为空）：

- `raw.ul` 增加第三行反例 `{ name: '弗兰克·德拉邦特', role: '导演', credit: '导演', character: '' }`；同时给三行各补 `credit` 列，让「演员但 credit 以『配音』开头」的摩根·弗里曼成为 `startsWith` 的额外反例。
- 新增断言（都带具体名字，不只断长度）：
  - `contains`：`assert.deepEqual(out.cast.map((c) => c.actor), ['蒂姆·罗宾斯', '摩根·弗里曼'], 'contains keeps actors only')`——导演行不得进 cast。
  - `notContains`：`readFieldValues({ …base, where: { scope: 'role', notContains: '导演' } }, raw)` 结果必须恰为 `['蒂姆·罗宾斯', '摩根·弗里曼']`。
  - `startsWith`：`readFieldValues({ …base, where: { scope: 'credit', startsWith: '饰' } }, raw)` 结果必须恰为 `['蒂姆·罗宾斯']`。
- 补 `readFieldValues` 到测试文件的 import。

## 覆盖测试命令与输出

```
cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE
✔ P5.1 TC-B0-03 sources merged and cast mapped
ℹ tests 6 / ℹ pass 6 / ℹ fail 0 / 退出码 0
```

```
cd apps\crawler; node --test; $LASTEXITCODE
ℹ tests 76 / ℹ pass 76 / ℹ fail 0 / 退出码 0   （基线 76 条不减）
```

```
cd apps\crawler; npx tsc -p tsconfig.json --noEmit
src/recipe/validate.ts(11,22): error TS2322 …   （仅剩 Task 3 收口的已知红，测试文件零类型错）
```

## 断言为何有判别力（逐算子做坏测试）

在 `normalize.ts` 的 `matchesWhere` 上逐项做「跳过该算子」的临时破坏，跑完即复原（复原后 `git diff` 对该文件为空）：

| 破坏方式 | 实测 |
|---|---|
| 整个 `where` 过滤恒真（`if (true) return true`） | 红：`AssertionError … actual: 3, expected: 2`（`out.cast.length` 多出导演行），退出码 1 |
| 只跳过 `notContains` 一行 | 红：`AssertionError: notContains excludes the director row`，`actual: [ '蒂姆·罗宾斯', '摩根·弗里曼', '弗兰克·德拉邦特' ]` / `expected: [ '蒂姆·罗宾斯', '摩根·弗里曼' ]` |
| 只跳过 `startsWith` 一行 | 红：`AssertionError: startsWith keeps the 饰 row only`，`actual: [ '蒂姆·罗宾斯', '摩根·弗里曼', '弗兰克·德拉邦特' ]` / `expected: [ '蒂姆·罗宾斯' ]` |

即三条算子各自被删都会变红，且失败的断言名直接指向对应算子。

## 提交

`f1cf919 test(p5.1): where 三算子各补判别样本`（`1 file changed, 20 insertions(+), 3 deletions(-)`，只含 `apps/crawler/test/normalize.test.ts`）。

