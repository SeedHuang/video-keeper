import { toast } from '../../ui/ui.js'
import { mountFields } from '../../ui/field.js'

const BASE = 'http://127.0.0.1:7311'

mountFields('fields-root', [
  {
    id: 'root',
    label: '资源目录（绝对路径、存在、可写）',
    control:
      '<div class="input"><input id="root" readonly placeholder="尚未选择目录" /><button class="btn sm ghost" id="pick-root">浏览…</button></div>',
    hint: '不能是磁盘根或用户主目录；<b>此步只记录路径，不做扫描</b>。',
  },
])

mountFields('fields-account', [
  {
    id: 'username',
    label: '用户名',
    control: '<div class="input"><input id="username" placeholder="请输入用户名" autocomplete="off" /></div>',
  },
  {
    id: 'password',
    label: '密码',
    control: '<div class="input"><input id="password" type="password" autocomplete="new-password" /></div>',
    hint: '≥ 8 位，含字母与数字，不能与用户名相同。',
  },
  {
    id: 'password2',
    label: '确认密码',
    control: '<div class="input"><input id="password2" type="password" autocomplete="new-password" /></div>',
  },
])

mountFields('fields-pair', [
  {
    label: '手机配对',
    hint: '用手机扫描设置页的二维码，或在手机上输入 6 位配对码；也可以先跳过，稍后在设置里配对。',
  },
])

const STEP_META = {
  1: { title: '选择资源目录', lead: 'resource 只存你自己的媒体与字幕，不上传、不经过服务器。', label: '01 / 04 · 目录' },
  2: { title: '创建本机账号', lead: 'PC 是账号权威，注册只在这里发生；密码经 scrypt 哈希后入库。', label: '02 / 04 · 账号' },
  3: { title: '配对手机', lead: '配对后可同步与远程播放；也可以稍后再配。', label: '03 / 04 · 配对' },
  4: { title: '完成', lead: '目录与账号已就绪，进入守藏。', label: '04 / 04 · 完成' },
}

const sections = [...document.querySelectorAll('section[data-step]')]
const squares = [...document.querySelectorAll('#steps .s')]
const links = [...document.querySelectorAll('#steps .l')]
const picked = { root: '', username: '' }

function showStep(step) {
  // CSS 用 [data-active="1"] 判显隐，这里必须写 "1" / "0"
  for (const s of sections) s.dataset.active = Number(s.dataset.step) === step ? '1' : '0'
  for (const s of squares) {
    const n = Number(s.dataset.s)
    s.classList.toggle('done', n < step)
    s.classList.toggle('now', n === step)
  }
  for (const [index, link] of links.entries()) link.classList.toggle('done', index + 1 < step)
  document.getElementById('ob-title').textContent = STEP_META[step].title
  document.getElementById('ob-lead').textContent = STEP_META[step].lead
  document.getElementById('step-label').textContent = STEP_META[step].label
  if (step === 4) {
    document.getElementById('sum-root').textContent = picked.root === '' ? '已记录' : picked.root
    document.getElementById('sum-user').textContent = picked.username === '' ? '已创建' : picked.username
  }
}

function showError(step, text) {
  const box = document.getElementById(`err-${step}`)
  document.getElementById(`err-${step}-text`).textContent = text === '' ? '' : `：${text}`
  box.classList.toggle('show', text !== '')
}

async function postJson(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  let data = {}
  try {
    data = await res.json()
  } catch {
    data = {}
  }
  return { ok: res.ok, status: res.status, body: data }
}

async function pickFolder() {
  const root = document.getElementById('root')
  const pickedPath = await window.keeper?.file?.pickFolder?.()
  if (typeof pickedPath === 'string' && pickedPath !== '') {
    root.value = pickedPath
    picked.root = pickedPath
    return
  }
  // 兜底：没有 preload 时允许手输，避免完全走不下去
  root.readOnly = false
  root.focus()
}

/** 启动瞬间主进程可能还没监听端口：重试几次，拿不到就退回第 1 步而不是整页卡死 */
async function loadProgress() {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const res = await fetch(`${BASE}/api/onboarding/state`)
      if (res.ok) return await res.json()
    } catch {
      // 服务还没起来，等一下再试
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  return { nextStep: 1, completedSteps: [] }
}

const state = await loadProgress()
if (typeof state.resourceRoot === 'string' && state.resourceRoot !== '') picked.root = state.resourceRoot
if (typeof state.username === 'string' && state.username !== '') picked.username = state.username
showStep(Math.min(4, state.nextStep ?? 1))

document.getElementById('pick-root').addEventListener('click', () => void pickFolder())

document.getElementById('next-1').addEventListener('click', async () => {
  const resourceRoot = document.getElementById('root').value
  if (resourceRoot === '') {
    showError(1, '请先选择资源目录')
    return
  }
  const r = await postJson('/api/onboarding/step', { step: 1, payload: { resourceRoot } })
  if (!r.ok) {
    showError(1, r.body.message ?? r.body.reason ?? '请检查是否为绝对路径且可写')
    return
  }
  picked.root = resourceRoot
  showError(1, '')
  showStep(2)
})

document.getElementById('back-2').addEventListener('click', () => showStep(1))

document.getElementById('next-2').addEventListener('click', async () => {
  const username = document.getElementById('username').value.trim()
  const password = document.getElementById('password').value
  const confirm = document.getElementById('password2').value
  if (username === '') {
    showError(2, '请填写用户名')
    return
  }
  if (password !== confirm) {
    showError(2, '两次输入的密码不一致')
    return
  }
  const created = await postJson('/api/account', { username, password })
  if (!created.ok) {
    showError(2, created.body.message ?? '请检查用户名与密码')
    return
  }
  const r = await postJson('/api/onboarding/step', { step: 2 })
  if (!r.ok) {
    showError(2, r.body.message ?? '保存进度失败，请重试')
    return
  }
  picked.username = username
  showError(2, '')
  showStep(3)
})

document.getElementById('back-3').addEventListener('click', () => showStep(2))

async function finishPairing() {
  const r = await postJson('/api/onboarding/step', { step: 3 })
  if (!r.ok) {
    toast(r.body.message ?? '保存进度失败，请重试', 'error')
    return
  }
  showStep(4)
}

document.getElementById('skip-3').addEventListener('click', () => void finishPairing())
document.getElementById('next-3').addEventListener('click', () => void finishPairing())

document.getElementById('back-4').addEventListener('click', () => showStep(3))

document.getElementById('finish').addEventListener('click', async () => {
  const r = await postJson('/api/onboarding/step', { step: 4 })
  if (!r.ok) {
    // 失败就留在第 4 步并提示，不静默重载（重载会闪回第 1 步）
    toast(r.body.message ?? `进入失败（${r.status}），请重试`, 'error')
    return
  }
  // 引导完成后由登录页接管：主进程下次启动也会按「已完成 + 无会话」选登录页
  location.replace('../login/index.html')
})
