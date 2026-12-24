import { api, el, escapeHtml } from '../../ui/ui.js'

const state = {
  activeTab: 'jobs',
  overview: null,
  sidecarDown: false,
  tokenMissing: true,
  loaded: new Set(),
  jobs: [],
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

async function loadJobs(force = false) {
  if (state.sidecarDown) return
  if (!force && state.loaded.has('jobs')) return
  state.loaded.add('jobs')
  const res = await api('/api/crawler/jobs')
  const body = res.ok ? await res.json() : { items: [] }
  state.jobs = body.items ?? []
  el('jobs-skeleton').hidden = true
  el('jobs-empty').hidden = state.jobs.length > 0
  renderJobs()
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
      return `<tr data-job="${escapeHtml(job.id)}"><td>${escapeHtml(job.id)}</td><td>${escapeHtml(job.source_id)}</td><td>${escapeHtml(job.state)} ${paused}</td><td class="num">${job.done_items ?? 0}/${job.total_items ?? '—'}</td><td>${escapeHtml(finished)}</td></tr>`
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
  const res = await api('/api/crawler/results?status=pending')
  const body = res.ok ? await res.json() : { items: [] }
  const items = body.items ?? []
  el('pending-empty').hidden = items.length > 0
  el('pending-body').innerHTML = items
    .map((row) => {
      // 失败占位行没有可确认的内容：只透出失败码，不给确认按钮
      const action = row.failed
        ? `<span class="muted">抓取失败：${escapeHtml(row.error ?? '')}</span>`
        : `<button class="btn sm ghost" data-confirm="${escapeHtml(row.id)}">确认</button>`
      // 置信度还没算（null）时给 —，不显示 0%：0% 会被误读成「匹配过但完全不像」
      const confidence = row.confidence === null || row.confidence === undefined ? '—' : `${Math.round(row.confidence * 100)}%`
      return `<tr data-result="${escapeHtml(row.id)}"><td>${escapeHtml(row.title || '—')}</td><td>${escapeHtml(row.year ?? '—')}</td><td>${escapeHtml(peopleCell(row))}</td><td class="num">${confidence}</td><td>${action}</td></tr>`
    })
    .join('')
  void loadOverview()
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
        `<tr data-subtitle="${escapeHtml(row.id)}"><td>${escapeHtml(row.ip_id)}</td><td>${escapeHtml(row.state)}</td><td class="num">${row.attempts ?? 0}</td><td>${escapeHtml(row.error ?? '')}</td></tr>`,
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
        `<tr data-source="${escapeHtml(row.id)}"><td><div class="name">${escapeHtml(row.name)}</div><div class="meta">${escapeHtml(row.id)}</div></td><td>${escapeHtml(row.engine)}</td><td>${escapeHtml(row.match)}</td><td>${row.enabled ? '<span class="badge green">启用</span>' : '<span class="badge">停用</span>'}</td><td>v${escapeHtml(row.version)}</td><td>${escapeHtml(row.updatedAt ?? '—')}</td><td><a class="linkbtn" href="../recipes/index.html?id=${encodeURIComponent(row.id)}">编辑</a></td></tr>`,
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
  if (tab === 'jobs') void loadJobs(true)
  if (tab === 'pending') void loadPending(true)
  if (tab === 'subtitles') void loadSubtitles()
  if (tab === 'sources') void loadSources()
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
}

bind()
void loadOverview().then(() => switchTab('jobs'))
