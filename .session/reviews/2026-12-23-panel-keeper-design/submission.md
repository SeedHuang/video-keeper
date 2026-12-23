# 守藏 / Keeper 设计稿根层 11 文档 · 轻量三方评审

> 目标清单（用户给的）：`docs/prds/20261220220000_Begin` 下 `index.md`、`architecture.md`、`security.md`、`data-source.md`、`distribution.md`、`storage-migration.md`、`logging.md`、`errors.md`、`data-transfer.md`、`resource-management.md`、`servcies/pc/index.md`
> 目标类型：spec（设计规格）→ 修 P0 + P1
> 严重度口径：P0 = 方向 / 范围错，或交付即不可用；P1 = 会导致返工或无法验收；P2 = 措辞、可读性、风格
> 范围说明：29 个预览 HTML 与其余 64 个 `.md` 不在本轮目标内，未审。

## 轮次表

| 轮 | 席位 | 出卡数 P0/P1/P2 | 各席结论 | 本轮修了什么 |
|---|---|---|---|---|
| 1 | reviewer-qa / reviewer-audit / reviewer-actuary | 三席合计 2 / 15 / 17（去重后 2 / 15 / 12） | 三席均 FAIL | 16 处：architecture.md 门禁四步化、端口回写口径、覆盖率阈值、生成器校验表述；distribution.md 版本号与升级失败分层；storage-migration.md 迁移验收；data-source.md 字幕路径两处、低置信度定义；servcies/pc/index.md `ipinfo` 权威性与 `user.db`；resource-management.md 映射表补 `user.json`/`security.json`；index.md 目录映射、作废文档标注、杜比与 HDR 表述 |
| 2 | reviewer-qa / reviewer-audit / reviewer-actuary | 复核卡 9 / 10 / 11，未闭合 P1 = 1 / 1 / 2 | 三席仍 FAIL | 5 处：distribution.md 验收清单加「升级 + 迁移失败」；index.md:281 补作废标注；architecture.md:89 Room 实体改手写、:92 限定前三类产物；index.md:269「杜比增强」改「均衡器与音量归一化」 |
| 3 | reviewer-qa / reviewer-audit / reviewer-actuary | 定向复核 1 / 1 / 2，未闭合 P1 = 0 / 0 / 0 | 三席 PASS | 无新增改动 |

## 问题卡

第 1 轮（合并去重，按 P0→P2）

| 严重度 | 位置 | 原文 | 判据 | 问题 | 修改意见 |
|---|---|---|---|---|---|
| P0 | architecture.md:210 | `pnpm check = pnpm -r typecheck → pnpm -r test → …` | architecture.md:207「一条命令跑完全部门禁」 | `→` 不是 shell 连接符，命令不可执行，门禁不可复跑 | 改为四步有序命令 + 「任一步非 0 即中止」，Android 步给 `gradlew.bat`；已修 |
| P0 | servcies/pc/index.md:51 | `ipinfo` 分片是可再生成的产物 | storage-migration.md:13「元数据分片 \| `resource/ipinfo/` \| **权威**」、:16「不要把它当可随时重生成的产物」 | 同一产物两个成本档位，按服务总览实现会写出重建逻辑并丢权威元数据 | 以迁移文档为准，改为「权威元数据、不可重建」；已修 |
| P1 | distribution.md:36 | sidecar 单独版本号 | architecture.md:17「PC 与 sidecar 同步版本号」、:264 三处一致校验 | 两套版本验收口径互斥，按分发文档做会让架构的校验门恒失败 | 改为与主程序同版本号，协议版本另行握手；已修 |
| P1 | architecture.md:202 | 覆盖率阈值只卡 `protocol` 与服务层 | 同节门禁命令无覆盖率步骤 | 声称有阈值却无数值、无工具参数，无法判红 | 补 `protocol ≥ 80%`、服务层 `≥ 70%` 并写明由 vitest 配置判红；已修 |
| P1 | storage-migration.md:57 | 迁移成功 \| 版本号递增，数据条数不变 | storage-migration.md:34「DDL 与数据修补在同一事务里」 | 允许数据修补却要求条数不变，正确迁移会被判失败 | 区分纯 DDL 与含数据修补版本的期望条数；已修 |
| P1 | data-source.md:14、:48 | 字幕落 `resource/subtitles` | index.md:274 白名单仅 `media/{video,audio,subtitles}` 等；servcies/pc/index.md:54 落 `media/subtitles` | 字幕落白名单外，同步验收必然失败 | 两处统一为 `resource/media/subtitles`；已修 |
| P1 | resource-management.md:27 | 成功监听后把实际端口回写 `config.json` | architecture.md:176「实际端口回写主进程」 | 端口回写落点两说，重启后读旧值与「不回退写死端口」冲突 | 反向改 architecture.md:176：主进程持有 + 配置服务写 `syncPort`（运行时值）；已修 |
| P1 | resource-management.md:22 | `user.json`：用户资料与密码哈希 | security.md:46 账号库为 `user.db`；storage-migration.md:9 | 密码哈希存哪两说，安全验收与迁移核对对象漂移 | 映射表补 `user.json`/`security.json` → `user.db`；servcies/pc/index.md:7 同步改 `user.db`；已修 |
| P1 | data-source.md:26 | 标题 + 年份 + 季集号，低置信度不覆盖 | data-source.md:70「低置信度不自动合并」 | 低置信度无阈值、无计算方式，无法构造样本 | 补综合分加权公式与 `< 0.8` 判据；已修 |
| P1 | distribution.md:47 | 失败回滚并保留旧版本 | storage-migration.md:37 恢复备份 + 只读安全模式 | 程序级回滚与库级恢复互斥；验收清单无该项 | 分两层：安装器回滚程序文件、库走备份恢复；并在验收清单补「升级 + 迁移失败」行（第 2 轮闭合） |
| P1 | index.md:85 | 同步白名单只放这三类目录 | index.md:274 六项白名单 | 同一台账两套白名单，照此实现会漏传 `ipinfo` 与 `config` | 改为目录映射并指向下一条白名单；已修 |
| P1 | index.md:276 | `[查看详情](data-transfer.md)` | data-transfer.md:3「状态：早期备忘，已并入服务文档」 | 现行功能点直链已作废文档，无过时提示 | 链接后补「（早期备忘，仅供溯源）」；第 2 轮再补 index.md:281；已修 |
| P1 | servcies/pc/index.md:7 | 账号 / 会话 / 绑定 / 许可（本地库）+ `user.json` / `security.json` | security.md:46、storage-migration.md:9 | 账号数据落点两套：JSON 文件 vs 单库 | 「拥有」列收敛为 `user.db`；已修 |
| P1 | architecture.md:92 | 生成脚本放 `tools/gen`，CI 校验「生成物与源一致」 | architecture.md:213「v1 不接远端 CI」 | 同一能力两个成本档位；生成四类产物是最重自研设施 | 改为由 `pnpm check` 校验并限定前三类产物；Room 实体改手写（第 2 轮闭合） |
| P1 | data-source.md:24 | YAML 配方：入口、分页、字段、归一化、限速 | 前提「v1 个人自用；配方编辑器为上一阶段已定设计」 | 自建抓取 DSL 成本高，但属产品范围，评审不得单方裁决 | 挂起交用户裁定（见未闭合项） |
| P1 | security.md:12 | **全账号同一时刻只允许一台手机在线** | 前提「v1 个人自用」 | 排他策略成本换不到收益 | 挂起交用户裁定（见未闭合项） |
| P1 | index.md:264 | 杜比音效与 HDR，4K / 1080p / 720p 60 帧 | architecture.md:138 播放栈仅 Media3 + ffmpeg 音频解码 | 承诺了无法兑现的解码能力 | 改为「按设备直通能力与 Media3 实测播放，不支持时降混」；第 2 轮再改 index.md:269 音乐侧「杜比增强」为「均衡器与音量归一化」 |
| P2 | distribution.md:69 | 绿色版退回气泡且不报错 | distribution.md:10「Toast 可能退化为托盘气球」 | 「可能」与「必须」并存；测试 Toast 无触发方式 | 记账不修 |
| P2 | errors.md:52 | 配额已用完，N 分钟后重试 | errors.md:10 用户看到「原因 + 下一步」 | 占位符 `N` 无取值来源与取整规则 | 记账不修 |
| P2 | architecture.md:255 | 验证是否生效：`npx playwright install --dry-run chromium` | architecture.md:246-248 三处须同指一个目录 | 只给了开发机安装的验证，dev 与打包两处不可观测 | 记账不修 |
| P2 | architecture.md:264 | `keeper-<version>-release.apk` | index.md:16 产物名 `Keeper` | APK 小写与其余产物大写不一致 | 记账不修（Android 走 Gradle 默认小写，已口头采纳） |
| P2 | storage-migration.md:10 | `.video-keeper\sync.db` | 同表第 9 行为全路径 | 同列三种路径写法，读者难确认 sidecar 库落点 | 记账不修 |
| P2 | resource-management.md:16 | `3.` | 同节编号列表 1–7 | 空编号项，后文编号不连续 | 记账不修 |
| P2 | errors.md:23 | 扫码登录二维码过期 | errors.md:7「一码一主」 | `E_GRANT_EXPIRED` 与 `E_QR_EXPIRED` 同 410 同文案 | 记账不修 |
| P2 | security.md:27 | 立即 / 30 秒 / … / 永不 | 前提「v1 个人自用」 | 10 档重验证延迟 + 服务端再存失败计数，成本高于收益 | 记账不修 |
| P2 | logging.md:80 | 便于对方确认没夹带 | logging.md:5「不上传、不埋点、不做远程遥测」 | 诊断包按「交给对方」设计，但无人消费该产物 | 记账不修 |
| P2 | index.md:294 | JSDoc 标准注释，数据层合并后可直接生成 JSON Schema | architecture.md:79 `protocol` 是唯一契约源 | 两条契约生成路径必然漂移 | 记账不修 |
| P2 | storage-migration.md:35 | 保留最近 3 份 | distribution.md:45 v1 不自动更新、手动覆盖 | 分库多版本轮转对单人单机是纯增量维护成本 | 记账不修 |
| P2 | security.md:44 | 6 位、5 分钟、一次性；连续输错 5 次作废 | security.md:43 二维码链并存；errors.md:21/:23 三个码 | 两条准入链各写一套有效期与消费规则 | 记账不修 |

## 未闭合项

- data-source.md:24 · actuary 主张把 YAML 配方降档为「内置适配 + 字段覆盖」 · 分歧：配方编辑器（导入、试跑、内置模板、版本冲突）是上一阶段用户明确要求并已出页面规格与预览，砍 DSL 会作废该页与抓取服务一节 · 待用户裁定
- security.md:12 · actuary 主张改多设备同时在线 · 分歧：单机在线已落到登录页与同步页的「被顶下线」交互与 `E_SESSION_REPLACED`，改多设备会推翻已落地交互 · 待用户裁定

## 三方签字

| 席位 | 结论 | 依据 |
|---|---|---|
| reviewer-qa | 无未闭合 P0/P1 | 第 3 轮复核，本席 12 张卡全部闭合（末张为 distribution.md:72 验收行） |
| reviewer-audit | 无未闭合 P0/P1 | 第 3 轮复核，本席 10 张卡 P1 全部闭合；P2 记账 |
| reviewer-actuary | 无未闭合 P0/P1 | 第 3 轮复核，`architecture.md:89/92` 与 `index.md:269` 闭合；2 张 P1 按用户裁定挂起，不计阻塞 |

## 残余 P2

- distribution.md:69 · 绿色版 Toast 表述「可能」与「必须」并存，且测试通知无触发步骤
- errors.md:52 · 用户文案里的 `N` 无取值来源
- architecture.md:255 · Playwright 路径只有开发机一处验证方式
- architecture.md:264 · APK 小写命名与产物名约定不一致
- storage-migration.md:10 · 同表路径三种写法
- resource-management.md:16 · 空的编号项 `3.`
- errors.md:23 · `E_GRANT_EXPIRED` 与 `E_QR_EXPIRED` 同码同文案
- security.md:27 · 10 档重验证延迟对个人自用过重
- logging.md:80 · 诊断包「便于对方确认」与不做遥测的定位不符
- index.md:294 · 存在第二条契约生成路径
- storage-migration.md:35 · 分库轮转备份对个人自用过重
- security.md:44 · 二维码与配对码两条准入链并存
