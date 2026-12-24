import { alertDialog, api, confirmDialog, debounce, el, escapeHtml, fmtBytes, setNotice } from '../../ui/ui.js'

const KIND_LABEL = { all: '全部', video: '视频', audio: '音频', subtitle: '字幕', lyric: '歌词' }
const IP_KIND_LABEL = { movie: '电影', episode: '剧集', music: '音乐' }
const ROLE_LABEL = { actor: '演员', director: '导演', character: '角色', author: '作者', voicer: '歌手' }

const VIEWS = ['byIp', 'byPerson', 'byFile']

function initialView() {
  const view = new URLSearchParams(location.search).get('view')
  return VIEWS.includes(view ?? '') ? view : 'byIp'
}

const state = {
  keyword: '',
  kind: 'all',
  role: 'all',
  view: initialView(),
  page: 1,
  root: null,
  rootLost: false,
  rows: [],
  ips: [],
  people: [],
  selected: new Map(),
  drawerIp: null,
  drawerIpId: null,
}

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

function applyViewChrome() {
  el('kind-chips').hidden = state.view === 'byPerson'
  el('role-bar').hidden = state.view !== 'byPerson'
}

function renderHead() {
  if (state.view === 'byIp') {
    el('thead').innerHTML =
      '<tr><th style="width:28px"></th><th>作品名</th><th>类型</th><th class="num">物料数</th><th class="num">时长</th><th class="num">大小</th><th>更新时间</th><th>操作</th></tr>'
  } else if (state.view === 'byPerson') {
    el('thead').innerHTML =
      '<tr><th>人物</th><th>身份</th><th class="num">作品数</th><th>更新时间</th><th>操作</th></tr>'
  } else {
    el('thead').innerHTML =
      '<tr><th style="width:28px"></th><th>文件名</th><th>类型</th><th>语言</th><th class="num">大小</th><th>状态</th><th>角色</th></tr>'
  }
}

function setEmpty() {
  const empty = el('empty')
  const count = state.view === 'byIp' ? state.ips.length : state.view === 'byPerson' ? state.people.length : state.rows.length
  empty.hidden = count > 0
  if (count > 0) {
    empty.textContent = ''
    return
  }
  if (state.rootLost) {
    empty.textContent = '资源目录丢失或没有权限，请重新选择目录'
    return
  }
  if (state.keyword || (state.view !== 'byPerson' && state.kind !== 'all') || (state.view === 'byPerson' && state.role !== 'all')) {
    empty.textContent = state.view === 'byPerson' ? '没有符合条件的人物' : state.view === 'byIp' ? '没有符合条件的作品' : '没有符合条件的文件'
    return
  }
  empty.textContent =
    state.view === 'byPerson'
      ? '还没有人物：在作品详情里补上演员 / 导演 / 角色后，这里就能按人查看'
      : state.view === 'byIp'
        ? '还没有作品：添加文件后会按名称自动归并'
        : '还没有内容，拖文件进来或点「添加文件」'
}

/** 按作品视图：一行一个作品，0 物料的作品也列出来（概要里的作品数就是这些行） */
function renderIps() {
  const tbody = el('tbody')
  tbody.innerHTML = ''
  for (const row of state.ips) {
    const tr = document.createElement('tr')
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    cb.className = 'check'
    const tdCb = document.createElement('td')
    tdCb.append(cb)
    cb.addEventListener('click', (e) => e.stopPropagation())
    cb.addEventListener('change', () => {
      if (cb.checked) state.selected.set(row.id, row)
      else state.selected.delete(row.id)
      tr.classList.toggle('sel', cb.checked)
      setSelectionBar()
    })
    tr.append(tdCb)
    tr.insertAdjacentHTML(
      'beforeend',
      `<td><div class="name">${escapeHtml(row.title)}${row.year ? `<span class="year">${row.year}</span>` : ''}</div><div class="meta">${escapeHtml(row.id)}</div></td><td><span class="badge cyan">${IP_KIND_LABEL[row.kind] ?? escapeHtml(row.kind)}</span></td><td class="num">${row.material_count}</td><td class="num">—</td><td class="num">${fmtBytes(row.size_bytes)}</td><td>${new Date(row.updated_at).toLocaleString()}</td><td><button class="btn sm ghost" data-open-ip="${escapeHtml(row.id)}">查看</button></td>`,
    )
    tr.addEventListener('dblclick', () => void openIpDrawer(row))
    tr.addEventListener('click', (event) => {
      const target = event.target
      if (target instanceof HTMLElement && target.dataset.openIp) void openIpDrawer(row)
    })
    tbody.append(tr)
  }
  setEmpty()
}

function rolesText(roles) {
  return String(roles ?? '')
    .split(',')
    .filter((role) => role !== '')
    .map((role) => ROLE_LABEL[role] ?? role)
    .join(' / ')
}

function rolesBadges(roles) {
  return String(roles ?? '')
    .split(',')
    .filter((role) => role !== '')
    .map((role) => `<span class="badge">${ROLE_LABEL[role] ?? escapeHtml(role)}</span>`)
    .join('')
}

/** 按人物视图：一行一个人，作品数由人物关系算出 */
function renderPeople() {
  const tbody = el('tbody')
  tbody.innerHTML = ''
  for (const row of state.people) {
    const tr = document.createElement('tr')
    tr.insertAdjacentHTML(
      'beforeend',
      `<td><div class="name">${escapeHtml(row.name)}</div></td><td>${rolesBadges(row.roles)}</td><td class="num">${row.work_count}</td><td>${new Date(row.updated_at).toLocaleString()}</td><td><button class="btn sm ghost" data-open-person="${escapeHtml(row.id)}">查看</button></td>`,
    )
    tr.addEventListener('dblclick', () => void openPersonDrawer(row))
    tr.addEventListener('click', (event) => {
      const target = event.target
      if (target instanceof HTMLElement && target.dataset.openPerson) void openPersonDrawer(row)
    })
    tbody.append(tr)
  }
  setEmpty()
}

function renderChipCounts(counts) {
  for (const chip of document.querySelectorAll('.chip[data-kind]')) {
    const kind = chip.dataset.kind
    const n = kind === 'all' ? (counts.all ?? 0) : (counts[kind] ?? 0)
    chip.innerHTML = `${KIND_LABEL[kind] ?? kind} <b>${n}</b>`
    chip.classList.toggle('active', kind === state.kind)
  }
}

function renderRoleCounts(counts) {
  for (const chip of document.querySelectorAll('.chip[data-role]')) {
    const role = chip.dataset.role
    const n = role === 'all' ? (counts.all ?? 0) : (counts[role] ?? 0)
    chip.innerHTML = `${role === 'all' ? '全部' : ROLE_LABEL[role] ?? role} <b>${n}</b>`
    chip.classList.toggle('active', role === state.role)
  }
}

function showDrawerSections({ credits = false, materials = false, works = false, actions = true }) {
  el('sec-credits').hidden = !credits
  el('sec-materials').hidden = !materials
  el('sec-works').hidden = !works
  el('sec-actions').hidden = !actions
}

function openDrawer(row) {
  const drawer = el('drawer')
  drawer.classList.add('on')
  drawer.dataset.path = row.path
  state.drawerIp = null
  state.drawerIpId = null
  showDrawerSections({ actions: true })
  el('drawer-title').textContent = row.path.split('/').pop()
  el('drawer-path').textContent = row.path
  el('drawer-meta').textContent = `${row.kind} · ${row.format} · ${fmtBytes(row.size_bytes)} · ${row.state}`
  el('add-credit').hidden = true
  el('drawer-open').disabled = false
  el('drawer-materials').innerHTML = ''
  el('drawer-credits').innerHTML = ''
  el('drawer-works').innerHTML = ''
}

function renderCredits(credits) {
  el('drawer-credits').innerHTML =
    credits.length === 0
      ? '<p class="meta">还没有人物关系</p>'
      : credits
          .map(
            (c) =>
              `<div class="mrow"><span class="badge">${ROLE_LABEL[c.role] ?? escapeHtml(c.role)}</span><span>${escapeHtml(c.name)}</span><button class="linkbtn danger" data-remove-credit="${escapeHtml(c.person_id)}" data-role="${escapeHtml(c.role)}">移除</button></div>`,
          )
          .join('')
}

/** 作品详情：信息 + 人物 + 物料，可以直接补演员 / 导演 / 角色 */
async function openIpDrawer(row) {
  const drawer = el('drawer')
  drawer.classList.add('on')
  drawer.dataset.path = ''
  state.drawerIp = row
  state.drawerIpId = row.id
  showDrawerSections({ credits: true, materials: true, actions: true })
  el('drawer-title').textContent = row.title
  el('drawer-path').textContent = row.id
  el('drawer-meta').textContent = `${IP_KIND_LABEL[row.kind] ?? row.kind} · 物料 ${row.material_count} · ${fmtBytes(row.size_bytes)}`
  el('drawer-open').disabled = true
  el('add-credit').hidden = false
  el('drawer-credits').innerHTML = '<p class="meta">加载中…</p>'
  el('drawer-materials').innerHTML = '<p class="meta">加载中…</p>'
  el('drawer-works').innerHTML = ''
  const detail = await api(`/api/library/ip/${encodeURIComponent(row.id)}`).then((res) => res.json())
  renderCredits(detail.credits ?? [])
  const items = detail.materials ?? []
  el('drawer-materials').innerHTML =
    items.length === 0
      ? '<p class="empty">这个作品还没有物料</p>'
      : items
          .map(
            (m) =>
              `<div class="mrow"><div><div class="name">${escapeHtml(m.path.split('/').pop())}</div><div class="meta">${escapeHtml(m.path)}</div></div><span class="grow">${fmtBytes(m.size_bytes)}</span></div>`,
          )
          .join('')
}

/** 人物详情：这个人参演 / 执导过哪些作品 */
async function openPersonDrawer(row) {
  const drawer = el('drawer')
  drawer.classList.add('on')
  drawer.dataset.path = ''
  state.drawerIp = null
  state.drawerIpId = null
  showDrawerSections({ works: true, actions: false })
  el('drawer-title').textContent = row.name
  el('drawer-path').textContent = rolesText(row.roles)
  el('drawer-meta').textContent = `作品 ${row.work_count}`
  el('add-credit').hidden = true
  el('drawer-works').innerHTML = '<p class="meta">加载中…</p>'
  el('drawer-credits').innerHTML = ''
  el('drawer-materials').innerHTML = ''
  const detail = await api(`/api/library/people/${encodeURIComponent(row.id)}`).then((res) => res.json())
  const works = detail.works ?? []
  el('drawer-works').innerHTML =
    works.length === 0
      ? '<p class="empty">还没有作品</p>'
      : works
          .map(
            (w) =>
              `<div class="mrow"><div><div class="name">${escapeHtml(w.title)}${w.year ? `<span class="year">${w.year}</span>` : ''}</div><div class="meta">${IP_KIND_LABEL[w.kind] ?? escapeHtml(w.kind)}</div></div><span class="grow">${rolesText(w.roles)}</span></div>`,
          )
          .join('')
}

function renderRows() {
  const tbody = el('tbody')
  tbody.innerHTML = ''
  for (const row of state.rows) {
    const tr = document.createElement('tr')
    const name = row.path.split('/').pop()
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    cb.className = 'check'
    const tdCb = document.createElement('td')
    tdCb.append(cb)
    cb.addEventListener('click', (e) => e.stopPropagation())
    cb.addEventListener('change', () => {
      if (cb.checked) state.selected.set(row.path, row)
      else state.selected.delete(row.path)
      tr.classList.toggle('sel', cb.checked)
      setSelectionBar()
    })
    tr.append(tdCb)
    tr.insertAdjacentHTML(
      'beforeend',
      `<td><div class="name">${escapeHtml(name)}</div><div class="meta">${escapeHtml(row.path)}</div></td><td><span class="badge cyan">${escapeHtml(row.kind)}</span></td><td>${escapeHtml(row.lang ?? '—')}</td><td class="num">${fmtBytes(row.size_bytes)}</td><td>${statusBadge(row)}</td><td>${escapeHtml(row.role ?? '')}</td>`,
    )
    tr.addEventListener('dblclick', () => openDrawer(row))
    tbody.append(tr)
  }
  setEmpty()
}

function statusBadge(row) {
  if (row.state === 'orphan') return '<span class="badge yellow">孤立</span>'
  if (row.state === 'missing') return '<span class="badge red">缺失</span>'
  if (row.state === 'rejected') return '<span class="badge">重复</span>'
  return ''
}

async function load() {
  const cfg = await api('/api/config').then((res) => res.json())
  state.root = cfg.resourceRoot ?? cfg.settings?.resourcePath ?? null
  el('side-root').textContent = state.root ?? '未选择目录'
  applyViewChrome()
  if (!state.root) {
    setNotice('notice', '尚未选择资源目录：请在概览页选择目录后再回来', 'warn')
    state.rootLost = true
    state.rows = []
    state.ips = []
    state.people = []
    renderHead()
    setEmpty()
    return
  }

  try {
    const summary = await api('/api/library/summary').then((res) => res.json())
    if (summary.error === 'E_NO_RESOURCE') throw new Error('no resource')
    el('sum-used').textContent = fmtBytes(summary.usedBytes)
    el('sum-reclaim').textContent = fmtBytes(summary.reclaimableBytes)
    el('sum-ip').textContent = String(summary.ipCount ?? 0)
    el('sum-file').textContent = String(summary.fileCount ?? 0)
    el('topbar-meta').textContent = `已用 ${fmtBytes(summary.usedBytes)} · 可释放 ${fmtBytes(summary.reclaimableBytes)}`
    setNotice('notice', '')
    state.rootLost = false
  } catch {
    setNotice('notice', '目录丢失或不可读，请重新选择目录')
    state.rootLost = true
  }

  if (state.view === 'byPerson') {
    const query = new URLSearchParams({ role: state.role, keyword: state.keyword, pageSize: '200' })
    const people = await api(`/api/library/people?${query}`).then((res) => res.json())
    state.people = people.items ?? []
    renderRoleCounts(people.roleCounts ?? {})
    renderHead()
    renderPeople()
    clearSelection()
    return
  }

  const q = new URLSearchParams({
    keyword: state.keyword,
    kind: state.kind,
    view: state.view,
    page: String(state.page),
    pageSize: '200',
  })

  if (state.view === 'byIp') {
    const [ips, files] = await Promise.all([
      api(`/api/library/ips?${q}`).then((res) => res.json()),
      api(`/api/library/files?keyword=${encodeURIComponent(state.keyword)}&kind=${encodeURIComponent(state.kind)}&pageSize=1`).then(
        (res) => res.json(),
      ),
    ])
    state.ips = ips.items ?? []
    state.rows = []
    renderChipCounts(files.counts ?? {})
    renderHead()
    renderIps()
    clearSelection()
    return
  }

  const list = await api(`/api/library/files?${q}`).then((res) => res.json())
  state.rows = list.items ?? []
  renderChipCounts(list.counts ?? {})
  renderHead()
  renderRows()
  clearSelection()
}

el('search').addEventListener(
  'input',
  debounce(() => {
    state.keyword = el('search').value.trim()
    state.page = 1
    void load()
  }, 300),
)

document.querySelectorAll('.chip[data-kind]').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.kind = chip.dataset.kind
    state.page = 1
    clearSelection()
    void load()
  })
})

document.querySelectorAll('.chip[data-role]').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.role = chip.dataset.role
    state.page = 1
    void load()
  })
})

document.querySelectorAll('.chip[data-view]').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.view = chip.dataset.view
    document.querySelectorAll('.chip[data-view]').forEach((c) => c.classList.toggle('active', c === chip))
    clearSelection()
    void load()
  })
})

// 概览点「作品 / 文件」带 view 参数进来时，分段控件跟着高亮
document.querySelectorAll('.chip[data-view]').forEach((chip) => {
  chip.classList.toggle('active', chip.dataset.view === state.view)
})

el('delete').addEventListener('click', async () => {
  const selected = [...state.selected.values()]
  if (selected.length === 0) return

  // 按作品：整组删（先把作品的物料路径展开，再走同一个删除接口）
  if (state.view === 'byIp') {
    const paths = []
    for (const ip of selected) {
      const detail = await api(`/api/library/ip/${encodeURIComponent(ip.id)}`).then((res) => res.json())
      for (const material of detail.materials ?? []) paths.push(material.path)
    }
    if (paths.length === 0) {
      await alertDialog({ title: '没有可删的物料', message: '选中的作品没有物料可删，作品记录会保留' })
      return
    }
    const ok = await confirmDialog({
      title: '删除整个作品',
      message: `删除 ${selected.length} 个作品下的 ${paths.length} 个文件？\n会同时删除磁盘文件，不可撤销。`,
      okText: '删除',
      danger: true,
    })
    if (!ok) return
    const res = await api('/api/library/delete', { method: 'POST', body: JSON.stringify({ paths }) })
    const body = await res.json()
    await load()
    if (body.failures?.length) await alertDialog({ title: '删除未完成', message: `有 ${body.failures.length} 项删除失败，可重试` })
    return
  }

  const rows = selected
  if (rows.length === 0) return
  let bytes = 0
  for (const r of rows) bytes += r.size_bytes
  const ok = await confirmDialog({
    title: '删除文件',
    message: `删除 ${rows.length} 项（合计 ${fmtBytes(bytes)}）？\n会同时删除磁盘文件，不可撤销。`,
    okText: '删除',
    danger: true,
  })
  if (!ok) return
  const res = await api('/api/library/delete', {
    method: 'POST',
    body: JSON.stringify({ paths: rows.map((r) => r.path) }),
  })
  const body = await res.json()
  await load()
  if (body.failures?.length) await alertDialog({ title: '删除未完成', message: `有 ${body.failures.length} 项删除失败，可重试` })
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
  if (state.view !== 'byFile') return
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

// ---------- 人物关系：作品抽屉里直接补 ----------

function showCreditError(text) {
  const node = el('credit-error')
  node.textContent = text
  node.classList.toggle('show', text !== '')
}

el('add-credit').addEventListener('click', () => {
  if (state.drawerIpId === null) return
  showCreditError('')
  el('credit-name').value = ''
  el('credit-modal').classList.add('show')
  el('credit-name').focus()
})

el('credit-cancel').addEventListener('click', () => el('credit-modal').classList.remove('show'))

el('credit-save').addEventListener('click', async () => {
  const ipId = state.drawerIpId
  if (ipId === null) return
  const name = el('credit-name').value.trim()
  if (name === '') {
    showCreditError('请填写姓名')
    return
  }
  const res = await api('/api/library/credits', {
    method: 'POST',
    body: JSON.stringify({ ipId, name, role: el('credit-role').value }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    showCreditError(body.error === 'E_IP_NOT_FOUND' ? '这个作品已不存在' : '保存失败，请重试')
    return
  }
  el('credit-modal').classList.remove('show')
  if (state.drawerIp !== null) await openIpDrawer(state.drawerIp)
})

el('drawer-credits').addEventListener('click', async (event) => {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  const personId = target.dataset.removeCredit
  if (!personId || state.drawerIpId === null) return
  await api(
    `/api/library/credits?ipId=${encodeURIComponent(state.drawerIpId)}&personId=${encodeURIComponent(personId)}&role=${encodeURIComponent(target.dataset.role ?? '')}`,
    { method: 'DELETE' },
  )
  if (state.drawerIp !== null) await openIpDrawer(state.drawerIp)
})

// ---------- 导入 ----------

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
          return `<span class="import-file ${cls}">${escapeHtml(file.name)} · ${escapeHtml(file.status)}${escapeHtml(reason)}</span>`
        })
        .join('')
      const cancel =
        task.phase === 'copying'
          ? `<button class="btn sm ghost" data-cancel="${task.id}">取消</button>`
          : ''
      const error = task.error === null ? '' : ` · ${escapeHtml(task.error)}`
      const probeError = task.probeError ? ` · 探测失败：${escapeHtml(task.probeError)}` : ''
      return `<div class="import-card"><div class="meta">${PHASE_LABEL[task.phase] ?? task.phase} · ${percent}%（${fmtBytes(task.copiedBytes)} / ${fmtBytes(task.totalBytes)}）${error}${probeError}</div><div class="import-bar"><i style="width:${percent}%"></i></div><div class="import-files">${files}</div>${cancel}</div>`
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
  setNotice('notice', '')
  const task = await window.keeper?.library?.importFiles(paths)
  if (task === null || task === undefined) {
    setNotice('notice', '导入失败：导入服务没有响应')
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
    setNotice('notice', '把文件拖进资源页，或直接放进资源目录的 media 子目录', 'warn')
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
    if (el('credit-modal').classList.contains('show')) {
      el('credit-modal').classList.remove('show')
      return
    }
    if (state.selected.size > 0) clearSelection()
    else el('drawer').classList.remove('on')
  }
})

void load()
