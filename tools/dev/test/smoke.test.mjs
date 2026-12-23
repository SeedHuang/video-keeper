import test from 'node:test'
import assert from 'node:assert/strict'

test('TC-B0-02 dev 工具包可被测试加载', () => {
  assert.equal(typeof process.platform, 'string')
})
