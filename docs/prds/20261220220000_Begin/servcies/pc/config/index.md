# 配置服务 · PC 端

PC 端的**配置源头**：维护 `PCSettings`、管住 resource 根目录与白名单、生成下发给手机的 `config/config.json`。

它不扫描媒体、不生成分片、不管账号；手机侧拿到的是**快照**，本机覆盖在 Android 配置服务里叠加（见 [Android 配置服务](../../android/config/index.md)）。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| `PCSettings` 读写、校验、默认值 | 不扫描 `resource`、不生成 `ipinfo` |
| resource 根目录的选择与校验 | 不写账号、不碰会话 |
| 白名单目录固定清单 | 不判断「哪台手机该收什么」 |
| 生成 `resource/config/config.json` 与 `configVersion` | 不做任务调度、不推 offer |
| 保存敏感项（provider token），加密存储 | 不下发密钥、不把 token 写日志 |
| 配置变更广播 | 不反向指挥同步任务 |

- **唯一写方**：`resource/config/config.json` 只由本服务写；同步服务要把实际端口写回，也只能调 `updateSettings`。
- **没有默认 resource 目录**：未设置时返回 `E_NO_RESOURCE`，界面进引导（见 [resource-management.md](../../../resource-management.md)）。
- **配置不进同步**：`PCSettings` 只在本机；下行的是另一份「手机需要的键」。

## 二、本机配置

| 项 | 约定 |
|---|---|
| 位置 | `%USERPROFILE%\.video-keeper\config.json` |
| 结构 | [`PCSettings`](../../../types/user.md)：`resourcePath`、`syncPort`、`maxLoginAttempts`、`lockoutMinutes`、`notifySync`、`notifyCrawl` |
| 写入 | 临时文件 → `fsync` → 原子替换；保留 `config.json.bak` 上一次可用版本 |
| 未知键 | 保留不删，向前兼容；不因多一个键拒绝启动 |
| 类型不符 | 回退默认值并记一条告警，不静默改写文件 |
| 权限 | 只存本机设置；`user.json` / `security.json` 归 [用户服务](../user/index.md) |

- `syncPort` 是**运行时值**：启动时 `listen 0` 由系统分配，监听成功后由同步服务回调写入；重启会变，不承诺固定端口。
- 端口变更只影响本次运行，不触发 `configVersion`，不引起手机重新拉配置。

### 2.1 敏感项

| 项 | 约定 |
|---|---|
| 存放 | `%USERPROFILE%\.video-keeper\secrets.json`，用 Electron `safeStorage` 加密 |
| 内容 | 字幕 provider token（当前只有 `assrt.token`）等第三方凭证 |
| 禁写 | 不进 `config.json`、不进 `resource`、不下发手机、不入日志 |
| 未配置 | 对应能力整体禁用（如字幕抓取），不反复 401 |

- 加密不可用（系统凭据服务异常）时，只允许进程内临时值，重启即失效，并提示用户。
- 导出诊断包默认剔除 `secrets.json`。

## 三、下行配置生成

产物：`resource/config/config.json`，扁平键 + `configVersion`。手机按 manifest 比对版本拉整包，不在本服务做差异。

| 组 | 键 | 固定 / 可覆盖 |
|---|---|---|
| 同步策略 | `sync.direction`、`sync.auto`、`sync.intervalMin`、`sync.chargeOnly` | 可覆盖 |
| 同步固定项 | `sync.wifiOnly`、`phaseOrder`、`blockSize`、`hashAlgo`、`sync.excludeScope` | 固定 |
| 校验 | `sync.verifyWeekly` | 可覆盖 |
| 合并 | `merge.forkPolicy` | 可覆盖 |
| 合并固定项 | `merge.conflictKeepDays` | 固定 |
| 缓存 | `cache.posterLimitMB` | 可覆盖（受上限约束） |
| 存储 | `storage.*` | 固定 |

- **键名与类型只有一份**：默认值与说明以 [配置管理](../../../ui/android/pages/configManagment/index.md) 为准，本服务只负责生成与校验，不另定一套。
- **`security.*` 不下发**：生物识别、允许扫码登录属于手机本地开关，写进 `config.json` 会被手机忽略且造成误解，直接不生成。
- **生成触发**：启动、设置页保存、白名单变化、手动「重新生成」。每次内容变化 `configVersion+1`；同版本绝不换内容。
- **原子写**：失败保留旧 `config.json` 与旧版本号，手机继续用上一版，不会拿到半包。
- **不写敏感值**：token、密码、`accountId` 一律不出现。

## 四、白名单与目录

| 项 | 约定 |
|---|---|
| 白名单 | `media/{video,audio,subtitles}`、`ipinfo/{images,data}`、`config` |
| 可编辑 | 否。白名单是固定项，改动会直接破坏手机的同步假设 |
| 根目录校验 | 绝对路径、存在、可写、不在安装目录内、不是磁盘根、不是用户主目录本身 |
| 变更根目录 | 危险操作：先停同步与抓取，再切换；旧目录不自动迁移、不自动删除 |
| 抽查 | 启动时 `stat` 一次；运行中丢失由资源库与同步各自报错，配置服务不轮询磁盘 |

- 白名单同时供资源库扫描与同步 manifest 使用；两处都读本服务的同一份常量，不各写一遍。

## 五、对外接口

| 接口 | 返回 / 作用 | 调用方 |
|---|---|---|
| `getSettings()` | `PCSettings` | 设置页、同步服务 |
| `updateSettings(patch)` | 校验失败不写入、保留旧值并记告警（见第六节）；写入失败返回 `E_READONLY` / `E_SPACE`；成功才广播 | 设置页、同步服务（回写端口） |
| `getResourceRoot()` | 已校验的根目录；未设置抛 `E_NO_RESOURCE` | 资源库、抓取服务、同步服务 |
| `getWhitelist()` | 固定白名单目录 | 资源库、同步服务 |
| `regenerateConfig()` | 重建 `config.json`，`configVersion+1` | 设置页、排查工具 |
| `getConfigVersion()` | 当前版本与生成时间 | 同步服务（写 `meta`）、设置页 |
| `setSecret(key, value)` / `hasSecret(key)` | 加密保存 / 查询是否存在，**不返回明文** | 设置页、抓取服务 |
| `onConfigChanged` | 变更广播（设置 / 版本 / 根目录） | 全站 |

- 服务启动时读一次配置并缓存；运行期只监听广播，不每次读盘。
- `hasSecret` 只回答「有没有」，抓取服务执行时再取一次明文，用完即弃。

## 六、异常

| 场景 | 处理 |
|---|---|
| `config.json` 损坏 | 用 `.bak` 恢复；再失败用默认值并提示，不阻塞启动到无法设置 |
| 并发写 | 单写队列 + 文件锁；后写者覆盖前写者，但都要重新校验 |
| 根目录被移走 / 只读 | 返回 `E_NO_RESOURCE` / `E_READONLY`，界面进引导，不自动新建目录 |
| 磁盘空间不足 | 生成失败返回 `E_SPACE`，保留旧 `config.json` |
| `safeStorage` 不可用 | 敏感项只存活于本次进程，提示重新输入 |
| 未知键或类型不符 | 保留未知键、回退非法值，记告警不崩溃 |

## 七、与其它文档

| 文档 | 关系 |
|---|---|
| [PC 服务总览](../index.md) | 服务边界与依赖方向 |
| [资源库服务](../library/index.md) | 读根目录与白名单，不写配置 |
| [PC 同步服务](../sync/index.md) | 回写端口、读白名单与版本 |
| [抓取服务](../crawler/index.md) | 读根目录，取 provider token |
| [Android 配置服务](../../android/config/index.md) | 对端：存快照 + 本机覆盖 |
| [配置管理](../../../ui/android/pages/configManagment/index.md) | 键名、默认值与可覆盖范围的唯一说明 |
| [types/user.md](../../../types/user.md) | `PCSettings` 结构 |
| [resource-management.md](../../../resource-management.md) | 配置目录与端口约定 |
