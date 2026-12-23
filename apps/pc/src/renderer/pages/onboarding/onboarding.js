const BASE = 'http://127.0.0.1:7311'

const sections = [...document.querySelectorAll('section[data-step]')]
const labels = [...document.querySelectorAll('#steps span')]

function showStep(step) {
  for (const s of sections) s.dataset.active = String(Number(s.dataset.step) === step)
  for (const l of labels) l.dataset.active = String(Number(l.dataset.stepLabel) === step)
}

async function postStep(step, payload = {}) {
  const res = await fetch(`${BASE}/api/onboarding/step`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ step, payload }),
  })
  return { ok: res.ok, body: await res.json() }
}

const state = await (await fetch(`${BASE}/api/onboarding/state`)).json()
showStep(Math.min(4, state.nextStep ?? 1))

document.getElementById('next-1').addEventListener('click', async () => {
  const resourceRoot = document.getElementById('root').value
  const r = await postStep(1, { resourceRoot })
  if (!r.ok) {
    document.getElementById('err-1').textContent = '资源目录不合法，请检查是否为绝对路径且可写'
    return
  }
  showStep(2)
})

document.getElementById('next-2').addEventListener('click', async () => {
  const username = document.getElementById('username').value
  const password = document.getElementById('password').value
  const res = await fetch(`${BASE}/api/account`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (!res.ok) {
    document.getElementById('err-2').textContent = '密码不合法（≥8 位、含字母与数字、不能与用户名相同）'
    return
  }
  await postStep(2)
  showStep(3)
})

document.getElementById('next-3').addEventListener('click', async () => {
  await postStep(3)
  showStep(4)
})

document.getElementById('finish').addEventListener('click', async () => {
  await postStep(4)
  location.reload()
})
