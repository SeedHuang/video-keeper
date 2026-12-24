import { api, confirmDialog, el, escapeHtml, fmtBytes, setNotice } from '../../ui/ui.js'

async function loadRejected() {
  const body = (await api('/sync/rejected').then((res) => res.json())) ?? { items: [] }
  const items = body.items ?? []
  el('st-rejected').textContent = String(items.length)
  el('rejected-count').textContent = String(items.length)
  const tbody = el('rejected')
  tbody.innerHTML = ''
  for (const row of items) {
    const tr = document.createElement('tr')
    tr.innerHTML = `<td><div class="name">${escapeHtml(row.path.split('/').pop())}</div><div class="meta">${escapeHtml(row.path)}</div></td><td class="num">${fmtBytes(row.sizeBytes)}</td><td>${escapeHtml(row.originDeviceId ?? '本机')}</td><td>${new Date(row.rejectedAt).toLocaleString()}</td>`
    const td = document.createElement('td')
    const btn = document.createElement('button')
    btn.className = 'btn sm danger'
    btn.textContent = '解除'
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '解除拒收',
        message: `解除后，手机可以重新上传这个文件。\n确定解除 ${row.path}？`,
        okText: '解除',
        danger: true,
      })
      if (!ok) return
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
  const cfg = (await api('/api/config').then((res) => res.json())) ?? {}
  el('st-port').textContent = '7311'
  try {
    const session = (await api('/api/auth/session').then((res) => res.json())) ?? {}
    el('st-conn').textContent = session.authenticated ? '本机已登录' : '未登录'
  } catch {
    el('st-conn').textContent = '未登录'
  }
  try {
    const devices = (await api('/api/devices').then((res) => res.json())) ?? { items: [] }
    const items = devices.items ?? []
    el('st-devices').textContent = String(items.length)
    el('devices-count').textContent = String(items.length)
    const tbody = el('devices')
    tbody.innerHTML = ''
    for (const d of items) {
      const tr = document.createElement('tr')
      tr.innerHTML = `<td><div class="name">${escapeHtml(d.name ?? d.deviceId ?? '—')}</div><div class="meta">${escapeHtml(d.deviceId ?? '')}</div></td><td>${escapeHtml(d.platform ?? 'Android')}</td><td>${d.boundAt ? new Date(d.boundAt).toLocaleString() : '—'}</td><td>${d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : '—'}</td><td><button class="btn sm ghost" data-id="${escapeHtml(d.deviceId ?? '')}">解绑</button></td>`
      tbody.append(tr)
    }
    el('devices-empty').hidden = items.length > 0
  } catch {
    el('st-devices').textContent = '0'
    el('devices-empty').hidden = false
  }
  if (cfg.resourceRoot) {
    setNotice('notice', '')
  } else {
    setNotice('notice', '尚未选择资源目录，同步不会启动；请先到概览页选择目录', 'warn')
  }
}

el('pair').addEventListener('click', async () => {
  const res = await api('/api/pairing/code', { method: 'POST', body: '{}' })
  const body = await res.json()
  el('pair-code').textContent = body.code ?? '······'
  el('pair-result').textContent = body.code
    ? `配对码 ${body.code}，5 分钟内有效，输错 5 次作废`
    : (body.message ?? '生成失败，请重试')
})

void loadStatus()
void loadRejected()
