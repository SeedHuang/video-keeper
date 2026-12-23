# 数据与迁移

PC 端本地数据的归属、备份与升级规则。只覆盖本机库与分片，不涉及手机侧 Room 迁移。

## 一、数据归属

| 数据 | 位置 | 性质 | 丢了会怎样 |
|---|---|---|---|
| 账号 / 会话 / 绑定 | `%USERPROFILE%\.video-keeper\user.db` | 权威 | 无法登录、要重新配对 |
| 同步事件 / 拒收 / hash 缓存 | `.video-keeper\sync.db` | 半权威 | 拒收失效、离线手机补拉不到删除事件 |
| 资源索引 / 手工绑定 | `.video-keeper\library.db` | 部分可重建 | 扫描能重建索引，**手工绑定会丢** |
| 抓取任务 / 待确认结果 | `.video-keeper\crawler.db`（sidecar） | 权威 | 任务与未确认结果丢失 |
| 元数据分片 | `resource/ipinfo/` | **权威** | 作品元数据丢失，手机侧跟着缺 |
| 媒体与字幕 | `resource/media/` | 权威 | 文件本身没了 |

- `library.db` 里只有索引与绑定；元数据正文在 `ipinfo`，**不要把它当可随时重生成的产物**。
- `ipinfo` 不自动备份：体积与 `resource` 同量级，靠用户自己的目录备份或同步副本。

## 二、schema 版本

| 库 | 版本键 | 位置 |
|---|---|---|
| user | `schemaVersion` | `auth_meta` |
| sync | `schemaVersion` | `sync_meta` |
| library | `schemaVersion` | `library_meta` |
| crawler | `schemaVersion` | `crawl_meta`（sidecar 自带） |

- 每个库只认自己的版本号，不共享一个全局版本。
- 分片在 `meta.json` 里另带 `schemaVersion`，手机只导入自己支持的版本；不支持返回 `E_VERSION_MISMATCH` 并跳过该分片。

## 三、迁移规则

1. **只向前**：一个版本一步，按顺序执行，不跳版本。
2. **单事务**：一个版本的 DDL 与数据修补在同一事务里；失败整体回滚。
3. **先备份**：迁移前把对应库复制到 `.video-keeper/backup/<db>-v<旧版本>-<时间戳>.db`，保留最近 3 份。
4. **不降级**：库版本高于程序支持的版本时，程序拒绝打开该库并提示「请升级守藏」，绝不尝试读高版本表。
5. **失败不硬修**：迁移失败恢复备份，进入只读安全模式并给日志路径；不自动删库、不重建空库。
6. **sidecar 独立**：`crawler.db` 由 sidecar 自己迁移；协议版本不兼容时主程序拒绝启动 sidecar，不替它改库。

## 四、备份与恢复

| 场景 | 做法 |
|---|---|
| 版本升级 | 自动按第三节备份，不需要用户操作 |
| 手动备份 | 设置页「导出诊断」不含库；库备份需复制 `.video-keeper` 目录 |
| 恢复 | 退出应用 → 用备份文件替换 → 启动时按版本迁移 |
| 换机 | 复制 `.video-keeper` 与 `resource`；账号库能否解密取决于同一 Windows 用户 |
| 清理 | 只清理 `backup/` 中超出 3 份的旧备份，不动当前库 |

- `secrets.json` 不进备份包：DPAPI 绑定 Windows 用户，换用户后解不开，备份它没有意义。
- 备份文件含账号哈希与绑定公钥，不对外发送。

## 五、验收清单

| 项 | 通过标准 |
|---|---|
| 迁移成功 | 版本号递增；纯 DDL 版本条数不变，含数据修补的版本按该版本声明的期望条数核对；索引可用 |
| 迁移失败 | 恢复备份、只读启动、日志有明确原因 |
| 高版本库 | 拒绝打开并提示升级，不写入 |
| 手机分片 | 不支持的 `schemaVersion` 被跳过，不同步坏数据 |
| 手工绑定 | 迁移后仍在；重建索引不会抹掉 |
| 备份轮转 | 最多保留 3 份，旧备份自动清理 |

## 六、与其它文档

| 文档 | 关系 |
|---|---|
| [PC 用户服务](servcies/pc/user/index.md) | `user.db` 表结构 |
| [PC 同步服务](servcies/pc/sync/index.md) | `sync.db`、分片 `meta.json` |
| [资源库服务](servcies/pc/library/index.md) | `library.db` 与 `ipinfo` 的关系 |
| [抓取服务](servcies/pc/crawler/index.md) | `crawler.db` 与 sidecar 版本 |
| [安装与分发](distribution.md) | 升级与卸载时保留哪些数据 |
| [错误码](errors.md) | 版本不兼容与只读状态 |
