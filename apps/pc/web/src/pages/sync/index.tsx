// src/pages/sync/index.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { api } from '@/services/api'

interface DeviceRow {
  device_id?: string
  device_name?: string
  public_key?: string
  bound_at?: number
  paused?: number
}

interface RejectRow {
  path: string
  rejectedAt?: number
  sizeBytes?: number
  originDeviceId?: string | null
}

interface QrResp {
  qrSvg?: string
  checkCode?: string | number
  expiresAt?: number
}

interface PairCodeResp {
  pairCode?: string
  message?: string
}

type PairState = 'idle' | 'ready' | 'expired' | 'failed'

interface PairInfo {
  state: PairState
  html: string
  checkCode: string
  expiresAt: number
}

type ToastKind = 'ok' | 'warn' | 'error'

interface ToastState {
  text: string
  kind: ToastKind
}

interface ModalState {
  kind: 'confirm' | 'alert'
  title: string
  message: string
  okText: string
  danger: boolean
  resolve: (ok: boolean) => void
}

const PAIR_CODE_EMPTY = '······'
const NOTICE_NO_ROOT = '尚未选择资源目录，同步不会启动；请先到概览页选择目录'

const railStyle = { '--rail-width': '360px' } as CSSProperties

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

function asString(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  return String(value)
}

export default function Sync() {
  const aliveRef = useRef(true)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [now, setNow] = useState<number>(() => Date.now())
  const [pair, setPair] = useState<PairInfo>({ state: 'idle', html: '', checkCode: '', expiresAt: 0 })
  const [pairBusy, setPairBusy] = useState(false)
  const [pairCode, setPairCode] = useState(PAIR_CODE_EMPTY)
  const [pairResult, setPairResult] = useState('')

  const [devices, setDevices] = useState<DeviceRow[]>([])
  const [rejects, setRejects] = useState<RejectRow[]>([])
  const [rejectedExpanded, setRejectedExpanded] = useState(false)
  const [loggedIn, setLoggedIn] = useState(false)
  const [notice, setNotice] = useState('')

  const [toast, setToast] = useState<ToastState | null>(null)
  const [modal, setModal] = useState<ModalState | null>(null)

  const showToast = useCallback((text: string, kind: ToastKind = 'ok') => {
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

  // 旧 sync.js:176-194：1 秒一跳；到期置过期态并停表，二维码保留在 DOM 里
  useEffect(() => {
    if (pair.state !== 'ready' || pair.expiresAt <= 0) return
    const tick = () => {
      const t = Date.now()
      if (t >= pair.expiresAt) {
        setPair((prev) => (prev.state === 'ready' ? { ...prev, state: 'expired' } : prev))
        return true
      }
      setNow(t)
      return false
    }
    const timer = setInterval(() => {
      if (tick()) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [pair.state, pair.expiresAt])

  async function loadDevices(): Promise<void> {
    try {
      const res = await api('/api/devices')
      if (!aliveRef.current) return
      if (res.status === 401) {
        setDevices([])
        return
      }
      if (!res.ok) {
        setDevices([])
        showToast('设备列表加载失败，请稍后重试', 'error')
        return
      }
      const body = (await res.json().catch(() => ({}))) as { devices?: DeviceRow[]; items?: DeviceRow[] }
      if (!aliveRef.current) return
      const list = Array.isArray(body.devices) ? body.devices : Array.isArray(body.items) ? body.items : []
      setDevices(list)
    } catch {
      if (!aliveRef.current) return
      setDevices([])
      showToast('设备列表加载失败，请稍后重试', 'error')
    }
  }

  async function loadStatus(): Promise<void> {
    let hasRoot = false
    try {
      const res = await api('/api/config')
      if (res.ok) {
        const cfg = (await res.json().catch(() => ({}))) as { resourceRoot?: string | null }
        hasRoot = typeof cfg.resourceRoot === 'string' && cfg.resourceRoot !== ''
      }
    } catch {
      hasRoot = false
    }
    if (!aliveRef.current) return
    setNotice(hasRoot ? '' : NOTICE_NO_ROOT)

    let authed = false
    try {
      const res = await api('/api/auth/session')
      if (res.ok) {
        const session = (await res.json().catch(() => ({}))) as { authenticated?: boolean }
        authed = session.authenticated === true
      }
    } catch {
      authed = false
    }
    if (!aliveRef.current) return
    setLoggedIn(authed)

    await loadDevices()
  }

  async function loadRejected(): Promise<void> {
    try {
      const res = await api('/sync/rejected')
      if (!aliveRef.current) return
      if (res.status === 401) {
        setRejects([])
        return
      }
      if (!res.ok) {
        setRejects([])
        showToast('拒收记录加载失败，请稍后重试', 'error')
        return
      }
      const body = (await res.json().catch(() => ({}))) as { items?: RejectRow[] }
      if (!aliveRef.current) return
      setRejects(Array.isArray(body.items) ? body.items : [])
    } catch {
      if (!aliveRef.current) return
      setRejects([])
      showToast('拒收记录加载失败，请稍后重试', 'error')
    }
  }

  // 旧 sync.js:149-174：先拉二维码（2 分钟），再拉 6 位配对码（5 分钟）；任一段失败都落到可读文案
  async function refreshPairing(): Promise<void> {
    setPairBusy(true)
    try {
      let nextPair: PairInfo = { state: 'failed', html: '', checkCode: '', expiresAt: 0 }
      try {
        const res = await api('/api/pairing/qr', { method: 'POST', body: '{}' })
        const body = (await res.json().catch(() => ({}))) as QrResp
        if (res.ok && typeof body.qrSvg === 'string' && body.qrSvg !== '') {
          const raw = Number(body.expiresAt ?? 0)
          const valid = Number.isFinite(raw) && raw > 0
          const current = Date.now()
          setNow(current)
          nextPair = {
            state: valid && raw > current ? 'ready' : 'expired',
            html: body.qrSvg,
            checkCode: asString(body.checkCode),
            expiresAt: valid ? raw : 0,
          }
        }
      } catch {
        nextPair = { state: 'failed', html: '', checkCode: '', expiresAt: 0 }
      }
      if (!aliveRef.current) return
      setPair(nextPair)

      let codeBody: PairCodeResp = {}
      try {
        const res = await api('/api/pairing/code', { method: 'POST', body: '{}' })
        if (res.ok) codeBody = (await res.json().catch(() => ({}))) as PairCodeResp
      } catch {
        codeBody = {}
      }
      if (!aliveRef.current) return
      const code = asString(codeBody.pairCode)
      if (code !== '') {
        setPairCode(code)
        setPairResult(`配对码 ${code}，5 分钟内有效，输错 5 次作废`)
      } else {
        setPairCode(PAIR_CODE_EMPTY)
        setPairResult(typeof codeBody.message === 'string' ? codeBody.message : '生成失败，请重试')
      }
    } finally {
      if (aliveRef.current) setPairBusy(false)
    }
  }

  useEffect(() => {
    aliveRef.current = true
    void loadStatus()
    void loadRejected()
    void refreshPairing()
    return () => {
      aliveRef.current = false
    }
  }, [])

  // ---------- 弹窗（替代旧页 ui.js 的 confirmDialog / alertDialog） ----------

  function confirmDialog(opts: { title: string; message: string; okText?: string; danger?: boolean }): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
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
    return new Promise<void>((done) => {
      setModal({ kind: 'alert', title, message, okText: '知道了', danger: false, resolve: () => done() })
    })
  }

  function cancelModal(): void {
    if (modal === null) return
    modal.resolve(false)
    setModal(null)
  }

  function submitModal(): void {
    if (modal === null) return
    modal.resolve(true)
    setModal(null)
  }

  // 旧 sync.js:82-97：确认框标题「解除拒收」，成功后 Toast 文案逐字；行从列表移除
  async function unreject(row: RejectRow): Promise<void> {
    const ok = await confirmDialog({
      title: '解除拒收',
      message: `解除后，手机可以重新上传这个文件。\n确定解除 ${row.path}？`,
      okText: '解除',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api(`/sync/rejected?path=${encodeURIComponent(row.path)}`, { method: 'DELETE' })
      if (!res.ok) {
        if (aliveRef.current) await alertDialog('解除失败', '这条记录可能已被处理，请刷新后重试。')
        return
      }
      if (!aliveRef.current) return
      showToast('已解除：手机下次同步会重新上传')
      setRejects((list) => list.filter((item) => item.path !== row.path))
    } catch {
      if (aliveRef.current) await alertDialog('解除失败', '这条记录可能已被处理，请刷新后重试。')
    }
  }

  // 旧 sync.js:65-80
  async function unbind(device: DeviceRow): Promise<void> {
    const ok = await confirmDialog({
      title: '解绑设备',
      message: `解绑后，${device.device_name ?? device.device_id ?? '这台手机'}要重新输配对码才能同步。`,
      okText: '解绑',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api('/api/devices/unbind', {
        method: 'POST',
        body: JSON.stringify({ deviceId: device.device_id ?? '' }),
      })
      if (!res.ok) {
        if (aliveRef.current) await alertDialog('解绑失败', '设备可能已不存在，请刷新后重试。')
        return
      }
      if (!aliveRef.current) return
      showToast('设备已解绑')
      await loadStatus()
    } catch {
      if (aliveRef.current) await alertDialog('解绑失败', '设备可能已不存在，请刷新后重试。')
    }
  }

  const secondsLeft = pair.expiresAt > 0 ? Math.max(0, pair.expiresAt - now) : 0
  let pairCheckText = '核对码 —'
  if (pair.state === 'expired') {
    pairCheckText = '二维码已过期，请重新生成'
  } else if (pair.state === 'failed') {
    pairCheckText = '请点「重新生成」'
  } else if (pair.state === 'ready') {
    const mm = String(Math.floor(secondsLeft / 60000)).padStart(2, '0')
    const ss = String(Math.floor((secondsLeft % 60000) / 1000)).padStart(2, '0')
    pairCheckText = `核对码 ${pair.checkCode} · ${mm}:${ss} 后过期`
  }
  const pairButtonText = pairBusy ? '生成中…' : pair.state === 'expired' || pair.state === 'failed' ? '重新生成' : '生成配对码'
  const qrExpired = pair.state === 'expired'
  const visibleRejects = rejectedExpanded ? rejects : rejects.slice(0, 5)

  return (
    <div className="main" data-testid="page.sync">
      <header className="topbar">
        <div>
          <h1>同步与设备</h1>
          <div className="meta">手机发起 · 本机只做接收与授权</div>
        </div>
      </header>

      <p className={`notice warn${notice !== '' ? ' show' : ''}`} data-testid="sync.notice" hidden={notice === ''}>
        {notice}
      </p>

      <div className="scroll">
        <p className="hintline">同步由手机发起，这里只显示连接与授权，不显示手机侧任务进度，也没有「开始同步」。</p>

        <div className="stats" data-testid="sync.stats-sync" style={{ marginTop: 'var(--space-4)' }}>
          <div className="stat cyan">
            <div className="label">登录状态</div>
            <div className="value">{loggedIn ? '本机已登录' : '未登录'}</div>
            <div className="hint">本机会话</div>
          </div>
          <div className="stat">
            <div className="label">服务端口</div>
            <div className="value">7311</div>
            <div className="hint">仅本机监听</div>
          </div>
          <div className="stat">
            <div className="label">已绑定手机</div>
            <div className="value">{devices.length}</div>
            <div className="hint">可随时解绑</div>
          </div>
          <div className="stat yellow">
            <div className="label">拒收文件</div>
            <div className="value">{rejects.length}</div>
            <div className="hint">本机已删除</div>
          </div>
        </div>

        <div className="cols">
          <div className="col-left">
            <div className="panel">
              <div className="panel-head" data-testid="sync.head-devices">
                <h3>已绑定设备</h3>
                <span className="count">{devices.length}</span>
              </div>
              <div data-testid="sync.table-devices">
                <table>
                  <thead>
                    <tr>
                      <th>设备</th>
                      <th>绑定时间</th>
                      <th>状态</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map((device, index) => {
                      const id = asString(device.device_id)
                      return (
                        <tr key={id === '' ? `device-${index}` : id} data-testid={`sync.device.${id}`}>
                          <td>
                            <div className="name">{device.device_name ?? '未命名设备'}</div>
                            {id !== '' ? <div className="meta">{id}</div> : null}
                          </td>
                          <td>{device.bound_at ? new Date(device.bound_at).toLocaleString() : '—'}</td>
                          <td>
                            {device.paused === 1 ? (
                              <span className="badge yellow">已暂停</span>
                            ) : (
                              <span className="badge green">正常</span>
                            )}
                          </td>
                          <td>
                            <button type="button" className="btn sm ghost" onClick={() => void unbind(device)}>
                              解绑
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="empty" data-testid="sync.devices-empty" hidden={devices.length > 0}>
                还没有绑定手机
              </p>
            </div>

            <div className="panel">
              <div className="panel-head" data-testid="sync.head-rejected">
                <h3>拒收的文件</h3>
                <span className="count">{rejects.length}</span>
                <div className="right">
                  <button
                    type="button"
                    className="btn sm ghost"
                    hidden={rejects.length <= 5}
                    onClick={() => setRejectedExpanded((value) => !value)}
                  >
                    {rejectedExpanded ? '收起' : `查看全部（${rejects.length}）`}
                  </button>
                </div>
              </div>
              <div className="panel-body" style={{ paddingBottom: 0 }}>
                <p className="hintline">这些文件在 PC 上被删除过，手机再次上传会被挡下。解除后才允许重新上传。</p>
              </div>
              <div data-testid="sync.table-rejected">
                <table>
                  <thead>
                    <tr>
                      <th>路径</th>
                      <th className="num">大小</th>
                      <th>来源手机</th>
                      <th>时间</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRejects.map((row) => (
                      <tr key={row.path}>
                        <td>
                          <div className="name">{row.path.split('/').pop() ?? row.path}</div>
                          <div className="meta">{row.path}</div>
                        </td>
                        <td className="num">{fmtBytes(row.sizeBytes)}</td>
                        <td>{row.originDeviceId ?? '本机'}</td>
                        <td>
                          {typeof row.rejectedAt === 'number' ? new Date(row.rejectedAt).toLocaleString() : '—'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn sm danger"
                            data-testid="sync.reject-release"
                            onClick={() => void unreject(row)}
                          >
                            <span data-testid={`sync.release.${row.path}`}>解除</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="empty" data-testid="sync.rejected-empty" hidden={visibleRejects.length > 0}>
                没有拒收记录
              </p>
            </div>
          </div>

          <div className="col-rail" style={railStyle}>
            <div className="panel">
              <div className="panel-head" data-testid="sync.head-pair">
                <h3>添加手机</h3>
              </div>
              <div className="pair-body" style={{ padding: 16, textAlign: 'center' }}>
                <div
                  className={`qr${qrExpired ? ' expired' : ''}`}
                  data-testid="sync.pair-qr"
                  data-expired={qrExpired ? 'true' : 'false'}
                  style={{ width: 150, height: 150, margin: '0 auto 8px', opacity: qrExpired ? 0.35 : 1 }}
                >
                  {pair.html !== '' ? (
                    <span dangerouslySetInnerHTML={{ __html: pair.html }} />
                  ) : (
                    <span className="placeholder">{pair.state === 'failed' ? '二维码生成失败' : '二维码'}</span>
                  )}
                </div>
                <p
                  className="cc"
                  data-testid="sync.pair-check"
                  style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--text-2)', margin: 0 }}
                >
                  {pairCheckText}
                </p>
                <div
                  className="paircode"
                  data-testid="sync.pair-code"
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: 30,
                    letterSpacing: '0.24em',
                    color: 'var(--cyan)',
                    marginTop: 10,
                    minHeight: 36,
                  }}
                >
                  {pairCode}
                </div>
                <p className="hintline">先用手机扫上面的二维码（2 分钟），或在手机上输入 6 位配对码（5 分钟）。</p>
                <div className="acts" style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="btn primary"
                    data-testid="sync.pair"
                    disabled={pairBusy}
                    onClick={() => void refreshPairing()}
                  >
                    {pairButtonText}
                  </button>
                </div>
                <p className="meta" data-testid="sync.pair-result">
                  {pairResult}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div
        className={`toast${toast === null ? '' : ` show${toast.kind === 'error' ? ' error' : toast.kind === 'warn' ? ' warn' : ''}`}`}
        role="status"
        data-testid="sync.toast"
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
            <p>{modal.message}</p>
            <div className="btns">
              {modal.kind === 'confirm' ? (
                <button type="button" className="btn sm ghost" onClick={cancelModal}>
                  取消
                </button>
              ) : null}
              <button
                type="button"
                className={`btn sm${modal.kind === 'confirm' && modal.danger ? ' danger' : ' primary'}`}
                autoFocus
                onClick={submitModal}
              >
                {modal.okText}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
