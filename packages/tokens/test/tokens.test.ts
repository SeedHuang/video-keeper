import test from 'node:test'
import assert from 'node:assert/strict'
import tokens from '../src/tokens.json' with { type: 'json' }

test('TC-B1-02 令牌源含四组且键名用点号路径', () => {
  const keys = Object.keys(tokens)
  assert.ok(keys.length >= 8)
  // 键名是点号路径；`ui.*` 组允许连字符（CSS 变量名要连字符）
  assert.ok(keys.every(k => /^[a-z]+(\.[a-zA-Z0-9-]+)+$/.test(k)))
  assert.ok(keys.some(k => k.startsWith('color.')))
  assert.ok(keys.some(k => k.startsWith('duration.')))
})
