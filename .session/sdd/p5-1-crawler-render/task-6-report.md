# Task 6 报告：supervisor 注入渲染桥（B1）

## Status

DONE_WITH_CONCERNS｜提交 `72d1c43 feat(p5.1): supervisor 起桥并注入 endpoint/token`（2 文件）

## 一、实现

### `apps/pc/src/main/crawler/supervisor.ts`

1. **注入点**：`SupervisorDeps` 新增 `renderer?: Renderer`（测试注入 fake，生产留空走默认实现）。
2. **桥字段**：`private bridge: RenderBridge | null = null`；新增 `private async closeBridge()`（取字段 → 置空 → `close()`），`start()` 的失败路径与 `stop()` 都复用它，保证不重复关、不留监听端口。
3. **`start()` 顺序**：`attempts` 上限判定之后、`stopping = false` 与 `doSpawn()` 之前建桥——
   `const renderer = this.deps.renderer ?? (await createElectronRenderer()); if (renderer) this.bridge = await createRenderBridge({ renderer })`。
   崩溃重启复用同一个 `bridge`（`if (!this.bridge)` 守卫），不会在退避重试里反复建桥。
   `readHandshake` 抛错时先 `closeBridge()` 再抛出（起不来就没必要继续占端口）。
4. **`doSpawn()`**：`env` 末尾按桥是否存在补两个键——
   `...(this.bridge ? { KEEPER_RENDER_ENDPOINT: this.bridge.endpoint, KEEPER_RENDER_TOKEN: this.bridge.token } : {})`。
   `args` 保持 `[script, '--root', dataRoot]` 不变（token 不进 args）。
5. **`stop()`**：`this.stopping = true` 之后第一件事就是 `await this.closeBridge()`，三条退出分支（无 child / `interrupt` / 正常 shutdown）共用同一处收摊。
6. **生产 `Renderer`（隐藏窗口）**：新增 `createElectronRenderer(): Promise<Renderer | null>`，写在同文件内。
   - `electron` **懒加载**（`await import('electron').catch(() => null)`），`typeof BrowserWindow !== 'function'` 时回 `null`；
     `node --test` 下 `import('electron')` 拿到的是二进制路径字符串（实测 `BrowserWindow: undefined | default: string`），因此测试进程永不加载窗口实现。
   - 每个 `load` 新建 `{ show:false, webPreferences:{ sandbox:true, contextIsolation:true, nodeIntegration:false, partition:'keeper-render' } }`；
     `setWindowOpenHandler(() => ({ action:'deny' }))` 禁新窗口，`will-download` 拦截下载（`dispose` 里 `removeListener`，不堆积监听器）；
     `wait.selector` 用 `document.querySelector` 轮询（selector 经 `JSON.stringify` 成字面量），到 `wait.timeoutMs` 抛错；`dispose` 只 `destroy()` 当前窗口一次。

## 二、TDD

### RED（先写用例）

追加 4 条用例到 `apps/pc/test/render-bridge.test.ts`，实现前跑：

- 命令：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE`
- 首行输出：`✖ P5.1 TC-B1-08 spawn env has render endpoint (1.309ms)`
- 结果：22 tests / 18 pass / **4 fail**，exit 1（brief 预估 1 条红，实际 4 条：三条新用例都依赖同一处缺失实现）
  - `✖ spawn env has render endpoint`：`env.KEEPER_RENDER_ENDPOINT` 为 `undefined`
  - `✖ stop closes render bridge (interrupt)` / `✖ stop continue closes render bridge`：`Failed to parse URL from undefined/render`
  - `✖ token never logged`：同上（桥未起，请求路径不存在）

### GREEN

- 命令：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE`
- 末行：`ℹ tests 22 / ℹ pass 22 / ℹ fail 0`，exit **0**
- 全量：`cd apps\pc; node --test; $LASTEXITCODE` → `ℹ tests 209 / ℹ pass 209 / ℹ fail 0`，exit **0**（含既有 `test/crawler-supervisor.test.ts` 的 TC-B4-20/TC-B4-21）
- 类型：`cd apps\pc; npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` → 无输出，`TSC_EXIT=0`

### 新增用例覆盖（均以 `P5.1 ` 开头并含 TC-B1-08）

| 用例 | 断言 |
|---|---|
| `spawn env has render endpoint` | env 有 `KEEPER_RENDER_ENDPOINT`（`/^http:\/\/127\.0\.0\.1:\d+$/`）与 `KEEPER_RENDER_TOKEN`（非空）；**用它俩 POST `/render` 回 200**（地址与 token 确实就是桥自己的）、改拿 sidecar 的 `sidecar` token 请求回 **401**；`args` 恰为 `[<main.ts>, '--root', C:\tmp\keeper-root]` 且不含 token；`recipes.js` 不含 token、不含 `KEEPER_RENDER_TOKEN` |
| `stop closes render bridge (interrupt)` / `stop continue closes render bridge` | 停之前同地址 POST 回 200；`stop(choice)` 后 `isUp() === false`，再 POST **连接被拒**（`assert.rejects`）——是端口真关，不是只把字段置空 |
| `token never logged` | 窥探 `console.{log,info,warn,error,debug,trace}` 全程（含 `start`、401 请求、200 请求、`stop`）：没有任何一行含 token；同时正向断言 token **确实**经 env 交给了 sidecar（避免反向断言空转） |

## 三、改动文件

| 文件 | 说明 |
|---|---|
| `apps/pc/src/main/crawler/supervisor.ts` | 本任务实现；**⚠️ 本次提交含该文件既有未提交的 P5 改动**（`REPO_ROOT` + `sidecarScriptPath()` + `join, resolve` 导入，即 sidecar 入口按仓库根解析的 cwd 修复）。逐行差异见 `git show 72d1c43 -- apps/pc/src/main/crawler/supervisor.ts` |
| `apps/pc/test/render-bridge.test.ts` | 追加 4 条用例 + 两个夹具（`fakeChild()`、`supervisorWith()`）与 `ROOT` 常量 |

未执行 `git add -A` / `git add .`；`git status` 里其余既有改动（`db/migrate.ts`、`crawler.js`、`index.html`、`crawler-pages.test.ts`、`db-repair.test.ts`、未跟踪的 `crawler-supervisor.test.ts` 等）未进本次提交。

## 四、自查发现

1. **变异验证**：把 `doSpawn` 里的两个 env 键删掉后重跑 → 4 条新用例全红（exit 1），说明它们真的钉住了 env 注入。恢复后全绿。
2. **踩到并修掉的坑（值得记一笔）**：用例最初同时劫持 `process.stdout.write` / `process.stderr.write` 来抓日志，结果把 `node --test` 报告器自己的输出也吞了——表现为「某条用例跑不出现」「tests 计数在 20/21/22 之间飘」「失败被记到别的用例名下」。定位方式：先怀疑 `for…of` 批量注册（单文件探针证明批量注册正常），再把劫持范围收窄到 `console.*` 后计数稳定为 22。**教训：测试里不许劫持 stdout/stderr，只能劫持 `console`。**
3. **失败路径的收摊**：`assertBridgeClosedAfterStop` 与 `token never logged` 都补了 `finally`，断言早早失败时也会 `stop()`——否则桥的监听端口会让测试进程挂住（变异实验中实际出现过一次挂死）。
4. **`stop('continue')` 的隔离**：`supervisorWith()` 注入 `fetchJson`，避免 `stop('continue')` 真去打 `127.0.0.1:7311`。
5. 既有 `TC-B1-01 render ok shape` 的 `queuedMs === 0` 断言在机器负载高时会红一次（实测 `queuedMs` 为 1ms，`1 !== 0`）。属 Task 5 遗留的时序断言，未在本次改动范围内修改，见顾虑 4。

## 五、顾虑

1. **生产 `Renderer` 零自动化覆盖**：隐藏窗口实现只能靠手动跑 Electron 验证（`node --test` 无 Electron 运行时）。它现在的正确性由代码评审与后续 B2 真机联调承担；本任务用「懒加载 + 回 null」保证测试进程永不加载它。
2. **无渲染器时降级为「不启桥」**：`deps.renderer` 缺失且拿不到 Electron 时，`start()` 照常起 sidecar 但 env 里没有两个键——这是为了让既有 `TC-B4-21`（真 sidecar、不注入 renderer、在 `node --test` 下跑）继续通过，也与 spec §3.3「桥不启动：其余链路不受影响」一致。代价：plan 里「spawn env 中恒含两键」在无渲染器场景不成立；此时 `browser` 引擎是否回 415 取决于 Task 9 的开关，本任务不做判定。
3. **`stop()` 先关桥再停 sidecar**：正在渲染的 `/render` 会收到连接关闭；考虑到退出三选一本身就是停机语义，按 brief 的写法实现。副作用是 sidecar 侧的 `/jobs/pause-all`、`/shutdown` 已经不可能再触发渲染，行为更保守。
4. **`queuedMs === 0` 时序断言偏脆**（Task 5 遗留，非本任务引入）：单请求下 `Date.now() - queuedAt` 可能为 1ms，负载高时会误红；建议后续改成 `<= 5` 之类的容差。
5. `partition: 'keeper-render'` 是内存分区（不带 `persist:` 前缀），应用退出即清；若将来要复用登录态需另行设计，当前按「隔离用户日常会话」处理。

---

# Fix round 1（评审 Important 1）

## 问题

`stop()` 原实现把 `await this.closeBridge()` 放在 `killTree()` 之前，而 `render-bridge.ts` 的 `close()` 只在 `server.close(cb)` 回调里 resolve——`server.close()` 会等所有在途请求结束。退出时若恰有一次 `/render` 卡在 `wait.selector`（上限 20s），点「立即停止」也要先等这次渲染收尾才轮到 `killTree`。

## 改了什么（两处，均取最小）

1. **`apps/pc/src/main/crawler/supervisor.ts:281-287`**：`interrupt` 分支改为**先 `killTree(child)` 再 `await this.closeBridge()`**；`pause` / `continue` 分支保持原样（先关桥、等 sidecar 正常收尾）；`child` 为空的早退分支只在关桥后返回。
2. **`apps/pc/src/main/crawler/render-bridge.ts:304-311`**：`close()` 在 `server.close(...)` 之后补一行 `server.closeAllConnections?.()`——先停止 accept，再掐断已建连接，`close()` 不再被卡住的 `/render` 拖住。
   - 顺带影响 `pause` / `continue`：它们也走同一个 `close()`，因此同样不再等卡住的渲染。评审说这两支「不必改」，这里未改它们的**调用顺序**，只是共用了一个不再等待的 `close()`；若认为这一支也不该掐断在途请求，需要给 `close()` 加参数，属于另一个取舍。
3. **`apps/pc/test/render-bridge.test.ts`**：新增 `P5.1 TC-B1-08 interrupt does not wait for in-flight render`。

## 新用例怎么抓旧行为

- fake `Renderer.load` 改成 `() => { onLoad(); return new Promise<never>(() => {}) }`：第一次 `load` 被调用即 resolve 一个「已开始」信号，然后**永不 resolve**，模拟卡在 `wait.selector` 的渲染（生产里要等满 `wait.timeoutMs`，用例里是 `sample` 的 20000ms，测试**不真等**）。
- 用不 await 的 `post(endpoint, sample, token)` 发一次 `/render`，`await loadStarted` 确认请求已进桥、连接在途；随即
  `Promise.race([supervisor.stop('interrupt').then(() => 'stopped'), setTimeout(…1000).then(() => 'timeout')])`，断言结果为 `'stopped'`。
- 再断言 `isUp() === false`、以及对原 endpoint 的 `fetch` 被拒（桥真关了）；最后 `await inflight` 收掉在途请求，避免悬挂。
- **判别力**：把 `server.closeAllConnections?.()` 删掉（顺序修复保留）重跑 → `✖ … interrupt does not wait for in-flight render (1010.7ms)`、`AssertionError: 「立即停止」不能等一次卡住的渲染收尾`、`ℹ pass 22 / ℹ fail 1`、exit 1。即旧行为下 `stop` 在 1s 内不 resolve，用例必红。
- **不能判别顺序改动**：保留 `closeAllConnections` 而把 `stop()` 改回「先关桥再杀进程」重跑 → 该用例仍绿（`✔ … (2.0474ms)`、`ℹ fail 0`）。因为关桥已不再受在途渲染影响，两条修法各自都足够；顺序改动保留是为了「先断开客户端（杀进程）再收服务」的语义，**无独立用例覆盖**。

## 覆盖命令与输出

| 命令 | 输出首行 / 末行 | 退出码 |
|---|---|---|
| `cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` | `✔ P5.1 TC-B1-08 interrupt does not wait for in-flight render (1.9703ms)` … `ℹ tests 23 / ℹ pass 23 / ℹ fail 0` | `0` |
| `cd apps\pc; node --test --test-force-exit test/render-bridge.test.ts; $LASTEXITCODE`（RED 与变异时用，避免挂住的用例拖住进程） | `✖ P5.1 TC-B1-08 interrupt does not wait for in-flight render (1016.0946ms)` … `ℹ fail 1` | `1` |
| `cd apps\pc; node --test; $LASTEXITCODE` | `ℹ tests 210 / ℹ pass 210 / ℹ fail 0` | `0` |
| `cd apps\pc; npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` | 无输出（`TSC_EXIT=0`） | `0` |

全量条数从 209 变 210 = 新增的 1 条用例，基线未减。GREEN 后的目标文件运行**不需要** `--test-force-exit`，说明没有残留句柄。

## 提交范围

`apps/pc/src/main/crawler/supervisor.ts`、`apps/pc/src/main/crawler/render-bridge.ts`、`apps/pc/test/render-bridge.test.ts` 三个文件；未用 `git add -A` / `git add .`。

