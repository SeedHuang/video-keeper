import { api, el, escapeHtml, fmtBytes, promptDialog } from '../../ui/ui.js'

function setText(id, text) {
  const node = el(id)
  if (node !== null) node.textContent = text
}

function stamp() {
  const now = new Date()
  setText('topbar-meta', `上次刷新 ${now.toLocaleTimeString('zh-CN', { hour12: false })}`)
}

async function load() {
  const cfg = await api('/api/config').then((res) => res.json())
  const root = cfg.resourceRoot ?? cfg.settings?.resourcePath
  setText('side-root', root ?? '未选择目录')
  if (!root) {
    el('guide').classList.add('show')
    el('cards').hidden = true
    el('body').hidden = true
    return
  }
  el('guide').classList.remove('show')
  el('cards').hidden = false
  el('body').hidden = false
  stamp()

  try {
    const summary = await api('/api/library/summary').then((res) => res.json())
    setText('stat-ip', String(summary.ipCount ?? 0))
    setText('stat-file', String(summary.fileCount ?? 0))
    setText('stat-used', fmtBytes(summary.usedBytes ?? 0))
    setText('stat-pending', String(summary.pendingResults ?? 0))
    setText(
      'stat-used-hint',
      summary.diskTotalBytes ? `磁盘 ${fmtBytes(summary.diskTotalBytes)}` : '磁盘占用',
    )
    setText(
      'storage',
      `已用 ${fmtBytes(summary.usedBytes ?? 0)} · 可释放 ${fmtBytes(summary.reclaimableBytes ?? 0)}`,
    )
  } catch {
    el('recent-err').hidden = false
    el('recent-err').textContent = '统计加载失败，可重试'
  }

  try {
    const list = await api('/api/library/files?onlyProbed=1&sort=updated&pageSize=10').then((res) => res.json())
    const items = list.items ?? []
    const tbody = el('recent')
    tbody.innerHTML = ''
    for (const row of items) {
      const tr = document.createElement('tr')
      const name = row.path.split('/').pop()
      tr.innerHTML = `<td><div class="name">${escapeHtml(name)}</div><div class="meta">${escapeHtml(row.path)}</div></td><td><span class="badge">${escapeHtml(row.kind)}</span></td><td class="num">${fmtBytes(row.size_bytes)}</td><td>${new Date(row.updated_at).toLocaleString()}</td>`
      tr.addEventListener('click', () => {
        location.href = `../library/index.html?path=${encodeURIComponent(row.path)}`
      })
      tbody.append(tr)
    }
    setText('recent-count', String(items.length))
    el('recent-empty').hidden = items.length > 0
  } catch {
    el('recent-err').hidden = false
    el('recent-err').textContent = '最近入库加载失败'
  }
}

// 从资源页导入后切回概览：聚焦即重载，不用手动刷新
window.addEventListener('focus', () => {
  void load()
})

el('refresh').addEventListener('click', () => void load())
el('add-file').addEventListener('click', () => {
  location.href = '../library/index.html'
})
// 统计卡即入口：作品 → 资源页按作品，文件 → 按文件（ui/pc/pages/overview/index.md 三、统计卡）
for (const card of document.querySelectorAll('.stat[data-goto]')) {
  card.addEventListener('click', () => {
    location.href = card.dataset.goto
  })
}
el('quick-add').addEventListener('click', () => {
  location.href = '../library/index.html'
})
el('quick-open').addEventListener('click', async () => {
  const cfg = await api('/api/config').then((res) => res.json())
  const root = cfg.resourceRoot ?? cfg.settings?.resourcePath
  if (!root) return
  if (window.keeper?.shell?.openPath) await window.keeper.shell.openPath(root)
})
el('pick-dir').addEventListener('click', async () => {
  // 优先系统目录选择器；没有 preload 时才退回页内输入框，不用原生 prompt
  const picked = window.keeper?.file?.pickFolder
    ? await window.keeper.file.pickFolder()
    : await promptDialog({
        title: '选择资源目录',
        message: '输入资源目录的绝对路径',
        placeholder: 'D:\\Media',
        okText: '确定',
      })
  if (typeof picked !== 'string' || picked === '') return
  const res = await api('/api/config/resource-root', {
    method: 'POST',
    body: JSON.stringify({ path: picked }),
  })
  const body = await res.json()
  if (!res.ok) {
    const err = el('guide-err')
    err.textContent = body.message ?? '目录不可用'
    err.classList.add('show')
    return
  }
  location.reload()
})
el('new-dir').addEventListener('click', () => {
  const err = el('guide-err')
  err.textContent = '请在系统对话框里新建目录后回到这里选择'
  err.classList.add('show')
})

void load()
