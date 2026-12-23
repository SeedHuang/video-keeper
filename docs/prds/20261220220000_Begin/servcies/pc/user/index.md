# 用户服务 · PC 端

PC 端是**账号主**：注册、密码、会话、二维码、设备授权都在这里发生。Android 端只登录、不注册。

两端独立设计：本文只写 PC 侧；手机侧的登录、生物识别、扫码授权见 [Android 端](../../android/user/index.md)，对端只按本文第七节的契约对接，不复制正文。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 账号注册、密码哈希、改密、删号 | 不做同步任务、不传文件 |
| PC 登录会话、扫码登录校验 | 不做手机生物识别 |
| 生成两类二维码（添加手机 / 扫码登录） | 不判断「哪台手机该收哪些文件」 |
| 设备授权、绑定清单、解绑、暂停 | 不合并元数据、不产生分片 |
| 对外提供「准你同步」的会话校验 | 不渲染任何 UI 组件 |

## 二、账号与注册

| 项 | 约定 |
|---|---|
| 角色 | 唯一 `admin`；不做权限分级 |
| 账号 | 用户名 + 密码 + `accountId`，全系统唯一 |
| 注册 | **只能在 PC**；用户名、密码、确认密码 |
| 密码规则 | ≥ 8 位、含字母与数字、不得与用户名相同 |
| 存储 | scrypt / PBKDF2 + 随机盐；不存明文、不下发手机 |
| 改密 | 需当前密码；成功后吊销除当前外的全部会话 |
| 找回 | 只能在一台已登录且已通过密码验证的 PC 上重置；无邮箱 / 短信找回 |
| 删号 | confirm 危险；删账号与绑定，手机侧本地文件不动 |

### 2.1 注册与首次登录流程

手机没有注册入口，首个账号只能在 PC 建；建完由手机扫码 + 密码完成首次登录：

```mermaid
flowchart TD
    A["启动"] --> B{"本地已有账号"}
    B -->|无| C["注册：用户名 + 密码 + 确认（唯一 admin）"]
    C --> C1["scrypt / PBKDF2 + 随机盐入库"]
    C1 --> D["生成「添加手机」二维码：2 分钟、一次性、2 位核对码"]
    D --> E["手机扫码 → POST /auth/grant 换许可：15 分钟、绑 deviceId"]
    E --> F["手机 POST /auth/login：用户名 + 密码 + 许可"]
    F --> G{"密码 / 许可校验"}
    G -->|否| G1["E_BAD_CREDENTIAL / E_LOCKED / E_GRANT_EXPIRED / E_GRANT_USED"]
    G -->|是| H["签发手机会话 token，30 天滑动"]
    B -->|有| I["登录页：密码登录 / 扫码登录"]
```

## 三、会话

| 项 | 约定 |
|---|---|
| 有效期 | 30 天滑动续期 |
| PC 并发 | 多台 PC 各自独立会话，可同时在线 |
| 手机会话 | **全账号同一时刻只允许一台手机在线**：另一台手机登录时，由 PC 端吊销前一台的会话 |
| 顶下线 | 旧手机收到 `E_SESSION_REPLACED`，提示「账号已在另一台手机登录」；本地文件与记录保留，只断同步 |
| 失效 | 改密 / 删号 / 手动下线 / 被顶下线即失效 |
| 高危再验证 | 改密、解绑、重置、删号必须重新输入密码 |

## 四、二维码

| 类型 | 用途 | 内容 | 有效 |
|---|---|---|---|
| 添加手机 | 让手机获得首次登录许可 | `accountId` 前缀 + `nonce` + 2 位核对码 | 2 分钟、一次性 |
| 扫码登录 | 让已登录手机授权本 PC 登录 | 账号名 + `nonce` + PC 名称 + 2 位核对码 | 2 分钟、一次性 |
| 配对码 | 手机不扫码时手动绑定 | 6 位数字，PC 屏幕展示 | 5 分钟、一次性，连续输错 5 次作废 |

- 二维码只证明「这台 PC 允许尝试」，**不携带密码、不携带 token**。
- 核对码同时显示在 PC 屏幕，手机确认页需一致，防二维码被拍照转发。
- 一个二维码只能被消费一次；过期不自动刷新，需用户点「重新生成」。
- 「添加手机」二维码一张两用：手机未登录时走首次登录，已登录时走新增绑定，PC 不区分。
- 扫码登录受手机侧开关约束：配置里「授权 PC 登录」默认关闭，关着时手机不会回调，PC 只能等二维码过期。

## 五、设备授权（绑定）

| 项 | 约定 |
|---|---|
| 绑定前置 | 手机已登录同一账号、配对码有效（5 分钟）或「添加手机」二维码未用、手机未被其它账号占用 |
| 绑定上限 | 一台手机最多 5 台电脑 |
| 绑定记录 | 电脑存手机 `deviceId` + 名称 + 公钥 + 最后在线；手机存电脑清单 |
| 解绑 | 双端生效；手机侧保留本地文件与记录 |
| 暂停 | 逐台暂停同步，绑定保留 |
| 失联 | 手机长期离线只标「失联」，不自动解绑 |

## 六、扫码登录校验

手机扫码并完成本机验证后，回调本服务，按序校验：

1. `nonce` 未用过且在有效期内；
2. 二维码所属 `accountId` 与当前账号一致；
3. 手机会话有效且已绑定本机；
4. 手机确认的 2 位核对码一致；
5. 签发 PC 会话（与密码登录同权限，高危操作仍需密码）。

### 6.1 扫码登录校验流程

```mermaid
flowchart TD
    A["手机确认授权 → POST /pc-login/authorize"] --> B{"nonce 未用过且在 2 分钟内"}
    B -->|否| X1["拒绝 E_QR_EXPIRED / E_GRANT_USED"]
    B -->|是| C{"二维码 accountId 与当前账号一致"}
    C -->|否| X2["拒绝 E_ACCOUNT_MISMATCH，记一次失败"]
    C -->|是| D{"手机会话有效且已绑定本机"}
    D -->|否| X3["拒绝 E_TOKEN_EXPIRED / E_NOT_BOUND"]
    D -->|是| E{"2 位核对码一致"}
    E -->|否| X4["拒绝，记一次失败，防拍照转发"]
    E -->|是| F["签发 PC 会话，与密码登录同权限"]
```

## 七、对外契约（给手机端）

| 接口 | 方向 | 说明 |
|---|---|---|
| `POST /auth/grant` | 手机 → PC | 扫码换一次性登录许可（15 分钟、绑 `deviceId`） |
| `POST /auth/login` | 手机 → PC | 用户名 + 密码 + 许可 → 会话 token |
| `POST /auth/refresh` | 手机 → PC | 续期；失效返回 `E_TOKEN_EXPIRED` |
| `POST /devices/bind` | 手机 → PC | 配对码 + `deviceId` + 公钥 → 绑定 |
| `POST /devices/unbind` | 双向 | 解绑 |
| `GET /devices` | PC UI | 已绑定手机清单 |
| `POST /pc-login/authorize` | 手机 → PC | 手机确认授权 PC 登录 |

错误码：`E_BAD_CREDENTIAL`、`E_LOCKED`、`E_GRANT_EXPIRED`、`E_GRANT_USED`、`E_QR_EXPIRED`、`E_ACCOUNT_MISMATCH`、`E_DEVICE_LIMIT`、`E_TOKEN_EXPIRED`、`E_SESSION_REPLACED`、`E_NOT_BOUND`、`E_NOT_SAME_NETWORK`、`E_VERSION_MISMATCH`。

- `E_SESSION_REPLACED`：同账号第二台手机登录时，由 PC 下发或在下一次请求返回，旧手机只断同步、不删数据。
- 准入类 `E_NOT_BOUND` / `E_NOT_SAME_NETWORK` / `E_VERSION_MISMATCH` 供 PC 同步服务的 offer 预检使用；`E_NOT_LOGGED_IN`（本机未登录）只由手机侧 `verifySession` 产生，PC 侧不返回；`E_ACCOUNT_MISMATCH` 两端都可能返回。

## 八、数据与安全

- 账号、绑定、会话落 PC 本地库；不写进 `resource`，不参与同步。
- 密码哈希与盐单独存，日志只记用户名与错误码。
- 达到 `maxLoginAttempts`（默认 5）后锁 `lockoutMinutes`（默认 5）分钟；锁定期密码与扫码登录都拒绝；失败计数按 `scope=account` 计，网络维度另计。
- 配对码、`nonce` 落短期表，用后即删；防重放校验时间戳 30 秒窗口。

## 九、表结构（SQLite）

库文件：`%USERPROFILE%\.video-keeper\user.db`。只存哈希、公钥与会话摘要，不含可复用凭据；因此文件本身不加密，边界见 [security.md](../../../security.md)。

```sql
-- 账号：全系统唯一 admin
CREATE TABLE auth_account (
  id            TEXT PRIMARY KEY,              -- accountId
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,                 -- scrypt / PBKDF2 编码串（算法 + 盐 + 迭代）
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

-- 会话：PC 与手机分开记，token 只存哈希
CREATE TABLE auth_session (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL,
  device_id    TEXT,                           -- 手机会话必填；PC 本机会话为 NULL
  kind         TEXT NOT NULL,                  -- pc | phone
  token_hash   TEXT NOT NULL,                  -- SHA-256，不存原文
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,               -- 30 天滑动
  revoked_at   INTEGER                         -- 非空即失效
);
CREATE INDEX idx_session_account ON auth_session(account_id, kind, revoked_at);

-- 绑定：一台手机可以绑多台电脑，本表按手机 deviceId 一行
CREATE TABLE bound_device (
  device_id    TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL,
  name         TEXT NOT NULL,                  -- 手机名，配对时写入
  public_key   TEXT NOT NULL,                  -- 设备公钥，请求签名校验用
  suspended    INTEGER NOT NULL DEFAULT 0,     -- 1 = 暂停同步，绑定保留
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER
);
CREATE INDEX idx_bound_account ON bound_device(account_id, last_seen_at DESC);

-- 一次性许可：添加手机 / 扫码登录 / 配对码
CREATE TABLE auth_grant (
  nonce        TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL,
  kind         TEXT NOT NULL,                  -- addPhone | pcLogin | pairCode
  device_id    TEXT,
  check_code   TEXT,                           -- 2 位核对码；pairCode 为空
  pair_code    TEXT,                           -- 6 位配对码；其余为空
  expires_at   INTEGER NOT NULL,
  used_at      INTEGER,
  created_at   INTEGER NOT NULL
);

-- 失败计数：按账号或来源分别计
CREATE TABLE auth_attempt (
  scope          TEXT NOT NULL,               -- account | network
  key            TEXT NOT NULL,               -- accountId 或 ip:port
  failures       INTEGER NOT NULL DEFAULT 0,
  locked_until   INTEGER,
  last_failed_at INTEGER,
  PRIMARY KEY (scope, key)
);

-- 元信息：schema 版本、上次清理时间
CREATE TABLE auth_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

### 9.1 表关系

```mermaid
erDiagram
    auth_account ||--o{ auth_session : "account_id"
    auth_account ||--o{ bound_device : "account_id"
    auth_account ||--o{ auth_grant : "account_id"
    auth_attempt {
        TEXT scope PK
        TEXT key PK
        INTEGER failures
    }
    auth_meta {
        TEXT key PK
        TEXT value
    }
```

- **会话只存哈希**：`token_hash` 泄露不能直接冒充；校验时对 incoming token 做同样哈希后比对。
- **绑定与登录分开**：`bound_device` 只决定「哪些电脑能同步」；登出或暂停不删绑定。
- **许可一次性**：`used_at` 非空即作废；过期或已用都拒绝，不刷新。
- **失败计数不随会话清除**：改密或登录成功后会重置对应 `scope + key` 的 `failures`，但不删表。
- **删号**：删 `auth_account` 后级联清 `auth_session` / `bound_device` / `auth_grant`；`resource` 文件不动。

### 9.2 清理

| 数据 | 保留 |
|---|---|
| 已过期或被吊销的会话 | 30 天，便于排查「为什么被登出」 |
| 已用 / 过期的许可 | 24 小时 |
| 失败计数 | 30 天无失败后清零 |
| 元信息 | 永久 |

## 十、异常

| 场景 | 处理 |
|---|---|
| 重复注册 | 拒绝并提示「账号已存在」，不覆盖 |
| 手机绑满 5 台 | 返回 `E_DEVICE_LIMIT`，要求先解绑 |
| 二维码被拍照转发 | 手机侧核对码不一致即拒绝；PC 记录一次失败 |
| 手机未登录来绑定 | 拒绝，提示先登录 |
| 账号被删但手机仍在线 | 手机下次 `refresh` 失败，转 `revoked` |
| 同账号第二台手机登录 | 吊销前一台手机会话，返回新会话；旧手机收到 `E_SESSION_REPLACED`，只断同步不删数据 |
| 密码泄露 | 改密即吊销全部会话；可在设备列表下线手机 |

## 十一、与其它文档

| 文档 | 关系 |
|---|---|
| [Android 端用户服务](../../android/user/index.md) | 对端：登录、生物识别、扫码授权；只按第七节契约对接 |
| [PC 端同步服务](../sync/index.md) | 只消费本服务的会话校验结果，不读账号表 |
| [同步中心](../../../ui/android/pages/syncCenter/index.md) | 展示层；不参与账号逻辑 |
