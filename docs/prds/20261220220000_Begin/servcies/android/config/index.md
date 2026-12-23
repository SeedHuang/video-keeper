# 配置服务 · Android 端

手机侧的**配置落地层**：把 PC 下发的 `config/config.json` 存成只读快照，叠加本机覆盖与安全开关，向页面与其它服务输出「当前生效值」。

它不生成配置、不参与内容同步判断——同步服务只读生效值执行。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 存 PC 下发的配置快照（只读） | 不回写 `config.json`、不上传覆盖 |
| 本机覆盖的读写与恢复默认 | 不判断「哪台电脑该收什么」 |
| 安全开关（生物识别、授权扫码登录） | 不管账号、会话、密码 |
| 浏览态：Tab 已读时间、上次页面 | 不存播放进度（归播放记录服务） |
| 输出生效配置给页面与服务 | 不生成分片、不读写媒体库 |

- **三层生效顺序**：本机覆盖 > PC 快照 > 内置默认。
- **只有可改项能被覆盖**：固定项即使写了覆盖也忽略，并记一条告警日志。
- **每设备项**（如逐台暂停）不在这里，归[用户服务](../user/index.md)的绑定表。

## 二、对外接口

| 接口 | 返回 / 作用 | 调用方 |
|---|---|---|
| `getEffective()` | 合并后的生效配置 | 同步服务、页面、UI 开关 |
| `getSnapshot()` | PC 快照 + `snapshotVersion` | 配置管理页（只读区） |
| `getOverrides()` | 本机覆盖键值 | 配置管理页 |
| `setOverride(key, value)` | 写一项覆盖；校验白名单与类型 | 配置管理页 |
| `resetOverride(key)` / `resetAllOverrides()` | 恢复默认 | 配置管理页（confirm） |
| `applySnapshot(version, entries)` | 整包替换快照 | **同步服务**（配置导入） |
| `getFlag(key)` / `setFlag(key, value)` | 本地安全开关 | 登录页、配置管理页 |
| `getUiState(key)` / `setUiState(key, value)` | 浏览态（Tab 已读时间、上次 Tab） | 首页、视频 / 音频首页 |
| `onConfigChanged` | 生效值变更广播 | 全站 |

### 2.1 可覆盖白名单

只有配置管理页 3.1 列出的 9 项可写覆盖：

`sync.direction`、`sync.auto`、`sync.intervalMin`、`sync.chargeOnly`、`merge.forkPolicy`、`sync.verifyWeekly`、`cache.posterLimitMB`、`security.allowPcQrLogin`、`security.biometric`。

- 其余键（`sync.wifiOnly`、`phaseOrder`、`blockSize`、`hashAlgo`、`merge.conflictKeepDays`、`storage.*`、`sync.excludeScope`）属于固定项：只读展示，写覆盖直接拒绝。
- 存储上分两张表：`security.allowPcQrLogin` 与 `security.biometric` 写 `security_flag`，其余 7 项写 `config_override`；`getEffective()` 合并时按同一优先级，调用方不感知差异。
- 键的默认值与说明以[配置管理](../../../ui/android/pages/configManagment/index.md) 3.1 / 3.2 为准，本服务只维护同一份键名与类型校验。

## 三、表结构（SQLite / Room）

```sql
-- PC 下发的配置快照：只读，由同步服务整包替换
CREATE TABLE config_snapshot (
  key        TEXT PRIMARY KEY,               -- config.json 的扁平键，如 sync.auto
  value_json TEXT NOT NULL                   -- 原值 JSON（布尔 / 数字 / 字符串）
);

-- 本机覆盖：存 7 个非安全类白名单键；两个 security.* 落 security_flag
CREATE TABLE config_override (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL                -- UTC 毫秒
);

-- 本地安全开关：不进同步、不随 config.json 下发
CREATE TABLE security_flag (
  key        TEXT PRIMARY KEY,               -- biometric | allowPcQrLogin
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 浏览态：Tab 已读时间、上次停留的 Tab 等轻量 UI 状态
CREATE TABLE ui_state (
  key        TEXT PRIMARY KEY,               -- tabSeen.video | tabSeen.sound | lastTab.video …
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 配置元信息：快照版本、schema 版本
CREATE TABLE config_meta (
  key   TEXT PRIMARY KEY,                    -- snapshotVersion | schemaVersion
  value TEXT NOT NULL
);
```

- `config_snapshot` 用「键 → JSON」而不是一列一个字段：PC 的配置结构会加键，加键不需要迁移表。
- 统一用 Room 而不引 DataStore：配置、覆盖、开关与其它服务同库，便于一次事务内替换快照并广播。
- `config_override` 与快照同结构，合并时按键覆盖；`updated_at` 只用于排查，不参与冲突。
- `security_flag` 单独一张表：它们只在本机生效，绝不进 `config.json` 回流到 PC。

### 3.1 表关系

全部是键值表，没有 SQL 外键；关系只体现在**同 key 的覆盖**与 `security.*` 的分流：

```mermaid
erDiagram
    config_snapshot {
        TEXT key PK
        TEXT value_json
    }
    config_override {
        TEXT key PK
        TEXT value_json
        INTEGER updated_at
    }
    security_flag {
        TEXT key PK
        TEXT value_json
    }
    ui_state {
        TEXT key PK
        TEXT value_json
    }
    config_meta {
        TEXT key PK
        TEXT value
    }

    config_snapshot |o--o| config_override : "同 key（逻辑覆盖）"
```

- **`config_snapshot` 与 `config_override` 是一对零或一**：覆盖按 key 叠在快照上，覆盖可以存在而快照没有该键（用内置默认）。
- **`security_flag` 是 security.* 的覆盖存储**：`security.biometric` 与 `security.allowPcQrLogin` 不进 `config_override`，读取时与覆盖同层合并。
- **`ui_state` 与 `config_meta` 独立**：前者是 Tab 已读时间等浏览态，后者是快照版本 / schema 版本，都不参与合并。

## 四、读取与合并

| 场景 | 走法 |
|---|---|
| 取一项生效值 | 先查 `config_override`，未命中查 `config_snapshot`，再缺省用内置默认 |
| 页面展示固定项 | 只读 `config_snapshot`，不合并覆盖 |
| 恢复默认 | 删除对应 `config_override` 行，触发 `onConfigChanged` |
| 快照更新 | `applySnapshot` 在事务内清表重写 + 更新 `snapshotVersion`，成功后广播 |
| Tab 角标 | 读 `ui_state.tabSeen.{tab}` 与内容 `created_at` 比较，得出未看新增数 |

- 合并结果按调用方缓存：同步任务开始时取一次 `getEffective()`，任务期间不重读，避免中途换策略。
- 覆盖值类型必须与快照一致；不一致拒绝写入并返回错误，不做静默转换。

## 五、数据所有权

| 表 | 写方 | 读方 |
|---|---|---|
| `config_snapshot` / `config_meta` | 配置服务（由同步服务触发 `applySnapshot`） | 配置服务、同步服务、页面 |
| `config_override` | 配置服务（配置管理页命令） | 配置服务 |
| `security_flag` | 配置服务（配置管理页、登录页） | 登录页、配置管理页 |
| `ui_state` | 配置服务（页面浏览时写） | 首页、视频 / 音频首页 |

- 同步服务不直接写这些表，只调 `applySnapshot`。
- 页面不写快照，只写覆盖与开关。

## 六、异常

| 场景 | 处理 |
|---|---|
| 快照里出现未知键 | 忽略并记日志，不阻塞其它键生效 |
| 覆盖键不在白名单 | 拒绝写入，返回「该配置固定」 |
| 覆盖值类型不符 | 拒绝写入，保留旧值 |
| 快照版本回退 | 拒绝应用，保留现有快照（防止旧包覆盖新配置） |
| 缺 `config_snapshot` | 全部用内置默认，页面标「等待电脑下发」 |

## 七、与其它文档

| 文档 | 关系 |
|---|---|
| [配置管理](../../../ui/android/pages/configManagment/index.md) | 可改 / 固定 / 每设备项的界面与取值 |
| [同步服务](../sync/index.md) | 配置分片的导入方；读取生效值执行策略 |
| [登录页](../../../ui/android/pages/login/index.md) | 生物识别与授权扫码开关 |
| [首页](../../../ui/android/pages/home/index.md) / [视频首页](../../../ui/android/pages/videoHome/index.md) | Tab 未看新增角标读 `ui_state` |
| [用户服务](../user/index.md) | 每设备项（逐台暂停）在绑定表里 |
