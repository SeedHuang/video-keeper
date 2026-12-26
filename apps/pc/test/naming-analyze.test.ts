import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeCollection, analyzeMediaPath, parseNumberToken } from '../src/main/library/naming/index.ts'

test('TC-NAME-N1 中文数字解析', () => {
  assert.equal(parseNumberToken('三'), 3)
  assert.equal(parseNumberToken('十'), 10)
  assert.equal(parseNumberToken('十二'), 12)
  assert.equal(parseNumberToken('二十三'), 23)
  assert.equal(parseNumberToken('一百零五'), 105)
  assert.equal(parseNumberToken('两'), 2)
  assert.equal(parseNumberToken('03'), 3)
  assert.equal(parseNumberToken('abc'), null)
  assert.equal(parseNumberToken(''), null)
})

test('TC-NAME-A1 中文下划线命名：九门_第一季_第三集.mp4', () => {
  const r = analyzeMediaPath('九门_第一季_第三集.mp4')
  assert.equal(r.title, '九门')
  assert.equal(r.normalizedTitle, '九门')
  assert.equal(r.season, 1)
  assert.equal(r.episode, 3)
  assert.equal(r.episodeEnd, null)
  assert.equal(r.year, null)
  assert.equal(r.shapeHint, 'tvseries')
  assert.equal(r.templateId, 'cn_season_episode')
  assert.equal(r.usedParentDir, false)
  assert.ok(r.confidence >= 0.7)
})

test('TC-NAME-A2 九门.E01 系列：单文件解析与集号归组', () => {
  const paths = ['九门.E01.mkv', '九门.E20.mkv', '九门.E26.mkv', '九门.E29.mkv']
  const parsed = paths.map((p) => analyzeMediaPath(p))
  for (const [i, p] of parsed.entries()) {
    assert.equal(p.title, '九门')
    assert.equal(p.episode, [1, 20, 26, 29][i])
    assert.equal(p.season, null)
    assert.equal(p.shapeHint, 'tvseries')
  }
  const col = analyzeCollection(paths)
  assert.equal(col.ungrouped.length, 0)
  assert.equal(col.works.length, 1)
  const work = col.works[0]
  assert.equal(work.title, '九门')
  assert.equal(work.shapeHint, 'tvseries')
  assert.deepEqual(work.episodeNumbers, [1, 20, 26, 29])
  assert.equal(work.episodes.length, 4)
  assert.deepEqual(work.templateIds, ['episode_marker'])
})

test('TC-NAME-A3 混合命名归到同一作品：S01E01 与 第一季第三集', () => {
  const col = analyzeCollection(['九门.S01E01.1080p.mkv', '九门_第一季_第三集.mp4'])
  assert.equal(col.works.length, 1)
  const work = col.works[0]
  assert.equal(work.title, '九门')
  assert.deepEqual(work.episodeNumbers, [1, 3])
  assert.ok(work.templateIds.includes('sxxeyy'))
  assert.ok(work.templateIds.includes('cn_season_episode'))
})

test('TC-NAME-A4 中文集号/范围/全N集', () => {
  const twelve = analyzeMediaPath('九门 第十二集.mp4')
  assert.equal(twelve.title, '九门')
  assert.equal(twelve.episode, 12)
  assert.equal(twelve.shapeHint, 'tvseries')

  const range = analyzeMediaPath('九门_第1-2集.mp4')
  assert.equal(range.title, '九门')
  assert.equal(range.episode, 1)
  assert.equal(range.episodeEnd, 2)

  const complete = analyzeMediaPath('九门 全36集.mp4')
  assert.equal(complete.title, '九门')
  assert.equal(complete.episode, null)
  assert.equal(complete.completeEpisodes, 36)
  assert.equal(complete.shapeHint, 'tvseries')
  assert.equal(complete.templateId, 'complete_episodes')

  const col = analyzeCollection(['九门 全36集.mp4'])
  assert.equal(col.works[0].episodeNumbers.length, 36)
  assert.equal(col.works[0].episodeNumbers[0], 1)
  assert.equal(col.works[0].episodeNumbers[35], 36)
})

test('TC-NAME-A5 欧美 0day 命名：标题/季集/集标题/技术词/压制组', () => {
  const blacklist = analyzeMediaPath('The.Blacklist.S08E01.1080p.WEB.h264-cakes[EZTVx.to].mkv')
  assert.equal(blacklist.title, 'The Blacklist')
  assert.equal(blacklist.season, 8)
  assert.equal(blacklist.episode, 1)
  assert.equal(blacklist.year, null)
  assert.equal(blacklist.shapeHint, 'tvseries')
  assert.equal(blacklist.tags.resolution, '1080p')
  assert.equal(blacklist.tags.source, 'WEB')
  assert.equal(blacklist.tags.codec, 'H.264')
  assert.equal(blacklist.tags.group, 'cakes')
  assert.equal(blacklist.episodeTitle, null)

  const creatures = analyzeMediaPath('All.Creatures.Great.and.Small.2020.S05E03.Homecoming.1080p.WEB-DL.H264.AAC.mkv')
  assert.equal(creatures.title, 'All Creatures Great and Small')
  assert.equal(creatures.year, 2020)
  assert.equal(creatures.season, 5)
  assert.equal(creatures.episode, 3)
  assert.equal(creatures.episodeTitle, 'Homecoming')
  assert.equal(creatures.tags.source, 'WEB-DL')
  assert.equal(creatures.tags.codec, 'H.264')

  const sandman = analyzeMediaPath('the.sandman.s02e07-11.1080p.web.h264-successfulcrab.mkv')
  assert.equal(sandman.title, 'the sandman')
  assert.equal(sandman.season, 2)
  assert.equal(sandman.episode, 7)
  assert.equal(sandman.episodeEnd, 11)
  assert.equal(sandman.tags.group, 'successfulcrab')

  const land = analyzeMediaPath('King.the.Land.S01.09-16.1080p.WEB.h264-SUBS.mkv')
  assert.equal(land.title, 'King the Land')
  assert.equal(land.season, 1)
  assert.equal(land.episode, 9)
  assert.equal(land.episodeEnd, 16)

  const wednesday = analyzeMediaPath('Wednesday.S02.1080p.WEB.h264-SUBS.mkv')
  assert.equal(wednesday.title, 'Wednesday')
  assert.equal(wednesday.season, 2)
  assert.equal(wednesday.episode, null)
  assert.equal(wednesday.shapeHint, 'tvseries')
  assert.equal(wednesday.templateId, 'season_only')
})

test('TC-NAME-A6 中英混排剧集：中文主标题 + 英文别名 + 年份/集标题', () => {
  const dragon = analyzeMediaPath('龙之家族 第三季 第2集 House of the Dragon S03E02 1080p WEB-DL.mkv')
  assert.equal(dragon.title, '龙之家族')
  assert.equal(dragon.alternateTitle, 'House of the Dragon')
  assert.equal(dragon.season, 3)
  assert.equal(dragon.episode, 2)
  assert.equal(dragon.shapeHint, 'tvseries')

  const sugar = analyzeMediaPath('谜探休格 第2季第2集.Sugar.2024.S02E02.Downer.Town.1080p.WEB-DL.mkv')
  assert.equal(sugar.title, '谜探休格')
  assert.equal(sugar.alternateTitle, 'Sugar')
  assert.equal(sugar.year, 2024)
  assert.equal(sugar.season, 2)
  assert.equal(sugar.episode, 2)
  assert.equal(sugar.episodeTitle, 'Downer Town')

  const neZha = analyzeMediaPath('哪吒之魔童鬧海 Ne Zha 2 2025-WEB.mkv')
  assert.equal(neZha.title, '哪吒之魔童鬧海')
  assert.equal(neZha.alternateTitle, 'Ne Zha 2')
  assert.equal(neZha.year, 2025)
  assert.equal(neZha.shapeHint, 'movie')

  const gate = analyzeMediaPath('第九道门.The Ninth Gate 1999 2160p UHD Blu-ray DoVi.mkv')
  assert.equal(gate.title, '第九道门')
  assert.equal(gate.alternateTitle, 'The Ninth Gate')
  assert.equal(gate.year, 1999)
  assert.equal(gate.shapeHint, 'movie')
})

test('TC-NAME-A7 电影命名：年份/技术词/版本/标题本身带数字', () => {
  const after = analyzeMediaPath('After.The.Silence.2026.1080p.AMZN.WEB-DL.DDP5.1.H.264-BYNDR.mkv')
  assert.equal(after.title, 'After The Silence')
  assert.equal(after.year, 2026)
  assert.equal(after.shapeHint, 'movie')
  assert.equal(after.tags.resolution, '1080p')
  assert.equal(after.tags.source, 'WEB-DL')
  assert.equal(after.tags.codec, 'H.264')
  assert.equal(after.tags.audio, 'DDP')
  assert.equal(after.tags.group, 'BYNDR')

  const willPenny = analyzeMediaPath('Will Penny (1967) [1080p] [BluRay] [YTS].mp4')
  assert.equal(willPenny.title, 'Will Penny')
  assert.equal(willPenny.year, 1967)
  assert.equal(willPenny.shapeHint, 'movie')
  assert.equal(willPenny.tags.resolution, '1080p')
  assert.equal(willPenny.tags.source, 'BluRay')

  const edition = analyzeMediaPath('悲情布鲁克.1995.（北影）.mkv')
  assert.equal(edition.title, '悲情布鲁克')
  assert.equal(edition.year, 1995)
  assert.equal(edition.shapeHint, 'movie')
  assert.equal(edition.tags.edition, '北影')

  const nineteen = analyzeMediaPath('1917.2019.1080p.BluRay.x264.mkv')
  assert.equal(nineteen.title, '1917')
  assert.equal(nineteen.year, 2019)
  assert.equal(nineteen.shapeHint, 'movie')

  const spider = analyzeMediaPath('Spider-Man.2002.1080p.BluRay.x264.mkv')
  assert.equal(spider.title, 'Spider-Man')
  assert.equal(spider.year, 2002)
  assert.equal(spider.shapeHint, 'movie')

  const pure = analyzeMediaPath('1917.mkv')
  assert.equal(pure.title, '1917')
  assert.equal(pure.year, null)
})

test('TC-NAME-A8 动漫方括号命名', () => {
  const inuyasha = analyzeMediaPath('[BD-BOX][DBD-Raws][Inuyasha]犬夜叉[1920x1080][HEVC-10bit FLAC].mkv')
  assert.equal(inuyasha.title, '犬夜叉')
  assert.equal(inuyasha.alternateTitle, 'Inuyasha')
  assert.equal(inuyasha.tags.group, 'DBD-Raws')
  assert.equal(inuyasha.tags.resolution, '1920x1080')
  assert.equal(inuyasha.tags.codec, 'HEVC')
  assert.equal(inuyasha.tags.audio, 'FLAC')

  const sub = analyzeMediaPath('[SubGroup][Title][03][1080p][CHS].mkv')
  assert.equal(sub.title, 'Title')
  assert.equal(sub.episode, 3)
  assert.equal(sub.shapeHint, 'tvseries')
  assert.equal(sub.templateId, 'anime_bracket_episode')
  assert.equal(sub.tags.group, 'SubGroup')
  assert.equal(sub.tags.resolution, '1080p')
  assert.deepEqual(sub.tags.languages, ['CHS'])

  const fansub = analyzeMediaPath('[漫友&四魂][犬夜叉][Inuyasha][BDRIP][ASS][Chs].mkv')
  assert.equal(fansub.title, '犬夜叉')
  assert.equal(fansub.alternateTitle, 'Inuyasha')
  assert.ok(fansub.tags.group !== null)
  assert.ok(fansub.tags.languages.includes('ASS'))
  assert.equal(fansub.tags.source, 'BDRIP')
})

test('TC-NAME-A9 父目录回退：九门/第一季/第03集.mp4 与 九门 (2026)/S01E01.mkv', () => {
  const fromDir = analyzeMediaPath('九门/第一季/第03集.mp4')
  assert.equal(fromDir.title, '九门')
  assert.equal(fromDir.season, 1)
  assert.equal(fromDir.episode, 3)
  assert.equal(fromDir.year, null)
  assert.equal(fromDir.usedParentDir, true)
  assert.equal(fromDir.shapeHint, 'tvseries')

  const withYear = analyzeMediaPath('九门 (2026)/S01E01.mkv')
  assert.equal(withYear.title, '九门')
  assert.equal(withYear.year, 2026)
  assert.equal(withYear.season, 1)
  assert.equal(withYear.episode, 1)
  assert.equal(withYear.usedParentDir, true)

  const noTitle = analyzeMediaPath('S01E03.mkv')
  assert.equal(noTitle.title, '')
  assert.equal(noTitle.episode, 3)
  // 父目录是通用容器名 video/media，不能被当成作品标题
  const genericDir = analyzeMediaPath('media/video/第01集.mp4')
  assert.equal(genericDir.title, '')
  assert.equal(genericDir.episode, 1)
  assert.equal(genericDir.usedParentDir, false)
  const col = analyzeCollection(['S01E03.mkv'])
  assert.equal(col.works.length, 0)
  assert.equal(col.ungrouped.length, 1)
})

test('TC-NAME-A11 字幕语言后缀识别', () => {
  const zh = analyzeMediaPath('media/video/Movie.zh.srt')
  assert.equal(zh.title, 'Movie')
  assert.equal(zh.lang, 'zh')
  const en = analyzeMediaPath('media/video/Movie.en.ass')
  assert.equal(en.title, 'Movie')
  assert.equal(en.lang, 'en')
  const und = analyzeMediaPath('media/video/Movie.sub')
  assert.equal(und.title, 'Movie')
  assert.equal(und.lang, null)
})

test('TC-NAME-A10 音频命名：歌手/专辑/曲目', () => {
  const simple = analyzeMediaPath('周杰伦 - 告白气球.flac')
  assert.equal(simple.title, '告白气球')
  assert.deepEqual(simple.artists, ['周杰伦'])
  assert.equal(simple.shapeHint, 'music')
  assert.equal(simple.templateId, 'audio_artist_title')

  const album = analyzeMediaPath('周杰伦 - 周杰伦的床边故事 - 01 - 告白气球.flac')
  assert.equal(album.title, '告白气球')
  assert.deepEqual(album.artists, ['周杰伦'])
  assert.equal(album.album, '周杰伦的床边故事')
  assert.equal(album.track, 1)
  assert.equal(album.shapeHint, 'music')
  assert.equal(album.templateId, 'audio_artist_album_track_title')

  const audiobook = analyzeMediaPath('三体 第01集.m4b')
  assert.equal(audiobook.title, '三体')
  assert.equal(audiobook.episode, 1)
  assert.equal(audiobook.shapeHint, 'audiobook')
})

test('TC-NAME-C1 合集分析：电影按标题+年份分组、不同年份分开', () => {
  const col = analyzeCollection([
    'Dune.2021.1080p.BluRay.x264.mkv',
    'Dune.2021.2160p.UHD.BluRay.x265.mkv',
    'Dune.1984.1080p.BluRay.x264.mkv',
  ])
  assert.equal(col.ungrouped.length, 0)
  assert.equal(col.works.length, 2)
  const newer = col.works.find((w) => w.year === 2021)!
  assert.equal(newer.title, 'Dune')
  assert.equal(newer.shapeHint, 'movie')
  assert.equal(newer.items.length, 2)
  assert.deepEqual(newer.episodeNumbers, [])
  const older = col.works.find((w) => w.year === 1984)!
  assert.equal(older.title, 'Dune')
  assert.equal(older.items.length, 1)
})

test('TC-NAME-C2 合集分析：同一部剧不同季归同一作品但分集保留季号', () => {
  const col = analyzeCollection([
    '九门 S01E01.mkv',
    '九门 S01E02.mkv',
    '九门 第二季 第01集.mkv',
    '九门.E03.mkv',
  ])
  assert.equal(col.works.length, 1)
  const work = col.works[0]
  assert.equal(work.title, '九门')
  assert.equal(work.shapeHint, 'tvseries')
  assert.deepEqual(work.episodeNumbers, [1, 2, 3])
  assert.ok(work.episodes.some((e) => e.season === 2 && e.episode === 1))
  assert.ok(work.templateIds.length >= 2)
})
