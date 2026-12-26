// src/pages/settings/index.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, App as AntdApp, Button, Input, Modal, Switch } from 'antd'
import { api } from '@/services/api'

type Row = Record<string, unknown>

interface DeepSeekDefaults {
  model: string
  baseUrl: string
}

interface DeepSeekState {
  configured: boolean
  persisted: boolean
  model: string
  baseUrl: string
  defaults: DeepSeekDefaults
}

interface ConfirmState {
  title: string
  message: string
  okText: string
  danger: boolean
  resolve: (ok: boolean) => void
}

type ToastKind = 'ok' | 'warn' | 'error'
type TestState = '' | 'ok' | 'bad'

const DEFAULT_MODEL = 'deepseek-flash'
const DEFAULT_BASE_URL = 'https://api.deepseek.com'
const KEY_PLACEHOLDER_CONFIGURED = '已配置，留空保持不变'
const KEY_PLACEHOLDER_EMPTY = '输入 DeepSeek API Key'
const TOAST_KEY = 'settings-toast'

const ROOT_CHANGE_MESSAGE =
  '更改目录会先暂停抓取，并停止监听旧目录。\n' +
  '旧目录的内容不迁移，需要你自行处理。\n' +
  '旧目录不删除，文件原样保留。'

const INITIAL_DEEPSEEK: DeepSeekState = {
  configured: false,
  persisted: true,
  model: DEFAULT_MODEL,
  baseUrl: DEFAULT_BASE_URL,
  defaults: { model: DEFAULT_MODEL, baseUrl: DEFAULT_BASE_URL },
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  return String(value)
}

function asRow(value: unknown): Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

function normalizeDeepSeek(body: Row): DeepSeekState {
  const rawDefaults = asRow(body.defaults)
  const defaults: DeepSeekDefaults = {
    model: asString(rawDefaults.model) || DEFAULT_MODEL,
    baseUrl: asString(rawDefaults.baseUrl) || DEFAULT_BASE_URL,
  }
  return {
    configured: body.configured === true,
    persisted: body.persisted !== false,
    model: asString(body.model) || defaults.model,
    baseUrl: asString(body.baseUrl) || defaults.baseUrl,
    defaults,
  }
}

/** 测试连通的失败分类文案：unauthorized / http / timeout / network */
function describeTestFailure(kind: string, status: unknown, message: string): string {
  const tail = message === '' ? '' : `：${message}`
  if (kind === 'unauthorized') return `认证失败（unauthorized）${tail || '：API Key 无效或无权限'}`
  if (kind === 'http') {
    const code = typeof status === 'number' && Number.isFinite(status) ? ` ${status}` : ''
    return `服务返回异常（http${code}）${tail}`
  }
  if (kind === 'timeout') return `请求超时（timeout）${tail || '：10 秒内没有响应'}`
  if (kind === 'network') return `无法连接（network）${tail || '：请检查 Base URL 与网络'}`
  return `测试失败（${kind}）${tail}`
}

export default function Settings() {
  const { message } = AntdApp.useApp()
  const aliveRef = useRef(true)

  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)

  const [root, setRoot] = useState('')
  const [rootError, setRootError] = useState('')
  const [rootSwitchError, setRootSwitchError] = useState('')
  const [rootBusy, setRootBusy] = useState(false)

  const [kugouFallback, setKugouFallback] = useState(false)
  const [coverBusy, setCoverBusy] = useState(false)
  const [coverError, setCoverError] = useState('')

  const [tmdb, setTmdb] = useState({ configured: false, persisted: false })
  const [tmdbInput, setTmdbInput] = useState('')
  const [tmdbBusy, setTmdbBusy] = useState(false)
  const [tmdbError, setTmdbError] = useState('')

  const [tokenConfigured, setTokenConfigured] = useState(false)
  const [tokenInput, setTokenInput] = useState('')
  const [tokenError, setTokenError] = useState('')
  const [tokenBusy, setTokenBusy] = useState(false)

  const [deepseek, setDeepseek] = useState<DeepSeekState>(INITIAL_DEEPSEEK)
  const [keyInput, setKeyInput] = useState('')
  const [modelInput, setModelInput] = useState(DEFAULT_MODEL)
  const [baseUrlInput, setBaseUrlInput] = useState(DEFAULT_BASE_URL)
  const [dsError, setDsError] = useState('')
  const [testText, setTestText] = useState('')
  const [testState, setTestState] = useState<TestState>('')
  const [testRunning, setTestRunning] = useState(false)

  const showToast = useCallback(
    (text: string, kind: ToastKind = 'ok') => {
      message.open({
        content: text,
        type: kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : 'success',
        key: TOAST_KEY,
        duration: 2.6,
      })
    },
    [message],
  )

  useEffect(
    () => () => {
      message.destroy(TOAST_KEY)
    },
    [message],
  )

  // ---------- 弹窗 ----------

  function confirmDialog(opts: { title: string; message: string; okText: string; danger?: boolean }): Promise<boolean> {
    return new Promise((resolve) => {
      setConfirmState({
        title: opts.title,
        message: opts.message,
        okText: opts.okText,
        danger: opts.danger === true,
        resolve,
      })
    })
  }

  function cancelConfirm(): void {
    if (confirmState === null) return
    confirmState.resolve(false)
    setConfirmState(null)
  }

  function submitConfirm(): void {
    if (confirmState === null) return
    confirmState.resolve(true)
    setConfirmState(null)
  }

  // ---------- 读取 ----------

  const loadConfig = useCallback(async () => {
    try {
      const res = await api('/api/config')
      if (!aliveRef.current) return
      if (!res.ok) {
        if (res.status === 401) return
        setRootError('无法读取配置，可重试')
        return
      }
      const cfg = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      const settingsRow = asRow(cfg.settings)
      const picked = cfg.resourceRoot ?? settingsRow.resourcePath
      setRoot(typeof picked === 'string' ? picked : '')
      setKugouFallback(settingsRow.kugouCoverFallback === true)
      setRootSwitchError(asString(cfg.rootSwitchError))
      setRootError('')
    } catch {
      if (aliveRef.current) setRootError('无法读取配置，可重试')
    }
  }, [])

  const loadTmdb = useCallback(async () => {
    try {
      const res = await api('/api/settings/tmdb')
      if (!aliveRef.current) return
      if (res.status === 401) return
      if (!res.ok) {
        setTmdbError('TMDB 配置读取失败，可重试')
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      setTmdb({ configured: body.configured === true, persisted: body.persisted === true })
      setTmdbError('')
    } catch {
      if (aliveRef.current) setTmdbError('TMDB 配置读取失败，可重试')
    }
  }, [])

  const loadSecrets = useCallback(async () => {
    try {
      const res = await api('/api/crawler/secrets-status')
      if (!aliveRef.current) return
      if (res.status === 401) return
      if (!res.ok) {
        setTokenConfigured(false)
        setTokenError('字幕 token 状态读取失败，可重试')
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      setTokenConfigured(body.configured === true)
      setTokenError('')
    } catch {
      if (!aliveRef.current) return
      setTokenConfigured(false)
      setTokenError('字幕 token 状态读取失败，可重试')
    }
  }, [])

  const applyDeepSeek = useCallback((body: Row) => {
    const next = normalizeDeepSeek(body)
    setDeepseek(next)
    setModelInput(next.model)
    setBaseUrlInput(next.baseUrl)
  }, [])

  const loadDeepSeek = useCallback(async () => {
    try {
      const res = await api('/api/settings/deepseek')
      if (!aliveRef.current) return
      if (res.status === 401) return
      if (!res.ok) {
        setDsError('DeepSeek 配置读取失败，可重试')
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      applyDeepSeek(body)
      setDsError('')
    } catch {
      if (aliveRef.current) setDsError('DeepSeek 配置读取失败，可重试')
    }
  }, [applyDeepSeek])

  useEffect(() => {
    aliveRef.current = true
    void loadConfig()
    void loadSecrets()
    void loadDeepSeek()
    void loadTmdb()
    return () => {
      aliveRef.current = false
    }
  }, [loadConfig, loadSecrets, loadDeepSeek, loadTmdb])

  // ---------- 资源目录 ----------

  async function openRoot(): Promise<void> {
    if (root === '') {
      showToast('先选择资源目录', 'warn')
      return
    }
    const openPath = window.keeper?.shell?.openPath
    if (typeof openPath !== 'function') {
      setRootError('当前环境不支持打开目录，请在桌面客户端中操作')
      return
    }
    try {
      const opened = await window.keeper?.shell?.openPath(root)
      if (!opened) setRootError('没能打开资源目录，请检查路径是否还存在')
      else setRootError('')
    } catch {
      if (aliveRef.current) setRootError('没能打开资源目录，请检查路径是否还存在')
    }
  }

  async function changeRoot(): Promise<void> {
    if (rootBusy) return
    const ok = await confirmDialog({
      title: '更改资源目录',
      message: ROOT_CHANGE_MESSAGE,
      okText: '暂停并更改',
      danger: true,
    })
    if (!ok || !aliveRef.current) return
    const pickFolder = window.keeper?.file?.pickFolder
    if (typeof pickFolder !== 'function') {
      setRootError('当前环境不支持系统选择器，请在桌面客户端中选择目录')
      return
    }
    let picked: string | null = null
    try {
      picked = (await window.keeper?.file?.pickFolder()) ?? null
    } catch {
      if (aliveRef.current) setRootError('无法打开系统选择器，请重试')
      return
    }
    if (!aliveRef.current) return
    // 取消选目录：不暂停抓取、不提交
    if (typeof picked !== 'string' || picked === '') return

    setRootBusy(true)
    setRootError('')
    setRootSwitchError('')
    try {
      // 先暂停抓取：无运行任务或抓取服务不可用时忽略失败，不阻断切换
      try {
        await api('/api/crawler/jobs/pause-all', { method: 'POST' })
      } catch {
        // 忽略 pause-all 失败
      }
      if (!aliveRef.current) return
      const res = await api('/api/config/resource-root', {
        method: 'POST',
        body: JSON.stringify({ path: picked }),
      })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      if (!res.ok) {
        // 校验失败：保留原目录，只展示服务端原因
        setRootError(asString(body.message) || '目录不可用，请重新选择')
        return
      }
      setRootError('')
      showToast('资源目录已更改')
      await loadConfig()
    } catch {
      if (aliveRef.current) setRootError('目录保存失败，请重试')
    } finally {
      if (aliveRef.current) setRootBusy(false)
    }
  }

  // ---------- 抓取与字幕 token ----------

  async function saveToken(): Promise<void> {
    if (tokenBusy) return
    const token = tokenInput.trim()
    if (token === '') {
      setTokenError('请先填写 token')
      return
    }
    setTokenBusy(true)
    setTokenError('')
    try {
      const res = await api('/api/crawler/subtitle-token', {
        method: 'POST',
        body: JSON.stringify({ token }),
      })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      if (!res.ok) {
        setTokenError(asString(body.message) || 'token 没有保存，请稍后重试')
        return
      }
      // 保存成功只提示「已配置」，输入框清空，不回显明文
      setTokenInput('')
      showToast('已配置')
      await loadSecrets()
    } catch {
      if (aliveRef.current) setTokenError('token 没有保存，请稍后重试')
    } finally {
      if (aliveRef.current) setTokenBusy(false)
    }
  }

  async function clearToken(): Promise<void> {
    if (tokenBusy) return
    const ok = await confirmDialog({
      title: '清除字幕 token',
      message: '清除后字幕功能整体禁用，已有字幕文件与物料保留。',
      okText: '清除',
      danger: true,
    })
    if (!ok || !aliveRef.current) return
    setTokenBusy(true)
    setTokenError('')
    try {
      const res = await api('/api/crawler/subtitle-token', { method: 'DELETE' })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      if (!res.ok) {
        setTokenError(asString(body.message) || 'token 没有清除，请稍后重试')
        return
      }
      setTokenInput('')
      showToast('token 已清除')
      await loadSecrets()
    } catch {
      if (aliveRef.current) setTokenError('token 没有清除，请稍后重试')
    } finally {
      if (aliveRef.current) setTokenBusy(false)
    }
  }

  async function toggleKugouFallback(next: boolean): Promise<void> {
    if (coverBusy) return
    const prev = kugouFallback
    setKugouFallback(next)
    setCoverBusy(true)
    setCoverError('')
    try {
      const res = await api('/api/config', {
        method: 'PUT',
        body: JSON.stringify({ kugouCoverFallback: next }),
      })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      if (!res.ok) {
        setKugouFallback(prev)
        setCoverError(asString(body.message) || '封面设置保存失败，请稍后重试')
        return
      }
      setKugouFallback(asRow(body.settings).kugouCoverFallback === true)
      showToast(next ? '已开启酷狗封面兜底' : '已关闭酷狗封面兜底')
    } catch {
      if (aliveRef.current) {
        setKugouFallback(prev)
        setCoverError('封面设置保存失败，请稍后重试')
      }
    } finally {
      if (aliveRef.current) setCoverBusy(false)
    }
  }

  // ---------- TMDB ----------

  async function saveTmdbToken(): Promise<void> {
    const token = tmdbInput.trim()
    if (token === '' || tmdbBusy) return
    setTmdbBusy(true)
    setTmdbError('')
    try {
      const res = await api('/api/settings/tmdb', { method: 'PUT', body: JSON.stringify({ token }) })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      if (!res.ok) {
        setTmdbError(asString(body.message) || 'TMDB 配置保存失败，请稍后重试')
        return
      }
      setTmdb({ configured: body.configured === true, persisted: body.persisted === true })
      setTmdbInput('')
      showToast('TMDB 读访问令牌已保存')
    } catch {
      if (aliveRef.current) setTmdbError('TMDB 配置保存失败，请稍后重试')
    } finally {
      if (aliveRef.current) setTmdbBusy(false)
    }
  }

  async function clearTmdbToken(): Promise<void> {
    if (tmdbBusy) return
    const ok = await confirmDialog({
      title: '清除 TMDB 读访问令牌',
      message: '清除后影视封面将不再从 TMDB 获取。',
      okText: '清除',
      danger: true,
    })
    if (!ok || !aliveRef.current) return
    setTmdbBusy(true)
    setTmdbError('')
    try {
      const res = await api('/api/settings/tmdb/key', { method: 'DELETE' })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      if (!res.ok) {
        setTmdbError(asString(body.message) || 'TMDB 配置清除失败，请稍后重试')
        return
      }
      setTmdb({ configured: body.configured === true, persisted: body.persisted === true })
      setTmdbInput('')
      showToast('TMDB 读访问令牌已清除')
    } catch {
      if (aliveRef.current) setTmdbError('TMDB 配置清除失败，请稍后重试')
    } finally {
      if (aliveRef.current) setTmdbBusy(false)
    }
  }

  // ---------- DeepSeek ----------

  async function submitDeepSeek(patch: Row, okText: string, rollback: () => void): Promise<boolean> {
    setDsError('')
    try {
      const res = await api('/api/settings/deepseek', { method: 'PUT', body: JSON.stringify(patch) })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return false
      if (!res.ok) {
        setDsError(asString(body.message) || 'DeepSeek 配置保存失败，请稍后重试')
        rollback()
        return false
      }
      applyDeepSeek(body)
      showToast(okText)
      return true
    } catch {
      if (aliveRef.current) {
        setDsError('DeepSeek 配置保存失败，请稍后重试')
        rollback()
      }
      return false
    }
  }

  async function saveDeepSeekKey(): Promise<void> {
    const apiKey = keyInput.trim()
    // 留空保持不变：不发请求
    if (apiKey === '') return
    const ok = await submitDeepSeek({ apiKey }, 'API Key 已保存', () => setKeyInput(''))
    if (ok && aliveRef.current) setKeyInput('')
  }

  async function saveModel(): Promise<void> {
    const model = modelInput.trim()
    if (model === '') {
      setDsError('Model 不能为空')
      return
    }
    await submitDeepSeek({ model }, 'Model 已保存', () => setModelInput(deepseek.model))
  }

  async function saveBaseUrl(): Promise<void> {
    const baseUrl = baseUrlInput.trim()
    if (baseUrl === '') {
      setDsError('Base URL 不能为空')
      return
    }
    await submitDeepSeek({ baseUrl }, 'Base URL 已保存', () => setBaseUrlInput(deepseek.baseUrl))
  }

  async function resetModel(): Promise<void> {
    const target = deepseek.defaults.model
    const ok = await confirmDialog({
      title: '恢复默认 Model',
      message: `把 Model 恢复为默认值 ${target}？`,
      okText: '恢复默认',
    })
    if (!ok || !aliveRef.current) return
    await submitDeepSeek({ model: target }, 'Model 已恢复默认', () => setModelInput(deepseek.model))
  }

  async function resetBaseUrl(): Promise<void> {
    const target = deepseek.defaults.baseUrl
    const ok = await confirmDialog({
      title: '恢复默认 Base URL',
      message: `把 Base URL 恢复为默认值 ${target}？`,
      okText: '恢复默认',
    })
    if (!ok || !aliveRef.current) return
    await submitDeepSeek({ baseUrl: target }, 'Base URL 已恢复默认', () => setBaseUrlInput(deepseek.baseUrl))
  }

  async function clearDeepSeekKey(): Promise<void> {
    const ok = await confirmDialog({
      title: '清除 DeepSeek API Key',
      message: '清除后 DeepSeek 相关能力不可用；Model 与 Base URL 保留。',
      okText: '清除',
      danger: true,
    })
    if (!ok || !aliveRef.current) return
    setDsError('')
    try {
      const res = await api('/api/settings/deepseek/key', { method: 'DELETE' })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      if (!res.ok) {
        setDsError(asString(body.message) || 'API Key 清除失败，请稍后重试')
        return
      }
      applyDeepSeek(body)
      setKeyInput('')
      showToast('API Key 已清除')
    } catch {
      if (aliveRef.current) setDsError('API Key 清除失败，请稍后重试')
    }
  }

  async function testDeepSeek(): Promise<void> {
    if (testRunning) return
    setTestRunning(true)
    setTestText('')
    setTestState('')
    try {
      const res = await api('/api/settings/deepseek/test', { method: 'POST' })
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      if (!res.ok) {
        const code = asString(body.error)
        const detail = asString(body.message)
        setTestState('bad')
        if (code === 'not_configured') {
          setTestText(`未配置（not_configured）${detail === '' ? '' : `：${detail}`}`)
        } else {
          setTestText(detail === '' ? `测试失败（http ${res.status}）` : `测试失败（http ${res.status}）：${detail}`)
        }
        return
      }
      if (body.ok === true) {
        const rawMs = body.latencyMs
        const ms = typeof rawMs === 'number' && Number.isFinite(rawMs) ? Math.round(rawMs) : 0
        setTestState('ok')
        setTestText(`连通正常 · 耗时 ${ms} ms`)
        return
      }
      const kind = asString(body.kind) || 'network'
      setTestState('bad')
      setTestText(describeTestFailure(kind, body.status, asString(body.message)))
    } catch {
      if (aliveRef.current) {
        setTestState('bad')
        setTestText('无法连接本机服务（network），请稍后重试')
      }
    } finally {
      if (aliveRef.current) setTestRunning(false)
    }
  }

  return (
    <div className="main" data-testid="page.settings">
      <header className="topbar">
        <div>
          <h1>设置</h1>
          <div className="meta">改一项存一项 · 即时生效</div>
        </div>
      </header>

      <div className="scroll" data-testid="settings.content">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* 资源目录 */}
          <section className="panel" data-testid="settings.group-root">
            <div className="panel-head">
              <h2>资源目录</h2>
            </div>
            <div className="card-body">
              <div className="line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="name">资源目录</div>
                  <div className="muted">扫描本地媒体与字幕的唯一目录；更改目录会先暂停抓取并停止监听旧目录</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="path" data-testid="settings.root">
                    {root === '' ? '未选择目录' : root}
                  </span>
                  <Button size="small" autoInsertSpace={false} data-testid="settings.root.open" onClick={() => void openRoot()}>
                    打开
                  </Button>
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.root.change"
                    disabled={rootBusy}
                    onClick={() => void changeRoot()}
                  >
                    更改目录
                  </Button>
                </div>
              </div>
              <div data-testid="settings.root.error">
                {rootError !== '' ? <Alert className="err-alert" type="error" showIcon message={rootError} /> : null}
              </div>
              <div data-testid="settings.root.switch-error">
                {rootSwitchError !== '' ? (
                  <Alert
                    className="err-alert"
                    type="warning"
                    showIcon
                    message={`资源目录已切换，但切换流程有步骤失败：${rootSwitchError}`}
                  />
                ) : null}
              </div>
            </div>
          </section>

          {/* 抓取与字幕 */}
          <section className="panel" data-testid="settings.group-token">
            <div className="panel-head">
              <h2>抓取与字幕</h2>
            </div>
            <div className="card-body">
              <div className="line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="name">
                    字幕源 token
                    <span
                      className={`badge ${tokenConfigured ? 'green' : ''}`}
                      data-testid="settings.token.status"
                      style={{ marginLeft: 6 }}
                    >
                      {tokenConfigured ? '已配置' : '未配置'}
                    </span>
                  </div>
                  <div className="muted">只显示已配置 / 未配置，永不回显明文；保存成功后输入框清空</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Input.Password
                    data-testid="settings.token.input"
                    aria-label="字幕源 token"
                    autoComplete="off"
                    placeholder={tokenConfigured ? '输入新值可替换' : 'assrt token'}
                    value={tokenInput}
                    onChange={(event) => setTokenInput(event.target.value)}
                    style={{ width: 240 }}
                  />
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.token.save"
                    disabled={tokenBusy}
                    onClick={() => void saveToken()}
                  >
                    {tokenConfigured ? '替换' : '设置'}
                  </Button>
                  {tokenConfigured ? (
                    <Button
                      size="small"
                      autoInsertSpace={false}
                      danger
                      data-testid="settings.token.clear"
                      disabled={tokenBusy}
                      onClick={() => void clearToken()}
                    >
                      清除
                    </Button>
                  ) : null}
                </div>
              </div>
              <div data-testid="settings.token.error">
                {tokenError !== '' ? <Alert className="err-alert" type="error" showIcon message={tokenError} /> : null}
              </div>
            </div>
          </section>

          {/* DeepSeek */}
          <section className="panel" data-testid="settings.group-deepseek">
            <div className="panel-head">
              <h2>DeepSeek</h2>
            </div>
            <div className="card-body">
              <div className="line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="name">
                    API Key
                    <span
                      className={`badge ${deepseek.configured ? 'green' : ''}`}
                      data-testid="settings.deepseek.status"
                      style={{ marginLeft: 6 }}
                    >
                      {deepseek.configured ? '已配置' : '未配置'}
                    </span>
                  </div>
                  <div className="muted">密钥经系统加密后单独保存，只显示已配置 / 未配置，永不回显明文</div>
                  {deepseek.configured && !deepseek.persisted ? (
                    <div className="hintline" data-testid="settings.deepseek.persisted">
                      系统加密不可用，API Key 只在本机本次会话有效（persisted: false）
                    </div>
                  ) : null}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Input.Password
                    data-testid="settings.deepseek.key"
                    aria-label="DeepSeek API Key"
                    autoComplete="off"
                    placeholder={deepseek.configured ? KEY_PLACEHOLDER_CONFIGURED : KEY_PLACEHOLDER_EMPTY}
                    value={keyInput}
                    onChange={(event) => setKeyInput(event.target.value)}
                    style={{ width: 240 }}
                  />
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.deepseek.key.save"
                    onClick={() => void saveDeepSeekKey()}
                  >
                    保存
                  </Button>
                  {deepseek.configured ? (
                    <Button
                      size="small"
                      autoInsertSpace={false}
                      danger
                      data-testid="settings.deepseek.key.clear"
                      onClick={() => void clearDeepSeekKey()}
                    >
                      清除
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="name">Model</div>
                  <div className="muted">默认 {deepseek.defaults.model}；空值不保存</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Input
                    data-testid="settings.deepseek.model"
                    aria-label="DeepSeek Model"
                    autoComplete="off"
                    value={modelInput}
                    onChange={(event) => setModelInput(event.target.value)}
                    style={{ width: 220 }}
                  />
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.deepseek.model.save"
                    onClick={() => void saveModel()}
                  >
                    保存
                  </Button>
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.deepseek.model.reset"
                    onClick={() => void resetModel()}
                  >
                    恢复默认
                  </Button>
                </div>
              </div>

              <div className="line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="name">Base URL</div>
                  <div className="muted">默认 {deepseek.defaults.baseUrl}；只接受 http / https，保存前去掉末尾 /</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Input
                    data-testid="settings.deepseek.baseUrl"
                    aria-label="DeepSeek Base URL"
                    autoComplete="off"
                    value={baseUrlInput}
                    onChange={(event) => setBaseUrlInput(event.target.value)}
                    style={{ width: 260 }}
                  />
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.deepseek.baseUrl.save"
                    onClick={() => void saveBaseUrl()}
                  >
                    保存
                  </Button>
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.deepseek.baseUrl.reset"
                    onClick={() => void resetBaseUrl()}
                  >
                    恢复默认
                  </Button>
                </div>
              </div>

              <div className="line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="name">测试连通</div>
                  <div className="muted">调用 Base URL 的 /models 验证 Key 是否可用，10 秒超时</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.deepseek.test"
                    disabled={testRunning}
                    onClick={() => void testDeepSeek()}
                  >
                    {testRunning ? '测试中…' : '测试连通'}
                  </Button>
                </div>
              </div>

              <div
                className={`vbox${testText !== '' ? ' show' : ''}${testState === 'ok' ? ' ok' : testState === 'bad' ? ' bad' : ''}`}
                data-testid="settings.deepseek.test-result"
                data-state={testState}
              >
                {testText === '' ? null : <div className="vt">{testText}</div>}
              </div>

              <div data-testid="settings.deepseek.error">
                {dsError !== '' ? <Alert className="err-alert" type="error" showIcon message={dsError} /> : null}
              </div>
            </div>
          </section>

          {/* 封面 */}
          <section className="panel" data-testid="settings.group-cover">
            <div className="panel-head">
              <h2>封面</h2>
            </div>
            <div className="card-body">
              <div className="line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="name">
                    TMDB 读访问令牌
                    <span
                      className={`badge ${tmdb.configured ? 'green' : ''}`}
                      data-testid="settings.tmdb.status"
                      style={{ marginLeft: 6 }}
                    >
                      {tmdb.configured ? '已配置' : '未配置'}
                    </span>
                  </div>
                  <div className="muted">
                    用于电影/剧集封面；在 TMDB 申请页面复制 API Read Access Token。令牌经系统加密后单独保存，永不回显明文
                  </div>
                  {tmdb.configured && !tmdb.persisted ? (
                    <div className="hintline" data-testid="settings.tmdb.persisted">
                      系统加密不可用，TMDB 令牌只在本机本次会话有效（persisted: false）
                    </div>
                  ) : null}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Input.Password
                    data-testid="settings.tmdb.input"
                    aria-label="TMDB 读访问令牌"
                    autoComplete="off"
                    placeholder={tmdb.configured ? '输入新令牌可替换' : 'TMDB Read Access Token'}
                    value={tmdbInput}
                    onChange={(event) => setTmdbInput(event.target.value)}
                    style={{ width: 240 }}
                  />
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="settings.tmdb.save"
                    disabled={tmdbBusy}
                    onClick={() => void saveTmdbToken()}
                  >
                    保存
                  </Button>
                  {tmdb.configured ? (
                    <Button
                      size="small"
                      autoInsertSpace={false}
                      danger
                      data-testid="settings.tmdb.clear"
                      disabled={tmdbBusy}
                      onClick={() => void clearTmdbToken()}
                    >
                      清除
                    </Button>
                  ) : null}
                </div>
              </div>
              <div data-testid="settings.tmdb.error">
                {tmdbError !== '' ? <Alert className="err-alert" type="error" showIcon message={tmdbError} /> : null}
              </div>

              <div className="line">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="name">酷狗封面兜底</div>
                  <div className="muted">
                    音乐/有声书封面依次取本地同目录或内嵌封面、iTunes、MusicBrainz；都找不到且开关打开时才用酷狗公开搜索兜底（默认关闭）
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Switch
                    data-testid="settings.cover.kugou"
                    aria-label="酷狗封面兜底"
                    checked={kugouFallback}
                    disabled={coverBusy}
                    onChange={(checked) => void toggleKugouFallback(checked)}
                  />
                </div>
              </div>
              <div data-testid="settings.cover.error">
                {coverError !== '' ? <Alert className="err-alert" type="error" showIcon message={coverError} /> : null}
              </div>
            </div>
          </section>
        </div>
      </div>

      <div data-testid="settings.confirm" hidden={confirmState === null}>
        <Modal
          open={confirmState !== null}
          title={confirmState?.title}
          onCancel={cancelConfirm}
          keyboard={false}
          maskClosable={false}
          closable={false}
          forceRender
          getContainer={false}
          footer={
            confirmState === null ? null : (
              <>
                <Button autoInsertSpace={false} autoFocus={confirmState.danger} onClick={cancelConfirm}>
                  取消
                </Button>
                <Button
                  autoInsertSpace={false}
                  type={confirmState.danger ? 'default' : 'primary'}
                  danger={confirmState.danger}
                  onClick={submitConfirm}
                >
                  {confirmState.okText}
                </Button>
              </>
            )
          }
        >
          {confirmState === null ? null : <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{confirmState.message}</p>}
        </Modal>
      </div>
    </div>
  )
}
