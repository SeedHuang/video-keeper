/**
 * 按钮组件：kind / size 只在这里拼成 class，脚本里增删按钮不再各写一份 'btn sm ghost'。
 * 静态按钮照旧写 `<button class="btn primary">`，视觉源仍只有 components.css 的 `.btn` 一层。
 */

import { escapeHtml } from './ui.js'

const KINDS = new Set(['ghost', 'primary', 'danger'])
const SIZES = new Set(['sm', ''])

export function btnClass({ kind = 'ghost', size = 'sm' } = {}) {
  return ['btn', SIZES.has(size) ? size : 'sm', KINDS.has(kind) ? kind : 'ghost']
    .filter((part) => part !== '')
    .join(' ')
}

/** 返回按钮 HTML：label 按纯文本转义，attrs（如 data-id）由调用方拼好 */
export function btn({ label, kind = 'ghost', size = 'sm', attrs = '', disabled = false } = {}) {
  const extra = attrs === '' ? '' : ` ${attrs}`
  const off = disabled ? ' disabled' : ''
  return `<button class="${btnClass({ kind, size })}"${extra}${off}>${escapeHtml(label ?? '')}</button>`
}

/** 要挂 addEventListener 的场合用这个，返回真元素；dataset 用来带行 id */
export function btnNode({ label, kind = 'ghost', size = 'sm', disabled = false, dataset = {}, onClick } = {}) {
  const node = document.createElement('button')
  node.className = btnClass({ kind, size })
  node.textContent = label ?? ''
  node.disabled = disabled
  for (const [key, value] of Object.entries(dataset)) node.dataset[key] = value
  if (typeof onClick === 'function') node.addEventListener('click', onClick)
  return node
}
