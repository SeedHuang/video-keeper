/**
 * 统计卡组件：label / value / hint 三行结构只在这里。
 * items: [{ id, label, value?, hint?, hintId?, tone?: 'cyan'|'yellow', goto? }]
 * tone 走 .stat.cyan / .stat.yellow，goto 让整张卡可点。
 */

import { escapeHtml } from './ui.js'

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

export function mountStats(host, items = []) {
  const root = hostOf(host)
  if (root === null) throw new Error(`stats host not found: ${host}`)
  root.innerHTML = items
    .map((item) => {
      const tone = item.tone === undefined ? '' : ` ${item.tone}`
      const goto = item.goto === undefined ? '' : ` data-goto="${escapeHtml(item.goto)}"`
      const hintId = item.hintId === undefined ? '' : ` id="${item.hintId}"`
      const role = item.goto === undefined ? '' : ' role="link" tabindex="0"'
      return (
        `<div class="stat${tone}"${goto}${role}>` +
        `<div class="label">${escapeHtml(item.label)}</div>` +
        `<div class="value" id="${item.id}">${escapeHtml(item.value ?? '0')}</div>` +
        `<div class="hint"${hintId}>${item.hint ?? ''}</div>` +
        '</div>'
      )
    })
    .join('')
}
