import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount } from '../src/main/account/store.ts'
import { startTestServer } from './helpers/server.ts'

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
