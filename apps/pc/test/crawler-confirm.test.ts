import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')

test('P5.1 TC-B3-03 pending row shows actors', () => {
  const js = read('crawler/crawler.js')
  assert.match(js, /row\.directors/, 'pending row shows actors')
  assert.match(js, /row\.cast/)
  assert.ok(js.includes('导演'))
  assert.match(js, /peopleCell\(row\)/)
  assert.match(js, /c\.character \? `\$\{c\.actor\} · \$\{c\.character\}` : c\.actor/)
  assert.match(js, /parts\.length === 0 \? '—'/)
  assert.equal(/'undefined'|undefined<\/td>/.test(js), false)
})
