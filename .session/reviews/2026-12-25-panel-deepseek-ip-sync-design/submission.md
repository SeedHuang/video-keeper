# DeepSeek 批量 IP 信息同步设计文档评审

> 目标清单（用户给的）：`docs/superpowers/specs/2026-12-25-deepseek-ip-sync-design.md`
> 目标类型：spec → 修 P0 + P1
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | QA 2/17/6、AUDIT 0/10/若干、ACT 0/8/3（原始 P0 2 张 + P1 35 张，合并去重后 P0 2 项 + P1 19 项） | QA FAIL、AUDIT FAIL、ACT FAIL | 按合并卡修 P0/P1：§8.1 覆盖重放（`mergeOverride:*` + `bind.ts` 让位 + 回归测试）、§8.2/§8.3 Begin 命名与分片投影（`origin/person/album` 节点、`ip_origin/ip_director/ip_voicer/album_item` 边、`collectShardPayload` 扩投影）、§4.2 稳定 key 与 `library_deepseek_sync.ip_id` 映射、§5 两阶段分类/详情与响应校验、§6 批次固定 5 / 分类 20 / 3 次尝试 / 退避 2s→5s / 截断拆半 / `maxRequests`、§7 choosing 与 dismissed 及二次 ambiguous 终态、§9 DB v5（`ip_id/fail_count/cancelled` + UPDATE meta）、§10 API 类型与错误码表、§11 同步中心/概览抓取入口与既有测试清单、§12 取消/401/崩溃恢复/增量过滤、§13 密钥与日志约束、§14 夹具矩阵与错误码矩阵、§15/§16 风险与约束 |
| 2 | reviewer-qa / reviewer-audit / reviewer-actuary | QA 0/0/2（无未闭合 P1，仅残留 P2）、AUDIT 0/0/0、ACT 0/1/0 | QA PASS、AUDIT PASS、ACT FAIL（P1 1 张：Q-2-1） | 修 Q-2-1：§14.1 增「原著详情：`getIpDetail` 返回原著 title 与作者名」断言（L507）；§14.3 增「资源详情抽屉渲染原著行」断言（L527）；顺手修 QA P2：§4.2 `unknown` 措辞改为「本期 retry 集合不含 skipped」（L125）、§4.2 key 示例措辞去重复（L112） |
| 3 | reviewer-actuary（仅复核 Q-2-1）/ reviewer-qa / reviewer-audit | 3 席 / 0 / 0 / 0 | QA PASS（第 2 轮）、AUDIT PASS（第 2 轮）、ACT PASS（第 3 轮复核 Q-2-1 闭合） | 无新增 P0/P1；三方一致通过 |

## 问题卡

（按「一、问题卡」的 6 列表填，按轮追加）

### 第 1 轮（合并去重，P0→P2）

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P0 | 设计文档 §8.1（第 1 轮版） | `写入 library_ip`（无覆盖重放说明） | 既有 `bind.ts:44-50` `bindAll` 按文件名 upsert 覆盖 `title/year`、`merge.ts:270-277` 用 `mergeOverride:*` 回退 | DeepSeek 写回的标题/年份会被下次 `bindAll` 覆盖回文件名解析值，同步收益不可保持 | §8.1「覆盖重放」复用/扩展 `mergeOverride:<ipId>`（`source:'deepseek'`）；要求 `bind.ts` 对已有 override 字段让位；§14.1 增「写回→bindAll 值保持」回归 |
| P0 | 设计文档 §8.3（第 1 轮版） | `originWork` / `work_origin` 作为新增命名 | Begin `types/ip.md` 与 Android `library/index.md:87-88,230` 节点 kind 为 `person`/`origin`，关系 `ip_origin/ip_director/ip_voicer`；`shards.ts:7` `SHARD_SCHEMA_VERSION='2'` | 原著/人物命名与 Begin 契约冲突且 `collectShardPayload` 未输出这些节点/边，Android 无法消费 | §8.3 统一节点 `kind='origin'|'person'|'album'` 与边 `ip_origin/ip_director/ip_voicer/album_item`；扩 `collectShardPayload` 投影；§14.1 增分片投影断言；§8.3 写明不升 shard schemaVersion |
| P1 | 设计文档 §7（第 1 轮版） | 二次 `ambiguous` 时重试/终态未定义 | 状态机必须封闭且可验收 | 二次仍多候选时状态摇摆，UI 可能无限重弹 | §7.5 统一记 `failed`，error `E_STILL_AMBIGUOUS` / `E_NOT_FOUND` / 请求错误码，保留候选供 retry，不覆盖已有信息 |
| P1 | 设计文档 §6（第 1 轮版） | `最多重试 3 次` 与退避序列未统一 | 同节前后参数需自洽 | 「3 次重试」与「3 次尝试」二义导致请求预算/测试期望冲突 | §6 统一「每批 3 次尝试（首次 + 2 次重试）」，退避 2s→5s，`Retry-After` 优先封顶 30s；§2 Q-5 同步为「自动重试最多 3 轮」口径与 `fail_count` 上限 3 对齐 |
| P1 | 设计文档 §4.2（第 1 轮版） | 增量过滤未列 `skipped` / `unknown` | 分类 `unknown` 记 `skipped` 后再次同步会重复付费 | `skipped` 被当作待查项反复请求分类 | §4.2 跳过 `success`/`skipped`；`unknown` 增量与全量默认都不再分类，除非手动 retry；§14.1 增分类缓存断言 |
| P1 | 设计文档 §7/§11.2（第 1 轮版） | 候选弹窗关闭与轮询重弹未定义 | 交互需可验收且不重复弹窗 | 每次轮询都重弹已关闭弹窗；choose 期间仍出现在待选列表 | 增 `choosing` 中间态与全局 `pendingChoices`；关闭记 dismissed 仅当前会话不自动弹、待选列表保留入口；§11.2 增轮询停止规则 |
| P1 | 设计文档 §10（第 1 轮版） | API 表缺请求/响应类型与错误码 | 前后端与测试需共用契约 | 实现字段名与错误码各写各的 | 增 `SyncRunVM/SyncItemVM/CandidateInput/PendingChoice/SyncPreviewVM`、错误码表与各端点 400/404/409/422 语义；`/choose` 去掉 runId；增 `/preview` |
| P1 | 设计文档 §6（第 1 轮版） | 详情批大小 `4–6` | 批次大小需确定且可复跑 | 范围值让分批算法与测试不可断言 | 固定作品根与同剧同季单集每批 5（key 升序、余数入末批），分类每批 20；增拆半算法 `5→3+2`；§14.1 增批次算法断言 |
| P1 | 设计文档 §4.1（第 1 轮版） | 未绑定文件匹配已有 IP 时未说明是否绑定 | Q-3 要求自动建 IP 并绑定、Q-5 增量避免重复付费 | 已存在同名 IP 时可能重复建 IP/重复查询或漏绑定 | §4.1 写明计划阶段直接绑定（缺 season/episode 节点与边则补建），不因已同步而跳过绑定、不重复请求 |
| P1 | 设计文档 §11.3（第 1 轮版） | 未列既有导航/路由测试影响 | `layouts/menu.ts` 6 项、`app-shell.test.tsx` 断言六项、`routes-config.test.ts` 业务路由 9 条、`overview/index.tsx` 抓取入口 | 实现后既有测试必红且验收清单缺失 | §11.3 明列 `menu.ts`（hidden）、`app-shell.test.tsx`、`routes-config.test.ts`（业务路由 10 条含 `/ip-sync`）、`overview/overview.test.tsx` 修改点；`navGroupOf('/crawler'|'/recipes')` 仍返回 crawler 但不高亮 |
| P1 | 设计文档 §12（第 1 轮版） | 401/403 收尾未定义 | 错误路径需闭合 | 401 在途项与未执行项状态/run 终态不明 | §12 写明在途 `failed`（`E_DEEPSEEK_UNAUTHORIZED`）、未执行 `cancelled`、run `failed`、已完成写入保留并收尾重建分片 |
| P1 | 设计文档 §9（第 1 轮版） | `done` 与取消计数口径未定义 | 计数需可复算 | 前端进度与验收口径不一致 | §9 写 `done = total − count(pending/classifying/classified/querying)`、`choosing` 计 done 不计 ambiguous；`library_sync_run` 增 `cancelled` 列；retry 建新 run 不改旧 run |
| P1 | 设计文档 §8.2（第 1 轮版） | 继承未指定承担层（PC/Android/shard） | Android `LibraryService.kt:89` 目前仅 season 做人物回退，`collectShardPayload` 未投影 | 期集缺失字段/人物回退无人实现或误改 Android | §8.2 明确 PC 查询 API 与 `collectShardPayload` 生成有效视图回退，不改 Android、不写回原始行 |
| P1 | 设计文档 §4.2（第 1 轮版） | 分类成功但详情失败时状态覆盖 `kind` | `library_deepseek_sync` 同时承载分类与详情状态 | `kind` 丢失导致增量重复分类/重复付费 | §4.2 规定 `kind` 与 `status` 分列、互不覆盖；分类成功详情失败保留 `kind` 写 `status='failed'` |
| P1 | 设计文档 §5.2（第 1 轮版） | 响应校验规则不完整 | 需可判定的失败分支 | 缺 key/重复 key/类型错误/`cast` 非法项无处理口径 | §5.2 增响应字段规则与校验矩阵（整批校验失败→原批重试 1 次→拆半；单字段类型错丢弃该字段；`cast`/`originWork` 约束；`dedupe`） |
| P1 | 设计文档 §8.1（第 1 轮版） | 新建 IP id 来源未定义 | `computeIpId` 为既有 IP id 生成函数，模型返回名不可控 | 新建 IP id 不稳定或与既有冲突 | §8.1 规定新建 IP 一律用文件名解析结果调用 `computeIpId`；模型 `zhName/year` 只写展示列；补 `origin`/`album` id 规则 |
| P1 | 设计文档 §8.1（第 1 轮版） | `cast` 直写 `library_cast_pair` | `people.ts:rebuildCastPairs` 全量重建派生投影，`CREDIT_ROLES` 已有 `actor/director/author/voicer` | 直写派生表会在下次重建被清掉 | §8.1 改为经 `addCredit` 写 `library_person`/`library_credit` 后调 `rebuildCastPairs`；§14.1 断言不直写 |
| P1 | 设计文档 §14（第 1 轮版） | 测试清单未覆盖取消/退避/崩溃/分片失败 | 错误路径需可验收 | 关键失败路径无测试承担 | §12/§14.1 增夹具矩阵覆盖 401、退避中取消、启动把 running→interrupted / choosing→ambiguous、`buildShards` 抛错 `E_SHARD_BUILD_FAILED` |
| P1 | 设计文档 §4.2（第 1 轮版） | `syncKeyOf` 确定性未定义 | 去重键必须确定且不受模型输出影响 | key 漂移导致重复查询/增量失效 | §4.2 定义纯函数格式（root/episode、NFKC、`%`/`|` 转义、年份缺失 `0000`、季集两位补零）；§14.1 表驱动断言 |
| P1 | 设计文档 §4.2/§9（第 1 轮版） | key 含 `title/year` 而写回会覆盖 `library_ip.title/year` | 成本 4：模型写回导致 key 漂移→重复付费 | 同一对象每次全量/增量生成不同 key | 增 `library_deepseek_sync.ip_id` 列与索引；key 只取入库解析名/文件名线索；计划器先按 `ip_id` 复用记录与 `kind` |
| P1 | 设计文档 §4.2/§9/§12（第 1 轮版） | 全量会重复分类、ambiguous/failed 每轮重复请求 | 成本 1/2：避免无效 token 消耗 | 同一对象每次全量或每轮增量都再付分类/详情费 | 全量复用 `kind` 缓存、`unknown` 跳过；ambiguous 复用 `candidates_json` 不重查；failed 上限 3 轮（`fail_count`）；截断直接拆批不原批重试 |
| P1 | 设计文档 §11.1/§10（第 1 轮版） | 全量缺预算与预览 | 成本 3：用户需在付费前知道量级 | 二次确认只有文案无对象数/批次数/token 估算 | 增 `POST /preview` + `SyncPreviewVM`（对象数、类型计数、批次估算、token 区间）并在二次确认弹窗展示；`start` 支持 `maxRequests` 上限 |
| P1 | 设计文档 §8.3/§11（第 1 轮版） | OriginWork 只落库无消费出口 | 成本 5：收益需闭环否则可不做 | 原著数据写入后界面看不到，无法验收收益 | §8.3 要求 PC 资源详情返回原著标题/作者并在详情抽屉展示原著行；§14.1 增分片投影与详情断言 |
| P1 | 设计文档 §5.2（第 1 轮版） | 内容类型枚举误写、TVSeries 存 tags、`originWork` 字段名 `zhName/author` 混用、`music` 的 `voicers/album` 无落库规则 | Begin `types/ip.md`：`videoContentType/soundContentType` 无 `tvseries`；TVSeries 不带 tags；OriginWork 映射 | 与 Begin 契约冲突导致 Android 读不出/术语漂移 | §1.2/§2 Q-8/§5.2 修枚举（分类形态含 `tvseries`，内容类型仅叶子 `movie/episode/shortVideo/music/audiobook`，`tvseries` 的 `content_type=NULL`）；`tvseries` 不存 tags、根 tags 落叶子；`originWork` 统一 `zhName→library_ip.title`；`music/audiobook` voicers→`addCredit(role='voicer')`、album→`album_item` 边 |
| P1 | 设计文档 §11.3（第 1 轮版） | 概览页仍有 `开始抓取` 与 `overview.stat-pending` | 设计称「界面无抓取入口」与现状 `pages/overview/index.tsx:425/545/579`、`:142` 冲突 | 入口未隐藏或文档自相矛盾 | §11.3 写明概览按钮改文案为 `IP 同步` 跳 `/ip-sync`、移除 pending 统计卡；`main/index.ts` 保留 supervisor/旧 API/数据但无后台自动抓取调度 |
| P2 | 设计文档 §9（第 1 轮版） | 迁移缺 `UPDATE library_meta SET value='5'` 与 `OPTIONAL_TABLES` 注册 | `migrate.ts` `OPTIONAL_TABLES` / `db-repair` 约定；既有迁移补 `schemaVersion` | `db-repair` 无法补新表；`schemaVersion` 与 `user_version` 不同步 | 已在 §9 补 UPDATE 语句与 `OPTIONAL_TABLES` 注册及迁移测试断言 |
| P2 | 设计文档 §8.1（第 1 轮版） | 标签 id / origin 清理未写规则 | 幂等与二次同步稳定 | 二次同步标签 id 抖动 / 孤儿原著残留 | 已在 §8.1 补 `tagIdOf` 与孤儿原著节点/作者 credit 清理 |
| P2 | 设计文档 §11.2（第 1 轮版） | 轮询在 `active=null` 后是否继续未写 | 避免空转请求 | 页面静置仍持续轮询 | 已在 §11.2 补停止与重启轮询触发条件 |
| P2 | 设计文档 §11.1（第 1 轮版） | `configured` 来源未写 | 需对应既有 `GET /api/settings/deepseek` | 前端自造配置状态 | 已在 §11.1 写明挂载/re-focus 调 `/api/settings/deepseek` 且 400 `not_configured` 时置禁用 |
| P2 | 设计文档 §14（第 1 轮版） | 缺夹具矩阵 | 测试需可复跑 | 测试清单零散不成矩阵 | 已在 §14.1 增夹具矩阵与 §14.2 错误码矩阵 |
| P2 | 设计文档 多处 | 分类批大小单值/覆盖措辞/错误码复用 `not_configured`/`status` 枚举映射/`kind` 与 shard 列/物料判定等措辞 | 可读性与一致性 | 措辞不一致 | 已在对应节顺手对齐；残余见「残余 P2」 |

### 第 2–3 轮新增卡（均已修）

| 严重度 | 席位 | 位置 | 原文 | 判据 | 问题 | 修改 |
|---|---|---|---|---|---|---|
| P1 | ACT（Q-2-1 / A-8） | 设计文档 §14.1/§14.3 对照 §8.3 L290 | `PC 资源详情接口返回原著标题/作者并在资源详情抽屉展示原著行，形成本期收益闭环`；§14 仅 L506 分片投影断言 | 成本 5：收益需闭环且可验收 | 原著详情与抽屉展示无验收断言，收益闭环无法验收 | §14.1 增「原著详情：`getIpDetail` 返回原著 title 与作者名」；§14.3 增「资源详情抽屉渲染原著行」 |
| P2 | QA | 设计文档 §4.2 L125 / §12 L471 | `除非用户手动 retry 该对象`；retry 集合 `failed / cancelled / ambiguous / 未完成 pending` | 术语出口须可走路径 | `skipped`(unknown) 不在 retry 集合，无「按对象 retry」API | §4.2 改为「本期 retry 集合不含 `skipped`，只有未来显式提供『重新识别』操作才再分类」 |
| P2 | ACT | 设计文档 §4.2 L112 | `episode|root|九门|2026|S01E01 的合法写法固定为 …` | 示例须唯一清晰 | 举例句措辞重复 | 改为「作品根 `root|九门|2026`；单集在根 key 前加 `episode|`，为 `episode|root|九门|2026|S01E01`」 |

## 未闭合项

- 无

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 2 轮定向复核：第 1 轮 2 张 P0 + 17 张 P1 全闭合，结论 PASS（P0=0 P1=0）；2 条残留 P2 不阻断（其中 R1/R2 已在第 2 轮后顺手修） |
| reviewer-audit | 无未闭合 P0/P1 | 第 2 轮定向复核：第 1 轮 10 张 P1 全闭合，结论 PASS（P0=0 P1=0） |
| reviewer-actuary | 无未闭合 P0/P1 | 第 3 轮定向复核：第 1 轮 8 张 P1 中 7 张第 2 轮闭合 + Q-2-1 第 3 轮闭合；上轮 P2（L112 措辞）亦已修，结论 PASS（P0=0 P1=0） |

## 残余 P2

- P2-残1 · 分类批大小/详情批大小参数作为常量，本期不做配置 UI 与调优验证（用户明确「不能太多」，保留每批 5）
- P2-残2 · 单并发 + 1.2s 最小间隔未根据实测限流再调参
- P2-残3 · 原著归属差异（Begin `ip.md` 允许单集引用原著，本期统一挂 TVSeries 根并由详情读时回退）已在 §8.2 记录，不新建每集原著节点
