import { alertDialog, api, confirmDialog, debounce, el, escapeHtml, fmtBytes, formDialog, getJson, setNotice, toast } from '../../ui/ui.js'
import { badge } from '../../ui/badge.js'
import { btn } from '../../ui/button.js'
import { mountChips } from '../../ui/chip.js'
import { mountDrawer } from '../../ui/drawer.js'
import { renderImportCards } from '../../ui/import-card.js'
import { listRow } from '../../ui/list.js'
import { mountSidebar } from '../../ui/shell.js'
import { mountStats } from '../../ui/stat.js'
import { mountTable, nameCell } from '../../ui/table.js'

mountSidebar('sidebar', { active: 'library', foot: '<b>本地库</b><br /><span id="side-root">—</span>' })

mountStats('stats-library', [
  { id: 'sum-used', label: '已用', value: '—', hint: '资源目录占用' },
  { id: 'sum-reclaim', label: '可释放', value: '—', hint: '孤立与重复' },
  { id: 'sum-ip', label: '作品', value: '0', hint: '按作品归并', tone: 'cyan' },
  { id: 'sum-file', label: '文件', value: '0', hint: '已进索引' },
])

const KIND_LABEL = { all: '全部', video: '视频', audio: '音频', subtitle: '字幕', lyric: '歌词' }
const IP_KIND_LABEL = { movie: '电影', episode: '剧集', music: '音乐' }
const ROLE_LABEL = { actor: '演员', director: '导演', character: '角色', author: '作者', voicer: '歌手' }

const VIEWS = ['byIp', 'byPerson', 'byFile']

function initialView() {
  const params = new URLSearchParams(location.search)
  // 概览「最近入库」点进来带 ?path=：必须落到按文件视图才能定位那一行
  if (params.get('path') !== null) return 'byFile'
  const view = params.get('view')
  return VIEWS.includes(view ?? '') ? view : 'byIp'
}

const state = {
  keyword: '',
  kind: 'all',
  role: 'all',
  view: initialView(),
  pendingPath: new URLSearchParams(location.search).get('path'),
  page: 1,
  root: null,
  rootLost: false,
  rows: [],
  ips: [],
  people: [],
  drawerIp: null,
  drawerIpId: null,
}

function setSelectionBar() {
  const bar = el('selection')
  const rows = libraryTable.selectedRows()
  const count = rows.length
  bar.classList.toggle('on', count > 0)
  let bytes = 0
  for (const row of rows) bytes += row.size_bytes ?? 0
  el('selection-text').textContent = `已选 ${count} 项 · 合计 ${fmtBytes(bytes)}`
}

function clearSelection() {
  libraryTable.clearSelection()
}

function applyViewChrome() {
  el('kind-chips').hidden = state.view === 'byPerson'
  el('role-bar').hidden = state.view !== 'byPerson'
  // 按作品 / 按人物没有单一文件路径，打开所在目录只在按文件时可用
  const openDir = el('open-dir')
  openDir.disabled = state.view !== 'byFile'
  openDir.title = state.view === 'byFile' ? '' : '切到「按文件」后才能打开所在目录'
}

function setEmpty() {
  const empty = el('empty')
  const count = state.view === 'byIp' ? state.ips.length : state.view === 'byPerson' ? state.people.length : state.rows.length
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

/** 三个视图各一套列定义：表头由表格组件按列产出，不再各页手写 <th> */
const IP_COLUMNS = [
  {
    title: '作品名',
    cell: (row) => nameCell({ title: row.title, year: row.year, meta: row.id }),
  },
  {
    title: '类型',
    cell: (row) => badge(IP_KIND_LABEL[row.kind] ?? row.kind, 'cyan'),
  },
  { title: '物料数', num: true, cell: (row) => String(row.material_count ?? 0) },
  { title: '时长', num: true, cell: () => '—' },
  { title: '大小', num: true, cell: (row) => fmtBytes(row.size_bytes) },
  { title: '更新时间', cell: (row) => escapeHtml(new Date(row.updated_at).toLocaleString()) },
  { title: '操作', cell: (row) => btn({ label: '查看', attrs: `data-open-ip="${escapeHtml(row.id)}"` }) },
]

const PERSON_COLUMNS = [
  { title: '人物', cell: (row) => nameCell({ title: row.name }) },
  { title: '身份', cell: (row) => rolesBadges(row.roles) },
  { title: '作品数', num: true, cell: (row) => String(row.work_count ?? 0) },
  { title: '更新时间', cell: (row) => escapeHtml(new Date(row.updated_at).toLocaleString()) },
  { title: '操作', cell: (row) => btn({ label: '查看', attrs: `data-open-person="${escapeHtml(row.id)}"` }) },
]

const FILE_COLUMNS = [
  {
    title: '文件名',
    cell: (row) => nameCell({ title: row.path.split('/').pop(), meta: row.path }),
  },
  { title: '类型', cell: (row) => badge(row.kind, 'cyan') },
  { title: '语言', cell: (row) => escapeHtml(row.lang ?? '—') },
  { title: '大小', num: true, cell: (row) => fmtBytes(row.size_bytes) },
  { title: '状态', cell: (row) => statusBadge(row) },
  { title: '角色', cell: (row) => escapeHtml(row.role ?? '') },
]

function openRow(row) {
  if (state.view === 'byIp') void openIpDrawer(row)
  else if (state.view === 'byPerson') void openPersonDrawer(row)
  else openDrawer(row)
}

const libraryTable = mountTable('table-library', {
  empty: el('empty'),
  selectable: true,
  rowKey: (row) => row.path ?? row.id ?? '',
  columns: IP_COLUMNS,
  onSelectionChange: () => setSelectionBar(),
  onRowDblClick: (row) => openRow(row),
  onRowClick: (row, event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    if (target.dataset.openIp !== undefined || target.dataset.openPerson !== undefined) openRow(row)
  },
})

const drawerPane = mountDrawer('drawer', {
  onEsc: () => {
    // 有勾选时 Esc 先清勾选，再按一次才关抽屉
    if (libraryTable.selectedKeys().length > 0) {
      clearSelection()
      return false
    }
    return true
  },
})

const kindChips = mountChips('kind-chips', {
  items: [
    { value: 'all', label: KIND_LABEL.all },
    { value: 'video', label: KIND_LABEL.video },
    { value: 'audio', label: KIND_LABEL.audio },
    { value: 'subtitle', label: KIND_LABEL.subtitle },
    { value: 'lyric', label: KIND_LABEL.lyric },
  ],
  value: state.kind,
  onChange: (value) => {
    state.kind = value
    state.page = 1
    clearSelection()
    void load()
  },
})

const viewChips = mountChips('view-chips', {
  items: [
    { value: 'byIp', label: '按作品' },
    { value: 'byPerson', label: '按人物' },
    { value: 'byFile', label: '按文件' },
  ],
  value: state.view,
  onChange: (value) => {
    state.view = value
    clearSelection()
    void load()
  },
})

const roleChips = mountChips('role-chips', {
  items: [
    { value: 'all', label: '全部' },
    { value: 'actor', label: ROLE_LABEL.actor },
    { value: 'director', label: ROLE_LABEL.director },
    { value: 'character', label: ROLE_LABEL.character },
    { value: 'author', label: ROLE_LABEL.author },
    { value: 'voicer', label: ROLE_LABEL.voicer },
  ],
  value: state.role,
  onChange: (value) => {
    state.role = value
    state.page = 1
    void load()
  },
})

/** 换视图：列定义跟着换，人物视图没有多选列 */
function renderView() {
  if (state.view === 'byPerson') {
    libraryTable.setColumns(PERSON_COLUMNS, { selectable: false })
    libraryTable.setRows(state.people)
  } else if (state.view === 'byIp') {
    libraryTable.setColumns(IP_COLUMNS, { selectable: true })
    libraryTable.setRows(state.ips)
  } else {
    libraryTable.setColumns(FILE_COLUMNS, { selectable: true })
    libraryTable.setRows(state.rows)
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
    .map((role) => badge(ROLE_LABEL[role] ?? role))
    .join('')
}

/** 类型 / 身份筛选条上的计数：都交给 chip 组件渲染 */
function renderChipCounts(counts) {
  kindChips.setCounts(counts)
}

function renderRoleCounts(counts) {
  roleChips.setCounts(counts)
}

function showDrawerSections({ credits = false, materials = false, works = false, actions = true }) {
  el('sec-credits').hidden = !credits
  el('sec-materials').hidden = !materials
  el('sec-works').hidden = !works
  el('sec-actions').hidden = !actions
}

function openDrawer(row) {
  drawerPane.open({ title: row.path.split('/').pop(), subtitle: row.path })
  drawerPane.root.dataset.path = row.path
  state.drawerIp = null
  state.drawerIpId = null
  showDrawerSections({ actions: true })
  el('drawer-meta').textContent = `${row.kind} · ${row.format} · ${fmtBytes(row.size_bytes)} · ${row.state}`
  el('add-credit').hidden = true
  el('drawer-open').disabled = false
  el('drawer-remove').hidden = false
  el('drawer-materials').innerHTML = ''
  el('drawer-credits').innerHTML = ''
  el('drawer-works').innerHTML = ''
}

function renderCredits(credits) {
  el('drawer-credits').innerHTML =
    credits.length === 0
      ? '<p class="meta">还没有人物关系</p>'
      : credits
          .map((c) =>
            listRow(
              `${badge(ROLE_LABEL[c.role] ?? c.role)}<span>${escapeHtml(c.name)}</span><button class="linkbtn danger" data-remove-credit="${escapeHtml(c.person_id)}" data-role="${escapeHtml(c.role)}" data-credit-name="${escapeHtml(c.name)}">移除</button>`,
            ),
          )
          .join('')
}

/** 作品详情：信息 + 人物 + 物料，可以直接补演员 / 导演 / 角色 */
async function openIpDrawer(row) {
  drawerPane.open({ title: row.title, subtitle: row.id })
  drawerPane.root.dataset.path = ''
  state.drawerIp = row
  state.drawerIpId = row.id
  showDrawerSections({ credits: true, materials: true, actions: true })
  el('drawer-meta').textContent = `${IP_KIND_LABEL[row.kind] ?? row.kind} · 物料 ${row.material_count} · ${fmtBytes(row.size_bytes)}`
  el('drawer-open').disabled = true
  el('drawer-remove').hidden = true
  el('add-credit').hidden = false
  el('drawer-credits').innerHTML = '<p class="meta">加载中…</p>'
  el('drawer-materials').innerHTML = '<p class="meta">加载中…</p>'
  el('drawer-works').innerHTML = ''
  const detail = await getJson(`/api/library/ip/${encodeURIComponent(row.id)}`, {})
  renderCredits(detail.credits ?? [])
  const items = detail.materials ?? []
  el('drawer-materials').innerHTML =
    items.length === 0
      ? '<p class="empty">这个作品还没有物料</p>'
      : items
          .map((m) =>
            listRow(
              `<div>${nameCell({ title: m.path.split('/').pop(), meta: m.path })}</div>`,
              fmtBytes(m.size_bytes),
            ),
          )
          .join('')
}

/** 人物详情：这个人参演 / 执导过哪些作品 */
async function openPersonDrawer(row) {
  drawerPane.open({ title: row.name, subtitle: rolesText(row.roles) })
  drawerPane.root.dataset.path = ''
  state.drawerIp = null
  state.drawerIpId = null
  showDrawerSections({ works: true, actions: false })
  el('drawer-meta').textContent = `作品 ${row.work_count}`
  el('add-credit').hidden = true
  el('drawer-remove').hidden = true
  el('drawer-works').innerHTML = '<p class="meta">加载中…</p>'
  el('drawer-credits').innerHTML = ''
  el('drawer-materials').innerHTML = ''
  const detail = await getJson(`/api/library/people/${encodeURIComponent(row.id)}`, {})
  const works = detail.works ?? []
  el('drawer-works').innerHTML =
    works.length === 0
      ? '<p class="empty">还没有作品</p>'
      : works
          .map((w) =>
            listRow(
              `<div>${nameCell({ title: w.title, year: w.year, meta: IP_KIND_LABEL[w.kind] ?? w.kind })}</div>`,
              rolesText(w.roles),
            ),
          )
          .join('')
}

function statusBadge(row) {
  if (row.state === 'orphan') return badge('孤立', 'yellow')
  if (row.state === 'missing') return badge('缺失', 'red')
  if (row.state === 'rejected') return badge('重复')
  return ''
}

async function load() {
  const cfg = (await getJson('/api/config', {})) ?? {}
  state.root = cfg.resourceRoot ?? cfg.settings?.resourcePath ?? null
  el('side-root').textContent = state.root ?? '未选择目录'
  applyViewChrome()
  if (!state.root) {
    setNotice('notice', '尚未选择资源目录：请在概览页选择目录后再回来', 'warn')
    state.rootLost = true
    state.rows = []
    state.ips = []
    state.people = []
    renderView()
    return
  }

  try {
    // summary 在目录不可用时回 409 + { error: 'E_NO_RESOURCE' }：必须按状态码判断，
    // 走 getJson 会把错误体换成兜底对象，导致「目录丢失」提示被清掉
    const res = await api('/api/library/summary')
    if (!res.ok) throw new Error(`summary ${res.status}`)
    const summary = await res.json()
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
    // 目录不可用时不能继续展示上一轮的行，否则等于把失效数据当真
    state.rows = []
    state.ips = []
    state.people = []
    renderView()
    return
  }

  if (state.view === 'byPerson') {
    const query = new URLSearchParams({ role: state.role, keyword: state.keyword, pageSize: '200' })
    const people = (await getJson(`/api/library/people?${query}`, {})) ?? {}
    state.people = people.items ?? []
    renderRoleCounts(people.roleCounts ?? {})
    renderView()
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
      getJson(`/api/library/ips?${q}`, {}),
      getJson(`/api/library/files?keyword=${encodeURIComponent(state.keyword)}&kind=${encodeURIComponent(state.kind)}&pageSize=1`, {}),
    ])
    state.ips = ips.items ?? []
    state.rows = []
    renderChipCounts(files.counts ?? {})
    renderView()
    clearSelection()
    return
  }

  const list = (await getJson(`/api/library/files?${q}`, {})) ?? {}
  state.rows = list.items ?? []
  renderChipCounts(list.counts ?? {})
  renderView()
  clearSelection()
  openPendingPath()
}

/** 从概览「最近入库」带 ?path= 进来：定位到那一行并开抽屉；找不到就给可读提示 */
function openPendingPath() {
  if (state.pendingPath === null) return
  const wanted = state.pendingPath
  state.pendingPath = null
  const row = state.rows.find((item) => item.path === wanted)
  if (row) openDrawer(row)
  else setNotice('notice', `文件不在索引里（可能已移出或改名）：${wanted}`, 'warn')
}

el('search').addEventListener(
  'input',
  debounce(() => {
    state.keyword = el('search').value.trim()
    state.page = 1
    void load()
  }, 300),
)

el('delete').addEventListener('click', async () => {
  const selected = libraryTable.selectedRows()
  if (selected.length === 0) return

  // 按作品：整组删（先把作品的物料路径展开，再走同一个删除接口）
  if (state.view === 'byIp') {
    const paths = []
    for (const ip of selected) {
      const detail = await getJson(`/api/library/ip/${encodeURIComponent(ip.id)}`, {})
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
    if (!res.ok) {
      await alertDialog({ title: '删除失败', message: '删除请求没有成功，磁盘文件未改动，请稍后重试。' })
      return
    }
    const body = await res.json()
    await load()
    if (body.failures?.length) await alertDialog({ title: '删除未完成', message: `有 ${body.failures.length} 项删除失败，可重试` })
    else toast(`已删除 ${paths.length} 个文件`)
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
  if (!res.ok) {
    await alertDialog({ title: '删除失败', message: '删除请求没有成功，磁盘文件未改动，请稍后重试。' })
    return
  }
  const body = await res.json()
  await load()
  if (body.failures?.length) await alertDialog({ title: '删除未完成', message: `有 ${body.failures.length} 项删除失败，可重试` })
  else toast(`已删除 ${rows.length} 项 · ${fmtBytes(bytes)}`)
})

el('clear').addEventListener('click', () => clearSelection())

el('drawer-open').addEventListener('click', () => {
  const p = el('drawer').dataset.path
  if (!p) return
  const abs = state.root ? `${state.root}\\${p.replace(/\//g, '\\')}` : p
  if (window.keeper?.shell?.openPath) window.keeper.shell.openPath(abs)
  else navigator.clipboard?.writeText(abs)
})

/** 从库中移除：只删索引，不删磁盘文件（后端 remove-from-index） */
el('drawer-remove').addEventListener('click', async () => {
  const path = el('drawer').dataset.path
  if (!path) return
  const ok = await confirmDialog({
    title: '从库中移除',
    message: `把 ${path.split('/').pop()} 从库里移除？\n只删索引，不删磁盘文件。`,
    okText: '移除',
    danger: true,
  })
  if (!ok) return
  const res = await api('/api/library/remove-from-index', { method: 'POST', body: JSON.stringify({ paths: [path] }) })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    await alertDialog({ title: '移除失败', message: body.message ?? '索引没有移除，请稍后重试。' })
    return
  }
  drawerPane.close()
  await load()
})

el('open-dir').addEventListener('click', () => {
  if (state.view !== 'byFile') return
  const first = libraryTable.selectedRows()[0]?.path
  if (!first) return
  const abs = state.root ? `${state.root}\\${first.replace(/\//g, '\\')}` : first
  if (window.keeper?.shell?.openPath) window.keeper.shell.openPath(abs)
  else navigator.clipboard?.writeText(abs)
})

el('rebuild').addEventListener('click', async () => {
  const ok = await confirmDialog({
    title: '重建索引',
    message: '会重新归并作品并重建分片，期间统计与列表可能短暂变化。继续？',
    okText: '重建',
  })
  if (!ok) return
  const button = el('rebuild')
  const label = button.textContent
  button.disabled = true
  button.textContent = '重建中…'
  try {
    const res = await api('/api/library/rebuild-shards', { method: 'POST', body: '{}' })
    if (!res.ok) {
      await alertDialog({ title: '重建失败', message: '索引没有重建，请稍后重试。' })
      return
    }
    toast('索引已重建')
  } finally {
    button.disabled = false
    button.textContent = label
  }
  await load()
})

// ---------- 人物关系：作品抽屉里直接补 ----------

/** 补人物走共享表单对话框（文本 + 下拉），页面不再自写一份 .modal */
el('add-credit').addEventListener('click', async () => {
  const ipId = state.drawerIpId
  if (ipId === null) return
  const values = await formDialog({
    title: '添加人物',
    okText: '保存',
    focus: 'name',
    fields: [
      {
        name: 'role',
        label: '身份',
        type: 'select',
        value: 'actor',
        options: [
          { value: 'actor', label: '演员' },
          { value: 'director', label: '导演' },
          { value: 'character', label: '角色' },
          { value: 'author', label: '作者' },
          { value: 'voicer', label: '歌手' },
        ],
      },
      { name: 'name', label: '姓名', placeholder: '演员 / 导演 / 角色名' },
    ],
    validate: (input) => (input.name === '' ? '请填写姓名' : ''),
  })
  if (values === null) return
  const res = await api('/api/library/credits', {
    method: 'POST',
    body: JSON.stringify({ ipId, name: values.name, role: values.role }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    await alertDialog({
      title: '保存失败',
      message: body.error === 'E_IP_NOT_FOUND' ? '这个作品已不存在' : '保存失败，请重试',
    })
    return
  }
  if (state.drawerIp !== null) await openIpDrawer(state.drawerIp)
})

el('drawer-credits').addEventListener('click', async (event) => {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  const personId = target.dataset.removeCredit
  if (!personId || state.drawerIpId === null) return
  const name = target.dataset.creditName ?? '这条人物关系'
  const ok = await confirmDialog({
    title: '移除人物',
    message: `把「${name}」从这个作品里移除？只删这段关系，不影响资源文件。`,
    okText: '移除',
    danger: true,
  })
  if (!ok) return
  const res = await api(
    `/api/library/credits?ipId=${encodeURIComponent(state.drawerIpId)}&personId=${encodeURIComponent(personId)}&role=${encodeURIComponent(target.dataset.role ?? '')}`,
    { method: 'DELETE' },
  )
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    await alertDialog({ title: '移除失败', message: body.message ?? '关系可能已不存在，请重开抽屉后再试。' })
    return
  }
  toast('已移除')
  if (state.drawerIp !== null) await openIpDrawer(state.drawerIp)
})

// ---------- 导入 ----------

let importTimer = null

function renderImports(tasks) {
  el('imports').hidden = tasks.length === 0
  if (tasks.length === 0) return
  renderImportCards('imports-list', tasks)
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

// 键盘：Ctrl/Cmd+F 聚焦搜索；Esc 先清勾选，再清搜索词（抽屉开着时交给抽屉组件）
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault()
    const search = el('search')
    search.focus()
    search.select()
    return
  }
  if (event.key !== 'Escape' || drawerPane.isOpen()) return
  if (libraryTable.selectedKeys().length > 0) {
    clearSelection()
    return
  }
  if (el('search').value !== '') {
    el('search').value = ''
    state.keyword = ''
    state.page = 1
    void load()
    el('search').blur()
  }
})

void load()
