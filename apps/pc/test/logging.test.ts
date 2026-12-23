import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLogger } from '../src/main/logging/logger.ts'
import { redact } from '../src/main/logging/redact.ts'

function readLog(root: string): string {
  const dir = join(root, 'logs')
  const files = readdirSync(dir)
  return readFileSync(join(dir, files[0]), 'utf8')
}

test('TC-B2-05 日志落盘且文件名含日期', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-log-'))
  createLogger({ root }).info('hello')
  const files = readdirSync(join(root, 'logs'))
  assert.ok(files.length >= 1)
  assert.match(files[0], /^keeper-\d{8}\.log$/)
})

test('TC-B2-06 明文 token 不落盘', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-log-'))
  createLogger({ root }).info('login token=SECRET123 done')
  const text = readLog(root)
  assert.ok(!text.includes('SECRET123'))
  assert.ok(text.includes('token=***'))
})

test('TC-B2-07 结构化上下文与错误对象都被脱敏', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-log-'))
  createLogger({ root }).info('ctx', { token: 'SECRET456', nested: { password: 'p@ss' } })
  const text = readLog(root)
  assert.ok(!text.includes('SECRET456'))
  assert.ok(!text.includes('p@ss'))
  assert.ok(text.includes('***'))
  assert.equal((redact({ authorization: 'Bearer x' }) as Record<string, unknown>).authorization, '***')
  assert.deepEqual(redact(new Error('token=SECRET789')), { name: 'Error', message: 'token=***' })
})

test('TC-B2-13 跨启动追加而非覆盖', () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-log-'))
  createLogger({ root }).info('first')
  createLogger({ root }).info('second')
  const text = readLog(root)
  assert.ok(text.includes('first') && text.includes('second'))
})
