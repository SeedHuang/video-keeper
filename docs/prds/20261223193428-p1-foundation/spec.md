# P1 工程骨架与共享契约 — 技术设计（spec）

> **设计档**：全量｜**N**：3（全量 3 / 标准 2 / 轻量 1，设计档与 N 必须对应）
> **来源 PRD**：`docs/prds/20261223193428-p1-foundation/index.md`（已定稿）
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261223193428-p1-foundation/testcase.md`（与 spec 同目录）
> **状态**：草案｜**创建**：2026-12-23
> **退回重做记录**：无
> **交付签名**：spec｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

---

## 1 结论与范围（结论先行）

P1 交付「能起、能测、能生成」的骨架，不交付任何业务功能：一个 pnpm monorepo（`apps/pc`、`apps/crawler`、`packages/{protocol,tokens,tsconfig}`、`tools/{gen,dev}`，Android 不进 workspace）、两个共享包（`protocol` 错误码与协议版本、`tokens` 设计令牌）、一个生成器（只生成 errors 与 tokens 两侧产物）、主进程内 Fastify 加 `/api/health`、`node:sqlite` 建四个空库、日志落盘与脱敏骨架、preload 三组白名单、窗口 + 最小托盘 + 关窗收纳、以及一条 `pnpm check` 门禁。

不做：登录 / 资源库 / 同步 / 抓取 / Android 页面（P2–P7）、安装包与签名（P7）、四库的业务表（随各 PRD 增）。背景与事实基线留在 PRD §1，本文件不重抄。

## 2 R → testcase 承接表

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | monorepo + pnpm workspaces 骨架落成，Android 不进 workspace | TC-B0-01 | `pnpm-workspace.yaml`、七个包目录（待建） |
| R-02 | 根脚本 `check` / `gen` / `clean` 齐备且可执行 | TC-B0-02、TC-B0-07 | 根 `package.json` scripts、`tools/dev/src/check.mjs`（待建） |
| R-03 | 全仓类型检查通过，且门禁有判别力 | TC-B0-03、TC-B0-05 | `packages/tsconfig/base.json`、各包 `typecheck` 脚本（待建） |
| R-04 | `protocol` 是错误码与协议版本唯一源 | TC-B1-01 | `packages/protocol/src/errors.ts`、`version.ts`（待建） |
| R-05 | `tokens` 是唯一视觉源，产出 CSS 变量与 `Tokens.kt` | TC-B1-02 | `packages/tokens/src/tokens.json`、`tools/gen/src/targets/tokens.ts`（待建） |
| R-06 | `pnpm gen` 在 TS 与 Kotlin 两侧产出错误码枚举与令牌常量 | TC-B1-01、TC-B1-02、TC-B1-06 | `tools/gen/src/index.ts`（待建） |
| R-07 | `pnpm gen` 幂等；生成物被手改后可被重生成复原 | TC-B1-03、TC-B1-04、TC-B1-05 | `tools/gen/src/index.ts`、生成物头注释（待建） |
| R-08 | 生成范围只含 errors 与 tokens；DTO 与 Room 实体手写不被覆盖 | TC-B1-07、TC-B1-08 | `tools/gen/src/targets/`（白名单）（待建） |
| R-09 | 空数据目录首次启动建出四库空 schema | TC-B2-01、TC-B2-09 | `apps/pc/src/main/db/migrate.ts`（待建） |
| R-10 | 四库齐全且无第五个库文件 | TC-B2-01、TC-B2-12 | `apps/pc/src/main/db/paths.ts`（待建） |
| R-11 | 四库 `PRAGMA user_version` 有值且可读 | TC-B2-02、TC-B2-08 | `apps/pc/src/main/db/migrate.ts`（待建） |
| R-12 | 迁移可重复执行，连续启动两次 exit 0 且表数不变 | TC-B2-03、TC-B2-08、TC-B2-09 | `apps/pc/src/main/db/migrate.ts`（待建） |
| R-13 | 数据根固定 `%USERPROFILE%\.video-keeper\`，四库分文件 | TC-B2-01、TC-B2-11 | `apps/pc/src/main/db/paths.ts`（待建） |
| R-14 | 主进程内 Fastify 起在 7311，端口冲突有可观察记录 | TC-B2-04、TC-B2-10 | `apps/pc/src/main/server/index.ts`（待建） |
| R-15 | `GET /api/health` 返回 `{"ok":true}` | TC-B2-04、TC-B2-14 | `apps/pc/src/main/server/health.ts`（待建） |
| R-16 | 日志落盘到 `%USERPROFILE%\.video-keeper\logs\` | TC-B2-05、TC-B2-13 | `apps/pc/src/main/logging/logger.ts`（待建） |
| R-17 | 日志不含明文密钥（`token=` 0 命中） | TC-B2-06、TC-B2-07 | `apps/pc/src/main/logging/redact.ts`（待建） |
| R-18 | preload 只暴露三组能力，不多暴露 Node 原生句柄 | TC-B3-01、TC-B3-04 | `apps/pc/src/preload/index.ts`（待建） |
| R-19 | preload 异常不外抛：非法入参返回 `null` | TC-B3-02、TC-B3-03 | `apps/pc/src/preload/index.ts`（待建） |
| R-20 | 点窗口 X 收进托盘，窗口隐藏、进程存活 | TC-B3-05、TC-B3-09 | `apps/pc/src/main/window.ts`、`tray.ts`（待建） |
| R-21 | 托盘退出是唯一真退出入口，进程消失且 exit 0 | TC-B3-06、TC-B3-10 | `apps/pc/src/main/tray.ts`（待建） |
| R-22 | 无托盘时点 X 直接退出 | TC-B3-07 | `apps/pc/src/main/window.ts`（待建） |
| R-23 | `pnpm check` 一条命令依次跑 typecheck → test → gen diff，末行通过 | TC-B0-04、TC-B1-05、TC-B1-06、TC-B3-08 | `tools/dev/src/check.mjs`（待建） |
| R-24 | P1 不产安装包，只留 electron-builder 配置 | TC-B0-06 | `electron-builder.yml`（待建） |

## 2.1 S 条款表（TC → 条款 → 落点）

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-01 | 根 `pnpm-workspace.yaml` 的 `packages` 必须只列 `apps/*`、`packages/*`、`tools/*` 三类，不得出现 `apps/android` 或 `android` 字样 | TC-B0-01 | 落点: `pnpm-workspace.yaml`（待建） |
| S-02 | 七个目录 `apps/pc`、`apps/crawler`、`packages/protocol`、`packages/tokens`、`packages/tsconfig`、`tools/gen`、`tools/dev` 必须实际存在，且各自含 `package.json` 成为 workspace 包 | TC-B0-01 | 落点: 七个包目录（待建） |
| S-03 | 根 `package.json` 必须提供 `check`、`gen`、`clean` 三个脚本入口，且 `packageManager` 钉 `pnpm@12.6.0` | TC-B0-02 | 落点: `package.json`（待建） |
| S-04 | `clean` 只删构建产物（`dist`、`out`、`*.tsbuildinfo`、`node_modules/.cache`），不删源文件与被 git 跟踪的生成物 | TC-B0-07 | 落点: `tools/dev/src/clean.mjs`（待建） |
| S-05 | `packages/tsconfig/base.json` 提供共享编译选项（`strict: true`、`module: nodenext`、`target: es2022`），各包 `tsconfig.json` 只 extends 不复制键 | TC-B0-03 | 落点: `packages/tsconfig/base.json`（待建） |
| S-06 | 七个包各自必须有 `typecheck` 脚本，`pnpm -r typecheck` 的覆盖范围必须等于这七个包 | TC-B0-03 | 落点: 各包 `package.json`（待建） |
| S-07 | `check` 的第一段必须是 `pnpm -r typecheck`，其后任一段非 0 立即中止，不得降级为忽略退出码的容错写法 | TC-B0-04 | 落点: `tools/dev/src/check.mjs`（待建） |
| S-08 | 类型检查必须能让一处真实类型错误报红：任一包内 `tsc --noEmit` 的报错必须传到 `pnpm -r typecheck` 的退出码（禁止 `--noEmitOnError false` 或吞掉 stderr） | TC-B0-05 | 落点: `packages/tsconfig/base.json`、`tools/dev/src/check.mjs`（待建） |
| S-09 | `electron-builder.yml` 必须进仓并声明 `appId: com.keeper.desktop`、产物名模板，但 `check` 与根脚本均不得包含打包步骤 | TC-B0-06 | 落点: `electron-builder.yml`（待建） |
| S-10 | `packages/protocol` 必须导出错误码枚举（`KeeperErrorCode`）与 `PROTOCOL_VERSION` 常量，TS 侧消费方只从本包取值，不得另写字面量 | TC-B1-01 | 落点: `packages/protocol/src/errors.ts`、`version.ts`（待建） |
| S-11 | `packages/tokens/src/tokens.json` 是唯一视觉源，CSS 变量文件与 `Tokens.kt` 都由它派生，不得有第二处手写颜色 / 时长字面量 | TC-B1-02 | 落点: `packages/tokens/src/tokens.json`（待建） |
| S-12 | `pnpm gen` 必须在一次执行内同时产出 TS 侧（errors 枚举 + tokens 常量）与 Kotlin 侧（`KeeperErrors.kt`、`Tokens.kt`）四类产物 | TC-B1-01、TC-B1-02 | 落点: `tools/gen/src/index.ts`（待建） |
| S-13 | `pnpm gen` 必须幂等：对未改动的源连续执行两次，第二次结束后 `git diff --exit-code` 为 0 | TC-B1-03 | 落点: `tools/gen/src/index.ts`（待建） |
| S-14 | 每个生成文件首行必须是 `// 自动生成，勿手改（源：<源路径>）`；手改后重跑 `pnpm gen` 必须逐字复原 | TC-B1-04 | 落点: `tools/gen/src/write.ts`（待建） |
| S-15 | `check` 必须包含 `pnpm gen && git diff --exit-code`，生成物被手改且未重生成时该段必红 | TC-B1-05 | 落点: `tools/dev/src/check.mjs`（待建） |
| S-16 | 只改源（`errors.ts` / `tokens.json`）不重生成时，`pnpm gen && git diff --exit-code` 必须报红，不得因缓存跳过 | TC-B1-06 | 落点: `tools/gen/src/index.ts`、`tools/dev/src/check.mjs`（待建） |
| S-17 | 生成器写入清单固定为 errors 与 tokens 两类目标；`packages/protocol/src/dto/**`、Android Room 实体目录必须不在清单内，且不被清理 | TC-B1-07 | 落点: `tools/gen/src/targets/index.ts`（待建） |
| S-18 | 生成器输出路径取自白名单常量数组，路径不在白名单时直接报错退出，不得对未知目录执行删除或覆盖 | TC-B1-08 | 落点: `tools/gen/src/targets/index.ts`（待建） |
| S-19 | 首次启动必须在数据根建出 `user.db`、`sync.db`、`library.db`、`crawler.db` 四个文件，缺哪个建哪个 | TC-B2-01 | 落点: `apps/pc/src/main/db/migrate.ts`（待建） |
| S-20 | 四库只建骨架表（`meta(key TEXT PRIMARY KEY, value TEXT)` 与 `schemaVersion`），不建任何业务表；建表语句必须 `IF NOT EXISTS` | TC-B2-01、TC-B2-12 | 落点: `apps/pc/src/main/db/migrate.ts`（待建） |
| S-21 | 每库迁移末尾必须 `PRAGMA user_version = <n>`（n ≥ 1），且可被独立 `DatabaseSync` 连接读出 | TC-B2-02 | 落点: `apps/pc/src/main/db/migrate.ts`（待建） |
| S-22 | 迁移以 `PRAGMA user_version` 判定是否已执行；重复启动必须 exit 0 且 `SELECT count(*) FROM sqlite_master WHERE type='table'` 前后相等 | TC-B2-03 | 落点: `apps/pc/src/main/db/migrate.ts`（待建） |
| S-23 | 启动时若只有部分库缺失，只补建缺失库，已有库的连接与数据不得重建 | TC-B2-12 | 落点: `apps/pc/src/main/db/migrate.ts`（待建） |
| S-24 | 主进程内 Fastify 必须监听 `127.0.0.1`，开发环境端口固定 7311，不得监听 `0.0.0.0` | TC-B2-04 | 落点: `apps/pc/src/main/server/index.ts`（待建） |
| S-25 | `GET /api/health` 的响应体必须字面为 `{"ok":true}`，且不含版本号以外的任何字段、不含密钥与路径 | TC-B2-04、TC-B2-14 | 落点: `apps/pc/src/main/server/health.ts`（待建） |
| S-26 | 端口占用（`EADDRINUSE`）时最多重试 3 次并记录每条失败，最终失败必须以非 0 退出并写错误日志；不得静默改用其他端口后仍宣称成功 | TC-B2-10 | 落点: `apps/pc/src/main/server/index.ts`（待建） |
| S-27 | 日志必须写入 `%USERPROFILE%\.video-keeper\logs\`，文件名含 `YYYYMMDD`，同一进程多次写同名文件要追加（`flags: 'a'`），跨启动不清空 | TC-B2-05、TC-B2-13 | 落点: `apps/pc/src/main/logging/logger.ts`（待建） |
| S-28 | 日志脱敏必须在序列化前执行：键名命中 token、secret、password、cookie、authorization 之一的值替换为 `***`，落盘文本不得出现 `token=` 后跟原文 | TC-B2-06 | 落点: `apps/pc/src/main/logging/redact.ts`（待建） |
| S-29 | 脱敏须覆盖结构化上下文与错误对象（`err.message` 内嵌的敏感串同样替换），不得只处理顶层字符串 | TC-B2-07 | 落点: `apps/pc/src/main/logging/redact.ts`（待建） |
| S-30 | 库文件被独占占用或只读时，启动必须以可观察失败结束（错误日志 + 非 0 退出），不得静默跳过该库继续运行 | TC-B2-08、TC-B2-09 | 落点: `apps/pc/src/main/db/migrate.ts`（待建） |
| S-31 | 数据根不可写（如只读盘 / 无权限）时，必须在建库前给出可观察失败，错误消息含数据根路径 | TC-B2-11 | 落点: `apps/pc/src/main/db/paths.ts`（待建） |
| S-32 | preload 必须用 `contextBridge.exposeInMainWorld('keeper', …)` 只暴露三组能力（文件选择、窗口 / 托盘、通知），`contextIsolation: true`、`nodeIntegration: false` | TC-B3-01 | 落点: `apps/pc/src/preload/index.ts`（待建） |
| S-33 | preload 暴露对象内不得包含 `require`、`process`、`ipcRenderer`、`fs` 等 Node 句柄；IPC 只能经内部 `ipcRenderer.invoke` 包装 | TC-B3-04 | 落点: `apps/pc/src/preload/index.ts`（待建） |
| S-34 | preload 每个方法必须校验入参：路径不存在、类型非法、主进程未注册通道三种情况一律 `return null`，不得 reject 或抛出 | TC-B3-02、TC-B3-03 | 落点: `apps/pc/src/preload/index.ts`（待建） |
| S-35 | 关窗必须拦截 `close` 事件，非退出态下 `event.preventDefault()` + `win.hide()`；有托盘时 `window-all-closed` 不得 `app.quit()` | TC-B3-05 | 落点: `apps/pc/src/main/window.ts`（待建） |
| S-36 | 托盘菜单「退出」必须先置 `isQuitting = true` 再 `app.quit()`，退出码为 0，且不残留子进程 | TC-B3-06 | 落点: `apps/pc/src/main/tray.ts`（待建） |
| S-37 | 托盘创建失败或无托盘能力时，关窗即真退出（`window-all-closed` → `app.quit()`），不得让进程悬空 | TC-B3-07 | 落点: `apps/pc/src/main/window.ts`（待建） |
| S-38 | 托盘「显示」必须 `win.show()` + `win.focus()`，收纳后窗口可恢复且状态（路由 / 滚动）不重置 | TC-B3-09 | 落点: `apps/pc/src/main/tray.ts`（待建） |
| S-39 | 已收纳状态下从托盘退出，仍走同一退出路径（`isQuitting` 置位 → `app.quit()`），exit 0 | TC-B3-10 | 落点: `apps/pc/src/main/tray.ts`（待建） |
| S-40 | `check` 五段顺序固定为 `pnpm -r typecheck` → 生成物脏检（`git diff --exit-code -- <三个生成目录>`）→ `pnpm gen` → 生成目录 diff → `pnpm -r test`，全部通过后必须打印末行 `check 全部通过`；生成物未纳入版本控制时，两段 diff 必须打印显式跳过告警而非静默通过 | TC-B3-08、TC-B0-04 | 落点: `tools/dev/src/check.mjs`（已存在） |

## 2.2 上游功能点 / 已裁项覆盖核对（F 与 Q 都落地）

<!-- 本节只做覆盖核对，不参与门 2 集合运算：V ↔ R 的映射仍只在 testcase 的 V 覆盖表登记一次 -->

| 上游编号 | 一句话 | 承接 R | 承接 S |
|---|---|---|---|
| F-P1-01 | monorepo 与统一脚本（`check` / `gen` / `clean`） | R-01、R-02、R-03、R-23 | S-01–S-08、S-15、S-16、S-40 |
| F-P1-02 | `protocol`：错误码与协议版本唯一源 | R-04、R-06、R-07 | S-10、S-12、S-13、S-14 |
| F-P1-03 | `tokens`：设计令牌 → CSS 变量与 `Tokens.kt` | R-05、R-06、R-07、R-08 | S-11、S-12、S-13、S-14 |
| F-P1-04 | 四库空 schema 与 `schemaVersion` | R-09、R-10、R-11、R-12、R-13 | S-19–S-23、S-30、S-31 |
| F-P1-05 | 主进程内 Fastify + `/api/health` | R-14、R-15 | S-24、S-25、S-26 |
| F-P1-06 | 日志落盘与脱敏骨架 | R-16、R-17 | S-27、S-28、S-29 |
| F-P1-07 | preload 白名单（文件选择、窗口 / 托盘、通知） | R-18、R-19 | S-32、S-33、S-34 |
| F-P1-08 | 窗口 + 托盘 + 关窗收纳 | R-20、R-21、R-22 | S-35–S-39 |
| Q-1 | P1 不产安装包，只留 electron-builder 配置 | R-24 | S-09 |
| Q-2 | 四库全建，业务表留给各自 PRD | R-09、R-10 | S-19、S-20、S-23 |
| Q-3 | 托盘进 P1 | R-20、R-22 | S-35、S-37、S-38 |
| Q-4 | 只生成 errors 与 tokens | R-08 | S-17、S-18 |
| Q-5 | 日志落盘进 P1 | R-16 | S-27 |

范围外功能（账号、资源库、同步、抓取、Android 页面、安装包）不在本 spec，归属见 `docs/prds/roadmap.md` 第三节「七个 PRD」与第五节「设计文档去向（75 篇）」。

## 3 技术方案

### 3.1 接口

**根脚本（`package.json` scripts）**

```json
{
  "scripts": {
    "check": "node tools/dev/src/check.mjs",
    "gen": "node tools/gen/src/index.ts",
    "clean": "node tools/dev/src/clean.mjs",
    "dev": "pnpm --filter @keeper/pc dev"
  }
}
```

**生成器（`tools/gen`）**

```ts
type GenTarget = 'errors' | 'tokens'
interface GenResult { target: GenTarget; outputs: string[]; changed: boolean }
export function generate(targets?: GenTarget[]): GenResult[]  // 省略参数 = 两个 target 全跑
```

**主进程 HTTP（`apps/pc`）**

```ts
// GET /api/health → 200 {"ok":true}
// 监听 127.0.0.1:7311（开发）；生产 port:0，运行时端口写 config.json（P2 起用）
export async function startServer(opts: { port: number; retries: number }): Promise<{ port: number; close(): Promise<void> }>
```

**数据库（`apps/pc/src/main/db`）**

```ts
export const DB_FILES = ['user.db', 'sync.db', 'library.db', 'crawler.db'] as const
export function resolveDataRoot(env: NodeJS.ProcessEnv): string   // KEEPER_DATA_DIR 覆盖，默认 %USERPROFILE%\.video-keeper
export function ensureDatabases(root: string): { created: string[]; skipped: string[] }
```

**preload 白名单（`window.keeper`）**

```ts
interface KeeperApi {
  file: { pickRecipeFile(): Promise<string | null> }          // 组 1 文件选择
  window: { hide(): Promise<void>; show(): Promise<void> }     // 组 2 窗口 / 托盘
  notify: { send(payload: { title: string; body: string }): Promise<boolean> }  // 组 3 通知
}
// 入参非法 / 路径不存在 / 通道未注册 → 一律 resolve(null | false)，不 reject
```

### 3.2 数据

| 项 | 值 | 说明 |
|---|---|---|
| 数据根 | `%USERPROFILE%\.video-keeper\`（`KEEPER_DATA_DIR` 可覆盖） | 路径由一个函数产出，其他模块不得自行拼字符串 |
| 库文件 | `user.db`、`sync.db`、`library.db`、`crawler.db` | 四库分文件；P1 不建业务表 |
| 版本 | 每库 `PRAGMA user_version = 1` | 迁移以此判定，不用自建 `migrations` 表 |
| 骨架表 | `meta(key TEXT PRIMARY KEY, value TEXT)` | 存 `schemaVersion` 等键值 |
| 迁移方向 | 只增不改：新迁移 = `user_version` 加 1 + `IF NOT EXISTS` 语句 | 严禁在 P1 之后改已有迁移文件文本 |
| 日志 | `logs\keeper-YYYYMMDD.log`，UTF-8，追加 | 敏感键先脱敏再序列化 |

### 3.3 失败面

| 场景 | 失败形态 | 可观察信号 |
|---|---|---|
| 端口 7311 被占 | 重试 ≤3 次后放弃，非 0 退出 | 日志每行含 `EADDRINUSE` + 尝试序号；进程退出码 ≠ 0 |
| 数据根不可写 | 建库前中止 | 错误消息含数据根绝对路径；不产生半截库文件 |
| 库文件被独占 / 只读 | 打开失败即中止 | 错误日志含库文件名与 `SQLITE_BUSY` / `SQLITE_READONLY` |
| 迁移重复执行 | 幂等：判定为已执行则跳过 | 两次 `sqlite_master` 计数相等，exit 0 |
| 生成物被手改 | `check` 第 3 段红 | `git diff --exit-code` 非 0，输出列出被改文件 |
| 生成器路径不在白名单 | 立即抛错退出，不写任何文件 | 退出码 ≠ 0，stderr 含非法路径 |
| preload 非法入参 | 返回 `null` / `false` | 渲染层拿到 `null`，控制台无未捕获异常 |
| 托盘创建失败 | 降级为「关窗即退出」 | 进程确实退出，不残留后台 |
| 日志序列化失败（循环引用） | 退化为 `String(err)`，仍落盘 | 日志文件有该行，进程不崩 |

## 4 验收判据

按批次逐段验，全部在仓库根 PowerShell 执行：

| 批次 | 命令 | 期望 |
|---|---|---|
| B0 | `pnpm -r typecheck` | exit 0 |
| B0 | `pnpm check`（此时只含 typecheck 段） | exit 0，末行 `check 全部通过` |
| B1 | `pnpm gen; git status --porcelain` | `gen` exit 0；第二次执行后 `git status --porcelain` 为空 |
| B1 | 手改任一生成文件后 `pnpm gen; git diff --exit-code` | exit 0（已复原） |
| B2 | `node apps/pc/src/main/db/migrate.mjs --root "%USERPROFILE%\.video-keeper"` | exit 0；四库存在 |
| B2 | `Get-ChildItem "$env:USERPROFILE\.video-keeper\*.db" \| Measure-Object \| % Count` | `4` |
| B2 | `curl.exe -s http://127.0.0.1:7311/api/health` | 输出含 `{"ok":true}` |
| B2 | `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*.log" -Pattern 'token=' -SimpleMatch` | 0 命中 |
| B3 | 人工：点窗口 X 后 `Get-Process` 仍命中主进程；托盘「退出」后进程消失 | 两次观察均成立 |
| 交付 | `pnpm check` | exit 0，末行 `check 全部通过`（五段依次跑完） |

## 4.1 check 使用点表（命令 / 节点 / 出处）

| 命令 | 节点 | 出处 |
|---|---|---|
| `pnpm -r typecheck`，exit 0 | 批出口 B0 / 提交前 | `index.md:114`「全仓类型检查通过」 |
| `pnpm gen && git diff --exit-code`，exit 0 | 批出口 B1 / 提交前 | `index.md:115`「生成物与源一致，无手改残留」 |
| `Select-String -Path ...\logs\*.log -Pattern 'token='`，0 命中 | 批出口 B2 | `index.md:119`「日志检索 `token=` → 0 命中」 |
| `curl.exe -s http://127.0.0.1:7311/api/health`，含 `"ok":true` | 批出口 B2 | `index.md:118`「健康检查可用」 |
| `pnpm check`，末行 `check 全部通过` | 交付门 | `index.md:122`「门禁一条命令跑完」 |

> **应有档**（只读，机推）：不可机推——公式唯一源在设计稿 §2 的 MAP3 映射表，`docs/prds/20261220220000_Begin` 内无该表（`architecture.md` 只有目录与依赖关系），故本 spec 不填应有档，按上表三列人工核对。

## 5 修订记录

| 编号 | 日期 | 级别 | 位置 | 原文问题 | 改法 | 复核判据 |
|---|---|---|---|---|---|---|
| P1-1 | 2026-12-23 | P1 | §2.1 S-40、§4.1 | 原文写「三段：typecheck → test → gen diff」，gen 在 diff 之前：手改生成物会被同一次 gen 悄悄复原而漏检；且整树 `git diff` 会把无关改动判红 | 改为五段：typecheck → 生成目录脏检 → gen → 生成目录 diff → test；未纳入版本控制时打印跳过告警 | `pnpm check`：手改生成物 → `gen-dirty 失败，退出码 1`；改源不重生成 → `gen-diff 失败，退出码 1`；复原后末行 `check 全部通过` |
