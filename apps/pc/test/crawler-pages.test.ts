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
  for (const tab of ['jobs', 'pending', 'subtitles', 'sources']) {
    assert.ok(html.includes(`data-tab="${tab}"`), `four tabs：缺 ${tab} Tab`)
  }
  for (const id of ['count-jobs', 'count-pending', 'count-subtitles', 'count-sources']) {
    assert.ok(html.includes(`id="${id}"`), `four tabs：缺计数占位 ${id}`)
    assert.ok(html.includes(`data-count="0"`), 'four tabs：计数由数据填充（data-count 占位）')
  }
  assert.ok(!/id="count-jobs">0</.test(html), '计数不是硬编码数字')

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
  assert.match(js, /badge\.hidden = total === 0/, '计数为 0 时不显示角标')

  const badge = /function badgeCount\(counts\) \{[\s\S]*?\n\}/.exec(js)
  assert.ok(badge !== null)
  assert.equal(/counts\.running/.test(badge[0]), false, 'badge excludes running：不把运行中计入')
  assert.match(badge[0], /counts\.pending/)
  assert.match(badge[0], /counts\.failed/)

  assert.match(js, /state\.loaded\.has\('jobs'\)/, '切 Tab 各自缓存，不重复拉取')
})

test('P5 TC-B4-04 zero quota greys buttons, sidecar down hides zero count', () => {
  assert.match(js, /remaining === 0/, 'zero quota greys buttons：余量 0 置灰')
  assert.match(js, /subtitle-retry'\)\.disabled = remaining === 0/)
  assert.match(js, /subtitle-bulk'\)\.disabled = remaining === 0/)
  assert.equal(/alert\(/.test(js), false, '余量 0 不弹错误')

  assert.ok(html.includes('id="sidecar-down"'), '缺 sidecar danger 提示条')
  assert.match(js, /state\.sidecarDown/, 'sidecar 未启动时禁用列表')
  assert.equal(/0 个任务/.test(html + js), false, 'sidecar down hides zero count：不渲染「0 个任务」')

  // 三态齐：骨架 / 空态三文案 / 错误态
  assert.ok(html.includes('jobs-skeleton'), '缺加载骨架')
  assert.match(html, /还没有抓取任务/)
  assert.match(html, /没有待确认的结果/)
  assert.match(html, /先添加抓取配方/)
  assert.ok(html.includes('id="jobs-error"'), '缺错误态')
  assert.match(html, /重试/)

  assert.match(js, /已自动暂停：连续失败 5 次/, '连续失败自动暂停的文案')
})
