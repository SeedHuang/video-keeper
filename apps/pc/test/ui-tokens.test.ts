import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const renderer = join(root, 'apps', 'pc', 'src', 'renderer')
const read = (rel: string) => readFileSync(join(renderer, rel), 'utf8')
const pages = readdirSync(join(renderer, 'pages'))

const HEX = /#[0-9a-fA-F]{3,8}\b/
const RGBA = /\brgba?\(/
const MS = /\b\d+ms\b/

test('UI-01 每个页面都 link 生成的令牌与共享组件，且不自己写颜色', () => {
  for (const page of pages) {
    const html = read(`pages/${page}/index.html`)
    assert.ok(html.includes('../../ui/tokens.generated.css'), `${page} 未 link tokens.generated.css`)
    assert.ok(html.includes('../../ui/components.css'), `${page} 未 link components.css`)
    assert.ok(!/:root\s*\{/.test(html), `${page} 不得自建 :root，令牌只能来自生成物`)
    assert.ok(!HEX.test(html), `${page} 出现十六进制颜色字面量`)
    assert.ok(!RGBA.test(html), `${page} 出现 rgba 颜色字面量`)
  }
})

test('UI-02 令牌生成物含设计规范里的名字与取值', () => {
  const css = read('ui/tokens.generated.css')
  assert.match(css, /源：packages\/tokens\/src\/tokens\.json/, '生成物必须标注唯一来源')
  const expected: Array<[string, string]> = [
    ['--bg', '#0E0E17'],
    ['--container', '#161616'],
    ['--elevated', '#1A1A26'],
    ['--cyan', '#5EF6FF'],
    ['--red', '#F75049'],
    ['--green', '#1DED83'],
    ['--yellow', '#F0B537'],
    ['--text', '#F2F2F5'],
    ['--cut-sm', '6px'],
    ['--cut-md', '12px'],
    ['--space-4', '12px'],
    ['--dur-240', '240ms'],
    ['--ease-out', 'cubic-bezier(.22,1,.36,1)'],
    ['--toast-opacity', '72%'],
    ['--dialog-max-height', '80vh'],
  ]
  for (const [name, value] of expected) {
    assert.ok(css.includes(`${name}: ${value};`), `令牌缺 ${name}: ${value}`)
  }
  assert.ok(css.includes("--font: 'Rajdhani'"), '缺 --font 字体栈')
  assert.ok(css.includes("--mono: 'Cascadia Code'"), '缺 --mono 字体栈')
})

test('UI-03 组件层只用令牌，不写颜色与毫秒字面量，也不做圆角', () => {
  const css = read('ui/components.css').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.ok(!HEX.test(css), 'components.css 出现十六进制颜色')
  assert.ok(!RGBA.test(css), 'components.css 出现 rgba 颜色')
  assert.ok(!MS.test(css), 'components.css 出现毫秒字面量')
  assert.ok(!css.includes('border-radius'), '主题零圆角：不允许 border-radius')
  for (const cls of ['.btn', '.btn.primary', '.btn.danger', '.input', '.chip', '.tab', '.panel', '.stat', '.badge', '.drawer', '.toast', '.steps', '.quota', '.selbar', '.search', '.switch', '.empty']) {
    assert.ok(css.includes(cls), `组件层缺 ${cls}`)
  }
})

test('UI-04 旧的蓝色主色不再出现在渲染层', () => {
  const files = ['ui/components.css', ...pages.map((page) => `pages/${page}/index.html`)]
  for (const file of files) {
    assert.ok(!read(file).includes('#5b8cff'), `${file} 仍在用旧主色 #5b8cff`)
  }
})

test('UI-05 提示与对话框统一走 ui.js，页面脚本不再调原生 alert/confirm/prompt', () => {
  const ui = read('ui/ui.js')
  for (const fn of ['toast', 'confirmDialog', 'alertDialog', 'promptDialog']) {
    assert.match(ui, new RegExp(`export function ${fn}\\(`), `ui.js 缺 ${fn}`)
  }
  for (const page of pages) {
    for (const file of readdirSync(join(renderer, 'pages', page)).filter((name) => name.endsWith('.js'))) {
      const src = read(`pages/${page}/${file}`)
      assert.ok(!src.includes('alert('), `${page}/${file} 仍在调原生 alert`)
      assert.ok(!src.includes('confirm('), `${page}/${file} 仍在调原生 confirm`)
      assert.ok(!src.includes('prompt('), `${page}/${file} 仍在调原生 prompt`)
    }
  }
})
