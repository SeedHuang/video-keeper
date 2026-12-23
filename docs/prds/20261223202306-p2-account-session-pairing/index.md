# P2 账号、会话与配对（PRD）

> **状态**：已定稿
> **定稿**：2026-12-23（用户确认 Q-1 至 Q-5，designing-testcase-first 代签）
> **创建**：2026-12-23 20:23:06
> **来源**：`docs/prds/roadmap.md` 第三节 P2 行（「注册、登录、锁定、配对手机」）；设计源 `docs/prds/20261220220000_Begin` 的 `security.md`、`servcies/pc/user/index.md`、`servcies/android/user/index.md`、`ui/pc/pages/{onboarding,login}/index.md`、`ui/android/pages/login/index.md`
> **适用范围**：仓库 `d:\Seed\video-keeper`，`apps/pc`（账号库、会话、二维码、绑定）、`apps/android`（登录壳，是否新建见 Q-1）、`packages/protocol`（错误码扩列）；不含资源库、同步、抓取、播放
> **回答目标**：P2 要做到「首次运行能建号、能登录、错次能锁、手机能扫码登录并完成配对」，需要哪些功能、按什么批次做、如何机判
> **不适用**：资源目录与索引（P3）、双端同步与拒收（P4）、抓取与字幕（P5）、Android 播放与浏览（P6）、安装包与诊断（P7）

---

## 0 结论摘要（已裁 / 待裁）

| 编号 | 议题 | 裁定 | 前置 / 备注 |
|---|---|---|---|
| Q-1 | P2 是否新建 Android 工程并落登录页 | 已裁：**是**，只建最小 Gradle 工程（登录 + 会话存储 + 扫码授权），播放与列表留 P6 | 2026-12-23 用户确认；否则 roadmap P2 出口「扫码后可登录」只能脚本模拟 |
| Q-2 | 登录锁定取哪套策略 | 已裁：**单级 5 次 / 锁 5 分钟**（`maxLoginAttempts` / `lockoutMinutes`），`security.md` 的两级按此修订 | 2026-12-23 用户确认；裁定后回写 `security.md:26`，只留一套 |
| Q-3 | 会话时长是否可配 | 已裁：**固定 30 天滑动，不设开关**；改密、删号、手动下线即失效 | 2026-12-23 用户确认 |
| Q-4 | 密码哈希算法与参数 | 已裁：**scrypt**（N=16384, r=8, p=1, salt 16B, key 32B），存「算法 + 参数 + 盐 + 哈希」编码串 | 2026-12-23 用户确认 |
| Q-5 | 首次运行四步的落地范围 | 已裁：**四步全进 P2**，第 1 步只记目录与可写校验，扫描与索引留 P3 | 2026-12-23 用户确认 |

一句话结论：P2 交付「PC 账号权威 + 手机会话 + 二维码/配对码 + 首次运行四步 + Android 登录壳」，同步与播放后置。

## 1 事实基线

### 1.1 账号与会话口径（来自设计稿）

| 项 | 值 | 取数方式 |
|---|---|---|
| 账号权威 | PC 唯一 `admin`，注册 / 改密 / 删号只在 PC | `security.md:9`「| 账号权威 | **PC**：唯一 `admin`，注册、改密、删号只在 PC 发生 |」 |
| 手机在线台数 | 全账号同一时刻只允许一台手机在线 | `security.md:12`「| 手机会话 | 30 天滑动；**全账号同一时刻只允许一台手机在线** |」 |
| 顶下线语义 | 旧手机收 `E_SESSION_REPLACED`，只断同步不删数据 | `servcies/pc/user/index.md:55`「旧手机收到 `E_SESSION_REPLACED`…本地文件与记录保留，只断同步」 |
| token 存储 | 会话表只存 `token_hash`（SHA-256），不存原文 | `servcies/pc/user/index.md:153`「`token_hash   TEXT NOT NULL,                  -- SHA-256，不存原文`」 |
| 会话清理 | 已过期或被吊销的会话保留 30 天便于排查 | `servcies/pc/user/index.md:231`「| 已过期或被吊销的会话 | 30 天，便于排查「为什么被登出」 |」 |

### 1.2 凭据与锁定

| 项 | 值 | 取数方式 |
|---|---|---|
| 密码规则 | ≥ 8 位、含字母与数字、不得与用户名相同 | `security.md:39`「| 密码规则 | ≥ 8 位、含字母与数字、不得与用户名相同 |」 |
| 哈希 | scrypt / PBKDF2 + 随机盐，存编码串，不下发手机 | `security.md:40`「| 哈希 | scrypt / PBKDF2 + 随机盐，存编码串…|」 |
| 锁定（security） | 连续 5 次锁 1 分钟、10 次锁 5 分钟；锁定期拒绝密码与扫码 | `security.md:26`「| 锁定期 | 密码连续错误 5 次锁 1 分钟、10 次锁 5 分钟…|」 |
| 锁定（用户服务） | `maxLoginAttempts` 默认 5，锁 `lockoutMinutes` 默认 5 | `servcies/pc/user/index.md:130`「达到 `maxLoginAttempts`（默认 5）后锁 `lockoutMinutes`（默认 5）分钟」 |
| 登录页锁定文案 | 锁定必须给剩余时间 | `ui/pc/pages/login/index.md:84`「锁定文案必须给剩余时间，不能只说「已锁定」」 |
| 账号库 | `%USERPROFILE%\.video-keeper\user.db`，只存哈希 / 公钥 / 会话摘要 | `security.md:46`「| 账号库 | `%USERPROFILE%\.video-keeper\user.db`，只存哈希、公钥与会话摘要…|」 |

### 1.3 配对与扫码

| 项 | 值 | 取数方式 |
|---|---|---|
| 二维码 | 2 分钟、一次性、2 位核对码，不含密码与 token | `security.md:43`「| 二维码 | 2 分钟、一次性、2 位核对码…不含密码与 token |」 |
| 配对码 | 6 位、5 分钟、一次性，连续输错 5 次作废 | `security.md:44`「| 配对码 | 6 位、5 分钟、一次性；连续输错 5 次作废 |」 |
| 手机侧接口 | `POST /auth/grant`、`/auth/login`、`/auth/refresh`、`/devices/bind`、`/devices/unbind`、`/pc-login/authorize` | `servcies/pc/user/index.md:113-119` 接口表六行 |
| 绑定上限 | 一台手机最多绑 5 台电脑 | `security.md:13`「| 绑定 | 一台手机最多绑 5 台电脑…|」 |

### 1.4 首次运行四步

| 步 | 内容 | 取数方式 |
|---|---|---|
| 1 | 选择目录（绝对路径、存在、可写、非安装目录、非磁盘根、非主目录本身） | `ui/pc/pages/onboarding/index.md:38` |
| 2 | 创建本机账号（用户名 / 密码 / 确认密码） | `ui/pc/pages/onboarding/index.md:39` |
| 3 | 配对手机（「添加手机」二维码 + 2 位核对码） | `ui/pc/pages/onboarding/index.md:40` |
| 4 | 完成（只读摘要，进入守藏） | `ui/pc/pages/onboarding/index.md:41` |

### 1.5 仓库现状（P1 交付后）

| 项 | 值 | 取数方式 |
|---|---|---|
| 账号库已可建 | `user.db` 已在真实数据根建出，`user_version=1` | `apps/pc/src/main/db/migrate.ts`；P1 实跑 `created=user.db,sync.db,library.db,crawler.db` |
| 服务壳可用 | 主进程内 Fastify，`GET /api/health` → `{"ok":true}` | `apps/pc/src/main/server/index.ts`、`health.ts` |
| Android 工程 | **不存在**，只有生成的两份 Kotlin 文件 | `apps/android/app/src/main/java/com/keeper/core/{KeeperErrors,Tokens}.kt` |
| 错误码源 | `packages/protocol/src/errors.json` 5 条，P2 需扩列 | `packages/protocol/src/errors.json` |

**上游一致性核对**：发现一处冲突——锁定策略两套口径（§1.2 前两行），落 Q-2 待裁，定了之后按裁定改 `security.md` 与用户服务文档，避免两处打架。其余事实与 `architecture.md`（主进程内服务、`node:sqlite`）一致，无冲突。

## 2 目标与非目标

**目标**

1. 空数据目录首次启动，四步引导走完：选目录 → 建账号 → 配对手机 → 完成，中途关窗能从断点继续。
2. 密码登录成功签发 30 天滑动会话；连续输错达到阈值后锁定，锁定期内密码与扫码都拒绝，文案带剩余时间。
3. PC 展示「添加手机」二维码（2 分钟、2 位核对码）与 6 位配对码，手机用任一方式完成绑定与登录。
4. 同账号第二台手机登录时，旧手机收到 `E_SESSION_REPLACED`，本地数据不动。
5. 全部错误码进 `packages/protocol`，两端由同一份源生成。

**非目标**

- 不做邮箱 / 短信找回密码（假设：单机管理员账号，重置只在已登录 PC 上做）。
- 不做资源扫描与索引（假设：第 1 步只落目录配置，扫描在 P3 才有意义）。
- 不做 TLS 与公网访问（假设：威胁模型是「信任同一 Wi-Fi」，见 `security.md` 第五节）。
- 不做多账号 / 权限分级（假设：唯一 `admin`）。

## 3 技术方案

### 3.1 方案 A：PC 优先，Android 登录页延后

P2 只做 PC 侧（账号库、会话、二维码、绑定接口）与首次运行四步，手机端用脚本模拟扫码与登录验证接口。
改动面集中在 `apps/pc` 与 `packages/protocol`；取舍是迭代快，但 roadmap P2 出口判据「扫码后可登录」只能用脚本证明，真机链路要等 P4 才能验。

### 3.2 方案 B：两端一起，建最小 Android 工程（推荐）

P2 新建 `apps/android` 的 Gradle 工程，只含登录页、扫码授权、会话存储（EncryptedSharedPreferences）与生物识别门锁骨架；播放、列表、同步全部留 P6/P4。
改动面多一个 Android 模块与 CI 里的 `gradlew test`；取舍是首轮重一些，但配对与顶下线能在真机链路闭环，且 P4/P6 能直接复用这个壳。

**推荐**：方案 B。理由：P2 的核心风险是「两端协议对不上」，A 方案把它推到 P4 才暴露；B 方案在 P2 就能用两台设备跑通「扫码 → 登录 → 顶下线」。

**外部设计文档指针**

| 要看什么 | 读哪一节 |
|---|---|
| 注册与首次登录流程（含扫码分支） | `servcies/pc/user/index.md` 第 2.1 节 |
| 会话与顶下线语义 | `servcies/pc/user/index.md` 第三节 |
| 二维码与配对码字段 | `servcies/pc/user/index.md` 第四、五节 |
| 扫码登录校验顺序 | `servcies/pc/user/index.md` 第 6.1 节流程图 |
| 账号库表结构 | `servcies/pc/user/index.md` 第九节 |
| 手机侧登录与生物识别 | `servcies/android/user/index.md`、`security.md` 第二节 |
| 首次运行四步交互 | `ui/pc/pages/onboarding/index.md` 第二节 |
| 登录页错误与锁定文案 | `ui/pc/pages/login/index.md` 第五、六节 |

## 4 落地顺序

| 批次 | 内容 | 出口判据 | 回滚 |
|---|---|---|---|
| B0 | 账号库迁移（`accounts` / `sessions` / `binds` / `grants`）、密码哈希、协议错误码扩列 | `pnpm check` 全绿；建号后 `accounts` 有 1 行且无明文密码 | 回滚迁移：删 `user.db` 重建（P2 阶段无真实数据） |
| B1 | 登录与会话、锁定与失败计数、`/api/auth/*` | 单测覆盖「对/错/锁定/过期」；锁定期间返回 `E_LOCKED` 带剩余秒 | 关闭路由，回退到 B0 |
| B2 | 二维码与配对码、绑定、`/api/devices/*`、顶下线 | 二维码 2 分钟过期、一次性；第二台手机登录使旧会话失效 | 同上 |
| B3 | 首次运行四步 UI + 登录页 UI + Android 登录壳（Q-1 选 B 时） | 真机走完四步；点错 5 次锁定；扫码后 PC 可登录 | 路由回退到 onboarding |

## 5 功能与验收（可机判）

### 5.1 功能映射

| # | 功能 | 验收项 | 批次 |
|---|---|---|---|
| F-P2-01 | 账号库迁移与密码哈希（scrypt） | V-1、V-2 | B0 |
| F-P2-02 | 协议错误码扩列（11 个 `E_*`） | V-1 | B0 |
| F-P2-03 | 密码登录与会话签发（30 天滑动） | V-3、V-4 | B1 |
| F-P2-04 | 失败计数与锁定（含剩余时间） | V-5 | B1 |
| F-P2-05 | 「添加手机」二维码（2 分钟、2 位核对码） | V-6 | B2 |
| F-P2-06 | 6 位配对码与设备绑定（5 台上限） | V-6、V-7 | B2 |
| F-P2-07 | 手机会话单台与 `E_SESSION_REPLACED` | V-8 | B2 |
| F-P2-08 | 首次运行四步（含断点续） | V-9 | B3 |
| F-P2-09 | Android 登录壳（扫码授权 + 生物识别门锁骨架） | V-10 | B3 |

### 5.2 验收判据

| 编号 | 判据 | 机判方式 |
|---|---|---|
| V-1 | 账号库建表且错误码扩列完成 | `pnpm check` → exit 0；`node -e "…PRAGMA table_info(accounts)…"` 输出含 `password_hash`；`packages/protocol/src/errors.json` 行数 ≥ 16 |
| V-2 | 库里无明文密码 | `Select-String -Path "$env:USERPROFILE\.video-keeper\user.db" -Pattern '<测试密码>'` → 0 命中 |
| V-3 | 正确密码可登录并拿到会话 | `pnpm --filter @keeper/pc test` → 用例 `TC-P2-*` 全绿；`POST /api/auth/login` 返回 `token` 且 `sessions` 增 1 行 |
| V-4 | 会话 30 天滑动 | 单测：`expires_at - now ≈ 30d`；`POST /api/auth/refresh` 后 `expires_at` 后移 |
| V-5 | 错 5 次锁定且带剩余时间 | 连发 5 次错密码 → 第 6 次返回 `E_LOCKED` 且 `remainSeconds > 0`；锁定期扫码也拒 |
| V-6 | 二维码 2 分钟一次性、配对码 5 分钟 | 单测：过期后 `E_QR_EXPIRED`；同一二维码用两次第二次 `E_GRANT_USED`；配对码错 5 次作废 |
| V-7 | 绑定上限 5 台 | 单测：第 6 台绑定时返回 `E_DEVICE_LIMIT` |
| V-8 | 顶下线只断同步不删数据 | 单测：第二台手机会话签发后旧 token 请求返回 `E_SESSION_REPLACED`，旧机本地文件清单不变 |
| V-9 | 四步引导可断点续 | 人工：做到第 2 步关窗，重开落在第 2 步；完成第 4 步后再启动进登录页 |
| V-10 | 手机扫码后 PC 能登录 | 人工：手机点「授权这台电脑」→ PC 登录页自动进主界面；托盘与 health 正常 |

## 6 风险与对策

| 风险 | 触发场景 | 对策 |
|---|---|---|
| 两端协议漂移 | 手写请求体，字段名两端各写一套 | 请求 / 响应体先进 `packages/protocol` 的 DTO 手写件，两端引用同一类型；错误码由生成器产出 |
| 锁定策略两套口径 | 按 `security.md` 实现两级，按用户服务实现单级 | Q-2 裁定后同步改两处设计稿，只留一套 |
| 时间可被改系统时间绕过 | 用本地墙钟算锁定与会话过期 | 锁定时长用单调时钟；过期判断以服务端时间为准 |
| Android 工程拖慢 P2 | 新建 Gradle 工程、签名、CI 都要从头来 | Q-1 若选 B，只做登录壳，不引 Room / 不接播放，`gradlew test` 只跑单元测试 |
| 明文密码进日志 | 登录失败时把请求体打进日志 | P1 的 `redact` 已覆盖 `password` 键；再加一条用例断言日志无明文 |

## 7 已裁结论与遗留

**已裁（继承 P1，2026-12-23 用户）**

| 编号 | 结论 |
|---|---|
| — | monorepo + pnpm workspaces，Android 不进 workspace |
| — | 本地库 `node:sqlite`，零原生编译 |
| — | 只有爬虫是独立子进程，其余服务在主进程内 |
| — | 数据根 `%USERPROFILE%\.video-keeper\`，四库分文件 |
| — | 显示名「守藏」、标识 `Keeper`、内部路径 `video-keeper` |
| Q-1 | P2 新建最小 Android 工程，只做登录 / 会话 / 扫码授权 |
| Q-2 | 锁定单级：连续 5 次锁 5 分钟 |
| Q-3 | 会话固定 30 天滑动，不设开关 |
| Q-4 | 密码哈希 scrypt（N=16384, r=8, p=1, salt 16B, key 32B） |
| Q-5 | 首次运行四步全进 P2，第 1 步只记目录不扫描 |

**遗留待确认**

1. ~~锁定策略裁定后需回写 `security.md:26`~~ 已回写（2026-12-23）：`security.md:26` 改为单级「连续 5 次锁 5 分钟」，`servcies/pc/user/index.md:130` 保持不动。

## 附录 A 预先设计的 demo 代码与模板（参考）

不适用。本 PRD 无预先设计代码；交互原型见 `docs/prds/20261220220000_Begin/ui/pc/pages/onboarding/preview.html` 与 `.../login/preview.html`。
