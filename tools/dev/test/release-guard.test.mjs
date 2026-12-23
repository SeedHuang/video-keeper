import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '../../..')

test('TC-B0-06 只留配置，不产安装包', () => {
  const cfg = join(ROOT, 'electron-builder.yml')
  assert.ok(existsSync(cfg), 'electron-builder.yml 不存在')
  assert.match(readFileSync(cfg, 'utf8'), /appId:\s*com\.keeper\.desktop/)
  const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const scripts = JSON.stringify(root.scripts)
  assert.ok(!/electron-builder/.test(scripts), '根脚本不应包含打包步骤')
})
