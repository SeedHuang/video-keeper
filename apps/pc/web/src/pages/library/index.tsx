// src/pages/library/index.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from '@umijs/max'
import { api } from '@/services/api'
import { usePolling } from '@/hooks/usePolling'
import type { KeeperImportTask } from '@/types/keeper'

const VIEWS = ['byIp', 'byPerson', 'byFile'] as const
export type View = (typeof VIEWS)[number]

const VIEW_LABEL: Record<View, string> = { byIp: '按作品', byPerson: '按人物', byFile: '按文件' }
const KIND_LABEL: Record<string, string> = { all: '全部', video: '视频', audio: '音频', subtitle: '字幕', lyric: '歌词' }
const IP_KIND_LABEL: Record<string, string> = { movie: '电影', episode: '剧集', music: '音乐' }
const ROLE_LABEL: Record<string, string> = { actor: '演员', director: '导演', character: '角色', author: '作者', voicer: '歌手' }
const KIND_FILTERS = ['all', 'video', 'audio', 'subtitle', 'lyric'] as const
const ROLE_FILTERS = ['all', 'actor', 'director', 'character', 'author', 'voicer'] as const
const ACTIVE_PHASES = ['copying', 'indexing', 'probing']
const ROOT_LOST_TEXT = '资源目录丢失或没有权限，请重新选择目录'
const NO_ROOT_NOTICE = '尚未选择资源目录：请在概览页选择目录后再回来'
const SUMMARY_LOST_NOTICE = '目录丢失或不可读，请重新选择目录'

type Row = Record<string, unknown>

interface ConfigResp {
  resourceRoot?: string | null
  settings?: { resourcePath?: string | null }
}

interface Summary {
  usedBytes?: number
  reclaimableBytes?: number
  ipCount?: number
  fileCount?: number
}

interface ItemsResp {
  items?: Row[]
  counts?: Record<string, number>
  roleCounts?: Record<string, number>
}

interface CreditRow {
  person_id?: string
  name?: string
  role?: string
}

interface IpDetail {
  credits?: CreditRow[]
  materials?: Row[]
}

interface PersonDetail {
  works?: Row[]
}

interface NoticeState {
  text: string
  kind: 'danger' | 'warn' | 'info'
}

interface ToastState {
  text: string
  kind: 'ok' | 'warn' | 'error'
}

interface ConfirmOpts {
  title: string
  message: string
  okText?: string
  danger?: boolean
}

type ModalState =
  | { kind: 'confirm'; title: string; message: string; okText: string; danger: boolean; resolve: (ok: boolean) => void }
  | { kind: 'alert'; title: string; message: string; okText: string; resolve: () => void }
  | {
      kind: 'credit'
      title: string
      okText: string
      role: string
      name: string
      error: string
      resolve: (value: { role: string; name: string } | null) => void
    }

/**
 * 深链解析（T16 判据口径）：非空 path 优先落 byFile；`?path=` 存在但为空串按空值落 byIp；
 * 否则按合法 view，非法/空落 byIp。searchParams.get 已解码一次，这里不再 decodeURIComponent。
 */
export function resolveLibraryView(searchParams: URLSearchParams): View {
  const raw = searchParams.get('path')
  if (raw !== null) return raw === '' ? 'byIp' : 'byFile'
  const view = searchParams.get('view')
  return (VIEWS as readonly string[]).includes(view ?? '') ? (view as View) : 'byIp'
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return fallback
  return String(value)
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function rawSize(row: Row | null | undefined): number | undefined {
  if (row === null || row === undefined) return undefined
  const value = row.size_bytes ?? row.sizeBytes
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function fmtBytes(n: number | undefined | null): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`
}

function fmtTime(ts: unknown): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '—'
  return new Date(ts).toLocaleString()
}

function baseName(path: string): string {
  return path.split(/[\\/]/).filter((seg) => seg !== '').pop() ?? path
}

function rowKey(row: Row): string {
  return asString(row.path ?? row.id)
}

function fileTitle(row: Row): string {
  const p = asString(row.path)
  if (p !== '') return baseName(p)
  return asString(row.name)
}

function roleValues(roles: unknown): string[] {
  return asString(roles)
    .split(',')
    .filter((role) => role !== '')
}

function rolesText(roles: unknown): string {
  return roleValues(roles)
    .map((role) => ROLE_LABEL[role] ?? role)
    .join(' / ')
}

function resolveAbs(root: string, target: string): string {
  if (/^[a-zA-Z]:[\\/]/.test(target) || target.startsWith('/') || target.startsWith('\\\\')) return target
  return root !== '' ? `${root}\\${target.replace(/\//g, '\\')}` : target
}

const PHASE_LABEL: Record<string, string> = {
  copying: '复制中',
  indexing: '建立索引',
  probing: '探测元数据',
  done: '完成',
  canceled: '已取消',
  failed: '失败',
}

function importPercent(task: KeeperImportTask): number {
  if (task.totalBytes <= 0) return task.phase === 'done' ? 100 : 0
  return Math.min(100, Math.round((task.copiedBytes / task.totalBytes) * 100))
}

function sameImportTasks(prev: KeeperImportTask[], next: KeeperImportTask[]): boolean {
  if (prev === next) return true
  if (prev.length !== next.length) return false
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i]
    const b = next[i]
    if (a.id !== b.id || a.phase !== b.phase || a.copiedBytes !== b.copiedBytes || a.error !== b.error) return false
  }
  return true
}

function NameCell({ title, year = null, meta = '' }: { title: string; year?: unknown; meta?: string }) {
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

function RoleBadges({ roles }: { roles: unknown }) {
  return (
    <>
      {roleValues(roles).map((role, index) => (
        <span className="badge" key={`${role}-${index}`}>
          {ROLE_LABEL[role] ?? role}
        </span>
      ))}
    </>
  )
}

function StatusBadge({ row }: { row: Row }) {
  const state = asString(row.state)
  if (state === 'orphan') return <span className="badge yellow">孤立</span>
  if (state === 'missing') return <span className="badge red">缺失</span>
  if (state === 'rejected') return <span className="badge">重复</span>
  return null
}

function ImportCards({ tasks, onCancel }: { tasks: KeeperImportTask[]; onCancel: (id: string) => void }) {
  return (
    <>
      {tasks.map((task) => {
        const percent = importPercent(task)
        const files = Array.isArray(task.files) ? task.files : []
        const probeError = asString((task as { probeError?: unknown }).probeError)
        const errorText = task.error === null || task.error === undefined || task.error === '' ? '' : ` · ${task.error}`
        return (
          <div className="import-card" key={task.id}>
            <div className="meta">
              {PHASE_LABEL[task.phase] ?? task.phase} · {percent}%（{fmtBytes(task.copiedBytes)} / {fmtBytes(task.totalBytes)}）
              {errorText}
              {probeError !== '' ? ` · 探测失败：${probeError}` : ''}
            </div>
            <div className="import-bar">
              <i style={{ width: `${percent}%` }} />
            </div>
            <div className="import-files">
              {files.map((file, index) => {
                const cls = file.status === 'done' ? ' ok' : file.status === 'failed' ? ' bad' : ''
                const reason = file.reason === null || file.reason === undefined || file.reason === '' ? '' : ` · ${file.reason}`
                return (
                  <span className={`import-file${cls}`} key={`${file.name}-${index}`}>
                    {file.name} · {file.status}
                    {reason}
                  </span>
                )
              })}
            </div>
            {task.phase === 'copying' ? (
              <button type="button" className="btn sm ghost" onClick={() => onCancel(task.id)}>
                取消
              </button>
            ) : null}
          </div>
        )
      })}
    </>
  )
}

export default function Library() {
  const [searchParams, setSearchParams] = useSearchParams()
  const view = resolveLibraryView(searchParams)
  const path = searchParams.get('path') ?? ''

  const aliveRef = useRef(true)
  const loadSeqRef = useRef(0)
  const drawerSeqRef = useRef(0)
  const pendingPathRef = useRef<string | null>(path !== '' ? path : null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeImportRef = useRef(false)

  const [root, setRoot] = useState('')
  const [rootLost, setRootLost] = useState(false)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [keyword, setKeyword] = useState('')
  const [kind, setKind] = useState('all')
  const [role, setRole] = useState('all')
  const [ips, setIps] = useState<Row[]>([])
  const [people, setPeople] = useState<Row[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  const [roleCounts, setRoleCounts] = useState<Record<string, number> | null>(null)
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [rebuilding, setRebuilding] = useState(false)
  const [importTasks, setImportTasks] = useState<KeeperImportTask[]>([])
  const [modal, setModal] = useState<ModalState | null>(null)

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerMode, setDrawerMode] = useState<'file' | 'ip' | 'person'>('file')
  const [drawerFile, setDrawerFile] = useState<Row | null>(null)
  const [drawerIp, setDrawerIp] = useState<Row | null>(null)
  const [drawerPerson, setDrawerPerson] = useState<Row | null>(null)
  const [ipDetail, setIpDetail] = useState<IpDetail | null>(null)
  const [ipLoading, setIpLoading] = useState(false)
  const [ipError, setIpError] = useState('')
  const [personDetail, setPersonDetail] = useState<PersonDetail | null>(null)
  const [personLoading, setPersonLoading] = useState(false)
  const [personError, setPersonError] = useState('')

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

  // 深链 path 同步：consume 过之后不再因无关重载反复打开抽屉
  useEffect(() => {
    pendingPathRef.current = path !== '' ? path : null
  }, [path])

  const closeDrawer = useCallback(() => {
    drawerSeqRef.current += 1
    setDrawerOpen(false)
  }, [])

  const openFileDrawer = useCallback((row: Row) => {
    drawerSeqRef.current += 1
    setDrawerMode('file')
    setDrawerFile(row)
    setDrawerIp(null)
    setDrawerPerson(null)
    setIpDetail(null)
    setPersonDetail(null)
    setIpError('')
    setPersonError('')
    setIpLoading(false)
    setPersonLoading(false)
    setDrawerOpen(true)
  }, [])

  const openIpDrawer = useCallback(async (row: Row) => {
    const id = asString(row.id)
    const seq = ++drawerSeqRef.current
    setDrawerMode('ip')
    setDrawerIp(row)
    setDrawerFile(null)
    setDrawerPerson(null)
    setPersonDetail(null)
    setIpDetail(null)
    setIpError('')
    setIpLoading(true)
    setDrawerOpen(true)
    if (id === '') {
      setIpLoading(false)
      return
    }
    try {
      const res = await api(`/api/library/ip/${encodeURIComponent(id)}`)
      if (!aliveRef.current || seq !== drawerSeqRef.current) return
      if (!res.ok) {
        setIpError('详情加载失败，请重试')
        return
      }
      const body = (await res.json().catch(() => ({}))) as IpDetail
      if (!aliveRef.current || seq !== drawerSeqRef.current) return
      setIpDetail(body)
    } catch {
      if (aliveRef.current && seq === drawerSeqRef.current) setIpError('详情加载失败，请重试')
    } finally {
      if (aliveRef.current && seq === drawerSeqRef.current) setIpLoading(false)
    }
  }, [])

  const openPersonDrawer = useCallback(async (row: Row) => {
    const id = asString(row.id)
    const seq = ++drawerSeqRef.current
    setDrawerMode('person')
    setDrawerPerson(row)
    setDrawerFile(null)
    setDrawerIp(null)
    setIpDetail(null)
    setPersonDetail(null)
    setPersonError('')
    setPersonLoading(true)
    setDrawerOpen(true)
    if (id === '') {
      setPersonLoading(false)
      return
    }
    try {
      const res = await api(`/api/library/people/${encodeURIComponent(id)}`)
      if (!aliveRef.current || seq !== drawerSeqRef.current) return
      if (!res.ok) {
        setPersonError('详情加载失败，请重试')
        return
      }
      const body = (await res.json().catch(() => ({}))) as PersonDetail
      if (!aliveRef.current || seq !== drawerSeqRef.current) return
      setPersonDetail(body)
    } catch {
      if (aliveRef.current && seq === drawerSeqRef.current) setPersonError('详情加载失败，请重试')
    } finally {
      if (aliveRef.current && seq === drawerSeqRef.current) setPersonLoading(false)
    }
  }, [])

  const openPendingPath = useCallback(
    (files: Row[]) => {
      const wanted = pendingPathRef.current
      if (wanted === null) return
      pendingPathRef.current = null
      const row = files.find((item) => asString(item.path) === wanted)
      if (row !== undefined) {
        openFileDrawer(row)
        return
      }
      setNotice({ text: `文件不在索引里（可能已移出或改名）：${wanted}`, kind: 'warn' })
      openFileDrawer({ path: wanted, name: baseName(wanted) })
    },
    [openFileDrawer],
  )

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current
    const current = () => aliveRef.current && seq === loadSeqRef.current
    const resetData = () => {
      setSummary(null)
      setRows([])
      setIps([])
      setPeople([])
      setSelectedKeys([])
    }

    let cfg: ConfigResp = {}
    try {
      const res = await api('/api/config')
      if (!current()) return
      if (!res.ok) {
        setRoot('')
        setRootLost(true)
        setNotice({ text: '无法读取配置，请检查服务是否启动', kind: 'danger' })
        resetData()
        return
      }
      cfg = ((await res.json().catch(() => ({}))) as ConfigResp) ?? {}
      if (!current()) return
    } catch {
      if (!current()) return
      setRoot('')
      setRootLost(true)
      setNotice({ text: '无法读取配置，请检查服务是否启动', kind: 'danger' })
      resetData()
      return
    }

    const nextRoot =
      typeof cfg.resourceRoot === 'string'
        ? cfg.resourceRoot
        : typeof cfg.settings?.resourcePath === 'string'
          ? cfg.settings.resourcePath
          : ''
    setRoot(nextRoot)
    if (nextRoot === '') {
      setRootLost(true)
      setNotice({ text: NO_ROOT_NOTICE, kind: 'warn' })
      resetData()
      return
    }

    try {
      const res = await api('/api/library/summary')
      if (!current()) return
      if (!res.ok) {
        setRootLost(true)
        setNotice({ text: SUMMARY_LOST_NOTICE, kind: 'danger' })
        resetData()
        return
      }
      const summaryBody = (await res.json().catch(() => ({}))) as Summary
      if (!current()) return
      setSummary(summaryBody)
      setRootLost(false)
      setNotice(null)
    } catch {
      if (!current()) return
      setRootLost(true)
      setNotice({ text: SUMMARY_LOST_NOTICE, kind: 'danger' })
      resetData()
      return
    }

    const kw = keyword.trim()
    if (view === 'byPerson') {
      try {
        const q = new URLSearchParams({ role, keyword: kw, pageSize: '200' })
        const res = await api(`/api/library/people?${q.toString()}`)
        if (!current()) return
        if (!res.ok) {
          setPeople([])
          setSelectedKeys([])
          setNotice({ text: '人物列表加载失败，请重试', kind: 'danger' })
          return
        }
        const body = (await res.json().catch(() => ({}))) as ItemsResp
        if (!current()) return
        setPeople(Array.isArray(body.items) ? body.items : [])
        setRoleCounts(body.roleCounts ?? {})
        setSelectedKeys([])
      } catch {
        if (!current()) return
        setPeople([])
        setSelectedKeys([])
        setNotice({ text: '人物列表加载失败，请重试', kind: 'danger' })
      }
      return
    }

    if (view === 'byIp') {
      try {
        const q = new URLSearchParams({ keyword: kw, kind, view: 'byIp', page: '1', pageSize: '200' })
        const fq = new URLSearchParams({ keyword: kw, kind, pageSize: '1' })
        const [ipsRes, filesRes] = await Promise.all([
          api(`/api/library/ips?${q.toString()}`),
          api(`/api/library/files?${fq.toString()}`),
        ])
        if (!current()) return
        if (!ipsRes.ok) {
          setIps([])
          setNotice({ text: '作品列表加载失败，请重试', kind: 'danger' })
        } else {
          const body = (await ipsRes.json().catch(() => ({}))) as ItemsResp
          if (!current()) return
          setIps(Array.isArray(body.items) ? body.items : [])
        }
        if (filesRes.ok) {
          const body = (await filesRes.json().catch(() => ({}))) as ItemsResp
          if (!current()) return
          setCounts(body.counts ?? {})
        }
        setSelectedKeys([])
      } catch {
        if (!current()) return
        setIps([])
        setSelectedKeys([])
        setNotice({ text: '作品列表加载失败，请重试', kind: 'danger' })
      }
      return
    }

    try {
      const q = new URLSearchParams({ keyword: kw, kind, view: 'byFile', page: '1', pageSize: '200' })
      if (path !== '') q.set('path', path)
      const res = await api(`/api/library/files?${q.toString()}`)
      if (!current()) return
      if (!res.ok) {
        setRows([])
        setSelectedKeys([])
        setNotice({ text: '文件列表加载失败，请重试', kind: 'danger' })
        return
      }
      const body = (await res.json().catch(() => ({}))) as ItemsResp
      if (!current()) return
      const files = Array.isArray(body.items) ? body.items : []
      setRows(files)
      setCounts(body.counts ?? {})
      setSelectedKeys([])
      openPendingPath(files)
    } catch {
      if (!current()) return
      setRows([])
      setSelectedKeys([])
      setNotice({ text: '文件列表加载失败，请重试', kind: 'danger' })
    }
  }, [view, keyword, kind, role, path, openPendingPath])

  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    aliveRef.current = true
    void load()
    return () => {
      aliveRef.current = false
    }
  }, [load])

  const refreshImports = useCallback(async () => {
    if (!aliveRef.current) return
    const fn = window.keeper?.library?.importTasks
    if (typeof fn !== 'function') return
    try {
      const raw = await fn()
      const tasks = Array.isArray(raw) ? raw : []
      if (!aliveRef.current) return
      // 500ms 常开轮询：任务摘要没变就保留旧引用，避免整页重渲染
      setImportTasks((prev) => (sameImportTasks(prev, tasks) ? prev : tasks))
      const active = tasks.some((task) => ACTIVE_PHASES.includes(task.phase))
      if (active) {
        activeImportRef.current = true
        return
      }
      if (activeImportRef.current) {
        activeImportRef.current = false
        void loadRef.current()
      }
    } catch {
      // 桥调用失败不打断页面
    }
  }, [])

  // 500ms 固定节拍常开：卸载即停由 usePolling 的 cleanup 保证
  usePolling(
    async () => {
      await refreshImports()
    },
    500,
    true,
  )

  useEffect(() => {
    const onDrop = window.keeper?.library?.onDrop
    if (typeof onDrop !== 'function') return
    let off: (() => void) | void
    try {
      off = onDrop(() => {
        if (!aliveRef.current) return
        void refreshImports()
      })
    } catch {
      return
    }
    return () => {
      if (typeof off === 'function') {
        try {
          off()
        } catch {
          // 卸载时注销失败不影响页面
        }
      }
    }
  }, [refreshImports])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (modal !== null) {
        // 与旧 ui.js:162-187 一致：Esc 取消、Enter 确认；对话框在最上层，不再处理背后页面的快捷键
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          cancelModal()
          return
        }
        if (event.key === 'Enter') {
          if (event.isComposing || event.keyCode === 229) return
          event.preventDefault()
          event.stopPropagation()
          submitModal()
        }
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        const input = searchRef.current
        if (input !== null) {
          input.focus()
          input.select()
        }
        return
      }
      if (event.key !== 'Escape') return
      if (drawerOpen) {
        if (selectedKeys.length > 0) {
          setSelectedKeys([])
          return
        }
        closeDrawer()
        return
      }
      if (selectedKeys.length > 0) {
        setSelectedKeys([])
        return
      }
      if (keyword !== '') setKeyword('')
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [modal, drawerOpen, selectedKeys, keyword, closeDrawer])

  const activeRows = view === 'byIp' ? ips : view === 'byPerson' ? people : rows
  const selectedRows = useMemo(() => {
    if (selectedKeys.length === 0) return []
    const picked = new Set(selectedKeys)
    return activeRows.filter((row) => picked.has(rowKey(row)))
  }, [activeRows, selectedKeys])

  const selectable = view !== 'byPerson'
  const selectedCount = selectedRows.length
  const selectedBytes = selectedRows.reduce((sum, row) => sum + (rawSize(row) ?? 0), 0)
  const showBulkBar = view !== 'byPerson' && selectedCount > 0
  const allSelected = selectable && activeRows.length > 0 && activeRows.every((row) => selectedKeys.includes(rowKey(row)))

  const hasFilter = keyword.trim() !== '' || (view !== 'byPerson' && kind !== 'all') || (view === 'byPerson' && role !== 'all')
  const emptyText = useMemo(() => {
    if (activeRows.length > 0) return ''
    if (rootLost) return ROOT_LOST_TEXT
    if (hasFilter) {
      if (view === 'byPerson') return '没有符合条件的人物'
      if (view === 'byIp') return '没有符合条件的作品'
      return '没有符合条件的文件'
    }
    if (view === 'byPerson') return '还没有人物：在作品详情里补上演员 / 导演 / 角色后，这里就能按人查看'
    if (view === 'byIp') return '还没有作品：添加文件后会按名称自动归并'
    return '还没有内容，拖文件进来或点「添加文件」'
  }, [activeRows.length, rootLost, hasFilter, view])

  const drawerTitle =
    drawerMode === 'file'
      ? drawerFile !== null
        ? fileTitle(drawerFile)
        : ''
      : drawerMode === 'ip'
        ? asString(drawerIp?.title)
        : asString(drawerPerson?.name)
  const drawerSubtitle =
    drawerMode === 'file' ? asString(drawerFile?.path) : drawerMode === 'ip' ? asString(drawerIp?.id) : rolesText(drawerPerson?.roles)
  let drawerMeta = ''
  if (drawerMode === 'file' && drawerFile !== null) {
    drawerMeta = `${asString(drawerFile.kind)} · ${asString(drawerFile.format)} · ${fmtBytes(rawSize(drawerFile))} · ${asString(drawerFile.state)}`
  } else if (drawerMode === 'ip' && drawerIp !== null) {
    const ipKind = asString(drawerIp.kind)
    drawerMeta = `${IP_KIND_LABEL[ipKind] ?? ipKind} · 物料 ${asNumber(drawerIp.material_count)} · ${fmtBytes(rawSize(drawerIp))}`
  } else if (drawerMode === 'person' && drawerPerson !== null) {
    drawerMeta = `作品 ${asNumber(drawerPerson.work_count)}`
  }

  const showCredits = drawerMode === 'ip'
  const showMaterials = drawerMode === 'ip'
  const showWorks = drawerMode === 'person'
  const showActions = drawerMode === 'file' || drawerMode === 'ip'

  function changeView(next: View) {
    if (next === view) return
    setSelectedKeys([])
    setSearchParams({ view: next }, { replace: true })
  }

  function changeKind(next: string) {
    if (next === kind) return
    setSelectedKeys([])
    setKind(next)
  }

  function changeRole(next: string) {
    if (next === role) return
    setSelectedKeys([])
    setRole(next)
  }

  function changeKeyword(next: string) {
    setSelectedKeys([])
    setKeyword(next)
  }

  function toggleRow(key: string) {
    if (key === '') return
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]))
  }

  function toggleAll() {
    if (!selectable) return
    const keys = activeRows.map(rowKey).filter((key) => key !== '')
    setSelectedKeys((prev) => {
      const all = keys.length > 0 && keys.every((key) => prev.includes(key))
      return all ? [] : keys
    })
  }

  function openRow(row: Row) {
    if (view === 'byIp') void openIpDrawer(row)
    else if (view === 'byPerson') void openPersonDrawer(row)
    else openFileDrawer(row)
  }

  function confirmDialog(opts: ConfirmOpts): Promise<boolean> {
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

  function creditDialog(title: string): Promise<{ role: string; name: string } | null> {
    return new Promise((resolve) => {
      setModal({ kind: 'credit', title, okText: '保存', role: 'actor', name: '', error: '', resolve })
    })
  }

  function cancelModal() {
    if (modal === null) return
    if (modal.kind === 'confirm') modal.resolve(false)
    else if (modal.kind === 'credit') modal.resolve(null)
    else modal.resolve()
    setModal(null)
  }

  function submitModal() {
    if (modal === null) return
    if (modal.kind === 'credit') {
      const name = modal.name.trim()
      if (name === '') {
        setModal({ ...modal, error: '请填写姓名' })
        return
      }
      modal.resolve({ role: modal.role, name })
      setModal(null)
      return
    }
    if (modal.kind === 'confirm') modal.resolve(true)
    else modal.resolve()
    setModal(null)
  }

  async function openInShell(target: string) {
    const openPath = window.keeper?.shell?.openPath
    try {
      if (typeof openPath === 'function') {
        const ok = await openPath(target)
        if (!ok) showToast('没能打开目录，请检查路径是否还存在', 'error')
        return
      }
      const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
      if (clipboard !== undefined && typeof clipboard.writeText === 'function') {
        await clipboard.writeText(target)
        showToast('已复制路径', 'ok')
        return
      }
      showToast('当前环境不能打开目录', 'warn')
    } catch {
      showToast('没能打开目录，请检查路径是否还存在', 'error')
    }
  }

  async function reselectRoot() {
    const pick = window.keeper?.file?.pickFolder
    if (typeof pick !== 'function') {
      setNotice({ text: '当前环境不支持系统选择器，请在概览页重新选择目录', kind: 'warn' })
      return
    }
    let picked: string | null = null
    try {
      picked = await pick()
    } catch {
      setNotice({ text: '无法打开系统选择器，请重试', kind: 'danger' })
      return
    }
    if (typeof picked !== 'string' || picked === '') {
      setNotice({ text: '已取消选择目录', kind: 'info' })
      return
    }
    try {
      const res = await api('/api/config/resource-root', {
        method: 'POST',
        body: JSON.stringify({ path: picked }),
      })
      const body = (await res.json().catch(() => ({}))) as { message?: string }
      if (!res.ok) {
        setNotice({ text: body.message ?? '目录保存失败，请重试', kind: 'danger' })
        return
      }
      setRootLost(false)
      setNotice(null)
      await loadRef.current()
    } catch {
      setNotice({ text: '目录保存失败，请重试', kind: 'danger' })
    }
  }

  async function handleAddFile() {
    const bridge = window.keeper
    const pick = bridge?.file?.pickFiles
    if (typeof pick !== 'function') {
      setNotice({ text: '把文件拖进资源页，或直接放进资源目录的 media 子目录', kind: 'warn' })
      return
    }
    try {
      const paths = await pick()
      if (!Array.isArray(paths) || paths.length === 0) return
      setNotice(null)
      const importFiles = bridge?.library?.importFiles
      if (typeof importFiles !== 'function') {
        setNotice({ text: '导入失败：导入服务没有响应', kind: 'danger' })
        return
      }
      const task = await importFiles(paths)
      if (task === null || task === undefined) {
        setNotice({ text: '导入失败：导入服务没有响应', kind: 'danger' })
        return
      }
      await refreshImports()
    } catch {
      setNotice({ text: '导入失败，请稍后重试', kind: 'danger' })
    }
  }

  async function handleCancelImport(id: string) {
    const cancel = window.keeper?.library?.cancelImport
    try {
      if (typeof cancel === 'function') await cancel(id)
    } catch {
      setNotice({ text: '取消导入失败，请稍后重试', kind: 'danger' })
    }
    await refreshImports()
  }

  function handleOpenSelectedDir() {
    if (view !== 'byFile') return
    const first = selectedRows[0]
    if (first === undefined) return
    const target = asString(first.path)
    if (target === '') return
    void openInShell(resolveAbs(root, target))
  }

  function handleDrawerOpen() {
    if (drawerMode !== 'file' || drawerFile === null) return
    const target = asString(drawerFile.path)
    if (target === '') return
    void openInShell(resolveAbs(root, target))
  }

  async function deletePaths(paths: string[], successText: string) {
    if (paths.length === 0) return
    try {
      const res = await api('/api/library/delete', {
        method: 'POST',
        body: JSON.stringify({ paths }),
      })
      if (!res.ok) {
        await alertDialog('删除失败', '删除请求没有成功，磁盘文件未改动，请稍后重试。')
        return
      }
      const body = (await res.json().catch(() => ({}))) as { failures?: unknown[] }
      await loadRef.current()
      if (Array.isArray(body.failures) && body.failures.length > 0) {
        await alertDialog('删除未完成', `有 ${body.failures.length} 项删除失败，可重试`)
      } else {
        showToast(successText)
      }
    } catch {
      await alertDialog('删除失败', '删除请求没有成功，磁盘文件未改动，请稍后重试。')
    }
  }

  async function handleDelete() {
    const selected = selectedRows
    if (selected.length === 0) return

    if (view === 'byIp') {
      const paths: string[] = []
      for (const ip of selected) {
        const id = asString(ip.id)
        if (id === '') continue
        try {
          const res = await api(`/api/library/ip/${encodeURIComponent(id)}`)
          if (!res.ok) continue
          const detail = (await res.json().catch(() => ({}))) as IpDetail
          for (const material of detail.materials ?? []) {
            const materialPath = asString(material.path)
            if (materialPath !== '') paths.push(materialPath)
          }
        } catch {
          // 单个作品详情失败时继续处理其它作品
        }
      }
      if (paths.length === 0) {
        await alertDialog('没有可删的物料', '选中的作品没有物料可删，作品记录会保留')
        return
      }
      const ok = await confirmDialog({
        title: '删除整个作品',
        message: `删除 ${selected.length} 个作品下的 ${paths.length} 个文件？\n会同时删除磁盘文件，不可撤销。`,
        okText: '删除',
        danger: true,
      })
      if (!ok) return
      await deletePaths(paths, `已删除 ${paths.length} 个文件`)
      return
    }

    const rowsSelected = selected
    const bytes = rowsSelected.reduce((sum, row) => sum + (rawSize(row) ?? 0), 0)
    const ok = await confirmDialog({
      title: '删除文件',
      message: `删除 ${rowsSelected.length} 项（合计 ${fmtBytes(bytes)}）？\n会同时删除磁盘文件，不可撤销。`,
      okText: '删除',
      danger: true,
    })
    if (!ok) return
    const paths = rowsSelected.map((row) => asString(row.path)).filter((item) => item !== '')
    await deletePaths(paths, `已删除 ${rowsSelected.length} 项 · ${fmtBytes(bytes)}`)
  }

  async function handleRebuild() {
    if (rebuilding) return
    const ok = await confirmDialog({
      title: '重建索引',
      message: '会重新归并作品并重建分片，期间统计与列表可能短暂变化。继续？',
      okText: '重建',
    })
    if (!ok) return
    setRebuilding(true)
    let success = false
    try {
      const res = await api('/api/library/rebuild-shards', { method: 'POST', body: '{}' })
      if (!res.ok) {
        await alertDialog('重建失败', '索引没有重建，请稍后重试。')
        return
      }
      showToast('索引已重建')
      success = true
    } catch {
      await alertDialog('重建失败', '索引没有重建，请稍后重试。')
    } finally {
      setRebuilding(false)
    }
    if (success) await loadRef.current()
  }

  async function handleDrawerRemove() {
    if (drawerMode !== 'file' || drawerFile === null) return
    const target = asString(drawerFile.path)
    if (target === '') return
    const ok = await confirmDialog({
      title: '从库中移除',
      message: `把 ${baseName(target)} 从库里移除？\n只删索引，不删磁盘文件。`,
      okText: '移除',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api('/api/library/remove-from-index', {
        method: 'POST',
        body: JSON.stringify({ paths: [target] }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string }
        await alertDialog('移除失败', body.message ?? '索引没有移除，请稍后重试。')
        return
      }
      closeDrawer()
      await loadRef.current()
    } catch {
      await alertDialog('移除失败', '索引没有移除，请稍后重试。')
    }
  }

  async function handleAddCredit() {
    if (drawerMode !== 'ip' || drawerIp === null) return
    const ipId = asString(drawerIp.id)
    if (ipId === '') return
    const values = await creditDialog('添加人物')
    if (values === null) return
    try {
      const res = await api('/api/library/credits', {
        method: 'POST',
        body: JSON.stringify({ ipId, name: values.name, role: values.role }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        await alertDialog('保存失败', body.error === 'E_IP_NOT_FOUND' ? '这个作品已不存在' : '保存失败，请重试')
        return
      }
      if (drawerIp !== null) await openIpDrawer(drawerIp)
    } catch {
      await alertDialog('保存失败', '保存失败，请重试')
    }
  }

  async function handleRemoveCredit(credit: CreditRow) {
    if (drawerMode !== 'ip' || drawerIp === null) return
    const ipId = asString(drawerIp.id)
    const personId = asString(credit.person_id ?? (credit as { personId?: unknown }).personId)
    const creditRole = asString(credit.role)
    const name = asString(credit.name) || '这条人物关系'
    if (ipId === '' || personId === '') return
    const ok = await confirmDialog({
      title: '移除人物',
      message: `把「${name}」从这个作品里移除？只删这段关系，不影响资源文件。`,
      okText: '移除',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api(
        `/api/library/credits?ipId=${encodeURIComponent(ipId)}&personId=${encodeURIComponent(personId)}&role=${encodeURIComponent(creditRole)}`,
        { method: 'DELETE' },
      )
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string }
        await alertDialog('移除失败', body.message ?? '关系可能已不存在，请重开抽屉后再试。')
        return
      }
      showToast('已移除')
      if (drawerIp !== null) await openIpDrawer(drawerIp)
    } catch {
      await alertDialog('移除失败', '关系可能已不存在，请重开抽屉后再试。')
    }
  }

  const ipCredits = ipDetail?.credits ?? []
  const ipMaterials = ipDetail?.materials ?? []
  const personWorks = personDetail?.works ?? []

  return (
    <div
      data-testid="page.library"
      style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
    >
      <div className="main" data-testid="library.main">
        <header className="topbar">
          <div>
            <h1>资源管理</h1>
          </div>
          <div className="top-actions">
            <button
              type="button"
              className="btn ghost"
              data-testid="library.rebuild"
              disabled={rebuilding}
              onClick={() => void handleRebuild()}
            >
              {rebuilding ? '重建中…' : '重建索引'}
            </button>
            <button
              type="button"
              className="btn primary"
              data-testid="library.add-file"
              onClick={() => void handleAddFile()}
            >
              添加文件
            </button>
          </div>
        </header>

        <p
          className={`notice${notice !== null ? ` show${notice.kind === 'warn' ? ' warn' : notice.kind === 'info' ? ' info' : ''}` : ''}`}
          data-testid="library.notice"
          role="status"
        >
          {notice?.text ?? ''}
        </p>

        <section className="imports" data-testid="library.imports" hidden={importTasks.length === 0}>
          <div className="meta">本次导入</div>
          <div className="imports-list" data-testid="library.imports-list">
            <ImportCards tasks={importTasks} onCancel={(id) => void handleCancelImport(id)} />
          </div>
        </section>

        <div className="stats row" data-testid="library.stats-library">
          <div className="stat">
            <div className="label">已用</div>
            <div className="value">{fmtBytes(summary?.usedBytes)}</div>
            <div className="hint">资源目录占用</div>
          </div>
          <div className="stat">
            <div className="label">可释放</div>
            <div className="value">{fmtBytes(summary?.reclaimableBytes)}</div>
            <div className="hint">孤立与重复</div>
          </div>
          <div className="stat cyan">
            <div className="label">作品</div>
            <div className="value">{summary?.ipCount ?? 0}</div>
            <div className="hint">按作品归并</div>
          </div>
          <div className="stat">
            <div className="label">文件</div>
            <div className="value">{summary?.fileCount ?? 0}</div>
            <div className="hint">已进索引</div>
          </div>
        </div>

        <div className="toolbar">
          <label className="search">
            <input
              ref={searchRef}
              type="search"
              data-testid="library.search"
              placeholder="搜作品名或文件名"
              value={keyword}
              onChange={(event) => changeKeyword(event.target.value)}
            />
            <span className="kbd">Ctrl+F</span>
          </label>
          <div className="chips" data-testid="library.kind-chips" hidden={view === 'byPerson'}>
            {KIND_FILTERS.map((value) => (
              <button
                key={value}
                type="button"
                className={`chip${kind === value ? ' active' : ''}`}
                data-value={value}
                aria-pressed={kind === value}
                onClick={() => changeKind(value)}
              >
                {KIND_LABEL[value]}
                {counts !== null ? (
                  <>
                    {' '}
                    <b>{counts[value] ?? 0}</b>
                  </>
                ) : null}
              </button>
            ))}
          </div>
          <div className="seg" data-testid="library.view-chips">
            {VIEWS.map((item) => (
              <button
                key={item}
                type="button"
                className={`chip${view === item ? ' active' : ''}`}
                data-value={item}
                aria-pressed={view === item}
                onClick={() => changeView(item)}
              >
                {VIEW_LABEL[item]}
              </button>
            ))}
          </div>
          <span className="meta" data-testid="library.view">
            {VIEW_LABEL[view]}
          </span>
        </div>

        <div className="toolbar" data-testid="library.role-bar" hidden={view !== 'byPerson'}>
          <span className="meta">身份</span>
          <div className="chips" data-testid="library.role-chips">
            {ROLE_FILTERS.map((value) => (
              <button
                key={value}
                type="button"
                className={`chip${role === value ? ' active' : ''}`}
                data-value={value}
                aria-pressed={role === value}
                onClick={() => changeRole(value)}
              >
                {value === 'all' ? '全部' : ROLE_LABEL[value]}
                {roleCounts !== null ? (
                  <>
                    {' '}
                    <b>{roleCounts[value] ?? 0}</b>
                  </>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        <div className="tablewrap">
          <div data-testid="library.table-library">
            <table>
              <thead>
                <tr>
                  {selectable ? (
                    <th className="sel">
                      <input
                        type="checkbox"
                        aria-label="全选"
                        checked={allSelected}
                        ref={(el) => {
                          if (el !== null) el.indeterminate = selectedCount > 0 && !allSelected
                        }}
                        onChange={toggleAll}
                      />
                    </th>
                  ) : null}
                  {view === 'byIp' ? (
                    <>
                      <th>作品名</th>
                      <th>类型</th>
                      <th className="num">物料数</th>
                      <th className="num">时长</th>
                      <th className="num">大小</th>
                      <th>更新时间</th>
                      <th>操作</th>
                    </>
                  ) : view === 'byPerson' ? (
                    <>
                      <th>人物</th>
                      <th>身份</th>
                      <th className="num">作品数</th>
                      <th>更新时间</th>
                      <th>操作</th>
                    </>
                  ) : (
                    <>
                      <th>文件名</th>
                      <th>类型</th>
                      <th>语言</th>
                      <th className="num">大小</th>
                      <th>状态</th>
                      <th>角色</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {activeRows.map((row, index) => {
                  const key = rowKey(row)
                  const selected = key !== '' && selectedKeys.includes(key)
                  return (
                    <tr
                      key={`${key !== '' ? key : 'row'}-${index}`}
                      data-row-id={key}
                      className={selected ? 'sel' : undefined}
                      onDoubleClick={() => openRow(row)}
                    >
                      {selectable ? (
                        <td className="sel">
                          <input
                            type="checkbox"
                            aria-label="选择"
                            checked={selected}
                            onChange={() => toggleRow(key)}
                          />
                        </td>
                      ) : null}
                      {view === 'byIp' ? (
                        <>
                          <td>
                            <NameCell title={asString(row.title)} year={row.year} meta={asString(row.id)} />
                          </td>
                          <td>
                            <span className="badge cyan">
                              {IP_KIND_LABEL[asString(row.kind)] ?? asString(row.kind)}
                            </span>
                          </td>
                          <td className="num">{asNumber(row.material_count)}</td>
                          <td className="num">—</td>
                          <td className="num">{fmtBytes(rawSize(row))}</td>
                          <td>{fmtTime(row.updated_at)}</td>
                          <td>
                            <button
                              type="button"
                              className="btn sm ghost"
                              data-open-ip={asString(row.id)}
                              onClick={() => void openIpDrawer(row)}
                            >
                              查看
                            </button>
                          </td>
                        </>
                      ) : view === 'byPerson' ? (
                        <>
                          <td>
                            <NameCell title={asString(row.name)} />
                          </td>
                          <td>
                            <RoleBadges roles={row.roles} />
                          </td>
                          <td className="num">{asNumber(row.work_count)}</td>
                          <td>{fmtTime(row.updated_at)}</td>
                          <td>
                            <button
                              type="button"
                              className="btn sm ghost"
                              data-open-person={asString(row.id)}
                              onClick={() => void openPersonDrawer(row)}
                            >
                              查看
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td>
                            <NameCell title={fileTitle(row)} meta={asString(row.path)} />
                          </td>
                          <td>
                            <span className="badge cyan">{asString(row.kind)}</span>
                          </td>
                          <td>{asString(row.lang) !== '' ? asString(row.lang) : '—'}</td>
                          <td className="num">{fmtBytes(rawSize(row))}</td>
                          <td>
                            <StatusBadge row={row} />
                          </td>
                          <td>{asString(row.role)}</td>
                        </>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="empty" data-testid="library.empty" hidden={activeRows.length > 0}>
            {emptyText}
          </p>
          {rootLost ? (
            <div style={{ textAlign: 'center', paddingBottom: 20 }}>
              <button
                type="button"
                className="btn primary"
                data-testid="library.reselect"
                onClick={() => void reselectRoot()}
              >
                重新选择目录
              </button>
            </div>
          ) : null}
        </div>

        <div className={`selbar${selectedCount > 0 ? ' on' : ''}`} data-testid="library.selection">
          <span data-testid="library.selection-text">
            已选 {selectedCount} 项 · 合计 {fmtBytes(selectedBytes)}
          </span>
          {showBulkBar ? (
            <span className="meta" data-testid="library.bulk-bar">
              批量操作
            </span>
          ) : null}
          <div className="grow">
            <button
              type="button"
              className="btn sm ghost"
              data-testid="library.open-dir"
              disabled={view !== 'byFile'}
              title={view === 'byFile' ? '' : '切到「按文件」后才能打开所在目录'}
              onClick={handleOpenSelectedDir}
            >
              打开所在目录
            </button>
            <button
              type="button"
              className="btn sm danger"
              data-testid="library.delete"
              onClick={() => void handleDelete()}
            >
              删除
            </button>
            <button
              type="button"
              className="btn sm ghost"
              data-testid="library.clear"
              onClick={() => setSelectedKeys([])}
            >
              取消
            </button>
          </div>
        </div>

        <aside
          className={`drawer${drawerOpen ? ' on' : ''}`}
          data-testid="library.drawer"
          role="dialog"
          aria-modal="true"
          aria-hidden={!drawerOpen}
          hidden={!drawerOpen}
        >
          <div className="drawer-head">
            <div>
              <h3>{drawerTitle}</h3>
              <div className="s">{drawerSubtitle}</div>
            </div>
            <button type="button" className="btn sm ghost x" onClick={closeDrawer}>
              关闭
            </button>
          </div>
          <div className="drawer-body">
            <div data-testid="library.file-drawer" hidden={!(drawerOpen && drawerMode === 'file')}>
              {drawerFile !== null ? (
                <div className="dsec">
                  <h4>文件</h4>
                  <div className="name">{fileTitle(drawerFile)}</div>
                  <div className="meta">{asString(drawerFile.path)}</div>
                </div>
              ) : null}
            </div>
            <div className="dsec">
              <h4>信息</h4>
              <p className="meta" data-testid="library.drawer-meta">
                {drawerMeta}
              </p>
            </div>
            <div className="dsec" data-testid="library.sec-credits" hidden={!showCredits}>
              <h4>人物</h4>
              <div data-testid="library.drawer-credits">
                {drawerMode === 'ip' ? (
                  ipLoading ? (
                    <p className="meta">加载中…</p>
                  ) : ipError !== '' ? (
                    <p className="empty">{ipError}</p>
                  ) : ipCredits.length === 0 ? (
                    <p className="meta">还没有人物关系</p>
                  ) : (
                    ipCredits.map((credit, index) => (
                      <div
                        className="mrow"
                        key={`${asString(credit.person_id)}-${asString(credit.role)}-${index}`}
                      >
                        <span className="badge">{ROLE_LABEL[asString(credit.role)] ?? asString(credit.role)}</span>
                        <span>{asString(credit.name)}</span>
                        <button
                          type="button"
                          className="linkbtn danger"
                          data-remove-credit={asString(credit.person_id)}
                          data-role={asString(credit.role)}
                          onClick={() => void handleRemoveCredit(credit)}
                        >
                          移除
                        </button>
                      </div>
                    ))
                  )
                ) : null}
              </div>
              <button
                type="button"
                className="btn sm ghost"
                data-testid="library.add-credit"
                hidden={drawerMode !== 'ip'}
                onClick={() => void handleAddCredit()}
              >
                添加人物
              </button>
            </div>
            <div className="dsec" data-testid="library.sec-materials" hidden={!showMaterials}>
              <h4>物料</h4>
              <div data-testid="library.drawer-materials">
                {drawerMode === 'ip' ? (
                  ipLoading ? (
                    <p className="meta">加载中…</p>
                  ) : ipError !== '' ? (
                    <p className="empty">{ipError}</p>
                  ) : ipMaterials.length === 0 ? (
                    <p className="empty">这个作品还没有物料</p>
                  ) : (
                    ipMaterials.map((material, index) => (
                      <div className="mrow" key={`${asString(material.path)}-${index}`}>
                        <div>
                          <NameCell title={fileTitle(material)} meta={asString(material.path)} />
                        </div>
                        <span className="grow">{fmtBytes(rawSize(material))}</span>
                      </div>
                    ))
                  )
                ) : null}
              </div>
            </div>
            <div className="dsec" data-testid="library.sec-works" hidden={!showWorks}>
              <h4>作品</h4>
              <div data-testid="library.drawer-works">
                {drawerMode === 'person' ? (
                  personLoading ? (
                    <p className="meta">加载中…</p>
                  ) : personError !== '' ? (
                    <p className="empty">{personError}</p>
                  ) : personWorks.length === 0 ? (
                    <p className="empty">还没有作品</p>
                  ) : (
                    personWorks.map((work, index) => (
                      <div className="mrow" key={`${asString(work.id)}-${index}`}>
                        <div>
                          <NameCell
                            title={asString(work.title)}
                            year={work.year}
                            meta={IP_KIND_LABEL[asString(work.kind)] ?? asString(work.kind)}
                          />
                        </div>
                        <span className="grow">{rolesText(work.roles)}</span>
                      </div>
                    ))
                  )
                ) : null}
              </div>
            </div>
            <div className="dsec" data-testid="library.sec-actions" hidden={!showActions}>
              <h4>操作</h4>
              <div className="chips">
                <button
                  type="button"
                  className="btn sm"
                  data-testid="library.drawer-open"
                  disabled={drawerMode !== 'file'}
                  onClick={handleDrawerOpen}
                >
                  打开所在目录
                </button>
                <button
                  type="button"
                  className="btn sm danger"
                  data-testid="library.drawer-remove"
                  hidden={drawerMode !== 'file'}
                  onClick={() => void handleDrawerRemove()}
                >
                  从库中移除
                </button>
              </div>
              <p className="hintline">从库中移除只删索引，不删磁盘文件。</p>
            </div>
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
              {modal.kind === 'credit' ? (
                <>
                  <div className="field">
                    <label htmlFor="library-credit-role">身份</label>
                    <div className="inp sel">
                      <select
                        id="library-credit-role"
                        autoFocus
                        value={modal.role}
                        onChange={(event) => setModal({ ...modal, role: event.target.value })}
                      >
                        {['actor', 'director', 'character', 'author', 'voicer'].map((value) => (
                          <option key={value} value={value}>
                            {ROLE_LABEL[value]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="library-credit-name">姓名</label>
                    <div className="inp">
                      <input
                        id="library-credit-name"
                        value={modal.name}
                        placeholder="演员 / 导演 / 角色名"
                        onChange={(event) => setModal({ ...modal, name: event.target.value, error: '' })}
                      />
                    </div>
                  </div>
                  {modal.error !== '' ? <p className="error show">{modal.error}</p> : null}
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
                  autoFocus={modal.kind !== 'credit'}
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
