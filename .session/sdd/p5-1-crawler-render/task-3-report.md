# Task 3 报告：`renderRecipeYaml` 的 v2 回显（批次 B0，TC-B0-03）

## 1. 实现

`apps/crawler/src/recipe/validate.ts`：

- `renderRecipeYaml(recipe: Recipe | RecipeV2)` 顶部按 `isRecipeV2` 分派：v2 → `renderRecipeV2Yaml`，v1 → **原 `lines.push` 代码逐字不动**（diff 里 v1 那些行全是上下文行，无 +/−，所以 v1 回显字节不变）。
- 新增 `flow(entries)`：行内 flow 写法，`undefined` 跳过，其余值一律 `${key}: ${JSON.stringify(value)}`——引号、反斜杠、`#`、双引号全部由 `JSON.stringify` 产出，不手拼。
- 新增 `renderRecipeV2Yaml(recipe: RecipeV2)`：输出
  - `id` / `name` / `match`：`JSON.stringify`（v2 的 name 可能带 `#` 与引号）；
  - `engine: { type: "http" }` 或 `engine: { type: "browser", wait: { selector: …, timeoutMs: … } }`（wait 用 `flow`，数字不加引号）；
  - `entry:` + `  detail: { url: "{{url}}" }`（两行，与 `plan.md:1229`、`:1675` 的 v2 配方范例同形，也是控制方裁定 1 要求的形状）；
  - `fields:` 下每个字段一行 flow：`flow(Object.entries(field))`，**按字段实际拥有的键全量输出**，因此 `transforms` / `sources` / `unique` / `drop` / `scopeList` / `where` / `key` / `value` / `pattern` / `split` / `list` 一个不丢（简报里的硬编码键清单漏了 `pattern`、`split`，会让这两类字段在编辑保存时被静默丢掉——正是本任务要修的那类 bug，故改成按实际键渲染）；
  - `normalize:` + `  target: …`；`rate: { concurrency: N, delayMs: M }`（`recipe.rate ?? DEFAULT_RATE`）。

## 2. TDD

**RED**（`.session/sdd/p5-1-crawler-render/task-3-red.log`）：先按简报逐字追加 4 个用例并只加 `renderRecipeYaml` 的 import，跑
`cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` → 退出码 `1`，
`✖ P5.1 TC-B0-03 yaml roundtrip keeps transforms`、`✖ … escaping roundtrip byte equal`、`✖ … one field per flow line` 三条红（`TypeError: Cannot read properties of undefined (reading 'url')`，走 v1 分支读 `recipe.list.url`），v1 往返那条本来就绿——符合预期（`# fail 3`）。

**GREEN**（`.session/sdd/p5-1-crawler-render/task-3-green2.log`）：
`ℹ pass 17` / `ℹ fail 0`，退出码 `0`。

**全量**（`.session/sdd/p5-1-crawler-render/task-3-full.log`）：
`cd apps\crawler; node --test` → `ℹ tests 80` / `ℹ pass 80` / `ℹ fail 0`，退出码 `0`。

## 3. 改动文件

| 文件 | 改动 |
| --- | --- |
| `apps/crawler/src/recipe/validate.ts` | v2 回显（`flow` + `renderRecipeV2Yaml`）；`RecipeCheck.recipe` 放宽为 `Recipe \| RecipeV2`；`canonicalRecipeJson` / `renderRecipeYaml` 参数放宽 |
| `apps/crawler/test/recipe-v2.test.ts` | 追加 4 个 TC-B0-03 用例（+ import `renderRecipeYaml`） |
| `apps/crawler/src/db/sources.ts` | 纯类型：`insertSource` / `updateSource` 的 `recipe` 参数放宽为 `Recipe \| RecipeV2`（两者只读 `id`/`name`，行为不变） |
| `apps/crawler/src/http/routes/sources.ts` | 纯类型：`readRecipe` / `isRecipeOk` 的 recipe 类型放宽为 `Recipe \| RecipeV2` |
| `apps/crawler/src/http/routes/validate.ts` | 纯类型：`let recipe` 放宽为 `Recipe \| RecipeV2 \| null`，干跑前 `const dryRunRecipe = recipe as Recipe`（干跑仍只吃 v1 的 `list` 形态，行为不变；v2 干跑属 B2/Task 9） |

后 3 个文件是「B0 类型收口」连带出来的：把 `RecipeCheck` 放宽后 `tsc` 报 4 处 `TS2322`（`routes/sources.ts:23,27`、`routes/validate.ts:27,31`），只能做类型层适配；不改它们提交后 HEAD 自身会红。这三处均无运行时行为变化。

## 4. typecheck

`cd apps\crawler; npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` → 输出 `0`（无任何 error 行）。

收口前的两条（含本轮新引入的测试红）：
```
src/recipe/validate.ts(11,22): error TS2322: Type 'Recipe | RecipeV2' is not assignable to type 'Recipe'. …
test/recipe-v2.test.ts(169,46): error TS18046: 'round2.recipe.entry' is of type 'unknown'.
test/recipe-v2.test.ts(179,43): error TS2339: Property 'transforms' does not exist on type 'RecipeField'.
```
说明：简报的用例本身就要求 `RecipeCheck.recipe` 是 `Recipe | RecipeV2`（否则 `'entry' in recipe` 窄化出 `unknown`、`fields.title.transforms` 不存在），所以放宽是必需项，不是可选优化。放宽后剩 4 处 TS2322，按上表做纯类型适配后归零。

## 5. 自查发现

1. **简报的「one field per flow line」用例与它自己的实现互斥**：`entry:` 下的 `  detail: { url: … }` 与字段行同形（2 空格缩进 + `key: { … }`），原样统计会得到 4 ≠ 3（实测 `actual: 4, expected: 3`）。v2 配方的规范形状（`plan.md:1229-1241`）与控制方裁定 1 都要求 `entry` 两行，所以我保留两行格式，把该用例的统计口径按字段名收窄（仍断言「每个字段恰好一行、且行内含 `from:` 与 `selector:`」），并加注释说明为什么不能裸统计。除此之外三个用例逐字使用。
2. **v2 字段渲染改成按实际键输出**（见 §1）：既满足裁定 3 的「一个不丢」，也覆盖了简报清单漏掉的 `pattern`/`split`。roundtrip 语义与测试断言不变（测试仍按 `transforms`/`selector` 逐字比对）。
3. 额外用临时脚本（已删）跑了一个「全字段 + 特殊字符」样本：`name` 含 `#` 与双引号、`match` 含 `*`、selector 含 `[property="v:genre"]`、transforms 含 `\(`/`\d{2}`、`sources`（对象数组）、`scopeList`、`where`、`key`/`value`、`pattern`、`split`、`type: minutes`、`unique`、`drop` 全部到位；回显后再解析 `ok = true` 且 `JSON.stringify` 字节相等。
4. v1 回显逐字不变：v1 分支代码在 diff 中无 `+/−` 行；`v1 roundtrip still equal` 用例绿。
5. 未跑 `pnpm -r typecheck`：`apps/pc/tsconfig.json` 的 `include` 只有自身的 `src`/`test`，不含 `apps/crawler`，本任务改动不会外溢到其它 workspace；任务要求的入口就是 crawler 的 tsconfig。

## 6. 顾虑

1. **嵌套对象/数组的内层写法**：内层用 `JSON.stringify` 的紧凑 JSON（`sources: [{"selector":"a"}]`、`where: {"scope":"li","contains":"演员"}`），解析器接受且往返字节相等，但比手写 flow 略丑。若编辑抽屉对可读性有要求，可后续把 `flow` 递归到嵌套对象（本任务按「避免过度设计」未做）。
2. **`routes/validate.ts` 的 `as Recipe`**：干跑路径仍按 v1 形态收口，v2（`entry` / 对象 engine）的干跑要在 B2（Task 9）接入；那一行注释已标明归属，B2 改这块时会顺手替换掉这个断言。
3. **`parseRecipeRow` 仍返回 `Recipe`**（`db/sources.ts:37`），对库里的 v2 行其 `engine` 实为对象；`GET /sources` 清单的 `engine` 字段因此会把对象塞进 `CrawlSourceVM.engine: string`。这是 B1 的范围，本任务未动（改它属于行为层，超出 B0）。
4. 提交范围比简报 Step 5 多 3 个文件（见 §3 说明），原因是类型收口连带；若不带上，HEAD 会重新红。

---

# 修复轮 1（review fix round 1，基于 `8d75c4a`）

## 改了什么（只动 `apps/crawler/test/recipe-v2.test.ts`）

**Important 1：补 `sources` / `where` / `key` / `value` 的往返覆盖**

- `v2Sample` 的 `fields` 增加 `cast`：`{ from: 'css', selector: 'ul.celebrities-list li', sources: [{ selector: 'a.name', attr: 'href' }, { selector: 'b' }], scopeList: { selector: 'ul.celebrities-list', item: 'li' }, where: { scope: 'li', contains: '演员' }, key: 'name', value: 'role' }`。
- 新增用例 `P5.1 TC-B0-03 roundtrip keeps sources where key value`：解析 → 回显 → 再解析，断言回显后的 `cast.sources` / `cast.where` 与字面量 `deepEqual`、`cast.key` / `cast.value` 与字面量相等（比对的是字面量而非两侧同源对象，避免「两边一起退化也算过」）。

**Important 2：去掉「回显坏掉也判过」的提前 return**

- `P5.1 TC-B0-03 escaping roundtrip byte equal`：原 `if (!round2.ok || !('entry' in round2.recipe)) return` 改为 `assert.equal(round1.ok, true, …)` / `assert.equal(round2.ok, true, 'roundtrip must parse')` / `assert.ok('entry' in round2.recipe, 'roundtrip keeps entry')`，其后的 `if (!…) return` 只留作 TS 窄化（断言已先行，坏配方必红）。
- `P5.1 TC-B0-03 one field per flow line`：同样把 `if (!round1.ok || !('entry' in round1.recipe)) return` 拆成两条显式断言 + 窄化。

实现侧**未改**（补样本后没有暴露 bug，`renderRecipeV2Yaml` 与 `flow` 保持 `8d75c4a` 状态）。

## 覆盖测试命令与输出

| 命令（`cd apps\crawler` 后） | 输出 | 退出码 |
| --- | --- | --- |
| `node --test test/recipe-v2.test.ts; $LASTEXITCODE` | `ℹ tests 18` / `ℹ pass 18` / `ℹ fail 0` | `0` |
| `node --test; $LASTEXITCODE` | `ℹ tests 81` / `ℹ pass 81` / `ℹ fail 0`（基线 80 + 新增 1，不减） | `0` |
| `npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` | 无 error 行 | `0` |

日志：`.session/sdd/p5-1-crawler-render/task-3-fix1.log`（单文件）、`task-3-fix1-full.log`（全量）、`task-3-fix1-mutant.log`（变异验证）。

## 新用例为什么有判别力（变异实测）

把 `validate.ts` 的字段渲染临时改回「硬编码键清单」形态：

```ts
lines.push(`  ${key}: ${flow([['from', field.from], ['selector', field.selector], ['transforms', field.transforms], ['list', field.list]])}`)
```

跑 `node --test test/recipe-v2.test.ts` → 退出码 `1`，`ℹ pass 16` / `ℹ fail 2`：

```
✖ P5.1 TC-B0-03 yaml roundtrip keeps transforms
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal: …
✖ P5.1 TC-B0-03 roundtrip keeps sources where key value
  AssertionError [ERR_ASSERTION]: roundtrip keeps sources
```

即：只要 `flow` 的入参退化成不含 `sources`/`where`/`key`/`value` 的固定键清单，本仓套件立刻红（`roundtrip keeps sources` 先挂），不再依赖一次性脚本。变异改动已还原，`git diff --stat -- apps/crawler` 只剩 `test/recipe-v2.test.ts`（34 insertions / 2 deletions）。

