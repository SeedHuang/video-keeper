### Task 5: 队列、超时与失败码（B1）

**S**：S-10、S-11、S-12、S-13、S-15、S-32｜**TC**：TC-B1-03、TC-B1-04、TC-B1-05、TC-B1-06、TC-B1-07（桥层半段；计数半段在 Task 10 的 `job-detail.test.ts` 补齐）

**Files:**
- Modify: `apps/pc/src/main/crawler/render-bridge.ts`
- Test: `apps/pc/test/render-bridge.test.ts`（追加）

**Interfaces:**
- Consumes: `Renderer`/`createRenderBridge`（Task 4）
- Produces: `POST /render` 成功体 `{ ok: true; result: unknown; finalUrl: string; durationMs: number; queuedMs: number }`；失败体 `{ ok: false; code: 'E_RENDER_TIMEOUT' | 'E_RENDER_BLOCKED' | 'E_RENDER_FAILED'; message: string; finalUrl?: string; title?: string; queuedMs: number }`（与 spec §3.1 逐字一致）

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/render-bridge.test.ts`）

```ts
function scriptedRenderer(steps: Array<'ok' | 'timeout' | 'blocked' | 'load-error' | 'eval-error'>) {
  const fake = fakeRenderer()
  let index = 0
  const started: number[] = []
  const ended: number[] = []
  let active = 0
  let maxActive = 0
  fake.load = async (url) => {
    const step = steps[Math.min(index, steps.length - 1)]
    index += 1
    started.push(Date.now())
    active += 1
    maxActive = Math.max(maxActive, active)
    try {
      if (step === 'timeout') {
        await new Promise((resolve) => setTimeout(resolve, 40))
        return { finalUrl: url, title: '豆瓣电影' }
      }
      if (step === 'blocked') return { finalUrl: 'https://sec.douban.com/c?r=1', title: '豆瓣' }
      if (step === 'load-error') throw new Error('net::ERR_NAME_NOT_RESOLVED')
      return { finalUrl: url, title: '豆瓣电影' }
    } finally {
      active -= 1
      ended.push(Date.now())
    }
  }
  fake.eval = async () => {
    if (steps[Math.min(index - 1, steps.length - 1)] === 'eval-error') throw new Error('script error')
    return { title: '肖申克的救赎' }
  }
  return { fake, started, ended, maxActive: () => maxActive }
}

test('P5.1 TC-B1-03 timeout code', async () => {
  const { fake } = scriptedRenderer(['timeout'])
  const bridge = await createRenderBridge({ renderer: fake, pageTimeoutMs: 20 })
  try {
    const res = await post(bridge.endpoint, { ...sample, wait: { selector: '#info', timeoutMs: 20 } }, bridge.token)
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, false, 'timeout code')
    assert.equal(res.body.code, 'E_RENDER_TIMEOUT')
    assert.match(String(res.body.message), /#info/)
    assert.equal(fake.created, 1, 'dispose called once')
    assert.equal(fake.disposed, 1)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-04 queue continues after timeout', async () => {
  const { fake } = scriptedRenderer(['timeout', 'ok'])
  const bridge = await createRenderBridge({ renderer: fake, pageTimeoutMs: 20 })
  try {
    const first = await post(bridge.endpoint, { ...sample, wait: { selector: '#info', timeoutMs: 20 } }, bridge.token)
    const second = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(first.body.code, 'E_RENDER_TIMEOUT')
    assert.equal(second.body.ok, true, 'queue continues after timeout')
    assert.equal(typeof second.body.queuedMs, 'number', 'second request queuedMs valid')
    assert.equal(fake.created, 2, 'dispose balanced after timeout')
    assert.equal(fake.disposed, 2)
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-05 blocked on sec domain', async () => {
  const { fake } = scriptedRenderer(['blocked'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const res = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(res.body.code, 'E_RENDER_BLOCKED', 'blocked on sec domain')
    assert.match(String(res.body.finalUrl), /^https:\/\/sec\./)
    assert.equal(fake.loaded, 1, 'no retry on blocked')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-06 concurrency is one', async () => {
  const { fake, started, ended, maxActive } = scriptedRenderer(['ok', 'ok'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const [a, b] = await Promise.all([post(bridge.endpoint, sample, bridge.token), post(bridge.endpoint, sample, bridge.token)])
    assert.equal(a.body.ok, true)
    assert.equal(b.body.ok, true)
    assert.ok(started[1] >= ended[0], 'concurrency is one')
    assert.equal(maxActive(), 1, 'maxActive is one')
  } finally {
    await bridge.close()
  }
})

test('P5.1 TC-B1-07 failed on navigation error', async () => {
  const { fake } = scriptedRenderer(['load-error', 'eval-error'])
  const bridge = await createRenderBridge({ renderer: fake })
  try {
    const first = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(first.body.code, 'E_RENDER_FAILED', 'failed on navigation error')
    const second = await post(bridge.endpoint, sample, bridge.token)
    assert.equal(second.body.code, 'E_RENDER_FAILED', 'failed on script throw')
    assert.match(String(second.body.message), /script error/)
  } finally {
    await bridge.close()
  }
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`/render` 恒回 `{ok:true,result:null}`，`timeout code` / `blocked on sec domain` / `failed on navigation error` 全红，且 `queuedMs` 恒 0、`disposed` 恒 0，`# fail >= 6`。

- [ ] **Step 3: 最小实现**

```ts
// 串行队列：tail 链保证前一次的 finally 之后才轮到下一次（S-13）
let tail: Promise<unknown> = Promise.resolve()
function enqueue<T>(task: () => Promise<T>): Promise<{ queuedMs: number; value: T }> {
  const queuedAt = Date.now()
  const run = tail.then(async () => {
    const queuedMs = Date.now() - queuedAt
    return { queuedMs, value: await task() }
  })
  tail = run.catch(() => undefined)
  return run
}
```

```ts
// /render 处理主体（替换 Task 4 的占位分支）
const raw = await readJson(req, scriptMaxBytes + 4096)
const url = typeof raw.url === 'string' ? raw.url : ''
const wait = isRecord(raw.wait) ? { selector: String(raw.wait.selector ?? ''), timeoutMs: Number(raw.wait.timeoutMs ?? 0) } : { selector: '', timeoutMs: 0 }
const script = typeof raw.script === 'string' ? raw.script : ''
const invalid =
  !/^https?:\/\//.test(url) ? 'url 必须是 http / https'
  : wait.selector.trim() === '' ? 'wait.selector 不得为空'
  : !(wait.timeoutMs > 0) || wait.timeoutMs > pageTimeoutMs ? `wait.timeoutMs 必须在 1–${pageTimeoutMs} 之间`
  : Buffer.byteLength(script) > scriptMaxBytes ? `script 不得超过 ${scriptMaxBytes} 字节`
  : ''
if (invalid !== '') {
  log({ method, path, status: 400 })
  send(res, 400, { ok: false, code: 'E_RENDER_BAD_REQUEST', message: invalid, queuedMs: 0 })
  return
}

const startedAt = Date.now()
const { queuedMs, value } = await enqueue(async () => {
  let page: { finalUrl: string; title: string } | null = null
  try {
    page = await withTimeout(opts.renderer.load(url, wait), wait.timeoutMs)
    if (page === null) return { code: 'E_RENDER_TIMEOUT', message: `等待 ${wait.selector} 超时（timeoutMs=${wait.timeoutMs}）`, finalUrl: '', title: '' }
    if (/^https:\/\/sec\./.test(page.finalUrl)) {
      return { code: 'E_RENDER_BLOCKED', message: '站点要求人工验证，已停止该任务', finalUrl: page.finalUrl, title: page.title }
    }
    const result = await opts.renderer.eval(script)
    return { ok: true as const, result, finalUrl: page.finalUrl, title: page.title }
  } catch (err) {
    return { code: 'E_RENDER_FAILED', message: (err as Error).message, finalUrl: page?.finalUrl ?? '', title: page?.title ?? '' }
  } finally {
    await opts.renderer.dispose() // 每次 /render 新建、finally 销毁（S-14）
  }
})

const durationMs = Date.now() - startedAt - queuedMs
if ('ok' in value) {
  send(res, 200, { ok: true, result: value.result, finalUrl: value.finalUrl, durationMs, queuedMs })
} else {
  send(res, 200, { ok: false, code: value.code, message: value.message, finalUrl: value.finalUrl, title: value.title, queuedMs })
}
```

```ts
// 超时只等 wait.timeoutMs，到点回 null（不抛），让状态码走 E_RENDER_TIMEOUT
function withTimeout<T>(task: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), timeoutMs)
    timer.unref?.()
    task.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/src/main/crawler/render-bridge.ts apps/pc/test/render-bridge.test.ts; git commit -m "feat(p5.1): 桥队列长度 1 与超时/挑战/失败码"`。


