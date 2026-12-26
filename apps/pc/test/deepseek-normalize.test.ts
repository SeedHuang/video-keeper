import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clueFromPath,
  isGarbageTitle,
  normalizeQueryTitle,
  parseSyncKey,
  resolveEpisodeRootKey,
  syncEpisodeKey,
  syncKeyOf,
  syncRootKey,
  unescapeQueryTitle,
} from '../src/main/library/deepseek-sync/normalize.ts'

test('TC-DS-N1 syncKeyOf 确定性：全半角/空白/大小写/年份缺失/转义', () => {
  assert.equal(normalizeQueryTitle('  九门　Ａ  B '), '九门 a b')
  const rootA = syncRootKey('九门', 2026)
  assert.equal(rootA, 'root|九门|2026')
  assert.equal(syncRootKey('九门', null), 'root|九门|0000')
  assert.equal(syncRootKey('九门', 2026) === syncRootKey('九 门 ', 2026), false, '空白折叠为单空格仍区分')
  assert.equal(syncRootKey('A|B%c', 2024), 'root|a%7Cb%25c|2024')
  assert.equal(unescapeQueryTitle('a%7Cb%25c'), 'a|b%c')

  const ep = syncEpisodeKey(rootA, 1, 2)
  assert.equal(ep, 'episode|root|九门|2026|S01E02')
  assert.equal(syncKeyOf({ title: '九门', year: 2026, season: 1, episode: 2 }), ep)
  assert.equal(syncKeyOf({ title: '九门', year: 2026 }), rootA)
  assert.equal(syncEpisodeKey(rootA, null, 5), 'episode|root|九门|2026|S01E05', '季缺失默认 01')
  assert.equal(syncKeyOf({ title: '九门', year: 2026, episode: 2 }), syncKeyOf({ title: '九门', year: 2026, episode: 2 }))
})

test('TC-DS-N2 resolveEpisodeRootKey / parseSyncKey 往返', () => {
  const root = syncRootKey('九门', 2026)
  const ep = syncEpisodeKey(root, 2, 10)
  assert.equal(resolveEpisodeRootKey(ep), root)
  assert.equal(resolveEpisodeRootKey(root), null)
  assert.deepEqual(parseSyncKey(root), { target: 'root', title: '九门', year: 2026, season: null, episode: null })
  assert.deepEqual(parseSyncKey(ep), { target: 'episode', title: '九门', year: 2026, season: 2, episode: 10 })
  assert.equal(parseSyncKey(syncRootKey('九门', null)).year, null)
})

test('TC-DS-N3 clueFromPath 与垃圾名', () => {
  assert.deepEqual(clueFromPath('media/video/九门.E01.mkv'), {
    title: '九门',
    year: null,
    season: 1,
    episode: 1,
    isEpisode: true,
  })
  const s = clueFromPath('media/video/九门.S02E03.2026.1080p.mp4')
  assert.equal(s.title, '九门')
  assert.equal(s.year, 2026)
  assert.equal(s.season, 2)
  assert.equal(s.episode, 3)
  assert.equal(clueFromPath('media/video/纪录片.mp4').isEpisode, false)

  // 中文数字季集 / 下划线 / 父目录季集 / 欧美 0day 均按名称模式识别
  assert.deepEqual(clueFromPath('media/video/九门_第一季_第三集.mp4'), {
    title: '九门',
    year: null,
    season: 1,
    episode: 3,
    isEpisode: true,
  })
  assert.deepEqual(clueFromPath('media/video/九门/第一季/第03集.mp4'), {
    title: '九门',
    year: null,
    season: 1,
    episode: 3,
    isEpisode: true,
  })
  const western = clueFromPath('media/video/The.Blacklist.S08E01.1080p.WEB.h264-cakes.mkv')
  assert.equal(western.title, 'the blacklist')
  assert.equal(western.season, 8)
  assert.equal(western.episode, 1)
  assert.equal(western.isEpisode, true)

  assert.equal(isGarbageTitle(''), true)
  assert.equal(isGarbageTitle('123--__'), true)
  assert.equal(isGarbageTitle('a'), true)
  assert.equal(isGarbageTitle('九门'), false)
})
