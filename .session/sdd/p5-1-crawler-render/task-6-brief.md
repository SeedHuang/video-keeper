### Task 6: supervisor 注入桥信息（B1）

**S**：S-08（env 部分）、S-09｜**TC**：TC-B1-08

**Files:**
- Modify: `apps/pc/src/main/crawler/supervisor.ts`（16–28 行 `SupervisorDeps`、113–123 行 `doSpawn`、130–152 行 `start`、200–225 行 `stop`）
- Test: `apps/pc/test/render-bridge.test.ts`（追加）

**Interfaces:**
- Consumes: `createRenderBridge` / `RenderBridge` / `Renderer`（Task 4、5）
- Produces: `SupervisorDeps.renderer?: Renderer`；`CrawlerSupervisor` 新增 `private bridge: RenderBridge | null`，`start(): Promise<Handshake>` 与 `stop(choice: QuitChoice): Promise<void>` 签名不变；spawn env 中恒含 `KEEPER_RENDER_ENDPOINT` 与 `KEEPER_RENDER_TOKEN`

- [ ] **Step 1: 写失败用例**（追加到 `apps/pc/test/render-bridge.test.ts`）

```ts
import { CrawlerSupervisor } from '../src/main/crawler/supervisor.ts'

test('P5.1 TC-B1-08 spawn env has render endpoint', async () => {
  const captured: Record<string, string>[] = []
  const supervisor = new CrawlerSupervisor({
    dataRoot: 'C:\\tmp\\keeper-root',
    renderer: fakeRenderer(),
    spawn: (_cmd, _args, env) => {
      captured.push(env)
      const child = new EventEmitter() as unknown as ChildProcess
      Object.assign(child, { stdout: new EventEmitter(), stderr: new EventEmitter() })
      queueMicrotask(() => {
        ;(child as unknown as { stdout: EventEmitter }).stdout.emit('data', Buffer.from('{"ready":true,"port":7311,"token":"sidecar"}\n'))
      })
      return child
    },
  })
  await supervisor.start()
  const env = captured[0]
  assert.equal(typeof env.KEEPER_RENDER_ENDPOINT, 'string', 'spawn env has render endpoint')
  assert.match(env.KEEPER_RENDER_ENDPOINT, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.equal(typeof env.KEEPER_RENDER_TOKEN, 'string')
  assert.notEqual(env.KEEPER_RENDER_TOKEN, '')
  const rendererFiles = readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', 'recipes', 'recipes.js'), 'utf8')
  assert.equal(rendererFiles.includes(env.KEEPER_RENDER_TOKEN), false, 'token not in renderer files')
  assert.equal(rendererFiles.includes('KEEPER_RENDER_TOKEN'), false)
  await supervisor.stop('interrupt')
})
```

- [ ] **Step 2: 跑一遍确认失败**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → 期望 `FAIL`：`SupervisorDeps` 不认 `renderer`，`env.KEEPER_RENDER_ENDPOINT` 为 `undefined`，`spawn env has render endpoint` 红，`# fail 1`。

- [ ] **Step 3: 最小实现**

```ts
// supervisor.ts：deps 加注入点
import { createRenderBridge, type RenderBridge, type Renderer } from './render-bridge.ts'

export interface SupervisorDeps {
  dataRoot: string
  scriptPath?: string
  execPath?: string
  env?: Record<string, string>
  /** 桥的渲染器：生产用隐藏窗口实现，测试注入 fake（S-14） */
  renderer?: Renderer
  spawn?: (cmd: string, args: string[], env: Record<string, string>) => ChildProcess
  fetchJson?: (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => Promise<{ status: number; text(): Promise<string> }>
}
```

```ts
// supervisor.ts：先起桥再把两键写进 env（现有 `const env = {` 处，:116）
private bridge: RenderBridge | null = null

async start(): Promise<Handshake> {
  if (this.handshake) return this.handshake
  if (this.attempts >= MAX_RESTART_ATTEMPTS) {
    throw new Error(`抓取服务连续崩溃 ${MAX_RESTART_ATTEMPTS} 次，已停止自动重启`)
  }
  if (!this.bridge) this.bridge = await createRenderBridge({ renderer: this.deps.renderer ?? createElectronRenderer() })
  // …原有 this.stopping = false 之后的 spawn 与握手逻辑不动
}

private doSpawn(): ChildProcess {
  const cmd = this.deps.execPath ?? process.execPath
  const script = this.deps.scriptPath ?? sidecarScriptPath()
  const env = {
    ...(process.env as Record<string, string>),
    ELECTRON_RUN_AS_NODE: '1',
    ...(this.deps.env ?? {}),
    ...(this.bridge ? { KEEPER_RENDER_ENDPOINT: this.bridge.endpoint, KEEPER_RENDER_TOKEN: this.bridge.token } : {}),
  }
  // …其余不变
}
```

```ts
// supervisor.ts：stop 收摊时关桥，崩溃退避也不再留孤儿
async stop(choice: QuitChoice): Promise<void> {
  this.stopping = true
  const bridge = this.bridge
  this.bridge = null
  if (bridge) await bridge.close()
  // …原 stop 主体不动
}
```

- [ ] **Step 4: 跑一遍确认通过**：`cd apps\pc; node --test test/render-bridge.test.ts; $LASTEXITCODE` → `0`，输出含 `# fail 0`。

- [ ] **Step 5: 提交**：`cd d:\Seed\video-keeper; git add apps/pc/src/main/crawler/supervisor.ts apps/pc/test/render-bridge.test.ts; git commit -m "feat(p5.1): supervisor 起桥并注入 endpoint/token"`。


