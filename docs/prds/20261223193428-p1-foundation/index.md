# P1 工程骨架与共享契约（PRD）

> **状态**：已定稿
> **创建**：2026-12-23 19:34:28
> **来源**：用户 2026-12-23 裁定「先落 roadmap 与 P1 骨架」；设计源 `docs/prds/20261220220000_Begin`
> **适用范围**：仓库 `d:\Seed\video-keeper`，新建 `apps/pc`、`apps/crawler`、`packages/{protocol,tokens,tsconfig}`、`tools/{gen,dev}`；不含业务页面与业务服务
> **回答目标**：从空仓到「能起窗口、能起服务、能建空库、能跑检查」的最小骨架包含哪些功能、按什么批次做、如何机判通过
> **不适用**：账号、资源库、同步、抓取、Android、安装包签名（分别属 P2–P7）

---

## 0 结论摘要（已裁 / 待裁）

| 编号 | 议题 | 裁定 | 前置 / 备注 |
|---|---|---|---|
| Q-1 | P1 是否产出安装包 | 已裁：只留 electron-builder 配置，P1 不产安装包 | 2026-12-23 用户裁定；打包随 P7 与真实版本一起做 |
| Q-2 | 空库建几个 | 已裁：四库全建（`user.db` / `sync.db` / `library.db` / `crawler.db`），业务表留给各自 PRD | 2026-12-23 用户裁定；四库清单见 §1 |
| Q-3 | 托盘是否进 P1 | 已裁：进 P1（窗口 + 最小托盘 + 关窗收纳） | 2026-12-23 用户裁定；通知与状态细化留 P7 |
| Q-4 | 契约生成范围 | 已裁：只生成 errors 与 tokens；DTO 与 Room 实体手写 | 2026-12-23 用户裁定 |
| Q-5 | 日志落盘是否进 P1 | 已裁：进 P1，先落 `%USERPROFILE%\.video-keeper\logs\` | 2026-12-23 用户裁定；字段细化随后续 PRD |

一句话结论：P1 只交付「脚手架 + 契约 + 四库 + 服务壳 + 桌面壳 + 检查门」，业务一律后置。

## 1 事实基线

### 1.1 仓库与环境

| 项 | 值 | 取数方式 |
|---|---|---|
| 设计稿规模 | 75 个 `.md`、29 个预览 `.html` | `Get-ChildItem docs/prds/20261220220000_Begin -Recurse -Filter *.md -File` → `md_count=75` |
| Node / pnpm | `v24.22.2` / `12.6.0` | `node -v; pnpm -v` → 首行 `v24.22.2` |
| pnpm store | `D:\.pnpm-store\v11` | `pnpm store path` → `D:\.pnpm-store\v11` |
| Electron 二进制 | 缓存已含 `electron-v44.4.5-win32-x64.zip` | `Get-ChildItem "$env:LOCALAPPDATA\electron\Cache" -Recurse -File` → 命中该文件名 |

### 1.2 上游已定口径

| 项 | 值 | 取数方式 |
|---|---|---|
| 仓库形态 | 一个 monorepo + pnpm workspaces，Android 不进 workspace | architecture.md:9「| monorepo | **采用** |」 |
| 独立进程 | 只有爬虫是独立子进程，其余服务在主进程内 | architecture.md:28「**只有爬虫是独立进程**」 |
| 本地库 | `node:sqlite`，零原生编译 | architecture.md:104「| 本地库 | `node:sqlite`（Electron 内置 Node 自带，零原生编译） |」 |
| 视觉源 | `tokens` 是唯一视觉源，不共享组件代码 | architecture.md:78「`tokens` 是唯一视觉源」 |
| 数据根 | `%USERPROFILE%\.video-keeper\`，四库分文件 | storage-migration.md:9「| 账号 / 会话 / 绑定 | `%USERPROFILE%\.video-keeper\user.db` | 权威 |」 |

**上游一致性核对**：与设计稿无冲突。评审期修正过的两处（PC 与 sidecar 版本号、字幕落 `resource/media/subtitles`）已回写，P1 按修正后口径执行。

## 2 目标与非目标

**目标**

1. `pnpm install` 后一条 `pnpm check` 能跑完类型检查、单测、生成物比对。
2. 空数据目录启动一次，`%USERPROFILE%\.video-keeper\` 下按 §1 的四库建出空 schema，`PRAGMA user_version` 有值。
3. Electron 窗口能起，主进程内 Fastify 的 `GET /api/health` 返回 `{"ok":true}`。
4. 点窗口 X 收进托盘、托盘右键可真正退出；无托盘时点 X 直接退出。
5. `pnpm gen` 产出 TS 与 Kotlin 两侧的错误码枚举与设计令牌常量，重复执行无 diff。

**非目标**

- 不做登录、资源库、同步、抓取、Android 页面（假设：这些在 P2–P6 才需要，P1 提前做会返工）。
- 不做安装包与签名（假设：分发口径已定，但打包放在 P7 与真实版本一起做）。
- 不做业务表（假设：四库只建 `meta` / `schemaVersion` 级别的骨架，业务表随各 PRD 增）。

## 3 技术方案

### 3.1 方案 A：一次搭满

一次把 `electron-builder`、四库全部业务表、托盘、日志、CI、契约生成全做完。改动面覆盖 `apps/pc` 全部目录与 `packages/*`；取舍是首轮就有可分发产物，但 P1 体积大、评审面广，且业务表必随 P2–P6 返工。

### 3.2 方案 B：最小可跑骨架（推荐）

只做「能起、能测、能生成」：仓库结构 + 共享包 + 四库空 schema + 主进程服务壳 + 桌面壳 + 检查门。业务表与页面全部留给后续 PRD。改动面集中在 `packages/*` 与 `apps/pc/src/main`；取舍是首轮没有业务功能，但每一块都是后续 PRD 的硬前置，且不返工。

**推荐**：方案 B。理由：P1 的价值是「把契约定死」，不是「把功能做完」；方案 A 的业务表在 P2–P6 会被改一遍。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| 目录树与依赖方向 | architecture.md 第三节「目录结构」、第四节「依赖方向」 |
| 共享契约生成范围 | architecture.md 第五节「共享契约怎么生成」 |
| 四库归属与迁移规则 | storage-migration.md 第一节「数据归属」、第三节「迁移规则」 |
| 日志字段与脱敏 | logging.md 第二、三节 |
| 错误码结构 | errors.md 第一节「结构」 |
| 托盘与关窗规约 | ui/pc/shell/index.md |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | 仓库骨架：`pnpm-workspace.yaml`、根脚本、`packages/tsconfig`、`.gitignore` | `pnpm -r typecheck` exit 0（空包也算） | 删除新增目录 |
| B1 | 共享包：`packages/protocol`、`packages/tokens`、`tools/gen` | `pnpm gen && git diff --exit-code` exit 0 | `git checkout -- packages tools` |
| B2 | 主进程服务壳：Fastify + health + 四库空 schema + 日志 | `curl /api/health` 返回 `{"ok":true}`；四库存在 | 删除 `.video-keeper` 下新建库 |
| B3 | 桌面壳：窗口、托盘、关窗收纳、preload 白名单 | 点 X 窗口隐藏且进程存活；托盘退出 exit 0 | 回退 `apps/pc/src/main` |

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| F-P1-01 | monorepo 与统一脚本（`check` / `gen` / `clean`） | V-1 | B0 |
| F-P1-02 | `protocol`：错误码与协议版本的唯一源 | V-2 | B1 |
| F-P1-03 | `tokens`：设计令牌 → CSS 变量与 `Tokens.kt` | V-2 | B1 |
| F-P1-04 | 四库空 schema 与 `schemaVersion` | V-3, V-4 | B2 |
| F-P1-05 | 主进程内 Fastify + `/api/health` | V-5 | B2 |
| F-P1-06 | 日志落盘与脱敏骨架 | V-6 | B2 |
| F-P1-07 | preload 白名单（文件选择、窗口/托盘、通知） | V-7 | B3 |
| F-P1-08 | 窗口 + 托盘 + 关窗收纳 | V-8 | B3 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | 全仓类型检查通过 | `pnpm -r typecheck` → exit 0 |
| V-2 | 生成物与源一致，无手改残留 | `pnpm gen && git diff --exit-code` → exit 0 |
| V-3 | 空目录启动后四库存在且版本号可读 | `Test-Path "$env:USERPROFILE\.video-keeper\user.db"` → `True`（另三库同）；`node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\\\.video-keeper\\\\user.db');console.log(d.prepare('PRAGMA user_version').get())"` → 输出含 `user_version` |
| V-4 | 迁移可重复执行不报错 | 连续启动两次 → 两次 exit 0，库内无重复表（`SELECT count(*) FROM sqlite_master WHERE type='table'` 两次相同） |
| V-5 | 健康检查可用 | `curl.exe -s http://127.0.0.1:7311/api/health` → 包含 `"ok":true` |
| V-6 | 日志落盘且不含明文密钥 | `Get-ChildItem "$env:USERPROFILE\.video-keeper\logs"` → 至少 1 个文件；日志检索 `token=` → 0 命中 |
| V-7 | preload 只暴露三组能力且异常不外抛 | 渲染层 `Object.keys(window.keeper)` → 恰为约定三组；对不存在的路径调用 `pickRecipeFile` → 返回 `null` 而非异常 |
| V-8 | 关窗收纳与真退出 | 点 X 后 `Get-Process` 仍命中主进程；托盘退出后进程消失且 exit code 0 |
| V-9 | 门禁一条命令跑完 | `pnpm check` → 末行通过（依次 typecheck → test → gen diff） |

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| 契约生成器过早复杂化 | 为同步 DTO 与 Room 实体都写生成模板 | Q-4 裁为只生成 errors 与 tokens；DTO 与 Room 手写 |
| `node:sqlite` API 与 better-sqlite3 不同 | 沿用旧写法调用 `db.transaction()` | P1 只允许 `DatabaseSync` 原语；事务用 `exec('BEGIN')/COMMIT` 封装 |
| Electron 版本漂移导致重下二进制 | 锁文件里写 `^44` 或 `latest` | 钉 `44.4.5`（缓存已有），升级单独提交 |
| 中文路径与编码问题 | 资源目录含中文，YAML 编码不一致 | P1 只做路径透传与 UTF-8 读写；编码判定留给 P5 |

## 7 已裁结论与遗留

**已裁（2026-12-23，用户）**

| 编号 | 结论 |
|---|---|
| — | 仓库形态：monorepo + pnpm workspaces，Android 不进 workspace |
| — | 本地库：`node:sqlite`，不引 better-sqlite3 |
| — | 进程形态：只有爬虫独立子进程，其余服务在主进程内 |
| — | 数据根：`%USERPROFILE%\.video-keeper\`，四库分文件 |
| — | 命名：显示名「守藏」，标识类用 `Keeper`，内部路径沿用 `video-keeper` |
| Q-1 | 只留 electron-builder 配置，P1 不产安装包 |
| Q-2 | 四库全建，业务表留给各自 PRD |
| Q-3 | 托盘进 P1（窗口 + 最小托盘 + 关窗收纳） |
| Q-4 | 只生成 errors 与 tokens；DTO 与 Room 实体手写 |
| Q-5 | 日志落盘进 P1，先落 `%USERPROFILE%\.video-keeper\logs\` |

**遗留待确认**

无。Q-1 至 Q-5 已于 2026-12-23 裁定；后续若调整，按新裁定改 §0 与本表并记日期。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用。本 PRD 无预先设计代码；原型以 `docs/prds/20261220220000_Begin/ui/pc/shell/preview.html` 与各页面预览为准。
