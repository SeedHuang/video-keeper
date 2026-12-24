// src/pages/login/index.tsx
import { useEffect, useState } from 'react'
import { useNavigate } from '@umijs/max'
import { Button, Form, Input } from 'antd'
import { api, setToken } from '@/services/api'
import { refreshGuard } from '@/guards/guard'

interface LoginResp {
  token?: string
  error?: string
  remainSeconds?: number
}

interface QrResp {
  qrSvg?: string
  checkCode?: string
  expiresAt?: number
}

function formatLock(seconds: number): string {
  return `已锁定，还需 ${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
}

export default function Login() {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [lockLeft, setLockLeft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [qrHtml, setQrHtml] = useState('')
  const [checkCode, setCheckCode] = useState('')
  const [qrExpired, setQrExpired] = useState(false)
  const [expiresAt, setExpiresAt] = useState(0)

  const locked = lockLeft > 0

  useEffect(() => {
    if (lockLeft <= 0) return
    const timer = setInterval(() => setLockLeft((n) => (n <= 1 ? 0 : n - 1)), 1000)
    return () => clearInterval(timer)
  }, [lockLeft > 0])

  // 锁定到期后清掉提示文案
  useEffect(() => {
    if (lockLeft === 0 && error.startsWith('已锁定')) setError('')
  }, [lockLeft, error])

  useEffect(() => {
    if (expiresAt <= 0) return
    const timer = setInterval(() => {
      if (Date.now() >= expiresAt) {
        setQrExpired(true)
        clearInterval(timer)
      }
    }, 500)
    return () => clearInterval(timer)
  }, [expiresAt])

  async function refreshQr() {
    setQrExpired(false)
    try {
      const res = await api('/api/pairing/qr', { method: 'POST', body: '{}' })
      const body = (await res.json().catch(() => ({}))) as QrResp
      if (typeof body.qrSvg === 'string' && body.qrSvg !== '') {
        setQrHtml(body.qrSvg)
        setCheckCode(`核对码 ${body.checkCode ?? ''}`)
        setExpiresAt(Number(body.expiresAt ?? 0))
        return
      }
    } catch {
      // 网络失败按生成失败处理
    }
    setQrHtml('')
    setCheckCode('二维码生成失败，请点重新生成')
    setQrExpired(true)
  }

  useEffect(() => { void refreshQr() }, [])

  async function submit(values: { username?: string; password?: string }) {
    if (locked || busy) return
    setBusy(true)
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: values.username ?? '', password: values.password ?? '' }),
      })
      const body = (await res.json().catch(() => ({}))) as LoginResp
      if (body.token) {
        setToken(body.token)
        refreshGuard()
        navigate('/overview', { replace: true })
        return
      }
      if (body.error === 'E_LOCKED') {
        setLockLeft(Number(body.remainSeconds ?? 0))
        setError(formatLock(Number(body.remainSeconds ?? 0)))
        return
      }
      setError('用户名或密码不正确')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login card" data-testid="page.login">
      <h1>守藏</h1>
      <div data-testid="login.fields-login">
        <Form onFinish={submit} autoComplete="off">
          <Form.Item name="username">
            <Input data-testid="login.username" placeholder="用户名" autoComplete="username" disabled={locked} />
          </Form.Item>
          <Form.Item name="password">
            <Input.Password data-testid="login.password" placeholder="密码" autoComplete="current-password" disabled={locked} />
          </Form.Item>
          <div data-testid="login.error" className="err">{error.startsWith('已锁定') ? '' : error}</div>
          <div data-testid="login.lock-hint" className="lock">{locked ? formatLock(lockLeft) : ''}</div>
          <Button htmlType="submit" data-testid="login.submit" disabled={locked || busy} block>
            {busy ? '登录中…' : '登录'}
          </Button>
        </Form>
      </div>
      <div className="qr-box" data-testid="login.qr" data-expired={qrExpired ? 'true' : 'false'}>
        {qrHtml ? <span dangerouslySetInnerHTML={{ __html: qrHtml }} /> : <span className="placeholder">二维码生成失败</span>}
        <div className="qr-code" data-testid="login.check-code">{qrExpired ? '二维码已过期，请重新生成' : checkCode}</div>
      </div>
      <div data-testid="login.qr-refresh">
        <Button data-testid="login.refresh" disabled={locked} onClick={() => void refreshQr()}>重新生成</Button>
      </div>
    </div>
  )
}
