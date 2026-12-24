import { BASE, setError } from '../../ui/ui.js'
import { mountFields } from '../../ui/field.js'

mountFields('fields-login', [
  {
    id: 'username',
    label: '用户名',
    control: '<div class="inp"><input id="username" placeholder="用户名" autocomplete="username" /></div>',
  },
  {
    id: 'password',
    label: '密码',
    control: '<div class="inp"><input id="password" type="password" placeholder="密码" autocomplete="current-password" /></div>',
  },
])

const checkCodeEl = document.getElementById('check-code')
const submitEl = document.getElementById('submit')
const qrEl = document.getElementById('qr')
const refreshEl = document.getElementById('qr-refresh')
const usernameEl = document.getElementById('username')
const passwordEl = document.getElementById('password')

export function formatLock(remainSeconds) {
  return `已锁定，还需 ${Math.floor(remainSeconds / 60)} 分 ${remainSeconds % 60} 秒`
}

// 预填上次成功登录的用户名（只存名字，不存密码与 token）
const lastUsername = localStorage.getItem('keeper.lastUsername')
if (lastUsername !== null && lastUsername !== '') usernameEl.value = lastUsername

let lockedTimer = null

/** 锁定期：提示放卡片顶部，同时禁用输入、提交与二维码刷新 */
function applyLock(remainSeconds) {
  setError('lock-hint', formatLock(remainSeconds))
  submitEl.dataset.locked = '1'
  submitEl.disabled = true
  usernameEl.disabled = true
  passwordEl.disabled = true
  refreshEl.disabled = true
  if (lockedTimer !== null) clearInterval(lockedTimer)
  let left = remainSeconds
  lockedTimer = setInterval(() => {
    left -= 1
    if (left <= 0) {
      clearInterval(lockedTimer)
      lockedTimer = null
      setError('lock-hint', '')
      submitEl.dataset.locked = ''
      submitEl.disabled = false
      usernameEl.disabled = false
      passwordEl.disabled = false
      refreshEl.disabled = false
      return
    }
    setError('lock-hint', formatLock(left))
  }, 1000)
}

async function submitLogin() {
  if (submitEl.disabled) return
  const username = usernameEl.value.trim()
  const password = passwordEl.value
  submitEl.disabled = true
  submitEl.textContent = '登录中…'
  setError('error', '')
  try {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    const body = await res.json().catch(() => ({}))
    if (body.error === 'E_LOCKED') {
      applyLock(body.remainSeconds ?? 60)
      return
    }
    if (body.error) {
      setError('error', '用户名或密码不正确')
      return
    }
    if (body.token) localStorage.setItem('keeper.token', body.token)
    localStorage.setItem('keeper.lastUsername', username)
    location.href = '../overview/index.html'
  } catch {
    setError('error', '登录服务不可用，请稍后重试')
  } finally {
    submitEl.textContent = '登录'
    if (submitEl.dataset.locked !== '1') submitEl.disabled = false
  }
}

submitEl.addEventListener('click', () => void submitLogin())

// 回车提交：焦点在用户名或密码里都直接登录
for (const input of [usernameEl, passwordEl]) {
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    void submitLogin()
  })
}

let qrTimer = null

function startQrCountdown(expiresAt) {
  if (qrTimer !== null) clearInterval(qrTimer)
  const tick = () => {
    const left = Number(expiresAt) - Date.now()
    if (!Number.isFinite(left) || left <= 0) {
      clearInterval(qrTimer)
      qrTimer = null
      qrEl.classList.add('expired')
      checkCodeEl.textContent = '二维码已过期，请重新生成'
      refreshEl.hidden = false
      return
    }
    const ss = String(Math.floor(left / 1000)).padStart(2, '0')
    checkCodeEl.textContent = `${checkCodeEl.dataset.base ?? ''} · ${ss} 秒后过期`
  }
  tick()
  qrTimer = setInterval(tick, 1000)
}

async function refreshQr() {
  refreshEl.hidden = true
  qrEl.classList.remove('expired')
  try {
    const res = await fetch(`${BASE}/api/pairing/qr`, { method: 'POST' })
    const qr = await res.json().catch(() => ({}))
    if (typeof qr.qrSvg === 'string' && qr.qrSvg !== '') {
      qrEl.innerHTML = qr.qrSvg
      checkCodeEl.dataset.base = `核对码 ${qr.checkCode}`
      checkCodeEl.textContent = checkCodeEl.dataset.base
      startQrCountdown(qr.expiresAt)
      return
    }
  } catch {
    /* 落到下面的统一失败态 */
  }
  qrEl.innerHTML = '<span class="placeholder">二维码生成失败</span>'
  checkCodeEl.textContent = '二维码生成失败，请点重新生成'
  refreshEl.hidden = false
}

refreshEl.addEventListener('click', () => void refreshQr())

void refreshQr()
