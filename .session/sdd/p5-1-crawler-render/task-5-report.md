# Task 5 报告：渲染桥的队列、超时与失败码（B1）

- 状态：DONE_WITH_CONCERNS（用例与实现全绿；3 条与 brief/裁定的偏离、3 条顾虑见 §5/§6）
- 提交：`3dc5072 feat(p5.1): 桥队列长度 1 与超时/挑战/失败码`（`git show --stat --oneline HEAD` → `2 files changed, 327 insertions(+), 25 deletions(-)`）
- 工作目录：`d:\Seed\video-keeper`；只 add 了本任务两个文件，未 `git add -A`，`supervisor.ts` 未触碰

## 1 实现

改动集中在 `apps/pc/src/main/crawler/render-bridge.ts`：

- **队列长度 1**：新增 `createRenderQueue()`（`render-bridge.ts:142-153`），每个桥一个 `tail` 链；`tail = run.catch(() => undefined)` 保证某次请求抛错不会把队列永久卡死。`enqueue` 在任务开始前算 `queuedMs = Date.now() - queuedAt`（`:147`），任务体含 `finally` 里的 `dispose()`，所以下一次请求一定在上一次窗口销毁之后才开始。
- **超时**：`withTimeout()`（`:112-127`）到点 `resolve(null)` 不抛，超时与「导航抛错」因此走不同分支：`null` → `E_RENDER_TIMEOUT`（`:241`），抛错 → `E_RENDER_FAILED`（`:260`）。超时后 `renderer.load` 的悬挂 promise 仍挂着 then 处理器（`withTimeout` 内 `task.then(ok, err)`），不会变成 unhandledRejection。
- **挑战域**：`isChallengeUrl()`（`:130-136`）解析出 hostname 后判 `sec.` 前缀，`https://sec.douban.com/`（无路径）与 `https://sec.douban.com/c?r=1` 都判 blocked（`:249`）；正常域不拦（有用例钉住）。
- **三码与体形状**：成功 `{ ok, result, finalUrl, durationMs, queuedMs }`（`:277-288`）；业务失败 `{ ok:false, code, message, finalUrl, title, queuedMs }`，HTTP 一律 200；401 仍是 `{ error: 'E_RENDER_UNAUTHORIZED' }`。`durationMs = Date.now() - startedAt - queuedMs`（`:276`），排队时间不计入渲染耗时。
- **请求校验（400）**：`invalid` 判定链（`:213-224`）依次为 url 非 http(s) → `wait.selector` 空 → `wait.timeoutMs` 非正或超 `pageTimeoutMs` → `script` 空 → `script` 超 `scriptMaxBytes`；体统一为 `{ ok:false, code:'E_RENDER_BAD_REQUEST', message, queuedMs:0 }`（`:226`），坏 JSON/超长体同形状（`:204`）。`pageTimeoutMs` 缺省 `DEFAULT_PAGE_TIMEOUT_MS = 20000`（`:36`、`:167`）。
- **dispose 隔离**：`finally` 里 `dispose()` 自身抛错被内层 try/catch 接住，只写进 `disposeError`（`:270`），随 `reply(status, body, error)`（`:180`）附在日志行上，不覆盖本次渲染的结果码；为避免「`return` 在 `finally` 之前求值」吞掉 `disposeError`，分支不再在 try 内 `return`，而是先赋 `outcome`、`finally` 之后再 `return { outcome, disposeError }`（`:273`）。
- `logger` 行类型加可选 `error?: string`（`:23`），只在 dispose 抛错时出现；既有用例的 `deepEqual(lines, [{method,path,status}])` 不受影响。

测试追加到 `apps/pc/test/render-bridge.test.ts`：`scriptedRenderer()`（`:208-245`）按 step 脚本化 `load`/`eval` 并记录 `started/ended/maxActive/created/loaded`；新增 8 条用例（TC-B1-03 / 04 / 05 ×2 / 06 / 07 ×3）。同时按 5 键成功体与新失败体改了 2 条 Task 4 用例的断言（`render ok shape`、`script over limit is 400`）。

## 2 TDD

- **RED**（先写用例后实现）：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → `ℹ tests 18 / pass 9 / fail 9`，退出码 `1`；红点正是新期望：`render ok shape` 键集少 `queuedMs`、`timeout code`（`true !== false`）、`blocked on sec domain`（`undefined !== 'E_RENDER_BLOCKED'`）、`failed on navigation error`、`concurrency is one`、`invalid request returns failure body`（`200 !== 400`）等。
- **GREEN**：同命令 → `ℹ tests 18 / pass 18 / fail 0`，退出码 `0`。
- **全量**：`cd apps\pc; node --test; $LASTEXITCODE` → `ℹ tests 205 / pass 205 / fail 0`，退出码 `0`。
- **类型**：`cd apps\pc; npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` → `0`（无输出）。

### 变异自查（改实现 → 跑单文件 → 还原，5/5 都被抓）

| 变异 | 结果 |
|---|---|
| `createRenderQueue` 的 `tail.then` 改成 `Promise.resolve().then`（取消串行） | `✖ TC-B1-06 concurrency is one`，`ℹ pass 17 / fail 1` |
| 去掉 `withTimeout`（`page = await renderer.load(...)`） | `✖ TC-B1-03 timeout code`、`✖ TC-B1-04 queue continues after timeout`，`pass 16 / fail 2` |
| `finally` 里去掉 dispose 的 try/catch | `✖ TC-B1-07 dispose throw does not override render code`，`pass 17 / fail 1` |
| `isChallengeUrl` 的 `'sec.'` 改成 `'sec2.'` | `✖ TC-B1-05 blocked on sec domain`，`pass 17 / fail 1` |
| `queuedMs` 恒 0 | `✖ TC-B1-06 concurrency is one`（`queuedMs > 0` 断言），`pass 17 / fail 1` |

## 3 改动文件

- `apps/pc/src/main/crawler/render-bridge.ts`（改）
- `apps/pc/test/render-bridge.test.ts`（追加 + 2 条 Task 4 断言随契约更新）

## 4 与 brief / 裁定字面的偏离（按证据取舍）

1. **400 场景的 HTTP 状态码保留 400，只改体形状**。裁定 1 的括注写「400 场景也用 200 + `code`」，但同一句开头写「响应形状以 spec §3.1 为准」，而 spec 与 testcase 三处都写死 400：`docs/prds/20261224123941-p5-1-crawler-render/spec.md:157`「`selector` 为空、`script` 超 64 KB、`timeoutMs` 超 `pageTimeoutMs` 一律 400」、`spec.md:125`（S-32「越界一律 400」）、`testcase.md:382`「三种越界一律 `400`」。故：状态码 400，体换成 `{ ok:false, code:'E_RENDER_BAD_REQUEST', message, queuedMs:0 }`（旧 `{ error: ... }` 体已全部消失）。若控制方确认要 200，实现只需改 `:226` 一处数字。
2. **`script` 为空也判 400**（`:220`，`script 不得为空`）。Global Constraints 要求覆盖「`script` 为空的 400 路径」，spec 只列了三项（未含空 script）。采纳的理由：空 script 会让 `eval('')` 回 `undefined`，而 `JSON.stringify({ result: undefined })` 会**丢掉 `result` 键**，成功体就少了 spec 要求的键。若要严格贴 spec，删 `:220-221` 两行并去掉对应用例即可。
3. **`500`（序列化失败 / 逃逸异常）兜底体保持 `{ error: 'E_RENDER_FAILED' }`**（`:184`、`:294`）。这两条是桥自身故障而非业务失败，spec §3.1 的业务失败体只涵盖三码；且 Task 4 用例 `unserializable result degrades to 500` 明确钉住「`ok === undefined`、不静默当成功」，改成失败体会让该用例失去「不假装成功」的判别力。

另有两处 brief 用例代码在现实现下必红的修正（不改就绿不了）：

4. brief 的 `scriptedRenderer` 覆盖 `fake.load` 后不再累加 `created`/`loaded`，而它自己的断言要求 `fake.created === 1` / `fake.loaded === 1`；已在覆盖实现里补 `fake.created += 1; fake.loaded += 1`（`test/render-bridge.test.ts:229-231`）。
5. TC-B1-04 的第二次请求用的是 `sample`（`wait.timeoutMs = 20000`），若桥以 `pageTimeoutMs: 20` 构造，第二次会被 400 拦掉；改为缺省 `pageTimeoutMs`（20000），第一次请求自己带 `timeoutMs: 20` 触发超时（`:275-280`）。
6. TC-B1-06 的 `delayMs: 30` 注入：brief 的 'ok' 路径瞬时返回，两个并发请求因此不会真排队、`queuedMs` 恒 0，无法满足「第二个 `queuedMs > 0`」；给 `scriptedRenderer` 加了 `opts.delayMs`（缺省 0，不影响其他用例）。

## 5 自查发现

1. **TC-B1-03 的「`finalUrl`/`title` 随超时返回」做不到**（`testcase.md:416` 要求 `body.finalUrl` 为 fake 给的 URL、`body.title === '豆瓣电影'`）。`Renderer` 接口（Task 4 按裁定定为 `load/eval/dispose`）没有「超时快照」通道，超时时 `load` 仍未 resolve，桥手上没有 `finalUrl`/`title`。当前超时体回空串（`:242-243`），执行 `wait.selector` 的 `eval` 也不跑。要做到 spec 原意需要给 `Renderer` 加 `snapshot()` 或让 `load` 在超时时 resolve 部分结果——都超出本任务接口范围，登记给评审。
2. **`queuedMs > 0` 依赖请求真到达同一进程的同一桥**：`Date.now()` 只有毫秒精度，若两个请求落在同一毫秒且第一个任务瞬时完成，`queuedMs` 可能为 0；用例用 30ms 延迟把窗口放大，不是竞态免疫。
3. **超时判定与 `durationMs` 口径**：`durationMs` 已扣 `queuedMs`，但 `withTimeout` 的计时从入队后开始算，是「渲染窗口」而非「请求全程」；spec S-16 的干跑预算另按 `wait.timeoutMs + queuedMs + 5000` 由 Task 7 侧计算，桥不参与。
4. 变异的第 3 条（去掉 dispose 的 try/catch）会让 `disposeError` 变量失去赋值点而触发 `noUnusedLocals`，说明该隔离分支同时被类型检查兜着，不只靠用例。

## 6 顾虑

- **与裁定 1 括注的冲突（§4.1）需要控制方一句话确认**：现状是「400 状态码 + 统一失败体」。如果后续 Task 7/Task 10 的 sidecar 代码按「一律 200」写断言（例如 `status === 200`），桥这边要跟改一行。
- **连续失败计数不在本任务**：`E_RENDER_TIMEOUT` / `E_RENDER_FAILED` 只回码，计数与 `paused` 由 Task 10 的 sidecar 侧落实；`E_RENDER_BLOCKED` 不进计数的语义桥不做保证。
- 全量 `node --test` 首跑出现 1 红：`TC-B2-14 suffix range 与开放式 range 两种写法` 报 `fetch failed / bad port`（undici 对部分端口号直接拒绝，随机端口偶发命中）。单跑 `node --test test/range.test.ts` 两次均 `pass 5 / fail 0`，复跑全量 `205 / 205 pass`，判定为既有偶发、与本任务改动无关（该文件不引用 `render-bridge`）。

## 7 fix round 1（2 条测试侧发现，提交 `910bb69`）

只改 `apps/pc/test/render-bridge.test.ts`（`git show --stat HEAD` → `1 file changed, 9 insertions(+), 1 deletion(-)`）；实现文件 `render-bridge.ts` 与 `3dc5072` 完全一致（`git diff --stat -- apps/pc/src/main/crawler/render-bridge.ts` 无输出），本次新断言未暴露实现缺口，无需改实现。

### Important 1 排队断言改成与到达顺序无关

改了什么：`test('P5.1 TC-B1-06 concurrency is one')` 里 `assert.ok((b.body.queuedMs as number) > 0, '第二个请求确实排过队')` 换成

```ts
assert.ok(Math.max(a.body.queuedMs as number, b.body.queuedMs as number) > 0, '至少一个请求排过队')
```

（`test/render-bridge.test.ts:325-326`）。保留 `assert.ok(started[1] >= ended[0], 'concurrency is one')` 与 `assert.equal(maxActive(), 1, 'maxActive is one')` 这两条真正的串行性判据；`Math.max` 对 `a`/`b` 对称，`Promise.all` 里哪个请求先到服务端都不影响结论。

判别力：把实现里 `const queuedMs = Date.now() - queuedAt` 改成 `const queuedMs = 0` → `✖ P5.1 TC-B1-06 concurrency is one`，`ℹ tests 18 / pass 17 / fail 1`，退出码 `1`；还原后恢复 `pass 18 / fail 0`。

### Important 2 失败体键集逐字钉住

改了什么：`test('P5.1 TC-B1-03 timeout code')` 里新增

```ts
assert.deepEqual(
  Object.keys(res.body).sort(),
  ['code', 'finalUrl', 'message', 'ok', 'queuedMs', 'title'],
  '失败体键集与 spec §3.1 逐字一致（超时的 title 即使为空串也要在）',
)
assert.equal(res.body.title, '', '超时时拿不到 title，但键必须在')
assert.equal(res.body.finalUrl, '', '超时时拿不到 finalUrl，但键必须在')
```

（`test/render-bridge.test.ts:267-274`）。超时场景 `title` / `finalUrl` 都是空串，但键必须在——与 spec §3.1「业务失败 `{ok:false,code,message,finalUrl?,title?,queuedMs}`」及 `testcase.md:417` 一致。

成功体键集断言未动，仍在 `test('P5.1 TC-B1-01 render ok shape')`：`assert.deepEqual(Object.keys(res.body).sort(), ['durationMs', 'finalUrl', 'ok', 'queuedMs', 'result'])`（`:65`），5 键覆盖完整。

判别力：

- 删 `title`（把超时分支的 `title: ''` 去掉、用 `as unknown as RenderOutcome` 绕过类型）→ `✖ P5.1 TC-B1-03 timeout code`，`ℹ tests 18 / pass 17 / fail 1`，退出码 `1`。加多余键与删键同理被 `deepEqual` 抓（多一个键即键集不等）。
- 还原上述变异后 `ℹ tests 18 / pass 18 / fail 0`。

### fix round 1 验证命令与输出（cwd `apps\pc`）

| 命令 | 输出末值 |
|---|---|
| `node --test test/render-bridge.test.ts; $LASTEXITCODE` | `ℹ tests 18 / pass 18 / fail 0`，`0` |
| `node --test; $LASTEXITCODE` | `ℹ tests 205 / pass 205 / fail 0`，`0`（基线 205 条未减） |
| `npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` | `0`（无输出） |

### fix round 1 遗留

- 超时体的 `finalUrl` / `title` 恒为空串这件事现在被用例钉住（`:272-273`）。若将来为满足 `testcase.md:416`（超时带 fake 给的 `finalUrl`/`title`）给 `Renderer` 加快照通道，需要同步改这两条断言——这是有意的，避免「悄悄改了契约也没人发现」。

