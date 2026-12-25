# 资源库服务 · PC 端

PC 端的**资源库**：扫描 `resource`、探测媒体、维护物料与绑定、生成 `ipinfo` 分片、合并抓取结果。它是 `resource` 的唯一业务写方，也是「文件变成可同步数据」的唯一入口。

它不跑同步任务、不解码播放、不抓网页；与手机媒体库的差别是**生成侧 vs 导入侧**：手机消费分片，PC 生产分片。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 监听白名单目录，产出候选物料 | 不做同步任务、不算差异、不写手机库 |
| 调 `ffprobe` 探测容器、编码、音轨、字幕轨、HDR | 不播放、不预览、不转码（转码属 [core/pc](../../../core/pc/index.md)） |
| 物料与 IP 绑定（主物料 / 音轨 / 字幕 / 歌词） | 不决定手机能不能播、不下发播放策略 |
| 生成 `ipinfo` 分片与 `meta.json`，维护 `dataVersion` | 不抓网页、不下载字幕（属 [抓取服务](../crawler/index.md)） |
| 合并抓取结果、写库并重新分片 | 不删除手机文件、不发删除事件（由同步服务发） |
| 统计占用、执行删除、给同步提供删除通知 | 不维护排除清单 |

- **文件与分片是权威**：`resource` 上的文件与 `ipinfo` 里的元数据是真相；`library_*` 表是查询索引，删了可重建，但**手工绑定与孤立物料的指定关系会丢**，需要随库备份。
- **没有 resource 目录就不扫描**：不设默认目录，也不空跑（见 [resource-management.md](../../../resource-management.md)）。
- **探测失败不阻塞入库**：物料先以 `pending` 落库，后续补探；不能因为一个坏文件让整次扫描失败。

## 二、目录与身份

| 目录 | 内容 | 写方 |
|---|---|---|
| `resource/media/video` | 视频 | 用户 / 本服务（删除、改名） |
| `resource/media/audio` | 音频 | 同上 |
| `resource/media/subtitles` | 外挂字幕、歌词 | 用户 / 抓取服务落盘 / 本服务 |
| `resource/ipinfo/data` | 元数据分片 | 只由本服务 |
| `resource/ipinfo/images` | 海报等图片 | 用户 / 抓取服务 |
| `resource/config` | 下行配置 | 只由配置服务 |

身份规则固定，保证两台 PC 对同一内容算出同一个 id，避免手机侧出现重复 IP：

| 对象 | id 规则 | 说明 |
|---|---|---|
| 终端 IP | `ip_` + hash(`kind` + 规范化标题 + 年份 + 季集号) | 电影用片名+年份；集用剧名+季+集 |
| 分组节点（季 / 专辑） | `ip_` + hash(`kind` + 上级 id + 序号 / 名称) | 季用剧 id + 季号 |
| 物料 | `mat_` + hash(相对 `resource` 的路径) | 路径即身份；改名视为旧删新增 |

- 规范化标题：去空格、全角转半角、统一大小写；**不做拼音或翻译**，否则两台 PC 会算出不同 id。
- 改名或移动目录 = 删除旧物料 + 新增物料，删除事件由同步服务按路径发出。

## 三、扫描与监听

| 项 | 约定 |
|---|---|
| 全量扫描 | 启动时一次；之后每小时对账一次，补 watcher 漏掉的事件 |
| 增量监听 | 监听 `media/` 三个子目录；30 秒合并窗口后再处理，避免复制大文件触发风暴 |
| 忽略 | `.part`、`.conflict-*`、隐藏文件、`ipinfo/` 自身、临时目录 |
| 候选判定 | 扩展名白名单 + 大小 > 0；不靠内容嗅探决定是否入库 |
| 并发 | 探测并发 2；大文件（≥ 4 GB）单列队列，不阻塞小文件 |
| 暂停 | 批量导入时可暂停扫描，队列保留；恢复后从 `library_meta.lastScanAt` 续 |
| 变更类型 | 新增 / 修改（size 或 mtime 变）/ 删除 / 改名（旧路径消失 + 新路径出现） |

- 扫描只产出「候选物料」，探测成功才 `usable`；未探测完的物料可以被列表展示，但不下发到分片。
- watcher 丢失（休眠、网络盘）不告警，靠每小时对账自愈。

## 四、探测与归一

| 字段 | 来源 | 用途 |
|---|---|---|
| 容器 / 时长 / 总码率 | `ffprobe -show_format` | 展示与分片 |
| 视频编码 / profile / 分辨率 / 帧率 / 位深 | `-show_streams` | 卡片徽标、手机端可播判断 |
| HDR | `color_transfer`（`smpte2084` / `arib-std-b67`）、Dolby Vision side data | HDR / 杜比视界徽标 |
| 音轨 | 每条流的 `index`、`codec_name`、`channels`、`language`、`disposition.default` | 多音轨清单 |
| 内嵌字幕轨 | `codec_type=subtitle` | 与外部字幕合并展示，不单独建物料 |
| 外挂字幕 | 文件名解析 `*.zh.srt` / `*.en.ass` | 语言与绑定 |

- **探测缓存键**：`path + size + mtime`；三者不变不重探。
- **归一**：容器与编码映射到 [types/file.md](../../../types/file.md) 的枚举；未知值保留原串并标 `unsupported`，不猜。
- **内嵌音轨不建 `material`**：一条视频物料带 `tracks_json`；只有外挂音轨文件才建 `kind=audio`、`role=track` 的物料。
- **探测失败**：`probe_state=failed` + 原因；不写分片，不算删除，界面上可单条重试。
- **不判断「手机能不能播」**：PC 只如实描述格式，可播性由 [Android 播放核心](../../../core/android/index.md) 决定。

## 五、物料与绑定

| 规则 | 约定 |
|---|---|
| 视频 | 扩展名白名单内的文件，探测成功后 `role=primary` 绑到自身 IP |
| 音频 | 同上，`kind=audio`、`role=primary` |
| 外挂字幕 | 与同目录视频**同名或同前缀**才自动绑定，`role=subtitle`；语言从文件名后缀取，取不到标 `und` |
| 歌词 | `.lrc` 绑同目录音频，`role=lyric` |
| 多字幕 | 同一 IP 可挂多条，按 `lang` 排序；同语言多份保留最新，旧的进待确认 |
| 孤立物料 | 找不到可绑 IP 时保留、标 `orphan`，不下发；用户手动指定 IP 或删除 |
| 一条物料只绑一个 IP | 主键 `material_id`，与手机侧 `material_binding` 一致 |
| 删除 | 删磁盘文件 → 删绑定与索引 → 重生成分片；删除事件不在本服务发出，由同步服务按 manifest 差异推导 |

- 字幕语言解析只认常见后缀（`zh` / `chs` / `cht` / `en` / `ja` / `und`），解析失败不猜，交给待确认。
- 重名字幕（`Movie.zh.srt` + `Movie.zh.ass`）保留两条候选，默认选 `srt`，另一条标 `rejected` 但文件不删。

## 六、ipinfo 分片

| 项 | 约定 |
|---|---|
| 产物 | `ipinfo/data/<type>.json`、`ipinfo/images/*`、`ipinfo/data/meta.json`（含 `schemaVersion`） |
| 分桶 | 单分片超过 8 MB 时按 `id` 首字符分 16 桶 |
| 版本 | 内容变一次 `dataVersion+1`；同版本绝不换内容 |
| 写入 | 临时文件 → `fsync` → 原子改名；失败保留旧分片 |
| 生产标记 | 分片头带 `producedBy`（本机 `deviceId`）、`updatedAt`、`hash` |
| 字段 | 与手机表同构、snake_case：`ip_node` / `ip_edge` / `cast_pair` / `tag` / `material` / `material_binding` |
| 触发 | 物料或绑定变化、抓取结果合并、用户手动「重建索引」 |

- 分片是**整片写**，不做条目级增量（与 [PC 同步服务](../sync/index.md) 的约定一致）。
- 删除条目只重新生成分片，**不写排除清单**；排除清单表达的是「手机不要这个文件」。
- `meta.json` 是手机判断要不要拉的唯一入口：文件名、hash、`updatedAt`、条目数、`dataVersion`。

## 七、抓取结果合并

1. 只消费 `crawl_result.match_status = confirmed` 的行（`pending` 不合并）。
2. 匹配顺序：`source_url` 已存在 → 跳过；路径精确 → hash 相同 → 标题 + 年份 + 季集号。
3. 字段有差异时写进 `conflicts`，不静默选一边；不自动覆盖已有值。
4. 合并成功后重新生成受影响分片，`dataVersion+1`。
5. 同一 `source_url` 二次确认幂等，不重复写入。
6. 合并写回字段：`title / year / overview / foreign_name / air_date` 与人物关系（导演 / 演员 / 角色）、季集关系（`series_season / season_episode`）、标签；缺字段写 `NULL`，不编造（2026-12-25 修订：Q-7）。
7. 人物关系唯一权威为 `library_person + library_credit`，`library_cast_pair` 只做分片导出用的派生投影（2026-12-25 修订：Q-7 / Q-4）。

- 抓取服务只写自己的 `crawl_*` 表；`ipinfo` 与 `library_*` 只由本服务写。
- 抓取到的图片先落 `ipinfo/images`，再由本服务引用；不引用外链。

## 八、存储与删除

| 能力 | 约定 |
|---|---|
| 汇总 | 已用 / 磁盘总量 / 可释放（只算已入库物料，不含缓存与 `.part`） |
| 按作品 | IP → 物料合计；展开看子物料 |
| 按文件 | 一条物料一行，带路径与绑定 |
| 删除 | 用户勾选 → 危险 confirm → 删文件 → 删绑定与索引 → 重生成分片（删除事件由同步服务按 manifest 差异推导） |
| 缓存 | 探测缓存与 hash 缓存在库内，删库即清，不占「可释放」口径 |
| 磁盘不足 | 拒绝新的抓取落盘与分片生成，返回 `E_SPACE`，不写半成品 |

- 删除是**真删文件**，不是只删索引；与手机侧「只删记录不动文件」不同，文案要写清楚。
- 被删除的如果是手机上传的文件，同步服务同时写拒收记录（见 [PC 同步服务](../sync/index.md)）。

## 九、表结构（SQLite）

```sql
-- 物料索引：路径即身份，可随磁盘重建
CREATE TABLE library_file (
  id           TEXT PRIMARY KEY,              -- mat_ + hash(path)
  path         TEXT NOT NULL UNIQUE,          -- 相对 resource
  kind         TEXT NOT NULL,                 -- video | audio | subtitle | lyric
  format       TEXT NOT NULL,                 -- MP4 / MKV / FLAC / SRT …
  size_bytes   INTEGER NOT NULL,
  mtime        INTEGER NOT NULL,
  hash         TEXT,                          -- BLAKE3，按需计算
  probe_state  TEXT NOT NULL DEFAULT 'pending', -- pending | ok | failed | unsupported
  probe_json   TEXT,                          -- ffprobe 归一结果（含 tracks）
  state        TEXT NOT NULL DEFAULT 'usable', -- usable | orphan | missing
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX idx_lfile_kind ON library_file(kind, probe_state);

-- IP 索引：分片内容的查询镜像，重建分片时同步刷新
CREATE TABLE library_ip (
  id           TEXT PRIMARY KEY,              -- ip_ + hash(kind + 标题 + 年份 + 季集)
  kind         TEXT NOT NULL,                 -- movie | tvseries | season | episode | shortVideo | music | album | audiobook
  content_type TEXT,
  title        TEXT NOT NULL,                 -- 分片输出时映射为 ip_node.zh_name
  year         INTEGER,
  overview     TEXT,                          -- 简介，缺省 NULL（2026-12-25 修订：Q-3）
  air_date     TEXT,                          -- 播出日期 YYYY-MM-DD（2026-12-25 修订：Q-5）
  num          INTEGER,                       -- 季号 / 集号（2026-12-25 修订：Q-3）
  is_character INTEGER,                       -- 旧行缺省 NULL（2026-12-25 修订：Q-3）
  foreign_name TEXT, poster TEXT,
  season       INTEGER, episode INTEGER,      -- 匹配用季集号（2026-12-25 修订：Q-6）
  shard        TEXT NOT NULL,                 -- 所在分片文件名
  updated_at   INTEGER NOT NULL
);
CREATE INDEX idx_lip_kind ON library_ip(kind, updated_at DESC);

-- 同构于分片的层级边 / 派生出演投影 / 标签（2026-12-25 修订：Q-2 / Q-4 / Q-7）
CREATE TABLE library_edge (
  parent_id TEXT NOT NULL, child_id TEXT NOT NULL, relation TEXT NOT NULL,
  ord INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (parent_id, child_id, relation)
);
CREATE TABLE library_cast_pair (
  id TEXT PRIMARY KEY, ip_id TEXT NOT NULL, character_id TEXT, actor_id TEXT,
  role TEXT, ord INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE library_tag (id TEXT PRIMARY KEY, zh_name TEXT NOT NULL, foreign_name TEXT);
CREATE TABLE library_ip_tag (ip_id TEXT NOT NULL, tag_id TEXT NOT NULL, ord INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_id, tag_id));

-- 绑定：一条物料只绑一个 IP
CREATE TABLE library_binding (
  material_id TEXT PRIMARY KEY,
  ip_id       TEXT NOT NULL,
  role        TEXT NOT NULL,                  -- primary | track | subtitle | lyric
  ord         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_lbind_ip ON library_binding(ip_id, role);

-- 元信息：schema 版本、上次扫描、分片版本
CREATE TABLE library_meta (
  key   TEXT PRIMARY KEY,                     -- schemaVersion | lastScanAt | dataVersion:{type}
  value TEXT NOT NULL
);
```

### 9.1 表关系

外键是逻辑关系，靠事务保证；`ipinfo` 分片不在库里。

```mermaid
erDiagram
    library_ip {
        TEXT id PK
        TEXT kind
        TEXT shard
    }
    library_file {
        TEXT id PK
        TEXT path
        TEXT probe_state
    }
    library_binding {
        TEXT material_id PK
        TEXT ip_id
        TEXT role
    }
    library_meta {
        TEXT key PK
        TEXT value
    }

    library_ip ||--o{ library_binding : "ip_id"
    library_file ||--o| library_binding : "material_id"
```

- **`library_file` 与 `library_binding` 是一对零或一**：孤立物料没有绑定，仍保留在索引里。
- **`library_ip` 是分片的查询镜像**：不以它为真相；重建分片时按分片内容刷新。
- **`library_meta` 独立**：只放版本与时间戳，不与内容表关联。

## 十、对外接口

| 接口 | 返回 / 作用 | 调用方 |
|---|---|---|
| `listFiles(query)` | `ListBlock<StorageRowVM>` | 资源管理页 |
| `getIp(ipId)` | IP 详情与物料清单 | 详情页 |
| `getStorageSummary()` | `StorageSummaryVM` | 资源管理页 |
| `deleteFiles(paths)` | 删除文件与索引，触发删除事件 | 资源管理页 |
| `rebuildShards(type?)` | 强制重建分片 | 设置页、排查 |
| `getManifestSnapshot()` | 白名单路径 + 大小 + mtime + 分片版本 | **同步服务**（只读） |
| `getHash(path)` | 按需计算并缓存 | **同步服务**（只读） |
| `applyConfirmed(result)` | 合并一条已确认的抓取结果 | 抓取结果确认页 / 抓取服务回调 |
| `onLibraryChanged` | 变动广播（新增 / 删除 / 分片版本） | 同步服务、UI |

- 同步服务只读本服务与磁盘，不写 `library_*`、不写 `ipinfo`。
- 变动广播是「通知」不是「命令」：同步服务收到后不主动推手机，仍由手机拉 manifest（见 [PC 同步服务](../sync/index.md)）。

## 十一、异常

| 场景 | 处理 |
|---|---|
| 未配置 resource 目录 | 不扫描，返回 `E_NO_RESOURCE`，引导去设置 |
| 目录不可写 / 被占用 | 停扫描并提示；不写半成品分片 |
| `ffprobe` 缺失 | 全部物料 `probe_state=failed`，提示安装或指定路径；不阻塞扫描 |
| 大文件探测超时 | 单条标 `failed`，不拖住队列；可手动重试 |
| 同一 hash 不同路径 | 两份都保留，标 `duplicate`，不自动删 |
| 文件改名 | 旧路径发删除、新路径新增；不尝试猜「同一条」 |
| watcher 漏事件 | 每小时对账补齐；对账期间不阻塞同步 |
| 分片生成失败 | 保留旧分片与旧 `dataVersion`，返回失败，下次再试 |
| 磁盘不足 | `E_SPACE`，拒绝落盘与生成，不写半成品 |

## 十二、与其它文档

| 文档 | 关系 |
|---|---|
| [PC 服务总览](../index.md) | 服务边界与依赖方向 |
| [PC 同步服务](../sync/index.md) | 消费 manifest、发出删除事件 |
| [抓取服务](../crawler/index.md) | 提供 `confirmed` 结果，字幕落 `media/subtitles` |
| [配置服务](../config/index.md) | 提供资源根目录与白名单 |
| [core/pc](../../../core/pc/index.md) | `ffprobe`、转码与预览能力 |
| [types/file.md](../../../types/file.md) | 物料、格式、音轨字段 |
| [types/ip.md](../../../types/ip.md) | IP 与季 / 专辑的层级 |
| [types/ui.md](../../../types/ui.md) | `StorageRowVM` / `StorageSummaryVM` / `ListBlock` |
| [resource-management.md](../../../resource-management.md) | 目录、端口、配置文件约定 |
