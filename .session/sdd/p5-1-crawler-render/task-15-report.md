# Task 15 报告：回归与交付门（P5.1 / B4 收口）

- 仓库：`d:\Seed\video-keeper`，分支 `master`
- 起始 HEAD：`440f23c`（fix(p5.1): 字段面板跨配方重置与失败态断言）
- 结束 HEAD：`e948fb6`（docs(p5.1): 交付签名回填与口径修订）
- 状态：DONE_WITH_CONCERNS（唯一顾虑见 §6-①：`pnpm check` 首次跑出现与本改动无关的端口抖动，第二次起稳定全绿）

---

## 1 Step 1：守卫用例（TC-B4-07）

### 1.1 新增用例

文件：`apps/pc/test/recipes-page.test.ts`（追加到文件末尾，第 186–195 行；`root` 常量与 `readFileSync` import 复用文件已有，未重复定义）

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

### 1.2 一写即绿（brief Step 2 的「预期失败」未发生）

```
cd d:\Seed\video-keeper\apps\pc; node --test test/recipes-page.test.ts; $LASTEXITCODE
```
输出末 10 行：
```
✔ P5.1 TC-B4-04b field panel resets on drawer open and trial failure (0.1377ms)
✔ P5.1 TC-B4-07 new test titles are greppable and in scope (0.3862ms)
ℹ tests 10
ℹ pass 10
ℹ fail 0
ℹ skipped 0
0
```
原因（已实测）：`apps/crawler/test/recipe-v2.test.ts` 18 条用例标题全部是 `test('P5.1 TC-B…` 连写格式（第 31 行起）；`apps/crawler/test/recipe-v2.test.ts` 对 `playwright|puppeteer|library_person|library_credit|douban.com` 的命中为 0；`apps/pc/package.json` 的 `devDependencies` 无 `jsdom`。

### 1.3 临时造红（证明判别力，两次，均已复原）

**造红 A：标题格式**

1. 把 `apps/crawler/test/recipe-v2.test.ts` 里全部 18 处 `test('P5.1 TC-B` 临时替换为 `test('P5 TC-B`；
2. 跑 `cd apps\pc; node --test test/recipes-page.test.ts`：
```
✖ P5.1 TC-B4-07 new test titles are greppable and in scope (0.6052ms)
ℹ fail 1
  AssertionError [ERR_ASSERTION]: new test titles are greppable
exit 1
```
3. `git checkout -- apps/crawler/test/recipe-v2.test.ts` 复原，实测 `Select-String -Pattern "^test\('P5\.1 TC-B" | Measure-Object` = `18`。

**造红 B：越界词**

1. 在 `apps/crawler/test/recipe-v2.test.ts` 的 `v2Sample` 上方临时加一行注释 `// 临时造红：douban.com`；
2. 跑同一命令：
```
✖ P5.1 TC-B4-07 new test titles are greppable and in scope (0.7236ms)
ℹ fail 1
  AssertionError [ERR_ASSERTION]: 越界词 douban.com 命中 0
exit 1
```
3. 复原（同一 `git checkout`），`git diff --stat apps/crawler/test/recipe-v2.test.ts` 输出为空。

**复原后回绿**：`tests 10 / pass 10 / fail 0`，`$LASTEXITCODE` = 0。

---

## 2 Step 2：两个包全量回归

| 包 | 命令 | tests | pass | fail | 末行 | exit |
|---|---|---|---|---|---|---|
| crawler | `cd apps\crawler; node --test` | 115 | 115 | 0 | `ℹ fail 0` | 0 |
| pc | `cd apps\pc; node --test` | 219 | 219 | 0 | `ℹ fail 0` | 0 |

两条均 `ℹ skipped 0`（未增长）。

补充（用于 plan 实施进度表的出口证据列，逐文件实跑）：

| 文件 | tests | pass | fail | exit |
|---|---|---|---|---|
| `apps/crawler/test/recipe-v2.test.ts` | 18 | 18 | 0 | 0 |
| `apps/crawler/test/normalize.test.ts` | 6 | 6 | 0 | 0 |
| `apps/crawler/test/validate-browser.test.ts` | 23 | 23 | 0 | 0 |
| `apps/crawler/test/job-detail.test.ts` | 11 | 11 | 0 | 0 |
| `apps/pc/test/render-bridge.test.ts` | 23 | 23 | 0 | 0 |
| `apps/pc/test/crawler-confirm.test.ts` | 3 | 3 | 0 | 0 |
| `apps/pc/test/recipes-page.test.ts` | 10 | 10 | 0 | 0 |

---

## 3 Step 3：交付门 `pnpm check`

命令：`cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE`，共跑 **3 次**（1 次抖动、2 次全绿）。

### 3.1 第 1 次：test 步骤失败（抖动，与本改动无关）

```
apps/pc test: ✖ TC-B3-16 建号接口：弱密码 400、重复与本机已有账号 409、成功 201 且无明文 (330.7405ms)
apps/pc test:   [TypeError [Error]: fetch failed] { [cause]: Error: bad port … at post (file:///D:/Seed/video-keeper/apps/pc/test/onboarding.test.ts:63:5) }
[check] test 失败，退出码 1
[ELIFECYCLE] Command failed with exit code 1.
EXIT=1
```
判断：`apps/pc/test/helpers/server.ts:17` 用 `port: 0` 让系统分配临时端口，`apps/pc/src/main/server/index.ts:25` 直接 `listen`；`undici` 内置 bad-port 名单会拒绝部分端口，偶发命中即 `fetch failed / bad port`。该失败面不在本任务范围内，**未改动任何相关文件**；直接复跑验证稳定性。

（说明：第 1 次只截取了尾部输出，未落整份日志；第 2、3 次已落完整日志。）

### 3.2 第 2 次：全绿（日志 `.session/sdd/p5-1-crawler-render/task-15-check-run2.log`）

```
[check] typecheck -> pnpm -r typecheck
[check] gen-dirty -> git diff --exit-code -- packages/protocol/src/generated packages/tokens/src/generated apps/android/app/src/main/java/com/keeper/core apps/pc/src/renderer/ui/tokens.generated.css
[check] gen -> pnpm gen
[check] gen-diff -> git diff --exit-code -- packages/protocol/src/generated packages/tokens/src/generated apps/android/app/src/main/java/com/keeper/core apps/pc/src/renderer/ui/tokens.generated.css
[check] test -> pnpm -r test
...
apps/pc test: ℹ tests 219 / pass 219 / fail 0
apps/crawler test: ℹ tests 115 / pass 115 / fail 0
check 全部通过
```
`EXIT=0`；五行 `[check]` 全出现，无「跳过」字样。

生成目录：`[gen] errors changed=false outputs=2`、`[gen] tokens changed=false outputs=4`，**未改动任何 `GENERATED_DIRS` 产物**（gen-dirty / gen-diff 两关均过），无需复原。

### 3.3 第 3 次（两笔提交之后复核）：全绿（日志 `.session/sdd/p5-1-crawler-render/task-15-check-postcommit.log`）

同样五行 `[check]`、`apps/pc test: ℹ fail 0`、`apps/crawler test: ℹ fail 0`，末行 `check 全部通过`，`EXIT=0`；`[gen]` 两行仍 `changed=false`。

---

## 4 Step 4：文档回填逐处（改前 → 改后）

### 4.1 `docs/prds/20261224123941-p5-1-crawler-render/spec.md`

| 位置 | 改前 | 改后 |
|---|---|---|
| `spec.md:12`（头部交付签名） | 正文基线 `9aa151b`｜…（交付时复跑回填） | 正文基线 `7a394c1`｜…（exit 0，交付门实跑回填） |
| `spec.md:174`（§3.1 接口） | `export function dryRunTimeoutFor(recipe: RecipeV2 \| Recipe, queuedMs: number): number` | 同句 `queuedMs: number` → `queuedMs?: number` |
| `spec.md:297`（§8 修订记录，新增一行） | —（原表末行为 Ruling 9 的「口径修正」行） | `\| 2026-12-24 \| 签名回填 \| §3.1 dryRunTimeoutFor 第二参数改为可选（queuedMs?: number）；§1 头部与 §9 交付签名按提交 A 回填 \| §3.1 原措辞与 Task 8 实现（按可选参数落）冲突，裁定保持可选（SDD Ruling 21 回填）；签名单提交内自指不可能，拆两笔提交（SDD Ruling 27） \|` |
| `spec.md:301`（§9 交付签名） | 正文基线 `9aa151b` | 正文基线 `7a394c1` |

### 4.2 `docs/prds/20261224123941-p5-1-crawler-render/testcase.md`

| 位置 | 改前 | 改后 |
|---|---|---|
| `testcase.md:9`（新增签名行，紧跟 `依据件` 行之后） | 无此段（`依据件` 行后直接是 `执行环境` 行） | `> **交付签名**：testcase｜senior-sdet｜正文基线 \`7a394c1\`｜证据 \`cd d:\Seed\video-keeper; pnpm check; $LASTEXITCODE\` 末行 \`check 全部通过\`` |
| `testcase.md:404`（TC-B1-03 标题） | `…超时回 E_RENDER_TIMEOUT，且带 finalUrl 与 title` | `…超时回 E_RENDER_TIMEOUT，失败体键集含 finalUrl / title（超时为空串）` |
| `testcase.md:408`（前置） | `fake Renderer 的 load 返回 finalUrl: 'https://movie.douban.com/subject/1292052/'、title: '豆瓣电影'，但永不满足 wait.selector` | `fake Renderer 的 load 要 40ms 才返回 finalUrl / title，而 wait.selector 在注入的 timeoutMs = 20 内等不到（load 未 resolve 时取不到页面信息）` |
| `testcase.md:413`（步骤 4 的检索式） | 含 `'timeout keeps finalUrl and title'` 这一不存在的断言名 | 改为 `'失败体键集'`、`'超时时拿不到 title'`（与用例实际断言名一致；实跑 `Select-String` 命中 6 行） |
| `testcase.md:417`（判据原「timeout keeps finalUrl and title」那条） | `body.finalUrl 为 fake 给出的 URL，body.title === '豆瓣电影'` | `finalUrl 与 title 两个键必须在（键集 deepEqual 六个键 code/finalUrl/message/ok/queuedMs/title）；超时时两者为空串（load 未 resolve 时取不到页面信息，SDD Ruling 15）` |

该 TC 其它判据（200 / `code` / `message` / `queuedMs` / `dispose` / `eval=0` / 不改任务状态）**未改动**。
依据：`apps/pc/test/render-bridge.test.ts:276-282`（键集 deepEqual 六键、`res.body.title === ''`、`res.body.finalUrl === ''`）。

### 4.3 `docs/prds/20261224123941-p5-1-crawler-render/plan.md`

| 位置 | 改前 | 改后 |
|---|---|---|
| `plan.md:9`（交付签名） | 正文基线 `9aa151b`｜…（交付时复跑回填） | 正文基线 `7a394c1`｜…（exit 0，交付门实跑回填） |
| `plan.md:2292` B0 | 状态「未开始」｜`recipe-v2.test.ts` / `normalize.test.ts` 末行 `# fail 0` | 状态「完成」｜`recipe-v2.test.ts` 18/18、`normalize.test.ts` 6/6 末行 `# fail 0`（命令 + exit 0） |
| `plan.md:2293` B1 | 未开始 | 完成｜`render-bridge.test.ts` 23/23 末行 `# fail 0`（exit 0） |
| `plan.md:2294` B2 | 未开始 | 完成｜`validate-browser.test.ts` 23/23 末行 `# fail 0`（exit 0） |
| `plan.md:2295` B3 | 未开始｜「抽检 5 张图」 | 完成｜`job-detail.test.ts` 11/11、`crawler-confirm.test.ts` 3/3 末行 `# fail 0`；**上线前抽检 5 张图：人工待办（未执行）** |
| `plan.md:2296` B4 | 未开始 | 完成｜`recipes-page.test.ts` 10/10 全绿（末行 `# fail 0`）+ `pnpm check` 末行 `check 全部通过`（exit 0） |

Ruling 29：同目录 `index.md`、`demo-code.md` **未改动、未暂存、未提交**。

---

## 5 两笔提交与工作区对照

### 5.1 提交

| 笔 | short SHA | 标题 | 文件 | 是否只含预期文件 |
|---|---|---|---|---|
| A | `7a394c1` | `test(p5.1): 回归与越界词用例` | `apps/pc/test/recipes-page.test.ts`（1 file changed, 11 insertions） | 是 |
| B | `e948fb6` | `docs(p5.1): 交付签名回填与口径修订` | `docs/prds/20261224123941-p5-1-crawler-render/{plan.md,spec.md,testcase.md}`（3 files changed, 3789 insertions；三份此前均为未跟踪文件，故显示 create） | 是 |

未使用 `git add -A` / `git add .`；两笔均逐个路径 `git add`。

### 5.2 `git status --short` 前后对照

**提交 A 之前**（与任务启动时一致 + 唯一新增项 `M apps/pc/test/recipes-page.test.ts`）：
```
 M apps/pc/src/main/db/migrate.ts
 M apps/pc/test/crawler-pages.test.ts
 M apps/pc/test/db-repair.test.ts
M  apps/pc/test/recipes-page.test.ts   ← 仅此项被 git add
?? .session/reviews/2026-12-24-panel-p5-1-prd/
?? .session/sdd/
?? apps/pc/test/crawler-supervisor.test.ts
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-job-created.png
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-new-job.png
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-verified.png
?? docs/prds/20261224123941-p5-1-crawler-render/          ← 整目录未跟踪
```

**两笔提交之后**：
```
 M apps/pc/src/main/db/migrate.ts
 M apps/pc/test/crawler-pages.test.ts
 M apps/pc/test/db-repair.test.ts
?? .session/reviews/2026-12-24-panel-p5-1-prd/
?? .session/sdd/
?? apps/pc/test/crawler-supervisor.test.ts
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-job-created.png
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-new-job.png
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-verified.png
?? docs/prds/20261224123941-p5-1-crawler-render/demo-code.md   ← Ruling 29：不提交
?? docs/prds/20261224123941-p5-1-crawler-render/index.md       ← Ruling 29：不提交
```
即：只剩任务说明里列出的既有未提交项（原先合并显示的 `?? docs/prds/20261224123941-p5-1-crawler-render/` 现拆成两份未跟踪源稿），无本任务遗留改动。

任务过程产生的临时证据文件（均在已未跟踪的 `.session/sdd/` 下，不参与提交）：`task-15-gitstatus-before.txt`、`task-15-check-run2.log`、`task-15-check-postcommit.log`。

---

## 6 自审发现与顾虑

1. **`pnpm check` 首次跑抖动（唯一顾虑）**：第 1 次 `[check] test` 失败在 `apps/pc/test/onboarding.test.ts:63` 的 `fetch failed / bad port`（`port: 0` 由系统分配端口、命中 undici 的 bad-port 名单）。第 2、3 次连跑均末行 `check 全部通过`、exit 0。判断为既有测试设施抖动，与本任务改动无关；按要求未改动相关文件。
2. **TC 号重复**：`apps/pc/test/recipes-page.test.ts` 原有 `P5 TC-B4-07 save disabled on invalid, id readonly when editing`，本任务按 brief 新增 `P5.1 TC-B4-07 new test titles are greppable and in scope`，两条标题不同但 TC 号相同。brief 给的是逐字标题，未改名；如需区分，应由 brief 侧统一编号。
3. **`testcase.md` 步骤 4 的检索式**：原检索式含 `'timeout keeps finalUrl and title'`，而用例里该断言名早已不存在（等价断言已在 `render-bridge.test.ts` 里拆成「失败体键集」+「超时时拿不到 title/finalUrl」）。为避免 TC 的机械步骤指向空命中，随 Ruling 15 的回填一并改到实际断言名；已实跑 `Select-String` 校验命中 6 行。这属于该 TC（TC-B1-03）自身口径，未触碰其它 TC。
4. `spec.md:301`（§9）与 `spec.md:12`（头部）两处签名原本都是同一个值 `9aa151b`，两处都已回填为 `7a394c1`，避免出现两处签名不一致。
5. 生成目录（`packages/protocol/src/generated`、`packages/tokens/src/generated`、`apps/android/.../core`、`apps/pc/src/renderer/ui/tokens.generated.css`）三次 `pnpm check` 均 `changed=false`，无生成物需要复原或排除。

---

# fix round 1（评审 Important 1 + Minor 2/3/4/5/6）

起点 HEAD `e948fb6` → 结束 HEAD `207a213`。工作范围：3 个测试夹具、1 个守卫用例、三份文档。

## R1.1 改了什么

### R1.1.1 夹具中性化（Important 1 第 1 件）

| 文件 | 改前命中行 | 改后 | 规则 |
|---|---|---|---|
| `apps/crawler/test/validate-browser.test.ts` | `douban.com` 12 行（全部 `movie.douban.com`） | 0 | `movie.douban.com` → `movie.example.test` |
| `apps/crawler/test/job-detail.test.ts` | 10 行（全部 `movie.douban.com`，第 33–42 行 10 个 `URL_*` 常量） | 0 | 同上 |
| `apps/pc/test/render-bridge.test.ts` | 3 行（`:61`、`:391` 为 `movie.douban.com`；`:250` 为 `sec.douban.com`） | 0 | `movie.douban.com` → `movie.example.test`；`sec.douban.com` → `sec.example.test`（保留 `sec.` 主机名前缀，`apps/pc/src/main/crawler/render-bridge.ts:132`「    return new URL(finalUrl).hostname.startsWith('sec.')」判据不变，TC-B1-05 仍有效） |

中文字符串（`'豆瓣电影'`、`'豆瓣'`）按指令保留，只换域名。
改后复跑校验：`Select-String -Path <7 个新测试文件> -Pattern 'douban\.com'` → `douban.com 命中总数=0`。

### R1.1.2 守卫扩面（Important 1 第 2 件 + Minor 3/4）

`apps/pc/test/recipes-page.test.ts:186-213`，`P5.1 TC-B4-07 new test titles are greppable and in scope` 重写：

- **扫 7 个文件**：`apps/crawler/test/{recipe-v2,normalize,validate-browser,job-detail}.test.ts`、`apps/pc/test/{render-bridge,crawler-confirm,recipes-page}.test.ts`；失败消息带文件名（如「越界词 douban.com 命中 0（apps/crawler/test/validate-browser.test.ts）」）。
- **Minor 4**：把 `assert.match(crawlerTests, /TC-B0-01/)` 这类近乎空断言删掉，改成逐文件计数——`^test\(` 行数 = 以 `^test\('P5\.1 TC-B` 开头的行数，且 > 0；不等时报「用例标题都以 P5.1 TC-B 连写开头（文件：n/m）」。
- **Minor 3**：`jsdom` 检查改为 `Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })`，`dependencies` 与 `devDependencies` 都覆盖。
- **越界词去字面量**：守卫文件本身也在扫描范围内，原先字面量数组会让它扫到自己（实跑报「越界词 playwright 命中 0（apps/pc/test/recipes-page.test.ts）」），故改为 `['play' + 'wright', 'puppe' + 'teer', 'library_' + 'person', 'library_' + 'credit', 'douban' + '.com']`，运行时仍是原来五个词。
- **连带改动（为满足 7 个文件计数相等）**：`recipes-page.test.ts` 里 4 条 P5 旧标题 `test('P5 TC-B4-05/06/07/08 …` 前缀补成 `P5.1 `（断言体一字未改；`:36`、`:52`、`:87`、`:96`）。harness 的「P5 已有断言不得破」判据只看断言体，重命名不影响其成立。

改后计数（命令：`Select-String -Path <7 文件> -Pattern "^test\(" / "^test\('P5\.1 TC-B" | Measure-Object`）：

```
apps\crawler\test\recipe-v2.test.ts      => all=18 p51=18
apps\crawler\test\normalize.test.ts      => all=6  p51=6
apps\crawler\test\validate-browser.test.ts => all=23 p51=23
apps\crawler\test\job-detail.test.ts     => all=11 p51=11
apps\pc\test\render-bridge.test.ts       => all=23 p51=23
apps\pc\test\crawler-confirm.test.ts     => all=3  p51=3
apps\pc\test\recipes-page.test.ts        => all=10 p51=10
```

### R1.1.3 文档（Minor 2 / Minor 5 + 基线哈希）

| 位置 | 改前 → 改后 |
|---|---|
| `spec.md:12` | 正文基线 `7a394c1` → `72070a1` |
| `spec.md:301` | 正文基线 `7a394c1` → `72070a1` |
| `plan.md:9` | 正文基线 `7a394c1` → `72070a1` |
| `testcase.md:9` | 正文基线 `7a394c1` → `72070a1`，并在行尾补 `（exit 0，交付门实跑回填）`（Minor 2，与 spec/plan 同构） |
| `plan.md:2287`（新增一行，紧跟 Task 15 Step 5，历史正文未改） | 新增：「执行说明（实交口径）：本步原写『一个提交同时含测试与三份文档签名』，但『正文基线取本次提交哈希』在单提交内自指不可能，故实交拆两笔——提交 C 只含测试（`fix(p5.1): 越界词夹具中性化与守卫扩到全部新测试文件`），提交 D 只含三份文档（`docs(p5.1): 交付签名基线更新与执行说明`），三份签名的『正文基线』取提交 C 的短哈希。」（Minor 5） |
| `testcase.md:99`（R-28 行） | `apps/pc/test/recipes-page.test.ts:45`「test('P5 TC-B4-06 …」/ `:80`「test('P5 TC-B4-07 …」 → `:52`「test('P5.1 TC-B4-06 …」/ `:87`「test('P5.1 TC-B4-07 …」（因 R1.1.2 重命名 + 原行号本就漂移，按内容定位到实际行） |
| `testcase.md:833`（TC-B4-03 前置） | 同上两处引用同步改到 `:52` / `:87` 与 `P5.1 ` 前缀 |
| `testcase.md:896`（TC-B4-06 判据） | `recipes-page.test.ts` 的 `P5 TC-B4-05..08` → `P5.1 TC-B4-05..08` |

`index.md` / `demo-code.md` 未改动、未暂存。

## R1.2 造红自证（两次，均已复原）

**造红 A：域名回退**
把 `apps/crawler/test/validate-browser.test.ts:9` 的 `https://movie.example.test/subject/1292052/` 临时改回 `https://movie.douban.com/subject/1292052/`，跑 `cd apps\pc; node --test test/recipes-page.test.ts`：
```
✖ P5.1 TC-B4-07 new test titles are greppable and in scope (1.006ms)
ℹ fail 1
  AssertionError [ERR_ASSERTION]: 越界词 douban.com 命中 0（apps/crawler/test/validate-browser.test.ts）
EXIT=1
```
改回 `movie.example.test` 后：`✔ P5.1 TC-B4-07 new test titles are greppable and in scope`，`tests 10 / pass 10 / fail 0`，`EXIT=0`。

**造红 B：标题格式**
把 `apps/crawler/test/job-detail.test.ts:87` 的 `test('P5.1 TC-B3-01 detail job total items one'` 临时改成 `test('P5 TC-B3-01 …'`，跑同一命令：
```
✖ P5.1 TC-B4-07 new test titles are greppable and in scope (1.1635ms)
ℹ fail 1
  AssertionError [ERR_ASSERTION]: 用例标题都以 P5.1 TC-B 连写开头（apps/crawler/test/job-detail.test.ts：10/11）
EXIT=1
```
复原后：`tests 10 / pass 10 / fail 0`，`EXIT=0`。

（另附一次「守卫自身被扫中」的实证，见 R1.1.2 越界词去字面量：改成字面量数组时守卫红在 `apps/pc/test/recipes-page.test.ts` 自己身上，说明扩面确实覆盖了它。）

## R1.3 四条验证命令（提交前后都有）

**提交 C 之前**

| 命令 | 末行 / 关键值 | exit |
|---|---|---|
| `cd apps\crawler; node --test` | `ℹ tests 115` / `pass 115` / `fail 0` | 0 |
| `cd apps\pc; node --test` | `ℹ tests 219` / `pass 219` / `fail 0` | 0 |
| `cd d:\Seed\video-keeper; pnpm check`（`Tee-Object` 落 `.session\sdd\p5-1-crawler-render\task-15-check-postfix.log`） | 五行 `[check]` 全出，`[gen] errors changed=false`、`[gen] tokens changed=false`，末行 `check 全部通过` | 0 |

**提交 D 之后（复核）**

`git status --short`（只剩既有未提交项）：
```
 M apps/pc/src/main/db/migrate.ts
 M apps/pc/test/crawler-pages.test.ts
 M apps/pc/test/db-repair.test.ts
?? .session/reviews/2026-12-24-panel-p5-1-prd/
?? .session/sdd/
?? apps/pc/test/crawler-supervisor.test.ts
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/spike/
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-job-created.png
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-new-job.png
?? docs/prds/20261224080625-p5-crawler-subtitle/artifacts/ui/crawler-verified.png
?? docs/prds/20261224123941-p5-1-crawler-render/demo-code.md
?? docs/prds/20261224123941-p5-1-crawler-render/index.md
```
`pnpm check`（全量日志 `.session\sdd\p5-1-crawler-render\task-15-check-postfix2.log`）：
```
apps/pc test: ℹ tests 219 / pass 219 / fail 0
apps/crawler test: ℹ tests 115 / pass 115 / fail 0
check 全部通过
EXIT=0
```
本次两跑都没有再出现 `onboarding.test.ts` 的 `bad port` 抖动。

## R1.4 两笔提交

| 笔 | short SHA | 标题 | 文件 | 只含预期文件 |
|---|---|---|---|---|
| C | `72070a1` | `fix(p5.1): 越界词夹具中性化与守卫扩到全部新测试文件` | `apps/crawler/test/validate-browser.test.ts`、`apps/crawler/test/job-detail.test.ts`、`apps/pc/test/render-bridge.test.ts`、`apps/pc/test/recipes-page.test.ts`（4 files changed, 54 insertions(+), 36 deletions(-)） | 是 |
| D | `207a213` | `docs(p5.1): 交付签名基线更新与执行说明` | `docs/prds/20261224123941-p5-1-crawler-render/{spec.md,testcase.md,plan.md}`（3 files changed, 8 insertions(+), 7 deletions(-)） | 是 |

未用 `git add -A`；`index.md` / `demo-code.md` 未暂存；`migrate.ts`、`crawler-pages.test.ts`、`db-repair.test.ts`、`crawler-supervisor.test.ts` 等既有未提交项一字未动。

## R1.5 自审与残留

1. 提交 C 里包含了 `recipes-page.test.ts` 4 条旧标题的前缀重命名（`P5 ` → `P5.1 `）。这是 Minor 4「7 个文件计数相等」的必然代价；断言体未改，harness 的「P5 已有断言不得破」仍然成立，但 `testcase.md` 三处按旧标题引用的锚（`:99`、`:833`、`:896`）已同步改到新标题与实际行号，避免文档引用变成假锚。
2. `TC-B4-07` 在本文件里仍有两条同号用例（`save disabled on invalid…` 与 `new test titles are greppable…`），round 1 未处理，仍待 brief 侧统一定号。
3. `plan.md` 里 Task 15 的 Step 1/Step 3 仍留着旧的守卫代码片段（只扫 `recipe-v2.test.ts` 的版本）。按 Minor 5 的「不改 plan 历史正文」约束，只补了 Step 5 后的一行执行说明，未回改代码片段；若后续评审要求 plan 与实现逐字一致，需要另立一条改 plan 正文的授权。
4. 本次两跑 `pnpm check` 均一次通过，`[gen]` 两行 `changed=false`，生成目录无残留。

---

# fix round 2（Ruling 32：定向回退）

起点 HEAD `207a213` → 结束 HEAD `6728c7e`。范围：1 个测试文件的标题与守卫、`testcase.md` 三处引用、四处签名基线。

## R2.1 回退了哪 4 条标题（`apps/pc/test/recipes-page.test.ts`，断言体一字未动）

| 行 | 改前（round 1 引入） | 改后（回到 P5 原样） |
|---|---|---|
| `:36` | `test('P5.1 TC-B4-05 list has seven columns, drawer is 900px'` | `test('P5 TC-B4-05 list has seven columns, drawer is 900px'` |
| `:52` | `test('P5.1 TC-B4-06 import rejects oversize and non-utf8'` | `test('P5 TC-B4-06 import rejects oversize and non-utf8'` |
| `:87` | `test('P5.1 TC-B4-07 save disabled on invalid, id readonly when editing'` | `test('P5 TC-B4-07 save disabled on invalid, id readonly when editing'` |
| `:96` | `test('P5.1 TC-B4-08 copy suffix tried once, trial timeout fifteen seconds'` | `test('P5 TC-B4-08 copy suffix tried once, trial timeout fifteen seconds'` |

回退后该文件实测：4 条 `P5 TC-B4-…` + 6 条 `P5.1 TC-B4-…`，`node --test test/recipes-page.test.ts` → `ℹ tests 10 / pass 10 / fail 0`，`$LASTEXITCODE` = 0。

## R2.2 新断言写法（`apps/pc/test/recipes-page.test.ts:203-208`）

不再拿 `^test\(` 总行数做等式（历史 P5 用例会进来），改成两层：

```ts
const titles = source.split('\n').filter((line) => line.startsWith('test('))
// 只约束本交付新增的 P5.1 前缀用例；历史 P5 用例（如 `test('P5 TC-B4-05 …`）不计入
const tagged = titles.filter((line) => /^test\('P5\.1 TC-B/.test(line))
const prefixed = titles.filter((line) => /^test\('P5\.1 /.test(line))
assert.ok(tagged.length >= 1, `至少一条 P5.1 TC-B 用例（${file}）`)
assert.equal(prefixed.length, tagged.length, `凡 P5.1 开头的标题都必须带 TC 编号（${file}：${tagged.length}/${prefixed.length}）`)
```

即：每个文件至少 1 条 `^test\('P5\.1 TC-B`；且凡是 `P5.1 ` 开头的标题都必须带 TC 编号（`P5.1` 前缀集合与 `P5.1 TC-B` 集合相等）。保留上一轮：7 文件 × 5 越界词为 0、域名中性化、`jsdom` 查 `dependencies` + `devDependencies`。

## R2.3 回退了哪 3 处引用（`testcase.md`）

| 行 | 改前（round 1 引入） | 改后 |
|---|---|---|
| `:99`（R-28 行） | `…recipes-page.test.ts:52`「test('P5.1 TC-B4-06 …」/`:87`「test('P5.1 TC-B4-07 …」 | `…recipes-page.test.ts:52`「test('P5 TC-B4-06 …」/`:87`「test('P5 TC-B4-07 …」 |
| `:833`（TC-B4-03 前置） | 同上两处 `P5.1 ` 前缀 | 回到 `P5 ` 前缀（行号 `:52` / `:87` 保留） |
| `:896`（TC-B4-06 判据） | `recipes-page.test.ts` 的 `P5.1 TC-B4-05..08` | `recipes-page.test.ts` 的 `P5 TC-B4-05..08` |

行号锚说明：原稿写的是 `:45` / `:80`，但这两条标题当前实际在 `:52` / `:87`（round 1 只是改标题前缀，未动行数，`:45`/`:80` 在本轮之前就已漂移）。按「锚必须可核」保留实测行号 `:52` / `:87`，标题文本回退为 `P5 ` 原样——两条锚的原文子串现已逐字命中（`Select-String -Pattern "test\('P5(\.1)? TC-B4-0[5-8]"` 命中 `testcase.md:99`、`testcase.md:833`）。

## R2.4 签名改指（四处 `72070a1` → `e16049a`）

| 位置 | 改后值 |
|---|---|
| `spec.md:12` | 正文基线 `e16049a` |
| `spec.md:301` | 正文基线 `e16049a` |
| `plan.md:9` | 正文基线 `e16049a` |
| `testcase.md:9` | 正文基线 `e16049a`（round 1 加的尾注 `（exit 0，交付门实跑回填）` 保留） |

另：`plan.md:2287` 那行「执行说明（实交口径）」里原先点的是提交 C/D 与 `72070a1`，随本轮改签到实际的两笔「测试提交 / 文档提交」并写明 `e16049a`，避免签名与说明互相矛盾；`plan.md` 其余历史正文未改。

## R2.5 造红证据（一次，已复原）

把 `apps/pc/test/recipes-page.test.ts:113` 的 `test('P5.1 TC-B4-01 v2 field panel container'` 临时改成 `test('P5.1 some title without tc id'`（去掉 TC 编号），跑 `cd apps\pc; node --test test/recipes-page.test.ts`：

```
✖ P5.1 TC-B4-07 new test titles are greppable and in scope (1.4554ms)
ℹ fail 1
  AssertionError [ERR_ASSERTION]: 凡 P5.1 开头的标题都必须带 TC 编号（apps/pc/test/recipes-page.test.ts：5/6）
EXIT=1
```

复原后：`ℹ tests 10 / pass 10 / fail 0`，`EXIT=0`。

## R2.6 三条验证命令

**提交 E 之前**

| 命令 | 末行 / 关键值 | exit |
|---|---|---|
| `cd apps\crawler; node --test` | `ℹ tests 115` / `pass 115` / `fail 0` | 0 |
| `cd apps\pc; node --test` | `ℹ tests 219` / `pass 219` / `fail 0` | 0 |
| `cd d:\Seed\video-keeper; pnpm check`（`Tee-Object` → `.session\sdd\p5-1-crawler-render/task-15-check-postfix3.log`） | 五行 `[check]` 全出、`[gen]` 两行 `changed=false`，末行 `check 全部通过` | 0 |

**提交 F 之后（复核）**：`git status --short` 只剩既有未提交项 + `demo-code.md` / `index.md` 两份不提交稿；`pnpm check`（全量日志 `.session\sdd\p5-1-crawler-render/task-15-check-postfix3-after.log`）→ `apps/pc test: ℹ tests 219 / pass 219 / fail 0`、`apps/crawler test: ℹ tests 115 / pass 115 / fail 0`、末行 `check 全部通过`，`EXIT=0`。

## R2.7 两笔提交

| 笔 | short SHA | 标题 | 文件 | 只含预期文件 |
|---|---|---|---|---|
| E | `e16049a` | `fix(p5.1): 回退旧 P5 用例标题并收窄标题守卫` | `apps/pc/test/recipes-page.test.ts`（1 file changed, 8 insertions(+), 6 deletions(-)） | 是 |
| F | `6728c7e` | `docs(p5.1): 签名基线改指提交 E` | `docs/prds/20261224123941-p5-1-crawler-render/{spec.md,testcase.md,plan.md}`（3 files changed, 8 insertions(+), 8 deletions(-)） | 是 |

未用 `git add -A`；`index.md` / `demo-code.md` 未暂存；`migrate.ts`、`crawler-pages.test.ts`、`db-repair.test.ts`、`crawler-supervisor.test.ts` 等既有未提交项一字未动。

## R2.8 残留

1. `TC-B4-07` 在 `recipes-page.test.ts` 里仍是两条同号用例（P5 的 `save disabled on invalid…` 与 P5.1 的 `new test titles are greppable…`）。这是 Ruling 32 认定的「同号不同义」既有状况，本轮按指令不动，仍待 brief 侧统一定号。
