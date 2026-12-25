# P5 抓取与字幕（PRD）

> **被本 PRD 修订**：`docs/prds/20261225094535-ip-model-alignment/index.md`（Q-1 采用 A；本文件正文不改写，仅增本指向）
> **被本 PRD 修订**：`docs/prds/20261225105556-pc-settings-center-and-pending-cleanup/index.md`（去置信度：Q-6/Q-7/Q-8；本文件正文不改写，仅增本指向）

> **状态**：已定稿
> **定稿**：2026-12-24（用户确认 Q-1 至 Q-6 全部采用推荐项 A）
> **创建**：2026-12-24 08:06:25
> **来源**：`docs/prds/roadmap.md` 第三节 P5 行（「配方抓取→待确认→合并；字幕补齐」，出口「干跑通过才可提交；确认后进 `ipinfo`；配额可复跑」）；设计源 `docs/prds/20261220220000_Begin` 的 `servcies/pc/crawler/index.md`、`ui/pc/pages/crawler/index.md`、`ui/pc/pages/recipes/index.md`、`types/pc/{index,pages}.md`、`types/ip.md`、`data-source.md`、`errors.md`
> **适用范围**：仓库 `d:\Seed\video-keeper`（分支 master）；`apps/crawler`（sidecar）、`apps/pc/src/main/{db,library,crawler}` 与 `apps/pc/src/renderer/pages/{crawler,recipes}`、`packages/protocol` 的抓取错误码；不含 Android 侧改动
> **回答目标**：P5 要做到「干跑可验、确认后进 `ipinfo`、配额可复跑」，需要哪些功能、按什么批次做、如何机判
> **不适用**：资源库扫描 / 索引 / 流式播放（P3）、双端同步协议（P4）、Android 播放与浏览（P6）、设置页七组与诊断包 / 分发（P7）、真实站点配方与 OpenSubtitles / SubDL / Whisper 接入（留 v2）、ASS 特效（留 v2）

---

## 0 结论摘要（已裁）

| 编号 | 议题 | 选项 | 裁定 / 影响面 |
|---|---|---|---|
| Q-1 | 干跑是否强制才可提交 | A：**强制**（`POST /jobs` 必须带 10 分钟内的 `draftId`，缺或过期 422）<br>B：按设计稿不强制（可只带 `sourceId + url`，按钮降为「直接开始抓取」） | 已裁：**A**。设计源自相矛盾：出口判据要求「干跑通过才可提交」（`roadmap.md:48`），服务文档写「**干跑不是必填步骤**」（`servcies/pc/crawler/index.md:134`），页面文档同样写「干跑不是必填」（`ui/pc/pages/crawler/index.md:159`）。A 与出口判据一致且可机判；代价是页面少一条「直接开始抓取」的旁路 |
| Q-2 | 抓取引擎范围 | A：**先只实装 `http` 引擎 + 可替换引擎接口**（`browser` 保留字段与分支，不装 Playwright/Chromium）<br>B：立即接 Crawlee + Playwright | 已裁：**A**。设计写「默认 Crawlee + Playwright」「引擎可替换」（`crawler/index.md:21`）。A 不改变 API、任务表与配方契约，`browser` 配方在干跑返 `E_UNSUPPORTED`；接引擎时只换实现不改上层 |
| Q-3 | 确认后写回 `ipinfo` 的字段范围 | A：**只覆盖 `library_ip` 现有列**（`title` / `year`）+ 完整 payload 留在 `crawl_result`<br>B：给 `library_ip` 增简介 / 海报 / 评分等列并一并下发 | 已裁：**A**。现有 `library_ip` 只有 `id, kind, content_type, title, year, shard, updated_at`（`apps/pc/src/main/db/migrations/library.ts:21-29`），分片也只取 `id, kind, title, year`（`apps/pc/src/main/library/shards.ts:44`）。B 会破坏 P6 已定的分片契约，留 v2 |
| Q-4 | sidecar 运行形态 | A：**独立子进程 + supervisor**（spawn、stdout 握手 `{port,token}`、崩溃退避重启 3 次、退出三选一）<br>B：先同进程模块（主进程 import `@keeper/crawler`），保留 HTTP 契约 | 已裁：**A**。设计明确 sidecar 与 `CrawlerSupervisor`（`crawler/index.md:19-21`、`:365-371`）。代价是 IPC 与进程树管理（Windows 需 `taskkill /T /F` 兜底） |
| Q-5 | 置信度刻度与门槛 | A：**存 0–1**，页面 ×100 显示，批量确认门槛 ≥ 0.8<br>B：存 0–100 整数 | 已裁：**A**。`CrawlResultVM.confidence` 注释写「0–1」（`types/pc/index.md:148-149`）；页面写「≥ 80」（`ui/pc/pages/crawler/index.md:71`）；`data-source.md:26` 用「综合分 < 0.8 为低置信」。A 是唯一不用改契约的刻度 |
| Q-6 | assrt token 的录入入口 | A：**`secrets.json` + `safeStorage`**，抓取页字幕 Tab 给最小「配置 token」抽屉（设置页七组仍归 P7）<br>B：先读环境变量 `KEEPER_ASSRT_TOKEN`，不做界面 | 已裁：**A**。设计写 token 存 `%USERPROFILE%\.video-keeper\secrets.json` 且 `safeStorage` 加密、不入日志（`data-source.md:54-58`）；现有 `PCSettings` 无凭证字段（`apps/pc/src/main/config/settings.ts:8-15`）。P7 只做展示迁移 |

一句话结论：P5 交付「crawler sidecar + 配方库（YAML/校验/干跑/版本）+ 抓取任务（检查点/限速/暂停恢复）+ 待确认（匹配/批量确认）+ 确认后合并进 `ipinfo` 分片 + assrt 字幕（令牌桶/打分/落盘/绑定）+ 抓取页四个 Tab」，所有出口判据用 `node --test` 与 `pnpm check` 机判。

## 1 事实基线

### 1.1 抓取服务口径（设计源）

| 项 | 值 | 取数方式 |
|---|---|---|
| 单实例 | 同一台 PC 只允许一个 crawler sidecar，electron 用单实例锁 + 端口/令牌发现 | `servcies/pc/crawler/index.md:19`「**单实例**：同一台 PC 只允许一个 crawler sidecar」 |
| 引擎 | 默认 Crawlee + Playwright，可换 Firecrawl / Crawl4AI，不改契约 | `crawler/index.md:21`「**引擎可替换**：默认 Crawlee + Playwright」 |
| 监听面 | 只监听 `127.0.0.1`，每次启动新 token，走 `Authorization` | `crawler/index.md:132`「只监听 `127.0.0.1`；每次启动生成新 token」 |
| 幂等 | 同 `sourceId + url` 在 `queued/running` 返回已有任务 | `crawler/index.md:133`「任务创建幂等：同一 `sourceId + url`」 |
| 干跑 | 非必填；`draftId` 过期 10 分钟返 422 | `crawler/index.md:134`「**干跑不是必填步骤**」 |
| 版本快照 | 任务写入 `recipe_json` 与 `version`，运行中不换配方 | `crawler/index.md:135`「**配方版本快照**」 |
| 配额 | 5 次/分钟，搜索/详情/下载共用一个令牌桶，并发 1，余量写 `crawl_meta` | `crawler/index.md:331-334`「**5 次/分钟**」 |
| 配额超限 | `30900` → 回 `queued`，窗口退避，不计失败 | `crawler/index.md:335`「命中 `30900 exceeding request limits`」 |
| 字幕打分 | 片名+年份 40、文件名 30、hash 50；≥60 自动绑定，40–59 待确认，<40 丢弃 | `crawler/index.md:342-343`「≥ 60 自动绑定；40–59 进待确认；< 40 丢弃」 |
| 落盘 | `resource/media/subtitles/<ipId>/<lang>.<ext>`，压缩包只取同名 | `crawler/index.md:344`「`resource/media/subtitles/<ipId>/<lang>.<ext>`」 |
| 写库 | `material`（`lang` 有值、`duration_ms` 空）+ `material_binding`（`role=subtitle`） | `crawler/index.md:346`「`material`（字幕、`lang` 有值、`duration_ms` 空）」 |
| 失败分类 | 六类：`no_match` / 配额 / `auth` / 网络 5xx / 包内无字幕 / 磁盘 | `crawler/index.md:354-361`「`no_match` | 不自动重试，用户可手动 `retry`」 |
| 合并 | 结果 `pending` → 匹配 `matched` → 用户确认 `confirmed` → 资源库生成/更新 `ipinfo` | `crawler/index.md:374-378`「UI 展示待确认列表，用户确认后写 `confirmed`」 |

### 1.2 页面口径（设计源）

| 项 | 值 | 取数方式 |
|---|---|---|
| 导航徽标 | 待确认结果数 + 失败任务数，不含运行中 | `ui/pc/pages/crawler/index.md:17`「侧栏徽标 = 待确认结果数 + 失败任务数」 |
| 四 Tab | 任务 / 待确认 / 字幕 / 配方库，各自缓存计数 | `crawler/index.md:20-42`（布局与区域规则表） |
| 配额条 | 只在字幕 Tab，常驻；余量 0 时按钮置灰不弹错 | `crawler/index.md:38`「配额条 | 只在字幕 Tab 出现；常驻」、`:87` |
| 批量确认 | 只允许置信度 ≥ 80 的结果，混入低分则按钮置灰 | `crawler/index.md:71`「**批量确认**：只允许置信度 ≥ 80 的结果」 |
| 确认≠合并 | 确认只标记状态，合并与分片重建由资源库异步做 | `crawler/index.md:72`「**确认不是合并**」 |
| token 未配置 | 字幕 Tab 整体禁用，只留「去设置」，不发请求 | `crawler/index.md:88`「**token 未配置**：整个字幕 Tab 进入禁用态」 |
| no_match | 不自动重试；`failed` 退避重试 3 次后停下 | `crawler/index.md:89`「**不自动重试 `no_match`**」 |
| 干跑作废 | 改任何字段都作废上一次干跑 | `crawler/index.md:158`「**改任何字段都作废上一次干跑**」 |
| 配方必填 | 两层校验（YAML 解析 + 结构校验），`rate.concurrency ≤ 2`、`delayMs ≥ 300` | `ui/pc/pages/recipes/index.md:138-153`「校验分两层」 |
| 试跑 | 与保存解耦；不落库；超 15 秒中止；通过后保留 10 分钟 | `recipes/index.md:177`「试跑不是保存的前置」、`:179` |
| 导入 | 只收 `.yaml/.yml/.json`；>256 KB 拒绝；非 UTF-8 拒绝；`id` 冲突给覆盖/副本 | `recipes/index.md:70`、`:76`、`:85-92` |
| 保存冲突 | 带 `baseVersion`，落后返回 409 | `recipes/index.md:185`「编辑时带 `baseVersion`」 |

### 1.3 仓库现状（P3/P6 交付后）

| 项 | 值 | 取数方式 |
|---|---|---|
| `crawler.db` schema | 迁移链 `target: 1`，只有 `BASE_META`，**无任何业务表** | `apps/pc/src/main/db/migrations/crawler.ts:4-6`「`export const CRAWLER_CHAIN: MigrationChain = {`」 |
| crawler 包 | 占位包，只有一行常量，无运行时依赖 | `apps/crawler/src/index.ts:1`「`export const CRAWLER_ENTRY = 'crawler-entry'`」 |
| crawler 依赖 | 只有 `@keeper/tsconfig`，无 `yaml` / 无 HTTP / 无 sqlite | `apps/crawler/package.json:6-8`「`"devDependencies"`」 |
| PC 库表 | `library_file` / `library_ip` / `library_binding` / `library_meta` 四表已建，`library_ip` 仅 `title`/`year` 承载元数据 | `apps/pc/src/main/db/migrations/library.ts:21-29`「`CREATE TABLE IF NOT EXISTS library_ip (`」 |
| `ipinfo` 分片 | 已能整片原子写、`dataVersion` 只增、内容未变不涨版本 | `apps/pc/src/main/library/shards.ts:78`「整片写、原子替换、`dataVersion` 只增」 |
| 分片内容 | `ip_node` 只取 `id, kind, title, year` | `apps/pc/src/main/library/shards.ts:44`「`SELECT id, kind, title, year FROM library_ip ORDER BY id`」 |
| 设置项 | `PCSettings` 有 `notifyCrawl`，**无 token / provider 字段** | `apps/pc/src/main/config/settings.ts:8-15`「`export interface PCSettings {`」 |
| 错误码 | `packages/protocol/src/errors.json` 只有会话 15 个 + 同步 3 个 + `E_INTERNAL`，**抓取 7 个码与 `E_UNSUPPORTED` 全部缺失** | 检索命令 `rg "E_SOURCE|E_CRAWL|E_SUB|E_JOB|E_UNSUPPORTED" packages/protocol/src` → 0 命中 |
| 页面 | 只有 onboarding / login / overview / library / sync 五页，**无 crawler / recipes 页** | `Get-ChildItem apps\pc\src\renderer\pages` 五目录 |
| supervisor | 主进程无 crawler 启动、握手、退出检查代码 | `Get-ChildItem apps\pc\src\main -Recurse` 无 `crawler` 目录 |

### 1.4 背景与根因

- 现在没有抓取，资源库只能靠文件名与 ffprobe 得到标题、年份（`library_ip` 四列），中文字幕只能用户手动放进目录；P3 的「详情页」因此长期只有裸数据。
- 抓取是**内容增强**，一旦接错站点或把低置信结果写进 `ipinfo`，会污染 P4 已同步到手机的元数据，且回滚要动分片版本 —— 所以必须先有「待确认 + 人工确认」的闸门，再谈自动化。
- assrt 免费档 5 次/分钟且 token 与 IP 共享额度，配额账必须由 sidecar 单点记账（`data-source.md:45`），否则重复抓取会直接把额度打光，且无法解释「为什么今天补不了字幕」。

**上游一致性核对**：与设计源共 4 处不一致，前 3 处已落 §0：

1. 干跑是否强制：`roadmap.md:48` 与 `crawler/index.md:134` 冲突 → Q-1。
2. 置信度刻度：`types/pc/index.md:148` 写 0–1，页面用百分比 → Q-5。
3. 抓取错误码：`errors.md:43-62` 定义了 7 个抓取码与 `E_UNSUPPORTED`，但仓库 `packages/protocol/src/errors.json` 一个都没有 → 不落 Q，本 PRD 直接要求补进协议包（8 个码，数值段见 §5.3）。
4. 页面文档小节编号错乱：`ui/pc/pages/crawler/index.md:126` 写「九、新建抓取」，其下却是 `8.1` / `8.2` / `8.3`（`:130`、`:139`、`:163`）→ 按内容执行，不按编号引用。

## 2 目标与非目标

**目标**

1. `crawler.db` 建出 6 张业务表（`crawl_source` / `crawl_job` / `crawl_result` / `subtitle_job` / `subtitle_result` / `crawl_meta`），迁移版本可读、空库可建。
2. crawler sidecar 可启动、可握手、可优雅停止：只监听 `127.0.0.1`，token 校验失败返回 401，启动时把残留 `running` 置 `interrupted`。
3. 配方库可用：YAML 解析 + 结构校验给行号 / 键路径，CRUD 带 `version`，`baseVersion` 落后返 409，运行中任务用快照。
4. 干跑可验且强制（Q-1）：返回 `{ ok, itemCount, samples≤5, fieldErrors, selectorErrors }`，**不写 `crawl_result`**；结论 10 分钟内可被提交复用，缺失或过期 422。
5. 任务可跑可停：检查点续跑、并发 ≤2、单条失败不终止、连续失败自动暂停、退出三选一（继续 / 暂停并退出 / 强制退出）。
6. 待确认可操作：匹配出 `matched` 或留 `pending`，`confidence` 0–1；批量确认仅放行 ≥ 0.8。
7. 确认后进 `ipinfo`：更新 `library_ip` 的 `title`/`year`，触发分片重建且 `dataVersion` 只增；合并失败不回写 `confirmed`。
8. 字幕可补：assrt 一条链路走通（搜索→详情→下载→落盘→绑定），配额 5 次/分钟单点记账，`30900` 退避不计失败，`no_match` 不自动重试。
9. 抓取页四个 Tab 与配方库 Tab 与两份 `preview.html` 一致，三态（加载 / 空 / 错）与禁用态齐全。

**非目标**

- 不做真实影视站配方（假设：合规上只带 `example.com` 示例与四个结构模板，`crawler/index.md:277`）。
- 不做 OpenSubtitles / SubDL / Whisper（假设：P5 出口只要求「字幕补齐」有一条可用链路，多 provider 留 v2）。
- 不做内嵌字幕提取与 ASS 特效（假设：P6 已裁定 ASS 只做纯文本降级，提取内嵌轨归 v2）。
- 不做海报下载与转码、不做简介/评分字段扩展（Q-3 选 A）。
- 不做设置页七组与诊断包（P7），P5 只给字幕 token 的最小录入抽屉。
- 不做多 PC 合并、不做 `/sync/offer`。
- 不抓取完成通知、不做侧栏徽标与托盘的抓取状态（假设：这些归 P7 的托盘与诊断；P5 只把 `job.finished` 写成事件日志，供 P7 消费）。
- 不做「直接开始抓取」旁路：Q-1 裁 A 后，缺 `draftId` 的提交一律 422，本节取代设计稿 `crawler/index.md:134` 与 `ui/pc/pages/crawler/index.md:159` 的「干跑不是必填」。

## 3 技术方案

### 3.1 方案 A：全部塞进主进程（不起 sidecar）

把配方、抓取、字幕都写成 `apps/pc/src/main/crawler/*`，直接复用 fastify 端口与 `crawler.db`。
改动面最小（无 supervisor、无 IPC、无进程树管理），但抓取是长任务且会拉起浏览器内核，崩一次会把主进程（托盘 + 同步服务）一起带走；设计文档的「崩溃退避重启」「退出前统计任务」也没有落点。

### 3.2 方案 B：独立 sidecar + 主进程薄壳（推荐）

`apps/crawler` 起独立 Node 进程，`port=0` + 一次性 token；主进程 `CrawlerSupervisor` 负责 spawn、握手、健康检查、崩溃退避（3 次）、退出前三选一；renderer 不直连端口，全部经主进程 IPC 转发。
改动面：`apps/crawler` 新增 HTTP 服务与 6 表迁移、`apps/pc/src/main/crawler/supervisor.ts` 新增、`apps/pc/src/main/library/merge.ts` 新增（消费 confirmed）、`packages/protocol` 补 7 个错误码、两个渲染页新增。
取舍：多一层进程与 IPC，换来「抓取崩不带走主进程」「任务表独立可恢复」「退出弹窗有真实计数」。

**推荐**：方案 B。理由：设计源把 supervisor、崩溃重启、退出三选一都写成了硬行为（`crawler/index.md:19-21`、`:365-371`、`ui/pc/pages/crawler/index.md:200`），方案 A 无法验收这些条目；而 sidecar 的额外成本集中在 supervisor 一个文件。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| 进程模型、启动 / 关闭 / 强杀 / 通知合并 | `servcies/pc/crawler/index.md` 第二节（2.1–2.4） |
| 对外 HTTP API 全表与三条幂等/快照约定 | `crawler/index.md` 第三节 |
| 6 张表结构与关系 | `crawler/index.md` 第四、4.1 节 |
| 配方 YAML 结构、模板清单 | `crawler/index.md` 第五、5.1 节 |
| provider 三方法、触发顺序、配额、打分落盘、失败分类 | `crawler/index.md` 第六节（6.1–6.6） |
| 结果合并四步 | `crawler/index.md` 第八节 |
| 页面四 Tab、抽屉、空态与异常、新建抓取四段 | `ui/pc/pages/crawler/index.md` 第三至九节 |
| 配方库清单、导入、编码、副本、YAML 校验、试跑、版本冲突 | `ui/pc/pages/recipes/index.md` 第三至七节 |
| 匹配公式与来源顺序 | `data-source.md` 第二、三节 |
| 7 个抓取错误码与重试策略 | `errors.md` 第三、五节 |

### 3.3 关键实现约束

| 约束 | 依据 |
|---|---|
| 抓取结果先落 staging，不直接写 `library_ip` | `crawler/index.md:18`「**抓取与入库分离**：结果先落 staging 表」 |
| 页面不重算进度与置信度，全部取服务算好的值 | `types/pc/pages.md:186`「页面不重算进度与置信度」 |
| renderer 不直连 sidecar 端口 | `crawler/index.md:366`「**renderer 不直连 sidecar 端口**」 |
| token 只在主进程内存，不落页面、不落日志 | `crawler/index.md:366`、`data-source.md:54-58` |
| `subtitle_job` 不引用 `crawl_job`，两条队列互不依赖 | `crawler/index.md:228`「字幕任务与元数据任务**互不依赖**」 |
| 配额按窗口记账，重启接着算不开新窗 | `crawler/index.md:334`「重启后接着算，不重新开窗」 |
| 干跑失败不是错误码，是 `ok:false` 正常响应 | `errors.md:56`「干跑失败不是错误码」 |
| 试跑与干跑是同一接口（`POST /sources/validate`，带 `yaml` 或不带），共用同一个 10 分钟结论池；试跑通过后新建抓取可直接复用 `draftId` | `recipes/index.md:179`「服务端把草稿的解析结果作为一次「干跑结论」保留 10 分钟，新建抓取可直接复用」 |
| `PUT /sources/:id` 缺 `baseVersion` 按 409 `E_SOURCE_STALE` 处理，与「落后」同一处置（重新载入） | `recipes/index.md:185`「编辑时带 `baseVersion`」；`errors.md:48` |
| 孤儿引用：`matched_ip_id` / `subtitle_job.ip_id` 指向的 IP 已被 P3 删除时，确认仍可成功（只改状态），合并报「目标已删除」并把 `match_status` 回 `pending`；字幕任务转 `no_match` | `crawler/index.md:226`「`crawl_result.matched_ip_id` 是**逻辑引用**」 |
| 确认弹窗只列 `title` / `year` 两个将被覆盖的字段，**不写简介**（`library_ip` 无该列） | Q-3 已裁；`apps/pc/src/main/db/migrations/library.ts:21-29` |
| 「已有中文字幕」的语言标记集合取 `zh` / `chs` / `cht`（大小写不敏感），复用 P3 的语言后缀解析 | `apps/pc/src/main/library/identity.ts:36`「const LANG_TOKENS = ['zh', 'chs', 'cht', 'en', 'ja', 'und']」 |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | `crawler.db` 六表迁移；sidecar 骨架（`/health`、token、127.0.0.1、`interrupted` 复位）；配方 YAML 解析 + 结构校验；协议包补 7 个抓取错误码 | V-1、V-2、V-3、V-4 | 删 `crawler.db` 重建；sidecar 不启动则页面整页只读 |
| B1 | 配方 CRUD + 版本；干跑；任务创建 / 执行（检查点、限速）/ 控制；supervisor 与退出三选一 | V-5、V-6、V-7、V-8、V-9 | 停 supervisor；任务表保留，`running` 转 `interrupted` |
| B2 | 结果匹配与置信度；待确认 / 批量确认；合并进 `ipinfo` 与分片重建 | V-10、V-11、V-12 | 只回退 `match_status` 到 `pending`，分片按 `dataVersion` 回滚 |
| B3 | 字幕：provider 接口 + assrt 三方法；配额令牌桶；打分与自动绑定；落盘与物料 | V-13、V-14、V-15、V-16、V-17、V-18 | 关闭字幕队列不删数据；已绑定物料保留 |
| B4 | 抓取页四 Tab + 配额条 + 抽屉 + 三态；配方库 Tab（清单 / 编辑 / 导入 / 试跑）；预览对照 | V-19、V-20、V-21 | 路由回退到资源库页，服务照常跑 |

批次理由：B0 先把表与「能不能校验」立住，否则后面所有接口都在猜字段；B2 必须在 B3 之前，因为「确认后进 `ipinfo`」是出口判据，字幕只是增强；B4 最后做页面，避免契约改动反复改 UI。

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| F-P5-01 | `crawler.db` 六表迁移（`crawl_source` / `crawl_job` / `crawl_result` / `subtitle_job` / `subtitle_result` / `crawl_meta`） | V-2 | B0 |
| F-P5-02 | sidecar 启动与握手：仅 `127.0.0.1`、每次启动新 token、`GET /health`、残留 `running` → `interrupted` | V-3 | B0 |
| F-P5-03 | 配方 YAML 解析与结构校验（两层；行号 + 键路径；`rate` 上限） | V-4 | B0 |
| F-P5-04 | 抓取错误码补进 `packages/protocol`（7 个抓取码 + `E_UNSUPPORTED`，共 8 个，数值段见 §5.3） | V-1 | B0 |
| F-P5-05 | 配方 CRUD 与版本（重复 id 409、`baseVersion` 落后 409、保存 `version+1`、删除不级联） | V-5 | B1 |
| F-P5-06 | 干跑 `POST /sources/validate`（不落库、样本 ≤5、字段/选择器错误分列、结论 10 分钟有效） | V-6 | B1 |
| F-P5-07 | 任务创建（同 `sourceId+url` 幂等、写 `source_version` 快照、`draftId` 过期 422） | V-7 | B1 |
| F-P5-08 | 任务执行（分页游标落检查点、并发 ≤2、单条失败不终止、连续失败自动暂停） | V-8 | B1 |
| F-P5-09 | 任务控制（pause / resume / cancel / retry、pause-all、退出三选一） | V-9 | B1 |
| F-P5-10 | 结果匹配与置信度（标题/年份/季集/时长/hash；唯一命中 `matched`，否则 `pending`；0–1 刻度） | V-10 | B2 |
| F-P5-11 | 待确认操作（单条确认 / 忽略、批量确认门槛 ≥ 0.8、确认只改状态） | V-11 | B2 |
| F-P5-12 | 合并进 `ipinfo`（更新 `library_ip.title/year`、分片重建、`dataVersion` 只增、失败不回写 `confirmed`） | V-12 | B2 |
| F-P5-13 | 字幕入队与跳过（本地 `.zh.srt` / 已绑定 / 内嵌轨 → `skipped`；搜索缓存 7 天；手动与批量） | V-13 | B3 |
| F-P5-14 | provider 接口与 assrt 三方法（`search` / `detail` / `download`，凭证封装在 provider 内） | V-14 | B3 |
| F-P5-15 | 配额令牌桶（5 次/分钟共享、并发 1、`crawl_meta` 记账、`30900` 退避不计失败、空 token 禁用） | V-15 | B3 |
| F-P5-16 | 字幕打分与自动绑定（≥60 绑定、40–59 进候选、<40 丢弃） | V-16 | B3 |
| F-P5-17 | 落盘与物料（`media/subtitles/<ipId>/<lang>.<ext>`、`material.lang` 有值、`binding.role='subtitle'`） | V-17 | B3 |
| F-P5-18 | 失败分类与重试（`no_match` 不自动、`failed` 退避 3 次、`auth` 暂停队列、磁盘失败停队列） | V-18 | B3 |
| F-P5-19 | 抓取页四 Tab + 配额条 + 抽屉 + 三态 + 空态 + token 禁用态 | V-19 | B4 |
| F-P5-20 | 配方库 Tab：清单、900px 编辑抽屉、导入 YAML（大小/编码/冲突/副本）、试跑 | V-20 | B4 |
| F-P5-21 | 两份 `preview.html` 逐区对照 | V-21 | B4 |
| F-P5-22 | 交付门（全量类型检查 + 全部测试） | V-22 | B4 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | 七个 workspace 包全量类型检查通过，且协议包含 7 个抓取码与 `E_UNSUPPORTED`（共 8 个新键） | `pnpm -r typecheck` → exit 0；`node -e "const e=require('./packages/protocol/src/errors.json');console.log(['E_SOURCE_EXISTS','E_SOURCE_STALE','E_RECIPE_INVALID','E_SIDECAR_DOWN','E_PROVIDER_AUTH','E_QUOTA_EXCEEDED','E_JOB_NOT_FOUND','E_UNSUPPORTED'].every(k=>k in e))"` → `true` |
| V-2 | `crawler.db` 迁移到 v2，六表齐全、含四条索引，空库可建 | `cd apps\crawler; node --test test/db.test.ts` → `# fail 0`，断言含 `crawl_source crawl_job crawl_result subtitle_job subtitle_result crawl_meta`、四条索引名与 `user_version = 2` |
| V-3 | sidecar 只监听 `127.0.0.1`；无 token 401；启动把残留 `running` 置 `interrupted` | `cd apps\crawler; node --test test/sidecar.test.ts` → `# fail 0`，三条断言名 `binds loopback only` / `rejects missing token` / `resets running to interrupted` |
| V-4 | 结构校验：缺 `normalize.target` 拒；`rate.concurrency=3` 拒；错误带键路径 | `cd apps\crawler; node --test test/recipe.test.ts` → `# fail 0`，断言含 `E_RECIPE_INVALID` 与 `fields.title.selector` |
| V-5 | 配方版本：重复 id → 409；落后 `baseVersion` → 409；保存后 `version = 2`；删除不删结果 | `cd apps\crawler; node --test test/sources.test.ts` → `# fail 0`，断言含 `E_SOURCE_EXISTS`、`E_SOURCE_STALE` |
| V-6 | 干跑不写 `crawl_result`；样本 ≤5；失败分列 | `cd apps\crawler; node --test test/validate.test.ts` → `# fail 0`，断言含 `validate writes nothing`（`crawl_result` 计数 0）与 `samples <= 5` |
| V-7 | 同 `sourceId+url` 两次创建只有 1 行任务且 id 相同；过期 `draftId` → 422；配方改后 `source_version` 不变 | `cd apps\crawler; node --test test/jobs-create.test.ts` → `# fail 0` |
| V-8 | 检查点续跑：10 页任务 `pause` 后 `resume` 总请求数 = 10（不重抓首页）；连续 5 条失败自动 `paused` | `cd apps\crawler; node --test test/jobs-run.test.ts` → `# fail 0`，断言含 `resume continues from checkpoint` 与 `pauses after 5 consecutive failures` |
| V-9 | `cancel` 保留已产生结果；`pause-all` 后 `running = 0`；「暂停并退出」写 `paused` 而非 `interrupted` | `cd apps\crawler; node --test test/jobs-control.test.ts` → `# fail 0` |
| V-10 | 唯一命中 → `matched` 且 `0 ≤ confidence ≤ 1`；无命中 → `pending`；匹配阶段不写 `confirmed` | `cd apps\crawler; node --test test/match.test.ts` → `# fail 0` |
| V-11 | 批量确认含 0.79 时整批拒绝（422）；全 ≥0.8 后全部 `confirmed`；确认不改 `library_ip` | `cd apps\crawler; node --test test/confirm.test.ts` → `# fail 0` |
| V-12 | 合并后 `library_ip.title` 更新、`dataVersion:library` +1；同内容二次合并版本不涨；合并失败保持 `confirmed=0` 之外的 `pending` | `cd apps\pc; node --test test/crawler-merge.test.ts` → `# fail 0`，断言含 `dataVersion +1` 与 `idempotent merge keeps version` |
| V-13 | 同目录已有 `.zh.srt`（中文标记取 `zh` / `chs` / `cht`）→ `skipped` 且 0 次 provider 请求；已绑定字幕 → `skipped` | `cd apps\crawler; node --test test/subtitle-enqueue.test.ts` → `# fail 0`，断言含 `skipped without provider call` |
| V-14 | assrt 适配器实现 `search/detail/download` 三方法，token 只出现在请求头，上层无 provider 分支 | `cd apps\crawler; node --test test/assrt.test.ts` → `# fail 0` |
| V-15 | 同窗口第 6 次请求 → `E_QUOTA_EXCEEDED`；`30900` 回 `queued` 且 `attempts` 不变；`resetAt` 后 `remaining` 回 5；空 token 不发请求 | `cd apps\crawler; node --test test/quota.test.ts` → `# fail 0` |
| V-16 | 50 分（仅 hash 命中）→ `candidate` 且不落盘；70 分（片名+年份 40 + 文件名 30）→ `bound` 且落盘一次；30 分 → 丢弃 | `cd apps\crawler; node --test test/subtitle-score.test.ts` → `# fail 0`（打分项为 40 / 30 / 50 三档相加，合法和为 0/30/40/50/70/80/90/120，判据取 50 与 70） |
| V-17 | 落盘路径匹配 `media/subtitles/<ipId>/<lang>.<ext>`；`material.lang` 有值且 `duration_ms` 为空；`material_binding.role = 'subtitle'` | `cd apps\crawler; node --test test/subtitle-bind.test.ts` → `# fail 0` |
| V-18 | `no_match` 后手工重试才对；`failed` 重试 3 次后停；`auth` 使队列暂停 | `cd apps\crawler; node --test test/subtitle-fail.test.ts` → `# fail 0` |
| V-19 | 页面四 Tab 计数、配额条仅字幕 Tab、token 空时字幕 Tab 禁用、批量按钮在含低分时置灰 | `cd apps\pc; node --test test/crawler-pages.test.ts` → `# fail 0` |
| V-20 | 导入 >256 KB 拒；GBK 拒；`id` 冲突给「覆盖 / 副本」；结构错误时保存禁用 | `cd apps\pc; node --test test/recipes-page.test.ts` → `# fail 0` |
| V-21 | 两份预览逐区对照（四 Tab 布局、配额条、抽屉三段、配方库 900px 抽屉与试跑区） | 人工：打开 `ui/pc/pages/crawler/preview.html`、`ui/pc/pages/recipes/preview.html`，逐区与实现截图对照，差异记入 testcase 的 TC 账；`Test-Path` 两文件 → `True` |
| V-22 | 交付门全绿 | `pnpm check` → 末行 `check 全部通过` |

### 5.3 本轮新增错误码（8 个）

数值段取 `3xxx`（与现有 1001–1015 / 2001–2003 / 9000 不冲突）；`pnpm gen` 后 `errors.generated.ts` 必须一并提交，否则 `pnpm check` 的 `gen-diff` 步会红。

| 码 | 数值 | HTTP | 触发 |
|---|---|---|---|
| `E_SOURCE_EXISTS` | 3001 | 409 | 新建配方 `id` 已存在 |
| `E_SOURCE_STALE` | 3002 | 409 | `baseVersion` 落后或缺失 |
| `E_RECIPE_INVALID` | 3003 | 422 | YAML 或结构校验失败 |
| `E_SIDECAR_DOWN` | 3004 | 503 | sidecar 未启动或无法握手 |
| `E_PROVIDER_AUTH` | 3005 | 502 | 字幕站 token 无效 |
| `E_QUOTA_EXCEEDED` | 3006 | 429 | provider 配额用尽（assrt `30900`） |
| `E_JOB_NOT_FOUND` | 3007 | 404 | 任务已被清理 |
| `E_UNSUPPORTED` | 3008 | 415 | `browser` 引擎未实装（Q-2）等能力不支持 |

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| 站点选择器失效被当成功 | 干跑 `ok:true` 但 `itemCount` 为 0 或字段全空 | 干跑把「0 条结果」判 `invalid` 并给 `selectorErrors`；任务首屏为 0 条时暂停并标原因 |
| 低置信结果污染已同步元数据 | 用户批量确认混入 0.79 | 接口层也校验门槛（422），不只靠按钮置灰；合并前比对现有 `title` 并在抽屉列出将覆盖字段 |
| 配额被搜索/详情/下载各自计数 | 三类请求各建桶 | 单令牌桶 + 单测锁死「第 6 次拒绝」；余量只由 sidecar 写 `crawl_meta` |
| `30900` 被记成失败导致任务终止 | 短时间补多部片 | 单测覆盖「30900 → `queued` 且 `attempts` 不变」；UI 显示窗口倒计时 |
| sidecar 崩在任务中间假装成功 | 进程被杀 / Chromium 崩溃 | 启动即 `running → interrupted`，不写 `done`；退出弹窗按 `running+queued` 计数 |
| Windows 杀不掉 Playwright 子进程 | 强退 | `taskkill /PID <pid> /T /F` 兜底；单实例锁 + 端口探测防重复起 |
| SQLite 双进程写锁冲突 | PC 主进程与 sidecar 同开 `crawler.db` | `crawler.db` 只由 sidecar 写；主进程只经 HTTP 读，不做第二连接 |
| 导入把坏 YAML / 二进制灌进库 | 大于 256 KB、GBK 文件、多文档 YAML | 主进程先判大小与 BOM，再 fatal 解码；多文档拒绝；导入只进编辑态不自动保存 |
| 字幕包内无同名文件 | 压缩包多字幕 | 只取与视频同名；取不到记 `no_match` + 原因，不重试 |
| 无 token 反复 401 打日志 | 用户没配 token | 空 token 时字幕能力整体禁用、不发请求（`E_PROVIDER_AUTH` 只在真发请求后出现） |

## 7 已裁结论与遗留

**已裁（2026-12-24，用户：全部采用推荐项 A）**

| 编号 | 结论 |
|---|---|
| Q-1 | 干跑强制：`POST /jobs` 必须带 10 分钟内 `draftId`，缺失或过期 422 |
| Q-2 | 先实装 `http` 引擎 + 引擎接口；`browser` 仅保留字段，干跑返 `E_UNSUPPORTED` |
| Q-3 | 合并只覆盖 `library_ip.title` / `year`，完整 payload 留 `crawl_result` |
| Q-4 | 独立 sidecar + `CrawlerSupervisor`，含崩溃退避 3 次与退出三选一 |
| Q-5 | `confidence` 存 0–1，页面 ×100，批量确认门槛 ≥ 0.8 |
| Q-6 | token 存 `secrets.json`（`safeStorage`），抓取页给最小配置抽屉，P7 迁移到设置页 |

**遗留待确认**

1. 真实站点配方从哪来：本 PRD 只带示例与模板，用户需自备；Q-2 已裁「先 http 引擎」，接 `browser` 引擎时需再定 Chromium 下载源与离线兜底（下一轮 PRD 处理）。
2. 海报与简介何时进 `ipinfo`：Q-3 选 A 时留 v2，届时需同步改 Android 导入与分片 schema（由 P7 或 v2 PRD 处理）。
3. `PROBE / 内嵌字幕轨判定`：现有 `probe_json` 是否已含字幕轨字段，需 B3 开工前实测 ffprobe 输出确认（P5 实现期，先按「无字幕轨字段则不做内嵌判定」降级）。
4. 人工对照项 V-21 的截图凭证需真机 / 真实窗体，留给验收轮（执行者：用户）。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用：本 PRD 无预先设计代码；配方 YAML 样例以设计源为准（`servcies/pc/crawler/index.md` 第五节），不在此复制。
