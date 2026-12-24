import { alertDialog, api, confirmDialog, el, escapeHtml } from '../../ui/ui.js'

const PAGE_SIZE = 20

const state = {
  activeTab: 'jobs',
  overview: null,
  sidecarDown: false,
  tokenMissing: true,
  loaded: new Set(),
  jobs: [],
  jobsPage: 1,
  jobsTotal: 0,
  selectedJobs: new Set(),
  pendingPage: 1,
  pendingTotal: 0,
  pendingItems: [],
  selectedPending: new Set(),
  subsPage: 1,
  subsTotal: 0,
  sourcesPage: 1,
  sourcesTotal: 0,
  sources: [],
}

/** 徽标只算「待确认 + 失败」，运行中不计入（ui/pc/pages/crawler/index.md:17） */
function badgeCount(counts) {
  return (counts.pending ?? 0) + (counts.failed ?? 0)
}

function renderBadge(counts) {
  const badge = el('nav-badge')
  const total = badgeCount(counts)
  badge.textContent = String(total)
  // 0 时只隐藏，不显示 0 角标
  badge.hidden = total === 0
  badge.dataset.count = String(total)
}

function setCount(id, value) {
  const node = el(id)
  if (state.sidecarDown || state.overview === null) {
    node.textContent = '—'
    node.dataset.count = '—'
    return
  }
  node.textContent = String(value ?? 0)
  node.dataset.count = String(value ?? 0)
}

/** 四 Tab 计数与徽标同源：都读这一次 overview，不各自再拉一遍 */
function renderCounts(overview) {
  const counts = overview.jobs ?? {}
  setCount('count-jobs', counts.running ?? 0)
  setCount('count-pending', overview.pendingResults ?? 0)
  setCount('count-subtitles', overview.subtitleJobs ?? 0)
  setCount('count-sources', overview.sources ?? 0)
  renderBadge(counts)
}

function renderQuota(quota) {
  const bar = el('quota-bar')
  // 配额条只在字幕 Tab 出现
  if (state.activeTab === 'subtitles' && quota) {
    bar.hidden = false
    el('quota-remaining').textContent = String(quota.remaining ?? '—')
    el('quota-limit').textContent = String(quota.limitPerMin ?? '—')
    const left = Math.max(0, (quota.resetAt ?? Date.now()) - Date.now())
    const mm = String(Math.floor(left / 60000)).padStart(2, '0')
    const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0')
    bar.classList.toggle('warn', quota.remaining === 0)
    el('quota-text').textContent =
      quota.remaining === 0
        ? `剩余 0 / ${quota.limitPerMin ?? '—'} 次/分钟 · ${mm}:${ss} 后重置 · 配额已用完，稍后重试`
        : `剩余 ${quota.remaining} / ${quota.limitPerMin ?? '—'} 次/分钟 · ${mm}:${ss} 后重置`
  } else {
    bar.hidden = true
  }
  // 余量为 0 时置灰，不弹错误
  const remaining = quota?.remaining ?? 0
  el('subtitle-retry').disabled = remaining === 0
  el('subtitle-bulk').disabled = remaining === 0
}

function applyTokenState(missing) {
  state.tokenMissing = missing
  el('subtitle-blocked').hidden = !missing
  el('subtitle-content').hidden = missing
}

function applySidecarState(down) {
  state.sidecarDown = down
  el('sidecar-down').hidden = !down
  el('sidecar-state').textContent = down ? '抓取服务：未启动' : '抓取服务：正常'
  el('panel-jobs').classList.toggle('disabled', down)
  el('panel-pending').classList.toggle('disabled', down)
  el('panel-subtitles').classList.toggle('disabled', down)
  el('panel-sources').classList.toggle('disabled', down)
}

async function loadOverview() {
  let overview = null
  try {
    const res = await api('/api/crawler/overview')
    if (res.status === 503) {
      overview = null
    } else if (res.ok) {
      overview = await res.json()
    }
  } catch {
    overview = null
  }
  state.overview = overview
  // sidecar 没起时不渲染任何计数，只留 danger 提示与禁用列表
  applySidecarState(overview === null)
  if (overview === null) {
    el('jobs-skeleton').hidden = true
    el('jobs-empty').hidden = true
    el('jobs-error').classList.add('show')
    return
  }
  el('jobs-error').classList.remove('show')
  renderCounts(overview)
  renderQuota(overview.quota)
  const secret = await loadSecretsStatus()
  applyTokenState(secret === null || secret.configured !== true)
}

async function loadSecretsStatus() {
  try {
    const res = await api('/api/crawler/secrets-status')
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

let jobsPollTimer = null
let jobsWereActive = false

/** 有 running / queued 任务时每 2s 重拉一次，全部收尾后停；收尾那一下顺手让待确认列表失效 */
function scheduleJobsPoll() {
  if (jobsPollTimer !== null) {
    clearTimeout(jobsPollTimer)
    jobsPollTimer = null
  }
  const active = state.jobs.some((job) => job.state === 'running' || job.state === 'queued')
  if (!active) {
    if (jobsWereActive) {
      jobsWereActive = false
      state.loaded.delete('pending')
      if (state.activeTab === 'pending') void loadPending(true)
    }
    return
  }
  jobsWereActive = true
  jobsPollTimer = setTimeout(() => void loadJobs(true), 2000)
}

/** 分页条：总数不超过一页时整条隐藏，首/末页对应按钮置灰 */
function renderPager(prefix, page, total) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  el(`pager-${prefix}`).hidden = total <= PAGE_SIZE
  el(`${prefix}-pageinfo`).textContent = `第 ${page} / ${pages} 页 · 共 ${total} 条`
  el(`${prefix}-prev`).disabled = page <= 1
  el(`${prefix}-next`).disabled = page >= pages
}

function selectedOf(kind) {
  return kind === 'jobs' ? state.selectedJobs : state.selectedPending
}

function itemsOf(kind) {
  return kind === 'jobs' ? state.jobs : state.pendingItems
}

/** 全选框与逐行勾选保持同步：部分选中显示为半选态 */
function syncSelectAll(kind) {
  const ids = itemsOf(kind).map((row) => row.id)
  const selected = selectedOf(kind)
  const all = el(`sel-${kind}`)
  const picked = ids.filter((id) => selected.has(id)).length
  all.checked = ids.length > 0 && picked === ids.length
  all.indeterminate = picked > 0 && picked < ids.length
  if (kind === 'pending') {
    el('bulk-confirm').disabled = picked === 0
    el('bulk-delete').disabled = picked === 0
  }
}

/** 批量按钮统一在「新建抓取」那一行：按当前 Tab 显隐，任务那条再按选中数细化 */
function syncBulkButtons() {
  for (const node of document.querySelectorAll('[data-bulk]')) {
    node.hidden = node.dataset.bulk !== state.activeTab
  }
  syncBulkAction()
}

/** 顶部批量按钮只服务任务列表：有选中才出现 */
function syncBulkAction() {
  const button = el('bulk-action')
  if (state.activeTab !== 'jobs') {
    button.hidden = true
    return
  }
  button.hidden = state.selectedJobs.size === 0
  button.textContent = `删除选中（${state.selectedJobs.size}）`
}

async function loadJobs(force = false) {
  if (state.sidecarDown) return
  if (!force && state.loaded.has('jobs')) return
  state.loaded.add('jobs')
  const res = await api(`/api/crawler/jobs?page=${state.jobsPage}&pageSize=${PAGE_SIZE}`)
  const body = res.ok ? await res.json() : { items: [], total: 0 }
  state.jobs = body.items ?? []
  state.jobsTotal = body.total ?? state.jobs.length
  // 删掉当前页最后一条后会落到空页：退回上一页，别让用户停在空白列表
  if (state.jobs.length === 0 && state.jobsPage > 1) {
    state.jobsPage -= 1
    state.loaded.delete('jobs')
    return loadJobs(true)
  }
  el('jobs-skeleton').hidden = true
  el('jobs-empty').hidden = state.jobsTotal > 0
  renderJobs()
  renderPager('jobs', state.jobsPage, state.jobsTotal)
  syncSelectAll('jobs')
  syncBulkAction()
  // 计数与徽标同源于 overview：复用 loadOverview（不另起查询），任务收尾后角标才会跟上
  if (force) void loadOverview()
  scheduleJobsPoll()
}

function renderJobs() {
  el('jobs-body').innerHTML = state.jobs
    .map((job) => {
      // 连续失败到阈值后任务停在 paused（不是 failed），两种都把原因带出来
      const paused =
        (job.state === 'paused' || job.state === 'failed') && job.error
          ? `<div class="muted">已自动暂停：连续失败 5 次</div><div class="muted">${escapeHtml(job.error)}</div>`
          : ''
      const finished = job.finished_at ? new Date(job.finished_at).toLocaleString() : '—'
      const checked = state.selectedJobs.has(job.id) ? ' checked' : ''
      return `<tr data-job="${escapeHtml(job.id)}"><td class="sel"><input type="checkbox" data-select-job="${escapeHtml(job.id)}"${checked} /></td><td>${escapeHtml(job.id)}</td><td>${escapeHtml(job.source_id)}</td><td>${escapeHtml(job.state)} ${paused}</td><td class="num">${job.done_items ?? 0}/${job.total_items ?? '—'}</td><td>${escapeHtml(finished)}</td></tr>`
    })
    .join('')
}

/** 待确认行把导演与演员拼成一格：导演：…；演员：…，两段都空时给 — */
function peopleCell(row) {
  const directors = (row.directors ?? []).map((d) => d.name).filter(Boolean)
  const cast = (row.cast ?? []).map((c) => (c.character ? `${c.actor} · ${c.character}` : c.actor)).filter(Boolean)
  const parts = []
  if (directors.length > 0) parts.push(`导演：${directors.join('、')}`)
  if (cast.length > 0) parts.push(`演员：${cast.join('、')}`)
  return parts.length === 0 ? '—' : parts.join('；')
}

async function loadPending(force = false) {
  if (state.sidecarDown) return
  if (!force && state.loaded.has('pending')) return
  state.loaded.add('pending')
  const res = await api(`/api/crawler/results?status=pending&page=${state.pendingPage}`)
  const body = res.ok ? await res.json() : { items: [], total: 0 }
  const items = body.items ?? []
  state.pendingItems = items
  state.pendingTotal = body.total ?? items.length
  if (items.length === 0 && state.pendingPage > 1) {
    state.pendingPage -= 1
    state.loaded.delete('pending')
    return loadPending(true)
  }
  el('pending-empty').hidden = state.pendingTotal > 0
  el('pending-body').innerHTML = items
    .map((row) => {
      // 置信度还没算（null）时给 —，不显示 0%：0% 会被误读成「匹配过但完全不像」
      const confidence = row.confidence === null || row.confidence === undefined ? '—' : `${Math.round(row.confidence * 100)}%`
      const checked = state.selectedPending.has(row.id) ? ' checked' : ''
      return `<tr data-result="${escapeHtml(row.id)}"><td class="sel"><input type="checkbox" data-select-pending="${escapeHtml(row.id)}"${checked} /></td><td>${escapeHtml(row.title || '—')}</td><td>${escapeHtml(row.year ?? '—')}</td><td>${escapeHtml(peopleCell(row))}</td><td class="num">${confidence}</td><td>${pendingAction(row)}</td></tr>`
    })
    .join('')
  renderPager('pending', state.pendingPage, state.pendingTotal)
  syncSelectAll('pending')
  void loadOverview()
}

async function loadSubtitles(force = false) {
  // token 缺失时整块禁用：零请求，只留「去设置」「暂不补字幕」
  if (state.tokenMissing) return
  if (state.sidecarDown) return
  if (!force && state.loaded.has('subtitles')) return
  state.loaded.add('subtitles')
  const res = await api('/api/crawler/subtitle-jobs' + `?page=${state.subsPage}&pageSize=${PAGE_SIZE}`)
  const body = res.ok ? await res.json() : { items: [], total: 0, quota: null }
  renderQuota(body.quota)
  const items = body.items ?? []
  state.subsTotal = body.total ?? items.length
  if (items.length === 0 && state.subsPage > 1) {
    state.subsPage -= 1
    state.loaded.delete('subtitles')
    return loadSubtitles(true)
  }
  el('subtitle-empty').hidden = state.subsTotal > 0
  el('subtitle-body').innerHTML = items
    .map(
      (row) =>
        `<tr data-subtitle="${escapeHtml(row.id)}"><td>${escapeHtml(row.ip_id)}</td><td>${escapeHtml(row.state)}</td><td class="num">${row.attempts ?? 0}</td><td>${escapeHtml(row.error ?? '')}</td></tr>`,
    )
    .join('')
  renderPager('subtitles', state.subsPage, state.subsTotal)
}

async function loadSources(force = false) {
  if (state.sidecarDown) return
  if (!force && state.loaded.has('sources')) return
  state.loaded.add('sources')
  const res = await api('/api/crawler/sources')
  const body = res.ok ? await res.json() : { items: [] }
  state.sources = body.items ?? []
  state.sourcesTotal = state.sources.length
  if (state.sources.length === 0 && state.sourcesPage > 1) state.sourcesPage = 1
  const start = (state.sourcesPage - 1) * PAGE_SIZE
  const items = state.sources.slice(start, start + PAGE_SIZE)
  el('sources-empty').hidden = state.sources.length > 0
  el('sources-body').innerHTML = items
    .map(
      (row) =>
        `<tr data-source="${escapeHtml(row.id)}"><td><div class="name">${escapeHtml(row.name)}</div><div class="meta">${escapeHtml(row.id)}</div></td><td>${escapeHtml(row.engine)}</td><td>${escapeHtml(row.match)}</td><td>${row.enabled ? '<span class="badge green">启用</span>' : '<span class="badge">停用</span>'}</td><td>${escapeHtml(row.form ?? 'v1')} · 修订 ${escapeHtml(row.version)}</td><td>${escapeHtml(row.updatedAt ?? '—')}</td><td><a class="linkbtn" href="../recipes/index.html?id=${encodeURIComponent(row.id)}">编辑</a></td></tr>`,
    )
    .join('')
  renderPager('sources', state.sourcesPage, state.sources.length)
}

function switchTab(tab) {
  state.activeTab = tab
  for (const name of ['jobs', 'pending', 'subtitles', 'sources']) {
    el(`tab-${name}`).classList.toggle('active', name === tab)
    el(`panel-${name}`).hidden = name !== tab
  }
  renderQuota(state.overview?.quota ?? null)
  if (tab === 'jobs') void loadJobs(true)
  if (tab === 'pending') void loadPending(true)
  if (tab === 'subtitles') void loadSubtitles(true)
  if (tab === 'sources') void loadSources(true)
  syncBulkButtons()
}

/** 删任务：连带删未确认结果（已确认/已忽略保留，由后端裁决） */
async function deleteSelectedJobs() {
  const ids = [...state.selectedJobs]
  if (ids.length === 0) return
  const ok = await confirmDialog({
    title: '删除任务',
    message: `删除选中的 ${ids.length} 个任务？其未确认的结果会一并删除，已确认 / 已忽略的保留。`,
    okText: '删除',
    danger: true,
  })
  if (!ok) return
  const res = await api('/api/crawler/jobs', { method: 'DELETE', body: JSON.stringify({ ids }) })
  const body = res.ok ? await res.json() : { deleted: 0, skipped: [] }
  const skipped = body.skipped ?? []
  state.selectedJobs.clear()
  state.loaded.delete('jobs')
  await loadJobs(true)
  if (skipped.length > 0) {
    await alertDialog({
      title: '部分任务未删除',
      message: `有 ${skipped.length} 个任务没删：运行中或已不存在（先取消再删）。`,
    })
  }
}

/** 待确认行的操作：确认（需先匹配到作品）+ 删除（物理删，已确认的不可删） */
function pendingAction(row) {
  if (row.failed) return `<span class="muted">抓取失败：${escapeHtml(row.error ?? '')}</span>`
  return `<button class="btn sm ghost" data-confirm="${escapeHtml(row.id)}">确认</button><button class="btn sm ghost" data-delete-result="${escapeHtml(row.id)}">删除</button>`
}

async function deleteOneResult(id) {
  const ok = await confirmDialog({
    title: '删除结果',
    message: '删除这条待确认结果？删除后无法恢复。',
    okText: '删除',
    danger: true,
  })
  if (!ok) return
  // fastify 对带 content-type: json 的空体直接 400，DELETE 也要带一个空对象体
  await api(`/api/crawler/results/${id}`, { method: 'DELETE', body: '{}' })
  state.selectedPending.delete(id)
  state.loaded.delete('pending')
  await loadPending(true)
}

async function confirmOneResult(id) {
  const res = await api(`/api/crawler/results/${id}/confirm`, { method: 'POST' })
  if (!res.ok) {
    await alertDialog({
      title: '无法确认',
      message: '需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。',
    })
    return
  }
  state.selectedPending.delete(id)
  state.loaded.delete('pending')
  await loadPending(true)
}

async function deleteSelectedPending() {
  const ids = [...state.selectedPending]
  if (ids.length === 0) return
  const ok = await confirmDialog({
    title: '删除结果',
    message: `删除选中的 ${ids.length} 条待确认结果？删除后无法恢复（已确认合并的不会删）。`,
    okText: '删除',
    danger: true,
  })
  if (!ok) return
  const res = await api('/api/crawler/results', { method: 'DELETE', body: JSON.stringify({ ids }) })
  const body = res.ok ? await res.json() : { deleted: 0, skipped: [] }
  const skipped = body.skipped ?? []
  state.selectedPending.clear()
  state.loaded.delete('pending')
  await loadPending(true)
  if (skipped.length > 0) {
    await alertDialog({ title: '部分结果未删除', message: `有 ${skipped.length} 条没删：已确认合并或已不存在。` })
  }
}

/** 批量确认要先匹配到作品：未匹配的会 422，逐条收集失败后统一提示 */
async function confirmSelectedPending() {
  const ids = [...state.selectedPending]
  if (ids.length === 0) return
  let failed = 0
  for (const id of ids) {
    const res = await api(`/api/crawler/results/${id}/confirm`, { method: 'POST' })
    if (!res.ok) failed += 1
  }
  state.selectedPending.clear()
  state.loaded.delete('pending')
  await loadPending(true)
  if (failed > 0) {
    await alertDialog({
      title: '部分结果未确认',
      message: `${failed} 条未能确认：需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。`,
    })
  }
}

function bindSelection(bodyId, kind) {
  el(bodyId).addEventListener('change', (event) => {
    const input = event.target
    if (!(input instanceof HTMLInputElement)) return
    const id = kind === 'jobs' ? input.dataset.selectJob : input.dataset.selectPending
    if (id === undefined) return
    const set = selectedOf(kind)
    if (input.checked) set.add(id)
    else set.delete(id)
    syncSelectAll(kind)
    syncBulkAction()
  })
  el(`sel-${kind}`).addEventListener('change', () => {
    const set = selectedOf(kind)
    const check = el(`sel-${kind}`).checked
    for (const row of itemsOf(kind)) {
      if (check) set.add(row.id)
      else set.delete(row.id)
    }
    for (const box of document.querySelectorAll(`[data-select-${kind === 'jobs' ? 'job' : 'pending'}]`)) {
      if (box instanceof HTMLInputElement) box.checked = check
    }
    syncSelectAll(kind)
    syncBulkAction()
  })
}

// ---------- 新建抓取：选配方 → 填入口 → 干跑 → 提交 ----------

let jobDraftId = null

function showJobError(text) {
  const node = el('job-error')
  node.textContent = text
  node.classList.toggle('show', text !== '')
}

async function openJobDrawer() {
  jobDraftId = null
  el('job-drawer').classList.add('show')
  showJobError('')
  el('job-result').className = 'vbox'
  el('job-result').textContent = ''
  el('job-submit').disabled = true
  el('job-source-hint').hidden = true
  const select = el('job-source')
  select.innerHTML = ''
  const res = await api('/api/crawler/sources')
  const items = res.ok ? ((await res.json()).items ?? []) : []
  if (items.length === 0) {
    const placeholder = document.createElement('option')
    placeholder.value = ''
    placeholder.textContent = '（还没有配方）'
    placeholder.disabled = true
    placeholder.selected = true
    select.append(placeholder)
  }
  for (const row of items) {
    const option = document.createElement('option')
    option.value = row.id
    option.textContent = `${row.name}（${row.form ?? 'v1'} · 修订 ${row.version}）${row.enabled ? '' : ' · 停用'}`
    select.append(option)
  }
  el('job-source-hint').hidden = items.length > 0
  el('job-dry').disabled = items.length === 0
  select.disabled = items.length === 0
}

async function dryRunJob() {
  const sourceId = el('job-source').value
  const url = el('job-url').value.trim()
  const box = el('job-result')
  jobDraftId = null
  el('job-submit').disabled = true
  if (sourceId === '' || url === '') {
    showJobError('先选配方并填入口地址')
    return
  }
  showJobError('')
  box.className = 'vbox show'
  box.textContent = '正在干跑…'
  const res = await api('/api/crawler/validate', {
    method: 'POST',
    body: JSON.stringify({ sourceId, url }),
  })
  if (!res.ok) {
    box.classList.add('bad')
    box.innerHTML = `<div class="vt">干跑失败</div><div>${
      res.status === 415 ? '浏览器引擎尚未实装，换 http 配方' : '校验服务不可用，请稍后重试'
    }</div>`
    return
  }
  const body = await res.json()
  const samples = body.samples ?? []
  const errors = [...(body.recipeErrors ?? []), ...(body.fieldErrors ?? []), ...(body.selectorErrors ?? [])].map(
    (error) => (typeof error === 'string' ? error : (error.message ?? '校验失败')),
  )
  if (body.ok) {
    jobDraftId = body.draftId ?? null
    box.classList.add('ok')
    box.innerHTML =
      `<div class="vt">干跑通过 · ${body.itemCount ?? samples.length} 条</div>` +
      samples
        .slice(0, 5)
        .map((sample) => `<div>${escapeHtml(sample.title)} ${escapeHtml(sample.year ?? '')}</div>`)
        .join('')
    el('job-submit').disabled = false
  } else {
    box.classList.add('bad')
    box.innerHTML =
      '<div class="vt">干跑未通过</div>' +
      (errors.length > 0
        ? `<ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join('')}</ul>`
        : '<div>没有抓到条目，可换入口或检查选择器</div>')
    showJobError('干跑通过后才能提交')
  }
}

async function submitJob() {
  const sourceId = el('job-source').value
  const url = el('job-url').value.trim()
  if (sourceId === '' || url === '' || jobDraftId === null) return
  const res = await api('/api/crawler/jobs', {
    method: 'POST',
    body: JSON.stringify({ sourceId, url, draftId: jobDraftId }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    showJobError(body.message ?? '提交失败，请重试')
    return
  }
  el('job-drawer').classList.remove('show')
  state.loaded.delete('jobs')
  await loadOverview()
  switchTab('jobs')
}

function bind() {
  for (const name of ['jobs', 'pending', 'subtitles', 'sources']) {
    el(`tab-${name}`).addEventListener('click', () => switchTab(name))
  }
  el('new-job').addEventListener('click', () => void openJobDrawer())
  el('job-close').addEventListener('click', () => el('job-drawer').classList.remove('show'))
  el('job-cancel').addEventListener('click', () => el('job-drawer').classList.remove('show'))
  el('job-dry').addEventListener('click', () => void dryRunJob())
  el('job-submit').addEventListener('click', () => void submitJob())
  el('refresh').addEventListener('click', () => {
    state.loaded.clear()
    void loadOverview().then(() => switchTab(state.activeTab))
  })
  el('jobs-retry').addEventListener('click', () => {
    state.loaded.clear()
    void loadOverview()
  })
  el('drawer-close').addEventListener('click', () => el('drawer').classList.remove('on'))
  el('go-settings').addEventListener('click', () => {
    location.href = '../login/index.html'
  })
  el('skip-subtitles').addEventListener('click', () => switchTab('jobs'))

  // 多选与批量：任务列表的删除按钮在标题条，待确认的批量操作在列表底部
  bindSelection('jobs-body', 'jobs')
  bindSelection('pending-body', 'pending')
  el('bulk-action').addEventListener('click', () => void deleteSelectedJobs())
  el('bulk-confirm').addEventListener('click', () => void confirmSelectedPending())
  el('bulk-delete').addEventListener('click', () => void deleteSelectedPending())
  el('pending-body').addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const deleteId = target.dataset.deleteResult
    if (deleteId !== undefined) {
      void deleteOneResult(deleteId)
      return
    }
    const confirmId = target.dataset.confirm
    if (confirmId !== undefined) void confirmOneResult(confirmId)
  })

  const pager = (prefix, pageKey, totalKey, reload) => {
    el(`${prefix}-prev`).addEventListener('click', () => {
      if (state[pageKey] <= 1) return
      state[pageKey] -= 1
      state.loaded.clear()
      reload()
    })
    el(`${prefix}-next`).addEventListener('click', () => {
      const pages = Math.max(1, Math.ceil(state[totalKey] / PAGE_SIZE))
      if (state[pageKey] >= pages) return
      state[pageKey] += 1
      state.loaded.clear()
      reload()
    })
  }
  pager('jobs', 'jobsPage', 'jobsTotal', () => void loadJobs(true))
  pager('pending', 'pendingPage', 'pendingTotal', () => void loadPending(true))
  pager('subtitles', 'subsPage', 'subsTotal', () => void loadSubtitles(true))
  pager('sources', 'sourcesPage', 'sourcesTotal', () => void loadSources(true))
}

bind()
void loadOverview().then(() => switchTab('jobs'))
