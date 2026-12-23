import test from 'node:test'
import assert from 'node:assert/strict'
import { PROTOCOL_VERSION } from '../src/version.ts'
import type { ManualDto } from '../src/dto/manual.ts'

test('TC-B1-01 协议版本为正整数语义的字符串', () => {
  assert.match(PROTOCOL_VERSION, /^\d+\.\d+$/)
})

test('TC-B1-07 手写 DTO 可被类型系统消费', () => {
  const dto: ManualDto = { deviceId: 'd-1', name: '客厅电脑' }
  assert.equal(dto.deviceId, 'd-1')
})
