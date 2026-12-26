# DeepSeek 批量 IP 信息同步 — 设计文档

> 日期：2026-12-25
> 状态：轻量评审三方一致通过（第 3 轮 PASS，P0/P1 清零）；待用户审阅后进入实现计划
> 来源：用户需求补充 + 已确认的 brainstorming 设计决策（2026-12-25 会话）

## 1. 目标与非目标

### 1.1 目标

1. 放弃继续使用抓取功能获取 IP 元数据，改为批量调用 DeepSeek 补全与覆盖 IP 信息。
2. 在资源管理页提供两个入口：
   - `增量同步所有IP信息`
   - `重新同步所有IP信息`（必须二次确认）
3. 对库内所有可播放 IP 与未绑定文件发起同步：
   - 已绑定 IP 按入库名称查 DeepSeek；
   - 未绑定文件按文件名解析线索查询，成功后自动建 IP 并绑定；
   - 重新同步覆盖模型返回的非空字段（空值/缺失保留旧值），遇到多个候选时弹窗让用户选择后再次查询。
4. 新增「IP 同步中心」页展示进度、状态、候选项，允许取消与重试；启动前可预览本轮对象数、预计批次数与 token 量级。
5. 按 Begin 模型补齐 `OriginWork`（原著）存储、查询与分片输出。
6. 控制 token 消耗与请求频率，避免 DeepSeek 限流或一次返回信息不完整。

### 1.2 非目标

- 不删除抓取页面、抓取路由、crawler sidecar 与旧抓取数据；仅隐藏界面入口（侧栏/概览）并保留旧 API 与数据。
- 不接入 TMDB / TVmaze 等外部元数据源。
- 不做图片/海报下载器（只保存 DeepSeek 返回的海报 URL 文本，缺失不清空已有值）。
- 不改播放内核、同步传输协议与账号体系。
- 本期不在设置页暴露批量大小/限频配置；参数作为常量，后续需要再加 UI。
- 类型分类枚举只保留 `movie / tvseries / shortVideo / music / audiobook / unknown`；内容类型按 Begin `movie / episode / shortVideo / music / audiobook`，`tvseries` 是剧集分组节点，不给它写 `content_type`；其他音频统一归 `unknown`。

## 2. 已确认的关键决策

| 编号 | 问题 | 决策 |
|---|---|---|
| Q-1 | 抓取功能如何处理 | 停用入口、保留代码和数据 |
| Q-2 | 同步字段范围 | 全套 IP 信息（基础字段 + 导演 / 出演 / 标签 / 原著 / 人物） |
| Q-3 | 未绑定文件 | 查询成功后自动建 IP 并绑定；失败保持未绑定 |
| Q-4 | 剧集查询粒度 | 剧集根查公共信息；**已入库/未绑定文件对应的每一集按集批量查询单集导演、出演、简介、标签、播出日期等**；季 / 集继承只作字段缺失时的回退（美剧各集导演与客串演员常不同，不能只查剧集级） |
| Q-5 | 增量同步口径 | `success` / `skipped` 跳过；`ambiguous` 复用已存候选、不重查；`failed` 自动重试最多 3 轮，之后仅手动重试/全量；取消与未完成项重试；分类结果缓存复用 |
| Q-6 | 同步界面位置 | 新增独立「IP 同步」页（侧栏入口） |
| Q-7 | 原著落库 | 按 Begin 补齐 `OriginWork`（节点 kind=`origin`、边 `ip_origin`、作者为 person） |
| Q-8 | 分类阶段「音频」 | 分类返回作品形态 `movie / tvseries / shortVideo / music / audiobook / unknown`；`tvseries` 是分组根，内容类型仍按 Begin（叶子为 `episode` 等） |
| Q-9 | 分类查询 | 先做轻量分类请求，再按返回类型选择该类型的字段 schema 查详情 |
| Q-10 | 相同 IP 去重 | track / subtitle / lyric 等物料按名称前缀归并到同一 IP，不重复查询 |

## 3. 总体架构

采用**独立 DeepSeek 同步子系统**，不复用抓取任务模型。

```
资源页按钮
  POST /api/library/deepseek-sync/start
        ↓
同步计划器（归一化 / 去重 / 增量过滤）
        ↓
同步任务调度器（单并发 + 限频 + 重试）
   ├── 启动前预览：对象数 / 预计批次 / token 量级
   ├── 阶段一：分类器（轻量枚举）
   ├── 阶段二：按类型字段 schema 查询（作品根 + 剧集单集）
   ├── 多候选：待选择 → 用户 choose → 二次查询
   └── 写入器：library_ip / person / credit / tag / origin / album / 绑定
        ↓
重建 ipinfo 分片（一轮结束时一次）
        ↓
IP 同步中心页（轮询 state / items）
```

模块划分（PC main 进程）：

- `library/deepseek-sync/normalize.ts`：查询键归一化、文件名线索提取、去重与未绑定文件归组。
- `library/deepseek-sync/planner.ts`：根据 `library_ip` / `library_binding` / `library_file` 生成 full 或 incremental 的查询对象。
- `library/deepseek-sync/prompts.ts`：分类提示词、各类型详情字段 schema 与响应校验。
- `library/deepseek-sync/client.ts`：DeepSeek chat 调用封装、限频、429/5xx 重试、取消信号。
- `library/deepseek-sync/merge.ts`：把 DeepSeek 结果写入 `library_*`，复用 `addCredit`/`rebuildCastPairs`、记录 `mergeOverride:*`、处理覆盖与 OriginWork/Album 关系。
- `library/deepseek-sync/service.ts`：运行状态机、候选队列、批处理编排、持久化与恢复。
- `config/deepseek.ts`：只扩展内部 `chatJson` 能力，不暴露 Key。

## 4. 查询对象与归一化去重

### 4.1 对象来源

**已绑定资源**：

- `movie` / `shortVideo` / `music` / `audiobook`：叶子 IP 自身作为查询对象。
- `episode`：查询分两层：
  - 所属 `TVSeries` 根节点作为「作品根查询对象」，负责剧集公共信息（标题、外文名、年份、简介、海报、原著、剧集级默认出演/导演等）；
  - **每个已入库的 `episode`（或未绑定剧集文件解析出的集）作为「集查询对象」**，负责该集自己的导演、出演、标签、单集简介、播出日期、单集标题等；同一集的多个版本/字幕/音轨归并为 1 个集对象。
  - 只为库内实际存在的集发起查询（如只有 4 集文件就查 4 集），不请求整部剧未入库的其他集。
- 孤立 `episode`（缺少父级 `TVSeries`）按规范化剧名归组并补建/复用 `TVSeries` 根。
- 有 `album` 根的音频归并到 `Album`；无专辑根的音频以叶子自身为对象。

**未绑定文件**：

- 只对可播放视频/音频文件解析线索；以 `library_file.kind`（video/audio）与 `library_binding.role`（track/subtitle/lyric 等物料角色）判定可播放与物料，**不按文件名里的 track/subtitle 单词剥离**；字幕、歌词、音轨不作为独立查询对象。
- 用现有 `identity.ts` 解析标题、年份、季、集，去掉扩展名与集号后缀后归组：
  - `九门.E01.mkv`、`九门.E02.mkv` → 归到「九门」剧集根 + 各自的集对象；
  - 同前缀的物料文件（如字幕 role=subtitle、音轨 role=track，来自 `library_binding.role`）→ 归入对应集对象，不单独查。
- 若归一化结果已匹配库内已有根 IP / 集 IP（同规范化标题 + 年份/形态/季集），**在计划阶段直接建立绑定**（缺 season/episode 节点与边则补建），不因该 IP 已成功同步而跳过绑定，也不重复建 IP/查 DeepSeek。
- 未绑定剧集查询成功后创建缺失的 `tvseries / season / episode` 节点与 `series_season / season_episode` 边，并把文件绑定到 episode 叶子。
- 若文件解析不出类型线索，分类阶段仍可查询；DeepSeek 返回类型后按类型建 IP；`unknown` 则跳过且保持未绑定。
- 归一化后标题为空、纯数字/符号或有效字符过短的明显垃圾文件名，直接记为 `skipped`，不消耗分类请求。

### 4.2 归一化键、稳定映射与缓存

**标题规范化**：Unicode NFKC 统一全半角；trim 并把连续空白折叠为单空格；英文小写折叠；去文件扩展名；只在提取查询线索时去 `S01E01 / E01 / EP01 / 第 N 集`；`%` 编码为 `%25`、`|` 编码为 `%7C`，避免分隔符冲突。

**确定性键格式**（`syncKeyOf` 纯函数）：

- 作品根：`root|<normalizedTitle>|<year 或 0000>`
- 单集：`episode|<rootKey>|S<季两位补零>E<集两位补零>`（季缺失默认 `01`）
- 例：作品根 `root|九门|2026`；单集在根 key 前加 `episode|`，为 `episode|root|九门|2026|S01E01`；无年份固定写 `0000`，不省略分隔段；年份缺失与年份不同不会共享同一 key。
- 该 key 只取**入库解析名 / 文件名线索**，不取 DeepSeek 返回的标题或年份；模型改写 `library_ip.title/year` 后不得导致 key 变化。

**稳定映射（防标题被覆盖后 key 漂移）**：

- `library_deepseek_sync` 增加 `ip_id TEXT`（可空、索引）。对象一旦绑定/新建 IP，就把 `ip_id` 写入对应同步记录。
- 同步计划器对已绑定 IP 先按 `ip_id` 查同步记录，直接复用该记录的 key 与分类 `kind`，不再根据当前 `library_ip.title/year` 重新算 key；只有没有记录时才用入库解析名生成 key 并写入。集对象同样按各自 `ip_id` 映射。
- 未绑定文件在计划阶段用 `syncKeyOf` 去重归组；匹配已有 IP 时按 4.1 直接绑定并关联其 `ip_id` 的 key。

**分类与详情状态**：

- `library_deepseek_sync.kind` 独立保存分类结果；`status` 保存详情/结果状态（`success / ambiguous / failed / skipped`），两者不互相覆盖。
- 分类成功但详情失败：保留 `kind`，写 `status='failed'`；增量同步因 `kind` 已有值，只重查详情不重分类。
- 分类 `unknown`：`kind='unknown'`、`status='skipped'`；增量跳过、不重复分类；全量同步会将其重新分类一次（用于恢复模型误判），本期 `retry` 集合不含 `skipped`。
- 增量过滤：
  - 跳过 `status IN ('success','skipped')`；
  - `status='ambiguous'` 不重新请求 DeepSeek，直接复用已存 `candidates_json` 放回待选择列表；
  - `status='failed'` 且 `fail_count < 3` 时重试；达到 3 次后增量跳过，只有手动 retry 或全量同步才再查；
  - 无记录、上次取消/中断的进入同步；
  - 根已成功但新增集：只补新增集的 key，不重查根与已成功集。

## 5. 两阶段 DeepSeek 查询

### 5.1 阶段一：轻量分类

输入：每批最多 20 个对象，带 `key`、原始名称、年份、文件名（有来源文件时）与同名分集集号列表（存在 `episode|...` 对象时）。剧集单集不单独分类，随所属 `TVSeries` 根分类；根分类为 `tvseries` 后，其下集对象直接使用单集字段 schema。

提示词约束：

- 只回答严格 JSON，字段仅 `key` 与 `type`；
- `type ∈ { movie, tvseries, shortVideo, music, audiobook, unknown }`；这是作品形态枚举：`tvseries` 代表剧集分组根（内容类型差值为 `episode`，叶子写 `content_type='episode'`），`movie/shortVideo/music/audiobook` 对应 Begin 叶子内容类型；分类不返回 `episode`，单集随剧集根归类；
- 判定规则：`episodes` 非空或文件名含 `E01 / S01E01 / 第N集` 等集号 → `tvseries`；能对应常见影视剧、网络剧、动漫等作品的中文名，即使缺年份也优先判 `tvseries`（可结合集数/文件/年份线索）；
- 只有确实无法归入任何类别时才返回 `unknown`，不要仅因缺年份或名称较短就判 `unknown`；不得编造作品信息；
- 不输出任何解释文字。

分类请求 `max_tokens` 按批大小设置。校验失败处理：

- 非 JSON、output 截断、`key` 缺失/重复/与请求不一一对应、`type` 不在枚举内 → 整批重试 1 次（计入该批尝试次数）；仍失败按拆半重试（最低 1 个）。
- 截断（`finish_reason='length'` 或 JSON 在中途断开）属于确定性失败，**直接拆批不原批重试**，避免白付一次输出 token。

### 5.2 阶段二：按类型查详情

分类成功后按类型分组，同类作品一批（固定每批 5 个作品根，或同剧同季固定每批 5 个单集；余数并入最后一批），请求对应类型的字段 schema：

| 类型 | 请求字段 |
|---|---|
| `movie` / `shortVideo` | `zhName / foreignName / year / overview / poster / directors / cast / tags / originWork` |
| `tvseries`（作品根） | 剧集级公共字段：`zhName / foreignName / year / overview / poster / directors / cast / tags / originWork`，作为缺省回退基线；`tvseries` 本身不存标签，返回的 `tags` 写入其下可播放 episode 叶子 |
| `episode`（单集，由 tvseries 根派生而非分类返回） | 逐集字段：`zhName(单集标题) / overview / airDate / directors / cast（含客串与角色） / tags`；只查库内存在的集，按同剧同季每批 5 集发送 |
| `music` | `zhName / foreignName / year / overview / poster / voicers(歌手) / album / originWork / tags` |
| `audiobook` | `zhName / foreignName / year / overview / poster / voicers(演播者) / cast(角色-演播者) / originWork / tags` |
| `unknown` | 跳过详情查询 |

**响应字段规则与校验**：

- 每条必须回显 `key`，且与请求 key 一一对应、不重复；缺 key / 多 key / 重复 key / 枚举外 `status` 属于整批校验失败（先原批重试 1 次，失败再拆半）。
- `status` 只能为 `ok / ambiguous / not_found`；`ambiguous` 时 `candidates` 必须是非空数组且每项有 `title/year/type`，否则该条记 `failed`。
- `ok` 时缺 `data` 或 `data` 非对象 → 该条记 `failed`；`data` 中单字段类型错误只丢弃该字段并保留其他合法字段（不整批失败）。
- `cast` 每项：`actor` 与 `character` 至少一个非空字符串；`role` 若存在必须属于 `lead/supporting/guest/cameo/self/narrator`；`ord` 若存在必须为正整数。
- `originWork` 包含 `zhName / foreignName / year / overview / poster / author[]`；每个 author 为 `{ name: string, foreignName?: string | null }`；`zhName` 映射到 `library_ip.title`。
- `dedupe` 同一批返回多个同 key 项时第一条生效，其余忽略并记 warning 日志。
- 响应整体 `finish_reason='length'` 或 JSON 截断 → 直接按 §6 拆半发送（最低 1 个），不原批重试。

详情响应统一结构（每条）：

```json
{
  "key": "root|九门|2026",
  "status": "ok | ambiguous | not_found",
  "data": { "...type fields..." },
  "candidates": [
    {
      "title": "九门",
      "foreignName": "The Nine Gates",
      "year": 2026,
      "type": "tvseries",
      "overview": "简短区分说明..."
    }
  ],
  "error": null
}
```

缺失字段返回 `null` 或省略，不得编造；标签为字符串数组。

## 6. 批量、限频与重试

| 参数 | 固定值 / 规则 |
|---|---|
| 分类批大小 | 20 对象 / 请求（按 key 升序，余数并入最后一批） |
| 详情批大小 | 作品根或同剧同季单集：每批固定 5 个（按 key 升序，余数并入最后一批） |
| 分批算法 | 先按类型分组；剧集单集再按 `seriesKey + season` 分组；组内按 key 升序切片，每片最多 5 个；切片结果确定且可复跑 |
| 并发 | 1（同一时间仅 1 个请求） |
| 请求最小间隔 | 1.2 秒（上一个请求结束后计时；429 `Retry-After` 优先） |
| 单请求超时 | 60 秒 |
| 每批最大请求次数 | 3 次尝试（首次 + 2 次重试）；退避序列 2s → 5s |
| 429 处理 | 优先 `Retry-After`（上限 30 秒，且覆盖 1.2 秒最小间隔）；无该头用退避 2s → 5s |
| 5xx / 网络错误 | 退避 2s → 5s，最多 3 次尝试 |
| 401 / 403 | 立即停止整轮，错误码 `E_DEEPSEEK_UNAUTHORIZED`，收尾规则见 §12 |
| 响应截断 / JSON 非法 | 截断（`finish_reason='length'` 或 JSON 断开）直接拆半，不原批重试；偶发 JSON 非法（非截断）原批重试 1 次（计入 3 次尝试），再失败拆半 |
| 拆半规则 | 5 → 3+2（前 `ceil(n/2)`，后 `floor(n/2)`），继续按同样规则递归，最低 1 个；每个子批各自拥有 3 次尝试预算；单对象批仍失败则标该对象 failed |
| `max_tokens` | 每次请求显式设置并按类型配置（分类 ≤ 1024，详情按对象数 × 800 上限 8192）；测试断言请求体包含该字段 |
| 取消 | 通过 AbortController 立即中断在途 fetch 或退避 sleep；当前批及未执行批标 cancelled，不等退避结束 |

补充：

- 分类批截断直接拆半；偶发非法 JSON 重试 1 次后仍失败再拆半。详情批规则同上。
- 单批最终失败只影响该批对象，不阻塞后续批次；单条 `data` 字段类型错误只丢弃该字段。
- 所有限频、重试、取消与 fetch 均支持注入，单测使用假 fetch 与假 sleep；不访问真实 DeepSeek。
- 日志只记 runId、批次号、对象 key、耗时、状态、错误摘要；不记 API Key、不打印完整提示词与响应正文。
- 单轮请求总次数受 `maxRequests` 可选上限约束：达到上限后停止派发，run.status=`cancelled`，error=`E_REQUEST_LIMIT`，未执行项标记 `cancelled`。

## 7. 多候选确认

1. 详情查询返回 `ambiguous` 时，写入 `library_sync_item.status = 'ambiguous'`、`library_deepseek_sync.status = 'ambiguous'` 并保存 `candidates_json`；该对象计入 `ambiguous` 计数且不写入任何 IP 元数据。
2. IP 同步中心将全局 `library_deepseek_sync.status = 'ambiguous'` 的对象（排除正在 `choosing` 的 key）放入「待选择」列表并返回 `pendingChoices`；前端对每个 run 首次看到的 pending key 自动弹出候选弹窗。
3. 候选弹窗展示：对象原始名称、本地当前名称、候选的标题 / 外文名 / 年份 / 类型 / 简短简介 / 单个勾选。
4. 用户确认选择 → `POST /api/library/deepseek-sync/choose`（不依赖 runId），body `{ key, candidate }`：
   - 服务端校验 key 在 `library_deepseek_sync` 为 `ambiguous`，且候选与已存 `candidates_json` 中某一项深相等；
   - 校验通过后把该 key 标为 `choosing`（运行中的 item.status 同步改 `choosing`），用选中候选 + 原查询键发起**第二次详情查询**；
   - 同一 key 在 `choosing` 期间再次 choose 返回 409 `E_CHOOSE_IN_PROGRESS`；不存在/非 ambiguous 返回 404 `E_AMBIGUOUS_NOT_FOUND`；候选不匹配返回 422 `E_CANDIDATE_INVALID`。
5. 第二次查询结果唯一：
   - 成功 → 写入覆盖原信息，item.status→`success`，`library_deepseek_sync.status='success'`、`synced_at` 更新；
   - 仍返回 `ambiguous` 或 `not_found` 或请求失败 → **统一记为 `failed`**（`error` 写 `E_STILL_AMBIGUOUS` / `E_NOT_FOUND` / 请求错误码），保留上次 `candidates_json` 供 retry，不覆盖任何已有信息；不会停留在待选择列表自动重弹。
6. 用户关闭/取消弹窗 → 不发送请求，key 仍为 `ambiguous`；服务端仍保留在 `pendingChoices`，但前端在当前页面会话内把已关闭的 key 记入 dismissed 集合不再自动弹，只在待选择列表保留入口，重新进入页面或手动点击时恢复弹窗。
7. 增量同步遇到 `status='ambiguous'` 的对象不重新请求 DeepSeek，直接用已存 `candidates_json` 放回待选择（不再消耗 token）；只有 choose 或 retry 才发起查询。

## 8. 写入与覆盖规则

### 8.1 合并规则

- 对状态为 `success` 的查询对象：
  - 返回的非空标量字段覆盖对应 `library_ip` 列（`title / foreign_name / year / overview / poster` 等）；`content_type` 只对 Begin 叶子写（movie/episode/shortVideo/music/audiobook），`tvseries / season / album / origin` 保持 `NULL`。
  - `directors`：经 `addCredit` 写 `library_person` + `library_credit(role='director')`；新结果非空时替换该 IP 的导演集合。
  - `cast`：**不直接写 `library_cast_pair`**；经 `addCredit` 写演员 `library_credit(role='actor', character_name, cast_role)` 与角色 `library_person(is_character=1)`，写完调用 `rebuildCastPairs` 重建派生投影；新结果非空时先删除该 IP 旧 actor/character credit 再写入。
  - `tags`：用 `tagIdOf` 写 `library_tag`（`foreign_name` 缺省 `NULL`）/`library_ip_tag`；新结果非空时先删除该 IP 旧标签再插入。
  - `originWork`：写原著节点、作者与关系（见 8.3）；新结果非空时删除旧 `ip_origin` 边并清理孤儿原著节点/作者 credit，再写入新关系。
  - `music` / `audiobook`：`voicers` 经 `addCredit(role='voicer')` 写入；`album` 非空时确保存在 `album` 节点并写 `library_edge(parent=albumId, child=音频叶子 id, relation='album_item', ord)`；`cast` 按上面演员/角色规则。
- **覆盖重放（防 bindAll 回退）**：
  - 同步写入的 `title/year/overview/...` 字段同时写入覆盖记录，沿用并扩展现有 `mergeOverride:<ipId>`（`source: 'deepseek'`）；`reapplyMergeOverrides` 在 `bindAll` 末尾重放，优先级高于文件名解析值。
  - 修改 `bind.ts` 对已有 `mergeOverride` 的字段不得被 upsert 覆盖；测试必须覆盖「DeepSeek 写回 title/year → 运行 bindAll → 值保持」。
- **空值保护**：模型返回 `null`、空数组或字段缺失时不清空已有值。
- 已绑定 IP 的 `id` 不重算；`title` 等展示名更新后原有绑定保留。
- **新建 IP 的 id**：一律用文件名解析结果调用现有 `computeIpId`（规范化标题 + 解析年份/季/集）生成；DeepSeek 返回的 `zhName/year` 只写展示列，不参与新 IP id 计算。原 `origin` id 规则见 8.3，`album` id 为 `ip_album_<hash(normalizeTitle(album.zhName) + '|' + (album.year ?? '0000'))>`。
- 电视剧：
  - 剧集公共字段写 `TVSeries` 根节点（导演 / 出演 / 原著 / 简介 / 海报 / 外文名 / 年份）；`TVSeries` 本身**不存标签**；
  - 剧集根返回的 `tags` 作为基线写入该剧集下所有可播放 episode 的 `library_ip_tag`；
  - **每集的 DeepSeek 结果写回对应 `Episode` 节点自身**：单集导演、出演关系（经 `addCredit` + `rebuildCastPairs`）、单集标签（非空时替换基线）、单集简介、播出日期、单集标题；
  - 不同集可以有完全不同的导演与演员集合：例如《权力的游戏》第七季各集导演与客串演员不同，按集分别落库，不能统一覆盖成剧集级名单；
  - 集结果缺失的字段保持原有值，读取/分片投影时按 Begin 回退到所属 `Season` / `TVSeries` 基线。
- 未绑定文件：新建根/子级 IP 并建立绑定；文件解析出的季/集号写入新节点；集字段同样单独写入。

### 8.2 继承（查询/分片投影侧）

- TVSeries 持有剧集公共的导演 / 出演 / 原著 / 简介 / 海报 / 外文名 / 年份，作为缺省基线。
- Season 自身不存人物与原著，读取时回退所属 TVSeries。
- **Episode 优先使用自己落库的导演 / 出演 / 标签 / 简介 / 播出日期 / 单集标题**；只有自身缺失时才回退所属季/剧集（海报 / 年份 / 外文名 / 原著复用继承）。
- **回退承担层**：PC 查询 API（`getIpDetail` / 列表）与 `collectShardPayload` 生成**有效视图**时做回退投影，不写回 `library_ip` 原始行：
  - `season` / `episode` 的 `overview / poster / foreign_name / year` 为空时取父级（episode 先 season、再 TVSeries；season 取 TVSeries）值填入 shard `ip_node`；
  - 空缺的 `ip_director` / `ip_voicer` 边与 `cast_pair` 行在 shard payload 中由父级对应关系复制生成（保持原 `ip_id` 指向该 season/episode），而 PC 查询详情返回同样有效集合；
  - Android 无需改表或改查询即可消费 effective payload；测试在 `query.test` 与 `shards.test` 断言「有自身值用自身、缺失回退、TVSeries 为 NULL 则不渲染」。
- 原著归属口径：剧集原著统一挂 `TVSeries` 根，`Episode` 读时回退继承、不单独建原著节点（与 Begin `ip.md:130` 的「单集可引用原著」按归一实际落点记录差异）；电影 / 短视频 / 音乐 / 有声书 / 专辑按各自根挂原著。
- Album 持有歌手/角色-演播者/原著，歌曲与有声书叶子按 Begin 回退。

### 8.3 OriginWork、人物与 Album 的分片投影

- `library_ip` 新增非播放 `kind='origin'` 节点（同步扩展 `IpKind` 联合与 `library_ip.shard=''`），承载原著 `title / foreign_name / year / overview / poster`；`zhName` 映射到 `title`。
- `origin` 节点 id 固定为 `ip_origin_<sha1(normalizeTitle(zhName) + '|' + (year ?? '0000'))>`，跨设备/重复同步稳定。
- 作者写入 `library_person(is_character=0)` 与 `library_credit(role='author')`。
- 用 `library_edge(parent_id=作品根, child_id=originId, relation='ip_origin')` 连接电影 / TVSeries / 音乐 / 有声书 / 短视频 / Album 与原著的引用边（关系名沿用 Begin：`ip_origin`）。
- **分片投影规则**（沿用 Begin `ip_node / ip_edge` 结构，Android 已按 `kind='person' / 'origin'` 与关系名读取）：
  - `library_person` 行投影为 shard `ip_node`（`id`, `kind='person'`, `zh_name=name`, `is_character`, `content_type=NULL`）；
  - `library_credit(role='director')` 投影为 `ip_edge(parent=ip_id, child=person_id, relation='ip_director')`；
  - `library_credit(role='voicer')` 投影为 `ip_edge(parent=ip_id, child=person_id, relation='ip_voicer')`；
  - `library_credit(role='author')` 属于 `origin` 节点，不单独出边；原著引用只按 `ip_origin` 边；
  - `library_edge(relation='ip_origin')` 原样进入 shard `ip_edge`；
  - `album` 节点（`kind='album'`, `content_type=NULL`）与 `album_item` 边进入 `ip_node` / `ip_edge`；
  - 出演关系继续由 `cast_pair` 投影，角色/演员 person 节点通过上述 `ip_node` 输出。
- `PLAYABLE_IP_KINDS` 为白名单，`origin / person / album` 不出现在「按作品」列表、不计入作品数。
- PC 资源详情接口返回原著标题/作者并在资源详情抽屉展示原著行，形成本期收益闭环；分片结构与 Begin/Android 既有契约一致，不新增 shard schemaVersion。

### 8.4 分片重建

- 每轮同步结束（或取消/中断后且已有写入）统一触发一次 `buildShards`；仅当 `buildShards` 返回 `changed=true` 时 `dataVersion +1`，未改变不写分片不升版本。
- 若 `buildShards` 抛错：已写入 DB 的对象保留，分片保持旧版本；run.status=`failed`、error=`E_SHARD_BUILD_FAILED`，可由 retry 再次触发重建；不在每个对象后重建。

## 9. 数据库迁移（`library.db` v5）

在 `LIBRARY_CHAIN` 增加版本 5，新增表（均在 `library.db`）：

```sql
CREATE TABLE IF NOT EXISTS library_deepseek_sync (
  key          TEXT PRIMARY KEY,    -- syncKeyOf 生成的稳定键
  ip_id        TEXT,                -- 绑定/新建后的 library_ip.id，防标题覆盖后 key 漂移
  kind         TEXT,                -- 分类结果类型（movie/tvseries/shortVideo/music/audiobook/unknown）
  status       TEXT NOT NULL,       -- success / ambiguous / failed / skipped（只表示详情结果，不覆写 kind）
  synced_at    INTEGER,
  model        TEXT,
  schema_version INTEGER,
  candidates_json TEXT,
  error        TEXT,
  fail_count   INTEGER NOT NULL DEFAULT 0, -- 连续失败轮次，达到 3 后增量跳过
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ldsync_ip ON library_deepseek_sync(ip_id);

CREATE TABLE IF NOT EXISTS library_sync_run (
  id         TEXT PRIMARY KEY,
  mode       TEXT NOT NULL,         -- incremental / full
  status     TEXT NOT NULL,         -- running / succeeded / cancelled / failed / interrupted
  total      INTEGER NOT NULL DEFAULT 0,
  done       INTEGER NOT NULL DEFAULT 0,
  succeeded  INTEGER NOT NULL DEFAULT 0,
  failed     INTEGER NOT NULL DEFAULT 0,
  ambiguous  INTEGER NOT NULL DEFAULT 0,
  skipped    INTEGER NOT NULL DEFAULT 0,
  cancelled  INTEGER NOT NULL DEFAULT 0,
  error      TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE TABLE IF NOT EXISTS library_sync_item (
  run_id       TEXT NOT NULL,
  key          TEXT NOT NULL,
  label        TEXT NOT NULL,       -- 原始名称 / 本地名称
  source_paths TEXT,                -- JSON 数组：来源文件相对路径
  kind         TEXT,                -- 分类结果
  stage        TEXT NOT NULL,       -- classify / detail / done
  status       TEXT NOT NULL,       -- pending / classifying / classified / querying / choosing / success / ambiguous / failed / skipped / cancelled
  candidates_json TEXT,
  error        TEXT,
  attempts     INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (run_id, key)
);
CREATE INDEX IF NOT EXISTS idx_lsync_item_run ON library_sync_item(run_id, status);
```

- `library_meta.schemaVersion` 更新为 `5`，并补 `UPDATE library_meta SET value='5' WHERE key='schemaVersion';`。
- `db-repair` 在 `migrate.ts` 的 `OPTIONAL_TABLES` 注册上述 3 张表及索引；迁移测试夹具使用 v4 数据库（`PRAGMA user_version=4`），升级后断言 `user_version=5`、`library_meta.schemaVersion='5'`、旧行保留、3 张新表存在。
- 运行计数口径由 items 表聚合刷新：`total` = 本轮对象数；`succeeded/failed/ambiguous/skipped/cancelled` = 对应状态 item 数；`done = total − count(status IN ('pending','classifying','classified','querying'))`（`choosing` 计入 done 且不计入 ambiguous）；retry 创建新 run，不修改旧 run 的计数。

## 10. API

均走 `requireSession`；请求/响应不返回 API Key。

| 方法与路径 | 说明 |
|---|---|
| `POST /api/library/deepseek-sync/preview` | body `{ mode: 'incremental' \| 'full' }`；不调用 DeepSeek，返回计划摘要（对象数、按类型计数、预计分类/详情批次数、token 估算区间）供二次确认弹窗展示 |
| `POST /api/library/deepseek-sync/start` | body `{ mode: 'incremental' \| 'full', maxRequests?: number }`；未配置 Key 返回 400 `not_configured`（复用现有常量）；已有运行返回 409 `E_SYNC_RUNNING`；非法 mode 返回 400 `E_INVALID_MODE`；成功 200 `{ runId }` |
| `GET /api/library/deepseek-sync/state` | 返回 `{ active: SyncRunVM \| null, latest: SyncRunVM \| null, pendingChoices: PendingChoice[], runs: SyncRunVM[] }`；`pendingChoices` 来自全局 `library_deepseek_sync.status='ambiguous'`（排除正在 choosing 的 key） |
| `GET /api/library/deepseek-sync/items?runId=&status=&page=&pageSize=` | 返回 `ListBlock<SyncItemVM>`（沿用 query.ts 的 `ListBlock` 契约：`items/total/page/pageSize/counts`）；`status` 可选过滤 |
| `POST /api/library/deepseek-sync/choose` | body `{ key: string, candidate: CandidateInput }`；提交后立即返回 200 `{ key, status: 'choosing' }`，后台执行二次查询；`key` 非 ambiguous/不存在返回 404 `E_AMBIGUOUS_NOT_FOUND`；候选与已存候选不匹配返回 422 `E_CANDIDATE_INVALID`；同 key 正在 choosing 返回 409 `E_CHOOSE_IN_PROGRESS` |
| `POST /api/library/deepseek-sync/:runId/cancel` | 取消运行；run 不存在返回 404 `E_RUN_NOT_FOUND`；非 running 返回 409 `E_RUN_NOT_RUNNING`；成功 200 `{ ok: true }` |
| `POST /api/library/deepseek-sync/:runId/retry` | 对指定 run 的可重试项（failed / cancelled / ambiguous / 未完成 pending）创建新 run；已有运行返回 409 `E_SYNC_RUNNING`；run 不存在 404 `E_RUN_NOT_FOUND`；无可重试项返回 200 `{ runId: null, count: 0 }`；否则 200 `{ runId, count }` |

类型定义（前后端与测试共用字段名）：

```ts
interface SyncRunVM {
  id: string
  mode: 'incremental' | 'full'
  status: 'running' | 'succeeded' | 'cancelled' | 'failed' | 'interrupted'
  total: number
  done: number
  succeeded: number
  failed: number
  ambiguous: number
  skipped: number
  cancelled: number
  error: string | null
  startedAt: number
  finishedAt: number | null
}

interface SyncItemVM {
  runId: string
  key: string
  label: string
  kind: string | null
  stage: 'classify' | 'detail' | 'done'
  status: 'pending' | 'classifying' | 'classified' | 'querying' | 'choosing' | 'success' | 'ambiguous' | 'failed' | 'skipped' | 'cancelled'
  error: string | null
  attempts: number
  updatedAt: number
}

interface CandidateInput {
  title: string
  foreignName: string | null
  year: number | null
  type: string
  overview: string | null
}

interface PendingChoice {
  key: string
  label: string
  localTitle: string | null
  candidates: CandidateInput[]
}

interface SyncPreviewVM {
  mode: 'incremental' | 'full'
  roots: number
  episodes: number
  unboundFiles: number
  objects: number
  byKind: Record<string, number>
  estimatedBatches: { classify: number; detail: number }
  estimatedTokens: { min: number; max: number }
}
```

错误响应统一格式 `{ error: string, message: string }`；错误码表：`not_configured`(400)、`E_INVALID_MODE`(400)、`E_SYNC_RUNNING`(409)、`E_RUN_NOT_FOUND`(404)、`E_RUN_NOT_RUNNING`(409)、`E_AMBIGUOUS_NOT_FOUND`(404)、`E_CANDIDATE_INVALID`(422)、`E_CHOOSE_IN_PROGRESS`(409)、`E_DEEPSEEK_UNAUTHORIZED`(402/记录在 run.error)、`E_REQUEST_LIMIT`、`E_SHARD_BUILD_FAILED`、`E_STILL_AMBIGUOUS`、`E_NOT_FOUND`。

## 11. 页面与交互

### 11.1 资源页

- 资源页挂载或窗口 re-focus 时调用 `GET /api/settings/deepseek` 读取 `configured`；若 start 返回 400 `not_configured` 也立即置为禁用。
- 顶栏在「重建索引」旁新增两个按钮：
  - `增量同步所有IP信息`：直接调用 `start({ mode:'incremental' })`，成功后跳转 `/ip-sync`。
  - `重新同步所有IP信息`：先调用 `POST /preview { mode:'full' }`，在二次确认弹窗展示作品根数 / 集数 / 未绑定文件数 / 对象总数 / 预计分类批次数 / 详情批次数 / token 估算区间，并说明会覆盖模型返回的所有非空字段并消耗 DeepSeek token；确认后调用 `start({ mode:'full' })` 并跳转 `/ip-sync`；取消或 preview 失败不启动。
- DeepSeek 未配置时两个按钮禁用，tooltip/提示文案「请先在设置页配置 DeepSeek API Key」。
- 同步运行中再次点击：捕获 409 `E_SYNC_RUNNING` 或查询 state 发现已有 active run 时，提示「已有同步运行中」并跳转 `/ip-sync`，不重复启动。

### 11.2 IP 同步中心（`/ip-sync`）

- 侧栏新增入口「IP 同步」（放在「上传中心」之后）；侧栏移除「抓取」入口。
- 内容：
  - 顶部当前/最近运行卡片：模式、状态、进度条（`done/total`）、成功 / 失败 / 待选择 / 跳过 / 取消计数、取消与重试按钮；
  - 待选择列表：显示对象名与候选数，点击重新打开候选弹窗；已 dismissed 的 key 仍在此列表可见；
  - 对象明细表：名称、类型、阶段、状态、错误摘要；
  - 历史运行列表可切换查看；
  - 无运行时空态。
- 轮询 `state`（统一轮询 hook）：存在 `active` 运行（`active.status='running'`）时每 2 秒轮询；`active=null` 后立即停止轮询，重新进入页面、切换历史运行、点击 retry 或 choose 后重新拉取一次（若又产生运行则重启 2 秒轮询）。
- 候选弹窗：单选列表；确认调用 `POST /choose` 并显示「正在按所选候选重新查询」，期间该 key 不出现在 pendingChoices；关闭弹窗时把 key 记入当前页面会话的 dismissed 集合，不立即重弹，只在待选择列表保留入口；重新进入页面恢复自动弹出。

### 11.3 抓取入口停用

- `NAV_GROUPS` 中抓取组标记 `hidden: true` 并从侧栏渲染列表过滤掉；`/crawler`、`/recipes` 代码与路由保留，`navGroupOf('/crawler' | '/recipes')` 仍返回 `crawler`（由于菜单项隐藏，直达 URL 时不高亮任何菜单项）。
- 概览页移除所有抓取入口：`开始抓取` 按钮文案改为 `IP 同步` 并 `navigate('/ip-sync')`；`overview.stat-pending` 抓取待确认统计卡从概览移除，不再提供 `/crawler` 跳转。
- `main/index.ts` **保留** `CrawlerSupervisor` 启动与旧 `/api/crawler/*` API、旧数据（保证旧 API 可用），但 PC 界面不再有新建抓取入口；crawler 只在显式调用旧 API 时运行，无后台自动抓取调度。
- 需同步修改既有测试与导航文件：`layouts/menu.ts`（hidden 标记与 navGroupOf）、`layouts/app-shell.test.tsx`（菜单项含 ip-sync、无 crawler；`/crawler`/`/recipes` 不高亮）、`routes-config.test.ts`（业务路由新增 `/ip-sync`，业务路由共 10 条；shell 子路由含 `/ip-sync`）、`pages/overview/overview.test.tsx`（抓取按钮改为 IP 同步、移除 pending 卡）。
- 设置页不变；资源页其他功能与上传中心不变。

## 12. 取消、中断与恢复

- **取消**：通过 AbortController 立即中断在途 fetch 与退避 sleep，停止派发新请求；在途批内对象与未执行项标记 `cancelled`；已完成项保留；run.status=`cancelled`、error=`null`、finished_at 写入；若有写入则收尾重建分片（按 8.4 仅在 changed 时升 dataVersion）。
- **401/403 鉴权失败**：立即中断并停止派发；在途项记 `failed`（error=`E_DEEPSEEK_UNAUTHORIZED`），未执行项记 `cancelled`；run.status=`failed`、error=`E_DEEPSEEK_UNAUTHORIZED`；已完成项与写入保留并收尾重建分片（如 changed）。
- **应用退出/崩溃**：服务初始化时把仍为 `running` 的 run 标记为 `interrupted`（error=`E_INTERRUPTED`）；把仍为 `choosing` 的 item 回退为 `ambiguous`（同步表保持 ambiguous，候选仍可重新选择）；启动逻辑挂在 main 进程 service 初始化处，需有单测直接调用初始化函数验证。
- **增量同步过滤**：
  - `status IN ('success','skipped')` 跳过；
  - `status='ambiguous'` 复用已存 `candidates_json` 回填待选择，不调用 DeepSeek；
  - `status='failed'` 且 `fail_count < 3` 重试；`fail_count >= 3` 跳过直到手动 retry 或全量同步；
  - 无记录、上次取消/中断/未完成对象进入同步；
  - 成功时 `fail_count=0`；失败时 `fail_count = fail_count + 1`。
- **全量同步**：复用已缓存分类结果（`kind` 非空且非 `unknown` 不重新分类）；`unknown` 清空缓存分类后重新分类（用于恢复误判）；仅无分类缓存的对象发分类请求；对所有非 unknown 查询对象重新查详情并覆盖。DeepSeek 配置不可用时拒绝启动。
- **重试**：`retry` 创建新 run，仅包含指定旧 run 中可重试项（failed / cancelled / ambiguous / 未完成 pending）；不修改旧 run 计数；旧 run 中已 success 的不重查。
- 单对象写库使用事务；写库失败该对象标记 failed、`fail_count+1`，不影响其他对象。
- 收尾 `buildShards` 失败：DB 写入保留、旧分片保留，run.status=`failed`、error=`E_SHARD_BUILD_FAILED`，可通过 retry 重试。

## 13. 安全与隐私

- DeepSeek API Key 仅由 main 进程 `DeepSeekConfig` 持有，不进入请求体、任务表、日志、preview 响应或同步中心响应。
- 同步接口全部 `requireSession` 鉴权；渲染进程只调用本地 API。
- 不在提示词中传递用户本地路径（只传文件名/标题线索）。
- 日志不打印完整响应正文；错误响应只返回错误码与摘要，不回显 Key 或请求头。

## 14. 测试与验收

### 14.1 后端单测（夹具矩阵）

| 夹具 | 输入 | 预期 |
|---|---|---|
| 同前缀去重 | `九门.E01.mkv`、`九门.E02.mkv` + role=subtitle/track 物料 | 1 个 tvseries 根 + 2 个集对象；物料不单独进查询对象；同一集多版本/物料归并 1 集 |
| 六类分类 | 模拟分类响应分别返回 movie/tvseries/shortVideo/music/audiobook/unknown | 前五类进入对应 schema；episode 仅从 tvseries 派生；unknown → `status='skipped'`，不发详情请求 |
| 美剧单集差异 | 《权力的游戏》S07E01/E02 模拟响应：两集导演与客串演员不同；E02 缺 `overview` | 根写 TVSeries；E01/E02 各自 Episode 保留不同导演/出演；E02 读取/分片投影回退剧集 overview；E01 自身值不被覆盖 |
| 未绑定文件 | 无 IP 的 `九门.E01.mkv` + 同前缀物料；以及一个已绑定同名 IP 的未绑定文件 | 前者成功建 tvseries/season/episode + 边 + 绑定；后者在计划阶段直接绑定，不发 DeepSeek 请求 |
| 多候选 | `ambiguous` 候选 2 个 → choose → 二次 `ok`；另测二次仍 `ambiguous` | 第一次不写库；choose 后写库覆盖；二次仍多候选统一 `failed`（`E_STILL_AMBIGUOUS`）不写库 |
| 空值与空数组 | 已有 title/year/overview/directors/tags；模拟返回 `null` / `[]` | 已有值保持不变；返回非空数组才按集合替换 |
| 新建 id / 稳定 key | 文件名解析 title/year 与模型返回值不同；同步后再跑增量 | 新 IP id 按文件名解析计算；`library_deepseek_sync.ip_id` 映射稳定，二次增量 key 不变、0 请求 |
| 失败/取消/重试 | 详情失败、401、退避中取消、运行中崩溃、shard build 抛错 | 401：run.failed + error=E_DEEPSEEK_UNAUTHORIZED、在途 failed、未执行 cancelled；取消中断 fetch/sleep 并 cancelled；启动把 running→interrupted、choosing→ambiguous；shard 失败 run.failed + error=E_SHARD_BUILD_FAILED 旧分片保留 |

其余必须断言：

- `syncKeyOf` 表驱动：年份缺失 `0000`、季集补零、`|` 转义、全半角/空格/大小写折叠、`E01` 与 `S01E01` 归一结果；同一输入始终同 key。
- 分类缓存：分类成功/详情失败写 `kind` + `status='failed'`；重跑只请求详情不请求分类；unknown 增量不再分类，全量会重新分类一次以恢复误判。
- 增量：跳过 success/skipped；ambiguous 复用 candidates 不发请求；failed `fail_count<3` 重试、达 3 跳过；新增集只查新增集 key；全量复用分类缓存。
- 批次算法：1/4/5/6/7/20/21 个对象与跨剧集输入按 key 升序切片为每批 5（余数入末批）；截断直接 5→3+2，不原批重试；每子批独立 3 次尝试。
- 限频：并发恒 1；请求间隔 ≥1.2s；每批最多 3 次尝试、退避 2s→5s；429 `Retry-After` 优先且封顶 30s；请求体含 `max_tokens`。
- 写入：`cast` 经 `addCredit`+`rebuildCastPairs`（不直写 `library_cast_pair`），检查 `library_credit`/`library_cast_pair`/`library_person`；directors role=director、voicers role=voicer；标签经 `tagIdOf` 写入、二次同步 id 稳定；`origin` 节点 kind/边 `ip_origin`、作者 role=author、二次同步清理孤儿原著；album 节点 + `album_item` 边；`TVSeries` 不写 tags，剧集根 tags 落到叶子、单集 tags 替换基线。
- 覆盖重放：DeepSeek 写回 `title/year/overview` → 运行 `bindAll` → 值保持（`mergeOverride:*` 生效）；旧 IP id 不变；单对象写库失败事务回滚且标 failed。
- 分片投影：`collectShardPayload` 输出 `person` / `origin` / `album` 节点、`ip_director` / `ip_voicer` / `ip_origin` / `album_item` 边、`cast_pair`；episode/season 缺失字段与人物关系按 §8.2 回退投影（有自身值优先）；`PLAYABLE_IP_KINDS` 不含 origin/person/album；同步结束只 `buildShards` 一次、`changed=false` 时不升 `dataVersion`。
- 原著详情：`getIpDetail` 对挂有 `ip_origin` 边的作品返回原著 `title` 与作者名（来自 `library_credit role='author'`）；无原著边返回空对象/`null`，不报错。
- 计数口径：构造各状态 item，断言 `done = total − active(pending/classifying/classified/querying)`、各计数与公式一致；retry 新 run 不修改旧 run。
- DB 迁移：v4 夹具升级到 v5，`user_version=5`、`library_meta.schemaVersion='5'`、3 张新表存在、旧数据保留、`db-repair` 补表；迁移 `OPTIONAL_TABLES` 清单与 `migrate.ts` 测试。

### 14.2 API 测试（错误码矩阵）

- `preview`：返回对象/批次/token 估算字段；不调用 DeepSeek、不返回 Key。
- `start`：未配置 400 `not_configured`、非法 mode 400 `E_INVALID_MODE`、运行中 409 `E_SYNC_RUNNING`、鉴权 401、成功返回 `{runId}`；`maxRequests` 达上限运行以 `E_REQUEST_LIMIT` 收尾。
- `state`：active/latest/runs/pendingChoices；pendingChoices 排除 choosing；已 ambiguous 的 key 在增量后仍可见且不发请求。
- `items`：`ListBlock` 结构、runId/status/page 参数与分页。
- `choose`：404 `E_AMBIGUOUS_NOT_FOUND`、422 `E_CANDIDATE_INVALID`、409 `E_CHOOSE_IN_PROGRESS`、成功返回 choosing 且后台完成后状态更新（success/failed）、二次 ambiguous 记 failed。
- `cancel`：404 `E_RUN_NOT_FOUND`、409 `E_RUN_NOT_RUNNING`、运行中取消后 run.status=cancelled 与 item 取消计数。
- `retry`：409 `E_SYNC_RUNNING`、404 `E_RUN_NOT_FOUND`、无重试项返回 `{runId:null,count:0}`、有则创建新 run 且不重查旧 success。
- 响应、错误、日志、任务表、preview 均不含 DeepSeek Key。

### 14.3 前端测试

- 资源页两个按钮：挂载调用 `/api/settings/deepseek`；未配置禁用；收到 400 `not_configured` 置禁用；incremental 直接 start；full 先 preview 并展示计数/批次/token 估算，确认后才 start 并跳 `/ip-sync`；409 `E_SYNC_RUNNING` 提示并跳 `/ip-sync`。
- IP 同步中心：进度、计数、取消、重试、历史切换；轮询在 active 运行存在时每 2 秒、active=null 停止；候选弹窗自动弹出、确认调用 `/choose`、关闭记 dismissed 不再自动弹、待选择列表仍可手动打开。
- 侧栏含「IP 同步」、无「抓取」；`/ip-sync` 高亮；`/crawler`、`/recipes` 直达不高亮；概览页无抓取按钮、改为跳 `/ip-sync`、无 pending 卡。
- 资源详情抽屉：作品带原著时渲染「原著」行（原著标题 + 作者名），无原著时不显示该行。
- 既有用例修改：`layouts/app-shell.test.tsx`、`routes-config.test.ts`（业务路由 10 条含 `/ip-sync`、shell 子路由）、`pages/overview/overview.test.tsx`、`layouts/menu.ts`；上传中心、资源页、设置页、parity 回归。

### 14.4 验收

- `pnpm check` 全绿（typecheck、生成检查、pc/crawler 测试、web vitest、parity）；涉及 Android 分片兼容时追加既有 `cd apps\android; .\gradlew.bat testDebugUnitTest`（若环境可用则跑，不可用记录原因）。
- 手动验收：
  1. 设置页配置 Key → 资源页两个按钮可用；
  2. 点击重新同步 → preview 显示对象/批次/估算 → 二次确认 → 跳 IP 同步中心并看到进度；
  3. 多候选弹窗选择 → choose → 二次查询后原信息更新；关闭弹窗不反复弹；
  4. 增量同步跳过成功/unknown/已达上限失败项，ambiguous 直接列待选不重查；
  5. 概览与侧栏无抓取入口，旧 `/crawler`、`/recipes` 路由与代码仍在。

## 15. 风险与边界

| 风险 | 处理 |
|---|---|
| DeepSeek 返回字段不全 | 空值不清空已有值；作品/单集每批固定 5 控制规模；截断直接拆批、非法 JSON 重试 1 次 |
| 多候选导致卡住 | ambiguous 持久化并复用候选不重查；不覆盖原值；choose 中间态防重；二次失败统一 failed 可 retry |
| 剧集每集导演/演员不同 | 剧集根查公共字段，已入库每集按同季每批 5 集查询单集导演/出演/简介/播出日期；只为库内存在的集请求 |
| 字幕/音轨被当作 IP 查询 | 按 `library_file.kind` 与 `library_binding.role` 过滤物料，不按文件名猜后缀 |
| 限流封禁 | 单并发 + 1.2s 最小间隔 + 每批 3 次尝试/退避 2s→5s + 429 Retry-After 封顶 30s |
| 误覆盖手工数据 | 仅非空返回字段覆盖；集合非空才替换；全量前 preview + 二次确认；`mergeOverride` 防 bindAll 回退 |
| 标题被覆盖后 key 漂移 | `library_deepseek_sync.ip_id` 稳定映射；key 仅由入库解析名生成 |
| 抓取功能误删 | 隐藏侧栏项与概览入口，保留代码、路由、旧 API、数据与 supervisor |
| 分片兼容性 | 沿用 Begin `person/origin` 节点与 `ip_director/ip_voicer/ip_origin/album_item` 边；PC 分片/Android 回归测试 |
| 一次运行误触发过多付费请求 | preview 展示对象/批次/token 估算；`start.maxRequests` 可选硬上限；截断不原批重试 |

## 16. 已定实现约束

1. 全量同步时模型返回空数组或缺失字段保留旧值，不清空已有信息。
2. 海报只保存 DeepSeek 返回的 URL 文本，不下载图片；本地缓存海报属于后续需求。
3. 抓取页面保留 URL 可访问但不从菜单进入，不自动重定向；概览抓取按钮改为「IP 同步」并跳 `/ip-sync`。
