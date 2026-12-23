import test from 'node:test'
import assert from 'node:assert/strict'
import { CRAWLER_ENTRY } from '../src/index.ts'

test('TC-B0-03 crawler 包可被类型检查与测试加载', () => {
  assert.equal(CRAWLER_ENTRY, 'crawler-entry')
})
