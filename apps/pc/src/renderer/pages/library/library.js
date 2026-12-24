const BASE = 'http://127.0.0.1:7311'
const token = localStorage.getItem('keeper.token') ?? ''

const state = {
  keyword: '',
  kind: 'all',
  view: 'byIp',
  page: 1,
  root: null,
  rootLost: false,
  rows: [],
  selected: new Map(),
}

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

const el = (id) => document.getElementById(id)

function setSelectionBar() {
  const bar = el('selection')
  const count = state.selected.size
  bar.classList.toggle('on', count > 0)
  let bytes = 0
  for (const row of state.selected.values()) bytes += row.size_bytes
  el('selection-text').textContent = `已选 ${count} 项 · 合计 ${fmtBytes(bytes)}`
}

function clearSelection() {
  state.selected.clear()
  document.querySelectorAll('tbody input[type=checkbox]').forEach((cb) => {
    cb.checked = false
  })
  setSelectionBar()
}

function renderHead() {
  if (state.view === 'byIp') {
    el('thead').innerHTML =
      '<tr><th></th><th>作品名</th><th>类型</th><th>物料数</th><th>时长</th><th>大小</th><th>更新时间</th><th>操作</th></tr>'
  } else {
    el('thead').innerHTML =
      '<tr><th></th><th>文件名</th><th>类型</th><th>语言</th><th>大小</th><th>状态</th><th>操作</th></tr>'
  }
}

function statusBadge(row) {
  if (row.state === 'orphan') return '<span class="badge">孤立</span>'
  if (row.state === 'missing') return '<span class="badge">缺失</span>'
  if (row.state === 'rejected') return '<span class="badge">重复</span>'
  return ''
}

function renderRows() {
  const tbody = el('tbody')
  tbody.innerHTML = ''
  for (const row of state.rows) {
    const tr = document.createElement('tr')
    const name = row.path.split('/').pop()
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    const tdCb = document.createElement('td')
    tdCb.append(cb)
    cb.addEventListener('click', (e) => e.stopPropagation())
    cb.addEventListener('change', () => {
      if (cb.checked) state.selected.set(row.path, row)
      else state.selected.delete(row.path)
      setSelectionBar()
    })
    tr.append(tdCb)

    if (state.view === 'byIp') {
      tr.insertAdjacentHTML(
        'beforeend',
        `<td>${row.ip_id ? row.path.split('/').pop() : '—'}</td><td>${row.kind}</td><td>1</td><td>—</td><td>${fmtBytes(row.size_bytes)}</td><td>${new Date(row.updated_at).toLocaleString()}</td><td>${statusBadge(row)}</td>`,
      )
    } else {
      tr.insertAdjacentHTML(
        'beforeend',
        `<td>${name}</td><td>${row.kind}</td><td>${row.lang ?? '—'}</td><td>${fmtBytes(row.size_bytes)}</td><td>${statusBadge(row)}</td><td>${row.role ?? ''}</td>`,
      )
    }
    tr.addEventListener('dblclick', () => openDrawer(row))
    tbody.append(tr)
  }
  el('empty').hidden = state.rows.length > 0
  el('empty').textContent = state.rows.length > 0
    ? ''
    : state.rootLost
      ? '资源目录丢失或没有权限，请重新选择目录'
      : state.keyword || state.kind !== 'all'
        ? '没有符合条件的文件'
        : '还没有内容，拖文件进来或点「添加文件」'
}

function openDrawer(row) {
  el('drawer').classList.add('on')
  el('drawer-title').textContent = row.path.split('/').pop()
  el('drawer-path').textContent = row.path
  el('drawer-meta').textContent = `${row.kind} · ${row.format} · ${fmtBytes(row.size_bytes)} · ${row.state}`
  el('drawer').dataset.path = row.path
}

async function load() {
  const cfg = await (await api('/api/config')).json()
  state.root = cfg.resourceRoot ?? cfg.settings?.resourcePath ?? null
  if (!state.root) {
    el('notice').style.display = 'block'
    el('notice').textContent = '尚未选择资源目录：请在概览页选择目录后再回来'
    state.rootLost = true
    state.rows = []
    renderRows()
    return
  }

  try {
    const summary = await (await api('/api/library/summary')).json()
    if (summary.error === 'E_NO_RESOURCE') throw new Error('no resource')
    el('sum-used').textContent = fmtBytes(summary.usedBytes)
    el('sum-reclaim').textContent = fmtBytes(summary.reclaimableBytes)
    el('sum-ip').textContent = String(summary.ipCount ?? 0)
    el('sum-file').textContent = String(summary.fileCount ?? 0)
    el('notice').style.display = 'none'
    state.rootLost = false
  } catch {
    el('notice').style.display = 'block'
    el('notice').textContent = '目录丢失或不可读，请重新选择目录'
    state.rootLost = true
  }

  const q = new URLSearchParams({
    keyword: state.keyword,
    kind: state.kind,
    view: state.view,
    page: String(state.page),
    pageSize: '200',
  })
  const list = await (await api(`/api/library/files?${q}`)).json()
  state.rows = list.items ?? []
  el('chip-all').textContent = `全部 ${list.counts?.all ?? 0}`
  const chips = document.querySelectorAll('.chip[data-kind]')
  chips.forEach((chip) => {
    const kind = chip.dataset.kind
    const n = kind === 'all' ? (list.counts?.all ?? 0) : (list.counts?.[kind] ?? 0)
    chip.textContent = `${chip.textContent.replace(/\s\d+$/, '')} ${n}`
    chip.classList.toggle('active', kind === state.kind)
  })
  renderHead()
  renderRows()
  clearSelection()
}

el('search').addEventListener(
  'input',
  debounce(() => {
    state.keyword = el('search').value.trim()
    state.page = 1
    load()
  }, 300),
)

function debounce(fn, ms) {
  let t
  return (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
}

document.querySelectorAll('.chip[data-kind]').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.kind = chip.dataset.kind
    state.page = 1
    clearSelection()
    load()
  })
})

document.querySelectorAll('.chip[data-view]').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.view = chip.dataset.view
    document.querySelectorAll('.chip[data-view]').forEach((c) => c.classList.toggle('active', c === chip))
    clearSelection()
    load()
  })
})

el('delete').addEventListener('click', async () => {
  const rows = [...state.selected.values()]
  if (rows.length === 0) return
  let bytes = 0
  for (const r of rows) bytes += r.size_bytes
  const ok = confirm(
    `删除 ${rows.length} 项（合计 ${fmtBytes(bytes)}）？\n会同时删除磁盘文件，不可撤销。`,
  )
  if (!ok) return
  const res = await api('/api/library/delete', {
    method: 'POST',
    body: JSON.stringify({ paths: rows.map((r) => r.path) }),
  })
  const body = await res.json()
  await load()
  if (body.failures?.length) alert(`有 ${body.failures.length} 项删除失败，可重试`)
})

el('clear').addEventListener('click', () => clearSelection())

el('drawer-close').addEventListener('click', () => el('drawer').classList.remove('on'))
el('drawer-open').addEventListener('click', () => {
  const p = el('drawer').dataset.path
  if (!p) return
  const abs = state.root ? `${state.root}\\${p.replace(/\//g, '\\')}` : p
  if (window.keeper?.shell?.openPath) window.keeper.shell.openPath(abs)
  else navigator.clipboard?.writeText(abs)
})

el('open-dir').addEventListener('click', () => {
  const first = [...state.selected.keys()][0]
  if (!first) return
  const abs = state.root ? `${state.root}\\${first.replace(/\//g, '\\')}` : first
  if (window.keeper?.shell?.openPath) window.keeper.shell.openPath(abs)
  else navigator.clipboard?.writeText(abs)
})

el('rebuild').addEventListener('click', async () => {
  await api('/api/library/rebuild-shards', { method: 'POST', body: '{}' })
  await load()
})

const PHASE_LABEL = {
  copying: '复制中',
  indexing: '建立索引',
  probing: '探测元数据',
  done: '完成',
  canceled: '已取消',
  failed: '失败',
}

let importTimer = null

function importPercent(task) {
  if (task.totalBytes <= 0) return task.phase === 'done' ? 100 : 0
  return Math.min(100, Math.round((task.copiedBytes / task.totalBytes) * 100))
}

function renderImports(tasks) {
  const box = el('imports')
  if (tasks.length === 0) {
    box.hidden = true
    return
  }
  box.hidden = false
  el('imports-list').innerHTML = tasks
    .slice(0, 3)
    .map((task) => {
      const percent = importPercent(task)
      const files = task.files
        .map((file) => {
          const cls = file.status === 'done' ? 'ok' : file.status === 'failed' ? 'bad' : ''
          const reason = file.reason === null ? '' : ` · ${file.reason}`
          return `<span class="import-file ${cls}">${file.name} · ${file.status}${reason}</span>`
        })
        .join('')
      const cancel =
        task.phase === 'copying'
          ? `<button class="ghost" data-cancel="${task.id}">取消</button>`
          : ''
      const error = task.error === null ? '' : ` · ${task.error}`
      const probeError = task.probeError ? ` · 探测失败：${task.probeError}` : ''
      return `<div class="import-card"><div class="muted">${PHASE_LABEL[task.phase] ?? task.phase} · ${percent}%（${fmtBytes(task.copiedBytes)} / ${fmtBytes(task.totalBytes)}）${error}${probeError}</div><div class="import-bar"><i style="width:${percent}%"></i></div><div class="import-files">${files}</div>${cancel}</div>`
    })
    .join('')
}

async function refreshImports() {
  if (!window.keeper?.library?.importTasks) return []
  const tasks = await window.keeper.library.importTasks()
  renderImports(tasks)
  const active = tasks.some((task) => ['copying', 'indexing', 'probing'].includes(task.phase))
  if (active && importTimer === null) {
    importTimer = setInterval(() => {
      void refreshImports()
    }, 500)
  }
  if (!active) {
    if (importTimer !== null) {
      clearInterval(importTimer)
      importTimer = null
    }
    await load()
  }
  return tasks
}

async function startImport(paths) {
  if (paths.length === 0) return
  el('notice').style.display = 'none'
  const task = await window.keeper?.library?.importFiles(paths)
  if (task === null || task === undefined) {
    el('notice').style.display = 'block'
    el('notice').textContent = '导入失败：导入服务没有响应'
    return
  }
  await refreshImports()
}

el('imports-list').addEventListener('click', async (event) => {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  const id = target.dataset.cancel
  if (id) await window.keeper?.library?.cancelImport(id)
  await refreshImports()
})

el('add-file').addEventListener('click', async () => {
  const pick = window.keeper?.file?.pickFiles
  if (!pick) {
    el('notice').style.display = 'block'
    el('notice').textContent = '把文件拖进资源页，或直接放进资源目录的 media 子目录'
    return
  }
  await startImport(await pick())
})

// 拖入由 preload 接管路径解析，导入开始后这里只负责显示进度
window.keeper?.library?.onDrop?.(() => {
  void refreshImports()
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.selected.size > 0) clearSelection()
    else el('drawer').classList.remove('on')
  }
})

load()
