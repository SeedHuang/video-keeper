import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../../', import.meta.url).pathname.replace(/^\//, '')
const read = (rel: string) => readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'pages', rel), 'utf8')

const html = read('crawler/index.html')
const js = read('crawler/crawler.js')

function blockOf(id: string): string {
  const start = html.indexOf(`id="${id}"`)
  assert.ok(start >= 0, `index.html 缺少 #${id}`)
  const open = html.lastIndexOf('<section', start)
  const close = html.indexOf('</section>', start)
  return html.slice(open < 0 ? start : open, close < 0 ? html.length : close)
}

test('P5 TC-B4-01 four tabs with data counts, quota bar only on subtitles', () => {
  // 页签与计数占位由 ui/tabs.js 产出，页面只给挂载点与页签模型
  assert.ok(html.includes('id="tabs"'), 'four tabs：缺页签挂载点')
  assert.ok(js.includes("mountTabs('tabs'"), 'four tabs：页签未交给 tab 组件')
  for (const tab of ['jobs', 'pending', 'subtitles', 'sources']) {
    assert.ok(js.includes(`value: '${tab}'`), `four tabs：缺 ${tab} Tab`)
  }
  const tabsSource = readFileSync(join(root, 'apps', 'pc', 'src', 'renderer', 'ui', 'tabs.js'), 'utf8')
  assert.ok(tabsSource.includes('data-count="'), 'four tabs：计数由数据填充（data-count 占位）')
  assert.ok(tabsSource.includes('—'), 'four tabs：未加载时计数显示 —')
  assert.ok(!/class="tab active"[^>]*>0</.test(html), '计数不是硬编码数字')

  assert.ok(html.includes('id="quota-bar"'), '缺配额条')
  assert.match(js, /state\.activeTab === 'subtitles'/, 'quota bar only on subtitles')
  assert.match(js, /remaining/, '配额文案含 remaining')
  assert.match(js, /limitPerMin/, '配额文案含 limitPerMin')

  const badge = /function badgeCount\(counts\) \{[\s\S]*?\n\}/.exec(js)
  assert.ok(badge !== null, '缺 badgeCount')
  assert.ok(!/running/.test(badge[0]), 'badge excludes running')
})

test('P5 TC-B4-02 subtitle tab disabled without token, zero requests', () => {
  const blocked = blockOf('subtitle-blocked')
  assert.match(blocked, /aria-disabled="true"/, 'subtitle tab disabled without token')
  assert.match(blocked, /去设置/)
  assert.match(blocked, /暂不补字幕/)
  assert.ok(!/重试/.test(blocked), '禁用态不出现「重试」')
  assert.ok(!/批量补/.test(blocked), '禁用态不出现「批量补」')

  const guard = js.indexOf('if (state.tokenMissing) return')
  const request = js.indexOf("'/api/crawler/subtitle-jobs'")
  assert.ok(guard >= 0, '脚本有 tokenMissing 守卫')
  assert.ok(request > guard, 'subtitle-jobs 请求被 tokenMissing 短路')

  assert.match(js, /state\.tokenMissing/, 'js 维护 tokenMissing 状态')
  assert.match(js, /applyTokenState/, 'js 按 token 状态切换禁用块')
})

test('P5 TC-B4-03 badge excludes running, counts share same query', () => {
  assert.equal((js.match(/\/api\/crawler\/overview/g) ?? []).length, 1, 'counts share same query：只查一次 overview')
  assert.match(js, /state\.overview/, 'Tab 计数读同一份 overview')
  assert.match(js, /\.hidden = total === 0/, '计数为 0 时不显示角标')

  const badge = /function badgeCount\(counts\) \{[\s\S]*?\n\}/.exec(js)
  assert.ok(badge !== null)
  assert.equal(/counts\.running/.test(badge[0]), false, 'badge excludes running：不把运行中计入')
  assert.match(badge[0], /counts\.pending/)
  assert.match(badge[0], /counts\.failed/)

  assert.match(js, /state\.loaded\.has\('jobs'\)/, '切 Tab 各自缓存，不重复拉取')
})

test('P5 TC-B4-04b 新建抓取：选配方 → 干跑 → 提交，不内联编辑配方', () => {
  assert.ok(html.includes('id="new-job"'), '标题条缺「新建抓取」按钮')
  assert.match(html, /新建抓取/)
  for (const id of ['job-dry', 'job-submit', 'job-drawer']) {
    assert.ok(html.includes(`id="${id}"`), `新建抓取抽屉缺 ${id}`)
  }
  // 两个字段由 ui/field.js 渲染，id 在页面脚本的字段模型里
  for (const id of ['job-source', 'job-url']) {
    assert.ok(js.includes(`id: '${id}'`), `新建抓取抽屉缺 ${id}`)
  }
  assert.ok(js.includes("mountFields('fields-job'"), '新建抓取字段走共享字段组件')
  assert.match(html, /id="job-submit" disabled/, '干跑通过前不能提交')
  assert.ok(!html.includes('<textarea'), '新建抓取不内联编辑配方，YAML 只在配方库')
  assert.ok(js.includes("mountDrawer('job-drawer'"), '新建抓取抽屉走共享抽屉组件')
  assert.equal(html.includes('drawer-head'), false, '抽屉标题栏不再由页面手写')

  assert.match(js, /'\/api\/crawler\/validate'/, '干跑走 validate')
  assert.match(js, /'\/api\/crawler\/jobs'/, '提交走 jobs')
  assert.match(js, /draftId/, '提交带干跑得到的 draftId')
  assert.match(js, /干跑通过/, '干跑通过才放开提交')
  assert.match(js, /state\.loaded\.delete\('jobs'\)/, '提交后重新拉任务列表')
})

test('P5 TC-B4-04 zero quota greys buttons, sidecar down hides zero count', () => {
  assert.match(js, /remaining === 0/, 'zero quota greys buttons：余量 0 置灰')
  assert.match(js, /state\.quotaEmpty/, '余量 0 记进 quotaEmpty，与勾选数叠加')
  assert.match(js, /syncSubtitleBulk/, '字幕两个批量按钮统一由 syncSubtitleBulk 控禁用')
  assert.equal(/alert\(/.test(js), false, '余量 0 不弹错误')

  assert.ok(html.includes('id="sidecar-down"'), '缺 sidecar danger 提示条')
  assert.match(js, /state\.sidecarDown/, 'sidecar 未启动时禁用列表')
  assert.equal(/0 个任务/.test(html + js), false, 'sidecar down hides zero count：不渲染「0 个任务」')

  // 三态齐：骨架 / 空态三文案 / 错误态。空态文案随列定义交给表格组件，放在页面脚本里
  assert.ok(html.includes('jobs-skeleton'), '缺加载骨架')
  assert.match(html + js, /还没有抓取任务/)
  assert.match(html + js, /没有待确认的结果/)
  assert.match(html + js, /先添加抓取配方/)
  for (const host of ['table-jobs', 'table-pending', 'table-subtitles', 'table-sources']) {
    assert.ok(html.includes(`id="${host}"`), `列表未交给表格组件：缺 ${host}`)
    assert.ok(js.includes(`mountTable('${host}'`), `列表未交给表格组件：缺 ${host} 挂载`)
  }
  assert.equal(js.includes('function renderPager'), false, '分页条不再由页面自写')
  assert.ok(js.includes("mountPager('pager-jobs'"), '分页条走共享组件')
  assert.ok(html.includes('id="jobs-error"'), '缺错误态')
  assert.match(html, /重试/)

  assert.match(js, /已自动暂停：连续失败 5 次/, '连续失败自动暂停的文案')
})

test('P5 字幕批量只处理可重试行，提示按后端 created/skipped', () => {
  assert.match(js, /row\.state === 'failed' \|\| row\.state === 'no_match'/, '可重试行限定 failed/no_match')
  assert.match(js, /retryableSubtitleRows\(\)\.map/, '批量补按可重试行取 ip_id')
  assert.match(js, /const created = Number\(body\.created/, '提示读后端 created')
  assert.match(js, /const skipped = Number\(body\.skipped/, '提示读后端 skipped')
  assert.match(js, /配额已用完，等重置后再试/, '行内重试也受配额禁用')
  assert.match(js, /type: 'password'/, 'token 输入走密码型控件')
})
