# PC 渲染层迁移到 UmiJS Max + React + TS 单页应用（PRD）

> **被本 PRD 修订**：`docs/prds/20261225094535-ip-model-alignment/index.md`（Q-1 采用 A；本文件正文不改写，仅增本指向）

> **状态**：已定稿
> **定稿**：2026-12-24（用户确认，designing-testcase-first 代签）
> **创建**：2026-12-24 19:39:11
> **来源**：用户原话「参考 D:\Seed\sound-control-tool 的 umijs/max 的方案进行改造……原 js 的部分 `d:\Seed\video-keeper\apps\pc\src\renderer`，都替换成 ts，都可以替换 SPA」「UI 依旧要保证现在风格」「引入 umijs/max，因为使用到了 design token，样式会更加统一」
> **适用范围**：仓库 `d:\Seed\video-keeper`；`apps/pc/src/renderer`（30 个文件）、`apps/pc/src/main`（窗口加载与启动分流）、`apps/pc/src/preload`（`window.keeper` 桥）、`apps/pc/package.json`、`packages/tokens`、`apps/pc/test`。不含 `apps/crawler` 业务逻辑、`apps/android`、后端 API 语义。
> **回答目标**：在保持现有视觉与全部功能的前提下，如何把 7 个手写多页迁成 Umi Max + React + TS 单页应用，并能分批验收、可回滚？
> **不适用**：不改后端接口语义与数据模型；不做视觉重设计；不迁 Android；不新增业务功能；不做移动端/窄屏适配；不引入 Redux、React Query 等新状态层。

---

## 0 结论摘要（已裁 / 待裁）

| 编号 | 议题 | 候选裁定 | 前置 / 备注 |
|---|---|---|---|
| Q-1 | 生产环境如何加载 SPA | **A：`file://` + hash 路由 + `publicPath: './'`（参考项目同款，已裁）**；B：由现有 Fastify 静态托管 `web/dist`（不采用） | 参考项目生产走 `mainWindow.loadFile(indexPath, { search })`（`desktop/src/main.ts:214-216`），开发走 `loadURL(http://localhost:<webPort>/…)`（同文件 `:232`）；B0 只需验证本项目 `loadFile(indexPath, { hash })` 与 fetch 7311 |
| Q-2 | Umi 应用落在哪个目录 | **A：新建 `apps/pc/web/`（已裁）**；B：原地改造 `apps/pc/src/renderer/`（不采用） | 新增 workspace 包要纳入 `pnpm -r typecheck` 与 `pnpm check` |
| Q-3 | design token 如何接进 antd | **A：结构照参考项目——`src/setup/theme.tsx` 导出 `cyberTheme`，`app.tsx` 的 `rootContainer` 用 `ConfigProvider` 注入（已裁）**；取值从 `@keeper/tokens` 的 generated TS 读，不复制十六进制色值；B：web 内手抄一份 theme 常量（不采用） | 需要给 `@keeper/tokens` 增加 `./generated` 导出；映射表覆盖 72 键 |
| Q-4 | 旧多页何时删除 | **A：B4 验收通过后一次性删除 `apps/pc/src/renderer` 与源码正则测试（已裁）**；B：保留一个版本周期（不采用） | 前置 B3 完成 177 控件 parity + E2E 冒烟 |
| Q-5 | 开发期跨域 | **A：Umi `proxy` 把 `/api`、`/sync` 转发到 7311，开发环境 API_BASE 用空串**（推荐）；B：后端加 CORS 允许 `http://localhost:8000` | 生产 `file://` 仍用绝对 `http://127.0.0.1:7311`；token 存 localStorage |
| Q-6 | 启动首屏由谁决定 | **A：主进程继续用 `getProgress` / `hasActiveSession` 决定首屏，加载时带 hash**；B：SPA 启动后请求状态再重定向 | A 改动最小，且保留现有断点续传语义 |
| Q-7 | Umi / antd / React 版本 | **A：锁 `@umijs/max 4.7.17` + `antd 5.21` + `react 18.3`（与参考项目一致）**；B：装最新版 | 参考项目在 Node 24 下可跑；Umi 关闭 MFSU（见 §6） |

一句话结论：采用 **Q-1 A + Q-2 A + Q-3 A + Q-4 A**，在 `apps/pc/web` 新建 Umi Max SPA，生产按参考项目用 `loadFile` + hash 加载、开发用 `loadURL` 起 dev server；主题文件结构照参考项目（`src/setup/theme.tsx` + `ConfigProvider`），色值从现有 72 个 token 生成物读取；用「177 个 id（控件/容器/文案） parity 清单 + RTL 组件测试 + 路由 E2E」保证功能不丢，按 B0–B4 四批切换、B4 通过后删除旧渲染层。

## 1 事实基线

### 1.1 现状规模

| 项 | 值 | 取数方式 |
|---|---|---|
| 渲染层文件 | 30 个（21 个 `.js`、7 个 `index.html`、2 个 `.css`），共 5860 非空行（总行 6524） | `Get-ChildItem apps\pc\src\renderer -Recurse -File` 后按扩展名计数；输出 `renderer files=30`、`js=21`、`html=7`、`css=2`、`lines=5860`；总行用 `(Get-ChildItem ... \| Get-Content).Count` → `6524` |
| 页面 | 7 个：overview / library / crawler / sync / login / onboarding / recipes | `Glob apps/pc/src/renderer/pages/**/index.html` |
| 页面控件 id | 177 个 | `Get-ChildItem -Recurse -Filter index.html` 后统计 `id="…"`；输出 `renderer ids=177` |
| 共享组件 | 14 个 JS 模块（ui / table / pager / tabs / chip / drawer / field / stat / panel / import-card / list / shell / badge / button） | `Glob apps/pc/src/renderer/ui/*.js` |
| 共享样式 | `components.css` 1527 非空行（总行 1793）、28147 字节 | `(Get-Content components.css \| Measure-Object -Line).Lines` → `1527`；总行用 `(Get-Content components.css).Count` → `1793` |
| 设计令牌 | 72 个键 | `(Get-Content packages/tokens/src/tokens.json -Raw \| ConvertFrom-Json).psobject.Properties.Name.Count`；输出 `tokens=72` |
| 渲染层测试 | PC 包 228 项 | `cd apps\pc; node --test` 后 `Select-String '^ℹ tests'`；输出 `ℹ tests 228` |

### 1.2 当前是多页 `file://`，不是 SPA

| 项 | 值 | 取数方式 |
|---|---|---|
| 启动分流 | 主进程按 onboarding 完成与否、有无会话，直接选三个入口页 | `apps/pc/src/main/index.ts:207-209`：`const page = db && getProgress(db).completed ? hasActiveSession(db, systemClock) ? 'overview' : 'login' : 'onboarding'` |
| 页面加载 | `win.loadFile(…/src/renderer/pages/${page}/index.html)`，一页一个文件 | `apps/pc/src/main/index.ts:211` |
| 窗口安全配置 | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、单文件 CJS preload | `apps/pc/src/main/window.ts:13-19` |
| 打包白名单 | `files` 只有 `apps/pc/dist/**`、`apps/pc/index.html`、`apps/pc/package.json`、`packages/**`，不含任何 renderer 或 `web/dist` | `electron-builder.yml:6-10` |
| 页面间跳转 | 各页写 `<a href="../…/index.html">` 或 `location.href`，整页重载 | `apps/pc/src/renderer/pages/crawler/index.html:34`：`<a class="btn ghost" href="../recipes/index.html">配方库</a>`；`apps/pc/src/renderer/pages/login/login.js:85`：`location.href = '../overview/index.html'` |

### 1.3 渲染层没有构建，也没有类型

| 项 | 值 | 取数方式 |
|---|---|---|
| 构建脚本只编主进程/preload | `build: tsc -p tsconfig.build.json && node scripts/build-preload.cjs` | `apps/pc/package.json:17` |
| 启动脚本 | `dev: pnpm build && electron .`，渲染层文件不改也能被 `loadFile` 直接读到 | `apps/pc/package.json:18` |
| 渲染层语言 | 纯 ESM `.js`，无 JSX/TS，无 HMR；改页面要重启 Electron | `apps/pc/package.json:17-18` + `apps/pc/src/renderer/**/*.js` |

### 1.4 请求与鉴权是页面公共件

| 项 | 值 | 取数方式 |
|---|---|---|
| API 基址 | 固定 `http://127.0.0.1:7311` | `apps/pc/src/renderer/ui/ui.js:8`：`export const BASE = 'http://127.0.0.1:7311'` |
| 统一请求 | `api(path, init)` 自动带 `x-keeper-token` 与 `content-type: application/json` | `apps/pc/src/renderer/ui/ui.js:14-21` |
| 401 处理 | `location.replace('../login/index.html')` 后抛错 | `apps/pc/src/renderer/ui/ui.js:23-26` |
| JSON 读取 | `getJson(path, fallback)`，非 2xx/非 JSON 给兜底 | `apps/pc/src/renderer/ui/ui.js:31-39` |
| token 存储 | `localStorage.getItem('keeper.token')` | `apps/pc/src/renderer/ui/ui.js:10` |

### 1.5 共享组件是手写 DOM，不是 React

| 项 | 值 | 取数方式 |
|---|---|---|
| 表格/分页/抽屉/字段/统计卡等 | 通过 `mountTable` / `mountPager` / `mountDrawer` / `mountFields` / `mountStats` 操作真实 DOM，页面再 `el(id)` 取节点绑事件 | `apps/pc/src/renderer/ui/table.js:26`、`pager.js:13`、`drawer.js:16`、`field.js:25`、`stat.js:11` |
| 页面与组件耦合 | 页面依赖固定 `id`（177 个）与 `data-*` 属性；事件靠委托与 `el()` | `apps/pc/src/renderer/pages/crawler/crawler.js` 的 `bind()` 与 `#table-pending` 委托 |
| 样式 | 全部是全局 class（`.btn/.panel/.tablewrap/.drawer/.selbar` 等），无 CSS Module / CSS-in-JS | `apps/pc/src/renderer/ui/components.css` |

### 1.6 设计令牌已有双产物，但 antd 没消费

| 项 | 值 | 取数方式 |
|---|---|---|
| 唯一源 | `packages/tokens/src/tokens.json`（72 键） | `tools/gen/src/targets/tokens.ts:3`：`const SRC = 'packages/tokens/src/tokens.json'` |
| CSS 产物 | `:root { --<key 去掉 ui. 前缀> }`，如 `ui.cyan` → `--cyan`，页面直接引用 `var(--cyan)` | `packages/tokens/src/generated/tokens.generated.css:1-2`；生成规则见 `tools/gen/src/targets/tokens.ts:13-15` |
| TS 产物 | `export const tokens = { 'ui.cyan': '#5EF6FF', … } as const` | `packages/tokens/src/generated/tokens.generated.ts:1-2` |
| 生成器 | `renderTokensTs` / `renderTokensCss` 同一份表生成两个产物 | `tools/gen/src/targets/tokens.ts:17-28` |
| 生成目标含旧 renderer | `TOKENS_RENDERER_CSS = 'apps/pc/src/renderer/ui/tokens.generated.css'`，白名单与 `check` 的 `GENERATED_DIRS` 也指向它 | `tools/gen/src/index.ts:19`、`:33`；`tools/gen/src/targets/index.ts:7`；`tools/dev/src/check.mjs:7` |
| 缺口 | `@keeper/tokens` 只导出 `tokens.json`，未导出 generated TS；antd 主题目前不存在 | `packages/tokens/package.json:6`：`"exports": { ".": "./src/index.ts" }` |

### 1.7 参考项目 `sound-control-tool/web` 的关键做法

| 项 | 值 | 取数方式 |
|---|---|---|
| 依赖 | `@umijs/max 4.7.17`、`antd ^5.21.0`、`react 18.3.1` | `D:\Seed\sound-control-tool\web\package.json:15-18` |
| Electron 适配 | `history: { type: 'hash' }`、生产 `publicPath: './'`、`hash: true`、`mfsu: false` | `D:\Seed\sound-control-tool\web\.umirc.ts:4-11` |
| 路由 | 显式 `routes` 数组，页面组件名对应 `src/pages/<name>` | `D:\Seed\sound-control-tool\web\.umirc.ts:12-21` |
| Electron 生产加载 | `mainWindow.loadFile(indexPath, { search })`，`indexPath = app.getAppPath()/../web/dist/index.html` | `D:\Seed\sound-control-tool\desktop\src\main.ts:214-216` |
| Electron 开发加载 | 读 `.sct/dev-web-port` 后 `loadURL(http://localhost:<webPort>/?apiPort=…&apiToken=…)` | `D:\Seed\sound-control-tool\desktop\src\main.ts:232`、`:238-250` |
| 主题 | `rootContainer` 用 `ConfigProvider` 注入 `cyberTheme`（darkAlgorithm + 颜色/字体/组件 token） | `D:\Seed\sound-control-tool\web\src\app.tsx:7-9`；`web\src\setup\theme.tsx:32-71` |
| 布局 | `layouts/index.tsx` 用 `<Outlet />` 渲染子路由；顶部横向 Menu 跳转与高亮 | `D:\Seed\sound-control-tool\web\src\layouts\index.tsx:6`、`:82` |
| API 层 | 自写 `apiGet/apiPost/apiPut/apiDelete`，`API_BASE` 由 `?apiPort=` 决定，token 走 header/query | `D:\Seed\sound-control-tool\web\src\api.ts:14`、`:91-131` |
| 桌面桥 | `src/desktop.ts` 统一封装 `window.sct`，声明全局类型，无桥时降级 | `D:\Seed\sound-control-tool\web\src\desktop.ts:13-15` |

### 1.8 测试与门禁现状

| 项 | 值 | 取数方式 |
|---|---|---|
| 渲染层测试方式 | 源码正则断言：读 `pages/**/*.js` 文本，断言含某字符串/某调用 | `apps/pc/test/pages.test.ts:7`：`const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')` |
| 控件接线测试 | 解析 HTML 的 `<button id>` 与 JS 的 `addEventListener` 对账 | `apps/pc/test/controls-wiring.test.ts:7`：`const readFile = (rel: string) => readFileSync(...)` |
| 全量门 | `pnpm check` 末行 `check 全部通过`，内含 PC 228 项与 crawler 134 项 | `cd d:\Seed\video-keeper; pnpm check` 输出末行 |
| 局限 | 不能验证真实交互、路由、轮询清理、antd 组件行为；迁移后路径与 DOM 全变，现有断言大部分失效 | 由 1.1 的 228 项中渲染层文件构成 |

### 1.9 背景与根因

1. **7 套页面壳各自手写**：每个 `index.html` 重复一份 topbar/侧栏/样式，状态栏、错误条、禁用逻辑各写一遍；改一处交互要改 7 个文件，导致此前出现「死按钮、字段名对不上、反馈缺失」这类问题。
2. **无类型、无构建**：页面 `.js` 直接跑，字段名拼错（`source_id` vs `sourceId`）只能靠运行时发现；没有 HMR，改一个按钮要重启 Electron。
3. **多页整页重载**：页面间跳转丢失状态；深链靠 query 拼在各自 HTML 上，无法统一路由守卫；`?tab=`、`?id=`、`?path=` 各页各解析。
4. **设计令牌只覆盖 CSS**：antd 组件不在体系内，未来若引入 antd 必然出现「令牌一套、组件一套」；本次用户明确要 antd-first，必须先把 72 个 token 映射进 `ConfigProvider`。
5. **测试是源码正则**：能防「字符串被删」，防不了「按钮点了没反应」；迁移正好换成 RTL + E2E，把 177 个 id（控件/容器/文案）纳入 parity 与行为验收。

**上游一致性核对**：与 `docs/prds/20261224123941-p5-1-crawler-render/index.md` §5.2.1 的 177 个 id（控件/容器/文案）契约一致（本 PRD 直接沿用该清单做 parity）；与 `docs/prds/20261220220000_Begin/ui/pc/pages/*/index.md` 的交互契约无冲突；唯一冲突是「antd-first」会替换现有手写 DOM 组件，DOM 与 class 会变，故本 PRD 以「testid parity + 视觉截图签收」替代原「id 对账」，并在 §7 记录。

## 2 目标与非目标

**目标**

1. **单页应用**：只保留一个 `index.html`，7 条路由（`/login`、`/onboarding`、`/overview`、`/library`、`/crawler`、`/sync`、`/recipes`）全部由 hash 路由承接，页面切换不整页刷新。
2. **全量 TS**：`apps/pc/src/renderer` 下的 21 个 `.js` 与 7 个 `.html` 全部消失，替换为 `.ts/.tsx`；`tsc --noEmit` 严格模式通过。
3. **antd-first**：表格、按钮、抽屉、对话框、输入、选择、页签、分页、徽标、提示、进度全部改用 antd v5 组件；72 个设计令牌全部有落点（有槽位的进 `ConfigProvider`，无槽位的进 CSS 豁免清单），保留现有深色赛博视觉（切角、扫描线、青/红/绿/黄语义色）。
4. **功能不丢**：以 §5.2.1 的 177 个 id（控件/容器/文案）为基线，逐项有 `data-testid`；控件类有行为测试，容器/文案类有存在与文案断言，缺失数为 0。
5. **行为等价**：请求头/token/401 跳转、轮询（任务 2s、导入 500ms）、深链（`tab/id/path/view`）、空态/错误态/禁用态与现实现一致。
6. **一条命令可跑**：开发一条命令起 Umi dev + Electron；生产 `build` 产出可被主进程加载的 `dist`；`pnpm check` 保持全绿。

**非目标**

- 不改后端 API 路径、字段与鉴权语义（假设：现有 7311 服务与 sidecar 不变）。
- 不做视觉重设计（假设：现有深色赛博风格是目标态，antd 只做实现载体）。
- 不迁 Android、不改抓取/同步/资源服务实现。
- 不引入 Redux/MobX/React Query；页面状态用 hooks + 现有 API，避免增加迁移面。
- 不做移动端/窄屏适配（假设：PC 窗口 1180×760 为唯一目标尺寸）。
- 不保留旧多页长期双跑（Q-4 A：B4 后删除）。

## 3 技术方案

### 3.0 成本-收益对账（为什么不是更便宜的做法）

| 项 | 数值 / 事实 | 取数方式 |
|---|---|---|
| 要重写的渲染层 | 21 个 `.js` + 7 个 `index.html` + 2 个 `.css`；5860 非空行 | §1.1 同一命令；输出 `renderer files=30`、`lines=5860` |
| CSS 保真面 | `components.css` 1527 非空行、279 个类选择器；当前 `.ant-` 命中 0 | `Grep '^\\.[a-zA-Z][^\\s,{]*' components.css` → 279；`Grep 'ant-' components.css` → `No matches found` |
| 参考项目的 antd 覆写规模 | 59 处 `.ant-`，分布在 13 个文件 | `Grep 'ant-' D:\\Seed\\sound-control-tool\\web\\src` → `Found 59 total occurrences across 13 files` |
| 共享组件 | 14 个模块（table/pager/tabs/chip/drawer/field/stat/panel/import-card/list/shell/badge/button/ui） | `Glob apps/pc/src/renderer/ui/*.js` |
| 旧渲染测试 | 5 个文件：`pages`、`crawler-pages`、`sync-pages`、`recipes-page`、`controls-wiring` | `Glob apps/pc/test/*pages*.test.ts`、`controls-wiring.test.ts` |
| 控件基线 | 177 个 id（控件 / 容器 / 文案三类） | §1.1；上游 p5-1 §5.2.1 台账 |
| 收益 | 单壳层 + 单路由 + 全 TS + antd 组件 + 72 键令牌单一源；新增页面不再复制 7 份 HTML/壳层 | 迁移后 `apps/pc/web` 只有 1 个 `index.html` |
| 方案 C（只换 React 壳） | 可省 antd 重写与 279 个 class 覆写，但仍要 React 生命周期桥接手写 DOM，且不满足用户已裁的 antd-first + 全 TS；177 parity 与 RTL 仍要做 | §3.3；用户 D-2/D-3 已裁，成本省不下来多少、收益减半 |
| 方案 B（原地改造） | 省一个新包，但 Umi 的 `pages/layouts` 与现有 `pages/<name>/index.html` 冲突，重命名面覆盖全部 7 页，回滚更难 | §3.2；不推荐 |

**取舍结论**：成本主要在「21 个 JS 重写 + 1527 行 CSS 皮肤层 + 177 行 parity 清单」；收益是消除 7 份壳层复制、获得类型与统一组件，且用户已裁 antd-first。本 PRD 不写工期估算，用 §4 的批次出口判据控制投入；若 B1/B2 出口连续不达标，按 §4 回滚到旧页并在 §7 记录。

### 3.1 方案 A（推荐）：`apps/pc/web` 新建 Umi Max SPA + antd-first

**目录**

```text
apps/pc/web/
  .umirc.ts                 # hash 路由、publicPath、proxy、routes、mfsu:false
  package.json              # 脚本：typecheck/build/test/test:theme/test:parity/e2e/e2e:smoke
  tsconfig.json             # strict、jsx react-jsx、paths @/*
  playwright.config.ts      # 7 路由 E2E（B4）
  scripts/gen-parity.mjs    # 一次性从 p5-1 §5.2.1 台账解析出 parity.json
  test/
    parity.json             # 177 行：{page, oldId, kind, testid, action}
    parity.test.tsx         # 读 parity.json，按 kind 分组断言
  src/
    app.tsx                 # ConfigProvider(cyberTheme) + App + 全局守卫
    layouts/index.tsx       # 认证页裸布局 / 业务页 AppShell（侧栏+主区）
    pages/
      login/index.tsx
      onboarding/index.tsx
      overview/index.tsx
      library/index.tsx
      crawler/index.tsx
      sync/index.tsx
      recipes/index.tsx
    components/             # 页面级：表格列、状态格、抽屉内容、导入卡
    services/api.ts         # 由 ui.js 迁移：BASE、api、getJson、401 跳转
    services/feedback.ts    # antd App 的 message/modal 桥（替代 toast/dialog）
    setup/theme.tsx         # 照参考项目：cyberTheme + ConfigProvider 注入
    types/keeper.d.ts       # window.keeper 全局类型
    styles/
      tokens.generated.css  # 由 tools/gen 生成到此处（B0 改生成目标）
      components.css        # 现有 components.css 迁入（antd 覆写层）
```

**路由与布局**

| 路由 | 页面 | 布局 | 参数 |
|---|---|---|---|
| `/login` | 登录 | 裸布局（auth 卡片） | 无 |
| `/onboarding` | 首次运行 | 裸布局 | 无 |
| `/overview` | 概览 | AppShell（侧栏 4 项 + 主区） | 无 |
| `/library` | 资源 | AppShell | `view=byIp\|byPerson\|byFile`、`path=` |
| `/crawler` | 抓取 | AppShell | `tab=jobs\|pending\|subtitles\|sources` |
| `/sync` | 同步 | AppShell | 无 |
| `/recipes` | 配方库 | AppShell（侧栏高亮「抓取」） | `id=` |

- 根布局读 `useLocation()`：`/login`、`/onboarding` 渲染裸 `<Outlet/>`；其余渲染 `AppShell`（侧栏 `Menu`、页面标题条、`<Outlet/>`）。
- 侧栏导航用 `useNavigate()` + antd `Menu`，`selectedKeys` 按 path 前缀匹配；抓取徽标用 `Badge`。
- 深链保留：`#/crawler?tab=pending`、`#/recipes?id=xxx`、`#/library?view=byFile&path=xxx`。

**antd 组件映射（antd-first）**

| 现有 | 迁移后 | 保真措施 |
|---|---|---|
| `.btn` / `button.js` | `Button`（primary/ghost/danger/text，size small） | `ConfigProvider` 控件高度/圆角 + CSS `clip-path` 覆写 |
| `ui/table.js` + `pager.js` | `Table` + `rowSelection` + `pagination` | `locale.emptyText`、`onRow` 单击/双击、选中剪枝、列宽/对齐 |
| `ui/tabs.js` | `Tabs` + `Badge` 计数 | 选中下划线/颜色走 token，计数为 0 不显示 |
| `ui/chip.js` | `Segmented` 或 `Tag.CheckableTag` | 计数、当前项 `aria-pressed`、切角样式 |
| `ui/drawer.js` | `Drawer`（width 420/440/900） | 自定 header/footer、Esc、`onBeforeClose` 确认 |
| `ui/ui.js` 的 `toast/confirm/alert/prompt/form` | `App.useApp()` 的 `message` / `modal` + `Form` | danger 按钮、Esc/Enter、校验错误留在弹窗 |
| `ui/field.js` | `Form.Item` + `Input/Select/Textarea` | 字段 hint、错误位置、密码型 token 输入 |
| `ui/stat.js` | `Card` + `Statistic` | 四色卡、可点卡 `role=link`、键盘可达 |
| `ui/panel.js` | `Card` 标题 + extra | 标题/计数/右侧动作 |
| `ui/import-card.js` | `Card` + `Progress` + `List` | 复制进度、取消按钮、失败原因 |
| `.notice/.banner` | `Alert` | danger/warn/info 三色 |
| `.badge` | `Badge`/`Tag` | 侧栏角标、状态徽标 |
| `.empty` | `Empty` | 空态文案分「空库/筛选无结果/目录丢失」 |

**设计令牌接入（结构照参考项目，取值不复制）**

- **生成目标前移**：`tools/gen/src/index.ts` 的 `TOKENS_RENDERER_CSS` 从 `apps/pc/src/renderer/ui/tokens.generated.css` 改到 `apps/pc/web/src/styles/tokens.generated.css`；同步改 `tools/gen/src/targets/index.ts` 白名单、`tools/dev/src/check.mjs` 的 `GENERATED_DIRS`，`tools/gen/test/gen.test.ts` 的产物数仍为 6（B0 做，B4 不再依赖旧 renderer）。
- `packages/tokens/package.json` 增加导出 `"./generated": "./src/generated/tokens.generated.ts"`；web 用 `import { tokens } from '@keeper/tokens/generated'`，CSS 直接 `import './styles/tokens.generated.css'`。
- `src/setup/theme.tsx` 照参考项目 `web/src/setup/theme.tsx` 的写法：导出 `cyberColors`（从 `tokens` 映射出的语义色对象）与 `cyberTheme`（antd `ThemeConfig`），由 `src/app.tsx` 的 `rootContainer` 用 `<ConfigProvider theme={cyberTheme}>` 注入。
- `cyberTheme` 内容：
  - `theme.darkAlgorithm`；
  - `colorPrimary/colorInfo/colorLink` ← `tokens['ui.cyan']`；`colorError/colorWarning/colorSuccess` ← `ui.red/ui.yellow/ui.green`；
  - `colorBgLayout/colorBgContainer/colorBgElevated/colorBorder/colorText*` ← 对应 `ui.*`；
  - `fontFamily/fontSize/controlHeight/borderRadius` ← `ui.font`、`ui.space-*`、`ui.cut-*`（先取 `borderRadius: 0`，切角用 CSS `clip-path` 保留）；
  - `components.Table/Button/Modal/Drawer/Menu/Tabs` 覆写 header/rowHover/选中色。
- **映射口径**：72 个 token 全部要有落点——有 antd 槽位的进 `cyberTheme` 映射表（逐个等值断言），没有槽位的进 CSS 豁免清单（逐个断言 CSS 变量存在，如 `toast-*`、`dialog-max-height`、`touch-min`、部分 `ui.dur-*`）；不硬塞进无关槽位，也不复制十六进制色值。V-4 以 `72/72 accounted` 为通过条件，映射表与豁免清单都在 `src/setup/theme.tsx` 内维护。
- `tokens.generated.css` 继续作为 CSS 变量源，现有 `components.css` 改成 antd 的皮肤层（class 覆写），不手写第二份颜色。

**请求与鉴权**

- `services/api.ts` 从 `ui.js` 平移：`BASE`、`api()`、`getJson()`、`postJson()`、`del()`；保留 `x-keeper-token` 与 `content-type`。
- 401：`history.replace('/login')`（hash 路由下用 `navigate('/login', { replace: true })`，由 `app.tsx` 注入的 `setUnauthorizedHandler` 统一处理）。
- token：继续 `localStorage.keeper.token`；登录成功写入，登出/401 清除。
- `getJson` 的 fallback 语义保留，但新增 `apiOrThrow` 供需要区分 404/409 的页面使用（配方、删除、解绑等）。

**Electron 加载与构建（照参考项目 `desktop/src/main.ts` 的双形态）**

- 生产：`max build` 产出 `apps/pc/web/dist`；主进程用
  `const indexPath = join(import.meta.dirname, '../../web/dist/index.html'); await win.loadFile(indexPath, { hash: route })`。
  这里用 `import.meta.dirname`（与现 `main/index.ts:211` 的 `../../src/renderer/...` 同源），而不是参考项目的 `app.getAppPath()/../web/dist`——因为本仓 web 在 `apps/pc/web`，参考项目的 web 与 desktop 同级，照抄会指向不存在的 `apps/web`。
  若 Electron 当前版本不支持 `loadFile` 的 `hash` 选项，则退化为 `win.loadURL(pathToFileURL(indexPath).href + '#' + route)`。参考项目同位置用 `loadFile(indexPath, { search })`（`desktop/src/main.ts:214-216`）。
- **打包白名单**：`electron-builder.yml:6-10` 现有 `files` 只含 `apps/pc/dist/**`、`apps/pc/index.html`、`apps/pc/package.json`、`packages/**`，不含 `apps/pc/web/dist/**`；B0 必须补这一条，否则安装版加载不到 SPA（V-2 的 `Test-Path dist` 覆盖不到 asar，B4 另加安装版冒烟）。
- 开发：Umi dev 起在 8000（或 `.session/dev-web-port` 记录实际端口），主进程 `win.loadURL(`${devBase}/#${route}`)`；`max dev` 的 `proxy` 把 `/api`、`/sync` 转发到 7311。参考项目同位置 `loadURL(http://localhost:<webPort>/?…)`（`desktop/src/main.ts:232`）。
- `mfsu: false`：参考项目已证明 MFSU 在 hash 路由 + React.lazy 下会静默卡死；本项目 7 页，收益低。
- 启动分流：主进程保留 `getProgress/hasActiveSession` 计算 route，仅把「选 HTML 文件」改成「拼 hash」；SPA 内再加一层守卫兜底（onboarding 未完成访问业务页 → `/onboarding`；无 token 访问业务页 → `/login`）。

**测试**

- `apps/pc/web/package.json` 在 B0 固定七个脚本：`typecheck: tsc --noEmit`、`build: max build`、`test: vitest run`（禁止裸 `vitest`，避免 `pnpm -r test` 挂住）、`test:theme: vitest run src/setup/theme.test.tsx`、`test:parity: vitest run test/parity.test.tsx`、`e2e: playwright test`、`e2e:smoke: playwright test -g "login smoke"`。
- `apps/pc/web` 加 `vitest + @testing-library/react + @testing-library/user-event + jsdom`；mock `fetch` 与 `window.keeper`。
- 每个页面至少一组「渲染 → 点击 → 请求 → 反馈」测试；轮询用 fake timers 断言启动/清理；深链用 `MemoryRouter`/`createMemoryHistory`。
- **旧测试按批替换**：B1 删/换 `pages`/`login` 相关旧断言，B2 换 overview/library，B3 换 crawler/recipes/sync，B4 删剩余源码正则文件（不做「B4 统一删」）；后端 `node:test` 全程保留。
- `test/parity.json` 由 `scripts/gen-parity.mjs` 从 p5-1 §5.2.1 台账解析生成（B0 建脚本与 schema，人工核对一次；B2/B3 只补本批页面的 `testid`）：`{ page, oldId, kind: 'control'|'container'|'copy', testid, action?: 'click'|'input'|'select' }`；`test:parity` 读 `PARITY_PAGES` 环境变量（缺省全部），按 kind 分组断言。
- Playwright 分两级：B0 只跑 `e2e:smoke`（最小 `/login`，dev/prod 双形态不白屏）；B4 跑 `e2e` 全 7 路由，截图存 `artifacts/ui-parity/` 供用户签收。

### 3.2 方案 B：原地改造 `apps/pc/src/renderer`

- 做法：把 `src/renderer` 直接改成 Umi 的 `pages/layouts` 结构，保留路径；`package.json` 加 Umi 依赖与脚本。
- 改动面：Umi 约定 `src/pages` 与现有 `pages/<name>/index.html` 冲突，需要大量重命名；`main/index.ts` 的 `loadFile` 路径也要改。
- 取舍：路径连续，但目录语义混乱、回滚困难；不推荐。

### 3.3 方案 C：只换壳层，保留手写 DOM 组件

- 做法：React 只做路由/布局，页面内部继续 `mountTable`、`el()` 操作 DOM。
- 取舍：迁移量小，但与「antd-first + 全量 TS」目标冲突，React 与手写 DOM 混用会带来生命周期/内存泄漏；不推荐。

**推荐**：Q-1 A + Q-2 A + 方案 A。理由是参考项目已在 Electron + hash + 相对 publicPath 上验证；`apps/pc/web` 让 Umi 约定与主进程/preload 解耦；antd-first 通过生成令牌 + 皮肤层保真，避免视觉重做。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| 参考项目的 Electron 路由/构建约束 | `D:\Seed\sound-control-tool\web\.umirc.ts` 第 4–11 行注释与配置 |
| 参考项目的 antd 主题写法 | `D:\Seed\sound-control-tool\web\src\setup\theme.tsx` 第 32–71 行 |
| 参考项目的 Umi 布局/Outlet 写法 | `D:\Seed\sound-control-tool\web\src\layouts\index.tsx` 第 6、82 行 |
| 参考项目的 Electron 双形态加载 | `D:\Seed\sound-control-tool\desktop\src\main.ts` 第 214–216 行（生产 `loadFile`）、第 232 行（开发 `loadURL`） |
| 177 个 id（控件/容器/文案）的行为契约 | `docs/prds/20261224123941-p5-1-crawler-render/index.md` §5.2.1（逐页台账） |
| 令牌生成规则 | `tools/gen/src/targets/tokens.ts` 第 17–28 行；`packages/tokens/src/tokens.json` |
| 各页交互原始契约 | `docs/prds/20261220220000_Begin/ui/pc/pages/<page>/index.md` 对应小节 |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 基建 | `apps/pc/web` 骨架与七个脚本；Umi 配置（hash/publicPath/proxy/mfsu:false）；`setup/theme.tsx` + 72 键落点映射；`services/api.ts`；`types/keeper.d.ts`；`scripts/gen-parity.mjs` 与 `test/parity.json` schema；最小 `/login`；`tools/gen` 的 renderer CSS 目标改到 `web/src/styles`；`electron-builder.yml` 加 `apps/pc/web/dist/**`；主进程改 `import.meta.dirname` 路径并支持 dev URL + hash | V-1、V-2、V-4、V-3a 全过；`file://` 下最小页不白屏且 fetch 7311 成功；`Test-Path apps\pc\web\dist\index.html` 为 True；`pnpm --filter @keeper/pc-web test:theme` 输出 `72/72 accounted` | 主进程保留旧 `loadFile` 分支；删 `apps/pc/web` 即回滚；gen 目标改回旧路径即恢复 |
| B1 壳层与入口 | AppShell（侧栏/标题条/徽标）、裸布局、路由守卫；迁登录、首次运行两页；401/锁定/二维码/引导四步 parity；按批替换 login 相关旧测试 | `/login`、`/onboarding` 的 RTL 用例通过；启动分流三分支正确（V-5、V-6、V-7、V-8）；旧页仍可回退 | 主进程切回旧 `login/onboarding` 页面 |
| B2 资源与概览 | 迁 overview、library；antd Table 承接三视图、勾选条、导入卡、深链 `view/path`；概览四卡与摘要；填 overview/library 的 parity 行 | 本批页面 parity `control` 全部可交互、`container/copy` 存在/文案相等；V-9、V-14 通过；本批「antd 覆写清单 + 差异例外表」交用户签收；按批替换 overview/library 旧测试 | 主进程切回旧 overview/library |
| B3 抓取/配方/同步 | 迁 crawler（四 Tab、任务/待确认/字幕批量、干跑抽屉）、recipes（详情/复制/导入/试跑/启停）、sync（设备/拒收/配对二维码）；填三页 parity 行 | 本批 parity 全过；V-10、V-13、V-14 通过；本批「antd 覆写清单 + 差异例外表」交用户签收；轮询 cleanup 用例通过；按批替换三页旧测试 | 主进程切回旧三页 |
| B4 收口 | 全 7 路由 `e2e`、安装版冒烟、用户截图签收、删除旧 `src/renderer` 与剩余源码正则测试、清理 gen/check 旧路径、`pnpm check` 收口 | V-3、V-11（177/177）、V-12、V-15 全过；`Test-Path apps\pc\src\renderer` 为 False；`pnpm check` 末行 `check 全部通过` 且 `pnpm -r test` 无交互等待 | 恢复旧目录（B4 前先打 tag/备份分支） |

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| F-1 | Umi Max SPA 骨架 + hash 路由 + Electron 加载 | V-1、V-2、V-3a | B0 |
| F-2 | antd 主题：72 个 token 全部有落点（主题或 CSS 豁免） | V-4 | B0 |
| F-3 | 启动分流（onboarding/login/overview）与路由守卫 | V-5、V-6 | B1 |
| F-4 | 登录页（密码/回车/锁定/二维码倒计时） | V-7 | B1 |
| F-5 | 首次运行四步（目录/账号/配对码/完成） | V-8 | B1 |
| F-6 | 概览页（四卡、最近入库、任务/同步摘要、快捷键） | V-9、V-14 | B2 |
| F-7 | 资源页（三视图、勾选条、导入、重建、深链） | V-9、V-14 | B2 |
| F-8 | 抓取页（四 Tab、任务/待确认/字幕动作、干跑抽屉） | V-10、V-13、V-14 | B3 |
| F-9 | 配方库（编辑详情/复制/导入/试跑/启停/未保存确认） | V-10、V-14 | B3 |
| F-10 | 同步页（设备/拒收/配对二维码/倒计时） | V-10 | B3 |
| F-11 | 177 个 id（控件/容器/文案）parity 清单 | V-11 | B2–B4 |
| F-12 | 旧渲染层删除 + 全量门 | V-12、V-15 | B4 |
| F-13 | 7 路由 E2E 冒烟与安装版加载 | V-3、V-15 | B4 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | web 包类型检查通过 | `pnpm --filter @keeper/pc-web typecheck` → exit 0，末行无 `error TS` |
| V-2 | 生产构建成功且只有一个入口 | `pnpm --filter @keeper/pc-web build` → exit 0；`Test-Path apps\pc\web\dist\index.html` → `True` |
| V-3 | Electron 能加载 SPA 且 7 条路由都渲染 | B4：`pnpm --filter @keeper/pc-web e2e` 跑 7 条路由，每条 `page.goto` 后 `[data-testid=app-shell]` 或 auth 卡片可见、console error 为 0 |
| V-3a | B0 最小页双形态不白屏 | B0：`pnpm --filter @keeper/pc-web e2e:smoke` → 生产 `file://` 与 dev `http://localhost:<port>/#/login` 各 1 条，页面标题/登录按钮可见、console error 为 0 |
| V-4 | 72 个 token 全部有落点 | `pnpm --filter @keeper/pc-web test:theme` → 输出 `72/72 accounted`、exit 0；用例读 `tokens.generated.ts`：每个 token 要么在 `cyberTheme` 映射表且值相等，要么在 CSS 豁免清单且 `tokens.generated.css` 中存在对应变量；同时读 `src/setup/theme.tsx` 文本，断言无十六进制色值字面量（不手抄色值） |
| V-5 | 无 token 访问业务页跳登录；401 跳登录 | RTL：mock `/api/...` 401 → `location.hash === '#/login'`；访问 `#/library` 无 token → 同上 |
| V-6 | onboarding 未完成访问业务页跳引导 | mock `/api/onboarding/state {completed:false}` → `#/onboarding`；完成后回 `#/overview` |
| V-7 | 登录页四态（正常/错误/锁定/二维码过期） | RTL 4 条用例通过；回车提交、锁定期输入禁用、过期后「重新生成」出现 |
| V-8 | 首次运行四步与 409 续跑 | RTL：目录→账号→配对→完成；`/api/account` 409 后仍能进第 3 步 |
| V-9 | 概览/资源深链与空态 | RTL：`#/library?view=byFile&path=x` 打开对应抽屉；目录丢失显示「重新选择目录」；`#/library?view=byPerson` 无勾选列 |
| V-10 | 抓取/配方/同步关键动作 | RTL：字幕批量只对 failed/no_match；配方编辑先拉详情、复制走 POST、未保存关闭需确认；配对过期置灰、解除拒收有 Toast |
| V-11 | 177 个 id parity，按三类分别断言 | `pnpm --filter @keeper/pc-web test:parity` 读 `apps/pc/web/test/parity.json`：`kind=control` 断言存在且可交互（click/input/select 后仍在 DOM）；`kind=container` 只断言存在；`kind=copy` 断言文案相等；输出 `177/177 (control/container/copy)`，任一类缺失即 fail；B2/B3 用 `PARITY_PAGES=<本批页面>` 只跑本批 |
| V-12 | 旧渲染层删除且全量门通过 | B4：`Test-Path apps\pc\src\renderer` → `False`；`cd d:\Seed\video-keeper; pnpm check` → 末行 `check 全部通过`，且 `pnpm -r test` 无交互等待、正常退出 |
| V-13 | 轮询生命周期正确 | RTL + fake timers：任务列表 2s、导入 500ms 各 1 条用例；组件卸载后推进 5s，断言 fetch 调用次数不再增加（clearInterval 生效） |
| V-14 | 深链全形态 | RTL 3 条：`#/crawler?tab=pending` 落在待确认 Tab；`#/recipes?id=xxx` 打开对应配方抽屉；`#/library?view=byFile&path=x` 打开文件抽屉；再各加 1 条参数非法时的兜底 |
| V-15 | 安装版能加载 SPA | B4：`pnpm exec electron-builder --dir` 后启动产物，7 条路由各截 1 张图（或 Playwright Electron），断言不白屏；`electron-builder.yml` 的 `files` 含 `apps/pc/web/dist/**` |

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| antd-first 视觉漂移 | 表格/按钮/抽屉换成 antd 后间距、切角、选中色与现在不一致 | 令牌映射 + 皮肤层覆写 + 7 页截图由用户签收；覆写面按 279 个现有 class、参考项目 59 处 `.ant-` 的量级估；不达标就回退该组件到自定义 CSS，但 `data-testid` 不变，parity/RTL 不重算 |
| `file://` 白屏 | hash 路由/资源绝对路径/`publicPath` 配错；或安装版 asar 没打进 `web/dist` | B0 最小页先验证 dev/prod 双形态；`publicPath: './'`、`hash: true`；`electron-builder.yml` 加 `apps/pc/web/dist/**`；B4 用 `electron-builder --dir` 实机加载（V-15） |
| 开发期跨域 | Umi dev 8000 请求 7311 被 CORS 拦 | Umi `proxy` 转发 `/api`、`/sync`；API_BASE 在 dev 用空串；生产用绝对地址 |
| 177 个 id 漏迁 | 页面重写时少按钮/少状态 | `parity.json` 三类清单 + `data-testid` + V-11 机判；缺一条即 fail |
| 轮询/监听泄漏 | 组件卸载后仍 2s 拉任务、500ms 拉导入 | `useEffect` cleanup + fake timers 用例断言 clearTimeout/clearInterval（V-13） |
| antd Table 行为差异 | 服务端分页、跨页勾选、双击行、行内按钮冒泡 | 受控 `rowSelection` + `onRow` + `stopPropagation`；RTL 覆盖翻页清勾选、双击、行内操作 |
| Umi/MFSU 与 Electron | dev 路由懒加载卡死、构建产物加载失败 | `mfsu: false`；B0 用最小页锁定版本；构建产物用 Electron 实机加载验证 |
| 旧测试大面积失效 | 删除 renderer 后源码正则测试红 | 按批替换（B1/B2/B3 各自删本批旧测试），B4 删剩余；`pnpm check` 每批必须绿 |
| 生成器把旧目录写回来 | B4 删 `src/renderer` 后 `pnpm gen` 仍生成 `tokens.generated.css`，与 V-12 的 `Test-Path=False` 互斥 | B0 先把 `TOKENS_RENDERER_CSS` 改到 `apps/pc/web/src/styles/`，同步改白名单/`GENERATED_DIRS`/gen 测试；B4 只删目录，不再改生成目标 |
| 双份维护周期过长 | Q-4 选 B（双跑） | 默认 Q-4 A；若双跑，设一个版本上限并写进 §7 遗留 |
| preload 类型漂移 | 页面用 `window.keeper` 方法名拼错 | `types/keeper.d.ts` 单一来源，从 `preload/index.ts` 手工对齐；typecheck 捕获 |

## 7 已裁结论与遗留

**已裁（2026-12-24，用户）**

| 编号 | 结论 |
|---|---|
| D-1 | PRD 主题与目录：`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa` |
| D-2 | UI 组件策略：**antd-first 重写**（不是保留 CSS 组件为主） |
| D-3 | 落地节奏：**一次切 SPA，内部按 B0–B4 四批推进** |
| D-4 | 测试策略：**RTL 重写渲染测试**，后端 `node:test` 保留 |
| D-5 | 生产加载：**`file://` + hash 路由 + `publicPath: './'`**，照参考项目 `loadFile`；开发用 `loadURL` 起 Umi dev |
| D-6 | 令牌接入：结构照参考项目的 `src/setup/theme.tsx` + `ConfigProvider`；色值从 `@keeper/tokens` generated TS 读取，不手抄 |
| D-7 | Umi 应用目录：**`apps/pc/web`**，旧 `apps/pc/src/renderer` 在 B4 删除 |
| D-8 | 旧多页删除时机：**B4 验收通过后一次性删除**，不做长期双跑 |
| D-9 | 令牌映射口径：**72 个 token 全部有落点**——有 antd 槽位的进 `cyberTheme`，无槽位的进 CSS 豁免清单；不追求「全部进主题」的假映射 |

**遗留待确认**

1. Q-5 开发期跨域按 §0 推荐用 Umi `proxy`，若实施中发现 `/sync` 代理不适配再切后端 CORS。
2. Q-6 启动首屏按 §0 推荐由主进程计算 hash，若 `loadFile` 的 `hash` 选项不可用则退化为 `loadURL`。
3. Q-7 版本锁 `@umijs/max 4.7.17` / `antd 5.21` / `react 18.3`，B0 验证 Node 24 下可跑；升级另开 PRD。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用。本 PRD 不含预先设计代码；Umi 配置、主题映射与目录骨架在 B0 开工时按 §3.1 落盘。
