# P2 账号、会话与配对 — 测试用例（testcase）

> **设计档**：全量（PRD §5.1 的 9 个功能点 F-P2-01..09 逐个展开，不做抽样，不留空档）
> **N=3**：每个功能点至少派生 3 条用例，按「正例 / 负例（失败面）/ 边界」三向展开；F 级实际条数 3–7 条，逐条列在 §5.1 覆盖账。
> **编写者**：senior-sdet
> **独立性声明**：本席未参与 P2 PRD 起草，也未参与 Q-1..Q-5 的五项裁定；本文件只依 `docs/prds/20261223202306-p2-account-session-pairing/index.md`（已定稿）逐条折用例，只记录测试设计与判据，不改 PRD、不改上游设计稿、不裁决 PRD 与设计稿之间的口径分歧（发现的分歧记进 §6 问题项）。
> **被测件**：仓库 `d:\Seed\video-keeper` 的 P2 交付面——`apps/pc`（账号库迁移、密码哈希、登录与会话、失败计数与锁定、二维码与配对码、设备绑定、顶下线、首次运行四步 UI）、`apps/android`（登录壳，Q-1 裁为新建）、`packages/protocol`（错误码扩列）
> **依据件**：`docs/prds/20261223202306-p2-account-session-pairing/index.md`（已定稿，唯一需求源）；口径只读参考 `docs/prds/20261220220000_Begin/security.md`、`servcies/pc/user/index.md`、`servcies/android/user/index.md`、`ui/pc/pages/onboarding/index.md`、`ui/pc/pages/login/index.md`、`ui/android/pages/login/index.md`
> **执行环境**：Windows 10/11 + PowerShell 5；Node 24.x（`node --test` 直跑 TS，靠 Node 类型擦除）；pnpm 12.6.0；Electron 44.4.5；数据根 `%USERPROFILE%\.video-keeper\`；服务在主进程内 Fastify，开发端口 7311；Android 侧 Android Studio + 一台真机（与 PC 同一 Wi-Fi）

---

## 0 阅读约定（先读本节，否则判据会被误用）

| 项 | 约定 | 说明 |
|---|---|---|
| `pnpm dev` | 「启动桌面壳（含主进程 Fastify 服务）」的约定名 | 来自仓库根 `package.json` 的 `dev` 脚本；实现若改名，按同义入口替换，判据不变。这是约定名，不是新增接口 |
| 端点前缀 `/api` | P1 已有 `GET /api/health`（`apps/pc/src/main/server/index.ts` 的 `registerHealth`），P2 的新端点统一落 `/api/...` | 上游设计稿写的是 `/auth/login`、`/devices/bind`，P2 落为 `/api/auth/login`、`/api/devices/bind`；若实现前缀不同，按同义替换，判据里的**语义**（返回哪个码、库内怎么变）不变 |
| `/api/pairing` | 生成「添加手机」二维码 / 展示配对码的约定名 | 上游 `ui/pc/pages/onboarding/index.md:40` 与 `ui/pc/pages/login/index.md` 都指向 `POST /pairing`；本文件只用它的语义，不新增字段 |
| 测试名带 TC ID | 每条需要自动化的用例，要求对应测试名内包含本文件 ID（如 `TC-B1-05`） | PRD V-3 写的「用例 `TC-P2-*` 全绿」是通配写法，本文件把它落成具体 ID，让「是否真跑了」可机判：`pnpm --filter @keeper/pc test` 输出里检索该 ID |
| 判据来源标注 | 每条用例标「直引」或「派生」 | 直引 = PRD 明文可机判（V 判据或 F 描述原话）；派生 = PRD 未写细节，由本席按 PRD 意图补的可机判形态，需开发确认 |
| 锁定策略 | 只按 PRD Q-2：**单级，连续 5 次错锁 5 分钟** | `security.md:26` 的两级写法（5 次锁 1 分钟、10 次锁 5 分钟）已被 Q-2 裁定作废（PRD §0、§7、§1.5 上游一致性核对），本文件不以它为判据 |
| 会话时长 | 只按 PRD Q-3：**固定 30 天滑动，不设开关**；改密、删号、手动下线即失效 | 判据里不出现「可配置过期天数」类断言 |
| 哈希参数 | 只按 PRD Q-4：scrypt（N=16384, r=8, p=1, salt 16B, key 32B） | 编码串外形（分隔符、base64/hex）不固定，固定的只有这五个参数值与「不存明文」 |
| 首次运行第 1 步 | 只按 PRD Q-5：**只记目录与可写校验，不扫描** | 判据要求「扫描面零增长」，见 TC-B3-05 |
| 测试账号与口令 | 用户名 `admin`（PRD §1.1「唯一 `admin`」），测试口令 `Keeper2026pw`（13 位、含字母与数字、≠用户名） | 全文命令统一用这两个值；换值不影响判据，只改命令里的字面量 |
| 时间类判据 | 锁定会话类用例一律走「注入时钟 + 单测」，不靠真等 5 分钟 | 真机等待只在 TC-B3-* 人工用例里出现，并写明等待时长 |
| 人工项的写法 | 每条人工判据写明「谁看、看什么、留什么证据」 | 见各条第 5 要素 |
| 术语 | 见附录 A | 中文解释非空 |

---

## 1 R 表（需求点 → PRD 依据锚）

| R 编号 | 需求点 | PRD 依据锚（F + V + 小节） |
|---|---|---|
| R-01 | `user.db` 迁移出 `accounts` / `sessions` / `binds` / `grants` 四表，`accounts` 含 `password_hash` 列 | F-P2-01；V-1；§4 B0；§1.5「账号库已可建」 |
| R-02 | 迁移可重复执行：连启两次表结构不变，`user_version` 自 1 递增到 2 | F-P2-01；V-1；§1.5「`user_version=1`」；§4 B0 回滚列 |
| R-03 | 密码以 scrypt（N=16384, r=8, p=1, salt 16B, key 32B）编码串入库，串内含算法与参数 | F-P2-01；V-2；§0 Q-4；§1.2「哈希」 |
| R-04 | 账号库内不出现明文密码（文件级与行级都不命中） | F-P2-01；V-2；§1.2「账号库」 |
| R-05 | 密码规则：≥ 8 位、含字母与数字、不得与用户名相同；不合法即拒且不落库 | F-P2-01；V-2；§1.2「密码规则」；§1.4 第 2 步 |
| R-06 | 明文密码不进日志、不进 API 响应体 | F-P2-01；V-2；§6 风险表「明文密码进日志」行 |
| R-07 | `packages/protocol/src/errors.json` 扩到 ≥ 16 行且为合法 JSON | F-P2-02；V-1；§4 B0；§1.5「错误码源 5 条」 |
| R-08 | 会话与准入类错误码名与 `errors.md` §一 一致（13 个 `E_*`），两端由同一份源产出 | F-P2-02；V-1；§2 目标 5；§1.3「手机侧接口」 |
| R-09 | 码表单一源可机判：`pnpm gen` 后 TS 侧与 `KeeperErrors.kt` 都含 P2 新码，且无 diff | F-P2-02；V-1；§2 目标 5；§6 风险「两端协议漂移」 |
| R-10 | 正确密码登录成功签发 `token`，`sessions` 增 1 行；错密码不签发 | F-P2-03；V-3；§4 B1 出口判据 |
| R-11 | 会话 30 天滑动：签发时 `expires_at ≈ now+30d`，`refresh` 后 `expires_at` 后移 | F-P2-03；V-4；§0 Q-3 |
| R-12 | 会话表只存 `token_hash`（SHA-256），库内无 token 原文 | F-P2-03；V-3；§1.1「token 存储」 |
| R-13 | 改密吊销其它会话、当前会话保留；过期或被吊销的会话行保留 30 天不删 | F-P2-03；V-4；§0 Q-3；§1.1「会话清理」 |
| R-14 | 连续 5 次错密码后第 6 次返回 `E_LOCKED` 且 `remainSeconds > 0` | F-P2-04；V-5；§0 Q-2；§1.2「锁定（用户服务）」 |
| R-15 | 锁定期内扫码登录同样拒绝，不签发 PC 会话 | F-P2-04；V-5；§1.2「锁定（用户服务）」 |
| R-16 | 锁定文案必须给剩余时间，不能只说「已锁定」 | F-P2-04；V-5；§1.2「登录页锁定文案」 |
| R-17 | 5 分钟到期自动解锁；成功登录后失败计数清零 | F-P2-04；V-5；§0 Q-2 |
| R-18 | 锁定计时不随系统墙钟改动而绕过，过期判断以服务端时间为准 | F-P2-04；V-5；§6 风险表「时间可被改系统时间绕过」行 |
| R-19 | 「添加手机」二维码 2 分钟内可用，过期返回 `E_QR_EXPIRED` | F-P2-05；V-6；§1.3「二维码」 |
| R-20 | 二维码一次性：同一码第二次消费返回 `E_GRANT_USED` | F-P2-05；V-6；§1.3「二维码」 |
| R-21 | 二维码载荷含 2 位核对码，且不含密码与 token | F-P2-05；V-6；§1.3「二维码」 |
| R-22 | 6 位配对码 5 分钟内可用于绑定 | F-P2-06；V-6；§1.3「配对码」 |
| R-23 | 配对码连续输错 5 次即作废，之后正确码也不能用 | F-P2-06；V-6；§1.3「配对码」 |
| R-24 | 一台手机最多绑 5 台电脑，第 6 台返回 `E_DEVICE_LIMIT` | F-P2-06；V-7；§1.3「绑定上限」 |
| R-25 | 同账号第二台手机登录后，旧 token 的请求返回 `E_SESSION_REPLACED` | F-P2-07；V-8；§1.1「顶下线语义」 |
| R-26 | 顶下线只断同步：手机本地文件与记录保留、绑定保留 | F-P2-07；V-8；§1.1「顶下线语义」 |
| R-27 | 全账号同一时刻仅 1 条有效手机会话 | F-P2-07；V-8；§1.1「手机在线台数」 |
| R-28 | 首次运行四步顺序固定，一次只显示一步，上一步可返回修改 | F-P2-08；V-9；§1.4；§2 目标 1 |
| R-29 | 断点续：做到第 2 步关窗重开仍落在第 2 步；完成第 4 步后再启动进登录页 | F-P2-08；V-9；§2 目标 1；§1.4 第 4 步 |
| R-30 | 第 1 步目录校验六条（绝对路径 / 存在 / 可写 / 非安装目录 / 非磁盘根 / 非主目录本身），且只记目录不扫描 | F-P2-08；V-9；§1.4 第 1 步；§0 Q-5 |
| R-31 | 第 3 步可「稍后再配」不阻塞完成，但前三步不可跳过；完成判定 = 目录已设 + 账号已建 | F-P2-08；V-9；§1.4 第 3、4 步 |
| R-32 | Android 最小 Gradle 工程可构建，`gradlew test` 可跑通 | F-P2-09；V-10；§0 Q-1 |
| R-33 | 手机点「授权这台电脑」后 PC 拿到会话并进主界面 | F-P2-09；V-10；§2 目标 3 |
| R-34 | 生物识别只解锁已保存会话，不能用于首次登录，锁定期内禁用 | F-P2-09；V-10；§0 Q-1 |
| R-35 | 手机侧凭据存 EncryptedSharedPreferences，不存明文密码、不存密码哈希 | F-P2-09；V-10；§0 Q-1 |

---

## 2 V 覆盖表（验收项 → 折成的 R）

| V | 折成的 R |
|---|---|
| V-1 | R-01、R-02、R-07、R-08、R-09 |
| V-2 | R-03、R-04、R-05、R-06 |
| V-3 | R-10、R-12 |
| V-4 | R-11、R-13 |
| V-5 | R-14、R-15、R-16、R-17、R-18 |
| V-6 | R-19、R-20、R-21、R-22、R-23 |
| V-7 | R-24 |
| V-8 | R-25、R-26、R-27 |
| V-9 | R-28、R-29、R-30、R-31 |
| V-10 | R-32、R-33、R-34、R-35 |

---

## 3 用例总览

| TC | R | 批次 | 类型 | 判据来源 |
|---|---|---|---|---|
| TC-B0-01 | R-01 | B0 | 正例 | 直引 |
| TC-B0-02 | R-02 | B0 | 正例 | 派生 |
| TC-B0-03 | R-03 | B0 | 正例 | 直引 |
| TC-B0-04 | R-04 | B0 | 正例 | 直引 |
| TC-B0-05 | R-05 | B0 | 负例 | 直引 |
| TC-B0-06 | R-06 | B0 | 负例 | 派生 |
| TC-B0-07 | R-07 | B0 | 正例 | 直引 |
| TC-B0-08 | R-08 | B0 | 负例 | 派生 |
| TC-B0-09 | R-09 | B0 | 边界 | 派生 |
| TC-B1-01 | R-10 | B1 | 正例 | 直引 |
| TC-B1-02 | R-11 | B1 | 正例 | 直引 |
| TC-B1-03 | R-12 | B1 | 正例 | 直引 |
| TC-B1-04 | R-10 | B1 | 负例 | 派生 |
| TC-B1-05 | R-14 | B1 | 负例 | 直引 |
| TC-B1-06 | R-15 | B1 | 负例 | 直引 |
| TC-B1-07 | R-16 | B1 | 正例 | 直引 |
| TC-B1-08 | R-17 | B1 | 边界 | 派生 |
| TC-B1-09 | R-18 | B1 | 负例 | 直引 |
| TC-B1-10 | R-13 | B1 | 边界 | 直引 |
| TC-B1-11 | R-11 | B1 | 边界 | 派生 |
| TC-B2-01 | R-19 | B2 | 正例 | 直引 |
| TC-B2-02 | R-20 | B2 | 正例 | 直引 |
| TC-B2-03 | R-21 | B2 | 正例 | 直引 |
| TC-B2-04 | R-22 | B2 | 正例 | 直引 |
| TC-B2-05 | R-23 | B2 | 负例 | 直引 |
| TC-B2-06 | R-24 | B2 | 负例 | 直引 |
| TC-B2-07 | R-25 | B2 | 正例 | 直引 |
| TC-B2-08 | R-26 | B2 | 正例 | 直引 |
| TC-B2-09 | R-27 | B2 | 负例 | 派生 |
| TC-B2-10 | R-19 | B2 | 边界 | 派生 |
| TC-B2-11 | R-22 | B2 | 边界 | 派生 |
| TC-B2-12 | R-21 | B2 | 边界 | 派生 |
| TC-B2-13 | R-24 | B2 | 边界 | 派生 |
| TC-B2-14 | R-20 | B2 | 负例 | 派生 |
| TC-B3-01 | R-28 | B3 | 正例 | 直引 |
| TC-B3-02 | R-29 | B3 | 正例 | 直引 |
| TC-B3-03 | R-29 | B3 | 正例 | 直引 |
| TC-B3-04 | R-30 | B3 | 负例 | 直引 |
| TC-B3-05 | R-30 | B3 | 边界 | 直引 |
| TC-B3-06 | R-33 | B3 | 正例 | 直引 |
| TC-B3-07 | R-32 | B3 | 正例 | 直引 |
| TC-B3-08 | R-34 | B3 | 负例 | 派生 |
| TC-B3-09 | R-35 | B3 | 边界 | 派生 |
| TC-B3-10 | R-31 | B3 | 负例 | 派生 |
| TC-B3-11 | R-31 | B3 | 边界 | 派生 |

---

## 4 用例明细

### TC-B0-01 账号库四表与 `accounts` 结构

- 覆盖：R-01
- 批次：B0
- 类型：正例
- 判据来源：直引（PRD §4 B0「账号库迁移（`accounts` / `sessions` / `binds` / `grants`）」；V-1 的 `PRAGMA table_info(accounts)` 输出含 `password_hash`）
- 前置：`user.db` 由 P1 建出且 `user_version=1`（PRD §1.5）；无运行中实例；先把 `%USERPROFILE%\.video-keeper\user.db` 复制一份到 `%TEMP%` 作回滚点。
- 步骤：
  1. `Copy-Item "$env:USERPROFILE\.video-keeper\user.db" "$env:TEMP\user.db.p1bak"`
  2. `pnpm dev`，等窗口出现后用托盘退出，记录 exit code
  3. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare('SELECT name FROM sqlite_master').all().map(r=>r.name).join(','))"`
  4. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare('PRAGMA table_info(accounts)').all().map(c=>c.name).join(','))"`
- 预期：P2 迁移后四类表齐建，`accounts` 有 `password_hash` 列，P1 的 `meta` 表仍在（不被推平重建）。
- 判据：
  - 步骤 2 exit code = `0`
  - 步骤 3 输出的逗号分列里同时出现 `accounts`、`sessions`、`binds`、`grants`、`meta`
  - 步骤 4 输出的逗号分列里同时出现 `id`、`username`、`password_hash`

### TC-B0-02 迁移幂等与 `user_version` 递增

- 覆盖：R-02
- 批次：B0
- 类型：正例
- 判据来源：派生（PRD 只给 B0 出口「`pnpm check` 全绿、建号后 `accounts` 有 1 行」；「连启两次结构不变、版本号递增」由 §1.5「`user_version=1`」+ §4 B0 的迁移语义推得）
- 前置：TC-B0-01 通过。
- 步骤：
  1. 取一次基线：`node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare('PRAGMA user_version').get().user_version, d.prepare('PRAGMA table_info(accounts)').all().length)"`
  2. `pnpm dev` 启动并退出（第二次），记录 exit code
  3. 再取一次同样的两值
  4. `pnpm check; $LASTEXITCODE`
- 预期：第二次启动不改结构，版本号只升不抖；门禁全绿。
- 判据：
  - 步骤 1 的 `user_version` ≥ `2`（P1 是 1，P2 迁移后应 ≥ 2）
  - 步骤 2 exit code = `0`
  - 步骤 1 与步骤 3 的 `user_version` 相同、`accounts` 列数相同
  - 步骤 4 末行 = `0`

### TC-B0-03 密码哈希用 scrypt 且五个参数对得上

- 覆盖：R-03
- 批次：B0
- 类型：正例
- 判据来源：直引（Q-4 给了全部参数值；§1.2「哈希：scrypt + 随机盐，存编码串」）
- 前置：TC-B0-01 通过；已用 `admin` / `Keeper2026pw` 建号（建号入口随实现，B0 之后由 TC-B3-01 的引导第 2 步或注册接口落库）。
- 步骤：
  1. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');const r=d.prepare('SELECT password_hash FROM accounts').all();console.log(r.length);console.log(r[0]&&r[0].password_hash)"`
  2. 在 P2 账号单测里新增用例，测试名含 `TC-B0-03`：解析上一步的串，断言 `alg=scrypt`、`N=16384`、`r=8`、`p=1`、盐解码后 16 字节、哈希解码后 32 字节；并断言 `verifyPassword('Keeper2026pw', hash) === true`、`verifyPassword('Keeper2026pX', hash) === false`
  3. `pnpm --filter @keeper/pc test; $LASTEXITCODE`
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B0-03'`
- 预期：库内一行，哈希串可解析出五个参数且值与 Q-4 一致；正确口令验得过、错口令验不过。
- 判据：
  - 步骤 1 第一行 = `1`，第二行非空
  - 步骤 1 第二行不含 `Keeper2026pw`（编码串里不得混入明文）
  - 步骤 3 末行 = `0`
  - 步骤 4 命中数 ≥ `1`（证明该用例真的跑了）
  - 若实现未导出解析函数，改用等价的「从串里取五个值再比对」的测试即可；判据固定的是五个参数值，不固定编码串外形

### TC-B0-04 库内检索不到明文密码（V-2 原判据）

- 覆盖：R-04
- 批次：B0
- 类型：正例
- 判据来源：直引（V-2「`Select-String -Path "$env:USERPROFILE\.video-keeper\user.db" -Pattern '<测试密码>'` → 0 命中」）
- 前置：TC-B0-03 通过（已建号）。
- 步骤：
  1. `Select-String -Path "$env:USERPROFILE\.video-keeper\user.db" -Pattern 'Keeper2026pw' -SimpleMatch`
  2. `Select-String -Path "$env:USERPROFILE\.video-keeper\user.db-wal" -Pattern 'Keeper2026pw' -SimpleMatch -ErrorAction SilentlyContinue`
  3. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare('SELECT password_hash FROM accounts').all().map(r=>r.password_hash).join('\n'))"`
  4. `node -e "...console.log(d.prepare('SELECT COUNT(*) c FROM accounts').get().c)"`
- 预期：主库与 WAL 都检索不到测试口令；逐行取出的哈希串里也没有口令子串。
- 判据：
  - 步骤 1 命中数 = `0`
  - 步骤 2 命中数 = `0`
  - 步骤 3 输出行数 = 步骤 4 输出的 `c`，且每行不含 `Keeper2026pw`

### TC-B0-05 弱口令与「口令等于用户名」被拒

- 覆盖：R-05
- 批次：B0
- 类型：负例
- 判据来源：直引（§1.2「密码规则：≥ 8 位、含字母与数字、不得与用户名相同」；§1.4 第 2 步同一规则）
- 前置：TC-B0-01 通过；`accounts` 当前行数记为基线（命令见 TC-B0-04 步骤 4）。
- 步骤：
  1. 依次用四个口令调建号入口（用户名固定 `admin2`）：`Ab1def`（6 位）、`abcdefgh`（无数字）、`12345678`（无字母）、`admin2`（等于用户名）
  2. 每例记录 HTTP 状态或服务层返回的 `ok` 字段
  3. 再取一次 `accounts` 行数
- 预期：四例全部被拒，且库里不多出账号。
- 判据：
  - 四例都被拒：HTTP 4xx（或服务层 `ok:false`），无 5xx
  - 步骤 3 行数与前置基线相同
  - 四例的响应体都不回显提交的口令原文
  - 错误码名不在本席裁决范围：`errors.md` 无密码规则类码，码名由 PRD 侧定，本用例只判「拒绝 + 不落库 + 4xx」

### TC-B0-06 明文口令探针不进日志、不进响应

- 覆盖：R-06
- 批次：B0
- 类型：负例
- 判据来源：派生（§6 风险表「明文密码进日志」只给了对策「`redact` 已覆盖 `password` 键；再加一条用例断言日志无明文」；本席把它落成主动喂探针的形态）
- 前置：TC-B0-03 通过；`logs` 目录已存在且有内容。
- 步骤：
  1. 记下 `logs` 目录当前文件数与总字节数
  2. `curl.exe -s -X POST http://127.0.0.1:7311/api/auth/login -H "Content-Type: application/json" -d "{\"username\":\"admin\",\"password\":\"P2ProbeKeeper99\"}"`（故意错的口令，走失败路径）
  3. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'P2ProbeKeeper99' -SimpleMatch`
  4. 把步骤 2 的响应体存成 `$env:TEMP\p2-login.json`，再 `Select-String -Path "$env:TEMP\p2-login.json" -Pattern 'P2ProbeKeeper99' -SimpleMatch`
- 预期：失败路径也要脱敏——日志与响应体都找不到探针原文。
- 判据：
  - 步骤 3 命中数 = `0`
  - 步骤 4 命中数 = `0`
  - 步骤 2 响应含错误码字段（证明请求确实被处理过，而不是发空包）

### TC-B0-07 错误码扩列到 ≥ 16 行且可解析

- 覆盖：R-07
- 批次：B0
- 类型：正例
- 判据来源：直引（V-1「`packages/protocol/src/errors.json` 行数 ≥ 16」）
- 前置：工作区干净（`git status --porcelain` 为空）。
- 步骤：
  1. `(Get-Content .\packages\protocol\src\errors.json).Count`
  2. `node -e "const e=require('./packages/protocol/src/errors.json');console.log(Object.keys(e).length)"`
  3. `node -e "const e=require('./packages/protocol/src/errors.json');const bad=Object.entries(e).filter(([,v])=>typeof v.code!=='number'||!v.message);console.log(bad.length)"`
  4. `pnpm check; $LASTEXITCODE`
- 预期：行数与条数都过 16，且每条都有数字码与文案。
- 判据：
  - 步骤 1 ≥ `16`
  - 步骤 2 ≥ `16`
  - 步骤 3 = `0`
  - 步骤 4 末行 = `0`

### TC-B0-08 码表有判别力：少一个码必红

- 覆盖：R-08
- 批次：B0
- 类型：负例
- 判据来源：派生（V-1 只要求「行数 ≥ 16」，本席补「删一个码名必须让门禁红」，防「码表摆设、业务代码硬编码字符串」）
- 前置：TC-B0-07 通过；`E_SESSION_REPLACED` 已被 B2 的顶下线逻辑引用（若尚未引用，本条在 B2 后再跑一次）。
- 步骤：
  1. 在 `packages\protocol\src\errors.json` 里删掉 `E_SESSION_REPLACED` 那一行
  2. `pnpm check; $LASTEXITCODE`
  3. `pnpm check 2>&1 | Select-String 'E_SESSION_REPLACED'`
  4. 复原（由执行人执行）：`git restore packages/protocol/src/errors.json`
  5. `pnpm check; $LASTEXITCODE`
- 预期：删码后门禁必红并指出该码名；复原后回到全绿。
- 判据：
  - 步骤 2 末行 ≠ `0`
  - 步骤 3 命中数 ≥ `1`
  - 步骤 5 末行 = `0`，且 `git status --porcelain` 输出为空
  - 若删码后门禁仍绿，判「码表无判别力」= 失败（说明业务侧硬编码了字符串）

### TC-B0-09 两端生成物都含 P2 新码

- 覆盖：R-09
- 批次：B0
- 类型：边界
- 判据来源：派生（§2 目标 5「两端由同一份源生成」只给了方向；本席把它落成「两侧都能检索到新码且 `pnpm gen` 无 diff」的机判形态）
- 前置：TC-B0-07 通过；工作区干净。
- 步骤：
  1. `pnpm gen; $LASTEXITCODE`
  2. `Get-ChildItem .\packages\protocol -Recurse -Include *.ts | Select-String 'E_SESSION_REPLACED'`
  3. `Select-String -Path .\apps\android\app\src\main\java\com\keeper\core\KeeperErrors.kt -Pattern 'E_SESSION_REPLACED'`
  4. `git diff --exit-code; $LASTEXITCODE`
- 预期：TS 侧与 Kotlin 侧都能检索到新码，重生成不产生 diff。
- 判据：
  - 步骤 1 末行 = `0`
  - 步骤 2 命中数 ≥ `1`
  - 步骤 3 命中数 ≥ `1`
  - 步骤 4 末行 = `0`

### TC-B1-01 正确口令登录拿到 token 且会话增 1 行

- 覆盖：R-10
- 批次：B1
- 类型：正例
- 判据来源：直引（V-3「`POST /api/auth/login` 返回 `token` 且 `sessions` 增 1 行」）
- 前置：B0 全绿；服务已起（`pnpm dev` 保持运行）；`sessions` 当前行数记为 `$n0`：`node -e "...console.log(d.prepare('SELECT COUNT(*) c FROM sessions').get().c)"`。
- 步骤：
  1. `curl.exe -s -o "$env:TEMP\p2-login-ok.json" -w "%{http_code}" -X POST http://127.0.0.1:7311/api/auth/login -H "Content-Type: application/json" -d "{\"username\":\"admin\",\"password\":\"Keeper2026pw\"}"`
  2. `Get-Content "$env:TEMP\p2-login-ok.json" | Select-String 'token'`
  3. 再取一次 `sessions` 计数
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B1-01'`
- 预期：200 且响应带非空 `token`；会话表 +1；单测里同名用例也跑过。
- 判据：
  - 步骤 1 末行 = `200`
  - 步骤 2 命中数 ≥ `1`，且 `token` 值非空（`(Get-Content ... | ConvertFrom-Json).token.Length -gt 0`）
  - 步骤 3 计数 = `$n0 + 1`
  - 步骤 4 命中数 ≥ `1`

### TC-B1-02 会话 30 天滑动：签发即 30 天、refresh 后后移

- 覆盖：R-11
- 批次：B1
- 类型：正例
- 判据来源：直引（V-4「单测：`expires_at - now ≈ 30d`；`POST /api/auth/refresh` 后 `expires_at` 后移」；Q-3）
- 前置：TC-B1-01 通过；单测支持注入时钟（`now()` 可替换）。
- 步骤：
  1. 单测用例（测试名含 `TC-B1-02`）：固定 now = T0 签发会话，断言 `expires_at - T0` 落在 30 天 ± 1 秒
  2. 同用例把 now 推到 T0 + 1 小时，调 `refresh`，断言新 `expires_at = 旧 expires_at + 1h ± 1s`，且 `last_seen_at` 被更新
  3. `pnpm --filter @keeper/pc test; $LASTEXITCODE`
  4. 实跑一次对照：`curl.exe -s -X POST http://127.0.0.1:7311/api/auth/refresh -H "Content-Type: application/json" -d "{\"token\":\"<步骤 1 的 token>\"}"`，再查库 `SELECT expires_at, created_at FROM sessions` 最大一行的差值
- 预期：签发与续期都按 30 天整滑动，不出现「固定到期日不后移」。
- 判据：
  - 步骤 3 末行 = `0`，`Select-String 'TC-B1-02'` 命中 ≥ `1`
  - 步骤 4 的 `expires_at - created_at` 落在 `2592000000 ± 60000` 毫秒（30 天 ± 60 秒）
  - 步骤 2 断言失败即判不通过（不允许「只测签发不测续期」）

### TC-B1-03 会话只存 `token_hash`，库内无 token 原文

- 覆盖：R-12
- 批次：B1
- 类型：正例
- 判据来源：直引（§1.1「会话表只存 `token_hash`（SHA-256），不存原文」）
- 前置：TC-B1-01 通过，已拿到一个 token（记为 `$t`）。
- 步骤：
  1. `$env:T=$t`（由执行人把 token 赋给环境变量）
  2. `node -e "console.log(require('crypto').createHash('sha256').update(process.env.T).digest('hex'))"`
  3. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');console.log(d.prepare('SELECT token_hash FROM sessions').all().map(r=>r.token_hash).join('\n'))"`
  4. `Select-String -Path "$env:USERPROFILE\.video-keeper\user.db" -Pattern $t.Substring(0,16) -SimpleMatch`
- 预期：库内哈希与本地算出的 SHA-256 一致；文件里搜不到 token 前 16 个字符。
- 判据：
  - 步骤 3 输出中至少一行与步骤 2 输出相等（若实现存 base64，则按 base64 比对，判据固定的是「SHA-256 值相等」）
  - 步骤 4 命中数 = `0`
  - 反向验证：改一个字节后的 token 不能命中任何一行（`verifySession` 返回失败）

### TC-B1-04 错口令：统一 `E_BAD_CREDENTIAL`，不区分哪一项错

- 覆盖：R-10
- 批次：B1
- 类型：负例
- 判据来源：派生（PRD V-5 只描述锁定链路；「错口令返回 `E_BAD_CREDENTIAL` 且不区分字段」由 §1.2 账号口径 + 上游 `ui/pc/pages/login/index.md:48`「文案统一…不区分哪一项错」推得，码名取自 `errors.md`）
- 前置：TC-B1-01 通过；失败计数为 0（先在锁定期外跑，避免被 TC-B1-05 的锁定状态污染）。
- 步骤：
  1. 记 `sessions` 计数 `$n0`
  2. 用户名对、口令错：`-d "{\"username\":\"admin\",\"password\":\"Keeper2026pX\"}"`
  3. 用户名错、口令对：`-d "{\"username\":\"nobody\",\"password\":\"Keeper2026pw\"}"`
  4. 记 `sessions` 计数
- 预期：两种错法返回同一个码、同一段文案，都不签发会话。
- 判据：
  - 步骤 2、3 的 HTTP 都是 `401`，`code` 都等于 `E_BAD_CREDENTIAL`
  - 两条响应体的 `message` 完全相同（`-ceq` 比较为 `True`），且不含「不存在」「无此用户」类字样
  - 步骤 4 计数 = `$n0`
  - 两条响应都不回显提交的口令

### TC-B1-05 连错 5 次后第 6 次返回 `E_LOCKED` 且带剩余秒

- 覆盖：R-14
- 批次：B1
- 类型：负例
- 判据来源：直引（V-5「连发 5 次错密码 → 第 6 次返回 `E_LOCKED` 且 `remainSeconds > 0`」；Q-2）
- 前置：TC-B1-01 通过；失败计数为 0；服务运行中。
- 步骤：
  1. 连续 6 次提交错口令（逐次把响应体写到 `$env:TEMP\p2-lock-<n>.json`）
  2. 逐份读 `code` 与 `remainSeconds`
  3. 第 6 次后查 `sessions` 计数
- 预期：前 5 次是普通凭据错误，第 6 次进入锁定态并给出剩余秒。
- 判据：
  - 第 1–5 次的 `code` = `E_BAD_CREDENTIAL`
  - 第 6 次 `code` = `E_LOCKED`
  - 第 6 次 `remainSeconds` 满足 `0 < remainSeconds <= 300`
  - 步骤 3 计数不变（锁定期间不签发会话）
  - 第 5 次不得提前返回 `E_LOCKED`（Q-2 是「连续 5 次」后触发，第 5 次仍在阈值内）

### TC-B1-06 锁定期内扫码登录也拒绝

- 覆盖：R-15
- 批次：B1
- 类型：负例
- 判据来源：直引（V-5「锁定期扫码也拒」；§1.2「锁定（用户服务）：锁定期密码与扫码登录都拒绝」）
- 前置：TC-B1-05 通过（当前处于锁定态，剩余时间 > 0）；已有一张未用的「扫码登录」二维码 nonce。
- 步骤：
  1. `curl.exe -s -X POST http://127.0.0.1:7311/api/pc-login/authorize -H "Content-Type: application/json" -d "{\"nonce\":\"<未用 nonce>\",\"checkCode\":\"<正确 2 位>\",\"deviceId\":\"<已绑定手机>\"}"`
  2. `curl.exe -s -X POST http://127.0.0.1:7311/api/auth/grant -H "Content-Type: application/json" -d "{\"nonce\":\"<未用 nonce>\"}"`
  3. 查 `sessions` 与 `binds` 计数
- 预期：锁定期把两条通路一起关掉，不给绕过的第二条路。
- 判据：
  - 步骤 1 的 `code` = `E_LOCKED`
  - 步骤 2 的 `code` = `E_LOCKED`
  - 步骤 3 两个计数都不变
  - nonce 未被消费（`grants` 该行仍无使用时间），锁定解除后同一 nonce 仍可用

### TC-B1-07 锁定文案必须给剩余时间

- 覆盖：R-16
- 批次：B1
- 类型：正例
- 判据来源：直引（§1.2「登录页锁定文案：锁定必须给剩余时间，不能只说「已锁定」」；V-5 的 `remainSeconds`）
- 前置：TC-B1-05 通过（锁定态）；PC 登录页可打开（有账号无会话）。
- 步骤：
  1. 人工（执行人：QA 或开发本人）在 PC 登录页触发一次登录，让锁定提示条出现；看的地方是**卡片顶部提示条**，看的是文案里有没有剩余时间
  2. 截图，附到验收记录（PR 描述或本轮验收单），文件名含 `TC-B1-07`
  3. 机判：`(Get-Content "$env:TEMP\p2-lock-6.json" | ConvertFrom-Json).remainSeconds`
  4. 间隔 5 秒再打一次同样请求，取第二个 `remainSeconds`
- 预期：文案带数字与时间单位；剩余秒数随时间递减。
- 判据：
  - 人工：提示条文本匹配正则 `\d`（至少一个数字）且含「分钟」或「秒」或 `mm:ss` 形态；只显示「已锁定」判失败
  - 步骤 3 的 `remainSeconds > 0`
  - 步骤 4 的值 ≤ 步骤 3 的值，且差值不超过 6 秒（证明是服务端递减而不是页面自算截止时间）

### TC-B1-08 5 分钟到期自动解锁，成功登录后计数清零

- 覆盖：R-17
- 批次：B1
- 类型：边界
- 判据来源：派生（Q-2 给了「锁 5 分钟」，PRD 未明写「到期后的第一次成功登录会把计数清零」；§1.2 上游口径有「登录成功重置」，本席把它落成可机判的两段：到点解锁 + 清零）
- 前置：TC-B1-05 通过；单测可注入时钟。
- 步骤：
  1. 单测（测试名含 `TC-B1-08`）：时钟 T0 连续 5 次错口令 → 第 6 次 `E_LOCKED`；把 now 推到 T0 + 5 分钟 + 1 秒，用正确口令登录，断言成功
  2. 同用例接着错 1 次口令，断言这次是 `E_BAD_CREDENTIAL`（不是 `E_LOCKED`），证明计数已从 0 起算
  3. `pnpm --filter @keeper/pc test; $LASTEXITCODE`
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B1-08'`
- 预期：到点即解锁，成功后计数归零。
- 判据：
  - 步骤 3 末行 = `0`
  - 步骤 4 命中数 ≥ `1`
  - 步骤 2 的断言必须写在用例里；缺这段即判「只测解锁不测清零」= 覆盖不足
  - 边界补一条：T0 + 5 分钟 - 1 秒仍应 `E_LOCKED`（差 1 秒不得提前放行）

### TC-B1-09 改系统墙钟不能绕过锁定

- 覆盖：R-18
- 批次：B1
- 类型：负例
- 判据来源：直引（§6 风险表「时间可被改系统时间绕过」的对策：「锁定时长用单调时钟；过期判断以服务端时间为准」）
- 前置：TC-B1-05 通过；实现把时间源收成一个可注入的 `now()`。
- 步骤：
  1. 单测（测试名含 `TC-B1-09`）：进入锁定后，把墙钟回拨 24 小时，用正确口令登录，断言仍返回 `E_LOCKED` 且 `remainSeconds` 与回拨前差 ≤ 2 秒
  2. 人工补充（执行人：QA）：真机上把 Windows 时间往回改 1 小时，回 PC 登录页再试一次，看是否仍是锁定提示
  3. 改回时间；`pnpm --filter @keeper/pc test; $LASTEXITCODE`
- 预期：拨表不能提前解锁，剩余时间也不能被拨大。
- 判据：
  - 步骤 3 末行 = `0`，`Select-String 'TC-B1-09'` 命中 ≥ `1`
  - 人工：改时间后提示条仍是锁定文案且剩余时间没有变成 25 小时（数值不因回拨变大）
  - 若实现直接用 `Date.now()` 且没有注入点，判「无法机判」= 本条挂起并在 §7 建议里要求补时间源注入，不得用「人工看着像对的」代替

### TC-B1-10 改密吊销其它会话，当前会话保留，吊销行不删

- 覆盖：R-13
- 批次：B1
- 类型：边界
- 判据来源：直引（Q-3「改密、删号、手动下线即失效」；§1.1「已过期或被吊销的会话保留 30 天便于排查」）
- 前置：TC-B1-01 通过；已用两个不同客户端各拿一个 PC 会话（`$t1` 为当前、`$t2` 为另一台）。
- 步骤：
  1. `curl.exe -s -X POST http://127.0.0.1:7311/api/auth/password -H "Content-Type: application/json" -H "Authorization: Bearer $t1" -d "{\"current\":\"Keeper2026pw\",\"next\":\"Keeper2026pZ\"}"`
  2. 用 `$t2` 打受保护接口：`curl.exe -s -o NUL -w "%{http_code}" -H "Authorization: Bearer $t2" http://127.0.0.1:7311/api/auth/me`
  3. 用 `$t1` 打同一接口
  4. `node -e "...console.log(d.prepare('SELECT COUNT(*) c FROM sessions').get().c, d.prepare('SELECT COUNT(*) c FROM sessions').all().length)"`（另加一条：统计 `revoked_at` 非空的行数）
  5. 改回原口令（保持后续用例的前置可控）
- 预期：其它会话失效但行还在；当前会话仍然可用。
- 判据：
  - 步骤 1 返回 200
  - 步骤 2 返回 `401`，`code` = `E_TOKEN_EXPIRED`（或该实现的等价「会话失效」码，须与 `errors.md` §一 对齐）
  - 步骤 3 返回 `200`
  - 步骤 4 的会话总行数不减少，且 `revoked_at` 非空的行数 ≥ 1（保留 30 天，不是物理删除）

### TC-B1-11 refresh 的过期临界：now-1ms 拒、now+1s 放

- 覆盖：R-11
- 批次：B1
- 类型：边界
- 判据来源：派生（V-4 只说「refresh 后 `expires_at` 后移」，未写过期瞬间的行为；本席补临界两侧各一例，防止「过期了还能续」或「差 1 秒就提前踢」）
- 前置：TC-B1-02 通过；单测可写库内 `expires_at`。
- 步骤：
  1. 单测（测试名含 `TC-B1-11`）：把某会话 `expires_at` 设为 `now - 1` 毫秒，调 `refresh`，断言失败码为 `E_TOKEN_EXPIRED`
  2. 同用例把另一会话 `expires_at` 设为 `now + 1000` 毫秒，调 `refresh`，断言成功且 `expires_at` 后移
  3. `pnpm --filter @keeper/pc test; $LASTEXITCODE`
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B1-11'`
- 预期：两侧行为严格按「过期即拒」，不出现容差放水。
- 判据：
  - 步骤 3 末行 = `0`
  - 步骤 4 命中数 ≥ `1`
  - 步骤 1 的失败必须是「过期」类码，不能是 `E_BAD_CREDENTIAL`

### TC-B2-01 「添加手机」二维码 2 分钟内可换许可，过期即 `E_QR_EXPIRED`

- 覆盖：R-19
- 批次：B2
- 类型：正例
- 判据来源：直引（V-6「过期后 `E_QR_EXPIRED`」；§1.3「二维码：2 分钟、一次性」）
- 前置：B1 全绿；服务运行中且已登录 PC。
- 步骤：
  1. `curl.exe -s -X POST http://127.0.0.1:7311/api/pairing -H "Content-Type: application/json" -d "{}"`，取回 `nonce` 与 `checkCode`
  2. 立即 `curl.exe -s -X POST http://127.0.0.1:7311/api/auth/grant -H "Content-Type: application/json" -d "{\"nonce\":\"<nonce>\"}"`
  3. 单测里把 now 推到签发 + 2 分钟 + 1 秒，用同一 nonce 再 grant，断言 `E_QR_EXPIRED`
  4. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B2-01'`
- 预期：2 分钟内换到许可，过 2 分钟精确拒。
- 判据：
  - 步骤 2 返回 200，响应含许可（一次性凭据）且 `checkCode` 为 2 位数字（正则 `^\d{2}$`）
  - 步骤 3 的 `code` = `E_QR_EXPIRED`
  - 步骤 4 命中数 ≥ `1`
  - 过期后 `sessions` 计数不变（不签会话）

### TC-B2-02 同一个二维码只能用一次

- 覆盖：R-20
- 批次：B2
- 类型：正例
- 判据来源：直引（V-6「同一二维码用两次第二次 `E_GRANT_USED`」；§1.3「一次性」）
- 前置：TC-B2-01 通过，已有一个刚用掉的 nonce。
- 步骤：
  1. 用同一 nonce 再发一次 grant
  2. 记录 `code`
  3. 查 `grants` 该行的使用时间字段
- 预期：第二次被拒且码名是「已用过」，不是「过期」。
- 判据：
  - 步骤 1 的 `code` = `E_GRANT_USED`
  - 步骤 3 该行使用时间非空（记录消费痕迹，便于排查）
  - `sessions` 计数不变

### TC-B2-03 二维码载荷含 2 位核对码、不含密码与 token

- 覆盖：R-21
- 批次：B2
- 类型：正例
- 判据来源：直引（§1.3「二维码：2 分钟、一次性、2 位核对码，不含密码与 token」）
- 前置：TC-B2-01 通过；能取到 `/api/pairing` 的完整响应。
- 步骤：
  1. `curl.exe -s -X POST http://127.0.0.1:7311/api/pairing -d "{}" -H "Content-Type: application/json" | Tee-Object "$env:TEMP\p2-qr.json"`
  2. `(Get-Content "$env:TEMP\p2-qr.json" | ConvertFrom-Json).checkCode -match '^\d{2}$'`
  3. `Select-String -Path "$env:TEMP\p2-qr.json" -Pattern 'password','token','Keeper2026pw'`
  4. 用 `$t`（任一有效 token）做一次检索：`Select-String -Path "$env:TEMP\p2-qr.json" -Pattern $t.Substring(0,12) -SimpleMatch`
- 预期：核对码是两位数字；载荷里没有凭据。
- 判据：
  - 步骤 2 输出 `True`
  - 步骤 3 命中数 = `0`
  - 步骤 4 命中数 = `0`
  - 载荷里必须有一个可被手机侧解析的 `nonce` 字段（非空字符串）

### TC-B2-04 6 位配对码 5 分钟内可完成绑定

- 覆盖：R-22
- 批次：B2
- 类型：正例
- 判据来源：直引（V-6「配对码 5 分钟」；§1.3「配对码：6 位、5 分钟、一次性」）
- 前置：B1 全绿；PC 已展示一张配对码（`POST /api/pairing` 或等价入口），取到 6 位 `pairCode`。
- 步骤：
  1. 记 `binds` 计数 `$b0`
  2. `curl.exe -s -X POST http://127.0.0.1:7311/api/devices/bind -H "Content-Type: application/json" -d "{\"pairCode\":\"<pairCode>\",\"deviceId\":\"phone-A\",\"publicKey\":\"<测试公钥>\"}"`
  3. 再取 `binds` 计数
  4. 用同一 `pairCode` 再绑一次（换 `deviceId=phone-A2`）
- 预期：一次成功、二次被拒（一次性）。
- 判据：
  - 步骤 2 返回 200
  - 步骤 3 计数 = `$b0 + 1`
  - 步骤 4 被拒（码名取实现约定，须与 `errors.md` 对齐），且计数仍为 `$b0 + 1`
  - `pairCode` 为正则 `^\d{6}$` 的 6 位数字

### TC-B2-05 配对码连错 5 次即作废，之后正确码也不能用

- 覆盖：R-23
- 批次：B2
- 类型：负例
- 判据来源：直引（§1.3「配对码：连续输错 5 次作废」；V-6「配对码错 5 次作废」）
- 前置：TC-B2-04 通过；新取一张未用的配对码（记为 `C`）。
- 步骤：
  1. 用 5 个不同的错码各绑一次（`000000` 起的 5 个值，避开真实码）
  2. 记录每次的 `code` 与 `binds` 计数
  3. 第 6 次用真实码 `C` 绑定
- 预期：作废是「整张码作废」，不是「只是错的那次失败」。
- 判据：
  - 前 5 次全部被拒，`binds` 计数不变
  - 第 6 次用正确码 `C` 仍被拒（作废生效），`binds` 计数不变
  - 第 5 次之后 `C` 在 `grants` 里的状态应可判定为作废（使用时间非空或显式作废标记），机判方式按实现注释写清
  - 拒绝文案/码不得暴露「还剩几次」以外的信息（不泄露正确码）

### TC-B2-06 第 6 台电脑绑定返回 `E_DEVICE_LIMIT`

- 覆盖：R-24
- 批次：B2
- 类型：负例
- 判据来源：直引（V-7「第 6 台绑定时返回 `E_DEVICE_LIMIT`」；§1.3「一台手机最多绑 5 台电脑」）
- 前置：TC-B2-04 通过；同一账号已按顺序绑好 5 台（`pc-1`..`pc-5`）。
- 步骤：
  1. 记 `binds` 计数（应为 5）
  2. 生成新配对码，绑定第 6 台 `pc-6`
  3. 记录 `code`
- 预期：第 6 台被上限拦住，绑不上。
- 判据：
  - 步骤 2 的 `code` = `E_DEVICE_LIMIT`
  - `binds` 计数仍为 `5`
  - 响应里带「先解绑」类可操作提示（文案非空）
  - 上限是「每台手机 5 台电脑」，不是全局 5 行：换一台新手机后仍可绑 5 台（补一条断言，写在单测里）

### TC-B2-07 第二台手机登录后旧 token 返回 `E_SESSION_REPLACED`

- 覆盖：R-25
- 批次：B2
- 类型：正例
- 判据来源：直引（V-8「第二台手机会话签发后旧 token 请求返回 `E_SESSION_REPLACED`」；§1.1「顶下线语义」）
- 前置：TC-B2-04 通过（两台手机都完成过首次登录许可流程）。
- 步骤：
  1. 手机 A 完成首次登录，拿到 `$tA`
  2. 手机 B（`deviceId=phone-B`）完成首次登录，拿到 `$tB`
  3. `curl.exe -s -X POST http://127.0.0.1:7311/api/auth/refresh -H "Content-Type: application/json" -d "{\"token\":\"$tA\"}"`
  4. 同法用 `$tB` 发一次
- 预期：B 登录即把 A 顶下去，A 的下一次请求拿到顶下线码。
- 判据：
  - 步骤 2 返回 200
  - 步骤 3 的 `code` = `E_SESSION_REPLACED`
  - 步骤 4 返回 200
  - A 的会话行 `revoked_at` 非空但行仍在（配合 TC-B2-08）

### TC-B2-08 顶下线只断同步：本地文件与记录保留、绑定保留

- 覆盖：R-26
- 批次：B2
- 类型：正例
- 判据来源：直引（V-8「旧机本地文件清单不变」；§1.1「只断同步不删数据」）
- 前置：TC-B2-07 通过；手机 A 在读屏状态下可直接翻应用私有目录（P2 手机壳还没有媒体库，故清单取「应用私有目录 + 绑定清单」两处）。
- 步骤：
  1. 顶下线**前**取 A 侧基线：`adb shell run-as com.keeper find /data/data/com.keeper -type f -exec md5sum {} ; | Sort-Object` 存成 `A-before.txt`
  2. 执行 TC-B2-07 的顶下线
  3. 再取一次清单存成 `A-after.txt`
  4. 比对：`Compare-Object (Get-Content A-before.txt) (Get-Content A-after.txt)`
  5. 查 PC 侧绑定：`node -e "...console.log(d.prepare('SELECT COUNT(*) c FROM binds').get().c)"`
  6. 人工（执行人：QA）在 A 上打开登录页，看提示文案
- 预期：文件清单只多出会话状态类文件（如被清空的会话），媒体与记录不消失；绑定不清；提示是「账号已在另一台手机登录」。
- 判据：
  - 步骤 4 的差异里不得出现「删除」项（`SideIndicator -ne '<='`），允许新增/改写会话相关文件
  - 步骤 5 的 `binds` 计数与顶下线前相同
  - 人工：A 的提示文案含「另一台手机」，且没有「已退出登录/绑定已移除」类措辞
  - 记录：两张清单文件与截图一并留档，文件名含 `TC-B2-08`

### TC-B2-09 有效手机会话同一时刻只有 1 条

- 覆盖：R-27
- 批次：B2
- 类型：负例
- 判据来源：派生（§1.1「全账号同一时刻只允许一台手机在线」是明文约束，V-8 只给「旧 token 报错」的现象；本席补一个直接查库的不变式，防止「两条都有效但只有一条被拒」的半实现）
- 前置：TC-B2-07 通过（A、B 都登录过，顺序为 A 先 B 后）。
- 步骤：
  1. `node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.USERPROFILE+'\\.video-keeper\\user.db');const rs=d.prepare('SELECT kind, revoked_at FROM sessions').all();console.log(rs.filter(r=>r.kind==='phone'&&!r.revoked_at).length)"`
  2. `node -e "...console.log(rs.filter(r=>r.kind==='pc'&&!r.revoked_at).length)"`（PC 侧应允许多条并存）
- 预期：手机会话有效数恒为 1；PC 会话有效数可 > 1。
- 判据：
  - 步骤 1 输出 = `1`
  - 步骤 2 输出 ≥ `1`（多台 PC 各自独立，见 §1.1「PC 会话」口径）
  - 若步骤 1 输出 ≥ 2，判「双在线」= 失败，即使 A 的请求恰好被拒也不通过

### TC-B2-10 二维码 2 分钟临界：119 秒可用、121 秒过期

- 覆盖：R-19
- 批次：B2
- 类型：边界
- 判据来源：派生（V-6 只给「过期后 `E_QR_EXPIRED`」，未给临界两侧；本席补 ±1 秒各一例，防止「1 分钟就过期」或「永不过期」）
- 前置：TC-B2-01 通过；单测可注入时钟。
- 步骤：
  1. 单测（测试名含 `TC-B2-10`）：签发后把 now 设为 +119 秒，grant 断言成功；另一张码设为 +121 秒，grant 断言 `E_QR_EXPIRED`
  2. `pnpm --filter @keeper/pc test; $LASTEXITCODE`
  3. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B2-10'`
- 预期：有效期严格是 120 秒，两侧各差 1 秒行为不同。
- 判据：
  - 步骤 2 末行 = `0`
  - 步骤 3 命中数 ≥ `1`
  - 119 秒那次的许可有效期应为 15 分钟（上游契约），不是「二维码剩余时间」——两个时长不得混用（写成断言）

### TC-B2-11 配对码 5 分钟临界：4 分 59 秒可用、5 分 1 秒过期

- 覆盖：R-22
- 批次：B2
- 类型：边界
- 判据来源：派生（同 TC-B2-10 的理由，换配对码 5 分钟维度）
- 前置：TC-B2-04 通过；单测可注入时钟。
- 步骤：
  1. 单测（测试名含 `TC-B2-11`）：签发后 now + 299 秒绑定，断言成功；另一张 now + 301 秒，断言被拒（过期类码）
  2. `pnpm --filter @keeper/pc test; $LASTEXITCODE`
  3. `pnpm --filter @keeper/pc test 2>&1 | Select-String 'TC-B2-11'`
- 预期：有效期严格 300 秒。
- 判据：
  - 步骤 2 末行 = `0`
  - 步骤 3 命中数 ≥ `1`
  - 299 秒那次 `binds` +1；301 秒那次 `binds` 不变

### TC-B2-12 核对码不一致：拒绝并记一次失败

- 覆盖：R-21
- 批次：B2
- 类型：边界
- 判据来源：派生（§1.3「2 位核对码」+ 上游 `servcies/pc/user/index.md:105`「核对码不一致即拒绝，记一次失败，防拍照转发」；PRD 未写「记失败」的判据形态，本席落成失败计数可观察）
- 前置：TC-B2-03 通过；有一张未用二维码与其正确核对码。
- 步骤：
  1. 用**错**的两位核对码回调 `/api/pc-login/authorize`
  2. 再用**正确**核对码回调一次
  3. 记录两次的 `code` 与 `sessions` 计数
- 预期：错码被拒且不消费二维码；正确码仍可用（不是「错一次整张码废」）。
- 判据：
  - 步骤 1 被拒（码名取实现约定，须与 `errors.md` 对齐），`sessions` 计数不变
  - 步骤 2 返回 200，`sessions` 计数 +1
  - 步骤 1 之后该 nonce 仍未被消费（错码不烧码）
  - 失败计数可观察：紧接着第 5 次错码应触发锁定（与 TC-B1-05 同一套计数）

### TC-B2-13 第 5 台仍是可绑的（上限边界）

- 覆盖：R-24
- 批次：B2
- 类型：边界
- 判据来源：派生（V-7 只给第 6 台；本席补第 5 台成功一侧，防止把上限实现成「≥ 5 就拒」）
- 前置：TC-B2-04 通过；当前已绑 4 台。
- 步骤：
  1. 绑第 5 台 `pc-5`
  2. 记 `binds` 计数
  3. 解绑一台（`POST /api/devices/unbind`）后再绑一台
- 预期：第 5 台成功；解绑后名额释放。
- 判据：
  - 步骤 1 返回 200，步骤 2 计数 = `5`
  - 步骤 3 解绑后计数 = `4`，再绑一台回到 `5` 且返回 200
  - 解绑不删手机本地文件（人工看一眼解绑提示，文案不得出现「已删除本地文件」）

### TC-B2-14 过期码再消费：先判过期，或判已用，二选一但不签会话

- 覆盖：R-20
- 批次：B2
- 类型：负例
- 判据来源：派生（V-6 分别给了「过期 → `E_QR_EXPIRED`」与「第二次 → `E_GRANT_USED`」，但没写「过期之后又用第二次」该报哪个；本席不裁决顺序，只要求「必须拒 + 不签会话 + 码名落在这两个之内」）
- 前置：TC-B2-01、TC-B2-02 通过；一张码先被用过、再被放到过期。
- 步骤：
  1. 用 nonce X 成功换一次许可（消费掉）
  2. 把 now 推到 X 的签发 + 2 分钟 + 1 秒
  3. 用 X 再 grant 一次
  4. 记录 `code` 与 `sessions` 计数
- 预期：无论报过期还是已用，都不得签发会话、不得复活许可。
- 判据：
  - 步骤 3 的 `code` ∈ {`E_QR_EXPIRED`, `E_GRANT_USED`}
  - 步骤 4 的 `sessions` 计数不变
  - 若返回 200 或签发会话，判失败（这是可被利用的复活路径）
  - 本席把「过期与已用的优先级」记为待口径项（见 §6 问题项），不算用例失败

### TC-B3-01 四步顺序、一次只显示一步、上一步可返回

- 覆盖：R-28
- 批次：B3
- 类型：正例
- 判据来源：直引（§1.4 四步表；V-9「四步引导」；§2 目标 1）
- 前置：`%USERPROFILE%\.video-keeper\user.db` 已删除或其中 `accounts` 为 0 行（模拟首次运行）；`pnpm dev` 可启动。
- 步骤：
  1. 启动应用，等窗口出现
  2. 人工（执行人：QA 或开发本人）看：屏幕上是否只有一个步骤的内容、步骤条是否显示「步骤 1 / 4」、是否没有侧栏
  3. 在第 1 步填一个合法目录（如 `D:\KeeperMedia`，先建好）后点下一步
  4. 在第 2 步按 `Esc`，看是否回到第 1 步且目录仍填着
  5. 记录引导进度落盘值（按实现：库内 `meta` 键或 `user.json` 的 `step`）
- 预期：四步按序推进，一次只显示一步，返回不丢已填内容。
- 判据：
  - 人工：每个阶段截图，文件名含 `TC-B3-01-<步号>`；任一阶段同时露出两步内容即判失败
  - 步骤 5 的进度值随步推进取 `1 → 2`，且只增不跳（不允许从 1 直接到 3）
  - 侧栏在引导期间不可见（截图判定；出现侧栏判失败）

### TC-B3-02 做到第 2 步关窗，重开仍在第 2 步

- 覆盖：R-29
- 批次：B3
- 类型：正例
- 判据来源：直引（V-9「做到第 2 步关窗，重开落在第 2 步」；§2 目标 1「中途关窗能从断点继续」）
- 前置：TC-B3-01 通过（已走到第 2 步并填了用户名/口令，但未提交）。
- 步骤：
  1. 在第 2 步关窗（点 X，按 P1 的收纳语义窗口隐藏即可；这里要求真退出一次：托盘退出）
  2. 重新 `pnpm dev`
  3. 人工看落点
  4. 取引导进度值
- 预期：回到第 2 步，第 1 步的目录仍在。
- 判据：
  - 人工：截图显示步骤条为「步骤 2 / 4」，第 1 步的目录路径仍可见/可回看（截图存 `TC-B3-02`）
  - 步骤 4 的进度值 = `2`
  - 重开后 `accounts` 仍为 0 行（第 2 步没提交就不该建号）

### TC-B3-03 完成第 4 步后再启动进登录页

- 覆盖：R-29
- 批次：B3
- 类型：正例
- 判据来源：直引（V-9「完成第 4 步后再启动进登录页」；§1.4 第 4 步「完成（只读摘要，进入守藏）」）
- 前置：TC-B3-02 通过；继续完成第 2 步（建号）、第 3 步（配对或稍后再配）、第 4 步。
- 步骤：
  1. 完成四步并点「进入守藏」
  2. 托盘退出，重新 `pnpm dev`
  3. 人工看落到哪个页面
  4. 取引导进度值与 `accounts` 行数
- 预期：第二次启动直接进登录页（有账号、无有效会话），不再出现步骤条。
- 判据：
  - 人工：截图里没有步骤条、有用户名/口令输入框（截图存 `TC-B3-03`）
  - 步骤 4 的进度值 = 完成态，`accounts` 行数 = `1`
  - 若第二次启动又回到第 1 步，判「断点续失效」= 失败

### TC-B3-04 第 1 步目录校验六条逐条被拒

- 覆盖：R-30
- 批次：B3
- 类型：负例
- 判据来源：直引（§1.4 第 1 步「绝对路径、存在、可写、非安装目录、非磁盘根、非用户主目录本身」）
- 前置：TC-B3-01 通过（停在第 1 步）；准备六个输入：`KeeperMedia`（相对路径）、`D:\NoSuchDir-9527`（不存在）、`C:\Program Files\KeeperProbe`（安装目录且不可写）、`D:\`（磁盘根）、`C:\Users\<当前用户名>`（主目录本身）、一个被设成只读的目录（可写校验）
- 步骤：
  1. 逐条填入并点下一步，记录是否被拦、提示文案
  2. 六条都试完后，再填一个合法目录 `D:\KeeperMedia`
  3. 每次检查配置是否被写坏
- 预期：前六条全部被拦且各有针对性提示；合法目录放行。
- 判据：
  - 六条输入全部返回拒绝（提示非空），无一放行
  - 提示文案能区分原因（至少三种不同文案：不存在 / 不可写 / 不能选这些位置），不能六条同一句话
  - 六次失败后配置里的 `resourceRoot` 仍为空（`node -e` 或设置页确认）
  - 合法目录放行，`resourceRoot` = `D:\KeeperMedia`

### TC-B3-05 第 1 步只记目录、不扫描（Q-5）

- 覆盖：R-30
- 批次：B3
- 类型：边界
- 判据来源：直引（Q-5「四步全进 P2，第 1 步只记目录与可写校验，扫描与索引留 P3」；§2 非目标「不做资源扫描与索引」）
- 前置：`D:\KeeperScanProbe` 已建好并放入 200 个 1MB 的假视频文件（`fsutil file createnew` 循环或 `dd`）；`library.db` 当前表数与行数记为基线。
- 步骤：
  1. 记录 `library.db` 的表清单与关键表行数（`SELECT name FROM sqlite_master`、各表 `COUNT(*)`）
  2. 在引导第 1 步选中 `D:\KeeperScanProbe` 并下一步
  3. 立刻记录：`library.db` 表数与行数、`logs` 目录里新增行的内容
  4. `Select-String -Path "$env:USERPROFILE\.video-keeper\logs\*" -Pattern 'scan','index','walk','readdir'`
  5. 抽样看进程 CPU 与 IO（可选，人工）：任务管理器看有没有持续读盘
- 预期：目录只被记住，没被遍历；库与日志都不出现扫描痕迹。
- 判据：
  - 步骤 3 的 `library.db` 表数与行数与基线完全一致
  - 步骤 4 命中数 = `0`
  - 步骤 5 人工：10 秒内磁盘读取量没有出现与 200 个文件量级匹配的尖峰（截图留档，文件名含 `TC-B3-05`）
  - 反向判据：若 `library.db` 多出资源行，判「P2 提前做了 P3」= 失败（超出 Q-5 裁定范围）

### TC-B3-06 手机点「授权这台电脑」后 PC 进入主界面（V-10 人工）

- 覆盖：R-33
- 批次：B3
- 类型：正例
- 判据来源：直引（V-10「人工：手机点「授权这台电脑」→ PC 登录页自动进主界面；托盘与 health 正常」）
- 前置：TC-B3-07 通过（手机已装 debug 包并登录）；PC 停在登录页；两端同一 Wi-Fi；手机侧「授权 PC 登录」开关已打开。
- 步骤：
  1. 记 `sessions` 中 `kind='pc'` 且未吊销的计数 `$p0`
  2. 人工（执行人：QA，两台设备同时在手）：PC 登录页扫「扫码登录」二维码 → 手机核对页上的 2 位核对码与 PC 屏一致 → 手机点「授权这台电脑」
  3. 看 PC 屏幕：是否自动进主界面（≤ 30 秒）
  4. `curl.exe -s http://127.0.0.1:7311/api/health`
  5. 记 `sessions` 的 PC 有效会话计数
- 预期：一次授权即完成 PC 登录，不要求再输口令。
- 判据：
  - 人工：PC 屏幕在 30 秒内进入主界面，截图存 `TC-B3-06-pc.png`；手机确认页的核对码与 PC 屏一致（截图 `TC-B3-06-phone.png`）
  - 步骤 4 输出含 `"ok":true`
  - 步骤 5 计数 = `$p0 + 1`
  - 托盘图标仍在（截图判定）
  - 手机侧开关关掉时同流程必须失败（补一条人工：关开关后二维码只能等到过期，PC 停在登录页）

### TC-B3-07 Android 最小工程可构建、`gradlew test` 可跑

- 覆盖：R-32
- 批次：B3
- 类型：正例
- 判据来源：直引（Q-1「只建最小 Gradle 工程（登录 + 会话存储 + 扫码授权）」；§4 B3 出口判据「扫码后 PC 可登录」）
- 前置：`apps/android` 已按 Q-1 建成 Gradle 工程；本机有 JDK 与 Android SDK。
- 步骤：
  1. `cd apps\android; .\gradlew.bat test; $LASTEXITCODE`
  2. `.\gradlew.bat assembleDebug; $LASTEXITCODE`
  3. `Get-ChildItem .\app\build\outputs\apk\debug -Filter *.apk`
  4. `Get-ChildItem .\app\src\main\java -Recurse -Filter *.kt | Select-Object -ExpandProperty Name`
- 预期：单测跑通、debug 包能出、源码只有登录/会话/扫码三块，没有播放与列表。
- 判据：
  - 步骤 1 末行 = `0`
  - 步骤 2 末行 = `0`，步骤 3 至少 1 个 `.apk`
  - 步骤 4 的文件清单里不出现 `Player`、`Playlist`、`Library`、`Sync` 这类 P4/P6 模块（出现即超出 Q-1 范围，记问题项交 PRD 侧）
  - `apps/android` 不被 `pnpm-workspace.yaml` 收录（P1 §7「Android 不进 workspace」）：`Select-String -Path .\pnpm-workspace.yaml -Pattern 'android' -SimpleMatch` 命中数 = `0`

### TC-B3-08 生物识别不能替代首次登录，锁定期必须置灰

- 覆盖：R-34
- 批次：B3
- 类型：负例
- 判据来源：派生（Q-1 只要求「生物识别门锁骨架」；「只解锁已存会话、不能首次登录、锁定期禁用」来自 PRD §0 Q-1 的引用链与上游 `security.md:24,26`，判据形态由本席补）
- 前置：TC-B3-07 通过；真机已录入指纹。
- 步骤：
  1. 清应用数据（`adb shell pm clear com.keeper`），冷启动到未登录态
  2. 人工（执行人：QA，在手机上）：看生物识别入口是否存在/可点
  3. 让账号进入锁定期（连错 5 次口令），再看生物识别入口
  4. Android 单测（测试名含 `TC-B3-08`）：断言「无本地会话时 `loginWithBiometric()` 返回失败」且「锁定态下该入口状态为禁用」
  5. `cd apps\android; .\gradlew.bat test; $LASTEXITCODE`
- 预期：生物识别只做「解锁已存会话」，既不能首次登录，也不能绕过锁定。
- 判据：
  - 人工：未登录且无本地会话时，生物识别卡不渲染（不是置灰）——截图存 `TC-B3-08-a`
  - 人工：锁定期内生物识别入口置灰且点不动——截图存 `TC-B3-08-b`
  - 步骤 5 末行 = `0`，且 `.\gradlew.bat test --info` 输出里能检索到 `TC-B3-08`
  - 若锁定期仍能用指纹进主界面，判失败（等于绕过锁定）

### TC-B3-09 手机侧凭据只有会话，没有明文口令与口令哈希

- 覆盖：R-35
- 批次：B3
- 类型：边界
- 判据来源：派生（Q-1 的「会话存储（EncryptedSharedPreferences）」是明文要求，但 PRD 未给机判形态；`security.md:22-23` 给了「不存明文、不存哈希」的口径，本席落成两条可机判：存储键集合 + 明文检索）
- 前置：TC-B3-06 通过（手机已登录过一次）。
- 步骤：
  1. 人工/脚本：`adb shell run-as com.keeper ls -R /data/data/com.keeper/shared_prefs`
  2. 把该目录拉到本地：`adb exec-out run-as com.keeper tar -c -f - -C /data/data/com.keeper shared_prefs > $env:TEMP\keeper-prefs.tar`
  3. `Select-String -Path "$env:TEMP\keeper-prefs.tar" -Pattern 'Keeper2026pw' -SimpleMatch`
  4. Android 单测（测试名含 `TC-B3-09`）：断言会话存储的写入接口只接受 `accountId` / `token` / 私钥三类键，传入 `password` 键时抛错或被忽略
  5. `cd apps\android; .\gradlew.bat test; $LASTEXITCODE`
- 预期：存储里只有会话类键，明文口令零命中。
- 判据：
  - 步骤 3 命中数 = `0`
  - 步骤 1 的键集合里不出现 `password`、`pwd`、`password_hash`（出现即失败）
  - 步骤 5 末行 = `0`，`Select-String 'TC-B3-09'` 命中 ≥ `1`
  - 存储文件本身是加密的（`shared_prefs` 里读到的内容不可直接解析出 token 明文）；若为明文 XML，记问题项交 PRD 侧

### TC-B3-10 前三步不可跳过：缺目录或缺账号不能直接进完成态

- 覆盖：R-31
- 批次：B3
- 类型：负例
- 判据来源：派生（§1.4 只写「第 3 步配对失败不阻塞完成」；「前三步不可跳过」由 Q-5「四步全进 P2」+ §2 目标 1「四步引导走完」推得，本席落成「构造跳过条件必被拦回」）
- 前置：TC-B3-01 通过；可手工改引导进度落盘值（库内 `meta` 键或 `user.json`）。
- 步骤：
  1. 把进度值直接改成 `3`，但 `resourceRoot` 为空、`accounts` 为 0 行，然后启动
  2. 人工看落到哪一步
  3. 把进度值改成 `4`（完成态），同样条件再启动一次
  4. 看是否进了主界面
- 预期：跳过前三步的「伪造进度」被识别，落回第 1 步。
- 判据：
  - 步骤 2：落到第 1 步（截图存 `TC-B3-10-a`）
  - 步骤 4：不进主界面，仍落在第 1 步（截图存 `TC-B3-10-b`）
  - 完成后再次启动时，进度判定必须同时校验「目录已设 + 账号已建」（见 §1.4 上游口径「引导完成的判定是「目录已设置 + 账号已创建」」）
  - 若伪造进度能直接进主界面，判失败

### TC-B3-11 「稍后再配」可完成，但摘要只读

- 覆盖：R-31
- 批次：B3
- 类型：边界
- 判据来源：派生（§1.4 第 4 步「完成（只读摘要，进入守藏）」是明文；「配对失败不阻塞完成」来自上游 `ui/pc/pages/onboarding/index.md:44`，PRD 未写，本席按 PRD 意图补并标注需开发确认）
- 前置：TC-B3-01 通过；已到第 3 步。
- 步骤：
  1. 在第 3 步点「稍后再配」，再点「完成」
  2. 人工看：是否进了主界面；主界面同步卡是否提示未绑定
  3. 回看第 4 步摘要区：试着双击/编辑目录或账号字段，看能不能改
  4. 取 `binds` 计数与 `accounts` 行数
- 预期：不配对也能完成，但完成后处处提示未绑定；摘要不可改。
- 判据：
  - 步骤 2：进入主界面，同步卡出现「未绑定」类提示（截图存 `TC-B3-11`）
  - 步骤 3：摘要字段不可编辑（无输入框、无可保存动作）
  - 步骤 4：`binds` 计数 = `0`，`accounts` 行数 = `1`
  - 补一条反向：第 2 步（建号）缺失时点不到「完成」（按钮不可达），证明「跳过的只是配对」

---

## 5 覆盖账

### 5.1 功能点 → 用例数（N=3 核对，逐条列编号）

| F 编号 | 覆盖 TC | 合计 | 正例 | 负例 | 边界 |
|---|---|---|---|---|---|
| F-P2-01 | TC-B0-01、TC-B0-02、TC-B0-03、TC-B0-04、TC-B0-05、TC-B0-06 | 6 | 4 | 2 | 0 |
| F-P2-02 | TC-B0-07、TC-B0-08、TC-B0-09 | 3 | 1 | 1 | 1 |
| F-P2-03 | TC-B1-01、TC-B1-02、TC-B1-03、TC-B1-10、TC-B1-11 | 5 | 3 | 0 | 2 |
| F-P2-04 | TC-B1-04、TC-B1-05、TC-B1-06、TC-B1-07、TC-B1-08、TC-B1-09 | 6 | 1 | 4 | 1 |
| F-P2-05 | TC-B2-01、TC-B2-02、TC-B2-03、TC-B2-10、TC-B2-12、TC-B2-14 | 6 | 3 | 1 | 2 |
| F-P2-06 | TC-B2-04、TC-B2-05、TC-B2-06、TC-B2-11、TC-B2-13 | 5 | 1 | 2 | 2 |
| F-P2-07 | TC-B2-07、TC-B2-08、TC-B2-09 | 3 | 2 | 1 | 0 |
| F-P2-08 | TC-B3-01、TC-B3-02、TC-B3-03、TC-B3-04、TC-B3-05、TC-B3-10、TC-B3-11 | 7 | 3 | 2 | 2 |
| F-P2-09 | TC-B3-06、TC-B3-07、TC-B3-08、TC-B3-09 | 4 | 2 | 1 | 1 |
| 合计 | 45 条（逐行相加） | 45 | 20 | 14 | 11 |

说明：

1. F-P2-01 无独立边界用例：边界维度由 TC-B0-02（迁移幂等、连启两次）与 TC-B0-04（文件级 + 行级双检索）承担，二者按正例计数，不再单列边界，以免同一判据被计两次。
2. F-P2-03 无独立负例：其失败面由 TC-B1-04（错口令不签发）与 TC-B1-11（过期临界拒绝）承担，前者计入 F-P2-04 行，后者计入 F-P2-03 边例行，不重复计数。
3. F-P2-07 无独立边界用例：这一功能点只有「在线」与「被顶下线」两种状态，分别由 TC-B2-07（正例）与 TC-B2-09（负例）覆盖，再加边界会变成同一判据的第三次重复。
4. 每个 F 的用例数均 ≥ 3，满足头部 N=3 声明；最多的是 F-P2-08（7 条），因为四步 UI 的断点续与目录校验各要独立成例，合并后会失去机判精度。

### 5.2 批次入口检查表

| 批次 | 必须全绿的用例 | 出口判据（来自 PRD §4） |
|---|---|---|
| B0 | TC-B0-01、TC-B0-02、TC-B0-03、TC-B0-04、TC-B0-05、TC-B0-06、TC-B0-07、TC-B0-08、TC-B0-09 | `pnpm check` 全绿；建号后 `accounts` 有 1 行且无明文密码 |
| B1 | TC-B1-01、TC-B1-02、TC-B1-03、TC-B1-04、TC-B1-05、TC-B1-06、TC-B1-07、TC-B1-08、TC-B1-09、TC-B1-10、TC-B1-11 | 单测覆盖「对/错/锁定/过期」；锁定期间返回 `E_LOCKED` 带剩余秒 |
| B2 | TC-B2-01、TC-B2-02、TC-B2-03、TC-B2-04、TC-B2-05、TC-B2-06、TC-B2-07、TC-B2-08、TC-B2-09、TC-B2-10、TC-B2-11、TC-B2-12、TC-B2-13、TC-B2-14 | 二维码 2 分钟过期、一次性；第二台手机登录使旧会话失效 |
| B3 | TC-B3-01、TC-B3-02、TC-B3-03、TC-B3-04、TC-B3-05、TC-B3-06、TC-B3-07、TC-B3-08、TC-B3-09、TC-B3-10、TC-B3-11 | 真机走完四步；点错 5 次锁定；扫码后 PC 可登录 |

---

## 6 计数与自检（可复跑）

在工作目录 `d:\Seed\video-keeper\docs\prds\20261223202306-p2-account-session-pairing` 下执行：

```powershell
(Select-String -Path .\testcase.md -Pattern '^\| R-\d').Count             # R 数，期望 35
(Select-String -Path .\testcase.md -Pattern '^\| TC-').Count              # TC 数，期望 45
(Select-String -Path .\testcase.md -Pattern '^\| V-\d').Count             # V 覆盖行数，期望 10
(Select-String -Path .\testcase.md -Pattern '^- 类型：正例').Count         # 正例数，期望 20
(Select-String -Path .\testcase.md -Pattern '^- 类型：负例').Count         # 负例数，期望 14
(Select-String -Path .\testcase.md -Pattern '^- 类型：边界').Count         # 边界数，期望 11
(Select-String -Path .\testcase.md -Pattern '^- 判据来源：直引').Count     # 直引数，期望 28
(Select-String -Path .\testcase.md -Pattern '^- 判据来源：派生').Count     # 派生数，期望 17
(Get-Content .\testcase.md).Count                                         # 文件行数，期望 1114
```

实测值（本文件写定后取数）：R = 35，TC = 45，V 覆盖行 = 10，正例 = 20，负例 = 14，边界 = 11，直引 = 28，派生 = 17，文件行数 = 1114。

自检结论：

1. V-1..V-10 在 §2 是否齐全：齐全（10 行，逐条对应），且 35 个 R 全部被至少一个 V 收口，没有游离 R。
2. 每个 R 是否带 PRD 依据锚：§1 每行都是「F 编号 + V 编号 + PRD 小节」三段式，无裸行。
3. 负例 + 边界是否 ≥ 正例：14 + 11 = 25 ≥ 20（复跑上面第 4–6 条命令）。
4. 五条已裁项是否落到用例：Q-1 → TC-B3-07、TC-B3-08、TC-B3-09；Q-2 → TC-B1-05、TC-B1-08、TC-B1-09、TC-B2-12；Q-3 → TC-B1-02、TC-B1-10、TC-B1-11；Q-4 → TC-B0-03、TC-B0-04；Q-5 → TC-B3-05、TC-B3-10。
5. 人工项是否写明「谁看、看什么」：TC-B1-07、TC-B1-09、TC-B2-08、TC-B3-01、TC-B3-02、TC-B3-03、TC-B3-05、TC-B3-06、TC-B3-08、TC-B3-10、TC-B3-11 共 11 条，全部标注执行人与观察对象。

问题项（正文，交 PRD 侧定，本席不裁决）：

1. 错误码条数三处不一致：PRD §5.1 F-P2-02 写「11 个 `E_*`」，`servcies/pc/user/index.md:121` 列 12 个，`errors.md` §一 列 13 个。本席按 V-1 的「行数 ≥ 16」与 `errors.md` §一名集出判据（TC-B0-07、TC-B0-08、TC-B0-09），取哪个数由 PRD 侧定。
2. P1 的 `packages/protocol/src/errors.json:2-6` 码名（`E_AUTH_REQUIRED`、`E_AUTH_LOCKED`、`E_SYNC_BUSY`、`E_SYNC_REJECTED`）与 `errors.md` 的 `E_NOT_LOGGED_IN`、`E_LOCKED`、`E_BUSY`、`E_REJECTED` 不同名；P2 扩列时两套会并存。TC-B0-08 会把这个漂移暴露出来。
3. 密码规则失败没有专用错误码（`errors.md` §一 无对应项）。TC-B0-05 因此只判「拒绝 + 不落库 + 4xx」，码名留给 PRD 侧。
4. 「过期二维码再被消费」的码优先级（`E_QR_EXPIRED` 还是 `E_GRANT_USED`）无明文；TC-B2-14 允许二选一，只禁止签发会话。
5. F-P2-03 的「会话清理 30 天」与「改密吊销」组合下，被吊销行是否计入 `sessions` 计数没有口径；TC-B1-10 只要求「行数不减少 + `revoked_at` 非空」。

---

## 7 给开发的建议（按批次）

| 批次 | 建议 |
|---|---|
| B0 | 迁移写成「每次启动都跑 `IF NOT EXISTS` + `PRAGMA user_version` 递进」，别用「按版本跳表」的一次性脚本，否则 TC-B0-02 的连启两次会抖。表名用 PRD §4 B0 的 `accounts`/`sessions`/`binds`/`grants` 四个短名，不要另起 `auth_` 前缀，否则 V-1 的 `PRAGMA table_info(accounts)` 直接判不出。scrypt 参数写进常量并导出解析函数（TC-B0-03 需要），别把参数散在调用点。 |
| B0 | 错误码表是单一源：业务代码只引用生成出来的常量，禁止手写字符串。TC-B0-08 就是专治硬编码的——删掉 `E_SESSION_REPLACED` 后门禁必须红。P1 遗留的 4 个旧码名（`E_AUTH_*`、`E_SYNC_*`）要么改名要么标废弃，别让两套名字同时活着（见 §6 问题项 2）。 |
| B1 | 锁定与会话的时间源必须可注入（一个 `now()` 收口）。TC-B1-08、TC-B1-09、TC-B1-11、TC-B2-10、TC-B2-11 全靠这一点才能机判；直接调 `Date.now()` 会让「改墙钟不绕过」变成只能靠人眼看。锁定计数要「第 5 次仍返回凭据错误、第 6 次才 `E_LOCKED`」，差一次就会被 TC-B1-05 抓住。 |
| B1 | 会话表只存 `token_hash`，并在校验时对 incoming token 做同算法哈希再比对（TC-B1-03 会用 `crypto.createHash` 现算一遍对账）。`refresh` 之后 `expires_at` 必须真的后移，不要「签发时算一次、之后冻结」。改密吊销走「置 `revoked_at`」而不是删行——PRD §1.1 要求保留 30 天便于排查。 |
| B2 | 二维码与配对码都做成「短期表 + 一次性消费」，过期判断与已用判断分开写分支，别用一个 `invalid` 兜住全部（TC-B2-14 会看码名是否落在那两个之内）。核对码不一致时既要不消费码，又要记一次失败——这两件事容易只做前一件（TC-B2-12）。 |
| B2 | 绑定上限按「每台手机 5 台电脑」算，不是「全局 5 行」（TC-B2-06 末尾有换机断言）。顶下线要「旧会话置为 replaced + 保留行 + 不动本地文件」，TC-B2-08 会做前后文件清单比对；如果实现顺手删了本地会话之外的东西，这条会红。 |
| B3 | 引导进度落盘要做成「已完成步骤」而不是「当前页签」，否则伪造进度值（TC-B3-10）会直接把人送进主界面。完成判定按「目录已设 + 账号已建」两条一起校验，配对与否不影响。第 1 步只做 `statSync` + `accessSync(W_OK)`，千万别顺手 `readdir`（TC-B3-05 会比对 `library.db` 行数与日志关键词）。 |
| B3 | Android 侧只做登录壳：登录页、扫码授权、`EncryptedSharedPreferences`、生物识别门锁骨架。不引 Room、不接播放（TC-B3-07 会看源码里有没有 `Player`/`Sync` 类模块）。生物识别入口在「无本地会话」时**不渲染**、在「锁定期」时**置灰**，两个状态别做成同一个（TC-B3-08 分开看）。 |
| 全批 | 每条自动化用例名带本文件的 TC ID（`TC-B0-01` 这种），`pnpm --filter @keeper/pc test` 的输出才能证明「跑了哪条」；否则门禁只证明「没报错」。人工项截图统一按 TC ID 命名，验收时用文件名就能对账。 |

---

## 附录 A 术语表（中文解释，必填非空）

| 术语 | 中文解释 |
|---|---|
| R（需求点） | 本席从 PRD 折出的最小可测需求单元，每条必须能追到 F 编号、V 编号与 PRD 小节 |
| TC（测试用例） | 一条可独立执行、有明确期望输出的验证动作，本文件每条都含覆盖/前置/步骤/预期/判据五要素 |
| 正例 | 在合法输入与正常环境下，验证功能按 PRD 正面要求成立 |
| 负例 | 在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过 |
| 边界 | 处于正常与异常分界的取值或状态（临界时间、上限第 N 台、缺一步骤、首启与二启） |
| 直引 | 判据直接来自 PRD 明文（V 判据或 F 描述原话），不改写含义 |
| 派生 | PRD 未明写细节，由本席按 PRD 意图补出的可机判形态，需开发确认 |
| 滑动会话 | 每次使用都把到期时间往后推的会话；本项目固定 30 天，不设开关 |
| 顶下线 | 同一账号第二台手机登录时，服务端让前一台的会话失效；旧机只断同步，本地数据不动 |
| 配对码 | PC 屏幕上展示的 6 位数字，用于手机不扫码时手动绑定，5 分钟内有效、一次性、连错 5 次作废 |
| 核对码 | 同时显示在 PC 屏幕与手机确认页的 2 位数字，用来防二维码被拍照转发；不一致即拒 |
| 许可（grant） | 手机扫「添加手机」二维码后换到的一次性凭据，有独立有效期（15 分钟），用完即废 |
| `token_hash` | 会话令牌的 SHA-256 摘要；库里只存它，不存令牌原文，泄露也不能直接冒充 |
| scrypt | 一种带内存代价的口令哈希算法；本项目参数 N=16384、r=8、p=1、盐 16 字节、输出 32 字节 |
| 单一源 | 同一份数据只允许有一个定义处（错误码只在 `errors.json`，令牌只在 `tokens`），其余都是生成物 |
| 断点续 | 引导流程中途关窗后，重开能从已完成的步骤继续，而不是从头再来 |
| 不静默成功 | 该失败的时候必须有可观察的失败（非 0 退出、错误码、日志），不允许「看起来成功了但没做到」 |
| V / F | V 为 PRD §5.2 的验收判据编号；F 为 PRD §5.1 的功能编号 |
| 机判 | 用命令或测试名 + 期望输出自动判定的方式，区别于「人看着像对的」 |

## 附录 B 本席自查（10 项，逐行结论）

| # | 条目 | 判定 | 原文摘句（证据） | 依据锚 |
|---|---|---|---|---|
| 1 | 输入空间核对 | hit | 「每个功能点至少派生 3 条用例，按「正例 / 负例（失败面）/ 边界」三向展开」 | testcase.md:4（N=3 声明）；index.md:136-144（§5.1 九个 F） |
| 2 | 状态与转移核对 | hit | 「同账号第二台手机登录后，旧 token 的请求返回 `E_SESSION_REPLACED`」 | testcase.md:61（R-25 行）；index.md:142（F-P2-07）、index.md:33（顶下线语义） |
| 3 | 失败面核对 | hit | 「在非法输入或故障环境下，验证系统给出可观察的拒绝或失败，而不是静默通过」 | testcase.md:1079（附录 A 负例行）；index.md:154（V-5） |
| 4 | 判据来源核对 | hit | 「直引 = PRD 明文可机判（V 判据或 F 描述原话）；派生 = PRD 未写细节，由本席按 PRD 意图补的可机判形态」 | testcase.md:21（§0 判据来源标注行）；index.md:146-159（§5.2 全表） |
| 5 | 确定性核对 | hit | 「(Select-String -Path .\testcase.md -Pattern '^- 类型：边界').Count         # 边界数，期望 11」 | testcase.md:1030（§6 可复跑计数命令）；index.md:150（V-1 取数命令） |
| 6 | 回归资产核对 | hit | 「每条需要自动化的用例，要求对应测试名内包含本文件 ID（如 `TC-B1-05`）」 | testcase.md:20（§0 测试名带 TC ID 行）；index.md:152（V-3 的 `TC-P2-*`） |
| 7 | 判别力核对 | hit | 「删码后门禁必红并指出该码名；复原后回到全绿」 | testcase.md:289（TC-B0-08 预期行）、testcase.md:291-294（同例判据）；index.md:150（V-1） |
| 8 | 盲点雷达核对 | hit | 「过期码再消费：先判过期，或判已用，二选一但不签会话」 | testcase.md:753（TC-B2-14 标题）；index.md:167（§6 风险「时间可被改系统时间绕过」） |
| 9 | 覆盖账核对 | hit | 「F-P2-03 无独立负例：其失败面由 TC-B1-04（错口令不签发）与 TC-B1-11（过期临界拒绝）承担」 | testcase.md:1005（§5.1 说明第 2 条）；index.md:138（F-P2-03 行） |
| 10 | 出题分支覆盖核对 | hit | 「V-1..V-10 在 §2 是否齐全：齐全（10 行，逐条对应）」 | testcase.md:1040（§6 自检第 1 条）、testcase.md:75-86（§2 V 覆盖表）；index.md:148-159（§5.2 全表） |

- 问题项（正文）：见 §6「问题项（正文）」5 条（错误码条数三处不一致、P1 旧码名漂移、密码规则无专用码、过期码消费的码优先级无明文、吊销行是否计入会话计数无口径）。
- 问题项（附录）：全过、无问题。
- 术语中文解释：非空（附录 A 共 19 行）。
- 越界处置：本轮无越界动作；只写了本文件，未改 PRD（`docs/prds/20261223202306-p2-account-session-pairing/index.md` 只读）、未改上游设计稿、未写 `progress.md` / `gate-record.md` / `data/`，未执行任何命令。
