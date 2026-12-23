const BASE = 'http://127.0.0.1:7311'
const token = localStorage.getItem('keeper.token') ?? ''

async function api(path) {
  const res = await fetch(`${BASE}${path}`, { headers: { 'x-keeper-token': token } })
  if (res.status === 401) {
    location.replace('../login/index.html')
    throw new Error('unauthorized')
  }
  return res.json()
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

const setText = (id, text) => {
  const el = document.getElementById(id)
  if (el) el.textContent = text
}

async function load() {
  const cfg = await api('/api/config')
  const root = cfg.resourceRoot ?? cfg.settings?.resourcePath
  if (!root) {
    document.getElementById('guide').style.display = 'block'
    document.getElementById('cards').hidden = true
    document.getElementById('body').hidden = true
    return
  }
  document.getElementById('guide').style.display = 'none'
  document.getElementById('cards').hidden = false
  document.getElementById('body').hidden = false

  try {
    const summary = await api('/api/library/summary')
    setText('stat-ip', String(summary.ipCount ?? 0))
    setText('stat-file', String(summary.fileCount ?? 0))
    setText('stat-used', fmtBytes(summary.usedBytes ?? 0))
    setText('stat-pending', String(summary.pendingResults ?? 0))
    setText(
      'storage',
      `已用 ${fmtBytes(summary.usedBytes ?? 0)} · 可释放 ${fmtBytes(summary.reclaimableBytes ?? 0)} · 磁盘 ${fmtBytes(summary.diskTotalBytes ?? 0)}`,
    )
  } catch (err) {
    document.getElementById('recent-err').hidden = false
    document.getElementById('recent-err').textContent = '统计加载失败，可重试'
  }

  try {
    const list = await api('/api/library/files?onlyProbed=1&sort=updated&pageSize=10')
    const tbody = document.getElementById('recent')
    tbody.innerHTML = ''
    for (const row of list.items ?? []) {
      const tr = document.createElement('tr')
      const name = row.path.split('/').pop()
      tr.innerHTML = `<td>${name}</td><td>${row.kind}</td><td>${fmtBytes(row.size_bytes)}</td><td>${new Date(row.updated_at).toLocaleString()}</td>`
      tr.addEventListener('click', () => {
        location.href = `../library/index.html?path=${encodeURIComponent(row.path)}`
      })
      tbody.append(tr)
    }
    document.getElementById('recent-empty').hidden = (list.items ?? []).length > 0
    if ((list.items ?? []).length === 0) {
      document.getElementById('recent-empty').textContent = '还没有内容，拖文件进来'
    }
  } catch (err) {
    document.getElementById('recent-err').hidden = false
    document.getElementById('recent-err').textContent = '最近入库加载失败'
  }
}

document.getElementById('refresh').addEventListener('click', () => load())
document.getElementById('add-file').addEventListener('click', () => {
  location.href = '../library/index.html'
})
document.getElementById('pick-dir').addEventListener('click', async () => {
  const path = prompt('资源目录的绝对路径')
  if (!path) return
  const res = await fetch(`${BASE}/api/config/resource-root`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-keeper-token': token },
    body: JSON.stringify({ path }),
  })
  const body = await res.json()
  if (!res.ok) {
    document.getElementById('guide-err').textContent = body.message ?? '目录不可用'
    return
  }
  location.reload()
})
document.getElementById('new-dir').addEventListener('click', () => {
  document.getElementById('guide-err').textContent = '请在系统对话框里新建目录后回到这里选择'
})

load()
