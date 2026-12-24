# P5.2 PC 渲染层迁移 UmiJS Max SPA — 技术设计

> **设计档**：全量｜**N**：3
> **来源 PRD**：`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/index.md`（已定稿）
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/testcase.md`（本仓 PRD 目录约定文件名；语义等同 binding-check §1 的 `spec-testcase.md`）
> **状态**：草案｜**创建**：2026-12-24
> **退回重做记录**：无
> **交付签名**：spec｜TraeCode（SDD controller）｜正文基线 295cd0d5981f5c5e｜证据 artifacts/p5-2/acceptance.md

## 1 结论与范围（结论先行）

在 `apps/pc/web` 新建 Umi Max 4.7.17 + React 18 + antd 5 的 SPA，7 条 hash 路由承接现有 7 个页面；生产用 `file://` + `publicPath: './'` + `loadFile(..., { hash })`（不支持则 `loadURL(fileUrl + '#' + route)`），开发用 Umi dev + `/api`、`/sync` 代理；主题结构照参考项目 `src/setup/theme.tsx` + `ConfigProvider`，色值从 `@keeper/tokens` 生成物读取，72 个 token 全部有落点（映射或 CSS 豁免）；测试按 RTL + 7 路由 E2E + 177 行 parity 三类断言。不做：后端语义、Android、视觉重设计、新业务功能、窄屏适配。

本 spec 额外收口 testcase 已指出的三个实现缺口：
1. `pnpm-workspace.yaml:1-4` 只收 `apps/*` 一级，`apps/pc/web` 不会被 workspace 收录 → B0 增加 `apps/pc/*`，否则 `--filter @keeper/pc-web` 直接不可用（testcase §6 P-1）。
2. 旧渲染层被读取的测试实际有 6 个文件，PRD 只点名 5 个，漏 `apps/pc/test/ui-tokens.test.ts`（testcase §0 基线 18） → 本 spec 的 R12 落点含第 6 个文件。
3. 守卫优先级 PRD 未写 → 本 spec 定为 `onboarding 未完成 > 无 token`，并给 state 失败退路（testcase TC-017/TC-020）。

## 2 R → testcase 承接表

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R1 | web 包在 strict 下 typecheck 通过，且被 workspace 收录 | TC-001, TC-002, TC-003 | `apps/pc/web/package.json`、`tsconfig.json`、`pnpm-workspace.yaml`（待建/待改） |
| R2 | 生产构建成功、单入口、相对 publicPath + hash + 关 MFSU | TC-004, TC-005, TC-006 | `apps/pc/web/.umirc.ts`、`apps/pc/web/dist/**`（待建） |
| R3 | 7 条路由全部渲染、console error 0、切换不整页刷新 | TC-045, TC-046, TC-047 | `.umirc.ts` routes、`src/layouts/index.tsx`、`tests/e2e/routes.spec.ts`（待建） |
| R3a | B0 最小页在 `file://` 与 dev 双形态不白屏，hash 不可用时退化 loadURL | TC-007, TC-008, TC-009 | `apps/pc/src/main/index.ts`、`.umirc.ts`、`tests/e2e/smoke.spec.ts`（待建） |
| R4 | 72 个 token 全部有落点；antd 覆写层与差异例外表有落点；theme.tsx 无 hex 字面量 | TC-010, TC-011, TC-012, TC-013 | `src/setup/theme.tsx`、`src/setup/theme.test.tsx`、`src/styles/components.css`、`override-list.md`（待建） |
| R5 | 无 token / 401 跳登录，脏 token 清除，不空发业务请求 | TC-014, TC-015, TC-016, TC-017 | `src/services/api.ts`、`src/app.tsx` 守卫（待建） |
| R6 | onboarding 未完成跳引导，完成回 overview，state 失败不死循环 | TC-018, TC-019, TC-020 | `src/app.tsx` 守卫、`src/pages/onboarding/index.tsx`（待建） |
| R7 | 登录页四态：正常 / 错误 / 锁定 / 二维码过期 | TC-021, TC-022, TC-023, TC-024, TC-025 | `src/pages/login/index.tsx`、`src/pages/login/login.test.tsx`（待建） |
| R8 | 首次运行四步与 409 续跑 | TC-026, TC-027, TC-028 | `src/pages/onboarding/index.tsx`（待建） |
| R9 | 概览/资源深链与空态：path 开抽屉、目录丢失、byPerson 无勾选 | TC-029, TC-030, TC-031 | `src/pages/library/index.tsx`、`src/pages/overview/index.tsx`（待建） |
| R10 | 抓取/配方/同步关键动作：字幕批量、配方详情/复制/未保存、配对过期、拒收 Toast | TC-032, TC-033, TC-034, TC-035 | `src/pages/crawler/index.tsx`、`recipes/index.tsx`、`sync/index.tsx`（待建） |
| R11 | 177 个 id parity 三类断言，按批跑分母只算本批 | TC-042, TC-043, TC-044 | `scripts/gen-parity.mjs`、`test/parity.json`、`test/parity.test.tsx`（待建） |
| R12 | 旧渲染层删除且全量门通过；6 个旧测试按批替换；gen 不写回旧目录 | TC-048, TC-049, TC-050 | `tools/gen/src/index.ts`、`targets/index.ts`、`tools/dev/src/check.mjs`、`apps/pc/test/**`（6 个文件，待改/待删） |
| R13 | 轮询 2s / 500ms 在卸载后停止 | TC-036, TC-037, TC-038 | `src/pages/crawler/index.tsx`、`library/index.tsx` 的 hooks（待建） |
| R14 | 三种深链 + 非法参数兜底 | TC-039, TC-040, TC-041 | `src/pages/*` 读取 `useSearchParams`、`src/app.tsx` 兜底路由（待建） |
| R15 | 安装版 asar 能加载 SPA，`files` 含 `apps/pc/web/dist/**` | TC-051, TC-052, TC-053 | `electron-builder.yml`、`apps/pc/src/main/index.ts`（待改） |

## 2.1 S 条款表（TC → 条款 → 落点）

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-1 | `pnpm-workspace.yaml` 增加 `apps/pc/*`，`apps/pc/web/package.json` 名为 `@keeper/pc-web` 且含 7 个脚本；`tsconfig.json` 开 `strict`、`noEmit`、`jsx: react-jsx` | TC-001, TC-002, TC-003 | 落点: `pnpm-workspace.yaml`、`apps/pc/web/package.json`、`apps/pc/web/tsconfig.json`（待建/待改） |
| S-2 | `.umirc.ts` 固定 `history: { type: 'hash' }`、`hash: true`、生产 `publicPath: './'`、`mfsu: false`；routes 含 7 条业务路由 + `/` redirect + `*` NotFound 兜底 | TC-004, TC-005, TC-006 | 落点: `apps/pc/web/.umirc.ts`、`src/pages/not-found/index.tsx`（待建） |
| S-3 | 主进程生产 `loadFile(indexPath, { hash: route })`、不支持 hash 时 `loadURL(fileUrl + '#' + route)`；开发 `loadURL(devBase + '#' + route)`；`indexPath` 用 `import.meta.dirname` 推导到 `apps/pc/web/dist` | TC-007, TC-008, TC-009 | 落点: `apps/pc/src/main/index.ts`（待改） |
| S-4 | `src/setup/theme.tsx` 用 `darkAlgorithm` + `cyberColors` 组 `cyberTheme`，维护 `TOKEN_MAP` 与 `TOKEN_WAIVERS`；antd 覆写层落在 `src/styles/components.css`（279 个 class 按页分片），差异例外表落 `override-list.md`；theme.tsx 内不出现十六进制字面量 | TC-011 | 落点: `apps/pc/web/src/setup/theme.tsx`、`src/styles/components.css`、`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/override-list.md`（待建） |
| S-5 | `theme.test.tsx` 断言 `TOKEN_MAP` 与 `TOKEN_WAIVERS` 并集 = 72、交集 = 0；mapped 键值等于 `tokens`，waived 键在 `tokens.generated.css` 中有变量；输出 `72/72 accounted` | TC-010, TC-012, TC-013 | 落点: `apps/pc/web/src/setup/theme.test.tsx`（待建） |
| S-6 | `services/api.ts` 在 401 时清 `keeper.token` 并 `navigate('/login', { replace: true })`；无 token 时不发业务请求 | TC-014, TC-015 | 落点: `apps/pc/web/src/services/api.ts`（待建） |
| S-7 | `app.tsx` 守卫按「onboarding 未完成 > 无 token」排序；`/login`、`/onboarding` 在白名单；脏 token（`'null'`/`''`）按未登录处理 | TC-016, TC-017 | 落点: `apps/pc/web/src/app.tsx`（待建） |
| S-8 | onboarding state 不可用时停在可读错误态并允许重试，请求 ≤2 次、hash 不震荡；`/onboarding` 自身不重定向 | TC-018, TC-019, TC-020 | 落点: `apps/pc/web/src/app.tsx`、`src/pages/onboarding/index.tsx`（待建） |
| S-9 | 登录页支持回车提交且只发一次、错误文案固定、成功后 token 只写一次并 `replace` 到 overview | TC-021, TC-022, TC-025 | 落点: `apps/pc/web/src/pages/login/index.tsx`（待建） |
| S-10 | 登录锁定态禁用输入与二维码刷新并给剩余时间；二维码过期置灰并出现「重新生成」 | TC-023, TC-024 | 落点: `apps/pc/web/src/pages/login/index.tsx`（待建） |
| S-11 | 登录成功/错误/锁定三类反馈互不覆盖：同一次失败只更新对应错误位，不残留上一态文案；过期态由 S-10 覆盖 | TC-021, TC-022, TC-023 | 落点: `apps/pc/web/src/pages/login/index.tsx`（待建） |
| S-12 | 首次运行四步可回退、`/api/account` 409 视为已建继续存进度、按钮请求中禁用 | TC-026, TC-027, TC-028 | 落点: `apps/pc/web/src/pages/onboarding/index.tsx`（待建） |
| S-13 | 资源页 `?view=`/`?path=` 生效：path 优先 byFile 并开抽屉、目录丢失显示「重新选择目录」、byPerson 无勾选列 | TC-029, TC-030, TC-031 | 落点: `apps/pc/web/src/pages/library/index.tsx`（待建） |
| S-14 | 抓取页字幕批量只对 failed/no_match；配方编辑先拉详情、复制走 POST、未保存关闭确认 | TC-032, TC-033, TC-034 | 落点: `apps/pc/web/src/pages/crawler/index.tsx`、`recipes/index.tsx`（待建） |
| S-15 | 同步页配对二维码过期置灰并可重新生成；解除拒收成功后 Toast；失败有原因 | TC-035 | 落点: `apps/pc/web/src/pages/sync/index.tsx`（待建） |
| S-16 | 任务轮询 2s、导入轮询 500ms 用可清理的 timer；卸载后推进 5s 不再 fetch | TC-036, TC-037, TC-038 | 落点: `apps/pc/web/src/pages/crawler/index.tsx`、`library/index.tsx`（待建） |
| S-17 | `#/crawler?tab=pending`、`#/recipes?id=xxx`、`#/library?view=byFile&path=x` 三条深链落位；非法值落到默认页签/视图并提示 | TC-039, TC-040, TC-041 | 落点: `apps/pc/web/src/app.tsx`、三个页面（待建） |
| S-18 | `gen-parity.mjs` 从 p5-1 §5.2.1 解析出 177 行 `parity.json`；`parity.test.tsx` 按 control/container/copy 三类断言，`PARITY_PAGES` 分母只算本批 | TC-042, TC-043, TC-044 | 落点: `apps/pc/web/scripts/gen-parity.mjs`、`test/parity.json`、`test/parity.test.tsx`（待建） |
| S-19 | 7 条路由 + `*` 兜底在 Electron E2E 全部渲染，console error 0，切换不整页刷新，/recipes 高亮「抓取」 | TC-045, TC-046, TC-047 | 落点: `apps/pc/web/tests/e2e/routes.spec.ts`、`src/layouts/index.tsx`（待建） |
| S-20 | B0 把 `TOKENS_RENDERER_CSS` 改到 `web/src/styles` 并同步白名单/`GENERATED_DIRS`/gen 测试；B4 删 `src/renderer` 与 6 个旧测试；`Test-Path` 为 False 且 `pnpm check` 末行通过 | TC-048, TC-049, TC-050 | 落点: `tools/gen/src/index.ts`、`targets/index.ts`、`tools/dev/src/check.mjs`、`apps/pc/test/**`（6 个文件，待改/待删） |
| S-21 | `electron-builder.yml` 的 `files` 含 `apps/pc/web/dist/**`；`electron-builder --dir` 产物启动后 7 路由不白屏，截图存 `artifacts/ui-parity/<route>.png` | TC-051, TC-052, TC-053 | 落点: `electron-builder.yml`、`apps/pc/src/main/index.ts`（待改） |

**门 1 / 门 2 留痕（手工）**：本仓没有 `check:r-binding` 脚本（`package.json` 只有 check/gen/clean/dev/typecheck），按 `references/prd-point-binding.md` §3 六条人工对表：

- 门 2：PRD V 16（V-1..V-15 + V-3a）/ testcase V 覆盖表 16 / testcase R 表 16 / spec R 承接表 16 / TC 53 / `missing 0` / `dangling 0`。
- 门 1：TC 53 全部被 §2.1 引用 / S 21 行 / 未被引用的 TC 0 / 引用未知 TC 0 / 单行 S 挂 TC 最大值 3。
- 核人：主 agent（senior-sdet 独立编写 testcase，未参与本表）；`pnpm check` 不覆盖本门（`tools/dev/src/check.mjs:10-16`），故留此手工记录。

## 3 技术方案

### 3.1 接口

**workspace / 包**

- `pnpm-workspace.yaml` 增加一行 `- 'apps/pc/*'`；`@keeper/pc-web` 的 7 个脚本固定为：
  `typecheck: tsc --noEmit`、`build: max build`、`test: vitest run`、`test:theme: vitest run src/setup/theme.test.tsx`、`test:parity: vitest run test/parity.test.tsx`、`e2e: playwright test`、`e2e:smoke: playwright test tests/e2e/smoke.spec.ts`。
- 依赖锁 `@umijs/max 4.7.17`、`antd ^5.21.0`、`react 18.3.1`、`react-dom 18.3.1`、`@ant-design/icons ^5.6.1`、`vitest`、`@testing-library/react`、`@testing-library/user-event`、`jsdom`、`@playwright/test`。

**Umi 配置**

```ts
// apps/pc/web/.umirc.ts
history: { type: 'hash' }
hash: true
publicPath: process.env.NODE_ENV === 'production' ? './' : '/'
mfsu: false
routes: [
  { path: '/', redirect: '/overview' },
  { path: '/login', component: 'login' },
  { path: '/onboarding', component: 'onboarding' },
  { path: '/overview', component: 'overview' },
  { path: '/library', component: 'library' },
  { path: '/crawler', component: 'crawler' },
  { path: '/sync', component: 'sync' },
  { path: '/recipes', component: 'recipes' },
  { path: '*', component: 'not-found' },
]
// 7 条业务路由 + '/' redirect + '*' 兜底；TC-046 按「业务路由 7 条」计数（排除 '/' 与 '*'）。
proxy: {
  '/api': { target: 'http://127.0.0.1:7311', changeOrigin: false },
  '/sync': { target: 'http://127.0.0.1:7311', changeOrigin: false },
}
```

**兜底路由**：`/` 由 route redirect 到 `/overview`；未知 hash 由 `path: '*'` 渲染 `NotFound`（含「返回概览」按钮），不白屏。TC-046 的计数口径是「业务路由 7 条」，不把 `/` 与 `*` 算进去。

**请求层** `src/services/api.ts`

```ts
export function resolveBase(): string // dev: ''；prod: 'http://127.0.0.1:7311'
export function setUnauthorizedHandler(fn: () => void): void
export function api(path: string, init?: RequestInit): Promise<Response>
export function getJson<T>(path: string, fallback: T): Promise<T>
export function postJson<T>(path: string, body: unknown): Promise<T>
export function deleteJson<T>(path: string): Promise<T>
```

- 401：清 `keeper.token`，调用 `setUnauthorizedHandler` 注入的 `navigate('/login', { replace: true })`；不抛未处理异常。
- 网络异常：`api` 抛出可读 `ApiError`，页面捕获后给 `Alert`/`message`。
- 生产 `BASE` 绝对 7311；开发 `BASE=''` 走 Umi proxy，避免 CORS。

**主题** `src/setup/theme.tsx`

```ts
export const cyberColors: Record<string, string>       // 从 tokens 生成的语义色对象
export const TOKEN_MAP: Record<string, string | number> // antd 有槽位的 token → 值
export const TOKEN_WAIVERS: Record<string, string>      // antd 无槽位的 token → CSS 变量名
export const cyberTheme: ThemeConfig                    // darkAlgorithm + token + components
```

- `TOKEN_MAP ∪ TOKEN_WAIVERS` = 72 个键，交集 = 0；`TOKEN_MAP` 的值逐键等于 `tokens`；`TOKEN_WAIVERS` 的键在 `tokens.generated.css` 中有对应变量。
- `theme.test.tsx` 打印 `72/72 accounted`；`theme.tsx` 不出现 `#RRGGBB` 字面量。

**守卫** `src/app.tsx`

```ts
type GuardDecision = 'allow' | '/login' | '/onboarding' | 'error'
// 顺序固定：onboarding 未完成 > 无 token > allow
// state 请求失败：error 态（可重试），请求 ≤2 次，hash 不震荡
```

- `rootContainer` 用 `<ConfigProvider theme={cyberTheme}><AntdApp><RouterShell/></AntdApp></ConfigProvider>`。
- `/login`、`/onboarding` 白名单；`/recipes` 归「抓取」导航组。

**主进程加载** `apps/pc/src/main/index.ts`

```ts
function resolveInitialRoute(): '/onboarding' | '/login' | '/overview' // 保留现有 getProgress/hasActiveSession
async function loadApp(win: BrowserWindow, route: string): Promise<void>
// prod: join(import.meta.dirname, '../../web/dist/index.html')
//       先 loadFile(indexPath, { hash: route })，失败/不支持则 loadURL(pathToFileURL(indexPath).href + '#' + route)
// dev:  loadURL(`${devBase}/#${route}`)
```

**parity**

- **testid 词表规则（唯一源）**：`testid = ${page}.${oldId}`，小写；`oldId` 中的非字母数字转 `-`（如 `bulk-confirm` → `crawler.bulk-confirm`）。该规则写在 `test/parity.json` 头部注释与 `scripts/gen-parity.mjs`，页面组按同一规则回填，不再逐条自由命名。
- `test/parity.json`：`Array<{ page, oldId, kind: 'control'|'container'|'copy', testid, action?: 'click'|'input'|'select' }>`，共 177 行；每页计数 `42/33/29/25/26/15/7`；`kind` 三类之和 177；同一 `page+oldId` 不重复。
- **两步生成**：`scripts/gen-parity.mjs` 只承诺「从 p5-1 §5.2.1 拆行、抽 `page/oldId`、断言总数 177 与每页数」；`kind` 由人硬判一次（容器/文案混类不可机判）；`testid` 由页面组按上面的词表规则回填。B0 建脚本与 schema，B2/B3 只补本批 `kind/testid`，B4 只跑全量断言。
- `parity.json` 生成后进版本库，之后不自动重生成；台账改版需人工重跑并复核 177 分母。

### 3.2 数据

| 数据 | 位置 | 说明 |
|---|---|---|
| 路由与参数 | `src/app.tsx` / 各页面 | 7 条路由 + `*` 兜底；`crawler?tab=`、`recipes?id=`、`library?view=&path=` |
| 会话 token | `localStorage.keeper.token` | 登录成功写一次；401/脏值 `'null'`/`''` 清除；不写密码 |
| 设计令牌 | `packages/tokens/src/tokens.json`（唯一源） | 生成 `tokens.generated.ts` 与 `apps/pc/web/src/styles/tokens.generated.css`；72 键 |
| parity 清单 | `apps/pc/web/test/parity.json` | 177 行，三类 kind；B2/B3 只补本批 testid |
| 打包产物 | `apps/pc/web/dist/**` | `publicPath './'`；`electron-builder.yml files` 增补 |
| 生成目标 | `tools/gen/src/index.ts` | `TOKENS_RENDERER_CSS = 'apps/pc/web/src/styles/tokens.generated.css'`；白名单/`GENERATED_DIRS`/gen 测试同步 |

### 3.3 失败面

| 失败面 | 行为 | 覆盖 |
|---|---|---|
| typecheck 失败 | 非零退出，输出 `error TS`；不得用 `@ts-nocheck`/`strict:false` 绕过 | TC-001..003 |
| 构建/资源路径错 | `dist/index.html` 缺失或出现绝对 `src="/"` → 构建门红；`file://` 打开白屏 | TC-004..006 |
| `loadFile` 不支持 hash | 捕获异常/能力探测后 `loadURL(fileUrl + '#' + route)`；两条路径都要有 smoke | TC-007..009 |
| 72 键落点不齐 | `theme.test` 输出非 `72/72 accounted` 即红；缺 antd 槽位的键必须进 waiver，不许造键 | TC-010..013 |
| 401 / 无 token | 清 token 并 `replace('/login')`；不空发带空 token 的业务请求 | TC-014..017 |
| onboarding state 失败 | 可读错误态 + 重试，请求 ≤2、hash 不震荡；不白屏 | TC-018..020 |
| 登录锁定/过期 | 锁定期禁用输入与刷新；二维码过期置灰并出「重新生成」 | TC-021..025 |
| 账号已存在 | 409 `E_ACCOUNT_EXISTS` 视为已建，继续存进度，不卡在第 2 步 | TC-026..028 |
| 目录丢失 / 深链未命中 | 显示「重新选择目录」；`?path=` 未命中给可读提示，不静默 | TC-029..031 |
| 批量/配方/同步失败 | 字幕批量只取 failed/no_match；配方 409/404 不关抽屉；配对过期可重生成；拒收失败给原因 | TC-032..035 |
| 轮询泄漏 | 卸载时 `clearTimeout/clearInterval`；再推进 5s 不 fetch | TC-036..038 |
| 深链非法值 | 回默认页签/视图并提示；`*` 兜底不白屏 | TC-039..041 |
| parity 缺行/重号 | `177/177` 或本批 `N/N`；同页 `oldId` 重复即红 | TC-042..044 |
| 旧目录删后 gen 回写 | 生成目标已前移；B4 `Test-Path` 为 False 且 `pnpm check` 绿 | TC-048..050 |
| 安装版 asar 缺资源 | `files` 含 `apps/pc/web/dist/**`；`--dir` 产物启动 7 路由不白屏 | TC-051..053 |

## 4 验收判据

| 编号 | 判据 | 命令 / 期望 |
|---|---|---|
| V-1 | strict typecheck 通过 | `pnpm --filter @keeper/pc-web typecheck` → exit 0，`error TS` 计数 0 |
| V-2 | 单入口构建 | `pnpm --filter @keeper/pc-web build` → exit 0；`Test-Path apps\pc\web\dist\index.html` → `True`；dist 内 `index.html` 恰 1 个 |
| V-3 | 7 路由 E2E | `pnpm --filter @keeper/pc-web e2e` → 7 passed / 0 failed，console error 0 |
| V-3a | B0 双形态 smoke | `pnpm --filter @keeper/pc-web e2e:smoke` → 2 passed；`file://` 与 dev 各 1 |
| V-4 | 令牌全落点 | `pnpm --filter @keeper/pc-web test:theme` → `72/72 accounted` |
| V-5 | 401/无 token 跳登录 | RTL：hash `#/login`，token 被清 |
| V-6 | onboarding 守卫 | RTL：`#/onboarding` / `#/overview` 两态；state 失败可读错误态 |
| V-7 | 登录四态 | RTL 5 条（含锁定/过期/错误/正常） |
| V-8 | 引导四步 + 409 | RTL：409 后仍进第 3 步 |
| V-9 | 资源深链/空态 | RTL：path 开抽屉、目录丢失文案、byPerson 无勾选 |
| V-10 | 抓取/配方/同步动作 | RTL：批量过滤、配方详情/复制/未保存、配对过期、拒收 Toast |
| V-11 | 177 parity 三类 | `pnpm --filter @keeper/pc-web test:parity` → `177/177`；`PARITY_PAGES=crawler` → `42/42` |
| V-12 | 旧层删除 + 全量门 | `Test-Path apps\pc\src\renderer` → `False`；`pnpm check` 末行 `check 全部通过` |
| V-13 | 轮询清理 | RTL + fake timers：卸载后推进 5s，fetch 不增加 |
| V-14 | 深链全形态 | RTL 3 条 + 3 条非法兜底 |
| V-15 | 安装版加载 | `pnpm exec electron-builder --dir` 后 7 路由不白屏；`files` 含 `apps/pc/web/dist/**`；截图 `artifacts/ui-parity/<route>.png` ×7 |
| G-1 | 视觉签收（人工，B2/B3 出口，非 PRD V） | 7 张截图（每张字节数 > 10 KB，非空白）+ `override-list.md` 逐项签收；单组件回退自定义 CSS 时 `data-testid` 不变、parity/RTL 不重算 |

### 4.2 回滚与降级

| 批次 | 回滚/降级 | 成本约束 |
|---|---|---|
| B0 | 主进程保留旧 `loadFile` 分支；删 `apps/pc/web` 即回滚；gen 目标改回旧路径 | 不改业务数据；旧页仍可打开 |
| B1 | 主进程切回旧 login/onboarding 页 | 旧页与旧测试保留到 B1 出口 |
| B2 | 单组件视觉不达标时回退自定义 CSS（如 `.btn` 保留旧样式），其余继续；`data-testid` 不变 | parity/RTL 不重算；只改 `src/styles/components.css` 与例外表 |
| B3 | 主进程切回旧 crawler/recipes/sync 三页；已迁移页保留但路由可切回 | 旧三页在 B3 出口前不删 |
| B4 | 恢复旧目录（B4 前打 tag/备份分支） | 删目录后只能靠 tag 回滚；`pnpm check` 失败即停 |

## 4.1 check 使用点表（命令 / 节点 / 出处）

| 命令 | 节点 | 出处 |
|---|---|---|
| `pnpm --filter @keeper/pc-web typecheck`，exit 0 | B0 / 批出口 | PRD V-1；testcase TC-001 |
| `pnpm --filter @keeper/pc-web build`，exit 0 + `dist/index.html` | B0 / 批出口 | PRD V-2；testcase TC-004 |
| `pnpm --filter @keeper/pc-web test`，exit 0 | 每批 / 交付 | PRD §5.2；testcase 全集 |
| `pnpm --filter @keeper/pc-web test:theme` → `72/72 accounted` | B0 | PRD V-4；testcase TC-012 |
| `pnpm --filter @keeper/pc-web test:parity` → `177/177` 或本批 `N/N` | B2/B3/B4 | PRD V-11；testcase TC-042..044 |
| `pnpm --filter @keeper/pc-web e2e:smoke` → 2 passed | B0 | PRD V-3a；testcase TC-007 |
| `pnpm --filter @keeper/pc-web e2e` → 7 passed | B4 | PRD V-3；testcase TC-045 |
| `pnpm gen` → 产物 6 个且旧 renderer 路径不再生成 | B0 / B4 | PRD V-12；testcase TC-049 |
| 突变证据（每批 ≤1 条重命令）：B0 `publicPath`；B3 cleanup；B4 parity/路由 | B0/B3/B4 | testcase.md:1243；TC-005/038/043/046 |
| `Test-Path apps\pc\src\renderer` → `False` | B4 | PRD V-12；testcase TC-048 |
| `pnpm exec electron-builder --dir` + 启动产物 + 7 张截图（每张字节数 > 10 KB，非空白） | B4 | PRD V-15；testcase TC-051；G-1 签收 |
| `pnpm check` → 末行 `check 全部通过` | B4 / 交付 | PRD V-12；仓库全量门 |

> **应有档**（只读）：全量 N=3 时上表 12 条全跑；标准档至少跑 typecheck/build/test/check；轻量档至少跑 typecheck/test。档位与 N 已在 testcase 与 spec 头部一致。

## 5 修订记录

| 编号 | 日期 | 级别 | 位置 | 原文问题 | 改法 | 复核判据 |
|---|---|---|---|---|---|---|
| — | — | — | — | 暂无 | — | — |
