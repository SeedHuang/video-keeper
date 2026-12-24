import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  copyRecipeName,
  countRecipeDocuments,
  importRecipeFile,
  MAX_RECIPE_BYTES,
  suggestCopyId,
  TRIAL_TIMEOUT_MESSAGE,
  TRIAL_TIMEOUT_MS,
} from '../src/main/crawler/recipe-file.ts'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')

const html = read('recipes/index.html')
const js = read('recipes/recipes.js')

function tempRecipe(name: string, bytes: Buffer | string): string {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-recipe-'))
  const path = join(dir, name)
  writeFileSync(path, bytes)
  return path
}

test('P5 TC-B4-05 list has seven columns, drawer is 900px', () => {
  for (const column of ['名称 / ID', '引擎', '匹配', '状态', '版本', '更新时间', '操作']) {
    assert.ok(html.includes(`<th>${column}</th>`), `list has seven columns：缺 ${column}`)
  }
  assert.match(html, /width: 900px/, 'drawer is 900px')
  assert.match(html, /grid-template-columns: 640px 260px/, 'YAML 区与解析面板两栏并存')
  assert.match(html, /ui-monospace/, 'YAML 区等宽')
  assert.ok(html.includes('id="gutter"'), 'YAML 区带行号')

  assert.match(js, /const PAGE_SIZE = 20/, '一页 20 条')
  assert.match(js, /const PARSE_DEBOUNCE_MS = 300/, '解析防抖 300')
  assert.match(js, /sort\(\(a, b\) => b\.updatedAt - a\.updatedAt\)/, '按更新时间倒序')
  assert.match(js, /item\.name\.toLowerCase\(\)\.includes\(keyword\)/, '搜索匹配名称')
  assert.match(js, /item\.id\.toLowerCase\(\)\.includes\(keyword\)/, '搜索匹配 id')
})

test('P5 TC-B4-06 import rejects oversize and non-utf8', () => {
  const big = tempRecipe('huge.yaml', Buffer.alloc(MAX_RECIPE_BYTES + 1, 0x61))
  let readCalls = 0
  const oversize = importRecipeFile({
    path: big,
    read: () => {
      readCalls += 1
      return Buffer.from('a: 1')
    },
  })
  assert.equal(oversize.ok, false)
  assert.equal(oversize.code, 'E_RECIPE_TOO_LARGE', 'import rejects oversize')
  assert.match(oversize.reason ?? '', /超过 256 KB/)
  assert.equal(readCalls, 0, '超过 256 KB 时主进程不读文件内容')

  const gbk = tempRecipe('gbk.yaml', Buffer.from([0xc4, 0xe3, 0xba, 0xc3]))
  const encoding = importRecipeFile({ path: gbk })
  assert.equal(encoding.ok, false)
  assert.equal(encoding.code, 'E_RECIPE_ENCODING', 'import rejects non-utf8')
  assert.equal(encoding.reason, '不是 UTF-8（可能是 GBK），请另存为 UTF-8')

  const multi = tempRecipe('multi.yaml', 'id: a\nname: 一\n---\nid: b\nname: 二\n')
  const documents = importRecipeFile({ path: multi })
  assert.equal(documents.code, 'E_RECIPE_MULTI_DOC')
  assert.equal(documents.reason, '只允许一个配方')
  assert.equal(countRecipeDocuments('---\nid: a\n'), 1, '开头一个 --- 仍是一份')
  assert.equal(countRecipeDocuments('id: a\n---\nid: b\n'), 2)

  const txt = tempRecipe('recipe.txt', 'id: a\n')
  assert.equal(importRecipeFile({ path: txt }).code, 'E_RECIPE_EXT')

  const moduleSource = readFileSync(join(root, 'apps', 'pc', 'src', 'main', 'crawler', 'recipe-file.ts'), 'utf8')
  assert.equal(/node:sqlite/.test(moduleSource), false, '导入前置判定不碰库，crawl_source 行数不变')
})

test('P5 TC-B4-07 save disabled on invalid, id readonly when editing', () => {
  assert.match(html, /id="save" disabled aria-describedby="parse-status"/, 'save disabled on invalid')
  assert.match(js, /save\.disabled = errors\.length > 0/)
  assert.match(js, /save\.setAttribute\('aria-describedby', 'parse-error-0'\)/, '禁用原因指向第一条错误')
  assert.match(js, /el\('recipe-id'\)\.readOnly = item !== null/, 'id readonly when editing')
  assert.match(js, /res\.status === 409\)[\s\S]{0,240}?return/, '409 时不关抽屉，YAML 不丢')
  assert.match(js, /el\('drawer-error'\)\.hidden = false/, '保存失败回显原因')
})

test('P5 TC-B4-08 copy suffix tried once, trial timeout fifteen seconds', () => {
  const free = suggestCopyId('probe-site', () => false)
  assert.deepEqual(free, { id: 'probe-site-copy', attempts: 1, conflict: false }, 'copy suffix tried once')
  const taken = suggestCopyId('probe-site', (id) => id === 'probe-site-copy' || id === 'probe-site-copy-2')
  assert.equal(taken.conflict, true, '-copy 也冲突 → 报 E_SOURCE_EXISTS')
  assert.equal(taken.attempts, 1, '不试 -copy-2')
  assert.equal(taken.id, 'probe-site', '冲突时回原 id 让用户手改')
  assert.equal(copyRecipeName('探针站点'), '探针站点（副本）', '副本名称追加「（副本）」')

  assert.equal(TRIAL_TIMEOUT_MS, 15000, 'trial timeout fifteen seconds')
  assert.equal(TRIAL_TIMEOUT_MESSAGE, '试跑超时，可换入口或降低页数')
  assert.match(js, /TRIAL_TIMEOUT_MS = 15000/)
  assert.match(js, /试跑超时，可换入口或降低页数/)
  assert.match(js, /\.slice\(0, 5\)/, '试跑结果最多 5 条样本')
  assert.match(js, /draftId/, '试跑结论带 draftId，10 分钟内可复用')
})

test('P5.1 TC-B4-01 v2 field panel container', () => {
  assert.ok(html.includes('data-fields') || /id="[^"]*fields/.test(html), 'v2 field panel container')
  assert.match(js, /fields\.directors/, 'trial renders directors and cast')
  assert.match(js, /fields\.cast/)
  assert.match(js, /fieldErrors/)
})

test('P5.1 TC-B4-02 trial shows field errors', () => {
  assert.match(js, /fieldErrors/, 'trial shows field errors')
  assert.match(js, /body\.fields \?\? null/) // 有 fields 才显示面板，失败分支不渲染值行
  assert.equal(js.includes('undefined'), false)
})

test('P5.1 TC-B4-03 json import keeps v2 fields', () => {
  const v2Json = JSON.stringify({
    id: 'douban-subject',
    name: '豆瓣详情',
    engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
    entry: { detail: { url: '{{url}}' } },
    fields: { title: { from: 'css', selector: 'h1', transforms: ['trim', 'takeBeforeLatin'] }, directors: { from: 'css', sources: [{ selector: 'd1' }, { selector: 'd2' }] } },
    normalize: { target: 'auto' },
  })
  const path = tempRecipe('douban-subject.json', v2Json)
  const imported = importRecipeFile({ path, read: (p) => readFileSync(p) })
  assert.equal(imported.ok, true, 'json import keeps v2 fields')
  // importRecipeFile 原样透传文件文本，`.json` 回读即 JSON.parse(imported.text)
  const parsed = JSON.parse(imported.text ?? '') as {
    entry: { detail: { url: string } }
    fields: { title: { transforms: unknown[] }; directors: { sources: unknown[] } }
  }
  assert.equal(parsed.entry.detail.url, '{{url}}')
  assert.equal(parsed.fields.title.transforms.length, 2)
  assert.equal(parsed.fields.directors.sources.length, 2)
})

test('P5.1 TC-B4-04 v1 recipe falls back to samples', () => {
  assert.match(js, /body\.fields/, 'v1 recipe falls back to samples')
  assert.match(js, /parse-samples/)
  assert.match(js, /trial-samples/)
  assert.match(js, /fields-panel/)
})
