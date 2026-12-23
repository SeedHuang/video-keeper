# 用户服务 · Android 端

手机侧只做**身份与准入**：登录、生物识别、扫码授权、设备绑定清单，以及给同步服务一个「放行 / 拒绝」的结论。

两端独立设计：本文只写手机侧；注册、密码、二维码签发在 [PC 端](../../pc/user/index.md)，对端只按本文第七节的契约对接。

## 一、职责与边界

| 负责 | 不做 |
|---|---|
| 密码 / 指纹 / 面容登录、会话保持 | 不注册账号、不改密码、不删号 |
| 扫 PC 二维码换登录许可 | 不生成二维码给 PC 扫「添加手机」 |
| 给 PC 扫码登录做本机确认 | 不做同步任务、不传文件 |
| 设备绑定清单、暂停、解绑 | 不合并元数据、不判断分片版本 |
| 向同步服务提供 `verifySession` 结论 | 不写 `sync_task` / 基线 / 断点 |

- 通过门锁后，未登录也可本地使用：本地播放、搜索、记录都在，只是不能同步。
- 登录 ≠ 绑定：先登录才能添加电脑；未登录时「添加电脑」置灰。

## 二、登录方式

| 方式 | 条件 | 结果 |
|---|---|---|
| 密码 | 始终可用 | 登录并落会话 |
| 指纹 | 已启用且有可用指纹 | 解锁本地会话 |
| 面容 | 已启用且设备支持 | 解锁本地会话 |

- **首次登录必须走 PC 扫码许可 + 账号密码**：手机没有注册入口，也不能无 PC 完成首次登录。
- 生物识别只解锁已保存的会话，不能用于首次登录、不能替代 PC 扫码。
- 生物识别失败 3 次回退密码；设备锁定 / 未录入时直接给密码。
- 密码连续错误达到 `maxLoginAttempts`（默认 5）后锁 `lockoutMinutes`（默认 5 分钟）；账号级锁定以 PC 返回的 `E_LOCKED` 为准；**锁定期禁用生物识别**，否则等于绕过锁定。

## 三、扫码（两个方向）

| 场景 | 手机做什么 | 校验 |
|---|---|---|
| 首次登录 / 新增手机 | 扫 PC「添加手机」二维码，换一次性许可（15 分钟、绑 `deviceId`），再输用户名密码 | 许可 + 密码双因素 |
| 授权 PC 登录 | 扫 PC 登录二维码，核对账号一致，做一次本机验证，确认页显示 PC 名称 / IP / 2 位核对码 | 账号 + 本机验证 + 核对码 |

- 「授权 PC 登录」默认**关闭**，需在配置管理 → 安全里显式开启；可随时关回。
- 手机锁屏时不能自动确认：必须解锁并完成一次生物识别或密码。
- 一个二维码只能授权一次；账号不符直接拒绝并提示「此电脑属于其它账号」。

### 3.1 登录与授权流程

首次登录（新手机没有会话）：

```mermaid
flowchart TD
    A["新手机首次进入"] --> B{"本机有会话"}
    B -->|有| C["生物识别或密码解锁本地会话"]
    C --> C1["进入已登录"]
    B -->|无| D["扫 PC「添加手机」二维码"]
    D --> E{"二维码 2 分钟内且未用过"}
    E -->|否| E1["alert 二维码过期 / 许可已失效，PC 重新生成"]
    E -->|是| F["POST /auth/grant 换许可：15 分钟、绑 deviceId"]
    F --> G["输入用户名 + 密码"]
    G --> H{"校验通过"}
    H -->|否| H1["alert 原因；达到 maxLoginAttempts 锁 lockoutMinutes（默认 5 次 / 5 分钟）"]
    H -->|是| I["POST /auth/login 落会话，30 天滑动"]
```

授权 PC 扫码登录：

```mermaid
flowchart TD
    A["已登录，扫 PC 登录二维码"] --> B{"配置里授权开关已开"}
    B -->|否| B1["拒绝并提示已在配置管理关闭"]
    B -->|是| C["核对账号一致 + 2 位核对码"]
    C -->|不符| C1["拒绝，提示此电脑属于其它账号"]
    C -->|一致| D["本机验证：解锁 + 生物识别或密码"]
    D --> E{"验证通过"}
    E -->|否| E1["取消，不回调 PC"]
    E -->|是| F["POST /pc-login/authorize → PC 校验并签发 PC 会话"]
```

## 四、会话与凭据

| 项 | 约定 |
|---|---|
| 存储 | `accountId` / `token` / 私钥放 EncryptedSharedPreferences；生物识别密钥在 Keystore |
| 有效期 | 30 天滑动续期；改密后其它设备失效，本机需重新验证 |
| 多会话 | **全账号只允许一台手机在线**；另一台手机登录时本机被顶下线 |
| 被顶下线 | 收到 `E_SESSION_REPLACED`：清会话、提示「账号已在另一台手机登录」，保留本地媒体与记录，绑定保留但不可同步 |
| 登出 | 清本地会话；绑定保留但不可同步，需重新登录 |

- 绑定时生成密钥对：私钥只在本机（EncryptedSharedPreferences），公钥随 `POST /devices/bind` 上报，之后的请求带签名。

## 五、设备绑定

| 项 | 约定 |
|---|---|
| 添加入口 | 配置管理 → 已绑定电脑 → 添加电脑（需已登录） |
| 绑定方式 | 输入 PC 配对码（6 位、5 分钟、一次性），或扫 PC「添加手机」二维码（已登录时直接绑定） |
| 上限 | 5 台；达到上限提示先解绑 |
| 列表 | 名称、最后在线、状态（在线 / 失联 / 暂停），不设主从 |
| 暂停 / 恢复 | 逐台暂停同步，绑定保留 |
| 解绑 | 双端生效；本地文件与播放记录不删 |

- 绑定只决定「哪些电脑能同步」，不决定「谁的元数据更新」——版本比较在同步服务里做。

## 六、准入校验（供同步服务调用）

同步任务开始前调用一次，按序返回 `Grant` 或 `Denial`：

| 序 | 校验 | 拒绝理由 |
|---|---|---|
| 1 | 本机有有效会话 | `E_NOT_LOGGED_IN` |
| 2 | 该电脑已绑定且未暂停 | `E_NOT_BOUND` |
| 3 | 双方 `accountId` 一致 | `E_ACCOUNT_MISMATCH` |
| 4 | 同一 Wi-Fi 可见 | `E_NOT_SAME_NETWORK` |
| 5 | `token` 有效（必要时续期一次） | `E_TOKEN_EXPIRED` |
| 6 | 协议与配置版本兼容 | `E_VERSION_MISMATCH` |

- 结果写进本次任务上下文；断网恢复只重校验第 4 项。
- 拒绝必须说明缺哪一项，不能只给「同步失败」。

### 6.1 准入判定流程

```mermaid
flowchart TD
    A["同步任务开始"] --> B{"1 本机有有效会话"}
    B -->|否| X1["Denial E_NOT_LOGGED_IN"]
    B -->|是| C{"2 该电脑已绑定且未暂停"}
    C -->|否| X2["Denial E_NOT_BOUND"]
    C -->|是| D{"3 双方 accountId 一致"}
    D -->|否| X3["Denial E_ACCOUNT_MISMATCH"]
    D -->|是| E{"4 同一 Wi-Fi 可见"}
    E -->|否| X4["Denial E_NOT_SAME_NETWORK"]
    E -->|是| F{"5 token 有效"}
    F -->|"过期，续期一次"| F1{"续期成功"}
    F1 -->|否| X5["Denial E_TOKEN_EXPIRED"]
    F -->|是| G{"6 版本兼容"}
    F1 -->|是| G
    G -->|否| X6["Denial E_VERSION_MISMATCH"]
    G -->|是| H["Grant：放行，结论写进任务上下文"]
```

## 七、对外契约

| 接口 | 调用方 | 说明 |
|---|---|---|
| `getAccount()` | UI | `{ accountId?, name, boundCount }` |
| `loginWithPassword(u, p)` / `loginWithBiometric()` | UI | 落会话或解锁 |
| `requestLoginGrant(qr)` / `completeFirstLogin(u, p, grant)` | UI | 首次登录两步 |
| `authorizePcLogin(qr, proof)` | UI | 授权 PC 扫码登录 |
| `setBiometricEnabled(on)` | UI | 开启前需密码 |
| `listDevices()` / `addDevice(code, pubKey)` / `unbind(id)` / `suspend(id)` | UI | 绑定清单操作 |
| `verifySession(deviceId)` | **同步服务** | 六道校验，返回结论，不返回账号明细 |
| `logout()` / `resetIdentity()` | UI | 清会话 / 清账号与绑定（confirm 危险） |

- 同步服务只拿结论，不读账号表、不碰 token 明文。
- 事件：`onAuthChanged`、`onBindChanged`、`onSessionRevoked`。

### 7.1 调 PC 的端点

| 端点 | 用途 | 对应接口 |
|---|---|---|
| `POST /auth/grant` | 扫「添加手机」码换一次性许可（15 分钟、绑 `deviceId`） | `requestLoginGrant(qr)` |
| `POST /auth/login` | 用户名 + 密码 + 许可 → 会话 token | `completeFirstLogin(u, p, grant)` |
| `POST /auth/refresh` | 30 天滑动续期；失效返回 `E_TOKEN_EXPIRED` | 会话保活 |
| `POST /devices/bind` | 配对码或二维码 + `deviceId` + 公钥 → 绑定 | `addDevice(code, pubKey)` |
| `POST /devices/unbind` | 解绑（双端生效） | `unbind(id)` |
| `POST /pc-login/authorize` | 手机确认后授权 PC 登录 | `authorizePcLogin(qr, proof)` |

- 错误码沿用 PC 端第七节：`E_BAD_CREDENTIAL`、`E_LOCKED`、`E_GRANT_EXPIRED`、`E_GRANT_USED`、`E_QR_EXPIRED`、`E_ACCOUNT_MISMATCH`、`E_DEVICE_LIMIT`、`E_TOKEN_EXPIRED`、`E_SESSION_REPLACED`；准入类另见 PC 端 `E_NOT_BOUND` / `E_NOT_SAME_NETWORK` / `E_VERSION_MISMATCH`，手机侧还产生 `E_NOT_LOGGED_IN`。
- `E_SESSION_REPLACED` 由 PC 主动下发或在下一次请求返回，手机收到即清会话、保留本地文件与绑定。

## 八、安全

| 项 | 约定 |
|---|---|
| 凭据 | 加密存储；不进 `resource`、不进同步、不进日志 |
| 生物识别 | 模板不出系统；新增/删除指纹后需密码重验 |
| 扫码 | 一次性 `nonce` + 2 分钟 + 核对码；扫码后仍需本机验证 |
| 锁定 | 密码锁定期禁用生物识别 |
| 解绑 | 保留本地文件；只断同步 |
| 重置身份 | **confirm 危险**：清账号与绑定、清同步基线，媒体与记录保留 |

## 九、表结构（SQLite / Room）

```sql
-- 本机会话：全账号同一时刻只允许一条有效手机会话
-- token 与私钥不落这张表，按第四节存 EncryptedSharedPreferences
CREATE TABLE auth_session (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL,
  device_id    TEXT NOT NULL,               -- 本机 deviceId
  username     TEXT NOT NULL,               -- 仅用于界面显示，不含密码
  created_at   INTEGER NOT NULL,            -- UTC 毫秒
  expires_at   INTEGER NOT NULL,            -- 30 天滑动续期
  last_used_at INTEGER NOT NULL,
  state        TEXT NOT NULL                -- active | revoked | replaced
);
CREATE INDEX idx_session_state ON auth_session(state, expires_at);

-- 绑定电脑清单：一台手机最多 5 台
CREATE TABLE bound_device (
  device_id    TEXT PRIMARY KEY,            -- 电脑 deviceId
  name         TEXT NOT NULL,               -- 电脑名
  account_id   TEXT NOT NULL,
  public_key   TEXT,                        -- 绑定时上报的公钥
  bound_at     INTEGER NOT NULL,
  last_seen_at INTEGER,
  state        TEXT NOT NULL DEFAULT 'active', -- active | suspended | lost
  suspended    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_device_state ON bound_device(state, suspended);

-- 失败限流：本机按方式各自计数；账号级锁定以 PC 的 E_LOCKED 为准
CREATE TABLE auth_attempt (
  scope        TEXT PRIMARY KEY,            -- password | qr（本机限流维度）
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER                      -- UTC 毫秒，未锁定为空
);

-- 首次登录许可：从 PC 换来后短期保存，完成登录即删
CREATE TABLE auth_grant (
  id         TEXT PRIMARY KEY,
  device_id  TEXT NOT NULL,
  expires_at INTEGER NOT NULL,              -- 15 分钟
  used       INTEGER NOT NULL DEFAULT 0
);

-- 元信息：schema 版本、上次清理时间
CREATE TABLE auth_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

- 手机不存账号密码与密码哈希：账号权威在 PC，手机只存会话与绑定。
- `bound_device.suspended` 与 `state` 分开：暂停同步不等于失联，两者可同时成立。
- `auth_grant` 只用一次，登录成功或过期即删；不参与同步。

### 9.1 表关系

账号权威在 PC，手机侧没有 account 表；关系靠 `account_id` 与 `device_id` 逻辑关联：

```mermaid
erDiagram
    auth_session {
        TEXT id PK
        TEXT account_id
        TEXT device_id
        TEXT state
    }
    bound_device {
        TEXT device_id PK
        TEXT account_id
        TEXT state
    }
    auth_attempt {
        TEXT scope PK
        INTEGER failed_count
    }
    auth_grant {
        TEXT id PK
        TEXT device_id
    }
    auth_meta {
        TEXT key PK
    }

    auth_session |o--o{ bound_device : "account_id（逻辑）"
    auth_grant |o--o| auth_session : "device_id（登录前→后）"
```

- **`auth_session ↔ bound_device`**：同一账号下一条手机会话对应多台已绑定电脑；`account_id` 是逻辑分组，没有本地 account 表。
- **`auth_grant → auth_session`**：首次登录前先有许可，登录成功后落会话；两者用本机 `device_id` 关联，许可用完即删。
- 注意 `auth_session.device_id` 是**本机手机**，`bound_device.device_id` 是**电脑**，两者不互为外键。
- **`auth_attempt` / `auth_meta` 独立**：前者按 `password` / `qr` 计失败次数，后者是 schema 版本等元信息。

## 十、异常

| 场景 | 处理 |
|---|---|
| 首次登录二维码过期 | **alert**「二维码已过期」+ PC 重新生成 |
| 许可已用过 | **alert**「许可已失效」，重新扫码 |
| 生物识别不可用 | 静默回退密码，不弹错 |
| 绑定达 5 台 | **alert**「已达上限」+ 去解绑 |
| 账号不符（扫码登录 PC） | 拒绝并提示；PC 停在登录页给同样原因 |
| 忘记密码且无 PC 会话 | 只能重置身份（confirm 危险），本地媒体保留 |
| 账号在另一台手机登录 | 本机被顶下线：**alert**「账号已在另一台手机登录」+ 重新登录；本地文件与记录不动 |
| 账号在 PC 被删 | 下次 `refresh` 失败：清会话、提示「账号已被删除」，本地媒体与记录保留，绑定清空 |

## 十一、与其它文档

| 文档 | 关系 |
|---|---|
| [PC 端用户服务](../../pc/user/index.md) | 对端：注册、密码、二维码签发；按第七节契约对接 |
| [Android 端同步服务](../sync/index.md) | 只消费 `verifySession` 结论 |
| [配置管理](../../../ui/android/pages/configManagment/index.md) | 绑定清单、扫码登录开关、生物识别开关的界面 |
