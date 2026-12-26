import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { scanAll } from '../src/main/library/scan.ts'
import { bindAll } from '../src/main/library/bind.ts'
import { parseMediaName } from '../src/main/library/identity.ts'

test('TC-015 no guess on unknown formats', () => {
  const fixtures = ['九门 花絮.mkv', '九门.2024.1080p.mkv', '九门 第1话.mkv']
  for (const name of fixtures) {
    const parsed = parseMediaName(name)
    assert.equal(parsed.season, null, `no guess on unknown: ${name} season`)
    assert.equal(parsed.episode, null, `no guess on unknown: ${name} episode`)
  }
  assert.equal(parseMediaName('九门 花絮.mkv').title, '九门 花絮', 'no guess on unknown: 标题保留原样')
  assert.equal(parseMediaName('九门 第1话.mkv').title, '九门 第1话', 'no guess on unknown: 第1话 不截断')
  assert.equal(parseMediaName('九门.2024.1080p.mkv').year, 2024, 'no guess on unknown: 年份照常识别')

  const root = mkdtempSync(join(tmpdir(), 'keeper-identity-'))
  for (const d of ['media/video', 'media/audio', 'media/subtitles']) {
    mkdirSync(join(root, ...d.split('/')), { recursive: true })
  }
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  // 第 1 话 已由新的名称解析器识别为剧集单集，见 TC-NAME-B3；此处验证真正无结构的花絮/电影文件名不建分组
  for (const name of ['九门 花絮.mkv', '九门.2024.1080p.mkv']) {
    writeFileSync(join(root, 'media', 'video', name), Buffer.alloc(1024))
  }
  scanAll(db, root)
  bindAll(db, Date.now())
  const groupNodes = (
    db.prepare("SELECT COUNT(*) AS c FROM library_ip WHERE kind IN ('tvseries','season')").get() as { c: number }
  ).c
  assert.equal(groupNodes, 0, 'no guess on unknown: 不新建分组节点')
  const episodes = (db.prepare("SELECT COUNT(*) AS c FROM library_ip WHERE kind = 'episode'").get() as { c: number }).c
  assert.equal(episodes, 0, 'no guess on unknown: 不建 episode 节点')
  db.close()
})

test('TC-016 resolution not episode', () => {
  const a = parseMediaName('九门.2024.1080p.x264.mkv')
  assert.equal(a.episode, null, 'resolution not episode: 1080p 不当集号')
  assert.equal(a.year, 2024, 'resolution not episode: year = 2024')
  assert.equal(a.title, '九门', 'resolution not episode: 清洗 release 词')

  const b = parseMediaName('九门.H.264.E10.mkv')
  assert.equal(b.episode, 10, 'resolution not episode: 真集号 10')
  assert.notEqual(b.episode, 264, 'resolution not episode: 不得为 264')
  assert.ok(!b.title.includes('H.264'), 'title 不含 H.264 残留')
  assert.ok(!b.title.includes('264'), 'title 不含 264 残留')
  assert.equal(b.season, 1, '无季号落虚拟第 1 季')

  const c = parseMediaName('1917.2019.2160p.mkv')
  assert.equal(c.episode, null, 'resolution not episode: 2160 不当集号')
  assert.equal(c.year, 2019, 'resolution not episode: 不把 1917 当年份，取 2019')
  assert.equal(c.title, '1917', 'resolution not episode: 标题保留 1917')

  // 边界：带 p 后缀分辨率与编码串混排
  const d = parseMediaName('九门.1080p.x265.mkv')
  assert.equal(d.episode, null, 'resolution not episode: x265 不当集号')
  assert.equal(d.year, null, 'resolution not episode: 无年份时 year = null')
})

test('TC-016b EP 前缀集号识别', () => {
  const a = parseMediaName('九门.EP01.mkv')
  assert.equal(a.title, '九门')
  assert.equal(a.season, 1)
  assert.equal(a.episode, 1)
  const b = parseMediaName('九门 EP02.mkv')
  assert.equal(b.title, '九门')
  assert.equal(b.season, 1)
  assert.equal(b.episode, 2)
})
