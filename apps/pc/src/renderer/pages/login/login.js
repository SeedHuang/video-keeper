import { BASE } from '../../ui/ui.js'

const err = document.getElementById('error')
const lockHint = document.getElementById('lock-hint')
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
    lockHint.textContent = formatLock(body.remainSeconds)
    lockHint.classList.add('show')
    return
  }
  if (body.error) {
    err.textContent = '用户名或密码不正确'
    err.classList.add('show')
    return
  }
  err.textContent = ''
  err.classList.remove('show')
  lockHint.classList.remove('show')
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
