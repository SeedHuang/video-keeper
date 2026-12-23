# 日志与诊断

PC 端日志写到哪、写什么、哪些绝不写；导出诊断包时包含什么、剔除什么。

原则：**日志是给排查用的，不是给监控用的**。不上传、不埋点、不做远程遥测。

## 一、位置与滚动

| 项 | 约定 |
|---|---|
| 目录 | `%USERPROFILE%\.video-keeper\logs\` |
| 文件 | `app.log`（主进程）、`sync.log`（同步）、`crawler.log`（sidecar） |
| 滚动 | 单文件 5 MB，按天切分 |
| 保留 | 7 天；超出自动删除 |
| 编码 | UTF-8，一行一条 JSON |

- `resource` 内不写日志；日志不随同步下发手机。
- sidecar 由主进程统一收 stdout/stderr 落到 `crawler.log`，避免两份。

## 二、一条日志长什么样

```json
{"ts":"2026-12-23T17:40:12.318+08:00","level":"warn","module":"sync","event":"upload.rejected","code":"E_REJECTED","traceId":"t_9f2c","path":"video/extras/bloopers.mkv","deviceId":"VK-7F3A","msg":"path in rejected list"}
```

| 字段 | 必须 | 说明 |
|---|---|---|
| `ts` | 是 | 本地时间带时区 |
| `level` | 是 | error / warn / info / debug |
| `module` | 是 | app / sync / library / crawler / user |
| `event` | 是 | 稳定事件名，如 `upload.rejected` |
| `code` | 否 | 错误码，取自 [errors.md](errors.md) |
| `traceId` | 否 | 一次请求 / 任务的关联 id |
| `path` | 否 | 相对 `resource` 的路径 |
| `msg` | 是 | 一句人话，不拼接大对象 |

- 需要排错的上下文放结构化字段，不把整段 JSON 塞进 `msg`。
- 级别默认 `info`；`debug` 通过启动参数或环境变量开启，不放进设置页。

## 三、绝不写入

| 内容 | 原因 |
|---|---|
| 密码、密码哈希、token 原文 | 可复用凭据 |
| `secrets.json` 的任何值 | provider 密钥 |
| 二维码载荷 / 配对码 / 核对码 | 短时有效也一样敏感 |
| 字幕与歌词正文、文件内容 | 版权与隐私 |
| 完整绝对路径中的用户名 | 泄露 Windows 账户名 |

- 路径统一记相对 `resource`；必须记绝对路径时把用户目录替换成 `~`。
- IP 可记（局域网排查需要），但不与账号名一起出现。
- 异常堆栈只保留本应用帧，不整段打印第三方库日志。

## 四、关联与排查

| 场景 | 关联字段 |
|---|---|
| 一次手机请求 | `traceId` + `deviceId` |
| 一次同步任务 | 手机上 `taskId`（随 notify 传入） |
| 一次抓取任务 | `jobId` + `sourceId` + `version` |
| 一次字幕任务 | `subtitleJobId` + `provider` |
| 一次分片生成 | `dataVersion` + `schemaVersion` |

- 日志里能回答「谁、对哪个对象、在什么时候、失败了什么」即可，不做全链路埋点。
- 同一错误只记一条，重试记次数，不重复刷屏。

## 五、诊断包

设置页「导出诊断」生成一个 zip，默认写到用户选择的位置，导出前显示体积与路径。

| 包含 | 不包含 |
|---|---|
| 最近 3 天日志 | `secrets.json` |
| 版本：应用 / sidecar / 协议 / schema | `user.db` 与账号哈希 |
| `config.json`（路径打码） | `resource` 内任何文件 |
| 同步与抓取状态快照、最近失败摘要 | 图片、字幕、媒体内容 |
| 各库 schema 版本与条数 | 二维码与配对码 |

- 体积上限 20 MB；超出只带最近一天日志，并在包内 `manifest.json` 注明。
- 包内附 `manifest.json`：生成时间、包含项、剔除项，便于对方确认没夹带。
- 崩溃转储（Electron crashReporter）只落本地，不自动上传；需要时由用户另行提供。
- 导出动作本身写一条 `info` 日志，不记录包内容。

## 六、清理与验收

| 项 | 约定 |
|---|---|
| 自动清理 | 按天保留 7 天；单文件超过 5 MB 时切分，切分文件随日期一起过期 |
| 手动清理 | 设置页「清空日志」confirm 后删除目录内容 |
| 日志失败 | 写不进去时降级到内存环形缓冲，不阻塞业务 |
| 验收 | 能按 `traceId` 串起一次任务；诊断包不含密钥与媒体 |

## 七、与其它文档

| 文档 | 关系 |
|---|---|
| [错误码](errors.md) | 日志里的 `code` 唯一来源 |
| [PC 同步服务](servcies/pc/sync/index.md) | 请求与传输日志 |
| [抓取服务](servcies/pc/crawler/index.md) | sidecar 日志与任务关联 |
| [安装与分发](distribution.md) | 诊断包与卸载保留 |
| [安全](security.md) | 凭据与脱敏边界 |
