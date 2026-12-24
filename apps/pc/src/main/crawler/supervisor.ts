import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process'
import { join, resolve } from 'node:path'
import type { BrowserWindow } from 'electron'
import { createRenderBridge, type RenderBridge, type Renderer } from './render-bridge.ts'

/** 退出三选一（与 `apps/crawler/src/lifecycle.ts` 同义） */
export type QuitChoice = 'continue' | 'pause' | 'interrupt'

export const MAX_RESTART_ATTEMPTS = 3
export const SHUTDOWN_TIMEOUT_MS = 5000
export const HANDSHAKE_TIMEOUT_MS = 10000

export interface Handshake {
  port: number
  token: string
}

export interface SupervisorDeps {
  dataRoot: string
  /** sidecar 入口脚本；默认仓库内 `apps/crawler/src/main.ts` */
  scriptPath?: string
  execPath?: string
  env?: Record<string, string>
  /** 桥的渲染器：生产用隐藏窗口实现，测试注入 fake（S-14） */
  renderer?: Renderer
  /** 可注入 spawn：测试不真起进程 */
  spawn?: (cmd: string, args: string[], env: Record<string, string>) => ChildProcess
  /** sidecar 的 stdout/stderr 逐行回传：主进程统一落盘，任务卡住时才有据可查 */
  onLog?: (line: string) => void
  fetchJson?: (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => Promise<{ status: number; text(): Promise<string> }>
}

/**
 * 仓库根：本文件在 `apps/pc/{src,dist}/main/crawler` 下，往上五层都是仓库根。
 * 不能用 `process.cwd()`——`pnpm dev` 的 cwd 是 `apps/pc`，会拼成 `apps/pc/apps/crawler/...`，
 * sidecar 启动即退出（抓取页一直「服务未启动」）。
 */
const REPO_ROOT = resolve(import.meta.dirname, '../../../../..')

export function sidecarScriptPath(): string {
  return join(REPO_ROOT, 'apps', 'crawler', 'src', 'main.ts')
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (child.exitCode !== null) {
      resolve(true)
      return
    }
    const timer = setTimeout(() => resolve(false), timeoutMs)
    timer.unref?.()
    child.once('exit', () => {
      clearTimeout(timer)
      resolve(true)
    })
  })
}

function readHandshake(child: ChildProcess, timeoutMs: number, onLine: (line: string) => void): Promise<Handshake> {
  return new Promise((resolve, reject) => {
    let buffer = ''
    let settled = false
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('抓取服务握手超时'))
    }, timeoutMs)
    timer.unref?.()

    const cleanup = (): void => {
      clearTimeout(timer)
      child.stdout?.off('data', onData)
      child.off('exit', onExit)
    }
    const onExit = (): void => {
      cleanup()
      reject(new Error('抓取服务启动即退出'))
    }
    const onData = (chunk: Buffer | string): void => {
      buffer += String(chunk)
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const text = line.trim()
        if (text === '') continue
        // 握手之后再来的行是 sidecar 的运行日志：转给主进程落盘，不再丢弃
        if (settled) {
          onLine(text)
          continue
        }
        if (!text.startsWith('{')) {
          onLine(text)
          continue
        }
        try {
          const parsed = JSON.parse(text) as { ready?: boolean; port?: number; token?: string }
          if (parsed.ready && typeof parsed.port === 'number' && typeof parsed.token === 'string') {
            // 只清定时器：stdout 监听要留着继续转发日志
            clearTimeout(timer)
            child.off('exit', onExit)
            settled = true
            resolve({ port: parsed.port, token: parsed.token })
          } else {
            onLine(text)
          }
        } catch {
          onLine(text)
        }
      }
    }
    child.stdout?.on('data', onData)
    child.once('exit', onExit)
  })
}

/**
 * 生产渲染器：每次 `load` 新建一个隐藏窗口、`dispose` 立即销毁（S-14），页面状态不跨请求残留。
 * `electron` 懒加载——`apps/pc` 的测试跑在 `node --test` 下没有 Electron 运行时，
 * 拿不到就回 null，`start()` 按「不启桥」降级（spec §3.3 回滚行：其余链路不受影响）。
 */
async function createElectronRenderer(): Promise<Renderer | null> {
  const electron = await import('electron').catch(() => null)
  if (electron === null || typeof electron.BrowserWindow !== 'function') return null
  const BrowserWindowCtor = electron.BrowserWindow
  let win: BrowserWindow | null = null
  let blockDownload: ((event: { preventDefault(): void }) => void) | null = null

  return {
    async load(url, wait) {
      const created = new BrowserWindowCtor({
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          // 独立内存分区：不继承用户日常会话的 cookie 与缓存
          partition: 'keeper-render',
        },
      })
      win = created
      const contents = created.webContents
      // 只回 JSON，不需要二次导航：禁新窗口与下载（S-14）
      contents.setWindowOpenHandler(() => ({ action: 'deny' }))
      blockDownload = (event) => event.preventDefault()
      contents.session.on('will-download', blockDownload)
      await contents.loadURL(url)
      const probe = `!!document.querySelector(${JSON.stringify(wait.selector)})`
      const deadline = Date.now() + wait.timeoutMs
      while (!(await contents.executeJavaScript(probe, true))) {
        if (Date.now() >= deadline) {
          // 带上落点 URL：挑战页不会满足 wait.selector，超时后要靠它区分「挑战页」与「真超时」
          const error = new Error(`等待 ${wait.selector} 超时`) as Error & { finalUrl?: string }
          error.finalUrl = contents.getURL()
          throw error
        }
        await new Promise((done) => setTimeout(done, 100))
      }
      return { finalUrl: contents.getURL(), title: contents.getTitle() }
    },
    async eval(script) {
      if (win === null) throw new Error('渲染窗口已销毁')
      return win.webContents.executeJavaScript(script, true)
    },
    async dispose() {
      const current = win
      win = null
      if (current === null) return
      if (blockDownload) current.webContents.session.removeListener('will-download', blockDownload)
      blockDownload = null
      current.destroy()
    },
  }
}

/**
 * 主进程侧 sidecar 编排：spawn → 读握手行 → 带 token 转发；
 * 退出三选一 + 崩溃退避（连续 3 次后不再 spawn）。
 */
export class CrawlerSupervisor {
  private readonly deps: SupervisorDeps
  private handshake: Handshake | null = null
  private bridge: RenderBridge | null = null
  private child: ChildProcess | null = null
  private attempts = 0
  private stopping = false

  constructor(deps: SupervisorDeps) {
    this.deps = deps
  }

  private doSpawn(): ChildProcess {
    const cmd = this.deps.execPath ?? process.execPath
    const script = this.deps.scriptPath ?? sidecarScriptPath()
    const env = {
      ...(process.env as Record<string, string>),
      ELECTRON_RUN_AS_NODE: '1',
      ...(this.deps.env ?? {}),
      // 桥信息只走 env：不进 args、不落盘、不进日志（S-09）
      ...(this.bridge ? { KEEPER_RENDER_ENDPOINT: this.bridge.endpoint, KEEPER_RENDER_TOKEN: this.bridge.token } : {}),
    }
    const args = [script, '--root', this.deps.dataRoot]
    return this.deps.spawn ? this.deps.spawn(cmd, args, env) : nodeSpawn(cmd, args, { env })
  }

  private call(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) {
    if (this.deps.fetchJson) return this.deps.fetchJson(url, init)
    return fetch(url, init)
  }

  async start(): Promise<Handshake> {
    if (this.handshake) return this.handshake
    if (this.attempts >= MAX_RESTART_ATTEMPTS) {
      throw new Error(`抓取服务连续崩溃 ${MAX_RESTART_ATTEMPTS} 次，已停止自动重启`)
    }
    // 先起桥再 spawn：sidecar 第一次请求时 env 里的 endpoint/token 必须已就位（S-08）
    if (!this.bridge) {
      const renderer = this.deps.renderer ?? (await createElectronRenderer())
      if (renderer) this.bridge = await createRenderBridge({ renderer })
    }
    this.stopping = false
    const child = this.doSpawn()
    this.child = child
    let handshake: Handshake
    try {
      handshake = await readHandshake(child, HANDSHAKE_TIMEOUT_MS, (line) => this.deps.onLog?.(line))
      // stderr 是 sidecar 的主要输出流（业务日志也走它）：带 [crawler:级别] 的原样转发，其余加前缀区分
      child.stderr?.on('data', (chunk: Buffer | string) => {
        for (const line of String(chunk).split(/\r?\n/)) {
          const text = line.trim()
          if (text === '') continue
          this.deps.onLog?.(text.startsWith('[crawler:') ? text : `stderr ${text}`)
        }
      })
    } catch (err) {
      // 起不来就别留着监听端口；重试会重新建桥
      await this.closeBridge()
      throw err
    }
    this.handshake = handshake
    this.attempts = 0

    child.once('exit', () => {
      const wasReady = this.handshake !== null
      this.handshake = null
      this.child = null
      if (this.stopping || !wasReady) return
      this.attempts += 1
      if (this.attempts < MAX_RESTART_ATTEMPTS) void this.start().catch(() => {})
    })

    return handshake
  }

  /** 握手是否还在（页面据此区分「服务没起」与「真的 0 个任务」） */
  isUp(): boolean {
    return this.handshake !== null
  }

  /** 原样转发：状态码与 body 都不改写，供 `/api/crawler/*` 用 */
  async proxy(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<{ status: number; body: unknown }> {
    if (!this.handshake) throw new Error('E_SIDECAR_DOWN')
    const headers: Record<string, string> = { authorization: `Bearer ${this.handshake.token}` }
    const body = init.body === undefined ? undefined : JSON.stringify(init.body)
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await this.call(`http://127.0.0.1:${this.handshake.port}${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(body === undefined ? {} : { body }),
    })
    const text = await res.text()
    return { status: res.status, body: text === '' ? {} : (JSON.parse(text) as unknown) }
  }

  async request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    if (!this.handshake) throw new Error('E_SIDECAR_DOWN')
    const headers: Record<string, string> = { authorization: `Bearer ${this.handshake.token}` }
    const body = init.body === undefined ? undefined : JSON.stringify(init.body)
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await this.call(`http://127.0.0.1:${this.handshake.port}${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(body === undefined ? {} : { body }),
    })
    const text = await res.text()
    if (res.status >= 400) {
      throw new Error(`sidecar ${path} 返回 ${res.status}：${text}`)
    }
    return (text === '' ? ({} as T) : (JSON.parse(text) as T))
  }

  async counts(): Promise<{ running: number; queued: number }> {
    const body = await this.request<{ counts?: Record<string, number>; items?: unknown[] }>('/jobs?state=running,queued')
    const counts = body.counts ?? {}
    return { running: counts.running ?? 0, queued: counts.queued ?? 0 }
  }

  async stop(choice: QuitChoice): Promise<void> {
    this.stopping = true
    const child = this.child
    if (!child) {
      await this.closeBridge()
      this.handshake = null
      return
    }
    if (choice === 'interrupt') {
      // 「立即停止」先杀进程再关桥：不能让一次卡住的 /render 拖住退出
      this.killTree(child)
      this.handshake = null
      await this.closeBridge()
      return
    }
    // pause / continue 先关桥：不留监听端口，再让 sidecar 走正常收尾
    await this.closeBridge()
    try {
      await this.request('/jobs/pause-all', { method: 'POST' })
    } catch {
      /* 已停机就跳过 */
    }
    try {
      await this.request('/shutdown', { method: 'POST' })
    } catch {
      /* 已停机就跳过 */
    }
    const exited = await waitForExit(child, SHUTDOWN_TIMEOUT_MS)
    if (!exited) this.killTree(child)
    this.handshake = null
  }

  private async closeBridge(): Promise<void> {
    const bridge = this.bridge
    this.bridge = null
    if (bridge) await bridge.close()
  }

  private killTree(child: ChildProcess): void {
    if (child.pid === undefined) return
    if (process.platform === 'win32') {
      nodeSpawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      return
    }
    child.kill('SIGKILL')
  }
}
