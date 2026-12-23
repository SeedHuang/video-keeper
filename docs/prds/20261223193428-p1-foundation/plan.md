# P1 工程骨架与共享契约 — 实施计划（plan）

> **For agentic workers:** REQUIRED SUB-SKILL：用 `subagent-driven-development`（推荐）或 `executing-plans` 逐 Task 实施；步骤用 `- [ ]` 勾选跟踪。
> **设计档**：全量｜**N**：3
> **来源 spec**：`docs/prds/20261223193428-p1-foundation/spec.md`
> **来源 PRD**：`docs/prds/20261223193428-p1-foundation/index.md`
> **Testcase**：`docs/prds/20261223193428-p1-foundation/testcase.md`
> **状态**：草案｜**创建**：2026-12-23
> **交付签名**：plan｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

**Goal**：从空仓搭出「能起窗口、能起服务、能建空库、能跑检查」的最小骨架，把共享契约（错误码、设计令牌）钉死成生成物。

**Architecture**：pnpm monorepo；`packages/*` 只放可被两端消费的契约与编译配置，`tools/gen` 单向生成 TS 与 Kotlin 两侧产物，`apps/pc` 主进程内跑 Fastify 与 `node:sqlite`，渲染层只经 preload 白名单与主进程通信；Android 不进 workspace，只接收生成物。

**Tech Stack**：Node 24.22.2（内置 `node:test`、`node:sqlite`、TS 类型剥离）、pnpm 12.6.0、TypeScript 5.9.3、Fastify 5、Electron 44.4.5、electron-builder（只留配置）。

**Spec**：`docs/prds/20261223193428-p1-foundation/spec.md`

## Global Constraints

- 版本钉死：`electron` = `44.4.5`；`packageManager` = `pnpm@12.6.0`；`typescript` = `5.9.3`；不得写 `^` / `latest`。
- 本地库只用 `node:sqlite` 的 `DatabaseSync`；禁止引入 `better-sqlite3`、`node-gyp`、`electron-rebuild`。
- 数据根固定 `%USERPROFILE%\.video-keeper\`，允许 `KEEPER_DATA_DIR` 覆盖；四库 = `user.db`、`sync.db`、`library.db`、`crawler.db`，P1 不建业务表。
- 服务监听 `127.0.0.1`，开发端口 7311；端口冲突最多重试 3 次，最终失败必须非 0 退出，不得静默改端口。
- 日志落 `%USERPROFILE%\.video-keeper\logs\keeper-YYYYMMDD.log`，追加写；`token`/`secret`/`password`/`cookie`/`authorization` 的值一律脱敏为 `***`。
- 生成物只允许写在白名单 5 个路径内，首行必须是 `// 自动生成，勿手改（源：<源路径>）`；`pnpm gen` 必须幂等。
- preload 只暴露 `file` / `window` / `notify` 三组；非法入参、不存在的路径、未注册通道一律返回 `null`（通知类返回 `false`），不抛异常。
- 关窗收纳与真退出：`isQuitting` 未置位时关窗只 `hide()`；托盘「退出」是唯一真退出入口。
- 测试名必须包含 TC ID（如 `test('TC-B0-01 ...')`）；`pnpm -r test` 用 `node --test`。
- 提交粒度：每个 Task 一次提交，提交信息以 `test:` / `feat:` / `chore:` 开头；不夹带其它 Task 的改动。

## File Structure

| 路径 | 职责 |
|---|---|
| `pnpm-workspace.yaml` | workspace 清单（`apps/*`、`packages/*`、`tools/*`） |
| `package.json` | 根脚本 `check` / `gen` / `clean` / `dev`，钉 `packageManager` 与 `typescript` |
| `packages/tsconfig/base.json` | 共享编译选项，各包只 extends |
| `packages/protocol/src/errors.json` | 错误码唯一源（数据） |
| `packages/protocol/src/version.ts` | `PROTOCOL_VERSION` |
| `packages/protocol/src/generated/errors.generated.ts` | 生成物：TS 错误码枚举 |
| `packages/protocol/src/dto/manual.ts` | 手写 DTO 样例，用于验证不被生成器覆盖 |
| `packages/tokens/src/tokens.json` | 设计令牌唯一源 |
| `packages/tokens/src/generated/tokens.generated.{ts,css}` | 生成物：TS 常量与 CSS 变量 |
| `tools/gen/src/index.ts` | 生成器入口（`generate()`） |
| `tools/gen/src/targets/{errors,tokens}.ts` | 两个 target 的渲染逻辑 |
| `tools/gen/src/targets/index.ts` | 输出白名单与 target 注册表 |
| `tools/gen/src/write.ts` | 统一写文件（加头注释、尾换行、写前比对） |
| `tools/dev/src/check.mjs` | 门禁：typecheck → test → gen diff → 末行打印 |
| `tools/dev/src/clean.mjs` | 清构建产物，拒绝删被 git 跟踪的文件 |
| `apps/pc/src/main/db/paths.ts` | 数据根解析与可写校验 |
| `apps/pc/src/main/db/migrate.ts` | 四库建库与迁移（`user_version`） |
| `apps/pc/src/main/logging/{logger,redact}.ts` | 落盘日志与脱敏 |
| `apps/pc/src/main/server/{index,health}.ts` | Fastify 启停与 `/api/health` |
| `apps/pc/src/preload/index.ts` | `window.keeper` 三组白名单 |
| `apps/pc/src/main/window.ts` | 窗口创建、关窗拦截 |
| `apps/pc/src/main/tray.ts` | 托盘菜单、真退出 |
| `apps/pc/src/main/index.ts` | 主进程装配顺序 |
| `apps/android/app/src/main/java/com/keeper/core/{KeeperErrors,Tokens}.kt` | 生成物：Kotlin 侧（P1 不建 Gradle 工程） |
| `electron-builder.yml` | 只留配置，不参与 `check` |

---

### Task 1: 仓库骨架与统一脚本（B0）

**Files:**
- Create: `pnpm-workspace.yaml`、`package.json`、`.gitignore`
- Create: `packages/tsconfig/{package.json,base.json}`
- Create: `apps/crawler/{package.json,tsconfig.json,src/index.ts}`
- Create: `tools/dev/{package.json,src/check.mjs,src/clean.mjs}`
- Test: 无单测（本 Task 的验收是脚本行为，见步骤 6–8）

**Interfaces:**
- Produces: 根脚本 `check` / `gen` / `clean` / `dev`；`@keeper/tsconfig/base.json` 供后续所有包 extends；`check` 后续 Task 只往里加段，不改外层契约。

- [ ] **Step 1: 建 workspace 清单**

```yaml
# pnpm-workspace.yaml
packages:
  - 'apps/*'
  - 'packages/*'
  - 'tools/*'
```

- [ ] **Step 2: 建根 `package.json`**

```json
{
  "name": "video-keeper",
  "private": true,
  "packageManager": "pnpm@12.6.0",
  "engines": { "node": ">=24.0.0" },
  "scripts": {
    "check": "node tools/dev/src/check.mjs",
    "gen": "node tools/gen/src/index.ts",
    "clean": "node tools/dev/src/clean.mjs",
    "dev": "pnpm --filter @keeper/pc dev",
    "typecheck": "pnpm -r typecheck"
  },
  "devDependencies": {
    "typescript": "5.9.3",
    "@types/node": "24.10.1"
  }
}
```

- [ ] **Step 3: 建共享 tsconfig 包**

```json
// packages/tsconfig/base.json
{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "types": ["node"],
    "noEmit": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "verbatimModuleSyntax": true
  }
}
```

```json
// packages/tsconfig/package.json
{ "name": "@keeper/tsconfig", "version": "0.0.0", "private": true, "files": ["base.json"] }
```

- [ ] **Step 4: 建 `apps/crawler` 占位包（让 `pnpm -r typecheck` 有 7 个包可跑）**

```ts
// apps/crawler/src/index.ts
export const CRAWLER_ENTRY = 'crawler-entry'
```

```json
// apps/crawler/package.json
{
  "name": "@keeper/crawler",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": { "typecheck": "tsc -p tsconfig.json", "test": "node --test test" }
}
```

```json
// apps/crawler/tsconfig.json
{ "extends": "@keeper/tsconfig/base.json", "include": ["src"] }
```

- [ ] **Step 5: 写 `check.mjs`（本阶段只含 typecheck 段）**

```js
// tools/dev/src/check.mjs
import { spawnSync } from 'node:child_process'

const STEPS = [
  { name: 'typecheck', cmd: 'pnpm', args: ['-r', 'typecheck'] },
]

export function run(steps = STEPS) {
  for (const step of steps) {
    console.log(`[check] ${step.name} -> ${step.cmd} ${step.args.join(' ')}`)
    const r = spawnSync(step.cmd, step.args, { stdio: 'inherit', shell: process.platform === 'win32' })
    if (r.status !== 0) {
      console.error(`[check] ${step.name} 失败，退出码 ${r.status}`)
      return r.status ?? 1
    }
  }
  console.log('check 全部通过')
  return 0
}

process.exit(run())
```

- [ ] **Step 6: 写 `clean.mjs`（只删产物，拒删被跟踪文件）**

```js
// tools/dev/src/clean.mjs
import { execFileSync } from 'node:child_process'
import { rmSync, existsSync } from 'node:fs'

const TARGETS = ['dist', 'out', 'node_modules/.cache']
const tracked = new Set(
  execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').map(s => s.trim()).filter(Boolean),
)

let removed = 0
for (const t of TARGETS) {
  if (!existsSync(t)) continue
  if ([...tracked].some(f => f.startsWith(`${t}/`))) {
    console.error(`[clean] 跳过 ${t}：含被 git 跟踪的文件`)
    continue
  }
  rmSync(t, { recursive: true, force: true })
  removed += 1
}
console.log(`[clean] 已清理 ${removed} 个产物目录`)
```

- [ ] **Step 7: 跑类型检查与门禁**

Run: `pnpm install; pnpm -r typecheck; pnpm check`
Expected：三条命令 exit 0，`pnpm check` 末行 `check 全部通过`

- [ ] **Step 8: 验证门禁有判别力（写坏一处类型再回滚）**

在 `apps/crawler/src/index.ts` 末尾临时加 `const bad: number = 'x'` → `pnpm -r typecheck` 必须 exit ≠ 0 且 stderr 含 `TS2322`；确认后删掉该行。

- [ ] **Step 9: 提交**

```bash
git add pnpm-workspace.yaml package.json .gitignore packages/tsconfig apps/crawler tools/dev
git commit -m "chore(p1): workspace skeleton with check/gen/clean scripts"
```

---

### Task 2: `protocol` 包（错误码源 + 协议版本 + 手写 DTO 样例）

**Files:**
- Create: `packages/protocol/{package.json,tsconfig.json}`
- Create: `packages/protocol/src/errors.json`、`src/version.ts`、`src/index.ts`、`src/dto/manual.ts`
- Test: `packages/protocol/test/version.test.ts`

**Interfaces:**
- Produces: `PROTOCOL_VERSION: string`、`KeeperErrorCode`（由 Task 4 生成后从 `generated/errors.generated.ts` 再导出）、`ManualDto`（手写样例）。

- [ ] **Step 1: 写失败测试**

```ts
// packages/protocol/test/version.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { PROTOCOL_VERSION } from '../src/version.ts'

test('TC-B1-01 协议版本为正整数语义的字符串', () => {
  assert.match(PROTOCOL_VERSION, /^\d+\.\d+$/)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/protocol test`
Expected: FAIL，`Cannot find module '../src/version.ts'`

- [ ] **Step 3: 写源文件**

```ts
// packages/protocol/src/version.ts
export const PROTOCOL_VERSION = '1.0'
```

```json
// packages/protocol/src/errors.json
{
  "E_AUTH_REQUIRED": { "code": 1001, "message": "需要登录" },
  "E_AUTH_LOCKED": { "code": 1002, "message": "账号已锁定" },
  "E_SYNC_BUSY": { "code": 2001, "message": "同步忙" },
  "E_SYNC_REJECTED": { "code": 2002, "message": "文件被拒收" },
  "E_INTERNAL": { "code": 9000, "message": "内部错误" }
}
```

```ts
// packages/protocol/src/dto/manual.ts
// 手写 DTO：生成器不得触碰本文件
export interface ManualDto {
  deviceId: string
  name: string
}
```

- [ ] **Step 4: 写包配置**

```json
// packages/protocol/package.json
{
  "name": "@keeper/protocol",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": { "typecheck": "tsc -p tsconfig.json", "test": "node --test test" }
}
```

```json
// packages/protocol/tsconfig.json
{ "extends": "@keeper/tsconfig/base.json", "include": ["src", "test"] }
```

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter @keeper/protocol test`
Expected: PASS，1 个测试，名称含 `TC-B1-01`

- [ ] **Step 6: 提交**

```bash
git add packages/protocol
git commit -m "feat(p1): protocol package with error source and protocol version"
```

---

### Task 3: `tokens` 包（设计令牌唯一源）

**Files:**
- Create: `packages/tokens/{package.json,tsconfig.json}`
- Create: `packages/tokens/src/tokens.json`、`src/index.ts`
- Test: `packages/tokens/test/tokens.test.ts`

**Interfaces:**
- Produces: `tokens.json` 的键集合（`color.*`、`duration.*`、`radius.*`、`space.*`），Task 4 的生成器按此渲染两侧产物。

- [ ] **Step 1: 写失败测试**

```ts
// packages/tokens/test/tokens.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import tokens from '../src/tokens.json' with { type: 'json' }

test('TC-B1-02 令牌源含四组且键名用点号路径', () => {
  const keys = Object.keys(tokens)
  assert.ok(keys.length >= 8)
  assert.ok(keys.every(k => /^[a-z]+(\.[a-zA-Z0-9]+)+$/.test(k)))
  assert.ok(keys.some(k => k.startsWith('color.')))
  assert.ok(keys.some(k => k.startsWith('duration.')))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/tokens test`
Expected: FAIL，`Cannot find module '../src/tokens.json'`

- [ ] **Step 3: 写令牌源**

```json
// packages/tokens/src/tokens.json
{
  "color.bg.base": "#101014",
  "color.bg.panel": "#17171d",
  "color.text.primary": "#f2f2f5",
  "color.text.secondary": "#a0a0ab",
  "color.accent": "#5b8cff",
  "duration.fast": "120ms",
  "duration.normal": "200ms",
  "duration.slow": "240ms",
  "radius.card": "12px",
  "space.gap": "8px"
}
```

```ts
// packages/tokens/src/index.ts
export { default as tokens } from './tokens.json' with { type: 'json' }
```

```json
// packages/tokens/package.json
{
  "name": "@keeper/tokens",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": { "typecheck": "tsc -p tsconfig.json", "test": "node --test test" }
}
```

```json
// packages/tokens/tsconfig.json
{ "extends": "@keeper/tsconfig/base.json", "compilerOptions": { "resolveJsonModule": true }, "include": ["src", "test"] }
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter @keeper/tokens test`
Expected: PASS，1 个测试，名称含 `TC-B1-02`

- [ ] **Step 5: 提交**

```bash
git add packages/tokens
git commit -m "feat(p1): tokens package as the single visual source"
```

---

### Task 4: 生成器 `tools/gen`（两侧产物 + 幂等）

**Files:**
- Create: `tools/gen/{package.json,tsconfig.json}`
- Create: `tools/gen/src/index.ts`、`src/write.ts`、`src/targets/{index,errors,tokens}.ts`
- Create（生成物，由 `pnpm gen` 产出）：`packages/protocol/src/generated/errors.generated.ts`、`packages/tokens/src/generated/tokens.generated.{ts,css}`、`apps/android/app/src/main/java/com/keeper/core/{KeeperErrors,Tokens}.kt`
- Test: `tools/gen/test/gen.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `tokens.json` 键值形状；Task 2 的 `errors.json` 形状 `{ [name]: { code: number, message: string } }`。
- Produces: `generate(targets?: GenTarget[]): GenResult[]`；`GenTarget = 'errors' | 'tokens'`。

- [ ] **Step 1: 写失败测试（幂等 + 复原 + 两侧产物）**

```ts
// tools/gen/test/gen.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { generate } from '../src/index.ts'
import { OUTPUT_WHITELIST } from '../src/targets/index.ts'

test('TC-B1-01 TC-B1-02 生成五类产物且都在白名单内', () => {
  const results = generate()
  const outputs = results.flatMap(r => r.outputs)
  assert.equal(outputs.length, 5)
  for (const o of outputs) assert.ok(OUTPUT_WHITELIST.includes(o), `${o} 不在白名单`)
})

test('TC-B1-03 幂等：第二次执行无 changed', () => {
  generate()
  const second = generate()
  assert.ok(second.every(r => r.changed === false))
})

test('TC-B1-04 手改后重生成复原', () => {
  const target = 'packages/tokens/src/generated/tokens.generated.css'
  generate()
  const before = readFileSync(target, 'utf8')
  writeFileSync(target, '/* broken */')
  generate()
  assert.equal(readFileSync(target, 'utf8'), before)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/gen test`
Expected: FAIL，`Cannot find module '../src/index.ts'`

- [ ] **Step 3: 写白名单与写文件工具**

```ts
// tools/gen/src/targets/index.ts
export type GenTarget = 'errors' | 'tokens'

export const OUTPUT_WHITELIST = [
  'packages/protocol/src/generated/errors.generated.ts',
  'packages/tokens/src/generated/tokens.generated.ts',
  'packages/tokens/src/generated/tokens.generated.css',
  'apps/android/app/src/main/java/com/keeper/core/KeeperErrors.kt',
  'apps/android/app/src/main/java/com/keeper/core/Tokens.kt',
] as const

export function assertWhitelisted(path: string): void {
  if (!(OUTPUT_WHITELIST as readonly string[]).includes(path)) {
    throw new Error(`生成路径不在白名单：${path}`)
  }
}
```

```ts
// tools/gen/src/write.ts
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { assertWhitelisted } from './targets/index.ts'

export function writeGenerated(path: string, source: string, body: string): boolean {
  assertWhitelisted(path)
  const content = `// 自动生成，勿手改（源：${source}）\n${body.replace(/\s+$/, '')}\n`
  const old = existsSync(path) ? readFileSync(path, 'utf8') : null
  if (old === content) return false
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content, 'utf8')
  return true
}
```

- [ ] **Step 4: 写两个 target 与入口**

```ts
// tools/gen/src/targets/errors.ts
import { readFileSync } from 'node:fs'

const SRC = 'packages/protocol/src/errors.json'

export function renderErrorsTs(): string {
  const data = JSON.parse(readFileSync(SRC, 'utf8')) as Record<string, { code: number; message: string }>
  const entries = Object.entries(data)
  const lines = entries.map(([k, v]) => `  ${k}: { code: ${v.code}, message: '${v.message}' },`).join('\n')
  return `export const KeeperErrorCode = {\n${lines}\n} as const\nexport type KeeperErrorCode = typeof KeeperErrorCode[keyof typeof KeeperErrorCode]\n`
}

export function renderErrorsKt(): string {
  const data = JSON.parse(readFileSync(SRC, 'utf8')) as Record<string, { code: number; message: string }>
  const lines = Object.entries(data).map(([k, v]) => `    ${k}(${v.code}, "${v.message}")`).join(',\n')
  return `package com.keeper.core\n\nenum class KeeperErrors(val code: Int, val message: String) {\n${lines}\n}\n`
}
```

```ts
// tools/gen/src/targets/tokens.ts
import { readFileSync } from 'node:fs'

const SRC = 'packages/tokens/src/tokens.json'

export function renderTokensTs(): string {
  const data = JSON.parse(readFileSync(SRC, 'utf8')) as Record<string, string>
  const lines = Object.entries(data).map(([k, v]) => `  '${k}': '${v}',`).join('\n')
  return `export const tokens = {\n${lines}\n} as const\n`
}

export function renderTokensCss(): string {
  const data = JSON.parse(readFileSync(SRC, 'utf8')) as Record<string, string>
  const lines = Object.entries(data).map(([k, v]) => `  --${k.replaceAll('.', '-')}: ${v};`).join('\n')
  return `:root {\n${lines}\n}\n`
}

export function renderTokensKt(): string {
  const data = JSON.parse(readFileSync(SRC, 'utf8')) as Record<string, string>
  const lines = Object.entries(data).map(([k, v]) => `    val ${k.replaceAll('.', '_')} = "${v}"`).join('\n')
  return `package com.keeper.core\n\nobject Tokens {\n${lines}\n}\n`
}
```

```ts
// tools/gen/src/index.ts
import { renderErrorsTs, renderErrorsKt } from './targets/errors.ts'
import { renderTokensTs, renderTokensCss, renderTokensKt } from './targets/tokens.ts'
import { writeGenerated } from './write.ts'
import type { GenTarget } from './targets/index.ts'

export interface GenResult { target: GenTarget; outputs: string[]; changed: boolean }

const ERRORS_TS = 'packages/protocol/src/generated/errors.generated.ts'
const ERRORS_KT = 'apps/android/app/src/main/java/com/keeper/core/KeeperErrors.kt'
const TOKENS_TS = 'packages/tokens/src/generated/tokens.generated.ts'
const TOKENS_CSS = 'packages/tokens/src/generated/tokens.generated.css'
const TOKENS_KT = 'apps/android/app/src/main/java/com/keeper/core/Tokens.kt'

export function generate(targets: GenTarget[] = ['errors', 'tokens']): GenResult[] {
  const out: GenResult[] = []
  if (targets.includes('errors')) {
    const a = writeGenerated(ERRORS_TS, 'packages/protocol/src/errors.json', renderErrorsTs())
    const b = writeGenerated(ERRORS_KT, 'packages/protocol/src/errors.json', renderErrorsKt())
    out.push({ target: 'errors', outputs: [ERRORS_TS, ERRORS_KT], changed: a || b })
  }
  if (targets.includes('tokens')) {
    const a = writeGenerated(TOKENS_TS, 'packages/tokens/src/tokens.json', renderTokensTs())
    const b = writeGenerated(TOKENS_CSS, 'packages/tokens/src/tokens.json', renderTokensCss())
    const c = writeGenerated(TOKENS_KT, 'packages/tokens/src/tokens.json', renderTokensKt())
    out.push({ target: 'tokens', outputs: [TOKENS_TS, TOKENS_CSS, TOKENS_KT], changed: a || b || c })
  }
  return out
}

if (process.argv[1]?.endsWith('index.ts') && import.meta.url === `file://${process.argv[1].replaceAll('\\', '/')}`) {
  const results = generate()
  for (const r of results) console.log(`[gen] ${r.target} changed=${r.changed} outputs=${r.outputs.length}`)
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm install; pnpm --filter @keeper/gen test`
Expected: PASS，3 个测试，名称含 `TC-B1-01`…`TC-B1-04`

- [ ] **Step 6: 生成并检查幂等**

Run: `pnpm gen; git status --porcelain; pnpm gen; git status --porcelain`
Expected：第一次输出生成文件清单；第二次 `git status --porcelain` 与第一次相同（文件未被再次改写）

- [ ] **Step 7: 提交**

```bash
git add tools/gen packages/protocol/src/generated packages/tokens/src/generated apps/android
git commit -m "feat(p1): generator for errors and tokens on both TS and Kotlin sides"
```

---

### Task 5: 生成范围白名单收口 + `check` 第三段

**Files:**
- Modify: `tools/dev/src/check.mjs`
- Test: `tools/gen/test/scope.test.ts`

**Interfaces:**
- Consumes: Task 4 的 `generate()`、`OUTPUT_WHITELIST`。
- Produces: `check` 的第三段 `gen + git diff --exit-code`；白名单外的路径一律抛错。

- [ ] **Step 1: 写失败测试**

```ts
// tools/gen/test/scope.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { generate } from '../src/index.ts'
import { assertWhitelisted } from '../src/targets/index.ts'

test('TC-B1-07 TC-B1-08 手写 DTO 不被生成器覆盖', () => {
  const p = 'packages/protocol/src/dto/manual.ts'
  const before = readFileSync(p, 'utf8')
  generate()
  assert.equal(readFileSync(p, 'utf8'), before)
  assert.ok(!existsSync('packages/protocol/src/dto/generated'))
})

test('TC-B1-08 白名单外路径直接抛错', () => {
  assert.throws(() => assertWhitelisted('packages/protocol/src/dto/manual.ts'), /白名单/)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/gen test`
Expected: FAIL（`scope.test.ts` 报 `白名单` 未抛错或文件被改写）

- [ ] **Step 3: 给 `check.mjs` 加生成物两段与末行**

```js
// tools/dev/src/check.mjs（替换 STEPS）
const GENERATED_DIRS = [
  'packages/protocol/src/generated',
  'packages/tokens/src/generated',
  'apps/android/app/src/main/java/com/keeper/core',
]
const STEPS = [
  { name: 'typecheck', cmd: 'pnpm', args: ['-r', 'typecheck'] },
  { name: 'gen-dirty', cmd: 'git', args: ['diff', '--exit-code', '--', ...GENERATED_DIRS], needsTrackedGenerated: true },
  { name: 'gen', cmd: 'pnpm', args: ['gen'] },
  { name: 'gen-diff', cmd: 'git', args: ['diff', '--exit-code', '--', ...GENERATED_DIRS], needsTrackedGenerated: true },
  { name: 'test', cmd: 'pnpm', args: ['-r', 'test'] },
]
```

> 为什么先脏检再 gen：若只保留「gen 之后 diff」，手改生成物会被同一次 gen 复原，门禁永远绿；先脏检才能让「手改未重生成」变红。

- [ ] **Step 4: 跑测试与门禁**

Run: `pnpm --filter @keeper/gen test; pnpm check`
Expected：测试 PASS；`pnpm check` 四段依次通过，末行 `check 全部通过`

- [ ] **Step 5: 验证手改必红**

手工在 `packages/tokens/src/generated/tokens.generated.css` 加一行 `/* x */` → `pnpm check` 必须 exit ≠ 0 且 `gen-diff` 段报红；随后 `pnpm gen` 复原再跑一次 → exit 0。

- [ ] **Step 6: 提交**

```bash
git add tools/gen/test/scope.test.ts tools/dev/src/check.mjs
git commit -m "test(p1): guard generator scope and wire gen-diff into check"
```

---

### Task 6: 数据层（数据根 + 四库 + 迁移）

**Files:**
- Create: `apps/pc/{package.json,tsconfig.json}`
- Create: `apps/pc/src/main/db/paths.ts`、`apps/pc/src/main/db/migrate.ts`
- Test: `apps/pc/test/db.test.ts`

**Interfaces:**
- Produces: `resolveDataRoot(env): string`、`ensureDatabases(root): { created: string[]; skipped: string[] }`、`DB_FILES: readonly string[]`；`migrate.ts` 支持 `--root <path>` 直接跑。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/db.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DB_FILES, resolveDataRoot } from '../src/main/db/paths.ts'
import { ensureDatabases } from '../src/main/db/migrate.ts'

test('TC-B2-01 TC-B2-12 空目录首次启动建出四库', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  const r = ensureDatabases(root)
  assert.deepEqual(r.created.sort(), [...DB_FILES].sort())
  assert.equal(readdirSync(root).filter(f => f.endsWith('.db')).length, 4)
})

test('TC-B2-02 四库 user_version 可读且 >= 1', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  for (const f of DB_FILES) {
    const d = new DatabaseSync(join(root, f))
    const v = d.prepare('PRAGMA user_version').get() as { user_version: number }
    assert.ok(v.user_version >= 1)
    d.close()
  }
})

test('TC-B2-03 迁移可重复执行且表数不变', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  const count = () => {
    const d = new DatabaseSync(join(root, 'user.db'))
    const r = d.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get() as { n: number }
    d.close()
    return r.n
  }
  const before = count()
  ensureDatabases(root)
  assert.equal(count(), before)
})

test('TC-B2-11 数据根不可写时报错含路径', () => {
  assert.throws(() => ensureDatabases('Z:\\keeper-not-exists\\x'), /Z:\\/)
})

test('TC-B2-12 缺一个库时只补建该库', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  rmSync(join(root, 'sync.db'))
  const r = ensureDatabases(root)
  assert.deepEqual(r.created, ['sync.db'])
  assert.equal(r.skipped.length, 3)
})

test('TC-B2-08 库被独占占用时不静默成功', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  const holder = new DatabaseSync(join(root, 'library.db'))
  holder.exec('BEGIN EXCLUSIVE')
  try {
    assert.throws(() => ensureDatabases(root))
  } finally {
    holder.exec('ROLLBACK')
    holder.close()
  }
})

test('TC-B2-09 库只读时不静默成功', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-'))
  ensureDatabases(root)
  chmodSync(join(root, 'user.db'), 0o444)
  try {
    assert.throws(() => ensureDatabases(root), /迁移失败|打开库失败/)
  } finally {
    chmodSync(join(root, 'user.db'), 0o666)
  }
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected: FAIL，`Cannot find module '../src/main/db/paths.ts'`

- [ ] **Step 3: 写 `paths.ts`**

```ts
// apps/pc/src/main/db/paths.ts
import { homedir } from 'node:os'
import { join } from 'node:path'
import { accessSync, constants, mkdirSync, statSync } from 'node:fs'

export const DB_FILES = ['user.db', 'sync.db', 'library.db', 'crawler.db'] as const

export function resolveDataRoot(env: NodeJS.ProcessEnv = process.env): string {
  return env.KEEPER_DATA_DIR ?? join(homedir(), '.video-keeper')
}

export function ensureWritableDir(root: string): void {
  try {
    mkdirSync(root, { recursive: true })
    if (!statSync(root).isDirectory()) throw new Error('not a directory')
    accessSync(root, constants.W_OK)
  } catch (err) {
    throw new Error(`数据根不可写：${root}（${(err as Error).message}）`)
  }
}
```

- [ ] **Step 4: 写 `migrate.ts`**

```ts
// apps/pc/src/main/db/migrate.ts
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { DB_FILES, resolveDataRoot, ensureWritableDir } from './paths.ts'

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO meta (key, value) VALUES ('schemaVersion', '1');
`

export function ensureDatabases(root: string): { created: string[]; skipped: string[] } {
  ensureWritableDir(root)
  const created: string[] = []
  const skipped: string[] = []
  for (const file of DB_FILES) {
    const p = join(root, file)
    const isNew = !existsSync(p)
    let db: DatabaseSync
    try {
      db = new DatabaseSync(p)
    } catch (err) {
      throw new Error(`打开库失败：${p}（${(err as Error).message}）`)
    }
    try {
      db.exec('PRAGMA journal_mode = WAL;')
      const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
      if (row.user_version < 1) {
        db.exec('BEGIN')
        try {
          db.exec(SCHEMA_V1)
          db.exec('PRAGMA user_version = 1')
          db.exec('COMMIT')
        } catch (err) {
          db.exec('ROLLBACK')
          throw new Error(`迁移失败：${p}（${(err as Error).message}）`)
        }
      }
    } finally {
      db.close()
    }
    if (isNew) created.push(file)
    else skipped.push(file)
  }
  return { created, skipped }
}

if (process.argv[1]?.endsWith('migrate.ts')) {
  const i = process.argv.indexOf('--root')
  const root = i >= 0 ? process.argv[i + 1] : resolveDataRoot()
  const r = ensureDatabases(root)
  console.log(`[db] root=${root} created=${r.created.join(',') || '-'} skipped=${r.skipped.length}`)
}
```

- [ ] **Step 5: 写包配置**

```json
// apps/pc/package.json
{
  "name": "@keeper/pc",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "src/main/index.ts",
  "scripts": {
    "dev": "electron .",
    "typecheck": "tsc -p tsconfig.json",
    "test": "node --test"
  }
}
```

```json
// apps/pc/tsconfig.json
{ "extends": "@keeper/tsconfig/base.json", "include": ["src", "test"] }
```

- [ ] **Step 6: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected: PASS，7 个测试，名称含 `TC-B2-01`、`TC-B2-02`、`TC-B2-03`、`TC-B2-08`、`TC-B2-09`、`TC-B2-11`、`TC-B2-12`

- [ ] **Step 7: 真跑一次四库**

Run: `node apps/pc/src/main/db/migrate.ts --root "$env:TEMP\keeper-manual"; Get-ChildItem "$env:TEMP\keeper-manual\*.db" | Measure-Object | % Count`
Expected：`created=user.db,sync.db,library.db,crawler.db`；计数 `4`

- [ ] **Step 8: 提交**

```bash
git add apps/pc
git commit -m "feat(p1): data root resolution and four-database migration"
```

---

### Task 7: 日志与脱敏

**Files:**
- Create: `apps/pc/src/main/logging/{logger.ts,redact.ts}`
- Test: `apps/pc/test/logging.test.ts`

**Interfaces:**
- Consumes: Task 6 的 `resolveDataRoot`。
- Produces: `createLogger(opts: { root: string }): { info(msg, ctx?): void; error(msg, ctx?): void }`、`redact(value: unknown): unknown`。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/logging.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLogger } from '../src/main/logging/logger.ts'
import { redact } from '../src/main/logging/redact.ts'

test('TC-B2-05 日志落盘且目录内至少一个文件', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-log-'))
  createLogger({ root }).info('hello')
  const files = readdirSync(join(root, 'logs'))
  assert.ok(files.length >= 1)
  assert.match(files[0], /^keeper-\d{8}\.log$/)
})

test('TC-B2-06 明文 token 不落盘', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-log-'))
  createLogger({ root }).info('login token=SECRET123 done')
  const text = readFileSync(join(root, 'logs', readdirSync(join(root, 'logs'))[0]), 'utf8')
  assert.ok(!text.includes('SECRET123'))
})

test('TC-B2-07 结构化上下文的敏感键被替换', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-log-'))
  createLogger({ root }).info('ctx', { token: 'SECRET456', nested: { password: 'p@ss' } })
  const text = readFileSync(join(root, 'logs', readdirSync(join(root, 'logs'))[0]), 'utf8')
  assert.ok(!text.includes('SECRET456'))
  assert.ok(!text.includes('p@ss'))
  assert.ok(text.includes('***'))
  assert.equal((redact({ authorization: 'Bearer x' }) as Record<string, unknown>).authorization, '***')
})

test('TC-B2-13 跨启动追加而非覆盖', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-log-'))
  createLogger({ root }).info('first')
  createLogger({ root }).info('second')
  const text = readFileSync(join(root, 'logs', readdirSync(join(root, 'logs'))[0]), 'utf8')
  assert.ok(text.includes('first') && text.includes('second'))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected: FAIL，`Cannot find module '../src/main/logging/logger.ts'`

- [ ] **Step 3: 写 `redact.ts`**

```ts
// apps/pc/src/main/logging/redact.ts
const SENSITIVE = /^(token|secret|password|cookie|authorization)$/i
const INLINE = /\b(token|secret|password|cookie|authorization)=([^\s&"']+)/gi

export function redact(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(INLINE, (_m, k) => `${k}=***`)
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE.test(k) ? '***' : redact(v)
    }
    return out
  }
  if (value instanceof Error) return { name: value.name, message: redact(value.message) }
  return value
}
```

- [ ] **Step 4: 写 `logger.ts`**

```ts
// apps/pc/src/main/logging/logger.ts
import { mkdirSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { redact } from './redact.ts'

function dayStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}

export function createLogger(opts: { root: string }) {
  const dir = join(opts.root, 'logs')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `keeper-${dayStamp()}.log`)
  const write = (level: string, msg: string, ctx?: unknown) => {
    const safeMsg = redact(msg) as string
    const safeCtx = ctx === undefined ? '' : ` ${JSON.stringify(redact(ctx))}`
    appendFileSync(file, `${new Date().toISOString()} ${level} ${safeMsg}${safeCtx}\n`, { encoding: 'utf8', flag: 'a' })
  }
  return {
    info: (msg: string, ctx?: unknown) => write('INFO', msg, ctx),
    error: (msg: string, ctx?: unknown) => write('ERROR', msg, ctx),
    file,
  }
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected: PASS，日志相关 5 个测试全绿

- [ ] **Step 6: 提交**

```bash
git add apps/pc/src/main/logging apps/pc/test/logging.test.ts
git commit -m "feat(p1): file logger with redaction"
```

---

### Task 8: Fastify 与 `/api/health`

**Files:**
- Create: `apps/pc/src/main/server/{index.ts,health.ts}`
- Modify: `apps/pc/package.json`（加 `fastify` 依赖，钉 `5.6.1`）
- Test: `apps/pc/test/server.test.ts`

**Interfaces:**
- Consumes: Task 7 的 `createLogger`。
- Produces: `startServer(opts: { port: number; retries: number; logger?: ReturnType<typeof createLogger> }): Promise<{ port: number; close(): Promise<void> }>`。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/server.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from '../src/main/server/index.ts'

test('TC-B2-04 TC-B2-14 health 返回 ok 且无敏感字段', async () => {
  const s = await startServer({ port: 0, retries: 0 })
  const res = await fetch(`http://127.0.0.1:${s.port}/api/health`)
  const body = await res.json() as Record<string, unknown>
  assert.deepEqual(body, { ok: true })
  await s.close()
})

test('TC-B2-10 端口被占时重试后仍失败则抛错', async () => {
  const first = await startServer({ port: 0, retries: 0 })
  await assert.rejects(() => startServer({ port: first.port, retries: 2 }), /EADDRINUSE|端口/)
  await first.close()
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected: FAIL，`Cannot find module '../src/main/server/index.ts'`

- [ ] **Step 3: 写 health 路由与启动器**

```ts
// apps/pc/src/main/server/health.ts
import type { FastifyInstance } from 'fastify'

export function registerHealth(app: FastifyInstance): void {
  app.get('/api/health', async () => ({ ok: true }))
}
```

```ts
// apps/pc/src/main/server/index.ts
import Fastify from 'fastify'
import { registerHealth } from './health.ts'

export interface StartOpts {
  port: number
  retries: number
  logger?: { info(m: string, c?: unknown): void; error(m: string, c?: unknown): void }
}

export async function startServer(opts: StartOpts) {
  let attempt = 0
  for (;;) {
    const app = Fastify({ logger: false })
    registerHealth(app)
    try {
      await app.listen({ host: '127.0.0.1', port: opts.port })
      const addr = app.server.address()
      const port = typeof addr === 'object' && addr ? addr.port : opts.port
      return { port, close: () => app.close() }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      attempt += 1
      opts.logger?.error('启动失败', { attempt, code })
      await app.close().catch(() => {})
      if (code !== 'EADDRINUSE') throw err
      if (attempt > opts.retries) throw new Error(`端口 ${opts.port} EADDRINUSE，重试 ${opts.retries} 次后失败`)
    }
  }
}
```

- [ ] **Step 4: 加依赖并跑测试**

```json
// apps/pc/package.json 的 dependencies
{ "dependencies": { "fastify": "5.6.1" } }
```

Run: `pnpm install; pnpm --filter @keeper/pc test`
Expected: PASS，含 `TC-B2-04` 与 `TC-B2-10`

- [ ] **Step 5: 真跑 7311**

Run: `node -e "import('./apps/pc/src/main/server/index.ts').then(async m=>{const s=await m.startServer({port:7311,retries:3});console.log(s.port);setTimeout(()=>s.close(),2000)})"` 并另开一个 shell `curl.exe -s http://127.0.0.1:7311/api/health`
Expected：输出 `7311`；curl 返回 `{"ok":true}`

- [ ] **Step 6: 提交**

```bash
git add apps/pc/src/main/server apps/pc/test/server.test.ts apps/pc/package.json pnpm-lock.yaml
git commit -m "feat(p1): in-process fastify with health endpoint and port retry"
```

---

### Task 9: preload 白名单

**Files:**
- Create: `apps/pc/src/preload/index.ts`
- Test: `apps/pc/test/preload.test.ts`

**Interfaces:**
- Produces: `createKeeperApi(invoke: (channel: string, ...args: unknown[]) => Promise<unknown>): KeeperApi`，供 `index.ts` 里 `contextBridge.exposeInMainWorld('keeper', api)` 使用。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/preload.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { createKeeperApi } from '../src/preload/index.ts'

const fakeInvoke = async (channel: string, payload?: unknown) => {
  if (channel === 'file:pickRecipeFile') return typeof payload === 'string' ? payload : null
  if (channel === 'window:hide') return undefined
  if (channel === 'notify:send') return true
  throw new Error('no channel')
}

test('TC-B3-01 只暴露三组能力', () => {
  const api = createKeeperApi(fakeInvoke)
  assert.deepEqual(Object.keys(api).sort(), ['file', 'notify', 'window'])
})

test('TC-B3-02 不存在的路径返回 null', async () => {
  const api = createKeeperApi(fakeInvoke)
  assert.equal(await api.file.pickRecipeFile(), null)
})

test('TC-B3-03 非法入参返回 null 而非异常', async () => {
  const api = createKeeperApi(async () => { throw new Error('boom') })
  assert.equal(await api.file.pickRecipeFile(), null)
  assert.equal(await api.notify.send({ title: 'a', body: 'b' }), false)
})

test('TC-B3-04 不暴露 Node 原生句柄', () => {
  const api = createKeeperApi(fakeInvoke) as Record<string, unknown>
  for (const k of ['require', 'process', 'ipcRenderer', 'fs']) assert.equal(api[k], undefined)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected: FAIL，`Cannot find module '../src/preload/index.ts'`

- [ ] **Step 3: 写实现**

```ts
// apps/pc/src/preload/index.ts
export interface KeeperApi {
  file: { pickRecipeFile(): Promise<string | null> }
  window: { hide(): Promise<void>; show(): Promise<void> }
  notify: { send(payload: { title: string; body: string }): Promise<boolean> }
}

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>

export function createKeeperApi(invoke: Invoke): KeeperApi {
  const safe = async <T>(fn: () => Promise<unknown>, fallback: T): Promise<T> => {
    try {
      const r = await fn()
      return (r ?? fallback) as T
    } catch {
      return fallback
    }
  }
  return {
    file: {
      pickRecipeFile: () => safe<string | null>(() => invoke('file:pickRecipeFile'), null),
    },
    window: {
      hide: () => safe<void>(() => invoke('window:hide'), undefined as void),
      show: () => safe<void>(() => invoke('window:show'), undefined as void),
    },
    notify: {
      send: (payload) => {
        if (!payload || typeof payload.title !== 'string' || typeof payload.body !== 'string') {
          return Promise.resolve(false)
        }
        return safe<boolean>(() => invoke('notify:send', payload), false)
      },
    },
  }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected: PASS，含 `TC-B3-01`…`TC-B3-04`

- [ ] **Step 5: 提交**

```bash
git add apps/pc/src/preload apps/pc/test/preload.test.ts
git commit -m "feat(p1): preload whitelist with null-safe fallbacks"
```

---

### Task 10: 窗口 + 托盘 + 关窗收纳

**Files:**
- Create: `apps/pc/src/main/window.ts`、`apps/pc/src/main/tray.ts`、`apps/pc/src/main/index.ts`
- Create: `apps/pc/index.html`（空白壳，供加载）
- Test: `apps/pc/test/shell.test.ts`（纯函数部分：`shouldQuitOnClose`）

**Interfaces:**
- Consumes: Task 8 的 `startServer`、Task 9 的 `createKeeperApi`、Task 6 的 `ensureDatabases`、Task 7 的 `createLogger`。
- Produces: `createMainWindow(state: ShellState)`、`createTray(state: ShellState)`、`interface ShellState { isQuitting: boolean; hasTray: boolean }`。

- [ ] **Step 1: 写失败测试（退出判定的纯逻辑）**

```ts
// apps/pc/test/shell.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldQuitOnClose } from '../src/main/window.ts'

test('TC-B3-05 TC-B3-07 关窗是否真退出由 isQuitting 与 hasTray 决定', () => {
  assert.equal(shouldQuitOnClose({ isQuitting: false, hasTray: true }), false)
  assert.equal(shouldQuitOnClose({ isQuitting: true, hasTray: true }), true)
  assert.equal(shouldQuitOnClose({ isQuitting: false, hasTray: false }), true)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected: FAIL，`shouldQuitOnClose is not a function`（模块不存在）

- [ ] **Step 3: 写 `window.ts`**

```ts
// apps/pc/src/main/window.ts
import { BrowserWindow } from 'electron'
import { join } from 'node:path'

export interface ShellState { isQuitting: boolean; hasTray: boolean }

export function shouldQuitOnClose(state: ShellState): boolean {
  return state.isQuitting || !state.hasTray
}

export function createMainWindow(state: ShellState): BrowserWindow {
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.ts'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.on('close', (e) => {
    if (!shouldQuitOnClose(state)) {
      e.preventDefault()
      win.hide()
    }
  })
  win.once('ready-to-show', () => win.show())
  return win
}
```

- [ ] **Step 4: 写 `tray.ts`**

```ts
// apps/pc/src/main/tray.ts
import { Tray, Menu, nativeImage, app } from 'electron'
import type { BrowserWindow } from 'electron'
import type { ShellState } from './window.ts'

export function createTray(win: BrowserWindow, state: ShellState): Tray | null {
  let tray: Tray | null = null
  try {
    tray = new Tray(nativeImage.createEmpty())
    state.hasTray = true
    tray.setToolTip('守藏 Keeper')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示', click: () => { win.show(); win.focus() } },
      { type: 'separator' },
      { label: '退出', click: () => { state.isQuitting = true; app.quit() } },
    ]))
  } catch {
    state.hasTray = false
    tray = null
  }
  return tray
}
```

- [ ] **Step 5: 写主进程装配 `index.ts`**

```ts
// apps/pc/src/main/index.ts
import { app, BrowserWindow, ipcMain, dialog, Notification } from 'electron'
import { join } from 'node:path'
import { resolveDataRoot } from './db/paths.ts'
import { ensureDatabases } from './db/migrate.ts'
import { createLogger } from './logging/logger.ts'
import { startServer } from './server/index.ts'
import { createMainWindow, type ShellState } from './window.ts'
import { createTray } from './tray.ts'

const state: ShellState = { isQuitting: false, hasTray: false }
const root = resolveDataRoot()
const logger = createLogger({ root })

app.whenReady().then(async () => {
  try {
    ensureDatabases(root)
    await startServer({ port: 7311, retries: 3, logger })
  } catch (err) {
    logger.error('启动失败', { err })
    process.exitCode = 1
    app.quit()
    return
  }

  ipcMain.handle('file:pickRecipeFile', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'] })
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })
  ipcMain.handle('window:hide', () => { BrowserWindow.getAllWindows()[0]?.hide() })
  ipcMain.handle('window:show', () => { BrowserWindow.getAllWindows()[0]?.show() })
  ipcMain.handle('notify:send', (_e, payload: { title: string; body: string }) => {
    if (!Notification.isSupported()) return false
    new Notification({ title: payload.title, body: payload.body }).show()
    return true
  })

  const win = createMainWindow(state)
  await win.loadFile(join(import.meta.dirname, '../../index.html'))
  createTray(win, state)
})

app.on('window-all-closed', () => {
  if (state.isQuitting || !state.hasTray) app.quit()
})
```

- [ ] **Step 6: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected: PASS，含 `TC-B3-05` 与 `TC-B3-07`

- [ ] **Step 7: 人工验证托盘与真退出**

Run: `pnpm dev` → 点窗口 X → 另开 shell `Get-Process electron | Measure-Object | % Count` → 右键托盘「显示」→ 再右键托盘「退出」
Expected：点 X 后进程数 ≥ 1（窗口隐藏）；「显示」后窗口回来；「退出」后进程消失且 `$LASTEXITCODE` 为 0

- [ ] **Step 8: 提交**

```bash
git add apps/pc/src/main apps/pc/index.html apps/pc/test/shell.test.ts
git commit -m "feat(p1): window, tray, and close-to-tray behavior"
```

---

### Task 11: electron-builder 配置与终验

**Files:**
- Create: `electron-builder.yml`
- Test: `tools/dev/test/release-guard.test.mjs`（断言 `check` 不含打包步骤、配置文件存在）

**Interfaces:**
- Produces: 配置态产物（`appId: com.keeper.desktop`、`productName: 守藏`、产物名模板），不产生任何安装包。

- [ ] **Step 1: 写失败测试**

```js
// tools/dev/test/release-guard.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

test('TC-B0-06 只留配置，不产安装包', () => {
  assert.ok(existsSync('electron-builder.yml'))
  assert.match(readFileSync('electron-builder.yml', 'utf8'), /appId:\s*com\.keeper\.desktop/)
  const root = JSON.parse(readFileSync('package.json', 'utf8'))
  const scripts = JSON.stringify(root.scripts)
  assert.ok(!/electron-builder|electron-builder --publish/.test(scripts))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test tools/dev/test`
Expected: FAIL，`electron-builder.yml` 不存在

- [ ] **Step 3: 写配置**

```yaml
# electron-builder.yml
appId: com.keeper.desktop
productName: 守藏
directories:
  output: release
  buildResources: build
files:
  - apps/pc/**
  - packages/**
asar: true
win:
  target: nsis
  artifactName: Keeper-Setup-${version}.${ext}
nsis:
  oneClick: false
  perMachine: false
```

- [ ] **Step 4: 给 `tools/dev` 加 test 脚本并跑全门禁**

```json
// tools/dev/package.json 的 scripts
{ "scripts": { "test": "node --test test" } }
```

Run: `pnpm check`
Expected：四段全过，末行 `check 全部通过`

- [ ] **Step 5: 终验（V-1..V-9 一次过）**

Run: `pnpm check; pnpm gen; git diff --exit-code; Get-ChildItem "$env:USERPROFILE\.video-keeper\*.db" | Measure-Object | % Count`
Expected：`check` 末行通过；`git diff` exit 0；四库计数 `4`

- [ ] **Step 6: 提交**

```bash
git add electron-builder.yml tools/dev/package.json tools/dev/test
git commit -m "chore(p1): electron-builder config only, no packaging in check"
```

---

## 附录 A 用例认领表

| TC | 验收命令 | 实现 / 执行 Task |
|---|---|---|
| TC-B0-01 | `Get-Content pnpm-workspace.yaml; @('apps\pc','apps\crawler','packages\protocol','packages\tokens','packages\tsconfig','tools\gen','tools\dev') \| % { "$_ = $(Test-Path $_)" }` → 7 行 `= True` | Task 1 |
| TC-B0-02 | `node -e "const p=require('./package.json');console.log(Object.keys(p.scripts).join(','))"` → 含 `check,gen,clean,dev,typecheck` | Task 1 |
| TC-B0-03 | `pnpm -r typecheck` → exit 0 | Task 1 |
| TC-B0-04 | `pnpm check` → 末行 `check 全部通过` | Task 1 |
| TC-B0-05 | 临时注入 `const bad: number = 'x'` → `pnpm -r typecheck` exit ≠ 0 且含 `TS2322`；回滚后 exit 0 | Task 1 |
| TC-B0-06 | `node --test tools/dev/test` → `TC-B0-06` PASS | Task 11 |
| TC-B0-07 | `pnpm clean; git status --porcelain` → 不出现被删的跟踪文件 | Task 1 |
| TC-B1-01 | `pnpm --filter @keeper/protocol test` → `TC-B1-01` PASS | Task 2、Task 4 |
| TC-B1-02 | `pnpm --filter @keeper/tokens test` → `TC-B1-02` PASS | Task 3、Task 4 |
| TC-B1-03 | `pnpm gen; pnpm gen; git status --porcelain` → 两次一致 | Task 4 |
| TC-B1-04 | `pnpm --filter @keeper/gen test` → `TC-B1-04` PASS | Task 4 |
| TC-B1-05 | 手改生成物后 `pnpm check` → `gen-diff` 段红 | Task 5 |
| TC-B1-06 | 只改 `errors.json` 不跑 gen → `pnpm check` → `gen-diff` 段红 | Task 5 |
| TC-B1-07 | `pnpm --filter @keeper/gen test` → `TC-B1-07` PASS | Task 5 |
| TC-B1-08 | `pnpm --filter @keeper/gen test` → `TC-B1-08` PASS | Task 5 |
| TC-B2-01 | `pnpm --filter @keeper/pc test` → `TC-B2-01` PASS | Task 6 |
| TC-B2-02 | 同上 → `TC-B2-02` PASS | Task 6 |
| TC-B2-03 | 同上 → `TC-B2-03` PASS | Task 6 |
| TC-B2-04 | `pnpm --filter @keeper/pc test` → `TC-B2-04` PASS | Task 8 |
| TC-B2-05 | `pnpm --filter @keeper/pc test` → `TC-B2-05` PASS | Task 7 |
| TC-B2-06 | 同上 → `TC-B2-06` PASS | Task 7 |
| TC-B2-07 | 同上 → `TC-B2-07` PASS | Task 7 |
| TC-B2-08 | `pnpm --filter @keeper/pc test` → `TC-B2-08` PASS（被占用库抛错） | Task 6 |
| TC-B2-09 | 同上 → `TC-B2-09` PASS（只读库抛错） | Task 6 |
| TC-B2-10 | `pnpm --filter @keeper/pc test` → `TC-B2-10` PASS | Task 8 |
| TC-B2-11 | `pnpm --filter @keeper/pc test` → `TC-B2-11` PASS | Task 6 |
| TC-B2-12 | `pnpm --filter @keeper/pc test` → `TC-B2-12` PASS | Task 6 |
| TC-B2-13 | `pnpm --filter @keeper/pc test` → `TC-B2-13` PASS | Task 7 |
| TC-B2-14 | `curl.exe -s http://127.0.0.1:7311/api/health` → 恰为 `{"ok":true}` | Task 8 |
| TC-B3-01 | `pnpm --filter @keeper/pc test` → `TC-B3-01` PASS | Task 9 |
| TC-B3-02 | 同上 → `TC-B3-02` PASS | Task 9 |
| TC-B3-03 | 同上 → `TC-B3-03` PASS | Task 9 |
| TC-B3-04 | 同上 → `TC-B3-04` PASS | Task 9 |
| TC-B3-05 | `pnpm --filter @keeper/pc test` → `TC-B3-05` PASS；人工点 X 后 `Get-Process electron` 仍有进程 | Task 10 |
| TC-B3-06 | 人工：托盘「退出」后进程消失且退出码 0 | Task 10 |
| TC-B3-07 | `pnpm --filter @keeper/pc test` → `TC-B3-07` PASS | Task 10 |
| TC-B3-08 | `pnpm check` → exit 0 且末行 `check 全部通过` | Task 11 |
| TC-B3-09 | 人工：托盘「显示」后窗口恢复 | Task 10 |
| TC-B3-10 | 人工：先收纳入托盘再「退出」→ 进程消失、退出码 0 | Task 10 |

**认领闭合对表**（人工，本仓无机械脚本）：

- testcase TC 全集 = 39；附录 A 认领行 = 39；差集 `missing 0 / dangling 0`；第二列表头字面为 `验收命令`。
- 核对人：待填（交付审计时签字）。

### 附录 A.1 R → Task 覆盖

| R | 承接 Task |
|---|---|
| R-01、R-02、R-03 | Task 1 |
| R-04 | Task 2、Task 4 |
| R-05 | Task 3、Task 4 |
| R-06 | Task 4 |
| R-07 | Task 4、Task 5 |
| R-08 | Task 5 |
| R-09、R-10、R-11、R-12、R-13 | Task 6 |
| R-14、R-15 | Task 8 |
| R-16、R-17 | Task 7 |
| R-18、R-19 | Task 9 |
| R-20、R-21、R-22 | Task 10 |
| R-23 | Task 1、Task 5、Task 11 |
| R-24 | Task 11 |

## 附录 B 计划门记录（gate-record）

| 检查项 | 结果 | 证据 | 核对人 | 日期 |
|---|---|---|---|---|
| spec 覆盖：每条 R 有 Task 承接 | 通过 | R-01..R-24 全落 Task 1–11，见附录 A.1 | 待填 | 2026-12-23 |
| TC 认领闭合 | 通过 | 39 − 39 = ∅（附录 A） | 待填 | 2026-12-23 |
| 附录 A 第二列为 `验收命令` | 通过 | 表头原文 | 待填 | 2026-12-23 |
| 无占位符 | 通过 | 检索 `TBD` / `TODO` / `待实现`，仅命中本条自述行，正文 0 处 | 待填 | 2026-12-23 |
| 类型 / 名称一致 | 通过 | `generate` / `ensureDatabases` / `startServer` / `createKeeperApi` / `shouldQuitOnClose` 在定义处与调用处同名同参 | 待填 | 2026-12-23 |
| 每 Task 可独立验收 | 通过 | 每 Task 末步给出可跑命令与期望输出 | 待填 | 2026-12-23 |

> `current.json` 条目：不适用——本仓无 superpowers 的 `current.json` 机制，进度以本文件勾选状态为准。
