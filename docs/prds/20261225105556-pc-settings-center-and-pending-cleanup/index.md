# PC 设置页、DeepSeek 接入配置与待确认页去置信度（PRD）

> **状态**：已定稿
> **定稿**：2026-12-25（用户确认 Q-7 至 Q-9 采用推荐项 A 并签字）
> **创建**：2026-12-25 10:55:56
> **来源**：用户原话「还有deepseek的接入方式，key不能存在项目里面，放到用户目录的，名字应该叫.Keeper，model使用deepseek-flash，baseurl使用https://api.deepseek.com，要添加一个配置页，放这种公共设置的地方，另外，现在同步目录的设置我们看到在哪里，似乎在一开始注册的时候有后面没有可以改的地方，这个也要放在设置页」「你先等一下，还有一个，待确认页的那个置信度我认为没有意义，去掉吧，把这些都放到一个prd中」；会话内用户确认（2026-12-25，选项答复）：「目录 ~/.Keeper（推荐）」「不止资源目录+ DeepSeek + 后面的伪射手网 token也要」「GET /models 验连通（推荐）」「前后端置信度一并移除」「只做三组（推荐）」；设计源 `docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md`、`docs/prds/20261220220000_Begin/servcies/pc/config/index.md`、`docs/prds/20261220220000_Begin/ui/pc/pages/crawler/index.md`；关联 `docs/prds/20261225094535-ip-model-alignment/index.md`
> **适用范围**：仓库 `d:\Seed\video-keeper`（当前分支 `p5-2-renderer-umi-spa`）；`apps/pc`（主进程配置 / 凭证 / HTTP API、`apps/pc/web` 路由 / 侧栏 / 设置页）、`apps/crawler`（匹配判定、结果接口、任务写库）、`apps/pc/src/main/db/migrations/crawler.ts`（crawler.db 结构），以及 `docs/prds/20261220220000_Begin` 与 `docs/prds/20261224080625-p5-crawler-subtitle/index.md` 中被本 PRD 修订的条款
> **回答目标**：PC 如何提供一个承载公共设置（资源目录 / 字幕 token / DeepSeek 接入配置）的设置页，把 DeepSeek 凭证落到用户目录 `~/.Keeper`，并把待确认页及其前后端的置信度整套移除？
> **不适用**：不做 Begin 设置页其余五组（网络与端口、同步策略、通知、账号与安全、关于）；不把 DeepSeek 接入抓取 / 合并 / PlayableIPInfo 生成链路（本轮只做配置、存储与连通测试）；不改 Android 端、播放内核、转码、同步协议；不改多语言译名与别名模型

---

## 0 结论摘要（已裁）

| 编号 | 议题 | 裁定 | 前置 / 备注 |
|---|---|---|---|
| Q-1 | 本轮需求如何打包 | **已裁：A（采用）**：一份 PRD 同时覆盖「PC 设置页三组 + DeepSeek 配置存 `~/.Keeper` + 待确认页置信度前后端一并移除」 | 用户原话「把这些都放到一个prd中」（2026-12-25，用户确认） |
| Q-2 | 设置页路由与分组范围 | **已裁：A（采用）**：新增 `/settings` 路由与侧栏第五项「设置」，本轮只落三组——资源目录、抓取与字幕（assrt token）、DeepSeek；Begin 设计其余五组留给 P7 | Begin 设置页设计已定义「侧栏第五项『设置』」与七组（`ui/pc/pages/settings/index.md:11-12`）；会话内用户确认「只做三组（推荐）」「不止资源目录+ DeepSeek + 后面的伪射手网 token也要」（2026-12-25） |
| Q-3 | 资源 / 同步目录的修改入口 | **已裁：A（采用）**：设置页提供「更改目录」，按 Begin 3.1 做危险确认 + 校验并复用 `POST /api/config/resource-root`；引导第 1 步与概览页未设置引导保留不动 | 现状引导第 1 步可设、概览仅在未设置时出引导卡，之后无修改入口（§1.1）；用户所称「同步目录」即引导第 1 步的 `PCSettings.resourcePath`（`apps/pc/src/main/config/settings.ts:8-15` 无独立同步目录字段） |
| Q-4 | DeepSeek 配置存放形态 | **已裁：A（采用）**：目录 `~/.Keeper/` 下的 `deepseek.json`；`key` 用 Electron `safeStorage` 加密，模型默认 `deepseek-flash`，Base URL 默认 `https://api.deepseek.com`；接口只回答「已配置 / 未配置」，永不回明文 | 用户原话给定模型 / Base URL，并会话内选择「目录 ~/.Keeper（推荐）」（2026-12-25） |
| Q-5 | DeepSeek 连通测试 | **已裁：A（采用）**：用已保存 Key 发 `GET {baseUrl}/models`（Bearer），不消耗 token；`401` / 网络不可达 / 超时 / 其他 HTTP 错误分文案 | 会话内用户选择「GET /models 验连通（推荐）」（2026-12-25） |
| Q-6 | 「去掉待确认页置信度」的范围 | **已裁：A（采用）**：前后端一并移除——页面置信度列与门槛提示、批量确认 80% 拦截、结果接口字段、匹配打分与门槛、`crawl_result.confidence` 列与类型定义全部删除 | 用户原话「待确认页的那个置信度我认为没有意义，去掉吧」；范围经会话内确认「前后端置信度一并移除」（2026-12-25） |
| Q-7 | 去掉置信度后如何判 `matched` | **已裁：A（采用）**：标题归一命中恰好 1 个，且「年份双方非空且相等」或「季号与集号双方非空且各自相等」→ `matched`，否则 `pending`（与原「综合分 ≥ 0.8」判定等价，不含分数）；B（未采用）：唯一标题命中即 `matched`；C（未采用）：保留内部打分，仅不展示不返回 | 原判定依赖 `scoreMatch ≥ 0.8`（`apps/crawler/src/match/match.ts:36-74`）；A 是把它翻成布尔条件、不改匹配结果；用户确认并签字（2026-12-25），V-7 与 B2 按此判定执行 |
| Q-8 | 确认合并里「低置信度不覆盖」如何处置 | **已裁：A（采用）**：删除 `MergeItem.confidence` 与 `isLowConfidence`；`conflicts` 只由字段差异（如导演列表不同）触发；目标缺失与分片失败使整批失败（`ok:false` + `reverted`），不进 `conflicts`；确认仍覆盖 `title / year`、非空扩展字段写入；B（未采用）：在 A 上再收紧为任意非空字段不同都进冲突且不覆盖（改变 ip-model-alignment Q-7 的写回口径） | `merge.ts:36-37`、`:88-90`、`:134` 现按 confidence < 0.8 判冲突；`:185` 目标缺失与 `:273-278` 分片失败走 `MergeFailure { ok:false, reverted }`（无 `conflicts` 字段）；用户确认并签字（2026-12-25），V-9 与 B2 按此口径执行 |
| Q-9 | assrt token 是否保留抓取页旧入口 | **已裁：A（采用）**：设置页提供设置 / 替换 / 清除；抓取页现有「配置字幕 token」入口保留，弹窗文案改为指向设置页；B（未采用）：只保留设置页入口，删除抓取页旧入口 | 抓取页现入口自述「设置页还没实装」（`apps/pc/web/src/pages/crawler/index.tsx:818`）；会话内用户确认「后面的伪射手网 token也要」进设置页（2026-12-25），并确认签字采用 A |

一句话结论：PC 缺一个公共配置的写入口——把 Begin 设置页的前三组落到新 `/settings` 页，DeepSeek 凭证按用户要求放用户目录 `~/.Keeper` 且只对页面暴露「已配置 / 未配置」；同时把待确认页连同匹配、接口、合并、数据库里的置信度整套删掉，用确定性的「唯一标题命中 + 年份或季集命中」替代。

## 1 事实基线

### 1.1 配置、资源目录与导航现状

| 项 | 值 | 取数方式 |
|---|---|---|
| 数据根默认位置 | `%USERPROFILE%\.video-keeper`（可用 `KEEPER_DATA_DIR` 覆盖） | `apps/pc/src/main/db/paths.ts:8`「  return env.KEEPER_DATA_DIR ?? join(homedir(), '.video-keeper')」 |
| 本机配置模型 | `PCSettings` 6 键：`resourcePath / syncPort / maxLoginAttempts / lockoutMinutes / notifySync / notifyCrawl`，落在 `<数据根>/config.json` | `apps/pc/src/main/config/settings.ts:8-15`「export interface PCSettings {」；`:68`「  const path = join(opts.root, 'config.json')」 |
| 配置读写 API | `GET /api/config`、`PUT /api/config`、`POST /api/config/resource-root` 均已有 | `apps/pc/src/main/server/routes/config.ts:23`「  app.get('/api/config', async (req, reply) => {」、`:32`「  app.put('/api/config', async (req, reply) => {」、`:45`「  app.post('/api/config/resource-root', async (req, reply) => {」 |
| 资源目录写入校验 | 写入时走 `validateResourceRoot`（绝对路径 / 存在 / 可写 / 不在安装目录 / 非盘根 / 非主目录） | `apps/pc/src/main/config/settings.ts:167-170`「      if (patch.resourcePath) {」「        const check = validateResourceRoot(patch.resourcePath)」 |
| 资源目录首次设置点 | 引导第 1 步「选择资源目录」 | `apps/pc/web/src/pages/onboarding/index.tsx:18`「  1: { title: '选择资源目录', lead: 'resource 只存你自己的媒体与字幕，不上传、不经过服务器。', label: '01 / 04 · 目录' }」 |
| 设完之后无修改入口 | 概览页引导卡只在「未设置目录」时显示；已设置时工具栏只有资源目录只读文本与「刷新」按钮，无修改目录入口 | `apps/pc/web/src/pages/overview/index.tsx:330`「  const showGuide = configLoaded && !hasRoot」；`:409`「        <span className=\"meta\" data-testid=\"overview.root\">资源目录：{hasRoot ? root : '未选择目录'}</span>」、`:411-416`「          <Button」「            data-testid=\"overview.refresh\"」 |
| 资源页 / 同步页的无目录提示 | 两页都让用户回概览页选目录 | `apps/pc/web/src/pages/library/index.tsx:39`「const NO_ROOT_NOTICE = '尚未选择资源目录：请在概览页选择目录后再回来'」；`apps/pc/web/src/pages/sync/index.tsx:55`「const NOTICE_NO_ROOT = '尚未选择资源目录，同步不会启动；请先到概览页选择目录'」 |
| 侧栏只有四组、无设置页 | `overview / library / crawler / sync` | `apps/pc/web/src/layouts/menu.ts:3-8`「export const NAV_GROUPS: Array<{ key: NavGroup; label: string; path: string }> = [」…「  { key: 'sync', label: '同步', path: '/sync' },」 |
| 壳层子路由只有 5 条 | `/overview /library /crawler /sync /recipes`，无 `/settings` | `apps/pc/web/.umirc.ts:18-24`「          routes: [」「            { path: '/overview', component: '@/pages/overview' },」… |
| 壳层图标与页表按 `NavGroup` 穷举 | `NAV_ICONS` 只列四组、`SHELL_PAGES` 五项；`NavGroup` 加 `settings` 后必须同步补键，否则 `pnpm -r typecheck`（`tools/dev/src/check.mjs:11`）报缺键 | `apps/pc/web/src/layouts/app-shell.tsx:6`「const SHELL_PAGES = new Set(['overview', 'library', 'crawler', 'recipes', 'sync'])」、`:9`「const NAV_ICONS: Record<NavGroup, string> = {」 |
| 改目录所需的停/启能力现状 | 抓取暂停已有转发入口；同步路由每次请求即时读 `getResourceRoot()`（非常驻任务）；watcher 在启动时捕获旧根、返回 `stop()` 可关闭，但主进程当前未订阅配置根变更 | `apps/pc/src/main/server/routes/crawler.ts:158`「  app.post('/api/crawler/jobs/pause-all', async (req, reply) =>」；`apps/pc/src/main/server/routes/sync.ts:55`「      return deps.config.getResourceRoot()」；`apps/pc/src/main/library/watch.ts:90`「    stop() {」；`apps/pc/src/main/index.ts:159`「      startWatcher(mediaRoot, {」 |
| 既有测试锁死路由数量 | 业务路由恰 7 条、壳层子路由数组等于 5 项，新增设置页必须同步更新断言 | `apps/pc/web/src/routes-config.test.ts:17-19`「  it('业务路由恰 7 条，且只有一条 * 兜底', () => {」；`:38`「    expect(paths).toEqual(['/overview', '/library', '/crawler', '/sync', '/recipes'])」 |

### 1.2 Begin 设置页与凭证设计（上游设计基线）

| 项 | 值 | 取数方式 |
|---|---|---|
| 入口与定位 | 侧栏第五项「设置」，单页七组顺序固定，逐项即时保存、无全局保存按钮 | `docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:11`「| 入口 | 侧栏第五项「设置」 |」、`:12`「| 路由 | 单页，七个分组顺序固定；不跳二级页 |」、`:13`「| 保存 | 逐项即时保存，没有全局「保存」按钮 |」 |
| 密钥项规则 | 只显示「已配置 / 未配置」，永不回显明文 | 同上 `:41`「| 密钥项 | 只显示「已配置 / 未配置」，永不回显明文 |」 |
| 资源目录行与更改目录规则 | 只读路径 + 「打开 / 更改目录」；更改是危险操作：先停同步与抓取、不迁移、不删除旧目录；校验失败留原目录 | 同上 `:47`「| 资源目录 | 只读路径 + 动作：打开 / 更改目录 | 更改是危险操作，见 3.1 |」、`:54-57`「1. confirm 写明：会先停同步与抓取、**不迁移**旧目录内容、**不删除**旧目录。」…「4. 成功后再启动扫描；旧目录原样保留，用户自行处理。」 |
| 字幕源 token 规则 | 动作：设置 / 替换 / 清除；只显示「已配置」；写 `secrets.json`（`safeStorage` 加密），不进 `config.json` / `resource` / 手机；清除要 confirm；密码型控件 | 同上 `:94`「| 字幕源 token | 动作：设置 / 替换 / 清除 | 只显示「已配置」，输入框一次性，保存后不回显 |」、`:99`「- token 写入 `secrets.json`（`safeStorage` 加密），不进 `config.json`、不进 `resource`、不下发手机。」、`:101`「- token 输入框使用密码型控件，粘贴后不回显；保存成功只提示「已配置」。」 |
| 配置服务存放约定 | 本机配置在 `%USERPROFILE%\.video-keeper\config.json`；敏感项在 `%USERPROFILE%\.video-keeper\secrets.json`（safeStorage），当前内容只有 `assrt.token` | `docs/prds/20261220220000_Begin/servcies/pc/config/index.md:26`「| 位置 | `%USERPROFILE%\.video-keeper\config.json` |」、`:40`「| 存放 | `%USERPROFILE%\.video-keeper\secrets.json`，用 Electron `safeStorage` 加密 |」、`:41`「| 内容 | 字幕 provider token（当前只有 `assrt.token`）等第三方凭证 |」 |
| 配置服务密钥接口 | `setSecret` / `hasSecret` 只回答有无、不返回明文 | 同上 `:90`「| `setSecret(key, value)` / `hasSecret(key)` | 加密保存 / 查询是否存在，**不返回明文** | 设置页、抓取服务 |」 |
| Begin 已规划侧栏五项 | 概览 / 资源 / 抓取 / 同步 / 设置 | `docs/prds/20261220220000_Begin/ui/pc/index.md:24`「| 导航 | 侧栏五项，固定顺序：概览 / 资源 / 抓取 / 同步 / 设置 |」 |
| 设置页契约 | `PcSettingsPageData` 与 `SettingItemVM`（开关 / 下拉 / 只读 / 动作） | `docs/prds/20261220220000_Begin/types/pc/pages.md:236`「interface PcSettingsPageData {」、`:262`「- 设置项全部复用 `SettingItemVM`，控件只有开关 / 下拉 / 只读 / 动作四种。」 |
| Begin 未包含 DeepSeek 配置 | 设计源无 DeepSeek 字样；设置页七组里没有 AI / 模型分组 | Grep `DeepSeek` 于 `docs/prds/20261220220000_Begin` → 0 命中；设置页设计 `settings/index.md:3`「PC 的**规则面板**：资源目录、网络与端口、同步策略、抓取与字幕、通知、账号与安全、关于」 |

### 1.3 字幕 token 现状

| 项 | 值 | 取数方式 |
|---|---|---|
| 凭证实现 | `CrawlerSecrets` 单 provider（`assrt`）存 `<数据根>/secrets.json`，`safeStorage` 加密，纯 Node 下退回 base64 | `apps/pc/src/main/crawler/secrets.ts:5-7`「/** token 只存这里，不进 `config.json`、不进日志、不下发 renderer（S-06、S-47） */」「export const SECRETS_FILE = 'secrets.json'」「export const SECRETS_PROVIDER = 'assrt'」；`:45-52`「export class CrawlerSecrets {」… |
| 服务端接口 | 已有 `GET /api/crawler/secrets-status` 与 `POST /api/crawler/subtitle-token`；后者拒绝空 token，没有清除接口 | `apps/pc/src/main/server/routes/crawler.ts:294-325`「  // 字幕凭证：接口形态先定下来，真正的 `safeStorage` 存储在 B3 的 `crawler/secrets.ts` 注入」「  app.get('/api/crawler/secrets-status', async (req, reply) => {」「  app.post('/api/crawler/subtitle-token', async (req, reply) => {」；`:316-319`「    if (token === '') {」「      return { error: 'bad_request', message: 'token 不能为空' }」 |
| 现有设置入口 | 抓取页弹窗，且弹窗文案自己写了「设置页还没实装」 | `apps/pc/web/src/pages/crawler/index.tsx:815-818`「  async function configureToken(): Promise<void> {」「      message: '设置页还没实装，这里先把 token 存进本机（safeStorage）。',」；`:1689`「                <label htmlFor=\"crawler-token\">assrt token</label>」 |

### 1.4 DeepSeek 现状

| 项 | 值 | 取数方式 |
|---|---|---|
| 仓库无 DeepSeek 客户端或配置 | 全仓 Grep `deepseek` 除本 PRD 自身外只命中 ip-model-alignment PRD 的 2 个文件（正文均为「不引入 DeepSeek」的说明） | Grep `deepseek\|DeepSeek` 于仓库根 → 仅 `docs/prds/20261225094535-ip-model-alignment/index.md`、`testcase.md` 与本 PRD 自身 |
| 上一份 PRD 把 DeepSeek 划出本期、留待下一份独立 PRD | 非目标明确不引入；方案 C 提到「AI 补充另立 PRD」 | `docs/prds/20261225094535-ip-model-alignment/index.md:9`「不引入 TMDB / TVmaze / DeepSeek 等外部数据源作为本期抓取来源」、`:114`「不接 TMDB / TVmaze / DeepSeek 等外部数据源（假设：本期只修已有配方抓取结果的落库与展示，外部源与 AI 补充另立 PRD）。」、`:140`「用 TMDB / TVmaze 按标题查季集与每集演职员，再用 DeepSeek 补中文角色名。」 |

### 1.5 待确认页置信度现状（前端 / 接口 / 匹配 / 数据库）

| 项 | 值 | 取数方式 |
|---|---|---|
| 页面置信度列 | 百分比单元格，0–1 乘 100 | `apps/pc/web/src/pages/crawler/index.tsx:161-165`「function confidenceCell(row: Row): string {」「  const value = row.confidence」「  return `${Math.round(value * 100)}%`」；`:1098-1103`「      title: '置信度',」「      key: 'confidence',」 |
| 低置信门槛与拦截 | 前端 `CONFIDENCE_MIN = 0.8`；选中项有低分则批量确认置灰并提示「请先逐条看」；错误文案也提置信度 | 同上 `:45`「const CONFIDENCE_MIN = 0.8」、`:523-526`「  const pendingLow = pendingSelectedRows.filter((row) => {」「    return typeof value !== 'number' || !Number.isFinite(value) || value < CONFIDENCE_MIN」、`:1252-1253`「              disabled={pendingSelectedRows.length === 0 || pendingLow.length > 0}」「              title={pendingLow.length > 0 ? `有 ${pendingLow.length} 条置信度低于 80%，请先逐条看` : ''}」、`:626`「        await alertDialog('无法确认', '需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。')」 |
| 匹配计算与门槛 | `CONFIDENCE_THRESHOLD_PCT = 80`；综合分 = (1.0×标题 + 0.3×年份 + 0.2×季集) / 1.5；`judgeMatch` 以 ≥0.8 判 `matched` | `apps/crawler/src/match/match.ts:3-4`「/** 批量确认门槛：整数化比较，避开 0.7999999 之类的浮点坑（S-34） */」「export const CONFIDENCE_THRESHOLD_PCT = 80」、`:35-49`「export function scoreMatch(item: MatchItem, candidate: MatchCandidate): number {」、`:60-74`「export function judgeMatch(item: MatchItem, candidates: MatchCandidate[]): MatchVerdict {」 |
| 写回 `crawl_result.confidence` | 匹配回写只动三列含 confidence；任务写库 INSERT 也带 confidence | `apps/crawler/src/match/match.ts:111-125`「 * 只动 `crawl_result` 的 `match_status / matched_ip_id / confidence` 三列，永不写 `confirmed`（S-33）。」「  const update = db.prepare('UPDATE crawl_result SET match_status = ?, matched_ip_id = ?, confidence = ? WHERE id = ?')」；`apps/crawler/src/job/scheduler.ts:54`「`INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, created_at)` |
| 结果接口返回与 confirm 422 | VM 含 `confidence`；批量确认对空 / 低置信整批 422 `low_confidence` | `apps/crawler/src/http/routes/results.ts:10`「  confidence: number | null」、`:68`「    confidence: row.confidence,」、`:162-174`「        // 接口层先整批校验，任一条空置信度或未达门槛就整批 422，零写入（S-36）」「              error: 'low_confidence',」「              message: `置信度低于 ${CONFIDENCE_THRESHOLD_PCT}%，整批未写入`」 |
| PC 转发与合并侧低置信判断 | PC 转发结果时带 confidence；merge 里 <0.8 不写回、记 conflicts | `apps/pc/src/main/server/routes/crawler.ts:51`「  confidence?: number \| null」、`:259`「        ...(row.confidence !== undefined ? { confidence: row.confidence } : {}),」；`apps/pc/src/main/library/merge.ts:36-37`「  /** 匹配置信度 0–1；低于 0.8 不写回、记为冲突（TC-029） */」「  confidence?: number \| null」、`:88-90`「function isLowConfidence(confidence: number | null | undefined): boolean {」「  return typeof confidence === 'number' && Math.round(confidence * 100) < 80」、`:134`「    if (isLowConfidence(item.confidence)) conflicts.push(item.resultId)」；`:185`「      if (Number(result.changes) === 0) throw new MergeError('target_missing', `目标已删除：${ipId}`)」；`:273-278`「  } catch (err) {」「    return { ok: false, reason, reverted: confirmed.map((item) => item.resultId) }」 |
| 迁移后既有测试锁死 v2 与修复表 DDL | crawler 空库 / 升级用例断言 `user_version = 2`；`db-repair` 的 TC-B3-19 造「version=2 但没有 crawl_* 表」的库并断言 version 2；`repairOptionalTables` 用含 `confidence` 的 `CRAWLER_V2` 建表 | `apps/crawler/test/db.test.ts:42`「  assert.equal(userVersion(root), 2, 'user_version = 2')」；`apps/pc/test/db-repair.test.ts:49`「  old.exec('PRAGMA user_version = 2')」、`:63`「    assert.equal(version, 2, '补表不跳版本，仍由迁移链管版本号')」；`apps/pc/src/main/db/migrate.ts:37`「  'crawler.db': [{ table: 'crawl_job', ddl: CRAWLER_V2 }],」、`:115-116`「        repairOptionalColumns(db, file)」「        repairOptionalTables(db, file)」 |
| 数据库 schema | `crawler.db` v2 建表含 `confidence REAL`；迁移链目标 version = 2 | `apps/pc/src/main/db/migrations/crawler.ts:17-20`「CREATE TABLE IF NOT EXISTS crawl_result (」「  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, source_url TEXT NOT NULL, payload_json TEXT NOT NULL, confidence REAL,」；`:36-39`「export const CRAWLER_CHAIN: MigrationChain = {」「  target: 2,」 |
| 上游设计 / P5 / 类型里写了置信度 | 页面规定百分比 + 三档色标、批量只允许 ≥80、页面不自己算；P5 Q-5 裁 0–1 刻度与 0.8 门槛；类型定义 `confidence?: number` | `docs/prds/20261220220000_Begin/ui/pc/pages/crawler/index.md:65`「| 置信度 | 百分比 + 三档色标：≥ 80 绿、40–79 黄、< 40 红 |」、`:71`「- **批量确认**：只允许置信度 ≥ 80 的结果；勾选里只要有一条 < 80，批量确认按钮置灰并提示先逐条看。」、`:199`「- 页面不自己算进度与置信度；进度来自任务表，置信度来自匹配服务。」；`docs/prds/20261224080625-p5-crawler-subtitle/index.md:23`「| Q-5 | 置信度刻度与门槛 | A：**存 0–1**，页面 ×100 显示，批量确认门槛 ≥ 0.8」；`docs/prds/20261220220000_Begin/types/pc/index.md:148-149`「  /** 匹配置信度，0–1 */」「  confidence?: number;」；`docs/prds/20261220220000_Begin/types/pc/pages.md:186`「- 任务与结果都只读服务算好的状态；页面不重算进度与置信度。」 |
| 受影响测试 | match 门槛测试、confirm 低置信整批拒测试、抓取页列序注释 | `apps/crawler/test/match.test.ts:132`「test('P5 TC-B2-03 confidence thresholds', async () => {」；`apps/crawler/test/confirm.test.ts:78`「test('P5 TC-B2-05 batch rejects low confidence', async () => {」；`apps/pc/web/src/pages/crawler/crawler.test.tsx:347`「    // 人员格是第 4 列（选择 / 片名 / 匹配 IP / 人员 / 置信度 / 状态 / 操作）」 |

### 1.6 背景与根因

- **公共配置没有写入口**：P3 只做了引导第 1 步选目录与概览页「未设置」引导卡，P5 把字幕 token 临时挂在抓取页弹窗并自述「设置页还没实装」。后果是资源目录设完无法再改，token 只能从抓取页改，新接入的 DeepSeek 同样无处配置；这些设置继续散落会让每个新能力都往页面里塞临时弹窗。
- **DeepSeek 凭证必须先有合规归处**：用户明确要求 Key 不能进项目与仓库，放用户目录 `.Keeper`；现有 `~/.video-keeper/secrets.json` 是单 provider（assrt）结构且属于数据根，与用户要求的「公共配置目录」不同，需独立一小块存储与脱敏接口，否则后续接入 PlayableIPInfo 补全时会把凭证写进错误位置。
- **置信度是无决策价值的派生数**：它是匹配打分函数（标题 / 年份 / 季集加权）的输出，用户无法据此做更优判断，却额外驱动了列表列、置灰、批量拦截、接口字段、数据库列与大量测试；整条链路删除后，匹配判定回归「标题唯一 + 辅助键（年份或季集）核对」的确定性规则，更可解释也更易测。

**上游一致性核对**：
- Begin 已定义设置页（侧栏第五项、七组、改目录危险流程、密钥只回有无），本 PRD 只落地其中三组并新增 DeepSeek 组（Begin 无此组），其余五组留 P7；无冲突，差异记入 Q-2 与 §2。
- Begin 抓取页设计与 P5 Q-5 规定展示置信度、以 ≥80 拦截批量确认，与本 PRD Q-6 相反；以本 PRD 为准，B0 给 `docs/prds/20261220220000_Begin/ui/pc/pages/crawler/index.md`、`types/pc/index.md`、`types/pc/pages.md`、`docs/prds/20261224080625-p5-crawler-subtitle/index.md` 落修订指向 / 删除条款。
- `docs/prds/20261225094535-ip-model-alignment/index.md` 非目标「不引入 DeepSeek 等外部数据源作为本期抓取来源」与本 PRD「只做 DeepSeek 配置与连通测试、不接入抓取链路」一致；后续真正用 DeepSeek 生成单集 PlayableIPInfo 时另立 PRD 再修订该非目标。

## 2 目标与非目标

**目标**

1. 侧栏第五项「设置」可达 `/settings`，页内固定三组：**资源目录**（显示当前路径、打开、更改目录，校验与危险确认按 Begin 3.1）、**抓取与字幕**（assrt token 已配置 / 未配置，设置 / 替换 / 清除）、**DeepSeek**（API Key 已配置 / 未配置、Model 默认 `deepseek-flash`、Base URL 默认 `https://api.deepseek.com`、保存、恢复默认、测试连通）。
2. DeepSeek 配置落在 `~/.Keeper/deepseek.json`：Model / Base URL 明文可读、Key 经 `safeStorage` 加密；`safeStorage` 不可用时 Key 只保留在进程内并提示仅本次会话有效；任何接口响应、页面、日志、`config.json`、`resource` 目录都不出现明文 Key。
3. 设置页点「测试连通」：用已保存 Key 调用 `GET {baseUrl}/models`（Bearer），10 秒超时，返回成功（含耗时）或按 401 / 网络不可达 / 超时 / 其他 HTTP 错误给出不同文案。
4. 待确认页（抓取页「待确认」Tab）不再出现置信度列、低置信置灰、低置信提示与批量确认 80% 拦截；批量确认只取决于选中项数量与状态。
5. 置信度从接口、匹配、合并、数据库、类型中移除：`/api/crawler/results*` 不再返回 `confidence`；`POST /api/crawler/results/confirm` 不再返回 `low_confidence` 422；`crawler.db` 升 v3 删除 `crawl_result.confidence`；匹配改为确定性布尔判定。
6. 设计文档、类型契约与既有测试同步更新，`pnpm check` 末行 `check 全部通过`。

**非目标**

- 不做 Begin 设置页其余五组（网络与端口、同步策略、通知、账号与安全、关于、导出诊断）；假设：这些在 P7「设置·诊断·分发」落地，本轮只保证三组可用且页面结构可按分组扩展。
- 不做 DeepSeek 的抓取 / 匹配 / 合并 / PlayableIPInfo 生成调用，只提供配置存储与连通测试；假设：DeepSeek 真正参与抓取补全另立 PRD（并同步修订 ip-model-alignment 的非目标）。
- 不改引导流程的 4 步结构、不改概览页目录引导逻辑、不改资源页 / 同步页的无目录提示文案。
- 不改 Android 端设置、不改播放内核 / 转码 / 同步协议 / 安装分发。
- 不做多语言译名与别名模型（属 ip-model-alignment 的后续演进）。
- 不做设置搜索（Begin 标注为可选、默认隐藏）。
- 不重做抓取页布局，仅删除置信度相关内容并调整相关文案列宽。

## 3 技术方案

### 3.1 设置页落点：A 新增 `/settings` 独立页（推荐） vs B 塞进概览 / 抓取弹层

**方案 A（推荐）**：新增页面 `apps/pc/web/src/pages/settings/index.tsx`；web 侧 4 个文件小改 + 1 个新页：
- `.umirc.ts` 的 `app-shell` 子路由追加 `/settings`；
- `layouts/menu.ts` 的 `NavGroup` 增 `settings`，`NAV_GROUPS` 追加第五项「设置」；
- `layouts/app-shell.tsx` 的 `SHELL_PAGES` 补 `'settings'`、`NAV_ICONS` 补 `settings` 字形（`NAV_ICONS: Record<NavGroup, string>` 穷举四组，缺键会在 `pnpm -r typecheck` 报 TS2741，见 §1.1）；
- `routes-config.test.ts`（业务路由 8 条、壳层子路由 6 项）与 `app-shell.test.tsx`（导航五项 + `nav.settings`）同步更新；新增 `src/pages/settings/settings.test.tsx`。

页面按 Begin 设置页的行结构（标题 + 说明 + 右侧控件、逐项即时保存、成功 Toast、失败回滚）实现三组：
1. **资源目录**：读 `GET /api/config`（取 `resourceRoot ?? settings.resourcePath`）；「打开」调已有 IPC `shell:openPath`；「更改目录」：
   - 先弹 confirm，文案按 Begin 3.1：会暂停抓取与停止监听旧目录、不迁移旧目录内容、不删除旧目录；
   - 系统目录选择器 `file:pickFolder`；
   - 切换序列（主进程）：若抓取在运行则调 `POST /api/crawler/jobs/pause-all`（`routes/crawler.ts:158`；无运行任务时忽略失败）→ `POST /api/config/resource-root` 校验并 `updateSettings({ resourcePath })` → `ConfigService.onConfigChanged(kind:'root')` 触发主进程切换：停旧 `Watcher`（`watch.ts:90 stop()`）→ 用新根执行 `scanAll / bindAll / buildShards / probePending` → 以新根按原 `onBatch` 逻辑重启 `startWatcher`（`index.ts:159-166`）；同步侧没有常驻任务，`routes/sync.ts:55` 每次请求即时读 `getResourceRoot()`，切换后新请求即用新根；
   - 校验失败（400/403/404/409/507）留在原目录并显示原因；新根切换后的扫描失败只记日志并在行内提示，不回滚路径、不删旧目录；
   - 为可测试，「root 变更 → 停 watcher → 扫描 / 分片 → 重启 watcher」抽成可注入 hooks 的小函数并配 `apps/pc/test/settings-root.test.ts`。
2. **抓取与字幕**：token 状态取 `GET /api/crawler/secrets-status`；保存 / 替换调 `POST /api/crawler/subtitle-token`；清除调新增的 `DELETE /api/crawler/subtitle-token`（§3.2 备注，B1 交付）；只显示「已配置 / 未配置」。
3. **DeepSeek**：按 §3.2 的四行控件实现。

改动面：web 1 新页 + 4 文件小改；PC 主进程新增 root 切换钩子（`main/index.ts` 接线 + 可测函数）与 `DELETE /api/crawler/subtitle-token`；配置与凭证接口其余复用。

**方案 B**：不新增路由，把三组塞进概览页或抓取页的抽屉 / 弹层。改动面小，但违背 Begin 已定「侧栏第五项『设置』」的入口与分组约定，概览页会继续承担配置职责，后续 P7 补齐其余五组时还要搬家；不采用。

**推荐 A**：与 Begin 设置页信息架构一致，入口唯一、路由测试只需扩一条，后续五组按组追加即可。

### 3.2 DeepSeek 配置存储与 API：A 独立 `~/.Keeper` 模块（推荐） vs B 复用 `secrets.json` vs C 明文存放

**方案 A（推荐）**：主进程新增 `apps/pc/src/main/config/deepseek.ts`（路径固定，V-4 按此核对）：
- 目录：`join(homedir(), '.Keeper')`；测试通过构造参数注入 `{ dir?: string; cipher?: SafeStorageLike | null; fetchImpl?: typeof fetch }`（对齐 `CrawlerSecrets` 的 `cipher` 注入先例 `crawler/secrets.ts:34-38`；不新增环境变量）。
- 文件：`deepseek.json`，形状 `{ version: 1, model: string, baseUrl: string, key: { encoding: 'safeStorage', value: string } | null }`；`key` 经 `safeStorage.encryptString` 后 base64 存 `value`，**不写明文**；`safeStorage` 不可用时按 Begin 口径（`servcies/pc/config/index.md:104`「`safeStorage` 不可用 | 敏感项只存活于本次进程」、设置页 `:152`「token 加密不可用 | 密钥行标黄：只能本次会话有效」）Key 仅驻进程内存并返回 `persisted: false`，页面黄条提示「仅本次会话有效」；与 assrt 既有 base64 落盘不同，是有意对齐 Begin 的「不降级落盘」。
- 默认值：`DEFAULT_DEEPSEEK = { model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' }`。
- 读写：复用 `config/atomic-json.ts` 的 `atomicWriteJson` / `readJsonFile`（原子写 + 损坏判定）；读取损坏时回退默认值并保留原文件为 `.bak` 不崩溃；cipher 选择与加解密复用 `CrawlerSecrets` 既有逻辑（参数化或抽公共，不另写一套）。
- HTTP API（新文件 `apps/pc/src/main/server/routes/settings.ts`，注册进 `registerRoutes`；四个端点均沿用 `requireSession` 鉴权，未登录 401；错误体沿用现有 `{ error, message }`，不新增错误码表）：
  - `GET /api/settings/deepseek` → `{ configured, persisted, model, baseUrl, defaults: { model, baseUrl } }`（永不返回 key，也不返回 key 末四位或长度）。
  - `PUT /api/settings/deepseek` body `{ model?, baseUrl?, apiKey? }`：`model` 去空白后非空；`baseUrl` 必须为 `http:` 或 `https:` URL（去掉末尾 `/` 后存）；`apiKey` 省略、为空串或纯空白 → 不改 Key（与页面「留空保持不变」一致）；`apiKey` 为非字符串（数字 / 对象 / 数组）→ 400；`model` / `baseUrl` 校验失败 400 带 `message` 原因且不写入；返回脱敏状态。
  - `DELETE /api/settings/deepseek/key`：清除落盘与内存 Key，返回脱敏状态。
  - `POST /api/settings/deepseek/test`：无 Key → 400 `{ error: 'not_configured', message }`；否则调 `fetchImpl(baseUrl + '/models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(10_000) })`；返回 `{ ok: true, latencyMs }` 或 `{ ok: false, kind, status?, message }`，其中 `kind` 取 `unauthorized`（401/403）/ `http`（其他非 2xx）/ `timeout` / `network`；响应与日志均不含 Key。
- 页面：DeepSeek 组四行——API Key（密码型输入，占位「已配置，留空保持不变」+ 清除按钮 + confirm）、Model、Base URL、测试连通（成功显示耗时或失败分类）；Model / Base URL 各带「恢复默认」。

**方案 B**：Key 复用 `~/.video-keeper/secrets.json` 的 `CrawlerSecrets`，只把 model / baseUrl 放 `~/.Keeper`。问题：用户明确要求 Key 也放用户目录 `.Keeper`；`secrets.json` 当前单 provider 结构（`provider` + 单 `token` 字段）混存多个第三方凭证需改结构并迁移 assrt 数据，风险与收益不匹配。
**方案 C**：Key 明文写 `~/.Keeper/deepseek.json`。实现最短但凭证裸奔，且违背 Begin「密钥项只显示已配置 / 未配置」「敏感项加密存储」的基调，不采用。

**推荐 A**：满足用户指定的路径与命名，复用 `safeStorage` 先例，不碰 assrt 凭证的既有文件。

> 字幕 token 清除的接口补充：现有 `POST /api/crawler/subtitle-token` 对空 token 返回 400（`routes/crawler.ts:316-319`），需在 B1 新增 `DELETE /api/crawler/subtitle-token`（`requireSession` 鉴权，调 `secrets.clear()` 并返回 `{ ok: true, provider }`，无凭证时同样 200 幂等）及 `apps/pc/test/routes.test.ts` 用例；抓取页旧入口若保留（Q-9 A），仅改弹窗提示文案指向设置页。

### 3.3 待确认页与后端去置信度：A 前后端 + 数据库一并移除（推荐） vs B 仅页面隐藏

**方案 A（推荐）**：按 Q-6 做全链路移除：
1. **匹配判定（Q-7 已裁 A，2026-12-25 签字）**：`apps/crawler/src/match/match.ts` 删除 `CONFIDENCE_THRESHOLD_PCT`、`scoreMatch`、`meetsThreshold` 与 `MatchVerdict.confidence`；`judgeMatch(item, candidates)` 改为：标题归一后命中数 0 → `pending`（原因「没有标题命中」）；>1 → `pending`（「标题命中 N 个」）；恰 1 个时，若「`item.year` 与 `candidate.year` 均非空且相等」或「`item.season/episode` 与 `candidate.season/episode` 均非空且分别相等」→ `matched`（「唯一命中」），否则 `pending`（「缺少可核对的年份或季集」）。该布尔条件与原「综合分 ≥ 0.8」逐档等价（标题+年份=1.3/1.5≈0.867；标题+季集=1.2/1.5=0.8；仅标题=1.0/1.5≈0.667 不达标）。`matchPending` 的 SELECT 去掉 `confidence`（`match.ts:115`），UPDATE 改为 `match_status / matched_ip_id` 两列三参（`:118`、`:123` 不再引用 `row.confidence`）。
2. **结果接口**：`apps/crawler/src/http/routes/results.ts` 的 `ResultRow`（`:10`）去 `confidence`、`toResultVM`（`:68`）不再输出该键；`POST /results/confirm` 删除 `low_confidence` 整批 422 校验与 `meetsThreshold` 引用，保留 ids 非空、存在性、已忽略拒绝、已确认幂等。
3. **写库**：`apps/crawler/src/job/scheduler.ts:54` 的 INSERT 去掉 `confidence` 列与对应的 `NULL` 字面量，占位符数量不变。
4. **crawler.db 升 v3**：`apps/pc/src/main/db/migrations/crawler.ts` 保留 `CRAWLER_V2`，新增 v3 步骤执行 `ALTER TABLE crawl_result DROP COLUMN confidence`（Node ≥ 24 内置 SQLite 支持，固定用此写法），`CRAWLER_CHAIN.target = 3`；新库与旧库（v2）都经同一迁移链到 v3；v3 步骤先查 `PRAGMA table_info(crawl_result)`，表不存在或列不存在时跳过 DDL（兼容 `db-repair.test.ts` TC-B3-19 那种「version=2 但没有 crawl_* 表」的库，不能让它抛 `no such table`）；`apps/pc/src/main/db/migrate.ts` 的 `repairOptionalTables`（`:37` 现引用含 `confidence` 的 `CRAWLER_V2`）改引不含该列的 v3 形态建表 DDL（如 `CRAWLER_V3`），避免修复在 v3 后把列补回；既有断言同步更新：`apps/crawler/test/db.test.ts:42/106/110/115` 期望改 3、`apps/pc/test/db-repair.test.ts:63` 期望改 3，并新增 `apps/pc/test/crawler-db-v3.test.ts`（v2 实库升级后无 `confidence` 列且行保留、新库直接 v3、缺表老库不抛错）。
5. **PC 侧**：`apps/pc/src/main/server/routes/crawler.ts` 的 `SidecarResultRow.confidence`（`:51`）与转发 `:259` 一并删除；`apps/pc/src/main/library/merge.ts` 删 `MergeItem.confidence`、`isLowConfidence` 与 `:134` 的低置信分支；按 Q-8 已裁 A：`conflicts` 只由字段差异（如 `:205-215` 导演列表不同）触发，目标缺失（`:185`）与分片失败（`:273-278`）返回 `{ ok: false, reason, reverted }`，不进 `conflicts`；覆盖语义不变（确认覆盖 `title / year`，其余字段非空写入）。
6. **前端**：`apps/pc/web/src/pages/crawler/index.tsx` 删 `CONFIDENCE_MIN`、`confidenceCell`、`pendingLow`、置信度列、批量按钮的 `pendingLow` 禁用与 title 提示；三处含「置信度不足」的弹窗 / 批量提示文案改为「未匹配到作品或缺少年份 / 季集」；`Row` 类型去 `confidence`。
7. **类型、设计文档与测试（B0/B2/B4）**：Begin 设计源直接删改：`ui/pc/pages/crawler/index.md:65/71/199`、`ui/pc/pages/crawler/preview.html`、`servcies/pc/crawler/index.md`、`data-source.md`、`servcies/pc/library/index.md`、`ui/pc/index.html`；`types/pc/index.md:148-149` 删 `confidence`、`types/pc/pages.md:186` 改为「页面不重算进度」；历史 P5 的 `index.md` 与 `spec.md` 不改正文，仅在头部加「被本 PRD 修订」指向（沿用 ip-model-alignment Q-1 口径）；测试同步改写：`apps/crawler/test/match.test.ts`、`confirm.test.ts`、`db.test.ts`；`apps/pc/test/crawler-confirm.test.ts`、`crawler-merge.test.ts`、`db-repair.test.ts`，新增 `crawler-db-v3.test.ts`；`apps/pc/web/src/pages/crawler/crawler.test.tsx`（删门槛 / 列序断言、补 `TC-CF-01` 无置信度与 6 列断言）。

**方案 B**：页面删列但后端保留置信度、门槛与 DB 列，或者只不再展示。实现最小，但与用户「前后端一并移除」相悖，且死字段 / 死分支长期留存；不采用。

**推荐 A**：规则可解释、链路上不存在无消费者的字段；代价是一次迁移与多处测试同步，已在 §4 分批承接。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| 设置页入口、行结构、逐项即时保存与回滚 | `docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md` §一、§二 |
| 资源目录与「更改目录」危险确认、校验与不迁移不删除规则 | 同上 §三、§3.1 |
| 字幕 token 控件形态、只回已配置、清除 confirm | 同上 §六 |
| PC 本机配置位置、`secrets.json` 加密与 `setSecret / hasSecret` 语义 | `docs/prds/20261220220000_Begin/servcies/pc/config/index.md` §二、§2.1、§五 |
| 被本 PRD 删除的抓取页置信度列 / 批量门槛原文 | `docs/prds/20261220220000_Begin/ui/pc/pages/crawler/index.md` 表中「置信度」与「批量确认」两行 |
| 现有匹配打分与判定实现（将被布尔化替代） | `apps/crawler/src/match/match.ts` 全文 |
| DeepSeek 在上一份 PRD 中的定位（下一期独立 PRD） | `docs/prds/20261225094535-ip-model-alignment/index.md` §2、§3 方案 C |

**推荐汇总**：3.1 选 A（独立 `/settings` 页）、3.2 选 A（`~/.Keeper` 独立加密存储）、3.3 选 A（全链路去置信度）；理由分别是贴合 Begin 设置页架构、满足用户凭证路径要求、兑现「前后端一并移除」且不留下死字段。

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | 设计与契约文档修订：Begin `ui/pc/pages/settings/index.md` 补 DeepSeek 组与「本轮只落三组」说明；Begin `ui/pc/pages/crawler/index.md`、`ui/pc/pages/crawler/preview.html`、`servcies/pc/crawler/index.md`、`data-source.md`、`servcies/pc/library/index.md`、`ui/pc/index.html`、`types/pc/index.md`、`types/pc/pages.md` 删改置信度条款；历史 P5 `index.md` 与 `spec.md` 头部加「被本 PRD 修订」指向；`docs/prds/roadmap.md` 本轮不改（P7 行由 P7 PRD 重排） | V-10 通过（仓库内 `Test-Path` 与 `Select-String` 全过：Begin 设计源无置信度门槛 / 三档色标 / `confidence REAL` / `low_confidence` 残留，设置页设计含 DeepSeek 组，P5 两份文件含修订指向） | `git revert` 本批文档提交，无运行时代码 |
| B1 | PC 主进程 `config/deepseek.ts`（`~/.Keeper/deepseek.json`）+ `routes/settings.ts`（GET/PUT/DELETE key/POST test，`requireSession`）+ 注册；新增 `DELETE /api/crawler/subtitle-token`；单测 `test/settings-deepseek.test.ts`（用例标题含 `TC-DS-STORE` / `TC-DS-TEST`）与 `test/routes.test.ts` 字幕凭证删除用例 | V-4、V-5 通过（`# fail 0`；响应无 key；落盘文件无明文 key；空串 apiKey 不覆盖；未登录 401）；V-3 后端部分通过（`test/routes.test.ts` `# fail 0`） | 删除新模块与路由注册、回退 `routes/index.ts` 与 `routes/crawler.ts` 的 DELETE；不影响既有 `/api/config` |
| B2 | 去置信度后端：crawler `match.ts / results.ts / scheduler.ts`（用例改写 `test/match.test.ts`、`confirm.test.ts`、`db.test.ts`）；PC `migrations/crawler.ts` v3 + `migrate.ts` 修复 DDL + `routes/crawler.ts` 转发 + `merge.ts`；新增 `apps/pc/test/crawler-db-v3.test.ts`，改 `db-repair.test.ts`、`crawler-confirm.test.ts`、`crawler-merge.test.ts`；同步 types（Q-7、Q-8 已签字采用 A，2026-12-25） | V-7、V-8、V-9 通过（crawler 相关 `node --test` `# fail 0`；PC 侧 `crawler-db-v3.test.ts` / `db-repair.test.ts` / `db.test.ts` `# fail 0`；v3 迁移与修复后 `PRAGMA table_info(crawl_result)` 均无 `confidence` 列） | 回退本批代码与测试；老库回滚需用 `backup/crawler.db-v2-*.db` 覆盖（迁移前自动备份，仅留最近 3 份） |
| B3 | pc-web 设置页 `/settings`（含 `TC-SET-01/02/03` 用例）+ 侧栏第五项 + `.umirc.ts` + `app-shell.tsx` 的 `SHELL_PAGES / NAV_ICONS` + `routes-config.test.ts` / `app-shell.test.tsx` 同步；PC 主进程 root 切换钩子（`main/index.ts` 订阅 `onConfigChanged(kind:'root')` 停旧 watcher → 新根 `scanAll / bindAll / buildShards / probePending` → 重启 watcher）与 `apps/pc/test/settings-root.test.ts` | V-1、V-2、V-3 通过（`settings.test.tsx`、`routes-config.test.ts`、`app-shell.test.tsx` vitest exit 0 且输出含 `TC-SET-01/02/03`；`test/settings-root.test.ts` `# fail 0`） | 删除设置页与菜单 / 路由 / app-shell 改动、回退 root 切换钩子与对应测试；旧页面不受影响 |
| B4 | pc-web 抓取页去置信度 + 全量回归（pc-web 全量测试、parity、e2e smoke 如可跑、`pnpm check`） | V-6、V-11 通过（`crawler.test.tsx` exit 0；源码无置信度 / confidence；`pnpm check` 末行 `check 全部通过`） | 回退本批前端改动；其后端已由 B2 支撑，单独回退不会恢复列与接口字段 |

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| 1 | 设置页路由 `/settings` 与侧栏第五项「设置」 | V-1 | B3 |
| 2 | 资源目录展示 / 打开 / 更改目录（危险确认 + 校验，失败保留原目录；成功后停旧 watcher、新根扫描并重启 watcher） | V-2 | B3 |
| 3 | 抓取与字幕：assrt token 只显示已配置 / 未配置，支持设置 / 替换 / 清除（含 `DELETE /api/crawler/subtitle-token`） | V-3 | B1（接口与单测）+ B3（页面） |
| 4 | DeepSeek 配置保存到 `~/.Keeper/deepseek.json`（Key 加密只回已配置、默认 model/baseUrl、恢复默认、清除 Key） | V-4 | B1 |
| 5 | DeepSeek 连通测试（`GET /models`，401 / 网络 / 超时 / 其他错误分文案，不泄露 Key） | V-5 | B1 |
| 6 | 待确认页去置信度（列、低置信置灰与提示、批量 80% 拦截、文案） | V-6 | B4 |
| 7 | 匹配确定性判定 + 结果接口去 `confidence` / 去 `low_confidence` 422 + scheduler 不再写 | V-7 | B2 |
| 8 | `crawler.db` v3 迁移删除 `crawl_result.confidence` | V-8 | B2 |
| 9 | PC 转发结果与 `mergeConfirmed` 去 confidence / isLowConfidence | V-9 | B2 |
| 10 | 设计文档与类型契约同步修订 | V-10 | B0 |
| 11 | 全量门通过 | V-11 | B4 |

### 5.2 验收判据

> 测试编号约定：B1 / B2 / B3 / B4 新增或改写的 `node --test` 与 vitest 用例标题必须含下表对应编号（`TC-SET-01`、`TC-SET-02`、`TC-SET-03`、`TC-DS-STORE`、`TC-DS-TEST`、`TC-CF-01`）；V 行的「输出含 …」即以该标题为判据。未写这些编号的新用例视为未覆盖该 V。

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | `/settings` 可访问、侧栏共五项且含 `nav.settings`、高亮归到「设置」；路由断言（业务路由 8 条、壳层子路由 6 项）更新 | `cd apps\pc\web; pnpm exec vitest run src/routes-config.test.ts src/layouts/app-shell.test.tsx src/pages/settings/settings.test.tsx` → exit 0，输出含 `TC-SET-01` |
| V-2 | 设置页读取当前资源目录；更改目录先弹 confirm（暂停抓取、停旧监听、不迁移、不删除），选择后调 `POST /api/config/resource-root`；失败展示原因且页面仍显示原目录；成功后主进程停旧 watcher、按新根 `scanAll / bindAll / buildShards / probePending` 并重启 watcher | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` → exit 0，输出含 `TC-SET-02`；`cd apps\pc; node --test test/settings-root.test.ts` → `# fail 0` |
| V-3 | 字幕 token 只显示「已配置 / 未配置」；保存 / 替换调 `POST /api/crawler/subtitle-token`，清除调 `DELETE /api/crawler/subtitle-token` 并刷新状态；无凭证清除幂等 200，未登录 401 | `cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` → exit 0，输出含 `TC-SET-03`；`cd apps\pc; node --test test/routes.test.ts` → `# fail 0` |
| V-4 | 默认 model=`deepseek-flash`、baseUrl=`https://api.deepseek.com`；保存后 `deepseek.json` 不含明文 Key；`GET /api/settings/deepseek` 只返回 `configured / persisted / model / baseUrl / defaults`（无 key 字段）；`apiKey` 空串不覆盖旧 Key；`DELETE .../key` 后 `configured=false`；`safeStorage` 不可用时 `persisted=false` 且不落明文；未登录 401 | `cd apps\pc; node --test test/settings-deepseek.test.ts` → `# fail 0`，输出含 `TC-DS-STORE` |
| V-5 | 连通测试用已存 Key 调 `GET {baseUrl}/models` + Bearer；无 Key → 400 `not_configured`；401 / 网络异常 / 超时 / 其他非 2xx 分别返回对应 `kind`；响应与日志无 Key | `cd apps\pc; node --test test/settings-deepseek.test.ts` → `# fail 0`，输出含 `TC-DS-TEST` |
| V-6 | 抓取页源码不再含置信度 / confidence / `CONFIDENCE_MIN`；待确认表 6 列且无置信度列；批量确认不再因低置信禁用，三处「置信度不足」文案已改 | `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '置信度','confidence','CONFIDENCE_MIN' -SimpleMatch).Count` → `0`；`cd apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx` → exit 0，输出含 `TC-CF-01` |
| V-7 | `match.ts` / `results.ts` / `scheduler.ts` 源码无 `confidence` / `置信度` / `low_confidence`；按已裁 Q-7/A 口径：唯一标题 + 年份相等 → `matched`，唯一标题 + 季集相等 → `matched`，仅标题相同 → `pending`；批量确认不再因置信度 422 | `(Select-String -Path apps\crawler\src\match\match.ts,apps\crawler\src\http\routes\results.ts,apps\crawler\src\job\scheduler.ts -Pattern 'confidence','置信度','low_confidence' -SimpleMatch).Count` → `0`；`cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts` → `# fail 0` |
| V-8 | 旧 v2 实库升级到 v3 后 `crawl_result` 无 `confidence` 列且既有行保留；新库直接 v3；「version=2 但缺 crawl_* 表」的库升级不抛错并补齐表；`repairOptionalTables` 补表后仍无 `confidence` 列；相关测试 `user_version` 期望为 3 | `cd apps\pc; node --test test/crawler-db-v3.test.ts test/db-repair.test.ts test/db.test.ts` → `# fail 0`；`cd apps\crawler; node --test test/db.test.ts` → `# fail 0` |
| V-9 | PC 转发结果与类型不含 `confidence`；合并删 `isLowConfidence`；按已裁 Q-8/A 口径：`conflicts` 只由字段差异（如导演列表不同）触发，目标缺失 / 分片失败整批返回 `ok:false` + `reverted` | `(Select-String -Path apps\pc\src\main\server\routes\crawler.ts,apps\pc\src\main\library\merge.ts -Pattern 'confidence','isLowConfidence' -SimpleMatch).Count` → `0`；`cd apps\pc; node --test test/routes.test.ts test/crawler-confirm.test.ts test/crawler-merge.test.ts` → `# fail 0` |
| V-10 | B0 文档修订可机判：PRD 自身存在；Begin 设计源不再含置信度门槛 / 三档色标 / `confidence REAL` / `low_confidence`；设置页设计含 DeepSeek 组；P5 `index.md` 与 `spec.md` 各含「被本 PRD 修订」指向 | `Test-Path docs\prds\20261225105556-pc-settings-center-and-pending-cleanup\index.md` → `True`；`(Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\crawler\index.md,docs\prds\20261220220000_Begin\ui\pc\pages\crawler\preview.html,docs\prds\20261220220000_Begin\servcies\pc\crawler\index.md,docs\prds\20261220220000_Begin\data-source.md,docs\prds\20261220220000_Begin\servcies\pc\library\index.md,docs\prds\20261220220000_Begin\ui\pc\index.html -Pattern '置信度 ≥ 80','三档色标','confidence REAL','low_confidence' -SimpleMatch).Count` → `0`；`(Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\settings\index.md -Pattern 'DeepSeek' -SimpleMatch).Count` ≥ 1；`(Select-String -Path docs\prds\20261224080625-p5-crawler-subtitle\index.md,docs\prds\20261224080625-p5-crawler-subtitle\spec.md -Pattern '被本 PRD 修订' -SimpleMatch).Count` ≥ 2 |
| V-11 | 全量门通过 | `pnpm check` → exit 0，末行 `check 全部通过` |

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| `safeStorage` 不可用导致 Key 无法落盘 | 系统凭据服务异常 / Linux 无 keyring / 单测纯 Node 环境 | Key 只留进程内存并返回 `persisted=false`，设置页黄条提示「仅本次会话有效」；重启后 `configured=false`，不把明文降级写入磁盘；单测注入假加密器 |
| `~/.Keeper` 不存在、只读或被占用 | 首次保存 / 权限变化 / 杀软锁定 | 写前 `mkdir -p`，写入走临时文件原子替换；失败返回可读错误（`E_READONLY` 类），保留旧文件并让页面显示行内错误与旧值 |
| 连通测试触发外部网络、401 或误把 Key 写日志 | 用户点「测试连通」；上游变更域名 | 只调 `GET /models` 不消耗 token，10 秒超时；不同失败给不同文案；Key 不出现在响应 / 日志；测试用注入 fetch |
| 去置信度后匹配判定改变导致误匹配或漏匹配 | 仅标题命中、年份缺失、季集缺失、同标题多候选 | 采用 Q-7 方案 A：必须唯一标题命中且有年份或季集之一核对成功；仅标题命中保持 `pending` 并给出原因；用 match 单测覆盖四类分支 |
| 删置信度牵连多端、旧库与多处测试 | crawler 接口 / PC 转发 / merge / 前端列 / 既有测试与设计文档 | 按 B2、B4 分两批；crawler.db v3 迁移先落且有 v2→v3 升级用例（含缺表老库）；`migrate.ts` 修复表 DDL 同步去 `confidence`；V-7/V-9 用源码 0 命中兜底；设计文档在 B0 先修订 |
| 用户降级程序遇到 v3 库 | 升级后回退旧版本程序打开 `crawler.db` | `migrate.ts:94-95` 库版本高于程序支持 target 时抛「请升级程序」；回滚前先停程序，用 `backup/crawler.db-v2-*.db` 覆盖 `crawler.db` 再降级（迁移前自动备份，仅留最近 3 份，`migrate.ts:14`） |
| 新增路由破坏既有导航 / 路由断言与视觉回归 | `routes-config.test.ts` 锁 7 条业务路由、`app-shell.test.tsx` 断言导航；parity 截图若有页面快照 | B3 同批更新断言与 parity 期望；V-1 与 V-11 兜底 |
| 设置页样式与既有页面不一致 | 新页复用的类名 / antd 令牌与概览不一致 | 复用 `styles/components.css` 的双栏页面骨架与 antd 覆写层，不新增独立视觉体系；提交前跑 `pnpm check` |
| DeepSeek 模型名或 Base URL 被改错导致测试失败 | 用户手输错误 / 默认值漂移 | 保存时校验 URL 协议与非空 model；页面提供「恢复默认」；默认值在服务端与测试断言各写一份常量 |

## 7 已裁结论与遗留

**已裁（2026-12-25，用户）**

| 编号 | 结论 |
|---|---|
| Q-1 | 本轮需求打包成一份 PRD：PC 设置页、DeepSeek 接入配置、待确认页去置信度 |
| Q-2 | 新增 `/settings` 与侧栏第五项「设置」，本轮只落三组（资源目录、抓取与字幕、DeepSeek），其余五组留给 P7 |
| Q-3 | 设置页提供「更改目录」，按 Begin 3.1 危险确认 + 校验，复用 `POST /api/config/resource-root`；引导与概览引导保留 |
| Q-4 | DeepSeek 配置放用户目录 `~/.Keeper/deepseek.json`，Key 用 `safeStorage` 加密，默认 model=`deepseek-flash`、baseUrl=`https://api.deepseek.com`，接口只回已配置 / 未配置 |
| Q-5 | 连通测试用 `GET {baseUrl}/models`（Bearer），不消耗 token |
| Q-6 | 待确认页置信度前后端一并移除：页面列 / 置灰 / 提示 / 批量拦截、接口字段、匹配打分、merge 低置信分支、`crawl_result.confidence` 列与相关类型 / 设计文档 |
| Q-7 | 去掉置信度后的 `matched` 判定：标题归一命中恰好 1 个，且年份双方非空且相等 或 季号与集号双方非空且各自相等 → `matched`，否则 `pending`；V-7 与 B2 按此执行 |
| Q-8 | `mergeConfirmed` 删除 `isLowConfidence` 后的冲突口径：`conflicts` 只由字段差异触发；目标缺失 / 分片失败整批失败 `ok:false` + `reverted`；确认仍覆盖 `title / year`、非空扩展字段写入；V-9 与 B2 按此执行 |
| Q-9 | assrt token 保留抓取页旧入口：设置页提供设置 / 替换 / 清除，抓取页现有入口保留且弹窗文案指向设置页 |

**遗留待确认**

1. **设计文档修订归属**：Begin 设置页设计（`ui/pc/pages/settings/index.md`）未包含 DeepSeek 组，本 PRD B0 补入并标注「本轮三组」；如后续 P7 重排七组，需回读本 PRD 的 Q-2 与 §3.2——由后续 P7 PRD 承接。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用（本次无预先设计的 demo 代码或原型）。
