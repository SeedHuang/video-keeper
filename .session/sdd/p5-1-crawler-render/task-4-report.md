# Task 4 报告：渲染桥骨架与鉴权（B1）

- 状态：DONE_WITH_CONCERNS（实现与本任务用例全绿，2 条自查发现留给 Task 5 / 最终评审）
- 提交：`50f5795 feat(p5.1): 渲染桥回环服务与一次性 token 鉴权`（仅 2 个文件）
- 工作目录：`d:\Seed\video-keeper`

## 1 实现

> 本节描述的是 fix round 1 之前（提交 `50f5795`）的形态，节内行号对应该提交；修完后的行号与行为见 §7。

新建 `apps/pc/src/main/crawler/render-bridge.ts`（156 行）：

- `Renderer` 接口按控制方裁定为 `load(url, wait)` / `eval(script)` / `dispose()`，无 `stop()`（`render-bridge.ts:5-9`）。
- `RenderBridgeOptions` 含 `renderer` / `token?` / `host?` / `pageTimeoutMs?` / `scriptMaxBytes?` / `logger?`，`RenderBridge` 为 `{ endpoint, token, close }`，与 spec §3.1 一致。
- 服务用 `node:http` 的 `createServer` + `listen(0, host)`，`host` 缺省 `'127.0.0.1'`，只注册 `POST /render`，其它 method/path 一律 404（`render-bridge.ts:95-99`、`:146`）。
- 鉴权顺序：401 判定在 `renderer.load` 之前（`render-bridge.ts:101`），失败回 `{ error: 'E_RENDER_UNAUTHORIZED' }`；`isAuthorized` 为 `token !== '' && header === \`Bearer ${token}\``（`render-bridge.ts:34-36`）。
- 日志只经注入的 `logger` 记 `{ method, path, status }`，不接触 `Authorization`；缺省 `() => {}`（`render-bridge.ts:88`）。
- 每个 `/render` 走一次 `load` → `eval`，在 `finally` 里 `await renderer.dispose()`（`render-bridge.ts:129`），成功体 `{ ok, result, finalUrl, durationMs }`（`render-bridge.ts:137-142`）。
- 请求体读取带上限（`scriptMaxBytes + 4096`，`render-bridge.ts:87`），超限只停止缓存继续排水，不 destroy 连接；JSON 坏或超限回 400 `{ error: 'render_bad_request' }`；渲染抛错回 500 `{ error: 'render_failed', message }`。

新建 `apps/pc/test/render-bridge.test.ts`（7 个用例，全部注入 fake `Renderer`，不加载 Electron）：

| 用例 | 覆盖 |
|---|---|
| `P5.1 TC-B1-01 render ok shape`（`test/render-bridge.test.ts:58`） | 200、`ok:true`、键集恰为 `durationMs/finalUrl/ok/result`、`result` 与 fake `eval` 预设深等（含中文与嵌套）、`durationMs` 为数字且 `>= 0` |
| `P5.1 TC-B1-01 window per request`（`:75`） | 单请求后 `created === disposed === 1`；第二个请求后 `=== 2` |
| `P5.1 TC-B1-08 binds loopback only`（`:90`） | `endpoint` 匹配 `^http://127\.0\.0\.1:\d+$`；`POST /nope` → 404 |
| `P5.1 TC-B1-08 empty configured token never authorizes`（`:101`） | `token: ''` 的桥对空 bearer 仍 401 且 `loaded === 0` |
| `P5.1 TC-B1-02 rejects missing token`（`:115`） | 无 `Authorization` → 401 + `E_RENDER_UNAUTHORIZED`、无 `result`、`loaded === 0`、logger 只有 `{POST,'/render',401}`、日志串不含 token |
| `P5.1 TC-B1-02 rejects wrong token`（`:132`） | 错 token → 401、`loaded === 0`、日志不含 `wrong` 与 token |
| `P5.1 TC-B1-02 rejects empty token head`（`:148`） | `Bearer `（空 bearer）→ 401、`loaded === 0` |

## 2 TDD

- RED：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → `ERR_MODULE_NOT_FOUND`（`render-bridge.ts` 不存在），`ℹ fail 1`，退出码 `1`。
- GREEN：同命令 → `ℹ tests 7 / pass 7 / fail 0`，退出码 `0`。
- 全量：`cd apps\pc; node --test; $LASTEXITCODE` → `ℹ tests 194 / pass 194 / fail 0`，退出码 `0`（基线用例未减）。
- 类型：`cd apps\pc; ..\..\node_modules\.bin\tsc.cmd -p tsconfig.json` → 退出码 `0`。

变异自查（改实现→跑本任务用例→还原）：

- `isAuthorized` 的 `&&` 改 `||` → 3 红（`rejects missing token` / `rejects wrong token` / `rejects empty token head`）。
- 去掉 `finally` 里的 `await renderer.dispose()` → 1 红（`window per request`）。

（以上为 fix round 1 之前的 7 条用例；修完为 10 条，命令与输出见 §7。）

## 3 改动文件

- `apps/pc/src/main/crawler/render-bridge.ts`（新建）
- `apps/pc/test/render-bridge.test.ts`（新建）

未触碰 `supervisor.ts`（Task 6 负责）；提交时逐个 `git add` 两个路径，`git status` 确认暂存区只有这 2 个 `A`，未 `git add -A`。

## 4 与 brief 的偏离

1. 成功体不含 `queuedMs`：brief 的 TC-B1-01 用例断言 5 键（含 `queuedMs`），但控制方裁定「队列语义 Task 5 补齐」且本任务报文为 `{ ok, result, finalUrl, durationMs }`，故键集断言写成 4 键；Task 5 加队列时需同步改这条断言与实现。
2. brief Step 3 的最小实现只回占位 `{ ok:true, result:null, finalUrl:'', durationMs:0 }`，无法满足「正常请求返回 result/finalUrl」与「`disposed === created === 1`」，故 Task 4 就接通 `load` → `eval` → `finally dispose`，`durationMs` 用真实耗时。
3. 补了 brief 未列的用例：空 bearer（TC-B1-02）、`token: ''` 配置（TC-B1-08 边界）、logger 不含 token 明文（TC-B1-02 判据）。
4. TC-B1-08 只做「只绑回环」这一半；env 注入与「渲染层拿不到」那一半属 Task 6（其 brief 已含 `spawn env has render endpoint`）。
5. 未写 Electron 侧 `createElectronRenderer`：控制方裁定「生产实现可以写，但必须在只被主进程加载的工厂里」；本任务范围只要求骨架与鉴权，Task 6 需要时再落。

## 5 自查发现

1. `isAuthorized` 的 `token !== ''` 守卫在真实 HTTP 下不可观测。实测服务端会把头值尾部空白裁掉：客户端（`http.request` 与 `fetch`）发 `Bearer `（空 bearer），服务端收到的是 `"Bearer"`，因此 `token: ''` 的桥在守卫存在与否两种实现下都回 401。后果：`empty configured token never authorizes` 只能钉住契约，删守卫不会红（它能抓的是「放松成 `startsWith('Bearer')`」这类变体）。
2. `dispose` 与响应写出的先后顺序没有断言。testcase TC-B1-01 要求 `disposeAt <= respondedAt`，但该不等式在「先发响应再 dispose」的实现下同样成立（测试拿到的时点必然晚于两者），无判别力，故未加入。当前实现是「先 dispose 再写响应」（`render-bridge.ts:168` 早于 `:174`）。
3. 4 键键集断言比 spec 的 5 键（含 `queuedMs`）窄一格，属 Task 5 待补项，不是最终契约。

## 6 顾虑

- Task 5 会替换本任务的 200 报文（加 `queuedMs`）、500/400 兜底体（改 `{ok:false,...}` 形态），并新增队列与超时；本文件的结构已为此留好插入点（鉴权在解析前、`finally` 已就位）。
- `pageTimeoutMs` 在 Task 4 未被消费（契约字段，Task 5 才用于校验 `wait.timeoutMs` 上限）；`scriptMaxBytes` 已用于 `script` 字节上限与请求体上限（`render-bridge.ts:110-111`、`:155`）。若评审认为 Task 4 不该声明未消费字段，可视为 spec §3.1 契约的最小冗余。

## 7 fix round 1（3 条发现，提交 `9599368`）

改法与证据都在下；两文件之外未动，提交只含 `apps/pc/src/main/crawler/render-bridge.ts` 与 `apps/pc/test/render-bridge.test.ts`（`git show --stat HEAD` → `2 files changed`）。

### Important 1 回环断言自证

改了什么：

- `createRenderBridge` 对 `host` 加护栏：非 `127.0.0.1` 直接抛错，文案含 `loopback`（`render-bridge.ts:104-108`）。
- `RenderBridge` 增只读 `address`，值取 `server.address().address`（`render-bridge.ts:26`、`:192`），与 `endpoint`（由 host 拼串，`:190`）分源。
- 用例：`binds loopback only` 增 `assert.equal(bridge.address, '127.0.0.1')`（`test/render-bridge.test.ts:140`）；新增 `rejects non-loopback host`，`host: '0.0.0.0'` 必须抛 `/loopback/`（`:148-153`）。

判别力（实跑变异：把 `server.listen(0, host, resolve)` 改成 `server.listen(0, resolve)`）：

```
✖ P5.1 TC-B1-08 binds loopback only (1.3392ms)
ℹ tests 10 / pass 9 / fail 1
1
```

变异后 Node 实际绑 `::`（实测：`node -e "…s.listen(0,()=>console.log(JSON.stringify(s.address())))"` → `{"address":"::","family":"IPv6",…}`，带 host 时为 `{"address":"127.0.0.1","family":"IPv4",…}`），`address` 断言即红，覆盖旧版「只比较 host 拼出的 endpoint 串」的空转。

### Important 2 unhandledRejection 与日志时序

改了什么：

- 抽出 `jsonText()`（`render-bridge.ts:32-38`）与返回布尔的 `send()`（`:41-47`）；`JSON.stringify` 抛错时回 `false`。
- 统一出口 `reply(status, body)`（`:119-131`）：`send` 成功记 `log(status)`，失败改发 500 `{ error: 'E_RENDER_FAILED', message: '响应体无法序列化' }` 并记 500，绝不静默当成功；整段包 try/catch，客户端提前断连时不外抛。
- 所有日志改到响应写出之后（404/401/400/500/200 全走 `reply`）。
- 最外层 `.catch`（`:180-184`）兜底：逃逸异常回 500 `E_RENDER_FAILED`（`res.headersSent` 后不再写），不产生 unhandledRejection。
- `messageOf` 自身也包 try/catch（`:57-63`），避免兜底路径二次抛。
- 用例 `unserializable result degrades to 500`（`test/render-bridge.test.ts:90-116`）：`eval` 首次回循环引用对象 → 500 + `error === 'E_RENDER_FAILED'` + `ok === undefined` + 日志末行 `{POST,'/render',500}` + `disposed === 1`；紧接着同一桥再发正常请求 → 200 且 `result` 深等预设。

判别力（实跑变异：把序列化失败分支改成 `send(res, 200, { ok: true, result: null, finalUrl: '', durationMs: 0 })` 并记 200）：

```
✖ P5.1 TC-B1-01 unserializable result degrades to 500 (3.8875ms)
ℹ tests 10 / pass 9 / fail 1
1
```

（假绿通道说明：若把 `jsonText` 的 catch 去掉，异常会落到 `reply` 的 catch 而请求无响应、用例挂起而非变红，故未用该变异做演示，改用「静默当成功」这一更贴近原问题的变异。）

### Important 3 scriptMaxBytes 语义

改了什么：

- `scriptMaxBytes` 单独成值（`render-bridge.ts:110`），`bodyMaxBytes` 降为派生值 `scriptMaxBytes + 4096`（`:111`）。
- 解析出 `script` 后单列校验 `Buffer.byteLength(script) > scriptMaxBytes` → 400 `{ error: 'E_RENDER_BAD_REQUEST', message: 'script 不得超过 65536 字节' }`（`:155-158`），且不新建窗口。
- 顺带把 400/500 的 error 码从 `render_bad_request` / `render_failed` 统一成 spec 的 `E_RENDER_BAD_REQUEST` / `E_RENDER_FAILED`（与 Important 2 要求的 500 码一致）。
- 用例 `script over limit is 400`（`test/render-bridge.test.ts:118-133`）：缺省上限下 `script` = 65 536 个 `x` 再加骨架字符，断言 400 + `error === 'E_RENDER_BAD_REQUEST'` + `loaded === 0`。载荷约 65.6 KB < 派生 body 上限 69 632 B，故命中 script 校验而非 body 上限。

判别力（实跑变异：把该 `if` 前置 `false &&`）：

```
✖ P5.1 TC-B1-01 script over limit is 400 (3.4336ms)
ℹ tests 10 / pass 9 / fail 1
1
```

### fix round 1 验证命令与输出

| 命令（cwd `apps\pc`） | 输出末值 |
|---|---|
| `node --test test/render-bridge.test.ts; $LASTEXITCODE` | `ℹ tests 10 / pass 10 / fail 0`，`0` |
| `node --test; $LASTEXITCODE` | `ℹ tests 197 / pass 197 / fail 0`，`0`（基线 194 + 新增 3） |
| `npx tsc --noEmit -p tsconfig.json; $LASTEXITCODE` | `0`（无输出） |

### fix round 1 遗留

- 新增 `address` 字段使 `RenderBridge` 多一个键（spec §3.1 的三键原文未改），仅用于自证监听地址；Task 6 只用 `endpoint`/`token`，不受影响。
- 日志时序靠「所有出口统一走 `reply`」保证；用例只能断言失败路径记 500，无法直接观察「log 在 send 之后」，属不可观测项。
