import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { generate } from '../src/index.ts'
import { assertWhitelisted } from '../src/targets/index.ts'
import { REPO_ROOT } from '../src/write.ts'

test('TC-B1-07 手写 DTO 不被生成器覆盖', () => {
  const p = join(REPO_ROOT, 'packages/protocol/src/dto/manual.ts')
  const before = readFileSync(p, 'utf8')
  generate()
  assert.equal(readFileSync(p, 'utf8'), before)
  assert.ok(!existsSync(join(REPO_ROOT, 'packages/protocol/src/dto/generated')))
})

test('TC-B1-08 白名单外路径直接抛错', () => {
  assert.throws(() => assertWhitelisted('packages/protocol/src/dto/manual.ts'), /白名单/)
})
