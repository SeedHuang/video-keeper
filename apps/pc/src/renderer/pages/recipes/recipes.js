import { alertDialog, api, confirmDialog, el, escapeHtml, getJson, setError, toast } from '../../ui/ui.js'
import { badge } from '../../ui/badge.js'
import { btn } from '../../ui/button.js'
import { mountDrawer } from '../../ui/drawer.js'
import { mountFields } from '../../ui/field.js'
import { mountPager } from '../../ui/pager.js'
import { mountSidebar } from '../../ui/shell.js'
import { mountTable, nameCell } from '../../ui/table.js'

mountSidebar('sidebar', { active: 'crawler', foot: '<b>当前页</b><br />配方库' })

mountFields('fields-recipe', [
  {
    id: 'recipe-id',
    label: 'ID（小写字母 / 数字 / 连字符）',
    control: '<div class="inp"><input id="recipe-id" autocomplete="off" /></div>',
  },
  { id: 'recipe-name', label: '名称', control: '<div class="inp"><input id="recipe-name" autocomplete="off" /></div>' },
])

const PAGE_SIZE = 20
const PARSE_DEBOUNCE_MS = 300
const TRIAL_TIMEOUT_MS = 15000
const TRIAL_TIMEOUT_MESSAGE = '试跑超时，可换入口或降低页数'

const state = {
  keyword: '',
  page: 1,
  items: [],
  /** create | edit：复制与导入都走 create，绝不能进 PUT 分支 */
  mode: 'create',
  editing: null,
  draftId: null,
  errors: [],
  trialTimer: null,
  snapshot: null,
  deepLink: new URLSearchParams(location.search).get('id'),
}

/** 一页 20 条、按更新时间倒序，搜索只匹配名称与 id */
function visibleItems() {
  const keyword = state.keyword.trim().toLowerCase()
  return state.items
    .filter((item) => keyword === '' || item.name.toLowerCase().includes(keyword) || item.id.toLowerCase().includes(keyword))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

function currentPage() {
  const all = visibleItems()
  const start = (state.page - 1) * PAGE_SIZE
  return all.slice(start, start + PAGE_SIZE)
}

/** 空态分两种：库真的空 vs 搜索没命中；文案由 renderList 按 keyword 切换 */
const emptyNode = document.createElement('p')
emptyNode.className = 'empty'

const table = mountTable('table-recipes', {
  empty: emptyNode,
  columns: [
    {
      title: '名称 / ID',
      cell: (item) => nameCell({ title: item.name, meta: item.id }),
    },
    { title: '引擎', cell: (item) => escapeHtml(item.engine) },
    { title: '匹配', cell: (item) => escapeHtml(item.match) },
    {
      title: '状态',
      cell: (item) => (item.enabled ? badge('启用', 'green') : badge('停用')),
    },
    { title: '版本', cell: (item) => `${escapeHtml(item.form ?? 'v1')} · 修订 ${escapeHtml(item.version)}` },
    { title: '更新时间', cell: (item) => escapeHtml(new Date(item.updatedAt ?? 0).toLocaleString()) },
    {
      title: '操作',
      cell: (item) =>
        btn({ label: '编辑', attrs: `data-edit="${escapeHtml(item.id)}"` }) +
        btn({ label: '复制', attrs: `data-copy="${escapeHtml(item.id)}"` }) +
        btn({ label: item.enabled ? '停用' : '启用', attrs: `data-toggle="${escapeHtml(item.id)}"` }) +
        btn({ label: '删除', kind: 'danger', attrs: `data-delete="${escapeHtml(item.id)}"` }),
    },
  ],
  onRowClick: (item, event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    if ('edit' in target.dataset) void openRecipe(item)
    else if ('copy' in target.dataset) void duplicate(item)
    else if ('toggle' in target.dataset) void toggleRecipe(item)
    else if ('delete' in target.dataset) void removeRecipe(item)
  },
})

const pager = mountPager('pager-recipes', {
  pageSize: PAGE_SIZE,
  onChange: (page) => {
    state.page = page
    renderList()
  },
})

const drawer = mountDrawer('drawer', {
  title: '配方',
  subtitle: 'YAML 源',
  // 抽屉右上角 ×、Esc 与「取消」共用同一条关闭路径：有未保存修改先确认
  onBeforeClose: () => confirmClose(),
})

function renderList() {
  const all = visibleItems()
  state.page = pager.update(state.page, all.length)
  table.setRows(currentPage())
  const keyword = state.keyword.trim()
  emptyNode.textContent =
    keyword === '' ? '还没有配方，先新建或导入一个' : `没有匹配「${keyword}」的配方，换个关键词或清空搜索`
}

/** 删除配方要走后端 DELETE /sources/:id；删完刷新列表 */
async function removeRecipe(item) {
  const ok = await confirmDialog({
    title: '删除配方',
    message: `删除配方「${item.name}」？已建的抓取任务不受影响，但不能再新建用它的任务。`,
    okText: '删除',
    danger: true,
  })
  if (!ok) return
  // fastify 对带 content-type: json 的空体直接 400，DELETE 也要带一个空对象体
  const res = await api(`/api/crawler/sources/${encodeURIComponent(item.id)}`, { method: 'DELETE', body: '{}' })
  if (!res.ok) {
    await alertDialog({ title: '删除失败', message: '配方可能已被删除，请刷新后重试。' })
    return
  }
  toast('配方已删除')
  await loadList()
}

async function loadList() {
  const res = await api('/api/crawler/sources')
  if (!res.ok) {
    state.items = []
    renderList()
    el('import-hint').hidden = false
    el('import-hint').textContent = '配方清单加载失败：抓取服务可能未启动，恢复后点刷新'
    return
  }
  const body = await res.json()
  state.items = body.items ?? []
  renderList()
  // 抓取页配方库 Tab 的「编辑」会带 ?id= 进来：命中就打开抽屉，没命中给可读提示
  if (state.deepLink !== null) {
    const wanted = state.deepLink
    state.deepLink = null
    const item = state.items.find((row) => String(row.id) === wanted)
    if (item) void openRecipe(item)
    else {
      el('import-hint').hidden = false
      el('import-hint').textContent = `要编辑的配方「${wanted}」不存在或已被删除`
    }
  }
}

function setSaveState(errors) {
  state.errors = errors
  const save = el('save')
  save.disabled = errors.length > 0
  if (errors.length > 0) {
    // 禁用原因可读：aria-describedby 指向第一条校验错误
    save.setAttribute('aria-describedby', 'parse-error-0')
  } else {
    save.setAttribute('aria-describedby', 'parse-status')
  }
  el('parse-errors').innerHTML = errors
    .map((text, index) => `<li id="parse-error-${index}">${escapeHtml(text)}</li>`)
    .join('')
  el('parse-status').textContent = errors.length === 0 ? '结构与语法校验通过' : `有 ${errors.length} 处错误`
}

function renderGutter() {
  const lines = el('yaml').value.split('\n').length
  el('gutter').textContent = Array.from({ length: lines }, (_, i) => String(i + 1)).join('\n')
}

/** ID 字段与 YAML 里的 id 行保持同一份：保存前用字段值改写 YAML，避免两处不一致 */
function applyRecipeId(text, id) {
  if (id === '') return text
  return /^id\s*:/m.test(text) ? text.replace(/^id\s*:.*$/m, `id: ${id}`) : text
}

/** 导入时先把 id / name 从 YAML 顶部读出来填进字段，省得用户再抄一遍 */
function peekRecipeField(text, key) {
  const match = new RegExp(`^${key}\\s*:\\s*"?([^"\\n]+)"?\\s*$`, 'm').exec(text)
  return match === null ? '' : match[1].trim()
}

function snapshotOf() {
  return { id: el('recipe-id').value, name: el('recipe-name').value, yaml: el('yaml').value }
}

function hasUnsaved() {
  if (state.snapshot === null || !drawer.isOpen()) return false
  const now = snapshotOf()
  return now.id !== state.snapshot.id || now.name !== state.snapshot.name || now.yaml !== state.snapshot.yaml
}

/** 返回 true 表示可以关；有改动时先弹确认，确认后异步关 */
function confirmClose() {
  if (!hasUnsaved()) return true
  void confirmDialog({
    title: '有未保存的修改',
    message: '关掉抽屉会丢掉这次的改动，确定关闭？',
    okText: '丢弃修改',
    danger: true,
  }).then((ok) => {
    if (ok) closeDrawer()
  })
  return false
}

let openSeq = 0

async function openDrawer(item, mode) {
  const nextMode = mode ?? (item === null ? 'create' : 'edit')
  const seq = (openSeq += 1)
  state.mode = nextMode
  state.editing = nextMode === 'edit' ? item : null
  state.draftId = null
  state.snapshot = null
  drawer.open({ title: nextMode === 'edit' ? '编辑配方' : '新建配方', subtitle: 'YAML 源' })
  setError('drawer-error', '')
  el('import-hint').hidden = true
  el('recipe-id').disabled = false
  el('recipe-name').disabled = false
  el('recipe-id').value = item?.id ?? ''
  // 编辑已有配方时 id 只读（复制走 create，id 必须可改）
  el('recipe-id').readOnly = item !== null && nextMode === 'edit'
  el('recipe-name').value = item?.name ?? ''
  el('yaml').value = item?.yaml ?? ''
  el('yaml').disabled = false
  renderGutter()
  setSaveState(nextMode === 'edit' ? [] : ['先填写配方并试跑'])
  // 换配方先清掉上一条的字段面板与样本，避免把上一条的导演/演员展示到这条上
  resetTrial()

  // 列表 VM 不带 yaml：编辑必须先拉详情，否则编辑器永远空白、保存必 422
  if (nextMode === 'edit' && item !== null) {
    el('save').disabled = true
    el('yaml').disabled = true
    el('recipe-id').disabled = true
    el('recipe-name').disabled = true
    const detail = await getJson(`/api/crawler/sources/${encodeURIComponent(item.id)}`, null)
    // 详情晚到：期间可能已关抽屉或改开另一条，晚到的数据不能覆盖当前表单
    if (seq !== openSeq) return
    el('yaml').disabled = false
    el('recipe-id').disabled = false
    el('recipe-name').disabled = false
    if (detail === null) {
      setError('drawer-error', '配方不存在或已被删除，关掉抽屉后刷新列表')
      state.snapshot = snapshotOf()
      return
    }
    state.editing = { ...item, yaml: detail.yaml, version: detail.version, enabled: detail.enabled }
    el('yaml').value = detail.yaml
    el('recipe-name').value = detail.name ?? item.name
    renderGutter()
    setSaveState([])
  }
  state.snapshot = snapshotOf()
}

async function openRecipe(item) {
  await openDrawer(item, 'edit')
}

function closeDrawer() {
  openSeq += 1
  state.snapshot = null
  drawer.close()
  state.editing = null
  state.mode = 'create'
  state.draftId = null
}

async function parseRecipe() {
  const yaml = applyRecipeId(el('yaml').value, el('recipe-id').value)
  const sourceId = el('recipe-id').value
  const errors = []
  if (yaml.trim() === '') errors.push('配方内容为空')
  const res = await api('/api/crawler/validate', {
    method: 'POST',
    body: JSON.stringify({
      ...(sourceId === '' ? {} : { sourceId }),
      yaml,
      url: el('trial-url').value || 'https://example.com/list?page=1',
    }),
  })
  if (res.status === 422) {
    const body = await res.json()
    errors.push(body.reason ?? body.message ?? '配方结构不合法')
  } else if (res.ok) {
    const body = await res.json()
    state.draftId = body.draftId ?? null
    for (const error of [...(body.recipeErrors ?? []), ...(body.fieldErrors ?? []), ...(body.selectorErrors ?? [])]) {
      errors.push(typeof error === 'string' ? error : (error.message ?? '校验失败'))
    }
    if (body.ok === false && errors.length === 0) errors.push('试跑没有抓到条目')
    el('parse-samples').textContent = `样本 ${(body.samples ?? []).length} 条`
  } else {
    errors.push('校验服务不可用，请稍后重试')
  }
  setSaveState(errors)
}

function scheduleParse() {
  if (state.trialTimer !== null) clearTimeout(state.trialTimer)
  state.trialTimer = setTimeout(() => {
    void parseRecipe()
  }, PARSE_DEBOUNCE_MS)
}

/** 单个字段一行：`{count,sample}` 说条数，`{value}` 说值，`{value:null}` 说未取到 */
function fieldLine(label, entry) {
  if (entry == null) return `<li>${escapeHtml(label)}：未取到</li>`
  if ('count' in entry) {
    const sample = Array.isArray(entry.sample) ? entry.sample : []
    return `<li>${escapeHtml(label)}：${escapeHtml(entry.count)} 条（${escapeHtml(sample.join(' / '))}）</li>`
  }
  return `<li>${escapeHtml(label)}：${entry.value == null ? '未取到' : escapeHtml(entry.value)}</li>`
}

/** v2 干跑回 `fields` 时走字段面板；v1 没有 `fields`，原样回落到旧样本列表 */
function renderFields(body) {
  const panel = el('fields-panel')
  const fields = body.fields ?? null
  if (fields === null) {
    panel.hidden = true
    el('trial-samples').hidden = false
    return
  }
  panel.hidden = false
  el('trial-samples').hidden = true
  const rows = [fieldLine('导演', fields.directors), fieldLine('演员', fields.cast)].join('')
  const others = Object.keys(fields)
    .filter((key) => key !== 'directors' && key !== 'cast')
    .map((key) => fieldLine(key, fields[key]))
    .join('')
  el('fields-body').innerHTML = rows + others
  const errors = body.fieldErrors ?? []
  el('fields-error').hidden = errors.length === 0
  el('fields-error').textContent = errors.map((e) => (typeof e === 'string' ? e : (e.message ?? '校验失败'))).join('；')
}

/** 换配方 / 试跑失败时清场：面板收起、样本列表复原并清空，别留上一条的试跑残留 */
function resetTrial() {
  renderFields({})
  el('trial-samples').innerHTML = ''
}

async function runTrial() {
  const url = el('trial-url').value.trim()
  if (url === '') {
    el('trial-error').hidden = false
    el('trial-error').textContent = '先填入口地址，再试跑'
    return
  }
  el('trial-error').hidden = true
  const button = el('trial-run')
  button.disabled = true
  button.textContent = '试跑中…'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TRIAL_TIMEOUT_MS)
  try {
    const res = await api('/api/crawler/validate', {
      method: 'POST',
      body: JSON.stringify({ yaml: applyRecipeId(el('yaml').value, el('recipe-id').value), url }),
      signal: controller.signal,
    })
    if (!res.ok) throw new Error('trial failed')
    const body = await res.json()
    // 干跑失败仍不许保存：字段错逐条回显，保存按钮保持禁用
    if (body.ok === false && Array.isArray(body.fieldErrors) && body.fieldErrors.length > 0) {
      setSaveState(body.fieldErrors.map((e) => (typeof e === 'string' ? e : (e.message ?? '校验失败'))))
    }
    renderFields(body)
    const samples = (body.samples ?? []).slice(0, 5)
    el('trial-samples').innerHTML = samples
      .map((s) => `<li>${escapeHtml(s.title)} ${escapeHtml(s.year ?? '')}</li>`)
      .join('')
  } catch {
    resetTrial()
    el('trial-error').hidden = false
    el('trial-error').textContent = TRIAL_TIMEOUT_MESSAGE
  } finally {
    clearTimeout(timer)
    button.disabled = false
    button.textContent = '开始试跑'
  }
}

async function saveRecipe() {
  if (state.errors.length > 0) return
  const yaml = applyRecipeId(el('yaml').value, el('recipe-id').value)
  const payload = {
    yaml,
    name: el('recipe-name').value,
    draftId: state.draftId,
  }
  const editing = state.mode === 'edit' && state.editing !== null
  if (editing) payload.baseVersion = state.editing.version
  const res = editing
    ? await api(`/api/crawler/sources/${encodeURIComponent(state.editing.id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
    : await api('/api/crawler/sources', { method: 'POST', body: JSON.stringify(payload) })
  if (res.status === 409) {
    // 版本冲突：抽屉不关、YAML 不丢，只回显原因
    const body = await res.json().catch(() => ({}))
    setError('drawer-error', body.message ?? '配方已被改动，请刷新后重试')
    return
  }
  if (res.status === 404) {
    setError('drawer-error', '配方不存在，可能已被删除；关掉抽屉后刷新列表')
    return
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    setError('drawer-error', body.message ?? '保存失败，请稍后重试')
    return
  }
  toast(editing ? '配方已保存' : '配方已创建')
  closeDrawer()
  await loadList()
}

/** 启用/停用：读详情拿 YAML 与修订号，再带 enabled 走 PUT，避免覆盖别人的改动 */
async function toggleRecipe(item) {
  const detail = await getJson(`/api/crawler/sources/${encodeURIComponent(item.id)}`, null)
  if (detail === null) {
    await alertDialog({ title: '操作失败', message: '配方不存在或已被删除，请刷新列表。' })
    return
  }
  const res = await api(`/api/crawler/sources/${encodeURIComponent(item.id)}`, {
    method: 'PUT',
    body: JSON.stringify({
      yaml: detail.yaml,
      name: detail.name,
      baseVersion: detail.version,
      enabled: detail.enabled !== true,
    }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    await alertDialog({ title: '操作失败', message: body.message ?? '配方可能已被改动，请刷新后重试。' })
    return
  }
  toast(detail.enabled === true ? '配方已停用' : '配方已启用')
  await loadList()
}

/** 导入 YAML：原生选择器 + 主进程做扩展名/大小/编码/多文档校验，文本只进抽屉，不自动保存 */
async function importRecipe() {
  const picker = window.keeper?.recipe?.importFile
  if (!picker) {
    el('import-hint').hidden = false
    el('import-hint').textContent = '当前环境不支持文件导入，可直接把 YAML 粘贴到新建抽屉'
    return
  }
  const result = await picker()
  if (result === null) return
  if (result.ok !== true) {
    el('import-hint').hidden = false
    el('import-hint').textContent = result.reason ?? '导入失败，请检查文件后重试'
    return
  }
  el('import-hint').hidden = true
  const text = result.text ?? ''
  await openDrawer(
    { id: peekRecipeField(text, 'id'), name: peekRecipeField(text, 'name'), yaml: text },
    'create',
  )
  void parseRecipe()
}

/** 复制 = 新建：拉原配方详情，把 id 行改成 -copy，抽屉按 create 打开且 id 可改 */
async function duplicate(item) {
  const listRes = await api('/api/crawler/sources')
  const body = listRes.ok ? await listRes.json() : { items: [] }
  const exists = new Set((body.items ?? []).map((row) => String(row.id).toLowerCase()))
  const copyId = `${item.id}-copy`
  const conflict = exists.has(copyId.toLowerCase())
  const detail = await getJson(`/api/crawler/sources/${encodeURIComponent(item.id)}`, null)
  if (detail === null) {
    await alertDialog({ title: '复制失败', message: '原配方不存在或已被删除，请刷新列表。' })
    return
  }
  const nextId = conflict ? item.id : copyId
  await openDrawer(
    { id: nextId, name: `${item.name}（副本）`, yaml: applyRecipeId(detail.yaml, nextId) },
    'create',
  )
  if (conflict) {
    setError('drawer-error', 'ID 已被占用，-copy 也已存在，请手动改名（E_SOURCE_EXISTS）')
    return
  }
  el('import-hint').hidden = true
  void parseRecipe()
}

function bind() {
  el('new').addEventListener('click', () => void openDrawer(null))
  el('import').addEventListener('click', () => void importRecipe())
  el('cancel').addEventListener('click', () => {
    if (confirmClose()) closeDrawer()
  })
  el('recipe-id').addEventListener('input', () => scheduleParse())
  el('yaml').addEventListener('input', () => {
    renderGutter()
    scheduleParse()
  })
  el('trial-run').addEventListener('click', () => void runTrial())
  el('save').addEventListener('click', () => void saveRecipe())
  el('search').addEventListener('input', (event) => {
    state.keyword = event.target.value
    state.page = 1
    renderList()
  })
}

bind()
void loadList()
