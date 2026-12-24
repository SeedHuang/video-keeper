const BASE = 'http://127.0.0.1:7311'
const token = localStorage.getItem('keeper.token') ?? ''

const state = {
  activeTab: 'jobs',
  overview: null,
  sidecarDown: false,
  tokenMissing: true,
  loaded: new Set(),
  jobs: [],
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
    el('jobs-error').classList.add('on')
    return
  }
  el('jobs-error').classList.remove('on')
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

async function loadJobs() {
  if (state.sidecarDown) return
  if (state.loaded.has('jobs')) return
  state.loaded.add('jobs')
  const res = await api('/api/crawler/jobs')
  const body = res.ok ? await res.json() : { items: [] }
  state.jobs = body.items ?? []
  el('jobs-skeleton').hidden = true
  el('jobs-empty').hidden = state.jobs.length > 0
  renderJobs()
}

function renderJobs() {
  el('jobs-body').innerHTML = state.jobs
    .map((job) => {
      const paused = job.state === 'failed' && job.error ? `<span class="muted">已自动暂停：连续失败 5 次</span>` : ''
      return `<tr data-job="${job.id}"><td>${job.id}</td><td>${job.source_id}</td><td>${job.state} ${paused}</td><td>${job.done_items ?? 0}/${job.total_items ?? '—'}</td><td>${job.finished_at ?? '—'}</td></tr>`
    })
    .join('')
}

async function loadPending() {
  if (state.sidecarDown) return
  if (state.loaded.has('pending')) return
  state.loaded.add('pending')
  const res = await api('/api/crawler/results?status=pending')
  const body = res.ok ? await res.json() : { items: [] }
  const items = body.items ?? []
  el('pending-empty').hidden = items.length > 0
  el('pending-body').innerHTML = items
    .map(
      (row) =>
        `<tr data-result="${row.id}"><td>${row.title ?? '—'}</td><td>${row.year ?? '—'}</td><td>${Math.round((row.confidence ?? 0) * 100)}%</td><td><button class="ghost" data-confirm="${row.id}">确认</button></td></tr>`,
    )
    .join('')
}

async function loadSubtitles() {
  // token 缺失时整块禁用：零请求，只留「去设置」「暂不补字幕」
  if (state.tokenMissing) return
  if (state.sidecarDown) return
  if (state.loaded.has('subtitles')) return
  state.loaded.add('subtitles')
  const res = await api('/api/crawler/subtitle-jobs')
  const body = res.ok ? await res.json() : { items: [], quota: null }
  renderQuota(body.quota)
  const items = body.items ?? []
  el('subtitle-empty').hidden = items.length > 0
  el('subtitle-body').innerHTML = items
    .map(
      (row) =>
        `<tr data-subtitle="${row.id}"><td>${row.ip_id}</td><td>${row.state}</td><td>${row.attempts ?? 0}</td><td>${row.error ?? ''}</td></tr>`,
    )
    .join('')
}

async function loadSources() {
  if (state.sidecarDown) return
  if (state.loaded.has('sources')) return
  state.loaded.add('sources')
  const res = await api('/api/crawler/sources')
  const body = res.ok ? await res.json() : { items: [] }
  const items = body.items ?? []
  el('sources-empty').hidden = items.length > 0
  el('sources-body').innerHTML = items
    .map(
      (row) =>
        `<tr data-source="${row.id}"><td>${row.name}<br /><span class="muted">${row.id}</span></td><td>${row.engine}</td><td>${row.match}</td><td>${row.enabled ? '启用' : '停用'}</td><td>${row.version}</td><td>${row.updatedAt ?? '—'}</td><td><a href="../recipes/index.html?id=${row.id}">编辑</a></td></tr>`,
    )
    .join('')
}

function switchTab(tab) {
  state.activeTab = tab
  for (const name of ['jobs', 'pending', 'subtitles', 'sources']) {
    el(`tab-${name}`).classList.toggle('active', name === tab)
    el(`panel-${name}`).hidden = name !== tab
  }
  renderQuota(state.overview?.quota ?? null)
  if (tab === 'jobs') void loadJobs()
  if (tab === 'pending') void loadPending()
  if (tab === 'subtitles') void loadSubtitles()
  if (tab === 'sources') void loadSources()
}

function bind() {
  for (const name of ['jobs', 'pending', 'subtitles', 'sources']) {
    el(`tab-${name}`).addEventListener('click', () => switchTab(name))
  }
  el('jobs-retry').addEventListener('click', () => {
    state.loaded.clear()
    void loadOverview()
  })
  el('drawer-close').addEventListener('click', () => el('drawer').classList.remove('on'))
  el('go-settings').addEventListener('click', () => {
    location.href = '../login/index.html'
  })
  el('skip-subtitles').addEventListener('click', () => switchTab('jobs'))
}

bind()
void loadOverview().then(() => switchTab('jobs'))
