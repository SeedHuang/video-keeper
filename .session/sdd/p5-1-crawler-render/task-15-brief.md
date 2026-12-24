### Task 15: 回归与交付门（B4）

**S**：S-30、S-31｜**TC**：TC-B4-05、TC-B4-06、TC-B4-07、TC-B4-08

**Files:**
- Test: `apps/pc/test/recipes-page.test.ts`（追加造红/越界词断言）
- Modify: `docs/prds/20261224123941-p5-1-crawler-render/{spec.md,testcase.md,plan.md}`（只回填交付签名行）
- Modify: 无源码改动

**Interfaces:**
- Consumes: B0–B4 全部用例；`tools/dev/src/check.mjs` 五个子步骤（typecheck / gen-dirty / gen / gen-diff / test）
- Produces: 两个包 `node --test` 末行 `# fail 0`；`pnpm check` 末行 `check 全部通过`、exit 0；三份文档的交付签名回填

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/recipes-page.test.ts`，锁死判别力与越界词）

```ts
test('P5.1 TC-B4-07 new test titles are greppable and in scope', () => {
  const crawlerTests = readFileSync(join(root, 'apps', 'crawler', 'test', 'recipe-v2.test.ts'), 'utf8')
  assert.match(crawlerTests, /^test\(.P5\.1 TC-B/m, 'new test titles are greppable')
  assert.match(crawlerTests, /TC-B0-01/)
  for (const word of ['playwright', 'puppeteer', 'library_person', 'library_credit', 'douban.com']) {
    assert.equal(crawlerTests.includes(word), false, `越界词 ${word} 命中 0`)
  }
  const pkg = JSON.parse(readFileSync(join(root, 'apps', 'pc', 'package.json'), 'utf8')) as { devDependencies?: Record<string, string> }
  assert.equal(Object.keys(pkg.devDependencies ?? {}).includes('jsdom'), false, '页面用例不引入 DOM 依赖')
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`recipe-v2.test.ts` 里用例标题用的是 `test('P5.1 …')` 但正则 `^test\(.P5\.1 TC-B` 在 `'` 之后要求 `P5.1 TC-B` 连写——先按新格式（`test('P5.1 TC-B0-01 …`）统一改齐再跑，未改齐时本步红；越界词若在注释里出现也红。

- [ ] **Step 3: 最小实现**（只对齐用例标题与越界词，不改业务代码）

```ts
// 统一格式：每条自动化用例标题以 `P5.1 TC-` 连写开头，可被一条正则批量命中
test('P5.1 TC-B0-01 v1 sample still parses', () => { /* … */ })
// 越界词清理：新增测试文件里不出现 playwright / puppeteer / library_person / library_credit / douban.com
```

- [ ] **Step 4: 跑一遍确认通过**

```powershell
cd apps\crawler; node --test; $LASTEXITCODE
cd apps\pc; node --test; $LASTEXITCODE
cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE
```

期望：前两条末行 `# fail 0` 且 exit `0`（`# skipped` 不增长）；第三条末行 `check 全部通过` 且 exit `0`，五条 `[check] <step> -> …` 全出现、无 `跳过` 字样。随后回填三份签名的「正文基线」（取本次提交哈希）与证据行：`docs/prds/20261224123941-p5-1-crawler-render/spec.md` 第 12 行、`testcase.md` 头部签名行、本文件头部 `> **交付签名**` 行，证据统一写 `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` 末行 `check 全部通过`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/test/recipes-page.test.ts docs/prds/20261224123941-p5-1-crawler-render/spec.md docs/prds/20261224123941-p5-1-crawler-render/testcase.md docs/prds/20261224123941-p5-1-crawler-render/plan.md; git commit -m "test(p5.1): 回归全绿与交付门签名回填"`。

## 实施进度表

| 批次 | Task | 状态 | 出口证据 |
|---|---|---|---|
| B0 | Task 1–3 | 未开始 | `recipe-v2.test.ts` / `normalize.test.ts` 末行 `# fail 0` |
| B1 | Task 4–6 | 未开始 | `render-bridge.test.ts` 末行 `# fail 0` |
| B2 | Task 7–9 | 未开始 | `validate-browser.test.ts` 末行 `# fail 0` |
| B3 | Task 10–13 | 未开始 | `job-detail.test.ts` / `crawler-confirm.test.ts` 末行 `# fail 0`；抽检 5 张图 |
| B4 | Task 14–15 | 未开始 | `recipes-page.test.ts` 全绿 + `pnpm check` 末行 `check 全部通过` |

## 附录 A TC 认领表

> 第二列表头固定为「验收命令」；命令均为三段式，期望 `$LASTEXITCODE` 为 `0`。

| TC | 验收命令 | 实现 Task |
|---|---|---|
| TC-B0-01 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-02 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-03 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 3 |
| TC-B0-04 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-05 | `cd apps\crawler; node --test test/recipe-v2.test.ts; $LASTEXITCODE` | Task 1 |
| TC-B0-06 | `cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-07 | `cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-08 | `cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B0-09 | `cd apps\crawler; node --test test/normalize.test.ts; $LASTEXITCODE` | Task 2 |
| TC-B1-01 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 4 |
| TC-B1-02 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 4 |
| TC-B1-03 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-04 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-05 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-06 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-07 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 5 |
| TC-B1-08 | `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | Task 6 |
| TC-B2-01 | `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | Task 7 |
| TC-B2-02 | `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | Task 9 |
| TC-B2-03 | `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | Task 8 |
| TC-B2-04 | `cd apps\crawler; node --test test/validate-browser.test.ts; $LASTEXITCODE` | Task 8 |
| TC-B2-05 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B3-01 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B3-02 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 11 |
| TC-B3-03 | `cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` | Task 11 |
| TC-B3-04 | `cd apps\pc; node --test test/crawler-confirm.test.ts; $LASTEXITCODE` | Task 12 |
| TC-B3-05 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B3-06 | `cd apps\crawler; node --test test/job-detail.test.ts; $LASTEXITCODE` | Task 10 |
| TC-B3-07 | `Test-Path .\docs\prds\20261224123941-p5-1-crawler-render\artifacts\`（人工 4 张截图） | Task 13 |
| TC-B3-08 | 同上（人工，负例向） | Task 13 |
| TC-B3-09 | 同上（人工，边界向 1 张） | Task 13 |
| TC-B4-01 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B4-02 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B4-03 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B4-04 | `cd apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE` | Task 14 |
| TC-B4-05 | `cd apps\crawler; node --test; $LASTEXITCODE` | Task 15 |
| TC-B4-06 | `cd apps\pc; node --test; $LASTEXITCODE` | Task 15 |
| TC-B4-07 | `cd apps\crawler; node --test; $LASTEXITCODE`（另跑 `cd apps\pc; node --test`） | Task 15 |
| TC-B4-08 | `cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE` | Task 15 |

认领账：TC 全集 39 条，附录 A 认领 39 条，差集为空；第二列表头字面为「验收命令」。

