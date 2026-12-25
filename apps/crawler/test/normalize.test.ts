import test from 'node:test'
import assert from 'node:assert/strict'
import { RECIPE_TARGETS } from '../src/recipe/schema.ts'
import { checkRecipeObject } from '../src/recipe/validate.ts'
import { normalizeRecipe, readFieldValues, targetOf } from '../src/recipe/normalize.ts'

const movieRaw = { title: '肖申克的救赎', year: 1994, directors: ['弗兰克·德拉邦特'], cast: ['蒂姆·罗宾斯'] }
const seriesRaw = { title: '九门', year: 2026, episodes: 30, directors: ['柏杉', '司元甲'], cast: ['甲', '乙', '丙', '丁', '戊'] }

test('P5.1 TC-B0-06 targetOf movie is Movie', () => {
  assert.equal(targetOf(movieRaw), 'Movie', 'targetOf movie is Movie')
  assert.equal(targetOf({ ...movieRaw, episodes: null }), 'Movie')
  assert.equal((RECIPE_TARGETS as readonly string[]).includes(targetOf(movieRaw)), true)
  const before = JSON.stringify(movieRaw)
  targetOf(movieRaw)
  assert.equal(JSON.stringify(movieRaw), before)
})

test('P5.1 TC-B0-07 targetOf series is TVSeries', () => {
  assert.equal(targetOf(seriesRaw), 'TVSeries', 'targetOf series is TVSeries')
  assert.equal(targetOf({ ...seriesRaw, episodes: 1 }), 'TVSeries')
  assert.equal(JSON.stringify(targetOf(seriesRaw)).includes('episode'), false, 'episode value no longer leaks')
})

test('P5.1 TC-B0-08 explicit target wins', () => {
  assert.equal(targetOf(seriesRaw, 'Movie'), 'Movie', 'explicit target wins')
  assert.equal(targetOf(movieRaw, 'TVSeries'), 'TVSeries')
  assert.equal(targetOf(seriesRaw, 'auto'), 'TVSeries')
  assert.throws(() => targetOf(seriesRaw, 'tv' as never), /normalize\.target/)
  assert.equal(targetOf({ ...seriesRaw, episodes: 0 }, 'TVSeries'), 'TVSeries')
})

test('P5.1 TC-B0-09 missing episodes is Movie', () => {
  assert.equal(targetOf({ title: '肖申克的救赎', year: 1994 }), 'Movie', 'missing episodes is Movie')
  assert.equal(targetOf({ ...seriesRaw, episodes: 0 }), 'Movie')
  assert.equal(targetOf({ ...seriesRaw, episodes: '30' }), 'Movie')
  assert.equal(targetOf({ ...seriesRaw, episodes: -1 }), 'Movie')
})

const gotRecipe = {
  id: 'x', name: 'x',
  engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } },
  entry: { detail: { url: '{{url}}' } },
  fields: {
    title: { from: 'css' as const, selector: 'h1' },
    year: { from: 'css' as const, selector: '.year' },
    directors: { from: 'css' as const, selector: 'd1' },
    cast: { from: 'css' as const, selector: 'c1' },
  },
  normalize: { target: 'auto' as const },
}

// PRD §1.3 实测样本（脱敏）：权力的游戏 第七季
const gotRaw = {
  title: '权力的游戏 第七季 Game of Thrones Season 7',
  year: 2017,
  episodes: null,
  directors: ['大卫·贝尼奥夫', 'D.B. 威斯', '阿兰·泰勒', '米格尔·萨普什尼克'],
  cast: ['艾米莉亚·克拉克', '基特·哈灵顿', '彼特·丁拉基', '琳娜·海蒂', '尼古拉·科斯特-瓦尔道'],
}

test('TC-020 权力的游戏 第七季 season=7 target=Season', () => {
  const out = normalizeRecipe(gotRecipe, gotRaw)
  assert.equal(out.season, 7, 'season=7')
  assert.equal(out.episodes, null, 'episodes === null')
  assert.equal(out.target, 'Season', 'target === Season')
  assert.notEqual(out.target, 'Movie')
  assert.notEqual(out.target, 'TVSeries')
  assert.ok(out.foreignName !== null && out.foreignName.includes('Game of Thrones'), 'foreignName 含 Game of Thrones')
  assert.equal(out.directors.length, 4)
  assert.equal(out.cast.length, 5)
  assert.deepEqual(
    { title: out.title, season: out.season, episodes: out.episodes, target: out.target },
    { title: '权力的游戏 Game of Thrones', season: 7, episodes: null, target: 'Season' },
    'season=7 / 基础标题拆出 / target 三分',
  )
  // characters 全空时 cast[].character 留空串，不编造
  for (const row of out.cast) assert.equal(row.character, '', 'character empty stays empty')
})

test('TC-022 targetOf Season / Episode / TVSeries / Movie', () => {
  assert.equal(targetOf({ title: '权力的游戏 第七季', episodes: null }), 'Season')
  assert.equal(targetOf({ title: '九门 第1集' }), 'Episode')
  assert.equal(targetOf({ title: '九门', episodes: 24 }), 'TVSeries')
  assert.equal(targetOf({ title: '九门' }), 'Movie')
  assert.equal(targetOf({ title: '九门', season: 7, episodes: 24 }), 'Season', '显式季号优先于集数')
  assert.equal(targetOf({ title: '九门', season: 7 }, 'TVSeries'), 'TVSeries', '显式 target 覆盖自动')
})

test('TC-023 missing stays null and character empty stays empty', () => {
  const minimal = {
    id: 'x', name: 'x',
    engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css' as const, selector: 'h1' } },
    normalize: { target: 'auto' as const },
  }
  const out = normalizeRecipe(minimal, { title: '九门' })
  assert.equal(out.title, '九门')
  assert.equal(out.season, null, 'missing stays null: season')
  assert.equal(out.episode, null, 'missing stays null: episode')
  assert.equal(out.overview, null, 'missing stays null: overview')
  assert.equal(out.airDate, null, 'missing stays null: airDate')
  assert.equal(out.episodes, null, 'missing stays null: episodes')
  assert.equal(out.foreignName, null, 'missing stays null: foreignName')
  assert.equal(out.target, 'Movie')

  const blank = normalizeRecipe(minimal, { title: '九门', overview: '  ', airDate: '', episodes: '' })
  assert.equal(blank.overview, null, '空串一律归一成 null')
  assert.equal(blank.airDate, null, '空串一律归一成 null')
  assert.equal(blank.episodes, null, 'missing stays null: episodes 空串')

  const got = normalizeRecipe(gotRecipe, gotRaw)
  for (const row of got.cast) assert.equal(row.character, '', 'character empty stays empty')
  assert.notEqual(got.title, gotRaw.title, 'title 不保留整串带季号原标题')
  assert.equal(got.title, '权力的游戏 Game of Thrones')
})

test('TC-024 unknown target throws and RECIPE_TARGETS has Season / Episode', () => {
  assert.throws(() => targetOf({ title: '九门' }, 'Director' as never), /normalize\.target 只能是/)
  assert.throws(() => targetOf({ title: '九门' }, 'tv' as never), /^Error: normalize\.target 只能是/)
  assert.equal(targetOf({ title: '九门' }, 'auto'), 'Movie', 'auto 走自动分支不抛错')
  for (const t of ['Season', 'Episode']) {
    assert.ok((RECIPE_TARGETS as readonly string[]).includes(t), `RECIPE_TARGETS 含 ${t}`)
  }
  assert.equal(targetOf({ title: '九门' }, 'Season'), 'Season', 'Season 可作显式值')
  assert.equal(targetOf({ title: '九门' }, 'Episode'), 'Episode', 'Episode 可作显式值')
})

test('P5.1 TC-B0-09 unknown target keyPath', () => {
  const v2Sample = {
    id: 'x', name: 'x',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css', selector: 'h1' } },
    normalize: { target: 'tv' },
  }
  const bad = checkRecipeObject(v2Sample)
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.equal(bad.errors[0].keyPath, 'normalize.target', 'unknown target keyPath')
})

test('P5.1 TC-B0-03 sources merged and cast mapped', () => {
  const recipe = {
    id: 'x', name: 'x',
    engine: { type: 'browser' as const, wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: {
      title: { from: 'css' as const, selector: 'h1', transforms: ['trim'] },
      directors: { from: 'css' as const, sources: [{ selector: 'd1' }, { selector: 'd2' }], unique: true, drop: '更多' },
      cast: { from: 'css' as const, scopeList: { selector: 'ul', item: 'li' }, where: { scope: 'role', contains: '演员' }, key: 'name', value: 'role' },
      characters: { from: 'css' as const, scopeList: { selector: 'ul', item: 'li' }, key: 'name', value: 'character' },
    },
    normalize: { target: 'auto' as const },
  }
  const raw = {
    title: ' 肖申克的救赎 ',
    d1: ['弗兰克·德拉邦特', '更多'],
    d2: ['弗兰克·德拉邦特'],
    ul: [
      // 第三行是反例：role 为「导演」、credit 不以「饰」开头，三条 where 算子各有一个不该进它的判别样本
      { name: '蒂姆·罗宾斯', role: '演员', credit: '饰 安迪·杜佛兰', character: '安迪·杜佛兰' },
      { name: '摩根·弗里曼', role: '演员', credit: '配音 瑞德', character: '瑞德' },
      { name: '弗兰克·德拉邦特', role: '导演', credit: '导演', character: '' },
    ],
  }
  const out = normalizeRecipe(recipe, raw)
  assert.equal(out.title, '肖申克的救赎')
  assert.deepEqual(out.directors, [{ name: '弗兰克·德拉邦特', role: 'director' }])
  assert.equal(out.cast.length, 2)
  assert.equal(out.cast[0].actor, '蒂姆·罗宾斯')
  assert.equal(out.characters['蒂姆·罗宾斯'], '安迪·杜佛兰')
  // contains：导演行不该进 cast（删掉 where 过滤会多出「弗兰克·德拉邦特」）
  assert.deepEqual(out.cast.map((c) => c.actor), ['蒂姆·罗宾斯', '摩根·弗里曼'], 'contains keeps actors only')
  const base = { from: 'css' as const, scopeList: { selector: 'ul', item: 'li' }, key: 'name' }
  // notContains：只排除导演行，两名演员留下（删掉过滤会多出「弗兰克·德拉邦特」）
  assert.deepEqual(
    readFieldValues({ ...base, where: { scope: 'role', notContains: '导演' } }, raw),
    ['蒂姆·罗宾斯', '摩根·弗里曼'],
    'notContains excludes the director row',
  )
  // startsWith：摩根·弗里曼是演员但 credit 以「配音」开头，同样不该进（删掉过滤会多出「摩根·弗里曼」）
  assert.deepEqual(
    readFieldValues({ ...base, where: { scope: 'credit', startsWith: '饰' } }, raw),
    ['蒂姆·罗宾斯'],
    'startsWith keeps the 饰 row only',
  )
})
