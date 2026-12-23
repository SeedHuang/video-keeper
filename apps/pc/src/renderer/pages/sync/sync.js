const BASE = 'http://127.0.0.1:7311'
const token = localStorage.getItem('keeper.token') ?? ''

const el = (id) => document.getElementById(id)

async function api(path, init) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-keeper-token': token, ...(init?.headers ?? {}) },
  })
  if (res.status === 401) {
    location.replace('../login/index.html')
    throw new Error('unauthorized')
  }
  return res
}

const fmtBytes = (n) => {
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

async function loadRejected() {
  const body = (await (await api('/sync/rejected')).json()) ?? { items: [] }
  const items = body.items ?? []
  el('st-rejected').textContent = String(items.length)
  const tbody = el('rejected')
  tbody.innerHTML = ''
  for (const row of items) {
    const tr = document.createElement('tr')
    tr.innerHTML = `<td>${row.path}</td><td>${fmtBytes(row.sizeBytes)}</td><td>${row.originDeviceId ?? '本机'}</td><td>${new Date(row.rejectedAt).toLocaleString()}</td>`
    const td = document.createElement('td')
    const btn = document.createElement('button')
    btn.className = 'danger'
    btn.textContent = '解除'
    btn.addEventListener('click', async () => {
      if (!confirm(`解除后，手机可以重新上传这个文件。\n确定解除 ${row.path}？`)) return
      await api(`/sync/rejected?path=${encodeURIComponent(row.path)}`, { method: 'DELETE' })
      await loadRejected()
    })
    td.append(btn)
    tr.append(td)
    tbody.append(tr)
  }
  el('rejected-empty').hidden = items.length > 0
}

async function loadStatus() {
  const cfg = (await (await api('/api/config')).json()) ?? {}
  el('st-port').textContent = '7311'
  try {
    const session = (await (await api('/api/auth/session')).json()) ?? {}
    el('st-conn').textContent = session.authenticated ? '本机已登录' : '未登录'
  } catch {
    el('st-conn').textContent = '未登录'
  }
  try {
    const devices = (await (await api('/api/devices')).json()) ?? { items: [] }
    const items = devices.items ?? []
    el('st-devices').textContent = String(items.length)
    const tbody = el('devices')
    tbody.innerHTML = ''
    for (const d of items) {
      const tr = document.createElement('tr')
      tr.innerHTML = `<td>${d.name ?? d.deviceId ?? '—'}</td><td>${d.platform ?? 'Android'}</td><td>${d.boundAt ? new Date(d.boundAt).toLocaleString() : '—'}</td><td>${d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : '—'}</td><td><button class="ghost" data-id="${d.deviceId ?? ''}">解绑</button></td>`
      tbody.append(tr)
    }
    el('devices-empty').hidden = items.length > 0
  } catch {
    el('st-devices').textContent = '0'
    el('devices-empty').hidden = false
  }
  if (cfg.resourceRoot) {
    el('notice').style.display = 'none'
  } else {
    el('notice').style.display = 'block'
    el('notice').textContent = '尚未选择资源目录，同步不会启动；请先到概览页选择目录'
  }
}

el('pair').addEventListener('click', async () => {
  const res = await api('/api/pairing/code', { method: 'POST', body: '{}' })
  const body = await res.json()
  el('pair-result').textContent = body.code
    ? `配对码 ${body.code}，5 分钟内有效，输错 5 次作废`
    : (body.message ?? '生成失败，请重试')
})

loadStatus()
loadRejected()
