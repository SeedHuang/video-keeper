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

export function formatLock(remainSeconds) {
  return `已锁定，还需 ${Math.floor(remainSeconds / 60)} 分 ${remainSeconds % 60} 秒`
}

document.getElementById('submit').addEventListener('click', async () => {
  const username = document.getElementById('username').value
  const password = document.getElementById('password').value
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await res.json()
  if (body.error === 'E_LOCKED') {
    setError('lock-hint', formatLock(body.remainSeconds))
    return
  }
  if (body.error) {
    setError('error', '用户名或密码不正确')
    return
  }
  setError('error', '')
  setError('lock-hint', '')
  if (body.token) localStorage.setItem('keeper.token', body.token)
  location.href = '../overview/index.html'
})

async function refreshQr() {
  const res = await fetch(`${BASE}/api/pairing/qr`, { method: 'POST' })
  const qr = await res.json()
  const box = document.getElementById('qr')
  if (typeof qr.qrSvg === 'string' && qr.qrSvg !== '') {
    box.innerHTML = qr.qrSvg
  }
  checkCodeEl.textContent = `核对码 ${qr.checkCode} · 2 分钟内有效`
}

refreshQr()
