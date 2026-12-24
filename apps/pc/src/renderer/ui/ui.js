/**
 * 守藏 PC 页面公共件：请求、格式化、提示。
 * 页面脚本只 import 这里，不各写一份 api / fmtBytes。
 */

export const BASE = 'http://127.0.0.1:7311'

export const sessionToken = () => localStorage.getItem('keeper.token') ?? ''

export const el = (id) => document.getElementById(id)

export async function api(path, init) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      'x-keeper-token': sessionToken(),
      ...(init?.headers ?? {}),
    },
  })
  if (res.status === 401) {
    location.replace('../login/index.html')
    throw new Error('unauthorized')
  }
  return res
}

export function fmtBytes(n) {
  if (!Number.isFinite(n)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`
}

export function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  )
}

export function debounce(fn, ms) {
  let timer = null
  return (...args) => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => fn(...args), ms)
  }
}

let toastTimer = null

/** kind: ok | error | warn，对应左侧竖条颜色 */
export function toast(text, kind = 'ok') {
  const node = el('toast')
  if (node === null) return
  node.textContent = text
  node.classList.toggle('error', kind === 'error')
  node.classList.toggle('warn', kind === 'warn')
  node.classList.add('show')
  if (toastTimer !== null) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => node.classList.remove('show'), 2600)
}

/** 顶部提示条：空文本即收起 */
export function setNotice(id, text, kind = 'danger') {
  const node = el(id)
  if (node === null) return
  node.classList.toggle('warn', kind === 'warn')
  node.classList.toggle('info', kind === 'info')
  node.textContent = text
  node.classList.toggle('show', text !== '')
}
