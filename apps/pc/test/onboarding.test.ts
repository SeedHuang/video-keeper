import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { completeStep, getProgress, isCompleted } from '../src/main/onboarding/progress.ts'
import { validateResourceRoot } from '../src/main/onboarding/resource-root.ts'

function db() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-p2-'))
  ensureDatabases(root)
  return new DatabaseSync(join(root, 'user.db'))
}

test('TC-B3-02 TC-B3-03 进度按已完成步骤恢复', () => {
  const d = db()
  completeStep(d, 1)
  completeStep(d, 2)
  const s = getProgress(d)
  assert.deepEqual(s.completedSteps, [1, 2])
  assert.equal(s.nextStep, 3)
  d.close()
})

test('TC-B3-04 目录校验接受绝对可写路径', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-root-'))
  assert.deepEqual(validateResourceRoot(dir), { ok: true })
})

test('TC-B3-05 第 1 步只校验不扫描：相对路径、磁盘根、主目录都拒绝', () => {
  assert.equal(validateResourceRoot('relative/path').ok, false)
  assert.equal(validateResourceRoot('C:\\').ok, false)
  assert.equal(validateResourceRoot('').ok, false)
})

test('TC-B3-10 TC-B3-11 「稍后再配」不影响完成判定', () => {
  const d = db()
  completeStep(d, 1)
  completeStep(d, 2)
  completeStep(d, 4)
  assert.equal(isCompleted(getProgress(d)), true)
  d.close()
})

test('TC-B3-11 缺目录步不算完成', () => {
  const d = db()
  completeStep(d, 2)
  completeStep(d, 4)
  assert.equal(isCompleted(getProgress(d)), false)
  d.close()
})
