/**
 * 面板头组件：标题 + 计数 + 右侧动作。
 *   mountPanelHead('head-recent', { title: '最近入库', countId: 'recent-count', actions: '<a class="btn sm ghost" href="…">查看全部</a>' })
 * actions 是页面给的 HTML 片段（链接或按钮）。
 */

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

export function mountPanelHead(host, { title = '', countId = '', count = '0', actions = '' } = {}) {
  const root = hostOf(host)
  if (root === null) throw new Error(`panel head host not found: ${host}`)
  root.classList.add('panel-head')
  root.innerHTML =
    `<h3>${title}</h3>` +
    (countId === '' ? '' : `<span class="count" id="${countId}">${count}</span>`) +
    (actions === '' ? '' : `<div class="right">${actions}</div>`)
}
