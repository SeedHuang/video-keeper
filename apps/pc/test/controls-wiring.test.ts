import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const readFile = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', rel), 'utf8')

const PAGES = [
  { dir: 'crawler', script: 'crawler/crawler.js' },
  { dir: 'library', script: 'library/library.js' },
  { dir: 'recipes', script: 'recipes/recipes.js' },
  { dir: 'overview', script: 'overview/overview.js' },
  { dir: 'sync', script: 'sync/sync.js' },
  { dir: 'login', script: 'login/login.js' },
  { dir: 'onboarding', script: 'onboarding/onboarding.js' },
]

function staticButtonIds(html: string): string[] {
  const ids: string[] = []
  for (const tag of html.match(/<button\b[^>]*>/g) ?? []) {
    const id = /\bid="([^"]+)"/.exec(tag)
    if (id !== null) ids.push(id[1])
  }
  return ids
}

/** 控件接线的两种合法写法：直接用 id 绑，或先赋给变量再绑 */
function isWired(js: string, id: string): boolean {
  const direct = new RegExp(`(?:el|getElementById)\\(['"]${id}['"]\\)\\s*\\.addEventListener`).test(js)
  if (direct) return true
  const assigned = new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*=\\s*(?:el|document\\.getElementById)\\(['"]${id}['"]\\)`).exec(js)
  if (assigned === null) return false
  return new RegExp(`\\b${assigned[1]}\\.addEventListener`).test(js)
}

test('每个页面静态按钮都有事件监听（防死按钮回潮）', () => {
  for (const page of PAGES) {
    const html = readFile(`pages/${page.dir}/index.html`)
    const js = readFile(`pages/${page.script}`)
    for (const id of staticButtonIds(html)) {
      assert.ok(isWired(js, id), `${page.dir} 页按钮 #${id} 没有任何事件监听：是死按钮或只被读状态`)
    }
  }
})

test('页面不出现 href="#" 的假链接', () => {
  for (const page of PAGES) {
    const html = readFile(`pages/${page.dir}/index.html`)
    assert.equal(/<a\b[^>]*href="#"/.test(html), false, `${page.dir} 页存在 href="#" 的假链接`)
  }
  const shell = readFile('ui/shell.js')
  assert.equal(shell.includes('href="#"'), false, '侧栏不再渲染未实装的「设置」入口')
})

test('静态输入控件都能被脚本读到', () => {
  for (const page of PAGES) {
    const html = readFile(`pages/${page.dir}/index.html`)
    const js = readFile(`pages/${page.script}`)
    for (const tag of html.match(/<(?:input|textarea|select)\b[^>]*>/g) ?? []) {
      const id = /\bid="([^"]+)"/.exec(tag)
      if (id === null) continue
      const mention = new RegExp(`(?:el|getElementById)\\(['"]${id[1]}['"]\\)`)
      assert.ok(mention.test(js), `${page.dir} 页输入框 #${id[1]} 在脚本里没有读取点`)
    }
  }
})
