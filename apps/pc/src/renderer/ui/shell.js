/**
 * 侧栏外壳组件：导航结构、当前页高亮、底部信息只在这里。
 *
 *   mountSidebar('sidebar', { active: 'crawler', badge: true, foot: '<b>抓取服务</b><br /><span id="sidecar-state">—</span>' })
 *
 * foot 是页面自己的 HTML（可能带 id 给脚本更新），组件只负责塞进 `.side-foot`。
 */

const NAV = [
  { key: 'overview', href: '../overview/index.html', icon: '◈', label: '概览' },
  { key: 'library', href: '../library/index.html', icon: '▤', label: '资源' },
  { key: 'crawler', href: '../crawler/index.html', icon: '⌁', label: '抓取' },
  { key: 'sync', href: '../sync/index.html', icon: '⇄', label: '同步' },
]

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

export function mountSidebar(host, { active = '', badge = false, foot = '' } = {}) {
  const root = hostOf(host)
  if (root === null) throw new Error(`sidebar host not found: ${host}`)

  const links = NAV.map((item) => {
    const current = item.key === active ? ' active' : ''
    // 抓取角标只挂在抓取入口上，初始为 0 且隐藏，交给页面填数
    const badgeHtml =
      item.key === 'crawler' && badge ? '<span class="badge" id="nav-badge" data-count="0" hidden>0</span>' : ''
    return `<a class="nav${current}" href="${item.href}"><span class="ic">${item.icon}</span><span>${item.label}</span>${badgeHtml}</a>`
  }).join('')

  root.innerHTML =
    '<div class="brand">守<b>藏</b></div>' +
    links +
    '<a class="nav" href="#" aria-disabled="true"><span class="ic">⚙</span><span>设置</span></a>' +
    (foot === '' ? '' : `<div class="side-foot">${foot}</div>`)
}
