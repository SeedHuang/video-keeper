import { alertDialog, api, confirmDialog, el, escapeHtml, setError } from '../../ui/ui.js'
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
  editing: null,
  draftId: null,
  errors: [],
  trialTimer: null,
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

const table = mountTable('table-recipes', {
  empty: '还没有配方，先新建或导入一个',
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
        btn({ label: '删除', attrs: `data-delete="${escapeHtml(item.id)}"` }),
    },
  ],
  onRowClick: (item, event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    if ('edit' in target.dataset) openDrawer(item)
    else if ('copy' in target.dataset) void duplicate(item)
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

const drawer = mountDrawer('drawer', { title: '配方', subtitle: 'YAML 源' })

function renderList() {
  const all = visibleItems()
  state.page = pager.update(state.page, all.length)
  table.setRows(currentPage())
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
  await loadList()
}

async function loadList() {
  const res = await api('/api/crawler/sources')
  const body = res.ok ? await res.json() : { items: [] }
  state.items = body.items ?? []
  renderList()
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

function openDrawer(item) {
  state.editing = item
  state.draftId = null
  drawer.open({ title: item ? '编辑配方' : '新建配方', subtitle: 'YAML 源' })
  setError('drawer-error', '')
  el('recipe-id').value = item?.id ?? ''
  // 编辑已有配方时 id 只读
  el('recipe-id').readOnly = item !== null
  el('recipe-name').value = item?.name ?? ''
  el('yaml').value = item?.yaml ?? ''
  renderGutter()
  setSaveState(item === null ? ['先填写配方并试跑'] : [])
  // 换配方先清掉上一条的字段面板与样本，避免把上一条的导演/演员展示到这条上
  resetTrial()
}

function closeDrawer() {
  drawer.close()
  state.editing = null
  state.draftId = null
}

async function parseRecipe() {
  const yaml = el('yaml').value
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
  el('trial-error').hidden = true
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TRIAL_TIMEOUT_MS)
  try {
    const res = await api('/api/crawler/validate', {
      method: 'POST',
      body: JSON.stringify({ yaml: el('yaml').value, url: el('trial-url').value }),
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
  }
}

async function saveRecipe() {
  if (state.errors.length > 0) return
  const payload = {
    yaml: el('yaml').value,
    name: el('recipe-name').value,
    baseVersion: state.editing?.version,
    draftId: state.draftId,
  }
  const res = state.editing
    ? await api(`/api/crawler/sources/${state.editing.id}`, { method: 'PUT', body: JSON.stringify(payload) })
    : await api('/api/crawler/sources', { method: 'POST', body: JSON.stringify(payload) })
  if (res.status === 409) {
    // 版本冲突：抽屉不关、YAML 不丢，只回显原因
    const body = await res.json()
    setError('drawer-error', body.message ?? '配方已被改动，请刷新后重试')
    return
  }
  if (!res.ok) {
    setError('drawer-error', '保存失败，请稍后重试')
    return
  }
  closeDrawer()
  await loadList()
}

/** id 冲突只试一次 `-copy`；再冲突就报 E_SOURCE_EXISTS 要求手改 */
async function duplicate(item) {
  const res = await api('/api/crawler/sources')
  const body = res.ok ? await res.json() : { items: [] }
  const exists = new Set((body.items ?? []).map((row) => row.id))
  const copyId = `${item.id}-copy`
  if (exists.has(copyId)) {
    el('import-hint').hidden = false
    el('import-hint').textContent = 'ID 已被占用，-copy 也已存在，请手动改名（E_SOURCE_EXISTS）'
    return
  }
  el('import-hint').hidden = true
  const copy = { ...item, id: copyId, name: `${item.name}（副本）` }
  // 副本按新建处理：不带基版本，保存时走 POST
  delete copy.version
  openDrawer(copy)
}

function bind() {
  el('new').addEventListener('click', () => openDrawer(null))
  el('cancel').addEventListener('click', closeDrawer)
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
