import { alertDialog, api, confirmDialog, el, escapeHtml, promptDialog, setError, toast } from '../../ui/ui.js'
import { badge } from '../../ui/badge.js'
import { btn } from '../../ui/button.js'
import { mountDrawer } from '../../ui/drawer.js'
import { mountFields } from '../../ui/field.js'
import { mountPager } from '../../ui/pager.js'
import { mountSidebar } from '../../ui/shell.js'
import { mountTable, nameCell } from '../../ui/table.js'
import { mountTabs } from '../../ui/tabs.js'

mountSidebar('sidebar', {
  active: 'crawler',
  badge: true,
  foot: '<b>抓取服务</b><br /><span id="sidecar-state">—</span>',
})

mountFields('fields-job', [
  {
    id: 'job-source',
    label: '配方',
    control: '<div class="inp sel"><select id="job-source"></select></div>',
    hint: '还没有配方，先去配方库新建一个。',
    hintId: 'job-source-hint',
    hintHidden: true,
  },
  {
    id: 'job-url',
    label: '入口地址',
    control: '<div class="inp"><input id="job-url" placeholder="https://example.com/list?page=1" autocomplete="off" /></div>',
    hint: '干跑最多取 5 条样本，不落库；干跑通过才能提交。',
  },
])

const PAGE_SIZE = 20
const TABS = ['jobs', 'pending', 'subtitles', 'sources']

/** 概览页的「待确认」卡会带 ?tab=pending 进来；非法值一律落任务 Tab */
function initialTab() {
  const tab = new URLSearchParams(location.search).get('tab')
  return TABS.includes(tab ?? '') ? tab : 'jobs'
}

const state = {
  activeTab: initialTab(),
  overview: null,
  sidecarDown: false,
  tokenMissing: true,
  quotaEmpty: false,
  loaded: new Set(),
  jobs: [],
  jobsPage: 1,
  jobsTotal: 0,
  pendingPage: 1,
  pendingTotal: 0,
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
  const node = el('nav-badge')
  const total = badgeCount(counts)
  node.textContent = String(total)
  // 0 时只隐藏，不显示 0 角标
  node.hidden = total === 0
  node.dataset.count = String(total)
}

const tabs = mountTabs('tabs', {
  items: [
    { value: 'jobs', label: '任务' },
    { value: 'pending', label: '待确认' },
    { value: 'subtitles', label: '字幕' },
    { value: 'sources', label: '配方库' },
  ],
  value: state.activeTab,
  onChange: (tab) => switchTab(tab),
})

function setCount(tab, value) {
  if (state.sidecarDown || state.overview === null) {
    tabs.setCount(tab, '—')
    return
  }
  tabs.setCount(tab, value ?? 0)
}

/** 四 Tab 计数与徽标同源：都读这一次 overview，不各自再拉一遍 */
function renderCounts(overview) {
  const counts = overview.jobs ?? {}
  setCount('jobs', counts.running ?? 0)
  setCount('pending', overview.pendingResults ?? 0)
  setCount('subtitles', overview.subtitleJobs ?? 0)
  setCount('sources', overview.sources ?? 0)
  // 徽标 = 待确认结果数 + 失败任务数：pending 不在 jobs.counts 里，单独从 overview 取
  renderBadge({ pending: overview.pendingResults ?? 0, failed: counts.failed ?? 0 })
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
  // 余量为 0 时置灰，不弹错误；两个字幕按钮还要叠加「有没有勾选」
  state.quotaEmpty = (quota?.remaining ?? 0) === 0
  syncSubtitleBulk()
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

// ---------- 列表：表头/表体/空态/多选由 ui/table.js 产出，翻页由 ui/pager.js 产出 ----------

/** 状态格：连续失败到阈值后任务停在 paused（不是 failed），两种都把原因带出来 */
function jobStatusCell(job) {
  const paused =
    (job.state === 'paused' || job.state === 'failed') && job.error
      ? `<div class="muted">已自动暂停：连续失败 5 次</div><div class="muted">${escapeHtml(job.error)}</div>`
      : ''
  return `${escapeHtml(job.state)} ${paused}`
}

/** 置信度还没算（null）时给 —，不显示 0%：0% 会被误读成「匹配过但完全不像」 */
function confidenceCell(row) {
  return row.confidence === null || row.confidence === undefined ? '—' : `${Math.round(row.confidence * 100)}%`
}

/** 待确认行的操作：确认（需先匹配到作品）+ 忽略 + 删除（物理删，已确认的不可删） */
function pendingAction(row) {
  if (row.failed) return `<span class="muted">抓取失败：${escapeHtml(row.error ?? '')}</span>`
  const id = escapeHtml(row.id)
  return (
    btn({ label: '确认', attrs: `data-confirm="${id}"` }) +
    btn({ label: '忽略', attrs: `data-reject="${id}"` }) +
    btn({ label: '删除', kind: 'danger', attrs: `data-delete-result="${id}"` })
  )
}

const MATCH_LABEL = { pending: '待确认', matched: '已匹配', confirmed: '已确认', rejected: '已忽略' }

const pendingTable = mountTable('table-pending', {
  empty: '没有待确认的结果',
  selectable: true,
  columns: [
    {
      title: '标题',
      cell: (row) => nameCell({ title: row.title || '—', year: row.year, meta: row.sourceUrl ?? '' }),
    },
    { title: '匹配作品', cell: (row) => escapeHtml(row.matchedIpId ?? '—') },
    { title: '导演 / 演员', cell: (row) => peopleCell(row) },
    { title: '置信度', num: true, cell: confidenceCell },
    { title: '状态', cell: (row) => escapeHtml(MATCH_LABEL[row.matchStatus] ?? row.matchStatus ?? '—') },
    { title: '操作', cell: pendingAction },
  ],
  onSelectionChange: () => syncPendingBulk(),
})

const subtitlesTable = mountTable('table-subtitles', {
  empty: '还没有字幕任务',
  selectable: true,
  columns: [
    { title: '作品', cell: (row) => escapeHtml(row.ip_id) },
    { title: '状态', cell: (row) => escapeHtml(row.state) },
    { title: '尝试', num: true, cell: (row) => `${row.attempts ?? 0}` },
    { title: '原因', cell: (row) => escapeHtml(row.error ?? '—') },
    {
      title: '操作',
      cell: (row) => {
        const retryable = row.state === 'failed' || row.state === 'no_match'
        return retryable
          ? btn({ label: '重试', attrs: `data-subtitle-retry="${escapeHtml(row.id)}"` })
          : '<span class="muted">—</span>'
      },
    },
  ],
  onSelectionChange: () => syncSubtitleBulk(),
})

/** 任务行操作：运行/排队可暂停与取消，暂停可继续，失败/中断可重试（契约三·操作列） */
function jobActionCell(job) {
  const id = escapeHtml(job.id)
  const parts = []
  if (job.state === 'running' || job.state === 'queued') {
    parts.push(btn({ label: '暂停', attrs: `data-job-action="pause" data-job-id="${id}"` }))
  }
  if (job.state === 'paused') {
    parts.push(btn({ label: '继续', attrs: `data-job-action="resume" data-job-id="${id}"` }))
  }
  if (job.state === 'failed' || job.state === 'interrupted') {
    parts.push(btn({ label: '重试', attrs: `data-job-action="retry" data-job-id="${id}"` }))
  }
  if (job.state === 'running' || job.state === 'queued' || job.state === 'paused') {
    parts.push(btn({ label: '取消', kind: 'danger', attrs: `data-job-action="cancel" data-job-id="${id}"` }))
  }
  return parts.length === 0 ? '<span class="muted">—</span>' : parts.join('')
}

const jobsTable = mountTable('table-jobs', {
  empty: '还没有抓取任务',
  selectable: true,
  columns: [
    { title: '任务', cell: (job) => escapeHtml(job.id) },
    { title: '来源', cell: (job) => escapeHtml(job.sourceId ?? '—') },
    { title: '状态', cell: jobStatusCell },
    { title: '进度', num: true, cell: (job) => `${job.doneItems ?? 0}/${job.totalItems ?? '—'}` },
    {
      title: '创建时间',
      cell: (job) => escapeHtml(job.createdAt ? new Date(job.createdAt).toLocaleString() : '—'),
    },
    { title: '操作', cell: jobActionCell },
  ],
  onSelectionChange: () => syncJobsBulk(),
})

const sourcesTable = mountTable('table-sources', {
  empty: '先添加抓取配方',
  columns: [
    {
      title: '名称 / ID',
      cell: (row) => nameCell({ title: row.name, meta: row.id }),
    },
    { title: '引擎', cell: (row) => escapeHtml(row.engine) },
    { title: '匹配', cell: (row) => escapeHtml(row.match) },
    {
      title: '状态',
      cell: (row) => (row.enabled ? badge('启用', 'green') : badge('停用')),
    },
    { title: '版本', cell: (row) => `${escapeHtml(row.form ?? 'v1')} · 修订 ${escapeHtml(row.version)}` },
    { title: '更新时间', cell: (row) => escapeHtml(row.updatedAt ?? '—') },
    {
      title: '操作',
      cell: (row) => `<a class="linkbtn" href="../recipes/index.html?id=${encodeURIComponent(row.id)}">编辑</a>`,
    },
  ],
})

const pagerJobs = mountPager('pager-jobs', {
  pageSize: PAGE_SIZE,
  onChange: (page) => {
    state.jobsPage = page
    state.loaded.clear()
    void loadJobs(true)
  },
})

const pagerPending = mountPager('pager-pending', {
  pageSize: PAGE_SIZE,
  onChange: (page) => {
    state.pendingPage = page
    state.loaded.clear()
    void loadPending(true)
  },
})

const pagerSubtitles = mountPager('pager-subtitles', {
  pageSize: PAGE_SIZE,
  onChange: (page) => {
    state.subsPage = page
    state.loaded.clear()
    void loadSubtitles(true)
  },
})

const pagerSources = mountPager('pager-sources', {
  pageSize: PAGE_SIZE,
  onChange: (page) => {
    state.sourcesPage = page
    state.loaded.clear()
    void loadSources(true)
  },
})

/** 批量按钮统一在「新建抓取」那一行：按当前 Tab 显隐，任务那条再按选中数细化 */
function syncBulkButtons() {
  for (const node of document.querySelectorAll('[data-bulk]')) {
    node.hidden = node.dataset.bulk !== state.activeTab
  }
  syncJobsBulk()
  syncPendingBulk()
  syncSubtitleBulk()
}

/** 顶部「删除选中（N）」只服务任务列表：有选中才出现 */
function syncJobsBulk() {
  const count = jobsTable.selectedKeys().length
  const button = el('bulk-action')
  button.hidden = state.activeTab !== 'jobs' || count === 0
  button.textContent = `删除选中（${count}）`
}

/** 批量确认要先匹配到作品：选中项里有低置信度就不放行，逐条确认仍可用 */
const CONFIDENCE_MIN = 0.8

function syncPendingBulk() {
  const rows = pendingTable.selectedRows()
  const picked = rows.length
  const low = rows.filter((row) => row.confidence === null || row.confidence === undefined || row.confidence < CONFIDENCE_MIN)
  const confirm = el('bulk-confirm')
  confirm.disabled = picked === 0 || low.length > 0
  confirm.title = low.length > 0 ? `有 ${low.length} 条置信度低于 80%，请先逐条看` : ''
  el('bulk-delete').disabled = picked === 0
}

/** 只有 failed / no_match 能重试或重新补；queued/running/done/skipped 选中也不该再入队 */
function retryableSubtitleRows() {
  return subtitlesTable
    .selectedRows()
    .filter((row) => row.state === 'failed' || row.state === 'no_match')
}

/** 字幕批量按钮：选中项里没有可重试行、或配额为 0 都置灰 */
function syncSubtitleBulk() {
  const picked = retryableSubtitleRows().length
  el('subtitle-bulk').disabled = picked === 0 || state.quotaEmpty
  el('subtitle-retry').disabled = picked === 0 || state.quotaEmpty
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
  jobsTable.setRows(state.jobs)
  state.jobsPage = pagerJobs.update(state.jobsPage, state.jobsTotal)
  syncJobsBulk()
  // 计数与徽标同源于 overview：复用 loadOverview（不另起查询），任务收尾后角标才会跟上
  if (force) void loadOverview()
  scheduleJobsPoll()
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
  state.pendingTotal = body.total ?? items.length
  if (items.length === 0 && state.pendingPage > 1) {
    state.pendingPage -= 1
    state.loaded.delete('pending')
    return loadPending(true)
  }
  pendingTable.setRows(items)
  state.pendingPage = pagerPending.update(state.pendingPage, state.pendingTotal)
  syncPendingBulk()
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
  subtitlesTable.setRows(items)
  state.subsPage = pagerSubtitles.update(state.subsPage, state.subsTotal)
  syncSubtitleBulk()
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
  sourcesTable.setRows(items)
  state.sourcesPage = pagerSources.update(state.sourcesPage, state.sourcesTotal)
}

function switchTab(tab) {
  state.activeTab = tab
  tabs.setValue(tab)
  for (const name of ['jobs', 'pending', 'subtitles', 'sources']) {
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
  const ids = jobsTable.selectedKeys()
  if (ids.length === 0) return
  const ok = await confirmDialog({
    title: '删除任务',
    message: `删除选中的 ${ids.length} 个任务？其未确认的结果会一并删除，已确认 / 已忽略的保留。`,
    okText: '删除',
    danger: true,
  })
  if (!ok) return
  const res = await api('/api/crawler/jobs', { method: 'DELETE', body: JSON.stringify({ ids }) })
  if (!res.ok) {
    await alertDialog({ title: '删除失败', message: '任务可能已变化，请刷新后重试。' })
    return
  }
  const body = await res.json()
  const skipped = body.skipped ?? []
  jobsTable.clearSelection()
  state.loaded.delete('jobs')
  await loadJobs(true)
  if (skipped.length > 0) {
    await alertDialog({
      title: '部分任务未删除',
      message: `有 ${skipped.length} 个任务没删：运行中或已不存在（先取消再删）。`,
    })
  }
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
  const res = await api(`/api/crawler/results/${id}`, { method: 'DELETE', body: '{}' })
  if (!res.ok) {
    await alertDialog({ title: '删除失败', message: '结果可能已确认或已不存在，请刷新后重试。' })
    return
  }
  pendingTable.unselect(id)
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
  pendingTable.unselect(id)
  state.loaded.delete('pending')
  await loadPending(true)
}

async function deleteSelectedPending() {
  const ids = pendingTable.selectedKeys()
  if (ids.length === 0) return
  const ok = await confirmDialog({
    title: '删除结果',
    message: `删除选中的 ${ids.length} 条待确认结果？删除后无法恢复（已确认合并的不会删）。`,
    okText: '删除',
    danger: true,
  })
  if (!ok) return
  const res = await api('/api/crawler/results', { method: 'DELETE', body: JSON.stringify({ ids }) })
  if (!res.ok) {
    await alertDialog({ title: '删除失败', message: '结果可能已变化，请刷新后重试。' })
    return
  }
  const body = await res.json()
  const skipped = body.skipped ?? []
  pendingTable.clearSelection()
  state.loaded.delete('pending')
  await loadPending(true)
  if (skipped.length > 0) {
    await alertDialog({ title: '部分结果未删除', message: `有 ${skipped.length} 条没删：已确认合并或已不存在。` })
  }
}

/** 批量确认要先匹配到作品：未匹配的会 422，逐条收集失败后统一提示 */
async function confirmSelectedPending() {
  const ids = pendingTable.selectedKeys()
  if (ids.length === 0) return
  let failed = 0
  for (const id of ids) {
    const res = await api(`/api/crawler/results/${id}/confirm`, { method: 'POST' })
    if (!res.ok) failed += 1
  }
  pendingTable.clearSelection()
  state.loaded.delete('pending')
  await loadPending(true)
  if (failed > 0) {
    await alertDialog({
      title: '部分结果未确认',
      message: `${failed} 条未能确认：需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。`,
    })
  }
}

// ---------- 新建抓取：选配方 → 填入口 → 干跑 → 提交 ----------

let jobDraftId = null

const jobDrawer = mountDrawer('job-drawer', { title: '新建抓取', subtitle: '选配方 → 填入口 → 干跑 → 提交' })

async function openJobDrawer() {
  if (state.sidecarDown) {
    await alertDialog({ title: '抓取服务未启动', message: '等服务恢复后再新建任务；可先点「刷新」重试。' })
    return
  }
  jobDraftId = null
  jobDrawer.open()
  setError('job-error', '')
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
    setError('job-error', '先选配方并填入口地址')
    return
  }
  setError('job-error', '')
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
    setError('job-error', '干跑通过后才能提交')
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
    setError('job-error', body.message ?? '提交失败，请重试')
    return
  }
  jobDrawer.close()
  state.loaded.delete('jobs')
  await loadOverview()
  switchTab('jobs')
}

// ---------- 行操作：任务暂停/继续/重试/取消，结果忽略，字幕重试/批量补 ----------

/** 参数一改，上一次干跑结论立即作废：清结果、禁提交，避免拿旧 draftId 提交新参数 */
function invalidateDraft(message) {
  if (jobDraftId === null) return
  jobDraftId = null
  el('job-submit').disabled = true
  el('job-result').className = 'vbox'
  el('job-result').textContent = ''
  setError('job-error', message)
}

async function actOnJob(id, action) {
  if (action === 'cancel') {
    const ok = await confirmDialog({
      title: '停止任务',
      message: '已抓到的结果会保留，未完成的页面不再继续。',
      okText: '停止',
      danger: true,
    })
    if (!ok) return
  }
  const res = await api(`/api/crawler/jobs/${encodeURIComponent(id)}/${action}`, { method: 'POST' })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    await alertDialog({ title: '操作失败', message: body.message ?? '任务状态可能已变化，请刷新后重试。' })
    return
  }
  toast(action === 'cancel' ? '任务已停止' : '任务状态已更新')
  state.loaded.delete('jobs')
  await loadJobs(true)
  void loadOverview()
}

async function rejectOneResult(id) {
  const res = await api(`/api/crawler/results/${encodeURIComponent(id)}/reject`, { method: 'POST' })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    await alertDialog({ title: '忽略失败', message: body.message ?? '结果可能已确认或已不存在。' })
    return
  }
  pendingTable.unselect(id)
  state.loaded.delete('pending')
  await loadPending(true)
}

async function retrySubtitle(id) {
  if (state.quotaEmpty) {
    toast('配额已用完，等重置后再试', 'warn')
    return
  }
  const res = await api(`/api/crawler/subtitle-jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    await alertDialog({ title: '重试失败', message: body.message ?? '任务状态不符或配额不足。' })
    return
  }
  toast('已重新排队')
  state.loaded.delete('subtitles')
  await loadSubtitles(true)
  void loadOverview()
}

async function bulkRetrySubtitles() {
  const ids = retryableSubtitleRows().map((row) => row.id)
  if (ids.length === 0) {
    toast('选中的任务都不在可重试状态', 'warn')
    return
  }
  let failed = 0
  for (const id of ids) {
    const res = await api(`/api/crawler/subtitle-jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' })
    if (!res.ok) failed += 1
  }
  subtitlesTable.clearSelection()
  state.loaded.delete('subtitles')
  await loadSubtitles(true)
  void loadOverview()
  if (failed > 0) {
    await alertDialog({ title: '部分任务未重试', message: `${failed} 条状态不符或配额不足，已跳过。` })
  } else {
    toast('已重新排队')
  }
}

/** 批量补：只取可重试行的 ip_id，去重后入队；提示按后端 created/skipped 生成 */
async function bulkAddSubtitles() {
  const ipIds = [...new Set(retryableSubtitleRows().map((row) => row.ip_id).filter(Boolean))]
  if (ipIds.length === 0) {
    toast('选中的任务都不需要补字幕', 'warn')
    return
  }
  const res = await api('/api/crawler/subtitle-jobs', { method: 'POST', body: JSON.stringify({ ipIds }) })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    await alertDialog({ title: '批量补字幕失败', message: body.message ?? '请检查配额与 token 后重试。' })
    return
  }
  const body = await res.json().catch(() => ({}))
  const created = Number(body.created ?? 0)
  const skipped = Number(body.skipped ?? 0)
  subtitlesTable.clearSelection()
  state.loaded.delete('subtitles')
  await loadSubtitles(true)
  void loadOverview()
  if (created === 0) toast(`没有新增任务：${skipped} 个作品被跳过（已有字幕或在途）`, 'warn')
  else if (skipped > 0) toast(`已排队 ${created} 个，跳过 ${skipped} 个`)
  else toast(`已为 ${created} 个作品排队补字幕`)
}

/** 设置页尚未实装：先在原位填 token，存进主进程 safeStorage，再重拉 overview 看禁用态 */
async function configureToken() {
  const token = await promptDialog({
    title: '配置字幕 token',
    message: '设置页还没实装，这里先把 token 存进本机（safeStorage）。',
    placeholder: 'assrt token',
    type: 'password',
    okText: '保存',
  })
  if (token === null || token === '') return
  const saved = window.keeper?.crawler?.saveToken ? await window.keeper.crawler.saveToken(token) : false
  if (!saved) {
    const res = await api('/api/crawler/subtitle-token', { method: 'POST', body: JSON.stringify({ token }) })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      await alertDialog({ title: '保存失败', message: body.message ?? 'token 没有保存，请稍后重试。' })
      return
    }
  }
  toast('token 已保存')
  await loadOverview()
  if (state.activeTab === 'subtitles') void loadSubtitles(true)
}

function bind() {
  el('new-job').addEventListener('click', () => void openJobDrawer())
  el('job-cancel').addEventListener('click', () => jobDrawer.close())
  el('job-dry').addEventListener('click', () => void dryRunJob())
  el('job-submit').addEventListener('click', () => void submitJob())
  el('refresh').addEventListener('click', () => {
    state.loaded.clear()
    void loadOverview().then(() => switchTab(state.activeTab))
  })
  el('jobs-retry').addEventListener('click', () => {
    // 服务恢复后要连列表一起重拉，只刷 overview 会留下错误条与空表
    state.loaded.clear()
    void loadOverview().then(() => switchTab(state.activeTab))
  })
  el('go-settings').addEventListener('click', () => void configureToken())
  el('skip-subtitles').addEventListener('click', () => switchTab('jobs'))

  // 批量按钮：任务那条在标题条，待确认的两个在标题条按选中数置灰
  el('bulk-action').addEventListener('click', () => void deleteSelectedJobs())
  el('bulk-confirm').addEventListener('click', () => void confirmSelectedPending())
  el('bulk-delete').addEventListener('click', () => void deleteSelectedPending())
  el('subtitle-bulk').addEventListener('click', () => void bulkAddSubtitles())
  el('subtitle-retry').addEventListener('click', () => void bulkRetrySubtitles())

  // 改参数即作废干跑结论：入口输入、配方切换都要重新干跑
  el('job-url').addEventListener('input', () => invalidateDraft('入口已改，需重新干跑'))
  el('job-source').addEventListener('change', () => invalidateDraft('配方已改，需重新干跑'))

  // 行内操作走事件委托：确认 / 忽略 / 删除由表格组件回传的行 id 决定
  el('table-pending').addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const deleteId = target.dataset.deleteResult
    if (deleteId !== undefined) {
      void deleteOneResult(deleteId)
      return
    }
    const rejectId = target.dataset.reject
    if (rejectId !== undefined) {
      void rejectOneResult(rejectId)
      return
    }
    const confirmId = target.dataset.confirm
    if (confirmId !== undefined) void confirmOneResult(confirmId)
  })

  el('table-jobs').addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const action = target.dataset.jobAction
    const id = target.dataset.jobId
    if (action !== undefined && id !== undefined) void actOnJob(id, action)
  })

  el('table-subtitles').addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const id = target.dataset.subtitleRetry
    if (id !== undefined) void retrySubtitle(id)
  })
}

bind()
void loadOverview().then(() => switchTab(state.activeTab))
