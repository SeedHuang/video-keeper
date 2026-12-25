# 媒体库服务 · Android 端

手机侧**唯一的内容读服务**：IP 与物料的落库、聚合与分页、搜索与建议、存储管理。它不播放、不同步、不管账号——播放进度归 [播放记录服务](../playback/index.md)，同步归 [同步服务](../sync/index.md)，账号归 [用户服务](../user/index.md)。

数据来源是 PC 下发的 `ipinfo` 分片与 `manifest`；本服务只消费与查询，不生成内容、不回写 JSON。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 接收同步服务导入的 IP / 物料，维护索引 | 不生成分片、不算差异、不写同步基线 |
| 首页计数、六类入口、轮播、Tab 列表 | 不决定「哪台电脑该收什么」 |
| 聚合页：季 → 集、专辑 → 曲、有声书 → 章 | 不播放、不解码、不选轨道 |
| 搜索、建议、历史、范围过滤 | 不管理账号与会话 |
| 详情页头图与信息区 | 不写播放进度 |
| 存储管理：按作品 / 按文件、占用汇总 | 不删文件、不写排除清单 |

- **单写多读**：IP、物料、标签只由同步导入器写；页面、搜索、存储管理都只读。
- **可播口径唯一**：物料记录存在、文件存在且 `sync_state = 'synced'`；页面与服务不得各自解释。
- 内存不缓存全量列表：分页与计数都走 SQL，避免首页把整库读进内存。

## 二、对外接口

| 接口 | 返回 | 调用方 |
|---|---|---|
| `getQuickEntries()` | `IconButton[]` | 首页 |
| `getCarousel(scope)` | `CarouselVM` | 视频首页 / 音频首页 |
| `browse(scope, tab, sort, page)` | `PageResult<AnyCard \| RankRowVM>` | 视频首页 / 音频首页 |
| `getHomePlayback(perGroup)` | `SectionVM<PlaybackGroupVM>[]` | 首页（读 `playback_record` 回卷，不写进度） |
| `search(query, scope, sort, page)` | `PageResult<AnyCard \| ResultGroupVM>` | 搜索结果页 |
| `suggest(keyword, scope, limit)` | `SearchSuggestionVM[]` | 搜索页 |
| `getHistory(scope)` / `addHistory` / `removeHistory` / `clearHistory` | `string[]` | 搜索页 |
| `getDetail(ipId)` | `DetailPageData` | 视频详情 / 音频详情 |
| `getAlbumGroup(nodeId)` | `AlbumPageData` | 季 / 专辑 / 有声书聚合页 |
| `listStorage(view, filter, page)` | `PageResult<StorageRowVM>` | 同步中心 · 存储管理 |
| `getStorageSummary()` | `StorageSummaryVM` | 同步中心 |
| `getMaterials(ipId)` | 物料列表（视频 / 音轨 / 字幕 / 歌词） | 播放器、详情页、同步服务 |
| `importFragment(fragment)` | `Accepted(fragmentVersion)` 或 `Rejected(reason, code)`；`Rejected` 时不写基线 | **同步服务**（唯一写入口） |

- 所有接口都返回[页面契约](../../../types/android/pages.md)里的结构，不另造 DTO。
- `browse` 的 `scope` 用 `MediaCategory`：`tvseries` 按**季**出条、`music` 按曲、`album` 按专辑。
- `getHomePlayback` 只做聚合与回卷，进度值来自播放记录服务，本服务不写 `playback_record`。

### 2.1 查询口径

| 项 | 约定 |
|---|---|
| 可播 | 物料记录存在、文件存在且 `sync_state = 'synced'`，三者缺一不算（P6 裁定 2026-12-24 明确为三条） |
| 计数 | 按终端 IP 去重；季 / 专辑等分组节点各算 1 条 |
| 剧集粒度 | **季**：列表与搜索每季一条，`Season.num` 进标题；无季合成虚拟第 1 季 |
| 专辑粒度 | 一个 Album 一条；有声书与音乐专辑靠子项 `content_type` 区分 |
| 排序 | `recent` = `created_at` 降序；`name` = `zh_name` 拼音升序；`relevance` 仅在搜索用 |
| 搜索高亮 | 只标 `zh_name` / `foreign_name`，不标副行；拼音命中时高亮原文 |
| 建议 | 最多 5 条，只取标题与拼音命中，按 `relevance` 同规则排序 |
| `relevance` 档位 | 标题开头 > 标题包含 > 拼音命中 > 其他字段（人物、标签、剧集 / 专辑名）；同档按 `created_at` 降序 |
| 搜索字段 | 标题 / 外文 / 拼音走 `ip_fts`；人物、标签、剧集名 / 专辑名走辅助匹配（`cast_pair` / `ip_tag` / `ip_edge`）回表，合并候选后按 IP 去重 |
| 分页 | `offset/limit`，默认 20；`total` 为当前筛选下的去重总数 |

## 三、表结构（SQLite / Room）

```sql
-- IP 节点：可播 IP 与分组节点共用一张表，用 kind 区分
CREATE TABLE ip_node (
  id            TEXT PRIMARY KEY,              -- UUID
  kind          TEXT NOT NULL,                 -- movie | episode | shortVideo | music | audiobook
                                               -- | tvseries | season | album | origin | person
  content_type  TEXT,                          -- 仅终端 IP：movie | episode | shortVideo | music | audiobook
  zh_name       TEXT NOT NULL,
  foreign_name  TEXT,
  poster        TEXT,                          -- 相对路径或 URL
  num           INTEGER,                       -- season.num / episode.num / music.num / audiobook.num
  is_character  INTEGER NOT NULL DEFAULT 0,    -- person 专用：虚构角色为 1
  year          INTEGER,                       -- 年份（2026-12-25 修订：Q-3）
  overview      TEXT,                          -- 简介，缺省 NULL 不编造（2026-12-25 修订：Q-3）
  air_date      TEXT,                          -- 播出日期 YYYY-MM-DD，仅 episode（2026-12-25 修订：Q-5）
  created_at    INTEGER NOT NULL,              -- UTC 毫秒
  updated_at    INTEGER NOT NULL               -- UTC 毫秒
);
CREATE INDEX idx_ip_kind ON ip_node(kind);
CREATE INDEX idx_ip_content_type ON ip_node(content_type);
CREATE INDEX idx_ip_created ON ip_node(created_at DESC);

-- 层级与引用关系：一张边表覆盖所有父子与引用，不为每种关系建表
CREATE TABLE ip_edge (
  parent_id  TEXT NOT NULL,                    -- 剧集 / 季 / 专辑 / IP
  child_id   TEXT NOT NULL,                    -- 季 / 集 / 曲 / 章 / 原著 / 人物
  relation   TEXT NOT NULL,                    -- series_season | season_episode | album_item
                                               -- | ip_origin | ip_director | ip_voicer
  ord        INTEGER NOT NULL DEFAULT 0,       -- 同层排序（集号 / 曲序）
  PRIMARY KEY (parent_id, child_id, relation)
);
CREATE INDEX idx_edge_child ON ip_edge(child_id, relation);

-- 出演关系：角色与演员成对存在，AI 作品可只有角色，本人出演可只有演员
CREATE TABLE cast_pair (
  id            TEXT PRIMARY KEY,
  ip_id         TEXT NOT NULL,
  character_id  TEXT,
  actor_id      TEXT,
  role          TEXT,                          -- 主演 / 配角 / 客串 / 龙套 / 本人 / 旁白（2026-12-25 修订：Q-4）
  ord           INTEGER NOT NULL DEFAULT 0,    -- 番位，1 起（2026-12-25 修订：Q-4）
  CHECK (character_id IS NOT NULL OR actor_id IS NOT NULL)
);
CREATE INDEX idx_cast_ip ON cast_pair(ip_id);

-- 标签与维度
CREATE TABLE tag (
  id           TEXT PRIMARY KEY,
  zh_name      TEXT NOT NULL,
  foreign_name TEXT
);
CREATE TABLE dimension (
  id           TEXT PRIMARY KEY,
  zh_name      TEXT NOT NULL,
  foreign_name TEXT
);
CREATE TABLE tag_dimension (
  tag_id       TEXT NOT NULL,
  dimension_id TEXT NOT NULL,
  PRIMARY KEY (tag_id, dimension_id)
);
CREATE TABLE ip_tag (
  ip_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (ip_id, tag_id)
);

-- 物料（文件）：视频、音轨、字幕/歌词共用；sync_state 由同步服务写
CREATE TABLE material (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL,                -- video | audio | subtitle
  format         TEXT NOT NULL,                -- MP4 / MKV / FLAC / SRT / LRC …
  name           TEXT NOT NULL,                -- 文件名（不含目录），列表展示用
  path           TEXT NOT NULL UNIQUE,         -- 相对 resource 的路径
  size_bytes     INTEGER NOT NULL,
  duration_ms    INTEGER,                      -- 字幕与歌词为空
  hash           TEXT NOT NULL,
  lang           TEXT,                         -- 音轨 / 字幕语种
  is_director    INTEGER NOT NULL DEFAULT 0,   -- 导演评论音轨
  sync_state     TEXT NOT NULL DEFAULT 'pending', -- pending | synced | missing（同步服务写）
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX idx_material_kind ON material(kind, sync_state);

-- 物料绑定：一条物料按 role 绑定到 IP；同一 IP 可有多条音轨与字幕
CREATE TABLE material_binding (
  material_id TEXT NOT NULL,
  ip_id       TEXT NOT NULL,
  role        TEXT NOT NULL,                   -- primary | track | subtitle | lyric
  ord         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (material_id)                     -- 一条物料只绑一个 IP（与 types/file.md 一对一一致）
);
CREATE INDEX idx_binding_ip ON material_binding(ip_id, role);

-- 搜索历史：本地状态，不上传、不参与同步
CREATE TABLE search_history (
  word   TEXT NOT NULL,
  scope  TEXT NOT NULL,                        -- all | video | sound | MediaCategory
  at     INTEGER NOT NULL,                     -- UTC 毫秒
  PRIMARY KEY (word, scope)
);
CREATE INDEX idx_history_scope ON search_history(scope, at DESC);

-- 库元信息：分片版本、导入时间、schema 版本
CREATE TABLE library_meta (
  key   TEXT PRIMARY KEY,                      -- schemaVersion | fragmentVersion:{type} | lastImportAt
  value TEXT NOT NULL
);

-- 全文索引：标题、外文名、拼音全拼、首字母
-- P6 裁定（2026-12-24）：Android 侧用 Room @Fts4（minSdk 26 不保证 FTS5），字段不变
CREATE VIRTUAL TABLE ip_fts USING fts4(
  ip_id,
  zh_name,
  foreign_name,
  pinyin,
  initials
);
```

### 3.1 表关系

外键在 SQLite 里是**逻辑关系**（DDL 未写 `FOREIGN KEY`，靠导入事务保证一致）：

```mermaid
erDiagram
    ip_node {
        TEXT id PK
        TEXT kind
        TEXT content_type
    }
    ip_edge
    cast_pair
    tag {
        TEXT id PK
        TEXT zh_name
    }
    dimension {
        TEXT id PK
        TEXT zh_name
    }
    tag_dimension
    ip_tag
    material {
        TEXT id PK
        TEXT kind
        TEXT sync_state
    }
    material_binding
    search_history
    library_meta {
        TEXT key PK
        TEXT value
    }

    ip_node ||--o{ ip_edge : "parent_id"
    ip_node ||--o{ ip_edge : "child_id"
    ip_node ||--o{ cast_pair : "ip_id"
    ip_node ||--o{ cast_pair : "character_id"
    ip_node ||--o{ cast_pair : "actor_id"
    ip_node ||--o{ ip_tag : "ip_id"
    tag ||--o{ ip_tag : "tag_id"
    tag ||--o{ tag_dimension : "tag_id"
    dimension ||--o{ tag_dimension : "dimension_id"
    material ||--o{ material_binding : "material_id"
    ip_node ||--o{ material_binding : "ip_id"
```

- **`ip_edge` 是自引用边表**：`parent_id` 与 `child_id` 都指向 `ip_node`，`relation` 决定语义（`series_season` / `season_episode` / `album_item` / `ip_origin` / `ip_director` / `ip_voicer`），一张表同时覆盖层级与引用。
- **`cast_pair` 三列都指向 `ip_node`**：`ip_id` 是被标注的 IP，`character_id` 是虚构角色，`actor_id` 是真人；两者至少填一个，AI 作品可只有角色。
- **`material_binding` 是物料到 IP 的单向绑定**：一条物料只绑一个 IP（主键 `material_id`），`role` 区分 `primary`（主物料）/ `track`（音轨）/ `subtitle`（字幕）/ `lyric`（歌词）；同一 IP 可有多条音轨与字幕。
- **`ip_tag` 与 `tag_dimension`** 都是纯连接表：标签挂 IP、标签归属维度，标签与维度不直接互指。
- **`ip_fts` 不在图里**：FTS4 虚拟表（P6 裁定，2026-12-24），一行对应一个 `ip_node`，`zh_name` 入库前按单字空格切分，由导入器重建，不是外键表。
- **`search_history` / `library_meta` 独立**：前者是本地搜索历史（`word + scope` 主键），后者是分片版本 / schema 版本，都不与内容表建外键。

## 四、关键查询

| 场景 | 走法 |
|---|---|
| 首页六类计数 | `ip_node` 按 `kind/content_type` + 存在 `material_binding → material.sync_state='synced'` |
| 季列表 | `kind='season'`，按 `created_at DESC`；`num` 与 `parent` 剧名拼标题 |
| 专辑列表 | `kind='album'`，子项 `music` / `audiobook` 至少一条可播 |
| 聚合页子项 | `ip_edge(parent_id=nodeId, relation='season_episode'/'album_item')` 按 `ord` |
| 搜索 | `ip_fts MATCH` 取标题候选；人物 / 标签 / 剧集名 / 专辑名走 `cast_pair` / `ip_tag` / `ip_edge` 回表，合并候选后按 `relevance` 排序 |
| 建议 | `ip_fts` 前缀匹配，取 5 条，命中串换算成高亮区间 |
| 存储按作品 | `material_binding` 按 `ip_id` 聚合 `size_bytes`，勾选删除时下钻到物料 |
| 存储按文件 | `material` 直接分页，带 `ip_id` 与时长 |

> 无季剧集的「虚拟第 1 季」由 PC 生成分片时落为真实 `season` 节点（`num=1`，`ip_` + hash(kind + 上级 id + 季号)），该节点落 ip_node，与 [album 页](../../../ui/android/pages/album/index.md) 的规则一致。（2026-12-25 修订：Q-2，原「查询层合成、不落 ip_node」条款废止）

## 五、数据所有权

| 表 | 写方 | 读方 |
|---|---|---|
| `ip_node` / `ip_edge` / `cast_pair` / `tag*` / `ip_tag` | 媒体库（导入器） | 媒体库、播放记录、同步中心 |
| `material` / `material_binding` | 媒体库（导入器）；`sync_state` 由同步服务改 | 全部 |
| `search_history` | 媒体库（搜索页命令） | 搜索页 |
| `library_meta` | 媒体库 | 同步导入器 |
| `ip_fts` | 媒体库（随导入重建对应片段） | 媒体库 |

- 同步导入只重导**变化的分片**：按 `library_meta.fragmentVersion:{type}` 比对，未变的分片不重建索引。
- 导入在事务里完成：先写 `ip_node` / `ip_edge`，再写物料与绑定，最后重建该类型的 FTS 片段；失败整片回滚。

## 六、异常

| 场景 | 处理 |
|---|---|
| 分片格式不合法 | 整片拒绝，保留旧库，返回失败给同步服务；不写入半片数据 |
| 物料文件缺失 | 同步服务的阶段 1.5（本地巡检）对本地已 `synced` 物料做 `stat` 巡检，缺失则置 `missing`；查询侧过滤，不删记录 |
| FTS 与主表不一致 | 启动时校验行数，不一致则重建该类型片段 |
| 分页 offset 越界 | 返回空页与 `hasMore=false`，不报错 |
| 无效 scope | 按 `all` 处理，不报错 |

## 七、与其它文档

| 文档 | 关系 |
|---|---|
| [页面契约 · 首页](../../../types/android/pages.md) | `HomePageData` 等页面结构 |
| [通用视图层](../../../types/android/ui.md) | 分页、分组、`AnyCard`、`StorageRowVM` |
| [IP 层](../../../types/ip.md) / [文件层](../../../types/file.md) | 实体字段来源 |
| [同步服务](../sync/index.md) | 分片导入、可播状态、库重建的触发方 |
| [播放记录服务](../playback/index.md) | 读 IP 与物料；写进度，不写库表 |
| [配置服务](../config/index.md) | 本机覆盖与安全开关 |
| [同步中心](../../../ui/android/pages/syncCenter/index.md) | 存储管理的展示层 |
