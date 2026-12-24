import { api, el, escapeHtml } from '../../ui/ui.js'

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

function renderList() {
  const all = visibleItems()
  const rows = currentPage()
  el('empty').hidden = all.length > 0
  el('rows').innerHTML = rows
    .map(
      (item) =>
        `<tr data-source="${escapeHtml(item.id)}"><td><div class="name">${escapeHtml(item.name)}</div><div class="meta">${escapeHtml(item.id)}</div></td><td>${escapeHtml(item.engine)}</td><td>${escapeHtml(item.match)}</td><td>${item.enabled ? '<span class="badge green">启用</span>' : '<span class="badge">停用</span>'}</td><td>${escapeHtml(item.form ?? 'v1')} · 修订 ${escapeHtml(item.version)}</td><td>${new Date(item.updatedAt ?? 0).toLocaleString()}</td><td><div class="ops"><button class="btn sm ghost" data-edit="${escapeHtml(item.id)}">编辑</button><button class="btn sm ghost" data-copy="${escapeHtml(item.id)}">复制</button><button class="btn sm ghost" data-delete="${escapeHtml(item.id)}">删除</button></div></td></tr>`,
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
  // 换配方先清掉上一条的字段面板与样本，避免把上一条的导演/演员展示到这条上
  resetTrial()
}

function closeDrawer() {
  el('drawer').classList.remove('on')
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
  const copy = { ...item, id: copyId, name: `${item.name}（副本）` }
  // 副本按新建处理：不带基版本，保存时走 POST
  delete copy.version
  openDrawer(copy)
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
