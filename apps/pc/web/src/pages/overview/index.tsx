// src/pages/overview/index.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import type { HTMLAttributes, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useNavigate } from '@umijs/max'
import { Alert, App as AntdApp, Button, Card, Empty, Statistic, Table } from 'antd'
import type { TableColumnsType } from 'antd'
import { api } from '@/services/api'

interface ConfigResp {
  resourceRoot?: string | null
  settings?: { resourcePath?: string | null }
}

interface Summary {
  usedBytes?: number
  reclaimableBytes?: number
  diskTotalBytes?: number | null
  ipCount?: number
  fileCount?: number
}

interface FileRow {
  id?: string
  path: string
  kind?: string
  size_bytes?: number
  updated_at?: number
}

interface FilesResp {
  items?: FileRow[]
}

interface CrawlerOverview {
  jobs?: { running?: number; queued?: number; failed?: number }
  pendingResults?: number
}

interface DevicesResp {
  devices?: unknown[]
  items?: unknown[]
}

interface SessionResp {
  authenticated?: boolean
}

type ToastKind = 'ok' | 'error' | 'warn'

interface SyncState {
  text: string
  value: string
  hint: string
}

const EMPTY_SYNC: SyncState = { text: '—', value: '—', hint: '设备与登录' }

const TOAST_KEY = 'overview-toast'

function fmtBytes(n: number | undefined): string {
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

function activateOnKey(event: ReactKeyboardEvent<HTMLDivElement>, run: () => void) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  run()
}

export default function Overview() {
  const navigate = useNavigate()
  const { message } = AntdApp.useApp()
  const alive = useRef(true)

  const [configLoaded, setConfigLoaded] = useState(false)
  const [root, setRoot] = useState('')
  const [guideErr, setGuideErr] = useState('')
  const [recentErr, setRecentErr] = useState('')
  const [summary, setSummary] = useState<Summary | null>(null)
  const [recent, setRecent] = useState<FileRow[]>([])
  const [recentLoaded, setRecentLoaded] = useState(false)
  const [pending, setPending] = useState('0')
  const [tasks, setTasks] = useState('—')
  const [sync, setSync] = useState<SyncState>(EMPTY_SYNC)

  const showToast = useCallback((text: string, kind: ToastKind = 'ok') => {
    message.open({
      content: text,
      type: kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : 'success',
      key: TOAST_KEY,
      duration: 2.6,
    })
  }, [message])

  useEffect(() => () => {
    message.destroy(TOAST_KEY)
  }, [message])

  const loadSync = useCallback(async () => {
    let loggedIn = false
    try {
      const res = await api('/api/auth/session')
      if (res.ok) {
        const session = (await res.json().catch(() => ({}))) as SessionResp
        loggedIn = session.authenticated === true
      }
    } catch {
      loggedIn = false
    }
    if (!alive.current) return
    try {
      // 不能拿 getJson 的兜底 {} 当结果：接口失败会变成「0 台已绑定」
      const res = await api('/api/devices')
      if (!alive.current) return
      if (!res.ok) {
        setSync({ text: '同步摘要加载失败', value: '—', hint: '同步摘要加载失败' })
        return
      }
      const body = (await res.json().catch(() => ({}))) as DevicesResp
      if (!alive.current) return
      const devices = body.devices ?? body.items ?? []
      const login = loggedIn ? '本机已登录' : '未登录'
      setSync({ text: `${devices.length} 台已绑定 · ${login}`, value: `${devices.length} 台`, hint: login })
    } catch {
      if (alive.current) setSync({ text: '同步摘要加载失败', value: '—', hint: '同步摘要加载失败' })
    }
  }, [])

  const load = useCallback(async () => {
    let nextRoot = ''
    let configRead = false
    try {
      const res = await api('/api/config')
      if (!res.ok) {
        // 401 交给守卫跳登录，这里不显示引导错误
        if (res.status === 401 || !alive.current) return
        setGuideErr('无法读取配置，可重试')
      } else {
        configRead = true
        const cfg = (await res.json().catch(() => ({}))) as ConfigResp
        const picked = cfg.resourceRoot ?? cfg.settings?.resourcePath
        if (typeof picked === 'string') nextRoot = picked
      }
    } catch {
      if (!alive.current) return
      setGuideErr('无法读取配置，可重试')
    }
    if (!alive.current) return
    setConfigLoaded(true)
    setRoot(nextRoot)
    if (!configRead) return

    setGuideErr('')
    if (nextRoot === '') return

    // 每次刷新先清旧错误，避免上次失败的红字一直挂着
    setRecentErr('')

    try {
      const res = await api('/api/library/summary')
      if (!alive.current) return
      if (!res.ok) {
        setRecentErr('统计加载失败，可重试')
      } else {
        const data = (await res.json().catch(() => ({}))) as Summary
        if (!alive.current) return
        setSummary(data)
      }
    } catch {
      if (alive.current) setRecentErr('统计加载失败，可重试')
    }

    try {
      const res = await api('/api/library/files?onlyProbed=1&sort=updated&pageSize=10')
      if (!alive.current) return
      if (!res.ok) {
        setRecentErr('最近入库加载失败')
      } else {
        const data = (await res.json().catch(() => ({}))) as FilesResp
        if (!alive.current) return
        setRecent(Array.isArray(data.items) ? data.items : [])
        setRecentLoaded(true)
      }
    } catch {
      if (alive.current) setRecentErr('最近入库加载失败')
    }

    // 任务卡与待确认卡和抓取页同源：都看 crawler overview，不再读恒为 0 的 library summary
    try {
      const res = await api('/api/crawler/overview')
      if (!alive.current) return
      if (res.status === 503) {
        setPending('—')
        setTasks('抓取服务未启动')
      } else if (!res.ok) {
        setPending('—')
        setTasks('抓取摘要加载失败')
      } else {
        const body = (await res.json().catch(() => ({}))) as CrawlerOverview
        if (!alive.current) return
        const counts = body.jobs ?? {}
        const pendingCount = body.pendingResults ?? 0
        setPending(String(pendingCount))
        setTasks(
          `运行 ${counts.running ?? 0} · 排队 ${counts.queued ?? 0} · 待确认 ${pendingCount} · 失败 ${counts.failed ?? 0}`,
        )
      }
    } catch {
      if (alive.current) {
        setPending('—')
        setTasks('抓取摘要加载失败')
      }
    }

    await loadSync()
  }, [loadSync])

  useEffect(() => {
    alive.current = true
    void load()
    return () => { alive.current = false }
  }, [load])

  // 从资源页导入后切回概览：聚焦即重载，不用手动刷新
  useEffect(() => {
    const onFocus = () => { void load() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load])

  // Ctrl/Cmd+R 刷新全部块，阻止浏览器刷新语义
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'r') return
      event.preventDefault()
      void load()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [load])

  /** 添加文件：有 preload 直接选文件并起导入，再跳资源页看进度；没有就退回资源页手动加 */
  async function addFiles() {
    const bridge = window.keeper
    const pick = bridge?.file?.pickFiles
    if (bridge === undefined || typeof pick !== 'function') {
      navigate('/library')
      return
    }
    try {
      const paths = await pick()
      if (!Array.isArray(paths) || paths.length === 0) return
      const task = await bridge.library.importFiles(paths)
      if (task === null || task === undefined) {
        showToast('导入服务没有响应，请到资源页重试', 'error')
        return
      }
      navigate('/library')
    } catch {
      showToast('导入失败，请到资源页重试', 'error')
    }
  }

  async function openRoot() {
    let target = root
    try {
      const res = await api('/api/config')
      if (res.ok) {
        const cfg = (await res.json().catch(() => ({}))) as ConfigResp
        const picked = cfg.resourceRoot ?? cfg.settings?.resourcePath
        target = typeof picked === 'string' ? picked : ''
      }
    } catch {
      // 读配置失败时退回页面上一次记录的目录
    }
    if (target === '') {
      showToast('先选择资源目录', 'warn')
      return
    }
    const bridge = window.keeper
    try {
      const opened = bridge?.shell?.openPath ? await bridge.shell.openPath(target) : false
      if (!opened) showToast('没能打开资源目录，请检查路径是否还存在', 'error')
    } catch {
      showToast('没能打开资源目录，请检查路径是否还存在', 'error')
    }
  }

  /** 选择目录与新建目录走同一个系统选择器：pickFolder 本身就带创建目录能力 */
  async function chooseRoot() {
    const pick = window.keeper?.file?.pickFolder
    if (typeof pick !== 'function') {
      setGuideErr('当前环境不支持系统选择器，请在桌面客户端中选择目录')
      return
    }
    let picked: string | null = null
    try {
      picked = await pick()
    } catch {
      setGuideErr('无法打开系统选择器，请重试')
      return
    }
    if (typeof picked !== 'string' || picked === '') return
    try {
      const res = await api('/api/config/resource-root', {
        method: 'POST',
        body: JSON.stringify({ path: picked }),
      })
      const body = (await res.json().catch(() => ({}))) as { message?: string }
      if (!res.ok) {
        setGuideErr(body.message ?? '目录不可用')
        return
      }
      setGuideErr('')
      await load()
    } catch {
      if (alive.current) setGuideErr('目录保存失败，请重试')
    }
  }

  const hasRoot = root !== ''
  const showGuide = configLoaded && !hasRoot
  const storage = summary === null
    ? '—'
    : `已用 ${fmtBytes(summary.usedBytes ?? 0)} · 可释放 ${fmtBytes(summary.reclaimableBytes ?? 0)}`
  const usedHint = summary?.diskTotalBytes ? `磁盘 ${fmtBytes(summary.diskTotalBytes)}` : '磁盘占用'

  const columns: TableColumnsType<FileRow> = [
    {
      title: '名称',
      dataIndex: 'path',
      key: 'name',
      width: '52%',
      render: (_: unknown, row: FileRow) => (
        <>
          <div className="name">{row.path.split('/').pop()}</div>
          <div className="meta">{row.path}</div>
        </>
      ),
    },
    {
      title: '类型',
      dataIndex: 'kind',
      key: 'kind',
      width: '14%',
      render: (kind?: string) => <span className="badge">{kind ?? ''}</span>,
    },
    {
      title: '大小',
      dataIndex: 'size_bytes',
      key: 'size',
      width: '16%',
      align: 'right',
      className: 'num',
      render: (size?: number) => fmtBytes(size),
    },
    {
      title: '时间',
      dataIndex: 'updated_at',
      key: 'updated_at',
      width: '18%',
      render: (updatedAt?: number) => (updatedAt === undefined ? '' : new Date(updatedAt).toLocaleString()),
    },
  ]

  return (
    <div className="main" data-testid="page.overview">
      <section className={`gate${showGuide ? ' show' : ''}`} data-testid="overview.guide">
        <div className="gate-card">
          <div className="big">◈</div>
          <h3>先设置资源目录</h3>
          <p>
            resource 只存你自己的媒体与字幕，不上传、不经过服务器。
            <br />
            没有目录就不会扫描，也不会显示统计。
          </p>
          <div className="acts">
            <Button
              type="primary"
              autoInsertSpace={false}
              data-testid="overview.pick-dir"
              onClick={() => void chooseRoot()}
            >
              选择目录
            </Button>
            <Button
              autoInsertSpace={false}
              data-testid="overview.new-dir"
              onClick={() => void chooseRoot()}
            >
              新建目录
            </Button>
          </div>
          <div data-testid="overview.guide-err">
            {guideErr !== '' ? <Alert className="err-alert" type="error" showIcon message={guideErr} /> : null}
          </div>
        </div>
      </section>

      <div className="toolbar">
        <span className="meta" data-testid="overview.root">资源目录：{hasRoot ? root : '未选择目录'}</span>
        <div className="right">
          <Button
            autoInsertSpace={false}
            data-testid="overview.refresh"
            onClick={() => void load()}
          >
            刷新
          </Button>
          <Button
            autoInsertSpace={false}
            data-testid="overview.add-file"
            onClick={() => void addFiles()}
          >
            添加文件
          </Button>
          <Button autoInsertSpace={false} onClick={() => navigate('/crawler')}>开始抓取</Button>
        </div>
      </div>

      <div className="scroll" data-testid="overview.content">
        <div className="stats" data-testid="overview.cards" style={{ display: hasRoot ? undefined : 'none' }}>
          <Card
            className="stat cyan"
            data-testid="overview.stat-ip"
            data-goto="/library?view=byIp"
            role="link"
            tabIndex={0}
            onClick={() => navigate('/library?view=byIp')}
            onKeyDown={(event) => activateOnKey(event, () => navigate('/library?view=byIp'))}
          >
            <Statistic title="作品" value={summary?.ipCount ?? 0} />
            <div className="hint">按作品归并的物料组</div>
          </Card>
          <Card
            className="stat"
            data-testid="overview.stat-file"
            data-goto="/library?view=byFile"
            role="link"
            tabIndex={0}
            onClick={() => navigate('/library?view=byFile')}
            onKeyDown={(event) => activateOnKey(event, () => navigate('/library?view=byFile'))}
          >
            <Statistic title="文件" value={summary?.fileCount ?? 0} />
            <div className="hint">视频 / 音频 / 字幕 / 歌词</div>
          </Card>
          <Card
            className="stat"
            data-testid="overview.stat-used"
            data-goto="/library"
            role="link"
            tabIndex={0}
            onClick={() => navigate('/library')}
            onKeyDown={(event) => activateOnKey(event, () => navigate('/library'))}
          >
            <Statistic title="已用" value={fmtBytes(summary?.usedBytes ?? 0)} />
            <div className="hint">{usedHint}</div>
          </Card>
          <Card
            className="stat yellow"
            data-testid="overview.stat-pending"
            data-goto="/crawler?tab=pending"
            role="link"
            tabIndex={0}
            onClick={() => navigate('/crawler?tab=pending')}
            onKeyDown={(event) => activateOnKey(event, () => navigate('/crawler?tab=pending'))}
          >
            <Statistic title="待确认" value={pending} />
            <div className="hint">抓取结果待确认</div>
          </Card>
          <Card
            className="stat"
            data-testid="overview.stat-sync"
            data-goto="/sync"
            role="link"
            tabIndex={0}
            onClick={() => navigate('/sync')}
            onKeyDown={(event) => activateOnKey(event, () => navigate('/sync'))}
          >
            <Statistic title="同步" value={sync.value} />
            <div className="hint">{sync.hint}</div>
          </Card>
        </div>

        <div className="cols" data-testid="overview.body" style={{ display: hasRoot ? undefined : 'none' }}>
          <div className="col-main">
            <div className="panel">
              <div className="panel-head" data-testid="overview.head-recent">
                <h3>最近入库</h3>
                <span className="count" data-testid="overview.recent-count">{recent.length}</span>
                <div className="right">
                  <Button size="small" autoInsertSpace={false} onClick={() => navigate('/library')}>查看全部</Button>
                </div>
              </div>
              <div data-testid="overview.recent-err">
                {recentErr !== '' ? <Alert className="err-alert" type="error" showIcon message={recentErr} /> : null}
              </div>
              <div data-testid="overview.table-recent">
                <Table<FileRow>
                  rowKey={(row) => row.id ?? row.path}
                  columns={columns}
                  dataSource={recent}
                  pagination={false}
                  onRow={(row) => ({
                    onClick: () => navigate(`/library?view=byFile&path=${encodeURIComponent(row.path)}`),
                    'data-row-id': row.id ?? row.path,
                  } as HTMLAttributes<HTMLTableRowElement>)}
                />
              </div>
              <div
                className="empty"
                data-testid="overview.recent-empty"
                hidden={!recentLoaded || recent.length > 0}
              >
                <Empty
                  image={false}
                  description={(
                    <Button
                      type="link"
                      autoInsertSpace={false}
                      data-testid="overview.recent-empty-link"
                      onClick={() => navigate('/library')}
                    >
                      还没有内容 · 去资源页添加文件 →
                    </Button>
                  )}
                />
              </div>
            </div>
          </div>

          <div className="col-rail">
            <div className="panel">
              <div className="panel-head" data-testid="overview.head-tasks">
                <h3>后台任务</h3>
                <div className="right">
                  <Button size="small" autoInsertSpace={false} onClick={() => navigate('/crawler')}>全部</Button>
                </div>
              </div>
              <div className="card-body"><p className="meta" data-testid="overview.tasks">{tasks}</p></div>
            </div>
            <div className="panel">
              <div className="panel-head" data-testid="overview.head-sync">
                <h3>同步与设备</h3>
                <div className="right">
                  <Button size="small" autoInsertSpace={false} onClick={() => navigate('/sync')}>管理</Button>
                </div>
              </div>
              <div className="card-body"><p className="meta" data-testid="overview.sync">{sync.text}</p></div>
            </div>
            <div className="panel">
              <div className="panel-head" data-testid="overview.head-storage">
                <h3>存储</h3>
                <div className="right">
                  <Button size="small" autoInsertSpace={false} onClick={() => navigate('/library')}>资源</Button>
                </div>
              </div>
              <div className="card-body"><p className="meta" data-testid="overview.storage">{storage}</p></div>
            </div>
            <div className="panel">
              <div className="panel-head" data-testid="overview.head-quick"><h3>快捷动作</h3></div>
              <div className="card-body chips">
                <Button
                  size="small"
                  autoInsertSpace={false}
                  data-testid="overview.quick-add"
                  onClick={() => void addFiles()}
                >
                  添加文件
                </Button>
                <Button size="small" autoInsertSpace={false} onClick={() => navigate('/crawler')}>开始抓取</Button>
                <Button
                  size="small"
                  autoInsertSpace={false}
                  data-testid="overview.quick-open"
                  onClick={() => void openRoot()}
                >
                  打开资源目录
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
