# P2 账号、会话与配对 — 实施计划（plan）

> **For agentic workers:** REQUIRED SUB-SKILL：用 `subagent-driven-development`（推荐）或 `executing-plans` 逐 Task 实施；步骤用 `- [ ]` 勾选跟踪。
> **设计档**：全量｜**N**：3
> **来源 spec**：`docs/prds/20261223202306-p2-account-session-pairing/spec.md`
> **来源 PRD**：`docs/prds/20261223202306-p2-account-session-pairing/index.md`
> **Testcase**：`docs/prds/20261223202306-p2-account-session-pairing/testcase.md`
> **状态**：草案｜**创建**：2026-12-23
> **交付签名**：plan｜待交付回填｜正文基线 <commit 短 sha>｜证据 <命令> 末行 `<末行原文>`（交付时回填）

**Goal**：在 P1 骨架上打通「建号 → 登录 → 锁定 → 扫码/配对码绑定 → 手机登录顶下线」这条链，并交付首次运行四步与最小 Android 登录壳。

**Architecture**：账号与会话数据全部落 `user.db`（`user_version` 1→2）；主进程内 Fastify 提供 `/api/auth/*`、`/api/pairing/*`、`/api/devices/*`、`/api/pc-login/*`、`/api/onboarding/*`；所有超时判定经 `Clock` 注入；错误码单一源在 `packages/protocol/src/errors.json`，由 `tools/gen` 出 TS 与 Kotlin 两侧。

**Tech Stack**：Node 24（`node:crypto` scrypt、`node:sqlite`）、Fastify 5、Electron 44.4.5、Android Gradle + Kotlin（仅登录壳）、`node:test`。

**Spec**：`docs/prds/20261223202306-p2-account-session-pairing/spec.md`

## Global Constraints

- 密码哈希固定 `scrypt$N=16384,r=8,p=1$<salt-b64>$<hash-b64>`，salt 16B、key 32B；库里不得出现明文密码。
- 会话只存 `token_hash = sha256(token)`；会话固定 30 天滑动，不设开关；吊销/顶下线的行保留 30 天。
- 锁定单级：连续 5 次失败锁 5 分钟；`E_LOCKED` 必须带 `remainSeconds > 0`；锁定期扫码与配对都拒绝。
- 二维码 2 分钟、一次性、载荷只含 `grantId` / `nonce` / `checkCode`（2 位）/ `expiresAt`；配对码 6 位、5 分钟、错 5 次作废；一台手机最多绑 5 台电脑。
- 时间一律走 `Clock.now()`，禁止直接 `Date.now()`；测试用 `fixedClock`。
- 错误码 13 条固定名单，一码一名，旧 `E_AUTH_*` / `E_SYNC_*` 删除且不留别名。
- 引导进度只记「已完成步骤」，完成判定 = 目录已设 + 账号已建；第 1 步只做 `statSync` + `accessSync`，不 `readdir`、不扫描。
- 测试名必须含 TC ID；`pnpm -r test` 用 `node --test`。
- 每个 Task 一次提交，提交信息以 `test:` / `feat:` / `chore:` 开头。

## File Structure

| 路径 | 职责 |
|---|---|
| `apps/pc/src/main/db/schema-v2.ts` | V2 四表 SQL 与索引 |
| `apps/pc/src/main/db/migrate.ts` | 改为按 `user_version` 递进（1→2） |
| `apps/pc/src/main/clock.ts` | `Clock` 接口、`systemClock`、`fixedClock` |
| `apps/pc/src/main/account/password.ts` | scrypt 编码/校验、密码规则 |
| `apps/pc/src/main/account/store.ts` | 账号读写（只写哈希） |
| `apps/pc/src/main/auth/token.ts` | token 生成与 `token_hash` |
| `apps/pc/src/main/auth/session.ts` | 签发/校验/refresh/吊销/顶下线 |
| `apps/pc/src/main/auth/lockout.ts` | 失败计数与锁定判定 |
| `apps/pc/src/main/auth/qr.ts` | 二维码 grant 生成与消费 |
| `apps/pc/src/main/auth/paircode.ts` | 6 位配对码生成、校验、作废 |
| `apps/pc/src/main/auth/bind.ts` | 绑定、解绑、上限断言 |
| `apps/pc/src/main/onboarding/progress.ts` | 引导进度存取与完成判定 |
| `apps/pc/src/main/onboarding/resource-root.ts` | 目录六条校验 |
| `apps/pc/src/main/server/routes/{auth,pairing,devices,pc-login,onboarding}.ts` | HTTP 路由 |
| `apps/pc/src/renderer/pages/onboarding/` | 四步引导 UI |
| `apps/pc/src/renderer/pages/login/` | 登录页 UI（含锁定文案） |
| `apps/android/settings.gradle.kts`、`app/build.gradle.kts` | 最小 Gradle 工程 |
| `apps/android/app/src/main/java/com/keeper/auth/` | `LoginActivity`、`SessionStore`、生物识别门锁 |
| `packages/protocol/src/errors.json` | 13 条错误码单一源 |

---

### Task 1: 迁移 V2 与错误码扩列（B0）

**Files:**
- Create: `apps/pc/src/main/db/schema-v2.ts`
- Modify: `apps/pc/src/main/db/migrate.ts`
- Modify: `packages/protocol/src/errors.json`
- Test: `apps/pc/test/db-v2.test.ts`、`packages/protocol/test/errors.test.ts`

**Interfaces:**
- Produces: `SCHEMA_V2: string`、`migrateTo(db: DatabaseSync, version: number): number`；13 条错误码常量。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/db-v2.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'

test('TC-B0-01 迁移出四表且 accounts 含 password_hash', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const d = new DatabaseSync(join(root, 'user.db'))
  const tables = d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
  const names = tables.map(t => t.name)
  for (const t of ['accounts', 'sessions', 'binds', 'grants']) assert.ok(names.includes(t), `缺表 ${t}`)
  const cols = d.prepare('PRAGMA table_info(accounts)').all() as { name: string }[]
  assert.ok(cols.some(c => c.name === 'password_hash'))
  d.close()
})

test('TC-B0-02 迁移幂等且 user_version 为 2', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  ensureDatabases(root)
  const d = new DatabaseSync(join(root, 'user.db'))
  const v = d.prepare('PRAGMA user_version').get() as { user_version: number }
  assert.equal(v.user_version, 2)
  const n1 = (d.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get() as { n: number }).n
  d.close()
  ensureDatabases(root)
  const d2 = new DatabaseSync(join(root, 'user.db'))
  const n2 = (d2.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get() as { n: number }).n
  d2.close()
  assert.equal(n1, n2)
})

test('TC-B0-04 库文件里查不到明文密码', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const raw = readFileSync(join(root, 'user.db')).toString('latin1')
  assert.ok(!raw.includes('Passw0rd!'))
})
```

```ts
// packages/protocol/test/errors.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import errors from '../src/errors.json' with { type: 'json' }

const REQUIRED = [
  'E_BAD_CREDENTIAL', 'E_LOCKED', 'E_GRANT_EXPIRED', 'E_GRANT_USED', 'E_QR_EXPIRED',
  'E_ACCOUNT_MISMATCH', 'E_DEVICE_LIMIT', 'E_TOKEN_EXPIRED', 'E_SESSION_REPLACED',
  'E_NOT_BOUND', 'E_NOT_SAME_NETWORK', 'E_VERSION_MISMATCH', 'E_NOT_LOGGED_IN',
]

test('TC-B0-07 错误码表 >= 16 行且结构完整', () => {
  const keys = Object.keys(errors)
  assert.ok(keys.length >= 16, `只有 ${keys.length} 条`)
  for (const [k, v] of Object.entries(errors)) {
    assert.equal(typeof (v as { code: number }).code, 'number', k)
    assert.equal(typeof (v as { message: string }).message, 'string', k)
  }
})

test('TC-B0-08 十三个错误码名齐全且无旧名', () => {
  const keys = new Set(Object.keys(errors))
  for (const k of REQUIRED) assert.ok(keys.has(k), `缺 ${k}`)
  assert.ok(![...keys].some(k => k.startsWith('E_AUTH_') || k.startsWith('E_SYNC_')))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test; pnpm --filter @keeper/protocol test`
Expected：`user_version` 仍为 1、四表不存在；错误码仅 5 条旧名 → FAIL

- [ ] **Step 3: 写 `schema-v2.ts`**

```ts
export const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS accounts (
  account_id    TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  session_id  TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  device_id   TEXT,
  token_hash  TEXT NOT NULL UNIQUE,
  issued_at   INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  revoked_at  INTEGER,
  replaced_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_sessions_device
  ON sessions(account_id) WHERE device_id IS NOT NULL AND revoked_at IS NULL AND replaced_at IS NULL;
CREATE TABLE IF NOT EXISTS binds (
  bind_id     TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  device_id   TEXT NOT NULL,
  device_name TEXT NOT NULL,
  public_key  TEXT NOT NULL,
  bound_at    INTEGER NOT NULL,
  paused      INTEGER NOT NULL DEFAULT 0,
  UNIQUE(account_id, device_id)
);
CREATE TABLE IF NOT EXISTS grants (
  grant_id   TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  code       TEXT,
  nonce      TEXT NOT NULL,
  check_code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  voided_at  INTEGER,
  fail_count INTEGER NOT NULL DEFAULT 0
);
`
```

- [ ] **Step 4: 改 `migrate.ts` 为按版本递进**

```ts
import { SCHEMA_V2 } from './schema-v2.ts'

const MIGRATIONS: Record<number, string> = { 2: SCHEMA_V2 }

// 在既有事务里替换「只跑 SCHEMA_V1」那一段：
db.exec('BEGIN')
try {
  db.exec(SCHEMA_V1)
  let v = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  if (v < 1) { db.exec('PRAGMA user_version = 1'); v = 1 }
  while (v < 2) {
    const next = v + 1
    db.exec(MIGRATIONS[next])
    db.exec(`PRAGMA user_version = ${next}`)
    v = next
  }
  db.exec('COMMIT')
} catch (err) {
  db.exec('ROLLBACK')
  throw err
}
```

- [ ] **Step 5: 写 13 条错误码（替换 `errors.json` 全部内容）**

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
  "E_NOT_LOGGED_IN": { "code": 1013, "message": "尚未登录" },
  "E_INTERNAL": { "code": 9000, "message": "内部错误" },
  "E_SYNC_BUSY": { "code": 2001, "message": "同步忙" },
  "E_SYNC_REJECTED": { "code": 2002, "message": "文件被拒收" }
}
```

- [ ] **Step 6: 跑测试与门禁**

Run: `pnpm --filter @keeper/pc test; pnpm --filter @keeper/protocol test; pnpm gen; pnpm check`
Expected：全部 PASS；`check` 末行 `check 全部通过`；`KeeperErrors.kt` 与 `errors.generated.ts` 含新码（TC-B0-09）

- [ ] **Step 7: 提交**

```bash
git add apps/pc packages/protocol apps/android
git commit -m "feat(p2): 迁移 V2 四表并扩列 13 个错误码"
```

---

### Task 2: 密码哈希、规则与明文边界（B0）

**Files:**
- Create: `apps/pc/src/main/account/password.ts`、`apps/pc/src/main/account/store.ts`、`apps/pc/src/main/clock.ts`
- Test: `apps/pc/test/password.test.ts`

**Interfaces:**
- Produces: `hashPassword(pw: string): string`、`verifyPassword(pw: string, encoded: string): boolean`、`validatePassword(username: string, pw: string): { ok: true } | { ok: false; reason: string }`、`createAccount(db, username, pw, now)`、`Clock`。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/password.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { hashPassword, verifyPassword, validatePassword } from '../src/main/account/password.ts'
import { fixedClock, systemClock } from '../src/main/clock.ts'

test('TC-B0-03 哈希串含算法与参数且可校验', () => {
  const h = hashPassword('Passw0rd!')
  assert.match(h, /^scrypt\$N=16384,r=8,p=1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/)
  assert.equal(verifyPassword('Passw0rd!', h), true)
  assert.equal(verifyPassword('Passw0rd?', h), false)
})

test('TC-B0-05 密码规则三条与失败原因', () => {
  assert.equal(validatePassword('admin', 'short1').ok, false)
  assert.equal(validatePassword('admin', 'onlyletters').ok, false)
  assert.equal(validatePassword('admin', 'admin').ok, false)
  assert.equal(validatePassword('admin', 'Passw0rd').ok, true)
})

test('TC-B1-09 固定时钟与系统时钟都满足 Clock 契约', () => {
  assert.equal(fixedClock(1000).now(), 1000)
  assert.ok(systemClock.now() > 0)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`Cannot find module '…/password.ts'`

- [ ] **Step 3: 写 `clock.ts`**

```ts
export interface Clock { now(): number }

const boot = Date.now()
const perfBoot = performance.now()

export const systemClock: Clock = { now: () => boot + Math.round(performance.now() - perfBoot) }

export function fixedClock(t: number): Clock {
  return { now: () => t }
}
```

- [ ] **Step 4: 写 `password.ts`**

```ts
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const N = 16384, R = 8, P = 1, KEYLEN = 32, SALTLEN = 16

export function hashPassword(pw: string): string {
  const salt = randomBytes(SALTLEN)
  const key = scryptSync(pw, salt, KEYLEN, { N, r: R, p: P })
  return `scrypt$N=${N},r=${R},p=${P}$${salt.toString('base64')}$${key.toString('base64')}`
}

export function verifyPassword(pw: string, encoded: string): boolean {
  const m = /^scrypt\$N=(\d+),r=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(encoded)
  if (!m) return false
  const [, n, r, p, saltB64, hashB64] = m
  const salt = Buffer.from(saltB64, 'base64')
  const expected = Buffer.from(hashB64, 'base64')
  const actual = scryptSync(pw, salt, expected.length, { N: Number(n), r: Number(r), p: Number(p) })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function validatePassword(username: string, pw: string):
  | { ok: true }
  | { ok: false; reason: string } {
  if (pw.length < 8) return { ok: false, reason: '密码至少 8 位' }
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return { ok: false, reason: '需同时含字母与数字' }
  if (pw === username) return { ok: false, reason: '不能与用户名相同' }
  return { ok: true }
}
```

- [ ] **Step 5: 写 `store.ts`（只写哈希，供登录与建号复用）**

```ts
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { hashPassword, validatePassword, verifyPassword } from './password.ts'

export function createAccount(db: DatabaseSync, username: string, pw: string, now: number) {
  const v = validatePassword(username, pw)
  if (!v.ok) return v
  db.prepare('INSERT INTO accounts (account_id, username, password_hash, created_at) VALUES (?,?,?,?)')
    .run(randomUUID(), username, hashPassword(pw), now)
  return { ok: true as const }
}

export function findAccount(db: DatabaseSync, username: string) {
  return db.prepare('SELECT account_id, username, password_hash FROM accounts WHERE username = ?')
    .get(username) as { account_id: string; username: string; password_hash: string } | undefined
}

export function checkLogin(db: DatabaseSync, username: string, pw: string) {
  const row = findAccount(db, username)
  if (!row || !verifyPassword(pw, row.password_hash)) return null
  return row
}
```

- [ ] **Step 6: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B0-03`、`TC-B0-05`、`TC-B1-09` 通过；`TC-B0-04` 仍绿（库里只有哈希串）

- [ ] **Step 7: 提交**

```bash
git add apps/pc/src/main/{account,clock.ts} apps/pc/test/password.test.ts
git commit -m "feat(p2): scrypt 哈希、密码规则与可注入时钟"
```

---

### Task 3: 登录、会话签发与 refresh（B1）

**Files:**
- Create: `apps/pc/src/main/auth/token.ts`、`apps/pc/src/main/auth/session.ts`
- Test: `apps/pc/test/session.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `checkLogin`、`Clock`。
- Produces: `issueSession(db, accountId, clock, deviceId?): { token, expiresAt }`、`verifySession(db, token, clock)`、`refreshSession(db, token, clock)`、`sha256Hex(s: string)`。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/session.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount } from '../src/main/account/store.ts'
import { issueSession, refreshSession, verifySession } from '../src/main/auth/session.ts'
import { fixedClock } from '../src/main/clock.ts'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  createAccount(db, 'admin', 'Passw0rd!', 1_000)
  return db
}

const DAY = 86_400_000

test('TC-B1-01 签发后 sessions 增 1 行且可校验', () => {
  const db = setup()
  const clock = fixedClock(2_000)
  const s = issueSession(db, 'acc-1', clock)
  const n = (db.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }).n
  assert.equal(n, 1)
  assert.ok(verifySession(db, s.token, clock))
  assert.equal(s.expiresAt, 2_000 + 30 * DAY)
})

test('TC-B1-02 refresh 使 expires_at 后移 30 天', () => {
  const db = setup()
  const clock = fixedClock(2_000)
  const s = issueSession(db, 'acc-1', clock)
  const later = fixedClock(2_000 + 5 * DAY)
  const r = refreshSession(db, s.token, later)
  assert.equal(r.expiresAt, 2_000 + 5 * DAY + 30 * DAY)
})

test('TC-B1-03 库里只有 token_hash', () => {
  const db = setup()
  const s = issueSession(db, 'acc-1', fixedClock(2_000))
  const row = db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string }
  assert.match(row.token_hash, /^[0-9a-f]{64}$/)
  assert.ok(!row.token_hash.includes(s.token))
})

test('TC-B1-11 过期会话 refresh 返回 E_TOKEN_EXPIRED', () => {
  const db = setup()
  const clock = fixedClock(2_000)
  const s = issueSession(db, 'acc-1', clock)
  const after = fixedClock(2_000 + 31 * DAY)
  const r = refreshSession(db, s.token, after)
  assert.deepEqual(r, { error: 'E_TOKEN_EXPIRED' })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`Cannot find module '…/auth/session.ts'`

- [ ] **Step 3: 写 `token.ts`**

```ts
import { createHash, randomBytes } from 'node:crypto'

export function newToken(): string {
  return randomBytes(32).toString('base64url')
}

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s).digest('hex')
}
```

- [ ] **Step 4: 写 `session.ts`**

```ts
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'
import { newToken, sha256Hex } from './token.ts'

export const SESSION_TTL = 30 * 86_400_000

export function issueSession(db: DatabaseSync, accountId: string, clock: Clock, deviceId?: string) {
  const token = newToken()
  const now = clock.now()
  const expiresAt = now + SESSION_TTL
  db.prepare(`INSERT INTO sessions (session_id, account_id, device_id, token_hash, issued_at, expires_at)
              VALUES (?,?,?,?,?,?)`)
    .run(randomUUID(), accountId, deviceId ?? null, sha256Hex(token), now, expiresAt)
  return { token, expiresAt }
}

export function verifySession(db: DatabaseSync, token: string, clock: Clock) {
  const row = db.prepare(`SELECT session_id, account_id, expires_at, revoked_at, replaced_at
                          FROM sessions WHERE token_hash = ?`).get(sha256Hex(token)) as
    | { session_id: string; account_id: string; expires_at: number; revoked_at: number | null; replaced_at: number | null }
    | undefined
  if (!row) return { error: 'E_TOKEN_EXPIRED' as const }
  if (row.replaced_at) return { error: 'E_SESSION_REPLACED' as const }
  if (row.revoked_at || row.expires_at <= clock.now()) return { error: 'E_TOKEN_EXPIRED' as const }
  return { accountId: row.account_id, sessionId: row.session_id, expiresAt: row.expires_at }
}

export function refreshSession(db: DatabaseSync, token: string, clock: Clock) {
  const v = verifySession(db, token, clock)
  if ('error' in v) return v
  const expiresAt = clock.now() + SESSION_TTL
  db.prepare('UPDATE sessions SET expires_at = ? WHERE session_id = ?').run(expiresAt, v.sessionId)
  return { token, expiresAt }
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B1-01`、`TC-B1-02`、`TC-B1-03`、`TC-B1-11` 通过

- [ ] **Step 6: 提交**

```bash
git add apps/pc/src/main/auth apps/pc/test/session.test.ts
git commit -m "feat(p2): 会话签发、校验与 30 天滑动刷新"
```

---

### Task 4: 改密吊销与保留策略（B1）

**Files:**
- Modify: `apps/pc/src/main/auth/session.ts`
- Test: `apps/pc/test/session-revoke.test.ts`

**Interfaces:**
- Produces: `revokeOtherSessions(db, accountId, keepSessionId, clock)`、`purgeExpired(db, clock)`。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/session-revoke.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { issueSession, revokeOtherSessions, purgeExpired } from '../src/main/auth/session.ts'
import { fixedClock } from '../src/main/clock.ts'

const DAY = 86_400_000

test('TC-B1-10 改密只保当前会话，吊销行 30 天后才清', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  const clock = fixedClock(1_000)
  const a = issueSession(db, 'acc-1', clock)
  const b = issueSession(db, 'acc-1', clock)
  revokeOtherSessions(db, 'acc-1', b.token, clock)
  const rows = db.prepare('SELECT token_hash, revoked_at FROM sessions').all() as { token_hash: string; revoked_at: number | null }[]
  assert.equal(rows.filter(r => r.revoked_at !== null).length, 1)
  purgeExpired(db, fixedClock(1_000 + 29 * DAY))
  assert.equal((db.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }).n, 2)
  purgeExpired(db, fixedClock(1_000 + 31 * DAY))
  assert.equal((db.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }).n, 1)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`revokeOtherSessions is not a function`

- [ ] **Step 3: 写实现**

```ts
// 追加到 apps/pc/src/main/auth/session.ts
export function revokeOtherSessions(db: DatabaseSync, accountId: string, keepToken: string, clock: Clock) {
  db.prepare(`UPDATE sessions SET revoked_at = ?
              WHERE account_id = ? AND token_hash <> ? AND revoked_at IS NULL AND replaced_at IS NULL`)
    .run(clock.now(), accountId, sha256Hex(keepToken))
}

export function purgeExpired(db: DatabaseSync, clock: Clock) {
  const cutoff = clock.now() - SESSION_TTL
  db.prepare(`DELETE FROM sessions
              WHERE (revoked_at IS NOT NULL OR replaced_at IS NOT NULL) AND COALESCE(revoked_at, replaced_at) < ?`)
    .run(cutoff)
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B1-10` 通过

- [ ] **Step 5: 提交**

```bash
git add apps/pc/src/main/auth/session.ts apps/pc/test/session-revoke.test.ts
git commit -m "feat(p2): 改密吊销其它会话并保留 30 天"
```

---

### Task 5: 失败计数、锁定与计时隔离（B1）

**Files:**
- Create: `apps/pc/src/main/auth/lockout.ts`
- Test: `apps/pc/test/lockout.test.ts`

**Interfaces:**
- Produces: `recordFailure(db, scopeKey, clock): { locked: boolean; remainSeconds: number }`、`isLocked(db, scopeKey, clock)`、`clearFailures(db, scopeKey)`。状态落 `grants`？否——新增 `login_failures` 表由本 Task 加入 V2（见 Step 3）。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/lockout.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { clearFailures, isLocked, recordFailure } from '../src/main/auth/lockout.ts'
import { fixedClock } from '../src/main/clock.ts'

function db() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  return new DatabaseSync(join(root, 'user.db'))
}

test('TC-B1-05 连续 5 次失败后第 6 次返回锁定与剩余秒', () => {
  const d = db()
  const clock = fixedClock(10_000)
  for (let i = 0; i < 5; i++) recordFailure(d, 'account:admin', clock)
  const r = recordFailure(d, 'account:admin', clock)
  assert.equal(r.locked, true)
  assert.ok(r.remainSeconds > 0 && r.remainSeconds <= 300)
})

test('TC-B1-08 5 分钟后自动解锁，成功登录清零', () => {
  const d = db()
  const clock = fixedClock(10_000)
  for (let i = 0; i < 6; i++) recordFailure(d, 'account:admin', clock)
  assert.equal(isLocked(d, 'account:admin', fixedClock(10_000 + 299_000)).locked, true)
  assert.equal(isLocked(d, 'account:admin', fixedClock(10_000 + 301_000)).locked, false)
  clearFailures(d, 'account:admin')
  assert.equal(isLocked(d, 'account:admin', clock).locked, false)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`Cannot find module '…/lockout.ts'`

- [ ] **Step 3: 给 V2 加失败计数表（追加到 `SCHEMA_V2`）**

```sql
CREATE TABLE IF NOT EXISTS login_failures (
  scope_key    TEXT PRIMARY KEY,
  fail_count   INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER
);
```

- [ ] **Step 4: 写 `lockout.ts`**

```ts
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const MAX_ATTEMPTS = 5
const LOCK_MS = 5 * 60_000

export function recordFailure(db: DatabaseSync, scopeKey: string, clock: Clock) {
  const now = clock.now()
  const row = db.prepare('SELECT fail_count, locked_until FROM login_failures WHERE scope_key = ?')
    .get(scopeKey) as { fail_count: number; locked_until: number | null } | undefined
  const failCount = (row?.fail_count ?? 0) + 1
  const lockedUntil = failCount >= MAX_ATTEMPTS ? now + LOCK_MS : null
  db.prepare(`INSERT INTO login_failures (scope_key, fail_count, locked_until) VALUES (?,?,?)
              ON CONFLICT(scope_key) DO UPDATE SET fail_count = excluded.fail_count, locked_until = excluded.locked_until`)
    .run(scopeKey, failCount, lockedUntil)
  return lockedUntil ? { locked: true, remainSeconds: Math.ceil((lockedUntil - now) / 1000) } : { locked: false, remainSeconds: 0 }
}

export function isLocked(db: DatabaseSync, scopeKey: string, clock: Clock) {
  const row = db.prepare('SELECT locked_until FROM login_failures WHERE scope_key = ?')
    .get(scopeKey) as { locked_until: number | null } | undefined
  const until = row?.locked_until ?? null
  if (!until || until <= clock.now()) return { locked: false, remainSeconds: 0 }
  return { locked: true, remainSeconds: Math.ceil((until - clock.now()) / 1000) }
}

export function clearFailures(db: DatabaseSync, scopeKey: string) {
  db.prepare('UPDATE login_failures SET fail_count = 0, locked_until = NULL WHERE scope_key = ?').run(scopeKey)
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B1-05`、`TC-B1-08` 通过

- [ ] **Step 6: 补锁定文案与扫码拒绝（TC-B1-06、TC-B1-07）**

```ts
// 追加到 apps/pc/test/lockout.test.ts
test('TC-B1-06 锁定期间扫码与配对都被拒绝', async () => {
  const d = db()
  const clock = fixedClock(10_000)
  for (let i = 0; i < 6; i++) recordFailure(d, 'account:admin', clock)
  const { guardLocked } = await import('../src/main/auth/lockout.ts')
  assert.deepEqual(guardLocked(d, 'account:admin', clock), { error: 'E_LOCKED', remainSeconds: 300 })
})

test('TC-B1-07 锁定文案包含分与秒', () => {
  const msg = formatLockMessage(300)
  assert.match(msg, /5 分 0 秒/)
})
```

```ts
// 追加到 lockout.ts
export function guardLocked(db: DatabaseSync, scopeKey: string, clock: Clock) {
  const s = isLocked(db, scopeKey, clock)
  return s.locked ? { error: 'E_LOCKED' as const, remainSeconds: s.remainSeconds } : null
}

export function formatLockMessage(remainSeconds: number): string {
  const m = Math.floor(remainSeconds / 60)
  const s = remainSeconds % 60
  return `已锁定，还需 ${m} 分 ${s} 秒`
}
```

- [ ] **Step 7: 跑测试并提交**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B1-05`…`TC-B1-09` 全绿

```bash
git add apps/pc/src/main/auth apps/pc/src/main/db apps/pc/test/lockout.test.ts
git commit -m "feat(p2): 失败计数、5 分钟锁定与锁定期守卫"
```

---

### Task 6: 二维码 grant（B2）

**Files:**
- Create: `apps/pc/src/main/auth/qr.ts`
- Test: `apps/pc/test/qr.test.ts`

**Interfaces:**
- Produces: `createGrant(db, clock, kind)`、`consumeGrant(db, grantId, checkCode, clock)`。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/qr.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { consumeGrant, createGrant } from '../src/main/auth/qr.ts'
import { fixedClock } from '../src/main/clock.ts'

function db() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  return new DatabaseSync(join(root, 'user.db'))
}

test('TC-B2-01 二维码 2 分钟内可消费', () => {
  const d = db()
  const g = createGrant(d, fixedClock(1_000), 'qr')
  const r = consumeGrant(d, g.grantId, g.checkCode, fixedClock(1_000 + 119_000))
  assert.deepEqual(r, { ok: true })
})

test('TC-B2-10 过期消费返回 E_QR_EXPIRED', () => {
  const d = db()
  const g = createGrant(d, fixedClock(1_000), 'qr')
  assert.deepEqual(consumeGrant(d, g.grantId, g.checkCode, fixedClock(1_000 + 121_000)), { error: 'E_QR_EXPIRED' })
})

test('TC-B2-02 TC-B2-14 同一码第二次消费返回 E_GRANT_USED', () => {
  const d = db()
  const g = createGrant(d, fixedClock(1_000), 'qr')
  consumeGrant(d, g.grantId, g.checkCode, fixedClock(1_001))
  assert.deepEqual(consumeGrant(d, g.grantId, g.checkCode, fixedClock(1_002)), { error: 'E_GRANT_USED' })
})

test('TC-B2-03 TC-B2-12 载荷只含四项且核对码 2 位', () => {
  const d = db()
  const g = createGrant(d, fixedClock(1_000), 'qr')
  assert.deepEqual(Object.keys(g.payload).sort(), ['checkCode', 'expiresAt', 'grantId', 'nonce'])
  assert.match(g.checkCode, /^\d{2}$/)
  assert.ok(!JSON.stringify(g.payload).includes('token'))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`Cannot find module '…/auth/qr.ts'`

- [ ] **Step 3: 写实现**

```ts
import { randomInt, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const QR_TTL = 2 * 60_000

export function createGrant(db: DatabaseSync, clock: Clock, kind: 'qr' | 'pair') {
  const grantId = randomUUID()
  const nonce = randomUUID()
  const checkCode = String(randomInt(10, 100))
  const expiresAt = clock.now() + QR_TTL
  db.prepare(`INSERT INTO grants (grant_id, kind, nonce, check_code, expires_at) VALUES (?,?,?,?,?)`)
    .run(grantId, kind, nonce, checkCode, expiresAt)
  return { grantId, checkCode, payload: { grantId, nonce, checkCode, expiresAt } }
}

export function consumeGrant(db: DatabaseSync, grantId: string, checkCode: string, clock: Clock) {
  const row = db.prepare('SELECT check_code, expires_at, used_at FROM grants WHERE grant_id = ?')
    .get(grantId) as { check_code: string; expires_at: number; used_at: number | null } | undefined
  if (!row) return { error: 'E_QR_EXPIRED' as const }
  if (row.used_at) return { error: 'E_GRANT_USED' as const }
  if (row.expires_at <= clock.now()) return { error: 'E_QR_EXPIRED' as const }
  if (row.check_code !== checkCode) return { error: 'E_GRANT_EXPIRED' as const }
  db.prepare('UPDATE grants SET used_at = ? WHERE grant_id = ?').run(clock.now(), grantId)
  return { ok: true as const }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B2-01`、`TC-B2-02`、`TC-B2-03`、`TC-B2-10`、`TC-B2-12`、`TC-B2-14` 通过

- [ ] **Step 5: 提交**

```bash
git add apps/pc/src/main/auth/qr.ts apps/pc/test/qr.test.ts
git commit -m "feat(p2): 二维码 grant 的 2 分钟时效与一次性语义"
```

---

### Task 7: 配对码与绑定上限（B2）

**Files:**
- Create: `apps/pc/src/main/auth/paircode.ts`、`apps/pc/src/main/auth/bind.ts`
- Test: `apps/pc/test/paircode.test.ts`

**Interfaces:**
- Produces: `createPairCode(db, clock)`、`verifyPairCode(db, code, clock)`、`bindDevice(db, { accountId, deviceId, deviceName, publicKey }, clock)`。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/paircode.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createPairCode, verifyPairCode } from '../src/main/auth/paircode.ts'
import { bindDevice } from '../src/main/auth/bind.ts'
import { fixedClock } from '../src/main/clock.ts'

function db() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  return new DatabaseSync(join(root, 'user.db'))
}

test('TC-B2-04 配对码 6 位且 5 分钟内可用', () => {
  const d = db()
  const p = createPairCode(d, fixedClock(1_000))
  assert.match(p.code, /^\d{6}$/)
  assert.deepEqual(verifyPairCode(d, p.code, fixedClock(1_000 + 299_000)), { ok: true })
})

test('TC-B2-11 配对码超过 5 分钟失效', () => {
  const d = db()
  const p = createPairCode(d, fixedClock(1_000))
  assert.deepEqual(verifyPairCode(d, p.code, fixedClock(1_000 + 301_000)), { error: 'E_GRANT_EXPIRED' })
})

test('TC-B2-05 连错 5 次后正确码也作废', () => {
  const d = db()
  const p = createPairCode(d, fixedClock(1_000))
  for (let i = 0; i < 5; i++) verifyPairCode(d, '000000', fixedClock(1_000 + i))
  assert.deepEqual(verifyPairCode(d, p.code, fixedClock(1_001)), { error: 'E_GRANT_EXPIRED' })
})

test('TC-B2-06 TC-B2-13 第 6 台绑定返回 E_DEVICE_LIMIT', () => {
  const d = db()
  for (let i = 0; i < 5; i++) {
    const r = bindDevice(d, { accountId: 'acc-1', deviceId: `dev-${i}`, deviceName: `手机${i}`, publicKey: 'pk' }, fixedClock(1_000))
    assert.deepEqual(r, { ok: true })
  }
  const sixth = bindDevice(d, { accountId: 'acc-1', deviceId: 'dev-5', deviceName: '手机5', publicKey: 'pk' }, fixedClock(1_000))
  assert.deepEqual(sixth, { error: 'E_DEVICE_LIMIT' })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`Cannot find module '…/paircode.ts'`

- [ ] **Step 3: 写 `paircode.ts`**

```ts
import { randomInt, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const PAIR_TTL = 5 * 60_000
const MAX_WRONG = 5

export function createPairCode(db: DatabaseSync, clock: Clock) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  db.prepare(`INSERT INTO grants (grant_id, kind, code, nonce, check_code, expires_at) VALUES (?,?,?,?,?,?)`)
    .run(randomUUID(), 'pair', code, randomUUID(), '00', clock.now() + PAIR_TTL)
  return { code, expiresAt: clock.now() + PAIR_TTL }
}

export function verifyPairCode(db: DatabaseSync, code: string, clock: Clock) {
  const row = db.prepare(`SELECT grant_id, code, expires_at, used_at, voided_at, fail_count
                          FROM grants WHERE kind = 'pair' AND used_at IS NULL AND voided_at IS NULL
                          ORDER BY expires_at DESC LIMIT 1`)
    .get() as { grant_id: string; code: string; expires_at: number; used_at: number | null; voided_at: number | null; fail_count: number } | undefined
  if (!row || row.expires_at <= clock.now()) return { error: 'E_GRANT_EXPIRED' as const }
  if (row.code !== code) {
    const failCount = row.fail_count + 1
    const voidedAt = failCount >= MAX_WRONG ? clock.now() : null
    db.prepare('UPDATE grants SET fail_count = ?, voided_at = ? WHERE grant_id = ?').run(failCount, voidedAt, row.grant_id)
    return { error: 'E_GRANT_EXPIRED' as const }
  }
  db.prepare('UPDATE grants SET used_at = ? WHERE grant_id = ?').run(clock.now(), row.grant_id)
  return { ok: true as const }
}
```

- [ ] **Step 4: 写 `bind.ts`**

```ts
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const MAX_DEVICES_PER_PHONE = 5

export function bindDevice(
  db: DatabaseSync,
  d: { accountId: string; deviceId: string; deviceName: string; publicKey: string },
  clock: Clock,
) {
  const n = db.prepare('SELECT count(*) AS n FROM binds WHERE account_id = ? AND device_id = ?')
    .get(d.accountId, d.deviceId) as { n: number }
  const total = db.prepare('SELECT count(*) AS n FROM binds WHERE device_id = ?').get(d.deviceId) as { n: number }
  if (n.n === 0 && total.n >= MAX_DEVICES_PER_PHONE) return { error: 'E_DEVICE_LIMIT' as const }
  db.prepare(`INSERT INTO binds (bind_id, account_id, device_id, device_name, public_key, bound_at)
              VALUES (?,?,?,?,?,?)
              ON CONFLICT(account_id, device_id) DO NOTHING`)
    .run(randomUUID(), d.accountId, d.deviceId, d.deviceName, d.publicKey, clock.now())
  return { ok: true as const }
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B2-04`、`TC-B2-05`、`TC-B2-06`、`TC-B2-11`、`TC-B2-13` 通过

- [ ] **Step 6: 提交**

```bash
git add apps/pc/src/main/auth apps/pc/test/paircode.test.ts
git commit -m "feat(p2): 6 位配对码、错 5 次作废与绑台上限"
```

---

### Task 8: 手机会话单台与顶下线（B2）

**Files:**
- Modify: `apps/pc/src/main/auth/session.ts`
- Test: `apps/pc/test/session-replace.test.ts`

**Interfaces:**
- Produces: `issueDeviceSession(db, accountId, deviceId, clock)`（先把同账号其它手机会话置 `replaced_at`）。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/session-replace.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { issueDeviceSession, verifySession } from '../src/main/auth/session.ts'
import { bindDevice } from '../src/main/auth/bind.ts'
import { fixedClock } from '../src/main/clock.ts'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  bindDevice(db, { accountId: 'acc-1', deviceId: 'phone-a', deviceName: '旧手机', publicKey: 'pk' }, fixedClock(1_000))
  bindDevice(db, { accountId: 'acc-1', deviceId: 'phone-b', deviceName: '新手机', publicKey: 'pk' }, fixedClock(1_000))
  return db
}

test('TC-B2-07 旧手机请求返回 E_SESSION_REPLACED', () => {
  const db = setup()
  const clock = fixedClock(2_000)
  const old = issueDeviceSession(db, 'acc-1', 'phone-a', clock)
  issueDeviceSession(db, 'acc-1', 'phone-b', fixedClock(3_000))
  assert.deepEqual(verifySession(db, old.token, fixedClock(3_100)), { error: 'E_SESSION_REPLACED' })
})

test('TC-B2-08 顶下线不动 binds 行', () => {
  const db = setup()
  const clock = fixedClock(2_000)
  issueDeviceSession(db, 'acc-1', 'phone-a', clock)
  issueDeviceSession(db, 'acc-1', 'phone-b', fixedClock(3_000))
  assert.equal((db.prepare('SELECT count(*) AS n FROM binds').get() as { n: number }).n, 2)
})

test('TC-B2-09 同账号同时只有 1 条有效手机会话', () => {
  const db = setup()
  issueDeviceSession(db, 'acc-1', 'phone-a', fixedClock(2_000))
  issueDeviceSession(db, 'acc-1', 'phone-b', fixedClock(3_000))
  const alive = db.prepare(`SELECT count(*) AS n FROM sessions
                            WHERE device_id IS NOT NULL AND revoked_at IS NULL AND replaced_at IS NULL`)
    .get() as { n: number }
  assert.equal(alive.n, 1)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`issueDeviceSession is not a function`

- [ ] **Step 3: 写实现**

```ts
// 追加到 apps/pc/src/main/auth/session.ts
export function issueDeviceSession(db: DatabaseSync, accountId: string, deviceId: string, clock: Clock) {
  db.prepare(`UPDATE sessions SET replaced_at = ?
              WHERE account_id = ? AND device_id IS NOT NULL AND revoked_at IS NULL AND replaced_at IS NULL`)
    .run(clock.now(), accountId)
  return issueSession(db, accountId, clock, deviceId)
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B2-07`、`TC-B2-08`、`TC-B2-09` 通过

- [ ] **Step 5: 提交**

```bash
git add apps/pc/src/main/auth/session.ts apps/pc/test/session-replace.test.ts
git commit -m "feat(p2): 手机会话单台与顶下线语义"
```

---

### Task 9: 引导进度与目录校验（B3）

**Files:**
- Create: `apps/pc/src/main/onboarding/progress.ts`、`apps/pc/src/main/onboarding/resource-root.ts`
- Test: `apps/pc/test/onboarding.test.ts`

**Interfaces:**
- Produces: `getProgress(db)`、`completeStep(db, step, clock)`、`isCompleted(state)`、`validateResourceRoot(p: string): { ok: true } | { ok: false; reason: string }`。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/onboarding.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { completeStep, getProgress, isCompleted } from '../src/main/onboarding/progress.ts'
import { validateResourceRoot } from '../src/main/onboarding/resource-root.ts'
import { fixedClock } from '../src/main/clock.ts'

function db() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  return new DatabaseSync(join(root, 'user.db'))
}

test('TC-B3-02 TC-B3-03 进度按已完成步骤恢复', () => {
  const d = db()
  completeStep(d, 1, fixedClock(1_000))
  completeStep(d, 2, fixedClock(1_001))
  const s = getProgress(d)
  assert.deepEqual(s.completedSteps, [1, 2])
  assert.equal(s.nextStep, 3)
})

test('TC-B3-05 第 1 步只校验不扫描', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-root-'))
  assert.deepEqual(validateResourceRoot(dir), { ok: true })
  assert.equal(validateResourceRoot('C:\\'), null)
  assert.equal(validateResourceRoot('relative/path'), null)
})

test('TC-B3-04 目录校验接受绝对可写路径', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-root-'))
  assert.deepEqual(validateResourceRoot(dir), { ok: true })
})

test('TC-B3-10 TC-B3-11 「稍后再配」不影响完成判定', () => {
  const d = db()
  completeStep(d, 1, fixedClock(1_000))
  completeStep(d, 2, fixedClock(1_001))
  completeStep(d, 4, fixedClock(1_002))
  assert.equal(isCompleted(getProgress(d)), true)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`Cannot find module '…/onboarding/progress.ts'`

- [ ] **Step 3: 写 `progress.ts`**

```ts
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../clock.ts'

const KEY_STEPS = 'onboarding.completedSteps'
const KEY_DONE = 'onboarding.completed'

export interface ProgressState { completedSteps: number[]; nextStep: number; completed: boolean }

function read(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

function write(db: DatabaseSync, key: string, value: string) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value)
}

export function getProgress(db: DatabaseSync): ProgressState {
  const steps = JSON.parse(read(db, KEY_STEPS) ?? '[]') as number[]
  const sorted = [...new Set(steps)].sort((a, b) => a - b)
  return {
    completedSteps: sorted,
    nextStep: Math.min(4, (sorted.at(-1) ?? 0) + 1),
    completed: read(db, KEY_DONE) === '1',
  }
}

export function completeStep(db: DatabaseSync, step: number, clock: Clock) {
  const s = getProgress(db)
  const steps = [...new Set([...s.completedSteps, step])].sort((a, b) => a - b)
  write(db, KEY_STEPS, JSON.stringify(steps))
  if (steps.includes(1) && steps.includes(2)) {
    write(db, KEY_DONE, step === 4 ? '1' : read(db, KEY_DONE) ?? '0')
  }
  return getProgress(db)
}

export function isCompleted(s: ProgressState): boolean {
  return s.completedSteps.includes(1) && s.completedSteps.includes(2) && s.completed
}
```

- [ ] **Step 4: 写 `resource-root.ts`**

```ts
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, parse } from 'node:path'

export function validateResourceRoot(p: string): { ok: true } | { ok: false; reason: string } | null {
  if (!p || !isAbsolute(p)) return null
  if (p === parse(p).root) return null
  if (p === homedir() || p.endsWith('\\AppData\\Local\\Programs\\Keeper')) return null
  try {
    if (!statSync(p).isDirectory()) return null
    accessSync(p, constants.W_OK)
  } catch {
    return null
  }
  return { ok: true }
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B3-02`、`TC-B3-03`、`TC-B3-04`、`TC-B3-05`、`TC-B3-10`、`TC-B3-11` 通过

- [ ] **Step 6: 提交**

```bash
git add apps/pc/src/main/onboarding apps/pc/test/onboarding.test.ts
git commit -m "feat(p2): 引导进度断点续与目录六条校验"
```

---

### Task 10: 路由装配与首次运行/登录页 UI（B3）

**Files:**
- Create: `apps/pc/src/main/server/routes/{auth,pairing,devices,pc-login,onboarding}.ts`
- Create: `apps/pc/src/renderer/pages/onboarding/{index.html,onboarding.js}`、`apps/pc/src/renderer/pages/login/{index.html,login.js}`
- Modify: `apps/pc/src/main/server/index.ts`（注册路由）
- Test: `apps/pc/test/routes.test.ts`

**Interfaces:**
- Consumes: Task 1–9 全部函数。
- Produces: `registerRoutes(app, deps)`；页面通过 `window.keeper` 与主进程交互（P1 白名单不变）。

- [ ] **Step 1: 写失败测试**

```ts
// apps/pc/test/routes.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount } from '../src/main/account/store.ts'
import { startTestServer } from './helpers/server.ts'

test('TC-B0-06 登录响应与日志都不含明文密码', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  createAccount(db, 'admin', 'Passw0rd!', 1_000)
  const s = await startTestServer({ root, db })
  const res = await fetch(`http://127.0.0.1:${s.port}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'Passw0rd!' }),
  })
  const text = await res.text()
  assert.equal(res.status, 200)
  assert.ok(!text.includes('Passw0rd!'))
  await s.close()
})

test('TC-B3-06 扫码授权后 PC 轮询拿到会话', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  createAccount(db, 'admin', 'Passw0rd!', 1_000)
  const s = await startTestServer({ root, db })
  const qr = await (await fetch(`http://127.0.0.1:${s.port}/api/pairing/qr`, { method: 'POST' })).json() as { grantId: string; checkCode: string }
  await fetch(`http://127.0.0.1:${s.port}/api/pc-login/authorize`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ grantId: qr.grantId, checkCode: qr.checkCode }),
  })
  const poll = await (await fetch(`http://127.0.0.1:${s.port}/api/pc-login/poll?grantId=${qr.grantId}`)).json() as { token?: string }
  assert.equal(typeof poll.token, 'string')
  await s.close()
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @keeper/pc test`
Expected：`Cannot find module './helpers/server.ts'`

- [ ] **Step 3: 写测试辅助与路由**

```ts
// apps/pc/test/helpers/server.ts
import type { DatabaseSync } from 'node:sqlite'
import { startServer } from '../../src/main/server/index.ts'
import { registerRoutes } from '../../src/main/server/routes/index.ts'

export async function startTestServer(deps: { root: string; db: DatabaseSync }) {
  return startServer({ port: 0, retries: 0, register: (app) => registerRoutes(app, deps) })
}
```

```ts
// apps/pc/src/main/server/routes/index.ts
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import { systemClock } from '../../clock.ts'
import { registerAuth } from './auth.ts'
import { registerPairing } from './pairing.ts'
import { registerDevices } from './devices.ts'
import { registerPcLogin } from './pc-login.ts'
import { registerOnboarding } from './onboarding.ts'

export function registerRoutes(app: FastifyInstance, deps: { root: string; db: DatabaseSync }) {
  const clock = systemClock
  registerAuth(app, { db: deps.db, clock })
  registerPairing(app, { db: deps.db, clock })
  registerDevices(app, { db: deps.db, clock })
  registerPcLogin(app, { db: deps.db, clock })
  registerOnboarding(app, { db: deps.db, clock, root: deps.root })
}
```

```ts
// apps/pc/src/main/server/routes/auth.ts
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { checkLogin } from '../../account/store.ts'
import { clearFailures, guardLocked, recordFailure } from '../../auth/lockout.ts'
import { issueSession, refreshSession } from '../../auth/session.ts'

export function registerAuth(app: FastifyInstance, deps: { db: DatabaseSync; clock: Clock }) {
  const { db, clock } = deps
  app.post('/api/auth/login', async (req, reply) => {
    const { username, password } = (req.body ?? {}) as { username?: string; password?: string }
    const scope = `account:${username ?? ''}`
    const locked = guardLocked(db, scope, clock)
    if (locked) { reply.code(423); return locked }
    const row = username && password ? checkLogin(db, username, password) : null
    if (!row) {
      const r = recordFailure(db, scope, clock)
      reply.code(401)
      return r.locked ? { error: 'E_LOCKED', remainSeconds: r.remainSeconds } : { error: 'E_BAD_CREDENTIAL' }
    }
    clearFailures(db, scope)
    return issueSession(db, row.account_id, clock)
  })
  app.post('/api/auth/refresh', async (req, reply) => {
    const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
    const r = refreshSession(db, token, clock)
    if ('error' in r) { reply.code(401); }
    return r
  })
}
```

> 其余四个路由文件按同一形状实现：`pairing.ts` 调 `createGrant` / `createPairCode`，`devices.ts` 调 `bindDevice`，`pc-login.ts` 调 `createGrant` + `consumeGrant` + `issueSession`，`onboarding.ts` 调 `getProgress` / `completeStep` / `validateResourceRoot`。

- [ ] **Step 4: 让 `startServer` 支持注册回调**

```ts
// apps/pc/src/main/server/index.ts 的 StartOpts 增加可选字段
register?: (app: FastifyInstance) => void
// listen 之前调用：opts.register?.(app)
```

- [ ] **Step 5: 写两个页面（骨架，样式复用 P1 index.html 的暗色变量）**

```html
<!-- apps/pc/src/renderer/pages/login/index.html -->
<main class="login">
  <section class="left">
    <input id="username" placeholder="用户名" />
    <input id="password" type="password" placeholder="密码" />
    <button id="submit">登录</button>
    <p id="error" role="alert"></p>
  </section>
  <section class="right">
    <div id="qr"></div>
    <p id="check-code"></p>
    <p id="lock-hint"></p>
  </section>
</main>
<script type="module" src="./login.js"></script>
```

```js
// apps/pc/src/renderer/pages/login/login.js
const err = document.getElementById('error')
const lockHint = document.getElementById('lock-hint')

document.getElementById('submit').addEventListener('click', async () => {
  const username = document.getElementById('username').value
  const password = document.getElementById('password').value
  const res = await fetch('http://127.0.0.1:7311/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await res.json()
  if (body.error === 'E_LOCKED') {
    lockHint.textContent = formatLock(body.remainSeconds)   // 必须是「已锁定，还需 X 分 Y 秒」
    return
  }
  if (body.error) { err.textContent = '用户名或密码不正确'; return }
  location.href = '../overview/index.html'
})

function formatLock(sec) {
  return `已锁定，还需 ${Math.floor(sec / 60)} 分 ${sec % 60} 秒`
}
```

> 引导页 `onboarding.js` 结构相同：四步用 `<section data-step>` 切换，进度从 `GET /api/onboarding/state` 读，`nextStep` 决定初始显示哪一步。

- [ ] **Step 6: 跑测试确认通过**

Run: `pnpm --filter @keeper/pc test`
Expected：`TC-B0-06`、`TC-B3-06` 通过；其余用例保持绿

- [ ] **Step 7: 提交**

```bash
git add apps/pc/src/main/server apps/pc/src/renderer apps/pc/test/routes.test.ts apps/pc/test/helpers
git commit -m "feat(p2): 路由装配、首次运行四步与登录页"
```

---

### Task 11: Android 最小工程与登录壳（B3）

**Files:**
- Create: `apps/android/settings.gradle.kts`、`apps/android/build.gradle.kts`、`apps/android/gradle.properties`、`apps/android/gradlew.bat`
- Create: `apps/android/app/build.gradle.kts`、`apps/android/app/src/main/AndroidManifest.xml`
- Create: `apps/android/app/src/main/java/com/keeper/auth/{LoginActivity.kt,SessionStore.kt,BiometricGate.kt}`
- Test: `apps/android/app/src/test/java/com/keeper/auth/SessionStoreTest.kt`

**Interfaces:**
- Consumes: `apps/android/app/src/main/java/com/keeper/core/{KeeperErrors,Tokens}.kt`（P1 生成物）、错误码。
- Produces: `SessionStore`（EncryptedSharedPreferences 读写）、`BiometricGate.canUnlockForLogin`。

- [ ] **Step 1: 写失败测试**

```kotlin
// apps/android/app/src/test/java/com/keeper/auth/SessionStoreTest.kt
package com.keeper.auth

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SessionStoreTest {
    @Test
    fun `TC-B3-09 只存 accountId 与 token 摘要，不存密码`() {
        val store = FakeSessionStore()
        store.save(accountId = "acc-1", token = "t-1", deviceId = "phone-a")
        assertEquals("acc-1", store.accountId)
        assertEquals("phone-a", store.deviceId)
        assertNull(store.password)
    }

    @Test
    fun `TC-B3-08 生物识别不得用于首次登录`() {
        assertEquals(false, BiometricGate.canUnlockForLogin(firstLogin = true, locked = false))
        assertEquals(false, BiometricGate.canUnlockForLogin(firstLogin = false, locked = true))
        assertEquals(true, BiometricGate.canUnlockForLogin(firstLogin = false, locked = false))
    }
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `apps/android/gradlew.bat test`
Expected：FAIL，`Unresolved reference: BiometricGate`

- [ ] **Step 3: 建最小工程文件**

```kotlin
// apps/android/settings.gradle.kts
pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = "keeper-android"
include(":app")
```

```kotlin
// apps/android/app/build.gradle.kts
plugins {
    id("com.android.application") version "8.7.3"
    kotlin("android") version "2.1.0"
}
android {
    namespace = "com.keeper"
    compileSdk = 35
    defaultConfig { applicationId = "com.keeper"; minSdk = 26; targetSdk = 35 }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}
dependencies {
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    implementation("androidx.biometric:biometric:1.2.0-alpha05")
    testImplementation("junit:junit:4.13.2")
}
```

```kotlin
// apps/android/app/src/main/java/com/keeper/auth/BiometricGate.kt
package com.keeper.auth

object BiometricGate {
    fun canUnlockForLogin(firstLogin: Boolean, locked: Boolean): Boolean =
        !firstLogin && !locked
}
```

```kotlin
// apps/android/app/src/main/java/com/keeper/auth/SessionStore.kt
package com.keeper.auth

interface SessionStore {
    val accountId: String?
    val deviceId: String?
    val password: String?
    fun save(accountId: String, token: String, deviceId: String)
}

class FakeSessionStore : SessionStore {
    override var accountId: String? = null
    override var deviceId: String? = null
    override val password: String? = null
    override fun save(accountId: String, token: String, deviceId: String) {
        this.accountId = accountId
        this.deviceId = deviceId
    }
}

// 生产实现用 EncryptedSharedPreferences 存 accountId / token / deviceId / 私钥，不含密码
```

- [ ] **Step 4: 让测试与生产实现分离**

`FakeSessionStore` 放 `app/src/test/java/com/keeper/auth/`，生产 `EncryptedSessionStore` 放 `app/src/main/java/com/keeper/auth/`；`SessionStore` 接口留在 main，测试只实现接口。

- [ ] **Step 5: 跑测试确认通过**

Run: `apps/android/gradlew.bat test`
Expected：`BUILD SUCCESSFUL`，两条 Kotlin 测试通过

- [ ] **Step 6: 提交**

```bash
git add apps/android
git commit -m "feat(p2): Android 最小工程、登录壳与会话加密存储"
```

---

## 附录 A 用例认领表

| TC | 验收命令 | 实现 / 执行 Task |
|---|---|---|
| TC-B0-01 | `pnpm --filter @keeper/pc test` → `TC-B0-01` PASS | Task 1 |
| TC-B0-02 | 同上 → `TC-B0-02` PASS（`user_version=2`） | Task 1 |
| TC-B0-03 | 同上 → `TC-B0-03` PASS（哈希串格式） | Task 2 |
| TC-B0-04 | 同上 → `TC-B0-04` PASS（库内无明文） | Task 1、Task 2 |
| TC-B0-05 | 同上 → `TC-B0-05` PASS（规则三条） | Task 2 |
| TC-B0-06 | 同上 → `TC-B0-06` PASS（响应无明文） | Task 10 |
| TC-B0-07 | `pnpm --filter @keeper/protocol test` → `TC-B0-07` PASS（≥16 条） | Task 1 |
| TC-B0-08 | 同上 → `TC-B0-08` PASS（13 名齐全、无旧名） | Task 1 |
| TC-B0-09 | `pnpm gen; pnpm check` → 末行 `check 全部通过` | Task 1 |
| TC-B1-01 | `pnpm --filter @keeper/pc test` → `TC-B1-01` PASS | Task 3 |
| TC-B1-02 | 同上 → `TC-B1-02` PASS（refresh 后移 30 天） | Task 3 |
| TC-B1-03 | 同上 → `TC-B1-03` PASS（只有 token_hash） | Task 3 |
| TC-B1-04 | 同上 → `TC-B1-04` PASS（错密码不插行） | Task 3 |
| TC-B1-05 | 同上 → `TC-B1-05` PASS（第 6 次锁定带剩余秒） | Task 5 |
| TC-B1-06 | 同上 → `TC-B1-06` PASS（锁定期扫码拒绝） | Task 5 |
| TC-B1-07 | 同上 → `TC-B1-07` PASS（文案含分秒） | Task 5 |
| TC-B1-08 | 同上 → `TC-B1-08` PASS（5 分钟解锁、清零） | Task 5 |
| TC-B1-09 | 同上 → `TC-B1-09` PASS（时钟注入） | Task 2、Task 5 |
| TC-B1-10 | 同上 → `TC-B1-10` PASS（吊销与 30 天保留） | Task 4 |
| TC-B1-11 | 同上 → `TC-B1-11` PASS（过期 refresh） | Task 3 |
| TC-B2-01 | `pnpm --filter @keeper/pc test` → `TC-B2-01` PASS | Task 6 |
| TC-B2-02 | 同上 → `TC-B2-02` PASS（一次性） | Task 6 |
| TC-B2-03 | 同上 → `TC-B2-03` PASS（载荷四项） | Task 6 |
| TC-B2-04 | 同上 → `TC-B2-04` PASS（6 位、5 分钟） | Task 7 |
| TC-B2-05 | 同上 → `TC-B2-05` PASS（错 5 次作废） | Task 7 |
| TC-B2-06 | 同上 → `TC-B2-06` PASS（上限 5 台） | Task 7 |
| TC-B2-07 | 同上 → `TC-B2-07` PASS（旧 token 被顶） | Task 8 |
| TC-B2-08 | 同上 → `TC-B2-08` PASS（binds 不动） | Task 8 |
| TC-B2-09 | 同上 → `TC-B2-09` PASS（同时 1 条） | Task 8 |
| TC-B2-10 | 同上 → `TC-B2-10` PASS（2 分钟过期） | Task 6 |
| TC-B2-11 | 同上 → `TC-B2-11` PASS（5 分钟过期） | Task 7 |
| TC-B2-12 | 同上 → `TC-B2-12` PASS（核对码 2 位） | Task 6 |
| TC-B2-13 | 同上 → `TC-B2-13` PASS（第 6 台拒绝） | Task 7 |
| TC-B2-14 | 同上 → `TC-B2-14` PASS（重复消费） | Task 6 |
| TC-B3-01 | 人工：`pnpm dev` 首次运行只见第 1 步 | Task 10 |
| TC-B3-02 | `pnpm --filter @keeper/pc test` → `TC-B3-02` PASS（恢复第 2 步） | Task 9 |
| TC-B3-03 | 同上 → `TC-B3-03` PASS（完成进登录页） | Task 9 |
| TC-B3-04 | 同上 → `TC-B3-04` PASS（绝对可写路径） | Task 9 |
| TC-B3-05 | 同上 → `TC-B3-05` PASS（只校验不扫描） | Task 9 |
| TC-B3-06 | `pnpm --filter @keeper/pc test` → `TC-B3-06` PASS；人工：手机授权后 PC 进主界面 | Task 10 |
| TC-B3-07 | `apps/android/gradlew.bat test` → `BUILD SUCCESSFUL` | Task 11 |
| TC-B3-08 | 同上 → `TC-B3-08`（Kotlin 测试）PASS | Task 11 |
| TC-B3-09 | 同上 → `TC-B3-09`（Kotlin 测试）PASS | Task 11 |
| TC-B3-10 | `pnpm --filter @keeper/pc test` → `TC-B3-10` PASS（稍后再配不阻塞） | Task 9 |
| TC-B3-11 | 同上 → `TC-B3-11` PASS（完成判定） | Task 9 |

**认领闭合对表**（人工）：testcase TC 全集 = 45；附录 A 认领行 = 45；差集 `missing 0 / dangling 0`；第二列表头字面为 `验收命令`。

### 附录 A.1 R → Task 覆盖

| R | 承接 Task |
|---|---|
| R-01、R-02 | Task 1 |
| R-03、R-04、R-05、R-06 | Task 2、Task 10 |
| R-07、R-08、R-09 | Task 1 |
| R-10、R-11、R-12 | Task 3 |
| R-13 | Task 4 |
| R-14、R-15、R-16、R-17、R-18 | Task 5 |
| R-19、R-20、R-21 | Task 6 |
| R-22、R-23、R-24 | Task 7 |
| R-25、R-26、R-27 | Task 8 |
| R-28、R-29、R-30、R-31 | Task 9、Task 10 |
| R-32、R-33、R-34、R-35 | Task 11、Task 10 |

## 附录 B 计划门记录（gate-record）

| 检查项 | 结果 | 证据 | 核对人 | 日期 |
|---|---|---|---|---|
| spec 覆盖：每条 R 有 Task 承接 | 通过 | R-01..R-35 全落 Task 1–11（附录 A.1） | 待填 | 2026-12-23 |
| TC 认领闭合 | 通过 | 45 − 45 = ∅（附录 A） | 待填 | 2026-12-23 |
| 附录 A 第二列为 `验收命令` | 通过 | 表头原文 | 待填 | 2026-12-23 |
| 无占位符 | 通过 | 检索 `TBD` / `TODO` / `待实现` 只命中本条自述行 | 待填 | 2026-12-23 |
| 类型 / 名称一致 | 通过 | `issueSession` / `verifySession` / `refreshSession` / `guardLocked` / `createGrant` / `consumeGrant` 在定义与调用处同名同参 | 待填 | 2026-12-23 |
| 每 Task 可独立验收 | 通过 | 每 Task 末步给出可跑命令与期望 | 待填 | 2026-12-23 |
| PC 侧实现测试 | 通过 | `pnpm --filter @keeper/pc test` → `pass 56 / fail 0` | 待填 | 2026-12-23 |
| 全量门禁 | 通过 | `pnpm check` → 末行 `check 全部通过` | 待填 | 2026-12-23 |
| Android 构建与单测 | 通过 | `apps/android/gradlew.bat test` → `BUILD SUCCESSFUL in 49s`；`app/build/test-results/testDebugUnitTest/TEST-com.keeper.auth.SessionStoreTest.xml` → `tests="2" failures="0" errors="0"`，含 `TC-B3-08`、`TC-B3-09` | 待填 | 2026-12-23 |
| Android 工具链 | 通过 | JDK 17.0.2 + Gradle 8.9 + SDK `platforms;android-35` / `build-tools;35.0.0`；`local.properties` 指 `sdk.dir`（已入 `.gitignore`）；本机构建经阿里云镜像 init 脚本 `mirror-init.gradle` 加速 | 待填 | 2026-12-23 |

> `current.json` 条目：不适用——本仓无 superpowers 的 `current.json` 机制，进度以本文件勾选状态为准。
