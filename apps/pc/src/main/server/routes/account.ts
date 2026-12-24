import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { Clock } from '../../clock.ts'
import { createAccount, findAccount } from '../../account/store.ts'

export function registerAccount(app: FastifyInstance, deps: { db: DatabaseSync; clock: Clock }) {
  const { db, clock } = deps

  /** 首次引导建号：本机只允许一个管理员账号，已存在即 409（P2 四步第 2 步） */
  app.post('/api/account', async (req, reply) => {
    const body = (req.body ?? {}) as { username?: string; password?: string }
    const username = (body.username ?? '').trim()
    const password = body.password ?? ''
    if (username === '') {
      reply.code(400)
      return { error: 'E_BAD_CREDENTIAL', message: '用户名不能为空' }
    }
    if (findAccount(db, username) !== undefined) {
      reply.code(409)
      return { error: 'E_ACCOUNT_EXISTS', message: '该用户名已被占用' }
    }
    const total = (db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number }).n
    if (total > 0) {
      reply.code(409)
      return { error: 'E_ACCOUNT_EXISTS', message: '本机已有账号，请直接登录' }
    }
    const created = createAccount(db, username, password, clock.now())
    if (!created.ok) {
      reply.code(400)
      return { error: 'E_BAD_CREDENTIAL', message: created.reason }
    }
    reply.code(201)
    return { ok: true }
  })
}
