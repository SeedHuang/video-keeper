import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldQuitOnClose } from '../src/main/shell-state.ts'

test('TC-B3-05 TC-B3-07 关窗是否真退出由 isQuitting 与 hasTray 决定', () => {
  assert.equal(shouldQuitOnClose({ isQuitting: false, hasTray: true }), false)
  assert.equal(shouldQuitOnClose({ isQuitting: true, hasTray: true }), true)
  assert.equal(shouldQuitOnClose({ isQuitting: false, hasTray: false }), true)
})
