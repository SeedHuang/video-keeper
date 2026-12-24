/**
 * 守藏 PC 页面公共件：请求、格式化、提示。
 * 页面脚本只 import 这里，不各写一份 api / fmtBytes。
 */

import { field } from './field.js'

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

/** 取 JSON：非 2xx 或响应不是 JSON 时给 fallback，不再每处写 res.ok ? res.json() : 默认值 */
export async function getJson(path, fallback = null) {
  const res = await api(path)
  if (!res.ok) return fallback
  try {
    return await res.json()
  } catch {
    return fallback
  }
}

/** 错误行显隐：文案为空即收起；同时兼容 .show 与 hidden 两种旧写法 */
export function setError(id, text) {
  const node = el(id)
  if (node === null) return
  node.textContent = text
  node.classList.toggle('show', text !== '')
  node.hidden = text === ''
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
      <div id="ui-dialog-body"></div>
      <div class="btns">
        <button class="btn ghost" id="ui-dialog-cancel">取消</button>
        <button class="btn primary" id="ui-dialog-ok">确定</button>
      </div>
    </div>`
  document.body.append(shell)
  return shell
}

/** 每次打开前清空正文：同一个外壳轮流给 confirm / alert / prompt / 表单用 */
function dialogBody() {
  const shell = ensureDialog()
  const body = shell.querySelector('#ui-dialog-body')
  body.innerHTML = ''
  return { shell, body }
}

/**
 * 对话框外壳：焦点、Esc / 回车、点遮罩关闭只在这里处理。
 * read() 交出「确定」的结果；validate 返回错误文案时留在对话框里并显示原因。
 */
function present({ title, okText = '确定', cancelText = '取消', danger = false, cancel = true, cancelValue = null, read, validate, focus } = {}) {
  return new Promise((resolve) => {
    const shell = ensureDialog()
    const okBtn = el('ui-dialog-ok')
    const cancelBtn = el('ui-dialog-cancel')

    el('ui-dialog-title').textContent = title ?? ''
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
    const onCancel = () => finish(cancelValue)
    const onOk = () => {
      const value = typeof read === 'function' ? read() : true
      const error = typeof validate === 'function' ? validate(value) : ''
      if (error !== '') {
        const errorNode = shell.querySelector('#ui-dialog-error')
        if (errorNode !== null) {
          errorNode.textContent = error
          errorNode.classList.add('show')
        }
        return
      }
      finish(value)
    }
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
    const target = focus === undefined ? shell.querySelector('.dialog input, .dialog select') : shell.querySelector(focus)
    if (target instanceof HTMLElement) {
      target.focus()
      if (target instanceof HTMLInputElement) target.select()
    } else {
      okBtn.focus()
    }
  })
}

export function confirmDialog({ message = '', ...options } = {}) {
  const { body } = dialogBody()
  body.innerHTML = `<p>${escapeHtml(message)}</p>`
  return present({ ...options, cancelValue: false }).then((result) => result === true)
}

export function alertDialog({ message = '', okText = '知道了', ...options } = {}) {
  const { body } = dialogBody()
  body.innerHTML = `<p>${escapeHtml(message)}</p>`
  return present({ ...options, okText, cancel: false, cancelValue: undefined }).then(() => undefined)
}

export function promptDialog({ message = '', value = '', placeholder = '', type = 'text', ...options } = {}) {
  const { body } = dialogBody()
  const hint = message === '' ? '' : `<p>${escapeHtml(message)}</p>`
  // 密钥类输入必须走密码型控件：粘贴后不回显（设置页契约）
  const inputType = type === 'password' ? 'password' : 'text'
  body.innerHTML = `${hint}<div class="inp"><input id="ui-dialog-input" type="${inputType}" autocomplete="off" /></div>`
  const input = body.querySelector('#ui-dialog-input')
  input.value = value
  input.placeholder = placeholder
  return present({ ...options, read: () => input.value.trim(), cancelValue: null })
}

/**
 * 表单对话框：文本 / 下拉字段都走同一个对话框外壳，页面不再各写一份 `.modal`。
 * fields: [{ name, label, type: 'text' | 'select', value, placeholder, options: [{ value, label }] }]
 * 返回 { [name]: value }；取消返回 null；validate(values) 返回错误文案时留在对话框里。
 */
export function formDialog({ fields = [], validate, focus, okText = '保存', ...options } = {}) {
  const { body } = dialogBody()
  body.innerHTML =
    fields
      .map((item) => {
        const id = `ui-field-${item.name}`
        const label = escapeHtml(item.label ?? '')
        if (item.type === 'select') {
          const options = (item.options ?? [])
            .map(
              (option) =>
                `<option value="${escapeHtml(option.value)}"${option.value === item.value ? ' selected' : ''}>${escapeHtml(option.label)}</option>`,
            )
            .join('')
          return field({ id, label, control: `<div class="inp sel"><select id="${id}">${options}</select></div>` })
        }
        return field({
          id,
          label,
          control: `<div class="inp"><input id="${id}" value="${escapeHtml(item.value ?? '')}" placeholder="${escapeHtml(item.placeholder ?? '')}" autocomplete="off" /></div>`,
        })
      })
      .join('') + '<p class="error" id="ui-dialog-error"></p>'

  const read = () => {
    const values = {}
    for (const item of fields) {
      const node = body.querySelector(`#ui-field-${item.name}`)
      values[item.name] = node instanceof HTMLInputElement || node instanceof HTMLSelectElement ? node.value.trim() : ''
    }
    return values
  }
  const focusSelector = focus === undefined ? undefined : `#ui-field-${focus}`
  return present({ ...options, okText, read, validate, focus: focusSelector, cancelValue: null })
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
