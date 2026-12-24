# P5.2 PC 渲染层迁移 UmiJS Max + React + TS 单页应用 — 测试用例（testcase）

> 设计档：全量｜N：3
> 来源 PRD：`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/index.md`（已定稿，唯一需求源）
> 编写者：senior-sdet
> 独立性声明：本席未参与 P5.2 PRD 起草，也未参与 §7 的 D-1..D-9 九项裁定；本文件只依 `index.md`（已定稿）§5.2 的 16 个 V 逐条折用例，只记录测试设计与判据。本席**不改 PRD**、**不写 spec / plan**、**不改业务代码与测试文件**（未新建、未修改 `apps/pc/**`、`packages/**`、`tools/**` 任何文件）；本席无命令授权，**未跑任何命令**，故文中所有「现状」均以 `path:line` 原文为本席已读证据，所有「待建」均为未落地项。
> 被测件：仓库 `d:\Seed\video-keeper` 的 P5.2 交付面 —— 待建 `apps/pc/web`（Umi Max SPA：`.umirc.ts`、`src/app.tsx`、`src/layouts/index.tsx`、7 个 `src/pages/*/index.tsx`、`src/setup/theme.tsx`、`src/services/api.ts`、`src/styles/*`、`test/parity.json`、`test/parity.test.tsx`、`playwright.config.ts`）、`apps/pc/src/main/index.ts`（加载与启动分流）、`apps/pc/package.json`、`electron-builder.yml`、`packages/tokens/package.json`、`tools/gen/src/{index.ts,targets/index.ts,targets/tokens.ts}`、`tools/dev/src/check.mjs`、`apps/pc/test/**`；不含 `apps/crawler` 业务逻辑、`apps/android`、后端 API 语义。
> 依据件：`docs/prds/20261224193911-p5-2-pc-renderer-umi-spa/index.md`（唯一需求源）；177 id 台账 `docs/prds/20261224123941-p5-1-crawler-render/index.md` §5.2.1（`index.md:359-366` 每页 id 数）；现状渲染层 `apps/pc/src/renderer/**`（迁移前契约基线）；令牌唯一源 `packages/tokens/src/tokens.json` 与其生成物 `packages/tokens/src/generated/tokens.generated.{ts,css}`。
> 执行环境：Windows 10/11 + PowerShell 5 + Node 24 + pnpm 12.6.0（`package.json:4`「  "packageManager": "pnpm@12.6.0",」）；命令一律在仓库根 `d:\Seed\video-keeper` 执行；web 包固定七个脚本（`spec.md:80`「`e2e:smoke: playwright test tests/e2e/smoke.spec.ts`」，spec 已按评审把 PRD 的 `-g "login smoke"` 改为文件级选择）。
> 交付签名：testcase｜senior-sdet｜设计期基线（本席无命令授权，未跑命令，签名待执行人按 §7.1 复跑后回填）

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| 命令写法 | 只用 `;` 分隔，不用 `&&`、`??`、bash 语法；`$LASTEXITCODE` 必须在命令后立刻读 | PowerShell 5 不解析 `&&` |
| 判据只认三样 | 命令退出码 / 末行或指定输出串 / 具名断言命中数 | 不接受「功能正常」「看着对」；每条判据都给了可复跑命令与期望值 |
| 断言命名 | RTL / E2E / 主题 / parity 用例的 `it()` / `test()` 标题必须含本文 TC 号（如 `TC-013`），跑完用 `Select-String -Pattern 'TC-013'` 至少命中 1 | 否则 exit 0 只证明「没报错」，不证明「这条跑了」 |
| 类型三分 | 正例 = 合法输入下正面要求成立；负例 = 非法输入/故障环境下有可观察拒绝或失败面；边界 = 正常与异常的分界取值、两态交界、能力上限 | 本文负例 + 边界 37 条 ≥ 正例 16 条（见 §5.3） |
| 判据来源 | 「直引」= PRD 明文可机判（V 判据原话、§3.1 做法、§4 批次出口、D-1..D-9）；「派生」= PRD 未写细节，本席按 PRD 意图 + 现状契约补的可机判形态，**需开发确认**，分歧进 §6 | 与 P5.1 同范式（`docs/prds/20261224123941-p5-1-crawler-render/testcase.md:26`） |
| 变更注入型（突变）用例 | 标「突变」的 TC 要求：先人为注入该缺陷跑一次**必须红**，还原后再跑**必须绿** | 只证明「绿」不能证明这条用例抓得住缺陷；突变是判别力证据（见 §5.4） |
| 现状基线不得写成已存在 | §0 基线表逐条带 `path:line`；凡仓库里没有的一律在 TC 前置里写「待建」 | 本文件不写任何「已实现」的推测句 |
| 时间类一律 fake timers | 2s 任务轮询、500ms 导入轮询、二维码倒计时、锁定倒计时全部用 `vi.useFakeTimers()` 推进，不真等 | 真等 2s/5s 会让用例不稳定且慢 |
| 不测项 | PRD §2 非目标与 §3.3 不推荐方案，出现即越界用例，清单见 §4 | 例：不测后端 CORS 分支、不测红点/窄屏 |
| 术语 | 见附录 A（中文解释非空） | — |

仓库现状基线（逐条带锚，本席已读原文核实；**不得把下列任何一项写成「已存在」**）：

| # | 事实 | 锚 |
|---|---|---|
| 1 | `apps/pc/web` 目录**不存在**（整条 Umi 链路待建） | Glob `apps/pc/web/**` → `No file found` |
| 2 | workspace 通配只有 `apps/*` 一级，`apps/pc/web` 不在收纳范围 | `pnpm-workspace.yaml:2`「  - 'apps/*'」 |
| 3 | `@keeper/tokens` 只导出 `.`，没有 `./generated` | `packages/tokens/package.json:6`「  "exports": { ".": "./src/index.ts" }」 |
| 4 | `@keeper/tokens` 现状导出的 `tokens` 是 JSON default，不是 generated TS | `packages/tokens/src/index.ts:1`「export { default as tokens } from './tokens.json' with { type: 'json' }」 |
| 5 | 生成 TS 已有 72 个键，形如 `export const tokens = {` + `"ui.cyan": "#5EF6FF",` | `packages/tokens/src/generated/tokens.generated.ts:2`「export const tokens = {」、`:37`「  "ui.cyan": "#5EF6FF",」；取数命令 `(Select-String -Path .\packages\tokens\src\generated\tokens.generated.ts -Pattern '^  "').Count` → `72` |
| 6 | CSS 变量名规则是「去 `ui.` 前缀 + `.`→`-`」 | `tools/gen/src/targets/tokens.ts:13`「export function cssVarName(key: string): string {」、`:14`「  return `--${key.replace(/^ui\./, '').replaceAll('.', '-')}`」 |
| 7 | 无 antd 槽位的令牌确实存在（CSS 豁免候选） | `packages/tokens/src/generated/tokens.generated.ts:70-74`「  "ui.toast-opacity": "72%",」…「  "ui.dialog-max-height": "80vh",」；CSS 侧 `packages/tokens/src/generated/tokens.generated.css:61`「  --touch-min: 44px;」、`:70`「  --toast-opacity: 72%;」 |
| 8 | 生成器仍把 renderer CSS 写到**旧目录** | `tools/gen/src/index.ts:19`「const TOKENS_RENDERER_CSS = 'apps/pc/src/renderer/ui/tokens.generated.css'」、`:33`「    const d = writeGenerated(TOKENS_RENDERER_CSS, TOKENS_SRC, renderTokensCss(), '/*')」 |
| 9 | 生成白名单含旧 renderer 路径 | `tools/gen/src/targets/index.ts:7`「  'apps/pc/src/renderer/ui/tokens.generated.css',」 |
| 10 | check 的 `GENERATED_DIRS` 含旧 renderer 路径（gen-dirty / gen-diff 只盯这里） | `tools/dev/src/check.mjs:7`「  'apps/pc/src/renderer/ui/tokens.generated.css',」、`:12`「  { name: 'gen-dirty', cmd: 'git', args: ['diff', '--exit-code', '--', ...GENERATED_DIRS], needsTrackedGenerated: true },」 |
| 11 | 生成器产物数被测试锁死为 6（改目标目录不改数量，B0 可平移） | `tools/gen/test/gen.test.ts:12`「  assert.equal(outputs.length, 6)」 |
| 12 | 打包白名单**不含** `apps/pc/web/dist/**`，含一个旧骨架入口 `apps/pc/index.html` | `electron-builder.yml:7-9`「  - apps/pc/dist/**」/「  - apps/pc/index.html」/「  - apps/pc/package.json」 |
| 13 | 主进程现状按 page 名拼旧多页路径 | `apps/pc/src/main/index.ts:211`「  await win.loadFile(join(import.meta.dirname, `../../src/renderer/pages/${page}/index.html`))」 |
| 14 | 启动分流三分支已存在（onboarding / login / overview） | `apps/pc/src/main/index.ts:207-209`「  const page = db && getProgress(db).completed」…「    : 'onboarding'」 |
| 15 | 主窗口 1180×760 且沙箱三项已开 | `apps/pc/src/main/window.ts:10`「    width: 1180,」、`:16-18`「      contextIsolation: true,」/「      nodeIntegration: false,」/「      sandbox: true,」 |
| 16 | 现状 401 处理是整页 replace 到旧 login 页 | `apps/pc/src/renderer/ui/ui.js:23-25`「  if (res.status === 401) {」/「    location.replace('../login/index.html')」 |
| 17 | token 存 `localStorage.keeper.token`，API 基址硬编码 7311 | `apps/pc/src/renderer/ui/ui.js:8`「export const BASE = 'http://127.0.0.1:7311'」、`:10`「export const sessionToken = () => localStorage.getItem('keeper.token') ?? ''」 |
| 18 | 读 `apps/pc/src/renderer` 的旧测试共 **6** 个文件（PRD §3.3 只点名 5 个，漏 `ui-tokens`） | `apps/pc/test/pages.test.ts:7`、`apps/pc/test/crawler-pages.test.ts:7`、`apps/pc/test/sync-pages.test.ts:7`、`apps/pc/test/recipes-page.test.ts:17`、`apps/pc/test/controls-wiring.test.ts:7`、`apps/pc/test/ui-tokens.test.ts:7`「const renderer = join(root, 'apps', 'pc', 'src', 'renderer')」 |
| 19 | 旧令牌门禁把「渲染层不得出现 hex / rgba / ms 字面量、不得有 border-radius」写成了断言 | `apps/pc/test/ui-tokens.test.ts:11-13`「const HEX = /#[0-9a-fA-F]{3,8}\b/」…、`:58`「  assert.ok(!css.includes('border-radius'), '主题零圆角：不允许 border-radius')」 |
| 20 | 任务轮询 2s 用 `setTimeout` 自续，导入轮询 500ms 用 `setInterval` | `apps/pc/src/renderer/pages/crawler/crawler.js:201`「  jobsPollTimer = setTimeout(() => void loadJobs(true), 2000)」；`apps/pc/src/renderer/pages/library/library.js:660-662`「    importTimer = setInterval(() => {」/「      void refreshImports()」/「    }, 500)」 |
| 21 | 深链参数现状各自用 `URLSearchParams(location.search)` 解析，且已定非法值兜底 | `crawler.js:38-41`「  const tab = new URLSearchParams(location.search).get('tab')」/「  return TABS.includes(tab ?? '') ? tab : 'jobs'」；`library.js:31-32`「  const view = params.get('view')」/「  return VIEWS.includes(view ?? '') ? view : 'byIp'」；`recipes.js:37`「  deepLink: new URLSearchParams(location.search).get('id'),」 |
| 22 | 配方深链未命中给「可读提示」而不是静默 | `recipes.js:148-154`「  if (state.deepLink !== null) {」…「  else {」/「    el('import-hint').hidden = false」 |
| 23 | `?path=` 存在时优先落 `byFile`（概览最近入库跳转依赖） | `library.js:29-30`「  // 概览「最近入库」点进来带 ?path=：必须落到按文件视图才能定位那一行」/「  if (params.get('path') !== null) return 'byFile'」 |
| 24 | 登录锁定态：禁用输入/提交/刷新 + 「已锁定，还需 X 分 Y 秒」 | `login.js:35-41`「function applyLock(remainSeconds) {」…、`:36`「  setError('lock-hint', formatLock(remainSeconds))」、`:25`「  return `已锁定，还需 ${Math.floor(remainSeconds / 60)} 分 ${remainSeconds % 60} 秒`」 |
| 25 | 登录二维码过期文案与「重新生成」复现 | `login.js:114-116`「      qrEl.classList.add('expired')」/「      checkCodeEl.textContent = '二维码已过期，请重新生成'」/「      refreshEl.hidden = false」 |
| 26 | 登录错误文案与回车提交 | `login.js:80`「      setError('error', '用户名或密码不正确')」、`:97-102`「for (const input of [usernameEl, passwordEl]) {」…`event.key !== 'Enter'` |
| 27 | 引导页 409 续跑点（账号已存在不卡死） | `onboarding.js:235`「    const accountExists = created.status === 409 && created.body.error === 'E_ACCOUNT_EXISTS'」 |
| 28 | 引导四步的分步提交接口 | `onboarding.js:193`「    const r = await postJson('/api/onboarding/step', { step: 1, payload: { resourceRoot } })」、`:240`「{ step: 2 }」、`:267`「{ step: 3 }」、`:285`「{ step: 4 }」 |
| 29 | 字幕批量只对 failed/no_match 可点 | `crawler.js:261`「        const retryable = row.state === 'failed' || row.state === 'no_match'」 |
| 30 | 配方抽屉未保存关闭先确认；复制=新建（走 create，id 可改） | `recipes.js:206-207`「  void confirmDialog({」/「    title: '有未保存的修改',」；`:482`「/** 复制 = 新建：拉原配方详情，把 id 行改成 -copy，抽屉按 create 打开且 id 可改 */」 |
| 31 | 同步页解除拒收成功给 Toast；配对二维码过期换「重新生成」 | `sync.js:95`「  toast('已解除：手机下次同步会重新上传')」；`sync.js:183-184`「    el('pair-qr').classList.add('expired')」/「    el('pair-check').textContent = '二维码已过期，请重新生成'」 |
| 32 | 资源目录丢失空态文案是「重新选择目录」 | `library.js:81-82`「  if (state.rootLost) {」/「    empty.textContent = '资源目录丢失或没有权限，请重新选择目录'」 |
| 33 | `byPerson` 视图隐藏类型筛选（勾选条/筛选条差异） | `library.js:66-67`「  el('kind-chips').hidden = state.view === 'byPerson'」/「  el('role-bar').hidden = state.view !== 'byPerson'」 |
| 34 | 概览四卡已带深链参数（V-14 的上游入口） | `overview.js:11-14`「{ id: 'stat-ip', … goto: '../library/index.html?view=byIp' }」…「{ id: 'stat-pending', … goto: '../crawler/index.html?tab=pending' }」 |
| 35 | 全量门末行与步骤序列 | `tools/dev/src/check.mjs:11-15`「typecheck → gen-dirty → gen → gen-diff → test」、`:36`「  console.log('check 全部通过')」 |
| 36 | Electron 版本（决定 `loadFile` 是否支持 `hash` 选项 → V-3a 的退化分支） | `apps/pc/package.json:10`「    "electron": "44.4.5"」 |
| 37 | 旧骨架入口页仍在打包白名单且自带 hex 色值（迁移后无引用） | `apps/pc/index.html:7`「      html, body { margin: 0; height: 100%; background: #101014; color: #f2f2f5; …」、`:18`「        <p>P1 骨架：窗口、托盘、主进程服务已就绪</p>」 |

---

## 1 R 表（需求点 → PRD 依据锚）

> 每条 R 的锚 ≥ 2 项且来自 ≥ 2 个不同文件：一项是 PRD `index.md`（V 编号 + 节号 + 原文短句），另一项是仓库代码 `path:line`（附该行原文子串）。
> 路径约定：`index.md` = 本目录 PRD（唯一需求源）；`p5-1/index.md` = `docs/prds/20261224123941-p5-1-crawler-render/index.md`；代码锚写仓库相对路径。
> 编号与 V 一一对应（V-3a 用 R3a）。

| R | 需求点 | PRD 依据锚（V + 节 + 原文 + 代码/依据件） | 对应 TC |
|---|---|---|---|
| R1 | web 包类型检查通过：`tsc --noEmit` 在 strict 下 exit 0、输出无 `error TS`；且新包被 workspace 收纳、可被 `--filter @keeper/pc-web` 选中 | V-1；§2 目标 2；`index.md:328`「`pnpm --filter @keeper/pc-web typecheck` → exit 0，末行无 `error TS`」；`index.md:126`「`tsc --noEmit` 严格模式通过」；`pnpm-workspace.yaml:2`「  - 'apps/*'」 | TC-001、TC-002、TC-003 |
| R2 | 生产构建成功且只有一个入口：`max build` exit 0；`apps/pc/web/dist/index.html` 存在；产物为相对路径（`publicPath: './'`）+ hash 路由 + 关 MFSU | V-2；§0 Q-1 A；§3.1 生产加载；`index.md:329`「`pnpm --filter @keeper/pc-web build` → exit 0；`Test-Path apps\pc\web\dist\index.html` → `True`」；`index.md:252`「`const indexPath = join(import.meta.dirname, '../../web/dist/index.html'); await win.loadFile(indexPath, { hash: route })`」；`electron-builder.yml:7`「  - apps/pc/dist/**」（现状不含 web/dist） | TC-004、TC-005、TC-006 |
| R3 | Electron 能加载 SPA 且 7 条路由都渲染：每条 `page.goto` 后 `[data-testid=app-shell]` 或 auth 卡片可见、console error 为 0；页面切换不整页刷新 | V-3；§2 目标 1；§3.1 路由表；`index.md:330`「`pnpm --filter @keeper/pc-web e2e` 跑 7 条路由，每条 `page.goto` 后 `[data-testid=app-shell]` 或 auth 卡片可见、console error 为 0」；`index.md:125`「7 条路由（`/login`、`/onboarding`、`/overview`、`/library`、`/crawler`、`/sync`、`/recipes`）全部由 hash 路由承接，页面切换不整页刷新」；`apps/pc/src/main/index.ts:211`「  await win.loadFile(join(import.meta.dirname, `../../src/renderer/pages/${page}/index.html`))」（现状是整页重载） | TC-045、TC-046、TC-047 |
| R3a | B0 最小页双形态不白屏：`file://` 与 dev `http://localhost:<port>/#/login` 各 1 条；标题/登录按钮可见、console error 为 0；`loadFile` 不支持 `hash` 时退化 `loadURL(fileURL + '#' + route)` 仍可用 | V-3a；§4 B0 出口；`index.md:331`「生产 `file://` 与 dev `http://localhost:<port>/#/login` 各 1 条，页面标题/登录按钮可见、console error 为 0」；`index.md:254`「若 Electron 当前版本不支持 `loadFile` 的 `hash` 选项，则退化为 `win.loadURL(pathToFileURL(indexPath).href + '#' + route)`」；`apps/pc/package.json:10`「    "electron": "44.4.5"」 | TC-007、TC-008、TC-009 |
| R4 | 72 个 token 全部有落点：`test:theme` 输出 `72/72 accounted`；每个 token 要么在 `cyberTheme` 映射表且值等值，要么在 CSS 豁免清单且 `tokens.generated.css` 有对应变量；`src/setup/theme.tsx` 无 hex 字面量 | V-4；§0 Q-3 A / D-6 / D-9；`index.md:332`「`pnpm --filter @keeper/pc-web test:theme` → 输出 `72/72 accounted`、exit 0」；`index.md:239`「72 个 token 全部要有落点——有 antd 槽位的进 `cyberTheme` 映射表（逐个等值断言），没有槽位的进 CSS 豁免清单」；`packages/tokens/src/generated/tokens.generated.ts:2`「export const tokens = {」；`tools/gen/src/targets/tokens.ts:14`「  return `--${key.replace(/^ui\./, '').replaceAll('.', '-')}`」 | TC-010、TC-011、TC-012、TC-013 |
| R5 | 无 token 访问业务页跳登录；401 跳登录：RTL mock 401 → `location.hash === '#/login'`；`#/library` 无 token → 同上；token 被清 | V-5；§3.1 请求与鉴权；`index.md:333`「RTL：mock `/api/...` 401 → `location.hash === '#/login'`；访问 `#/library` 无 token → 同上」；`index.md:245`「401：`history.replace('/login')`（hash 路由下用 `navigate('/login', { replace: true })`，由 `app.tsx` 注入的 `setUnauthorizedHandler` 统一处理）」；`apps/pc/src/renderer/ui/ui.js:23-24`「  if (res.status === 401) {」/「    location.replace('../login/index.html')」 | TC-014、TC-015、TC-016、TC-017 |
| R6 | onboarding 未完成访问业务页跳引导：mock `/api/onboarding/state {completed:false}` → `#/onboarding`；完成后回 `#/overview`；状态接口失败不得死循环 | V-6；§3.1 启动分流；`index.md:334`「mock `/api/onboarding/state {completed:false}` → `#/onboarding`；完成后回 `#/overview`」；`index.md:258`「SPA 内再加一层守卫兜底（onboarding 未完成访问业务页 → `/onboarding`；无 token 访问业务页 → `/login`）」；`apps/pc/src/main/index.ts:207-209`「  const page = db && getProgress(db).completed」…「    : 'onboarding'」 | TC-018、TC-019、TC-020 |
| R7 | 登录页四态（正常/错误/锁定/二维码过期）：4 条 RTL 通过；回车提交、锁定期输入禁用、过期后「重新生成」出现 | V-7；§5.1 F-4；`index.md:335`「RTL 4 条用例通过；回车提交、锁定期输入禁用、过期后「重新生成」出现」；`index.md:313`「F-4｜登录页（密码/回车/锁定/二维码倒计时）｜V-7｜B1」；`apps/pc/src/renderer/pages/login/login.js:36`「  setError('lock-hint', formatLock(remainSeconds))」、`:115`「      checkCodeEl.textContent = '二维码已过期，请重新生成'」 | TC-021、TC-022、TC-023、TC-024、TC-025 |
| R8 | 首次运行四步与 409 续跑：目录→账号→配对→完成；`/api/account` 409 后仍能进第 3 步；刷新后按 state 落在下一步 | V-8；§5.1 F-5；`index.md:336`「RTL：目录→账号→配对→完成；`/api/account` 409 后仍能进第 3 步」；`index.md:314`「F-5｜首次运行四步（目录/账号/配对码/完成）｜V-8｜B1」；`onboarding.js:235`「    const accountExists = created.status === 409 && created.body.error === 'E_ACCOUNT_EXISTS'」 | TC-026、TC-027、TC-028 |
| R9 | 概览/资源深链与空态：`#/library?view=byFile&path=x` 打开对应抽屉；目录丢失显示「重新选择目录」；`#/library?view=byPerson` 无勾选列 | V-9；§5.1 F-6/F-7；`index.md:337`「`#/library?view=byFile&path=x` 打开对应抽屉；目录丢失显示「重新选择目录」；`#/library?view=byPerson` 无勾选列」；`index.md:316`「F-7｜资源页（三视图、勾选条、导入、重建、深链）｜V-9、V-14｜B2」；`library.js:82`「    empty.textContent = '资源目录丢失或没有权限，请重新选择目录'」、`:66`「  el('kind-chips').hidden = state.view === 'byPerson'」 | TC-029、TC-030、TC-031 |
| R10 | 抓取/配方/同步关键动作：字幕批量只对 failed/no_match；配方编辑先拉详情、复制走 POST、未保存关闭需确认；配对过期置灰、解除拒收有 Toast | V-10；§5.1 F-8/F-9/F-10；`index.md:338`「RTL：字幕批量只对 failed/no_match；配方编辑先拉详情、复制走 POST、未保存关闭需确认；配对过期置灰、解除拒收有 Toast」；`index.md:317-319`（F-8/F-9/F-10 三行）；`crawler.js:261`「        const retryable = row.state === 'failed' || row.state === 'no_match'」；`recipes.js:206`「  void confirmDialog({」、`:482`（复制=新建）；`sync.js:95`「  toast('已解除：手机下次同步会重新上传')」 | TC-032、TC-033、TC-034、TC-035 |
| R11 | 177 个 id parity，按三类分别断言：`kind=control` 存在且可交互、`kind=container` 只存在、`kind=copy` 文案相等；输出 `177/177 (control/container/copy)`；`PARITY_PAGES` 只跑本批 | V-11；§3.1 测试；§5.1 F-11；`index.md:339`「`kind=control` 断言存在且可交互（click/input/select 后仍在 DOM）；`kind=container` 只断言存在；`kind=copy` 断言文案相等；输出 `177/177 (control/container/copy)`」；`index.md:266`「`{ page, oldId, kind: 'control'|'container'|'copy', testid, action?: 'click'|'input'|'select' }`」；`p5-1/index.md:366`「| 合计 | 177 | 177 | 0 |」与 `:359-365`（crawler 42 / library 33 / recipes 29 / overview 25 / onboarding 26 / sync 15 / login 7） | TC-042、TC-043、TC-044 |
| R12 | 旧渲染层删除且全量门通过：`Test-Path apps\pc\src\renderer` → `False`；`pnpm check` 末行 `check 全部通过`；`pnpm -r test` 无交互等待；生成目标/白名单/`GENERATED_DIRS` 不再指旧路径 | V-12；§4 B4；§6 风险「生成器把旧目录写回来」；`index.md:340`「`Test-Path apps\pc\src\renderer` → `False`；`cd d:\Seed\video-keeper; pnpm check` → 末行 `check 全部通过`」；`index.md:357`「B0 先把 `TOKENS_RENDERER_CSS` 改到 `apps/pc/web/src/styles/`，同步改白名单/`GENERATED_DIRS`/gen 测试」；`tools/gen/src/index.ts:19`「const TOKENS_RENDERER_CSS = 'apps/pc/src/renderer/ui/tokens.generated.css'」；`tools/dev/src/check.mjs:7`「  'apps/pc/src/renderer/ui/tokens.generated.css',」 | TC-048、TC-049、TC-050 |
| R13 | 轮询生命周期正确：任务列表 2s、导入 500ms 各 1 条；卸载后推进 5s，fetch 调用次数不再增加 | V-13；§6 风险「轮询/监听泄漏」；`index.md:341`「RTL + fake timers：任务列表 2s、导入 500ms 各 1 条用例；组件卸载后推进 5s，断言 fetch 调用次数不再增加（clearInterval 生效）」；`index.md:353`「组件卸载后仍 2s 拉任务、500ms 拉导入」；`crawler.js:201`「  jobsPollTimer = setTimeout(() => void loadJobs(true), 2000)」；`library.js:660-662`「    importTimer = setInterval(() => {」…「    }, 500)」 | TC-036、TC-037、TC-038 |
| R14 | 深链全形态：`#/crawler?tab=pending`、`#/recipes?id=xxx`、`#/library?view=byFile&path=x` 各 1 条 + 参数非法各 1 条兜底 | V-14；§3.1 深链保留；`index.md:342`「RTL 3 条：`#/crawler?tab=pending` 落在待确认 Tab；`#/recipes?id=xxx` 打开对应配方抽屉；`#/library?view=byFile&path=x` 打开文件抽屉；再各加 1 条参数非法时的兜底」；`index.md:208`「深链保留：`#/crawler?tab=pending`、`#/recipes?id=xxx`、`#/library?view=byFile&path=x`」；`crawler.js:38-41`「  const tab = new URLSearchParams(location.search).get('tab')」…「  return TABS.includes(tab ?? '') ? tab : 'jobs'」；`library.js:31-32`「  const view = params.get('view')」/「  return VIEWS.includes(view ?? '') ? view : 'byIp'」；`recipes.js:148-154`（未命中给可读提示） | TC-039、TC-040、TC-041 |
| R15 | 安装版能加载 SPA：`pnpm exec electron-builder --dir` 后启动产物，7 条路由不白屏；`electron-builder.yml` 的 `files` 含 `apps/pc/web/dist/**` | V-15；§6 风险「`file://` 白屏」；`index.md:343`「`pnpm exec electron-builder --dir` 后启动产物，7 条路由各截 1 张图（或 Playwright Electron），断言不白屏；`electron-builder.yml` 的 `files` 含 `apps/pc/web/dist/**`」；`index.md:350`「安装版 asar 没打进 `web/dist`」；`electron-builder.yml:6-10`（现状 files 四行，无 web/dist） | TC-051、TC-052、TC-053 |

**R 计数**：16 行（R1、R2、R3、R3a、R4..R15）。每行至少两项依据锚且跨 ≥ 2 个文件（`index.md` + 代码/依据件），无游离 R（每行都在 §2 的 V 覆盖表里被收口）。

---

## 2 V 覆盖表（验收项 → 折成的 R → 对应 TC）

> 首列严格对齐 PRD §5.2 的 V 全集：`index.md:328-343` 共 16 行（V-1..V-15，其中 V-3 与 V-3a 是两条独立判据）。一行不漏、不新增 PRD 没有的 V。

| V | 判据摘要（PRD 原文锚） | 折成的 R | 对应 TC |
|---|---|---|---|
| V-1 | web 包类型检查通过：`pnpm --filter @keeper/pc-web typecheck` → exit 0、末行无 `error TS`（`index.md:328`） | R1 | TC-001、TC-002、TC-003 |
| V-2 | 生产构建成功且只有一个入口：build exit 0 + `Test-Path apps\pc\web\dist\index.html` → `True`（`index.md:329`） | R2 | TC-004、TC-005、TC-006 |
| V-3 | Electron 能加载 SPA 且 7 条路由都渲染，每路由壳层或 auth 卡片可见、console error 0（`index.md:330`） | R3 | TC-045、TC-046、TC-047 |
| V-3a | B0 最小页双形态不白屏：生产 `file://` 与 dev `http://localhost:<port>/#/login` 各 1 条（`index.md:331`） | R3a | TC-007、TC-008、TC-009 |
| V-4 | 72 个 token 全部有落点：`test:theme` 输出 `72/72 accounted`、exit 0，且 `theme.tsx` 无十六进制字面量（`index.md:332`） | R4 | TC-010、TC-011、TC-012、TC-013 |
| V-5 | 无 token 访问业务页跳登录；401 跳登录（`location.hash === '#/login'`）（`index.md:333`） | R5 | TC-014、TC-015、TC-016、TC-017 |
| V-6 | onboarding 未完成访问业务页跳引导；完成后回 `#/overview`（`index.md:334`） | R6 | TC-018、TC-019、TC-020 |
| V-7 | 登录页四态（正常/错误/锁定/二维码过期）4 条用例通过（`index.md:335`） | R7 | TC-021、TC-022、TC-023、TC-024、TC-025 |
| V-8 | 首次运行四步与 409 续跑（`index.md:336`） | R8 | TC-026、TC-027、TC-028 |
| V-9 | 概览/资源深链与空态（`#/library?view=byFile&path=x`、目录丢失、`byPerson` 无勾选列）（`index.md:337`） | R9 | TC-029、TC-030、TC-031 |
| V-10 | 抓取/配方/同步关键动作（字幕批量、配方详情/复制/未保存确认、配对过期、解除拒收 Toast）（`index.md:338`） | R10 | TC-032、TC-033、TC-034、TC-035 |
| V-11 | 177 个 id parity 按三类断言，输出 `177/177 (control/container/copy)`（`index.md:339`） | R11 | TC-042、TC-043、TC-044 |
| V-12 | 旧渲染层删除且全量门通过：`Test-Path` → `False`；`pnpm check` 末行 `check 全部通过`（`index.md:340`） | R12 | TC-048、TC-049、TC-050 |
| V-13 | 轮询生命周期正确：2s / 500ms 各 1 条，卸载后推进 5s fetch 不再增加（`index.md:341`） | R13 | TC-036、TC-037、TC-038 |
| V-14 | 深链全形态 3 条 + 参数非法兜底（`index.md:342`） | R14 | TC-039、TC-040、TC-041 |
| V-15 | 安装版能加载 SPA：`electron-builder --dir` 后 7 路由不白屏，`files` 含 `apps/pc/web/dist/**`（`index.md:343`） | R15 | TC-051、TC-052、TC-053 |

覆盖完整性：16 行逐行对应 `index.md:328-343`，无缺项、无新增；16 个 R 全部被一行 V 收口，无幽灵行。

三点说明（含口径判断，分歧进 §6）：

1. **V-3 与 V-3a 分开做**：V-3 是 B4 的 7 路由全量 E2E（`index.md:330`），V-3a 是 B0 的最小页双形态冒烟（`index.md:331`）。二者的执行时机、用例文件（`e2e` vs `e2e:smoke`）与失败含义都不同，故拆成 R3 / R3a 两组，不合并。
2. **V-11 的 `control/container/copy` 三类分布数 PRD 未给**，只给了总数 177 与输出格式（`index.md:339`）。本席按「三类之和 = 177 + 每页数对账 42/33/29/25/26/15/7」判（TC-044），三类各自应有多少留作 §6 P-5，不自行编数。
3. **V-13 与 V-14 的深链/轮询用例落在页面批次执行**（B2 的 library、B3 的 crawler），但判据编号仍按 V 记；批次列只表示「最早可执行窗口」，不代表判据放宽。

---

## 3 用例明细

### 3.0 用例总览

| TC | 覆盖（V/R） | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|
| TC-001 | V-1 / R1 | B0 | 正例 | 直引 |
| TC-002 | V-1 / R1 | B0 | 负例 | 直引 |
| TC-003 | V-1 / R1 | B0 | 边界 | 派生 |
| TC-004 | V-2 / R2 | B0 | 正例 | 直引 |
| TC-005 | V-2 / R2 | B0 | 负例 | 派生 |
| TC-006 | V-2 / R2 | B0 | 边界 | 直引 |
| TC-007 | V-3a / R3a | B0 | 正例 | 直引 |
| TC-008 | V-3a / R3a | B0 | 负例 | 派生 |
| TC-009 | V-3a / R3a | B0 | 边界 | 直引 |
| TC-010 | V-4 / R4 | B0 | 正例 | 直引 |
| TC-011 | V-4 / R4 | B0 | 负例 | 直引 |
| TC-012 | V-4 / R4 | B0 | 边界 | 直引 |
| TC-013 | V-4 / R4 | B0 | 边界 | 派生 |
| TC-014 | V-5 / R5 | B1 | 正例 | 直引 |
| TC-015 | V-5 / R5 | B1 | 负例 | 直引 |
| TC-016 | V-5 / R5 | B1 | 边界 | 派生 |
| TC-017 | V-5 / R5 | B1 | 边界 | 派生 |
| TC-018 | V-6 / R6 | B1 | 正例 | 直引 |
| TC-019 | V-6 / R6 | B1 | 负例 | 派生 |
| TC-020 | V-6 / R6 | B1 | 边界 | 派生 |
| TC-021 | V-7 / R7 | B1 | 正例 | 直引 |
| TC-022 | V-7 / R7 | B1 | 负例 | 直引 |
| TC-023 | V-7 / R7 | B1 | 负例 | 直引 |
| TC-024 | V-7 / R7 | B1 | 边界 | 直引 |
| TC-025 | V-7 / R7 | B1 | 边界 | 派生 |
| TC-026 | V-8 / R8 | B1 | 正例 | 直引 |
| TC-027 | V-8 / R8 | B1 | 负例 | 直引 |
| TC-028 | V-8 / R8 | B1 | 边界 | 派生 |
| TC-029 | V-9 / R9 | B2 | 正例 | 直引 |
| TC-030 | V-9 / R9 | B2 | 负例 | 直引 |
| TC-031 | V-9 / R9 | B2 | 边界 | 直引 |
| TC-032 | V-10 / R10 | B3 | 正例 | 直引 |
| TC-033 | V-10 / R10 | B3 | 负例 | 直引 |
| TC-034 | V-10 / R10 | B3 | 负例 | 派生 |
| TC-035 | V-10 / R10 | B3 | 边界 | 直引 |
| TC-036 | V-13 / R13 | B3 | 正例 | 直引 |
| TC-037 | V-13 / R13 | B3 | 边界 | 直引 |
| TC-038 | V-13 / R13 | B3 | 负例 | 派生 |
| TC-039 | V-14 / R14 | B2 | 正例 | 直引 |
| TC-040 | V-14 / R14 | B2 | 负例 | 直引 |
| TC-041 | V-14 / R14 | B2 | 边界 | 派生 |
| TC-042 | V-11 / R11 | B2–B4 | 正例 | 直引 |
| TC-043 | V-11 / R11 | B2–B4 | 负例 | 派生 |
| TC-044 | V-11 / R11 | B2–B4 | 边界 | 直引 |
| TC-045 | V-3 / R3 | B4 | 正例 | 直引 |
| TC-046 | V-3 / R3 | B4 | 负例 | 派生 |
| TC-047 | V-3 / R3 | B4 | 边界 | 派生 |
| TC-048 | V-12 / R12 | B4 | 正例 | 直引 |
| TC-049 | V-12 / R12 | B4 | 负例 | 直引 |
| TC-050 | V-12 / R12 | B4 | 边界 | 派生 |
| TC-051 | V-15 / R15 | B4 | 正例 | 直引 |
| TC-052 | V-15 / R15 | B4 | 负例 | 直引 |
| TC-053 | V-15 / R15 | B4 | 边界 | 派生 |

合计 53 条：正例 16、负例 18、边界 19（负例 + 边界 = 37 ≥ 正例 16）；直引 35、派生 18。逐条算式见 §5.3。

编号与排序口径（避免误读）：TC 号从 `TC-001` 起**连续无缺号无重号**，到 `TC-053` 收口；编号按 **V 顺序**排（V-1、V-2、V-3a、V-4..V-10、V-13、V-14、V-11、V-3、V-12、V-15），**不按批次顺序**排。因此 §3.3（B2）里的 TC-039..TC-041 编号大于紧接着 §3.4（B3）的 TC-032..TC-038 —— 这不是错号，是「同一页面的深链用例归到该页批次」的结果；批次与用例的对应以 §5.2 为准。

---

### 3.1 B0 明细（TC-001 .. TC-013）

> 本批测试文件：`apps/pc/web/src/setup/theme.test.tsx`（V-4，待建）、`apps/pc/web/tests/e2e/smoke.spec.ts`（V-3a，待建）、`apps/pc/web/.umirc.ts` 配置断言（V-2 边界，待建）。`apps/pc/web` 整目录**不存在**（§0 基线 1）。

#### TC-001 web 包 typecheck 在 strict 下 exit 0
- 覆盖：V-1 / R1（F-1）
- 前置：`apps/pc/web` 待建；`pnpm-workspace.yaml:2`「  - 'apps/*'」是否收纳 `apps/pc/web` 见 §6 P-1；脚本名按 PRD 固定七个（`index.md:262`）
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm -r list --depth -1 | Select-String '@keeper/pc-web'`
  3. `pnpm --filter @keeper/pc-web typecheck; $LASTEXITCODE`
  4. `$out = pnpm --filter @keeper/pc-web typecheck 2>&1; ($out | Select-String 'error TS').Count`
  5. `Select-String -Path .\apps\pc\web\tsconfig.json -Pattern '"strict":\s*true'`
  6. `Select-String -Path .\apps\pc\web\package.json -Pattern '"typecheck": "tsc --noEmit"'`
- 预期：新包被 workspace 收纳并被 filter 选中；`tsc --noEmit` 在 `strict` 下零错误；脚本口径与 PRD 一字不差（不是 `tsc -p tsconfig.json` 那类会产出文件的写法）
- 判据：
  - 步骤 2 命中 ≥ 1（未命中即 P-1 成立，后续 V 全部不可执行）
  - 步骤 3 末值 = `0`
  - 步骤 4 输出 = `0`（`error TS` 计数为 0，不是「末行无 error TS 但中间有」）
  - 步骤 5 命中 ≥ 1；步骤 6 命中 ≥ 1
  - 反向：`apps/pc/web` 下任一 `.tsx` 留 `any` 显式标注不被当作失败（PRD 未禁 `any`，本席不擅自加严）
- 给开发的建议：把 `apps/pc/web` 加进 `pnpm-workspace.yaml`（如追加 `'apps/pc/*'` 一条），否则 `pnpm --filter @keeper/pc-web` 会以 `No projects matched the filters` 失败并连带 V-2/V-3/V-3a/V-4/V-11 全部不可执行（§6 P-1）。

#### TC-002 typecheck 有判别力：注入一个类型错误必须红
- 覆盖：V-1 / R1（F-1）
- 前置：TC-001 通过
- 步骤：
  1. 在 `apps/pc/web/src/services/api.ts` 末尾临时追加 `const probe: number = 'x'`
  2. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc-web typecheck; $LASTEXITCODE`
  3. 删除该行（`git checkout -- apps/pc/web/src/services/api.ts` 由执行人跑，本席不跑 `checkout`）
  4. 重跑步骤 2
- 预期：注入后必红、还原后必绿；红时输出含 `error TS2322`（或同类赋值错误码）并给出文件与行
- 判据：
  - 注入态：步骤 2 末值 ≠ `0`，且输出命中 `error TS` ≥ 1，且命中 `api.ts`
  - 还原态：步骤 4 末值 = `0`
  - 突变记录：把两次的末值与首条 `error TS` 行抄进本批送审说明（作为「这条用例抓得住类型错误」的证据）
- 给开发的建议：不要把 `skipLibCheck`/`noEmitOnError: false` 以外的手段用来「让 typecheck 变绿」；若必须降噪，只允许 `skipLibCheck: true`，并在 PR 说明里写明。

#### TC-003 typecheck 边界：全仓 `-r typecheck` 与 per-file 豁免不得绕过 strict
- 覆盖：V-1 / R1（F-1）
- 前置：TC-001 通过；`package.json:11`「    "typecheck": "pnpm -r typecheck"」
- 步骤：
  1. `cd d:\Seed\video-keeper; pnpm -r typecheck; $LASTEXITCODE`
  2. `Select-String -Path .\apps\pc\web\tsconfig.json -Pattern 'strictNullChecks|noImplicitAny|"strict":\s*false|exclude'`
  3. `Select-String -Path .\apps\pc\web\**\*.tsx -Pattern '@ts-nocheck|@ts-ignore' -List`
  4. `Select-String -Path .\apps\pc\web\src\types\keeper.d.ts -Pattern 'declare global|interface Window'`
- 预期：全仓 typecheck 含新包且 exit 0；`strict` 不得被 `strict:false` 或 `strictNullChecks:false` 局部关掉；`@ts-nocheck` 零命中；`window.keeper` 类型单点声明（`index.md:359`「`types/keeper.d.ts` 单一来源，从 `preload/index.ts` 手工对齐；typecheck 捕获」）
- 判据：
  - 步骤 1 末值 = `0`，且输出里出现新包名（`Select-String '@keeper/pc-web'` 命中 ≥ 1，证明 `-r` 真的带上了它）
  - 步骤 2 只允许命中 `"strict": true`；命中 `"strict": false` 或 `strictNullChecks": false` 即 fail
  - 步骤 3 命中 = `0`（`@ts-ignore` 允许但需在 PR 说明逐条列，`@ts-nocheck` 一律 fail）
  - 步骤 4 命中 ≥ 1
  - 边界口径：`exclude` 只允许排除 `dist`、`node_modules`、`src/.umi`，不得排除 `src/pages/**`
- 给开发的建议：`src/.umi` 是 Umi 生成目录，必须排除但**不得**因此把整个 `src` 排除；把 `exclude` 写成显式四项并加注释。

#### TC-004 生产构建 exit 0 且 dist 只有一个入口
- 覆盖：V-2 / R2（F-1）
- 前置：TC-001 通过；`apps/pc/web/dist` 待建
- 步骤：
  1. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc-web build; $LASTEXITCODE`
  2. `Test-Path apps\pc\web\dist\index.html`
  3. `(Get-ChildItem apps\pc\web\dist -Recurse -Filter index.html).Count`
  4. `(Get-ChildItem apps\pc\web\dist -Filter *.js -Recurse | Measure-Object).Count`
- 预期：构建成功；`dist/index.html` 存在；全 `dist` 只有 1 个 `index.html`（单入口）；JS 资源存在但入口唯一
- 判据：
  - 步骤 1 末值 = `0`
  - 步骤 2 输出 = `True`
  - 步骤 3 输出 = `1`（出现第 2 个 `index.html` 即违反「只保留一个 index.html」，`index.md:125`「只保留一个 `index.html`」）
  - 步骤 4 输出 ≥ 1
  - 反向：`apps/pc/index.html`（旧骨架页，§0 基线 37）不计入步骤 3，本 TC 不要求删它，但残留记 §6 P-3
- 给开发的建议：`max build` 默认会输出 `dist/index.html`；若开了 `hash: true` 文件名带指纹，属正常，不要在 `electron-builder` 里再配一次 `publicPath`。

#### TC-005 构建产物必须是相对路径（突变：改回绝对 publicPath 必须红）
- 覆盖：V-2 / R2（F-1）
- 前置：TC-004 通过；`index.md:371`「**`file://` + hash 路由 + `publicPath: './'`**」
- 步骤：
  1. `Select-String -Path .\apps\pc\web\.umirc.ts -Pattern "publicPath:\s*'\./'"`；`Select-String -Path .\apps\pc\web\.umirc.ts -Pattern "history:\s*\{\s*type:\s*'hash'"`；`Select-String -Path .\apps\pc\web\.umirc.ts -Pattern 'mfsu:\s*false'`
  2. `(Select-String -Path .\apps\pc\web\dist\index.html -Pattern 'src="/').Count`
  3. `(Select-String -Path .\apps\pc\web\dist\index.html -Pattern 'src="\./').Count`
  4. 突变：把 `.umirc.ts` 的 `publicPath: './'` 改成 `publicPath: '/'`，重跑构建与步骤 2、3；然后还原
- 预期：正常态 `index.html` 的资源引用全是 `./` 前缀；绝对 `/` 前缀为 0；突变态必须出现绝对前缀（证明步骤 2 有判别力）
- 判据：
  - 步骤 1 三条各命中 ≥ 1
  - 步骤 2 输出 = `0`
  - 步骤 3 输出 ≥ 1
  - 突变态：步骤 2 输出 ≥ 1（用例抓得住「`file://` 下绝对路径必然 404」这个失败面）
  - 还原后步骤 2 复跑 = `0`
- 给开发的建议：`file://` 下 `/umi.js` 会被解析成盘符根 `/umi.js` 而 404，这正是白屏的主因；除 `publicPath` 外，`assetsPublicPath`、`favicon` 路径同样要相对，构建后扫一遍 `dist/**/*.html` 不要只看 `index.html`。

#### TC-006 构建配置边界：hash / publicPath / mfsu 三项齐备且产物无 MFSU 残留
- 覆盖：V-2 / R2（F-1）
- 前置：TC-004、TC-005 通过
- 步骤：
  1. `Select-String -Path .\apps\pc\web\.umirc.ts -Pattern "hash:\s*true"`
  2. `(Get-ChildItem apps\pc\web\dist -Recurse -Filter *.mfsu* -ErrorAction SilentlyContinue | Measure-Object).Count`
  3. `(Select-String -Path .\apps\pc\web\dist\index.html -Pattern 'history.*browser|window\.routerBase').Count`
  4. `Select-String -Path .\apps\pc\web\.umirc.ts -Pattern 'proxy' -Context 0,6`
- 预期：`hash: true` 与 `mfsu: false` 生效；产物无 `.mfsu` 缓存目录；`index.html` 不出现 browser history 相关注入；dev 代理把 `/api`、`/sync` 转 7311
- 判据：
  - 步骤 1 命中 ≥ 1
  - 步骤 2 输出 = `0`
  - 步骤 3 输出 = `0`
  - 步骤 4 命中 ≥ 1，且命中行上下文里同时出现 `'/api'` 与 `'/sync'`、目标 `7311`（`index.md:351`「Umi `proxy` 转发 `/api`、`/sync`；API_BASE 在 dev 用空串；生产用绝对地址」）
  - 反向：`proxy` 存在但 `target` 不是 7311 即 fail（防代理指向别处后 dev 冒烟假绿）
- 给开发的建议：`mfsu: false` 是硬要求（`index.md:257`「参考项目已证明 MFSU 在 hash 路由 + React.lazy 下会静默卡死」），别为了 dev 冷启速度打开；`proxy` 只在 dev server 生效，生产走绝对 `http://127.0.0.1:7311`，两处基址别混。

#### TC-007 最小页双形态冒烟：`file://` 与 dev URL 各 1 条不白屏
- 覆盖：V-3a / R3a（F-1）
- 前置：TC-004 通过；`pnpm --filter @keeper/pc-web e2e:smoke` 待建（`spec.md:80`「`e2e:smoke: playwright test tests/e2e/smoke.spec.ts`」）
- 步骤：
  1. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc-web e2e:smoke; $LASTEXITCODE`
  2. `Select-String -Path .\apps\pc\web\tests\e2e\smoke.spec.ts -Pattern 'TC-007'`
  3. 读 `test-results/**` 或 Playwright 报告里的两条用例名
- 预期：两条用例都过——①生产形态用 `file://` 打开 `dist/index.html` 并带 `#/login`；②dev 形态打开 `http://localhost:<port>/#/login`；两者标题与登录按钮可见、console error 为 0
- 判据：
  - 步骤 1 末值 = `0`，报告里 `passed` = 2、`failed` = 0
  - 步骤 2 命中 ≥ 1
  - 每条用例内断言：`page.title()` 非空且含「守藏」（`index.md:331` 要求「页面标题/登录按钮可见」）；`[data-testid=login-submit]`（或 PRD 定义的等价 testid）`toBeVisible()`；监听 `page.on('console')` 与 `page.on('pageerror')` 收集的 error 数 = 0
  - `file://` 那条必须是 `file://` 协议（断言 `page.url().startsWith('file://')`），不允许用 `http://localhost` 冒充生产形态
- 给开发的建议：Playwright 打开 `file://` 需要 `--allow-file-access-from-files` 之外别无他法，fetch 到 7311 还要后端在跑；冒烟里对 `/api/onboarding/state` 建议走真实 7311（`index.md:298`「`file://` 下最小页不白屏且 fetch 7311 成功」），拿不到就 fail 而不是跳过。

#### TC-008 冒烟负例：hash 缺失或资源 404 必须被判红
- 覆盖：V-3a / R3a（F-1）
- 前置：TC-007 通过
- 步骤：
  1. 突变 A：主进程分支改成 `win.loadFile(indexPath)`（不带 `hash`），重跑 `pnpm --filter @keeper/pc-web e2e:smoke`
  2. 突变 B：把 `dist/index.html` 的 `src="./umi.js"` 临时改成 `src="/umi.js"`，重跑同命令
  3. 还原 A、B 后重跑
- 预期：A、B 两种缺陷下冒烟必须红（白屏或 console error > 0）；还原后必绿
- 判据：
  - 突变 A：末值 ≠ `0`，或失败断言命中「login-submit not visible」；若 A 仍绿，说明用例没有真正校验 hash 落点，判本 TC fail（这就是 PASS 假绿）
  - 突变 B：`pageerror`/`console error` 计数 ≥ 1，末值 ≠ `0`
  - 还原后末值 = `0`
  - 两次突变的失败截图/日志留 `apps/pc/web/test-results/**` 并在送审说明点名文件
- 给开发的建议：把「hash 缺失」当边界而非常态——主进程永远拼 route，`loadFile` 的 `hash` 选项与 `loadURL` 拼接两条路径都要覆盖，别只测一条。

#### TC-009 冒烟边界：`loadFile` 不支持 `hash` 时退化 `loadURL` 仍不白屏
- 覆盖：V-3a / R3a（F-1）
- 前置：TC-007 通过；`apps/pc/package.json:10`「    "electron": "44.4.5"」
- 步骤：
  1. `Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'loadFile|loadURL' -Context 0,2`
  2. 断言之二选一：实现里要么 `loadFile(indexPath, { hash: route })`，要么 `loadURL(pathToFileURL(indexPath).href + '#' + route)`
  3. 用实际选中的那条跑 `pnpm --filter @keeper/pc-web e2e:smoke`
  4. `Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'app\.getAppPath\(\)'`
- 预期：只有一条加载路径在生效（不是两条同时写死），且冒烟通过；路径解析用 `import.meta.dirname` 而非参考项目的 `app.getAppPath()/../web`
- 判据：
  - 步骤 1 命中 ≥ 1，且两条形态不同时出现为「二选一双活」（同时存在即 fail，除非有 `if (supportsHash)` 显式分支）
  - 步骤 3 末值 = `0`
  - 步骤 4 命中 = `0`（`index.md:253`「而不是参考项目的 `app.getAppPath()/../web/dist`——因为本仓 web 在 `apps/pc/web`，参考项目的 web 与 desktop 同级，照抄会指向不存在的 `apps/web`」）
  - 若走退化分支，断言 URL 里 `#` 前是 `file://` 且 `#` 后是 `/login`（不能出现 `%23` 双重编码）
- 给开发的建议：优先 `loadFile(..., { hash })`；一旦发现 Electron 版本不吃 `hash`，退化分支要 `pathToFileURL` 而不是手拼 `file:///`，否则 Windows 反斜杠会拼出无效 URL。

#### TC-010 主题映射 `72/72 accounted` 且 exit 0
- 覆盖：V-4 / R4（F-2）
- 前置：`apps/pc/web/src/setup/theme.tsx` 与 `theme.test.tsx` 待建；`packages/tokens/package.json:6` 现状无 `./generated` 导出（§0 基线 3）
- 步骤：
  1. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc-web test:theme; $LASTEXITCODE`
  2. `Select-String -Path .\apps\pc\web\src\setup\theme.test.tsx -Pattern 'TC-010'`
  3. `(Select-String -Path .\packages\tokens\src\generated\tokens.generated.ts -Pattern '^  "').Count`
- 预期：测试输出末段含 `72/72 accounted`、exit 0；`accounted` 的分母来自 `Object.keys(tokens).length`，与生成物键数一致
- 判据：
  - 步骤 1 末值 = `0`，输出正则 `72/72 accounted` 命中 ≥ 1
  - 步骤 2 命中 ≥ 1
  - 步骤 3 输出 = `72`（分母口径对账：PRD `index.md:38`「输出 `tokens=72`」）
  - 输出里必须能区分两个桶（映射数 + 豁免数），两个桶相加 = 72；只打印一个总数即 fail
- 给开发的建议：`test:theme` 要能单独跑（`vitest run src/setup/theme.test.tsx`），不依赖 Umi 运行时；`tokens` 从 `@keeper/tokens/generated` 导入，先从 `packages/tokens/package.json` 加 `"./generated": "./src/generated/tokens.generated.ts"`（`index.md:231`）。

#### TC-011 主题负例（突变）：`theme.tsx` 出现 hex 字面量必须红
- 覆盖：V-4 / R4（F-2）
- 前置：TC-010 通过
- 步骤：
  1. 在 `apps/pc/web/src/setup/theme.tsx` 临时把 `colorPrimary: tokens['ui.cyan']` 改成 `colorPrimary: '#5EF6FF'`
  2. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc-web test:theme; $LASTEXITCODE`
  3. 还原后重跑
- 预期：注入态必红（命中「无十六进制色值字面量」断言），还原后必绿；错误信息点名 `theme.tsx` 与该行
- 判据：
  - 注入态：末值 ≠ `0`，失败断言名含 `no hex literal`（或等价），且消息含 `#5EF6FF`
  - 还原态：末值 = `0`，仍输出 `72/72 accounted`
  - 反向保护：`rgba(...)` 也要判红（旧门禁口径 `apps/pc/test/ui-tokens.test.ts:12`「const RGBA = /\brgba?\(/」），`tokens['ui.cyan']` 这类引用不算字面量
- 给开发的建议：禁令只针对「字面量」，`tokens['ui.overlay']` 本身是 `rgba(6,6,12,.72)` 的字符串值，实现里别把合法的 token 值误判成手抄色值；判定要扫源码文本而不是扫运行期值。

#### TC-012 主题边界：CSS 豁免清单逐项存在，且与映射表互斥
- 覆盖：V-4 / R4（F-2）
- 前置：TC-010 通过；变量命名规则 `tools/gen/src/targets/tokens.ts:14`「  return `--${key.replace(/^ui\./, '').replaceAll('.', '-')}`」
- 步骤：
  1. `Select-String -Path .\apps\pc\web\src\setup\theme.tsx -Pattern 'EXEMPT|豁免' -Context 0,20`
  2. 对清单里每个 key，按命名规则换算成 `--xxx` 后在 CSS 里查：`Select-String -Path .\apps\pc\web\src\styles\tokens.generated.css -Pattern '--touch-min: 44px;'`、`'--dur-spin: 1400ms;'`、`'--toast-opacity: 72%;'`、`'--dialog-max-height: 80vh;'`
  3. 交集检查：把映射表 key 集合与豁免清单 key 集合求交集
- 预期：豁免清单非空（至少含 `ui.touch-min`、`ui.dur-90/160/200/240/300/spin`、`ui.toast-*`、`ui.dialog-max-height` 这些 antd 无槽位的项）；每个豁免项在 CSS 里都能找到同名变量；两桶零交集
- 判据：
  - 步骤 1 命中 ≥ 1，且清单以 `as const` 数组或 `ReadonlySet` 形式在 `theme.tsx` 内维护（`index.md:239`「映射表与豁免清单都在 `src/setup/theme.tsx` 内维护」）
  - 步骤 2 四条命令各命中 ≥ 1；对清单做全量循环时缺失数 = `0`
  - 步骤 3 交集大小 = `0`（同一 token 两边都登记 → 重复计数，`72/72` 就是假的）
  - 边界：`ui.dur-*` 只允许部分进豁免（antd 有 `motionDurationMid` 等槽位的先映射），豁免理由要写成行内注释
- 给开发的建议：豁免不是「懒得映射」的垃圾桶——每个豁免项写一行理由（如「antd 无 toast 透明度槽位」）；`72/72` 的分母若来自硬编码 `72`，token 增删后测试不会红，必须用 `Object.keys(tokens).length`。

#### TC-013 主题边界：映射值必须等值，不是「近似色」
- 覆盖：V-4 / R4（F-2）
- 前置：TC-010、TC-012 通过
- 步骤：
  1. `Select-String -Path .\apps\pc\web\src\setup\theme.tsx -Pattern 'colorPrimary|colorError|colorWarning|colorSuccess|colorLink|colorBgLayout|colorBgContainer|colorText'`
  2. 断言 `cyberTheme.token.colorPrimary === tokens['ui.cyan']`、`colorError === tokens['ui.red']`、`colorWarning === tokens['ui.yellow']`、`colorSuccess === tokens['ui.green']`
  3. 断言 `theme.darkAlgorithm` 被引用（`Select-String -Pattern 'darkAlgorithm'`）
  4. 断言 `fontFamily` 含 `tokens['ui.font']` 的首字族 `Rajdhani`，`borderRadius` 走 `0` 且切角由 CSS `clip-path` 保留（`Select-String -Path .\apps\pc\web\src\styles\components.css -Pattern 'clip-path'`）
- 预期：每个语义槽位与 token 值逐字相等（`===`），不做「肉眼看起来一样」的近似；`darkAlgorithm` 在；`borderRadius` 不破坏旧门禁「主题零圆角」
- 判据：
  - 步骤 1 每类槽位命中 ≥ 1（`index.md:235-237` 列的槽位一个不落）
  - 步骤 2 四条全为 `true`；任一不等即 fail 并打印 `实际值 vs token 值`
  - 步骤 3 命中 ≥ 1
  - 步骤 4 `Rajdhani` 命中 ≥ 1；`clip-path` 命中 ≥ 1
  - 兼容旧门禁：`components.css` 内 `border-radius` 计数 = `0`（沿用 `apps/pc/test/ui-tokens.test.ts:58`「  assert.ok(!css.includes('border-radius'), '主题零圆角：不允许 border-radius')」）
- 给开发的建议：`ui.cut-sm/cut-md` 是切角尺寸而非圆角，映射到 `borderRadius` 会直接违反旧门禁；建议 `borderRadius: 0`，切角统一走 `clip-path: polygon(...)`，尺寸读 `--cut-sm/--cut-md`。

---

### 3.2 B1 明细（TC-014 .. TC-028）

> 本批测试文件：`apps/pc/web/src/app.test.tsx`（守卫，待建）、`apps/pc/web/src/pages/login/login.test.tsx`（待建）、`apps/pc/web/src/pages/onboarding/onboarding.test.tsx`（待建）。
> 路由容器口径：判据要求断言 `location.hash === '#/login'`（`index.md:333`），故**守卫与 401 用例必须用 `HashRouter` + jsdom 真实 `window.location`**；页面内部交互与深链可用 `createMemoryHistory`（`index.md:264`「深链用 `MemoryRouter`/`createMemoryHistory`」）。两套容器不能混用，混用会导致 `location.hash` 恒为空串而假绿（见 TC-014 判据最后一条）。

#### TC-014 任意请求 401 跳登录且 token 被清
- 覆盖：V-5 / R5（F-3）
- 前置：`src/services/api.ts` 待建；现状 401 是整页 replace 旧页（`ui.js:23-25`）
- 步骤：
  1. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc-web test; $LASTEXITCODE`
  2. `Select-String -Path .\apps\pc\web\src\app.test.tsx -Pattern 'TC-014'`
  3. mock `fetch` 返回 `{ status: 401 }`，渲染 `#/library`，await 一次 microtask 队列
- 预期：`window.location.hash === '#/login'`；`localStorage.getItem('keeper.token')` 为 `null`；未抛出未捕获异常
- 判据：
  - 步骤 1 末值 = `0`
  - 步骤 2 命中 ≥ 1
  - 断言 `expect(window.location.hash).toBe('#/login')`
  - 断言 `expect(localStorage.getItem('keeper.token')).toBeNull()`（`index.md:246`「登录成功写入，登出/401 清除」）
  - 断言用 `replace` 语义：`history.length` 不因跳转 +1（用 `HashRouter` 时 `navigate('/login', { replace: true })`）
  - 容器口径：若此用例用 `MemoryRouter` 跑，`window.location.hash` 恒为 `''`，判本 TC fail（防假绿，见本节开头）
- 给开发的建议：401 处理集中在 `app.tsx` 注入的 `setUnauthorizedHandler`（`index.md:245`），别在 7 个页面各写一遍；handler 里先清 token 再跳，顺序反了会出现「跳到登录页但仍带旧 token 再被弹回」的抖动。

#### TC-015 无 token 访问业务页直接被挡在登录页
- 覆盖：V-5 / R5（F-3）
- 前置：TC-014 通过
- 步骤：
  1. 清空 `localStorage`；渲染 `#/library`
  2. 断言 `window.location.hash === '#/login'`
  3. 统计 `fetch` 调用：`const calls = (fetch as Mock).mock.calls.length`
  4. `Select-String -Path .\apps\pc\web\src\app.test.tsx -Pattern 'TC-015'`
- 预期：未登录时业务页不渲染壳层、不发业务请求，直接落 `#/login`
- 判据：
  - 步骤 1 后 `document.querySelector('[data-testid=app-shell]')` 为 `null`
  - 步骤 2 成立
  - 步骤 3 = `0`（无 token 还去打 `/api/library/*` 属失败面没兜住；允许打 `/api/onboarding/state` 一次，故断言业务路径 `calls.filter(c => String(c[0]).includes('/api/library'))` = 空）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：守卫顺序应为「onboarding 状态 → token → 页面」，两步都在壳层渲染前完成，避免先渲染再弹走造成的闪屏。

#### TC-016 边界：轮询中途 401 只跳一次、不再继续打
- 覆盖：V-5 / R5（F-3）
- 前置：TC-014、TC-015 通过；`vi.useFakeTimers()`
- 步骤：
  1. 有 token 渲染 `#/crawler`，mock 第一次 `/api/crawler/jobs` 200，第二次起 401
  2. `vi.advanceTimersByTime(2000)` 触发第二轮
  3. 再 `vi.advanceTimersByTime(10000)`
  4. `Select-String -Path .\apps\pc\web\src\app.test.tsx -Pattern 'TC-016'`
- 预期：跳 `#/login` 一次；跳转后轮询停止（fetch 计数不再增长）；token 已清
- 判据：
  - 断言 hash 变为 `#/login` 后不再变化（记录跳转次数 = 1，可用 spy 包一层 `setUnauthorizedHandler`）
  - 步骤 3 后 `/api/crawler/jobs` 的调用次数 = 步骤 2 结束时的次数（`expect(n).toBe(m)`，不增加）
  - `expect(localStorage.getItem('keeper.token')).toBeNull()`
  - 步骤 4 命中 ≥ 1
- 给开发的建议：401 时先 `clearInterval`/`clearTimeout` 再跳；否则组件还没卸载、计时器仍在跑，会持续 401 刷屏（这是 V-13 的同源缺陷）。

#### TC-017 边界：401 与 onboarding 未完成同时命中时的顺序，以及 token 脏值
- 覆盖：V-5 / R5（F-3）
- 前置：TC-014..TC-016 通过；PRD 未定义优先级（§6 P-4）
- 步骤：
  1. 清空 token；mock `/api/onboarding/state` → `{ completed: false }`；渲染 `#/crawler`
  2. 断言最终 hash
  3. 把 token 设成字符串 `'null'`（脏值，模拟早期版本写坏）再访问 `#/library`，mock 该接口 401
  4. `Select-String -Path .\apps\pc\web\src\app.test.tsx -Pattern 'TC-017'`
- 预期：两条件同时命中时落 `#/onboarding`（引导优先，因为账号都还没建）；脏 token 不做真值判断，按未登录处理并清掉
- 判据：
  - 步骤 2 必须为 `'#/onboarding'`；若输出 `#/login` 即 fail（spec.md:18 与 S-7 已裁定「onboarding 未完成 > 无 token」，不再有「两种都算过」的出口）
  - 步骤 3 期望 hash = `'#/login'`，且 `localStorage.getItem('keeper.token')` 被清为 `null`
  - 步骤 4 命中 ≥ 1
  - 反向：token 为 `''`（空串）时不得发起带空 `x-keeper-token` 头的业务请求（`token !== ''` 才算有 token）
- 给开发的建议：把守卫写成显式优先级链并加注释（`onboarding 未完成 > 无 token`），否则两条规则各写一处后行为依赖 useEffect 顺序，属于不可测的隐式契约。

#### TC-018 onboarding 未完成访问业务页跳引导
- 覆盖：V-6 / R6（F-3）
- 前置：`apps/pc/web/src/app.test.tsx` 待建
- 步骤：
  1. mock `/api/onboarding/state` → `{ completed: false }`；带有效 token 渲染 `#/overview`
  2. 断言 `window.location.hash === '#/onboarding'`
  3. `Select-String -Path .\apps\pc\web\src\app.test.tsx -Pattern 'TC-018'`
- 预期：未完成引导时任何业务路由都被重定向到 `#/onboarding`，且 `/onboarding` 本身不重定向（不产生自循环）
- 判据：
  - 步骤 2 成立
  - 断言 `/onboarding` 渲染的是裸布局：`document.querySelector('[data-testid=app-shell]')` 为 `null`（`index.md:199`「`/login`、`/onboarding` 渲染裸 `<Outlet/>`」）
  - 断言重定向后不再触发第二次 state 请求（计数 = 1）
  - 步骤 3 命中 ≥ 1
- 给开发的建议：`/onboarding` 要在守卫白名单里，否则「跳引导 → 引导页自身也被守卫 → 再跳」会打满请求。

#### TC-019 负例：已完成引导的用户不会被反复弹回引导页
- 覆盖：V-6 / R6（F-3）
- 前置：TC-018 通过
- 步骤：
  1. mock `/api/onboarding/state` → `{ completed: true }`，带有效 token 渲染 `#/overview`
  2. 断言停在 `#/overview` 且壳层可见
  3. 同一 mock 但清空 token 渲染 `#/overview`
  4. `Select-String -Path .\apps\pc\web\src\app.test.tsx -Pattern 'TC-019'`
- 预期：引导已完成 + 有 token → 停在业务页；引导已完成 + 无 token → 落 `#/login`（**不是** `#/onboarding`）
- 判据：
  - 步骤 2 hash = `'#/overview'`，`[data-testid=app-shell]` 非空
  - 步骤 3 hash = `'#/login'`
  - 步骤 4 命中 ≥ 1
  - 反向：若步骤 3 落 `#/onboarding`，说明守卫把「无 token」错当成「未完成引导」，判 fail
- 给开发的建议：`completed` 与 `hasToken` 是两个独立维度，四种组合都要有用例（本 TC 覆盖 2 种，TC-017/018 覆盖另 2 种）。

#### TC-020 边界：state 接口失败不得死循环白屏
- 覆盖：V-6 / R6（F-3）
- 前置：TC-018、TC-019 通过
- 步骤：
  1. mock `/api/onboarding/state` → `{ status: 500 }`；渲染 `#/overview`
  2. 再 mock 成网络异常（`fetch` reject）
  3. 断言 3 秒内 `/api/onboarding/state` 调用次数上限
  4. `Select-String -Path .\apps\pc\web\src\app.test.tsx -Pattern 'TC-020'`
- 预期：state 不可用时停在可读错误态（不是白屏、不是无限重定向）；请求次数有上限（建议 ≤ 2，含一次重试）
- 判据：
  - 步骤 1、2 后 `document.body.textContent` 非空且含中文可读提示（断言 `/失败|重试|不可用/` 命中）
  - 步骤 3 调用次数 ≤ `2`；hash 变化次数 ≤ `1`
  - 步骤 4 命中 ≥ 1
  - 禁止：hash 在 `#/onboarding` 与 `#/overview` 之间来回震荡（断言 hash 历史里两值交替次数 ≤ 1）
- 给开发的建议：后端 7311 没起来时是最常见的首启场景，守卫要给它一条「不可判定就不拦」的退路（例如失败时按已有 token 放行到业务页并显示顶部错误条），否则用户会看到白屏。

#### TC-021 登录正常态：写入 token 并进 overview
- 覆盖：V-7 / R7（F-4）
- 前置：`apps/pc/web/src/pages/login/login.test.tsx` 待建；现状登录成功行为 `login.js:83-85`「    if (body.token) localStorage.setItem('keeper.token', body.token)」/「    location.href = '../overview/index.html'」
- 步骤：
  1. mock `POST /api/auth/login` → `{ token: 't0ken' }`
  2. 输入用户名/密码，点 `[data-testid=login-submit]`
  3. 断言 `localStorage.getItem('keeper.token') === 't0ken'` 与 hash = `#/overview`
  4. `Select-String -Path .\apps\pc\web\src\pages\login\login.test.tsx -Pattern 'TC-021'`
- 预期：登录成功一次跳转（`replace`），不整页刷新，不残留 loading 文案
- 判据：
  - 步骤 3 两条断言成立
  - 断言按钮文案回到「登录」（不是永久「登录中…」，对应现状 `login.js:89`「    submitEl.textContent = '登录'」）
  - 断言 `POST /api/auth/login` 只调用 1 次（防重复提交）
  - 断言用 `replace` 语义：跳转后 `history.length` 不 +1（与 TC-014 同一断法）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：请求体保持 `{ username, password }` 原样（`login.js:72`「      body: JSON.stringify({ username, password }),」），不要在 SPA 里顺手改字段名，后端语义不在本次范围（`index.md:134`）。

#### TC-022 登录错误态：错误密码给固定文案且不写 token
- 覆盖：V-7 / R7（F-4）
- 前置：TC-021 通过
- 步骤：
  1. mock `POST /api/auth/login` → 200 + `{ error: 'E_BAD_CREDENTIALS' }`
  2. 提交
  3. 断言页面出现「用户名或密码不正确」，token 仍为空
  4. `Select-String -Path .\apps\pc\web\src\pages\login\login.test.tsx -Pattern 'TC-022'`
- 预期：错误文案与现状一致（`login.js:80`「      setError('error', '用户名或密码不正确')」），不暴露「用户不存在 / 密码错」的区别；按钮恢复可点
- 判据：
  - 断言 `[data-testid=login-error]` 文本 === `'用户名或密码不正确'`（逐字相等，不是「包含 不正确」）
  - `expect(localStorage.getItem('keeper.token')).toBeNull()`
  - hash 仍为 `#/login`
  - 按钮 `not.toBeDisabled()`
  - 跨态不残留：先按 TC-023 造一次锁定态，再触发本 TC 的错误态，断言 `lock-hint` 不可见、错误位显示本 TC 文案（两态不共用同一个错误容器）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：错误文案从一处常量出（`services/feedback.ts` 或 i18n 常量表），别在 JSX 里散写，否则 parity 的 `kind=copy` 行容易漏。

#### TC-023 登录锁定态：输入禁用 + 倒计时文案，锁定期不发请求
- 覆盖：V-7 / R7（F-4）
- 前置：TC-021、TC-022 通过；现状 `login.js:35-59`（`applyLock`）
- 步骤：
  1. mock `POST /api/auth/login` → 200 + `{ error: 'E_LOCKED', remainSeconds: 61 }`
  2. 提交；断言输入框与提交按钮 disabled、提示含「已锁定，还需 1 分 1 秒」
  3. `vi.advanceTimersByTime(1000)` × 3，断言文案递减
  4. 在锁定态再次点击提交，断言 `fetch` 计数不变
  5. `Select-String -Path .\apps\pc\web\src\pages\login\login.test.tsx -Pattern 'TC-023'`
- 预期：锁定期间用户名/密码/提交/二维码刷新全禁用，倒计时按秒刷新；到期自动解锁
- 判据：
  - 步骤 2 三个控件 `toBeDisabled()`；提示文本 === `'已锁定，还需 1 分 1 秒'`（格式串沿用 `login.js:25`）
  - 步骤 3 后文本 === `'已锁定，还需 0 分 58 秒'`
  - 步骤 4 `fetch` 调用次数不增加（锁定态必须早退，对应 `login.js:62`「  if (submitEl.disabled) return」）
  - 推进到 `remainSeconds` 用尽后，三控件 `not.toBeDisabled()` 且提示清空
  - 步骤 5 命中 ≥ 1
- 给开发的建议：倒计时用 `setInterval` 就必须在卸载时清（V-13 同源）；锁定剩余秒数以服务端 `remainSeconds` 为准，不要用本地时间戳推算，否则改系统时间能解锁。

#### TC-024 二维码过期态：文案 + 「重新生成」复现
- 覆盖：V-7 / R7（F-4）
- 前置：TC-021..TC-023 通过；现状 `login.js:107-124`、`:126-145`
- 步骤：
  1. mock `POST /api/pairing/qr` → `{ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 2000 }`
  2. 点「重新生成」，`vi.advanceTimersByTime(2000)`
  3. 断言出现「二维码已过期，请重新生成」且「重新生成」按钮可见可点
  4. 再点一次，assert 倒计时重启（文案回到 `核对码 42 · 02 秒后过期` 形态）
  5. `Select-String -Path .\apps\pc\web\src\pages\login\login.test.tsx -Pattern 'TC-024'`
- 预期：过期后不清空二维码图（保留残影 + 置灰），刷新按钮只在此态出现
- 判据：
  - 步骤 3 断言文本 === `'二维码已过期，请重新生成'`（`login.js:115` 逐字）
  - 断言过期态容器带 `expired` 语义（`data-expired="true"` 或 class 含 `expired`，二者实现择一但需在 testid 清单登记）
  - 步骤 4 断言倒计时文本匹配 `/\d{2} 秒后过期/`
  - 断言刷新期间 `POST /api/pairing/qr` 调用次数 = 2
  - 步骤 5 命中 ≥ 1
- 给开发的建议：过期的判定用服务端 `expiresAt` 与 `Date.now()` 比较（`login.js:110`），别只靠定时器；`vi.useFakeTimers()` 时 `Date.now()` 也要一起 mock，否则「定时器到了但时间没动」的假绿。

#### TC-025 边界：回车提交只发一次
- 覆盖：V-7 / R7（F-4）
- 前置：TC-021 通过；现状 `login.js:97-102`「for (const input of [usernameEl, passwordEl]) {」…「if (event.key !== 'Enter') return」
- 步骤：
  1. 聚焦密码框，`userEvent.keyboard('{Enter}')`
  2. 断言 `POST /api/auth/login` 调用 1 次
  3. 聚焦用户名框重复一次
  4. `Select-String -Path .\apps\pc\web\src\pages\login\login.test.tsx -Pattern 'TC-025'`
- 预期：用户名框与密码框回车都能提交，且每次只发 1 个请求（antd `Form` 的 `onFinish` + 原生 `keydown` 双绑定容易发两次）
- 判据：
  - 步骤 2 计数 = `1`
  - 步骤 3 计数增量 = `1`（累计 2）
  - 断言 `event.preventDefault()` 生效：不出现表单默认提交导致的页面级导航（`window.location.hash` 不变）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：用 antd `Form` 时删掉手写 `keydown` 监听，只留 `onFinish`（`htmlType="submit"` 已带回车）；两份都留会双发，且锁定期判断可能被绕过。

#### TC-026 引导四步顺序提交且完成态正确
- 覆盖：V-8 / R8（F-5）
- 前置：`apps/pc/web/src/pages/onboarding/onboarding.test.tsx` 待建；现状分步接口 `onboarding.js:193/240/267/285`
- 步骤：
  1. mock `/api/onboarding/step` 依次 200；依次填目录 → 账号 → 配对码 → 完成
  2. 断言请求序列 `[1,2,3,4]`（读 `body.step`）
  3. 第 4 步完成后断言 hash = `#/overview`
  4. `Select-String -Path .\apps\pc\web\src\pages\onboarding\onboarding.test.tsx -Pattern 'TC-026'`
- 预期：四步按序、每步只提交一次、完成后进 overview；步骤指示器与标题随步切换
- 判据：
  - 步骤 2 断言 `steps === [1,2,3,4]`（顺序与去重都断言，`toEqual`）
  - 步骤 3 成立；且 `[data-testid=app-shell]` 出现（overview 是 AppShell 布局）
  - 断言每步切换时 `#ob-title` 等价节点文本变化（`onboarding.js:69`「  document.getElementById('ob-title').textContent = STEP_META[step].title」）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：把四步做成一个受控 step 状态机（`step: 1|2|3|4`），不要四个独立布尔，否则「回到上一步再前进」会出现两次 `step:3` 提交。

#### TC-027 负例：账号已存在 409 不卡死，仍能进第 3 步
- 覆盖：V-8 / R8（F-5）
- 前置：TC-026 通过；现状 `onboarding.js:235`「    const accountExists = created.status === 409 && created.body.error === 'E_ACCOUNT_EXISTS'」
- 步骤：
  1. mock `POST /api/account` → 409 + `{ error: 'E_ACCOUNT_EXISTS' }`
  2. 走第 2 步提交
  3. 断言停在第 2 步的「已存在，可直接继续」提示，且「下一步」可点
  4. 点下一步，断言进入第 3 步（配对码）
  5. `Select-String -Path .\apps\pc\web\src\pages\onboarding\onboarding.test.tsx -Pattern 'TC-027'`
- 预期：409 是「已存在」而非失败，提示可读、可继续；不抛未捕获异常、不重复创建
- 判据：
  - 步骤 3 断言提示文本非空且匹配 `/已存在|直接进入|继续/`
  - 断言 409 后 `POST /api/account` 不再被自动重试（计数 = 1）
  - 步骤 4 断言当前 step = 3 且 `POST /api/onboarding/step` 的 `body.step === 3`
  - 步骤 5 命中 ≥ 1
- 给开发的建议：409 分支要按 `error` 码判定，不要按 HTTP 状态裸判（其它 409 语义不同）；文案与现状对齐后再进 parity 的 `kind=copy` 行。

#### TC-028 边界：引导中途刷新按 state 落在下一步
- 覆盖：V-8 / R8（F-5）
- 前置：TC-026、TC-027 通过；现状 `onboarding.js:166`「      const res = await fetch(`${BASE}/api/onboarding/state`)」
- 步骤：
  1. mock `/api/onboarding/state` → `{ completed: false, step: 3 }`；直接打开 `#/onboarding`
  2. 断言首屏落在第 3 步（不是第 1 步）
  3. mock 成 `{ completed: true }` 再打开 `#/onboarding`
  4. `Select-String -Path .\apps\pc\web\src\pages\onboarding\onboarding.test.tsx -Pattern 'TC-028'`
- 预期：state 给到第 3 步就续跑第 3 步；已完成则不应停在引导页（应让主进程/守卫带去 overview）
- 判据：
  - 步骤 2 断言当前 step = 3，且第 1、2 步的步骤指示标记为 done
  - 步骤 3 断言 hash 变为 `#/overview`（或渲染完成态卡片并提供「进入」按钮；二者择一但需在 §6 记录口径）
  - 断言 state 只请求 1 次（不因 step 变化重复拉）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：state 响应里若没有 `step` 字段，默认落第 1 步而不是报错；字段名按后端实际返回对齐（`index.md:359` 要求 `window.keeper` 类型单点，同理 HTTP 响应类型也应单点）。

---

### 3.3 B2 明细（TC-029 .. TC-031、TC-039 .. TC-041）

> 本批测试文件：`apps/pc/web/src/pages/library/library.test.tsx`（待建）、`apps/pc/web/src/pages/overview/overview.test.tsx`（待建）、`apps/pc/web/src/pages/crawler/crawler.test.tsx` / `recipes/recipes.test.tsx`（深链部分，待建）。

#### TC-029 资源页深链 `?view=byFile&path=x` 打开对应文件抽屉
- 覆盖：V-9 / R9（F-7）
- 前置：`#/library?view=byFile&path=x` 契约现状 `library.js:29-30`「  // 概览「最近入库」点进来带 ?path=：必须落到按文件视图才能定位那一行」/「  if (params.get('path') !== null) return 'byFile'」
- 步骤：
  1. mock `/api/library/files?path=...`（或既有列表接口）返回 1 条 `path === 'D:/media/a.mp4'`
  2. 用 `createMemoryHistory({ initialEntries: ['/library?view=byFile&path=D:/media/a.mp4'] })` 渲染
  3. 断言文件视图激活且该行对应抽屉打开
  4. `Select-String -Path .\apps\pc\web\src\pages\library\library.test.tsx -Pattern 'TC-029'`
- 预期：直接落 `byFile` 视图并打开该文件抽屉，不需要用户再点一次
- 判据：
  - 断言视图切换控件当前项 `aria-pressed="true"` 或 `aria-selected="true"` 且文本为「按文件」
  - 断言抽屉可见（`[data-testid=file-drawer]` / antd `Drawer` 的 `role="dialog"` 可见），且抽屉标题含该文件名
  - 断言 `GET` 请求里带上了 `path` 参数（`index.md:342` 要求「打开文件抽屉」，不是只切视图）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：`path` 里常见 `D:\media\a.mp4` 反斜杠与中文，hash 里必须 `encodeURIComponent`，取出来再 `decodeURIComponent`；否则 `?path=D:\media` 里的 `\` 会被浏览器规整掉导致落不到。

#### TC-030 负例：目录丢失时显示「重新选择目录」而不是空表格
- 覆盖：V-9 / R9（F-7）
- 前置：TC-029 通过；现状 `library.js:81-82`「  if (state.rootLost) {」/「    empty.textContent = '资源目录丢失或没有权限，请重新选择目录'」
- 步骤：
  1. mock 列表接口 → `{ rootLost: true }`（或 404 语义，按后端实际返回对齐）
  2. 渲染 `#/library?view=byFile`
  3. 断言空态文案与按钮
  4. `Select-String -Path .\apps\pc\web\src\pages\library\library.test.tsx -Pattern 'TC-030'`
- 预期：空态文案逐字含「重新选择目录」，且提供可点的选择入口；不显示「没有符合条件的文件」这类误导文案
- 判据：
  - 断言空态文本 === `'资源目录丢失或没有权限，请重新选择目录'`（`library.js:82` 逐字）
  - 断言**不**出现「没有符合条件的文件」（区分「空库 / 筛选无结果 / 目录丢失」三态，`index.md:226`「空态文案分「空库/筛选无结果/目录丢失」」）
  - 断言点「重新选择目录」触发 `window.keeper` 的目录选择方法（spy 调用 1 次），不是 dead button
  - 步骤 4 命中 ≥ 1
- 给开发的建议：三态空文案做成一个纯函数（入参 `{rootLost, hasFilter, total}` → 文案），放 `services/feedback.ts` 同级，RTL 直接单测该函数更稳。

#### TC-031 边界：`byPerson` 视图无勾选列但有角色筛选
- 覆盖：V-9 / R9（F-7）
- 前置：TC-029 通过；现状 `library.js:66-67`「  el('kind-chips').hidden = state.view === 'byPerson'」/「  el('role-bar').hidden = state.view !== 'byPerson'」
- 步骤：
  1. 渲染 `#/library?view=byPerson`
  2. 断言勾选列/批量勾选条不存在，角色筛选条存在
  3. 切到 `byFile`，断言勾选列恢复
  4. `Select-String -Path .\apps\pc\web\src\pages\library\library.test.tsx -Pattern 'TC-031'`
- 预期：人物视图不支持批量勾选（业务上不对人物做批量操作），但有角色筛选；切回文件视图恢复勾选能力
- 判据：
  - 步骤 2 断言 `rowSelection` 未生效：无 `[data-testid=bulk-bar]`，且表格首列为空（`thead th:first-child` 无 checkbox）
  - 步骤 2 断言角色筛选控件存在且可交互
  - 步骤 3 断言勾选列恢复、`[data-testid=bulk-bar]` 在选中 1 行后出现
  - 步骤 4 命中 ≥ 1
  - 边界：视图切换后已勾选行必须被清空（跨视图不保留选择，`index.md:354`「RTL 覆盖翻页清勾选」同源）
- 给开发的建议：antd `Table` 的 `rowSelection` 在 `byPerson` 传 `undefined`（不是 `{}`），否则仍会渲染一列空 checkbox。

#### TC-039 三条深链各自落点正确（抓取 Tab / 配方抽屉 / 文件抽屉）
- 覆盖：V-14 / R14（F-6）
- 前置：`index.md:342`「RTL 3 条：`#/crawler?tab=pending` 落在待确认 Tab；`#/recipes?id=xxx` 打开对应配方抽屉；`#/library?view=byFile&path=x` 打开文件抽屉」
- 步骤：
  1. `#/crawler?tab=pending` → 断言「待确认」Tab `aria-selected="true"` 且内容区渲染待确认表格
  2. `#/recipes?id=r1`（mock 列表含 `r1`）→ 断言抽屉打开、标题为该配方名
  3. `#/library?view=byFile&path=D:/media/a.mp4` → 断言文件抽屉打开（同 TC-029，此处按同一断言复跑一遍，因为 V-14 要求三条齐过）
  4. `Select-String -Path .\apps\pc\web\src\pages\crawler\crawler.test.tsx -Pattern 'TC-039'`（另两条同法查各自文件）
- 预期：三条深链都能一次到位；Tab 切换不整页刷新
- 判据：
  - 步骤 1：`Tabs` 当前 key = `pending`；且请求里带 `?tab=pending` 对应参数（`crawler.js:39` 的等价实现）
  - 步骤 2：`Drawer` 可见且 `GET /api/recipes/r1` 被调用 1 次
  - 步骤 3：同 TC-029 断言
  - 三个测试文件各 `Select-String` 命中 ≥ 1；`pnpm --filter @keeper/pc-web test; $LASTEXITCODE` 末值 = `0`
- 给开发的建议：深链解析统一收口到一个 `useDeepLink()`（读 `useSearchParams()` 返回强类型参数对象），别在 7 个页面各写一遍 `URLSearchParams`；否则 hash 路由下 `useSearchParams` 与 `location.search` 语义会不一致（hash 里的 `?` 不属于 `location.search`，这是最常见的坑）。

#### TC-040 负例：非法深链参数各自兜底，不得白屏或抛错
- 覆盖：V-14 / R14（F-6）
- 前置：TC-039 通过；现状兜底 `crawler.js:40`「  return TABS.includes(tab ?? '') ? tab : 'jobs'」、`library.js:32`「  return VIEWS.includes(view ?? '') ? view : 'byIp'」、`recipes.js:148-154`
- 步骤：
  1. `#/crawler?tab=not-a-tab` → 断言落「任务」Tab
  2. `#/library?view=not-a-view` → 断言落「按作品」
  3. `#/recipes?id=does-not-exist` → 断言不打开抽屉且给可读提示
  4. `#/crawler?tab=`（空值）、`#/recipes?id=`（空值）各跑一次
  5. `Select-String -Path .\apps\pc\web\src\pages\crawler\crawler.test.tsx -Pattern 'TC-040'`（另两个文件同法）
- 预期：四种非法输入都落到默认态并给可见反馈，无未捕获异常、无 console error
- 判据：
  - 步骤 1 当前 Tab = `jobs`；步骤 2 视图 = `byIp`
  - 步骤 3 抽屉不存在，且提示元素可见、文本匹配 `/不存在|已删除|刷新/`（`recipes.js:491`「    await alertDialog({ title: '复制失败', message: '原配方不存在或已被删除，请刷新列表。' })」为同类文案基线）
  - 步骤 4 空值与非法值行为一致（都落默认，不得把 `''` 当成合法 Tab）
  - 全程 `console.error` 计数 = `0`；`Select-String` 三处各命中 ≥ 1
- 给开发的建议：默认值收敛成一个常量表（`TABS` / `VIEWS`），三处兜底都引用它；`?id=` 空串建议直接当 null 处理，不要在 `find` 里做隐式转换。

#### TC-041 边界：`?path=` 优先于 `?view=`，且刷新后深链仍生效
- 覆盖：V-14 / R14（F-6）
- 前置：TC-039、TC-040 通过；现状 `library.js:30` 的 `path` 优先
- 步骤：
  1. `#/library?view=byIp&path=D:/media/a.mp4` → 断言落 `byFile`（`path` 优先）
  2. `#/library?view=byFile&path=`（空 path）→ 断言不尝试打开抽屉
  3. 在 `#/crawler?tab=subtitles` 上模拟刷新（重新挂载同一 initialEntry）→ 断言仍停字幕 Tab
  4. `Select-String -Path .\apps\pc\web\src\pages\library\library.test.tsx -Pattern 'TC-041'`
- 预期：`path` 存在即覆盖 `view`；空 `path` 不误触抽屉；hash 深链在刷新后仍生效（这是 hash 路由的核心收益）
- 判据：
  - 步骤 1 视图 = `byFile`，且抽屉打开
  - 步骤 2 抽屉不存在，且不发带空 `path` 的请求（断言请求参数里 `path` 缺省）
  - 步骤 3 当前 Tab = `subtitles`（刷新即重新挂载，断言状态来自 URL 而非内存）
  - 步骤 4 命中 ≥ 1
  - 反向：把 `path` 优先规则删掉（突变）后步骤 1 必须红，用于证明这条边界有用例守
- 给开发的建议：`path` 优先是「概览最近入库」点进来的唯一正确落点，别为了「`view` 显式优先」的直觉改掉；两条规则共存时以 `path` 为准并加注释说明来源（`overview.js:27` 那个跳转）。

---

### 3.4 B3 明细（TC-032 .. TC-038）

> 本批测试文件：`apps/pc/web/src/pages/recipes/recipes.test.tsx`、`apps/pc/web/src/pages/crawler/crawler.test.tsx`、`apps/pc/web/src/pages/sync/sync.test.tsx`（均待建）。

#### TC-032 配方编辑先拉详情，复制走 POST 且 id 可改
- 覆盖：V-10 / R10（F-9）
- 前置：现状 `recipes.js:482`「/** 复制 = 新建：拉原配方详情，把 id 行改成 -copy，抽屉按 create 打开且 id 可改 */」
- 步骤：
  1. 点行内「编辑」→ 断言先 `GET /api/recipes/r1` 再填表
  2. 点行内「复制」→ 断言同样 `GET` 详情，且抽屉标题为「新建」、id 输入框可编辑、值为 `r1-copy`
  3. 保存 → 断言走 `POST /api/recipes`（不是 `PUT`）
  4. `Select-String -Path .\apps\pc\web\src\pages\recipes\recipes.test.tsx -Pattern 'TC-032'`
- 预期：编辑=先拉详情后 PUT；复制=先拉详情后 POST，id 可改；两条路径不混
- 判据：
  - 步骤 1 断言 `GET /api/recipes/r1` 调用 1 次，且请求顺序在首次渲染填值之前
  - 步骤 2 断言 id 输入框 `not.toBeDisabled()`、`value === 'r1-copy'`，抽屉标题 === `'新建'`
  - 步骤 3 断言 `POST /api/recipes` 调用 1 次、`PUT` 调用 0 次（`recipes.js:30`「  /** create | edit：复制与导入都走 create，绝不能进 PUT 分支 */」）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：`mode: 'create' | 'edit'` 必须是显式字段，别用 `id` 是否为空推断（复制时有 id 但仍是 create）；这个坑现状注释里已经写明。

#### TC-033 负例：未保存修改关闭抽屉必须先确认，取消则不关
- 覆盖：V-10 / R10（F-9）
- 前置：TC-032 通过；现状 `recipes.js:206-207`「  void confirmDialog({」/「    title: '有未保存的修改',」
- 步骤：
  1. 打开编辑抽屉，改一个字段（制造 dirty）
  2. 点右上 ×、按 Esc、点「取消」三条关闭路径各测一次
  3. 在确认框点「取消」→ 断言抽屉仍在
  4. 再点一次确认框「确定」→ 断言抽屉关闭且未发保存请求
  5. `Select-String -Path .\apps\pc\web\src\pages\recipes\recipes.test.tsx -Pattern 'TC-033'`
- 预期：三条关闭路径共用同一确认逻辑；确认框取消不丢数据、确定则丢弃且不发请求
- 判据：
  - 步骤 2 三次都出现确认框，标题 === `'有未保存的修改'`
  - 步骤 3 抽屉仍可见，字段值保持修改后的值
  - 步骤 4 抽屉不可见，`POST`/`PUT` 调用次数均为 0
  - 断言无 dirty 时关闭不弹确认（清空修改后再关一次，确认框不出现）
  - 步骤 5 命中 ≥ 1
- 给开发的建议：antd `Drawer` 用 `onClose` + 受控 `open`，把「是否 dirty」的判断放一个函数里给三条路径共用；`maskClosable` 也要受控，否则点遮罩能绕过确认。

#### TC-034 负例：字幕批量只对 failed/no_match 生效
- 覆盖：V-10 / R10（F-8）
- 前置：现状 `crawler.js:261`「        const retryable = row.state === 'failed' || row.state === 'no_match'」
- 步骤：
  1. mock 字幕列表含 4 行：`done` / `failed` / `no_match` / `running`
  2. 断言只有 `failed` 与 `no_match` 行有可点「重试」
  3. 全选后点批量重试 → 断言请求只含 2 个 id
  4. 勾选仅 `done` 行后点批量 → 断言按钮 disabled 或请求为 0
  5. `Select-String -Path .\apps\pc\web\src\pages\crawler\crawler.test.tsx -Pattern 'TC-034'`
- 预期：不可重试行没有重试入口；批量请求只带可重试的 id；全不可重试时按钮禁用而不是发空请求
- 判据：
  - 步骤 2 断言 `done` 行与 `running` 行的重试按钮不存在（`queryByTestId` 为 null）
  - 步骤 3 断言 `POST` body 的 id 集合 === `{failedId, noMatchId}`（`toEqual` + 长度 2）
  - 步骤 4 断言按钮 `toBeDisabled()`，或点击后调用次数 = 0（二者之一，实现需在 PR 说明里择一）
  - 步骤 5 命中 ≥ 1
- 给开发的建议：批量语义按「勾选行 ∩ 可重试状态」求交集，别只按勾选（现状注释 `p5-1/index.md:223`「勾选行后执行：重试只对 failed/no_match」）；空交集时给 Toast 说明原因而不是静默。

#### TC-035 边界：配对二维码过期换「重新生成」，解除拒收给 Toast
- 覆盖：V-10 / R10（F-10）
- 前置：现状 `sync.js:183-184`「    el('pair-qr').classList.add('expired')」/「    el('pair-check').textContent = '二维码已过期，请重新生成'」、`:95`「  toast('已解除：手机下次同步会重新上传')」
- 步骤：
  1. mock `/api/pairing/qr` → `expiresAt = Date.now() + 1000`；`vi.advanceTimersByTime(1000)`
  2. 断言二维码态为 expired、按钮文案变「重新生成」且可点
  3. 点「解除」→ 确认框 → 确定 → 断言 Toast 文案
  4. `Select-String -Path .\apps\pc\web\src\pages\sync\sync.test.tsx -Pattern 'TC-035'`
- 预期：过期是「可恢复态」（能重新生成），不是错误；解除拒收成功有明确 Toast
- 判据：
  - 步骤 2 断言文本 === `'二维码已过期，请重新生成'`；按钮 `not.toBeDisabled()`，且点击后 `POST /api/pairing/qr` 计数 +1
  - 步骤 3 断言 Toast 文本 === `'已解除：手机下次同步会重新上传'`（`sync.js:95` 逐字）
  - 断言过期态下二维码图仍在 DOM（不清空成空白）
  - 断言 `vi.getTimerCount()` 在卸载后为 0（配对倒计时不泄漏）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：antd 的 `message` 走 `App.useApp()`（`index.md:219`），不要在页面里 `import { message }`（静态方法拿不到 `ConfigProvider` 主题，会变成默认蓝）。

#### TC-036 任务轮询 2s 启动且节奏正确
- 覆盖：V-13 / R13（F-8）
- 前置：`vi.useFakeTimers()`；现状 `crawler.js:201`「  jobsPollTimer = setTimeout(() => void loadJobs(true), 2000)」
- 步骤：
  1. mock `/api/crawler/jobs` 200；渲染 `#/crawler?tab=jobs`
  2. 记录首屏调用次数（应为 1）
  3. `vi.advanceTimersByTime(1999)` → 断言次数未增；再推进 1ms → 断言 +1
  4. 再推进 2000ms → 断言再 +1
  5. `Select-String -Path .\apps\pc\web\src\pages\crawler\crawler.test.tsx -Pattern 'TC-036'`
- 预期：间隔精确 2000ms（不是 1999 也不是 3000），且每轮只发一次
- 判据：
  - 步骤 3 断言 1999ms 时计数 = `1`，2000ms 时 = `2`
  - 步骤 4 断言 = `3`
  - 断言无重复计时器：推进 10s 后计数 = `1 + 5`（不出现双倍增长）
  - 步骤 5 命中 ≥ 1
- 给开发的建议：轮询用 `setTimeout` 自续（等请求回来再排下一次）而非固定 `setInterval`，避免慢请求叠加；无论哪种，卸载都必须清（见 TC-037）。

#### TC-037 边界：卸载后推进 5s，fetch 调用次数不再增加（2s + 500ms 双通道）
- 覆盖：V-13 / R13（F-8/F-7）
- 前置：TC-036 通过；`index.md:341`「组件卸载后推进 5s，断言 fetch 调用次数不再增加（clearInterval 生效）」
- 步骤：
  1. 渲染 `#/crawler`，等首屏请求完成，记录计数 `n`
  2. `unmount()` 后 `vi.advanceTimersByTime(5000)`，断言计数仍为 `n`
  3. 同样流程测 `#/library` 的导入轮询（mock 导入任务处于 `copying` 相位，使 500ms 定时器启动）
  4. 卸载后推进 5000ms，断言 `window.keeper.library.importTasks` 调用次数不增
  5. `Select-String -Path .\apps\pc\web\src\pages\crawler\crawler.test.tsx -Pattern 'TC-037'`；`Select-String -Path .\apps\pc\web\src\pages\library\library.test.tsx -Pattern 'TC-037'`
- 预期：两条轮询通道在卸载后都停；`vi.getTimerCount()` 归零
- 判据：
  - 步骤 2 计数相等（`expect(after).toBe(n)`）
  - 步骤 4 调用次数相等
  - 两条断言后 `expect(vi.getTimerCount()).toBe(0)`
  - 两个 `Select-String` 各命中 ≥ 1
  - 覆盖矩阵：2s 通道与 500ms 通道各至少 1 条（`index.md:341` 要求的「各 1 条」）
- 给开发的建议：`useEffect` 的 cleanup 里两个都要清（`clearTimeout` 与 `clearInterval` 不是同一类 id）；如果是自定义 `usePolling` hook，把「不重叠 + 卸载即停」做成 hook 的内建行为，别让 7 个页面各自记得清。

#### TC-038 负例（突变）：删掉轮询 cleanup 必须红
- 覆盖：V-13 / R13（F-8）
- 前置：TC-037 通过
- 步骤：
  1. 把 `usePolling`（或对应 `useEffect`）的 `return () => clearTimeout(timer)` 注释掉
  2. 重跑 `pnpm --filter @keeper/pc-web test; $LASTEXITCODE`
  3. 还原后重跑
- 预期：注入态 TC-037 变红（计数继续增长）；还原后变绿
- 判据：
  - 注入态末值 ≠ `0`，且失败断言来自 TC-037（`Select-String 'TC-037'` 出现在失败列表）
  - 还原态末值 = `0`
  - 若注入态仍绿，判本 TC fail：说明 TC-037 用的计时器在卸载后本就不会跑（例如渲染已卸载但定时器作用域在模块级），需要用真实 `setTimeout` 回调计数验证
- 给开发的建议：不要在模块级持有计时器 id（现状 `crawler.js:201` 是模块级变量），SPA 里同一模块会跨路由存活；一律放 hook 内 + cleanup。

---

### 3.5 B4 明细（TC-042 .. TC-053）

> 本批测试文件：`apps/pc/web/test/parity.test.tsx` + `test/parity.json`（V-11，待建）、`apps/pc/web/tests/e2e/routes.spec.ts`（V-3，待建）、`apps/pc/web/tests/e2e/installed.spec.ts`（V-15，待建）。
> TC-042..TC-044 从 B2 起就按批跑（`PARITY_PAGES` 收窄到本批页面），B4 才要求 177/177 全量；TC-045..TC-053 只在 B4 执行。

#### TC-042 parity 正例：`kind=control` 存在且可交互
- 覆盖：V-11 / R11（F-11）
- 前置：`test/parity.json` 由 `scripts/gen-parity.mjs` 从 p5-1 §5.2.1 台账拆行生成 `page/oldId`，`kind` 人工硬判一次、`testid` 按 spec 的 `${page}.${oldId}` 规则回填；schema 为 `{ page, oldId, kind, testid, action? }`
- 步骤：
  1. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc-web test:parity; $LASTEXITCODE`
  2. `Select-String -Path .\apps\pc\web\test\parity.test.tsx -Pattern 'TC-042'`
  3. `Select-String -Path .\apps\pc\web\test\parity.json -Pattern '"kind": "control"'` 计数
- 预期：每条 control 行都能按 `testid` 找到元素，执行 `action`（click/input/select）后仍留在 DOM
- 判据：
  - 步骤 1 末值 = `0`
  - 步骤 2 命中 ≥ 1
  - 每条 control 行断言：`getByTestId(testid)` 存在；`await user[action]()` 后 `getByTestId(testid)` 仍在文档内（`index.md:339`「click/input/select 后仍在 DOM」）
  - 断言行数 > 0 且 `action` 字段非空（control 行缺 `action` 即 fail，`index.md:266` 的 `action?: 'click'|'input'|'select'`）
- 给开发的建议：控制类判定要「点完还在」而不是「点完不报错」——弹窗类控件（如打开抽屉的按钮）点完按钮仍在；若某控件点完就消失（转入 loading 态），用 `expect(screen.getByTestId(...)).toBeInTheDocument()` 前先 `await waitFor`。

#### TC-043 parity 负例（突变）：删掉 1 个 testid 必须红且输出 176/177
- 覆盖：V-11 / R11（F-11）
- 前置：TC-042 通过
- 步骤：
  1. 随便选一条 control 行（如 crawler 的 `bulk-action`），把对应页面组件的 `data-testid` 删掉
  2. `pnpm --filter @keeper/pc-web test:parity; $LASTEXITCODE`
  3. 还原后重跑
- 预期：注入态输出 `176/177` 且 exit ≠ 0，失败信息点名缺失的 `oldId` 与 `testid`；还原后 `177/177`
- 判据：
  - 注入态末值 ≠ `0`，输出匹配 `/17[0-6]\/177/`，且失败消息含被删的 `oldId`
  - 还原态末值 = `0`，输出含 `177/177 (control/container/copy)`
  - 三类模式都验一次判别力：control（删 testid）、container（删容器）、copy（改一个字）各 1 次突变，任一不红即 fail 本 TC
  - `kind=copy` 的突变要能区分「少一个字」与「重排顺序」：文案用 `toEqual` 逐字比较，不用 `toContain`
- 给开发的建议：`177/177` 里三个数字必须分开统计再求和，别只打总数；否则「control 少 2、container 多 2」这种互补误差会被总数掩盖。

#### TC-044 parity 边界：三类分账与每页数对账，`PARITY_PAGES` 不虚增分母
- 覆盖：V-11 / R11（F-11）
- 前置：TC-042、TC-043 通过；每页 id 数依据 `p5-1/index.md:359-365`（crawler 42 / library 33 / recipes 29 / overview 25 / onboarding 26 / sync 15 / login 7）
- 步骤：
  1. `(Get-Content .\apps\pc\web\test\parity.json -Raw | ConvertFrom-Json).Count` → 断言行数
  2. 按 `page` 分组计数：`$j | Group-Object page | Select-Object Name,Count`
  3. 按 `kind` 分组计数：`$j | Group-Object kind | Select-Object Name,Count`
  4. `$env:PARITY_PAGES='crawler'; pnpm --filter @keeper/pc-web test:parity; $LASTEXITCODE` → 断言输出 `42/42`（不是 `42/177`）
  5. `Remove-Item Env:\PARITY_PAGES` 后重跑全量
- 预期：177 行；每页数与 p5-1 台账逐页相等；三类之和 = 177；按批跑时分母只算本批
- 判据：
  - 步骤 1 输出 = `177`
  - 步骤 2 七行计数逐项等于 `42/33/29/25/26/15/7`，且七项相加 = `177`
  - 步骤 3 三类之和 = `177`，且每类 > 0
  - 步骤 4 末值 = `0`，输出匹配 `/42\/42/`；若输出 `42/177` 判 fail（分母虚增会让按批门永远红）
  - 步骤 5 末值 = `0`，输出 `177/177`
  - 重复编号检查：`oldId` 在同一 `page` 内不得重复（`($j | Group-Object page,oldId | Where-Object Count -gt 1).Count` = `0`）
- 给开发的建议：`gen-parity.mjs` 只做一次性解析 + 人工核对一次（`index.md:266`「B0 建脚本与 schema，人工核对一次」），之后 `parity.json` 进版本库、不再靠脚本重生成；否则台账一改动就会悄悄改分母。

#### TC-045 7 条路由全部渲染且 console error 为 0
- 覆盖：V-3 / R3（F-1/F-13）
- 前置：TC-007 通过；`playwright.config.ts` 待建
- 步骤：
  1. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc-web e2e; $LASTEXITCODE`
  2. `Select-String -Path .\apps\pc\web\tests\e2e\routes.spec.ts -Pattern 'TC-045'`
  3. 读报告里 7 条用例的 `passed` 数
- 预期：`/login`、`/onboarding`、`/overview`、`/library`、`/crawler`、`/sync`、`/recipes` 各 1 条全过；每条 `page.goto` 后判据元素可见、console error 0
- 判据：
  - 步骤 1 末值 = `0`，报告 `passed` = `7`、`failed` = `0`
  - 每条用例断言：auth 页（`/login`、`/onboarding`）看卡片可见；业务页 5 条看 `[data-testid=app-shell]` 可见（`index.md:330`）
  - 每条用例断言 `pageerror` 与 `console.error` 收集数 = `0`
  - 断言 7 条路由的 hash 与 URL 一致（`page.url()` 里含对应 `#/xxx`）
  - 步骤 2 命中 ≥ 1
- 给开发的建议：E2E 起 Electron 用 Playwright 的 `_electron.launch`，别用浏览器直开 `file://`（拿不到 preload 的 `window.keeper`，页面会走降级分支，测不到真实壳层）。

#### TC-046 负例：未注册 hash 兜底不白屏；删一条路由注册必须红
- 覆盖：V-3 / R3（F-1/F-13）
- 前置：TC-045 通过
- 步骤：
  1. `page.goto('#/not-a-route')`，断言渲染可读 404 卡片（`path: '*'` 的 NotFound），且 console error 0
  2. 突变：从 `.umirc.ts` 的 `routes` 数组删掉 `/sync` 一条，重跑 `pnpm --filter @keeper/pc-web e2e`
  3. 还原后重跑
- 预期：未知路由不白屏；删掉一条路由注册后对应 E2E 必红
- 判据：
  - 步骤 1 `document.body.textContent` 非空；不是空白页（断言 `not.toBe('')` 且匹配 `/登录|不存在|页面/`）
  - 步骤 2 末值 ≠ `0`，失败用例含 `/sync` 那条
  - 还原后末值 = `0`、`passed` = `7`
  - 断言 `.umirc.ts` 的业务路由恰好 7 项（排除 `path: '/'` 与 `path: '*'` 后计数 = 7），且 `path: '*'` 的 NotFound 兜底存在（`Select-String -Pattern "path:\s*'\*'"` 命中 = 1）
- 给开发的建议：Umi 默认对未匹配路由会白屏；按 spec.md:100 用 `path: '*'` 渲染可读 `NotFound`、`path: '/'` redirect 到 `/overview`；TC-046 计数口径是「业务路由 7 条」，不把这两条兜底算进去。

#### TC-047 边界：路由切换不整页刷新（壳层节点与状态都在）
- 覆盖：V-3 / R3（F-1）
- 前置：TC-045 通过
- 步骤：
  1. 进 `#/overview`，在 `window` 上打一个标记：`page.evaluate(() => { window.__spaMark = 1 })`
  2. 点侧栏进 `#/crawler`，再进 `#/library`
  3. 读 `window.__spaMark` 与 `[data-testid=app-shell]` 的元素句柄
- 预期：标记仍在（没整页 reload）、壳层节点未重建、侧栏选中项随路由变化
- 判据：
  - 步骤 3 `window.__spaMark === 1`（整页刷新会丢）
  - 断言 `document.querySelectorAll('[data-testid=app-shell]').length === 1`（不出现双壳层）
  - 断言侧栏当前项 `aria-selected="true"` 的文本随路由变化（overview→「概览」、library→「资源」）
  - 断言 `performance.getEntriesByType('navigation').length` 在切换后仍为 1
  - 断言 `/recipes` 时侧栏高亮「抓取」（`index.md:204`「`/recipes` | 配方库 | AppShell（侧栏高亮「抓取」）」）
- 给开发的建议：侧栏 `selectedKeys` 用 path 前缀匹配（`index.md:207`），别用全等；`/recipes` 要归到「抓取」组，否则高亮会空。

#### TC-048 旧渲染层目录已删且全量门末行 `check 全部通过`
- 覆盖：V-12 / R12（F-12）
- 前置：B4 前已打 tag/备份分支（`index.md:302`「恢复旧目录（B4 前先打 tag/备份分支）」）
- 步骤：
  1. `cd d:\Seed\video-keeper; Test-Path apps\pc\src\renderer`
  2. `Test-Path apps\pc\src\renderer\pages`
  3. `pnpm check; $LASTEXITCODE`
  4. `Select-String -Path .\docs\prds\20261224193911-p5-2-pc-renderer-umi-spa\testcase.md -Pattern 'TC-048'`
- 预期：目录彻底不存在；全量门绿
- 判据：
  - 步骤 1 输出 = `False`；步骤 2 输出 = `False`
  - 步骤 3 末值 = `0`，且输出**末行** = `check 全部通过`（`tools/dev/src/check.mjs:36`）
  - 断言 `pnpm check` 的五个步骤全部出现（typecheck / gen-dirty / gen / gen-diff / test 各命中 ≥ 1，`check.mjs:11-15`）
  - 断言 `gen-dirty` 与 `gen-diff` 不是 `跳过`（`check.mjs:26` 的跳过分支命中 = 0）
  - 步骤 4 命中 ≥ 1
- 给开发的建议：`gen-dirty`/`gen-diff` 在生成物未入库时会静默跳过（`check.mjs:25-27`），这会让「生成物漂移」完全不被拦；B0 起就要确保 `apps/pc/web/src/styles/tokens.generated.css` 是 tracked 文件。

#### TC-049 负例：生成器不得把旧目录写回来（三处路径全部改到新位置）
- 覆盖：V-12 / R12（F-12）
- 前置：TC-048 通过；§0 基线 8/9/10（生成目标、白名单、`GENERATED_DIRS` 三处仍指旧路径）
- 步骤：
  1. `Select-String -Path .\tools\gen\src\index.ts -Pattern 'TOKENS_RENDERER_CSS = '`
  2. `Select-String -Path .\tools\gen\src\targets\index.ts -Pattern 'renderer'`
  3. `Select-String -Path .\tools\dev\src\check.mjs -Pattern 'renderer'`
  4. `pnpm gen; $LASTEXITCODE` 后 `Test-Path apps\pc\src\renderer`
  5. 突变：把三处路径改回旧值，`pnpm gen` 后重跑步骤 4
- 预期：三处都指向 `apps/pc/web/src/styles/`；`pnpm gen` 不再重建旧目录；改回旧值才会重建（证明是这三处在控制）
- 判据：
  - 步骤 1 命中行含 `apps/pc/web/src/styles/tokens.generated.css`
  - 步骤 2、3 命中 = `0`（`renderer` 字样不再出现）
  - 步骤 4 末值 = `0` 且 `Test-Path` = `False`（与 V-12 的 `Test-Path=False` 不互斥，`index.md:357`）
  - 步骤 5 `Test-Path` = `True`（突变证明因果）；随后必须还原并再跑一次 `Test-Path` = `False`
  - 白名单同步：`Test-Path` 校验 `tools/gen/src/targets/index.ts` 里 `apps/pc/web/src/styles/tokens.generated.css` 在 `OUTPUT_WHITELIST` 内（否则 `writeGenerated` 抛「生成路径不在白名单」）
- 给开发的建议：三处是同一件事的三个副本（生成目标 / 白名单 / diff 目录），建议在 `tools/gen` 里导出一个常量数组供三处引用，从根上消掉这类漂移。

#### TC-050 边界：读旧 renderer 的测试全部清掉，`pnpm -r test` 无交互等待
- 覆盖：V-12 / R12（F-12）
- 前置：TC-048、TC-049 通过；§0 基线 18（6 个旧测试读 renderer，PRD `index.md:151` 只列 5 个 → §6 P-2）
- 步骤：
  1. `Select-String -Path .\apps\pc\test\*.ts -Pattern "src', 'renderer'" -List`
  2. `Select-String -Path .\apps\pc\test\*.ts -Pattern "renderer" -List`
  3. `pnpm -r test; $LASTEXITCODE`
  4. `(Get-ChildItem .\apps\pc\web\test\parity.json | Measure-Object).Count`
  5. `Select-String -Path .\tools\gen\test\gen.test.ts -Pattern 'outputs.length, 6'`
- 预期：旧测试零残留；`pnpm -r test` 正常退出、不停在交互提示；生成器产物数仍 6
- 判据：
  - 步骤 1 命中 = `0`（6 个文件——`pages` / `crawler-pages` / `sync-pages` / `recipes-page` / `controls-wiring` / `ui-tokens`——必须全部删除或改写为读新路径）
  - 步骤 2 命中只允许出现在 `render-bridge.test.ts` 的 `fakeRenderer` 语义（那是 P5.1 遗留的渲染桥测试，与目录无关）；出现 `apps/pc/src/renderer` 路径即 fail
  - 步骤 3 末值 = `0`，且输出无 `Watch` / `press` / 交互提示（`index.md:340`「`pnpm -r test` 无交互等待、正常退出」）
  - 步骤 4 输出 = `1`；步骤 5 命中 ≥ 1（`index.md:230`「`tools/gen/test/gen.test.ts` 的产物数仍为 6」）
- 给开发的建议：`apps/pc/test/ui-tokens.test.ts` 是最容易被漏的一个（它在 PRD 的 5 个清单之外读 renderer 目录）；建议把「渲染层相关的断言」整体搬到 `apps/pc/web` 并由 web 包承担，`apps/pc/test` 只留主进程/DB/服务测试。

#### TC-051 安装版（`--dir`）启动后 7 路由不白屏
- 覆盖：V-15 / R15（F-13）
- 前置：TC-045 通过；`electron-builder.yml` 需先补 `apps/pc/web/dist/**`（`index.md:255`）
- 步骤：
  1. `cd d:\Seed\video-keeper; pnpm --filter @keeper/pc build; $LASTEXITCODE`
  2. `pnpm exec electron-builder --dir; $LASTEXITCODE`
  3. `Test-Path .\release\win-unpacked\resources\app.asar`
  4. 启动 `release\win-unpacked\守藏.exe`（或 Playwright `_electron.launch({ executablePath })`），7 条路由各截 1 张图到 `artifacts/ui-parity/`
  5. `Select-String -Path .\apps\pc\web\tests\e2e\installed.spec.ts -Pattern 'TC-051'`
- 预期：`--dir` 产物能启动；7 条路由都有界面（非白屏），截图齐 7 张
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 = `True`
  - 7 张截图文件存在且**非全白**：`Test-Path` 为 True，且每张图字节数 > 10 KB（纯白 PNG 通常是 1–2 KB）
  - 每条路由断言 `[data-testid=app-shell]` 或 auth 卡片可见、`pageerror` 计数 = `0`
  - 截图文件名含路由名，落在 `artifacts/ui-parity/<route>.png`（`index.md:267`「截图存 `artifacts/ui-parity/` 供用户签收」）
  - 步骤 5 命中 ≥ 1
- 给开发的建议：`--dir` 产物不需要装 NSIS 就能跑，是验证 asar 打包最便宜的手段；启动时先设 `--user-data-dir` 到临时目录，避免污染本机真实用户库。

#### TC-052 负例：`files` 缺 `apps/pc/web/dist/**` 必然白屏
- 覆盖：V-15 / R15（F-13）
- 前置：TC-051 通过；§0 基线 12（现状 `files` 四行无 web/dist）
- 步骤：
  1. `Select-String -Path .\electron-builder.yml -Pattern 'apps/pc/web/dist/\*\*'`
  2. 正常态 `npx asar list release\win-unpacked\resources\app.asar | Select-String 'web/dist/index.html'`
  3. 可选手工复核（不纳入本 TC 判据）：临时注释该行跑一次 `electron-builder --dir`，确认 asar 内缺 `web/dist/index.html` 后还原
- 预期：正常态 yml 含该行且 asar 清单含 `web/dist/index.html`；缺行时 asar 内没有该文件
- 判据：
  - 步骤 1 命中 ≥ 1
  - 步骤 2 命中 ≥ 1（一条 `asar list` 即可证明文件真的进包，不需要重复启动 7 路由）
  - 可选手工复核只作留档，不要求每轮执行；若执行，只跑 `electron-builder --dir` + `asar list`，不再启动应用
  - 反向：`files` 有该行但 asar 清单无 `web/dist/index.html` 仍判 fail（白名单写了不等于打进去）
- 给开发的建议：`files` 是白名单不是黑名单，新增目录不写进去就会静默丢包；建议在 CI 里加一条「asar 内必须含 `web/dist/index.html`」的断言，比人眼查 yml 可靠。

#### TC-053 边界：asar 内相对路径解析到 `apps/pc/web/dist`（不是 `app.getAppPath()/../web`）
- 覆盖：V-15 / R15（F-13）
- 前置：TC-051、TC-052 通过；`index.md:253`「这里用 `import.meta.dirname`（与现 `main/index.ts:211` 的 `../../src/renderer/...` 同源），而不是参考项目的 `app.getAppPath()/../web/dist`」
- 步骤：
  1. `Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'import\.meta\.dirname|loadFile|loadURL'`
  2. `Select-String -Path .\apps\pc\src\main\index.ts -Pattern 'app\.getAppPath'`
  3. 在安装版里读窗口尺寸：`_electron` 拿 `BrowserWindow.getBounds()`，断言 `1180×760`
  4. 断言启动分流三分支在安装版仍生效（mock/切库使 `completed=false` 时落 `#/onboarding`）
- 预期：路径用 `import.meta.dirname` 相对拼；无 `app.getAppPath()` 依赖；窗口尺寸与安全项不变
- 判据：
  - 步骤 1 命中 ≥ 1 且命中行含 `web/dist/index.html`
  - 步骤 2 命中 = `0`
  - 步骤 3 断言 `width === 1180` 且 `height === 760`（`window.ts:10`「    width: 1180,」）
  - 步骤 4 断言 `webPreferences` 仍为 `contextIsolation: true` / `nodeIntegration: false` / `sandbox: true`（`window.ts:16-18`），安装版里 `process` 不可见于渲染层
  - 反向：`../../web/dist/index.html` 若少一层 `..` 会指到 `apps/pc/web/web/dist`，突变删一层后 TC-051 必须红
- 给开发的建议：`import.meta.dirname` 在打包后指向 `app.asar/apps/pc/dist/main`，`../../web/dist` 正好回到 `app.asar/apps/pc/web/dist`；这条相对层级只在「`apps/pc/web` 与 `apps/pc/dist` 同级」时成立，改动目录结构要同步改这里并跑本 TC。

---

## 4 不测项清单（出现即越界用例）

| # | 不测什么 | 依据 |
|---|---|---|
| 1 | 后端 API 路径、字段、鉴权语义的变更（7311 与 sidecar 视为不变） | `index.md:134`「不改后端 API 路径、字段与鉴权语义（假设：现有 7311 服务与 sidecar 不变）」 |
| 2 | 视觉重设计的对错（只测「不丢功能 + 令牌有落点」，配色好坏交用户签收） | `index.md:135`「不做视觉重设计（假设：现有深色赛博风格是目标态，antd 只做实现载体）」 |
| 3 | Android 侧任何改动 | `index.md:136`「不迁 Android、不改抓取/同步/资源服务实现」 |
| 4 | 引入 Redux / MobX / React Query 后的行为（本次不允许引入） | `index.md:137`「不引入 Redux/MobX/React Query」 |
| 5 | 移动端 / 窄屏 / 响应式断点 | `index.md:138`「不做移动端/窄屏适配（假设：PC 窗口 1180×760 为唯一目标尺寸）」 |
| 6 | 长期双跑 / 旧多页回滚开关（Q-4 已裁一次性删除） | `index.md:139`「不保留旧多页长期双跑（Q-4 A：B4 后删除）」 |
| 7 | 后端 CORS 方案（Q-5 的 B 分支），只测 Umi `proxy` 的 A 分支 | `index.md:379`「Q-5 开发期跨域按 §0 推荐用 Umi `proxy`，若实施中发现 `/sync` 代理不适配再切后端 CORS」 |
| 8 | Umi / antd / React 版本升级后的行为（版本锁死） | `index.md:381`「Q-7 版本锁 `@umijs/max 4.7.17` / `antd 5.21` / `react 18.3`…升级另开 PRD」 |
| 9 | `apps/crawler`、`apps/android`、DB schema 的实现正确性（既有 `node:test` 保留即可） | `index.md:7`（适用范围不含 crawler 业务逻辑与 android）、`index.md:265`「后端 `node:test` 全程保留」 |
| 10 | 方案 B（原地改造）与方案 C（只换壳）的可用性 | `index.md:273`「取舍：路径连续，但目录语义混乱、回滚困难；不推荐」、`index.md:278`「与「antd-first + 全量 TS」目标冲突…不推荐」 |

---

## 5 覆盖账

### 5.1 V → R → TC 计数（16 行逐条列编号）

| # | V | R | TC 数 | TC |
|---|---|---|---|---|
| 1 | V-1 | R1 | 3 | TC-001、TC-002、TC-003 |
| 2 | V-2 | R2 | 3 | TC-004、TC-005、TC-006 |
| 3 | V-3 | R3 | 3 | TC-045、TC-046、TC-047 |
| 4 | V-3a | R3a | 3 | TC-007、TC-008、TC-009 |
| 5 | V-4 | R4 | 4 | TC-010、TC-011、TC-012、TC-013 |
| 6 | V-5 | R5 | 4 | TC-014、TC-015、TC-016、TC-017 |
| 7 | V-6 | R6 | 3 | TC-018、TC-019、TC-020 |
| 8 | V-7 | R7 | 5 | TC-021、TC-022、TC-023、TC-024、TC-025 |
| 9 | V-8 | R8 | 3 | TC-026、TC-027、TC-028 |
| 10 | V-9 | R9 | 3 | TC-029、TC-030、TC-031 |
| 11 | V-10 | R10 | 4 | TC-032、TC-033、TC-034、TC-035 |
| 12 | V-11 | R11 | 3 | TC-042、TC-043、TC-044 |
| 13 | V-12 | R12 | 3 | TC-048、TC-049、TC-050 |
| 14 | V-13 | R13 | 3 | TC-036、TC-037、TC-038 |
| 15 | V-14 | R14 | 3 | TC-039、TC-040、TC-041 |
| 16 | V-15 | R15 | 3 | TC-051、TC-052、TC-053 |

合计 53 条，与 §3.0 总览逐行对应（3+3+3+3+4+4+3+5+3+3+4+3+3+3+3+3 = 53）。

### 5.2 批次出口 → 用例映射

| 批次 | PRD 出口判据 | 覆盖 TC | 备注 |
|---|---|---|---|
| B0 | V-1、V-2、V-4、V-3a 全过；`file://` 最小页不白屏且 fetch 7311 成功；`Test-Path apps\pc\web\dist\index.html` 为 True；`test:theme` 输出 `72/72 accounted`（`index.md:298`） | TC-001..TC-013（13 条） | 本批不跑 E2E 全量，只跑 `e2e:smoke` |
| B1 | `/login`、`/onboarding` RTL 通过；启动分流三分支正确（V-5、V-6、V-7、V-8）；旧页仍可回退（`index.md:299`） | TC-014..TC-028（15 条） | 旧页回退不是本文件断言面（不测项 6） |
| B2 | 本批页面 parity `control` 全部可交互、`container/copy` 存在/文案相等；V-9、V-14 通过；覆写清单 + 差异例外表签收（`index.md:300`） | TC-029、TC-030、TC-031、TC-039、TC-040、TC-041 + TC-042/044（`PARITY_PAGES=overview,library`） | 042/044 按批跑，B4 才要 177 |
| B3 | 本批 parity 全过；V-10、V-13、V-14 通过；轮询 cleanup 用例通过（`index.md:301`） | TC-032..TC-038 + TC-042/044（`PARITY_PAGES=crawler,recipes,sync`） | 轮询 cleanup = TC-037、TC-038 |
| B4 | V-3、V-11（177/177）、V-12、V-15 全过；`Test-Path apps\pc\src\renderer` 为 False；`pnpm check` 末行 `check 全部通过`（`index.md:302`） | TC-045..TC-053 + TC-042/043/044 全量 | 安装版冒烟 = TC-051..TC-053 |

### 5.3 三向折算（负例 + 边界 ≥ 正例）

| 类别 | 条数 | 逐条编号 |
|---|---|---|
| 正例 | 16 | 001、004、007、010、014、018、021、026、029、032、036、039、042、045、048、051 |
| 负例 | 18 | 002、005、008、011、015、019、022、023、027、030、033、034、038、040、043、046、049、052 |
| 边界 | 19 | 003、006、009、012、013、016、017、020、024、025、028、031、035、037、041、044、047、050、053 |

算式：`16 + 18 + 19 = 53`；`负例 + 边界 = 37 ≥ 正例 16`（全局成立）。逐 V 也不出现「正例多于负例+边界」的单行：每行 V 的正例恒为 1，负例 + 边界恒 ≥ 2（最少的是 V-1/V-2/V-3/V-3a/V-6/V-9/V-12/V-15，均为 1 正 + 1 负 + 1 边 = 2）。

判据来源折算：直引 35、派生 18（派生项已在 §3.0 逐条标注，需开发确认；分歧进 §6）。

### 5.4 盲点雷达（本席主动找的被忽视边界与失败场景，均在用例里落地）

| # | 盲点 | 为什么会被忽视 | 锚 | 落地 TC |
|---|---|---|---|---|
| 1 | `apps/pc/web` 不在 `apps/*` 通配内，`pnpm --filter @keeper/pc-web` 会直接报无匹配 | PRD 只说「要纳入 `pnpm -r typecheck`」，没人会想到改 workspace globs；命令全红时才暴露 | `pnpm-workspace.yaml:2`「  - 'apps/*'」；`index.md:18`「新增 workspace 包要纳入 `pnpm -r typecheck` 与 `pnpm check`」 | TC-001、TC-003 |
| 2 | 第 6 个读 renderer 的旧测试 `ui-tokens.test.ts` 不在 PRD 的删除清单里 | PRD 点名 5 个文件，其余文件「看着只是令牌断言」，实际 `readdirSync` 会在目录删除后抛 ENOENT | `apps/pc/test/ui-tokens.test.ts:7`「const renderer = join(root, 'apps', 'pc', 'src', 'renderer')」；`index.md:151`（只列 5 个） | TC-050、§6 P-2 |
| 3 | 生成器把旧目录写回来，与 `Test-Path=False` 互斥 | B4 删目录后跑一次 `pnpm gen` 就复活；三处路径副本漏改任一即复发 | `tools/gen/src/index.ts:19`、`tools/gen/src/targets/index.ts:7`、`tools/dev/src/check.mjs:7`；`index.md:357` | TC-049 |
| 4 | `gen-dirty` / `gen-diff` 在生成物未入库时**静默跳过**，漂移完全不被拦 | 跳过只打一行 warn，退出码仍是 0，最容易被当成绿 | `tools/dev/src/check.mjs:25-27`「    if (step.needsTrackedGenerated && !hasTrackedGenerated()) {」…「      continue」 | TC-048 判据 |
| 5 | hash 路由下 `location.search` 是空的，深链 query 在 `location.hash` 里 | 现状 7 页都写 `new URLSearchParams(location.search)`（`crawler.js:39`、`library.js:28`、`recipes.js:37`），照抄进 SPA 会全部失效且不报错 | `crawler.js:39`「  const tab = new URLSearchParams(location.search).get('tab')」；`index.md:208`（深链写在 `#` 后） | TC-039、TC-040、TC-041 |
| 6 | 500ms 导入轮询走 `window.keeper` 桥而非 `fetch`，只 mock fetch 的 RTL 测不到 | 大家默认「轮询 = fetch」，这里实际是 preload IPC | `library.js:655-656`「  if (!window.keeper?.library?.importTasks) return []」/「  const tasks = await window.keeper.library.importTasks()」 | TC-037 |
| 7 | 401 与「onboarding 未完成」同时命中时优先级未定义 | 两条 V 各自写跳转，两套守卫谁先跑取决于 `useEffect` 顺序，属隐式契约 | `index.md:333`（401→login）、`index.md:334`（未完成→onboarding） | TC-017、§6 P-4 |
| 8 | parity 的 `kind=copy` 用 `toContain` 就漏「少一个字」 | 「文案相等」与「包含」看着差不多，实际少一个字也能过 | `index.md:339`「`kind=copy` 断言文案相等」 | TC-043 判据 |
| 9 | antd `Table` 的 `rowSelection: {}` 仍会渲染一列空 checkbox | 想隐藏勾选列时传空对象是最直觉的写法，结果只隐藏了功能没隐藏列 | `library.js:66`「  el('kind-chips').hidden = state.view === 'byPerson'」；`index.md:337`「`#/library?view=byPerson` 无勾选列」 | TC-031 |
| 10 | `borderRadius: 0` 与 `ui.cut-sm/cut-md` 的冲突：把切角映射成圆角会打破旧门禁 | PRD 写「`borderRadius` ← `ui.cut-*`（先取 0）」，字面读容易真去映射成 6/12px | `index.md:237`「`fontFamily/fontSize/controlHeight/borderRadius` ← `ui.font`、`ui.space-*`、`ui.cut-*`（先取 `borderRadius: 0`，切角用 CSS `clip-path` 保留）」；`apps/pc/test/ui-tokens.test.ts:58`「  assert.ok(!css.includes('border-radius'), '主题零圆角：不允许 border-radius')」 | TC-013 |

### 5.5 门禁项与人工项清单（谁看 / 看什么 / 留什么证据）

| # | 用例 | 形态 | 谁看 | 看什么 | 留什么证据 |
|---|---|---|---|---|---|
| 1 | TC-048 | 门禁（命令） | 执行人 | `Test-Path apps\pc\src\renderer` = `False`；`pnpm check` 末行 | 两行原文贴送审说明 |
| 2 | TC-049 | 门禁（命令） | 执行人 | 三处路径文件不再含 `renderer`；`pnpm gen` 后旧目录仍未出现 | `Select-String` 输出 + `pnpm gen` 末行 |
| 3 | TC-051 | 人工 + 命令 | 用户 + 执行人 | 安装版 7 路由各 1 张截图不白屏 | `artifacts/ui-parity/<route>.png` 共 7 张 + 启动日志 |
| 4 | TC-052 | 门禁（命令） | 执行人 | `files` 含 `apps/pc/web/dist/**`；asar 清单含 `web/dist/index.html` | `Select-String` 命中行 + `asar list` 命中行 |
| 5 | TC-042 / TC-043 / TC-044 | 门禁（命令） | 执行人 | `177/177 (control/container/copy)` 与每页数对账 | 命令输出三行（总数、分组、`PARITY_PAGES` 收窄态） |

---

## 6 问题项（交 PRD 侧定，本席不裁决）

> 问题项 **6 条（P-1..P-6）非空**，故本文件不写「全过、无问题」，也不代 PRD 侧做取舍。
> 问题项计数口径：本节表内数据行（首列为 `P-n`）逐行数。

| # | 问题 | 影响 | 本席给的处置建议（不代裁） | 依据锚 |
|---|---|---|---|---|
| P-1 | `apps/pc/web` 是否被 workspace 收纳未写进 PRD：`pnpm-workspace.yaml` 只有 `apps/*`（一级），而新包在 `apps/pc/web`（二级） | V-1/V-2/V-3/V-3a/V-4/V-11 的 6 条命令全部依赖 `--filter @keeper/pc-web`，未收纳则 6 个 V 全部不可执行 | PRD §4 B0 补一句「`pnpm-workspace.yaml` 增加 `apps/pc/*`（或把 web 放 `apps/web`）」，并在 B0 出口加 `pnpm -r list \| Select-String '@keeper/pc-web'` 命中 ≥ 1 | `pnpm-workspace.yaml:2`「  - 'apps/*'」；`index.md:18`「新增 workspace 包要纳入 `pnpm -r typecheck` 与 `pnpm check`」；`index.md:298`（B0 出口全是 `--filter` 命令） |
| P-2 | PRD §3.3 列 5 个旧测试文件，实际有 6 个读 `apps/pc/src/renderer`（漏 `ui-tokens.test.ts`） | B4 删目录后 `apps/pc/test` 仍有一个测试 `readdirSync` 抛 ENOENT，`pnpm check` 必红，V-12 无法达成 | 把 `ui-tokens.test.ts` 并入 B4 删除清单；令牌断言改由 `apps/pc/web/src/setup/theme.test.tsx` 承担（V-4 已覆盖同一约束） | `index.md:151`（5 个文件名）；`apps/pc/test/ui-tokens.test.ts:7`「const renderer = join(root, 'apps', 'pc', 'src', 'renderer')」、`:9`「const pages = readdirSync(join(renderer, 'pages'))」 |
| P-3 | `apps/pc/index.html`（P1 骨架占位页）仍在打包白名单，迁移后无任何引用 | V-2「只有一个入口」口径不清：`dist` 内 1 个入口 vs 打包件内 2 个 `index.html`；且该页自带 hex 色值，绕开 72 token 体系 | PRD §3.1 补一句该文件的处置（删除并从 `electron-builder.yml` 的 `files` 摘掉，或保留但声明为死文件） | `apps/pc/index.html:18`「        <p>P1 骨架：窗口、托盘、主进程服务已就绪</p>」、`:7`（`#101014` 等 hex）；`electron-builder.yml:8`「  - apps/pc/index.html」；`index.md:329`（V-2 原文只要求 `Test-Path dist/index.html`） |
| P-4 | V-5 与 V-6 同时命中时优先级未定义（无 token + onboarding 未完成） | 两套守卫的先后决定用户看到 `/login` 还是 `/onboarding`，属不可机判的隐式契约；RTL 断言哪个都可能「对」 | PRD 明写优先级（本席建议「onboarding 未完成优先」：账号都没建时给登录页无意义），并补一条 V 判据 | `index.md:333`「RTL：mock `/api/...` 401 → `location.hash === '#/login'`；访问 `#/library` 无 token → 同上」；`index.md:334`「mock `/api/onboarding/state {completed:false}` → `#/onboarding`；完成后回 `#/overview`」 |
| P-5 | V-11 只给总数 177 与输出格式，未给 `control/container/copy` 三类各自应有多少 | 三类分布无法机判，只能判「和为 177 + 每页数对账」；若开发把某控件误标成 container，总数仍 177，缺一条 control 也照样「过」 | PRD 或 p5-1 §5.2.1 台账给出三类计数（如 control = n1 / container = n2 / copy = n3），写进 `parity.json` 的期望值 | `index.md:339`「输出 `177/177 (control/container/copy)`，任一类缺失即 fail」；`p5-1/index.md:366`「| 合计 | 177 | 177 | 0 |」（只按页给数，不按类） |
| P-6 | `index.md:237` 写 `borderRadius` ← `ui.cut-*`（先取 0），与旧门禁「主题零圆角」（禁 `border-radius`）字面冲突 | 若照字面映射成 6px/12px，`components.css` 或 antd 组件会带圆角，与「保留切角视觉」冲突 | 明确写 `borderRadius: 0`、切角只走 `clip-path`，`ui.cut-*` 用于 `clip-path` 的尺寸而非圆角 | `index.md:237`「`borderRadius` ← `ui.font`、`ui.space-*`、`ui.cut-*`（先取 `borderRadius: 0`，切角用 CSS `clip-path` 保留）」；`apps/pc/test/ui-tokens.test.ts:58`「  assert.ok(!css.includes('border-radius'), '主题零圆角：不允许 border-radius')」 |

---

## 7 计数与自检

### 7.1 可复跑计数（命令由执行人跑，本席无命令授权、未执行）

在本目录 `d:\Seed\video-keeper\docs\prds\20261224193911-p5-2-pc-renderer-umi-spa` 下：

```powershell
(Select-String -Path .\testcase.md -Pattern '^\| R\d').Count          # 期望 16（R1..R15 + R3a）
(Select-String -Path .\testcase.md -Pattern '^\| V-').Count           # 期望 16（§2 V 覆盖表）
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count          # 期望 53（§3.0 总览）
(Select-String -Path .\testcase.md -Pattern '^\| TC-.*\| 正例 \|').Count   # 期望 16
(Select-String -Path .\testcase.md -Pattern '^\| TC-.*\| 负例 \|').Count   # 期望 18
(Select-String -Path .\testcase.md -Pattern '^\| TC-.*\| 边界 \|').Count   # 期望 19
(Select-String -Path .\testcase.md -Pattern '^\| TC-.*\| 直引 \|').Count   # 期望 35
(Select-String -Path .\testcase.md -Pattern '^\| TC-.*\| 派生 \|').Count   # 期望 18
(Select-String -Path .\testcase.md -Pattern '^#### TC-').Count        # 期望 53（明细标题）
(Select-String -Path .\testcase.md -Pattern '^\| P-').Count           # 期望 6（§6 问题项）
```

计数口径说明：

1. R 表表头行是 `| R | 需求点 | …`，`R` 之后是空格而非数字，因此不被 `R\d` 命中；`^\| R\d` 命中 R1..R15 共 15 行，`R3a` 因前缀是 `R3` 也命中同一正则，合计 16 行（与 §1 数据行数一致）。
2. `^\| V-` 只命中 §2 的 16 行；§5.1 首列是数字、附录 A 术语列已改成「验收项（V）」，都不会被计入（这也是本文件刻意把 §5.1 首列写成 `#` 的原因）。
3. `^\| TC-` 只命中 §3.0 总览 53 行；§5.5 首列已改成序号（原先是 TC 号，会把总数抬到 58），附录与术语表均不以 `| TC-` 开头。
4. `^\| TC-.*\| 正例 \|` 等只命中 §3.0 总览的类型列；§5.3 是「正例 16 + 编号清单」的文字行，不含 `| 正例 |` 形式。
5. 若某项实际值与期望不符，以**实际值**为准改 §3.0 与 §5.3，不允许反过来改文档数字凑期望。

### 7.2 自检结论（逐行带依据锚）

1. **V 覆盖 16/16**：§2 逐行对应 PRD `index.md:328-343`（V-1..V-15 + V-3a），无缺项；反向无 §2 里 PRD 不存在的 V，故 `V_MISSING = 0`、`V_DANGLING = 0`。
2. **R 与 V 一一对应**：16 行 R（R1、R2、R3、R3a、R4..R15），按 §2 折成的 R 逐行可查，无游离 R；V-3a 用 R3a 而非 R3，避免与 7 路由全量共用一个编号（`index.md:330-331` 两条判据不同）。
3. **五要素齐全**：53 条明细每条都有「覆盖 / 前置 / 步骤 / 预期 / 判据 / 给开发的建议」六项（比五要素多一项建议），逐条在 §3.1–§3.5 可查；字段口径取自本技能 `references/tiers.md:41`「五要素（覆盖 / 前置 / 步骤 / 预期 / 判据）、R 编号、R 表、**V 覆盖表（V → 折成的 R）**、编写者 / 独立性声明」。
4. **负例 + 边界 ≥ 正例**：`18 + 19 = 37 ≥ 16`（§5.3 逐条编号可数），逐 V 亦成立（每 V 正例恒 1、负+边 ≥ 2）；该硬约束同样出自 `references/tiers.md:41`「负例 + 边界 ≥ 正例」。
5. **判据可执行、不只写「功能正常」**：每条判据都给了命令 + 期望输出/退出码或具名断言（如 `pnpm --filter @keeper/pc-web typecheck; $LASTEXITCODE` 末值 = `0`、`test:theme` 输出 `72/72 accounted`、`Test-Path apps\pc\src\renderer` = `False`、`pnpm check` 末行 `check 全部通过`）。
6. **判别力有突变证据**：TC-002、TC-005、TC-008、TC-011、TC-038、TC-043、TC-046、TC-049 共 8 条要求「先注入缺陷必红、再还原必绿」，防「绿了但抓不住」；TC-052 的 asar 缺失改为 `asar list` 机判 + 可选手工留档，不再算突变。
7. **现状基线未写成已存在**：§0 基线 37 行逐条带 `path:line` 或实跑 Glob 结果；`apps/pc/web` 全链路明确标「待建」（§0 基线 1）。
8. **不测项已隔离**：§4 十条对应 PRD §2 非目标（`index.md:132-139`「**非目标**」下六条）与 §3.3 不推荐方案（`index.md:273`、`index.md:278`），出现即越界。

---

## 附录 A 术语表（中文解释，必填非空）

| 术语 | 中文解释 |
|---|---|
| 验收项（V） | PRD §5.2 验收判据表的行编号（`index.md:328-343`），一条 = 一个可机判需求点；本文件共 16 个（V-1..V-15 与 V-3a） |
| 需求点（R） | 本席从 PRD 折出的最小可测需求单元，每条能追到 V 编号、PRD 节号与原文短句，并另带代码 `path:line` |
| TC | 一条可独立执行、有明确期望输出的验证动作；本文件 TC-001..TC-053 共 53 条 |
| 正例 | 合法输入与正常环境下，验证 PRD 正面要求成立 |
| 负例 | 非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过 |
| 边界 | 正常与异常的分界取值或状态（如 1999ms/2000ms、`loadFile` 的 `hash` 能力、`?path=` 与 `?view=` 冲突、`PARITY_PAGES` 收窄） |
| 直引 | 判据直接来自 PRD 明文（V 判据、§3.1 做法、§4 批次出口、D-1..D-9），不改写含义 |
| 派生 | PRD 未明写细节，本席按 PRD 意图 + 现状契约补出的可机判形态，**需开发确认**，分歧进 §6 |
| 突变（变更注入） | 故意注入一个已知缺陷，要求对应用例变红的验证方式；用来证明用例抓得住缺陷，而不是只能证明「跑过了」 |
| 门禁 | 只认命令退出码与末行/指定输出的用例，不接受「我本地跑过了」 |
| Umi Max | 本项目采用的 React 应用框架（`@umijs/max 4.7.17`），提供路由、构建、代理约定 |
| hash 路由 | URL 里 `#` 之后承载路由（如 `#/crawler?tab=pending`）；`file://` 下没有 HTTP 服务，只有 hash 路由能可靠工作 |
| `publicPath: './'` | 构建产物里的资源引用用相对路径；`file://` 下绝对路径 `/umi.js` 会被解析成盘符根而 404（白屏主因） |
| MFSU | Umi 的模块联邦加速；本项目关掉（`mfsu: false`），因为它在 hash 路由 + 懒加载下会静默卡死（`index.md:257`） |
| 设计令牌（token） | `packages/tokens/src/tokens.json` 里的 72 个命名常量（颜色、间距、切角、时长等），是视觉的唯一源 |
| 生成物 | 由 `tools/gen` 从 token 源自动写出的文件：`tokens.generated.ts`（给 TS/主题读）与 `tokens.generated.css`（给 CSS 读），**不许手改** |
| CSS 变量 | 生成物里 `:root { --cyan: …; }` 形式的变量；命名规则是 token 名去 `ui.` 前缀、`.` 换 `-` |
| 映射表 vs 豁免清单 | `72/72 accounted` 的两个桶：有 antd 槽位的 token 进 `cyberTheme` 映射（值等值断言）；没有槽位的进 CSS 豁免清单（断言 CSS 变量存在）。两桶必须零交集 |
| `cyberTheme` | `src/setup/theme.tsx` 导出的 antd `ThemeConfig`，由 `app.tsx` 的 `rootContainer` 用 `ConfigProvider` 注入 |
| 裸布局 / AppShell | 裸布局（`/login`、`/onboarding`）只渲染 `<Outlet/>`；AppShell 是侧栏 + 标题条 + 主区的业务壳层（`data-testid=app-shell`） |
| parity（对账） | 用 `test/parity.json` 的 177 行清单逐条断言迁移后页面没丢控件/容器/文案；三类分别是 `control`（可交互）、`container`（只存在）、`copy`（文案相等） |
| `data-testid` | 迁移后替代旧 `id` 的稳定测试锚；DOM 与 class 可随 antd 变，testid 不变 |
| 启动分流 | 主进程按「onboarding 是否完成 / 有无会话」决定首屏 hash（onboarding / login / overview），`index.md:207-209` 的等价语义 |
| 路由守卫 | SPA 内再兜一层：未完成引导 → `/onboarding`；无 token → `/login`；401 → `/login`（`replace`） |
| 深链 | 带参数的 hash URL（`?tab=` / `?id=` / `?view=&path=`），刷新后仍能直达同一状态 |
| 轮询 | 定时重复请求：任务列表 2s（`setTimeout` 自续）、导入进度 500ms（`setInterval`）；必须随组件卸载清掉 |
| `window.keeper` | preload 暴露给渲染层的桥；导入进度等能力走它而不是 `fetch`（见 §5.4 第 6 条） |
| asar | Electron 打包后的归档文件；`files` 白名单决定谁进 asar，「有 asar 不等于有 SPA」 |
| `--dir` | `electron-builder --dir` 只产出可运行的解包目录（不生成安装器），是验证打包最便宜的手段 |
| 全量门 | 仓库根 `pnpm check`：typecheck → gen-dirty → gen → gen-diff → test，末行 `check 全部通过` |
| `GENERATED_DIRS` | `tools/dev/src/check.mjs` 里盯生成物漂移的目录清单；生成目标搬家时必须同步改，否则漂移不被拦 |

---

## 附录 B 本席清单自查（10 项，逐行结论 + 证据）

| # | 条目 | 判据 | 判定 | 证据（原文摘句 + 锚） |
|---|---|---|---|---|
| 1 | SDET 席卡：输入空间核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 输入空间 = PRD §5.2 的 16 个 V：`index.md:328`「V-1 \| web 包类型检查通过 \| `pnpm --filter @keeper/pc-web typecheck` → exit 0，末行无 `error TS`」…`index.md:343`「V-15 \| 安装版能加载 SPA」；本席按 V 全集逐条折 R，未引入 PRD 之外的验收项（§2 覆盖完整性行） |
| 2 | SDET 席卡：状态与转移核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 状态与转移：`index.md:207-209`（启动分流三分支）、`index.md:333`「访问 `#/library` 无 token → 同上」（→ `#/login`）、`index.md:334`「完成后回 `#/overview`」、`index.md:335`「锁定期输入禁用、过期后「重新生成」出现」；落到 TC-014..TC-028 共 15 条 |
| 3 | SDET 席卡：失败面核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 失败面：`index.md:350`「`file://` 白屏」「安装版 asar 没打进 `web/dist`」、`index.md:352`「177 个 id 漏迁」、`index.md:353`「轮询/监听泄漏」、`index.md:356`「旧测试大面积失效」；每类各有负例（TC-005/008/040/043/046/049/052 与 TC-038 突变） |
| 4 | SDET 席卡：判据来源核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 每条 TC 标了「直引」或「派生」（§3.0 末列）：直引如 `index.md:332`「输出 `72/72 accounted`、exit 0」；派生如 `index.md:337` 只写「目录丢失显示「重新选择目录」」而没给触发手段，由本席补成 mock 返回体（TC-030 判据首条） |
| 5 | SDET 席卡：确定性核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 确定性：时间类全用 fake timers（§0 阅读约定「时间类一律 fake timers」），`index.md:341`「组件卸载后推进 5s，断言 fetch 调用次数不再增加」；`file://`/dev 双形态靠两条独立用例而非环境猜测（TC-007 判据「断言 `page.url().startsWith('file://')`」） |
| 6 | SDET 席卡：回归资产核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 回归资产：`index.md:265`「B1 删/换 `pages`/`login` 相关旧断言…B4 删剩余源码正则文件」、`index.md:266`「`test/parity.json` 由 `scripts/gen-parity.mjs`…生成」；本席另核到第 6 个读 renderer 的文件（`apps/pc/test/ui-tokens.test.ts:7`）并立 TC-050（§6 P-2） |
| 7 | SDET 席卡：判别力核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 判别力：9 条突变用例（§7.2 第 6 条列举），例 `index.md:339`「任一类缺失即 fail」→ TC-043 要求输出落到 `176/177` 且点名缺失 `oldId`；`index.md:340`「`Test-Path apps\pc\src\renderer` → `False`」→ TC-049 要求「改回旧路径后 `Test-Path` 变 `True`」以证明因果 |
| 8 | SDET 席卡：盲点雷达核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 盲点 10 条在 §5.4，每条带锚与落地 TC；最强三条：`pnpm-workspace.yaml:2`「  - 'apps/*'」（新包不被收纳，6 个 V 全不可执行）、`tools/dev/src/check.mjs:25-27`（生成物未入库时 gen-dirty 静默跳过）、`crawler.js:39`「  const tab = new URLSearchParams(location.search).get('tab')」（照抄进 hash 路由后深链静默失效） |
| 9 | SDET 席卡：覆盖账核对 | 核对：原文摘句非空（全部成立 = hit） | hit | 覆盖账三张：§5.1 逐 V 计数（3+3+3+3+4+4+3+5+3+3+4+3+3+3+3+3 = 53）、§5.2 批次出口映射（`index.md:298-302` 五次出口逐条对应）、§5.3 三向折算（16/18/19）；三张互相校验一致 |
| 10 | SDET 席卡：出题分支覆盖核对 | 核对：覆盖非空（全部成立 = hit） | hit | 出题分支 = 每条 V 至少三分支齐全：16 个 V 每个都有 正例 1 条；负例覆盖「未授权/构建配错/非法参数/状态码 401·409/文案不符」；边界覆盖「1999ms vs 2000ms / `loadFile` 的 `hash` 能力 / `?path=` 与 `?view=` 冲突 / `PARITY_PAGES` 分母 / 三类分账 / 零点交集」；§5.3 逐条编号可查 |

---

**统计**：TC 总数 53；正例 16；负例 18；边界 19；V 覆盖 16/16（V-1、V-2、V-3、V-3a、V-4、V-5、V-6、V-7、V-8、V-9、V-10、V-11、V-12、V-13、V-14、V-15）；R 数 16（R1、R2、R3、R3a、R4..R15）。
