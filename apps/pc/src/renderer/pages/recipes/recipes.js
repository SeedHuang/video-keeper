const BASE = 'http://127.0.0.1:7311'
const token = localStorage.getItem('keeper.token') ?? ''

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

function renderList() {
  const all = visibleItems()
  const rows = currentPage()
  el('empty').hidden = all.length > 0
  el('rows').innerHTML = rows
    .map(
      (item) =>
        `<tr data-source="${item.id}"><td>${item.name}<br /><span class="muted">${item.id}</span></td><td>${item.engine}</td><td>${item.match}</td><td>${item.enabled ? '启用' : '停用'}</td><td>v${item.version}</td><td>${new Date(item.updatedAt).toLocaleString()}</td><td><button class="ghost" data-edit="${item.id}">编辑</button> <button class="ghost" data-copy="${item.id}">复制</button> <button class="ghost" data-delete="${item.id}">删除</button></td></tr>`,
    )
    .join('')
  el('page-info').textContent = `第 ${state.page} 页 · 共 ${all.length} 条`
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
    .map((text, index) => `<li id="parse-error-${index}">${text}</li>`)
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
  el('drawer').classList.add('on')
  el('drawer-error').hidden = true
  el('drawer-title').textContent = item ? '编辑配方' : '新建配方'
  el('recipe-id').value = item?.id ?? ''
  // 编辑已有配方时 id 只读
  el('recipe-id').readOnly = item !== null
  el('recipe-name').value = item?.name ?? ''
  el('yaml').value = item?.yaml ?? ''
  renderGutter()
  setSaveState(item === null ? ['先填写配方并试跑'] : [])
}

function closeDrawer() {
  el('drawer').classList.remove('on')
  state.editing = null
  state.draftId = null
}

async function parseRecipe() {
  const yaml = el('yaml').value
  const errors = []
  if (yaml.trim() === '') errors.push('配方内容为空')
  const res = await api('/api/crawler/validate', {
    method: 'POST',
    body: JSON.stringify({
      sourceId: el('recipe-id').value || undefined,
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
    const samples = (body.samples ?? []).slice(0, 5)
    el('trial-samples').innerHTML = samples.map((s) => `<li>${s.title} ${s.year ?? ''}</li>`).join('')
  } catch {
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
    el('drawer-error').hidden = false
    el('drawer-error').textContent = body.message ?? '配方已被改动，请刷新后重试'
    return
  }
  if (!res.ok) {
    el('drawer-error').hidden = false
    el('drawer-error').textContent = '保存失败，请稍后重试'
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
  openDrawer({ ...item, id: copyId, name: `${item.name}（副本）`, version: undefined })
}

function bind() {
  el('new').addEventListener('click', () => openDrawer(null))
  el('drawer-close').addEventListener('click', closeDrawer)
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
  el('rows').addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const edit = target.dataset.edit
    const copy = target.dataset.copy
    if (edit) {
      const item = state.items.find((row) => row.id === edit)
      if (item) openDrawer(item)
    }
    if (copy) {
      const item = state.items.find((row) => row.id === copy)
      if (item) void duplicate(item)
    }
  })
}

bind()
void loadList()
