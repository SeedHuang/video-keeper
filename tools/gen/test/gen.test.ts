import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generate } from '../src/index.ts'
import { OUTPUT_WHITELIST } from '../src/targets/index.ts'
import { REPO_ROOT } from '../src/write.ts'

test('TC-B1-01 TC-B1-02 生成五类产物且都在白名单内', () => {
  const results = generate()
  const outputs = results.flatMap(r => r.outputs)
  assert.equal(outputs.length, 6)
  assert.ok(
    outputs.includes('apps/pc/web/src/styles/tokens.generated.css'),
    '令牌 CSS 必须写到 web 包',
  )
  for (const o of outputs) assert.ok(OUTPUT_WHITELIST.includes(o as never), `${o} 不在白名单`)
})

test('TC-B1-03 幂等：第二次执行无 changed', () => {
  generate()
  const second = generate()
  assert.ok(second.every(r => r.changed === false))
})

test('TC-B1-04 手改后重生成复原', () => {
  const target = join(REPO_ROOT, 'packages/tokens/src/generated/tokens.generated.css')
  generate()
  const before = readFileSync(target, 'utf8')
  writeFileSync(target, '/* broken */')
  generate()
  assert.equal(readFileSync(target, 'utf8'), before)
})
