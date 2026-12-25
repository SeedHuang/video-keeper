import test from 'node:test'
import assert from 'node:assert/strict'
import { splitSeasonTitle } from '../src/recipe/season-title.ts'
import { targetOf } from '../src/recipe/normalize.ts'

test('TC-021 splitSeasonTitle pure function for 第 N 季 and Season N', () => {
  const cases: { input: string; title: string; season: number }[] = [
    { input: '权力的游戏 第七季 Game of Thrones Season 7', title: '权力的游戏 Game of Thrones', season: 7 },
    { input: '权力的游戏 第七季', title: '权力的游戏', season: 7 },
    { input: '权力的游戏 Season 7', title: '权力的游戏', season: 7 },
    { input: '权力的游戏 S07', title: '权力的游戏', season: 7 },
  ]
  for (const c of cases) {
    assert.deepEqual(splitSeasonTitle(c.input), { title: c.title, season: c.season }, `TC-021 ${c.input}`)
    // 纯函数：同一输入调用两次结果相等
    assert.deepEqual(splitSeasonTitle(c.input), splitSeasonTitle(c.input), 'pure: 两次调用一致')
  }
  // 中文数字边界（TC-021 建议）
  assert.deepEqual(splitSeasonTitle('权力的游戏 第十季'), { title: '权力的游戏', season: 10 })
  assert.deepEqual(splitSeasonTitle('权力的游戏 第 1 季'), { title: '权力的游戏', season: 1 })
})

test('TC-025 not a season number keeps original title', () => {
  assert.deepEqual(splitSeasonTitle('第七季'), { title: '第七季', season: null }, 'whole title is a season name')
  assert.deepEqual(splitSeasonTitle('十四个季节'), { title: '十四个季节', season: null }, '第 7 集 is episode')
  assert.deepEqual(splitSeasonTitle('第 7 集'), { title: '第 7 集', season: null })
  assert.deepEqual(splitSeasonTitle('Season'), { title: 'Season', season: null }, 'Season 无数字')
  assert.equal(splitSeasonTitle('第十季').season, 10)
  assert.equal(splitSeasonTitle('第十一季').season, 11)
  assert.equal(splitSeasonTitle('第2季').season, 2)
})

test('TC-026 specials / SP / OVA keep original title and season null', () => {
  for (const input of ['权力的游戏 特别篇', '权力的游戏 SP', '权力的游戏 OVA']) {
    assert.deepEqual(splitSeasonTitle(input), { title: input, season: null }, `TC-026 ${input}`)
    assert.notEqual(targetOf({ title: input }), 'Season', `TC-026 targetOf 不得为 Season: ${input}`)
  }
})

test('TC-027 multi season markers / full-width / case insensitive', () => {
  const split = splitSeasonTitle('权力的游戏 第 7 季 Season 7')
  assert.equal(split.season, 7)
  assert.ok(!split.title.includes('第 7 季'), 'title 不残留 第 7 季')
  assert.ok(!split.title.includes('Season 7'), 'title 不残留 Season 7')
  assert.equal(split.title, '权力的游戏')
  assert.equal(splitSeasonTitle('Ｓ０７').season, 7, '全角 Ｓ０７')
  assert.equal(splitSeasonTitle('s07').season, 7, '小写 s07')
  assert.equal(splitSeasonTitle('S07').season, 7, 'S07')
  assert.equal(splitSeasonTitle('Season7').season, 7, 'Season7 无空格')
  assert.equal(splitSeasonTitle('权力的游戏 season 7').season, 7, '小写 season')
})
