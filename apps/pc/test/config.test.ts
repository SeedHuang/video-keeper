import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { atomicWriteJson, tempPathFor } from '../src/main/config/atomic-json.ts'
import { ConfigError, DEFAULT_SETTINGS, createConfigService } from '../src/main/config/settings.ts'
import { getWhitelist } from '../src/main/config/whitelist.ts'
import { validateResourceRoot } from '../src/main/onboarding/resource-root.ts'

const newRoot = () => mkdtempSync(join(tmpdir(), 'keeper-cfg-'))

test('TC-B0-05 PCSettings 六键读写、原子写、.bak 保留', () => {
  const root = newRoot()
  const media = mkdtempSync(join(tmpdir(), 'keeper-media-'))
  const svc = createConfigService({ root })

  svc.updateSettings({ resourcePath: media, syncPort: 7311, maxLoginAttempts: 6, lockoutMinutes: 7, notifySync: false, notifyCrawl: true })
  const read = svc.getSettings()
  assert.equal(read.resourcePath, media)
  assert.equal(read.syncPort, 7311)
  assert.equal(read.maxLoginAttempts, 6)
  assert.equal(read.lockoutMinutes, 7)
  assert.equal(read.notifySync, false)
  assert.equal(read.notifyCrawl, true)

  // 原子写：中间产物名必不等于目标名，且成功后不留残骸
  assert.notEqual(tempPathFor(svc.path), svc.path)
  assert.equal(readdirSync(root).filter((f) => f.endsWith('.tmp')).length, 0)

  const before = readFileSync(svc.path, 'utf8')
  svc.updateSettings({ syncPort: 7312 })
  const bak = readFileSync(`${svc.path}.bak`, 'utf8')
  assert.equal(bak, before, '.bak 应是上一次写入前的版本')
  assert.equal(JSON.parse(readFileSync(svc.path, 'utf8')).syncPort, 7312)
})

test('TC-B0-05b 原子写失败不留中间产物且保留旧内容', () => {
  const root = newRoot()
  const path = join(root, 'atomic.json')
  atomicWriteJson(path, { a: 1 })

  const circular: Record<string, unknown> = {}
  circular.self = circular
  assert.throws(() => atomicWriteJson(path, circular))
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).a, 1)
  assert.equal(readdirSync(root).filter((f) => f.endsWith('.tmp')).length, 0)
})

test('TC-B0-06 白名单六项单一源、不可编辑', () => {
  const six = getWhitelist()
  assert.deepEqual([...six].sort(), [
    'config',
    'ipinfo/data',
    'ipinfo/images',
    'media/audio',
    'media/subtitles',
    'media/video',
  ])
  const copy = getWhitelist() as string[]
  copy.push('media/hack')
  assert.equal(getWhitelist().length, 6, '返回副本，改副本不能污染源')
})

test('TC-B0-07 根目录六条校验逐条被拦且错误可区分', () => {
  const home = process.env.USERPROFILE ?? ''
  const installDir = join(process.env.LOCALAPPDATA ?? 'C:\\Users\\Public', 'Programs', 'keeper', 'media')
  const cases = [
    { input: 'relative/path', reason: 'not_absolute' },
    { input: 'D:\\NoSuchDir-9527-p3', reason: 'not_found' },
    { input: 'D:\\', reason: 'disk_root' },
    { input: home, reason: 'home_dir' },
    { input: installDir, reason: 'install_dir' },
  ]
  const seen = new Set<string>()
  for (const c of cases) {
    const r = validateResourceRoot(c.input)
    assert.equal(r.ok, false, `${c.input} 应被拒`)
    if (!r.ok) {
      assert.equal(r.reason, c.reason, `${c.input} 的原因`)
      seen.add(r.code)
    }
  }
  const ok = mkdtempSync(join(tmpdir(), 'keeper-ro-'))
  const ro = validateResourceRoot(ok, () => false)
  assert.equal(ro.ok, false)
  if (!ro.ok) {
    assert.equal(ro.reason, 'not_writable')
    assert.equal(ro.code, 'E_READONLY')
  }
  seen.add('E_READONLY')
  assert.deepEqual([...seen].sort(), ['E_PATH_NOT_ALLOWED', 'E_PATH_NOT_FOUND', 'E_READONLY'])

  // 校验失败不写入
  const svc = createConfigService({ root: newRoot() })
  const failed = validateResourceRoot('relative/path')
  assert.equal(failed.ok, false)
  assert.equal(svc.getSettings().resourcePath, null)
})

test('TC-B0-08 未设置目录：getResourceRoot 抛 E_NO_RESOURCE', () => {
  const svc = createConfigService({ root: newRoot() })
  try {
    svc.getResourceRoot()
    assert.fail('应当抛出 E_NO_RESOURCE')
  } catch (err) {
    assert.ok(err instanceof ConfigError)
    assert.equal((err as ConfigError).code, 'E_NO_RESOURCE')
  }
})

test('TC-B0-09 未知键保留、类型不符回退默认值并告警', () => {
  const root = newRoot()
  writeFileSync(
    join(root, 'config.json'),
    JSON.stringify({ futureKey: 1, maxLoginAttempts: '5', lockoutMinutes: 9 }),
    'utf8',
  )
  const warns: string[] = []
  const svc = createConfigService({ root, logger: { warn: (m) => warns.push(m) } })

  const s = svc.getSettings()
  assert.equal(s.maxLoginAttempts, DEFAULT_SETTINGS.maxLoginAttempts, '类型不符应回退默认值')
  assert.equal(s.lockoutMinutes, 9, '合法键沿用文件值')
  assert.ok(warns.length >= 1, '应至少有一条告警')

  const media = mkdtempSync(join(tmpdir(), 'keeper-media-'))
  svc.updateSettings({ resourcePath: media })
  const onDisk = JSON.parse(readFileSync(join(root, 'config.json'), 'utf8'))
  assert.equal(onDisk.futureKey, 1, '未知键必须保留')
  assert.equal(onDisk.resourcePath, media)
})

test('TC-B0-10 config.json 损坏的两级回退 + 只在写成功后广播', () => {
  const root = newRoot()
  const path = join(root, 'config.json')
  writeFileSync(`${path}.bak`, JSON.stringify({ lockoutMinutes: 9 }), 'utf8')
  writeFileSync(path, '{', 'utf8')

  const svc = createConfigService({ root })
  assert.equal(svc.getSettings().lockoutMinutes, 9, '应回退到 .bak 的值')
  assert.doesNotThrow(() => JSON.parse(readFileSync(path, 'utf8')), 'config.json 应被修复为合法 JSON')

  writeFileSync(path, '{', 'utf8')
  writeFileSync(`${path}.bak`, '{', 'utf8')
  const svc2 = createConfigService({ root })
  assert.deepEqual(svc2.getSettings(), DEFAULT_SETTINGS, '两级都坏时用默认值')

  // 广播：成功 1 次，失败 0 次
  let events = 0
  svc2.onConfigChanged(() => {
    events += 1
  })
  assert.throws(() => svc2.updateSettings({ resourcePath: 'relative/nope' }))
  assert.equal(events, 0, '校验失败不应广播')
  const media = mkdtempSync(join(tmpdir(), 'keeper-media-'))
  svc2.updateSettings({ resourcePath: media })
  assert.equal(events, 1, '成功写入应广播一次')
  assert.ok(existsSync(join(root, 'config.json')))
})

test('TC-COVER-CFG 酷狗封面兜底默认关闭，可开关并持久化', () => {
  const root = newRoot()
  const svc = createConfigService({ root })
  assert.equal(DEFAULT_SETTINGS.kugouCoverFallback, false)
  assert.equal(svc.getSettings().kugouCoverFallback, false)
  svc.updateSettings({ kugouCoverFallback: true })
  assert.equal(svc.getSettings().kugouCoverFallback, true)
  const onDisk = JSON.parse(readFileSync(join(root, 'config.json'), 'utf8')) as { kugouCoverFallback?: boolean }
  assert.equal(onDisk.kugouCoverFallback, true)
  const reloaded = createConfigService({ root })
  assert.equal(reloaded.getSettings().kugouCoverFallback, true)
  reloaded.updateSettings({ kugouCoverFallback: false })
  assert.equal(reloaded.getSettings().kugouCoverFallback, false)
})
