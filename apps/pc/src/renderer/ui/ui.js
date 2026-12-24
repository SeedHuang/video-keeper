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
let toastNode = null

/** kind: ok | error | warn，对应左侧竖条颜色；没有占位节点时自动挂到 body */
export function toast(text, kind = 'ok') {
  if (toastNode === null) {
    toastNode = el('toast')
    if (toastNode === null) {
      toastNode = document.createElement('div')
      toastNode.id = 'toast'
      toastNode.className = 'toast'
      document.body.append(toastNode)
    }
  }
  toastNode.textContent = text
  toastNode.classList.toggle('error', kind === 'error')
  toastNode.classList.toggle('warn', kind === 'warn')
  toastNode.classList.add('show')
  if (toastTimer !== null) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toastNode.classList.remove('show'), 2600)
}

function ensureDialog() {
  let shell = el('ui-dialog')
  if (shell !== null) return shell
  shell = document.createElement('div')
  shell.id = 'ui-dialog'
  shell.className = 'modal'
  shell.innerHTML = `
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ui-dialog-title">
      <h3 id="ui-dialog-title"></h3>
      <p id="ui-dialog-message"></p>
      <div class="inp" id="ui-dialog-input-wrap"><input id="ui-dialog-input" autocomplete="off" /></div>
      <div class="btns">
        <button class="btn ghost" id="ui-dialog-cancel">取消</button>
        <button class="btn primary" id="ui-dialog-ok">确定</button>
      </div>
    </div>`
  document.body.append(shell)
  return shell
}

/**
 * 页内对话框：confirm / alert / prompt 共用一套 DOM，替代原生 window.confirm 这类系统弹窗。
 * 返回 true/false（confirm）、undefined（alert）或输入串/null（prompt）。
 */
function openDialog({ title, message, okText = '确定', cancelText = '取消', danger = false, input = false, value = '', placeholder = '', cancel = true }) {
  return new Promise((resolve) => {
    const shell = ensureDialog()
    const titleEl = el('ui-dialog-title')
    const messageEl = el('ui-dialog-message')
    const inputWrap = el('ui-dialog-input-wrap')
    const inputEl = el('ui-dialog-input')
    const okBtn = el('ui-dialog-ok')
    const cancelBtn = el('ui-dialog-cancel')

    titleEl.textContent = title ?? ''
    messageEl.textContent = message ?? ''
    messageEl.hidden = (message ?? '') === ''
    inputWrap.hidden = !input
    inputEl.value = value
    inputEl.placeholder = placeholder
    okBtn.textContent = okText
    okBtn.className = danger ? 'btn danger' : 'btn primary'
    cancelBtn.textContent = cancelText
    cancelBtn.hidden = !cancel

    const finish = (result) => {
      shell.classList.remove('show')
      document.removeEventListener('keydown', onKey, true)
      shell.onclick = null
      resolve(result)
    }
    const onCancel = () => finish(input ? null : false)
    const onOk = () => finish(input ? inputEl.value.trim() : true)
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCancel()
        return
      }
      if (event.key === 'Enter') {
        event.stopPropagation()
        onOk()
      }
    }

    okBtn.onclick = onOk
    cancelBtn.onclick = onCancel
    shell.onclick = (event) => {
      if (event.target === shell) onCancel()
    }
    document.addEventListener('keydown', onKey, true)
    shell.classList.add('show')
    if (input) {
      inputEl.focus()
      inputEl.select()
    } else {
      okBtn.focus()
    }
  })
}

export function confirmDialog(options) {
  return openDialog({ ...options, cancel: true }).then((result) => result === true)
}

export function alertDialog({ okText = '知道了', ...options }) {
  return openDialog({ ...options, okText, cancel: false }).then(() => undefined)
}

export function promptDialog(options) {
  return openDialog({ ...options, input: true })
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
