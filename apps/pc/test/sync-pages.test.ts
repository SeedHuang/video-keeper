import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')

test('TC-B4-01 PC 同步页：五项状态卡 + 无「开始同步」+ 不显示手机任务进度', () => {
  const html = read('sync/index.html')
  const js = read('sync/sync.js')
  assert.ok(html.includes('id="stats-sync"'), '缺状态卡容器')
  assert.ok(js.includes("mountStats('stats-sync'"), '状态卡走共享组件')
  for (const id of ['st-conn', 'st-port', 'st-devices', 'st-rejected']) {
    assert.ok(js.includes(`id: '${id}'`), `缺状态卡 ${id}`)
  }
  assert.equal(js.includes("id: 'st-last'"), false, '没有数据源的「上次同步」不再占位')
  assert.ok(!html.includes('>开始同步<'), 'PC 不提供「开始同步」按钮')
  assert.match(html, /不显示手机侧任务进度/)
  assert.ok(!html.includes('<progress'), '不画手机侧进度条')
})

test('TC-B4-02 设备表四列与拒收区五列', () => {
  const html = read('sync/index.html')
  const js = read('sync/sync.js')
  // 列定义交给 ui/table.js 渲染：列名在页面脚本的列模型里
  assert.ok(js.includes("mountTable('table-devices'"), '设备表未交给表格组件')
  assert.ok(js.includes("mountTable('table-rejected'"), '拒收表未交给表格组件')
  assert.ok(html.includes('id="table-devices"'), '设备表缺挂载点')
  assert.ok(html.includes('id="table-rejected"'), '拒收表缺挂载点')
  const devHead = js.slice(js.indexOf("mountTable('table-devices'"), js.indexOf("mountTable('table-rejected'"))
  for (const col of ['设备', '绑定时间', '状态', '操作']) assert.ok(devHead.includes(`title: '${col}'`), `设备表缺列 ${col}`)
  // 接口只回 device_id / device_name / bound_at / paused：不再摆「平台 / 最近活跃」这种没有数据源的列
  assert.equal(devHead.includes("title: '平台'"), false, '没有数据源的平台列已移除')
  assert.equal(devHead.includes("title: '最近活跃'"), false, '没有数据源的最近活跃列已移除')

  const rejHead = js.slice(js.indexOf("mountTable('table-rejected'"))
  for (const col of ['路径', '大小', '来源手机', '时间', '操作']) assert.ok(rejHead.includes(`title: '${col}'`), `拒收表缺列 ${col}`)
  assert.ok(!/批量/.test(html), '拒收不提供批量解除')
})

test('TC-B4-03 解除是危险动作，confirm 写清后果', () => {
  const js = read('sync/sync.js')
  assert.match(js, /解除后，手机可以重新上传这个文件/)
  assert.match(js, /confirmDialog\(/, '走 ui.js 的对话框，不用原生 confirm')
  assert.match(js, /danger: true/, '危险动作的按钮走 danger 样式')
  assert.match(js, /method: 'DELETE'/)
})

test('TC-B4-04 未配置目录给提示而不是假装已连接', () => {
  const js = read('sync/sync.js')
  assert.match(js, /尚未选择资源目录/)
  assert.match(js, /同步不会启动/)
})

test('TC-B4-05 配对码入口存在，文案带有效期与作废条件', () => {
  const html = read('sync/index.html')
  const js = read('sync/sync.js')
  assert.match(html, /生成配对码/)
  assert.match(js, /5 分钟内有效/)
  assert.match(js, /输错 5 次作废/)
})
