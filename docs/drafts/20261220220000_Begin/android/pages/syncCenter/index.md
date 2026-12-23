# 同步中心

同步中心 = **同步服务 + 同步 UI**。同步服务是对外能力（同步卡、设置页、本页都调它），同步 UI 是本页对这次传输的可视化。两者分开写，是因为同步卡只要状态，不要整页。

同步是**双向**的：手机 → 电脑、电脑 → 手机，同一条链路上两个方向都支持，默认增量。

## 一、目录与结构约束

手机与电脑各有一份 `resource`，**结构必须一致**，不随内容变化：

```
resource
├── media
│   ├── video        # 视频物料
│   ├── audio        # 音频物料（音轨、音乐、有声书）
│   └── subtitles    # 字幕物料（srt / ass / lrc）
├── ipinfo
│   ├── images       # 海报与封面
│   └── data         # IP 数据分片，每类型一个文件
│       ├── meta.json      # 分片清单：文件名、hash、updatedAt、条目数、dataVersion
│       ├── movies.json
│       ├── series.json
│       ├── episodes.json
│       ├── music.json
│       ├── albums.json
│       ├── audiobooks.json
│       ├── persons.json
│       └── …（标签、原著等按同一规则）
└── config
    └── config.json  # 配置快照
```

**结构不可改，多余目录一律不同步**：

- 电脑端 `resource` 下多出来的文件夹（`temp/`、`backup/` 等）不会传到手机；
- 手机端多出来的文件夹同样不会传回电脑；
- 两端都**不删除**对方的非白名单内容——「不同步」不等于「清掉」。

白名单按下表判定，路径前缀不匹配即跳过：

| 路径 | 是否同步 | 说明 |
|---|---|---|
| `media/video/**` | 是 | 视频物料 |
| `media/audio/**` | 是 | 音频物料 |
| `media/subtitles/**` | 是 | 字幕物料 |
| `ipinfo/images/**` | 是 | 海报、封面 |
| `ipinfo/data/**` | 是 | IP 数据分片，**按文件独立比对**；`meta.json` 记录分片清单与版本，用于快速判断哪片变了 |
| `config/config.json` | **单向**：电脑 → 手机 | 手机改动不回写，避免两端配置互相覆盖 |
| 其余任意路径 | 否 | 含隐藏文件、临时文件、`.DS_Store`、`Thumbs.db` |

- 白名单是**双向严格**的：手机端新增的非白名单目录不会被上传。
- 目录缺失时自动按上表补齐空目录；不因缺目录中止同步。
- 结构校验只发生在开始同步前：缺 `media/` 或 `ipinfo/` 直接报「目录结构不符」，不进入传输。

## 二、同步服务

### 2.1 能力

| 能力 | 说明 |
|---|---|
| 扫描 | 遍历白名单目录，产出「路径 + 大小 + 修改时间 + hash」清单 |
| 差异计算 | 两端清单对比，得到待传、待更新、待跳过三组 |
| 增量传输 | 只传差异项，不重传整库 |
| 断点续传 | 单文件从已传字节继续；整任务持久化，杀进程 / 断电后仍能恢复（见 2.5） |
| 校验 | 传完比对大小与 hash，不一致重传一次，仍失败则标记失败 |
| 冲突处理 | 双向同路径两端都改过时按规则择一（见 2.4） |
| 暂停 / 继续 / 取消 | 三者都作用于整次任务，不是单个文件 |

### 2.2 触发方式

| 触发 | 场景 |
|---|---|
| 手动 | 同步卡点「同步」、本页点「开始同步」 |
| 自动 | 同一局域网 + Wi-Fi + 应用在前台时，按设置的间隔检查并静默同步 |
| 单向 | 设置页可切「仅电脑 → 手机」或「仅手机 → 电脑」，默认双向 |

- 通信只在**同一局域网**内：手机与电脑需连同一 Wi-Fi，或手机连电脑热点。
- 不在移动网络下自动同步（省流量）；手动同步也要求 Wi-Fi，否则弹提示。

### 2.3 差异判定

- 主键是**相对路径**（相对 `resource`），不是文件名。
- 判定顺序：路径只在 A → 传 A→B；只在 B → 传 B→A；两边都有 → 比大小，不同则传新的，相同则比修改时间，再相同则跳过。
- `ipinfo/data/*.json` 例外：**按分片文件独立判定**，哪个文件变了只传哪个，不整目录重传；`meta.json` 先比，用于跳过没变的分片，不做内容合并。
- 为什么分片：单文件到几十 MB 后，一条记录改动会引起 JSON 重排、块级增量失效，相当于每次全传；按类型分片让增量回到文件粒度。
- hash 只在两文件大小相同、修改时间不同时才算，避免每次同步全量算哈希。

### 2.4 冲突

- 定义：同一相对路径在两端**都有修改**（双方修改时间都晚于上次同步时间）。
- 处理：**保留较新的一份**，较旧的一份改名为 `原名.conflict-手机/电脑-日期` 留在原目录，不直接删。
- `config/config.json` 不参与冲突：始终以电脑为准。

### 2.5 断点续传

两级断点，都**持久化落盘**，不只存在内存里：

| 级别 | 记什么 | 恢复行为 |
|---|---|---|
| 文件级 | 每个待传文件的「已传字节数」 | 从该字节继续，前面的分片不重传 |
| 任务级 | 本次任务的清单、方向、已完成 / 待传 / 失败集合 | 重新进入本页或点「继续」时还原进度与计数 |

恢复流程：

1. 客户端向电脑端查询该文件**实际已接收的字节数**，以两端较小值为起点——不以本地记录为准，防止记录比实际多。
2. 起点之前的内容做一次抽样校验（首尾各一段）；不一致则整文件重传，不从错误位置硬接。
3. 文件在中断期间发生变化（大小或修改时间不同）：放弃断点，按新文件重传。
4. 续传成功后清零该文件断点记录；任务完成后清除整条任务记录。

中断来源与处理：

| 中断 | 处理 |
|---|---|
| Wi-Fi 断开 | 任务转「暂停」，进度与断点保留；恢复网络后点继续 |
| 切后台 / 锁屏 | 不中断，前台服务保持传输 |
| 应用被杀 / 断电 | 下次打开本页提示「继续上次同步（已传 384 MB / 共 1.2 GB）」，可继续或放弃 |
| 主动暂停 | 同 Wi-Fi 断开，但需要用户手动继续 |
| 主动取消 | 保留已传完的文件，清除断点记录，下次按差异重新计算 |

- 断点记录超过 **7 天**未恢复自动清理，避免长期占用。
- 断点只对**同一台电脑**有效：换了目标设备（IP / 设备名不同）不复用断点，按新任务处理。
- 断点续传不降低校验强度：续传完成的文件仍要做完整大小 + hash 校验。

### 2.6 完整性校验

「传完了」不等于「传对了」：网络层校验只保证这一段没坏，不保证落盘的内容与源一致。所以校验分四道，逐层收紧：

| 层 | 做什么 | 失败怎么办 |
|---|---|---|
| 分块清单 | 发送方按 **1 MiB** 切块，逐块算 hash，得到块清单（含块数、每块 hash、整文件 hash） | — |
| 块级比对 | 接收方落盘后**重新分块计算**，与清单逐块比对 | 只重传不一致的块，不重传整文件 |
| 落盘确认 | 校验前先 `fsync`，确保数据真正写盘而非停在页缓存 | 写盘失败按文件失败处理，计入失败列表 |
| 端到端回执 | 接收方回报最终整文件 hash，发送方比对 | 不一致重传一次；仍不一致标记失败，不标 `synced` |

- **只有端到端回执通过，文件才置为 `syncState = synced`**；中间的块校验通过但回执未到，状态是「待确认」，不算完成。
- 哈希算法选 **BLAKE3**（大文件下比 SHA-256 快数倍，抗碰撞性足够）；若受平台限制只能用 SHA-256，则块大小降到 512 KiB 以摊平计算开销。
- **静默损坏巡检**：非同步时随机抽检（每周约 1% 文件）重算整文件 hash，与记录不符则标记该文件「需重传」，下次同步优先补。
- 空文件、零字节、传输中被截断三种情况单独判定：大小不符直接失败，不进入块比对。
- 校验失败的文件**保留在失败列表**，不静默覆盖目标端已有的旧版本——先留旧，再让用户决定重试或放弃。

保障机制的完整链路（四道校验 + 断点 + 巡检）：

```mermaid
flowchart TD
    A["开始传一个文件"] --> B["按 1 MiB 分块：块 hash 清单 + 整文件 hash"]
    B --> C["接收方写入临时分片"]
    C --> D{"中途中断？"}
    D -->|是| D1["写断点：已传字节 + 任务清单"]
    D1 --> D2["恢复时向接收方核对已接收长度，取较小值"]
    D2 --> C
    D -->|否| E["接收方重新分块计算，逐块比对清单"]
    E -->|有坏块| E1["只重传坏块，最多一次"]
    E1 --> E
    E -->|全部一致| F["fsync 强制落盘"]
    F --> G["接收方回报整文件 hash"]
    G -->|不一致| G1["整文件重传一次"]
    G1 --> G
    G -->|一致| H["临时分片转正，置 syncState = synced"]
    H --> I["两端同步基线整体提交"]
    I --> J["非同步时每周抽检约 1% 文件，重算整文件 hash"]
    J -->|与记录不符| J1["标记该文件需重传，下次同步优先补"]
    J -->|一致| J2["记录检查时间，继续巡检"]
```

### 2.7 成熟方案参考

同步本身有成熟方案，不需要从零发明协议；但**直接拿一整套现成工具当内核**不合适（依赖重、目录白名单与自有状态机难对接）。结论是：**机制照抄成熟的，实现自己写薄的**。

| 方案 | 核心机制 | 本项目取什么 | 为什么不整体采用 |
|---|---|---|---|
| **rsync / librsync** | 滚动校验（弱 + 强校验和），块级增量 | **块级增量算法**：大文件只传变化块 | 协议为单向拉取设计，双向与冲突要另做；命令行依赖不适合内嵌 App |
| **Syncthing（BEP）** | 1 MiB 分块 hash + Merkle 树 + 版本向量 + 冲突副本 | **分块 hash + 清单比对 + 冲突改名留档**（本文 2.4 / 2.6） | 需常驻守护进程、目录与设备模型是它自己的，与本项目 `resource` 约束冲突 |
| **rclone** | size + mtime 判定，`--checksum` 可加强 | **size → mtime → hash 的三级判定顺序**（2.3） | 以云盘单向同步为主，双向弱 |
| **HTTP Range + 分块校验** | 分片请求 + `Content-Range` + 每片校验 | **断点续传的传输形态**（2.5） | 只是传输手段，冲突、清单、状态机仍要自建 |
| **BLAKE3 / xxHash** | 高速哈希 | **校验算法**（2.6） | 只是哈希库，不含同步逻辑 |

落地建议：

- 传输：局域网 HTTP + `Range`，按块请求；
- 差异与校验：BLAKE3 分块清单（照 BEP 的块大小与 Merkle 思路）；
- 冲突：照 Syncthing 的「保留较新 + 冲突副本命名」；
- 增量：大文件用 librsync 的滚动校验思路，避免整文件重算。

借鉴清单（照搬什么、不照搬什么）：

| 借鉴对象 | 照搬 | 不照搬 |
|---|---|---|
| Syncthing | 1 MiB 分块 + Merkle 清单、冲突副本命名、基线式变更判定 | 设备发现、守护进程、它自己的目录模型 |
| rsync / librsync | 滚动校验做块级增量 | 单向拉取语义、命令行形态 |
| rclone | size → mtime 的快速判定顺序、`--checksum` 加强档位 | 云盘为中心的单向模型 |
| HTTP Range | 分片请求与续传形态 | ——（只是传输手段） |
| BLAKE3 | 校验算法与块级 hash | ——（只是哈希库） |

### 2.8 双向同步的正确性保证

- 两端各存一份**同步基线**（上次成功同步后的路径 → hash 映射），判断「是否被修改」以基线为参照，而不是只看修改时间。
- 判定逻辑：文件 hash 与基线不同 → 该端已修改；两端都改了 → 冲突（2.4）；只有一端改了 → 单向传输。
- 基线随任务成功提交时整体更新，中途失败不更新，避免半途状态污染基线。

### 2.9 数据读写边界与落库

先说方向，再说存哪。四类数据四种方向，不能混：

| 数据 | 生成方 | 手机端 | 回传 PC | 存储 |
|---|---|---|---|---|
| IP、分组、人物、标签、出演关系 | PC（爬取） | **只读** | 否 | SQLite（由分片 JSON 导入） |
| 物料记录（相对路径、规格、时长） | PC（扫描） | **只读** | 否 | SQLite |
| 海报与媒体字节 | PC，手机也可新增 | 只读为主，可新增 | **是**（文件双向） | 文件系统 `resource` |
| 标题 / 拼音全拼 / 首字母索引 | 手机（导入时构建） | 读写（可重建） | 否 | SQLite FTS |
| 播放进度 | **双端都会产生** | 读写 | **是**（独立进度通道） | SQLite |
| 播放次数 | 手机（本机统计） | 读写 | 否 | SQLite |
| 搜索历史 | 手机 | 读写 | 否 | SQLite 本地表 |
| Tab 上次查看时间 | 手机 | 读写 | 否 | SQLite 本地表 |
| 同步基线 / 断点 / 失败项 | 手机 | 读写 | 否 | SQLite 同步表 |
| 音量、亮度、主题、端口 | 手机 | 读写 | 否 | DataStore |
| `config/config.json` | PC | **只读** | 单向（PC → 手机） | 文件系统 |

四条硬边界：

1. **JSON 单向只读**：由 PC 生成，手机只导入、不回写。回写会让爬取结果与手机端修改互相覆盖，等于造出两个主。
2. **手机对导入的元数据表只读**，唯一例外是播放进度与播放次数两列——其余字段手机不可改，改了下次导入就被覆盖，属于假编辑。
3. **本地状态永不进同步**：搜索历史、Tab 查看时间、音量亮度、失败记录只写本地表，不进 `resource`、不上传。
4. **进度是唯一双向的业务数据**，且走独立进度通道，不塞进 JSON 分片——否则一条进度变化就要重写整个分片，增量失效。

落库细节：

- 同步完成后，导入器先读 `meta.json` 的 `dataVersion` 与各分片 hash，**只重导变化的分片**，没变的不碰。
- 导入在**单个事务**内 upsert，失败整体回滚，不留半个库。
- 库内主表：`ip`、`group`、`person`、`tag`、`cast`、`file`；另有 `fts_ip` 全文索引，覆盖标题原文、拼音全拼、拼音首字母——搜索走它，不走内存遍历。
- 分页、排序、类型计数、角标增减都在库里完成；海报与视频**不进库**，库里只存路径。
- 库文件放在 App 私有目录，**不参与同步**，不放进 `resource`。
- 导入器版本或库 schema 变更时**清库重导**，不做逐版本迁移——数据可由 JSON 无损重建，迁移不划算。
- 首次导入与全量重建在后台线程执行，期间可浏览旧库内容；导入未完成时不暴露半成品数据。
- 页面**只碰库不碰 JSON**；唯一接触文件系统的行为是播放前 `stat` 判「文件缺失」与图片加载器读海报。

### 2.10 库表结构

按「元数据只读、本地状态可写、同步账本独立」三块物理分表：

| 分区 | 表 | 谁写 |
|---|---|---|
| 元数据 | `ip`、`ip_parent`、`cast_member`、`tag`、`ip_tag`、`media_file`、`fts_ip` | 导入器（整表重建） |
| 本地状态 | `local_progress`、`local_play_stat`、`local_search_history`、`local_tab_seen` | 页面与播放器 |
| 同步账本 | `sync_baseline`、`sync_task`、`sync_resume`、`sync_failure` | 同步服务 |

```sql
-- 元数据：单表继承，所有 IP（含分组节点、人物、原著）都在这一张
CREATE TABLE ip (
  id            TEXT PRIMARY KEY,
  contentType   TEXT,              -- movie/episode/shortVideo/music/audiobook
                                   -- tvSeries/season/album/originWork，可空
  zhName        TEXT NOT NULL,
  foreignName   TEXT,
  poster        TEXT,              -- 相对 resource 的路径
  createdAt     INTEGER,           -- epoch ms
  updatedAt     INTEGER,
  num           INTEGER,           -- episode/season/music/audiobook 的序号
  isACharacter  INTEGER NOT NULL DEFAULT 0,  -- 仅人物行：是否虚构角色
  originWorkId  TEXT REFERENCES ip(id) ON DELETE SET NULL,
  dataVersion   INTEGER NOT NULL   -- 来自 meta.json，用于对账
);
CREATE INDEX idx_ip_type_created ON ip(contentType, createdAt DESC);
CREATE INDEX idx_ip_updated      ON ip(updatedAt DESC);
CREATE INDEX idx_ip_character    ON ip(isACharacter) WHERE isACharacter = 1;

-- 分组：子指向父，一张表cover 集→季、季→剧、曲/章→专辑
CREATE TABLE ip_parent (
  childId  TEXT NOT NULL REFERENCES ip(id) ON DELETE CASCADE,
  parentId TEXT NOT NULL REFERENCES ip(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL,          -- series / season / album
  PRIMARY KEY (childId, kind)
);
CREATE INDEX idx_parent ON ip_parent(parentId, kind);

-- 出演关系：角色与演员都是 ip 表里的 person 行
CREATE TABLE cast_member (
  ipId        TEXT NOT NULL REFERENCES ip(id) ON DELETE CASCADE,
  characterId TEXT REFERENCES ip(id) ON DELETE SET NULL,
  actorId     TEXT REFERENCES ip(id) ON DELETE SET NULL,
  ord         INTEGER NOT NULL DEFAULT 0,   -- 展示顺序
  PRIMARY KEY (ipId, characterId, actorId)
);
CREATE INDEX idx_cast_actor ON cast_member(actorId);

-- 标签
CREATE TABLE tag (id TEXT PRIMARY KEY, zhName TEXT, foreignName TEXT);
CREATE TABLE ip_tag (
  ipId  TEXT NOT NULL REFERENCES ip(id) ON DELETE CASCADE,
  tagId TEXT NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
  PRIMARY KEY (ipId, tagId)
);
CREATE INDEX idx_ip_tag ON ip_tag(tagId);

-- 物料：一个 IP 可挂多个物料（4K / 1080p / 多音轨 / 多字幕）
CREATE TABLE media_file (
  id               TEXT PRIMARY KEY,
  ipId             TEXT NOT NULL REFERENCES ip(id) ON DELETE CASCADE,
  kind             TEXT NOT NULL,      -- video / audio / subtitles
  path             TEXT NOT NULL,      -- 相对 resource，唯一
  name             TEXT NOT NULL,
  hash             TEXT,
  sizeBytes        INTEGER,
  durationMs       INTEGER,
  videoType        TEXT,               -- 仅 video
  audioType        TEXT,               -- 仅 audio
  subType          TEXT,               -- 仅 subtitles
  lang             TEXT,               -- 音轨 / 字幕
  isDirector       INTEGER DEFAULT 0,  -- 导演评论音轨
  createTime       INTEGER,
  lastModifiedTime INTEGER,
  syncState        TEXT NOT NULL DEFAULT 'synced'
);
CREATE UNIQUE INDEX uq_media_path ON media_file(path);
CREATE INDEX idx_media_ip ON media_file(ipId, kind);

-- 搜索：标题 + 拼音全拼 + 拼音首字母
CREATE VIRTUAL TABLE fts_ip USING fts5(
  ipId UNINDEXED, title, pinyinFull, pinyinInitial, tokenize = 'unicode61'
);
```

```sql
-- 本地状态：页面与播放器直接写，导入器绝不碰
CREATE TABLE local_progress (
  ipId       TEXT PRIMARY KEY,
  positionMs INTEGER NOT NULL,
  durationMs INTEGER,
  finished   INTEGER NOT NULL DEFAULT 0,
  updatedAt  INTEGER NOT NULL,
  dirty      INTEGER NOT NULL DEFAULT 1   -- 待上传 PC 的进度
);
CREATE INDEX idx_progress_recent ON local_progress(updatedAt DESC);

CREATE TABLE local_play_stat (
  ipId        TEXT PRIMARY KEY,
  playCount   INTEGER NOT NULL DEFAULT 0,
  lastPlayedAt INTEGER
);
CREATE INDEX idx_stat_count ON local_play_stat(playCount DESC);

CREATE TABLE local_search_history (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  word     TEXT NOT NULL,
  category TEXT NOT NULL,        -- all / video / sound / 细分类型
  at       INTEGER NOT NULL,
  UNIQUE (word, category)
);

CREATE TABLE local_tab_seen (
  tab        TEXT PRIMARY KEY,   -- music / album / audiobook / movie / series / short
  lastSeenAt INTEGER NOT NULL
);
```

```sql
-- 同步账本
CREATE TABLE sync_baseline (
  path      TEXT PRIMARY KEY,
  hash      TEXT,
  sizeBytes INTEGER,
  mtime     INTEGER,
  syncedAt  INTEGER NOT NULL
);

CREATE TABLE sync_task (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  direction   TEXT NOT NULL,     -- up / down / both
  state       TEXT NOT NULL,     -- running / paused / done / failed / canceled
  totalBytes  INTEGER,
  doneBytes   INTEGER,
  startedAt   INTEGER,
  finishedAt  INTEGER
);

CREATE TABLE sync_resume (
  taskId      INTEGER NOT NULL REFERENCES sync_task(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  offsetBytes INTEGER NOT NULL,
  PRIMARY KEY (taskId, path)
);

CREATE TABLE sync_failure (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  taskId     INTEGER REFERENCES sync_task(id) ON DELETE SET NULL,
  path       TEXT NOT NULL,
  reason     TEXT NOT NULL,
  retryCount INTEGER NOT NULL DEFAULT 0,
  at         INTEGER NOT NULL
);
```

设计取舍：

- **单表继承**：所有 IP 一张 `ip`，用 `contentType` 区分，不拆六张子表。字段少、避免多次 join；只在必要时按类型加部分索引。
- **关系必须落表**：出演、标签、分组都要反查（按演员找片、按标签筛、按季列集），塞 JSON 列会让反查退化成全表扫。
- **元数据与本地状态物理分表**：导入可整表重建，不必担心覆盖播放进度；自增 id 与本地表不参与重建。
- **删除靠对账**：导入时按 `dataVersion` 对账，分片里已不存在的 `id` 级联删除其关系与物料；只删元数据，不动 `local_*`。
- **进度用 `dirty` 驱动上传**：写进度先落本地并置 `dirty = 1`，上传成功清零，断网时积压不丢。
- **索引只建真实查询**：类型 + 创建时间（列表页）、更新时间（最近添加）、演员（人物页）、播放次数（排行榜）、FTS（搜索）；不做「可能有用」的索引。

## 三、同步流程

一次同步从触发到收尾的完整路径：

```mermaid
flowchart TD
    A["触发：页面按钮 / 常驻服务定时 / 断网恢复 / 断点恢复"] --> B["前置检查：同一 Wi-Fi、电脑在线、磁盘空间、目录结构"]
    B -->|不通过| B1["提示原因并结束，不留半成品"]
    B -->|通过| C["扫描两端白名单目录：相对路径 + 大小 + 修改时间"]
    C --> D["需 hash 的项算 BLAKE3 分块清单"]
    D --> E["与同步基线比对，得到差异集：新增 / 更新 / 跳过 / 冲突"]
    E --> F{"存在冲突？"}
    F -->|是| F1["保留较新一份，旧的改名 conflict 副本留档"]
    F -->|否| G
    F1 --> G["分块传输：HTTP Range，按块请求"]
    G --> H{"中途中断？"}
    H -->|是| H1["转暂停，写断点（已传字节 + 任务清单）"]
    H1 --> H2["恢复后向接收方核对已接收长度，从较小值续传"]
    H2 --> G
    H -->|否| I["接收方逐块校验清单"]
    I -->|有坏块| I1["只重传坏块，最多一次"]
    I1 --> I
    I -->|全部一致| J["fsync 落盘 + 回报整文件 hash"]
    J -->|回执不一致| J1["整文件重传一次"]
    J1 --> J
    J -->|回执一致| K["置 syncState = synced"]
    K --> L["两端同步基线整体提交"]
    L --> M["清理：临时分片 / 过期断点 / 旧日志"]
    M --> N["通知摘要，服务回到空闲态"]
```

五个卡点，任一不通过都不算完成：

| 卡点 | 作用 | 不通过的表现 |
|---|---|---|
| 前置检查 | 避免在错误条件下开工 | 直接结束，不产生半成品 |
| 基线比对 | 决定「传什么」，不靠修改时间猜 | 差异集为空则直接收尾 |
| 块级校验 | 定位坏块，不整文件重来 | 坏块重传一次，仍坏进失败列表 |
| 端到端回执 | 唯一能置 `synced` 的依据 | 不一致重传一次，仍未通过标失败 |
| 基线提交 | 让下次同步有正确参照 | 任务失败不提交，保持旧基线 |

## 四、常驻服务

同步中心不是「打开才跑」的页面，而是**常驻服务**：

- 同步任务由前台服务承载，**页面是否挂载、App 是否在后台，都不影响任务执行**；页面只是订阅状态、下发指令的视图层。
- 服务在 App 启动时注册，**只有关掉 Keeper 或用户在设置里停用同步才会结束**。
- 通知栏常驻一条同步状态：空闲显示「已是最新」，传输中显示进度与暂停按钮。
- 传输中持有唤醒锁，传输间隙释放；Doze 下靠前台服务保活，不申请忽略电池优化。
- 进程被系统回收后按 `START_STICKY` 重启，靠持久化的断点与任务清单恢复到中断前状态。
- 自动同步的节奏由服务自己算，不依赖任何页面存活；页面里看到的倒计时只是它的投影。
- 同一时刻只允许一个同步任务；重复触发是在原任务上排队，不并发开第二个。

## 五、垃圾清除

同步会自己产生垃圾，必须有明确的清理规则，否则「越同步越占空间」：

| 对象 | 何时产生 | 清理时机 | 保留策略 |
|---|---|---|---|
| 分片临时文件 `*.part` | 传输中断 | 任务成功、或超期时 | 保留 **7 天**供续传，过期删；每次启动扫一遍遗留 |
| 冲突副本 `*.conflict-*` | 双向都改 | 用户处理或超期 | 保留 **30 天**，到期在同步摘要里提示一次后删 |
| 断点记录 | 任务中断 | 任务完成 / 取消 / 超期 | 完成即删；未恢复超 **7 天**清 |
| 同步日志 | 每次任务 | 滚动 | 单文件 5 MB、保留 **7 天**，超限滚删 |
| 失败项记录 | 单文件失败 | 用户重试成功或手动清除 | 不自动删，一直留在失败列表 |
| 基线中已消失的条目 | 内容被删 | 下次同步对账 | 只从基线移除，**不据此删对方文件** |
| 海报 / 缩略图缓存 | 浏览与同步 | LRU | 总量超 **500 MB** 清最旧 |
| 导入临时表与 WAL 文件 | 分片入库 | 导入事务结束 | 事务提交后自动合并；异常残留的 `-wal` / `-shm` 在下次启动时校验并清理 |
| 旧库备份 | 清库重导前 | 重导成功后 | 只保留最近一份，成功后删上一份 |

- 清理**永不删除**白名单内的正式物料与 `ipinfo/data/**` 分片——它只清自己产生的中间产物。
- 清理在任务收尾时执行，不打断传输；清的是「已经没用的」，不是「可能还要用的」。
- 每次清理写一行日志（删了什么、多少字节），便于事后核对。

清理流程：

```mermaid
flowchart TD
    A["任务收尾（成功 / 失败 / 取消）或服务启动"] --> B["扫描本地产物：分片临时文件、冲突副本、断点、日志、缓存"]
    B --> C{"对象类型"}
    C -->|分片临时文件| D1{"超 7 天？"}
    D1 -->|是| E1["删除"]
    D1 -->|否| F1["保留，供续传"]
    C -->|冲突副本| D2{"超 30 天？"}
    D2 -->|是| E2["摘要里提示一次后删除"]
    D2 -->|否| F2["保留，等用户处理"]
    C -->|断点记录| D3{"任务已完成 / 已取消 / 超 7 天？"}
    D3 -->|是| E3["删除记录"]
    D3 -->|否| F3["保留"]
    C -->|日志| D4{"单文件超 5 MB 或超 7 天？"}
    D4 -->|是| E4["滚动删除最旧段"]
    D4 -->|否| F4["保留"]
    C -->|海报 / 缩略图缓存| D5{"总量超 500 MB？"}
    D5 -->|是| E5["按 LRU 清最旧"]
    D5 -->|否| F5["保留"]
    E1 --> G["写清理日志：删了什么、多少字节"]
    E2 --> G
    E3 --> G
    E4 --> G
    E5 --> G
    G --> H["结束：白名单内的正式内容与 ipinfo 分片永不清理"]
```

## 六、同步 UI

页面结构：

| 区域 | 内容 |
|---|---|
| 顶部 | 连接状态：未连接 / 已连接（电脑名 + IP）/ 连接中 |
| 进度区 | 总进度条 + 「已传 128.4 MB / 共 1.2 GB」+ 当前文件名 + 速度 + 剩余时间 |
| 计数行 | 新增 N · 更新 N · 跳过 N · 失败 N |
| 操作 | 未开始「开始同步」；进行中「暂停」；暂停后「继续」；始终可「取消」 |
| 失败列表 | 每条「文件名 + 原因 + 重试」，支持一键全部重试 |
| 完成后摘要 | 一行结论 + 失败数；失败为 0 时只显示「同步完成」 |

行为约定：

- 进度条按**字节**算，不按文件个数——大文件不会让进度卡在 99%。
- 当前文件名单行省略，不换行撑高。
- 暂停时保留已传进度，继续从断点接。
- 取消是终止本次任务，已传完的文件不回滚。
- 页面在前台时保持屏幕常亮；切后台任务继续，通知栏显示进度。
- 同步中不阻塞其它页面，返回上一页不中断。

## 七、同步卡与服务

同步卡（见 [card/index.md](../../components/card/index.md) 的「同步卡」）**不自己传文件**，只订阅同步服务的状态：

| 服务状态 | 卡片表现 |
|---|---|
| 未连接 | 「未连接电脑」+ 去连接 |
| 空闲、有差异 | 「有 N 项待同步」+ 同步按钮 |
| 空闲、无差异 | 「已是最新」+ 上次同步时间 |
| 同步中 | 进度条 + 当前文件名 + 暂停 |
| 暂停 | 进度条停在当前位置 + 继续 |
| 失败 | 「N 项失败」+ 重试 |
| 完成 | 短暂显示「同步完成」，随后回到「已是最新」 |

- 卡片与页面共用同一份状态，任一处操作另一处即时同步。
- 卡片的点击目标：卡面进同步中心（本页），按钮执行对应动作。

## 八、异常与边界

| 场景 | 表现 |
|---|---|
| 找不到电脑 | 「未发现电脑」，提示确认同一 Wi-Fi 与电脑端已启动 |
| 传输中 Wi-Fi 断开 | 任务转暂停，恢复网络后可继续；不自动重连重传 |
| 磁盘空间不足 | 开始前预检剩余空间，不足则中止并提示需要多少 |
| 单个文件失败 | 计入失败列表，其余继续；不因一个文件中断整次同步 |
| 结构不符 | 中止并提示缺哪个目录，不擅自创建非白名单目录 |
| 同步中删除内容 | 已传部分保留，下次同步按差异补齐 |
| 同一文件重复同步 | 大小与时间一致即跳过，不重传 |

## 九、已定稿的取舍

| 议题 | 结论 |
|---|---|
| 同步方向 | **双向**，默认增量；可切单向（仅上/仅下） |
| 目录约束 | **结构固定**，多余目录双向都不同步、也不删除 |
| 配置同步 | `config/config.json` **只从电脑下发**，手机改动不回写 |
| ipinfo 存储 | **按类型分片**：`ipinfo/data/{type}.json` + `meta.json` 清单；任一分片超 8 MB 时按 id 首字符分 16 桶；不做单文件 |
| 运行时查询 | **手机端落 SQLite（Room）**：JSON 只作传输与校验，查询、搜索、分页、计数一律走库 |
| 数据读写边界 | **JSON 单向只读**（PC 生成、手机导入不回写）；导入的元数据表手机只读；本地状态（历史、Tab 查看、音量）永不进同步；**进度是唯一双向业务数据**，走独立通道不塞分片 |
| 冲突处理 | 保留较新，旧的改名留档，不静默删除 |
| 进度粒度 | 按**字节**，不按文件数 |
| 断点续传 | **支持，两级持久化**：文件级记已传字节、任务级记清单；恢复前向电脑端核对已接收长度，应用被杀或断电后仍可续 |
| 完整性校验 | **四道**：分块清单 → 块级比对（只重传坏块）→ fsync 落盘确认 → 端到端整文件 hash 回执；回执通过才置 `synced` |
| 哈希算法 | **BLAKE3**（受限平台退 SHA-256，块降到 512 KiB）；另做每周约 1% 的静默损坏巡检 |
| 是否引入现成同步内核 | **不整体引入**；块级增量、分块清单、冲突留档的机制照 rsync / Syncthing 的成熟做法，实现自建 |
| 双向判定依据 | 两端各存**同步基线**（路径→hash），以基线判断是否被改，任务成功才整体更新基线 |
| 服务形态 | **常驻前台服务**：页面挂载与否都执行；只有关掉 Keeper 或用户停用才结束；进程被杀按 `START_STICKY` 恢复 |
| 垃圾清除 | 分片临时文件 / 冲突副本 / 断点 / 日志分别有 7 天、30 天、7 天、7 天的保留期；只清自己产生的中间产物，不删白名单内的正式内容 |
| 同步卡职责 | 只订阅状态，不自己传输 |

## 十、与其它文档的关系

| 文档 | 关系 |
|---|---|
| [index.md](../../../index.md) | 文件层定义、`syncState` 的语义 |
| [home/index.md](../home/index.md) | 同步卡的显隐与点击目标 |
| [card/index.md](../../components/card/index.md) | 同步卡的四态与按钮 |
| [layout/index.md](../layout/index.md) | 本页骨架、二级页面进出 |
| [data-transfer.md](../../../data-transfer.md) | 传输协议细节；**目录白名单以本文为准**（新增 `ipinfo` 与 `config`，字幕归到 `media/subtitles`） |
