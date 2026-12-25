# PC 设置页、DeepSeek 接入配置与待确认页去置信度 — 测试用例（testcase）

> **设计档**：全量（PRD §5.1 的 11 行功能映射（编号 1..11，`index.md:214-226`）与 §5.2 的 V-1..V-11（`index.md:232-244`）逐条展开，不抽样、不留空档；每个 V 按「正例 / 负例（失败面）/ 边界」三向派生）
> **N=3**：每个 V 至少 3 条；硬约束「负例 + 边界 ≥ 正例」逐 V 成立（逐 V 计数见 §5.1），全局 17 正 + 24 负 + 22 边 = 63，负例 + 边界 46 ≥ 正例 17。
> **来源 PRD**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md`（已定稿，唯一需求源；Q-1..Q-9 全裁 A）
> **编写者**：senior-sdet
> **创建日期**：2026-12-25
> **独立性声明**：本席未参与本 PRD 起草，也未参与 §0 的 Q-1..Q-9 九项裁定；本文件只依 `index.md`（已定稿）§5.2 的 11 条 V 逐条折用例，只记录测试设计与判据；本席**不改 PRD**、**不改 `docs/prds/20261220220000_Begin/**` 设计稿**、**不改任何业务代码与测试文件**、**不写 spec / plan**；本席无命令授权，**未跑任何命令**，故文中所有「现状」均以 `path:line` 原文为已读证据，所有「待建 / 待改」均为未落地项；与设计源 / 现状的口径分歧一律进 §6，不在文内裁决。
> **被测件**：仓库 `d:\Seed\video-keeper` 的交付面 —— `apps/pc/web/src/pages/settings/**`（新建）、`apps/pc/web/.umirc.ts`、`layouts/menu.ts`、`layouts/app-shell.tsx`、`routes-config.test.ts`、`pages/crawler/index.tsx` 与 `crawler.test.tsx`；`apps/pc/src/main/config/deepseek.ts`（新建）、`config/settings.ts`、`config/atomic-json.ts`、`crawler/secrets.ts`、`library/{watch,merge}.ts`、`db/migrations/crawler.ts`、`db/migrate.ts`、`server/routes/{settings,crawler,config,index}.ts`、`main/index.ts`；`apps/crawler/src/match/match.ts`、`http/routes/results.ts`、`job/scheduler.ts`；以及 `docs/prds/20261220220000_Begin/**` 与 `docs/prds/20261224080625-p5-crawler-subtitle/{index,spec}.md` 的 B0 修订面。
> **依据件**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md`（唯一需求源）；设计源 `docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md`、`servcies/pc/config/index.md`、`ui/pc/pages/crawler/index.md`、`ui/pc/index.md`、`types/pc/pages.md`、`types/pc/index.md`；同仓范式 `docs/prds/20261225094535-ip-model-alignment/testcase.md`（头部、§0、§1 R 表、§2 用例、§5 覆盖账的写法按其口径）。
> **执行环境**：Windows 10/11 + PowerShell 5 + Node 24 + pnpm 12.6.0（`package.json:6`「  "packageManager": "pnpm@12.6.0",」）；PC 主进程 / sidecar 单测是 `node --test test/<file>.test.ts`（`apps/pc/package.json:20`「    "test": "node --test \"test/*.test.ts\""」，`apps/crawler/package.json:11`「    "test": "node --test"」）；pc-web 是 vitest（`apps/pc/web/package.json:11`「    "test": "vitest run",」）；全量门在仓库根 `pnpm check`（`package.json:9`「    "check": "node tools/dev/src/check.mjs",」）。
> **交付签名**：testcase｜senior-sdet｜正文基线 fc036ba｜证据 `pnpm check` 末行 `check 全部通过`

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| 命令写法 | 只用 `;` 分隔，不用 `&&`、`??`、bash 语法；`$LASTEXITCODE` 必须在被测命令之后立刻读 | PowerShell 5 不解析 `&&` |
| 判据只认三样 | 命令退出码 / 末行或指定输出串 / 具名断言命中数 | 不接受「功能正常」「看着对」；每条判据都给了可复跑命令与期望值 |
| 断言命名 | 新增 / 改写的 `node --test` 用例标题与 vitest `describe/it` 标题必须含本文 TC 号（尤其 `TC-SET-01/02/03`、`TC-DS-STORE`、`TC-DS-TEST`、`TC-CF-01`）；跑完用 `Select-String -Pattern '<TC号>'` 至少命中 1 | 否则 exit 0 只证明「没报错」，不证明「这条跑了」 |
| 类型三分 | 正例 = 合法输入下正面要求成立；负例 = 非法输入 / 故障环境下有可观察拒绝或失败面；边界 = 正常与异常的分界取值、两态交界、能力上限 | 本文负例 24 + 边界 22 ≥ 正例 17（见 §5.1） |
| 判据来源 | 「直引」= PRD 明文可机判（V 判据原话、§3 约束、§4 批次出口、Q-1..Q-9 裁定）；「派生」= PRD 未写细节，本席按 PRD 意图 + 现状契约补的可机判形态，**需开发确认**，分歧进 §6 | 与同仓范式一致（`docs/prds/20261225094535-ip-model-alignment/testcase.md:24`「\| 判据来源 \| 「直引」= PRD 明文可机判…」） |
| 变更注入型（突变）用例 | 标「突变」的 TC 要求：先人为注入该缺陷跑一次**必须红**，还原后再跑**必须绿** | 只证明「绿」不证明这条用例抓得住缺陷；清单见 §5.4 |
| 现状基线不得写成已存在 | §0.1 基线表逐条带 `path:line`；凡仓库里没有的一律在 TC 前置里写「待建 / 待改」 | 本文件不写任何「已实现」的推测句 |
| 人工项写法 | 不可机判的判据写明「谁看、看什么、留什么证据（截图文件名 / 控制台文本）」 | 清单见 §5.3 |
| 不测项 | PRD §2 非目标、§3 不采用方案，出现即越界用例 | 清单见 §4 |
| PRD 机判命令原样引用 | V-1..V-11 的主判命令与期望值直接照抄 PRD §5.2，不另造与之冲突的命令；附加子命令一律标「派生」 | `index.md:232-244` |
| `Select-String -SimpleMatch` 语义 | 大小写不敏感，且**按 pattern 逐条**产出匹配（同一行命中两个 pattern 会算 2）；期望 0 时不受影响，期望 ≥ N 时须看 §6 P-3；模式含正则元字符或 `|` 时**不加** `-SimpleMatch`（本文已按此修正） | PowerShell 5 行为 |
| 术语 | 见附录 A（中文解释非空） | — |

### 0.1 仓库现状基线（逐条带锚，本席已读原文核实；**不得把下列任何一项写成「已存在」**）

| # | 事实 | 锚 |
|---|---|---|
| 1 | 数据根默认 `%USERPROFILE%\.video-keeper`，可被 `KEEPER_DATA_DIR` 覆盖 | `apps/pc/src/main/db/paths.ts:8`「  return env.KEEPER_DATA_DIR ?? join(homedir(), '.video-keeper')」 |
| 2 | `PCSettings` 是 6 键（`resourcePath / syncPort / maxLoginAttempts / lockoutMinutes / notifySync / notifyCrawl`），无独立「同步目录」字段 | `apps/pc/src/main/config/settings.ts:8`「export interface PCSettings {」、`:15`「}」 |
| 3 | 配置落在 `<数据根>/config.json`，原子写 + `.bak` | `apps/pc/src/main/config/settings.ts:68`「  const path = join(opts.root, 'config.json')」、`:69`「  const bak = `${path}.bak`」 |
| 4 | 配置读写 API 已有三条：`GET /api/config`、`PUT /api/config`、`POST /api/config/resource-root` | `apps/pc/src/main/server/routes/config.ts:23`「  app.get('/api/config', async (req, reply) => {」、`:32`「  app.put('/api/config', async (req, reply) => {」、`:45`「  app.post('/api/config/resource-root', async (req, reply) => {」 |
| 5 | 资源目录写入校验走 `validateResourceRoot`；错误码 → HTTP 映射固定 | `apps/pc/src/main/config/settings.ts:167`「      if (patch.resourcePath) {」、`:168`「        const check = validateResourceRoot(patch.resourcePath)」、`:30`「export const STATUS_BY_CODE: Record<ConfigErrorCode, number> = {」 |
| 6 | 根目录六条校验与拒绝原因（空 / 非绝对 / 盘根 / 主目录 / 安装目录 / 不存在 / 非目录 / 不可写） | `apps/pc/src/main/onboarding/resource-root.ts:22`「const MESSAGES: Record<RootIssue, string> = {」、`:63`「export function validateResourceRoot(p: string, canWrite: (dir: string) => boolean = writable): RootCheck {」 |
| 7 | `updateSettings({ resourcePath })` 成功后以 `kind: 'root'` 广播，但**主进程当前未订阅** | `apps/pc/src/main/config/settings.ts:172`「      const event: ConfigChange = {」、`:173`「        kind: patch.resourcePath !== undefined ? 'root' : 'settings',」、`:191`「    onConfigChanged(cb) {」；本席 Grep `onConfigChanged` 于 `apps/pc/src` → 只命中 `settings.ts:62` 与 `:191` 两行（无订阅方） |
| 8 | 首次设置资源目录只在引导第 1 步与概览页「未设置」引导卡 | `apps/pc/web/src/pages/onboarding/index.tsx:18`「  1: { title: '选择资源目录', lead: 'resource 只存你自己的媒体与字幕，不上传、不经过服务器。', label: '01 / 04 · 目录' }」、`apps/pc/web/src/pages/overview/index.tsx:330`「  const showGuide = configLoaded && !hasRoot」 |
| 9 | 概览页工具栏只有只读路径与「刷新」，无改目录入口 | `apps/pc/web/src/pages/overview/index.tsx:409`「        <span className=\"meta\" data-testid=\"overview.root\">资源目录：{hasRoot ? root : '未选择目录'}</span>」、`:411`「          <Button」、`:413`「            data-testid=\"overview.refresh\"」 |
| 10 | 资源页 / 同步页的无目录提示仍指向概览页 | `apps/pc/web/src/pages/library/index.tsx:39`「const NO_ROOT_NOTICE = '尚未选择资源目录：请在概览页选择目录后再回来'」、`apps/pc/web/src/pages/sync/index.tsx:55`「const NOTICE_NO_ROOT = '尚未选择资源目录，同步不会启动；请先到概览页选择目录'」 |
| 11 | 侧栏只有四组（`overview / library / crawler / sync`），`NavGroup` 无 `settings` | `apps/pc/web/src/layouts/menu.ts:1`「export type NavGroup = 'overview' | 'library' | 'crawler' | 'sync'」、`:3`「export const NAV_GROUPS: Array<{ key: NavGroup; label: string; path: string }> = [」 |
| 12 | 壳层子路由只有 5 条，无 `/settings`；`*` 兜底 1 条 | `apps/pc/web/.umirc.ts:18`「          routes: [」、`:19`「            { path: '/overview', component: '@/pages/overview' },」、`:23`「            { path: '/recipes', component: '@/pages/recipes' },」、`:26`「        { path: '*', component: '@/pages/not-found' },」 |
| 13 | 壳层 `SHELL_PAGES` 五项、`NAV_ICONS` 四键；缺键只在 typecheck 报错，`SHELL_PAGES` 是 `Set<string>` 不参与穷举 | `apps/pc/web/src/layouts/app-shell.tsx:6`「const SHELL_PAGES = new Set(['overview', 'library', 'crawler', 'recipes', 'sync'])」、`:9`「const NAV_ICONS: Record<NavGroup, string> = {」 |
| 14 | `pnpm -r typecheck` 是 `pnpm check` 的第一步 | `tools/dev/src/check.mjs:11`「  { name: 'typecheck', cmd: 'pnpm', args: ['-r', 'typecheck'] }」、`tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」 |
| 15 | 既有路由断言：业务路由白名单 7 条、壳层子路由数组 5 项 | `apps/pc/web/src/routes-config.test.ts:19`「    const business = paths.filter((p) => ['/login', '/onboarding', '/overview', '/library', '/crawler', '/sync', '/recipes'].includes(p))」、`:38`「    expect(paths).toEqual(['/overview', '/library', '/crawler', '/sync', '/recipes'])」 |
| 16 | 设置页不存在；`pages` 下无 `settings` 目录 | 本席 Glob `apps/pc/web/src/pages/settings/**` → 0 命中；Glob `apps/pc/web/src/**/*.{ts,tsx}` 清单里只有 `pages/{login,onboarding,overview,library,crawler,sync,recipes,not-found}` 与 `layouts` / `guards` / `services`，无 `pages/settings/**`、无 `settings.test.tsx` |
| 17 | 抓取暂停已有转发入口 | `apps/pc/src/main/server/routes/crawler.ts:158`「  app.post('/api/crawler/jobs/pause-all', async (req, reply) =>」 |
| 18 | 同步路由每次请求即时读 `getResourceRoot()`，非常驻任务 | `apps/pc/src/main/server/routes/sync.ts:53`「  const rootOr = (reply: { code: (n: number) => unknown }) => {」、`:55`「      return deps.config.getResourceRoot()」 |
| 19 | watcher 在启动时捕获旧根并返回 `stop()`；主进程启动时只调一次 `startWatcher`，无重启用钩子 | `apps/pc/src/main/library/watch.ts:54`「export function startWatcher(resourceRoot: string, opts: WatchOpts): Watcher {」、`:90`「    stop() {」；`apps/pc/src/main/index.ts:159`「      startWatcher(mediaRoot, {」、`:155`「      const mediaRoot = config.getResourceRoot()」 |
| 20 | 启动扫描失败只记日志（不崩、不退） | `apps/pc/src/main/index.ts:196`「    } catch (err) {」、`:197`「      if (!(err instanceof ConfigError)) logger.error('启动扫描失败', { err })」 |
| 21 | 凭证实现：`assrt` 单 provider，落 `<数据根>/secrets.json`，`safeStorage` 加密、纯 Node 下退 base64；有 `clear()` | `apps/pc/src/main/crawler/secrets.ts:6`「export const SECRETS_FILE = 'secrets.json'」、`:7`「export const SECRETS_PROVIDER = 'assrt'」、`:68`「    const payload: SecretsFile =」、`:70`「        ? { version: 1, provider: SECRETS_PROVIDER, encoding: 'base64', token: Buffer.from(value).toString('base64') }」、`:107`「  clear(): void {」 |
| 22 | 路由层 `CrawlerSecrets` 接口只有 `status / save / token?`，**没有 `clear()`** | `apps/pc/src/main/server/routes/crawler.ts:17`「export interface CrawlerSecrets {」、`:22`「}」 |
| 23 | 字幕凭证接口现状：`GET /api/crawler/secrets-status` 与 `POST /api/crawler/subtitle-token`；后者拒绝空 token；**无 DELETE** | `apps/pc/src/main/server/routes/crawler.ts:295`「  app.get('/api/crawler/secrets-status', async (req, reply) => {」、`:304`「  app.post('/api/crawler/subtitle-token', async (req, reply) => {」、`:316`「    if (token === '') {」；本席 Grep `clear` 于 `routes/crawler.ts` → 0 命中 |
| 24 | 抓取页现有 token 入口，弹窗自述「设置页还没实装」 | `apps/pc/web/src/pages/crawler/index.tsx:815`「  async function configureToken(): Promise<void> {」、`:818`「      message: '设置页还没实装，这里先把 token 存进本机（safeStorage）。',」、`:1689`「                <label htmlFor=\"crawler-token\">assrt token</label>」 |
| 25 | 仓库无 DeepSeek 客户端 / 配置 / 路由 | 本席 Grep `deepseek` 于 `docs/prds/20261220220000_Begin` → 0 命中；`apps/pc/src/main/config` 下无 `deepseek.ts`（该目录只有 `settings.ts`、`atomic-json.ts`、`whitelist.ts`）；`apps/pc/src/main/server/routes` 下无 `settings.ts`（现为 `account/auth/config/crawler/devices/guard/imports/index/library/media/onboarding/pairing/pc-login/sync`） |
| 26 | `registerRoutes` 现注册 12 组路由，无 settings 路由 | `apps/pc/src/main/server/routes/index.ts:40`「export function registerRoutes(app: FastifyInstance, deps: RouteDeps) {」、`:49`「  registerConfig(app, { db: deps.db, clock, service: config })」 |
| 27 | 原子写与读 JSON 助手可直接复用（临时文件 → fsync → rename；损坏返回 `invalid`） | `apps/pc/src/main/config/atomic-json.ts:9`「export function atomicWriteJson(path: string, value: unknown): void {」、`:39`「export function readJsonFile(path: string): JsonRead {」 |
| 28 | 抓取页置信度四项现状：常量、单元格、低分筛选、列定义、批量按钮置灰 | `apps/pc/web/src/pages/crawler/index.tsx:45`「const CONFIDENCE_MIN = 0.8」、`:161`「function confidenceCell(row: Row): string {」、`:523`「  const pendingLow = pendingSelectedRows.filter((row) => {」、`:1098`「      title: '置信度',」、`:1252`「              disabled={pendingSelectedRows.length === 0 || pendingLow.length > 0}」 |
| 29 | 抓取页三处「置信度不足」文案 | `apps/pc/web/src/pages/crawler/index.tsx:626`「        await alertDialog('无法确认', '需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。')」、`:633`、`:695`（同句式，1 处为批量失败提示） |
| 30 | 抓取页 `Row` 是 `Record<string, unknown>`，**没有名为 `confidence` 的类型字段可删** | `apps/pc/web/src/pages/crawler/index.tsx:41`「type Row = Record<string, unknown>」；本席 Grep `confidence|置信度` 于该文件 → 10 行命中（`confidence` 5 行：`:161`、`:162`、`:524`、`:1099`、`:1102`；`置信度` 5 行：`:626`、`:633`、`:695`、`:1098`、`:1253`），另有 `CONFIDENCE_MIN` 2 行（`:45`、`:525`） |
| 31 | 抓取页测试列序注释锁死 7 列（含置信度），且夹具带 `confidence` | `apps/pc/web/src/pages/crawler/crawler.test.tsx:347`「    // 人员格是第 4 列（选择 / 片名 / 匹配 IP / 人员 / 置信度 / 状态 / 操作）」、`:318`「              confidence: 0.9,」、`:330`「              confidence: 0.5,」 |
| 32 | 匹配判定现状：门槛常量 80、综合分（1.0 / 0.3 / 0.2 ÷ 1.5）、`judgeMatch` 以 ≥0.8 判 `matched`、`MatchVerdict.confidence` | `apps/crawler/src/match/match.ts:4`「export const CONFIDENCE_THRESHOLD_PCT = 80」、`:36`「export function scoreMatch(item: MatchItem, candidate: MatchCandidate): number {」、`:60`「export function judgeMatch(item: MatchItem, candidates: MatchCandidate[]): MatchVerdict {」、`:27`「  confidence: number | null」 |
| 33 | 匹配回写与读库都引用 `confidence` | `apps/crawler/src/match/match.ts:115`「    .prepare(\"SELECT id, payload_json, confidence FROM crawl_result WHERE match_status = 'pending'\")」、`:118`「  const update = db.prepare('UPDATE crawl_result SET match_status = ?, matched_ip_id = ?, confidence = ? WHERE id = ?')」 |
| 34 | 结果接口 VM 输出 `confidence`；批量确认按门槛整批 422 `low_confidence` | `apps/crawler/src/http/routes/results.ts:10`「  confidence: number | null」、`:68`「    confidence: row.confidence,」、`:163`「        const low = rows.filter((row) => !meetsThreshold(row.confidence)).map((row) => row.id)」、`:168`「              error: 'low_confidence',」 |
| 35 | scheduler 写结果行带 `confidence` 列（字面量 `NULL`） | `apps/crawler/src/job/scheduler.ts:54`「    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, created_at)」、`:55`「     VALUES (?, ?, ?, ?, NULL, 'pending', ?)`」 |
| 36 | `crawler.db` 迁移链 `target: 2`，v2 建表含 `confidence REAL` | `apps/pc/src/main/db/migrations/crawler.ts:7`「export const CRAWLER_V2 = `」、`:18`「  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, source_url TEXT NOT NULL, payload_json TEXT NOT NULL, confidence REAL,」、`:37`「  target: 2,」 |
| 37 | 迁移器备份只留 3 份；库版本高于 target 拒绝打开；修复列 / 修复表在迁移后执行 | `apps/pc/src/main/db/migrate.ts:14`「const BACKUP_KEEP = 3」、`:94`「        if (version > chain.target) {」、`:115`「        repairOptionalColumns(db, file)」、`:116`「        repairOptionalTables(db, file)」 |
| 38 | `repairOptionalTables` 用含 `confidence` 的 `CRAWLER_V2` 建表 | `apps/pc/src/main/db/migrate.ts:37`「  'crawler.db': [{ table: 'crawl_job', ddl: CRAWLER_V2 }],」 |
| 39 | 既有断言锁死 `user_version = 2`（crawler 空库 / 升级 / 补表） | `apps/crawler/test/db.test.ts:42`「  assert.equal(userVersion(root), 2, 'user_version = 2')」、`:106`、`:110`、`:115`；`apps/pc/test/db-repair.test.ts:49`「  old.exec('PRAGMA user_version = 2')」、`:63`「    assert.equal(version, 2, '补表不跳版本，仍由迁移链管版本号')」 |
| 40 | 既有低置信用例（阈值 / 批量拒 / 低置信不覆盖） | `apps/crawler/test/match.test.ts:132`「test('P5 TC-B2-03 confidence thresholds', async () => {」、`:45`「    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, created_at)」；`apps/crawler/test/confirm.test.ts:78`「test('P5 TC-B2-05 batch rejects low confidence', async () => {」、`:16`「    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, matched_ip_id, created_at)`」；`apps/pc/test/crawler-merge.test.ts:254`「test('TC-029 low confidence no overwrite and conflict recorded', () => {」 |
| 41 | PC 转发层带 `confidence`；merge 有 `confidence` 字段、`isLowConfidence` 与低置信分支 | `apps/pc/src/main/server/routes/crawler.ts:51`「  confidence?: number | null」、`:259`「        ...(row.confidence !== undefined ? { confidence: row.confidence } : {}),」；`apps/pc/src/main/library/merge.ts:37`「  confidence?: number | null」、`:88`「function isLowConfidence(confidence: number | null | undefined): boolean {」、`:134`「    if (isLowConfidence(item.confidence)) conflicts.push(item.resultId)」 |
| 42 | merge 的失败面：目标缺失抛 `target_missing`；分片失败整体 `ROLLBACK` 返回 `{ ok:false, reason, reverted }` 且无 `conflicts` 键 | `apps/pc/src/main/library/merge.ts:185`「      if (Number(result.changes) === 0) throw new MergeError('target_missing', `目标已删除：${ipId}`)」、`:274`「    db.exec('ROLLBACK')」、`:277`「    return { ok: false, reason, reverted: confirmed.map((item) => item.resultId) }」 |
| 43 | merge 的 `conflicts` 现状第二来源是导演列表差异（写 `mergeConflict:`） | `apps/pc/src/main/library/merge.ts:207`「        const differs = existing.length > 0 && JSON.stringify(existing) !== JSON.stringify(incoming)」、`:214`「          if (!conflicts.includes(item.resultId)) conflicts.push(item.resultId)」 |
| 44 | `apps/pc/test` 现 37 个测试文件，**无 `settings-root.test.ts`、无 `routes-settings.test.ts`、无 `settings-deepseek.test.ts`、无 `crawler-db-v3.test.ts`** | 本席 Glob `apps/pc/test/*.test.ts` → 37 个命中；含 `crawler-confirm.test.ts`、`crawler-merge.test.ts`、`db-repair.test.ts`、`db.test.ts`、`config.test.ts`、`watcher.test.ts`、`routes.test.ts`（`routes.test.ts` 见第 45 条） |
| 45 | `routes.test.ts` 现仅 2 条用例，无任何凭证 / 设置用例 | `apps/pc/test/routes.test.ts:19`「test('TC-B0-06 登录响应与日志都不含明文密码', async () => {」、`:37`「test('TC-B3-06 扫码授权后 PC 轮询拿到会话', async () => {」 |
| 46 | 测试服务器注入位已有 `crawlerSecrets`，可注入假加密器 / 假 sidecar | `apps/pc/test/helpers/server.ts:7`「export async function startTestServer(deps: {」、`:13`「  crawlerSecrets?: CrawlerSecrets」 |
| 47 | 旧 P5 文档已有一行「被本 PRD 修订」指向 ip-model-alignment；P5 `spec.md` 无指向行 | `docs/prds/20261224080625-p5-crawler-subtitle/index.md:3`「> **被本 PRD 修订**：`docs/prds/20261225094535-ip-model-alignment/index.md`（Q-1 采用 A；本文件正文不改写，仅增本指向）」；本席 Grep `被本 PRD 修订` 于 `docs/prds/20261224080625-p5-crawler-subtitle/spec.md` → 0 命中 |
| 48 | Begin 设计源现状仍含置信度三档色标与 80 门槛（2 处），且无 DeepSeek 字样 | `docs/prds/20261220220000_Begin/ui/pc/pages/crawler/index.md:65`「| 置信度 | 百分比 + 三档色标：≥ 80 绿、40–79 黄、< 40 红 |」、`:71`「- **批量确认**：只允许置信度 ≥ 80 的结果；勾选里只要有一条 < 80，批量确认按钮置灰并提示先逐条看。」；本席 Grep `DeepSeek` 于 `docs/prds/20261220220000_Begin` → 0 命中 |
| 49 | Begin 设置页设计（七组，无 DeepSeek）与配置服务设计（`secrets.json`、`setSecret/hasSecret`、`safeStorage` 不可用口径） | `docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:3`「PC 的**规则面板**：资源目录、网络与端口、同步策略、抓取与字幕、通知、账号与安全、关于」、`:13`「| 保存 | 逐项即时保存，没有全局「保存」按钮 |」、`:41`「| 密钥项 | 只显示「已配置 / 未配置」，永不回显明文 |」；`docs/prds/20261220220000_Begin/servcies/pc/config/index.md:40`「| 存放 | `%USERPROFILE%\.video-keeper\secrets.json`，用 Electron `safeStorage` 加密 |」、`:104`「| `safeStorage` 不可用 | 敏感项只存活于本次进程，提示重新输入 |」 |
| 50 | Begin 侧栏五项已含「设置」；`PcSettingsPageData` 与 `SettingItemVM` 四类控件 | `docs/prds/20261220220000_Begin/ui/pc/index.md:24`「| 导航 | 侧栏五项，固定顺序：概览 / 资源 / 抓取 / 同步 / 设置 |」、`docs/prds/20261220220000_Begin/types/pc/pages.md:236`「interface PcSettingsPageData {」、`:262`「- 设置项全部复用 `SettingItemVM`，控件只有开关 / 下拉 / 只读 / 动作四种。」 |
| 51 | 上一份 PRD 把 DeepSeek 划出本期 | `docs/prds/20261225094535-ip-model-alignment/index.md:9`「不引入 TMDB / TVmaze / DeepSeek 等外部数据源作为本期抓取来源」、`:114`「不接 TMDB / TVmaze / DeepSeek 等外部数据源」 |
| 52 | 上一份 PRD 已为 P5 `spec.md` 留过同类「修订指向」先例（只增指向不改正文） | `docs/prds/20261225094535-ip-model-alignment/spec.md:68`「| S-2 | 五份历史 PRD 顶部各加一行「被本 PRD 修订」指向，只增不删正文 |」 |
| 53 | 路由守卫判定：先 onboarding 未完成，再无 token，再白名单 | `apps/pc/web/src/guards/decide.ts:14`「export function decideGuard(i: GuardInput): GuardDecision {」、`:16`「  if (i.completed === false) return i.path === '/onboarding' ? 'allow' : '/onboarding'」 |
| 54 | 无 token 时 `api()` 合成 401，不发业务请求 | `apps/pc/web/src/services/api.ts:48`「export async function api(path: string, init: RequestInit = {}): Promise<Response> {」、`:50`「  if (!token && !isPublicPath(path)) return unauthorizedResponse()」 |
| 55 | 既有根目录切换前端行为：`pickFolder` → `POST /api/config/resource-root` → 重拉 `GET /api/config` | `apps/pc/web/src/pages/overview/overview.test.tsx:214`「  it('pickFolder → POST /api/config/resource-root → 重拉 /api/config 并显示新目录', async () => {」、`:236`「    expect(JSON.parse(String(init.body))).toEqual({ path: 'D:/NewMedia' })」 |
| 56 | 既有 e2e 业务路由清单只列 5 条（不含 `/settings`） | `apps/pc/web/tests/e2e/routes.spec.ts:7`「const BUSINESS = ['#/overview', '#/library', '#/crawler', '#/sync', '#/recipes']」、`apps/pc/web/tests/e2e/installed.spec.ts:14`「const BUSINESS = ['#/overview', '#/library', '#/crawler', '#/sync', '#/recipes']」 |
| 57 | 登录响应与日志脱敏已有先例断言（明文不回显） | `apps/pc/test/routes.test.ts:30`「    assert.ok(!text.includes('Passw0rd!'))」 |
| 58 | 抓取页 `configureToken` 优先走 preload 桥 `crawler.saveToken`，失败再走 HTTP | `apps/pc/web/src/pages/crawler/index.tsx:831`「      const save = bridge?.crawler?.saveToken」、`:835`「        const res = await api('/api/crawler/subtitle-token', { method: 'POST', body: JSON.stringify({ token }) })」 |
| 59 | preload 暴露 `file.pickFolder`、`shell.openPath`、`crawler.saveToken/secretsStatus` | `apps/pc/src/preload/index.ts:31`「  file: { pickRecipeFile(): Promise<string | null>; pickFolder(): Promise<string | null>; pickFiles(): Promise<string[]> }」、`:35`「  shell: { openPath(path: string): Promise<boolean> }」、`:43`「    saveToken(token: string): Promise<boolean>」 |
| 60 | `secrets.json` 当前为单 provider 结构（`provider` + 单 `token`），无多凭证字段 | `apps/pc/src/main/crawler/secrets.ts:15`「interface SecretsFile {」、`:17`「  provider: string」、`:19`「  token: string」 |

---

## 1 需求条目

> 每条 R 的锚 ≥ 2 项、且来自 ≥ 2 个不同文件：一项是本 PRD `index.md`（V 编号 / 节号 / 原文短句），另一项是设计源或仓库代码 `path:line`（附该行原文子串）。
> 路径约定：`index.md` = `docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md`（唯一需求源）；其余路径写仓库相对路径。
> R 与 V 不是一对一：同一 V 拆成多条 R（一条 R 只表达一个可机判点），全部 R 在 §5.2 的 V 覆盖表里被收口。

| R | 需求一句话 | PRD 依据锚（V/节 + 原文 + 设计源 / 代码 path:line 原文子串） | 对应 V |
|---|---|---|---|
| R-01 | `/settings` 挂进 app-shell 子路由，业务路由 8 条、壳层子路由 6 项，`*` 兜底仍 1 条 | V-1；§3.1；`index.md:129`「`.umirc.ts` 的 `app-shell` 子路由追加 `/settings`」、`index.md:132`「`routes-config.test.ts`（业务路由 8 条、壳层子路由 6 项）」；`apps/pc/web/.umirc.ts:18`「          routes: [」、`apps/pc/web/src/routes-config.test.ts:38`「    expect(paths).toEqual(['/overview', '/library', '/crawler', '/sync', '/recipes'])」 | V-1 |
| R-02 | 侧栏第五项「设置」：`NavGroup` 增 `settings`、`NAV_GROUPS` 追加、`nav.settings` 高亮 | V-1；§3.1；`index.md:130`「`layouts/menu.ts` 的 `NavGroup` 增 `settings`，`NAV_GROUPS` 追加第五项「设置」」；`apps/pc/web/src/layouts/menu.ts:1`「export type NavGroup = 'overview' | 'library' | 'crawler' | 'sync'」、`docs/prds/20261220220000_Begin/ui/pc/index.md:24`「| 导航 | 侧栏五项，固定顺序：概览 / 资源 / 抓取 / 同步 / 设置 |」 | V-1 |
| R-03 | `SHELL_PAGES` 与 `NAV_ICONS` 同步补 `settings`，缺键在 typecheck 报错；`/settings` 输出 `settings.sidebar` 与 `settings.topbar-meta` | V-1；§3.1；`index.md:131`「`layouts/app-shell.tsx` 的 `SHELL_PAGES` 补 `'settings'`、`NAV_ICONS` 补 `settings` 字形」；`apps/pc/web/src/layouts/app-shell.tsx:6`「const SHELL_PAGES = new Set(['overview', 'library', 'crawler', 'recipes', 'sync'])」、`:9`「const NAV_ICONS: Record<NavGroup, string> = {」、`tools/dev/src/check.mjs:11`「  { name: 'typecheck', cmd: 'pnpm', args: ['-r', 'typecheck'] }」 | V-1 |
| R-04 | 设置页固定三组（资源目录 / 抓取与字幕 / DeepSeek），行结构「标题 + 说明 + 右侧控件」，逐项即时保存、无全局保存按钮 | V-1；§3.1；`index.md:134`「页面按 Begin 设置页的行结构（标题 + 说明 + 右侧控件、逐项即时保存、成功 Toast、失败回滚）实现三组」；`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:13`「| 保存 | 逐项即时保存，没有全局「保存」按钮 |」、`:37`「| 分组 | 七个，顺序固定；组标题吸顶 |」 | V-1 |
| R-05 | 设置页受守卫约束：引导未完成 → `/onboarding`、无 token → `/login`；无 token 不发业务请求 | V-1；§3.1；`index.md:128`「新增页面 `apps/pc/web/src/pages/settings/index.tsx`」、`index.md:146`「**方案 B**：不新增路由，把三组塞进概览页或抓取页的抽屉 / 弹层」；`apps/pc/web/src/guards/decide.ts:16`「  if (i.completed === false) return i.path === '/onboarding' ? 'allow' : '/onboarding'」、`apps/pc/web/src/services/api.ts:50`「  if (!token && !isPublicPath(path)) return unauthorizedResponse()」 | V-1 |
| R-06 | 设置页读取当前资源目录（`GET /api/config` 的 `resourceRoot ?? settings.resourcePath`），空态显示「未选择目录」 | V-2；§3.1；`index.md:135`「**资源目录**：读 `GET /api/config`（取 `resourceRoot ?? settings.resourcePath`）」；`apps/pc/src/main/server/routes/config.ts:29`「    return { settings: service.getSettings(), resourceRoot: service.getSettings().resourcePath, configVersion, updatedAt }」、`apps/pc/web/src/pages/overview/index.tsx:409`「        <span className=\"meta\" data-testid=\"overview.root\">资源目录：{hasRoot ? root : '未选择目录'}</span>」 | V-2 |
| R-07 | 「更改目录」先弹 confirm：会暂停抓取与停止监听旧目录、不迁移旧目录内容、不删除旧目录 | V-2；§3.1；`index.md:136`「先弹 confirm，文案按 Begin 3.1：会暂停抓取与停止监听旧目录、不迁移旧目录内容、不删除旧目录」；`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:54`「1. confirm 写明：会先停同步与抓取、**不迁移**旧目录内容、**不删除**旧目录。」 | V-2 |
| R-08 | 选目录走 `file:pickFolder`，提交 `POST /api/config/resource-root` body `{ path }`；「打开」走 `shell:openPath` | V-2；§3.1；`index.md:137`「系统目录选择器 `file:pickFolder`」、`index.md:135`「「打开」调已有 IPC `shell:openPath`」；`apps/pc/src/main/index.ts:52`「  ipcMain.handle('file:pickFolder', async () => {」、`apps/pc/src/main/server/routes/config.ts:50`「    const { path } = (req.body ?? {}) as { path?: string }」、`apps/pc/web/src/pages/overview/overview.test.tsx:236`「    expect(JSON.parse(String(init.body))).toEqual({ path: 'D:/NewMedia' })」 | V-2 |
| R-09 | 校验失败（400/403/404/409/507）留在原目录并展示原因，不回退成「未配置」 | V-2；§3.1；`index.md:139`「校验失败（400/403/404/409/507）留在原目录并显示原因」；`apps/pc/src/main/config/settings.ts:30`「export const STATUS_BY_CODE: Record<ConfigErrorCode, number> = {」、`apps/pc/src/main/onboarding/resource-root.ts:63`「export function validateResourceRoot(p: string, canWrite: (dir: string) => boolean = writable): RootCheck {」、`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:56`「3. 校验失败留在原目录，不回退成「未配置」。」 | V-2 |
| R-10 | 切换序列（主进程）：停旧 watcher → 新根 `scanAll / bindAll / buildShards / probePending` → 重启 watcher；抽成可注入 hooks 的小函数 | V-2；§3.1；`index.md:138`「停旧 `Watcher`（`watch.ts:90 stop()`）→ 用新根执行 `scanAll / bindAll / buildShards / probePending` → 以新根按原 `onBatch` 逻辑重启 `startWatcher`」、`index.md:140`「抽成可注入 hooks 的小函数并配 `apps/pc/test/settings-root.test.ts`」；`apps/pc/src/main/library/watch.ts:90`「    stop() {」、`apps/pc/src/main/index.ts:155`「      const mediaRoot = config.getResourceRoot()」、`:159`「      startWatcher(mediaRoot, {」 | V-2 |
| R-11 | 改目录前若抓取在运行先 `POST /api/crawler/jobs/pause-all`（无运行任务时忽略失败）；同步侧无常驻任务、新请求即读新根 | V-2；§3.1；`index.md:138`「若抓取在运行则调 `POST /api/crawler/jobs/pause-all`（`routes/crawler.ts:158`；无运行任务时忽略失败）」；`apps/pc/src/main/server/routes/crawler.ts:158`「  app.post('/api/crawler/jobs/pause-all', async (req, reply) =>」、`apps/pc/src/main/server/routes/sync.ts:55`「      return deps.config.getResourceRoot()」 | V-2 |
| R-12 | 新根切换后的扫描失败只记日志并在行内提示，不回滚路径、不删旧目录 | V-2；§3.1；`index.md:139`「新根切换后的扫描失败只记日志并在行内提示，不回滚路径、不删旧目录」；`apps/pc/src/main/index.ts:197`「      if (!(err instanceof ConfigError)) logger.error('启动扫描失败', { err })」、`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:151`「| 保存失败 | 行内错误 + 回滚到旧值 | 重试 |」 | V-2 |
| R-13 | 字幕 token 状态只显示「已配置 / 未配置」（`GET /api/crawler/secrets-status`） | V-3；§3.1；`index.md:141`「token 状态取 `GET /api/crawler/secrets-status`」、`index.md:236`「字幕 token 只显示「已配置 / 未配置」」；`apps/pc/src/main/server/routes/crawler.ts:295`「  app.get('/api/crawler/secrets-status', async (req, reply) => {」、`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:41`「| 密钥项 | 只显示「已配置 / 未配置」，永不回显明文 |」 | V-3 |
| R-14 | 设置 / 替换调 `POST /api/crawler/subtitle-token`；输入框密码型、粘贴不回显、保存成功只提示「已配置」 | V-3；§3.1；`index.md:141`「保存 / 替换调 `POST /api/crawler/subtitle-token`」；`apps/pc/src/main/server/routes/crawler.ts:304`「  app.post('/api/crawler/subtitle-token', async (req, reply) => {」、`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:101`「- token 输入框使用密码型控件，粘贴后不回显；保存成功只提示「已配置」。」 | V-3 |
| R-15 | 新增 `DELETE /api/crawler/subtitle-token`：`requireSession`、调 `clear()`、返回 `{ ok: true, provider }`、无凭证幂等 200 | V-3；§3.2 备注；`index.md:169`「需在 B1 新增 `DELETE /api/crawler/subtitle-token`（`requireSession` 鉴权，调 `secrets.clear()` 并返回 `{ ok: true, provider }`，无凭证时同样 200 幂等）」；`apps/pc/src/main/server/routes/crawler.ts:17`「export interface CrawlerSecrets {」、`apps/pc/src/main/crawler/secrets.ts:107`「  clear(): void {」 | V-3 |
| R-16 | 清除 token 需 confirm；未登录一律 401 | V-3；§3.2；`index.md:141`「清除调新增的 `DELETE /api/crawler/subtitle-token`（§3.2 备注，B1 交付）」；`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:100`「- 清除 token 要 confirm：清除后字幕功能整体禁用，已有字幕文件与物料保留。」、`apps/pc/src/main/server/routes/crawler.ts:305`「    if (!needAuth(req)) {」 | V-3 |
| R-17 | DeepSeek 配置落 `join(homedir(), '.Keeper')/deepseek.json`，形状 `{ version, model, baseUrl, key }`；默认 `deepseek-flash` / `https://api.deepseek.com` | V-4；§3.2；`index.md:154`「目录：`join(homedir(), '.Keeper')`」、`index.md:155`「默认值：`DEFAULT_DEEPSEEK = { model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' }`」；`apps/pc/src/main/db/paths.ts:8`「  return env.KEEPER_DATA_DIR ?? join(homedir(), '.video-keeper')」（对照：数据根可被环境变量覆盖，`.Keeper` 不走环境变量）、`apps/pc/src/main/crawler/secrets.ts:6`「export const SECRETS_FILE = 'secrets.json'」 | V-4 |
| R-18 | Key 经 `safeStorage` 加密后 base64 存 `value`、不落明文；不可用时只驻内存并 `persisted: false`，不降级落盘 | V-4；§3.2；`index.md:154`「`key` 经 `safeStorage.encryptString` 后 base64 存 `value`，**不写明文**」、`index.md:108`「`safeStorage` 不可用时 Key 只保留在进程内并提示仅本次会话有效」；`apps/pc/src/main/crawler/secrets.ts:111`「  private cipher(): SafeStorageLike | null {」、`docs/prds/20261220220000_Begin/servcies/pc/config/index.md:104`「| `safeStorage` 不可用 | 敏感项只存活于本次进程，提示重新输入 |」 | V-4 |
| R-19 | `GET /api/settings/deepseek` 只返回 `{ configured, persisted, model, baseUrl, defaults }`，永不返回 key（含末四位 / 长度） | V-4；§3.2；`index.md:158`「`GET /api/settings/deepseek` → `{ configured, persisted, model, baseUrl, defaults: { model, baseUrl } }`（永不返回 key，也不返回 key 末四位或长度）」、`index.md:237`「`GET /api/settings/deepseek` 只返回 `configured / persisted / model / baseUrl / defaults`（无 key 字段）」；`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:41`「永不回显明文」、`apps/pc/src/main/server/routes/config.ts:24`「    if (!requireSession(db, clock, req).ok) {」 | V-4 |
| R-20 | `PUT /api/settings/deepseek` 校验：`model` 去空白非空；`baseUrl` 必须 `http:`/`https:` 且去末尾 `/`；`apiKey` 省略 / 空串 / 纯空白不改 Key；非字符串 400；失败不写入 | V-4；§3.2；`index.md:159`「`model` 去空白后非空；`baseUrl` 必须为 `http:` 或 `https:` URL（去掉末尾 `/` 后存）；`apiKey` 省略、为空串或纯空白 → 不改 Key；`apiKey` 为非字符串 → 400；`model` / `baseUrl` 校验失败 400 带 `message` 原因且不写入」；`apps/pc/src/main/server/routes/config.ts:8`「function fail(reply: FastifyReply, err: unknown) {」、`docs/prds/20261220220000_Begin/servcies/pc/config/index.md:85`「`updateSettings(patch)` \| 校验失败不写入、保留旧值并记告警」 | V-4 |
| R-21 | `DELETE /api/settings/deepseek/key` 清除落盘与内存 Key，返回脱敏状态（`configured: false`） | V-4；§3.2；`index.md:160`「`DELETE /api/settings/deepseek/key`：清除落盘与内存 Key，返回脱敏状态」、`index.md:237`「`DELETE .../key` 后 `configured=false`」；`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:17`「- 改一项存一项，成功 Toast，失败回滚并说明原因」、`apps/pc/src/main/config/settings.ts:28`「export type ConfigErrorCode = 'E_NO_RESOURCE' | 'E_READONLY' | 'E_SPACE' | 'E_PATH_NOT_ALLOWED' | 'E_PATH_NOT_FOUND'」 | V-4 |
| R-22 | 读写复用 `atomicWriteJson` / `readJsonFile`；文件损坏回退默认值并保留原文件为 `.bak` 不崩；四个端点未登录 401 | V-4；§3.2；`index.md:156`「读取损坏时回退默认值并保留原文件为 `.bak` 不崩溃」、`index.md:157`「四个端点均沿用 `requireSession` 鉴权，未登录 401」；`apps/pc/src/main/config/atomic-json.ts:9`「export function atomicWriteJson(path: string, value: unknown): void {」、`:39`「export function readJsonFile(path: string): JsonRead {」、`apps/pc/src/main/server/routes/config.ts:24`「    if (!requireSession(db, clock, req).ok) {」 | V-4 |
| R-23 | 连通测试无 Key → 400 `{ error: 'not_configured' }` | V-5；§3.2；`index.md:161`「`POST /api/settings/deepseek/test`：无 Key → 400 `{ error: 'not_configured', message }`」、`index.md:238`「无 Key → 400 `not_configured`」；`docs/prds/20261220220000_Begin/servcies/pc/config/index.md:43`「| 未配置 | 对应能力整体禁用（如字幕抓取），不反复 401 |」、`apps/pc/src/main/server/routes/crawler.ts:316`「    if (token === '') {」 | V-5 |
| R-24 | 有 Key 时调 `GET {baseUrl}/models` + `Authorization: Bearer`，10 秒超时；成功返回 `{ ok: true, latencyMs }` | V-5；§3.2；`index.md:161`「否则调 `fetchImpl(baseUrl + '/models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(10_000) })`；返回 `{ ok: true, latencyMs }`」、`index.md:21`「用已保存 Key 发 `GET {baseUrl}/models`（Bearer），不消耗 token」；`apps/pc/test/helpers/server.ts:7`「export async function startTestServer(deps: {」、`docs/prds/20261225094535-ip-model-alignment/index.md:114`「不接 TMDB / TVmaze / DeepSeek 等外部数据源」 | V-5 |
| R-25 | 失败分类 `unauthorized`（401/403）/ `http`（其他非 2xx）/ `timeout` / `network`；响应与日志都不含 Key | V-5；§3.2；`index.md:161`「其中 `kind` 取 `unauthorized`（401/403）/ `http`（其他非 2xx）/ `timeout` / `network`；响应与日志均不含 Key」、`index.md:238`「401 / 网络异常 / 超时 / 其他非 2xx 分别返回对应 `kind`；响应与日志无 Key」；`apps/pc/test/routes.test.ts:30`「    assert.ok(!text.includes('Passw0rd!'))」 | V-5 |
| R-26 | DeepSeek 组四行控件：API Key（密码型、占位「已配置，留空保持不变」、清除按钮 + confirm）、Model、Base URL、测试连通；Model / Base URL 各带「恢复默认」 | V-5；§3.2；`index.md:162`「页面：DeepSeek 组四行——API Key（密码型输入，占位「已配置，留空保持不变」+ 清除按钮 + confirm）、Model、Base URL、测试连通（成功显示耗时或失败分类）；Model / Base URL 各带「恢复默认」」；`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:38`「| 行结构 | 标题 + 一行说明 + 右侧控件；说明写「为什么」不写「请操作」 |」、`:152`「| token 加密不可用 | 密钥行标黄：只能本次会话有效 | 重新输入 |」 | V-5 |
| R-27 | 抓取页源码不再含 `置信度` / `confidence` / `CONFIDENCE_MIN`（机判 0 命中） | V-6；§3.3；`index.md:239`「`(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '置信度','confidence','CONFIDENCE_MIN' -SimpleMatch).Count` → `0`」、`index.md:179`「删 `CONFIDENCE_MIN`、`confidenceCell`、`pendingLow`、置信度列」；`apps/pc/web/src/pages/crawler/index.tsx:45`「const CONFIDENCE_MIN = 0.8」、`:161`「function confidenceCell(row: Row): string {」、`:523`「  const pendingLow = pendingSelectedRows.filter((row) => {」 | V-6 |
| R-28 | 待确认表 6 列（选择 / 标题 / 匹配作品 / 人员 / 状态 / 操作），无置信度列；人员仍第 4 格 | V-6；§3.3；`index.md:239`「待确认表 6 列且无置信度列」、`index.md:180`「`apps/pc/web/src/pages/crawler/crawler.test.tsx`（删门槛 / 列序断言、补 `TC-CF-01` 无置信度与 6 列断言）」；`apps/pc/web/src/pages/crawler/index.tsx:1098`「      title: '置信度',」、`apps/pc/web/src/pages/crawler/crawler.test.tsx:347`「    // 人员格是第 4 列（选择 / 片名 / 匹配 IP / 人员 / 置信度 / 状态 / 操作）」 | V-6 |
| R-29 | 批量确认只取决于选中项数量与状态，不再因低置信禁用与提示 | V-6；§3.3；`index.md:110`「批量确认只取决于选中项数量与状态」、`index.md:179`「批量按钮的 `pendingLow` 禁用与 title 提示」；`apps/pc/web/src/pages/crawler/index.tsx:1252`「              disabled={pendingSelectedRows.length === 0 || pendingLow.length > 0}」、`:1253`「              title={pendingLow.length > 0 ? `有 ${pendingLow.length} 条置信度低于 80%，请先逐条看` : ''}」 | V-6 |
| R-30 | 三处「置信度不足」弹窗 / 批量提示文案改为「未匹配到作品或缺少年份 / 季集」 | V-6；§3.3；`index.md:179`「三处含「置信度不足」的弹窗 / 批量提示文案改为「未匹配到作品或缺少年份 / 季集」」、`index.md:239`「三处「置信度不足」文案已改」；`apps/pc/web/src/pages/crawler/index.tsx:626`「需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。」、`:633`、`:695` | V-6 |
| R-31 | 抓取页现有「配置字幕 token」入口保留（Q-9 A），弹窗文案改为指向设置页 | V-6；§0 Q-9；`index.md:25`「设置页提供设置 / 替换 / 清除；抓取页现有「配置字幕 token」入口保留，弹窗文案改为指向设置页」；`apps/pc/web/src/pages/crawler/index.tsx:815`「  async function configureToken(): Promise<void> {」、`:818`「      message: '设置页还没实装，这里先把 token 存进本机（safeStorage）。',」 | V-6 |
| R-32 | 匹配判定改布尔：标题归一命中恰 1 个 +（年份双方非空相等 或 季号与集号双方非空各自相等）→ `matched`，否则 `pending`；删 `CONFIDENCE_THRESHOLD_PCT` / `scoreMatch` / `meetsThreshold` / `MatchVerdict.confidence` | V-7；§3.3；`index.md:23`「标题归一命中恰好 1 个，且「年份双方非空且相等」或「季号与集号双方非空且各自相等」→ `matched`，否则 `pending`」、`index.md:174`「恰 1 个时，若「`item.year` 与 `candidate.year` 均非空且相等」或「`item.season/episode` 与 `candidate.season/episode` 均非空且分别相等」→ `matched`（「唯一命中」），否则 `pending`（「缺少可核对的年份或季集」）」；`apps/crawler/src/match/match.ts:4`「export const CONFIDENCE_THRESHOLD_PCT = 80」、`:36`「export function scoreMatch(item: MatchItem, candidate: MatchCandidate): number {」、`:60`「export function judgeMatch(item: MatchItem, candidates: MatchCandidate[]): MatchVerdict {」 | V-7 |
| R-33 | `pending` 三种原因文案：没有标题命中 / 标题命中 N 个 / 缺少可核对的年份或季集 | V-7；§3.3；`index.md:174`「标题归一后命中数 0 → `pending`（原因「没有标题命中」）；>1 → `pending`（「标题命中 N 个」）；…否则 `pending`（「缺少可核对的年份或季集」）」；`apps/crawler/src/match/match.ts:64`「    return { status: 'pending', matchedIpId: null, confidence: null, reason: '没有标题命中' }」、`:67`「    return { status: 'pending', matchedIpId: null, confidence: null, reason: `标题命中 ${hits.length} 个` }」 | V-7 |
| R-34 | `matchPending` 的 SELECT 去 `confidence`，UPDATE 只写 `match_status / matched_ip_id`（两列三参，含 id） | V-7；§3.3；`index.md:174`「`matchPending` 的 SELECT 去掉 `confidence`（`match.ts:115`），UPDATE 改为 `match_status / matched_ip_id` 两列三参」；`apps/crawler/src/match/match.ts:115`「    .prepare(\"SELECT id, payload_json, confidence FROM crawl_result WHERE match_status = 'pending'\")」、`:118`「  const update = db.prepare('UPDATE crawl_result SET match_status = ?, matched_ip_id = ?, confidence = ? WHERE id = ?')」 | V-7 |
| R-35 | 结果接口 VM 去 `confidence`；批量确认删 `low_confidence` 整批 422，保留 ids 非空 / 存在性 / 已忽略拒绝 / 已确认幂等 | V-7；§3.3；`index.md:175`「`ResultRow`（`:10`）去 `confidence`、`toResultVM`（`:68`）不再输出该键；`POST /results/confirm` 删除 `low_confidence` 整批 422 校验与 `meetsThreshold` 引用，保留 ids 非空、存在性、已忽略拒绝、已确认幂等」；`apps/crawler/src/http/routes/results.ts:10`「  confidence: number | null」、`:68`「    confidence: row.confidence,」、`:163`「        const low = rows.filter((row) => !meetsThreshold(row.confidence)).map((row) => row.id)」 | V-7 |
| R-36 | scheduler 写库 INSERT 去 `confidence` 列与 `NULL` 对应项，占位符数量不变 | V-7；§3.3；`index.md:176`「`apps/crawler/src/job/scheduler.ts:54` 的 INSERT 去掉 `confidence` 列与对应的 `NULL` 字面量，占位符数量不变」；`apps/crawler/src/job/scheduler.ts:54`「    `INSERT INTO crawl_result (id, job_id, source_url, payload_json, confidence, match_status, created_at)」、`:55`「     VALUES (?, ?, ?, ?, NULL, 'pending', ?)`」 | V-7 |
| R-37 | `match.ts` / `results.ts` / `scheduler.ts` 源码无 `confidence` / `置信度` / `low_confidence`（机判 0） | V-7；§5.2；`index.md:240`「`(Select-String -Path apps\crawler\src\match\match.ts,apps\crawler\src\http\routes\results.ts,apps\crawler\src\job\scheduler.ts -Pattern 'confidence','置信度','low_confidence' -SimpleMatch).Count` → `0`」；`apps/crawler/src/match/match.ts:27`「  confidence: number | null」、`apps/crawler/src/http/routes/results.ts:168`「              error: 'low_confidence',」、`apps/crawler/src/job/scheduler.ts:54` | V-7 |
| R-38 | `CRAWLER_CHAIN.target = 3`，保留 `CRAWLER_V2`，新增 v3 步骤 `ALTER TABLE crawl_result DROP COLUMN confidence` | V-8；§3.3；`index.md:177`「`apps/pc/src/main/db/migrations/crawler.ts` 保留 `CRAWLER_V2`，新增 v3 步骤执行 `ALTER TABLE crawl_result DROP COLUMN confidence`…`CRAWLER_CHAIN.target = 3`」；`apps/pc/src/main/db/migrations/crawler.ts:7`「export const CRAWLER_V2 = `」、`:18`「  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, source_url TEXT NOT NULL, payload_json TEXT NOT NULL, confidence REAL,」、`:37`「  target: 2,」 | V-8 |
| R-39 | v3 步骤先查 `PRAGMA table_info(crawl_result)`，表或列不存在时跳过 DDL（「version=2 但没有 crawl_* 表」的库不抛 `no such table`） | V-8；§3.3；`index.md:177`「v3 步骤先查 `PRAGMA table_info(crawl_result)`，表不存在或列不存在时跳过 DDL（兼容 `db-repair.test.ts` TC-B3-19 那种「version=2 但没有 crawl_* 表」的库，不能让它抛 `no such table`）」、`index.md:241`「「version=2 但缺 crawl_* 表」的库升级不抛错并补齐表」；`apps/pc/test/db-repair.test.ts:43`「test('TC-B3-19 crawler.db 版本号已到 2 却没有抓取表时启动补齐', () => {」、`:47`「  old.exec('CREATE TABLE IF NOT EXISTS accounts (account_id TEXT PRIMARY KEY);')」 | V-8 |
| R-40 | `repairOptionalTables` 改引不含 `confidence` 的建表 DDL，v3 后补表不把列补回 | V-8；§3.3；`index.md:177`「`migrate.ts` 的 `repairOptionalTables`（`:37` 现引用含 `confidence` 的 `CRAWLER_V2`）改引不含该列的 v3 形态建表 DDL（如 `CRAWLER_V3`），避免修复在 v3 后把列补回」、`index.md:241`「`repairOptionalTables` 补表后仍无 `confidence` 列」；`apps/pc/src/main/db/migrate.ts:37`「  'crawler.db': [{ table: 'crawl_job', ddl: CRAWLER_V2 }],」、`:116`「        repairOptionalTables(db, file)」 | V-8 |
| R-41 | 既有断言 `user_version` 期望改 3；新增 `apps/pc/test/crawler-db-v3.test.ts`（v2 升级无列且行保留、新库直接 v3、缺表老库不抛错） | V-8；§3.3 / §4 B2；`index.md:177`「既有断言同步更新：`apps/crawler/test/db.test.ts:42/106/110/115` 期望改 3、`apps/pc/test/db-repair.test.ts:63` 期望改 3，并新增 `apps/pc/test/crawler-db-v3.test.ts`」；`apps/crawler/test/db.test.ts:42`「  assert.equal(userVersion(root), 2, 'user_version = 2')」、`apps/pc/test/db-repair.test.ts:63`「    assert.equal(version, 2, '补表不跳版本，仍由迁移链管版本号')」 | V-8 |
| R-42 | PC 转发结果 `SidecarResultRow.confidence`（`:51`）与转发 `:259` 删除；源码无 `confidence` | V-9；§3.3；`index.md:178`「`apps/pc/src/main/server/routes/crawler.ts` 的 `SidecarResultRow.confidence`（`:51`）与转发 `:259` 一并删除」、`index.md:242`「PC 转发结果与类型不含 `confidence`」；`apps/pc/src/main/server/routes/crawler.ts:51`「  confidence?: number | null」、`:259`「        ...(row.confidence !== undefined ? { confidence: row.confidence } : {}),」 | V-9 |
| R-43 | merge 删 `MergeItem.confidence`、`isLowConfidence` 与低置信分支；`conflicts` 只由字段差异（如导演列表不同）触发 | V-9；§3.3；`index.md:24`「删除 `MergeItem.confidence` 与 `isLowConfidence`；`conflicts` 只由字段差异（如导演列表不同）触发」、`index.md:178`「`merge.ts` 删 `MergeItem.confidence`、`isLowConfidence` 与 `:134` 的低置信分支」；`apps/pc/src/main/library/merge.ts:37`「  confidence?: number | null」、`:88`「function isLowConfidence(confidence: number | null | undefined): boolean {」、`:134`「    if (isLowConfidence(item.confidence)) conflicts.push(item.resultId)」 | V-9 |
| R-44 | 目标缺失 / 分片失败整批返回 `{ ok:false, reason, reverted }` 且不进 `conflicts`；确认仍覆盖 `title / year`、非空扩展字段写入 | V-9；§0 Q-8；`index.md:24`「目标缺失与分片失败使整批失败（`ok:false` + `reverted`），不进 `conflicts`；确认仍覆盖 `title / year`、非空扩展字段写入」、`index.md:242`「目标缺失 / 分片失败整批返回 `ok:false` + `reverted`」；`apps/pc/src/main/library/merge.ts:185`「      if (Number(result.changes) === 0) throw new MergeError('target_missing', `目标已删除：${ipId}`)」、`:277`「    return { ok: false, reason, reverted: confirmed.map((item) => item.resultId) }」、`apps/pc/test/crawler-confirm.test.ts:50`「test('P5.1 TC-B3-04 merge target missing reverts', () => {」 | V-9 |
| R-45 | PRD 自身存在；Begin 6 个文件对 `置信度 ≥ 80` / `三档色标` / `confidence REAL` / `low_confidence` 的匹配数为 0 | V-10；§5.2；`index.md:243`「`Test-Path docs\prds\20261225105556-pc-settings-center-and-pending-cleanup\index.md` → `True`；`(Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\crawler\index.md,… -Pattern '置信度 ≥ 80','三档色标','confidence REAL','low_confidence' -SimpleMatch).Count` → `0`」；`docs/prds/20261220220000_Begin/ui/pc/pages/crawler/index.md:65`「| 置信度 | 百分比 + 三档色标：≥ 80 绿、40–79 黄、< 40 红 |」、`:71`「- **批量确认**：只允许置信度 ≥ 80 的结果」 | V-10 |
| R-46 | Begin 设置页设计含 DeepSeek 组，并标注本轮只落三组 | V-10；§4 B0；`index.md:243`「`(Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\settings\index.md -Pattern 'DeepSeek' -SimpleMatch).Count` ≥ 1」、`index.md:204`「Begin `ui/pc/pages/settings/index.md` 补 DeepSeek 组与「本轮只落三组」说明」；`docs/prds/20261220220000_Begin/ui/pc/pages/settings/index.md:3`「PC 的**规则面板**：资源目录、网络与端口、同步策略、抓取与字幕、通知、账号与安全、关于」 | V-10 |
| R-47 | P5 `index.md` 与 `spec.md` 各含「被本 PRD 修订」指向且指向本 PRD 目录名；历史正文只增不改 | V-10；§4 B0；`index.md:243`「`(Select-String -Path docs\prds\20261224080625-p5-crawler-subtitle\index.md,docs\prds\20261224080625-p5-crawler-subtitle\spec.md -Pattern '被本 PRD 修订' -SimpleMatch).Count` ≥ 2」、`index.md:204`「历史 P5 `index.md` 与 `spec.md` 头部加「被本 PRD 修订」指向」；`docs/prds/20261224080625-p5-crawler-subtitle/index.md:3`「> **被本 PRD 修订**：`docs/prds/20261225094535-ip-model-alignment/index.md`」、`docs/prds/20261225094535-ip-model-alignment/spec.md:68`「| S-2 | 五份历史 PRD 顶部各加一行「被本 PRD 修订」指向，只增不删正文 |」 | V-10 |
| R-48 | `pnpm check` exit 0 且末行 `check 全部通过` | V-11；§2 目标 6；`index.md:112`「`pnpm check` 末行 `check 全部通过`」、`index.md:244`「`pnpm check` → exit 0，末行 `check 全部通过`」；`tools/dev/src/check.mjs:36`「  console.log('check 全部通过')」、`package.json:9`「    "check": "node tools/dev/src/check.mjs",」 | V-11 |
| R-49 | typecheck 通过（`NAV_ICONS` 穷举补键）；既有用例与 parity 不回归 | V-11；§3.1；`index.md:131`「缺键会在 `pnpm -r typecheck` 报 TS2741」、`index.md:208`「全量回归（pc-web 全量测试、parity、e2e smoke 如可跑、`pnpm check`）」；`tools/dev/src/check.mjs:11`「  { name: 'typecheck', cmd: 'pnpm', args: ['-r', 'typecheck'] }」、`apps/pc/web/src/layouts/app-shell.tsx:9`「const NAV_ICONS: Record<NavGroup, string> = {」、`apps/pc/web/package.json:13`「    "test:parity": "vitest run test/parity.test.tsx",」 | V-11 |

**R 计数**：49 行（R-01..R-49），每行依据锚 ≥ 2 项且跨 ≥ 2 个不同文件（`index.md` + 设计源或代码 / 历史 PRD），无游离 R（每条都在 §5.2 的 V 覆盖表里被收口）。

---

## 2 测试用例

> 每条 TC 的六个必填字段：**覆盖**（对应 V / R + 类型 + 批次 + 判据来源）、**前置**（现状锚 + 待建 / 待改）、**步骤**（可复跑命令或操作，PowerShell 5 只用 `;`）、**预期**（退出码 / 关键输出 / 命中数）、**判据**、**给开发的建议**；另加「判据来源」一行写明直引 / 派生。
> TC 编号直接用 PRD §5.2 的前缀：`TC-SET-01/02/03` 分别落在 V-1 / V-2 / V-3（PRD 以标题含号判），`TC-DS-STORE-*` 落 V-4、`TC-DS-TEST-*` 落 V-5、`TC-CF-01` 落 V-6；V-7 用 `TC-MATCH-* / TC-RES-* / TC-SCHED-*`，V-8 用 `TC-DB-*`，V-9 用 `TC-PC-*`，V-10 用 `TC-DOC-*`，V-11 用 `TC-GATE-*`。
> 批次列（B0..B4）对齐 PRD §4 `index.md:202-208`。

### 2.0 用例总览

| TC | 覆盖（V / R） | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|
| TC-SET-01 | V-1 / R-01、R-02 | B3 | 正例 | 直引（+ 突变） |
| TC-SET-04 | V-1 / R-03 | B3 | 负例 | 直引 + 派生 |
| TC-SET-05 | V-1 / R-02 | B3 | 负例 | 派生 |
| TC-SET-06 | V-1 / R-04、R-26 | B3 | 边界 | 直引 + 派生 |
| TC-SET-07 | V-1 / R-05 | B3 | 边界 | 派生 |
| TC-SET-02 | V-2 / R-06、R-07、R-08、R-10 | B3 | 正例 | 直引（+ 突变） |
| TC-SET-08 | V-2 / R-11、R-12 | B3 | 正例 | 直引 |
| TC-SET-09 | V-2 / R-09 | B3 | 负例 | 直引 |
| TC-SET-10 | V-2 / R-07、R-09 | B3 | 负例 | 派生 |
| TC-SET-11 | V-2 / R-08、R-09 | B3 | 边界 | 派生 |
| TC-SET-12 | V-2 / R-10、R-12 | B3 | 边界 | 派生 |
| TC-SET-03 | V-3 / R-13、R-14、R-15 | B3 | 正例 | 直引 |
| TC-SET-13 | V-3 / R-15 | B1 | 负例 | 直引 |
| TC-SET-14 | V-3 / R-16 | B1 | 负例 | 直引 |
| TC-SET-15 | V-3 / R-13、R-14 | B3 | 边界 | 派生 |
| TC-SET-16 | V-3 / R-15 | B1 | 边界 | 派生 |
| TC-DS-STORE-01 | V-4 / R-17、R-19 | B1 | 正例 | 直引 |
| TC-DS-STORE-02 | V-4 / R-18 | B1 | 正例 | 直引（+ 突变） |
| TC-DS-STORE-03 | V-4 / R-19、R-20 | B1 | 负例 | 直引 |
| TC-DS-STORE-04 | V-4 / R-18 | B1 | 负例 | 直引 |
| TC-DS-STORE-05 | V-4 / R-22 | B1 | 边界 | 直引 + 派生 |
| TC-DS-STORE-06 | V-4 / R-21 | B1 | 边界 | 直引 |
| TC-DS-TEST-01 | V-5 / R-24 | B1 | 正例 | 直引 |
| TC-DS-TEST-02 | V-5 / R-25 | B1 | 负例 | 直引 |
| TC-DS-TEST-03 | V-5 / R-25 | B1 | 负例 | 直引 |
| TC-DS-TEST-04 | V-5 / R-25 | B1 | 负例 | 直引 |
| TC-DS-TEST-05 | V-5 / R-25 | B1 | 负例 | 直引 |
| TC-DS-TEST-06 | V-5 / R-23 | B1 | 边界 | 直引 |
| TC-DS-TEST-07 | V-5 / R-26 | B1 | 边界 | 派生 |
| TC-CF-01 | V-6 / R-28、R-29 | B4 | 正例 | 直引（+ 突变） |
| TC-CF-02 | V-6 / R-27 | B4 | 负例 | 直引（+ 突变） |
| TC-CF-03 | V-6 / R-30、R-31 | B4 | 负例 | 直引 |
| TC-CF-04 | V-6 / R-29 | B4 | 边界 | 派生 |
| TC-CF-05 | V-6 / R-28 | B4 | 边界 | 派生 |
| TC-MATCH-01 | V-7 / R-32 | B2 | 正例 | 直引 |
| TC-MATCH-02 | V-7 / R-32 | B2 | 正例 | 直引 |
| TC-MATCH-03 | V-7 / R-32、R-33 | B2 | 负例 | 直引（+ 突变） |
| TC-MATCH-04 | V-7 / R-33 | B2 | 负例 | 直引 |
| TC-MATCH-05 | V-7 / R-32 | B2 | 边界 | 直引 |
| TC-RES-01 | V-7 / R-35 | B2 | 正例 | 直引 |
| TC-RES-02 | V-7 / R-35 | B2 | 负例 | 直引 |
| TC-SCHED-01 | V-7 / R-36 | B2 | 负例 | 直引 |
| TC-SCHED-02 | V-7 / R-34、R-37 | B2 | 边界 | 直引 |
| TC-DB-01 | V-8 / R-38、R-41 | B2 | 正例 | 直引 |
| TC-DB-02 | V-8 / R-38 | B2 | 正例 | 直引 |
| TC-DB-03 | V-8 / R-39 | B2 | 负例 | 直引（+ 突变） |
| TC-DB-04 | V-8 / R-40 | B2 | 负例 | 直引 |
| TC-DB-05 | V-8 / R-38、R-41 | B2 | 边界 | 派生 |
| TC-DB-06 | V-8 / R-38 | B2 | 边界 | 派生 |
| TC-PC-01 | V-9 / R-42、R-43 | B2 | 正例 | 直引 |
| TC-PC-02 | V-9 / R-42、R-43 | B2 | 负例 | 直引（+ 突变） |
| TC-PC-03 | V-9 / R-43、R-44 | B2 | 负例 | 直引 |
| TC-PC-04 | V-9 / R-43 | B2 | 边界 | 派生 |
| TC-PC-05 | V-9 / R-44 | B2 | 边界 | 直引 |
| TC-DOC-01 | V-10 / R-45 | B0 | 正例 | 直引 |
| TC-DOC-02 | V-10 / R-46 | B0 | 正例 | 直引 |
| TC-DOC-03 | V-10 / R-47 | B0 | 负例 | 直引 + 派生 |
| TC-DOC-04 | V-10 / R-47 | B0 | 边界 | 派生（人工 + 机判） |
| TC-DOC-05 | V-10 / R-45 | B0 | 边界 | 派生 |
| TC-GATE-01 | V-11 / R-48 | B4 | 正例 | 直引 |
| TC-GATE-02 | V-11 / R-03、R-49 | B4 | 负例 | 直引 |
| TC-GATE-03 | V-11 / R-49 | B4 | 边界 | 派生（人工 + 机判） |
| TC-GATE-04 | V-11 / R-49 | B4 | 边界 | 派生 |

合计 63 条：正例 17、负例 24、边界 22（负例 + 边界 = 46 ≥ 正例 17）；判据来源：纯直引（含标「直引（+ 突变）」）42 条、直引 + 派生 4 条、纯派生 17 条（逐条算式见 §5.1）。人工判项 4 条（TC-SET-14、TC-DOC-04、TC-DOC-05、TC-GATE-03，清单见 §5.3）；突变用例 8 条（见 §5.4）。

---

### 2.1 V-1 明细（路由与侧栏：TC-SET-01、TC-SET-04..TC-SET-07）

> 本批对象：`apps/pc/web/.umirc.ts`、`layouts/menu.ts`、`layouts/app-shell.tsx`、`routes-config.test.ts`、`app-shell.test.tsx`、新建 `src/pages/settings/{index.tsx,settings.test.tsx}`。PRD V-1 机判命令（`index.md:234`）：`cd apps\pc\web; pnpm exec vitest run src/routes-config.test.ts src/layouts/app-shell.test.tsx src/pages/settings/settings.test.tsx` → exit 0，输出含 `TC-SET-01`。

#### TC-SET-01 `/settings` 可达、侧栏五项含 `nav.settings` 且高亮、路由断言更新为 8 / 6（正例，突变）
- 覆盖：V-1 / R-01、R-02（正例｜B3｜直引）
- 前置：现状壳层子路由 5 条（`.umirc.ts:18-24`）、`NavGroup` 四值（`menu.ts:1`）、`NAV_GROUPS` 四项（`menu.ts:3-8`）、路由断言 lock 7 条业务路由与 5 项壳层（`routes-config.test.ts:19`、`:38`）；`src/pages/settings/**` **待建**（§0.1 第 16 条）；`routes-config.test.ts`、`app-shell.test.tsx` **待改**；`settings.test.tsx` 的用例标题必须含 `TC-SET-01`（§0 断言命名约定）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/routes-config.test.ts src/layouts/app-shell.test.tsx src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `(Select-String -Path .\src\pages\settings\settings.test.tsx -Pattern 'TC-SET-01' -SimpleMatch).Count`
  4. `Select-String -Path .\.umirc.ts -Pattern "'/settings'" -SimpleMatch`
  5. `Select-String -Path .\src\layouts\menu.ts -Pattern "key: 'settings'" -SimpleMatch`
  6. `Test-Path .\src\pages\settings\index.tsx`
- 预期：vitest exit 0；`/settings` 作为 app-shell 子路由之一（`component: '@/pages/settings'`）；`NAV_GROUPS` 第五项 `{ key: 'settings', label: '设置', path: '/settings' }`；`settings.test.tsx` 在渲染 `/settings` 后能取到 `nav.settings` 且 `aria-selected="true"`，其余 `nav.overview / nav.library / nav.crawler / nav.sync` 均为 `false`；`routes-config.test.ts` 判定业务路由 8 条、壳层子路由 6 项、`*` 兜底 1 条；`app-shell.test.tsx` 断言导航五项。
- 判据：
  - 步骤 2 末值 = `0`（PRD V-1 原命令与期望）
  - 步骤 3 ≥ 1（否则 exit 0 不证明 `TC-SET-01` 这条跑了）
  - 步骤 4 命中 ≥ 1；步骤 5 命中 = 1；步骤 6 = `True`
  - 壳层子路由数组必须**同时**含 `'/overview' '/library' '/crawler' '/sync' '/recipes' '/settings'` 六项（`routes-config.test.ts:38` 那行断言的期望数组同步改；顺序按 `.umirc.ts:19-24` 追加在末尾即可）
  - 业务路由白名单必须把 `'/settings'` 加进 `routes-config.test.ts:19` 的 `includes` 列表，否则 `toHaveLength(8)` 必红
  - 突变：临时从 `NAV_ICONS` 删 `settings` 键 → `pnpm --filter @keeper/pc-web typecheck` 必红（`app-shell.tsx:9` 的 `Record<NavGroup, string>` 穷举，§0.1 第 13 条）；还原后必绿
- 判据来源：直引（`index.md:234` 的 V-1 机判命令与期望；`index.md:129-132` 的 4 处 web 改名）
- 给开发的建议：`.umirc.ts` 把 `{ path: '/settings', component: '@/pages/settings' }` 追加在 `/recipes` 之后（保持「设置」在侧栏末尾）；`routes-config.test.ts:19` 的白名单是「先 filter 再 `toHaveLength`」，漏加新路由会让长度停在 7，务必同批改；`app-shell.test.tsx` 的 `renderAt` 增加 `<Route path="/settings" element={<div>设置页</div>} />` 否则 `nav.settings` 选中态无法在同一路由下断言。

#### TC-SET-04 缺 `NAV_ICONS.settings` 或漏改 `SHELL_PAGES` 即判红（负例）
- 覆盖：V-1 / R-03（负例｜B3｜直引 + 派生）
- 前置：现状 `app-shell.tsx:6`「const SHELL_PAGES = new Set(['overview', 'library', 'crawler', 'recipes', 'sync'])」、`:9-14` `NAV_ICONS` 四键；`pageOf(pathname)` 用 `SHELL_PAGES.has(seg)` 决定是否输出 `page.sidebar` / `page.topbar-meta`（`app-shell.tsx:17-20`）；`SHELL_PAGES` 是 `Set<string>`，**漏加不报类型错**（§0.1 第 13 条、§6 P-4）；`NAV_ICONS` 是 `Record<NavGroup, string>`，漏键在 `pnpm -r typecheck` 报 TS2741（`check.mjs:11`）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm --filter @keeper/pc-web typecheck; $LASTEXITCODE`
  3. `(Select-String -Path apps\pc\web\src\layouts\app-shell.tsx -Pattern 'SHELL_PAGES' -SimpleMatch).Count`
  4. `Select-String -Path apps\pc\web\src\layouts\app-shell.tsx -Pattern "'settings', 'sync'|'recipes', 'settings'|'sync', 'settings'"`
  5. `Select-String -Path apps\pc\web\src\layouts\app-shell.tsx -Pattern 'settings:' -SimpleMatch`
  6. `cd apps\pc\web; pnpm exec vitest run src/layouts/app-shell.test.tsx; $LASTEXITCODE`
- 预期：typecheck exit 0（说明 `NAV_ICONS` 已补 `settings` 键）；`SHELL_PAGES` 集合含 `'settings'`；`/settings` 下 `settings.sidebar` 与 `settings.topbar-meta` 两个 testid 都出现（`app-shell.tsx:30`、`:53` 的 `${page}.sidebar` / `${page}.topbar-meta`）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 6 末值 = `0`
  - 步骤 4 命中 = 1（`SHELL_PAGES` 一行里含 `'settings'`）；步骤 5 命中 = 1（`NAV_ICONS` 有 `settings:` 键）
  - 负例面（主判）：若 `NAV_ICONS` 缺 `settings` → typecheck 非 0（TS2741），判失败；若只补 `NAV_ICONS` 漏 `SHELL_PAGES` → typecheck 仍 0 但 `pageOf('/settings')` 返回 `null`，`settings.sidebar` 不渲染 → 由步骤 6 的断言判失败（派生，需 `app-shell.test.tsx` 加一条 `renderSettled('#/settings')` 断言 `settings.sidebar` 存在）
- 判据来源：直引（`index.md:131`、`:132`）+ 派生（`SHELL_PAGES` 缺口无类型报错，本席按 `app-shell.tsx:17-20` 的 `pageOf` 行为补判）
- 给开发的建议：两处一起补（`SHELL_PAGES` 加 `'settings'`，`NAV_ICONS` 加 `settings: '⚙'` 或既有字形风格）；`app-shell.test.tsx` 的 `R-21` 区块补 `/settings` 用例；`NAV_ICONS` 的穷举报错只有在 `pnpm -r typecheck` 才会暴露，单跑 vitest 不会。

#### TC-SET-05 非设置路由不得高亮「设置」；`/recipes` 仍归「抓取」；`*` 兜底仍 1 条（负例）
- 覆盖：V-1 / R-02（负例｜B3｜派生）
- 前置：`menu.ts:11-15`「`navGroupOf` 先判 `/recipes` 归 `crawler`，再按 `NAV_GROUPS` 前缀匹配，未命中回退 `overview`」；`.umirc.ts:26` 只有一条 `*`；待建 `settings` 路由后需保证新增路由不吞掉既有前缀匹配（`/settings` 与 `/s…` 无前缀冲突，但 `/settings` 必须在 `NAV_GROUPS` 里排在 `/sync` 之后，否则 `pathname.startsWith(g.path)` 可能先命中短前缀——现状四组里没有互为前缀的，派生提醒）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/layouts/app-shell.test.tsx src/routes-config.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\.umirc.ts -Pattern "path: '\*'").Count`
  4. `Select-String -Path .\src\layouts\menu.ts -Pattern 'navGroupOf' -SimpleMatch`
- 预期：在 `#/overview` `#/library` `#/crawler` `#/sync` `#/recipes` 下 `nav.settings` 的 `aria-selected` 均为 `false`；`#/recipes` 下 `nav.crawler` 为 `true`；`#/settings` 下 `nav.settings` 为 `true` 且其余四项为 `false`；`*` 兜底仍 1 条。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 3 输出 = `1`（新增路由不得引入第二条 `*`）
  - 步骤 2 的输出里必须能找到「非设置路由不高亮设置」的断言（`nav.settings` `aria-selected="false"`）；缺这条断言则判失败（派生）
  - 负例面：若把 `settings` 误写成 `path: '/'` 或 `label` 重复导致 `navigate` 找不到 `key`，`nav.settings` 点击后 URL 不变 → 判失败
- 判据来源：派生（PRD 未写高亮互斥断言；按 `app-shell.tsx:36` 的 `selectedKeys={[active]}` 与 `menu.ts:11-15` 推导）
- 给开发的建议：在 `app-shell.test.tsx` 的 `TC-047` 区块补两条：`renderAt('#/settings')` → `nav.settings` 为 `true`；`renderAt('#/library')` → `nav.settings` 为 `false`。

#### TC-SET-06 设置页三组齐全、无全局保存按钮、DeepSeek 四行控件齐全（边界）
- 覆盖：V-1 / R-04、R-26（边界｜B3｜直引 + 派生）
- 前置：待建 `pages/settings/index.tsx`；Begin 设置页设计「逐项即时保存，没有全局「保存」按钮」（`settings/index.md:13`）、行结构「标题 + 一行说明 + 右侧控件」（`:38`）、密钥项「只显示已配置 / 未配置」（`:41`）；PRD §3.2「DeepSeek 组四行——API Key（密码型输入，占位「已配置，留空保持不变」+ 清除按钮 + confirm）、Model、Base URL、测试连通」（`index.md:162`）。本页只落三组（Q-2，`index.md:18`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `(Select-String -Path .\src\pages\settings\index.tsx -Pattern '资源目录','抓取与字幕','DeepSeek' -SimpleMatch).Count`
  4. `(Select-String -Path .\src\pages\settings\index.tsx -Pattern '恢复默认' -SimpleMatch).Count`
  5. `(Select-String -Path .\src\pages\settings\index.tsx -Pattern 'type="password"|Input\.Password').Count`
  6. `(Select-String -Path .\src\pages\settings\index.tsx -Pattern '网络与端口','同步策略','通知','账号与安全','关于','导出诊断' -SimpleMatch).Count`
- 预期：三组标题齐全；DeepSeek 组有四行（API Key / Model / Base URL / 测试连通）；API Key 用密码型控件；Model 与 Base URL 各有「恢复默认」；页面没有名为「保存全部」的全局按钮，只有组内「保存」；不出现 Begin 其余五组标题。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ `3`（三组各命中一次；说明文字里重复出现不影响）
  - 步骤 4 ≥ 2（Model 与 Base URL 各一个）；步骤 5 ≥ 1
  - 步骤 6 = `0`（本轮不落其余五组，出现即越界，见 §4 第 1 条）
  - 断言：`screen.queryByRole('button', { name: /保存全部|全部保存/ })` 为 `null`（派生）
- 判据来源：直引（`index.md:134`、`:142`、`:162`；`settings/index.md:13`）+ 派生（「无全局保存按钮」「不出现其余五组标题」的机判形态）
- 给开发的建议：三组用固定 testid 段（`settings.root.*` / `settings.token.*` / `settings.deepseek.*`），四行分别是 `settings.deepseek.key` / `.model` / `.baseUrl` / `.test`；不要把「网络与端口」等字样写进说明文案，否则步骤 6 会误红。

#### TC-SET-07 设置页受守卫约束：引导未完成 → `/onboarding`、无 token → `/login`、无 token 不发业务请求（边界）
- 覆盖：V-1 / R-05（边界｜B3｜派生）
- 前置：`decide.ts:14-19` 的判定顺序（state 失败 > onboarding 未完成 > 无 token > 引导完成停 `/onboarding`）；`api.ts:50` 无 token 合成 401 不发请求；`guard.tsx:74` 把判定结果交给重定向。PRD 未给设置页的鉴权断言（§3.1 只写路由与页面），本 TC 按现有守卫规则派生。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `Select-String -Path .\src\guards\decide.ts -Pattern "'/login'" -SimpleMatch`
  4. `Select-String -Path .\src\services\api.ts -Pattern 'PUBLIC_PATHS' -SimpleMatch`
- 预期：`/settings` 不在守卫白名单里：`completed=false` → 跳 `/onboarding`；`hasToken=false` → 跳 `/login`；`settings` 相关接口（`/api/config`、`/api/settings/deepseek`、`/api/crawler/secrets-status`、`/api/crawler/subtitle-token`）都不在 `PUBLIC_PATHS`（`api.ts:42` 只有 `/api/auth/login`、`/api/onboarding`、`/api/account`、`/api/pairing`）；无 token 时设置页 fetch 调用数为 0。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 3 命中 ≥ 1（守卫仍有 `/login` 分支）；步骤 4 命中 = 1（白名单常量未被扩成包含设置接口）
  - 无 token 场景 fetch 调用数 = `0`（派生；未登录的服务端 401 另在 TC-DS-STORE-06 / TC-SET-14 判）
- 判据来源：派生（按 `decide.ts:14-19`、`api.ts:42,50` 的既有契约）
- 给开发的建议：设置页不要自己写「未登录跳转」，复用 `api()` 与守卫；若页面在挂载时无条件 `fetch('/api/settings/deepseek')`，无 token 时 `api()` 会直接合成 401 并按 `unauthorizedHandler` 跳登录，测试要把 `setToken` 先设好再渲染。

---

### 2.2 V-2 明细（资源目录展示 / 更改目录 / root 切换：TC-SET-02、TC-SET-08..TC-SET-12）

> 本批对象：`pages/settings/index.tsx` 的资源目录组、`apps/pc/test/settings-root.test.ts`（待建，§0.1 第 44 条）、`apps/pc/src/main/index.ts` 的 root 切换钩子（待建）。PRD V-2 机判命令（`index.md:235`）：`cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` → exit 0，输出含 `TC-SET-02`；`cd apps\pc; node --test test/settings-root.test.ts` → `# fail 0`。

#### TC-SET-02 读当前目录 → confirm → 选目录 → `POST /api/config/resource-root` → 成功后按新根重扫并重启 watcher（正例，突变）
- 覆盖：V-2 / R-06、R-07、R-08、R-10（正例｜B3｜直引）
- 前置：现状 `GET /api/config` 返回 `{ settings, resourceRoot, configVersion, updatedAt }`（`routes/config.ts:29`）；`POST /api/config/resource-root` 校验后 `updateSettings({ resourcePath })` 并返回 `{ ok: true, resourceRoot }`（`routes/config.ts:45-61`）；`settings.ts:172-176` 以 `kind: 'root'` 广播但主进程**未订阅**（§0.1 第 7 条）；`watch.ts:90` 有 `stop()`，`main/index.ts:155-167` 是一次性内联启动（§0.1 第 19 条）；**待建**：root 切换可注入 hooks 函数（放哪见 §6 P-5）+ `apps/pc/test/settings-root.test.ts`；**待改**：`pages/settings/index.tsx` 资源目录组。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `(Select-String -Path .\src\pages\settings\settings.test.tsx -Pattern 'TC-SET-02' -SimpleMatch).Count`
  4. `cd d:\Seed\video-keeper\apps\pc; node --test test/settings-root.test.ts; $LASTEXITCODE`
  5. `Select-String -Path .\test\settings-root.test.ts -Pattern 'stop','scanAll','bindAll','buildShards','probePending','startWatcher' -SimpleMatch`
  6. `Select-String -Path .\src\main\index.ts -Pattern 'onConfigChanged' -SimpleMatch`
- 预期：设置页显示当前资源目录（来自 `GET /api/config` 的 `resourceRoot`，空时显示「未选择目录」）；点「更改目录」先弹 confirm，文案含「暂停抓取」/「停」监听、「不迁移」、「不删除」；确认后调 `file:pickFolder`，再 `POST /api/config/resource-root` body `{ path: '<新根>' }`；失败（非 2xx）时页面仍显示旧目录并展示原因；成功后主进程：停旧 watcher → 新根 `scanAll` / `bindAll` / `buildShards` / `probePending` → 重启 watcher。
- 判据：
  - 步骤 2 末值 = `0`，且输出含 `TC-SET-02`（PRD V-2 期望）
  - 步骤 3 ≥ 1；步骤 4 末值 = `0`，输出含 `# fail 0`
  - 步骤 5 每个关键字至少命中 1 行（六个关键字 = 停旧 + 四步 + 重启）
  - 步骤 6 命中 ≥ 1（`main/index.ts` 必须订阅 `onConfigChanged`，否则页面的 `POST` 只会写 `config.json`，旧 watcher 不会停）
  - 断言顺序：confirm 在 `file:pickFolder` 之前、`file:pickFolder` 在 `POST /api/config/resource-root` 之前（`settings.test.tsx` 用 mock 调用序断言）
  - 突变：在 root 切换函数里跳过 `watcher.stop()` 或跳过用新根 `startWatcher` → 步骤 4 必红（断言旧 watcher 被关闭、新 watcher 的入参是 `newRoot`）；还原后必绿
- 判据来源：直引（`index.md:235` 的 V-2 机判命令；`index.md:135-140` 的切换序列与危险确认）
- 给开发的建议：把「root 变更 → 停 watcher → 扫描 / 分片 → 重启 watcher」抽成纯函数（入参 `{ config, libraryDb, logger, hooks: { scanAll, bindAll, buildShards, probePending, startWatcher } }`），`main/index.ts` 只做接线；`settings-root.test.ts` 用假 watcher 记录 `stop()` 次数与 `startWatcher` 的入参根路径，避免真启 `fs.watch`；页面侧把「成功 Toast / 失败行内错误 + 旧值保留」都写成断言。

#### TC-SET-08 改目录前先暂停抓取；无运行任务时忽略 pause-all 失败；同步新请求即用新根（正例）
- 覆盖：V-2 / R-11、R-12（正例｜B3｜直引）
- 前置：`routes/crawler.ts:158` 已有 `POST /api/crawler/jobs/pause-all` 转发（§0.1 第 17 条）；`routes/sync.ts:55` 每次请求即时读 `getResourceRoot()`（§0.1 第 18 条）；`main/index.ts:197` 启动扫描失败只记日志。**待建**：设置页在 confirm 后、`POST /api/config/resource-root` 前的 pause-all 调用；`settings-root.test.ts` 里扫描抛错的用例。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `(Select-String -Path .\src\pages\settings\index.tsx -Pattern 'pause-all' -SimpleMatch).Count`
  4. `cd d:\Seed\video-keeper\apps\pc; node --test test/settings-root.test.ts; $LASTEXITCODE`
  5. `node --test test/sync-routes.test.ts; $LASTEXITCODE`
- 预期：`pause-all` 在 `POST /api/config/resource-root` 之前被调用；`pause-all` 返回 503 / 网络错时**不阻断**目录切换（忽略失败）；同步路由的每个请求仍调用 `getResourceRoot()`，切换后下一个 `/sync/manifest` 用的是新根。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1（`pause-all` 出现在页面源码里）
  - 步骤 2 的断言须覆盖「pause-all 返回失败仍继续 POST resource-root」（派生；mock 顺序 + 最终 `POST` 仍被调用）
  - 步骤 4 末值 = `0`，且输出含「扫描失败只记日志不回滚路径」（派生用例名）
  - 步骤 5 末值 = `0`（既有同步路由测试不回归）
- 判据来源：直引（`index.md:138`「若抓取在运行则调 `POST /api/crawler/jobs/pause-all`（无运行任务时忽略失败）」、`:139`「新根切换后的扫描失败只记日志并在行内提示，不回滚路径、不删旧目录」）
- 给开发的建议：画面上的暂停在「运行中任务数 > 0」时才需要，但 `pause-all` 本身是幂等的；页面直接调、吞掉错误最简单，别把 503 写成阻塞条件；扫描失败用例放在 `settings-root.test.ts`（注入 `scanAll` 抛错 → 断言 `resourcePath` 仍是新根、旧目录未被删、行内提示有文案）。

#### TC-SET-09 校验失败（400 / 403 / 404 / 409 / 507）留在原目录并展示原因（负例）
- 覆盖：V-2 / R-09（负例｜B3｜直引）
- 前置：`settings.ts:28` 的五个错误码与 `:30-36` 的状态码映射（`E_NO_RESOURCE 409` / `E_READONLY 403` / `E_SPACE 507` / `E_PATH_NOT_ALLOWED 400` / `E_PATH_NOT_FOUND 404`）；`resource-root.ts:22-42` 的八种拒绝原因（空 / 非绝对 / 盘根 / 主目录 / 安装目录 / 不存在 / 非目录 / 不可写）；`routes/config.ts:52-55` 直接把 `check.code` 回成 HTTP 状态；Begin 3.1「校验失败留在原目录，不回退成「未配置」」（`settings/index.md:56`）。**待改**：设置页错误展示。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/config.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\config.test.ts -Pattern 'TC-B0-07' -SimpleMatch`
  4. `cd d:\Seed\video-keeper\apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
- 预期：服务端仍对六类非法目录返回 400 / 403 / 404（`config.test.ts` 的 `TC-B0-07` 不变）；设置页收到 400 后：① 行内错误显示服务端 `message`（如「不能直接选磁盘根目录」）；② 页面显示的目录仍是旧值（不是新值、也不是「未选择目录」）；③ 只调用一次 `GET /api/config` 刷新（不把旧值清空）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1
  - 步骤 4 末值 = `0`，且 `settings.test.tsx` 含「400 保留原目录」的断言（`settings.root` testid 文本仍为旧目录）
  - 负例面：任一处把失败后显示的目录写成空串 / 「未选择目录」→ 判失败（派生自 `settings/index.md:56`）
  - 五类状态码各自至少有一个 mock 分支（400 / 403 / 404 / 409 / 507；409 可用 `E_NO_RESOURCE` 场景，派生）
- 判据来源：直引（`index.md:139`「校验失败（400/403/404/409/507）留在原目录并显示原因」）+ 派生（逐状态码覆盖）
- 给开发的建议：错误文案直接取响应体 `message`，不要在页面另造一套；`data-testid="settings.root.error"` 放行内错误，便于断言；失败后**不要**把 `resourceRoot` 状态置空，只更新错误态。

#### TC-SET-10 confirm 必须写明「暂停抓取 / 停监听 / 不迁移 / 不删除」；取消则零写入（负例）
- 覆盖：V-2 / R-07、R-09（负例｜B3｜派生）
- 前置：Begin 3.1 第 1–4 条（`settings/index.md:54-57`）；PRD §3.1「先弹 confirm，文案按 Begin 3.1：会暂停抓取与停止监听旧目录、不迁移旧目录内容、不删除旧目录」（`index.md:136`）；现状 `overview` 页的选目录没有 confirm（`overview.test.tsx:214-244`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `(Select-String -Path .\src\pages\settings\index.tsx -Pattern '不迁移','不删除' -SimpleMatch).Count`
- 预期：点「更改目录」先出 confirm（不是直接开目录选择器）；文案含「暂停抓取」「停」旧监听、「不迁移」「不删除」；用户取消 confirm 时：`file:pickFolder` 调用次数 = 0、`POST /api/config/resource-root` 调用次数 = 0、`POST /api/crawler/jobs/pause-all` 调用次数 = 0。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 2（「不迁移」「不删除」都在文案里）
  - 断言：`pickFolder` 调用 0 次、`resource-root` 0 次、`pause-all` 0 次（取消路径）
  - 负例面：若点按钮直接 `pickFolder`（缺 confirm）→ 判失败
- 判据来源：派生（PRD / Begin 给了文案要点，本席补「取消零副作用」的可观察面）
- 给开发的建议：confirm 用现有弹窗组件（参考 `pages/crawler/index.tsx:86-97` 的 `ModalState` 模式）；确认按钮文案写「暂停并更改」，取消是默认焦点（`settings/index.md:168`「危险确认弹窗默认焦点在「取消」」）。

#### TC-SET-11 目录选择器返回 `null`（用户取消选目录）不得改配置（边界）
- 覆盖：V-2 / R-08、R-09（边界｜B3｜派生）
- 前置：`file:pickFolder` 在用户取消时返回 `null`（`main/index.ts:52-55`「r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]」）；现状 `overview` 的 `chooseRoot` 对 `null` 直接 return。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `Select-String -Path .\src\pages\settings\settings.test.tsx -Pattern 'pickFolder.*null|取消'`
- 预期：`pickFolder` 返回 `null` 时：不调用 `POST /api/config/resource-root`、不调用 `pause-all`、不出现错误弹窗、页面目录保持旧值。
- 判据：
  - 步骤 2 末值 = `0`
  - `POST /api/config/resource-root` 调用次数 = `0`；`pause-all` 调用次数 = `0`（派生断言）
  - 步骤 3 命中 ≥ 1（该分支在源文件里存在）
- 判据来源：派生（按 `main/index.ts:52-55` 的返回契约 + Begin 3.1「失败留在原目录」类推）
- 给开发的建议：把「暂停抓取」放在选完目录且拿到非空路径之后（否则用户取消两次会多打一次 pause-all）；测试里 stub `window.keeper = { file: { pickFolder: async () => null } }`。

#### TC-SET-12 新根与旧根相同（幂等）与旧 watcher 已停（边界）
- 覆盖：V-2 / R-10、R-12（边界｜B3｜派生）
- 前置：`settings.ts:172-176` 每次 `updateSettings` 都会广播 `kind: 'root'`（即使值没变）；`watch.ts:90` 的 `stop()` 重复调用安全（`clearInterval` + `close()` 包在 try 里，`watch.ts:91-99`）；`main/index.ts:159-166` 的 `onBatch` 闭包捕获了旧 `mediaRoot`。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-root.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\settings-root.test.ts -Pattern 'same root|旧根|idempotent'`
  4. `cd d:\Seed\video-keeper\apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
- 预期：同根重复提交不抛错、仍返回 200；watcher 不泄漏（`stop()` 调后旧句柄关闭，新 watcher 只有 1 组句柄）；`onBatch` 闭包里的根是新根（重扫读新根目录）；设置页在同一根下提交后仍显示该根。
- 判据：
  - 步骤 2 末值 = `0`；步骤 4 末值 = `0`
  - 步骤 3 命中 ≥ 1（幂等/同根用例存在）
  - 断言：连续两次相同根切换后 `startWatcher` 调用次数 ≤ 2 且活跃 watcher = 1；`onBatch` 触发后 `scanAll` 收到的是新根（派生）
- 判据来源：派生（PRD 未写同根场景；按 `settings.ts:172-176` 必定广播 + `watch.ts:90` 的 `stop()` 幂等推）
- 给开发的建议：`onBatch` 不要闭包捕获 `mediaRoot` 常量（现状 `main/index.ts:162-164` 捕获了），改成回调里再问 `config.getResourceRoot()`，否则切换后批处理还扫旧根；root 切换函数里先 `oldWatcher?.stop()` 再建新的，避免两组 `fs.watch` 句柄同时存在。

### 2.3 V-3 明细（字幕 token 的已配置 / 替换 / 清除：TC-SET-03、TC-SET-13..TC-SET-16）

> 本批对象：`pages/settings/index.tsx` 的「抓取与字幕」组、`server/routes/crawler.ts` 新增 `DELETE /api/crawler/subtitle-token`、`routes/crawler.ts:17-22` 的 `CrawlerSecrets` 接口补 `clear()`（§6 P-2）、`apps/pc/test/routes.test.ts` 新增用例。PRD V-3 机判命令（`index.md:236`）：`cd apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx` → exit 0，输出含 `TC-SET-03`；`cd apps\pc; node --test test/routes.test.ts` → `# fail 0`。

#### TC-SET-03 设置页 token 只显示已配置 / 未配置；保存 / 替换走 POST，清除走 DELETE 并刷新（正例）
- 覆盖：V-3 / R-13、R-14、R-15（正例｜B3｜直引）
- 前置：`GET /api/crawler/secrets-status` 返回 `{ provider, configured }`（`routes/crawler.ts:295-302`）；`POST /api/crawler/subtitle-token` 拒空 token（`:316-319`）；`DELETE` 端点**待建**（§3.2 备注 `index.md:169`）；`CrawlerSecrets` 接口无 `clear()`（§0.1 第 22 条）；设置页「抓取与字幕」组**待建**；`settings.test.tsx` 用例标题须含 `TC-SET-03`。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `(Select-String -Path .\src\pages\settings\settings.test.tsx -Pattern 'TC-SET-03' -SimpleMatch).Count`
  4. `cd d:\Seed\video-keeper\apps\pc; node --test test/routes.test.ts; $LASTEXITCODE`
  5. `Select-String -Path .\src\main\server\routes\crawler.ts -Pattern "'/api/crawler/subtitle-token'" -SimpleMatch`
- 预期：进入设置页时先 `GET /api/crawler/secrets-status`；`configured=false` 时显示「未配置」+「设置」，`configured=true` 时显示「已配置」+「替换」+「清除」；保存 / 替换调 `POST /api/crawler/subtitle-token` body `{ token }`；清除先 confirm，确认后调 `DELETE /api/crawler/subtitle-token`，随后重拉 `secrets-status` 并显示「未配置」；任何状态都不显示 token 明文。
- 判据：
  - 步骤 2 末值 = `0`，且输出含 `TC-SET-03`（PRD V-3 期望）
  - 步骤 3 ≥ 1；步骤 4 末值 = `0`（`# fail 0`）
  - 步骤 5 命中 = 2（同一路径在 `app.post` 与新增 `app.delete` 各一次）；缺 `app.delete` 即判失败
  - 页面 mock 断言：保存后 `POST` 次数 = 1 且 body 是 `{ token: <输入值> }`；清除后 `DELETE` 次数 = 1、`GET /api/crawler/secrets-status` 次数 +1
  - 断言：`screen.queryByText('<原 token>')` 为 `null`（不回显）
- 判据来源：直引（`index.md:236` 的 V-3 机判命令；`index.md:141`、`index.md:169` 的接口口径；`settings/index.md:94`、`:101` 的控件规则）
- 给开发的建议：`settings.test.tsx` 把三条路径（未配置 / 已配置 / 清除）各写一个 `it`，标题分别含 `TC-SET-03`；`DELETE` 用 `api('/api/crawler/subtitle-token', { method: 'DELETE' })`（`services/api.ts:48` 已支持任意 method）；不要复用 `deleteJson`（它会带空 body，`api.ts:78-80`）。

#### TC-SET-13 `DELETE /api/crawler/subtitle-token` 无凭证幂等 200、未登录 401（负例）
- 覆盖：V-3 / R-15（负例｜B1｜直引）
- 前置：`routes/crawler.ts:17-22` 的 `CrawlerSecrets` 接口**待改**（加 `clear(): void`）；`crawler/secrets.ts:107-109` 的 `clear()` 是 `rmSync(this.file, { force: true })`（文件不存在也不抛）；`routes.test.ts` 现有 2 条用例无凭证用例（§0.1 第 45 条）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/routes.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\routes.test.ts -Pattern 'TC-SET-13' -SimpleMatch).Count`
  4. `(Select-String -Path .\src\main\server\routes\crawler.ts -Pattern 'clear\(').Count`
  5. `Select-String -Path .\src\main\server\routes\crawler.ts -Pattern "app.delete('/api/crawler/subtitle-token'" -SimpleMatch`
- 预期：未登录调 `DELETE /api/crawler/subtitle-token` → 401；已登录且从未存过凭证 → 200 `{ ok: true, provider: 'assrt' }`（幂等，不 404 / 不 500）；已存凭证后调 → 200 且 `secrets.json` 被删、随后 `GET /api/crawler/secrets-status` 的 `configured=false`。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`
  - 步骤 3 ≥ 1；步骤 4 ≥ 1（路由调了 `clear()`）；步骤 5 命中 = 1
  - 断言三条：401 未登录、无凭证 200 幂等、有凭证 200 后 `configured=false`
  - 负例面：若把无凭证清除写成 404 或 409 → 判失败（PRD 明文「无凭证时同样 200 幂等」）
- 判据来源：直引（`index.md:169`「`requireSession` 鉴权，调 `secrets.clear()` 并返回 `{ ok: true, provider }`，无凭证时同样 200 幂等」；`index.md:236`「无凭证清除幂等 200，未登录 401」）
- 给开发的建议：新增 `app.delete('/api/crawler/subtitle-token', ...)` 与 `app.post` 同款鉴权头（`if (!needAuth(req)) { reply.code(401); return UNAUTHORIZED }`）；把它写在 `routes/crawler.ts` 的 `POST` 之后，接口 `CrawlerSecrets` 同步加 `clear(): void`（否则 TypeScript 报 `Property 'clear' does not exist`）；测试用 `startTestServer({ root, db, crawlerSecrets: new CrawlerSecrets({ dataRoot: root, cipher: fakeCipher }), crawlerSidecar: fakeSidecar })`（`test/helpers/server.ts:13`）。

#### TC-SET-14 空 token POST 仍 400、未登录三端点全 401、页面保存后不回显明文（负例｜含人工）
- 覆盖：V-3 / R-16（负例｜B1｜直引）
- 前置：`routes/crawler.ts:316-319`「token 不能为空」→ 400；`routes/crawler.ts:305-308`、`:296-299`、`:306` 的鉴权分支；`settings/index.md:101`「保存成功只提示「已配置」」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/routes.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\routes.test.ts -Pattern 'TC-SET-14' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\server\routes\crawler.ts -Pattern 'token 不能为空' -SimpleMatch`
  5. 人工：在设置页「抓取与字幕」组输入一串可辨识的测试 token（如 `assrt_test_1234567890`）并保存，观察输入框是否回显、页面是否有明文
- 预期：未登录时 `GET /api/crawler/secrets-status`、`POST /api/crawler/subtitle-token`、`DELETE /api/crawler/subtitle-token` 均 401；已登录 `POST { token: '' }` → 400 且不写文件（`secrets.json` 内容 / 存在性不变）；保存成功后输入框为空且页面不显示明文，只出现「已配置」提示。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 命中 ≥ 1
  - 三个端点的 401 各有断言（`assert.equal(res.status, 401)`）
  - 人工项：谁看 = 测试负责人 + 前端联调人；看什么 = 保存后输入框是否为空、页面与 toast 是否含 `assrt_test_1234567890`；留什么证据 = 截图 `docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/evidence/settings-token-masked.png` + `Select-String -Path <数据根>\secrets.json -Pattern 'assrt_test_1234567890' -SimpleMatch` 命中 = 0
- 判据来源：直引（`index.md:236`「未登录 401」；`routes/crawler.ts:316-319`；`settings/index.md:101`）
- 给开发的建议：`POST` 与 `DELETE` 共用一个 `needAuth` 守卫（`routes/crawler.ts:73` 已有工厂）；页面保存后立即清空输入框 state，不要把它留在组件里；写盘断言用 `Test-Path` + 读文件判 `assrt_test_1234567890` 命中 0（`crawler/secrets.ts:75` 写的是 base64 / 加密串，原文必不为明文）。

#### TC-SET-15 状态读取失败 / `configured=false` / 保存后状态刷新（边界）
- 覆盖：V-3 / R-13、R-14（边界｜B3｜派生）
- 前置：设置页需先 `GET /api/crawler/secrets-status` 才能决定显示「设置」还是「替换 / 清除」（`index.md:141`、`:236`）；`crawler/index.tsx:283-297` 现处理了 `secret === null` 时的「tokenMissing」兜底（可参照）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  3. `Select-String -Path .\src\pages\settings\index.tsx -Pattern 'secrets-status' -SimpleMatch`
- 预期：`secrets-status` 返回 500 或 fetch 拒绝时：页面不崩、不出现「已配置」假象（按「未配置」或错误提示处理）、`console.error` 计数 = 0；删除成功后 `secrets-status` 被重新拉取一次；连续进入页面两次各拉一次（不缓存脏状态）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1
  - 断言：失败场景下页面有可读提示（`settings.token.error` 或等价 testid）且无未捕获异常
  - 断言：清除成功后 `secrets-status` 调用计数再 +1（从 1 变 2）
- 判据来源：派生（PRD 给了接口与状态文案，未给读取失败的展示；按 `pages/crawler/index.tsx:283-297` 的既有兜底口径）
- 给开发的建议：状态请求失败按「未配置 + 行内错误」渲染，别默认成「已配置」；用 `usePolling` 之外的普通 `useEffect` 一次拉取即可，不要轮询。

#### TC-SET-16 连续清除幂等、清除后 `secrets.json` 不存在（边界）
- 覆盖：V-3 / R-15（边界｜B1｜派生）
- 前置：`crawler/secrets.ts:107-109`「`clear()` 是 `rmSync(this.file, { force: true })`」；`secrets.ts:87-95` 的 `token()` 在文件不存在时返回 `null`，`status()` 因此 `configured=false`（`secrets.ts:57-59`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/routes.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\routes.test.ts -Pattern '扩展名|幂等|twice|两次'`
  4. `Test-Path .\test\fixtures\secrets.json`
- 预期：存 token → `DELETE` → `DELETE`（第二次）两次都 200 且 body 相同 `{ ok: true, provider: 'assrt' }`；两次后 `secrets.json` 不存在、`GET secrets-status` 的 `configured=false`；再次 `POST` 新 token 能恢复正常（清除不损坏状态）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1（连续两次 DELETE 的用例在测试文件中）
  - 断言：两次 `DELETE` 状态码都是 200；之后 `configured === false`；再 `POST` 后 `configured === true`
  - 步骤 4 输出 = `False`（不往仓库里提交凭证夹具）
- 判据来源：派生（按 `secrets.ts:107-109` 的 `force: true` 与 `index.md:169` 的「无凭证时同样 200 幂等」推）
- 给开发的建议：测试用 `mkdtempSync` 建临时 dataRoot（参照 `apps/pc/test/routes.test.ts:11-17`），别把 `secrets.json` 放进仓库。

---

### 2.4 V-4 明细（DeepSeek 配置存储与脱敏接口：TC-DS-STORE-01..TC-DS-STORE-06）

> 本批对象：新建 `apps/pc/src/main/config/deepseek.ts`、新建 `apps/pc/src/main/server/routes/settings.ts`、`routes/index.ts` 注册（§0.1 第 26 条）、新建 `apps/pc/test/settings-deepseek.test.ts`。PRD V-4 机判命令（`index.md:237`）：`cd apps\pc; node --test test/settings-deepseek.test.ts` → `# fail 0`，输出含 `TC-DS-STORE`。
> 用例标题约定：每条 `test('TC-DS-STORE-0N …')` 标题必须含字面 `TC-DS-STORE`（PRD §5.2 编号约定 `index.md:230`）。

#### TC-DS-STORE-01 `~/.Keeper/deepseek.json` 落点、默认 model / baseUrl、`GET` 只回五个字段（正例）
- 覆盖：V-4 / R-17、R-19（正例｜B1｜直引）
- 前置：`config/deepseek.ts` 与 `routes/settings.ts` **待建**（§0.1 第 25 条）；数据根现状是 `~/.video-keeper`（`paths.ts:8`），`.Keeper` 不走 `KEEPER_DATA_DIR`；`atomic-json.ts` 可复用（§0.1 第 27 条）；`registerRoutes` 现无 settings 路由（§0.1 第 26 条）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern 'TC-DS-STORE' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern "deepseek-flash","https://api.deepseek.com",".Keeper","deepseek.json" -SimpleMatch`
  5. `Select-String -Path .\src\main\server\routes\settings.ts -Pattern "'/api/settings/deepseek'" -SimpleMatch`
  6. `Select-String -Path .\src\main\server\routes\index.ts -Pattern 'registerSettings' -SimpleMatch`
- 预期：默认配置 `model = 'deepseek-flash'`、`baseUrl = 'https://api.deepseek.com'`；目录 = `join(homedir(), '.Keeper')`、文件 `deepseek.json`（测试通过构造参数注入 `dir`，不写真实 `~/.Keeper`）；`GET /api/settings/deepseek`（已登录）返回且仅返回 `configured / persisted / model / baseUrl / defaults`，`defaults` 为 `{ model, baseUrl }`；`routes/index.ts` 已注册 settings 路由。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`
  - 步骤 3 ≥ 1
  - 步骤 4 四个关键字各命中 ≥ 1（同一行命中多个时按 §6 P-3 的 `Select-String` 语义读数）
  - 步骤 5 命中 ≥ 1；步骤 6 命中 ≥ 1
  - 断言 `Object.keys(body).sort()` 恰等于 `['baseUrl','configured','defaults','model','persisted']`（多一个键即判失败，含 `key` / `keyTail` / `keyLength`）
- 判据来源：直引（`index.md:237` 的 V-4 机判；`index.md:158` 的响应形状；`index.md:155` 的默认值；`index.md:154` 的目录）
- 给开发的建议：`DEFAULT_DEEPSEEK` 导出成常量供测试断言（PRD §6 风险「默认值在服务端与测试断言各写一份常量」）；`GET` 手写对象字面量别 `...spread` 内部 state（防泄漏 `key`）；`.Keeper` 路径不要经 `resolveDataRoot()`，否则 `KEEPER_DATA_DIR` 会把它带偏。

#### TC-DS-STORE-02 Key 加密落盘、文件无明文、重启后仍 `configured=true`（正例，突变）
- 覆盖：V-4 / R-18（正例｜B1｜直引）
- 前置：`safeStorage` 注入位对齐 `CrawlerSecrets` 的 `cipher` 先例（`crawler/secrets.ts:34-38`、`:111-117`）；现状 `CrawlerSecrets.save` 在无 cipher 时退 base64（`:70`），**DeepSeek 明确不降级落盘**（`index.md:154`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern "encoding.*safeStorage|safeStorage").Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern 'encryptString' -SimpleMatch`
  5. `Select-String -Path .\src\main\config\deepseek.ts -Pattern "encoding: 'base64'" -SimpleMatch`
- 预期：`PUT { apiKey: 'sk-test-ABCDEF123456' }` 用假 cipher（可逆）落盘后：`deepseek.json` 的 `key.encoding === 'safeStorage'`、`key.value` 是 base64、文件全文不含 `sk-test-ABCDEF123456`；`version === 1`；用同一 dir + 同一 cipher 新起实例（模拟重启）后 `GET` 仍 `configured: true`、`persisted: true`。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 命中 ≥ 1（调了 `encryptString`）
  - 步骤 5 输出 = `0`（DeepSeek 模块不得出现 `encoding: 'base64'` 降级字面量；`key.value` 本身按 PRD 是 `safeStorage` 密文的 base64 编码）
  - 断言：`readFileSync(deepseek.json)` 不含明文 key；`JSON.parse(...).key.encoding === 'safeStorage'`
  - 突变：把 `encryptString(value)` 临时换成原文 `value` → 「文件不含明文」断言必红；还原后必绿
- 判据来源：直引（`index.md:154`「`key` 经 `safeStorage.encryptString` 后 base64 存 `value`，**不写明文**」；`index.md:237`「落盘文件无明文 key」）
- 给开发的建议：加密逻辑按 PRD「与 `CrawlerSecrets` 既有逻辑复用（参数化或抽公共，不另写一套）」；假 cipher 用 `{ isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('enc:' + s), decryptString: (b) => b.toString().slice(4) }` 这类可逆实现（同时验证解密路径）；断言「文件不含明文」时用 UTF-8 原文子串匹配。

#### TC-DS-STORE-03 `PUT` 校验失败 400 且不写入；空 / 空白 `apiKey` 不覆盖旧 Key（负例）
- 覆盖：V-4 / R-19、R-20（负例｜B1｜直引）
- 前置：PRD §3.2 的校验清单（`index.md:159`）与错误体形态 `{ error, message }`（现状参照 `routes/config.ts:8-15` 的 `fail`）；`apiKey` 省略 / 空串 / 纯空白 → 不改 Key；非字符串 → 400。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern '400' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\server\routes\settings.ts -Pattern '400' -SimpleMatch`
- 预期：以下请求全部 400 且 `deepseek.json` 内容不变（或不存在）：`model: ''`、`model: '   '`、`baseUrl: 'ftp://x'`、`baseUrl: 'file:///c:/x'`、`baseUrl: 'not-a-url'`、`apiKey: 123`、`apiKey: {}`、`apiKey: []`；以下请求 200 且保留旧 Key：`apiKey` 省略、`apiKey: ''`、`apiKey: '   '`；`baseUrl: 'https://api.deepseek.com/'` 存成去掉末尾 `/` 的值。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 5；步骤 4 命中 ≥ 1
  - 每个非法输入都有独立断言（至少 `assert.equal(res.status, 400)`）
  - 断言：失败后重读 `GET /api/settings/deepseek`，`model` / `baseUrl` 仍是失败前的值、`configured` 不变
  - 断言：先存 `sk-old`，再 `PUT { apiKey: '' }` 后 `configured` 仍 `true`，且 `deepseek.json` 的 `key.value` 不变
- 判据来源：直引（`index.md:159` 的全部校验规则；`index.md:237`「`apiKey` 空串不覆盖旧 Key」）
- 给开发的建议：校验顺序先 `model` → `baseUrl` → `apiKey` 类型，任一失败立即 400 并返回 `{ error: 'bad_request', message }`（沿用 `routes/crawler.ts:318` 的 `{ error: 'bad_request', message }` 形态）；`baseUrl` 用 `new URL()` + 协议白名单校验，比正则稳；`model.trim()` 后存。

#### TC-DS-STORE-04 `safeStorage` 不可用：不落明文、`persisted=false`、重启后 `configured=false`（负例）
- 覆盖：V-4 / R-18（负例｜B1｜直引）
- 前置：Begin「`safeStorage` 不可用 \| 敏感项只存活于本次进程」（`servcies/pc/config/index.md:104`）、设置页「token 加密不可用 \| 密钥行标黄：只能本次会话有效」（`ui/pc/pages/settings/index.md:152`）；PRD §3.2「Key 仅驻进程内存并返回 `persisted: false`，页面黄条提示「仅本次会话有效」」（`index.md:154`）、§6 风险「重启后 `configured=false`，不把明文降级写入磁盘」（`index.md:250`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern 'persisted' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern 'persisted' -SimpleMatch`
- 预期：注入 `cipher: null`（或 `isEncryptionAvailable() === false`）后 `PUT { apiKey: 'sk-x' }`：响应与 `GET` 均 `configured: true`、`persisted: false`；`deepseek.json` 里 `key` 为 `null`（文件全文不含 `sk-x`）；用同一 dir 新起实例（模拟重启）后 `configured: false`；`POST /test`（无落盘 Key 且新实例）→ 400 `not_configured`。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 ≥ 1
  - 断言：`readFileSync` 文件不含 `sk-x`；`JSON.parse(...).key === null`
  - 断言：同实例 `persisted === false` 且 `configured === true`；新实例 `configured === false`
  - 负例面：若把 Key 退化成 base64 或明文写盘 → 「文件不含 sk-x」或「文件无 key 字段」断言必红
- 判据来源：直引（`index.md:154`、`:250`；`servcies/pc/config/index.md:104`）
- 给开发的建议：内存 Key 单独存一个模块内变量（不进 `raw` 对象，避免被 `atomicWriteJson` 序列化）；`persisted` 由「文件里 `key !== null`」推导；测试用 `cipher: null` 与 `cipher: { isEncryptionAvailable: () => false, ... }` 两种形态各测一次。

#### TC-DS-STORE-05 文件损坏回退默认值并保留 `.bak`、无临时残留、四端点未登录 401（边界）
- 覆盖：V-4 / R-22（边界｜B1｜直引 + 派生）
- 前置：`readJsonFile` 对坏 JSON 返回 `{ ok: false, reason: 'invalid' }`（`atomic-json.ts:39-45`）；`atomicWriteJson` 的临时文件是 `${path}.${pid}.tmp` 并在失败时清理（`atomic-json.ts:4-6`、`:26-33`）；`config/settings.ts` 的损坏回退先例（`:111-127`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\src\main\config\deepseek.ts -Pattern '.bak' -SimpleMatch`
  4. `Select-String -Path .\src\main\server\routes\settings.ts -Pattern 'requireSession' -SimpleMatch`
- 预期：往注入 dir 写 `deepseek.json` 内容 `'{ not json'` → `GET` 返回默认 `model / baseUrl`、`configured: false`、`persisted: false`，进程不抛；原文件被改名保留为 `deepseek.json.bak`（内容仍是坏串）；连续两次 `PUT` 后 dir 下无 `*.tmp`；四个端点（GET / PUT / DELETE key / POST test）未登录均 401。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 命中 ≥ 5（四个端点各 1 次调用 + import 行；少于此说明有端点漏挂 `requireSession`）
  - 断言：损坏后 `Test-Path <dir>\deepseek.json.bak` 为 `True`（若开发选择「复制为 .bak 并重写主文件」，则断言 `.bak` 存在且含原坏串，二者其一）
  - 断言：`readdirSync(dir).filter(f => f.endsWith('.tmp')).length === 0`
  - 断言：四端点 401（`assert.equal(res.status, 401)` 各一次）
- 判据来源：直引（`index.md:156`「读取损坏时回退默认值并保留原文件为 `.bak` 不崩溃」、`index.md:157`「未登录 401」）+ 派生（无 `.tmp` 残留、`.bak` 具体形态）
- 给开发的建议：先 `copyFileSync(deepseek.json, deepseek.json.bak)` 再 `atomicWriteJson` 写默认值，或直接 `renameSync` 改名——两种都能过判据，只要 `.bak` 内容可读；`settings.ts` 的 `load()` 里已有同样模式可参照。

#### TC-DS-STORE-06 `DELETE .../key` 清除后 `configured=false`、空 `PUT {}` 不改值（边界）
- 覆盖：V-4 / R-21（边界｜B1｜直引）
- 前置：PRD §3.2「`DELETE /api/settings/deepseek/key`：清除落盘与内存 Key，返回脱敏状态」（`index.md:160`）、V-4 期望「`DELETE .../key` 后 `configured=false`」（`index.md:237`）；`model / baseUrl` 不受清除影响（默认值另走「恢复默认」）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\src\main\server\routes\settings.ts -Pattern 'deepseek/key' -SimpleMatch`
  4. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern 'DELETE|key').Count`
- 预期：存 `sk-x` 后 `DELETE /api/settings/deepseek/key` → 200 且响应 `configured: false`、`persisted: false`；`deepseek.json` 的 `key` 变 `null`（文件仍在，`model / baseUrl` 保留用户改过的值）；再 `GET` 仍 `configured: false`；`PUT {}`（空 body）→ 200 且 `model / baseUrl / configured` 都不变；无 Key 时 `POST /test` → 400 `not_configured`。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1；步骤 4 ≥ 2
  - 断言：`DELETE` 前后 `model / baseUrl` 相等；`configured` 从 `true` 变 `false`
  - 断言：`PUT {}` 后 `GET` 的三字段与之前逐字相等
  - 边界面：文件被手工删除后再 `DELETE` → 仍 200（幂等，派生）
- 判据来源：直引（`index.md:160`、`:237`）+ 派生（「清除不影响 model/baseUrl」「空 PUT 幂等」「文件缺失仍 200」）
- 给开发的建议：清除只把 `key` 置 `null` 后原子写，不删整个文件（保留用户改过的 `model / baseUrl`）；`DELETE` 返回体与 `GET` 同形（五个字段），便于页面直接用返回值刷新状态。

---

### 2.5 V-5 明细（DeepSeek 连通测试：TC-DS-TEST-01..TC-DS-TEST-07）

> 本批对象：`routes/settings.ts` 的 `POST /api/settings/deepseek/test` 与 `config/deepseek.ts` 的测试函数（注入 `fetchImpl`）。PRD V-5 机判命令（`index.md:238`）：`cd apps\pc; node --test test/settings-deepseek.test.ts` → `# fail 0`，输出含 `TC-DS-TEST`。
> 所有用例必须用注入的 `fetchImpl`，**不得真连外网**（PRD §6 风险 `index.md:252`「测试用注入 fetch」）。

#### TC-DS-TEST-01 已存 Key → `GET {baseUrl}/models` + Bearer，成功返回 `{ ok: true, latencyMs }`（正例）
- 覆盖：V-5 / R-24（正例｜B1｜直引）
- 前置：PRD §3.2「调 `fetchImpl(baseUrl + '/models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(10_000) })`；返回 `{ ok: true, latencyMs }`」（`index.md:161`）、Q-5「用已保存 Key 发 `GET {baseUrl}/models`（Bearer），不消耗 token」（`index.md:21`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern 'TC-DS-TEST-01' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern '/models','Bearer','AbortSignal.timeout' -SimpleMatch`
- 预期：假 `fetchImpl` 收到 URL 为 `https://api.deepseek.com/models`（或用户保存的 `baseUrl + '/models'`）、`method` 缺省 GET、`headers.Authorization === 'Bearer <已存 Key>'`、`signal` 为 `AbortSignal`（超时 10_000ms）；返回 200 时接口回 `{ ok: true, latencyMs }`，`latencyMs` 是 `number` 且 `>= 0`；响应体不含 Key。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1
  - 步骤 4 三个关键字各命中 ≥ 1
  - 断言：`calls[0].url` 以 `/models` 结尾、`headers.Authorization` 以 `Bearer ` 开头、方法为 GET（未传 `method` 或 `'GET'`）
  - 断言：`typeof body.latencyMs === 'number'` 且 `body.ok === true`
  - 断言：`JSON.stringify(body)` 不含已存 Key 明文
- 判据来源：直引（`index.md:238`、`:161`、`:21`）
- 给开发的建议：`latencyMs` 用 `Date.now()` 差值（可注入 `now` 更稳）；`fetchImpl` 从构造参数注入到 `deepseek.ts`，路由只调模块方法；测试里断言「无 `POST` / 无 body」以证明不消耗 token（Q-5 原文「不消耗 token」）。

#### TC-DS-TEST-02 上游 401 / 403 → `kind: 'unauthorized'`（负例）
- 覆盖：V-5 / R-25（负例｜B1｜直引）
- 前置：PRD §3.2「`kind` 取 `unauthorized`（401/403）」（`index.md:161`）、V-5 期望「401 / 网络异常 / 超时 / 其他非 2xx 分别返回对应 `kind`」（`index.md:238`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern 'unauthorized' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern 'unauthorized' -SimpleMatch`
- 预期：假 `fetchImpl` 返回 `401`（body 随便）→ 接口回 `{ ok: false, kind: 'unauthorized', status: 401, message }`；返回 `403` → 同样 `kind: 'unauthorized'`、`status: 403`；两次都**不回** Key、不记日志含 Key。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 2（401 与 403 各一条断言或一条循环）；步骤 4 ≥ 1
  - 断言：`body.ok === false`、`body.kind === 'unauthorized'`、`body.status` 等于注入状态码
  - 断言：`JSON.stringify(body)` 与捕获的 logger 文本都不含 Key 明文
- 判据来源：直引（`index.md:161`、`:238`）
- 给开发的建议：`kind` 判定写成纯函数 `classifyHttp(status)`：`401/403 → unauthorized`，其他非 2xx → `http`；`message` 给中文可读文案（如「Key 无效或无权限」），别把上游响应体整段透传（可能含细节）。

#### TC-DS-TEST-03 网络不可达（`fetchImpl` 抛错）→ `kind: 'network'`（负例）
- 覆盖：V-5 / R-25（负例｜B1｜直引）
- 前置：PRD §3.2「`kind` 取 … `timeout` / `network`」（`index.md:161`）、§6 风险「不同失败给不同文案」（`index.md:252`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern 'network' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern 'network' -SimpleMatch`
- 预期：假 `fetchImpl` 抛 `new TypeError('fetch failed')`（或 `ENOTFOUND` 错误）→ 接口回 `{ ok: false, kind: 'network', message }`；不是 500；不带 `status` 字段（或 `status` 缺省）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 ≥ 1
  - 断言：`body.ok === false` 且 `body.kind === 'network'`；HTTP 状态码 200（业务失败走正常响应体，PRD 未要求非 2xx）
  - 断言：响应与日志不含 Key
- 判据来源：直引（`index.md:161`、`:238`）
- 给开发的建议：区分 `network` 与 `timeout` 靠异常名：`err.name === 'TimeoutError'` / `err.name === 'AbortError'` → `timeout`，其余 → `network`；别用字符串匹配错误消息（跨语言 / 平台文案不同）。

#### TC-DS-TEST-04 超时（10 秒）→ `kind: 'timeout'`（负例）
- 覆盖：V-5 / R-25（负例｜B1｜直引）
- 前置：PRD §3.2「`signal: AbortSignal.timeout(10_000)`」（`index.md:161`）、§2 目标 3「10 秒超时」（`index.md:109`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern 'timeout' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern 'timeout' -SimpleMatch`
- 预期：假 `fetchImpl` 抛 `Object.assign(new Error('timed out'), { name: 'TimeoutError' })`（或按注入的 `AbortSignal` 超时中止）→ 接口回 `{ ok: false, kind: 'timeout', message }`；用时不超过测试设定的超时窗口；不产生未捕获 rejection。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 ≥ 1
  - 断言：`body.kind === 'timeout'` 且 `body.ok === false`
  - 断言：测试用注入的超时毫秒（可构造参数覆盖 `timeoutMs`，默认 10_000）避免测试真等 10 秒（派生；若不注入则测试耗时 ≥ 10s 需在交付说明注明）
- 判据来源：直引（`index.md:161`、`:109`）+ 派生（测试期超时可注入）
- 给开发的建议：把 `timeoutMs` 做成构造参数默认 `10_000`，测试传 `50` 毫秒；`AbortSignal.timeout` 在 Node 24 可用；捕获时看 `err.name`。

#### TC-DS-TEST-05 上游其他非 2xx（500 / 429）→ `kind: 'http'` 并带 `status`（负例）
- 覆盖：V-5 / R-25（负例｜B1｜直引）
- 前置：PRD §3.2「`http`（其他非 2xx）」（`index.md:161`）、V-5 期望「其他非 2xx 分别返回对应 `kind`」（`index.md:238`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern "kind: 'http'|'http'").Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern "'http'" -SimpleMatch`
- 预期：假 `fetchImpl` 返回 `500` → `{ ok: false, kind: 'http', status: 500, message }`；返回 `429` → `kind: 'http'`、`status: 429`；`kind` 与 `unauthorized` 区分开（401/403 不走这一支）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 ≥ 1
  - 断言：`body.kind === 'http'`、`body.status` 等于注入状态码
  - 断言：401/403 的 `kind` 不等于 `'http'`（与 TC-DS-TEST-02 互斥）
- 判据来源：直引（`index.md:161`、`:238`）
- 给开发的建议：`classifyHttp` 里 `401/403` 判断放在 `http` 前面；`message` 按 `status` 分支（如「上游返回 500」「触发限流，稍后再试」），保证四种 `kind` 文案互不相同（§6 风险「不同失败给不同文案」）。

#### TC-DS-TEST-06 无 Key → 400 `{ error: 'not_configured' }`（边界）
- 覆盖：V-5 / R-23（边界｜B1｜直引）
- 前置：PRD §3.2「无 Key → 400 `{ error: 'not_configured', message }`」（`index.md:161`）、V-5 期望「无 Key → 400 `not_configured`」（`index.md:238`）；Begin「未配置 \| 对应能力整体禁用（如字幕抓取），不反复 401」（`servcies/pc/config/index.md:43`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\settings-deepseek.test.ts -Pattern 'not_configured' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\config\deepseek.ts -Pattern 'not_configured' -SimpleMatch`
- 预期：未存 Key（或刚 `DELETE .../key`）后 `POST /api/settings/deepseek/test` → 400，body `{ error: 'not_configured', message }`；**不调用** `fetchImpl`（`calls.length === 0`）；不返回 401。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 ≥ 1
  - 断言：`res.status === 400`、`body.error === 'not_configured'`、`typeof body.message === 'string'`
  - 断言：注入的 `fetchImpl` 调用次数 = 0
  - 断言：未登录调 `POST /test` 是 401（鉴权先于 Key 校验，派生）
- 判据来源：直引（`index.md:161`、`:238`、`:237`）+ 派生（`fetchImpl` 零调用、401 与 400 的先后）
- 给开发的建议：路由里先 `requireSession` 再判 Key，否则未登录会被误报 `not_configured`；「无 Key」判定用「落盘 Key 或内存 Key 至少一个为空」还是「两者都为空」需与 `persisted` 语义一致——建议「内存 Key 为空才判 not_configured」（safeStorage 不可用场景下内存 Key 仍可测）。

#### TC-DS-TEST-07 带末尾 `/` 的 baseUrl 不拼出 `//models`；成功 / 失败都在页面显示耗时或分类（边界）
- 覆盖：V-5 / R-26（边界｜B1｜派生）
- 前置：PRD §3.2「`baseUrl` 必须为 `http:` 或 `https:` URL（去掉末尾 `/` 后存）」（`index.md:159`）、`index.md:162`「测试连通（成功显示耗时或失败分类）」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/settings-deepseek.test.ts; $LASTEXITCODE`
  3. `cd d:\Seed\video-keeper\apps\pc\web; pnpm exec vitest run src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  4. `Select-String -Path .\src\pages\settings\index.tsx -Pattern 'latencyMs|unauthorized|timeout|not_configured'`
- 预期：保存 `baseUrl: 'https://api.deepseek.com/'` 后存储值是 `'https://api.deepseek.com'`；`POST /test` 请求的 URL 是 `https://api.deepseek.com/models`（不含 `//models`）；页面点「测试连通」：成功显示含「耗时」与毫秒数的文案，401 显示「Key 无效」类文案，超时显示「超时」类文案，四类 `kind` 文案互不相同。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 末值 = `0`
  - 断言：`calls[0].url === 'https://api.deepseek.com/models'`（尾部无重复斜杠）
  - 步骤 4 命中 ≥ 3（前端按 `kind` / `latencyMs` 分文案）
  - 断言：四类 `kind` 的页面文案字符串两两不等（前端 mock 四次 `/test` 返回后取文本比对）
- 判据来源：派生（PRD 给了「去掉末尾 `/`」与「成功显示耗时或失败分类」，本席补 URL 拼接与文案互斥的可观察面）
- 给开发的建议：保存时就 `baseUrl.replace(/\/+$/, '')`，拼接时不额外加 `//`；前端把 `kind → 文案` 写成一个映射表，测试遍历四个 `kind` 断言文本不同。

### 2.6 V-6 明细（抓取页去置信度：TC-CF-01..TC-CF-05）

> 本批对象：`apps/pc/web/src/pages/crawler/index.tsx` 与 `crawler.test.tsx`。PRD V-6 机判命令（`index.md:239`）：`(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '置信度','confidence','CONFIDENCE_MIN' -SimpleMatch).Count` → `0`；`cd apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx` → exit 0，输出含 `TC-CF-01`。
> 现状（§0.1 第 28–31 条）：`CONFIDENCE_MIN`（`:45`）、`confidenceCell`（`:161-165`）、`pendingLow`（`:523-526`）、置信度列（`:1098-1103`）、批量按钮禁用与 title（`:1252-1253`）、三处「置信度不足」文案（`:626`、`:633`、`:695`）、列序注释（`crawler.test.tsx:347`）与夹具 `confidence`（`:318`、`:330`）。

#### TC-CF-01 待确认表 6 列、无置信度列、批量确认不因低置信禁用（正例，突变）
- 覆盖：V-6 / R-28、R-29（正例｜B4｜直引）
- 前置：现状待确认表 7 列（含置信度，`index.tsx:1079-1130` 与 `crawler.test.tsx:347` 的注释）；夹具 `crawler.test.tsx:318`、`:330` 带 `confidence: 0.9` / `0.5`；**待改**：删列、删 `pendingLow`、删批量按钮的 `pendingLow` 条件；**待建**：`crawler.test.tsx` 里标题含 `TC-CF-01` 的用例（断言 6 列 + 无置信度列 + 选中后批量确认可点）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/crawler/crawler.test.tsx; $LASTEXITCODE`
  3. `(Select-String -Path .\src\pages\crawler\crawler.test.tsx -Pattern 'TC-CF-01' -SimpleMatch).Count`
  4. `Select-String -Path .\src\pages\crawler\index.tsx -Pattern 'title:' -SimpleMatch`
- 预期：待确认表渲染 6 列（选择 / 标题 / 匹配作品 / 人员（导演·演员） / 状态 / 操作）；行内 `getAllByRole('cell')` 长度 = 6；`textContent` 里无「置信度」字样、无 `%` 百分比单元格；勾选一条（即使后端行仍带 `confidence: 0.5`）后「批量确认」按钮不 disabled、`title` 为空串；6 列下人员仍是第 4 格（index 3）。
- 判据：
  - 步骤 2 末值 = `0`，且输出含 `TC-CF-01`（PRD V-6 期望）
  - 步骤 3 ≥ 1
  - 断言：`within(row).getAllByRole('cell').length === 6`
  - 断言：`screen.queryByText('置信度')` 为 `null`；`screen.getByTestId('crawler.bulk-confirm')` 在选中一行后 `disabled === false` 且 `title === ''`
  - 突变：临时把置信度列加回 `pendingColumns`（第 5 列）→ 列数断言变 7 必红；还原后必绿
- 判据来源：直引（`index.md:239`；`index.md:179`；`index.md:110`；`index.md:180`）
- 给开发的建议：列顺序保持「选择 / 标题 / 匹配作品 / 人员（导演·演员） / 状态 / 操作」，使 `crawler.test.tsx:348` 的 index 3 不变（只改注释里的列清单）；批量按钮 `disabled` 改成 `pendingSelectedRows.length === 0`，`title` 直接删；`TC-CF-01` 的用例断言 6 列与批量可点两条。

#### TC-CF-02 源码残留 `置信度` / `confidence` / `CONFIDENCE_MIN` 即判红（负例，突变）
- 覆盖：V-6 / R-27（负例｜B4｜直引）
- 前置：现状该文件对三个 pattern 的匹配数 > 0（§0.1 第 30 条：`confidence` 5 行、`置信度` 5 行、`CONFIDENCE_MIN` 2 行；另有 `pendingLow` / `confidenceCell` 标识符多处）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '置信度','confidence','CONFIDENCE_MIN' -SimpleMatch).Count`
  3. `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern 'pendingLow','confidenceCell' -SimpleMatch).Count`
  4. `cd d:\Seed\video-keeper\apps\pc\web; pnpm exec vitest run src/pages/crawler/crawler.test.tsx; $LASTEXITCODE`
- 预期：步骤 2 输出 `0`；步骤 3 输出 `0`；步骤 4 exit 0。
- 判据：
  - 步骤 2 输出 = `0`（PRD V-6 原命令与期望）
  - 步骤 3 输出 = `0`（派生：两个标识符都不能残留）
  - 步骤 4 末值 = `0`
  - 突变：在文件里留任一处（如 `const CONFIDENCE_MIN = 0.8` 或 `title: '置信度'`）→ 步骤 2 或步骤 3 非 0 必红；还原后必绿
- 判据来源：直引（`index.md:239` 的机判命令与 `→ 0`）
- 给开发的建议：`index.tsx` 里别写「置信度」于注释（注释也计入 `Select-String`）；`Row` 是 `Record<string, unknown>`（§0.1 第 30 条），没有类型字段要删，别按 PRD「`Row` 类型去 `confidence`」的字面去改类型定义（见 §6 P-1）。

#### TC-CF-03 三处「置信度不足」文案已改；抓取页旧 token 弹窗文案指向设置页（负例）
- 覆盖：V-6 / R-30、R-31（负例｜B4｜直引）
- 前置：现状三处文案在 `index.tsx:626`、`:633`、`:695`（§0.1 第 29 条）；弹窗文案 `index.tsx:818`「设置页还没实装，这里先把 token 存进本机（safeStorage）。」；PRD §3.3「三处含「置信度不足」的弹窗 / 批量提示文案改为「未匹配到作品或缺少年份 / 季集」」（`index.md:179`）、Q-9「抓取页现有「配置字幕 token」入口保留，弹窗文案改为指向设置页」（`index.md:25`）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '置信度不足' -SimpleMatch).Count`
  3. `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '未匹配到作品或缺少年份' -SimpleMatch).Count`
  4. `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '设置页还没实装' -SimpleMatch).Count`
  5. `(Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '/settings' -SimpleMatch).Count`
  6. `Select-String -Path apps\pc\web\src\pages\crawler\index.tsx -Pattern '配置字幕 token' -SimpleMatch`
- 预期：`置信度不足` 0 命中；新文案命中 ≥ 1（三处调用点均已替换；提成常量时常量 1 处 + 三个调用点）；`设置页还没实装` 0 命中；源码出现指向设置页的文案（如「请到设置页配置」或 `/settings`）；旧入口 `configureToken` 仍在（按钮与弹窗保留，不删）。
- 判据：
  - 步骤 2 = `0`；步骤 3 ≥ `1`（且测试断言三处调用点均显示新文案，少于 3 处即用例红）
  - 步骤 4 = `0`；步骤 5 ≥ 1
  - 步骤 6 命中 ≥ 1（Q-9 A「入口保留」；若删了入口则违反 Q-9，判失败）
  - 断言：`crawler.test.tsx` 里补一条：点「去设置 / 配置字幕 token」弹出的文案含「设置页」
- 判据来源：直引（`index.md:179`、`:25`；`index.md:239`「三处「置信度不足」文案已改」）
- 给开发的建议：三处文案可统一成一条常量（如 `const NO_MATCH_TEXT = '未匹配到作品或缺少年份 / 季集'`）避免漏改，也可内联三处（本步按 ≥ 1 判，测试断言三处均替换）；抓取页弹窗文案写「请到设置页 → 抓取与字幕 配置 token」，并保留 `crawler.go-settings` 按钮（`:1455`）。

#### TC-CF-04 选中含原低置信行的结果时批量确认仍可点、不发额外拦截（边界）
- 覆盖：V-6 / R-29（边界｜B4｜派生）
- 前置：现状 `pendingLow` 把 `typeof value !== 'number' || !Number.isFinite(value) || value < 0.8` 的行都算低分（`index.tsx:523-526`）；改后「不再读 `row.confidence`」；后端接口的 `confidence` 字段已删（B2，V-7），但前端要对「旧接口仍带 confidence」的夹具也能正常显示（向后兼容，派生）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/crawler/crawler.test.tsx; $LASTEXITCODE`
  3. `Select-String -Path .\src\pages\crawler\index.tsx -Pattern 'pendingLow' -SimpleMatch`
- 预期：夹具行带 `confidence: 0.5`、`matchStatus: 'matched'` 时：勾选该行 → 批量确认 `disabled=false`、无 title 提示；点批量确认 → 所选每个 id 均收到确认请求（页面沿用逐个 `POST /api/crawler/results/:id/confirm` 以保留部分失败语义；`POST /api/crawler/results/confirm` 整批接口由其他调用方使用）；夹具行不带 `confidence` 也表现一致。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 命中 = `0`
  - 断言：带 / 不带 `confidence` 两种夹具下，勾选一行后批量确认均可点（派生）
  - 断言：所选 id 均被确认请求覆盖（逐个 `POST /api/crawler/results/:id/confirm`；逐条语义使 TC-CF-03 的部分失败文案可达）
- 判据来源：派生（PRD 只说「不再因低置信禁用」；本席补「旧字段存在也不影响」的兼容面）
- 给开发的建议：前端不要用 `'confidence' in row` 这类存在性判断做分支，彻底不读该字段即可；测试夹具保留一条带 `confidence` 的旧数据（模拟升级前抓到的结果），确保渲染不崩。

#### TC-CF-05 待确认行人员列仍在第 4 格；已存在用例的列序断言同步（边界）
- 覆盖：V-6 / R-28（边界｜B4｜派生）
- 前置：`crawler.test.tsx:347-350` 用 `getAllByRole('cell')[3]` 断人员格（§0.1 第 31 条）；现状第 3 格（index 3）在 7 列下就是人员格；删列后 6 列下 index 3 仍是人员格。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm exec vitest run src/pages/crawler/crawler.test.tsx; $LASTEXITCODE`
  3. `Select-String -Path .\src\pages\crawler\crawler.test.tsx -Pattern '第 4 列|getAllByRole\(.cell.\)\[3\]'`
  4. `(Select-String -Path .\src\pages\crawler\index.tsx -Pattern '置信度' -SimpleMatch).Count`
- 预期：`P5.1 TC-B3-03`（人员列）用例仍绿，人员格断言仍 `[3]`；注释里的列清单改为 6 列（去掉置信度列）；`index.tsx` 源码 `置信度` 命中 = 0。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 4 = `0`（组件源码不得残留「置信度」字样，含注释；测试文件可按需保留断言文本）
  - 断言：人员格 `getAllByRole('cell')[3]` 的文本仍是「导演：…；演员：… · …」/ `—`
- 判据来源：派生（PRD 只点到 `crawler.test.tsx:347` 的列序注释；本席把它写成机判）
- 给开发的建议：只改注释文字与夹具（删 `confidence` 字段），不要动 `[3]` 这个下标；夹具里删掉 `confidence` 后如果类型报错，说明夹具是 `as` 强转的就同步删掉。

---

### 2.7 V-7 明细（匹配判定 / 结果接口 / 任务写库：TC-MATCH-01..05、TC-RES-01..02、TC-SCHED-01..02）

> 本批对象：`apps/crawler/src/match/match.ts`、`http/routes/results.ts`、`job/scheduler.ts`、`apps/crawler/test/{match,confirm,db}.test.ts`。PRD V-7 机判命令（`index.md:240`）：`(Select-String -Path apps\crawler\src\match\match.ts,apps\crawler\src\http\routes\results.ts,apps\crawler\src\job\scheduler.ts -Pattern 'confidence','置信度','low_confidence' -SimpleMatch).Count` → `0`；`cd apps\crawler; node --test test/match.test.ts test/confirm.test.ts` → `# fail 0`。
> 由 Q-7 裁 A（`index.md:23`、`:174`）：「标题归一命中恰好 1 个」且（年份双方非空且相等 **或** 季号与集号双方非空且各自相等）→ `matched`，否则 `pending`。

#### TC-MATCH-01 唯一标题命中 + 年份双方非空且相等 → `matched`（正例）
- 覆盖：V-7 / R-32（正例｜B2｜直引）
- 前置：现状 `judgeMatch` 以 `scoreMatch ≥ 0.8` 判（`match.ts:60-74`）、`scoreMatch` 综合分（`:36-49`）；`MatchVerdict` 带 `confidence`（`:27`）；**待改**：`judgeMatch` 改布尔、删三个符号与 `confidence` 字段；`match.test.ts` 的 `P5 TC-B2-01/03` 与 `TC-028` 的 `confidence` 断言**待改**。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts test/confirm.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\match.test.ts -Pattern 'TC-MATCH-01' -SimpleMatch).Count`
  4. `Select-String -Path .\src\match\match.ts -Pattern 'year' -SimpleMatch`
- 预期：`judgeMatch({ title: '流浪地球', year: 2019 }, [{ id: 'ip-wandering', title: '流浪地球', year: 2019 }])` → `{ status: 'matched', matchedIpId: 'ip-wandering', reason: '唯一命中' }`（无 `confidence` 键）；NFKC / 大小写 / 空格归一后同样成立。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`
  - 步骤 3 ≥ 1
  - 断言：`verdict.status === 'matched'`、`verdict.matchedIpId === 'ip-wandering'`、`!('confidence' in verdict)`
  - 断言：`verdict.reason === '唯一命中'`
- 判据来源：直引（`index.md:174` 的判定与原因文案；`index.md:240`）
- 给开发的建议：`MatchVerdict` 改成 `{ status, matchedIpId, reason }`；把年份比较写成 `item.year != null && candidate.year != null && item.year === candidate.year`（注意 `0` 不是合法年份，但别用真值判断）；`match.test.ts` 里 `P5 TC-B2-01` 的 `row.confidence` 断言整段删掉，改成断言 `match_status === 'matched'`。

#### TC-MATCH-02 唯一标题命中 + 季号与集号双方非空且各自相等 → `matched`（正例）
- 覆盖：V-7 / R-32（正例｜B2｜直引）
- 前置：候选来自 `library_ip` 的 `id, title, year, season, episode`（`match.ts:93`）；现状 `scoreMatch` 的季集项 0.2 需 season 与 episode 同时命中（`:39-47`）；Q-7 A 的等价说明「标题 + 季集 = 1.2 / 1.5 = 0.8」（`index.md:174`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\match.test.ts -Pattern 'TC-MATCH-02' -SimpleMatch).Count`
  4. `(Select-String -Path .\test\match.test.ts -Pattern 'season' -SimpleMatch).Count`
- 预期：`judgeMatch({ title: '九门', year: null, season: 1, episode: 1 }, [{ id: 'ip-ep', title: '九门', year: null, season: 1, episode: 1 }])` → `matched`；`year` 有值但不相等时，只要季集对上仍需 `matched`（Q-7 是「或」关系）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 ≥ 1
  - 断言：季集相等 + 年份缺失 → `matched`；季集相等 + 年份不等（`2024` vs `2025`）→ 仍 `matched`（「或」关系，直引 `index.md:174`）
  - 断言：季集只对上季、集不同（`season: 1, episode: 1` vs `season: 1, episode: 2`）→ `pending`（进入 TC-MATCH-03/05 的失败面）
- 判据来源：直引（`index.md:174`「「`item.season/episode` 与 `candidate.season/episode` 均非空且分别相等」→ `matched`」）
- 给开发的建议：条件写成 `(yearEqual) || (seasonEqual && episodeEqual)`，两个括号各自都先判 `!= null`；把「年份不等 + 季集相等 → matched」写成一条显式断言，防止开发误写成「年份不等就 pending」。

#### TC-MATCH-03 仅标题相同、年份缺失 / 不等且季集缺失 → `pending` 且原因「缺少可核对的年份或季集」（负例，突变）
- 覆盖：V-7 / R-32、R-33（负例｜B2｜直引）
- 前置：现状「只有标题命中 → 0.667 不达标 → pending，reason `置信度 0.667 低于门槛`」（`match.ts:70-72`；`match.test.ts:145-147`）；改后原因文案换成「缺少可核对的年份或季集」（`index.md:174`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\match.test.ts -Pattern '缺少可核对的年份或季集' -SimpleMatch).Count`
  4. `(Select-String -Path .\src\match\match.ts -Pattern '缺少可核对的年份或季集' -SimpleMatch).Count`
- 预期：`judgeMatch({ title: '没年份片' }, [{ id: 'y', title: '没年份片', year: null }])` → `{ status: 'pending', matchedIpId: null, reason: '缺少可核对的年份或季集' }`；年份不等（`2020` vs `2019`）且无季集 → 同；候选 year 与 item year 有一边为 `null` → 同。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1；步骤 4 ≥ 1
  - 断言：`verdict.status === 'pending'`、`verdict.matchedIpId === null`、`verdict.reason === '缺少可核对的年份或季集'`
  - 突变：把 `judgeMatch` 临时改回「标题唯一命中即 matched」（Q-7 方案 B，`index.md:23`）→ 本断言必红；还原后必绿
- 判据来源：直引（`index.md:23`、`:174`「否则 `pending`（「缺少可核对的年份或季集」）」）
- 给开发的建议：原因字符串提成常量并由测试用同一常量断言（避免文案改一字就红）；`match.test.ts` 里 `scoreMatch` / `meetsThreshold` / `CONFIDENCE_THRESHOLD_PCT` 的 import 与断言（`:5`、`:140-143`）整段删掉，改成三条布尔判定用例。

#### TC-MATCH-04 标题 0 命中 / 多命中的 `pending` 原因（负例）
- 覆盖：V-7 / R-33（负例｜B2｜直引）
- 前置：现状 `match.ts:63-68` 的两个分支与原因文案「没有标题命中」「标题命中 N 个」；`match.test.ts:92-129` 的 `P5 TC-B2-02` 已断言 0 命中与多命中保持 pending，但还带 `confidence` 断言（`:101`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\match.test.ts -Pattern '没有标题命中','标题命中' -SimpleMatch`
  4. `(Select-String -Path .\test\match.test.ts -Pattern '\.confidence').Count`
- 预期：0 命中 → `pending` +「没有标题命中」；2 个候选同名 → `pending` +「标题命中 2 个」；两者 `matchedIpId` 都是 `null`；`match.test.ts` 不再有 `.confidence` 断言。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 2；步骤 4 = `0`
  - 断言：多命中时 `reason` 含具体数量 `2`
  - 断言：`P5 TC-B2-02` 不再断言 `row.confidence`
- 判据来源：直引（`index.md:174`「标题归一后命中数 0 → `pending`（原因「没有标题命中」）；>1 → `pending`（「标题命中 N 个」）」）
- 给开发的建议：`matchPending` 落库后不再写 `confidence`（见 TC-SCHED-02），所以 `match.test.ts:101` 的 `noHit.confidence === null` 要改成断言 `crawl_result` 上没有该列（改为 `PRAGMA table_info` 断言或整句删）。

#### TC-MATCH-05 年份相等但季集不同 / 季集只有一边为 null 的边界（边界）
- 覆盖：V-7 / R-32（边界｜B2｜直引）
- 前置：Q-7 A 的等价推导：标题 + 年份 = 0.867 ≥ 0.8（`index.md:174`）；标题 + 季集 = 0.8；只对上一半（season 或 episode 之一）时原 0.2 不得分 → 旧口径是「不得分」，新口径必须仍是 `pending`。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\match.test.ts -Pattern 'TC-MATCH-05' -SimpleMatch).Count`
- 预期：四组边界：
  - 年份相等 + 季集不同 → `matched`（年份这一支成立）；
  - 年份为 null + `season` 相等但 `episode` 一侧为 null → `pending`（季集两支不齐）；
  - 年份为 null + `season` 相等 + `episode` 相等 → `matched`；
  - 标题归一后唯一的候选，但 `year: 0`（非空数）→ 按数值比较（`0` 与 `0` 相等 → `matched`；`0` 与 `2019` 不等 → 走季集支）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 ≥ 1
  - 四组边界各有断言（至少 4 个 `assert`）
  - 断言：`year: 0` 不被当成「空」（不能用 `if (!item.year)` 判断）——这是本 TC 的核心判别点
- 判据来源：直引（`index.md:174`「标题 + 年份=1.3/1.5≈0.867；标题+季集=1.2/1.5=0.8；仅标题=1.0/1.5≈0.667 不达标」的逐档等价）+ 派生（`year: 0` 桩值）
- 给开发的建议：判空统一用 `!= null`（TS 里 `null` 与 `undefined` 都算空），别用真值判断；`episode` 与 `season` 必须**同时**非空且相等，写成一个 `seasonEqual && episodeEqual` 且各自先 `!= null`；四种边界写进同一个 `test('TC-MATCH-05 …')` 或四个小 `test`，标题都含 `TC-MATCH-05`。

#### TC-RES-01 `GET /results` 的 VM 不再含 `confidence`；批量确认不再因旧低置信行 422（正例）
- 覆盖：V-7 / R-35（正例｜B2｜直引）
- 前置：现状 `ResultRow` 有 `confidence`（`results.ts:10`）、`toResultVM` 输出 `:68`、批量确认按 `meetsThreshold` 整批 422 `low_confidence`（`:163-174`）；`confirm.test.ts:78-112` 的 `P5 TC-B2-05` 断言 422 `low_confidence` 与「零写入」；**待改**：删字段与校验、改该用例为「不再 422」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/confirm.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\confirm.test.ts -Pattern 'TC-RES-01' -SimpleMatch).Count`
  4. `(Select-String -Path .\src\http\routes\results.ts -Pattern 'low_confidence' -SimpleMatch).Count`
  5. `(Select-String -Path .\src\http\routes\results.ts -Pattern 'confidence' -SimpleMatch).Count`
- 预期：`GET /results` 每项无 `confidence` 键；`POST /results/confirm` 对任意 `matched` / `pending` 行（即使它们的 `payload_json` 或旧库里有 `confidence`）都 200，不再返 422 `low_confidence`；`ids` 非空（400）、存在性（404）、已忽略（422 `bad_state`）、已确认幂等（200 `{ confirmed: 0 }`）四条仍保留。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`；步骤 3 ≥ 1
  - 步骤 4 = `0`；步骤 5 = `0`
  - 断言：`GET /results` 的 item `Object.keys` 不含 `confidence`；批量确认含原「低置信」夹具（`confidence: 0.79` 或不再有该列）的混合批返回 200 且 `{ confirmed: N }`
  - 断言：四条保留分支各有 1 条断言（400 / 404 / 422 `bad_state` / 幂等 200）
- 判据来源：直引（`index.md:175`；`index.md:111`「`POST /api/crawler/results/confirm` 不再返回 `low_confidence` 422」）
- 给开发的建议：`confirm.test.ts` 的 `seedResult` 签名（`:8-25`）带 `confidence`，要整段改成不含该列；`P5 TC-B2-05` 改名成 `TC-RES-01 batch no longer rejects low confidence`（或拆两条，标题都含 `TC-RES-01`）；`OVERWRITE_FIELDS`（`:20`）不动。

#### TC-RES-02 回退 low_confidence / 门槛 422 即判红（负例）
- 覆盖：V-7 / R-35（负例｜B2｜直引）
- 前置：`results.ts:2` 引了 `CONFIDENCE_THRESHOLD_PCT` 与 `meetsThreshold`（从 `match.ts` 导入），删 `match.ts` 的导出后此处必须同批删，否则 import 报错。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/confirm.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\src\http\routes\results.ts -Pattern 'meetsThreshold','CONFIDENCE_THRESHOLD_PCT' -SimpleMatch).Count`
  4. `(Select-String -Path .\test\confirm.test.ts -Pattern 'low confidence' -SimpleMatch).Count`
- 预期：`results.ts` 不再 import / 调用 `meetsThreshold` 与 `CONFIDENCE_THRESHOLD_PCT`；`confirm.test.ts` 不再有 `low confidence` 用例名。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 3 = `0`；步骤 4 = `0`
  - 负例面：若 `results.ts` 仍保留 `422 low_confidence` 分支或仍 `import { meetsThreshold } from '../../match/match.ts'` → 步骤 3 非 0 或运行时报「does not provide an export named」→ 判失败
- 判据来源：直引（`index.md:175`「删除 `low_confidence` 整批 422 校验与 `meetsThreshold` 引用」；`index.md:240` 的 0 命中判据）
- 给开发的建议：`results.ts` 的 import 行（`:2`）只保留 `parsePayload`；`confirm.test.ts` 里 `SeedOptions.confidence` 与 `seedResult` 的 SQL 同步删列（`:16`），否则 v3 库会报 `no column named confidence`（§6 P-7）。

#### TC-SCHED-01 scheduler 写结果行不再带 `confidence` 列，占位符数量不变（负例）
- 覆盖：V-7 / R-36（负例｜B2｜直引）
- 前置：现状 `scheduler.ts:52-57` 的 INSERT 带 `confidence` 与字面量 `NULL`（§0.1 第 35 条）；`crawl_result` 升级 v3 后无该列（V-8）；`match.test.ts:45`、`confirm.test.ts:16` 的 `seedResult` INSERT 也带该列。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/match.test.ts test/confirm.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\src\job\scheduler.ts -Pattern 'INSERT INTO crawl_result' -SimpleMatch`
  4. `(Select-String -Path .\test\match.test.ts,.\test\confirm.test.ts -Pattern 'INSERT INTO crawl_result[^)]*confidence').Count`
- 预期：`insertResult` 的 INSERT 是 `(id, job_id, source_url, payload_json, match_status, created_at)` 六列、`VALUES (?, ?, ?, ?, 'pending', ?)` 五参；任务跑到 `done` 时落 1 条结果行不报错；测试夹具的 `seedResult` 也不再提 `confidence`。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 3 输出 1 行且不含 `confidence`（读该行文本核验）
  - 步骤 4 = `0`（只扫夹具 INSERT 行是否仍写 `confidence`；测试里对字段缺失的断言文本不计入）
  - 断言：`runOneJob`（`match.test.ts:54`）跑完后 `crawl_result` 行数为 1 且 `match_status = 'matched'`
- 判据来源：直引（`index.md:176`「INSERT 去掉 `confidence` 列与对应的 `NULL` 字面量，占位符数量不变」）
- 给开发的建议：SQL 里占位符个数与参数顺序要对齐（去掉 `NULL` 后 `VALUES` 从 6 参降为 5 参、`run()` 传 4 个变量 + 1 个 `now`）；若忘了改，运行期会报 `table crawl_result has no column named confidence`（v3 库上），`node --test` 会红。

#### TC-SCHED-02 三文件源码 0 命中；`payload_json` 缺 `confidence` 时 `judgeMatch` 不崩（边界）
- 覆盖：V-7 / R-34、R-37（边界｜B2｜直引）
- 前置：`parsePayload` 只读 `title / year / season / episode`（`match.ts:76-89`），容错非法 JSON；`matchPending` 的 SELECT 与 UPDATE 均引用 `confidence`（`:115`、`:118`、`:123`）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `(Select-String -Path .\src\match\match.ts,.\src\http\routes\results.ts,.\src\job\scheduler.ts -Pattern 'confidence','置信度','low_confidence' -SimpleMatch).Count`
  3. `node --test test/match.test.ts; $LASTEXITCODE`
  4. `Select-String -Path .\src\match\match.ts -Pattern 'SELECT id, payload_json' -SimpleMatch`
  5. `Select-String -Path .\src\match\match.ts -Pattern 'UPDATE crawl_result SET match_status = ?, matched_ip_id = ?' -SimpleMatch`
- 预期：三文件对三个 pattern 的匹配数 = 0；`matchPending` 的 SELECT 只取 `id, payload_json`；UPDATE 只写 `match_status / matched_ip_id`；`payload_json` 是 `'{}'`、`'bad json'` 或含 `confidence: 0.5` 时 `judgeMatch` / `matchPending` 都不抛、不写该列。
- 判据：
  - 步骤 2 输出 = `0`（PRD V-7 原命令与期望）
  - 步骤 3 末值 = `0`
  - 步骤 4 命中 ≥ 1；步骤 5 命中 ≥ 1（两列三参）
  - 断言：`payload_json = 'bad json'` 行经 `matchPending` 后 `match_status` 仍 `pending`（`parsePayload` 回退 `{ title: '' }`，0 命中）
- 判据来源：直引（`index.md:240` 的 0 命中判据；`index.md:174` 的 SELECT / UPDATE 改法）
- 给开发的建议：`matchPending` 的 `verdict.confidence ?? row.confidence`（`:123`）整句删成 `update.run(verdict.status, verdict.matchedIpId, row.id)`；`matchStatus` 与 `matchedIpId` 两列的 UPDATE 参数顺序别写反。

### 2.8 V-8 明细（`crawler.db` 升 v3：TC-DB-01..TC-DB-06）

> 本批对象：`apps/pc/src/main/db/migrations/crawler.ts`（新增 v3 步骤、`target: 3`）、`apps/pc/src/main/db/migrate.ts`（`repairOptionalTables` 换 DDL）、新建 `apps/pc/test/crawler-db-v3.test.ts`、既有断言改 3。PRD V-8 机判命令（`index.md:241`）：`cd apps\pc; node --test test/crawler-db-v3.test.ts test/db-repair.test.ts test/db.test.ts` → `# fail 0`；`cd apps\crawler; node --test test/db.test.ts` → `# fail 0`。
> 现状：迁移链 `target: 2`（`migrations/crawler.ts:37`）、`crawler.db` 空库与升级用例断言 `user_version = 2`（`crawler/test/db.test.ts:42`、`:106`、`:110`、`:115`；`pc/test/db-repair.test.ts:63`）、`repairOptionalTables` 引用含 `confidence` 的 `CRAWLER_V2`（`migrate.ts:37`）。

#### TC-DB-01 v2 实库升级到 v3：`crawl_result` 无 `confidence` 列且既有行保留（正例）
- 覆盖：V-8 / R-38、R-41（正例｜B2｜直引）
- 前置：迁移链 `target: 2`；`migrate.ts:97-113` 的 `version < chain.target` 分支会先 `backupDatabase(root, file, version)`（`:98`）再逐版本 exec；`migrate.ts:14`「`const BACKUP_KEEP = 3`」；`apps/pc/test/crawler-db-v3.test.ts` **待建**（§0.1 第 44 条）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-db-v3.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\crawler-db-v3.test.ts -Pattern 'TC-DB-01' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\db\migrations\crawler.ts -Pattern 'DROP COLUMN confidence' -SimpleMatch`
  5. `Select-String -Path .\src\main\db\migrations\crawler.ts -Pattern 'target: 3' -SimpleMatch`
- 预期：造一个真实 v2 库（用 `CRAWLER_V2` 建表、`PRAGMA user_version = 2`，插 2 行 `crawl_result` 带 `confidence` 值、1 行 `crawl_job`）；`ensureDatabases(root)` 后：`PRAGMA user_version = 3`；`PRAGMA table_info(crawl_result)` 无 `confidence` 列；2 行 `crawl_result` 的 `id / job_id / source_url / payload_json / match_status / created_at` 逐列保留；1 行 `crawl_job` 保留；`backup/` 下生成 `crawler.db-v2-*.db` 1 份。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`；步骤 3 ≥ 1
  - 步骤 4 命中 ≥ 1；步骤 5 命中 = 1
  - 断言：列名集合不含 `confidence`；行数 = 2；逐列值相等
  - 断言：备份文件存在且其 `crawl_result` 仍有 `confidence` 列（备份是升级前快照）
- 判据来源：直引（`index.md:241`「旧 v2 实库升级到 v3 后 `crawl_result` 无 `confidence` 列且既有行保留」；`index.md:177` 的 v3 DDL 写法）
- 给开发的建议：v3 步骤写成 `ALTER TABLE crawl_result DROP COLUMN confidence`（PRD 指定写法）；先查 `PRAGMA table_info(crawl_result)` 再 DDL（见 TC-DB-03）；测试造 v2 库别引用 `CRAWLER_V2` 常量——用字面 SQL 复制一份 v2 建表语句，否则「生产代码改了、测试跟着改」会让升级用例自欺；`db-repair.test.ts` 同根。

#### TC-DB-02 空库直接建出 v3（正例）
- 覆盖：V-8 / R-38（正例｜B2｜直引）
- 前置：`migrate.ts:77`「`const isNew = !existsSync(path)`」→ 新库也会跑 `chain.steps[1]` 与逐版本迁移（`:88-109`）；因此新库走 `1 → 2 → 3` 三步；v3 的 `DROP COLUMN` 在刚建好的表上执行必须成功（`crawler.ts:18` 的 `confidence REAL` 在，列存在）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-db-v3.test.ts; $LASTEXITCODE`
  3. `cd d:\Seed\video-keeper\apps\crawler; node --test test/db.test.ts; $LASTEXITCODE`
- 预期：`mkdtempSync` 空目录调 `ensureDatabases` 后 `user_version = 3`、`crawl_result` 无 `confidence`、六张业务表与四条索引仍在（`crawler/test/db.test.ts:9-10` 的 `SIX_TABLES` / `FOUR_INDEXES` 不变）；新库不产生 `backup/` 文件（`isNew` 时不备份）。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 末值 = `0`，输出含 `# fail 0`
  - 断言：新库 `user_version === 3`、六表齐、`confidence` 列不存在
  - 断言：新库 `backup/` 目录不存在或为空
- 判据来源：直引（`index.md:241`「新库直接 v3」；`index.md:177` 的迁移链改法）
- 给开发的建议：`apps/crawler/test/db.test.ts` 四处 `user_version` 断言改 `3`（`:42`、`:106`、`:110`、`:115`）；`SIX_TABLES` 与 `FOUR_INDEXES` 不变；在 `db.test.ts:45` 的「列名 / 状态值域」用例里加一条 `assert.ok(!cols('crawl_result').includes('confidence'))`。

#### TC-DB-03 v2 但缺 `crawl_*` 表的老库升级不抛错，并补齐表且补出的表无 `confidence`（负例，突变）
- 覆盖：V-8 / R-39（负例｜B2｜直引）
- 前置：现状 `db-repair.test.ts:43-66` 的 `TC-B3-19` 造「只有 `accounts` / `meta` 两张表 + `user_version = 2`」的库；`migrate.ts:116` 在迁移后调 `repairOptionalTables`；v3 步骤若不先查表就 `ALTER TABLE` 会抛 `no such table: crawl_result`（PRD §3.3 明写「不能让它抛 `no such table`」）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/db-repair.test.ts; $LASTEXITCODE`
  3. `node --test test/crawler-db-v3.test.ts; $LASTEXITCODE`
  4. `(Select-String -Path .\test\db-repair.test.ts -Pattern 'TC-DB-03|TC-B3-19').Count`
- 预期：`ensureDatabases(root)` 不抛错；`user_version = 3`；六张业务表齐全（`crawl_result` 等）；`crawl_result` 无 `confidence` 列；原 `accounts` / `meta` 两表及其行保留。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`；步骤 3 末值 = `0`
  - 步骤 4 ≥ 1
  - 断言：`assert.doesNotThrow(() => ensureDatabases(root))`（或依赖 exit 0）
  - 断言：补出的 `crawl_result` 列集合不含 `confidence`
  - 突变：把 v3 步骤改成不带 `PRAGMA table_info` 预检的裸 `ALTER TABLE crawl_result DROP COLUMN confidence` → 步骤 2 必红（`no such table: crawl_result` 被 `migrate.ts:118` 包成「迁移失败」抛出）；还原后必绿
- 判据来源：直引（`index.md:177`「v3 步骤先查 `PRAGMA table_info(crawl_result)`，表不存在或列不存在时跳过 DDL（兼容 `db-repair.test.ts` TC-B3-19 那种「version=2 但没有 crawl_* 表」的库，不能让它抛 `no such table`）」；`index.md:241`）
- 给开发的建议：按 spec §1 P-8 / §3.2 已定稿方案：`MigrationChain.steps` 放宽为 `Record<number, string | ((db: DatabaseSync) => void)>`，v3 步骤写成函数 `CRAWLER_V3_STEP(db)`（先 `PRAGMA table_info(crawl_result)` 守卫再 `ALTER TABLE crawl_result DROP COLUMN confidence`），`migrate.ts` 按 `typeof step === 'function'` 分支调用（`:88` 的 `steps[1]` 也同步收窄）。

#### TC-DB-04 `repairOptionalTables` 不再把 `confidence` 列补回（负例）
- 覆盖：V-8 / R-40（负例｜B2｜直引）
- 前置：现状 `migrate.ts:36-38`「`OPTIONAL_TABLES['crawler.db'] = [{ table: 'crawl_job', ddl: CRAWLER_V2 }]`」——`CRAWLER_V2` 含 `confidence REAL`（`migrations/crawler.ts:18`）；`repairOptionalTables` 只在 `crawl_job` 表不存在时才 `db.exec(ddl)`（`migrate.ts:42-46`），但 DDL 是整段六表，会把 `crawl_result` 一并建出。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/db-repair.test.ts test/crawler-db-v3.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\src\main\db\migrate.ts -Pattern 'CRAWLER_V2' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\db\migrations\crawler.ts -Pattern 'CRAWLER_V3' -SimpleMatch`
- 预期：`migrate.ts` 不再把 `CRAWLER_V2` 用作补表 DDL（改为不含 `confidence` 的 v3 形态，如 `CRAWLER_V3`）；TC-DB-03 的缺表老库补表后 `crawl_result` 无 `confidence`；`migrations/crawler.ts` 仍保留 `CRAWLER_V2` 常量供迁移步骤 2 使用（PRD 要求保留）。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`
  - 步骤 3 = `0`（`migrate.ts` 里不再出现 `CRAWLER_V2`）；步骤 4 命中 ≥ 1
  - 断言：`OPTIONAL_TABLES['crawler.db'][0].ddl` 的文本不含 `confidence`
  - 负例面：若把 `OPTIONAL_TABLES` 改成引用 `CRAWLER_V3` 但 `CRAWLER_V3` 仍带 `confidence` 列 → 步骤 2 的「补出的表无 `confidence`」断言必红
- 判据来源：直引（`index.md:177`「`repairOptionalTables`（`:37` 现引用含 `confidence` 的 `CRAWLER_V2`）改引不含该列的 v3 形态建表 DDL（如 `CRAWLER_V3`），避免修复在 v3 后把列补回」）
- 给开发的建议：`CRAWLER_V3` 就是 `CRAWLER_V2` 去掉 `confidence REAL,` 那一段的新常量；`migrations/crawler.ts` 的 `CRAWLER_CHAIN.steps` 里 `2: CRAWLER_V2` 与 `3:` 的 v3 步骤都保留；`migrate.ts:6` 的 import 从 `CRAWLER_V2` 改 `CRAWLER_V3`。

#### TC-DB-05 幂等打开不跳版本、备份只留 3 份、既有断言改 3（边界）
- 覆盖：V-8 / R-38、R-41（边界｜B2｜派生）
- 前置：`migrate.ts:13-14`「`BACKUP_DIR = 'backup'`、`BACKUP_KEEP = 3`」；`migrate.ts:60-65` 清理旧备份按文件名排序 `slice(0, len - 3)`；`crawler/test/db.test.ts:91-115` 的 `P5 TC-B0-03` 断言二次打开不跳版本、删库可重建；`db-repair.test.ts:63` 断言「补表不跳版本」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test test/db.test.ts; $LASTEXITCODE`
  3. `cd d:\Seed\video-keeper\apps\pc; node --test test/db.test.ts test/db-repair.test.ts; $LASTEXITCODE`
  4. `(Select-String -Path .\test\db-repair.test.ts -Pattern 'equal\(version, 3').Count`
  5. `(Select-String -Path ..\crawler\test\db.test.ts -Pattern 'userVersion\(root\), 3').Count`
- 预期：v2 库升级后二次 `ensureDatabases` 不再生成第二份备份（`version === target` 时跳过 `backupDatabase`）；多次升级（构造 4 次 v2 → v3 场景）后 `backup/` 里 `crawler.db-v2-*` 最多 3 份；`db.test.ts` 四处与 `db-repair.test.ts:63` 的断言都是 `3`。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 末值 = `0`
  - 步骤 4 ≥ 1；步骤 5 ≥ 4（`:42`、`:106`、`:110`、`:115` 四处）
  - 断言：升级完成后 `readdirSync(backup).filter(f => f.startsWith('crawler.db-')).length <= 3`
  - 断言：二次打开后 `user_version` 仍 `3`、备份数量不增
- 判据来源：派生（PRD 未写备份次数；按 `migrate.ts:14`、`:63`、`:98` 的既有契约）
- 给开发的建议：升级 v2→v3 会把 `crawler.db-v2-<时间戳>.db` 写进 `backup/`，文件名前缀仍是 `crawler.db-v2-`，与回滚约定一致（`index.md:206` 回滚用 `backup/crawler.db-v2-*.db` 覆盖）；`db-repair.test.ts:63` 的文案「补表不跳版本」保留但数字改 `3`。

#### TC-DB-06 库版本高于 target 拒绝打开；v3 库再打开不动；v1 老库升到 v3（边界）
- 覆盖：V-8 / R-38（边界｜B2｜派生）
- 前置：`migrate.ts:94-96`「`if (version > chain.target) throw new Error(\`库版本 ${version} 高于程序支持的 ${chain.target}，请升级程序\`)`」；`crawler/test/db.test.ts:91-97` 造 v1 老库（只有 `meta` 表 + `PRAGMA user_version = 1`）后升级。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-db-v3.test.ts; $LASTEXITCODE`
  3. `cd d:\Seed\video-keeper\apps\crawler; node --test test/db.test.ts; $LASTEXITCODE`
  4. `Select-String -Path ..\pc\src\main\db\migrate.ts -Pattern '高于程序支持的' -SimpleMatch`
- 预期：`user_version = 4` 的 `crawler.db` → `ensureDatabases` 抛错且错误信息含「请升级程序」、库不被改坏（版本仍 4）；`user_version = 3` 的库再次打开 → 不动（无 DDL、无备份）；v1 老库（只有 `meta` 表）→ 升到 `3`，`meta` 行保留，六表齐全且 `crawl_result` 无 `confidence`。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 末值 = `0`（v1 老库用例 `P5 TC-B0-03` 通过）
  - 步骤 4 命中 ≥ 1
  - 断言：版本 4 库 `assert.throws(/请升级程序/)` 且版本仍 4
  - 断言：v1 老库升级后 `user_version === 3`、`meta` 的 `schemaVersion` 行仍在（对应 `db.test.ts:101-102`）
- 判据来源：派生（按 `migrate.ts:94-96` 的版本保护 + `crawler/test/db.test.ts:91-115` 的 v1 升级先例）
- 给开发的建议：`target` 改 3 后，回滚到旧版程序打开 v3 库会触发「库版本 3 高于程序支持的 2，请升级程序」，这就是 PRD §6 风险「用户降级程序遇到 v3 库」的兜底（`index.md:255`）；降级前必须按回滚说明用 `backup/crawler.db-v2-*.db` 覆盖（`migrate.ts:14` 只留 3 份，别在升级前手动清空 `backup/`）。

---

### 2.9 V-9 明细（PC 转发与合并去置信度：TC-PC-01..TC-PC-05）

> 本批对象：`apps/pc/src/main/server/routes/crawler.ts`（`SidecarResultRow` 与转发映射）、`apps/pc/src/main/library/merge.ts`；测试 `apps/pc/test/{routes,crawler-confirm,crawler-merge}.test.ts`。PRD V-9 机判命令（`index.md:242`）：`(Select-String -Path apps\pc\src\main\server\routes\crawler.ts,apps\pc\src\main\library\merge.ts -Pattern 'confidence','isLowConfidence' -SimpleMatch).Count` → `0`；`cd apps\pc; node --test test/routes.test.ts test/crawler-confirm.test.ts test/crawler-merge.test.ts` → `# fail 0`。
> 由 Q-8 裁 A（`index.md:24`、`:178`）：`conflicts` 只由字段差异（如导演列表不同）触发；目标缺失与分片失败使整批失败 `{ ok:false, reason, reverted }`，不进 `conflicts`；确认仍覆盖 `title / year`、非空扩展字段写入。

#### TC-PC-01 转发映射不带 `confidence`；合并仍写 `title / year` 与扩展字段（正例）
- 覆盖：V-9 / R-42、R-43（正例｜B2｜直引）
- 前置：`routes/crawler.ts:51` 的 `confidence?: number | null` 与 `:259` 的转发字段（§0.1 第 41 条）；`merge.ts:21-39` 的 `MergeItem` 带 `confidence`（`:37`）、`isLowConfidence`（`:88-90`）、`:134` 的基线分支；合并主逻辑（`:122-279`）与覆盖语义（`UPDATE title/year` + `COALESCE` 扩展列）在 `crawler-merge.test.ts:62`、`:196` 有既有断言。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-confirm.test.ts test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-PC-01' -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\server\routes\crawler.ts -Pattern 'SidecarResultRow' -SimpleMatch`
  5. `Select-String -Path .\src\main\server\routes\crawler.ts -Pattern 'row.sourceUrl' -SimpleMatch`
- 预期：`SidecarResultRow` 无 `confidence` 键；`/api/crawler/merge` 从 sidecar 取结果后映射成 `MergeItem` 时字段集为 `resultId / matchStatus / ipId / title / year / season / episode / overview / airDate / foreignName / poster / directors / cast / tags / sourceUrl`（无 `confidence`）；合并后 `library_ip` 的 `title / year` 被改、`overview / air_date / foreign_name` 非空写入、`mergeOverride:<ipId>` 落库、`dataVersion` +1。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`；步骤 3 ≥ 1
  - 步骤 4 命中 ≥ 1 且其后的接口块无 `confidence` 行（读原文核）
  - 步骤 5 命中 ≥ 1（转发映射仍在 `row.sourceUrl` 之后结束）
  - 断言：既有 `P5 TC-B2-08b`（`crawler-merge.test.ts:62`）与 `TC-030`（`:196`）仍绿——它们夹具里的 `confidence: 0.9` 要同步删掉
- 判据来源：直引（`index.md:242`；`index.md:178`；`index.md:24`）
- 给开发的建议：`routes/crawler.ts:242-261` 的映射是逐字段 `...(row.x !== undefined ? { x: row.x } : {})`，删 `confidence` 那行即可；`crawler-merge.test.ts` 里 `confidence: 0.9 / 0.95` 的夹具字段一并删，否则 TS 类型检查会报「`confidence` 不存在于 `MergeItem`」。

#### TC-PC-02 两文件残留 `confidence` / `isLowConfidence` 即判红（负例，突变）
- 覆盖：V-9 / R-42、R-43（负例｜B2｜直引）
- 前置：现状两文件对这两个 pattern 的匹配数 > 0（§0.1 第 41 条：`crawler.ts:51`、`:259`；`merge.ts:37`、`:88`、`:89`、`:134`）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `(Select-String -Path apps\pc\src\main\server\routes\crawler.ts,apps\pc\src\main\library\merge.ts -Pattern 'confidence','isLowConfidence' -SimpleMatch).Count`
  3. `(Select-String -Path apps\pc\src\main\library\merge.ts -Pattern 'isLowConfidence' -SimpleMatch).Count`
  4. `cd d:\Seed\video-keeper\apps\pc; node --test test/routes.test.ts test/crawler-confirm.test.ts test/crawler-merge.test.ts; $LASTEXITCODE`
- 预期：步骤 2 输出 `0`；步骤 3 输出 `0`；步骤 4 exit 0。
- 判据：
  - 步骤 2 输出 = `0`（PRD V-9 原命令与期望）
  - 步骤 3 输出 = `0`（派生：函数名不能残留）
  - 步骤 4 末值 = `0`
  - 突变：把 `isLowConfidence` 的分支加回 `merge.ts`（或 `SidecarResultRow` 加回 `confidence`）→ 步骤 2 非 0 必红；还原后必绿
- 判据来源：直引（`index.md:242` 的机判命令与 `→ 0`）
- 给开发的建议：两个文件连注释都别写「低置信 / confidence」（`merge.ts:55` 的注释「低置信 / 冲突未自动覆盖的 resultId」也要改成「冲突未自动覆盖的 resultId」），`Select-String` 会扫注释。

#### TC-PC-03 字段差异才进 `conflicts`；目标缺失 / 分片失败整批 `ok:false` + `reverted` 且无 `conflicts`（负例）
- 覆盖：V-9 / R-43、R-44（负例｜B2｜直引）
- 前置：`merge.ts:198-215` 的导演列表差异写 `mergeConflict:<ipId>` 并 `conflicts.push(item.resultId)`；`merge.ts:185` 目标缺失抛 `MergeError('target_missing')`；`merge.ts:273-278` 捕获后 `ROLLBACK` 并返回 `{ ok:false, reason, reverted }`（无 `conflicts` 键）；`crawler-confirm.test.ts:50-62` 的 `P5.1 TC-B3-04 merge target missing reverts` 已断言 `reverted` 与版本不动；`crawler-merge.test.ts:254` 的 `TC-029` 现断言「低置信不覆盖 + conflicts」，**待改**为「导演列表差异触发 conflicts」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-confirm.test.ts test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-PC-03' -SimpleMatch).Count`
  4. `(Select-String -Path .\test\crawler-merge.test.ts -Pattern 'TC-029' -SimpleMatch).Count`
  5. `Select-String -Path .\src\main\library\merge.ts -Pattern 'progress' -SimpleMatch`
- 预期：① 同一 `ipId` 第二次合并的导演列表与库内不同 → `outcome.ok === true`、`outcome.conflicts` 含该 `resultId`、`mergeConflict:<ipId>` 落 `library_meta`、旧导演行仍保留（不删）；② 目标 IP 不存在 → `outcome.ok === false`、`outcome.reverted` 含全部结果 id、**不含** `conflicts` 键、`dataVersion` 不前移；③ 分片写抛错（注入 `write`）→ 同样 `ok:false` + `reverted` + 无 `conflicts` + `ROLLBACK`。
- 判据：
  - 步骤 2 末值 = `0`，输出含 `# fail 0`；步骤 3 ≥ 1
  - 断言：成功分支 `Array.isArray(outcome.conflicts)` 且含 `'r-src-b'`；失败分支 `!('conflicts' in outcome)`（或 `outcome.conflicts === undefined`）
  - 断言：目标缺失 / 分片失败两种情况的 `reverted` 都是全部 id（`assert.deepEqual(reverted, [...])`）
  - 断言：`mergeConflict:<ipId>` 的 JSON 含 `field: 'directors'`
- 判据来源：直引（`index.md:24`「`conflicts` 只由字段差异（如导演列表不同）触发；目标缺失与分片失败使整批失败（`ok:false` + `reverted`），不进 `conflicts`」；`index.md:178`）
- 给开发的建议：`TC-029`（`crawler-merge.test.ts:254`）整条改写成「director diff triggers conflict」（夹具删 `confidence: 0.5`，断言 `applied === 1` 而不是 `0`、`conflicts` 仍有 `r-1`）；`MergeSuccess.conflicts` 的 `@param` 注释同步改；`TC-034`（`:374`）的「source2 keeps old and conflict recorded」已覆盖导演差异，可复用其夹具。

#### TC-PC-04 原「低置信」数值不再影响合并：`confidence: 0.5` 照常写入（边界）
- 覆盖：V-9 / R-43（边界｜B2｜派生）
- 前置：Q-8 A 删掉了以数值判冲突的逻辑（`index.md:24`）；`merge.ts:131-139`「若 `applicable` 为空则直接返回 `ok:true`」的分支改后不再存在；`crawler-merge.test.ts:254-270` 的旧用例断言 `applied === 0` /「低置信不写」。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `(Select-String -Path .\test\crawler-merge.test.ts -Pattern "confidence" -SimpleMatch).Count`
  4. `Select-String -Path .\src\main\library\merge.ts -Pattern 'applicable' -SimpleMatch`
- 预期：合并一条 `matchStatus: 'confirmed'`、`ipId` 存在的项（其 `overview` 与库内不同）→ `outcome.ok === true`、`outcome.applied === 1`、`overview` 被写成新值、`dataVersion` +1；未确认（`pending` / `matched` / `rejected`）仍不进合并（`P5 TC-B2-10`，`crawler-merge.test.ts:132`）；`crawler-merge.test.ts` 对 `confidence` 的命中 = 0。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 = `0`
  - 步骤 4 命中 ≥ 1（`applicable` 仍只按 `matchStatus === 'confirmed' && ipId` 过滤，不再按置信度）
  - 断言：原 `TC-029` 的「不覆盖」断言全部反转后通过（`applied === 1`、`overview` 变新值）
- 判据来源：派生（PRD 未给「旧低置信数值仍合并」的显式用例；按 Q-8 A「删除低置信分支」推）
- 给开发的建议：`merge.ts:131-139` 的 `conflicts` 初始化为 `const conflicts: string[] = []` 保留（导演差异要用），但 `applicable` 直接等于 `confirmed`，删掉 `isLowConfidence` 的过滤循环；`crawler-merge.test.ts` 里 `confidence` 字样（`:218`、`:261`、`:288`、`:320`、`:352`、`:386`、`:401`、`:434`、`:466`、`:511`）共 10 处夹具字段要全部删。

#### TC-PC-05 分片失败与目标缺失的 `reverted` 覆盖「全部 confirmed 项」而非只覆盖失败项（边界）
- 覆盖：V-9 / R-44（边界｜B2｜直引）
- 前置：`merge.ts:277`「`reverted: confirmed.map((item) => item.resultId)`」；`routes/crawler.ts:269-282` 在 `!outcome.ok` 时对每个 `reverted` 调 sidecar `/results/:id/revert` 并回 409 `{ ok:false, reason, reverted }`；`crawler-merge.test.ts:103` 的 `P5 TC-B2-09` 断言失败后 `reverted` 为 `['r-1']`。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc`
  2. `node --test test/crawler-confirm.test.ts test/crawler-merge.test.ts; $LASTEXITCODE`
  3. `Select-String -Path .\test\crawler-confirm.test.ts -Pattern 'reverted' -SimpleMatch`
  4. `Select-String -Path .\src\main\server\routes\crawler.ts -Pattern 'outcome.reverted' -SimpleMatch`
- 预期：一批两条 item（一条 `ipId` 存在、一条 `ipId` 缺失）→ 整批失败，`reverted` 长度为 2（两条都回退），`conflicts` 键不存在；`routes/crawler.ts` 对两个 id 都调 `/results/:id/revert`，HTTP 回 409 且 body 含 `reverted` 数组。
- 判据：
  - 步骤 2 末值 = `0`；步骤 3 命中 ≥ 1；步骤 4 命中 ≥ 1
  - 断言：混合批（1 好 1 坏）`outcome.reverted.length === 2`
  - 断言：路由层 `sidecar.request` 收到 2 次 `/results/<id>/revert`
- 判据来源：直引（`index.md:24`「目标缺失与分片失败使整批失败（`ok:false` + `reverted`）」；`merge.ts:277` 的现状实现）
- 给开发的建议：别把 `reverted` 改成只含失败那条（Q-8 A 是「整批失败」）；路由层（`routes/crawler.ts:269-282`）已经按 `reverted` 循环，无需改；测试里构造两条 item 时都用 `matchStatus: 'confirmed'`。

### 2.10 V-10 明细（B0 设计文档修订：TC-DOC-01..TC-DOC-05）

> 本批对象：`docs/prds/20261220220000_Begin` 的 6 个文件、`ui/pc/pages/settings/index.md`、`docs/prds/20261224080625-p5-crawler-subtitle/{index,spec}.md`。PRD V-10 机判命令（`index.md:243`）共 4 条，逐条原样引用；B0 批次出口（`index.md:204`）：「仓库内 `Test-Path` 与 `Select-String` 全过」。
> 现状：Begin 设计源仍有 2 处置信度门槛 / 三档色标（§0.1 第 48 条，均在 `ui/pc/pages/crawler/index.md`：`:65`、`:71`）；Begin 全库 `DeepSeek` 0 命中；P5 `index.md:3` 已有一行指向 ip-model-alignment 的「被本 PRD 修订」，`spec.md` 0 命中（§0.1 第 47 条）。

#### TC-DOC-01 PRD 存在且 Begin 6 文件对四个模式的匹配数为 0（正例）
- 覆盖：V-10 / R-45（正例｜B0｜直引）
- 前置：6 个文件现状都存在（本席 Glob 命中 `ui/pc/pages/crawler/index.md`、`ui/pc/pages/crawler/preview.html`、`servcies/pc/crawler/index.md`、`data-source.md`、`servcies/pc/library/index.md`、`ui/pc/index.html`）；**待改**：删改置信度条款（`index.md:204` 的清单）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Test-Path docs\prds\20261225105556-pc-settings-center-and-pending-cleanup\index.md`
  3. `(Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\crawler\index.md,docs\prds\20261220220000_Begin\ui\pc\pages\crawler\preview.html,docs\prds\20261220220000_Begin\servcies\pc\crawler\index.md,docs\prds\20261220220000_Begin\data-source.md,docs\prds\20261220220000_Begin\servcies\pc\library\index.md,docs\prds\20261220220000_Begin\ui\pc\index.html -Pattern '置信度 ≥ 80','三档色标','confidence REAL','low_confidence' -SimpleMatch).Count`
  4. `Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\crawler\index.md -Pattern '置信度' -SimpleMatch`
  5. `Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\crawler\preview.html -Pattern '置信度' -SimpleMatch`
- 预期：PRD 存在；步骤 3 输出 `0`；`ui/pc/pages/crawler/index.md` 的 `:65` 与 `:71` 两行被删或改写（`置信度` 字样也应尽量消失）。
- 判据：
  - 步骤 2 = `True`（PRD V-10 原命令）
  - 步骤 3 输出 = `0`（PRD V-10 原命令；B0 现状为 2）
  - 步骤 4 / 步骤 5 输出为空（派生：4 个 pattern 之外的「置信度」残留也要清；若设计文档需保留「不展示置信度」之类的说明句，则步骤 4/5 允许命中但须人工确认其为否定语境）
- 判据来源：直引（`index.md:243` 的前两条命令与期望）
- 给开发的建议：`ui/pc/pages/crawler/index.md:65` 整行删除、`:71` 改成「**批量确认**：只取决于选中项数量与状态」（`index.md:110`）；`preview.html` 的置信度列节点一并删；`ui/pc/index.html` 若只是导航壳层不含该词则不用动，`data-source.md:26` 的「综合分 < 0.8 为低置信」也要删。

#### TC-DOC-02 Begin 设置页设计补入 DeepSeek 组并标注「本轮只落三组」（正例）
- 覆盖：V-10 / R-46（正例｜B0｜直引）
- 前置：现状 `ui/pc/pages/settings/index.md:3` 写「PC 的**规则面板**：资源目录、网络与端口、同步策略、抓取与字幕、通知、账号与安全、关于」（七组、无 DeepSeek）；Begin 全库 Grep `DeepSeek` → 0 命中（§0.1 第 48 条）；B0 需「补 DeepSeek 组与「本轮只落三组」说明」（`index.md:204`）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `(Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\settings\index.md -Pattern 'DeepSeek' -SimpleMatch).Count`
  3. `Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\settings\index.md -Pattern '三组|本轮'`
  4. `Select-String -Path docs\prds\20261220220000_Begin\ui\pc\pages\settings\index.md -Pattern 'deepseek.json|~/.Keeper'`
- 预期：设置页设计出现 DeepSeek 组（含四项：API Key 已配置 / 未配置、Model 默认 `deepseek-flash`、Base URL 默认 `https://api.deepseek.com`、测试连通）；同时标注「本轮只落三组（资源目录 / 抓取与字幕 / DeepSeek），其余五组留 P7」；不删既有七组章节（保留给 P7）。
- 判据：
  - 步骤 2 ≥ 1（PRD V-10 原命令与期望）
  - 步骤 3 ≥ 1（「本轮三组」说明存在）
  - 步骤 4 ≥ 1（写了存放位置 `~/.Keeper/deepseek.json`）
  - 断言：原有的七组章节标题仍在（`grep '## '` 行长数不减少，派生）
- 判据来源：直引（`index.md:243` 第三条命令；`index.md:204`、`index.md:18` Q-2）
- 给开发的建议：在 `settings/index.md` 的 §二 布局代码块里加一个「DeepSeek」分组行，在 §六 之后新增一节「抓取与字幕 · DeepSeek（本轮新增）」，并在 §一 的表格后写一行「本轮只落三组，其余五组见 ... 留 P7」；`## 七、通知` 等原有章节不要重排编号，避免引用锚失效。

#### TC-DOC-03 P5 `index.md` 与 `spec.md` 各含一条指向本 PRD 的「被本 PRD 修订」行（负例）
- 覆盖：V-10 / R-47（负例｜B0｜直引 + 派生）
- 前置：现状 `p5/index.md:3` 已有一行指向 `20261225094535-ip-model-alignment`；`p5/spec.md` 无指向行（§0.1 第 47 条）；PRD 要求「历史 P5 `index.md` 与 `spec.md` 头部加「被本 PRD 修订」指向」（`index.md:204`）；V-10 判据是「两文件合计 `被本 PRD 修订` 命中 ≥ 2」（`index.md:243`）——**该判据可被一份文件写两行满足**（§6 P-3），故本 TC 强化为「每文件各 ≥ 1 且都含本 PRD 目录名」。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `(Select-String -Path docs\prds\20261224080625-p5-crawler-subtitle\index.md,docs\prds\20261224080625-p5-crawler-subtitle\spec.md -Pattern '被本 PRD 修订' -SimpleMatch).Count`
  3. `(Select-String -Path docs\prds\20261224080625-p5-crawler-subtitle\index.md -Pattern '20261225105556-pc-settings-center-and-pending-cleanup' -SimpleMatch).Count`
  4. `(Select-String -Path docs\prds\20261224080625-p5-crawler-subtitle\spec.md -Pattern '20261225105556-pc-settings-center-and-pending-cleanup' -SimpleMatch).Count`
  5. `(Select-String -Path docs\prds\20261224080625-p5-crawler-subtitle\index.md -Pattern '20261225094535-ip-model-alignment' -SimpleMatch).Count`
- 预期：两文件合计 ≥ 2；`index.md` 至少一行、`spec.md` 至少一行都提到本 PRD 目录名；`index.md:3` 原指向 ip-model-alignment 那行保留（它仍指向上一份 PRD）。
- 判据：
  - 步骤 2 ≥ 2（PRD V-10 原命令与期望）
  - 步骤 3 ≥ 1 且步骤 4 ≥ 1（派生强化：**每个文件各至少一条**）
  - 步骤 5 ≥ 1（原有指向行不被覆盖删掉）
  - 负例面：只在 `index.md` 写两行、`spec.md` 不动 → 步骤 2 满足但步骤 4 = 0 → 判失败
- 判据来源：直引（`index.md:243` 第四条命令；`index.md:204`）+ 派生（每文件各 ≥ 1）
- 给开发的建议：在两份文件头部各加一行引用块：`> **被本 PRD 修订**：\`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md\`（Q-6 / Q-7 / Q-8 采用 A；本文件正文不改写，仅增本指向）`；`spec.md` 放第 3 行之前（元信息块内），与 P5 自己的修订指向先例一致。

#### TC-DOC-04 历史 PRD 只增指向不改正文（边界｜含人工）
- 覆盖：V-10 / R-47（边界｜B0｜派生）
- 前置：上一份 PRD 的同类口径「历史 PRD 正文不改写，只加「被本 PRD 修订」指向」（`docs/prds/20261225094535-ip-model-alignment/index.md:17`）；`spec.md:68` 的 S-2 也写「只增不删正文」；本 PRD §4 B0 出口只要求 `Test-Path` 与 `Select-String` 全过，未给 diff 断言（派生补）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `git diff --numstat -- docs/prds/20261224080625-p5-crawler-subtitle/index.md docs/prds/20261224080625-p5-crawler-subtitle/spec.md`
  3. `git diff -- docs/prds/20261224080625-p5-crawler-subtitle/spec.md | Select-String '^-[^-]'`
  4. `git diff -- docs/prds/20261224080625-p5-crawler-subtitle/index.md | Select-String '^-[^-]'`
- 预期：两份文件各有新增行、删除行为 0；diff 里只有指向行（`index.md` 1 行、`spec.md` 1 行）。
- 判据：
  - 步骤 2 两行第 2 列（删除数）全为 `0`；新增数全 ≥ 1
  - 步骤 3 与步骤 4 命中 = `0`
  - 人工项：谁看 = testcase 编写人 + PRD 作者；看什么 = 若 B0 确实需要改历史正文（如 P5 Q-5 的置信度裁决），是否在交付说明里逐条列出被改行号；留什么证据 = 交付说明里的「被改行号清单」文本 + `git show --stat` 输出摘录
- 判据来源：派生（沿用 ip-model-alignment 的 TC-003 口径 `docs/prds/20261225094535-ip-model-alignment/testcase.md:259-271`）
- 给开发的建议：指向写在头部引用块、不插进正文表格；若为了「不留下自相矛盾」必须改 P5 正文（例如 Q-5 的「置信度刻度与门槛」），在 PRD 头部指向行里写清「本 PRD Q-6 覆盖 P5 Q-5」，正文不动。

#### TC-DOC-05 6 文件清单本身都存在；Begin 其余文件若仍留置信度只记录不判红（边界｜含人工）
- 覆盖：V-10 / R-45（边界｜B0｜派生）
- 前置：V-10 的 Select-String 只扫 6 个文件（`index.md:243`）；Begin 目录下还有 `types/pc/index.md:148-149`（`confidence?: number`）与 `types/pc/pages.md:186`（「页面不重算进度与置信度」）等被 §3.3 第 7 条点名要删改的文件（`index.md:180`），它们**不在** V-10 的 6 文件清单里。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `Test-Path docs\prds\20261220220000_Begin\ui\pc\pages\crawler\index.md,docs\prds\20261220220000_Begin\ui\pc\pages\crawler\preview.html,docs\prds\20261220220000_Begin\servcies\pc\crawler\index.md,docs\prds\20261220220000_Begin\data-source.md,docs\prds\20261220220000_Begin\servcies\pc\library\index.md,docs\prds\20261220220000_Begin\ui\pc\index.html`
  3. `(Select-String -Path docs\prds\20261220220000_Begin\types\pc\index.md -Pattern 'confidence' -SimpleMatch).Count`
  4. `(Select-String -Path docs\prds\20261220220000_Begin\types\pc\pages.md -Pattern '置信度' -SimpleMatch).Count`
  5. `(Get-ChildItem -Path docs\prds\20261220220000_Begin -Include '*.md','*.html' -Recurse | Select-String -Pattern 'confidence','置信度','low_confidence' -SimpleMatch).Count`
- 预期：步骤 2 的 6 个路径全部 `True`（清单无错别字）；步骤 3 与步骤 4 在 B0 完成后为 `0`（`types/pc/index.md:148-149` 的 `confidence?: number` 与 `types/pc/pages.md:186` 的「置信度」已按 §3.3 第 7 条删改）；步骤 5 的全库命中数作为记录项（不判 0，可能仍有历史叙述性文字）。
- 判据：
  - 步骤 2 六个结果全为 `True`（派生：V-10 命令依赖这 6 个路径）
  - 步骤 3 = `0` 且步骤 4 = `0`（直引自 `index.md:180`「`types/pc/index.md:148-149` 删 `confidence`、`types/pc/pages.md:186` 改为「页面不重算进度」」；但**不在 V-10 判据里**，本席单列）
  - 步骤 5 只记录数字，不判红
  - 人工项：谁看 = PRD 作者；看什么 = 步骤 5 的剩余命中逐条确认是「叙述性 / 有意保留」还是「漏改」；留什么证据 = 步骤 5 输出粘贴 + 判定结论
- 判据来源：派生（把 §3.3 第 7 条的 `types` 两文件从 V-10 的 6 文件清单外单独补判）
- 给开发的建议：B0 一次改完 6 文件 + `types/pc/{index,pages}.md` 共 8 个文件，别只过 V-10 的 `Select-String`；改完跑步骤 5 记个数，数量若不为 0 在交付说明里写清楚剩下哪些文件、为什么留。

---

### 2.11 V-11 明细（全量门：TC-GATE-01..TC-GATE-04）

> 本批对象：仓库根 `pnpm check`（`tools/dev/src/check.mjs`）与既有测试回归。PRD V-11 机判命令（`index.md:244`）：`pnpm check` → exit 0，末行 `check 全部通过`。
> `check.mjs` 的步骤顺序（`check.mjs:10-16`）：`typecheck` → `gen-dirty`（跳过条件：生成物未纳入版本控制）→ `gen` → `gen-diff` → `test`。

#### TC-GATE-01 全量门通过（正例）
- 覆盖：V-11 / R-48（正例｜B4｜直引）
- 前置：现状末行固定串在 `check.mjs:36`；`check` 脚本在根 `package.json:9`；B0..B4 全批完成。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm check; $LASTEXITCODE`
  3. `pnpm check | Select-Object -Last 1`
- 预期：exit 0；末行 `check 全部通过`。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 3 输出 = `check 全部通过`（PRD V-11 原命令与期望）
  - 全量门任一子步骤失败（含 `pnpm -r test` 里任一包失败）→ 判失败，须看 `[check] <name> 失败，退出码 N` 定位
- 判据来源：直引（`index.md:244`；`index.md:112`；`tools/dev/src/check.mjs:36`）
- 给开发的建议：提交前跑一次，别只看 `vitest run` 单文件（`check` 会跑 `pnpm -r test`，含 pc / crawler / android / pc-web 全部）；`gen-dirty` / `gen-diff` 若有生成物漂移会单独失败，与本次改动无关时也别绕过。

#### TC-GATE-02 typecheck 失败（如 `NAV_ICONS` 缺键 / `MergeItem` 残留字段）即判红（负例）
- 覆盖：V-11 / R-03、R-49（负例｜B4｜直引）
- 前置：`check.mjs:11` 第一步是 `pnpm -r typecheck`；`apps/pc/web/src/layouts/app-shell.tsx:9` 的 `Record<NavGroup, string>` 穷举；`apps/pc/src/main/library/merge.ts:21-39` 的 `MergeItem` 被 `routes/crawler.ts` 与测试夹具引用（删字段后旧夹具会报错）。
- 步骤：
  1. `cd d:\Seed\video-keeper`
  2. `pnpm -r typecheck; $LASTEXITCODE`
  3. `cd d:\Seed\video-keeper\apps\pc\web; pnpm typecheck; $LASTEXITCODE`
  4. `cd d:\Seed\video-keeper\apps\pc; pnpm typecheck; $LASTEXITCODE`
  5. `cd d:\Seed\video-keeper\apps\crawler; pnpm typecheck; $LASTEXITCODE`
- 预期：四个命令末值均为 `0`。
- 判据：
  - 步骤 2 末值 = `0`
  - 步骤 3 / 4 / 5 末值 = `0`
  - 负例面：`NAV_ICONS` 缺 `settings` 键（TC-SET-04 的突变）→ 步骤 3 非 0（TS2741）；`MergeItem` 删 `confidence` 后测试夹具仍传该字段 → 步骤 4 非 0；`MatchVerdict` 删 `confidence` 后 `match.test.ts` 仍断言 `.confidence` → 步骤 5 非 0
- 判据来源：直引（`index.md:131`「缺键会在 `pnpm -r typecheck` 报 TS2741」；`check.mjs:11`）
- 给开发的建议：删字段前先全局搜引用（`Get-ChildItem -Path apps -Include '*.ts','*.tsx' -Recurse | Select-String -Pattern 'confidence'`），把测试夹具一起改；`apps/pc/web` 的 typecheck 走 `max setup` 前置（`web/package.json:7`），第一次跑需要 node_modules 就绪。

#### TC-GATE-03 既有用例只（改名）不删：三个包 `node --test` / vitest 的用例总数不下降（边界｜含人工）
- 覆盖：V-11 / R-49（边界｜B4｜派生）
- 前置：本次要改 / 删的既有低置信用例：`apps/crawler/test/match.test.ts:132`（`P5 TC-B2-03`）、`confirm.test.ts:78`（`P5 TC-B2-05`）、`db.test.ts:42/106/110/115`（改数字）、`apps/pc/test/crawler-merge.test.ts:254`（`TC-029`）、`crawler-confirm.test.ts`（改断言）、`db-repair.test.ts:63`（改数字）、`apps/pc/web/src/pages/crawler/crawler.test.tsx:347`（改注释）、`routes-config.test.ts:19/38`（扩条数）。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\crawler`
  2. `node --test; $LASTEXITCODE`
  3. `cd d:\Seed\video-keeper\apps\pc; node --test "test/*.test.ts"; $LASTEXITCODE`
  4. `cd d:\Seed\video-keeper\apps\pc\web; pnpm exec vitest run; $LASTEXITCODE`
  5. `cd d:\Seed\video-keeper; git diff --stat -- apps/pc/test apps/crawler/test apps/pc/web/src`
  6. 人工：核对被删 / 改名的每条用例，确认是「因去置信度必须改」而不是「为让测试变绿而删」
- 预期：三个包测试全部 exit 0；`match.test.ts` / `confirm.test.ts` / `crawler-merge.test.ts` 的用例数不减少（改名的仍保留同等数量的 `test(` / `it(`）；`git diff --stat` 里测试文件的删除行主要是 `confidence` 相关断言与夹具字段。
- 判据：
  - 步骤 2 / 3 / 4 末值 = `0`
  - 断言：三个测试文件各自的 `test(` 计数 ≥ 改动前（不靠删用例让测试变绿）
  - 人工项：谁看 = 测试负责人；看什么 = 每条被删断言是否属于 PRD 明文的「删除项」（置信度列 / 阈值 / `low_confidence` 422 / `confidence` 列与字段）；留什么证据 = `git diff -- apps/crawler/test apps/pc/test apps/pc/web/src/pages/crawler/crawler.test.tsx` 输出 + 逐条「删的是置信度断言 / 补的是新断言」对照表
- 判据来源：派生（PRD 只说「测试同步改写」，未给「不得减少用例」的判据；本席按「改写 ≠ 删除」补）
- 给开发的建议：改名的既有用例保留原编号前缀（如 `P5 TC-B2-03` → `TC-MATCH-03（原 P5 TC-B2-03）`），便于回溯；`match.test.ts` 里 `scoreMatch` / `meetsThreshold` 的 import 删掉后别把整个用例块删掉，改成布尔判定断言（TC-MATCH-01..05 已经列了具体断言）。

#### TC-GATE-04 parity / e2e 冒烟不回归（边界｜派生）
- 覆盖：V-11 / R-49（边界｜B4｜派生）
- 前置：`apps/pc/web/package.json:13`「`"test:parity": "vitest run test/parity.test.tsx"`」；e2e 业务路由清单只列 5 条（`tests/e2e/routes.spec.ts:7`、`tests/e2e/installed.spec.ts:14`，§0.1 第 56 条）；PRD §4 B4 写「全量回归（pc-web 全量测试、parity、e2e smoke 如可跑、`pnpm check`）」（`index.md:208`）。PRD 未把 parity / e2e 写进 V-11 的机判命令，本 TC 按 §4 B4 出口「如可跑」派生。
- 步骤：
  1. `cd d:\Seed\video-keeper\apps\pc\web`
  2. `pnpm run test:parity; $LASTEXITCODE`
  3. `pnpm exec vitest run src/pages/crawler/crawler.test.tsx src/layouts/app-shell.test.tsx src/routes-config.test.ts src/pages/settings/settings.test.tsx; $LASTEXITCODE`
  4. `pnpm run e2e:smoke; $LASTEXITCODE`（若本机可跑；不可跑记「未跑」）
- 预期：parity exit 0 且输出 `missing=0`；四个测试文件一起跑 exit 0；`e2e:smoke` 若可跑 exit 0，若环境不可跑（缺 Playwright 浏览器 / Electron 打包失败）则记「未跑 + 原因」，不判失败但须在交付说明写明。
- 判据：
  - 步骤 2 末值 = `0`（输出含 `missing=0`）
  - 步骤 3 末值 = `0`
  - 步骤 4 末值 = `0` 或明确记录「未跑 + 原因」（PRD 原文「如可跑」）
  - 注：`e2e` 的 `BUSINESS` 清单不含 `#/settings`（`routes.spec.ts:7`），本 PRD 未要求把 `/settings` 加进 e2e；若 B3 顺手加了，须同步把 `#/settings` 写进 `BUSINESS` 并让冒烟过
- 判据来源：派生（`index.md:208` 的 B4 出口 + `web/package.json:13-16` 的脚本存在）
- 给开发的建议：`test:parity` 渲染 7 个既有页并逐行比对 `test/parity.json` 台账（`test/parity.test.tsx:29-37` 的 `PAGE_COUNTS` 共 7 页、合计 177 行，`:525-536` 断言 `ALL.length === 177`），设置页是新页、不进台账，不需要新增行；本席 Grep `置信度` / `confidence` 于 `apps/pc/web/test` → 0 命中，故删置信度列不影响 parity 台账；`crawler.bulk-confirm` 仍在 `INACTIVE_BY_DESIGN_CONTROL` 白名单（`test/parity.test.tsx:62`，依据「未选中待确认项时 hidden 且 disabled」），去掉置信度门槛后默认态仍 hidden + disabled，白名单理由仍成立；不要为了设置页去改 `PAGE_COUNTS`。

---

## 4 不测项（PRD §2 非目标与 §3 不采用方案，出现即越界用例）

| # | 不测项 | 依据锚 |
|---|---|---|
| 1 | Begin 设置页其余五组：网络与端口、同步策略、通知、账号与安全、关于、导出诊断 | `index.md:116`「不做 Begin 设置页其余五组（网络与端口、同步策略、通知、账号与安全、关于、导出诊断）」 |
| 2 | DeepSeek 接入抓取 / 匹配 / 合并 / PlayableIPInfo 生成链路 | `index.md:117`「不做 DeepSeek 的抓取 / 匹配 / 合并 / PlayableIPInfo 生成调用，只提供配置存储与连通测试」 |
| 3 | 引导 4 步结构、概览页目录引导逻辑、资源页 / 同步页的无目录提示文案 | `index.md:118`「不改引导流程的 4 步结构、不改概览页目录引导逻辑、不改资源页 / 同步页的无目录提示文案」 |
| 4 | Android 端设置、播放内核 / 转码 / 同步协议 / 安装分发 | `index.md:119`「不改 Android 端设置、不改播放内核 / 转码 / 同步协议 / 安装分发」 |
| 5 | 多语言译名与别名模型 | `index.md:120`「不做多语言译名与别名模型」 |
| 6 | 设置搜索（`Ctrl/Cmd + F` 聚焦搜索） | `index.md:121`「不做设置搜索（Begin 标注为可选、默认隐藏）」 |
| 7 | 重做抓取页布局 | `index.md:122`「不重做抓取页布局，仅删除置信度相关内容并调整相关文案列宽」 |
| 8 | 方案 B：把三组塞进概览页或抓取页抽屉 / 弹层 | `index.md:146`「**方案 B**：不新增路由，把三组塞进概览页或抓取页的抽屉 / 弹层…不采用」 |
| 9 | 方案 B：DeepSeek Key 复用 `~/.video-keeper/secrets.json` 的 `CrawlerSecrets` | `index.md:164`「**方案 B**：Key 复用 `~/.video-keeper/secrets.json` 的 `CrawlerSecrets`…不采用」 |
| 10 | 方案 C：Key 明文写 `~/.Keeper/deepseek.json` | `index.md:165`「**方案 C**：Key 明文写 `~/.Keeper/deepseek.json`…不采用」 |
| 11 | 方案 B：去置信度只藏页面、后端保留字段与门槛 | `index.md:182`「**方案 B**：页面删列但后端保留置信度、门槛与 DB 列，或者只不再展示…不采用」 |
| 12 | Q-7 方案 B（唯一标题命中即 `matched`）/ 方案 C（保留内部打分不展示不返回） | `index.md:23`「B（未采用）：唯一标题命中即 `matched`；C（未采用）：保留内部打分，仅不展示不返回」 |
| 13 | Q-8 方案 B（任意非空字段不同都进冲突且不覆盖） | `index.md:24`「B（未采用）：在 A 上再收紧为任意非空字段不同都进冲突且不覆盖」 |
| 14 | Q-9 方案 B（只保留设置页入口、删除抓取页旧入口） | `index.md:25`「B（未采用）：只保留设置页入口，删除抓取页旧入口」 |
| 15 | 改 `docs/prds/roadmap.md` 的 P7 行 | `index.md:204`「`docs/prds/roadmap.md` 本轮不改（P7 行由 P7 PRD 重排）」 |

---

## 5 覆盖核对

### 5.1 类型计数

| 项 | 数 | 算式 / 取数 |
|---|---|---|
| TC 总数 | 63 | `(Select-String -Path .\docs\prds\20261225105556-pc-settings-center-and-pending-cleanup\testcase.md -Pattern '^#### TC-').Count` |
| 正例 | 17 | V-1 1、V-2 2、V-3 1、V-4 2、V-5 1、V-6 1、V-7 3、V-8 2、V-9 1、V-10 2、V-11 1 |
| 负例 | 24 | V-1 2、V-2 2、V-3 2、V-4 2、V-5 4、V-6 2、V-7 4、V-8 2、V-9 2、V-10 1、V-11 1 |
| 边界 | 22 | V-1 2、V-2 2、V-3 2、V-4 2、V-5 2、V-6 2、V-7 2、V-8 2、V-9 2、V-10 2、V-11 2 |
| 负例 + 边界 | 46 | 24 + 22 = 46 ≥ 17（正例）✔ |
| R 总数 | 49 | `(Select-String -Path .\docs\prds\20261225105556-pc-settings-center-and-pending-cleanup\testcase.md -Pattern '^\| R-\d+ \|').Count` |
| V 行数 | 11 | 逐行对应 `index.md:234-244` 的 V-1..V-11 |
| 纯直引 / 直引 + 派生 / 纯派生 | 42 / 4 / 17 | 42 + 4 + 17 = 63；纯直引 = §2.0 里标「直引」或「直引（+ 突变）」的 42 条；直引 + 派生 = TC-SET-04、TC-SET-06、TC-DS-STORE-05、TC-DOC-03 共 4 条；纯派生 = 其余 17 条（TC-SET-05/07/10/11/12/15/16、TC-DS-TEST-07、TC-CF-04/05、TC-DB-05/06、TC-PC-04、TC-DOC-04/05、TC-GATE-03/04） |
| 人工判项 | 4 | TC-SET-14、TC-DOC-04、TC-DOC-05、TC-GATE-03（清单见 §5.3） |
| 突变用例 | 8 | TC-SET-01、TC-SET-02、TC-DS-STORE-02、TC-CF-01、TC-CF-02、TC-MATCH-03、TC-DB-03、TC-PC-02（逐条注入与期望见 §5.4） |

#### 逐 V 计数（负例 + 边界 ≥ 正例 逐 V 成立）

| V | 正例 | 负例 | 边界 | 负+边 | 是否 ≥ 正 | 所属 TC 数 |
|---|---|---|---|---|---|---|
| V-1 | 1 | 2 | 2 | 4 | ✔ | 5 |
| V-2 | 2 | 2 | 2 | 4 | ✔ | 6 |
| V-3 | 1 | 2 | 2 | 4 | ✔ | 5 |
| V-4 | 2 | 2 | 2 | 4 | ✔ | 6 |
| V-5 | 1 | 4 | 2 | 6 | ✔ | 7 |
| V-6 | 1 | 2 | 2 | 4 | ✔ | 5 |
| V-7 | 3 | 4 | 2 | 6 | ✔ | 9 |
| V-8 | 2 | 2 | 2 | 4 | ✔ | 6 |
| V-9 | 1 | 2 | 2 | 4 | ✔ | 5 |
| V-10 | 2 | 1 | 2 | 3 | ✔ | 5 |
| V-11 | 1 | 1 | 2 | 3 | ✔ | 4 |
| 合计 | 17 | 24 | 22 | 46 | ✔ | 63 |

### 5.2 V 覆盖核对

> 首列严格对齐 PRD §5.2 的 V 全集：`index.md:234-244` 共 11 行（V-1..V-11），一行不漏、不新增 PRD 没有的 V；「折成的 R」只写 §1 存在的 R 编号。

| V | 覆盖的 TC | 折成的 R |
|---|---|---|
| V-1 | TC-SET-01、TC-SET-04、TC-SET-05、TC-SET-06、TC-SET-07 | R-01、R-02、R-03、R-04、R-05、R-26 |
| V-2 | TC-SET-02、TC-SET-08、TC-SET-09、TC-SET-10、TC-SET-11、TC-SET-12 | R-06、R-07、R-08、R-09、R-10、R-11、R-12 |
| V-3 | TC-SET-03、TC-SET-13、TC-SET-14、TC-SET-15、TC-SET-16 | R-13、R-14、R-15、R-16 |
| V-4 | TC-DS-STORE-01、TC-DS-STORE-02、TC-DS-STORE-03、TC-DS-STORE-04、TC-DS-STORE-05、TC-DS-STORE-06 | R-17、R-18、R-19、R-20、R-21、R-22 |
| V-5 | TC-DS-TEST-01、TC-DS-TEST-02、TC-DS-TEST-03、TC-DS-TEST-04、TC-DS-TEST-05、TC-DS-TEST-06、TC-DS-TEST-07 | R-23、R-24、R-25、R-26 |
| V-6 | TC-CF-01、TC-CF-02、TC-CF-03、TC-CF-04、TC-CF-05 | R-27、R-28、R-29、R-30、R-31 |
| V-7 | TC-MATCH-01、TC-MATCH-02、TC-MATCH-03、TC-MATCH-04、TC-MATCH-05、TC-RES-01、TC-RES-02、TC-SCHED-01、TC-SCHED-02 | R-32、R-33、R-34、R-35、R-36、R-37 |
| V-8 | TC-DB-01、TC-DB-02、TC-DB-03、TC-DB-04、TC-DB-05、TC-DB-06 | R-38、R-39、R-40、R-41 |
| V-9 | TC-PC-01、TC-PC-02、TC-PC-03、TC-PC-04、TC-PC-05 | R-42、R-43、R-44 |
| V-10 | TC-DOC-01、TC-DOC-02、TC-DOC-03、TC-DOC-04、TC-DOC-05 | R-45、R-46、R-47 |
| V-11 | TC-GATE-01、TC-GATE-02、TC-GATE-03、TC-GATE-04 | R-03、R-48、R-49 |

**覆盖完整性**：11 行逐行对应 `index.md:234-244`，无缺项、无新增；49 个 R 全部被至少一行 V 收口（R-01、R-02 → V-1；R-03 → V-1、V-11；R-04..R-05 → V-1；R-06..R-12 → V-2；R-13..R-16 → V-3；R-17..R-22 → V-4；R-23..R-26 → V-5（R-26 兼 V-1）；R-27..R-31 → V-6；R-32..R-37 → V-7；R-38..R-41 → V-8；R-42..R-44 → V-9；R-45..R-47 → V-10；R-48..R-49 → V-11），无幽灵行、无游离 R；63 个 TC 全部落在至少一个 R 与一行 V 里（逐条对账见 §5.1 与 §2.0）。

### 5.3 人工项

| TC | 谁看 | 看什么 | 留什么证据 |
|---|---|---|---|
| TC-SET-14 | 测试负责人 + 前端联调人 | 设置页「抓取与字幕」保存 token 后，输入框为空、页面与 toast 不含明文；`secrets.json` 全文不含测试 token 明文 | 截图 `docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/evidence/settings-token-masked.png` + `Select-String -Path <数据根>\secrets.json -Pattern 'assrt_test_1234567890' -SimpleMatch` 输出（命中 0） |
| TC-DOC-04 | testcase 编写人 + PRD 作者 | 若 P5 正文必须改，交付说明里是否逐条列了被改行号；未列则视为违反「只增指向不改正文」 | 交付说明的「被改行号清单」文本 + `git diff --numstat` 输出 |
| TC-DOC-05 | PRD 作者 | 步骤 5 的全库剩余命中（Begin 目录下仍含 `confidence` / `置信度` / `low_confidence` 的行）逐条判定：叙述性保留还是漏改 | 步骤 5 的原始输出粘贴 + 每条命中的判定结论（文件:行号 + 保留/待改） |
| TC-GATE-03 | 测试负责人 | 被删 / 改名的既有用例逐条对照：删的是否为置信度相关断言，是否有「为让测试变绿而删用例」 | `git diff -- apps/crawler/test apps/pc/test apps/pc/web/src/pages/crawler/crawler.test.tsx` 输出 + 逐条「删=置信度断言 / 补=新断言」对照表 |

### 5.4 变更注入型用例（突变清单）

| TC | 注入的缺陷 | 期望 |
|---|---|---|
| TC-SET-01 | 从 `app-shell.tsx` 的 `NAV_ICONS` 删掉 `settings` 键 | 必红（`pnpm --filter @keeper/pc-web typecheck` 报 TS2741） |
| TC-SET-02 | root 切换函数跳过 `watcher.stop()` 或跳过用新根 `startWatcher` | 必红（旧 watcher 未关闭 / 新 watcher 入参不是 `newRoot` 断言） |
| TC-DS-STORE-02 | 把 `encryptString(value)` 换成原文 `value` 写入 `key.value` | 必红（「文件不含明文 key」断言） |
| TC-CF-01 | 把置信度列加回 `pendingColumns`（第 5 列） | 必红（单元格数变 7） |
| TC-CF-02 | 在 `pages/crawler/index.tsx` 留一处 `const CONFIDENCE_MIN = 0.8` | 必红（`Select-String` 计数非 0） |
| TC-MATCH-03 | 把 `judgeMatch` 改回「唯一标题命中即 `matched`」（Q-7 方案 B） | 必红（仅标题命中应 `pending`） |
| TC-DB-03 | v3 步骤去掉 `PRAGMA table_info` 预检，直接 `ALTER TABLE crawl_result DROP COLUMN confidence` | 必红（缺表老库抛 `no such table: crawl_result`） |
| TC-PC-02 | 把 `isLowConfidence` 分支加回 `merge.ts` 或把 `confidence` 加回 `SidecarResultRow` | 必红（`Select-String` 计数非 0） |

### 5.5 盲点雷达（本席主动找出的被忽视场景）

| # | 盲点 | 落在哪条 TC / §6 |
|---|---|---|
| 1 | `SHELL_PAGES` 是 `Set<string>`，漏加 `settings` 不报类型错，只少输出 `settings.sidebar` / `topbar-meta` | §6 P-4、TC-SET-04 |
| 2 | `routes/crawler.ts:17-22` 的 `CrawlerSecrets` 接口没有 `clear()`，PRD 只说调 `secrets.clear()`，删凭证端点会 TS 报错 | §6 P-2、TC-SET-13 |
| 3 | `V-10` 的「`被本 PRD 修订` 合计 ≥ 2」可被一份文件写两行满足，`spec.md` 可能一条没有（现状 `spec.md` 0 命中） | §6 P-3、TC-DOC-03 |
| 4 | `main/index.ts:155-167` 的 `onBatch` 闭包捕获旧 `mediaRoot`，切换根后批处理仍扫旧目录 | TC-SET-12 |
| 5 | `updateSettings` 每次改根都广播 `kind:'root'`（含同根），重复提交会重复停 / 启 watcher | TC-SET-12 |
| 6 | `MatchVerdict.confidence` 删后 `match.test.ts` / `results.ts` 的 `meetsThreshold` 引用不同步会 import 报错 | §6 P-7、TC-RES-02、TC-GATE-02 |
| 7 | `seedResult` 夹具的 INSERT 仍写 `confidence` 列，在 v3 库上会 `no column named confidence` | §6 P-7、TC-SCHED-01 |
| 8 | `repairOptionalTables` 若继续引用 `CRAWLER_V2`，会在 v3 库上把 `confidence` 列重建回来 | TC-DB-04 |
| 9 | `migrate.ts` 的补偿执行是 `db.exec(sql)`（纯 SQL 串），v3 的「先查 PRAGMA 再 DDL」需要代码化，`MigrationChain.steps` 的类型可能要放宽 | §6 P-8、TC-DB-03 |
| 10 | `crawler.db` 不再兼容旧版程序（降级会触发「请升级程序」），回滚必须靠 `backup/crawler.db-v2-*.db`，而备份只留 3 份 | §6 P-9、TC-DB-06 |
| 11 | `e2e` 的 `BUSINESS` 清单不含 `#/settings`，若 B3 顺手加了路由但没改 e2e 清单，冒烟不会覆盖设置页 | TC-GATE-04 |

---

## 6 口径分歧（与 PRD / 设计源 / 现状不一致或需开发确认的派生点；本席只记录、不裁决）

| # | 问题 | 依据锚 | 影响 / 本席建议 |
|---|---|---|---|
| P-1 | PRD §3.3 第 6 条要求「`Row` 类型去 `confidence`」，但 `Row` 是 `Record<string, unknown>`，**没有名为 `confidence` 的字段可删** | `index.md:179`「`Row` 类型去 `confidence`」；`apps/pc/web/src/pages/crawler/index.tsx:41`「type Row = Record<string, unknown>」；本席 Grep `confidence` 于该文件 → 命中 5 行（`:161`、`:162`、`:524`、`:1099`、`:1102`），`CONFIDENCE_MIN` 2 行（`:45`、`:525`） | 该条按字面无法执行；建议 spec 写成「页面内所有 `row.confidence` 引用与 `CONFIDENCE_MIN` 清零」（V-6 的 0 命中判据已覆盖）。TC-CF-02 按 0 命中判，不判类型定义 |
| P-2 | PRD 要求 `DELETE /api/crawler/subtitle-token` 调 `secrets.clear()`，但路由层接口 `CrawlerSecrets` 只声明 `status / save / token?`，**没有 `clear()`**（类实现里有） | `index.md:169`「调 `secrets.clear()` 并返回 `{ ok: true, provider }`」；`apps/pc/src/main/server/routes/crawler.ts:17-22`；`apps/pc/src/main/crawler/secrets.ts:107`「  clear(): void {」 | B1 必须同步给接口加 `clear(): void`（`routes/crawler.ts:17`），否则 `deps.secrets.clear()` 编译失败；TC-SET-13 前置已写明「接口待改」 |
| P-3 | 多个 V 判据用 `(Select-String ... -SimpleMatch).Count`：PowerShell 5 下该命令**大小写不敏感且按 pattern 逐条产出匹配**（同一行命中两个 pattern 计 2）；因此 V-10 的「`被本 PRD 修订` 合计 ≥ 2」**一份文件写两行即可满足**，`spec.md` 可能是 0 命中；V-6 的 `-Pattern 'confidence','CONFIDENCE_MIN'` 对同一行会重复计数 | `index.md:243`「`(Select-String -Path … -Pattern '被本 PRD 修订' -SimpleMatch).Count` ≥ 2」；`index.md:239`「`-Pattern '置信度','confidence','CONFIDENCE_MIN'`」；现状 `docs/prds/20261224080625-p5-crawler-subtitle/index.md:3` 已有一行、`spec.md` 0 命中（§0.1 第 47 条） | 期望 0 的判据不受影响；期望 ≥2 的建议按 TC-DOC-03 的「每文件各 ≥1 且含本 PRD 目录名」强化；spec 阶段请确认是否接受强化判据 |
| P-4 | PRD §1.1 说「`NAV_ICONS: Record<NavGroup, string>` 穷举四组，缺键会在 `pnpm -r typecheck` 报 TS2741」——只对 `NAV_ICONS` 成立；`SHELL_PAGES` 是 `Set<string>`，漏加 `settings` **不报类型错**，只导致 `/settings` 下 `settings.sidebar` / `settings.topbar-meta` 不输出 | `index.md:131`「`SHELL_PAGES` 补 `'settings'`、`NAV_ICONS` 补 `settings` 字形（…缺键会在 `pnpm -r typecheck` 报 TS2741…）」；`apps/pc/web/src/layouts/app-shell.tsx:6`「const SHELL_PAGES = new Set([...])」、`:17-20`「pageOf」 | 建议 B3 在 `app-shell.test.tsx` 补 `/settings` 的 `settings.sidebar` 断言（TC-SET-04 已按此判）；仅靠 typecheck 抓不住 `SHELL_PAGES` 漏改 |
| P-5 | PRD §3.1 要求「抽成可注入 hooks 的小函数」并配 `apps/pc/test/settings-root.test.ts`，但该测试文件**不存在**，且抽取落点未定（现状 root 启动逻辑内联在 `main/index.ts:154-198` 的 `app.whenReady()` try 块里） | `index.md:140`「抽成可注入 hooks 的小函数并配 `apps/pc/test/settings-root.test.ts`」、`index.md:207`「PC 主进程 root 切换钩子（`main/index.ts` 订阅 `onConfigChanged(kind:'root')` 停旧 watcher → 新根 `scanAll / bindAll / buildShards / probePending` → 重启 watcher）与 `apps/pc/test/settings-root.test.ts`」；`apps/pc/src/main/index.ts:155-167`；§0.1 第 44 条（无该文件） | spec 需定新函数放哪（建议 `config/root-switch.ts` 或 `library/root-switch.ts`）与导出名；TC-SET-02 / TC-SET-08 / TC-SET-12 只依赖 PRD 给的命令 `node --test test/settings-root.test.ts`，不依赖具体文件落点 |
| P-6 | 页面 `await POST /api/config/resource-root` 返回时，主进程「停旧 watcher → 重扫 → 重启 watcher」到底是**同步完成**还是**事后异步**未定：`settings.ts:176` 在 `updateSettings` 成功路径里同步 `for (const cb of listeners) cb(event)` 广播，回调若是异步（扫描是同步 `scanAll`、`probePending` 是异步 `void`），POST 返回时机与 watcher 已停时机可能错开 | `index.md:138`「`ConfigService.onConfigChanged(kind:'root')` 触发主进程切换：停旧 `Watcher`…→ 用新根执行 `scanAll / bindAll / buildShards / probePending` → …重启 `startWatcher`」；`apps/pc/src/main/config/settings.ts:172-176`；`apps/pc/src/main/index.ts:167`「      void probePending(libraryDb, { root: mediaRoot, bin: … })」 | 建议 spec 明确：`POST` 返回前至少完成「停旧 watcher + 同步扫描 / 分片 / 重启 watcher」（`probePending` 可异步不等待）；TC-SET-02 现按「POST 200 后新根已生效（watcher 已换）」判，若 spec 定为异步，请把该断言改为「等待事件 / 轮询到新 watcher 成立」 |
| P-7 | B2 的 `crawl_result` 去 `confidence` 列会让所有**写该列的测试夹具**报 `no column named confidence`：`apps/crawler/test/match.test.ts:45`、`confirm.test.ts:16` 的 INSERT 都显式写了 `confidence` 列（`scheduler.ts:54` 同），`crawler-merge.test.ts` 有 10 处 `confidence:` 夹具字段 | `index.md:176`「INSERT 去掉 `confidence` 列与对应的 `NULL` 字面量」、`index.md:180`「测试同步改写：`apps/crawler/test/match.test.ts`、`confirm.test.ts`、`db.test.ts`；`apps/pc/test/crawler-confirm.test.ts`、`crawler-merge.test.ts`、`db-repair.test.ts`」；`apps/crawler/test/match.test.ts:45`、`apps/crawler/test/confirm.test.ts:16`、`apps/pc/test/crawler-merge.test.ts:218` | spec / B2 请把「所有夹具 `seedResult` 的 INSERT 与 `MergeItem` 夹具」列入同批改动清单；TC-SCHED-01 / TC-PC-01 / TC-PC-04 已把它们写成判据 |
| P-8 | v3 迁移需要「先查 `PRAGMA table_info(crawl_result)`，表或列不存在时跳过 DDL」，但 `MigrationChain.steps` 的类型是 `Record<number, string>`（**只能放 SQL 串**），`migrate.ts` 的执行方式是 `db.exec(sql)`；SQLite 的 `ALTER TABLE … DROP COLUMN` **没有 `IF EXISTS`**，纯 SQL 表达不了条件 | `index.md:177`「v3 步骤先查 `PRAGMA table_info(crawl_result)`，表不存在或列不存在时跳过 DDL」；`apps/pc/src/main/db/migrations/base.ts:5`「  steps: Record<number, string>」；`apps/pc/src/main/db/migrate.ts:103-106`「              const sql = chain.steps[next]」「              db.exec(sql)」 | spec 需定实现形态：① `steps` 放宽为 `Record<number, string | ((db: DatabaseSync) => void)>`，`migrate.ts` 分支调用；或 ② 在迁移循环里对 `next === 3` 做特判。TC-DB-03 只判行为（缺表不抛、补表无该列），不锁实现；突变用例（去掉预检）两种实现都会红 |
| P-9 | v3 之后旧版程序打不开 `crawler.db`（`migrate.ts:94-96` 抛「请升级程序」），降级只能靠 `backup/crawler.db-v2-*.db` 覆盖；而备份**只留最近 3 份**（`migrate.ts:14`）且每次「非新库且待升级」都写一份，若反复升级 / 换库，v2 备份可能被挤掉 | `index.md:255`「用户降级程序遇到 v3 库…回滚前先停程序，用 `backup/crawler.db-v2-*.db` 覆盖 `crawler.db` 再降级（迁移前自动备份，仅留最近 3 份，`migrate.ts:14`）」；`apps/pc/src/main/db/migrate.ts:14`「const BACKUP_KEEP = 3」、`:63`「  for (const old of mine.slice(0, Math.max(0, mine.length - BACKUP_KEEP))) {」 | 建议在回滚说明里写明「升级后立即确认 `backup/crawler.db-v2-*` 存在再继续用」；TC-DB-05 只判「≤ 3 份」与「二次打开不新增」，不判「必须保留 v2 那一份」——因为现有清理策略按文件名排序，保留哪份不受控 |

**正文问题项**：共 9 条（P-1..P-9，非空），故正文不写「全过、无问题」；附录 A 的问题项为空，按约定在附录末写明「全过、无问题」。

---

## 7 执行说明

### 7.1 执行顺序建议与 PRD §4 批次对应

| 步 | 批次（`index.md:202-208`） | 先跑哪些 TC | 机判主命令 | 通过后再进 |
|---|---|---|---|---|
| 1 | B0 设计与契约文档修订 | TC-DOC-01、TC-DOC-02、TC-DOC-03、TC-DOC-04、TC-DOC-05 | V-10 的四条命令（`index.md:243`） | B1；B0 不通过则后续文档冲突 |
| 2 | B1 `config/deepseek.ts` + `routes/settings.ts` + `DELETE /api/crawler/subtitle-token` | TC-DS-STORE-01..06、TC-DS-TEST-01..07、TC-SET-13、TC-SET-14、TC-SET-16 | `cd apps\pc; node --test test/settings-deepseek.test.ts test/routes.test.ts` | B2；B1 只需 `routes.test.ts` 与 `settings-deepseek.test.ts` 绿 |
| 3 | B2 去置信度后端（crawler + PC 迁移 / 转发 / merge） | TC-MATCH-01..05、TC-RES-01..02、TC-SCHED-01..02、TC-DB-01..06、TC-PC-01..05 | V-7 / V-8 / V-9 的命令（`index.md:240-242`） | B3；B2 必须同时改夹具（§6 P-7） |
| 4 | B3 pc-web 设置页 + root 切换钩子 | TC-SET-01、TC-SET-02、TC-SET-03、TC-SET-04..07、TC-SET-08..12、TC-SET-15 | V-1 / V-2 / V-3 的命令（`index.md:234-236`） | B4；`test/settings-root.test.ts` 需新建（§6 P-5） |
| 5 | B4 pc-web 抓取页去置信度 + 全量回归 | TC-CF-01..05、TC-GATE-01..04 | V-6 / V-11 的命令（`index.md:239`、`:244`） | 交付 |

- **依赖偏序**：B2 的 v3 迁移（TC-DB-*）必须先于 B2 的夹具改写，否则 `apps/crawler` 的 `node --test` 会因 `no column named confidence` 红；B1 与 B2 互不依赖，可并行；B3 依赖 B1（设置页要调 `/api/settings/deepseek` 与 `DELETE subtitle-token`）；B4 依赖 B2（接口已不返回 `confidence`）与 B3（`settings.test.tsx` 与路由断言同批）。
- **执行环境**：所有命令在 `d:\Seed\video-keeper` 下按每条 TC 的 `cd` 执行；PowerShell 5 只用 `;`；`$LASTEXITCODE` 紧跟被测命令；vitest 命令在 `apps\pc\web` 下用 `pnpm exec vitest run <file>`；`node --test` 在 `apps\pc` / `apps\crawler` 下运行。
- **回填要求**：每条 TC 的「判据」若为命令类，执行人在交付说明里贴「命令 + 退出码 + 命中数 / 末行」；人工项按 §5.3 留证据文件；突变用例按 §5.4 写「注入 → 红 → 还原 → 绿」两次结果。
- **不得改动本文件与 PRD**：执行人如发现判据与实现冲突，按 §6 的口径提给 spec / PRD 作者，不直接改 §2 的判据文本。

### 7.2 本席清单（逐条给判定与原文摘句）

| # | 条目 | 判定 | 原文摘句 / 锚 |
|---|---|---|---|
| 1 | SDET 席卡：输入空间核对 | hit | 已核 PRD §0 的 Q-1..Q-9（`index.md:17-25`）与 §5.2 的 V-1..V-11（`index.md:234-244`）；边界输入写成 TC-SET-11（`pickFolder` 返回 `null`）、TC-SET-12（同根）、TC-MATCH-05（`year: 0` 与「或」关系）、TC-DS-STORE-05（损坏 JSON）、TC-DB-06（version 4 库拒开 / v1 老库） |
| 2 | SDET 席卡：状态与转移核对 | hit | 迁移状态链 TC-DB-01 / 02 / 03 / 05 / 06；任务状态 `pending → matched → confirmed`（TC-MATCH-01..04、TC-RES-01、TC-SCHED-01）；`configured / persisted` 两态翻转 TC-DS-STORE-02 / 04 / 06；watcher 停 → 启两态 TC-SET-02 / 12 |
| 3 | SDET 席卡：失败面核对 | hit | 校验失败留原目录 TC-SET-09；取消确认零副作用 TC-SET-10；`safeStorage` 不可用不落明文 TC-DS-STORE-04；四类连通失败 TC-DS-TEST-02..05；分片失败 / 目标缺失整批回退 TC-PC-03 / 05；缺表老库不抛错 TC-DB-03 |
| 4 | SDET 席卡：判据来源核对 | hit | §2.0 第 5 列与每条 TC 的「判据来源」行；派生项已进 §6（P-1、P-3、P-5、P-6、P-7、P-8、P-9） |
| 5 | SDET 席卡：确定性核对 | hit | 连通测试用注入 `fetchImpl` 不连外网（TC-DS-TEST-01 前置）；耗时 / 超时用可注入 `timeoutMs`（TC-DS-TEST-04）；不依赖真实时钟的用例占多数，`latencyMs` 只断言 `typeof number && >= 0`（TC-DS-TEST-01） |
| 6 | SDET 席卡：回归资产核对 | hit | TC-GATE-01（`pnpm check`）、TC-GATE-03（既有用例只改名不删）、TC-GATE-04（parity / e2e）；点名既有用例 `apps/crawler/test/match.test.ts:132`、`confirm.test.ts:78`、`apps/pc/test/crawler-merge.test.ts:254`、`routes-config.test.ts:19` |
| 7 | SDET 席卡：判别力核对 | hit | §5.4 列 8 条突变（TC-SET-01、TC-SET-02、TC-DS-STORE-02、TC-CF-01、TC-CF-02、TC-MATCH-03、TC-DB-03、TC-PC-02），每条写「注入 → 必红 → 还原 → 必绿」 |
| 8 | SDET 席卡：盲点雷达核对 | hit | §5.5 列 11 条（含 `SHELL_PAGES` 不报类型错、接口缺 `clear()`、`被本 PRD 修订` 计数可被一份文件满足、`onBatch` 闭包旧根、v3 条件 DDL 与 `steps: string` 类型冲突、夹具 INSERT 带旧列），每条指向 TC 或 §6 |
| 9 | SDET 席卡：覆盖账核对 | hit | §1 49 条 R 全被 §5.2 的 11 行 V 收口；§5.1 计数 17 + 24 + 22 = 63；逐 V「负+边 ≥ 正」全 ✔ |
| 10 | SDET 席卡：出题分支覆盖核对 | hit | 覆盖非空：§5.2 V 覆盖表 11 行、§2.0 总览 63 行、§5.1 逐 V 计数 11 行；本文为 testcase 交付，不含「出题」分支（出题只发 rule 理解度题，本席无该产物） |

### 7.3 自检

- **输出首行非空**：本文件第 1 行是 `# PC 设置页、DeepSeek 接入配置与待确认页去置信度 — 测试用例（testcase）`（非空）✔
- **测试用例行全在**：63 条 TC 每条含 6 个必填字段（覆盖 / 前置 / 步骤 / 预期 / 判据 / 给开发的建议）+ 判据来源 ✔
- **R 表每行依据锚 ≥ 2 项、跨 ≥ 2 文件**：49 行逐行核对，均含 `index.md` + 设计源或代码 / 历史 PRD 路径 ✔
- **V 覆盖表 V-1..V-11 全在**：11 行，首列 `V`，含「折成的 R」列，双向无遗漏 ✔
- **必含编号**：V-1 有 `TC-SET-01`、V-2 有 `TC-SET-02`、V-3 有 `TC-SET-03`、V-4 有 `TC-DS-STORE-01..06`、V-5 有 `TC-DS-TEST-01..07`、V-6 有 `TC-CF-01` ✔
- **无未填占位标记**：全书没有未填占位标记类字符串（只出现 §0.1 的状态标注「待建 / 待改」与 SQL 语境的「占位符」）✔
- **未改其他文件**：本席只写入 `docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/testcase.md`，未改 PRD、未改设计源、未改代码与测试、未写 spec / plan ✔

---

## 附录 A 术语表

| 术语 | 中文解释 |
|---|---|
| `PCSettings` | PC 本机配置的 6 个键（资源目录、同步端口、登录锁定策略、通知开关），存 `<数据根>/config.json` |
| 数据根 | PC 本机数据目录，默认 `%USERPROFILE%\.video-keeper`，可被环境变量 `KEEPER_DATA_DIR` 覆盖 |
| `resourcePath` / `resourceRoot` | 资源目录（用户存放媒体与字幕的目录）；`GET /api/config` 同时返回 `settings.resourcePath` 与 `resourceRoot` 两个别名 |
| 设置页三组 | 本 PRD 只落地的三组设置：资源目录、抓取与字幕（assrt token）、DeepSeek；Begin 的其余五组留给 P7 |
| 危险确认（confirm） | 执行不可逆 / 影响面大的操作前，先弹窗写明后果并由用户显式确认；取消时不得产生任何副作用 |
| `safeStorage` | Electron 提供的凭证加密模块（`encryptString` / `decryptString` / `isEncryptionAvailable`）；纯 Node 单测下通过注入假加密器替代 |
| `~/.Keeper` | 用户主目录下的 `.Keeper` 目录（`join(homedir(), '.Keeper')`），本 PRD 的 DeepSeek 配置落点，与数据根 `.video-keeper` 分开 |
| `deepseek.json` | `~/.Keeper` 下的 DeepSeek 配置文件，形状 `{ version, model, baseUrl, key }` |
| `persisted` | `GET /api/settings/deepseek` 的返回字段：Key 是否已加密落盘；`safeStorage` 不可用时为 `false`（Key 只在本次会话内存） |
| `configured` | 是否已配置 Key（只看有无，永不返回明文） |
| `baseUrl` | DeepSeek 接口基址，默认 `https://api.deepseek.com`，存储前去末尾 ` /` |
| `not_configured` | 无 Key 时连通测试的错误码（HTTP 400），不是 401 |
| `kind` | 连通测试失败分类：`unauthorized`（401/403）/ `http`（其他非 2xx）/ `timeout` / `network` |
| `latencyMs` | 连通测试成功时的往返耗时（毫秒） |
| assrt token | 伪射手网字幕源凭证，存 `secrets.json`（`safeStorage` 加密），单 provider `assrt` |
| `secrets.json` | 字幕 token 凭证文件，落在数据根下；本 PRD 新增删除凭证的 `DELETE` 接口 |
| 置信度（confidence） | 匹配打分函数（标题 / 年份 / 季集加权）的 0–1 输出；本 PRD 从页面、接口、匹配、合并、数据库全链路删除 |
| `CONFIDENCE_MIN` / `CONFIDENCE_THRESHOLD_PCT` | 前端 0.8 与后端 80 的两个置信度门槛常量；本 PRD 删除 |
| `pending` / `matched` / `confirmed` / `rejected` | 抓取结果的四个匹配状态；`confirmed` 是终态 |
| 标题归一 | `judgeMatch` 里 `normalize(...)` 去掉空白 / NFKC / 小写后再比较的标题 |
| 唯一命中 | 标题归一后恰好命中 1 个候选；Q-7 A 要求在唯一命中基础上再用年份或季集核对 |
| 年份核对 | `item.year` 与 `candidate.year` 双方非空且相等 |
| 季集核对 | `item.season` 与 `candidate.season`、`item.episode` 与 `candidate.episode` 双方非空且各自相等 |
| `conflicts` | `mergeConfirmed` 成功返回里的数组，记录因字段差异（如导演列表不同）未能自动覆盖的 `resultId` |
| `reverted` | `mergeConfirmed` 失败返回里的数组，列出需回退 `pending` 的全部结果 id（整批失败） |
| `mergeOverride:<ipId>` | `library_meta` 里记录人工确认覆盖值的键前缀，`bindAll` 后会重放 |
| `crawl_result.confidence` | `crawler.db` 里抓取结果表的置信度列；v3 迁移用 `ALTER TABLE … DROP COLUMN` 删除 |
| `CRAWLER_CHAIN` / `target` | `crawler.db` 的迁移链与目标版本号；本 PRD 从 2 升到 3 |
| `repairOptionalTables` | 迁移后对「版本已到但表缺失」的老库按建表 DDL 补表的修复函数 |
| `user_version` | SQLite 的库版本号（`PRAGMA user_version`），迁移链据此推进 |
| 突变（变更注入） | 先人为注入缺陷验证用例会红，再还原验证会绿，用来证明用例有判别力 |
| 直引 / 派生 | 判据来源标注：直引 = PRD 明文可机判；派生 = 本席按 PRD 意图补的可机判形态，需开发确认 |
| 五要素 | 本卡要求的 TC 字段：覆盖、前置、步骤、预期、判据（另加「给开发的建议」与「判据来源」） |

**附录问题项：全过、无问题。**
