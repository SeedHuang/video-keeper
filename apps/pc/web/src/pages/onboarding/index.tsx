// src/pages/onboarding/index.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from '@umijs/max'
import { Alert, App as AntdApp, Button, Input, Steps } from 'antd'
import type { InputRef } from 'antd'
import { BASE, api } from '@/services/api'
import { refreshGuard } from '@/guards/guard'

type Step = 1 | 2 | 3 | 4

interface StepMeta {
  title: string
  lead: string
  label: string
}

const STEP_META: Record<Step, StepMeta> = {
  1: { title: '选择资源目录', lead: 'resource 只存你自己的媒体与字幕，不上传、不经过服务器。', label: '01 / 04 · 目录' },
  2: { title: '创建本机账号', lead: 'PC 是账号权威，注册只在这里发生；密码经 scrypt 哈希后入库。', label: '02 / 04 · 账号' },
  3: { title: '配对手机', lead: '配对后可同步与远程播放；也可以稍后再配。', label: '03 / 04 · 配对' },
  4: { title: '完成', lead: '目录与账号已就绪，进入守藏。', label: '04 / 04 · 完成' },
}

const STEPS: Step[] = [1, 2, 3, 4]

const STEP_ITEMS = STEPS.map((n) => ({ title: STEP_META[n].title }))

const TOAST_KEY = 'onboarding-toast'

interface StateResp {
  completedSteps?: number[]
  nextStep?: number
  completed?: boolean
  resourceRoot?: string | null
  username?: string | null
}

interface StepBody {
  ok?: boolean
  error?: string
  reason?: string
  message?: string
}

interface QrResp {
  qrSvg?: string
  checkCode?: string
  expiresAt?: number
}

interface QrState {
  html: string
  base: string
  expiresAt: number
  state: 'idle' | 'ready' | 'expired' | 'failed'
  loading: boolean
}

const EMPTY_QR: QrState = { html: '', base: '', expiresAt: 0, state: 'idle', loading: false }

const pad2 = (seconds: number) => String(seconds).padStart(2, '0')

export default function Onboarding() {
  const navigate = useNavigate()
  const { message } = AntdApp.useApp()
  const [step, setStep] = useState<Step>(1)
  const [busy, setBusy] = useState(false)
  const [root, setRoot] = useState('')
  // 没有 preload 桥时允许手输目录，避免完全走不下去
  const [rootEditable, setRootEditable] = useState(() => typeof window.keeper?.file?.pickFolder !== 'function')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [accountExists, setAccountExists] = useState(false)
  const [err1, setErr1] = useState('')
  const [err2, setErr2] = useState('')
  const [paired, setPaired] = useState(false)
  const [qr, setQr] = useState<QrState>(EMPTY_QR)
  const [now, setNow] = useState(0)
  const [toastText, setToastText] = useState('')

  const movedRef = useRef(false)
  const pairLoadedRef = useRef(false)
  const rootInputRef = useRef<InputRef>(null)

  const showToast = useCallback((text: string) => {
    setToastText(text)
    message.open({ content: text, type: 'error', key: TOAST_KEY, duration: 2.6 })
  }, [message])

  useEffect(() => () => {
    message.destroy(TOAST_KEY)
  }, [message])

  // 读一次进度：step 变化不重拉；失败停在可读提示并允许从第 1 步继续
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const res = await api('/api/onboarding/state')
        if (!alive) return
        if (!res.ok) {
          showToast('无法读取引导进度，已从第 1 步开始')
          return
        }
        const state = (await res.json().catch(() => ({}))) as StateResp
        if (!alive) return
        if (state.completed === true) {
          refreshGuard()
          navigate('/overview', { replace: true })
          return
        }
        const raw = Number(state.nextStep ?? 1)
        const next = Number.isFinite(raw) ? Math.min(4, Math.max(1, Math.floor(raw))) : 1
        if (!movedRef.current) setStep(next as Step)
        const rootFromState = typeof state.resourceRoot === 'string' ? state.resourceRoot : ''
        if (rootFromState !== '') setRoot((prev) => (prev === '' ? rootFromState : prev))
        const userFromState = typeof state.username === 'string' ? state.username : ''
        if (userFromState !== '') setUsername((prev) => (prev === '' ? userFromState : prev))
      } catch {
        if (alive) showToast('无法读取引导进度，已从第 1 步开始')
      }
    })()
    return () => { alive = false }
  }, [navigate, showToast])

  const refreshQr = useCallback(async () => {
    // 重新生成期间保留上一态文案（过期/失败提示不闪丢），只由 loading 控制按钮显隐
    setQr((prev) => ({ ...prev, loading: true }))
    try {
      const res = await api('/api/pairing/qr', { method: 'POST', body: '{}' })
      const body = (await res.json().catch(() => ({}))) as QrResp
      if (res.ok && typeof body.qrSvg === 'string' && body.qrSvg !== '') {
        const expiresAt = Number(body.expiresAt ?? 0)
        const expired = !Number.isFinite(expiresAt) || expiresAt <= Date.now()
        setNow(Date.now())
        setQr({
          html: body.qrSvg,
          base: `核对码 ${body.checkCode ?? ''}`,
          expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
          state: expired ? 'expired' : 'ready',
          loading: false,
        })
        return
      }
    } catch {
      // 网络失败按生成失败处理
    }
    setQr({ html: '', base: '', expiresAt: 0, state: 'failed', loading: false })
  }, [])

  // 第 3 步进入时拉一次二维码（同一张码只拉一次，之后靠手动重新生成）
  useEffect(() => {
    if (step !== 3 || pairLoadedRef.current) return
    pairLoadedRef.current = true
    void refreshQr()
  }, [step, refreshQr])

  // 二维码过期倒计时：到点置过期并停表，过期后由「重新生成」重来
  useEffect(() => {
    if (qr.state !== 'ready') return
    const tick = () => {
      const t = Date.now()
      if (t >= qr.expiresAt) {
        setQr((prev) => (prev.state === 'ready' ? { ...prev, state: 'expired' } : prev))
        return true
      }
      setNow((prev) => (
        Math.floor((qr.expiresAt - prev) / 1000) === Math.floor((qr.expiresAt - t) / 1000) ? prev : t
      ))
      return false
    }
    if (tick()) return
    const timer = setInterval(() => {
      if (tick()) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [qr.state, qr.expiresAt])

  // Esc 返回上一步（第 1 步无效）
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || busy || step <= 1) return
      movedRef.current = true
      setStep((step - 1) as Step)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, step])

  function goStep(next: Step) {
    movedRef.current = true
    setStep(next)
  }

  function goBack() {
    if (step <= 1) return
    goStep((step - 1) as Step)
  }

  async function submitStep(stepNo: Step, payload?: { resourceRoot: string }) {
    const body = payload === undefined ? { step: stepNo } : { step: stepNo, payload }
    try {
      const res = await api('/api/onboarding/step', { method: 'POST', body: JSON.stringify(body) })
      const data = (await res.json().catch(() => ({}))) as StepBody
      return { ok: res.ok, status: res.status, body: data }
    } catch {
      return { ok: false, status: 0, body: {} as StepBody }
    }
  }

  async function pickFolder() {
    try {
      const picked = await window.keeper?.file?.pickFolder?.()
      if (typeof picked === 'string' && picked !== '') {
        setRoot(picked)
        setRootEditable(false)
        setErr1('')
        return
      }
    } catch {
      // 落到兜底手输
    }
    // 兜底：没有 preload 时允许手输，避免完全走不下去
    setRootEditable(true)
    rootInputRef.current?.focus()
  }

  async function handleNext1() {
    if (busy) return
    const resourceRoot = root.trim()
    if (resourceRoot === '') {
      setErr1('请先选择资源目录')
      return
    }
    setBusy(true)
    setErr1('')
    try {
      const r = await submitStep(1, { resourceRoot })
      if (!r.ok) {
        setErr1(r.body.message ?? r.body.reason ?? (r.status === 0 ? '网络异常，请重试' : '请检查是否为绝对路径且可写'))
        return
      }
      setRoot(resourceRoot)
      goStep(2)
    } catch {
      // submitStep 与内层已收敛错误，这里只兜未预期 throw
    } finally {
      setBusy(false)
    }
  }

  async function handleNext2() {
    if (busy) return
    const name = username.trim()
    if (name === '') {
      setErr2('请填写用户名')
      return
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setErr2('密码至少 8 位，且同时包含字母与数字')
      return
    }
    if (password === name) {
      setErr2('密码不能与用户名相同')
      return
    }
    if (password !== password2) {
      setErr2('两次输入的密码不一致')
      return
    }
    setBusy(true)
    setErr2('')
    try {
      if (!accountExists) {
        let res: Response
        try {
          res = await api('/api/account', { method: 'POST', body: JSON.stringify({ username: name, password }) })
        } catch {
          setErr2('网络异常，请重试')
          return
        }
        const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
        if (!res.ok) {
          // 账号已存在说明上一次「建号成功、存进度失败」：视为已建，提示后可继续，避免卡死在第 2 步
          if (res.status === 409 && body.error === 'E_ACCOUNT_EXISTS') {
            setAccountExists(true)
            setErr2('账号已存在，可直接继续')
            return
          }
          setErr2(body.message ?? '请检查用户名与密码')
          return
        }
      }
      const r = await submitStep(2)
      if (!r.ok) {
        setErr2(r.body.message ?? (r.status === 0 ? '网络异常，请重试' : '保存进度失败，请重试'))
        return
      }
      setAccountExists(false)
      goStep(3)
    } catch {
      // submitStep 与内层已收敛错误，这里只兜未预期 throw
    } finally {
      setBusy(false)
    }
  }

  async function finishPairing(checkDevices: boolean) {
    if (busy) return
    setBusy(true)
    try {
      if (checkDevices) {
        // 「完成」不假装配对成功：以设备清单里是否真的多了一台手机为准
        try {
          const res = await fetch(`${BASE}/api/devices`)
          const body = (await res.json().catch(() => ({}))) as { devices?: unknown[] }
          setPaired(Array.isArray(body.devices) && body.devices.length > 0)
        } catch {
          setPaired(false)
        }
      }
      const r = await submitStep(3)
      if (!r.ok) {
        showToast(r.body.message ?? (r.status === 0 ? '网络异常，请重试' : '保存进度失败，请重试'))
        return
      }
      goStep(4)
    } catch {
      // submitStep 与内层已收敛错误，这里只兜未预期 throw
    } finally {
      setBusy(false)
    }
  }

  async function handleFinish() {
    if (busy) return
    setBusy(true)
    try {
      const r = await submitStep(4)
      if (!r.ok) {
        // 失败就留在第 4 步并提示，不静默跳走（跳走会闪回第 1 步）
        showToast(r.body.message ?? (r.status === 0 ? '网络异常，请重试' : `进入失败（${r.status}），请重试`))
        return
      }
      refreshGuard()
      navigate('/overview', { replace: true })
    } catch {
      // submitStep 与内层已收敛错误，这里只兜未预期 throw
    } finally {
      setBusy(false)
    }
  }

  const meta = STEP_META[step]
  const secondsLeft = qr.expiresAt > 0 ? Math.max(0, Math.floor((qr.expiresAt - now) / 1000)) : 0
  const pairCheckText =
    qr.state === 'expired'
      ? '二维码已过期，请重新生成'
      : qr.state === 'failed'
        ? '二维码生成失败，请点重新生成'
        : qr.base !== ''
          ? `${qr.base} · ${pad2(secondsLeft)} 秒后过期`
          : '核对码 —'
  const showPairRefresh = (qr.state === 'expired' || qr.state === 'failed') && !qr.loading
  const summaryRoot = root.trim() === '' ? '已记录' : root.trim()
  const summaryUser = username.trim() === '' ? '已创建' : username.trim()
  const summaryPair = paired ? '已配对' : '未配对（可稍后到同步页添加）'

  return (
    <div className="auth" data-testid="page.onboarding">
      <main className="card">
        <div className="auth-brand">KEEPER <b>· PC</b></div>
        <h2 data-testid="onboarding.ob-title">{meta.title}</h2>
        <p className="lead" data-testid="onboarding.ob-lead">{meta.lead}</p>

        <Steps
          className="steps"
          data-testid="onboarding.steps"
          current={step - 1}
          items={STEP_ITEMS}
        />
        <div className="step-label" data-testid="onboarding.step-label">{meta.label}</div>

        <section data-step={1} style={{ display: step === 1 ? 'block' : 'none' }}>
          <div data-testid="onboarding.fields-root">
            <div className="field">
              <label htmlFor="ob-root">资源目录（绝对路径、存在、可写）</label>
              <div className="input">
                <Input
                  id="ob-root"
                  ref={rootInputRef}
                  data-testid="onboarding.root"
                  value={root}
                  readOnly={!rootEditable}
                  placeholder="尚未选择目录"
                  onChange={(e) => {
                    setRoot(e.target.value)
                    setErr1('')
                  }}
                />
                <Button
                  size="small"
                  autoInsertSpace={false}
                  data-testid="onboarding.pick-root"
                  onClick={() => void pickFolder()}
                >
                  浏览…
                </Button>
              </div>
              <p className="hintline">不能是磁盘根或用户主目录；<b>此步只记录路径，不做扫描</b>。</p>
            </div>
          </div>
          <div data-testid="onboarding.err-1">
            {err1 !== ''
              ? (
                <Alert
                  className="err-alert"
                  type="error"
                  showIcon
                  message={(
                    <span>
                      <b>目录不合法</b>
                      <span data-testid="onboarding.err-1-text">{`：${err1}`}</span>
                    </span>
                  )}
                />
              )
              : <span data-testid="onboarding.err-1-text" />}
          </div>
          <div className="acts">
            <span></span>
            <div className="right">
              <Button
                type="primary"
                autoInsertSpace={false}
                data-testid="onboarding.next-1"
                disabled={busy || root.trim() === ''}
                onClick={() => void handleNext1()}
              >
                {busy && step === 1 ? '检查中…' : '下一步'}
              </Button>
            </div>
          </div>
        </section>

        <section data-step={2} style={{ display: step === 2 ? 'block' : 'none' }}>
          <div data-testid="onboarding.fields-account">
            <div className="field">
              <label htmlFor="ob-username">用户名</label>
              <Input
                id="ob-username"
                data-testid="onboarding.username"
                value={username}
                placeholder="请输入用户名"
                autoComplete="off"
                onChange={(e) => {
                  setUsername(e.target.value)
                  setAccountExists(false)
                  setErr2('')
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="ob-password">密码</label>
              <Input.Password
                id="ob-password"
                data-testid="onboarding.password"
                value={password}
                autoComplete="new-password"
                onChange={(e) => setPassword(e.target.value)}
              />
              <p className="hintline">≥ 8 位，含字母与数字，不能与用户名相同。</p>
            </div>
            <div className="field">
              <label htmlFor="ob-password2">确认密码</label>
              <Input.Password
                id="ob-password2"
                data-testid="onboarding.password2"
                value={password2}
                autoComplete="new-password"
                onChange={(e) => setPassword2(e.target.value)}
              />
            </div>
          </div>
          <div data-testid="onboarding.err-2">
            {err2 !== ''
              ? (
                <Alert
                  className="err-alert"
                  type="error"
                  showIcon
                  message={(
                    <span>
                      <b>账号没建成</b>
                      <span data-testid="onboarding.err-2-text">{`：${err2}`}</span>
                    </span>
                  )}
                />
              )
              : <span data-testid="onboarding.err-2-text" />}
          </div>
          <div className="acts">
            <Button
              autoInsertSpace={false}
              data-testid="onboarding.back-2"
              disabled={busy}
              onClick={goBack}
            >
              上一步
            </Button>
            <div className="right">
              <Button
                type="primary"
                autoInsertSpace={false}
                data-testid="onboarding.next-2"
                disabled={busy}
                onClick={() => void handleNext2()}
              >
                {busy && step === 2 ? '创建中…' : '创建并继续'}
              </Button>
            </div>
          </div>
        </section>

        <section data-step={3} style={{ display: step === 3 ? 'block' : 'none' }}>
          <div data-testid="onboarding.fields-pair">
            <div className="field">
              <label>手机配对</label>
              <p className="hintline">
                用手机扫描设置页的二维码，或在手机上输入 6 位配对码；也可以先跳过，稍后在设置里配对。
              </p>
            </div>
          </div>
          <div
            className={`qr${qr.state === 'expired' ? ' expired' : ''}`}
            data-testid="onboarding.pair-qr"
            style={{ width: '132px', height: '132px', margin: '8px auto', opacity: qr.state === 'expired' ? 0.35 : 1 }}
          >
            {qr.html !== ''
              ? <span dangerouslySetInnerHTML={{ __html: qr.html }} />
              : <span className="placeholder">{qr.state === 'failed' ? '二维码生成失败' : '二维码'}</span>}
          </div>
          <p
            className="cc"
            data-testid="onboarding.pair-check"
            style={{ textAlign: 'center', fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--text-2)', margin: '0 0 6px' }}
          >
            {pairCheckText}
          </p>
          <Button
            size="small"
            autoInsertSpace={false}
            data-testid="onboarding.pair-refresh"
            style={{ margin: '0 auto 10px', display: showPairRefresh ? 'block' : 'none' }}
            onClick={() => void refreshQr()}
          >
            重新生成二维码
          </Button>
          <div className="acts">
            <Button
              autoInsertSpace={false}
              data-testid="onboarding.back-3"
              disabled={busy}
              onClick={goBack}
            >
              上一步
            </Button>
            <div className="right">
              <Button
                autoInsertSpace={false}
                data-testid="onboarding.skip-3"
                disabled={busy}
                onClick={() => void finishPairing(false)}
              >
                稍后再配
              </Button>
              <Button
                type="primary"
                autoInsertSpace={false}
                data-testid="onboarding.next-3"
                disabled={busy}
                onClick={() => void finishPairing(true)}
              >
                {busy && step === 3 ? '保存中…' : '完成'}
              </Button>
            </div>
          </div>
        </section>

        <section data-step={4} style={{ display: step === 4 ? 'block' : 'none' }}>
          <div className="summary">
            <div className="r">
              <span className="k">目录</span>
              <span className="v" data-testid="onboarding.sum-root">{summaryRoot}</span>
            </div>
            <div className="r">
              <span className="k">账号</span>
              <span className="v" data-testid="onboarding.sum-user">{summaryUser}</span>
            </div>
            <div className="r">
              <span className="k">手机</span>
              <span className="v" data-testid="onboarding.sum-pair">{summaryPair}</span>
            </div>
          </div>
          <div className="acts">
            <Button
              autoInsertSpace={false}
              data-testid="onboarding.back-4"
              disabled={busy}
              onClick={goBack}
            >
              上一步
            </Button>
            <div className="right">
              <Button
                type="primary"
                autoInsertSpace={false}
                data-testid="onboarding.finish"
                disabled={busy}
                onClick={() => void handleFinish()}
              >
                {busy && step === 4 ? '进入中…' : '进入守藏'}
              </Button>
            </div>
          </div>
        </section>
      </main>
      <div data-testid="onboarding.toast" role="status" aria-live="polite" className="sr-only">
        {toastText}
      </div>
    </div>
  )
}
