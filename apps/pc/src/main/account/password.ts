import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const N = 16384
const R = 8
const P = 1
const KEYLEN = 32
const SALTLEN = 16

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

export function validatePassword(username: string, pw: string): { ok: true } | { ok: false; reason: string } {
  if (pw.length < 8) return { ok: false, reason: '密码至少 8 位' }
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return { ok: false, reason: '需同时含字母与数字' }
  if (pw === username) return { ok: false, reason: '不能与用户名相同' }
  return { ok: true }
}
