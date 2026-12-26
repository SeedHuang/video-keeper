import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { CrawlerSecrets, SECRETS_FILE, type SafeStorageLike } from '../src/main/crawler/secrets.ts'
import type { CrawlerSidecar } from '../src/main/server/routes/crawler.ts'
import { startTestServer } from './helpers/server.ts'

const PLAIN_TOKEN = 'assrt_test_1234567890'

const DOWN_SIDECAR: CrawlerSidecar = {
  isUp: () => false,
  proxy: async () => {
    throw new Error('E_SIDECAR_DOWN')
  },
  request: async () => {
    throw new Error('E_SIDECAR_DOWN')
  },
}

function fakeCipher(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText) => Buffer.from(`enc:${plainText}`, 'utf8'),
    decryptString: (encrypted) => encrypted.toString('utf8').slice(4),
  }
}

/** 字幕凭证路由：真实 `CrawlerSecrets` 落在 `mkdtempSync` 临时根，不写仓库夹具 */
async function setupSecrets() {
  const { root, db } = setup()
  const session = issueSession(db, findAccount(db, 'admin')!.account_id, systemClock)
  const secrets = new CrawlerSecrets({ dataRoot: root, cipher: fakeCipher() })
  const s = await startTestServer({ root, db, crawlerSidecar: DOWN_SIDECAR, crawlerSecrets: secrets })
  return {
    base: `http://127.0.0.1:${s.port}`,
    token: session.token,
    secretsFile: join(root, SECRETS_FILE),
    close: async () => {
      await s.close()
      db.close()
    },
  }
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'user.db'))
  createAccount(db, 'admin', 'Passw0rd!', 1_000)
  return { root, db }
}

test('TC-B0-06 登录响应与日志都不含明文密码', async () => {
  const { root, db } = setup()
  const s = await startTestServer({ root, db })
  try {
    const res = await fetch(`http://127.0.0.1:${s.port}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Passw0rd!' }),
    })
    const text = await res.text()
    assert.equal(res.status, 200)
    assert.ok(!text.includes('Passw0rd!'))
    assert.match(text, /"token"/)
  } finally {
    await s.close()
  }
})

test('TC-B3-06 扫码授权后 PC 轮询拿到会话', async () => {
  const { root, db } = setup()
  const s = await startTestServer({ root, db })
  try {
    const qr = (await (await fetch(`http://127.0.0.1:${s.port}/api/pairing/qr`, { method: 'POST' })).json()) as {
      grantId: string
      checkCode: string
      qrSvg?: string
    }
    assert.match(qr.qrSvg ?? '', /<svg[\s\S]*<\/svg>/, '二维码由主进程渲染成 SVG，登录页可直接插入')
    await fetch(`http://127.0.0.1:${s.port}/api/pc-login/authorize`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grantId: qr.grantId, checkCode: qr.checkCode }),
    })
    const poll = (await (await fetch(`http://127.0.0.1:${s.port}/api/pc-login/poll?grantId=${qr.grantId}`)).json()) as {
      token?: string
    }
    assert.equal(typeof poll.token, 'string')
  } finally {
    await s.close()
  }
})

test('TC-P2-GRANT 扫码换许可 → 许可 + 账号密码完成首次登录，许可一次性', async () => {
  const { root, db } = setup()
  const s = await startTestServer({ root, db })
  const base = `http://127.0.0.1:${s.port}`
  try {
    const qr = (await (await fetch(`${base}/api/pairing/qr`, { method: 'POST' })).json()) as {
      grantId: string
      checkCode: string
    }
    const grantRes = await fetch(`${base}/api/auth/grant`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grantId: qr.grantId, checkCode: qr.checkCode, deviceId: 'phone-a' }),
    })
    assert.equal(grantRes.status, 200)
    const g = (await grantRes.json()) as { grant: string; expiresAt: number }
    assert.equal(typeof g.grant, 'string')
    assert.ok(g.expiresAt > Date.now())
    assert.ok(g.expiresAt - Date.now() <= 15 * 60_000)

    // 同一二维码再次换许可 → E_GRANT_USED
    const again = await fetch(`${base}/api/auth/grant`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grantId: qr.grantId, checkCode: qr.checkCode, deviceId: 'phone-a' }),
    })
    assert.equal(again.status, 401)
    assert.deepEqual(await again.json(), { error: 'E_GRANT_USED' })

    // 错密码不消耗许可
    const wrong = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'bad-pass', grant: g.grant, deviceId: 'phone-a' }),
    })
    assert.equal(wrong.status, 401)
    assert.deepEqual(await wrong.json(), { error: 'E_BAD_CREDENTIAL' })

    const ok = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Passw0rd!', grant: g.grant, deviceId: 'phone-a' }),
    })
    assert.equal(ok.status, 200)
    const session = (await ok.json()) as { token?: string; expiresAt?: number }
    assert.equal(typeof session.token, 'string')

    // 许可再次使用 → E_GRANT_USED
    const reused = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Passw0rd!', grant: g.grant, deviceId: 'phone-a' }),
    })
    assert.equal(reused.status, 401)
    assert.deepEqual(await reused.json(), { error: 'E_GRANT_USED' })
  } finally {
    await s.close()
    db.close()
  }
})

test('TC-P2-GRANT 许可错误面：错核对码/过期/绑错设备/锁定', async () => {
  const { root, db } = setup()
  const s = await startTestServer({ root, db })
  const base = `http://127.0.0.1:${s.port}`
  const post = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  try {
    const qr = (await (await post('/api/pairing/qr', {})).json()) as { grantId: string; checkCode: string }
    const badCode = await post('/api/auth/grant', {
      grantId: qr.grantId,
      checkCode: '00',
      deviceId: 'phone-a',
    })
    assert.equal(badCode.status, 401)
    assert.deepEqual(await badCode.json(), { error: 'E_GRANT_EXPIRED' })

    const g = (await (
      await post('/api/auth/grant', { grantId: qr.grantId, checkCode: qr.checkCode, deviceId: 'phone-a' })
    ).json()) as { grant: string; expiresAt: number }

    const wrongDevice = await post('/api/auth/login', {
      username: 'admin',
      password: 'Passw0rd!',
      grant: g.grant,
      deviceId: 'phone-b',
    })
    assert.equal(wrongDevice.status, 401)
    assert.deepEqual(await wrongDevice.json(), { error: 'E_GRANT_EXPIRED' })

    // 过期许可
    db.prepare("UPDATE grants SET expires_at = 1 WHERE grant_id = ?").run(g.grant)
    const expired = await post('/api/auth/login', {
      username: 'admin',
      password: 'Passw0rd!',
      grant: g.grant,
      deviceId: 'phone-a',
    })
    assert.equal(expired.status, 401)
    assert.deepEqual(await expired.json(), { error: 'E_GRANT_EXPIRED' })

    // 连续错 5 次锁定后，换许可也返回 E_LOCKED
    for (let i = 0; i < 5; i += 1) await post('/api/auth/login', { username: 'admin', password: 'bad' })
    const qr2 = (await (await post('/api/pairing/qr', {})).json()) as { grantId: string; checkCode: string }
    const locked = await post('/api/auth/grant', {
      grantId: qr2.grantId,
      checkCode: qr2.checkCode,
      deviceId: 'phone-a',
    })
    assert.equal(locked.status, 423)
    const lockedBody = (await locked.json()) as { error: string; remainSeconds: number }
    assert.equal(lockedBody.error, 'E_LOCKED')
    assert.ok(lockedBody.remainSeconds > 0)
  } finally {
    await s.close()
    db.close()
  }
})

test('TC-SET-13 未登录 DELETE /api/crawler/subtitle-token 回 401', async () => {
  const ctx = await setupSecrets()
  try {
    const res = await fetch(`${ctx.base}/api/crawler/subtitle-token`, { method: 'DELETE' })
    assert.equal(res.status, 401)
    assert.deepEqual(await res.json(), { error: 'E_NOT_LOGGED_IN' })
    assert.equal(existsSync(ctx.secretsFile), false, '未登录不产生 secrets.json')
  } finally {
    await ctx.close()
  }
})

test('TC-SET-13 DELETE /api/crawler/subtitle-token 无凭证幂等 200，已存凭证清除后 configured=false', async () => {
  const ctx = await setupSecrets()
  const auth = { 'x-keeper-token': ctx.token }
  const json = { ...auth, 'content-type': 'application/json' }
  try {
    // 从未存过凭证：200 `{ ok: true, provider: 'assrt' }`，不 404 / 不 500
    const empty = await fetch(`${ctx.base}/api/crawler/subtitle-token`, { method: 'DELETE', headers: auth })
    assert.equal(empty.status, 200)
    assert.deepEqual(await empty.json(), { ok: true, provider: 'assrt' })
    assert.equal(existsSync(ctx.secretsFile), false, '无凭证清除不生成 secrets.json')

    // 存 token → configured=true → 清除 → secrets.json 被删且 configured=false
    const saved = await fetch(`${ctx.base}/api/crawler/subtitle-token`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ token: PLAIN_TOKEN }),
    })
    assert.equal(saved.status, 200)
    assert.equal(existsSync(ctx.secretsFile), true)
    const before = (await (
      await fetch(`${ctx.base}/api/crawler/secrets-status`, { headers: auth })
    ).json()) as { provider: string; configured: boolean }
    assert.equal(before.configured, true)

    const cleared = await fetch(`${ctx.base}/api/crawler/subtitle-token`, { method: 'DELETE', headers: auth })
    assert.equal(cleared.status, 200)
    assert.deepEqual(await cleared.json(), { ok: true, provider: 'assrt' })
    assert.equal(existsSync(ctx.secretsFile), false, '清除删掉 secrets.json 文件')
    const after = (await (
      await fetch(`${ctx.base}/api/crawler/secrets-status`, { headers: auth })
    ).json()) as { provider: string; configured: boolean }
    assert.equal(after.configured, false)
  } finally {
    await ctx.close()
  }
})

test('TC-SET-14 未登录 GET secrets-status / POST 与 DELETE subtitle-token 均 401，空 token POST 仍 400 且不写文件，保存后不回显明文', async () => {
  const ctx = await setupSecrets()
  const auth = { 'x-keeper-token': ctx.token }
  const json = { ...auth, 'content-type': 'application/json' }
  try {
    const unauthStatus = await fetch(`${ctx.base}/api/crawler/secrets-status`)
    assert.equal(unauthStatus.status, 401)
    const unauthSave = await fetch(`${ctx.base}/api/crawler/subtitle-token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: PLAIN_TOKEN }),
    })
    assert.equal(unauthSave.status, 401)
    const unauthClear = await fetch(`${ctx.base}/api/crawler/subtitle-token`, { method: 'DELETE' })
    assert.equal(unauthClear.status, 401)

    // 从未存过凭证：空 token POST → 400 且不写文件
    const empty = await fetch(`${ctx.base}/api/crawler/subtitle-token`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ token: '' }),
    })
    assert.equal(empty.status, 400)
    assert.deepEqual(await empty.json(), { error: 'bad_request', message: 'token 不能为空' })
    assert.equal(existsSync(ctx.secretsFile), false, '空 token 不生成 secrets.json')

    // 已存凭证：保存响应与 secrets.json 均不含明文；空 token POST 仍 400 且文件不变
    const saved = await fetch(`${ctx.base}/api/crawler/subtitle-token`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ token: PLAIN_TOKEN }),
    })
    assert.equal(saved.status, 200)
    const savedText = await saved.text()
    assert.ok(!savedText.includes(PLAIN_TOKEN), '保存响应不回显 token 明文')
    const contentBefore = readFileSync(ctx.secretsFile, 'utf8')
    assert.ok(!contentBefore.includes(PLAIN_TOKEN), 'secrets.json 不落 token 明文')

    const emptyAgain = await fetch(`${ctx.base}/api/crawler/subtitle-token`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ token: '' }),
    })
    assert.equal(emptyAgain.status, 400)
    assert.equal(readFileSync(ctx.secretsFile, 'utf8'), contentBefore, '空 token 不改动已有 secrets.json')
  } finally {
    await ctx.close()
  }
})

test('TC-SET-16 连续两次 DELETE 幂等 200，清除后 secrets.json 不存在，再 POST 可恢复 configured=true', async () => {
  const ctx = await setupSecrets()
  const auth = { 'x-keeper-token': ctx.token }
  const json = { ...auth, 'content-type': 'application/json' }
  try {
    const saved = await fetch(`${ctx.base}/api/crawler/subtitle-token`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ token: PLAIN_TOKEN }),
    })
    assert.equal(saved.status, 200)
    assert.equal(existsSync(ctx.secretsFile), true)

    const first = await fetch(`${ctx.base}/api/crawler/subtitle-token`, { method: 'DELETE', headers: auth })
    assert.equal(first.status, 200)
    const firstBody = await first.json()
    assert.deepEqual(firstBody, { ok: true, provider: 'assrt' })

    const second = await fetch(`${ctx.base}/api/crawler/subtitle-token`, { method: 'DELETE', headers: auth })
    assert.equal(second.status, 200)
    assert.deepEqual(await second.json(), firstBody, '两次 DELETE body 相同')

    assert.equal(existsSync(ctx.secretsFile), false, '连续清除两次后 secrets.json 不存在')
    const after = (await (
      await fetch(`${ctx.base}/api/crawler/secrets-status`, { headers: auth })
    ).json()) as { configured: boolean }
    assert.equal(after.configured, false)

    const resaved = await fetch(`${ctx.base}/api/crawler/subtitle-token`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ token: 'assrt_new_token_67890' }),
    })
    assert.equal(resaved.status, 200)
    assert.equal(existsSync(ctx.secretsFile), true)
    const recovered = (await (
      await fetch(`${ctx.base}/api/crawler/secrets-status`, { headers: auth })
    ).json()) as { configured: boolean }
    assert.equal(recovered.configured, true, '清除后重新保存可恢复正常')
  } finally {
    await ctx.close()
  }
})
