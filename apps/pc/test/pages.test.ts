import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')

test('TC-B3-01/03 概览页：四张统计卡、降级卡、引导态', () => {
  const html = read('overview/index.html')
  for (const id of ['stat-ip', 'stat-file', 'stat-used', 'stat-pending']) {
    assert.ok(html.includes(`id="${id}"`), `缺统计卡 ${id}`)
  }
  assert.match(html, /未启用（P4 \/ P5）/)
  assert.match(html, /选择目录/)
  assert.ok(!html.includes('<video'), '概览不内嵌播放器')
})

test('TC-B3-02 概览页最近入库只取已探测成功，空态跳资源页', () => {
  const js = read('overview/overview.js')
  const html = read('overview/index.html')
  assert.match(js, /onlyProbed=1/)
  assert.match(html, /去资源页添加文件/, '空态不给「拖进来上传」的假承诺，改为跳资源页')
  assert.match(html, /href="\.\.\/library\/index\.html"/)
  assert.match(js, /window\.addEventListener\('focus'/, '回到概览自动重载最近入库')
})

test('TC-B3-06/07 资源页：420px 抽屉、无播放键、删除确认四要素', () => {
  const html = read('library/index.html')
  const js = read('library/library.js')

  assert.match(html, /width: 420px/)
  assert.match(html, /打开所在目录/)
  assert.ok(!html.includes('<video'), '资源页不内嵌播放器')
  assert.ok(!/播放/.test(html.replace(/播放器/g, '')), '资源页不出现播放按钮')

  assert.match(js, /会同时删除磁盘文件/)
  assert.match(js, /不可撤销/)
  assert.match(js, /合计 \$\{fmtBytes\(bytes\)\}/)
  assert.match(js, /删除 \$\{rows\.length\} 项/)
})

test('TC-B3-08 空库与目录丢失文案不同', () => {
  const js = read('library/library.js')
  assert.match(js, /资源目录丢失或没有权限/)
  assert.match(js, /还没有内容，拖文件进来/)
  assert.notEqual(
    js.match(/资源目录丢失或没有权限/)![0],
    js.match(/还没有内容，拖文件进来/)![0],
    '两句必须是不同的文案',
  )
})

test('TC-B3-09 勾选条与键盘：已选 N 项 · 合计 X、Esc 先清选择', () => {
  const js = read('library/library.js')
  assert.match(js, /已选 \$\{count\} 项 · 合计/)
  assert.match(js, /dblclick/)
  assert.match(js, /Escape/)
  assert.match(js, /clearSelection\(\)/)
})

test('TC-B3-10/11 登录跳概览；概览无会话回登录', () => {
  const login = read('login/login.js')
  const overview = read('overview/overview.js')
  const ui = readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'ui', 'ui.js'), 'utf8')
  assert.match(login, /\.\.\/overview\/index\.html/)
  // 401 统一在共享请求件里回登录页；页面只 import api，不各写一份
  assert.match(overview, /from '\.\.\/\.\.\/ui\/ui\.js'/)
  assert.match(ui, /\.\.\/login\/index\.html/)
  assert.ok(!login.includes('dataset.loggedIn'), '不再用内存标记决定去向')
})

test('TC-B3-13 已登录启动默认落概览', () => {
  const main = readFileSync(join(root, 'apps', 'pc', 'src', 'main', 'index.ts'), 'utf8')
  assert.match(main, /hasActiveSession/)
  assert.match(main, /'overview' : 'login'/)
})
