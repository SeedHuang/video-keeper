/**
 * 徽标组件：色调只认 green / cyan / red / yellow 四种，页面不再手写 `<span class="badge green">`。
 * 静态标记里仍可直接用 `.badge` 类（视觉源在 components.css），脚本生成的行内徽标统一走 badge()。
 */

import { escapeHtml } from './ui.js'

const TONES = new Set(['green', 'cyan', 'red', 'yellow'])

export function badge(label, tone = '') {
  const cls = TONES.has(tone) ? `badge ${tone}` : 'badge'
  return `<span class="${cls}">${escapeHtml(label ?? '')}</span>`
}
