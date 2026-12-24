// src/pages/crawler/index.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from '@umijs/max'
import { api } from '@/services/api'
import { usePolling } from '@/hooks/usePolling'
import type { KeeperBridge } from '@/types/keeper'

const TABS = ['jobs', 'pending', 'subtitles', 'sources'] as const
export type CrawlerTab = (typeof TABS)[number]

const TAB_LABEL: Record<CrawlerTab, string> = {
  jobs: '任务',
  pending: '待确认',
  subtitles: '字幕',
  sources: '配方库',
}

/** 旧页 `crawler.js:38-41`：合法值原样，其余（含 null / 空串 / 非法）一律落任务 Tab */
export function resolveCrawlerTab(raw: string | null): CrawlerTab {
  return (TABS as readonly string[]).includes(raw ?? '') ? (raw as CrawlerTab) : 'jobs'
}

type Row = Record<string, unknown>

const PAGE_SIZE = 20
const CONFIDENCE_MIN = 0.8
const RETRYABLE = new Set(['failed', 'no_match'])
const MATCH_LABEL: Record<string, string> = { pending: '待确认', matched: '已匹配', confirmed: '已确认', rejected: '已忽略' }
const JOB_ACTIVE = new Set(['running', 'queued', 'paused', 'failed', 'interrupted'])

interface Quota {
  remaining?: number
  limitPerMin?: number
  resetAt?: number
}

interface CrawlerOverview {
  sidecar?: string
  jobs?: { running?: number; queued?: number; failed?: number }
  pendingResults?: number
  sources?: number
  subtitleJobs?: number
  quota?: Quota | null
}

interface SecretsStatus {
  configured?: boolean
}

interface NoticeOpts {
  title: string
  message: string
  okText?: string
  danger?: boolean
}

interface PromptOpts {
  title: string
  message: string
  placeholder?: string
  okText?: string
}

interface ToastState {
  text: string
  kind: 'ok' | 'warn' | 'error'
}

type ModalState =
  | { kind: 'confirm'; title: string; message: string; okText: string; danger: boolean; resolve: (ok: boolean) => void }
  | { kind: 'alert'; title: string; message: string; okText: string; resolve: () => void }
  | {
      kind: 'prompt'
      title: string
      message: string
      placeholder: string
      okText: string
      value: string
      resolve: (value: string | null) => void
    }

type DryResult =
  | null
  | { state: 'running' }
  | { state: 'ok'; title: string; samples: Row[] }
  | { state: 'bad'; title: string; lines: string[]; list: boolean }

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return fallback
  return String(value)
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asRow(value: unknown): Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

function NameCell({ title, year, meta = '' }: { title: string; year?: unknown; meta?: string }) {
  const yearText = year === null || year === undefined || year === '' ? '' : String(year)
  return (
    <>
      <div className="name">
        {title}
        {yearText !== '' ? <span className="year">{yearText}</span> : null}
      </div>
      {meta !== '' ? <div className="meta">{meta}</div> : null}
    </>
  )
}

/** 待确认行把导演与演员拼成一格：导演：…；演员：…，两段都空时给 — */
function peopleCell(row: Row): string {
  const directors = (Array.isArray(row.directors) ? row.directors : [])
    .map((entry) => asString(asRow(entry).name))
    .filter((name) => name !== '')
  const cast = (Array.isArray(row.cast) ? row.cast : [])
    .map((entry) => {
      const item = asRow(entry)
      const actor = asString(item.actor)
      const character = asString(item.character)
      return character !== '' ? `${actor} · ${character}` : actor
    })
    .filter((name) => name !== '')
  const parts: string[] = []
  if (directors.length > 0) parts.push(`导演：${directors.join('、')}`)
  if (cast.length > 0) parts.push(`演员：${cast.join('、')}`)
  return parts.length === 0 ? '—' : parts.join('；')
}

function confidenceCell(row: Row): string {
  const value = row.confidence
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return `${Math.round(value * 100)}%`
}

function Pager({
  testid,
  page,
  total,
  pageSize,
  onChange,
}: {
  testid: string
  page: number
  total: number
  pageSize: number
  onChange: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div className="pager" data-testid={testid} hidden={total <= pageSize}>
      <button type="button" className="btn sm ghost" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        上一页
      </button>
      <span className="pager-info">
        第 {page} / {pages} 页 · 共 {total} 条
      </span>
      <button type="button" className="btn sm ghost" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        下一页
      </button>
    </div>
  )
}

export default function Crawler() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = resolveCrawlerTab(searchParams.get('tab'))

  const aliveRef = useRef(true)
  const overviewSeq = useRef(0)
  const sidecarDownRef = useRef(false)
  const tokenMissingRef = useRef<boolean | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [overview, setOverview] = useState<CrawlerOverview | null>(null)
  const [sidecarDown, setSidecarDown] = useState(false)
  const [tokenMissing, setTokenMissing] = useState<boolean | null>(null)
  const [quota, setQuota] = useState<Quota | null>(null)

  const [jobs, setJobs] = useState<Row[]>([])
  const [jobsTotal, setJobsTotal] = useState(0)
  const [jobsPage, setJobsPage] = useState(1)
  const [jobsLoaded, setJobsLoaded] = useState(false)
  const [jobsFailed, setJobsFailed] = useState(false)
  const [jobsSelected, setJobsSelected] = useState<string[]>([])

  const [pending, setPending] = useState<Row[]>([])
  const [pendingTotal, setPendingTotal] = useState(0)
  const [pendingPage, setPendingPage] = useState(1)
  const [pendingLoaded, setPendingLoaded] = useState(false)
  const [pendingSelected, setPendingSelected] = useState<string[]>([])

  const [subs, setSubs] = useState<Row[]>([])
  const [subsTotal, setSubsTotal] = useState(0)
  const [subsPage, setSubsPage] = useState(1)
  const [subsLoaded, setSubsLoaded] = useState(false)
  const [subsSelected, setSubsSelected] = useState<string[]>([])

  const [sourcesAll, setSourcesAll] = useState<Row[]>([])
  const [sourcesTotal, setSourcesTotal] = useState(0)
  const [sourcesPage, setSourcesPage] = useState(1)
  const [sourcesLoaded, setSourcesLoaded] = useState(false)

  const [toast, setToast] = useState<ToastState | null>(null)
  const [modal, setModal] = useState<ModalState | null>(null)

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerSources, setDrawerSources] = useState<Row[]>([])
  const [jobSource, setJobSource] = useState('')
  const [jobUrl, setJobUrl] = useState('')
  const [jobDraftId, setJobDraftId] = useState<string | null>(null)
  const [jobResult, setJobResult] = useState<DryResult>(null)
  const [jobError, setJobError] = useState('')

  // 闭包里读最新值用（延时/异步回调不重读渲染期闭包）
  tokenMissingRef.current = tokenMissing

  const showToast = useCallback((text: string, kind: ToastState['kind'] = 'ok') => {
    setToast({ text, kind })
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 2600)
  }, [])

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current)
    },
    [],
  )

  async function loadOverview(): Promise<{ ok: boolean; tokenMissing: boolean }> {
    const seq = ++overviewSeq.current
    let ov: CrawlerOverview | null = null
    try {
      const res = await api('/api/crawler/overview')
      if (res.ok && res.status !== 503) {
        const body = await res.json().catch(() => null)
        ov = body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as CrawlerOverview) : null
      }
    } catch {
      ov = null
    }
    if (!aliveRef.current || seq !== overviewSeq.current) return { ok: false, tokenMissing: true }
    setOverview(ov)
    setSidecarDown(ov === null)
    sidecarDownRef.current = ov === null
    if (ov === null) return { ok: false, tokenMissing: true }
    setQuota(ov.quota ?? null)
    let secret: SecretsStatus | null = null
    try {
      const res = await api('/api/crawler/secrets-status')
      if (res.ok) {
        const body = await res.json().catch(() => null)
        secret = body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as SecretsStatus) : null
      }
    } catch {
      secret = null
    }
    if (!aliveRef.current || seq !== overviewSeq.current) return { ok: false, tokenMissing: true }
    const missing = secret === null || secret.configured !== true
    tokenMissingRef.current = missing
    setTokenMissing(missing)
    return { ok: true, tokenMissing: missing }
  }

  async function loadJobs(force = false, pageOverride?: number): Promise<void> {
    if (sidecarDownRef.current) return
    const page = pageOverride ?? jobsPage
    try {
      const res = await api(`/api/crawler/jobs?page=${page}&pageSize=${PAGE_SIZE}`)
      if (!aliveRef.current) return
      if (!res.ok) {
        setJobs([])
        setJobsTotal(0)
        setJobsSelected([])
        setJobsLoaded(true)
        setJobsFailed(true)
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      const items = Array.isArray(body.items) ? (body.items as Row[]) : []
      if (items.length === 0 && page > 1) {
        setJobsPage(page - 1)
        void loadJobs(force, page - 1)
        return
      }
      setJobs(items)
      setJobsTotal(asNumber(body.total, items.length))
      setJobsPage(page)
      setJobsLoaded(true)
      setJobsFailed(false)
      setJobsSelected((prev) => prev.filter((id) => items.some((row) => asString(row.id) === id)))
      if (force) void loadOverview()
    } catch {
      if (!aliveRef.current) return
      setJobs([])
      setJobsTotal(0)
      setJobsSelected([])
      setJobsLoaded(true)
      setJobsFailed(true)
    }
  }

  async function loadPending(pageOverride?: number): Promise<void> {
    if (sidecarDownRef.current) return
    const page = pageOverride ?? pendingPage
    try {
      const res = await api(`/api/crawler/results?status=pending&page=${page}`)
      if (!aliveRef.current) return
      const body = res.ok ? asRow(await res.json().catch(() => ({}))) : {}
      if (!aliveRef.current) return
      const items = Array.isArray(body.items) ? (body.items as Row[]) : []
      if (items.length === 0 && page > 1) {
        setPendingPage(page - 1)
        void loadPending(page - 1)
        return
      }
      setPending(items)
      setPendingTotal(asNumber(body.total, items.length))
      setPendingPage(page)
      setPendingLoaded(true)
      setPendingSelected((prev) => prev.filter((id) => items.some((row) => asString(row.id) === id)))
      void loadOverview()
    } catch {
      if (!aliveRef.current) return
      setPending([])
      setPendingTotal(0)
      setPendingSelected([])
      setPendingLoaded(true)
    }
  }

  async function loadSubtitles(pageOverride?: number): Promise<void> {
    if (sidecarDownRef.current) return
    const page = pageOverride ?? subsPage
    try {
      const res = await api(`/api/crawler/subtitle-jobs?page=${page}&pageSize=${PAGE_SIZE}`)
      if (!aliveRef.current) return
      const body = res.ok ? asRow(await res.json().catch(() => ({}))) : {}
      if (!aliveRef.current) return
      setQuota(typeof body.quota === 'object' && body.quota !== null ? (body.quota as Quota) : null)
      const items = Array.isArray(body.items) ? (body.items as Row[]) : []
      if (items.length === 0 && page > 1) {
        setSubsPage(page - 1)
        void loadSubtitles(page - 1)
        return
      }
      setSubs(items)
      setSubsTotal(asNumber(body.total, items.length))
      setSubsPage(page)
      setSubsLoaded(true)
      setSubsSelected((prev) => prev.filter((id) => items.some((row) => asString(row.id) === id)))
    } catch {
      if (!aliveRef.current) return
      setSubs([])
      setSubsTotal(0)
      setSubsSelected([])
      setSubsLoaded(true)
    }
  }

  async function loadSources(pageOverride?: number): Promise<void> {
    if (sidecarDownRef.current) return
    const page = pageOverride ?? sourcesPage
    try {
      const res = await api('/api/crawler/sources')
      if (!aliveRef.current) return
      let items: Row[] = []
      if (res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        if (!aliveRef.current) return
        items = Array.isArray(body.items) ? (body.items as Row[]) : []
      }
      const nextPage = items.length === 0 && page > 1 ? 1 : page
      setSourcesAll(items)
      setSourcesTotal(items.length)
      setSourcesPage(nextPage)
      setSourcesLoaded(true)
    } catch {
      if (!aliveRef.current) return
      setSourcesAll([])
      setSourcesTotal(0)
      setSourcesPage(1)
      setSourcesLoaded(true)
    }
  }

  useEffect(() => {
    aliveRef.current = true
    void loadOverview()
    return () => {
      aliveRef.current = false
    }
  }, [])

  useEffect(() => {
    if (tab === 'jobs') void loadJobs(true)
    else if (tab === 'pending') void loadPending()
    else if (tab === 'sources') void loadSources()
  }, [tab])

  useEffect(() => {
    if (tab === 'subtitles' && tokenMissing === false && !sidecarDown) void loadSubtitles()
  }, [tab, tokenMissing, sidecarDown])

  usePolling(() => loadJobs(true), 2000, tab === 'jobs')

  async function refreshAll(): Promise<void> {
    const res = await loadOverview()
    if (!aliveRef.current) return
    if (tab === 'jobs') void loadJobs(true)
    else if (tab === 'pending') void loadPending()
    else if (tab === 'sources') void loadSources()
    else if (res.ok && !res.tokenMissing) void loadSubtitles()
  }

  function switchTab(next: CrawlerTab): void {
    if (next === tab) {
      if (next === 'jobs') void loadJobs(true)
      else if (next === 'pending') void loadPending()
      else if (next === 'subtitles') {
        if (tokenMissingRef.current === false) void loadSubtitles()
      } else void loadSources()
      return
    }
    setSearchParams({ tab: next }, { replace: true })
  }

  // ---------- 弹窗（替代旧页 ui.js 的 confirmDialog / alertDialog / promptDialog） ----------

  function confirmDialog(opts: NoticeOpts): Promise<boolean> {
    return new Promise((resolve) => {
      setModal({
        kind: 'confirm',
        title: opts.title,
        message: opts.message,
        okText: opts.okText ?? '确定',
        danger: opts.danger === true,
        resolve,
      })
    })
  }

  function alertDialog(title: string, message: string): Promise<void> {
    return new Promise((resolve) => {
      setModal({ kind: 'alert', title, message, okText: '知道了', resolve })
    })
  }

  function promptDialog(opts: PromptOpts): Promise<string | null> {
    return new Promise((resolve) => {
      setModal({
        kind: 'prompt',
        title: opts.title,
        message: opts.message,
        placeholder: opts.placeholder ?? '',
        okText: opts.okText ?? '确定',
        value: '',
        resolve,
      })
    })
  }

  function cancelModal(): void {
    if (modal === null) return
    if (modal.kind === 'confirm') modal.resolve(false)
    else if (modal.kind === 'prompt') modal.resolve(null)
    else modal.resolve()
    setModal(null)
  }

  function submitModal(): void {
    if (modal === null) return
    if (modal.kind === 'confirm') modal.resolve(true)
    else if (modal.kind === 'prompt') modal.resolve(modal.value.trim())
    else modal.resolve()
    setModal(null)
  }

  // ---------- 选中状态 ----------

  function toggleJobs(id: string): void {
    setJobsSelected((prev) => (prev.includes(id) ? prev.filter((key) => key !== id) : [...prev, id]))
  }

  function togglePending(id: string): void {
    setPendingSelected((prev) => (prev.includes(id) ? prev.filter((key) => key !== id) : [...prev, id]))
  }

  function toggleSubs(id: string): void {
    setSubsSelected((prev) => (prev.includes(id) ? prev.filter((key) => key !== id) : [...prev, id]))
  }

  function unselectPending(id: string): void {
    setPendingSelected((prev) => prev.filter((key) => key !== id))
  }

  const jobsAllSelected = jobs.length > 0 && jobs.every((row) => jobsSelected.includes(asString(row.id)))
  const pendingAllSelected = pending.length > 0 && pending.every((row) => pendingSelected.includes(asString(row.id)))
  const subsAllSelected = subs.length > 0 && subs.every((row) => subsSelected.includes(asString(row.id)))

  function toggleJobsAll(): void {
    setJobsSelected(jobsAllSelected ? [] : jobs.map((row) => asString(row.id)).filter((id) => id !== ''))
  }

  function togglePendingAll(): void {
    setPendingSelected(pendingAllSelected ? [] : pending.map((row) => asString(row.id)).filter((id) => id !== ''))
  }

  function toggleSubsAll(): void {
    setSubsSelected(subsAllSelected ? [] : subs.map((row) => asString(row.id)).filter((id) => id !== ''))
  }

  const jobsSelectedRows = jobs.filter((row) => jobsSelected.includes(asString(row.id)))
  const pendingSelectedRows = pending.filter((row) => pendingSelected.includes(asString(row.id)))
  const pendingLow = pendingSelectedRows.filter((row) => {
    const value = row.confidence
    return typeof value !== 'number' || !Number.isFinite(value) || value < CONFIDENCE_MIN
  })
  const retryableSubsSelected = subs.filter(
    (row) => subsSelected.includes(asString(row.id)) && RETRYABLE.has(asString(row.state)),
  )

  const quotaEmpty = quota !== null && quota.remaining === 0
  const subtitleBulkDisabled = retryableSubsSelected.length === 0 || quotaEmpty
  const blocked = tokenMissing === true
  const jobsErrorVisible = sidecarDown || jobsFailed

  function countText(key: CrawlerTab): string {
    if (sidecarDown || overview === null) return '—'
    if (key === 'jobs') return String(overview.jobs?.running ?? 0)
    if (key === 'pending') return String(overview.pendingResults ?? 0)
    if (key === 'subtitles') return String(overview.subtitleJobs ?? 0)
    return String(overview.sources ?? 0)
  }

  const showQuota = tab === 'subtitles' && quota !== null
  const quotaRemainingText = quota === null ? '—' : String(quota.remaining ?? '—')
  const quotaLimitText = quota === null ? '—' : String(quota.limitPerMin ?? '—')
  let quotaText = ''
  if (quota !== null) {
    const left = Math.max(0, (quota.resetAt ?? Date.now()) - Date.now())
    const mm = String(Math.floor(left / 60000)).padStart(2, '0')
    const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0')
    quotaText =
      quota.remaining === 0
        ? `剩余 0 / ${quota.limitPerMin ?? '—'} 次/分钟 · ${mm}:${ss} 后重置 · 配额已用完，稍后重试`
        : `剩余 ${quota.remaining ?? '—'} / ${quota.limitPerMin ?? '—'} 次/分钟 · ${mm}:${ss} 后重置`
  }

  // ---------- 任务行操作 / 批量 ----------

  async function actOnJob(id: string, action: 'pause' | 'resume' | 'retry' | 'cancel'): Promise<void> {
    if (action === 'cancel') {
      const ok = await confirmDialog({
        title: '停止任务',
        message: '已抓到的结果会保留，未完成的页面不再继续。',
        okText: '停止',
        danger: true,
      })
      if (!ok) return
    }
    try {
      const res = await api(`/api/crawler/jobs/${encodeURIComponent(id)}/${action}`, { method: 'POST' })
      if (!aliveRef.current) return
      if (!res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        await alertDialog('操作失败', asString(body.message) || '任务状态可能已变化，请刷新后重试。')
        return
      }
      showToast(action === 'cancel' ? '任务已停止' : '任务状态已更新')
      void loadJobs(true)
      void loadOverview()
    } catch {
      if (aliveRef.current) await alertDialog('操作失败', '任务状态可能已变化，请刷新后重试。')
    }
  }

  async function deleteSelectedJobs(): Promise<void> {
    const ids = jobsSelectedRows.map((row) => asString(row.id)).filter((id) => id !== '')
    if (ids.length === 0) return
    const ok = await confirmDialog({
      title: '删除任务',
      message: `删除选中的 ${ids.length} 个任务？其未确认的结果会一并删除，已确认 / 已忽略的保留。`,
      okText: '删除',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api('/api/crawler/jobs', { method: 'DELETE', body: JSON.stringify({ ids }) })
      if (!aliveRef.current) return
      if (!res.ok) {
        await alertDialog('删除失败', '任务可能已变化，请刷新后重试。')
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      const skipped = Array.isArray(body.skipped) ? body.skipped : []
      setJobsSelected([])
      await loadJobs(true)
      if (skipped.length > 0) {
        await alertDialog('部分任务未删除', `有 ${skipped.length} 个任务没删：运行中或已不存在（先取消再删）。`)
      }
    } catch {
      if (aliveRef.current) await alertDialog('删除失败', '任务可能已变化，请刷新后重试。')
    }
  }

  // ---------- 待确认行操作 / 批量 ----------

  async function confirmOneResult(id: string): Promise<void> {
    try {
      const res = await api(`/api/crawler/results/${encodeURIComponent(id)}/confirm`, { method: 'POST' })
      if (!aliveRef.current) return
      if (!res.ok) {
        await alertDialog('无法确认', '需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。')
        return
      }
      unselectPending(id)
      await loadPending()
    } catch {
      if (aliveRef.current) {
        await alertDialog('无法确认', '需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。')
      }
    }
  }

  async function rejectOneResult(id: string): Promise<void> {
    try {
      const res = await api(`/api/crawler/results/${encodeURIComponent(id)}/reject`, { method: 'POST' })
      if (!aliveRef.current) return
      if (!res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        await alertDialog('忽略失败', asString(body.message) || '结果可能已确认或已不存在。')
        return
      }
      unselectPending(id)
      await loadPending()
    } catch {
      if (aliveRef.current) await alertDialog('忽略失败', '结果可能已确认或已不存在。')
    }
  }

  async function deleteOneResult(id: string): Promise<void> {
    const ok = await confirmDialog({
      title: '删除结果',
      message: '删除这条待确认结果？删除后无法恢复。',
      okText: '删除',
      danger: true,
    })
    if (!ok) return
    try {
      // fastify 对带 content-type: json 的空体直接 400，DELETE 也要带一个空对象体
      const res = await api(`/api/crawler/results/${encodeURIComponent(id)}`, { method: 'DELETE', body: '{}' })
      if (!aliveRef.current) return
      if (!res.ok) {
        await alertDialog('删除失败', '结果可能已确认或已不存在，请刷新后重试。')
        return
      }
      unselectPending(id)
      await loadPending()
    } catch {
      if (aliveRef.current) await alertDialog('删除失败', '结果可能已确认或已不存在，请刷新后重试。')
    }
  }

  async function confirmSelectedPending(): Promise<void> {
    const ids = pendingSelectedRows.map((row) => asString(row.id)).filter((id) => id !== '')
    if (ids.length === 0) return
    let failed = 0
    for (const id of ids) {
      try {
        const res = await api(`/api/crawler/results/${encodeURIComponent(id)}/confirm`, { method: 'POST' })
        if (!res.ok) failed += 1
      } catch {
        failed += 1
      }
    }
    if (!aliveRef.current) return
    setPendingSelected([])
    await loadPending()
    if (failed > 0) {
      await alertDialog(
        '部分结果未确认',
        `${failed} 条未能确认：需要先匹配到作品（置信度不足或资源库里没有对得上的条目）。`,
      )
    }
  }

  async function deleteSelectedPending(): Promise<void> {
    const ids = pendingSelectedRows.map((row) => asString(row.id)).filter((id) => id !== '')
    if (ids.length === 0) return
    const ok = await confirmDialog({
      title: '删除结果',
      message: `删除选中的 ${ids.length} 条待确认结果？删除后无法恢复（已确认合并的不会删）。`,
      okText: '删除',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api('/api/crawler/results', { method: 'DELETE', body: JSON.stringify({ ids }) })
      if (!aliveRef.current) return
      if (!res.ok) {
        await alertDialog('删除失败', '结果可能已变化，请刷新后重试。')
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      const skipped = Array.isArray(body.skipped) ? body.skipped : []
      setPendingSelected([])
      await loadPending()
      if (skipped.length > 0) {
        await alertDialog('部分结果未删除', `有 ${skipped.length} 条没删：已确认合并或已不存在。`)
      }
    } catch {
      if (aliveRef.current) await alertDialog('删除失败', '结果可能已变化，请刷新后重试。')
    }
  }

  // ---------- 字幕行操作 / 批量 ----------

  async function retrySubtitle(id: string): Promise<void> {
    if (quotaEmpty) {
      showToast('配额已用完，等重置后再试', 'warn')
      return
    }
    try {
      const res = await api(`/api/crawler/subtitle-jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' })
      if (!aliveRef.current) return
      if (!res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        await alertDialog('重试失败', asString(body.message) || '任务状态不符或配额不足。')
        return
      }
      showToast('已重新排队')
      await loadSubtitles()
      void loadOverview()
    } catch {
      if (aliveRef.current) await alertDialog('重试失败', '任务状态不符或配额不足。')
    }
  }

  /** 批量重试：逐行打 `/subtitle-jobs/:id/retry`（与旧页 crawler.js:792-812 一致），只取 failed/no_match */
  async function bulkRetrySubtitles(): Promise<void> {
    const ids = retryableSubsSelected.map((row) => asString(row.id)).filter((id) => id !== '')
    if (ids.length === 0) {
      showToast('选中的任务都不在可重试状态', 'warn')
      return
    }
    if (quotaEmpty) {
      showToast('配额已用完，等重置后再试', 'warn')
      return
    }
    let failed = 0
    for (const id of ids) {
      try {
        const res = await api(`/api/crawler/subtitle-jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' })
        if (!aliveRef.current) return
        if (!res.ok) failed += 1
      } catch {
        if (!aliveRef.current) return
        failed += 1
      }
    }
    if (!aliveRef.current) return
    setSubsSelected([])
    await loadSubtitles()
    if (!aliveRef.current) return
    void loadOverview()
    if (failed > 0) {
      await alertDialog('部分任务未重试', `${failed} 条状态不符或配额不足，已跳过。`)
    } else {
      showToast('已重新排队')
    }
  }

  /** 批量补：只取可重试行的 ip_id，去重后入队；提示按后端 created/skipped 生成 */
  async function bulkAddSubtitles(): Promise<void> {
    const ipIds = [...new Set(retryableSubsSelected.map((row) => asString(row.ip_id)).filter((id) => id !== ''))]
    if (ipIds.length === 0) {
      showToast('选中的任务都不需要补字幕', 'warn')
      return
    }
    try {
      const res = await api('/api/crawler/subtitle-jobs', { method: 'POST', body: JSON.stringify({ ipIds }) })
      if (!aliveRef.current) return
      if (!res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        await alertDialog('批量补字幕失败', asString(body.message) || '请检查配额与 token 后重试。')
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      const created = Number(body.created ?? 0)
      const skipped = Number(body.skipped ?? 0)
      setSubsSelected([])
      await loadSubtitles()
      void loadOverview()
      if (created === 0) showToast(`没有新增任务：${skipped} 个作品被跳过（已有字幕或在途）`, 'warn')
      else if (skipped > 0) showToast(`已排队 ${created} 个，跳过 ${skipped} 个`)
      else showToast(`已为 ${created} 个作品排队补字幕`)
    } catch {
      if (aliveRef.current) await alertDialog('批量补字幕失败', '请检查配额与 token 后重试。')
    }
  }

  async function configureToken(): Promise<void> {
    const token = await promptDialog({
      title: '配置字幕 token',
      message: '设置页还没实装，这里先把 token 存进本机（safeStorage）。',
      placeholder: 'assrt token',
      okText: '保存',
    })
    if (token === null) return
    if (token === '') {
      await alertDialog('保存失败', 'token 不能为空。')
      return
    }
    try {
      const bridge = window.keeper as
        | (KeeperBridge & { crawler?: { saveToken?: (value: string) => Promise<boolean> } })
        | undefined
      const save = bridge?.crawler?.saveToken
      let saved = false
      if (typeof save === 'function') saved = await save(token)
      if (!saved) {
        const res = await api('/api/crawler/subtitle-token', { method: 'POST', body: JSON.stringify({ token }) })
        if (!aliveRef.current) return
        if (!res.ok) {
          const body = asRow(await res.json().catch(() => ({})))
          await alertDialog('保存失败', asString(body.message) || 'token 没有保存，请稍后重试。')
          return
        }
      }
      if (!aliveRef.current) return
      showToast('token 已保存')
      const res2 = await loadOverview()
      if (!aliveRef.current) return
      if (tab === 'subtitles' && res2.ok && !res2.tokenMissing) await loadSubtitles()
    } catch {
      if (aliveRef.current) await alertDialog('保存失败', 'token 没有保存，请稍后重试。')
    }
  }

  // ---------- 新建抓取抽屉 ----------

  async function openJobDrawer(): Promise<void> {
    if (sidecarDownRef.current) {
      await alertDialog('抓取服务未启动', '等服务恢复后再新建任务；可先点「刷新」重试。')
      return
    }
    setJobDraftId(null)
    setJobError('')
    setJobResult(null)
    setDrawerOpen(true)
    try {
      const res = await api('/api/crawler/sources')
      if (!aliveRef.current) return
      let items: Row[] = []
      if (res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        if (!aliveRef.current) return
        items = Array.isArray(body.items) ? (body.items as Row[]) : []
      }
      setDrawerSources(items)
      setJobSource(items.length > 0 ? asString(items[0].id) : '')
    } catch {
      if (!aliveRef.current) return
      setDrawerSources([])
      setJobSource('')
    }
  }

  function closeJobDrawer(): void {
    setDrawerOpen(false)
  }

  /** 参数一改，上一次干跑结论立即作废：清结果、禁提交，避免拿旧 draftId 提交新参数 */
  function invalidateDraft(message: string): void {
    if (jobDraftId === null) return
    setJobDraftId(null)
    setJobResult(null)
    setJobError(message)
  }

  async function dryRunJob(): Promise<void> {
    const sourceId = jobSource
    const url = jobUrl.trim()
    setJobDraftId(null)
    if (sourceId === '' || url === '') {
      setJobError('先选配方并填入口地址')
      return
    }
    setJobError('')
    setJobResult({ state: 'running' })
    try {
      const res = await api('/api/crawler/validate', { method: 'POST', body: JSON.stringify({ sourceId, url }) })
      if (!aliveRef.current) return
      if (!res.ok) {
        setJobResult({
          state: 'bad',
          title: '干跑失败',
          lines: [res.status === 415 ? '浏览器引擎尚未实装，换 http 配方' : '校验服务不可用，请稍后重试'],
          list: false,
        })
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      const samples = Array.isArray(body.samples) ? (body.samples as Row[]) : []
      const rawErrors = [
        ...(Array.isArray(body.recipeErrors) ? body.recipeErrors : []),
        ...(Array.isArray(body.fieldErrors) ? body.fieldErrors : []),
        ...(Array.isArray(body.selectorErrors) ? body.selectorErrors : []),
      ]
      const errors = rawErrors.map((error) =>
        typeof error === 'string' ? error : asString(asRow(error).message) || '校验失败',
      )
      if (body.ok === true) {
        const draftId = typeof body.draftId === 'string' ? body.draftId : null
        setJobDraftId(draftId)
        setJobResult({
          state: 'ok',
          title: `干跑通过 · ${asNumber(body.itemCount, samples.length)} 条`,
          samples: samples.slice(0, 5),
        })
      } else {
        setJobResult({
          state: 'bad',
          title: '干跑未通过',
          lines: errors.length > 0 ? errors : ['没有抓到条目，可换入口或检查选择器'],
          list: errors.length > 0,
        })
        setJobError('干跑通过后才能提交')
      }
    } catch {
      if (!aliveRef.current) return
      setJobResult({ state: 'bad', title: '干跑失败', lines: ['校验服务不可用，请稍后重试'], list: false })
    }
  }

  async function submitJob(): Promise<void> {
    const sourceId = jobSource
    const url = jobUrl.trim()
    if (sourceId === '' || url === '' || jobDraftId === null) return
    try {
      const res = await api('/api/crawler/jobs', {
        method: 'POST',
        body: JSON.stringify({ sourceId, url, draftId: jobDraftId }),
      })
      if (!aliveRef.current) return
      if (!res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        setJobError(asString(body.message) || '提交失败，请重试')
        return
      }
      setDrawerOpen(false)
      await loadOverview()
      if (!aliveRef.current) return
      switchTab('jobs')
    } catch {
      if (aliveRef.current) setJobError('提交失败，请重试')
    }
  }

  const sourcesPageItems = sourcesAll.slice((sourcesPage - 1) * PAGE_SIZE, sourcesPage * PAGE_SIZE)
  const sourcesPages = Math.max(1, Math.ceil(sourcesTotal / PAGE_SIZE))
  const safeSourcesPage = Math.min(Math.max(1, sourcesPage), sourcesPages)

  return (
    <div data-testid="page.crawler" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="main" data-testid="crawler.main">
        <header className="topbar">
          <div>
            <h1>抓取</h1>
          </div>
          <div className="top-actions">
            <button
              type="button"
              className="btn ghost"
              data-testid="crawler.bulk-action"
              data-bulk="jobs"
              hidden={!(tab === 'jobs' && jobsSelectedRows.length > 0)}
              onClick={() => void deleteSelectedJobs()}
            >
              删除选中（{jobsSelectedRows.length}）
            </button>
            <button
              type="button"
              className="btn"
              data-testid="crawler.bulk-confirm"
              data-bulk="pending"
              hidden={tab !== 'pending'}
              disabled={pendingSelectedRows.length === 0 || pendingLow.length > 0}
              title={pendingLow.length > 0 ? `有 ${pendingLow.length} 条置信度低于 80%，请先逐条看` : ''}
              onClick={() => void confirmSelectedPending()}
            >
              批量确认
            </button>
            <button
              type="button"
              className="btn ghost"
              data-testid="crawler.bulk-delete"
              data-bulk="pending"
              hidden={tab !== 'pending'}
              disabled={pendingSelectedRows.length === 0}
              onClick={() => void deleteSelectedPending()}
            >
              删除选中
            </button>
            <button
              type="button"
              className="btn"
              data-testid="crawler.subtitle-bulk"
              data-bulk="subtitles"
              hidden={tab !== 'subtitles'}
              disabled={subtitleBulkDisabled}
              onClick={() => void bulkAddSubtitles()}
            >
              批量补
            </button>
            <button
              type="button"
              className="btn ghost"
              data-testid="crawler.subtitle-retry"
              data-bulk="subtitles"
              hidden={tab !== 'subtitles'}
              disabled={subtitleBulkDisabled}
              onClick={() => void bulkRetrySubtitles()}
            >
              <span data-testid="crawler.bulk-retry">重试</span>
            </button>
            <button type="button" className="btn ghost" data-testid="crawler.refresh" onClick={() => void refreshAll()}>
              刷新
            </button>
            <button type="button" className="btn primary" data-testid="crawler.new-job" onClick={() => void openJobDrawer()}>
              新建抓取
            </button>
            <Link className="btn ghost" to="/recipes">
              配方库
            </Link>
          </div>
        </header>

        <p className="banner" data-testid="crawler.sidecar-down" hidden={!sidecarDown}>
          抓取服务未启动：请稍后重试或重启应用
        </p>

        <div data-testid="crawler.tab" data-tab={tab}>
          <div className="tabs" role="tablist" data-testid="crawler.tabs">
            {TABS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                className={`tab${tab === key ? ' on active' : ''}`}
                data-tab={key}
                data-testid={`crawler.tab.${key}`}
                onClick={() => switchTab(key)}
              >
                {TAB_LABEL[key]} <span className="count" data-count={countText(key)}>{countText(key)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={`quota${quota !== null && quota.remaining === 0 ? ' warn' : ''}`} data-testid="crawler.quota-bar" hidden={!showQuota}>
          <span>配额</span>
          <span className="pill">
            <b data-testid="crawler.quota-remaining">{quotaRemainingText}</b>/
            <b data-testid="crawler.quota-limit">{quotaLimitText}</b>
          </span>
          <span className="reset" data-testid="crawler.quota-text">{quotaText}</span>
        </div>

        <section
          className={`panel${sidecarDown ? ' disabled' : ''}`}
          data-testid="crawler.panel-jobs"
          hidden={tab !== 'jobs'}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto' }}
        >
          <p className="skeleton" data-testid="crawler.jobs-skeleton" hidden={jobsLoaded || sidecarDown || jobsFailed}>
            正在加载任务…
          </p>
          <div className={`error${jobsErrorVisible ? ' show' : ''}`} data-testid="crawler.jobs-error">
            抓取服务没有响应。
            <button type="button" className="btn sm ghost" data-testid="crawler.jobs-retry" onClick={() => void refreshAll()}>
              重试
            </button>
          </div>
          <div data-testid="crawler.table-jobs">
            <table>
              <thead>
                <tr>
                  <th className="sel">
                    <input
                      type="checkbox"
                      aria-label="全选"
                      checked={jobsAllSelected}
                      ref={(el) => {
                        if (el !== null) el.indeterminate = jobsSelected.length > 0 && !jobsAllSelected
                      }}
                      onChange={toggleJobsAll}
                    />
                  </th>
                  <th>任务</th>
                  <th>来源</th>
                  <th>状态</th>
                  <th className="num">进度</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => {
                  const id = asString(job.id)
                  const state = asString(job.state)
                  const error = asString(job.error)
                  const selected = jobsSelected.includes(id)
                  const hasActions = JOB_ACTIVE.has(state)
                  return (
                    <tr key={id} data-testid={`crawler.row.${id}`} className={selected ? 'sel' : undefined}>
                      <td className="sel">
                        <input
                          type="checkbox"
                          aria-label="选择"
                          checked={selected}
                          onChange={() => toggleJobs(id)}
                        />
                      </td>
                      <td>{id}</td>
                      <td>{asString(job.sourceId) || '—'}</td>
                      <td>
                        {state}
                        {(state === 'paused' || state === 'failed') && error !== '' ? (
                          <>
                            <div className="muted">已自动暂停：连续失败 5 次</div>
                            <div className="muted">{error}</div>
                          </>
                        ) : null}
                      </td>
                      <td className="num">{`${asString(job.doneItems, '0')}/${job.totalItems === null || job.totalItems === undefined ? '—' : asString(job.totalItems)}`}</td>
                      <td>{typeof job.createdAt === 'number' ? new Date(job.createdAt).toLocaleString() : '—'}</td>
                      <td>
                        {hasActions ? (
                          <div className="ops">
                            {state === 'running' || state === 'queued' ? (
                              <button type="button" className="btn sm ghost" onClick={() => void actOnJob(id, 'pause')}>
                                暂停
                              </button>
                            ) : null}
                            {state === 'paused' ? (
                              <button type="button" className="btn sm ghost" onClick={() => void actOnJob(id, 'resume')}>
                                继续
                              </button>
                            ) : null}
                            {state === 'failed' || state === 'interrupted' ? (
                              <button type="button" className="btn sm ghost" onClick={() => void actOnJob(id, 'retry')}>
                                重试
                              </button>
                            ) : null}
                            {state === 'running' || state === 'queued' || state === 'paused' ? (
                              <button type="button" className="btn sm danger" onClick={() => void actOnJob(id, 'cancel')}>
                                取消
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="empty" hidden={jobs.length > 0 || !jobsLoaded}>
              还没有抓取任务
            </p>
          </div>
          <Pager
            testid="crawler.pager-jobs"
            page={jobsPage}
            total={jobsTotal}
            pageSize={PAGE_SIZE}
            onChange={(page) => {
              setJobsPage(page)
              void loadJobs(true, page)
            }}
          />
        </section>

        <section
          className={`panel${sidecarDown ? ' disabled' : ''}`}
          data-testid="crawler.panel-pending"
          hidden={tab !== 'pending'}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto' }}
        >
          <div data-testid="crawler.table-pending">
            <table>
              <thead>
                <tr>
                  <th className="sel">
                    <input
                      type="checkbox"
                      aria-label="全选"
                      checked={pendingAllSelected}
                      ref={(el) => {
                        if (el !== null) el.indeterminate = pendingSelected.length > 0 && !pendingAllSelected
                      }}
                      onChange={togglePendingAll}
                    />
                  </th>
                  <th>标题</th>
                  <th>匹配作品</th>
                  <th>导演 / 演员</th>
                  <th className="num">置信度</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((row) => {
                  const id = asString(row.id)
                  const selected = pendingSelected.includes(id)
                  const failed = row.failed === true
                  return (
                    <tr key={id} data-testid={`crawler.row.${id}`} className={selected ? 'sel' : undefined}>
                      <td className="sel">
                        <input
                          type="checkbox"
                          aria-label="选择"
                          checked={selected}
                          onChange={() => togglePending(id)}
                        />
                      </td>
                      <td>
                        <NameCell title={asString(row.title) || '—'} year={row.year} meta={asString(row.sourceUrl)} />
                      </td>
                      <td>{asString(row.matchedIpId) || '—'}</td>
                      <td>{peopleCell(row)}</td>
                      <td className="num">{confidenceCell(row)}</td>
                      <td>{MATCH_LABEL[asString(row.matchStatus)] ?? (asString(row.matchStatus) || '—')}</td>
                      <td>
                        {failed ? (
                          <span className="muted">抓取失败：{asString(row.error)}</span>
                        ) : (
                          <div className="ops">
                            <button type="button" className="btn sm" onClick={() => void confirmOneResult(id)}>
                              确认
                            </button>
                            <button type="button" className="btn sm ghost" onClick={() => void rejectOneResult(id)}>
                              忽略
                            </button>
                            <button type="button" className="btn sm danger" onClick={() => void deleteOneResult(id)}>
                              删除
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="empty" hidden={pending.length > 0 || !pendingLoaded}>
              没有待确认的结果
            </p>
          </div>
          <Pager
            testid="crawler.pager-pending"
            page={pendingPage}
            total={pendingTotal}
            pageSize={PAGE_SIZE}
            onChange={(page) => {
              setPendingPage(page)
              void loadPending(page)
            }}
          />
        </section>

        <section
          className={`panel${sidecarDown ? ' disabled' : ''}`}
          data-testid="crawler.panel-subtitles"
          hidden={tab !== 'subtitles'}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto' }}
        >
          <section
            className="blocked"
            data-testid="crawler.subtitle-blocked"
            hidden={!blocked}
            aria-disabled="true"
            style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}
          >
            <p className="hintline">字幕能力未配置 token，补字幕会全部跳过。</p>
            <div className="chips">
              <button type="button" className="btn primary" data-testid="crawler.go-settings" onClick={() => void configureToken()}>
                去设置
              </button>
              <button type="button" className="btn ghost" data-testid="crawler.skip-subtitles" onClick={() => switchTab('jobs')}>
                暂不补字幕
              </button>
            </div>
          </section>
          <div data-testid="crawler.subtitle-content" hidden={blocked}>
            <div data-testid="crawler.table-subtitles">
              <table>
                <thead>
                  <tr>
                    <th className="sel">
                      <input
                        type="checkbox"
                        aria-label="全选"
                        data-testid="crawler.select-all"
                        checked={subsAllSelected}
                        ref={(el) => {
                          if (el !== null) el.indeterminate = subsSelected.length > 0 && !subsAllSelected
                        }}
                        onChange={toggleSubsAll}
                      />
                    </th>
                    <th>作品</th>
                    <th>状态</th>
                    <th className="num">尝试</th>
                    <th>原因</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {subs.map((row) => {
                    const id = asString(row.id)
                    const state = asString(row.state)
                    const selected = subsSelected.includes(id)
                    return (
                      <tr key={id} data-testid={`crawler.row.${id}`} className={selected ? 'sel' : undefined}>
                        <td className="sel">
                          <input
                            type="checkbox"
                            aria-label="选择"
                            checked={selected}
                            onChange={() => toggleSubs(id)}
                          />
                        </td>
                        <td>{asString(row.ip_id) || '—'}</td>
                        <td>{state}</td>
                        <td className="num">{asString(row.attempts, '0')}</td>
                        <td>{asString(row.error) || '—'}</td>
                        <td>
                          {RETRYABLE.has(state) ? (
                            <button
                              type="button"
                              className="btn sm ghost"
                              data-testid={`crawler.retry.${id}`}
                              onClick={() => void retrySubtitle(id)}
                            >
                              重试
                            </button>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="empty" hidden={subs.length > 0 || !subsLoaded}>
                还没有字幕任务
              </p>
            </div>
            <Pager
              testid="crawler.pager-subtitles"
              page={subsPage}
              total={subsTotal}
              pageSize={PAGE_SIZE}
              onChange={(page) => {
                setSubsPage(page)
                void loadSubtitles(page)
              }}
            />
          </div>
        </section>

        <section
          className={`panel${sidecarDown ? ' disabled' : ''}`}
          data-testid="crawler.panel-sources"
          hidden={tab !== 'sources'}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto' }}
        >
          <div data-testid="crawler.table-sources">
            <table>
              <thead>
                <tr>
                  <th>名称 / ID</th>
                  <th>引擎</th>
                  <th>匹配</th>
                  <th>状态</th>
                  <th>版本</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {sourcesPageItems.map((row) => {
                  const id = asString(row.id)
                  return (
                    <tr key={id} data-testid={`crawler.row.${id}`}>
                      <td>
                        <NameCell title={asString(row.name)} meta={id} />
                      </td>
                      <td>{asString(row.engine)}</td>
                      <td>{asString(row.match) || '—'}</td>
                      <td>{row.enabled === true ? <span className="badge green">启用</span> : <span className="badge">停用</span>}</td>
                      <td>{`${asString(row.form) || 'v1'} · 修订 ${asString(row.version)}`}</td>
                      <td>{row.updatedAt === null || row.updatedAt === undefined ? '—' : asString(row.updatedAt)}</td>
                      <td>
                        <Link className="linkbtn" to={`/recipes?id=${encodeURIComponent(id)}`}>
                          编辑
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="empty" hidden={sourcesPageItems.length > 0 || !sourcesLoaded}>
              先添加抓取配方
            </p>
          </div>
          <Pager
            testid="crawler.pager-sources"
            page={safeSourcesPage}
            total={sourcesTotal}
            pageSize={PAGE_SIZE}
            onChange={(page) => {
              setSourcesPage(page)
              void loadSources(page)
            }}
          />
        </section>

        <aside
          className={`drawer${drawerOpen ? ' on' : ''}`}
          data-testid="crawler.job-drawer"
          role="dialog"
          aria-modal="true"
          aria-hidden={!drawerOpen}
          hidden={!drawerOpen}
          style={{ width: 440 }}
        >
          <div className="drawer-head">
            <div>
              <h3>新建抓取</h3>
              <div className="s">选配方 → 填入口 → 干跑 → 提交</div>
            </div>
            <button type="button" className="btn sm ghost x" onClick={closeJobDrawer}>
              关闭
            </button>
          </div>
          <div className="drawer-body">
            <div data-testid="crawler.fields-job">
              <div className="field">
                <label htmlFor="job-source">配方</label>
                <div className="inp sel">
                  <select
                    id="job-source"
                    value={jobSource}
                    disabled={drawerSources.length === 0}
                    onChange={(event) => {
                      setJobSource(event.target.value)
                      invalidateDraft('配方已改，需重新干跑')
                    }}
                  >
                    {drawerSources.length === 0 ? (
                      <option value="" disabled>
                        （还没有配方）
                      </option>
                    ) : null}
                    {drawerSources.map((row) => {
                      const id = asString(row.id)
                      const label = `${asString(row.name)}（${asString(row.form) || 'v1'} · 修订 ${asString(row.version)}）${row.enabled === true ? '' : ' · 停用'}`
                      return (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      )
                    })}
                  </select>
                </div>
                <p className="hintline" id="job-source-hint" hidden={drawerSources.length > 0}>
                  还没有配方，先去配方库新建一个。
                </p>
              </div>
              <div className="field">
                <label htmlFor="job-url">入口地址</label>
                <div className="inp">
                  <input
                    id="job-url"
                    placeholder="https://example.com/list?page=1"
                    autoComplete="off"
                    value={jobUrl}
                    onChange={(event) => {
                      setJobUrl(event.target.value)
                      invalidateDraft('入口已改，需重新干跑')
                    }}
                  />
                </div>
                <p className="hintline">干跑最多取 5 条样本，不落库；干跑通过才能提交。</p>
              </div>
            </div>
            <div className="chips" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn sm ghost"
                data-testid="crawler.job-dry"
                disabled={drawerSources.length === 0}
                onClick={() => void dryRunJob()}
              >
                干跑
              </button>
            </div>
            <div
              className={`vbox${jobResult !== null ? ' show' : ''}${jobResult?.state === 'ok' ? ' ok' : jobResult?.state === 'bad' ? ' bad' : ''}`}
              data-testid="crawler.job-result"
              style={{ marginTop: 10 }}
            >
              {jobResult?.state === 'running' ? '正在干跑…' : null}
              {jobResult?.state === 'ok' ? (
                <>
                  <div className="vt">{jobResult.title}</div>
                  {jobResult.samples.map((sample, index) => (
                    <div key={index}>
                      {asString(sample.title)}{' '}
                      {sample.year === null || sample.year === undefined ? '' : asString(sample.year)}
                    </div>
                  ))}
                </>
              ) : null}
              {jobResult?.state === 'bad' ? (
                <>
                  <div className="vt">{jobResult.title}</div>
                  {jobResult.list ? (
                    <ul>
                      {jobResult.lines.map((line, index) => (
                        <li key={index}>{line}</li>
                      ))}
                    </ul>
                  ) : (
                    <div>{jobResult.lines[0] ?? ''}</div>
                  )}
                </>
              ) : null}
            </div>
            <p className={`error${jobError !== '' ? ' show' : ''}`} data-testid="crawler.job-error">
              {jobError}
            </p>
          </div>
          <div className="drawer-foot">
            <button
              type="button"
              className="btn primary"
              data-testid="crawler.job-submit"
              disabled={jobDraftId === null}
              onClick={() => void submitJob()}
            >
              提交抓取
            </button>
            <button type="button" className="btn ghost" data-testid="crawler.job-cancel" onClick={closeJobDrawer}>
              取消
            </button>
          </div>
        </aside>

        <div
          className={`toast${toast !== null ? ` show${toast.kind === 'error' ? ' error' : toast.kind === 'warn' ? ' warn' : ''}` : ''}`}
          role="status"
        >
          {toast?.text ?? ''}
        </div>

        {modal !== null ? (
          <div className="modal show">
            <div
              className={`dialog${modal.kind === 'confirm' && modal.danger ? ' danger' : ''}`}
              role="dialog"
              aria-modal="true"
              aria-label={modal.title}
            >
              <h3>{modal.title}</h3>
              {modal.kind === 'prompt' ? (
                <>
                  <p>{modal.message}</p>
                  <div className="field" style={{ marginTop: 10 }}>
                    <label htmlFor="crawler-token">assrt token</label>
                    <div className="inp">
                      <input
                        id="crawler-token"
                        type="password"
                        autoFocus
                        placeholder={modal.placeholder}
                        value={modal.value}
                        onChange={(event) => setModal({ ...modal, value: event.target.value })}
                      />
                    </div>
                  </div>
                </>
              ) : (
                <p>{modal.message}</p>
              )}
              <div className="btns">
                {modal.kind !== 'alert' ? (
                  <button type="button" className="btn sm ghost" onClick={cancelModal}>
                    取消
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`btn sm${modal.kind === 'confirm' && modal.danger ? ' danger' : ' primary'}`}
                  autoFocus={modal.kind !== 'prompt'}
                  onClick={submitModal}
                >
                  {modal.okText}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
