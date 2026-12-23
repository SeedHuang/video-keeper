import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { hashPassword, validatePassword, verifyPassword } from './password.ts'

export interface AccountRow {
  account_id: string
  username: string
  password_hash: string
}

export function createAccount(db: DatabaseSync, username: string, pw: string, now: number) {
  const v = validatePassword(username, pw)
  if (!v.ok) return v
  db.prepare('INSERT INTO accounts (account_id, username, password_hash, created_at) VALUES (?,?,?,?)')
    .run(randomUUID(), username, hashPassword(pw), now)
  return { ok: true as const }
}

export function findAccount(db: DatabaseSync, username: string): AccountRow | undefined {
  return db.prepare('SELECT account_id, username, password_hash FROM accounts WHERE username = ?')
    .get(username) as AccountRow | undefined
}

export function checkLogin(db: DatabaseSync, username: string, pw: string): AccountRow | null {
  const row = findAccount(db, username)
  if (!row || !verifyPassword(pw, row.password_hash)) return null
  return row
}
