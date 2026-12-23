# P2 账号、会话与配对 — 技术设计（spec）

> **设计档**：全量｜**N**：3（全量 3 / 标准 2 / 轻量 1）
> **来源 PRD**：`docs/prds/20261223202306-p2-account-session-pairing/index.md`（已定稿，Q-1..Q-5 已裁）
> **来源研究稿**：无
> **Testcase**：`docs/prds/20261223202306-p2-account-session-pairing/testcase.md`
> **状态**：草案｜**创建**：2026-12-23
> **退回重做记录**：无
> **交付签名**：spec｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

---

## 1 结论与范围（结论先行）

P2 在 P1 骨架上补「账号 → 会话 → 配对 → 手机登录」这一条链：`user.db` 从 `user_version=1` 迁到 2，新增 `accounts` / `sessions` / `binds` / `grants` 四表；密码用 scrypt 存编码串；会话只存 `token_hash`，固定 30 天滑动；失败 5 次锁 5 分钟；二维码 2 分钟一次性、配对码 5 分钟、绑定上限 5 台；第一次手机登录顶掉旧手机会话；PC 做首次运行四步与登录页，Android 建最小工程只做登录壳。同步、扫描索引、播放全部不做。

时间相关判定（锁定、二维码、配对码、会话过期）一律经注入的 `Clock` 取时间，禁止直接 `Date.now()`——这是 5 条边界用例能否自动化的前提。

## 2 R → testcase 承接表

| R 编号 | 需求一句话 | 承接的 testcase 用例 | 技术落点 |
|---|---|---|---|
| R-01 | 迁移出四表，`accounts` 含 `password_hash` | TC-B0-01 | `apps/pc/src/main/db/schema-v2.ts`（待建） |
| R-02 | 迁移幂等，`user_version` 1 → 2 | TC-B0-02 | `apps/pc/src/main/db/migrate.ts`（已存在） |
| R-03 | 密码 scrypt 编码串入库 | TC-B0-03 | `apps/pc/src/main/account/password.ts`（待建） |
| R-04 | 库内无明文密码 | TC-B0-04 | `apps/pc/src/main/account/store.ts`（待建） |
| R-05 | 密码规则校验，不合法不落库 | TC-B0-05 | `apps/pc/src/main/account/password.ts`（待建） |
| R-06 | 明文密码不进日志与响应 | TC-B0-06 | `apps/pc/src/main/server/routes/auth.ts`（待建） |
| R-07 | `errors.json` ≥ 16 行且合法 | TC-B0-07 | `packages/protocol/src/errors.json`（已存在） |
| R-08 | 13 个错误码名与设计稿一致 | TC-B0-08 | `packages/protocol/src/errors.json`（已存在） |
| R-09 | 码表单源，`gen` 后两侧同步无 diff | TC-B0-09 | `tools/gen/src/targets/errors.ts`（已存在） |
| R-10 | 正确密码签发 token，错密码不签发 | TC-B1-01、TC-B1-04 | `apps/pc/src/main/auth/session.ts`（待建） |
| R-11 | 会话 30 天滑动，refresh 后移 | TC-B1-02、TC-B1-11 | `apps/pc/src/main/auth/session.ts`（待建） |
| R-12 | 只存 `token_hash` | TC-B1-03 | `apps/pc/src/main/auth/token.ts`（待建） |
| R-13 | 改密吊销其它会话，吊销行留 30 天 | TC-B1-10 | `apps/pc/src/main/auth/session.ts`（待建） |
| R-14 | 5 次错密码后 `E_LOCKED` 带剩余秒 | TC-B1-05 | `apps/pc/src/main/auth/lockout.ts`（待建） |
| R-15 | 锁定期扫码同样拒绝 | TC-B1-06 | `apps/pc/src/main/auth/qr.ts`（待建） |
| R-16 | 锁定文案给剩余时间 | TC-B1-07 | `apps/pc/src/renderer/pages/login/`（待建） |
| R-17 | 5 分钟自动解锁，成功登录清零 | TC-B1-08 | `apps/pc/src/main/auth/lockout.ts`（待建） |
| R-18 | 计时不随墙钟改动绕过 | TC-B1-09 | `apps/pc/src/main/clock.ts`（待建） |
| R-19 | 二维码 2 分钟过期 | TC-B2-01、TC-B2-10 | `apps/pc/src/main/auth/qr.ts`（待建） |
| R-20 | 二维码一次性 | TC-B2-02、TC-B2-14 | `apps/pc/src/main/auth/qr.ts`（待建） |
| R-21 | 二维码载荷含 2 位核对码，不含密码与 token | TC-B2-03、TC-B2-12 | `apps/pc/src/main/auth/qr.ts`（待建） |
| R-22 | 配对码 5 分钟内可用 | TC-B2-04、TC-B2-11 | `apps/pc/src/main/auth/paircode.ts`（待建） |
| R-23 | 配对码错 5 次作废 | TC-B2-05 | `apps/pc/src/main/auth/paircode.ts`（待建） |
| R-24 | 绑定上限 5 台 | TC-B2-06、TC-B2-13 | `apps/pc/src/main/auth/bind.ts`（待建） |
| R-25 | 旧手机会话返回 `E_SESSION_REPLACED` | TC-B2-07 | `apps/pc/src/main/auth/session.ts`（待建） |
| R-26 | 顶下线只断同步 | TC-B2-08 | `apps/pc/src/main/auth/session.ts`（待建） |
| R-27 | 单账号仅 1 条有效手机会话 | TC-B2-09 | `apps/pc/src/main/auth/session.ts`（待建） |
| R-28 | 首次运行四步顺序固定 | TC-B3-01 | `apps/pc/src/renderer/pages/onboarding/`（待建） |
| R-29 | 断点续按已完成步骤恢复 | TC-B3-02、TC-B3-03 | `apps/pc/src/main/onboarding/progress.ts`（待建） |
| R-30 | 目录六条校验且不扫描 | TC-B3-04、TC-B3-05 | `apps/pc/src/main/onboarding/resource-root.ts`（待建） |
| R-31 | 「稍后再配」不阻塞，完成判定固定 | TC-B3-10、TC-B3-11 | `apps/pc/src/main/onboarding/progress.ts`（待建） |
| R-32 | Android 最小工程可构建、`gradlew test` 可跑 | TC-B3-07 | `apps/android/{settings.gradle.kts,app/build.gradle.kts}`（待建） |
| R-33 | 手机授权后 PC 进主界面 | TC-B3-06 | `apps/pc/src/main/server/routes/pc-login.ts`（待建） |
| R-34 | 生物识别只解锁已存会话 | TC-B3-08 | `apps/android/app/src/main/java/com/keeper/auth/`（待建） |
| R-35 | 手机凭据加密存储 | TC-B3-09 | `apps/android/app/src/main/java/com/keeper/auth/SessionStore.kt`（待建） |

## 2.1 S 条款表（TC → 条款 → 落点）

| S 编号 | 条款（施工要求，一条一句） | TC | 落点 |
|---|---|---|---|
| S-01 | 迁移 V2 必须建 `accounts`（含 `password_hash TEXT NOT NULL`）、`sessions`、`binds`、`grants` 四表，全部 `IF NOT EXISTS` | TC-B0-01 | 落点: `apps/pc/src/main/db/schema-v2.ts`（待建） |
| S-02 | 迁移以 `user_version` 递进：1→2 只跑 V2，重复执行 `user_version` 不变、表数不变 | TC-B0-02 | 落点: `apps/pc/src/main/db/migrate.ts`（已存在） |
| S-03 | 哈希串格式固定为 `scrypt$N=16384,r=8,p=1$<salt-b64>$<hash-b64>`，salt 16B、key 32B，校验时按串内参数重算 | TC-B0-03 | 落点: `apps/pc/src/main/account/password.ts`（待建） |
| S-04 | 写库只写哈希串；任何列、任何表都不得出现明文密码 | TC-B0-04 | 落点: `apps/pc/src/main/account/store.ts`（待建） |
| S-05 | 密码规则（≥8 位、含字母与数字、不得等于用户名）在入库前校验，失败返回 `E_BAD_CREDENTIAL` 且不落库 | TC-B0-05 | 落点: `apps/pc/src/main/account/password.ts`（待建） |
| S-06 | 登录路由的日志与响应体都不得包含 `password` 字段值；响应只回 `token` 与 `expiresAt`（或错误码） | TC-B0-06 | 落点: `apps/pc/src/main/server/routes/auth.ts`（待建） |
| S-07 | `errors.json` 必须是合法 JSON 且 ≥ 16 个键，每键含 `code` 与 `message` | TC-B0-07 | 落点: `packages/protocol/src/errors.json`（已存在） |
| S-08 | 13 个错误码名固定为 `E_BAD_CREDENTIAL`、`E_LOCKED`、`E_GRANT_EXPIRED`、`E_GRANT_USED`、`E_QR_EXPIRED`、`E_ACCOUNT_MISMATCH`、`E_DEVICE_LIMIT`、`E_TOKEN_EXPIRED`、`E_SESSION_REPLACED`、`E_NOT_BOUND`、`E_NOT_SAME_NETWORK`、`E_VERSION_MISMATCH`、`E_NOT_LOGGED_IN`；旧的 `E_AUTH_*` / `E_SYNC_*` 名删除，不做别名 | TC-B0-08 | 落点: `packages/protocol/src/errors.json`（已存在） |
| S-09 | 码表只能由 `errors.json` 生成；`pnpm gen` 后 `errors.generated.ts` 与 `KeeperErrors.kt` 必须同款，`pnpm check` 无 diff | TC-B0-09 | 落点: `tools/gen/src/targets/errors.ts`（已存在） |
| S-10 | `POST /api/auth/login` 校验通过时插入 1 行 `sessions` 并返回明文 token；密码错返回 `E_BAD_CREDENTIAL` 且不插行 | TC-B1-01、TC-B1-04 | 落点: `apps/pc/src/main/auth/session.ts`（待建） |
| S-11 | 会话 `expires_at = now + 30d`；`POST /api/auth/refresh` 成功后 `expires_at` 重新后移 30 天 | TC-B1-02、TC-B1-11 | 落点: `apps/pc/src/main/auth/session.ts`（待建） |
| S-12 | `sessions` 只存 `token_hash = sha256(token)`；校验时对入站 token 做同样哈希再比对 | TC-B1-03 | 落点: `apps/pc/src/main/auth/token.ts`（待建） |
| S-13 | 改密后除当前会话外全部置 `revoked_at`；被吊销 / 过期行保留 30 天才清 | TC-B1-10 | 落点: `apps/pc/src/main/auth/session.ts`（待建） |
| S-14 | 连续失败达到 5 次时，第 6 次请求返回 `E_LOCKED`，响应体含 `remainSeconds > 0` | TC-B1-05 | 落点: `apps/pc/src/main/auth/lockout.ts`（待建） |
| S-15 | 锁定期间二维码授权同样拒绝：`/api/auth/grant` 与 `/api/pc-login/authorize` 都返回 `E_LOCKED` | TC-B1-06 | 落点: `apps/pc/src/main/auth/qr.ts`（待建） |
| S-16 | 登录页在 `E_LOCKED` 时显示「已锁定，还需 X 分 Y 秒」，不得只显示「已锁定」 | TC-B1-07 | 落点: `apps/pc/src/renderer/pages/login/`（待建） |
| S-17 | 锁定到期判定为 `now >= lockedUntil`；登录成功后把该 `scope=account` 的失败计数清零 | TC-B1-08 | 落点: `apps/pc/src/main/auth/lockout.ts`（待建） |
| S-18 | 所有时间判定经 `Clock.now()`；生产实现用单调偏移校准，测试可注入固定时钟 | TC-B1-09 | 落点: `apps/pc/src/main/clock.ts`（待建） |
| S-19 | 二维码 2 分钟有效；过期消费返回 `E_QR_EXPIRED`，并在响应头给出 `expiresAt` | TC-B2-01、TC-B2-10 | 落点: `apps/pc/src/main/auth/qr.ts`（待建） |
| S-20 | 二维码一次性：消费即写 `used_at`，再次消费返回 `E_GRANT_USED` | TC-B2-02、TC-B2-14 | 落点: `apps/pc/src/main/auth/qr.ts`（待建） |
| S-21 | 二维码载荷只含 `grantId`、`nonce`、`checkCode`（2 位）、`expiresAt`；不得含密码、token、公钥私钥 | TC-B2-03、TC-B2-12 | 落点: `apps/pc/src/main/auth/qr.ts`（待建） |
| S-22 | 6 位配对码 5 分钟内有效，用后置 `used_at`；错误输入累加计数 | TC-B2-04、TC-B2-11 | 落点: `apps/pc/src/main/auth/paircode.ts`（待建） |
| S-23 | 配对码连续错 5 次即置 `voided_at`，此后即使输入正确码也返回 `E_GRANT_EXPIRED` | TC-B2-05 | 落点: `apps/pc/src/main/auth/paircode.ts`（待建） |
| S-24 | 绑定前统计本账号在本机的绑定行数，达到 5 条时返回 `E_DEVICE_LIMIT` 且不写 `binds`；手机侧「一台手机最多绑 5 台电脑」由手机自己记账（P4 落实），PC 只守本机接受上限 | TC-B2-06、TC-B2-13 | 落点: `apps/pc/src/main/auth/bind.ts`（已存在） |
| S-25 | 签发新手机 token 时把同账号其它手机会话置 `replaced_at`，其请求返回 `E_SESSION_REPLACED` | TC-B2-07 | 落点: `apps/pc/src/main/auth/session.ts`（待建） |
| S-26 | 顶下线只改会话状态：`binds` 行与手机本地文件清单都不动 | TC-B2-08 | 落点: `apps/pc/src/main/auth/session.ts`（待建） |
| S-27 | 同一 `accountId` 在同一时刻最多 1 条 `device_id IS NOT NULL` 且未吊销的会话（用部分唯一索引或事务断言） | TC-B2-09 | 落点: `apps/pc/src/main/db/schema-v2.ts`（待建） |
| S-28 | 四步引导由 `step: 1..4` 单向推进，一次只渲染一步，可回退到上一步修改 | TC-B3-01 | 落点: `apps/pc/src/renderer/pages/onboarding/`（待建） |
| S-29 | 进度落 `meta` 表的 `onboarding.completedSteps`（JSON 数组），只记「已完成」步骤；重启按最大已完成步恢复 | TC-B3-02、TC-B3-03 | 落点: `apps/pc/src/main/onboarding/progress.ts`（待建） |
| S-30 | 第 1 步校验六条：绝对路径、存在、可写、不在安装目录、不是磁盘根、不是用户主目录本身；只做 `statSync` + `accessSync`，不 `readdir`、不建库 | TC-B3-04、TC-B3-05 | 落点: `apps/pc/src/main/onboarding/resource-root.ts`（待建） |
| S-31 | 「稍后再配」只跳过第 3 步；完成判定固定为「目录已设 + 账号已建」，不因未配对而阻塞；完成标记写 `onboarding.completed` | TC-B3-10、TC-B3-11 | 落点: `apps/pc/src/main/onboarding/progress.ts`（待建） |
| S-32 | `apps/android` 建最小 Gradle 工程（`settings.gradle.kts`、`app/build.gradle.kts`、Manifest），`gradlew.bat test` 能跑通单元测试 | TC-B3-07 | 落点: `apps/android/settings.gradle.kts`（待建） |
| S-33 | 手机点「授权这台电脑」→ `POST /api/pc-login/authorize` 成功 → PC 端轮询到会话后进主界面，不再回登录页 | TC-B3-06 | 落点: `apps/pc/src/main/server/routes/pc-login.ts`（待建） |
| S-34 | 生物识别只用于解锁已保存会话；首次登录与「授权 PC」不得走生物识别；锁定期禁用 | TC-B3-08 | 落点: `apps/android/app/src/main/java/com/keeper/auth/`（待建） |
| S-35 | 手机凭据（`accountId` / `token` / 私钥）存 `EncryptedSharedPreferences`；不存密码、不存哈希 | TC-B3-09 | 落点: `apps/android/app/src/main/java/com/keeper/auth/SessionStore.kt`（待建） |

## 2.2 上游功能点 / 已裁项覆盖核对（F 与 Q 都落地）

| 上游编号 | 一句话 | 承接 R | 承接 S |
|---|---|---|---|
| F-P2-01 | 账号库迁移与 scrypt 哈希 | R-01–R-06 | S-01–S-06 |
| F-P2-02 | 协议错误码扩列 | R-07–R-09 | S-07–S-09 |
| F-P2-03 | 密码登录与会话签发 | R-10–R-13 | S-10–S-13 |
| F-P2-04 | 失败计数与锁定 | R-14–R-18 | S-14–S-18 |
| F-P2-05 | 添加手机二维码 | R-19–R-21 | S-19–S-21 |
| F-P2-06 | 配对码与绑定 | R-22–R-24 | S-22–S-24 |
| F-P2-07 | 手机会话单台与顶下线 | R-25–R-27 | S-25–S-27 |
| F-P2-08 | 首次运行四步 | R-28–R-31 | S-28–S-31 |
| F-P2-09 | Android 登录壳 | R-32–R-35 | S-32–S-35 |
| Q-1 | 新建最小 Android 工程 | R-32–R-35 | S-32–S-35 |
| Q-2 | 锁定单级 5 次 / 5 分钟 | R-14、R-17 | S-14、S-17 |
| Q-3 | 会话固定 30 天滑动 | R-11、R-13 | S-11、S-13 |
| Q-4 | scrypt 参数组 | R-03 | S-03 |
| Q-5 | 四步全进 P2，第 1 步不扫描 | R-28–R-31 | S-28–S-31 |

## 3 技术方案

### 3.1 接口

**错误码（13 条，单一源 `packages/protocol/src/errors.json`）**

```json
{
  "E_BAD_CREDENTIAL": { "code": 1001, "message": "用户名或密码不正确" },
  "E_LOCKED": { "code": 1002, "message": "已锁定" },
  "E_GRANT_EXPIRED": { "code": 1003, "message": "许可已过期" },
  "E_GRANT_USED": { "code": 1004, "message": "许可已使用" },
  "E_QR_EXPIRED": { "code": 1005, "message": "二维码已过期" },
  "E_ACCOUNT_MISMATCH": { "code": 1006, "message": "账号不一致" },
  "E_DEVICE_LIMIT": { "code": 1007, "message": "绑定设备已达上限" },
  "E_TOKEN_EXPIRED": { "code": 1008, "message": "会话已过期" },
  "E_SESSION_REPLACED": { "code": 1009, "message": "账号已在另一台手机登录" },
  "E_NOT_BOUND": { "code": 1010, "message": "手机未绑定本机" },
  "E_NOT_SAME_NETWORK": { "code": 1011, "message": "不在同一网络" },
  "E_VERSION_MISMATCH": { "code": 1012, "message": "版本不匹配" },
  "E_NOT_LOGGED_IN": { "code": 1013, "message": "尚未登录" }
}
```

**HTTP 路由（主进程内 Fastify，挂在 P1 的 `startServer` 上）**

| 方法 | 路径 | 入参 | 出参 | 失败 |
|---|---|---|---|---|
| POST | `/api/auth/login` | `{ username, password }` | `{ token, expiresAt }` | `E_BAD_CREDENTIAL` / `E_LOCKED` |
| POST | `/api/auth/refresh` | 头 `Authorization: Bearer <token>` | `{ token, expiresAt }` | `E_TOKEN_EXPIRED` / `E_SESSION_REPLACED` |
| POST | `/api/auth/logout` | 头同上 | `{ ok: true }` | `E_TOKEN_EXPIRED` |
| POST | `/api/auth/grant` | `{ checkCode, grantId }`（手机扫后提交） | `{ token, deviceId }` | `E_QR_EXPIRED` / `E_GRANT_USED` / `E_LOCKED` |
| POST | `/api/pairing/qr` | `{}` | `{ grantId, qrPayload, checkCode, expiresAt }` | — |
| POST | `/api/pairing/code` | `{}` | `{ pairCode, expiresAt }` | — |
| POST | `/api/devices/bind` | `{ pairCode \| grantId, deviceId, publicKey }` | `{ bound: true }` | `E_GRANT_EXPIRED` / `E_DEVICE_LIMIT` / `E_ACCOUNT_MISMATCH` |
| POST | `/api/devices/unbind` | `{ deviceId }` | `{ bound: false }` | `E_NOT_BOUND` |
| GET | `/api/devices` | — | `{ devices: [...] }` | — |
| POST | `/api/pc-login/authorize` | `{ grantId, checkCode }`（手机确认） | `{ ok: true }` | `E_QR_EXPIRED` / `E_GRANT_USED` / `E_LOCKED` |
| GET | `/api/pc-login/poll` | `{ grantId }` | `{ token?, expiresAt? }` | — |
| GET | `/api/onboarding/state` | — | `{ completedSteps: number[], completed: boolean, resourceRoot: string \| null }` | — |
| POST | `/api/onboarding/step` | `{ step: 1..4, payload }` | `{ completedSteps: number[] }` | 校验失败回 400 + 原因 |

**时钟与可测性**

```ts
export interface Clock { now(): number }
export const systemClock: Clock        // 生产：单调偏移校准后的墙钟
export function fixedClock(t: number): Clock  // 测试用
```

所有超时判定（锁定、二维码、配对码、会话过期）必须调用 `Clock.now()`；单测通过 `fixedClock` 注入。

### 3.2 数据

| 表 | 关键列 | 约束 |
|---|---|---|
| `accounts` | `account_id TEXT PK`、`username TEXT UNIQUE`、`password_hash TEXT NOT NULL`、`created_at INT` | 单账号：`username` 唯一，全库只 1 行 |
| `sessions` | `session_id TEXT PK`、`account_id`、`device_id TEXT NULL`、`token_hash TEXT NOT NULL`、`issued_at INT`、`expires_at INT`、`revoked_at INT NULL`、`replaced_at INT NULL` | `token_hash` 唯一索引；`device_id` 非空的行加部分唯一索引（同账号只能 1 条有效） |
| `binds` | `bind_id TEXT PK`、`account_id`、`device_id`、`device_name`、`public_key TEXT`、`bound_at INT`、`paused INT DEFAULT 0` | `(account_id, device_id)` 唯一；上限 5 由应用层断言 |
| `grants` | `grant_id TEXT PK`、`kind TEXT`（`qr` / `pair`）、`code TEXT`、`nonce TEXT`、`check_code TEXT`、`expires_at INT`、`used_at INT NULL`、`voided_at INT NULL`、`fail_count INT DEFAULT 0` | `kind=pair` 时 `code` 为 6 位数字；用后即置 `used_at` |

- 版本：`user_version` 1 → 2；V2 只 `CREATE TABLE IF NOT EXISTS` + 索引，不改 V1 的 `meta`。
- 引导进度：`meta` 表键 `onboarding.completedSteps`（JSON 数组）与 `onboarding.completed`（`'1'`/`'0'`）。
- 会话保留：`revoked_at` / `replaced_at` 非空且超过 30 天的行在启动清理时删除，其余保留。
- 明文边界：`sessions` 只有哈希；`accounts` 只有哈希串；`binds` 只有公钥。

### 3.3 失败面

| 场景 | 失败形态 | 可观察信号 |
|---|---|---|
| 迁移中途失败 | 事务回滚，`user_version` 不前进 | 启动非 0 退出 + 日志 `迁移失败` 带库路径 |
| 密码不合规 | 不落库，返回 400 + 原因 | `accounts` 行数不变 |
| 连续错 5 次 | 第 6 次 `E_LOCKED` + `remainSeconds` | 响应头 `Retry-After` 同值 |
| 锁定期扫码 | `E_LOCKED`，不签发 | `sessions` 行数不变 |
| 二维码过期 / 复用 | `E_QR_EXPIRED` / `E_GRANT_USED` | `grants.used_at` 只写一次 |
| 第二台手机登录 | 旧 token 下次请求 `E_SESSION_REPLACED` | 旧会话 `replaced_at` 非空，`binds` 行不变 |
| 绑定第 6 台 | `E_DEVICE_LIMIT`，不写 `binds` | 绑定数仍为 5 |
| 目录校验失败 | 第 1 步红字留在原步，不落半截配置 | `meta` 无 `onboarding.completedSteps` 的第 1 步 |
| Android 构建失败 | `gradlew.bat test` 非 0 | CI/本地同一命令可复现 |

## 4 验收判据

| 批次 | 命令 | 期望 |
|---|---|---|
| B0 | `pnpm --filter @keeper/pc test` | 含 `TC-B0-*` 的用例全绿 |
| B0 | `pnpm gen; pnpm check` | `check` 末行 `check 全部通过`，无生成物 diff |
| B1 | `pnpm --filter @keeper/pc test` | `TC-B1-*` 全绿（含锁定、refresh 边界、时钟注入） |
| B2 | `pnpm --filter @keeper/pc test` | `TC-B2-*` 全绿（二维码过期/复用、配对码作废、绑定上限、顶下线） |
| B3 | `apps/android/gradlew.bat test` | exit 0 |
| B3 | 人工：`pnpm dev` → 四步引导 | 关窗重开落在原步；第 4 步后重启进登录页 |
| 交付 | `pnpm check` | exit 0，末行 `check 全部通过` |

## 4.1 check 使用点表（命令 / 节点 / 出处）

| 命令 | 节点 | 出处 |
|---|---|---|
| `pnpm -r typecheck`，exit 0 | 提交前 / 批出口 | P1 已落地，`tools/dev/src/check.mjs` 第一段 |
| `pnpm gen && git diff --exit-code -- <生成目录>`，exit 0 | 批出口 B0 | `docs/prds/20261223193428-p1-foundation/spec.md` S-40 |
| `pnpm --filter @keeper/pc test`，exit 0 | 批出口 B0/B1/B2 | 本 spec §4 |
| `apps/android/gradlew.bat test`，exit 0 | 批出口 B3 | 本 spec §4；PRD §5.2 V-10 |
| `pnpm check`，末行 `check 全部通过` | 交付门 | `index.md:116`（V-1 机判方式） |

> **应有档**（只读，机推）：不可机推——公式唯一源在设计稿 §2 的 MAP3 映射表，本仓无该表，按上表三列人工核对。

## 5 修订记录

| 编号 | 日期 | 级别 | 位置 | 原文问题 | 改法 | 复核判据 |
|---|---|---|---|---|---|---|
| P1-1 | 2026-12-23 | P1 | §2.1 S-24 | 原文写「该手机已绑定电脑数达 5 台」，但本机 `user.db` 只有一个账号、一行绑定记录，PC 无法得知该手机在别的电脑上绑了几台，条款不可实现 | 改为「本账号在本机的绑定行数达 5 条即拒绝」，并把「一台手机最多绑 5 台电脑」明确为手机侧记账（P4 落实） | `pnpm --filter @keeper/pc test` → `TC-B2-06`、`TC-B2-13` 通过；第 6 台返回 `E_DEVICE_LIMIT` |
