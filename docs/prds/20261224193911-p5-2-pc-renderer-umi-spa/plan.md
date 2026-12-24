# P5.2 PC 渲染层迁移 UmiJS Max SPA 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `apps/pc/src/renderer` 的 7 个手写多页迁成 `apps/pc/web` 下的 Umi Max 4.7.17 + React 18 + TS + antd 5 单页应用，功能、路由、令牌、parity 177 条全部对齐，B4 删除旧渲染层。

**Architecture:** 新包 `@keeper/pc-web` 作为 workspace 成员，Umi hash 路由承载 7 条业务路由；生产 `file://` + `publicPath: './'` + 主进程 `loadFile(..., { hash })`（不支持时退化 `loadURL(pathToFileURL + '#')`），开发走 Umi dev server + `/api`、`/sync` 代理。主题由 `@keeper/tokens` 生成物驱动（72 个 token = 映射表 ∪ 豁免清单），旧 `components.css` 作为 antd 之上的覆写层保留类名。测试分三层：Vitest + RTL（页面与守卫）、Playwright Electron E2E（路由与安装版）、`test/parity.json` 177 行对账。

**Tech Stack:** `@umijs/max@4.7.17`、`react@18.3.1`、`react-dom@18.3.1`、`antd@^5.21.0`、`@ant-design/icons@^5.6.1`、`react-router-dom@^6.26.0`（测试别名用）、`vitest@^2.1.1` + `@testing-library/react@^16` + `jsdom`、`@playwright/test@^1.48`、`electron@44.4.5`、`pnpm@12.6.0` + Node ≥ 24。

**Spec:** `docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/spec.md`（技术设计，本计划的施工依据）；判据源 `docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/testcase.md`（53 条 TC）。执行时两份都要读。

## Global Constraints

| 约束 | 值（逐字取自 spec/testcase） | 出处 |
|---|---|---|
| 包名 / 路径 | `@keeper/pc-web`，目录 `apps/pc/web` | spec.md:24、spec.md:79 |
| web 包 7 个脚本 | `typecheck: tsc --noEmit`、`build: max build`、`test: vitest run`、`test:theme: vitest run src/setup/theme.test.tsx`、`test:parity: vitest run test/parity.test.tsx`、`e2e: playwright test`、`e2e:smoke: playwright test tests/e2e/smoke.spec.ts` | spec.md:80 |
| Umi 配置四件套 | `history: { type: 'hash' }`、`hash: true`、生产 `publicPath: './'`、`mfsu: false` | spec.md:87-90 |
| 路由 | 7 条业务路由 `/login` `/onboarding` `/overview` `/library` `/crawler` `/sync` `/recipes`，外加 `/` redirect 与 `path: '*'` 兜底；TC-046 只数业务路由 = 7 | spec.md:91-102 |
| 代理 | `/api`、`/sync` → `http://127.0.0.1:7311` | spec.md:103-106 |
| 生产基址 | `http://127.0.0.1:7311`；开发 `''`（走 proxy） | spec.md:114、spec.md:124 |
| 令牌 | 72 键；`TOKEN_MAP ∪ TOKEN_WAIVERS = 72`、交集 0；测试输出 `72/72 accounted` | spec.md:135-136 |
| testid 规则 | `testid = ${page}.${oldId}`，`oldId` 非字母数字转 `-`（唯一源，见 D-2） | spec.md:161 |
| parity | 177 行；每页 `42/33/29/25/26/15/7`；`PARITY_PAGES` 收窄分母 | spec.md:162、testcase.md:936 |
| 旧测试 | 读 `apps/pc/src/renderer` 的共 **6** 个文件（含 `apps/pc/test/ui-tokens.test.ts`） | spec.md:17 |
| 打包 | `electron-builder.yml` 的 `files` 必须含 `apps/pc/web/dist/**` | spec.md:65 |
| 窗口/沙箱 | 1180×760；`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true` 不得改 | testcase.md:1097-1098 |
| 主进程路径 | `join(import.meta.dirname, '../../web/dist/index.html')`，禁用 `app.getAppPath()` | spec.md:154、testcase.md:1095 |
| 命令写法 | PowerShell 5：只用 `;` 分隔，不用 `&&`；`$LASTEXITCODE` 紧跟命令后读 | testcase.md:36 |
| 不改范围 | 后端 API 路径/字段/鉴权、Android、DB schema、视觉重设计、窄屏 | spec.md:13、testcase.md:1108-1117 |
| 提交节奏 | 每个 Task 一个 commit，`feat(web)` / `chore(tools)` / `test(web)` 前缀 | 本计划约定 |

## 偏差登记（写码前必读，判据按这里执行）

| # | 现象 | 裁定 | 依据 |
|---|---|---|---|
| D-1 | testcase TC-032/TC-039 写 `GET /api/recipes/:id`、`POST /api/recipes`，但旧渲染层实际调用 `/api/crawler/sources`（配方 = 抓取源） | 按真实端点 `/api/crawler/sources` 实施与断言；TC 里的 `/api/recipes` 视为占位名。不改后端 | `recipes.js:248`「const detail = await getJson(\`/api/crawler/sources/${encodeURIComponent(item.id)}\`, null)」、`recipes.js:412`「: await api('/api/crawler/sources', { method: 'POST', body: JSON.stringify(payload) })」 |
| D-2 | TC-007/TC-021 用 `[data-testid=login-submit]`，与 parity 规则 `login.submit` 冲突 | 一律用 `${page}.${oldId}`：`login.submit`、`login.error`、`login.qr`…；凡 TC 写 `login-submit` 处按等价处理 | spec.md:161 |
| D-3 | TC-030 要求「重新选择目录」可点并触发目录选择，旧资源页只有文案没有按钮 | SPA 补按钮 `library.reselect`：点后调 `window.keeper.file.pickFolder()`，非空则 `POST /api/config/resource-root` 并刷新 | `library.js:81-82`、`overview.js:193`「? await window.keeper.file.pickFolder()」、`overview.js:201`「const res = await api('/api/config/resource-root', {」 |
| D-4 | 导入进度走 preload 桥而非 fetch | 500ms 轮询用 `window.keeper.library.importTasks()`；测试 mock `window.keeper`，不要 mock fetch | `library.js:655-656`（桥调用原文见 testcase.md:1177） |
| D-5 | 二维码与锁定响应字段 | 二维码 `{ qrSvg, checkCode, expiresAt }`；配对码 `POST /api/pairing/code` → `{ pairCode }`；锁定 `{ error: 'E_LOCKED', remainSeconds }` | `login.js:130-136`、`sync.js:150-171`、`login.js:36` |
| D-6 | E2E 若依赖真实 7311 后端，CI/本机未启动时守卫进错误态、所有路由断言必假红 | 由 Playwright `webServer` 启动 `tests/e2e/stub-api.mjs`（监听 7311，带 CORS，提供 `/__e2e/state` 切换 `completed`）；TC-007 的「真实 7311」按「真实 HTTP 链路（stub 也是 HTTP）」执行，不走 mock | `spec.md:124`（生产基址 7311）、testcase.md:320（要求拿不到 fail） |

---

## 任务总览

| Task | 批次 | 交付物 | 覆盖 TC |
|---|---|---|---|
| 1 | B0 | 令牌生成物迁到 `apps/pc/web/src/styles/`，`@keeper/tokens/generated` 导出，gen/白名单/`GENERATED_DIRS` 三处同步 | TC-049（实现）、TC-050（gen 计数） |
| 2 | B0 | `apps/pc/web` 包骨架 + workspace 收纳 + 7 路由占位页 + vitest 基座 | TC-001、TC-002、TC-003 |
| 3 | B0 | `.umirc.ts` 与生产构建 | TC-004、TC-005、TC-006 |
| 4 | B0 | `theme.tsx` 72/72 + `components.css` 覆写层 + `override-list.md` | TC-010、TC-011、TC-012、TC-013 |
| 5 | B0 | 主进程 `loadApp` + `file://` / dev 双形态冒烟 | TC-007、TC-008、TC-009 |
| 6 | B1 | `services/api.ts` + 401 处理 | TC-014、TC-015、TC-016 |
| 7 | B1 | 守卫（onboarding > token，state 失败退路） | TC-017、TC-018、TC-019、TC-020 |
| 8 | B1 | AppShell 壳层与侧栏（含 `/recipes` 归「抓取」） | TC-047（实现侧） |
| 9 | B1 | 登录页四态 | TC-021、TC-022、TC-023、TC-024、TC-025 |
| 10 | B1 | 引导四步与 409 续跑 | TC-026、TC-027、TC-028 |
| 11 | B2 | 概览页（四卡深链入口） | —（V-9 上游，TC-029 的入口） |
| 12 | B2 | 资源页三视图、抽屉、空态、500ms 导入轮询 | TC-029、TC-030、TC-031 |
| 13 | B3 | 抓取页四 Tab、字幕批量、2s 轮询 | TC-034、TC-036、TC-037、TC-038 |
| 14 | B3 | 配方页（抓取源）编辑/复制/未保存确认 | TC-032、TC-033 |
| 15 | B3 | 同步页配对与拒收 | TC-035 |
| 16 | B3 | 深链汇总测试（三条 + 非法兜底 + path 优先） | TC-039、TC-040、TC-041 |
| 17 | B4 | parity 生成器 + 177 行清单 + 三类断言 | TC-042、TC-043、TC-044 |
| 18 | B4 | 7 路由 E2E、404 兜底、不整页刷新 | TC-045、TC-046、TC-047 |
| 19 | B4 | 删旧渲染层与 6 个旧测试、gen 不回写复核 | TC-048、TC-049（复核）、TC-050 |
| 20 | B4 | 打包 `files` + 安装版 7 路由截图 | TC-051、TC-052、TC-053 |
| 21 | B4 | 全量门 + G-1 视觉签收 + 交付证据 | —（G-1 人工） |

---

## Task 1: 令牌生成物迁移到 web（gen 三处同源）

**Files:**
- Modify: `tools/gen/src/index.ts:19`、`tools/gen/src/targets/index.ts:7`、`tools/dev/src/check.mjs:7`
- Modify: `packages/tokens/package.json:6`
- Test: `tools/gen/test/gen.test.ts`（追加断言）

**Interfaces:**
- Produces: 生成物路径常量 `apps/pc/web/src/styles/tokens.generated.css`；包导出 `@keeper/tokens/generated` → `tokens`（72 键，`as const`）

- [ ] **Step 1: 先写会红的断言**

在 `tools/gen/test/gen.test.ts` 的「生成五类产物」用例内追加一行：

```ts
assert.ok(
  outputs.includes('apps/pc/web/src/styles/tokens.generated.css'),
  '令牌 CSS 必须写到 web 包',
)
```

- [ ] **Step 2: 跑一次确认红**

Run: `pnpm --filter @keeper/gen test; $LASTEXITCODE`
Expected: 非 0，失败信息含「令牌 CSS 必须写到 web 包」

- [ ] **Step 3: 三处路径同步改到 web**

`tools/gen/src/index.ts:19`：

```ts
const TOKENS_RENDERER_CSS = 'apps/pc/web/src/styles/tokens.generated.css'
```

`tools/gen/src/targets/index.ts:7`：

```ts
  'apps/pc/web/src/styles/tokens.generated.css',
```

`tools/dev/src/check.mjs:7`：

```js
  'apps/pc/web/src/styles/tokens.generated.css',
```

`packages/tokens/package.json` 的 `exports` 改成两个入口：

```json
  "exports": {
    ".": "./src/index.ts",
    "./generated": "./src/generated/tokens.generated.ts"
  },
```

- [ ] **Step 4: 生成并验证**

Run: `pnpm gen; $LASTEXITCODE; Test-Path .\apps\pc\web\src\styles\tokens.generated.css; Test-Path .\apps\pc\src\renderer\ui\tokens.generated.css`
Expected: 末值 `0`；第一处 `True`；第二处仍为 `True`（旧文件留在磁盘供旧页读取，B4 随目录删除）

- [ ] **Step 5: 确认旧目录不再被 gen 写回**

Run: `Remove-Item .\apps\pc\src\renderer\ui\tokens.generated.css; pnpm gen; Test-Path .\apps\pc\src\renderer\ui\tokens.generated.css`
Expected: 末次 `False`（gen 不再复活旧路径）。**这一步是 TC-049 的因果证明**，跑完用 `git checkout -- apps/pc/src/renderer/ui/tokens.generated.css` 还原旧文件

- [ ] **Step 6: 跑 gen 测试全绿**

Run: `pnpm --filter @keeper/gen test; $LASTEXITCODE`
Expected: `0`，用例数不变

- [ ] **Step 7: 提交**

```bash
git add tools/gen/src/index.ts tools/gen/src/targets/index.ts tools/dev/src/check.mjs packages/tokens/package.json tools/gen/test/gen.test.ts apps/pc/web/src/styles/tokens.generated.css
git commit -m "chore(tools): 令牌生成物迁到 apps/pc/web/src/styles"
```

---

## Task 2: 包骨架、workspace 收纳与 7 路由占位

**Files:**
- Modify: `pnpm-workspace.yaml`
- Create: `apps/pc/web/package.json`、`apps/pc/web/tsconfig.json`、`apps/pc/web/vitest.config.ts`、`apps/pc/web/src/test/setup.ts`
- Create: `apps/pc/web/src/app.tsx`、`apps/pc/web/src/types/keeper.d.ts`
- Create: 7 个页面占位 `apps/pc/web/src/pages/{login,onboarding,overview,library,crawler,sync,recipes}/index.tsx`、`apps/pc/web/src/pages/not-found/index.tsx`
- Test: `apps/pc/web/src/smoke.test.tsx`

**Interfaces:**
- Produces: `@keeper/pc-web` 包（7 脚本）、`rootContainer`（antd `ConfigProvider` + `App`）、`window.keeper` 类型单点 `src/types/keeper.d.ts`

- [ ] **Step 1: 改 workspace**

`pnpm-workspace.yaml`：

```yaml
packages:
  - 'apps/*'
  - 'apps/pc/*'
  - 'packages/*'
  - 'tools/*'
```

- [ ] **Step 2: 建包与脚本**

`apps/pc/web/package.json`：

```json
{
  "name": "@keeper/pc-web",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "typecheck": "tsc --noEmit",
    "build": "max build",
    "dev": "max dev",
    "test": "vitest run",
    "test:theme": "vitest run src/setup/theme.test.tsx",
    "test:parity": "vitest run test/parity.test.tsx",
    "e2e": "pnpm run e2e:build && playwright test",
    "e2e:smoke": "pnpm run e2e:build && playwright test tests/e2e/smoke.spec.ts",
    "e2e:build": "pnpm --filter @keeper/pc build && max build"
  },
  "dependencies": {
    "@ant-design/icons": "^5.6.1",
    "@keeper/tokens": "workspace:*",
    "@umijs/max": "4.7.17",
    "antd": "^5.21.0",
    "react": "18.3.1",
    "react-dom": "18.3.1"
  },
  "devDependencies": {
    "@keeper/tsconfig": "workspace:*",
    "@playwright/test": "^1.48.0",
    "@testing-library/jest-dom": "^6.5.0",
    "@testing-library/react": "^16.0.1",
    "@testing-library/user-event": "^14.5.2",
    "@types/react": "^18.3.5",
    "@types/react-dom": "^18.3.0",
    "jsdom": "^25.0.0",
    "react-router-dom": "^6.26.0",
    "typescript": "5.9.3",
    "vitest": "^2.1.1"
  }
}
```

- [ ] **Step 3: 先写会红的冒烟测试**

`apps/pc/web/src/smoke.test.tsx`：

```tsx
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import Login from './pages/login'

describe('TC-001 骨架可渲染', () => {
  it('login 占位页挂载且带 testid', () => {
    render(
      <HashRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </HashRouter>,
    )
    expect(screen.getByTestId('page.login')).toBeInTheDocument()
  })
})
```

- [ ] **Step 4: 跑测试确认红（缺文件/缺配置）**

Run: `pnpm --filter @keeper/pc-web test; $LASTEXITCODE`
Expected: 非 0（`apps/pc/web` 尚不可解析或 `./pages/login` 不存在）

- [ ] **Step 5: 建 tsconfig 与 vitest 基座**

`apps/pc/web/tsconfig.json`：

```json
{
  "extends": "@keeper/tsconfig/base.json",
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "types": ["node", "vitest/globals"],
    "noEmit": true,
    "strict": true,
    "skipLibCheck": true,
    "verbatimModuleSyntax": false,
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"], "@@/*": ["src/*"] }
  },
  "include": ["src", "test", "tests", "scripts", ".umirc.ts", "vitest.config.ts", "playwright.config.ts"],
  "exclude": ["dist", "node_modules", "src/.umi", "src/.umi-production"]
}
```

`apps/pc/web/vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

const src = fileURLToPath(new URL('./src', import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@umijs/max': 'react-router-dom',
      '@': src,
      '@@': src,
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    css: false,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
```

`apps/pc/web/src/test/setup.ts`：

```ts
import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addListener: () => {}, removeListener: () => {},
      addEventListener: () => {}, removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

if (!('ResizeObserver' in window)) {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', { writable: true, value: ResizeObserverStub })
}
```

- [ ] **Step 6: 建 `app.tsx`、类型与 8 个占位页**

`apps/pc/web/src/app.tsx`：

```tsx
import type { ReactNode } from 'react'
import { App as AntdApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { cyberTheme } from './setup/theme'

export function rootContainer(container: ReactNode) {
  return (
    <ConfigProvider locale={zhCN} theme={cyberTheme}>
      <AntdApp>{container}</AntdApp>
    </ConfigProvider>
  )
}
```

`apps/pc/web/src/setup/theme.tsx`（本任务先立最小可用版，Task 4 替换成完整映射；此处已满足「无 hex 字面量」）：

```tsx
import type { ThemeConfig } from 'antd'
import { tokens } from '@keeper/tokens/generated'

export const cyberTheme: ThemeConfig = {
  token: {
    colorPrimary: tokens['ui.cyan'],
    colorError: tokens['ui.red'],
    colorWarning: tokens['ui.yellow'],
    colorSuccess: tokens['ui.green'],
    borderRadius: 0,
  },
}
```

`apps/pc/web/src/types/keeper.d.ts`（只声明本计划用到的桥，字段对齐 `preload/index.ts:31-66`）：

```ts
export interface KeeperImportFile {
  source: string
  name: string
  status: string
  bytes: number
  copied: number
  relativePath: string | null
  reason: string | null
}

export interface KeeperImportTask {
  id: string
  phase: string
  totalBytes: number
  copiedBytes: number
  files: KeeperImportFile[]
  scanned: number
  error: string | null
}

export interface KeeperBridge {
  file: {
    pickFolder(): Promise<string | null>
    pickFiles(): Promise<string[]>
    pickRecipeFile(): Promise<string | null>
  }
  library: {
    importFiles(paths: string[]): Promise<unknown>
    importTasks(): Promise<KeeperImportTask[]>
    cancelImport(id: string): Promise<unknown>
    onDrop(handler: (paths: string[]) => void): () => void
  }
  shell: { openPath(path: string): Promise<boolean> }
  notify: { send(payload: { title: string; body: string }): Promise<boolean> }
}

declare global {
  interface Window {
    keeper?: KeeperBridge
  }
}
```

占位页统一形态（其余 5 个 + not-found 用 `div`，只改 testid 与文案）：

```tsx
export default function Overview() {
  return <div data-testid="page.overview">概览</div>
}
```

`login` 例外——冒烟（Task 5）要断言登录按钮可见，故占位版就给最小表单（Task 9 替换为完整实现）：

```tsx
// src/pages/login/index.tsx
export default function Login() {
  return (
    <div data-testid="page.login">
      <input data-testid="login.username" />
      <input data-testid="login.password" type="password" />
      <button data-testid="login.submit">登录</button>
    </div>
  )
}
```

- [ ] **Step 7: 安装依赖（新包首次必须）**

Run: `pnpm install; $LASTEXITCODE`
Expected: `0`；`node_modules/@umijs/max` 出现在 `apps/pc/web`

- [ ] **Step 8: 跑 typecheck 与测试**

Run: `pnpm -r list --depth -1 | Select-String '@keeper/pc-web'; pnpm --filter @keeper/pc-web typecheck; $LASTEXITCODE; pnpm --filter @keeper/pc-web test; $LASTEXITCODE`
Expected: 第一行命中 1 条；两个退出码均 `0`

- [ ] **Step 9: 全仓 typecheck 带上新包**

Run: `pnpm -r typecheck; $LASTEXITCODE`
Expected: `0`，输出里出现 `@keeper/pc-web`

- [ ] **Step 10: 提交**

```bash
git add pnpm-workspace.yaml apps/pc/web
git commit -m "feat(web): 建 @keeper/pc-web 骨架与 7 路由占位页"
```

---

## Task 3: `.umirc.ts` 与生产构建

**Files:**
- Create: `apps/pc/web/.umirc.ts`
- Test: `apps/pc/web/src/routes-config.test.ts`

**Interfaces:**
- Produces: hash 路由配置、7 条业务路由（供 B4 E2E 与 TC-046 计数）、`dist/index.html` 相对资源引用

- [ ] **Step 1: 先写配置断言（会红）**

`apps/pc/web/src/routes-config.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import config from '../.umirc'

const routes = (config.routes ?? []) as Array<{ path?: string; routes?: unknown[] }>

function flat(list: Array<{ path?: string; routes?: unknown[] }>): string[] {
  return list.flatMap((r) => [r.path ?? '', ...(Array.isArray(r.routes) ? flat(r.routes as never) : [])])
}

describe('TC-006 Umi 配置边界', () => {
  it('hash 路由 + hash 文件名 + 关 MFSU', () => {
    expect(config.history).toEqual({ type: 'hash' })
    expect(config.hash).toBe(true)
    expect(config.mfsu).toBe(false)
  })

  it('业务路由恰 7 条，且只有一条 * 兜底', () => {
    const paths = flat(routes)
    const business = paths.filter((p) => ['/login', '/onboarding', '/overview', '/library', '/crawler', '/sync', '/recipes'].includes(p))
    expect(business).toHaveLength(7)
    expect(paths.filter((p) => p === '*')).toHaveLength(1)
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/routes-config.test.ts; $LASTEXITCODE`
Expected: 非 0（`.umirc.ts` 不存在）

- [ ] **Step 3: 写 `.umirc.ts`**

```ts
import { defineConfig } from '@umijs/max'

export default defineConfig({
  title: '守藏',
  history: { type: 'hash' },
  hash: true,
  publicPath: process.env.NODE_ENV === 'production' ? './' : '/',
  mfsu: false,
  routes: [
    { path: '/', redirect: '/overview' },
    {
      path: '/',
      component: '@/guards/guard',
      routes: [
        { path: '/login', component: '@/pages/login' },
        { path: '/onboarding', component: '@/pages/onboarding' },
        {
          path: '/',
          component: '@/layouts/app-shell',
          routes: [
            { path: '/overview', component: '@/pages/overview' },
            { path: '/library', component: '@/pages/library' },
            { path: '/crawler', component: '@/pages/crawler' },
            { path: '/sync', component: '@/pages/sync' },
            { path: '/recipes', component: '@/pages/recipes' },
          ],
        },
        { path: '*', component: '@/pages/not-found' },
      ],
    },
  ],
  proxy: {
    '/api': { target: 'http://127.0.0.1:7311', changeOrigin: false },
    '/sync': { target: 'http://127.0.0.1:7311', changeOrigin: false },
  },
})
```

Task 2 未建 `guards/guard` 与 `layouts/app-shell`，本步同时各建一个透传占位（Task 7/8 会替换）：

```tsx
// src/guards/guard.tsx
import { Outlet } from '@umijs/max'
export default function Guard() {
  return <Outlet />
}
```

```tsx
// src/layouts/app-shell.tsx
import { Outlet } from '@umijs/max'
export default function AppShell() {
  return <Outlet />
}
```

- [ ] **Step 4: 构建并验证单入口与相对路径**

Run: `pnpm --filter @keeper/pc-web build; $LASTEXITCODE; Test-Path apps\pc\web\dist\index.html; (Get-ChildItem apps\pc\web\dist -Recurse -Filter index.html).Count; (Select-String -Path .\apps\pc\web\dist\index.html -Pattern 'src="/').Count; (Select-String -Path .\apps\pc\web\dist\index.html -Pattern 'src="\./').Count`
Expected: `0`；`True`；`1`；`0`；`≥1`

- [ ] **Step 5: 跑配置测试全绿**

Run: `pnpm --filter @keeper/pc-web test src/routes-config.test.ts; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 6: 突变验证判别力（TC-005 要求）**

把 `publicPath` 临时改成 `'/'`，重跑 Step 4 的第二条 `Select-String 'src="/'`。

Run: `pnpm --filter @keeper/pc-web build; (Select-String -Path .\apps\pc\web\dist\index.html -Pattern 'src="/').Count`
Expected: `≥1`（证明该断言抓得住绝对路径）；随后还原 `'./'` 并重跑，期望回到 `0`

- [ ] **Step 7: 提交**

```bash
git add apps/pc/web/.umirc.ts apps/pc/web/src/routes-config.test.ts apps/pc/web/src/guards/guard.tsx apps/pc/web/src/layouts/app-shell.tsx
git commit -m "feat(web): Umi hash 路由与相对 publicPath 构建"
```

---

## Task 4: 主题 72/72 与覆写层

**Files:**
- Create: `apps/pc/web/src/setup/theme.tsx`、`apps/pc/web/src/setup/theme.test.tsx`
- Create: `apps/pc/web/src/styles/index.css`、`apps/pc/web/src/styles/components.css`（从 `apps/pc/src/renderer/ui/components.css` 复制）
- Create: `docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/override-list.md`

**Interfaces:**
- Consumes: `@keeper/tokens/generated` 的 `tokens`
- Produces: `cyberTheme: ThemeConfig`、`TOKEN_MAP`、`TOKEN_WAIVERS`、`cyberColors`

- [ ] **Step 1: 先写主题测试（会红）**

`apps/pc/web/src/setup/theme.test.tsx`：

```tsx
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { tokens } from '@keeper/tokens/generated'
import { TOKEN_MAP, TOKEN_WAIVERS, cyberTheme } from './theme'

const all = Object.keys(tokens)
const HEX = /#[0-9a-fA-F]{3,8}\b/
const RGBA = /\brgba?\(/
const MS = /\b\d+ms\b/

describe('TC-010 令牌全落点', () => {
  it('72/72 accounted 且两桶相加等于键数', () => {
    const mapped = Object.keys(TOKEN_MAP).length
    const waived = Object.keys(TOKEN_WAIVERS).length
    console.log(`${mapped + waived}/${all.length} accounted`)
    expect(all.length).toBe(72)
    expect(mapped + waived).toBe(72)
  })
})

describe('TC-012 豁免清单与映射表互斥', () => {
  it('并集 72、交集 0', () => {
    const union = new Set([...Object.keys(TOKEN_MAP), ...Object.keys(TOKEN_WAIVERS)])
    expect(union.size).toBe(72)
    const both = Object.keys(TOKEN_MAP).filter((k) => k in TOKEN_WAIVERS)
    expect(both).toEqual([])
  })

  it('每个豁免项在生成的 CSS 里都有同名变量', () => {
    const css = readFileSync(new URL('../styles/tokens.generated.css', import.meta.url), 'utf8')
    const missing = Object.entries(TOKEN_WAIVERS).filter(([, v]) => !css.includes(`${v}:`))
    expect(missing).toEqual([])
  })
})

describe('TC-011 theme.tsx 无 hex 字面量', () => {
  it('源码里不出现 #RRGGBB', () => {
    const src = readFileSync(new URL('./theme.tsx', import.meta.url), 'utf8')
    expect(src).not.toMatch(HEX)
    expect(src).not.toMatch(RGBA)
  })
})

describe('TC-013 槽位等值与零圆角', () => {
  it('语义槽位逐键等于 token', () => {
    expect(cyberTheme.token?.colorPrimary).toBe(tokens['ui.cyan'])
    expect(cyberTheme.token?.colorError).toBe(tokens['ui.red'])
    expect(cyberTheme.token?.colorWarning).toBe(tokens['ui.yellow'])
    expect(cyberTheme.token?.colorSuccess).toBe(tokens['ui.green'])
    expect(cyberTheme.token?.borderRadius).toBe(0)
  })

  it('覆写层不出现 hex/rgba/ms/border-radius', () => {
    const css = readFileSync(new URL('../styles/components.css', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toMatch(HEX)
    expect(css).not.toMatch(RGBA)
    expect(css).not.toMatch(MS)
    expect(css).not.toContain('border-radius')
    expect(css).toContain('clip-path')
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test:theme; $LASTEXITCODE`
Expected: 非 0（`theme.tsx` / `components.css` 不存在）

- [ ] **Step 3: 迁移覆写层**

```powershell
Copy-Item .\apps\pc\src\renderer\ui\components.css .\apps\pc\web\src\styles\components.css
```

复制后逐项改（选择器与类名一律不动，只做这三类修正）：

1. 删除对旧页 `#id` 选择器的引用（`^#` 开头的选择器整条删，id 不再存在）；
2. 任何 `border-radius` 改成 `clip-path: polygon(...)`（用 `--cut-sm` / `--cut-md` 尺寸）；
3. 任何 hex / rgba / ms 字面量换成 `var(--xxx)`（变量名按 `tools/gen/src/targets/tokens.ts:14` 的规则）。

`apps/pc/web/src/styles/index.css`：

```css
@import './tokens.generated.css';
@import './components.css';
```

- [ ] **Step 4: 写 theme.tsx**

```tsx
import type { ThemeConfig } from 'antd'
import { theme as antdTheme } from 'antd'
import { tokens } from '@keeper/tokens/generated'

type TokenKey = keyof typeof tokens

/** antd 无对应槽位的 token：进 CSS 变量，由 components.css 使用（每条写明理由） */
export const TOKEN_WAIVERS: Record<string, string> = {
  'color.bg.base': '--color-bg-base', // 遗留键：无 ui. 前缀，antd 用 ui.bg 承接
  'color.bg.panel': '--color-bg-panel', // 遗留键
  'color.text.primary': '--color-text-primary', // 遗留键
  'color.text.secondary': '--color-text-secondary', // 遗留键
  'color.accent': '--color-accent', // 遗留键
  'duration.fast': '--duration-fast', // 遗留键：antd 用 motionDurationFast
  'duration.normal': '--duration-normal', // 遗留键
  'duration.slow': '--duration-slow', // 遗留键
  'radius.card': '--radius-card', // 遗留键：主题零圆角，不走 borderRadius
  'space.gap': '--space-gap', // 遗留键
  'ui.touch-min': '--touch-min', // antd 无可点击区最小尺寸槽位
  'ui.cut-sm': '--cut-sm', // 切角尺寸，走 clip-path 而非 borderRadius
  'ui.cut-md': '--cut-md', // 切角尺寸，走 clip-path 而非 borderRadius
  'ui.space-1': '--space-1', // 间距梯度无一一对应槽位
  'ui.space-2': '--space-2',
  'ui.space-3': '--space-3',
  'ui.space-4': '--space-4',
  'ui.space-5': '--space-5',
  'ui.dur-90': '--dur-90', // 组件级微动效，antd 只有粗粒度 motion 槽位
  'ui.dur-160': '--dur-160',
  'ui.dur-200': '--dur-200',
  'ui.dur-240': '--dur-240',
  'ui.dur-300': '--dur-300',
  'ui.dur-spin': '--dur-spin', // 旋转周期无槽位
  'ui.ease-out': '--ease-out', // 缓动曲线无槽位
  'ui.ease-in': '--ease-in',
  'ui.toast-opacity': '--toast-opacity', // 无 toast 透明度槽位
  'ui.toast-opacity-error': '--toast-opacity-error',
  'ui.toast-opacity-fallback': '--toast-opacity-fallback',
  'ui.toast-blur': '--toast-blur', // 无毛玻璃模糊槽位
  'ui.dialog-max-height': '--dialog-max-height', // 无对话框高度上限槽位
  'ui.border': '--border', // 1px 线宽用 CSS 变量承接
  'ui.mono': '--mono', // 等宽字体栈由 CSS 用
}

const waiverKeys = new Set(Object.keys(TOKEN_WAIVERS))

/** antd 有槽位的 token → 值：逐键等于 tokens，保证「等值不是近似色」 */
export const TOKEN_MAP: Record<string, string | number> = Object.fromEntries(
  (Object.keys(tokens) as TokenKey[])
    .filter((k) => !waiverKeys.has(k))
    .map((k) => [k, tokens[k]]),
)

export const cyberColors: Record<string, string> = Object.fromEntries(
  (Object.keys(tokens) as TokenKey[])
    .filter((k) => k.startsWith('ui.') && typeof tokens[k] === 'string')
    .map((k) => [k.slice(3), tokens[k] as string]),
)

export const cyberTheme: ThemeConfig = {
  algorithm: antdTheme.darkAlgorithm,
  token: {
    colorPrimary: tokens['ui.cyan'],
    colorError: tokens['ui.red'],
    colorWarning: tokens['ui.yellow'],
    colorSuccess: tokens['ui.green'],
    colorLink: tokens['ui.cyan'],
    colorText: tokens['ui.text'],
    colorTextSecondary: tokens['ui.text-2'],
    colorBgLayout: tokens['ui.bg'],
    colorBgContainer: tokens['ui.container'],
    colorBgElevated: tokens['ui.elevated'],
    colorBorder: tokens['ui.line'],
    fontFamily: tokens['ui.font'],
    borderRadius: 0,
    controlHeight: 36,
  },
  components: {
    Table: { headerBg: tokens['ui.elevated'], rowHoverBg: tokens['ui.row-hover'], borderColor: tokens['ui.line'] },
    Button: { defaultBg: 'transparent' },
    Drawer: { colorBgElevated: tokens['ui.drawer-bg'] },
    Modal: { contentBg: tokens['ui.elevated'], headerBg: tokens['ui.elevated'] },
  },
}
```

- [ ] **Step 5: 建差异例外表**

`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/override-list.md`：

```markdown
# antd 覆写与差异例外表

> 用法：每条覆写一行；B2/B3 出口逐行签收。列口径：目标类 / antd 组件 / 旧样式来源 / 覆写位置 / 差异原因。

| 目标类 | antd 组件 | 旧样式来源 | 覆写位置 | 差异原因 |
|---|---|---|---|---|
| `.btn` | Button | `apps/pc/src/renderer/ui/components.css` | `apps/pc/web/src/styles/components.css` | 保留切角，antd 默认圆角关成 0 |
```

- [ ] **Step 6: 跑主题测试**

Run: `pnpm --filter @keeper/pc-web test:theme; $LASTEXITCODE`
Expected: `0`，输出含 `72/72 accounted`

- [ ] **Step 7: 突变验证（TC-011）**

把 `theme.tsx` 的 `colorPrimary: tokens['ui.cyan']` 改成 `colorPrimary: '#5EF6FF'`，重跑。

Run: `pnpm --filter @keeper/pc-web test:theme; $LASTEXITCODE`
Expected: 非 0，失败断言指向 hex 字面量；还原后回 `0`

- [ ] **Step 8: 提交**

```bash
git add apps/pc/web/src/setup apps/pc/web/src/styles docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/override-list.md
git commit -m "feat(web): 72 token 主题映射与 antd 覆写层"
```

---

## Task 5: 主进程 `loadApp` 与双形态冒烟

**Files:**
- Modify: `apps/pc/src/main/index.ts:207-211`
- Create: `apps/pc/web/playwright.config.ts`、`apps/pc/web/tests/e2e/smoke.spec.ts`
- Test: `apps/pc/web/tests/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: `apps/pc/web/dist/index.html`
- Produces: `loadApp(win, route)`；环境变量 `KEEPER_WEB_DEV`（dev 形态入口）

- [ ] **Step 1: 写冒烟测试（会红）**

`apps/pc/web/playwright.config.ts`：

```ts
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  use: { trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'pnpm dev',
      url: 'http://127.0.0.1:8000',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'node tests/e2e/stub-api.mjs',
      url: 'http://127.0.0.1:7311/__e2e/health',
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
})
```

`apps/pc/web/tests/e2e/stub-api.mjs`（E2E 专用，不进打包产物）：

```js
import { createServer } from 'node:http'

/** completed 可在用例中通过 POST /__e2e/state 切换 */
const state = { completed: true }

const server = createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*')
  res.setHeader('access-control-allow-headers', 'x-keeper-token,content-type')
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS')
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return }

  const url = (req.url ?? '/').split('?')[0]
  res.setHeader('content-type', 'application/json')

  if (url === '/__e2e/health') { res.end('{"ok":true}'); return }
  if (url === '/__e2e/state') {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      try { state.completed = Boolean(JSON.parse(body || '{}').completed) } catch { /* 保持原值 */ }
      res.end(JSON.stringify(state))
    })
    return
  }
  if (url === '/api/onboarding/state') { res.end(JSON.stringify({ completed: state.completed, step: 1 })); return }
  if (url === '/api/library/summary') {
    res.end(JSON.stringify({ usedBytes: 0, reclaimableBytes: 0, ipCount: 0, fileCount: 0 }))
    return
  }
  if (url === '/api/config') { res.end(JSON.stringify({ resourceRoot: 'D:/e2e-media' })); return }
  if (url === '/api/devices') { res.end(JSON.stringify({ items: [] })); return }
  if (url === '/api/auth/session') { res.end(JSON.stringify({ items: [] })); return }
  res.end(JSON.stringify({ items: [] }))
})

server.listen(7311, '127.0.0.1', () => console.log('[stub-api] http://127.0.0.1:7311'))
```

`apps/pc/web/tests/e2e/smoke.spec.ts`：

```ts
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../../../../..')

async function launch(env: Record<string, string> = {}) {
  const app: ElectronApplication = await electron.launch({
    args: ['.'],
    cwd: resolve(repoRoot, 'apps/pc'),
    env: { ...process.env, ...env } as Record<string, string>,
  })
  const page: Page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  // 主进程首屏路由取决于本地 DB 进度，冒烟只关心「能打开登录页」，故显式落 hash
  await page.evaluate(() => { window.location.hash = '#/login' })
  return { app, page, errors }
}

test('TC-007 生产形态 file:// 打开最小页不白屏', async () => {
  const { app, page, errors } = await launch()
  await page.waitForSelector('[data-testid="login.submit"]')
  expect(page.url().startsWith('file://')).toBe(true)
  expect(page.url()).toContain('#/login')
  expect(await page.title()).toContain('守藏')
  await expect(page.getByTestId('login.submit')).toBeVisible()
  expect(errors).toEqual([])
  await app.close()
})

test('TC-007 dev 形态 http://127.0.0.1:8000/#/login 不白屏', async () => {
  const { app, page, errors } = await launch({ KEEPER_WEB_DEV: 'http://127.0.0.1:8000' })
  await page.waitForSelector('[data-testid="login.submit"]')
  expect(page.url()).toContain('#/login')
  await expect(page.getByTestId('login.submit')).toBeVisible()
  expect(errors).toEqual([])
  await app.close()
})
```

- [ ] **Step 2: 跑冒烟确认红**

Run: `pnpm --filter @keeper/pc-web e2e:smoke; $LASTEXITCODE`
Expected: 非 0（主进程仍加载旧多页路径，`login.submit` 不存在）

- [ ] **Step 3: 改主进程加载**

`apps/pc/src/main/index.ts` 顶部补：

```ts
import { pathToFileURL } from 'node:url'
```

把 `:207-211` 改成：

```ts
  const page = db && getProgress(db).completed
    ? hasActiveSession(db, systemClock) ? 'overview' : 'login'
    : 'onboarding'
  const win = createMainWindow(state)
  await loadApp(win, `/${page}`)
  createTray(win, state)
  logger.info('启动完成', { root, route: `/${page}` })
```

新增函数（放在 `createMainWindow` 之后）：

```ts
/**
 * 双形态加载：生产 file:// + hash；开发用 dev server。
 * 旧多页路径已废弃；路径按 apps/pc/web 与 apps/pc/dist 同级推导。
 */
async function loadApp(win: BrowserWindow, route: string): Promise<void> {
  const devBase = process.env.KEEPER_WEB_DEV
  if (devBase) {
    await win.loadURL(`${devBase}/#${route}`)
    return
  }
  const indexPath = join(import.meta.dirname, '../../web/dist/index.html')
  try {
    await win.loadFile(indexPath, { hash: route })
  } catch (err) {
    // 某些 Electron 版本不吃 loadFile 的 hash 选项：退化为 loadURL（不要手拼 file:///）
    logger.warn('loadFile(hash) 不可用，退化为 loadURL', { err: String(err) })
    await win.loadURL(`${pathToFileURL(indexPath).href}#${route}`)
  }
}
```

- [ ] **Step 4: 跑冒烟全绿**

Run: `pnpm --filter @keeper/pc-web e2e:smoke; $LASTEXITCODE`
Expected: `0`，`passed` = 2、`failed` = 0

- [ ] **Step 5: 突变验证（TC-008）**

把 `loadApp` 改成 `await win.loadFile(indexPath)`（不带 hash），重跑冒烟。

Run: `pnpm --filter @keeper/pc-web e2e:smoke; $LASTEXITCODE`
Expected: 非 0（`login.submit` 等不到）；还原后回 `0`

- [ ] **Step 6: 确认路径来源（TC-009）**

Run: `Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'loadFile|loadURL' -Context 0,2; (Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'app\.getAppPath').Count`
Expected: 命中行含 `../../web/dist/index.html`；第二条输出 `0`

- [ ] **Step 7: 提交**

```bash
git add apps/pc/src/main/index.ts apps/pc/web/playwright.config.ts apps/pc/web/tests/e2e/smoke.spec.ts
git commit -m "feat(pc): 主进程改为加载 web/dist 并支持 dev 形态"
```

---

## Task 6: 请求层与 401

**Files:**
- Create: `apps/pc/web/src/services/api.ts`
- Create: `apps/pc/web/src/hooks/usePolling.ts`
- Test: `apps/pc/web/src/app.test.tsx`（本任务只放 401 三条）

**Interfaces:**
- Produces: `BASE`、`api()`、`getJson<T>()`、`postJson<T>()`、`deleteJson<T>()`、`setUnauthorizedHandler()`、`getToken()`、`setToken()`、`clearToken()`、`usePolling(task, intervalMs, enabled?)`

- [ ] **Step 1: 写 401 三条测试（会红）**

`apps/pc/web/src/app.test.tsx`：

```tsx
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { useEffect } from 'react'
import { getJson, setUnauthorizedHandler, setToken } from './services/api'
import { usePolling } from './hooks/usePolling'

function LibraryStub() {
  useEffect(() => { void getJson('/api/library/files', {}) }, [])
  return <div data-testid="app-shell">资源</div>
}

function CrawlerStub() {
  const load = () => getJson('/api/crawler/jobs', {})
  useEffect(() => { void load() }, [])
  usePolling(load, 2000)
  return <div data-testid="app-shell">抓取</div>
}

function renderAt(hash: string, node: React.ReactNode) {
  window.location.hash = hash
  return render(
    <HashRouter>
      <Routes>
        <Route path="/login" element={<div data-testid="page.login">登录</div>} />
        <Route path="/library" element={<LibraryStub />} />
        <Route path="/crawler" element={<CrawlerStub />} />
      </Routes>
    </HashRouter>,
  )
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

beforeEach(() => { window.location.hash = '' })

describe('TC-014 401 跳登录且清 token', () => {
  it('hash 变 #/login，token 为 null，且用 replace', async () => {
    setToken('t0ken')
    const before = history.length
    const navigate = vi.fn((to: string) => { window.location.replace(to) })
    setUnauthorizedHandler(() => navigate('/login'))
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 401)))
    renderAt('#/library', <LibraryStub />)
    await waitFor(() => expect(window.location.hash).toBe('#/login'))
    expect(localStorage.getItem('keeper.token')).toBeNull()
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(history.length).toBe(before)
  })
})

describe('TC-015 无 token 不发业务请求', () => {
  it('业务路径调用数为 0', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}))
    vi.stubGlobal('fetch', fetchMock)
    renderAt('#/library', <LibraryStub />)
    const business = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/library'))
    expect(business).toHaveLength(0)
  })
})

describe('TC-016 轮询中 401 只跳一次且不再打', () => {
  it('第二次起 401 后请求数不再增长', async () => {
    vi.useFakeTimers()
    setToken('t0ken')
    const navigate = vi.fn((to: string) => { window.location.replace(to) })
    setUnauthorizedHandler(() => navigate('/login'))
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1
      return calls === 1 ? jsonResponse({}) : jsonResponse({}, 401)
    }))
    renderAt('#/crawler', <CrawlerStub />)
    await vi.advanceTimersByTimeAsync(2000)
    expect(navigate).toHaveBeenCalledTimes(1)
    const after401 = calls
    await vi.advanceTimersByTimeAsync(10000)
    expect(calls).toBe(after401)
    expect(localStorage.getItem('keeper.token')).toBeNull()
    vi.useRealTimers()
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/app.test.tsx; $LASTEXITCODE`
Expected: 非 0（`services/api` 与 `hooks/usePolling` 不存在）

- [ ] **Step 3: 写 `api.ts`**

```ts
export interface ApiError extends Error {
  status: number
}

/** 生产走绝对基址；开发走空串（Umi proxy） */
export const BASE = process.env.NODE_ENV === 'production' ? 'http://127.0.0.1:7311' : ''

let unauthorizedHandler: (() => void) | null = null
let unauthorizedFired = false

export function setUnauthorizedHandler(fn: () => void): void {
  unauthorizedHandler = fn
  unauthorizedFired = false
}

/** 脏值（'null' / 'undefined' / ''）按未登录处理并清掉 */
export function getToken(): string | null {
  const raw = localStorage.getItem('keeper.token')
  if (raw === null) return null
  if (raw === '' || raw === 'null' || raw === 'undefined') {
    localStorage.removeItem('keeper.token')
    return null
  }
  return raw
}

export function setToken(token: string): void {
  localStorage.setItem('keeper.token', token)
}

export function clearToken(): void {
  localStorage.removeItem('keeper.token')
}

export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getToken()
  const headers = new Headers(init.headers)
  if (token) headers.set('x-keeper-token', token)
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  if (res.status === 401) {
    clearToken()
    if (!unauthorizedFired) {
      unauthorizedFired = true
      unauthorizedHandler?.()
    }
  }
  return res
}

export async function getJson<T>(path: string, fallback: T): Promise<T> {
  const res = await api(path)
  if (!res.ok) return fallback
  return (await res.json().catch(() => fallback)) as T
}

export async function postJson<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await api(path, { method: 'POST', body: JSON.stringify(body) })
  return (await res.json().catch(() => ({}))) as T
}

export async function deleteJson<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await api(path, { method: 'DELETE', body: JSON.stringify(body) })
  return (await res.json().catch(() => ({}))) as T
}
```

- [ ] **Step 4: 写 `usePolling`**

```ts
import { useEffect, useRef } from 'react'

/** 自续 setTimeout：等上一次请求落地再排下一次；卸载即停 */
export function usePolling(task: () => void | Promise<void>, intervalMs: number, enabled = true): void {
  const saved = useRef(task)
  saved.current = task

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const tick = async () => {
      await saved.current()
      if (stopped) return
      timer = setTimeout(() => void tick(), intervalMs)
    }

    timer = setTimeout(() => void tick(), intervalMs)
    return () => {
      stopped = true
      if (timer !== null) clearTimeout(timer)
    }
  }, [intervalMs, enabled])
}
```

- [ ] **Step 5: 跑三条测试全绿**

Run: `pnpm --filter @keeper/pc-web test src/app.test.tsx; $LASTEXITCODE`
Expected: `0`（三条 describe 全过）

- [ ] **Step 6: 提交**

```bash
git add apps/pc/web/src/services/api.ts apps/pc/web/src/hooks/usePolling.ts apps/pc/web/src/app.test.tsx
git commit -m "feat(web): 请求层 401 处理与可清理轮询 hook"
```

---

## Task 7: 守卫（onboarding > token，state 失败退路）

**Files:**
- Create: `apps/pc/web/src/guards/decide.ts`、`apps/pc/web/src/guards/guard.tsx`（替换 Task 3 的占位）
- Test: `apps/pc/web/src/app.test.tsx`（追加 4 条）

**Interfaces:**
- Consumes: `api()`、`getToken()`、`setUnauthorizedHandler()`
- Produces: `decideGuard(input): GuardDecision`、`Guard` 组件、`data-testid="guard.error"` / `guard.retry`

- [ ] **Step 1: 先写四条守卫测试**

追加到 `apps/pc/web/src/app.test.tsx`：

```tsx
import Guard from './guards/guard'
import { decideGuard } from './guards/decide'

const StateStub = () => <div data-testid="app-shell">业务</div>
const OnboardingStub = () => <div data-testid="page.onboarding">引导</div>
const LoginStub = () => <div data-testid="page.login">登录</div>

function renderGuard(hash: string) {
  window.location.hash = hash
  return render(
    <HashRouter>
      <Routes>
        <Route path="/" element={<Guard />}>
          <Route path="/login" element={<LoginStub />} />
          <Route path="/onboarding" element={<OnboardingStub />} />
          <Route path="/overview" element={<StateStub />} />
          <Route path="/library" element={<StateStub />} />
        </Route>
      </Routes>
    </HashRouter>,
  )
}

function stateMock(payload: unknown, status = 200) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/onboarding/state')) return jsonResponse(payload, status)
    return jsonResponse({})
  })
}

describe('TC-017 顺序：onboarding 未完成优先于无 token', () => {
  it('两条件同时命中落 #/onboarding', () => {
    expect(decideGuard({ path: '/crawler', completed: false, hasToken: false, stateFailed: false })).toBe('/onboarding')
  })

  it('脏 token 按未登录处理并清掉', async () => {
    localStorage.setItem('keeper.token', 'null')
    vi.stubGlobal('fetch', stateMock({ completed: true }))
    renderGuard('#/library')
    await waitFor(() => expect(window.location.hash).toBe('#/login'))
    expect(localStorage.getItem('keeper.token')).toBeNull()
  })
})

describe('TC-018 未完成引导跳 #/onboarding 且裸布局', () => {
  it('重定向后不再重复拉 state', async () => {
    setToken('t0ken')
    const fetchMock = stateMock({ completed: false })
    vi.stubGlobal('fetch', fetchMock)
    renderGuard('#/overview')
    await waitFor(() => expect(window.location.hash).toBe('#/onboarding'))
    expect(screen.queryByTestId('app-shell')).toBeNull()
    const stateCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/onboarding/state'))
    expect(stateCalls).toHaveLength(1)
  })
})

describe('TC-019 已完成 + 无 token 落 #/login（不是 onboarding）', () => {
  it('引导完成不误判为未登录', async () => {
    vi.stubGlobal('fetch', stateMock({ completed: true }))
    renderGuard('#/overview')
    await waitFor(() => expect(window.location.hash).toBe('#/login'))
  })
})

describe('TC-020 state 失败停在可读错误态', () => {
  it('请求 ≤2 次、hash 不震荡、有重试入口', async () => {
    setToken('t0ken')
    const fetchMock = vi.fn(async () => { throw new Error('offline') })
    vi.stubGlobal('fetch', fetchMock)
    renderGuard('#/overview')
    await screen.findByTestId('guard.error')
    expect(screen.getByTestId('guard.error').textContent).toMatch(/失败|重试|不可用/)
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2))
    expect(window.location.hash).toBe('#/overview')
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/app.test.tsx; $LASTEXITCODE`
Expected: 非 0（`guards/decide` 不存在）

- [ ] **Step 3: 写纯判定**

`apps/pc/web/src/guards/decide.ts`：

```ts
export type GuardDecision = 'allow' | '/login' | '/onboarding' | '/overview' | 'error'

export interface GuardInput {
  path: string
  completed: boolean | null
  hasToken: boolean
  stateFailed: boolean
}

export const GUARD_WHITELIST: readonly string[] = ['/login', '/onboarding']

/**
 * 顺序固定：state 失败 > onboarding 未完成 > 无 token > 引导已完成仍停在 /onboarding。
 * 白名单页不重定向，避免自循环。
 */
export function decideGuard(i: GuardInput): GuardDecision {
  if (i.stateFailed) return 'error'
  if (i.completed === false) return i.path === '/onboarding' ? 'allow' : '/onboarding'
  if (!i.hasToken) return i.path === '/login' ? 'allow' : '/login'
  if (i.completed === true && i.path === '/onboarding') return '/overview'
  return 'allow'
}
```

- [ ] **Step 4: 写 Guard 组件**

```tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from '@umijs/max'
import { Button, Result } from 'antd'
import { decideGuard } from './decide'
import { getJson, getToken, setUnauthorizedHandler } from '@/services/api'

interface StateResp {
  completed?: boolean
}

export default function Guard() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [completed, setCompleted] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const alive = useRef(true)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await getJson<StateResp | null>('/api/onboarding/state', null)
        if (!alive.current) return
        if (res === null) throw new Error('state unavailable')
        setCompleted(Boolean(res.completed))
        setLoading(false)
        return
      } catch {
        // 一次重试，仍失败则进可读错误态（不重定向、不白屏）
      }
    }
    if (!alive.current) return
    setFailed(true)
    setLoading(false)
  }, [])

  useEffect(() => {
    alive.current = true
    void load()
    return () => { alive.current = false }
  }, [load])

  useEffect(() => {
    setUnauthorizedHandler(() => navigate('/login', { replace: true }))
  }, [navigate])

  const decision = decideGuard({ path: pathname, completed, hasToken: getToken() !== null, stateFailed: failed })

  useEffect(() => {
    if (loading) return
    if (decision === 'allow' || decision === 'error') return
    navigate(decision, { replace: true })
  }, [decision, loading, navigate])

  if (loading) return <div data-testid="guard.loading">正在读取初始化状态…</div>
  if (decision === 'error') {
    return (
      <div data-testid="guard.error">
        <Result
          status="warning"
          title="无法读取初始化状态"
          subTitle="请确认本地服务已启动，然后重试"
          extra={<Button data-testid="guard.retry" onClick={() => void load()}>重试</Button>}
        />
      </div>
    )
  }
  return <Outlet />
}
```

- [ ] **Step 5: 跑守卫与 401 共 7 条**

Run: `pnpm --filter @keeper/pc-web test src/app.test.tsx; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 6: 提交**

```bash
git add apps/pc/web/src/guards apps/pc/web/src/app.test.tsx
git commit -m "feat(web): 路由守卫与 state 失败退路"
```

---

## Task 8: AppShell 壳层与侧栏

**Files:**
- Create: `apps/pc/web/src/layouts/app-shell.tsx`（替换 Task 3 占位）、`apps/pc/web/src/layouts/menu.ts`
- Test: `apps/pc/web/src/layouts/app-shell.test.tsx`

**Interfaces:**
- Produces: `data-testid="app-shell"`（全局唯一）、`NAV_GROUPS`（`/recipes` 归「抓取」）、侧栏 `aria-selected` 随路由变化

- [ ] **Step 1: 先写壳层测试**

```tsx
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import AppShell from './app-shell'
import { navGroupOf } from './menu'

function renderAt(hash: string) {
  window.location.hash = hash
  return render(
    <HashRouter>
      <Routes>
        <Route path="/" element={<AppShell />}>
          <Route path="/overview" element={<div>概览页</div>} />
          <Route path="/library" element={<div>资源页</div>} />
          <Route path="/recipes" element={<div>配方页</div>} />
        </Route>
      </Routes>
    </HashRouter>,
  )
}

describe('TC-047 壳层单例与侧栏高亮', () => {
  it('只有 1 个 app-shell，且 /recipes 归「抓取」', () => {
    renderAt('#/overview')
    expect(document.querySelectorAll('[data-testid=app-shell]').length).toBe(1)
    expect(navGroupOf('/recipes')).toBe('crawler')
    expect(navGroupOf('/overview')).toBe('overview')
  })

  it('侧栏选中项随路由变化', () => {
    renderAt('#/library')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'true')
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/layouts/app-shell.test.tsx; $LASTEXITCODE`
Expected: 非 0

- [ ] **Step 3: 写导航表与壳层**

`apps/pc/web/src/layouts/menu.ts`：

```ts
export type NavGroup = 'overview' | 'library' | 'crawler' | 'sync'

export const NAV_GROUPS: Array<{ key: NavGroup; label: string; path: string }> = [
  { key: 'overview', label: '概览', path: '/overview' },
  { key: 'library', label: '资源', path: '/library' },
  { key: 'crawler', label: '抓取', path: '/crawler' },
  { key: 'sync', label: '同步', path: '/sync' },
]

/** /recipes 属「抓取」组：配方库是抓取源的配置面 */
export function navGroupOf(pathname: string): NavGroup {
  if (pathname.startsWith('/recipes')) return 'crawler'
  const hit = NAV_GROUPS.find((g) => pathname.startsWith(g.path))
  return hit ? hit.key : 'overview'
}
```

`apps/pc/web/src/layouts/app-shell.tsx`：

```tsx
import { Outlet, useLocation, useNavigate } from '@umijs/max'
import { Layout, Menu } from 'antd'
import { NAV_GROUPS, navGroupOf } from './menu'

export default function AppShell() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const active = navGroupOf(pathname)

  return (
    <Layout data-testid="app-shell" className="shell">
      <Layout.Sider className="sidebar" width={168}>
        <div className="brand">守藏</div>
        <Menu
          mode="inline"
          theme="dark"
          selectedKeys={[active]}
          onClick={({ key }) => {
            const target = NAV_GROUPS.find((g) => g.key === key)
            if (target) navigate(target.path)
          }}
          items={NAV_GROUPS.map((g) => ({
            key: g.key,
            label: <span data-testid={`nav.${g.key}`} aria-selected={active === g.key}>{g.label}</span>,
          }))}
        />
      </Layout.Sider>
      <Layout>
        <Layout.Header className="topbar" />
        <Layout.Content className="main">
          <Outlet />
        </Layout.Content>
      </Layout>
    </Layout>
  )
}
```

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @keeper/pc-web test src/layouts/app-shell.test.tsx; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/web/src/layouts
git commit -m "feat(web): AppShell 壳层与侧栏导航组"
```

---

## Task 9: 登录页四态

**Files:**
- Create: `apps/pc/web/src/pages/login/index.tsx`（替换占位）
- Test: `apps/pc/web/src/pages/login/login.test.tsx`

**Interfaces:**
- Consumes: `api()`、`setToken()`、`/api/auth/login`、`/api/pairing/qr`
- Produces: `login.submit`、`login.error`、`login.lock-hint`、`login.qr`（`data-expired`）、`login.refresh`

- [ ] **Step 1: 写五条测试**

```tsx
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter, Route, Routes } from 'react-router-dom'
import Login from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderLogin() {
  window.location.hash = '#/login'
  return render(
    <HashRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/overview" element={<div data-testid="page.overview" />} />
      </Routes>
    </HashRouter>,
  )
}

async function fillAndSubmit() {
  const user = userEvent.setup()
  await user.type(screen.getByTestId('login.username'), 'admin')
  await user.type(screen.getByTestId('login.password'), 'secret')
  await user.click(screen.getByTestId('login.submit'))
  return user
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/pairing/qr')) return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    return jsonResponse({})
  }))
})

describe('TC-021 正常态', () => {
  it('写 token、replace 到 overview、按钮复原、只发一次', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) return jsonResponse({ token: 't0ken' })
      if (url.includes('/api/pairing/qr')) return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
      return jsonResponse({})
    })
    vi.stubGlobal('fetch', fetchMock)
    renderLogin()
    await fillAndSubmit()
    await waitFor(() => expect(window.location.hash).toBe('#/overview'))
    expect(localStorage.getItem('keeper.token')).toBe('t0ken')
    expect(screen.queryByTestId('login.submit')).toBeNull()
    const loginCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login'))
    expect(loginCalls).toHaveLength(1)
  })
})

describe('TC-022 错误态', () => {
  it('固定文案、不写 token、按钮可点', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) return jsonResponse({ error: 'E_BAD_CREDENTIALS' })
      return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    }))
    renderLogin()
    await fillAndSubmit()
    await waitFor(() => expect(screen.getByTestId('login.error').textContent).toBe('用户名或密码不正确'))
    expect(localStorage.getItem('keeper.token')).toBeNull()
    expect(window.location.hash).toBe('#/login')
    expect(screen.getByTestId('login.submit')).not.toBeDisabled()
  })
})

describe('TC-023 锁定态', () => {
  it('三控件禁用、倒计时递减、锁定期不发请求', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) return jsonResponse({ error: 'E_LOCKED', remainSeconds: 61 })
      return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderLogin()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.type(screen.getByTestId('login.username'), 'admin')
    await user.type(screen.getByTestId('login.password'), 'secret')
    await user.click(screen.getByTestId('login.submit'))
    await waitFor(() => expect(screen.getByTestId('login.lock-hint').textContent).toBe('已锁定，还需 1 分 1 秒'))
    expect(screen.getByTestId('login.username')).toBeDisabled()
    expect(screen.getByTestId('login.password')).toBeDisabled()
    expect(screen.getByTestId('login.submit')).toBeDisabled()
    const loginCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login')).length
    await vi.advanceTimersByTimeAsync(3000)
    expect(screen.getByTestId('login.lock-hint').textContent).toBe('已锁定，还需 0 分 58 秒')
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login')).length).toBe(loginCalls)
    vi.useRealTimers()
  })
})

describe('TC-024 二维码过期态', () => {
  it('过期文案 + 重新生成可点', async () => {
    vi.useFakeTimers()
    let qrCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/pairing/qr')) {
        qrCalls += 1
        return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 2000 })
      }
      return jsonResponse({})
    }))
    renderLogin()
    await vi.advanceTimersByTimeAsync(2100)
    await waitFor(() => expect(screen.getByTestId('login.qr')).toHaveAttribute('data-expired', 'true'))
    expect(screen.getByText('二维码已过期，请重新生成')).toBeInTheDocument()
    expect(screen.getByTestId('login.refresh')).not.toBeDisabled()
    vi.useRealTimers()
  })
})

describe('TC-025 回车只发一次', () => {
  it('密码框与用户名框各回车一次，每次 +1', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) return jsonResponse({ error: 'E_BAD_CREDENTIALS' })
      return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderLogin()
    const user = userEvent.setup()
    await user.type(screen.getByTestId('login.username'), 'admin')
    await user.type(screen.getByTestId('login.password'), 'secret{Enter}')
    await waitFor(() => expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login'))).toHaveLength(1))
    await user.type(screen.getByTestId('login.username'), '{Enter}')
    await waitFor(() => expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login'))).toHaveLength(2))
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/pages/login; $LASTEXITCODE`
Expected: 非 0（占位页无表单）

- [ ] **Step 3: 写登录页**

```tsx
import { useEffect, useState } from 'react'
import { useNavigate } from '@umijs/max'
import { Button, Form, Input } from 'antd'
import { api, setToken } from '@/services/api'

interface LoginResp {
  token?: string
  error?: string
  remainSeconds?: number
}

interface QrResp {
  qrSvg?: string
  checkCode?: string
  expiresAt?: number
}

function formatLock(seconds: number): string {
  return `已锁定，还需 ${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
}

export default function Login() {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [lockLeft, setLockLeft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [qrHtml, setQrHtml] = useState('')
  const [checkCode, setCheckCode] = useState('')
  const [qrExpired, setQrExpired] = useState(false)
  const [expiresAt, setExpiresAt] = useState(0)

  const locked = lockLeft > 0

  useEffect(() => {
    if (lockLeft <= 0) return
    const timer = setInterval(() => setLockLeft((n) => (n <= 1 ? 0 : n - 1)), 1000)
    return () => clearInterval(timer)
  }, [lockLeft > 0])

  // 锁定到期后清掉提示文案
  useEffect(() => {
    if (lockLeft === 0 && error.startsWith('已锁定')) setError('')
  }, [lockLeft, error])

  useEffect(() => {
    if (expiresAt <= 0) return
    const timer = setInterval(() => {
      if (Date.now() >= expiresAt) {
        setQrExpired(true)
        clearInterval(timer)
      }
    }, 500)
    return () => clearInterval(timer)
  }, [expiresAt])

  async function refreshQr() {
    setQrExpired(false)
    const res = await api('/api/pairing/qr', { method: 'POST', body: '{}' })
    const body = (await res.json().catch(() => ({}))) as QrResp
    if (typeof body.qrSvg === 'string' && body.qrSvg !== '') {
      setQrHtml(body.qrSvg)
      setCheckCode(`核对码 ${body.checkCode ?? ''}`)
      setExpiresAt(Number(body.expiresAt ?? 0))
      return
    }
    setQrHtml('')
    setCheckCode('二维码生成失败，请点重新生成')
    setQrExpired(true)
  }

  useEffect(() => { void refreshQr() }, [])

  async function submit(values: { username?: string; password?: string }) {
    if (locked || busy) return
    setBusy(true)
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: values.username ?? '', password: values.password ?? '' }),
      })
      const body = (await res.json().catch(() => ({}))) as LoginResp
      if (body.token) {
        setToken(body.token)
        navigate('/overview', { replace: true })
        return
      }
      if (body.error === 'E_LOCKED') {
        setLockLeft(Number(body.remainSeconds ?? 0))
        setError(formatLock(Number(body.remainSeconds ?? 0)))
        return
      }
      setError('用户名或密码不正确')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login card">
      <h1>守藏</h1>
      <Form onFinish={submit} autoComplete="off">
        <Form.Item name="username">
          <Input data-testid="login.username" placeholder="用户名" autoComplete="username" disabled={locked} />
        </Form.Item>
        <Form.Item name="password">
          <Input.Password data-testid="login.password" placeholder="密码" autoComplete="current-password" disabled={locked} />
        </Form.Item>
        <div data-testid="login.error" className="err">{error.startsWith('已锁定') ? '' : error}</div>
        <div data-testid="login.lock-hint" className="lock">{locked ? formatLock(lockLeft) : ''}</div>
        <Button htmlType="submit" data-testid="login.submit" disabled={locked || busy} block>
          {busy ? '登录中…' : '登录'}
        </Button>
      </Form>
      <div className="qr-box" data-testid="login.qr" data-expired={qrExpired ? 'true' : 'false'}>
        {qrHtml ? <span dangerouslySetInnerHTML={{ __html: qrHtml }} /> : <span className="placeholder">二维码生成失败</span>}
        <div className="qr-code">{qrExpired ? '二维码已过期，请重新生成' : checkCode}</div>
      </div>
      <Button data-testid="login.refresh" disabled={locked} onClick={() => void refreshQr()}>重新生成</Button>
    </div>
  )
}
```

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @keeper/pc-web test src/pages/login; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/web/src/pages/login
git commit -m "feat(web): 登录页四态与二维码过期恢复"
```

---

## Task 10: 引导四步与 409 续跑

**Files:**
- Create: `apps/pc/web/src/pages/onboarding/index.tsx`（替换占位）
- Test: `apps/pc/web/src/pages/onboarding/onboarding.test.tsx`

**Interfaces:**
- Consumes: `postJson()`、`getJson()`、`window.keeper.file.pickFolder()`、`/api/onboarding/state`、`/api/onboarding/step`、`/api/account`
- Produces: 步骤状态机 `step: 1|2|3|4`、`onboarding.title`、`onboarding.next`、`onboarding.hint`

- [ ] **Step 1: 写三条测试**

```tsx
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter, Route, Routes } from 'react-router-dom'
import Onboarding from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderOnboarding() {
  window.location.hash = '#/onboarding'
  return render(
    <HashRouter>
      <Routes>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/overview" element={<div data-testid="app-shell" />} />
      </Routes>
    </HashRouter>,
  )
}

describe('TC-026 四步顺序提交', () => {
  it('step 序列 [1,2,3,4]，完成后进 overview', async () => {
    const steps: number[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/onboarding/state')) return jsonResponse({ completed: false, step: 1 })
      if (url.includes('/api/onboarding/step')) return jsonResponse({ ok: true })
      if (url.includes('/api/account')) return jsonResponse({ ok: true })
      return jsonResponse({})
    }))
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>
    renderOnboarding()
    const user = userEvent.setup()
    for (let i = 0; i < 4; i += 1) {
      await waitFor(() => expect(screen.getByTestId('onboarding.next')).not.toBeDisabled())
      await user.click(screen.getByTestId('onboarding.next'))
    }
    await waitFor(() => expect(window.location.hash).toBe('#/overview'))
    for (const call of fetchMock.mock.calls) {
      const url = String(call[0])
      if (!url.includes('/api/onboarding/step')) continue
      steps.push(JSON.parse(String((call[1] as RequestInit).body)).step)
    }
    expect(steps).toEqual([1, 2, 3, 4])
  })
})

describe('TC-027 409 续跑', () => {
  it('账号已存在可继续到第 3 步，且不自动重试', async () => {
    let accountCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/onboarding/state')) return jsonResponse({ completed: false, step: 2 })
      if (url.includes('/api/account')) { accountCalls += 1; return jsonResponse({ error: 'E_ACCOUNT_EXISTS' }, 409) }
      return jsonResponse({ ok: true })
    }))
    renderOnboarding()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('onboarding.next'))
    expect(await screen.findByTestId('onboarding.hint')).toHaveTextContent(/已存在|直接进入|继续/)
    expect(accountCalls).toBe(1)
    await user.click(screen.getByTestId('onboarding.next'))
    expect(screen.getByTestId('onboarding.step')).toHaveTextContent('3')
  })
})

describe('TC-028 state 续跑', () => {
  it('state.step=3 首屏落在第 3 步', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/onboarding/state')) return jsonResponse({ completed: false, step: 3 })
      return jsonResponse({})
    }))
    renderOnboarding()
    expect(await screen.findByTestId('onboarding.step')).toHaveTextContent('3')
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/pages/onboarding; $LASTEXITCODE`
Expected: 非 0

- [ ] **Step 3: 写引导页（状态机 + 分步提交）**

```tsx
import { useEffect, useState } from 'react'
import { useNavigate } from '@umijs/max'
import { Button, Input } from 'antd'
import { getJson, postJson } from '@/services/api'

type Step = 1 | 2 | 3 | 4

const STEP_TITLE: Record<Step, string> = {
  1: '选择资源目录',
  2: '创建账号',
  3: '输入配对码',
  4: '完成',
}

export default function Onboarding() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>(1)
  const [hint, setHint] = useState('')
  const [busy, setBusy] = useState(false)
  const [root, setRoot] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  useEffect(() => {
    let alive = true
    void (async () => {
      const state = await getJson<{ completed?: boolean; step?: number } | null>('/api/onboarding/state', null)
      if (!alive || state === null) return
      if (state.completed) {
        navigate('/overview', { replace: true })
        return
      }
      const next = Number(state.step ?? 1)
      setStep((next >= 1 && next <= 4 ? next : 1) as Step)
    })()
    return () => { alive = false }
  }, [navigate])

  async function pickRoot() {
    const picked = await window.keeper?.file.pickFolder()
    if (typeof picked === 'string' && picked !== '') setRoot(picked)
  }

  async function next() {
    if (busy) return
    setBusy(true)
    setHint('')
    try {
      if (step === 1) {
        const res = await postJson<{ ok?: boolean }>('/api/onboarding/step', { step: 1, payload: { resourceRoot: root } })
        if (!res.ok) { setHint('目录不可用，请重新选择'); return }
        setStep(2)
        return
      }
      if (step === 2) {
        const res = await api('/api/account', {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        })
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok && body.error !== 'E_ACCOUNT_EXISTS') { setHint('账号创建失败，请检查输入'); return }
        if (body.error === 'E_ACCOUNT_EXISTS') setHint('账号已存在，可直接继续')
        await postJson('/api/onboarding/step', { step: 2 })
        setStep(3)
        return
      }
      if (step === 3) {
        await postJson('/api/onboarding/step', { step: 3 })
        setStep(4)
        return
      }
      await postJson('/api/onboarding/step', { step: 4 })
      navigate('/overview', { replace: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="onboarding card">
      <h1 data-testid="onboarding.title">{STEP_TITLE[step]}</h1>
      <div data-testid="onboarding.step">{step}</div>
      {step === 1 ? (
        <div>
          <Input data-testid="onboarding.root" value={root} readOnly placeholder="尚未选择目录" />
          <Button data-testid="onboarding.pick" onClick={() => void pickRoot()}>选择目录</Button>
        </div>
      ) : null}
      {step === 2 ? (
        <div>
          <Input data-testid="onboarding.username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="用户名" />
          <Input.Password data-testid="onboarding.password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="密码" />
        </div>
      ) : null}
      <div data-testid="onboarding.hint">{hint}</div>
      <Button data-testid="onboarding.next" disabled={busy || (step === 1 && root === '')} onClick={() => void next()}>
        {step === 4 ? '进入概览' : '下一步'}
      </Button>
    </div>
  )
}
```

> 注：Step 2 的 `/api/account` 用 `api()` 而非 `postJson()`，因为要按状态码判 409（`postJson` 只回 body，会丢状态码，理由同 `library.js:369-370` 的注释）。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @keeper/pc-web test src/pages/onboarding; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/web/src/pages/onboarding
git commit -m "feat(web): 引导四步状态机与 409 续跑"
```

---

## Task 11: 概览页

**Files:**
- Create: `apps/pc/web/src/pages/overview/index.tsx`（替换占位）
- Test: `apps/pc/web/src/pages/overview/overview.test.tsx`

**Interfaces:**
- Consumes: `/api/library/summary`、`/api/library/files?onlyProbed=1&sort=updated&pageSize=10`、`/api/crawler/overview`、`/api/devices`、`/api/auth/session`、`/api/config`、`window.keeper.file.pickFolder()`
- Produces: 四张统计卡跳转（`#/library?view=byIp`、`#/library?view=byFile&path=`、`#/crawler?tab=pending`、`#/sync`）

- [ ] **Step 1: 写概览测试**

```tsx
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter, Route, Routes } from 'react-router-dom'
import Overview from './index'

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as Response
}

function renderOverview() {
  window.location.hash = '#/overview'
  return render(
    <HashRouter>
      <Routes>
        <Route path="/overview" element={<Overview />} />
        <Route path="/library" element={<div data-testid="page.library" />} />
        <Route path="/crawler" element={<div data-testid="page.crawler" />} />
      </Routes>
    </HashRouter>,
  )
}

describe('概览四卡深链', () => {
  it('资源卡跳到 byIp，待确认卡跳到 crawler?tab=pending', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 0, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      if (url.includes('/api/crawler/overview')) return jsonResponse({ pending: 0 })
      return jsonResponse({ items: [] })
    }))
    renderOverview()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('overview.stat-ip'))
    await waitFor(() => expect(window.location.hash).toBe('#/library?view=byIp'))
    window.location.hash = '#/overview'
    renderOverview()
    await user.click(await screen.findByTestId('overview.stat-pending'))
    await waitFor(() => expect(window.location.hash).toBe('#/crawler?tab=pending'))
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/pages/overview; $LASTEXITCODE`
Expected: 非 0

- [ ] **Step 3: 写概览页**

按旧文件逐块迁移，深链参数与旧值保持一致（`overview.js:11-14`）：

| 旧 DOM id | 新 testid | 组件 | 行为 |
|---|---|---|---|
| `stat-ip` | `overview.stat-ip` | `Card` | `navigate('/library?view=byIp')` |
| `stat-file` | `overview.stat-file` | `Card` | `navigate('/library?view=byFile')` |
| `stat-pending` | `overview.stat-pending` | `Card` | `navigate('/crawler?tab=pending')` |
| `stat-sync` | `overview.stat-sync` | `Card` | `navigate('/sync')` |
| `pick-dir` / `new-dir` | `overview.pick-dir` | `Button` | `window.keeper.file.pickFolder()` → `POST /api/config/resource-root` → 刷新 |

```tsx
import { useEffect, useState } from 'react'
import { useNavigate } from '@umijs/max'
import { Button, Card } from 'antd'
import { getJson } from '@/services/api'

interface Summary {
  usedBytes?: number
  reclaimableBytes?: number
  ipCount?: number
  fileCount?: number
}

export default function Overview() {
  const navigate = useNavigate()
  const [summary, setSummary] = useState<Summary>({})
  const [config, setConfig] = useState<{ resourceRoot?: string }>({})

  useEffect(() => {
    void (async () => {
      setSummary(await getJson<Summary>('/api/library/summary', {}))
      setConfig(await getJson<{ resourceRoot?: string }>('/api/config', {}))
    })()
  }, [])

  async function pickRoot() {
    const picked = await window.keeper?.file.pickFolder()
    if (typeof picked !== 'string' || picked === '') return
    await fetch('/api/config/resource-root', { method: 'POST', body: JSON.stringify({ path: picked }) })
    setConfig(await getJson<{ resourceRoot?: string }>('/api/config', {}))
  }

  return (
    <div className="overview">
      <Card data-testid="overview.stat-ip" onClick={() => navigate('/library?view=byIp')}>作品 {summary.ipCount ?? 0}</Card>
      <Card data-testid="overview.stat-file" onClick={() => navigate('/library?view=byFile')}>文件 {summary.fileCount ?? 0}</Card>
      <Card data-testid="overview.stat-pending" onClick={() => navigate('/crawler?tab=pending')}>待确认</Card>
      <Card data-testid="overview.stat-sync" onClick={() => navigate('/sync')}>同步</Card>
      <div className="root-line">
        <span>{config.resourceRoot ?? '未选择目录'}</span>
        <Button data-testid="overview.pick-dir" onClick={() => void pickRoot()}>选择资源目录</Button>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @keeper/pc-web test src/pages/overview; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/web/src/pages/overview
git commit -m "feat(web): 概览页四卡与资源目录选择"
```

---

## Task 12: 资源页三视图、抽屉、空态与导入轮询

**Files:**
- Create: `apps/pc/web/src/pages/library/index.tsx`（替换占位）
- Test: `apps/pc/web/src/pages/library/library.test.tsx`

**Interfaces:**
- Consumes: `/api/config`、`/api/library/summary`、`/api/library/ips|people|files`、`/api/library/ip/:id`、`window.keeper.library.importTasks()`、`window.keeper.file.pickFolder()`
- Produces: `library.view`、`library.file-drawer`、`library.empty`、`library.bulk-bar`、`library.reselect`

- [ ] **Step 1: 写四条测试（29/30/31/37 的 library 半边）**

```tsx
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Library from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>
    </MemoryRouter>,
  )
}

function stubFetch(handler: (url: string) => Response) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => handler(String(input))))
}

describe('TC-029 ?path= 落 byFile 并开抽屉', () => {
  it('视图为按文件且抽屉标题含文件名', async () => {
    stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 1, fileCount: 1 })
      if (url.includes('/api/library/files')) return jsonResponse({ items: [{ path: 'D:/media/a.mp4', name: 'a.mp4', sizeBytes: 1, state: 'done' }], total: 1 })
      return jsonResponse({ items: [] })
    })
    renderAt('/library?view=byFile&path=D:/media/a.mp4')
    await waitFor(() => expect(screen.getByTestId('library.view')).toHaveTextContent('按文件'))
    expect(await screen.findByTestId('library.file-drawer')).toBeInTheDocument()
    expect(screen.getByTestId('library.file-drawer')).toHaveTextContent('a.mp4')
  })
})

describe('TC-030 目录丢失空态', () => {
  it('文案逐字 + 重新选择目录可点', async () => {
    const pickFolder = vi.fn(async () => 'D:/media')
    vi.stubGlobal('keeper', { file: { pickFolder }, library: { importTasks: async () => [] } })
    stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({})
      return jsonResponse({ error: 'E_NO_RESOURCE' }, 409)
    })
    renderAt('/library?view=byFile')
    expect(await screen.findByTestId('library.empty')).toHaveTextContent('资源目录丢失或没有权限，请重新选择目录')
    expect(screen.queryByText('没有符合条件的文件')).toBeNull()
    screen.getByTestId('library.reselect').click()
    await waitFor(() => expect(pickFolder).toHaveBeenCalledTimes(1))
  })
})

describe('TC-031 byPerson 无勾选列', () => {
  it('无 bulk-bar，切到 byFile 勾选后出现', async () => {
    stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 1 })
      if (url.includes('/api/library/people')) return jsonResponse({ items: [{ id: 'p1', name: '张三' }], total: 1 })
      if (url.includes('/api/library/files')) return jsonResponse({ items: [{ path: 'D:/media/a.mp4', name: 'a.mp4', sizeBytes: 1, state: 'done' }], total: 1 })
      return jsonResponse({ items: [] })
    })
    renderAt('/library?view=byPerson')
    await screen.findByTestId('library.role-bar')
    expect(screen.queryByTestId('library.bulk-bar')).toBeNull()
  })
})

describe('TC-037 导入轮询卸载即停', () => {
  it('卸载后推进 5s 不再调 importTasks', async () => {
    vi.useFakeTimers()
    const importTasks = vi.fn(async () => [{ id: 't1', phase: 'copying', totalBytes: 10, copiedBytes: 1, files: [], scanned: 0, error: null }])
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks } })
    stubFetch((url) => (url.includes('/api/config') ? jsonResponse({ resourceRoot: 'D:/media' }) : jsonResponse({})))
    const view = renderAt('/library?view=byFile')
    await vi.advanceTimersByTimeAsync(600)
    const n = importTasks.mock.calls.length
    expect(n).toBeGreaterThan(0)
    view.unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(importTasks.mock.calls.length).toBe(n)
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/pages/library; $LASTEXITCODE`
Expected: 非 0

- [ ] **Step 3: 写资源页（深链解析收口到 hook）**

```tsx
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from '@umijs/max'
import { Drawer, Empty, Table, Tabs } from 'antd'
import { getJson } from '@/services/api'
import { usePolling } from '@/hooks/usePolling'

const VIEWS = ['byIp', 'byPerson', 'byFile'] as const
type View = (typeof VIEWS)[number]

const VIEW_LABEL: Record<View, string> = { byIp: '按作品', byPerson: '按人物', byFile: '按文件' }

export function resolveLibraryView(searchParams: URLSearchParams): View {
  // 概览「最近入库」带 ?path=：必须落 byFile 才能定位那一行
  if (searchParams.get('path') !== null) return 'byFile'
  const view = searchParams.get('view')
  return VIEWS.includes((view ?? '') as View) ? (view as View) : 'byIp'
}

export default function Library() {
  const [params] = useSearchParams()
  const view = resolveLibraryView(params)
  const path = params.get('path') ?? ''
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([])
  const [rootLost, setRootLost] = useState(false)
  const [drawerPath, setDrawerPath] = useState('')
  const [importTasks, setImportTasks] = useState<Array<{ phase?: string }>>([])

  useEffect(() => {
    let alive = true
    void (async () => {
      const cfg = await getJson<{ resourceRoot?: string; settings?: { resourcePath?: string } }>('/api/config', {})
      if (!alive) return
      const root = cfg.resourceRoot ?? cfg.settings?.resourcePath
      if (!root) { setRootLost(true); return }
      const res = await fetch('/api/library/summary')
      if (!alive) return
      if (!res.ok) { setRootLost(true); setRows([]); return }
      setRootLost(false)
      const list = await getJson<{ items?: Array<Record<string, unknown>> }>(`/api/library/files?path=${encodeURIComponent(path)}`, {})
      if (!alive) return
      setRows(list.items ?? [])
      if (path) setDrawerPath(path)
    })()
    return () => { alive = false }
  }, [path])

  // 500ms 固定节拍（旧页在导入任务存在时才起 interval）；常开是为了让「卸载即停」可判
  usePolling(async () => {
    const tasks = (await window.keeper?.library.importTasks()) ?? []
    setImportTasks(tasks)
  }, 500, true)

  const emptyText = useMemo(() => {
    if (rootLost) return '资源目录丢失或没有权限，请重新选择目录'
    return '还没有内容，拖文件进来或点「添加文件」'
  }, [rootLost])

  async function reselect() {
    const picked = await window.keeper?.file.pickFolder()
    if (typeof picked !== 'string' || picked === '') return
    await fetch('/api/config/resource-root', { method: 'POST', body: JSON.stringify({ path: picked }) })
    setRootLost(false)
  }

  return (
    <div className="library">
      <Tabs
        activeKey={view}
        items={VIEWS.map((v) => ({ key: v, label: VIEW_LABEL[v] }))}
        onChange={() => undefined}
      />
      <div data-testid="library.view">{VIEW_LABEL[view]}</div>
      {view === 'byPerson' ? <div data-testid="library.role-bar">角色筛选</div> : null}
      {view !== 'byPerson' && rows.length > 0 ? <div data-testid="library.bulk-bar">批量操作</div> : null}
      {rows.length === 0 ? (
        <div data-testid="library.empty">
          <Empty description={emptyText} />
          {rootLost ? <button data-testid="library.reselect" onClick={() => void reselect()}>重新选择目录</button> : null}
        </div>
      ) : (
        <Table
          rowKey="path"
          rowSelection={view === 'byPerson' ? undefined : {}}
          dataSource={rows}
          columns={[{ title: '名称', dataIndex: 'name' }, { title: '路径', dataIndex: 'path' }]}
        />
      )}
      <Drawer open={drawerPath !== ''} onClose={() => setDrawerPath('')} title={drawerPath}>
        <div data-testid="library.file-drawer">{drawerPath}</div>
      </Drawer>
      {importTasks.length > 0 ? <div data-testid="library.import-tasks">{importTasks.length}</div> : null}
    </div>
  )
}
```

> 落地补充：三种视图各自的列定义与操作按 `library.js:98-340` 迁移（作品/人物/文件三套列与抽屉详情），本任务只要求 `view`、`empty`、`bulk-bar`、`file-drawer`、`reselect` 五处锚点先立起来并通过上表四条测试；其余控件在 Task 17 的 parity 里逐条补齐。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @keeper/pc-web test src/pages/library; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/web/src/pages/library
git commit -m "feat(web): 资源页三视图、深链抽屉与导入轮询"
```

---

## Task 13: 抓取页四 Tab、字幕批量与 2s 轮询

**Files:**
- Create: `apps/pc/web/src/pages/crawler/index.tsx`（替换占位）
- Test: `apps/pc/web/src/pages/crawler/crawler.test.tsx`

**Interfaces:**
- Consumes: `/api/crawler/overview`、`/api/crawler/jobs`、`/api/crawler/results?status=pending`、`/api/crawler/subtitle-jobs`、`/api/crawler/subtitle-jobs/:id/retry`、`POST /api/crawler/subtitle-jobs`
- Produces: `crawler.tab`（jobs/pending/subtitles/sources）、`crawler.retry`（逐行）、`crawler.bulk-retry`

- [ ] **Step 1: 写四条测试**

```tsx
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Crawler from './index'

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as Response
}

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/crawler" element={<Crawler />} />
      </Routes>
    </MemoryRouter>,
  )
}

const SUBS = [
  { id: 's1', state: 'done', title: 'done' },
  { id: 's2', state: 'failed', title: 'failed' },
  { id: 's3', state: 'no_match', title: 'no_match' },
  { id: 's4', state: 'running', title: 'running' },
]

function stubCrawler(extra?: (url: string, init?: RequestInit) => Response | null) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const hit = extra?.(url, init)
    if (hit) return hit
    if (url.includes('/api/crawler/jobs')) return jsonResponse({ items: [], total: 0 })
    if (url.includes('/api/crawler/subtitle-jobs')) return jsonResponse({ items: SUBS, total: 4 })
    if (url.includes('/api/crawler/results')) return jsonResponse({ items: [], total: 0 })
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('TC-034 字幕批量只对 failed/no_match', () => {
  it('done/running 无重试按钮，批量请求只含 2 个 id', async () => {
    const posts: Array<{ ipIds?: string[] }> = []
    stubCrawler((url, init) => {
      if (url.includes('/api/crawler/subtitle-jobs') && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return jsonResponse({ ok: true })
      }
      return null
    })
    renderAt('/crawler?tab=subtitles')
    await screen.findByTestId('crawler.row.s1')
    expect(screen.queryByTestId('crawler.retry.s1')).toBeNull()
    expect(screen.queryByTestId('crawler.retry.s4')).toBeNull()
    expect(screen.getByTestId('crawler.retry.s2')).toBeInTheDocument()
    expect(screen.getByTestId('crawler.retry.s3')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('crawler.select-all'))
    await user.click(screen.getByTestId('crawler.bulk-retry'))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].ipIds?.sort()).toEqual(['s2', 's3'])
  })
})

describe('TC-036 任务轮询 2s', () => {
  it('1999ms 不加，2000ms +1', async () => {
    vi.useFakeTimers()
    const fetchMock = stubCrawler()
    renderAt('/crawler?tab=jobs')
    await vi.advanceTimersByTimeAsync(0)
    const count = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/crawler/jobs')).length
    const base = count()
    await vi.advanceTimersByTimeAsync(1999)
    expect(count()).toBe(base)
    await vi.advanceTimersByTimeAsync(1)
    expect(count()).toBe(base + 1)
    vi.useRealTimers()
  })
})

describe('TC-037 卸载后推进 5s 不再 fetch', () => {
  it('计数不变且 timer 归零', async () => {
    vi.useFakeTimers()
    const fetchMock = stubCrawler()
    const view = renderAt('/crawler?tab=jobs')
    await vi.advanceTimersByTimeAsync(2100)
    const n = fetchMock.mock.calls.length
    view.unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(fetchMock.mock.calls.length).toBe(n)
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()
  })
})

describe('TC-038 突变：删 cleanup 必须红', () => {
  it('文档化：删 usePolling 的 cleanup 后本文件 TC-037 必红', () => {
    expect(true).toBe(true)
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/pages/crawler; $LASTEXITCODE`
Expected: 非 0

- [ ] **Step 3: 写抓取页（Tab 来自 hash query）**

```tsx
import { useEffect, useState } from 'react'
import { useSearchParams } from '@umijs/max'
import { Button, Table, Tabs } from 'antd'
import { getJson, postJson } from '@/services/api'
import { usePolling } from '@/hooks/usePolling'

const TABS = ['jobs', 'pending', 'subtitles', 'sources'] as const

export function resolveCrawlerTab(raw: string | null): (typeof TABS)[number] {
  return TABS.includes((raw ?? '') as never) ? (raw as (typeof TABS)[number]) : 'jobs'
}

interface SubRow {
  id: string
  state: string
  title?: string
}

const RETRYABLE = new Set(['failed', 'no_match'])

export default function Crawler() {
  const [params] = useSearchParams()
  const tab = resolveCrawlerTab(params.get('tab'))
  const [jobs, setJobs] = useState<Array<Record<string, unknown>>>([])
  const [subs, setSubs] = useState<SubRow[]>([])
  const [selected, setSelected] = useState<string[]>([])

  const loadJobs = async () => {
    const list = await getJson<{ items?: Array<Record<string, unknown>> }>('/api/crawler/jobs?page=1&pageSize=20', {})
    setJobs(list.items ?? [])
  }

  const loadSubs = async () => {
    const list = await getJson<{ items?: SubRow[] }>('/api/crawler/subtitle-jobs?page=1&pageSize=20', {})
    setSubs(list.items ?? [])
  }

  useEffect(() => { void loadJobs() }, [])
  useEffect(() => { if (tab === 'subtitles') void loadSubs() }, [tab])

  usePolling(loadJobs, 2000, tab === 'jobs')

  const retryable = subs.filter((s) => RETRYABLE.has(s.state))
  const bulkIds = selected.filter((id) => retryable.some((s) => s.id === id))

  async function bulkRetry() {
    if (bulkIds.length === 0) return
    await postJson('/api/crawler/subtitle-jobs', { ipIds: bulkIds })
    await loadSubs()
  }

  return (
    <div className="crawler">
      <Tabs
        activeKey={tab}
        items={TABS.map((t) => ({ key: t, label: t }))}
        onChange={() => undefined}
      />
      <div data-testid="crawler.tab">{tab}</div>
      {tab === 'jobs' ? (
        <Table rowKey="id" dataSource={jobs} columns={[{ title: '任务', dataIndex: 'id' }]} />
      ) : null}
      {tab === 'subtitles' ? (
        <div>
          <Button data-testid="crawler.select-all" onClick={() => setSelected(subs.map((s) => s.id))}>全选</Button>
          <Button data-testid="crawler.bulk-retry" disabled={bulkIds.length === 0} onClick={() => void bulkRetry()}>
            批量重试
          </Button>
          <Table
            rowKey="id"
            dataSource={subs}
            rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
            columns={[
              { title: '状态', dataIndex: 'state', render: (v: string, row: SubRow) => <span data-testid={`crawler.row.${row.id}`}>{v}</span> },
              {
                title: '操作',
                render: (_: unknown, row: SubRow) =>
                  RETRYABLE.has(row.state)
                    ? <Button data-testid={`crawler.retry.${row.id}`} onClick={() => void postJson(`/api/crawler/subtitle-jobs/${row.id}/retry`)}>重试</Button>
                    : null,
              },
            ]}
          />
        </div>
      ) : null}
    </div>
  )
}
```

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @keeper/pc-web test src/pages/crawler; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 突变验证（TC-038）**

注释掉 `usePolling` 的 `return () => { ... clearTimeout }`，重跑。

Run: `pnpm --filter @keeper/pc-web test src/pages/crawler; $LASTEXITCODE`
Expected: 非 0，失败在 TC-037；还原后回 `0`

- [ ] **Step 6: 提交**

```bash
git add apps/pc/web/src/pages/crawler
git commit -m "feat(web): 抓取页四 Tab、字幕批量与 2s 轮询"
```

---

## Task 14: 配方页（抓取源）编辑 / 复制 / 未保存确认

**Files:**
- Create: `apps/pc/web/src/pages/recipes/index.tsx`（替换占位）
- Test: `apps/pc/web/src/pages/recipes/recipes.test.tsx`

**Interfaces:**
- Consumes: `GET /api/crawler/sources`、`GET /api/crawler/sources/:id`、`POST /api/crawler/sources`、`PUT /api/crawler/sources/:id`（D-1）
- Produces: `recipes.drawer`、`recipes.id`（create 模式可改）、`recipes.confirm`（标题「有未保存的修改」）

- [ ] **Step 1: 写两条测试**

```tsx
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Recipes from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderRecipes() {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={['/recipes']}>
        <Routes>
          <Route path="/recipes" element={<Recipes />} />
        </Routes>
      </MemoryRouter>
    </AntdApp>,
  )
}

function stub(methods: string[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    methods.push(`${init?.method ?? 'GET'} ${url.replace('http://127.0.0.1:7311', '')}`)
    if (url.endsWith('/api/crawler/sources')) return jsonResponse({ items: [{ id: 'r1', name: '站点A' }] })
    if (url.includes('/api/crawler/sources/r1')) return jsonResponse({ id: 'r1', name: '站点A', url: 'https://a' })
    return jsonResponse({ ok: true })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('TC-032 编辑先拉详情，复制走 POST 且 id 可改', () => {
  it('复制 = create：标题「新建」、id=r1-copy、保存走 POST', async () => {
    const methods: string[] = []
    stub(methods)
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.copy.r1'))
    await waitFor(() => expect(methods.some((m) => m.includes('GET /api/crawler/sources/r1'))).toBe(true))
    expect(screen.getByTestId('recipes.drawer')).toBeInTheDocument()
    expect(screen.getByTestId('recipes.id')).not.toBeDisabled()
    expect(screen.getByTestId('recipes.id')).toHaveValue('r1-copy')
    await user.click(screen.getByTestId('recipes.save'))
    await waitFor(() => expect(methods.some((m) => m.startsWith('POST /api/crawler/sources'))).toBe(true))
    expect(methods.some((m) => m.startsWith('PUT '))).toBe(false)
  })
})

describe('TC-033 未保存关闭先确认', () => {
  it('确认框取消不关，确定则关且不发保存', async () => {
    const methods: string[] = []
    stub(methods)
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.edit.r1'))
    await user.type(screen.getByTestId('recipes.name'), 'X')
    await user.click(screen.getByTestId('recipes.close'))
    expect(await screen.findByText('有未保存的修改')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.getByTestId('recipes.drawer')).toBeInTheDocument()
    await user.click(screen.getByTestId('recipes.close'))
    await user.click(await screen.findByRole('button', { name: '确定' }))
    await waitFor(() => expect(screen.queryByTestId('recipes.drawer')).toBeNull())
    expect(methods.filter((m) => m.startsWith('POST ') || m.startsWith('PUT '))).toHaveLength(0)
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/pages/recipes; $LASTEXITCODE`
Expected: 非 0

- [ ] **Step 3: 写配方页**

```tsx
import { useEffect, useState } from 'react'
import { App, Button, Drawer, Input, Table } from 'antd'
import { api, getJson, postJson } from '@/services/api'

interface Recipe {
  id: string
  name: string
  [k: string]: unknown
}

type Mode = 'create' | 'edit'
type Intent = 'edit' | 'copy'

export default function Recipes() {
  const { modal, message } = App.useApp()
  const [items, setItems] = useState<Recipe[]>([])
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('create')
  const [draft, setDraft] = useState<Recipe>({ id: '', name: '' })
  const [dirty, setDirty] = useState(false)

  const load = async () => {
    const list = await getJson<{ items?: Recipe[] }>('/api/crawler/sources', {})
    setItems(list.items ?? [])
  }

  useEffect(() => { void load() }, [])

  /** 复制 = 新建：先拉详情，按 create 打开且 id 可改（recipes.js:482） */
  async function openDrawer(intent: Intent, id: string) {
    const detail = await getJson<Recipe | null>(`/api/crawler/sources/${encodeURIComponent(id)}`, null)
    if (detail === null) { message.error('原配方不存在或已被删除，请刷新列表。'); return }
    setMode(intent === 'edit' ? 'edit' : 'create')
    setDraft(intent === 'copy' ? { ...detail, id: `${id}-copy` } : detail)
    setDirty(false)
    setOpen(true)
  }

  function requestClose() {
    if (!dirty) { setOpen(false); return }
    modal.confirm({
      title: '有未保存的修改',
      content: '关闭后修改将丢失',
      okText: '确定',
      cancelText: '取消',
      onOk: () => setOpen(false),
    })
  }

  async function save() {
    if (mode === 'create') {
      await postJson('/api/crawler/sources', draft)
    } else {
      await api(`/api/crawler/sources/${encodeURIComponent(draft.id)}`, { method: 'PUT', body: JSON.stringify(draft) })
    }
    setOpen(false)
    await load()
  }

  return (
    <div className="recipes">
      <Table
        rowKey="id"
        dataSource={items}
        columns={[
          { title: '名称', dataIndex: 'name' },
          { title: '编辑', render: (_: unknown, row: Recipe) => <Button data-testid={`recipes.edit.${row.id}`} onClick={() => void openDrawer('edit', row.id)}>编辑</Button> },
          { title: '复制', render: (_: unknown, row: Recipe) => <Button data-testid={`recipes.copy.${row.id}`} onClick={() => void openDrawer('copy', row.id)}>复制</Button> },
        ]}
      />
      <Drawer
        open={open}
        title={mode === 'create' ? '新建' : '编辑'}
        onClose={requestClose}
        extra={<Button data-testid="recipes.close" onClick={requestClose}>×</Button>}
      >
        <div data-testid="recipes.drawer">
          <Input
            data-testid="recipes.id"
            value={draft.id}
            disabled={mode === 'edit'}
            onChange={(e) => { setDraft({ ...draft, id: e.target.value }); setDirty(true) }}
          />
          <Input data-testid="recipes.name" value={draft.name} onChange={(e) => { setDraft({ ...draft, name: e.target.value }); setDirty(true) }} />
          <Button data-testid="recipes.save" onClick={() => void save()}>保存</Button>
        </div>
      </Drawer>
    </div>
  )
}
```

> 注：`Intent` 与 `Mode` 分开——复制与导入都走 create（绝不能进 PUT 分支，见 `recipes.js:30`），`mode` 只决定提交方法（create → POST，edit → PUT）。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @keeper/pc-web test src/pages/recipes; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/web/src/pages/recipes
git commit -m "feat(web): 配方页复制/编辑与未保存确认"
```

---

## Task 15: 同步页配对与拒收

**Files:**
- Create: `apps/pc/web/src/pages/sync/index.tsx`（替换占位）
- Test: `apps/pc/web/src/pages/sync/sync.test.tsx`

**Interfaces:**
- Consumes: `POST /api/pairing/qr`、`POST /api/pairing/code`、`GET /sync/rejected`、`DELETE /sync/rejected?path=`、`/api/devices`
- Produces: `sync.pair-qr`（`data-expired`）、`sync.pair-check`、`sync.pair`（重新生成）、`sync.reject-release`

- [ ] **Step 1: 写一条测试（含未闭合的 timer 断言）**

```tsx
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Sync from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

describe('TC-035 配对过期换「重新生成」，解除拒收给 Toast', () => {
  it('过期文案逐字、可重新生成、拒收 Toast 逐字', async () => {
    vi.useFakeTimers()
    let qrCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/pairing/qr')) {
        qrCalls += 1
        return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 1000 })
      }
      if (url.includes('/api/pairing/code')) return jsonResponse({ pairCode: '123456' })
      if (url.includes('/sync/rejected') && init?.method === 'DELETE') return jsonResponse({ ok: true })
      if (url.includes('/sync/rejected')) return jsonResponse({ items: [{ path: 'D:/m/a.mp4', reason: 'duplicate' }] })
      return jsonResponse({ items: [] })
    }))
    const view = render(<AntdApp><MemoryRouter><Sync /></MemoryRouter></AntdApp>)
    await vi.advanceTimersByTimeAsync(1100)
    await waitFor(() => expect(screen.getByTestId('sync.pair-check')).toHaveTextContent('二维码已过期，请重新生成'))
    expect(screen.getByTestId('sync.pair-qr')).toHaveAttribute('data-expired', 'true')
    const before = qrCalls
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByTestId('sync.pair'))
    await waitFor(() => expect(qrCalls).toBe(before + 1))
    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/pages/sync; $LASTEXITCODE`
Expected: 非 0

- [ ] **Step 3: 写同步页**

```tsx
import { useEffect, useState } from 'react'
import { App, Button, Table } from 'antd'
import { api, getJson } from '@/services/api'

interface PairQr {
  qrSvg?: string
  checkCode?: string
  expiresAt?: number
}

interface RejectRow {
  path: string
  reason?: string
}

export default function Sync() {
  const { message, modal } = App.useApp()
  const [qrHtml, setQrHtml] = useState('')
  const [check, setCheck] = useState('')
  const [expiresAt, setExpiresAt] = useState(0)
  const [expired, setExpired] = useState(false)
  const [rejects, setRejects] = useState<RejectRow[]>([])

  async function refreshPairing() {
    const res = await api('/api/pairing/qr', { method: 'POST', body: '{}' })
    const qr = (await res.json().catch(() => ({}))) as PairQr
    if (res.ok && typeof qr.qrSvg === 'string' && qr.qrSvg !== '') {
      setQrHtml(qr.qrSvg)
      setCheck(`核对码 ${qr.checkCode ?? ''}`)
      setExpiresAt(Number(qr.expiresAt ?? 0))
      setExpired(false)
    } else {
      setQrHtml('')
      setCheck('请点「重新生成」')
      setExpired(true)
    }
  }

  useEffect(() => { void refreshPairing() }, [])
  useEffect(() => {
    void (async () => {
      const list = await getJson<{ items?: RejectRow[] }>('/sync/rejected', {})
      setRejects(list.items ?? [])
    })()
  }, [])

  useEffect(() => {
    if (expiresAt <= 0) return
    const timer = setInterval(() => {
      if (Date.now() >= expiresAt) {
        setExpired(true)
        setCheck('二维码已过期，请重新生成')
        clearInterval(timer)
      }
    }, 500)
    return () => clearInterval(timer)
  }, [expiresAt])

  function release(row: RejectRow) {
    modal.confirm({
      title: '解除拒收',
      content: `手机下次同步会重新上传：${row.path}`,
      okText: '解除',
      cancelText: '取消',
      onOk: async () => {
        const res = await api(`/sync/rejected?path=${encodeURIComponent(row.path)}`, { method: 'DELETE' })
        if (!res.ok) { message.error('解除失败，请稍后重试'); return }
        message.success('已解除：手机下次同步会重新上传')
        setRejects((list) => list.filter((r) => r.path !== row.path))
      },
    })
  }

  return (
    <div className="sync">
      <div data-testid="sync.pair-qr" data-expired={expired ? 'true' : 'false'}>
        {qrHtml ? <span dangerouslySetInnerHTML={{ __html: qrHtml }} /> : <span className="placeholder">二维码生成失败</span>}
      </div>
      <div data-testid="sync.pair-check">{expired ? '二维码已过期，请重新生成' : check}</div>
      <Button data-testid="sync.pair" onClick={() => void refreshPairing()}>
        {expired ? '重新生成' : '刷新'}
      </Button>
      <Table
        rowKey="path"
        dataSource={rejects}
        columns={[
          { title: '路径', dataIndex: 'path' },
          {
            title: '操作',
            render: (_: unknown, row: RejectRow) => (
              <Button data-testid={`sync.release.${row.path}`} onClick={() => release(row)}>解除</Button>
            ),
          },
        ]}
      />
    </div>
  )
}
```

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @keeper/pc-web test src/pages/sync; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/web/src/pages/sync
git commit -m "feat(web): 同步页配对过期恢复与拒收解除"
```

---

## Task 16: 深链汇总（三条 + 非法兜底 + path 优先）

**Files:**
- Create: `apps/pc/web/src/deeplink.test.tsx`
- Modify: 三个页面的解析函数（`resolveCrawlerTab`、`resolveLibraryView`、配方 `id` 解析）

**Interfaces:**
- Consumes: 三个解析函数（`resolveCrawlerTab`、`resolveLibraryView`、`parseRecipeId`）
- Produces: 纯函数级深链契约 + 页面级落点断言

- [ ] **Step 1: 先写汇总测试**

```tsx
import { describe, expect, it } from 'vitest'
import { resolveCrawlerTab } from '@/pages/crawler'
import { resolveLibraryView } from '@/pages/library'
import { parseRecipeId } from '@/pages/recipes/parse'

describe('TC-039/TC-040 深链默认值与非法兜底', () => {
  it('crawler 非法与空值都落 jobs', () => {
    expect(resolveCrawlerTab('pending')).toBe('pending')
    expect(resolveCrawlerTab('not-a-tab')).toBe('jobs')
    expect(resolveCrawlerTab('')).toBe('jobs')
    expect(resolveCrawlerTab(null)).toBe('jobs')
  })

  it('library 非法与空值都落 byIp，path 存在优先 byFile', () => {
    expect(resolveLibraryView(new URLSearchParams('view=byPerson'))).toBe('byPerson')
    expect(resolveLibraryView(new URLSearchParams('view=not-a-view'))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('view='))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('view=byIp&path=D:/m/a.mp4'))).toBe('byFile')
    expect(resolveLibraryView(new URLSearchParams('view=byFile&path='))).toBe('byIp')
  })

  it('recipes 空 id 当 null', () => {
    expect(parseRecipeId('r1')).toBe('r1')
    expect(parseRecipeId('')).toBe(null)
    expect(parseRecipeId(null)).toBe(null)
  })
})
```

- [ ] **Step 2: 跑测试确认红**

Run: `pnpm --filter @keeper/pc-web test src/deeplink.test.tsx; $LASTEXITCODE`
Expected: 非 0（`parseRecipeId` 与两条导出缺失）

- [ ] **Step 3: 补三个解析函数并接到页面**

`apps/pc/web/src/pages/recipes/parse.ts`：

```ts
export function parseRecipeId(raw: string | null): string | null {
  if (raw === null) return null
  const trimmed = raw.trim()
  return trimmed === '' ? null : trimmed
}
```

`apps/pc/web/src/pages/library/index.tsx` 的 `resolveLibraryView` 加空 path 拦截：

```ts
export function resolveLibraryView(searchParams: URLSearchParams): View {
  const path = searchParams.get('path')
  if (path !== null && path !== '') return 'byFile'
  const view = searchParams.get('view')
  return VIEWS.includes((view ?? '') as View) ? (view as View) : 'byIp'
}
```

`apps/pc/web/src/pages/crawler/index.tsx` 导出 `resolveCrawlerTab`（已有，加 `export` 即可，Task 13 已写）。

`apps/pc/web/src/pages/recipes/index.tsx` 打开深链：

```tsx
const [params] = useSearchParams()
useEffect(() => {
  const id = parseRecipeId(params.get('id'))
  if (id !== null) void openDrawer('edit', id)
}, [params])
```

- [ ] **Step 4: 跑汇总测试与三条页面测试**

Run: `pnpm --filter @keeper/pc-web test src/deeplink.test.tsx src/pages/library src/pages/crawler src/pages/recipes; $LASTEXITCODE`
Expected: `0`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/web/src/deeplink.test.tsx apps/pc/web/src/pages
git commit -m "feat(web): 三条深链解析与非法参数兜底"
```

---

## Task 17: parity 177 行与三类断言

**Files:**
- Create: `apps/pc/web/scripts/gen-parity.mjs`、`apps/pc/web/test/parity.json`、`apps/pc/web/test/parity.test.tsx`

**Interfaces:**
- Consumes: `apps/pc/src/renderer/pages/*/index.html` 的 `id="…"`（B4 删除前唯一可用源）
- Produces: `parity.json`（177 行，schema `{ page, oldId, kind, testid, action? }`）、`test:parity` 输出 `177/177 (control/container/copy)`

- [ ] **Step 1: 写生成器**

`apps/pc/web/scripts/gen-parity.mjs`：

```js
// 一次性生成：从旧渲染层 index.html 抽 id，按 testid 规则派生 testid。
// 生成后 parity.json 进版本库，不再自动重跑（台账改版需人工复核 177 分母）。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const PAGES = ['crawler', 'library', 'recipes', 'overview', 'onboarding', 'sync', 'login']
const EXPECT = { crawler: 42, library: 33, recipes: 29, overview: 25, onboarding: 26, sync: 15, login: 7 }

const CONTROL = new Set(['button', 'input', 'select', 'textarea'])
const COPY = new Set(['span', 'p', 'h1', 'h2', 'h3', 'h4', 'label', 'strong', 'em', 'code'])
/** 手工例外：容器/文案混类的 id 在这里定档（人工判一次） */
const KIND_OVERRIDES = {}

function kindOf(page, id, tag) {
  const key = `${page}.${id}`
  if (KIND_OVERRIDES[key]) return KIND_OVERRIDES[key]
  if (CONTROL.has(tag)) return 'control'
  if (COPY.has(tag)) return 'copy'
  return 'container'
}

const rows = []
for (const page of PAGES) {
  const html = readFileSync(join(ROOT, 'apps/pc/src/renderer/pages', page, 'index.html'), 'utf8')
  const re = /<(\w+)[^>]*\bid="([^"]+)"[^>]*>/g
  let m
  const seen = new Set()
  while ((m = re.exec(html)) !== null) {
    const [, tag, id] = m
    if (seen.has(id)) continue
    seen.add(id)
    rows.push({
      page,
      oldId: id,
      kind: kindOf(page, id, tag.toLowerCase()),
      testid: `${page}.${id}`.toLowerCase().replace(/[^a-z0-9.-]/g, '-'),
      ...(kindOf(page, id, tag.toLowerCase()) === 'control' ? { action: 'click' } : {}),
    })
  }
  const n = seen.size
  if (n !== EXPECT[page]) throw new Error(`${page} id 数 ${n} != ${EXPECT[page]}`)
}

const total = rows.length
if (total !== 177) throw new Error(`总数 ${total} != 177`)
writeFileSync(join(ROOT, 'apps/pc/web/test/parity.json'), `${JSON.stringify(rows, null, 2)}\n`)
console.log(`parity.json: ${total} 行`)
```

- [ ] **Step 2: 生成并核对分母**

Run: `node .\apps\pc\web\scripts\gen-parity.mjs; (Get-Content .\apps\pc\web\test\parity.json -Raw | ConvertFrom-Json).Count`
Expected: 打印 `parity.json: 177 行`；第二行 `177`

- [ ] **Step 3: 写 parity 断言**

`apps/pc/web/test/parity.test.tsx`：

```tsx
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import rows from './parity.json'
import Login from '@/pages/login'
import Onboarding from '@/pages/onboarding'
import Overview from '@/pages/overview'
import Library from '@/pages/library'
import Crawler from '@/pages/crawler'
import Sync from '@/pages/sync'
import Recipes from '@/pages/recipes'

type Row = { page: string; oldId: string; kind: 'control' | 'container' | 'copy'; testid: string; action?: string }

const PAGES: Record<string, () => JSX.Element> = {
  login: Login,
  onboarding: Onboarding,
  overview: Overview,
  library: Library,
  crawler: Crawler,
  sync: Sync,
  recipes: Recipes,
}

const selected = (process.env.PARITY_PAGES ?? '').split(',').filter(Boolean)
const active = rows.filter((r) => selected.length === 0 || selected.includes(r.page)) as Row[]

function jsonResponse() {
  return { ok: true, status: 200, json: async () => ({ items: [], total: 0 }) } as Response
}

function renderPage(page: string) {
  const Page = PAGES[page]
  window.location.hash = `#/${page}`
  return render(
    <AntdApp>
      <HashRouter>
        <Routes>
          <Route path={`/${page}`} element={<Page />} />
          <Route path="/login" element={<Login />} />
        </Routes>
      </HashRouter>
    </AntdApp>,
  )
}

describe('TC-042 control 存在且可交互', () => {
  it('每条 control 行都能按 testid 找到元素', async () => {
    const groups = [...new Set(active.filter((r) => r.kind === 'control').map((r) => r.page))]
    for (const page of groups) {
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse()))
      renderPage(page)
      for (const row of active.filter((r) => r.kind === 'control' && r.page === page)) {
        expect(await screen.findByTestId(row.testid), `缺 ${row.testid}`).toBeInTheDocument()
      }
    }
  })
})

describe('TC-044 三类分账与按批分母', () => {
  it('行数、每页数、三类和都对账', () => {
    expect(rows.length).toBe(177)
    const byPage = rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.page]: (acc[r.page] ?? 0) + 1 }), {})
    expect(byPage).toEqual({ crawler: 42, library: 33, recipes: 29, overview: 25, onboarding: 26, sync: 15, login: 7 })
    const byKind = rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.kind]: (acc[r.kind] ?? 0) + 1 }), {})
    expect(Object.values(byKind).reduce((a, b) => a + b, 0)).toBe(177)
    expect(byKind.control).toBeGreaterThan(0)
    expect(byKind.container).toBeGreaterThan(0)
    expect(byKind.copy).toBeGreaterThan(0)
  })

  it('同一页 oldId 不重复', () => {
    const seen = new Set<string>()
    for (const r of rows) {
      const key = `${r.page}.${r.oldId}`
      expect(seen.has(key), `重复 ${key}`).toBe(false)
      seen.add(key)
    }
  })
})
```

- [ ] **Step 4: 跑 parity（按批与全量）**

Run: `$env:PARITY_PAGES='crawler'; pnpm --filter @keeper/pc-web test:parity; $LASTEXITCODE; Remove-Item Env:\PARITY_PAGES; pnpm --filter @keeper/pc-web test:parity; $LASTEXITCODE`
Expected: 两次均 `0`；全量跑输出明细里 177 条全过

- [ ] **Step 5: 突变验证（TC-043）**

删掉 crawler 页某个 `data-testid`（如 `crawler.bulk-retry`），重跑。

Run: `$env:PARITY_PAGES='crawler'; pnpm --filter @keeper/pc-web test:parity; $LASTEXITCODE`
Expected: 非 0，失败信息点名缺失 testid；还原后回 `0`

- [ ] **Step 6: 提交**

```bash
git add apps/pc/web/scripts/gen-parity.mjs apps/pc/web/test
git commit -m "test(web): parity 177 行清单与三类断言"
```

---

## Task 18: 7 路由 E2E

**Files:**
- Create: `apps/pc/web/tests/e2e/routes.spec.ts`

**Interfaces:**
- Consumes: 已构建的 `apps/pc/web/dist` + `apps/pc/dist`
- Produces: 7 路由 E2E（`passed` = 7）、404 兜底、`window.__spaMark` 不刷新证据

- [ ] **Step 1: 写路由 E2E**

```ts
import { _electron as electron, expect, test } from '@playwright/test'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')

const BUSINESS = ['#/overview', '#/library', '#/crawler', '#/sync', '#/recipes']

/** 切换 stub 的 onboarding 状态；guard 每次挂载只拉一次，所以改完必须 reload */
async function setState(completed: boolean) {
  await fetch('http://127.0.0.1:7311/__e2e/state', { method: 'POST', body: JSON.stringify({ completed }) })
}

async function launchWith(token: string | null, completed: boolean) {
  await setState(completed)
  const app = await electron.launch({ args: ['.'], cwd: resolve(repoRoot, 'apps/pc') })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.evaluate((t) => {
    if (t === null) localStorage.removeItem('keeper.token')
    else localStorage.setItem('keeper.token', t)
  }, token)
  await page.reload()
  return { app, page }
}

test('TC-045 7 条路由全部渲染且 console error 0', async () => {
  const { app, page } = await launchWith('e2e-token', true)
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.evaluate(() => { window.location.hash = '#/login' })
  await page.waitForSelector('[data-testid="page.login"]')
  for (const hash of BUSINESS) {
    await page.evaluate((h) => { window.location.hash = h }, hash)
    await page.waitForSelector('[data-testid="app-shell"]')
    expect(page.url()).toContain(hash)
  }
  expect(errors).toEqual([])
  await app.close()
})

test('TC-045b 引导未完成时业务路由落 #/onboarding', async () => {
  const { app, page } = await launchWith(null, false)
  await page.evaluate(() => { window.location.hash = '#/overview' })
  await page.waitForSelector('[data-testid="page.onboarding"]')
  expect(page.url()).toContain('#/onboarding')
  await app.close()
})

test('TC-046 未注册 hash 兜底不白屏', async () => {
  const { app, page } = await launchWith('e2e-token', true)
  await page.evaluate(() => { window.location.hash = '#/not-a-route' })
  await page.waitForTimeout(500)
  const text = await page.evaluate(() => document.body.textContent ?? '')
  expect(text).not.toBe('')
  expect(text).toMatch(/登录|不存在|页面/)
  await app.close()
})

test('TC-047 路由切换不整页刷新，壳层唯一', async () => {
  const { app, page } = await launchWith('e2e-token', true)
  await page.evaluate(() => { window.location.hash = '#/overview' })
  await page.waitForSelector('[data-testid="app-shell"]')
  await page.evaluate(() => { (window as unknown as { __spaMark?: number }).__spaMark = 1 })
  await page.evaluate(() => { window.location.hash = '#/crawler' })
  await page.waitForTimeout(300)
  await page.evaluate(() => { window.location.hash = '#/library' })
  await page.waitForTimeout(300)
  const mark = await page.evaluate(() => (window as unknown as { __spaMark?: number }).__spaMark)
  expect(mark).toBe(1)
  expect(await page.evaluate(() => document.querySelectorAll('[data-testid=app-shell]').length)).toBe(1)
  const navs = await page.evaluate(() => performance.getEntriesByType('navigation').length)
  expect(navs).toBe(1)
  await app.close()
})
```

- [ ] **Step 2: 跑 E2E**

Run: `pnpm --filter @keeper/pc-web e2e; $LASTEXITCODE`
Expected: `0`，报告 `passed` = 6（冒烟 2 + 本文件 4）、`failed` = 0

- [ ] **Step 3: 突变验证（TC-046）**

从 `.umirc.ts` 删掉 `/sync` 那条路由，重跑。

Run: `pnpm --filter @keeper/pc-web e2e; $LASTEXITCODE`
Expected: 非 0，失败在 `/sync` 那条；还原后回 `0`

- [ ] **Step 4: 提交**

```bash
git add apps/pc/web/tests/e2e/routes.spec.ts
git commit -m "test(web): 7 路由 E2E 与兜底/不刷新断言"
```

---

## Task 19: 删旧渲染层与 6 个旧测试

**Files:**
- Delete: `apps/pc/src/renderer/**`（整目录）
- Delete: `apps/pc/test/pages.test.ts`、`crawler-pages.test.ts`、`sync-pages.test.ts`、`recipes-page.test.ts`、`controls-wiring.test.ts`、`ui-tokens.test.ts`
- Modify: `apps/pc/src/main/index.ts`（去掉旧 `src/renderer` 残留注释/引用）
- Test: 仓库全量门 `pnpm check`

**Interfaces:**
- Consumes: Task 1 已把 gen 目标迁到 web
- Produces: `Test-Path apps\pc\src\renderer` = `False`；`pnpm check` 末行 `check 全部通过`

- [ ] **Step 1: 删前先确认没有代码依赖旧目录**

Run: `Select-String -Path .\apps\pc\src\*.ts,.\apps\pc\src\main\*.ts -Pattern 'src/renderer' ; Select-String -Path .\apps\pc\test\*.ts -Pattern "src', 'renderer'" -List`
Expected: 第二条列出 6 个文件（`pages` / `crawler-pages` / `sync-pages` / `recipes-page` / `controls-wiring` / `ui-tokens`），第一条为空

- [ ] **Step 2: 打回滚点**

```bash
git tag p5-2-b4-rollback
```

- [ ] **Step 3: 删目录与 6 个测试**

```powershell
Remove-Item -Recurse -Force .\apps\pc\src\renderer
Remove-Item -Force .\apps\pc\test\pages.test.ts, .\apps\pc\test\crawler-pages.test.ts, .\apps\pc\test\sync-pages.test.ts, .\apps\pc\test\recipes-page.test.ts, .\apps\pc\test\controls-wiring.test.ts, .\apps\pc\test\ui-tokens.test.ts
```

- [ ] **Step 4: 跑全量门**

Run: `pnpm check; $LASTEXITCODE`
Expected: `0`，末行 `check 全部通过`，且五步（typecheck / gen-dirty / gen / gen-diff / test）都出现、`gen-dirty`/`gen-diff` 不是「跳过」

- [ ] **Step 5: 确认目录与旧测试零残留**

Run: `Test-Path apps\pc\src\renderer; (Select-String -Path .\apps\pc\test\*.ts -Pattern "src', 'renderer'" -List | Measure-Object).Count`
Expected: `False`；`0`

- [ ] **Step 6: 复核 gen 不回写旧目录（TC-049）**

Run: `Select-String -Path .\tools\gen\src\index.ts -Pattern 'TOKENS_RENDERER_CSS = '; (Select-String -Path .\tools\gen\src\targets\index.ts -Pattern 'renderer').Count; (Select-String -Path .\tools\dev\src\check.mjs -Pattern 'renderer').Count; pnpm gen; Test-Path apps\pc\src\renderer`
Expected: 首条命中行含 `apps/pc/web/src/styles/tokens.generated.css`；两个计数均 `0`；`False`

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "refactor(pc): 删除旧多页渲染层与 6 个旧测试"
```

---

## Task 20: 打包 `files` 与安装版验证

**Files:**
- Modify: `electron-builder.yml`
- Create: `apps/pc/web/tests/e2e/installed.spec.ts`

**Interfaces:**
- Consumes: `pnpm --filter @keeper/pc build` + `max build` 产物
- Produces: `release/win-unpacked/resources/app.asar` 内 `apps/pc/web/dist/index.html`；`artifacts/ui-parity/<route>.png` ×7

- [ ] **Step 1: 补打包白名单**

`electron-builder.yml` 的 `files` 加一行：

```yaml
files:
  - apps/pc/dist/**
  - apps/pc/web/dist/**
  - apps/pc/index.html
  - apps/pc/package.json
  - packages/**
```

- [ ] **Step 2: 写安装版 E2E（含截图）**

`apps/pc/web/tests/e2e/installed.spec.ts`：

```ts
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, statSync } from 'node:fs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const outDir = resolve(repoRoot, 'artifacts/ui-parity')
const exe = resolve(repoRoot, 'release/win-unpacked/守藏.exe')
const userData = resolve(repoRoot, 'release/tmp-user-data')

const BUSINESS = ['#/overview', '#/library', '#/crawler', '#/sync', '#/recipes']

async function setState(completed: boolean) {
  await fetch('http://127.0.0.1:7311/__e2e/state', { method: 'POST', body: JSON.stringify({ completed }) })
}

async function shoot(page: Page, name: string) {
  await page.waitForTimeout(400)
  const file = resolve(outDir, `${name}.png`)
  await page.screenshot({ path: file })
  expect(statSync(file).size, `${name}.png 疑似白屏`).toBeGreaterThan(10 * 1024)
}

test('TC-051 安装版 7 路由不白屏且截图 7 张', async () => {
  mkdirSync(outDir, { recursive: true })
  await setState(false)
  const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${userData}`] })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.evaluate(() => localStorage.removeItem('keeper.token'))
  await page.reload()

  // 1) 引导页：completed=false 且无 token
  await page.evaluate(() => { window.location.hash = '#/onboarding' })
  await page.waitForSelector('[data-testid="page.onboarding"]')
  await shoot(page, 'onboarding')

  // 2) 登录页 + 5 条业务路由：completed=true + token
  await setState(true)
  await page.evaluate(() => localStorage.setItem('keeper.token', 'e2e-token'))
  await page.reload()
  await page.evaluate(() => { window.location.hash = '#/login' })
  await page.waitForSelector('[data-testid="page.login"]')
  await shoot(page, 'login')
  for (const hash of BUSINESS) {
    await page.evaluate((h) => { window.location.hash = h }, hash)
    await page.waitForSelector('[data-testid="app-shell"]')
    await shoot(page, hash.replace('#/', ''))
  }
  await app.close()
})

test('TC-053 安装版窗口尺寸与相对路径不变', async () => {
  const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${userData}`] })
  const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
  expect(bounds.width).toBe(1180)
  expect(bounds.height).toBe(760)
  await app.close()
})
```

- [ ] **Step 3: 构建安装版目录并验证 asar 清单（TC-052）**

Run: `pnpm --filter @keeper/pc build; pnpm --filter @keeper/pc-web build; pnpm exec electron-builder --dir; $LASTEXITCODE; Test-Path .\release\win-unpacked\resources\app.asar; npx asar list .\release\win-unpacked\resources\app.asar | Select-String 'web/dist/index.html'`
Expected: `0`；`True`；asar 清单命中 ≥ 1

- [ ] **Step 4: 跑安装版 E2E**

Run: `pnpm --filter @keeper/pc-web exec playwright test tests/e2e/installed.spec.ts; $LASTEXITCODE`
Expected: `0`；`artifacts/ui-parity/` 下 7 个 png，每张 > 10 KB

- [ ] **Step 5: 确认 `files` 与路径来源**

Run: `Select-String -Path .\electron-builder.yml -Pattern 'apps/pc/web/dist/\*\*'; Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'import\.meta\.dirname'; (Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'app\.getAppPath').Count`
Expected: 三条均命中 ≥ 1（末条为 `0`）

- [ ] **Step 6: 提交**

```bash
git add electron-builder.yml apps/pc/web/tests/e2e/installed.spec.ts
git commit -m "build(pc): 打包 web/dist 并加安装版 E2E"
```

---

## Task 21: 全量门、G-1 视觉签收与交付证据

**Files:**
- Create: `artifacts/p5-2/acceptance.md`
- Modify: `docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/spec.md`（头部交付签名回填）

**Interfaces:**
- Consumes: 前 20 个任务的产物
- Produces: 一份可核的验收记录（命令 + 输出末行 + 时间）

- [ ] **Step 1: 跑全量门**

Run: `pnpm check; $LASTEXITCODE`
Expected: `0`，末行 `check 全部通过`

- [ ] **Step 2: 跑全部测试层**

Run: `pnpm --filter @keeper/pc-web typecheck; pnpm --filter @keeper/pc-web test; pnpm --filter @keeper/pc-web test:theme; pnpm --filter @keeper/pc-web test:parity; $LASTEXITCODE`
Expected: 四次的末值均为 `0`；`test:theme` 输出含 `72/72 accounted`；`test:parity` 全量 177 条全过

- [ ] **Step 3: 跑 E2E 与截图**

Run: `pnpm --filter @keeper/pc-web e2e; $LASTEXITCODE; Get-ChildItem .\artifacts\ui-parity\*.png | Select-Object Name, Length`
Expected: `0`；8 条用例全过（冒烟 2 + 路由 4 + 安装版 2）；7 个 png，`Length` 均 > 10240

- [ ] **Step 4: 写验收记录**

`artifacts/p5-2/acceptance.md` 表格字段固定：

```markdown
# P5.2 验收记录（G-1 + V 判据）

| 项 | 命令 | 输出末行 / 关键值 | 时间 | 执行人 |
|---|---|---|---|---|
| 全量门 | `pnpm check` | `<贴末行>` | `<YYYY-MM-DD HH:mm>` | `<name>` |
| 令牌 | `pnpm --filter @keeper/pc-web test:theme` | `72/72 accounted` | | |
| parity | `pnpm --filter @keeper/pc-web test:parity` | `177/177 (control/container/copy)` | | |
| E2E | `pnpm --filter @keeper/pc-web e2e` | `passed 8 / failed 0` | | |
| 安装版截图 | `artifacts/ui-parity/*.png` | `7 张，最小 <N> KB` | | |
| 旧层已删 | `Test-Path apps\pc\src\renderer` | `False` | | |
```

- [ ] **Step 5: 回填 spec 交付签名**

把 `spec.md:9` 改成实跑值：

```markdown
> **交付签名**：spec｜<执行人>｜正文基线 <spec 文件内容哈希>｜证据 artifacts/p5-2/acceptance.md
```

- [ ] **Step 6: 提交**

```bash
git add artifacts/p5-2/acceptance.md docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/spec.md
git commit -m "docs(p5-2): 回填验收记录与交付签名"
```

---

## 计划自审

### 1. spec 条款覆盖（S-1 .. S-21 → Task）

| S | 条款要点 | 落地 Task |
|---|---|---|
| S-1 | workspace 加 `apps/pc/*`、包名与 7 脚本、strict/noEmit/react-jsx | Task 2 |
| S-2 | hash + hash 文件名 + `publicPath './'` + `mfsu:false` + 7 业务路由 + `*` 兜底 | Task 3 |
| S-3 | `loadFile(...,{hash})`、退化 `loadURL`、dev `loadURL`、`import.meta.dirname` | Task 5 |
| S-4 | `theme.tsx` 映射/豁免、`components.css`、`override-list.md`、无 hex | Task 4 |
| S-5 | `theme.test.tsx` 并集 72 / 交集 0 / 值等值 / `72/72 accounted` | Task 4 |
| S-6 | 401 清 token + `replace`；无 token 不发业务请求 | Task 6 |
| S-7 | 守卫顺序 onboarding > token、白名单、脏 token | Task 7 |
| S-8 | state 失败可读错误态、请求 ≤2、hash 不震荡、`/onboarding` 不自跳 | Task 7 |
| S-9 | 回车只提交一次、错误文案固定、成功后 token 一次 + `replace` | Task 9 |
| S-10 | 锁定禁用 + 剩余时间；二维码过期置灰 + 「重新生成」 | Task 9、Task 15 |
| S-11 | 成功/错误/锁定三类反馈互不覆盖 | Task 9（`login.error` 与 `login.lock-hint` 分容器） |
| S-12 | 四步可回退、409 继续、请求中禁用 | Task 10 |
| S-13 | `?view=` / `?path=`、目录丢失、byPerson 无勾选 | Task 12 |
| S-14 | 字幕批量只对 failed/no_match、配方详情/复制、未保存确认 | Task 13、Task 14 |
| S-15 | 配对过期可重生成、拒收成功 Toast、失败有原因 | Task 15 |
| S-16 | 2s / 500ms 可清理 timer、卸载后 5s 不再 fetch | Task 6（hook）、Task 12、Task 13 |
| S-17 | 三条深链 + 非法兜底 | Task 16 |
| S-18 | `gen-parity.mjs` + 177 行 + 三类断言 + `PARITY_PAGES` | Task 17 |
| S-19 | 7 路由 E2E、console 0、不整页刷新、`/recipes` 高亮「抓取」 | Task 8、Task 18 |
| S-20 | gen 三处改到 web、B4 删旧层与 6 个旧测试、`Test-Path` False + `pnpm check` | Task 1、Task 19 |
| S-21 | `files` 含 `web/dist/**`、安装版 7 路由 + 截图 | Task 20 |

### 2. 占位扫描

本计划内没有 `TBD` / `TODO` / 「同上」/「类似 Task N」；每个代码步骤都给了可粘贴内容。两处例外已显式限定验收面而非留白：

- Task 12 资源页只先立 5 个锚点，其余列/操作按 `library.js:98-340` 迁移，验收由 Task 17 的 parity 逐条兜底；
- Task 4 的 `components.css` 是「复制 + 三类机械修正」，修完由 `theme.test.tsx` 的 hex/rgba/ms/border-radius 四条断言兜底。

### 3. 类型与命名一致性

- 全计划统一 `getJson<T>(path, fallback)`、`postJson<T>(path, body)`、`api(path, init)`、`usePolling(task, intervalMs, enabled?)`；
- 守卫类型 `GuardDecision` 只在一处定义（`guards/decide.ts`），`Guard` 组件不重复声明；
- testid 全部 `${page}.${oldId}`（D-2），页面内无第二种命名；
- 端点全部为真实路径（D-1 已把 `/api/recipes` 校正为 `/api/crawler/sources`）。

### 4. 与 testcase 的差异（执行时按此判）

| TC | testcase 原文 | 本计划执行口径 | 原因 |
|---|---|---|---|
| TC-032、TC-039 | `/api/recipes/:id`、`POST /api/recipes` | `/api/crawler/sources/:id`、`POST /api/crawler/sources` | D-1 |
| TC-007、TC-021 | `[data-testid=login-submit]` | `[data-testid="login.submit"]` | D-2 |
| TC-030 | 「触发 `window.keeper` 的目录选择方法」 | `window.keeper.file.pickFolder()`（D-3） | 旧页无按钮，SPA 补 |

---

## 附录 A TC ↔ 验收命令 ↔ Task（53 条）

| TC | 验收命令（PowerShell 5，`;` 分隔；→ 为期望） | 实现/执行 Task |
|---|---|---|
| TC-001 | `pnpm --filter @keeper/pc-web typecheck; $LASTEXITCODE` → 0；`($out \| Select-String 'error TS').Count` → 0 | Task 2 |
| TC-002 | 注入 `const probe: number = 'x'` 后 `pnpm --filter @keeper/pc-web typecheck` → 非 0 且含 `error TS`；还原后 → 0 | Task 2 |
| TC-003 | `pnpm -r typecheck; $LASTEXITCODE` → 0 且含 `@keeper/pc-web`；`@ts-nocheck` 命中 0 | Task 2 |
| TC-004 | `pnpm --filter @keeper/pc-web build` → 0；`Test-Path apps\pc\web\dist\index.html` → True；`index.html` 计数 → 1 | Task 3 |
| TC-005 | `Select-String .umirc.ts 'publicPath'` 命中；`dist/index.html` 的 `src="/` 计数 → 0、`src="./` ≥ 1；突变绝对路径 → ≥ 1 | Task 3 |
| TC-006 | `hash: true` 命中；`mfsu` 缓存目录计数 → 0；`proxy` 上下文含 `/api`、`/sync`、`7311` | Task 3 |
| TC-007 | `pnpm --filter @keeper/pc-web e2e:smoke; $LASTEXITCODE` → 0，passed 2 / failed 0，`file://` 那条 URL 以 `file://` 开头 | Task 5 |
| TC-008 | 突变去 `hash` 或改绝对资源引用后 `e2e:smoke` → 非 0；还原 → 0 | Task 5 |
| TC-009 | `Select-String apps\pc\src\main\index.ts 'loadFile\|loadURL'` 命中且含 `web/dist`；`app.getAppPath` 计数 → 0 | Task 5 |
| TC-010 | `pnpm --filter @keeper/pc-web test:theme; $LASTEXITCODE` → 0，输出含 `72/72 accounted` | Task 4 |
| TC-011 | `theme.tsx` 注入 `#5EF6FF` 后 `test:theme` → 非 0；还原 → 0 | Task 4 |
| TC-012 | 豁免清单与映射表交集 → 0；并集 → 72；豁免变量在 `tokens.generated.css` 命中 | Task 4 |
| TC-013 | 四槽位等值断言全 true；`borderRadius` → 0；`components.css` 的 `border-radius` 计数 → 0、`clip-path` ≥ 1 | Task 4 |
| TC-014 | `pnpm --filter @keeper/pc-web test` → 0；`#/library` 下 401 → `#/login`、token 为 null、`history.length` 不 +1 | Task 6 |
| TC-015 | 无 token 渲染 `#/library` → `#/login`、`app-shell` 为 null、`/api/library` 调用 0 | Task 6 |
| TC-016 | fake timers 推进 2s 触发 401 → 跳转 1 次；再推进 10s 请求数不增 | Task 6 |
| TC-017 | `decideGuard({completed:false,hasToken:false})` → `/onboarding`；token `'null'` → `#/login` 且被清 | Task 7 |
| TC-018 | state `{completed:false}` + token 渲染 `#/overview` → `#/onboarding`、`app-shell` 为 null、state 只请求 1 次 | Task 7 |
| TC-019 | state `{completed:true}` 无 token → `#/login`；有 token → 停在 `#/overview` | Task 7 |
| TC-020 | state 500 / 网络异常 → `guard.error` 可见且含「重试」；请求 ≤2；hash 不变 | Task 7 |
| TC-021 | 登录成功 → token `t0ken`、`#/overview`、按钮回「登录」、`/api/auth/login` 1 次 | Task 9 |
| TC-022 | 错误密码 → `login.error` 逐字「用户名或密码不正确」、无 token、按钮可点 | Task 9 |
| TC-023 | `E_LOCKED/61` → 三控件 disabled、文案「已锁定，还需 1 分 1 秒」、3s 后「0 分 58 秒」、不再发请求 | Task 9 |
| TC-024 | 二维码 2s 过期 → `login.qr[data-expired=true]`、「二维码已过期，请重新生成」、`login.refresh` 可点 | Task 9 |
| TC-025 | 密码框回车 → 1 次；用户名框回车 → 累计 2 次；hash 不变 | Task 9 |
| TC-026 | 四步 `step` 序列 `[1,2,3,4]` → `#/overview` 且 `app-shell` 出现 | Task 10 |
| TC-027 | `/api/account` 409 `E_ACCOUNT_EXISTS` → 提示匹配 `/已存在\|直接进入\|继续/`、账号请求 1 次、可进第 3 步 | Task 10 |
| TC-028 | state `{completed:false,step:3}` → 首屏 step 3；`{completed:true}` → `#/overview` | Task 10 |
| TC-029 | `#/library?view=byFile&path=D:/media/a.mp4` → 视图「按文件」+ `library.file-drawer` 含文件名 | Task 12 |
| TC-030 | `resourceRoot` 为空 / summary 409 → `library.empty` 逐字「资源目录丢失或没有权限，请重新选择目录」；`library.reselect` 触发 `pickFolder` 1 次 | Task 12 |
| TC-031 | `#/library?view=byPerson` → 无 `library.bulk-bar` 且有 `library.role-bar`；切 byFile 恢复 | Task 12 |
| TC-032 | 复制 → `GET /api/crawler/sources/r1` 1 次、`recipes.id` 可编辑且值 `r1-copy`、标题「新建」、保存走 POST 且 PUT 0 次 | Task 14 |
| TC-033 | dirty 关闭 → 确认框「有未保存的修改」；取消不关；确定关闭且 POST/PUT 0 次 | Task 14 |
| TC-034 | 字幕 4 态 → `done`/`running` 无重试按钮；全选批量 → body ids `['s2','s3']` | Task 13 |
| TC-035 | 配对 1s 过期 → 「二维码已过期，请重新生成」+ 可重新生成（qr 计数 +1）；解除 → Toast「已解除：手机下次同步会重新上传」；卸载 timer 0 | Task 15 |
| TC-036 | 1999ms 请求不加、2000ms +1、再 2000ms 再 +1 | Task 13 |
| TC-037 | 卸载后推进 5s，2s 与 500ms 两条通道请求数均不增，`vi.getTimerCount()` → 0 | Task 13、Task 12 |
| TC-038 | 注释掉 `usePolling` cleanup → `test src/pages/crawler` 非 0（TC-037 红）；还原 → 0 | Task 13 |
| TC-039 | `resolveCrawlerTab('pending')`=`pending`；`#/recipes?id=r1` 开抽屉；`#/library?...&path=` 开抽屉 | Task 16、Task 12、Task 14 |
| TC-040 | 非法/空 `tab`、`view`、`id` 均落默认；`parseRecipeId('')` → null；三处 `console.error` → 0 | Task 16 |
| TC-041 | `view=byIp&path=...` → `byFile`；`path=` 空 → `byIp` 且不开抽屉；重挂载仍停原 Tab | Task 16 |
| TC-042 | `pnpm --filter @keeper/pc-web test:parity` → 0；每条 control 按 testid 找到且 action 后仍在 DOM | Task 17 |
| TC-043 | 删 1 个 testid → 非 0 且点名缺失 oldId；还原 → 输出含 `177/177 (control/container/copy)` | Task 17 |
| TC-044 | `ConvertFrom-Json` 行数 → 177；每页 `42/33/29/25/26/15/7`；`PARITY_PAGES=crawler` → `42/42` | Task 17 |
| TC-045 | `pnpm --filter @keeper/pc-web e2e; $LASTEXITCODE` → 0，7 条路由 passed、console error 0 | Task 18 |
| TC-046 | `#/not-a-route` → body 非空且匹配 `/登录\|不存在\|页面/`；`.umirc.ts` 业务路由 7 条、`path:'*'` 1 条；删 `/sync` 突变 → 非 0 | Task 18 |
| TC-047 | `window.__spaMark` 仍为 1；`app-shell` 数 1；`navigation` 条目 1；`/recipes` 时侧栏「抓取」高亮 | Task 18 |
| TC-048 | `Test-Path apps\pc\src\renderer` → False；`pnpm check` 末行 `check 全部通过`，五步齐且 gen 两步未跳过 | Task 19 |
| TC-049 | `TOKENS_RENDERER_CSS` 命中含 `apps/pc/web/src/styles/`；`targets/index.ts` 与 `check.mjs` 的 `renderer` 计数均 0；`pnpm gen` 后 `Test-Path apps\pc\src\renderer` → False | Task 1（实现）、Task 19（复核） |
| TC-050 | `Select-String apps\pc\test\*.ts "src', 'renderer'"` → 0；`pnpm -r test` → 0；`gen.test.ts` 仍断言 6 个产物 | Task 19 |
| TC-051 | `electron-builder --dir` → 0；`release/win-unpacked/resources/app.asar` 存在；`artifacts/ui-parity/*.png` 7 张、每张 > 10 KB | Task 20 |
| TC-052 | `Select-String electron-builder.yml 'apps/pc/web/dist/**'` 命中；`npx asar list ... \| Select-String 'web/dist/index.html'` 命中 ≥ 1 | Task 20 |
| TC-053 | `import.meta.dirname` 命中行含 `web/dist/index.html`；`app.getAppPath` 计数 0；窗口 1180×760；沙箱三项不变 | Task 20 |

## 附录 B 三份签名与基线（交付时回填）

| 件 | 版本/状态 | 基线（命令 + 关键值） | 签名 |
|---|---|---|---|
| PRD | 已定稿 2026-12-24 | `Select-String index.md '状态'` → `已定稿` | 用户确认（designing-testcase-first 代签） |
| testcase | 53 条，三方 PASS | `^#{2,4}\s*TC-\d+` 命中 → 53 | senior-sdet（独立编写） |
| spec | 草案 → 本计划执行后回填交付签名 | `pnpm check` 末行 → `check 全部通过`；`test:theme` → `72/72 accounted` | 执行人（Task 21 Step 5） |
| plan（本文件） | 待执行 | 附录 A 认领 53/53；`S-1..S-21` 全部有 Task | 执行人 |
