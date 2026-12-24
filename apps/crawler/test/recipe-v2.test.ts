import test from 'node:test'
import assert from 'node:assert/strict'
import { findElements } from '../src/engine/runner.ts'
import { RECIPE_TARGETS, type RecipeV2 } from '../src/recipe/schema.ts'
import { RECIPE_TEMPLATES } from '../src/recipe/templates.ts'
import { checkRecipeObject, checkRecipeText, renderRecipeYaml } from '../src/recipe/validate.ts'
import { validRecipeYaml } from './support.ts'

const v2Sample: RecipeV2 = {
  id: 'douban-subject',
  name: '豆瓣详情',
  engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
  entry: { detail: { url: '{{url}}' } },
  fields: {
    title: { from: 'css', selector: 'h1 span[property="v:itemreviewed"]', transforms: ['removePattern:\\((?:19|20)\\d{2}\\)', 'takeBeforeLatin'] },
    genres: { from: 'css', selector: '#info span[property="v:genre"]', list: true },
    poster: { from: 'attr', selector: '#mainpic img', attr: 'src' },
    cast: {
      from: 'css',
      selector: 'ul.celebrities-list li',
      sources: [{ selector: 'a.name', attr: 'href' }, { selector: 'b' }],
      scopeList: { selector: 'ul.celebrities-list', item: 'li' },
      where: { scope: 'li', contains: '演员' },
      key: 'name',
      value: 'role',
    },
  },
  normalize: { target: 'auto' },
}

test('P5.1 TC-B0-01 v1 sample still parses', () => {
  const checked = checkRecipeText(validRecipeYaml())
  assert.equal(checked.ok, true, 'v1 sample still parses')
  if (!checked.ok || !('list' in checked.recipe)) return
  assert.match(checked.recipe.list.url, /\{page\}/)
  assert.ok((RECIPE_TARGETS as readonly string[]).includes(checked.recipe.normalize.target))
})

test('P5.1 TC-B0-01 four templates parse', () => {
  for (const [id, text] of Object.entries(RECIPE_TEMPLATES)) {
    assert.equal(checkRecipeText(text).ok, true, `four templates parse：${id}`)
  }
})

test('P5.1 TC-B0-02 keyPath entry', () => {
  const missing = checkRecipeObject({ ...v2Sample, entry: undefined })
  assert.equal(missing.ok, false)
  if (!missing.ok) assert.equal(missing.errors[0].keyPath, 'entry', 'keyPath entry')
  const both = checkRecipeObject({ ...v2Sample, list: { url: 'https://example.com/l?page={page}', item: '.item' } })
  assert.equal(both.ok, false)
  if (!both.ok) assert.equal(both.errors[0].keyPath, 'entry')
})

test('P5.1 TC-B0-02 unknown from keyPath', () => {
  const bad = checkRecipeObject({ ...v2Sample, fields: { ...v2Sample.fields, poster: { from: 'regex', selector: '#mainpic img' } } })
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.ok(bad.errors.some((e) => e.keyPath === 'fields.poster.from'), 'unknown from keyPath')
})

test('P5.1 TC-B0-02 unknown transform keyPath', () => {
  // transforms[<i>] 的索引从 0 起：'(' 是未闭合的分组，正则不合法，落在第 0 项
  const bad = checkRecipeObject({
    ...v2Sample,
    fields: { ...v2Sample.fields, title: { from: 'css', selector: 'h1', transforms: ['removePattern:(', 'takeBeforeLatin'] } },
  })
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.ok(bad.errors.some((e) => e.keyPath === 'fields.title.transforms[0]'), 'unknown transform keyPath')
  const scopeMissing = checkRecipeObject({ ...v2Sample, fields: { cast: { from: 'css', scopeList: { item: 'span' }, key: 'name' } } })
  if (!scopeMissing.ok) assert.ok(scopeMissing.errors.some((e) => e.keyPath === 'fields.cast.selector'))
  const badOp = checkRecipeObject({ ...v2Sample, fields: { cast: { from: 'css', scopeList: { selector: 'ul', item: 'li' }, where: { role: 'eq' }, key: 'name' } } })
  if (!badOp.ok) assert.ok(badOp.errors.some((e) => e.keyPath === 'fields.cast.where.role'))
  const noKey = checkRecipeObject({ ...v2Sample, fields: { characters: { from: 'css', scopeList: { selector: 'ul', item: 'li' } } } })
  if (!noKey.ok) assert.ok(noKey.errors.some((e) => e.keyPath === 'fields.characters.key'))
})

test('P5.1 TC-B0-02 unknown transform name keyPath', () => {
  // 白名单外的变换名（`takeLatin` 属 demo 清单，实现清单里没有）落在第 0 项
  const bad = checkRecipeObject({
    ...v2Sample,
    fields: { ...v2Sample.fields, title: { from: 'css', selector: 'h1', transforms: ['takeLatin'] } },
  })
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.ok(bad.errors.some((e) => e.keyPath === 'fields.title.transforms[0]'), 'unknown transform name keyPath')
})

test('P5.1 TC-B0-02 multi errors collected', () => {
  const many = checkRecipeObject({
    ...v2Sample,
    fields: {
      title: { from: 'regex', selector: 'h1', transforms: ['takeLatin'], pattern: '(', type: 'percent' },
      poster: { from: 'attr', selector: '#mainpic img' },
    },
  })
  assert.equal(many.ok, false)
  if (!many.ok) {
    assert.ok(many.errors.length >= 3, `errors 一次收齐多条：${many.errors.length}`)
    for (const keyPath of ['fields.title.from', 'fields.title.transforms[0]', 'fields.title.pattern', 'fields.title.type']) {
      assert.ok(many.errors.some((e) => e.keyPath === keyPath), `同一字段内不短路：${keyPath}`)
    }
  }
})

test('P5.1 TC-B0-02 string browser engine rejected in v2', () => {
  // v2 的 browser 必须给 wait；字符串写法合成不出 wait，直接拒，不许降级成 { type: 'browser' }
  const bad = checkRecipeObject({ ...v2Sample, engine: 'browser' })
  assert.equal(bad.ok, false)
  if (!bad.ok) {
    assert.ok(bad.errors.some((e) => e.keyPath === 'engine' || e.keyPath === 'engine.wait'), 'string browser engine rejected')
  }
})

test('P5.1 TC-B0-04 attr both spellings same value', () => {
  // `findElements` 是极简选择器：只认有闭合标签的元素，故快照写成成对形态（`<img …></img>`）
  const snapshot = '<img id="mainpic" src="https://img.example.com/p.jpg"></img>'
  const v1 = checkRecipeObject({ ...v2Sample, fields: { poster: { from: 'css', type: 'attr', selector: 'img', attr: 'src' } } })
  const v2 = checkRecipeObject({ ...v2Sample, fields: { poster: { from: 'attr', selector: 'img', attr: 'src' } } })
  assert.equal(v1.ok, true, 'attr both spellings same value')
  assert.equal(v2.ok, true, 'attr both spellings same value')
  const readAttr = (selector: string): string | null => {
    const found = findElements(snapshot, selector)
    const m = found.length === 0 ? null : /\bsrc\s*=\s*"([^"]*)"/.exec(found[0].attrs)
    return m ? m[1] : null
  }
  assert.equal(readAttr('img'), 'https://img.example.com/p.jpg')
})

test('P5.1 TC-B0-04 attr from wins over type', () => {
  const both = checkRecipeObject({
    ...v2Sample,
    fields: { poster: { from: 'attr', type: 'attr', selector: 'img', attr: 'src' } as unknown as RecipeV2['fields']['poster'] },
  })
  assert.equal(both.ok, true, 'attr from wins over type')
})

test('P5.1 TC-B0-05 v2 off falls back to v1', () => {
  process.env.KEEPER_RECIPE_V2 = '0'
  try {
    const checked = checkRecipeObject(v2Sample)
    assert.equal(checked.ok, false)
    if (!checked.ok) assert.ok(checked.errors.some((e) => e.keyPath === 'list'), 'v2 off falls back to v1')
  } finally {
    delete process.env.KEEPER_RECIPE_V2
  }
})

test('P5.1 TC-B0-05 v2 off rejects object engine', () => {
  // 开关关闭时对象形态不认：否则对象 engine 会被塞进 v1 Recipe，下游 `engine === 'browser'` 恒 false
  process.env.KEEPER_RECIPE_V2 = '0'
  try {
    const v1Shape = {
      ...v2Sample,
      entry: undefined,
      list: { url: 'https://example.com/l?page={page}', item: '.item' },
      fields: { title: { from: 'css', selector: 'h1' } },
    }
    const checked = checkRecipeObject(v1Shape)
    assert.equal(checked.ok, false, 'v2 off rejects object engine')
    if (!checked.ok) assert.ok(checked.errors.some((e) => e.keyPath === 'engine'), 'v2 off rejects object engine')
  } finally {
    delete process.env.KEEPER_RECIPE_V2
  }
})

test('P5.1 TC-B0-05 v2 on by default', () => {
  assert.equal(checkRecipeObject(v2Sample).ok, true, 'v2 on by default')
})

test('P5.1 TC-B0-03 yaml roundtrip keeps transforms', () => {
  const round1 = checkRecipeObject(v2Sample)
  assert.equal(round1.ok, true)
  if (!round1.ok) return
  const yaml = renderRecipeYaml(round1.recipe)
  const round2 = checkRecipeText(yaml)
  assert.equal(round2.ok, true, 'yaml roundtrip keeps transforms')
  if (!round2.ok) return
  assert.deepEqual(JSON.parse(round2.json), JSON.parse(round1.json))
  assert.ok('entry' in round2.recipe)
  if ('entry' in round2.recipe) assert.equal(round2.recipe.entry.detail.url, '{{url}}', 'roundtrip keeps entry')
  assert.ok(yaml.includes('entry:') && yaml.includes('wait:'))
})

test('P5.1 TC-B0-03 escaping roundtrip byte equal', () => {
  const round1 = checkRecipeObject(v2Sample)
  assert.equal(round1.ok, true, 'v2 sample must validate')
  if (!round1.ok) return
  const yaml = renderRecipeYaml(round1.recipe)
  const round2 = checkRecipeText(yaml)
  assert.equal(round2.ok, true, 'roundtrip must parse')
  if (!round2.ok) return
  assert.ok('entry' in round2.recipe, 'roundtrip keeps entry')
  if (!('entry' in round2.recipe)) return
  assert.equal(round2.recipe.fields.title.transforms?.[0], 'removePattern:\\((?:19|20)\\d{2}\\)', 'escaping roundtrip byte equal')
  assert.ok(yaml.includes(JSON.stringify('removePattern:\\((?:19|20)\\d{2}\\)')))
  assert.equal(round2.recipe.fields.genres.selector, '#info span[property="v:genre"]')
})

test('P5.1 TC-B0-03 roundtrip keeps sources where key value', () => {
  const round1 = checkRecipeObject(v2Sample)
  assert.equal(round1.ok, true, 'v2 sample must validate')
  if (!round1.ok) return
  const round2 = checkRecipeText(renderRecipeYaml(round1.recipe))
  assert.equal(round2.ok, true, 'roundtrip must parse')
  if (!round2.ok) return
  assert.ok('entry' in round2.recipe, 'roundtrip keeps entry')
  if (!('entry' in round2.recipe)) return
  const cast = round2.recipe.fields.cast
  assert.deepEqual(cast.sources, [{ selector: 'a.name', attr: 'href' }, { selector: 'b' }], 'roundtrip keeps sources')
  assert.deepEqual(cast.where, { scope: 'li', contains: '演员' }, 'roundtrip keeps where')
  assert.equal(cast.key, 'name', 'roundtrip keeps key')
  assert.equal(cast.value, 'role', 'roundtrip keeps value')
})

test('P5.1 TC-B0-03 one field per flow line', () => {
  const round1 = checkRecipeObject(v2Sample)
  assert.equal(round1.ok, true, 'v2 sample must validate')
  if (!round1.ok) return
  assert.ok('entry' in round1.recipe, 'v2 sample has entry')
  if (!('entry' in round1.recipe)) return
  const yaml = renderRecipeYaml(round1.recipe)
  const keys = Object.keys(round1.recipe.fields)
  // `entry` 下的 `  detail: { url: … }` 与字段同形（2 空格缩进的 flow 行），按字段名挑出字段行
  const lines = yaml
    .split('\n')
    .filter((line) => /^  [A-Za-z][A-Za-z0-9]*: \{ .* \}$/.test(line))
    .filter((line) => keys.some((key) => line.startsWith(`  ${key}: `)))
  assert.equal(lines.length, keys.length, 'one field per flow line')
  for (const line of lines) assert.ok(line.includes('from:') && line.includes('selector:'))
})

test('P5.1 TC-B0-03 v1 roundtrip still equal', () => {
  const round1 = checkRecipeText(validRecipeYaml())
  if (!round1.ok) return
  const round2 = checkRecipeText(renderRecipeYaml(round1.recipe))
  assert.equal(round2.ok, true, 'v1 roundtrip still equal')
  if (round2.ok) assert.deepEqual(JSON.parse(round2.json), JSON.parse(round1.json))
})

test('P5.1 TC-B0-02 label from requires label', () => {
  const yaml = `id: label-missing
name: 缺标签
engine: { type: "browser", wait: { selector: "#info", timeoutMs: 20000 } }
entry:
  detail: { url: "{{url}}" }
fields:
  directors: { from: "label", list: true }
normalize:
  target: auto
`
  const checked = checkRecipeText(yaml)
  assert.equal(checked.ok, false, 'from: label 缺 label 必须报错')
  if (!checked.ok) {
    assert.equal(
      checked.errors.some((error) => error.keyPath === 'fields.directors.label'),
      true,
      'keyPath 指到 fields.directors.label',
    )
  }
})
