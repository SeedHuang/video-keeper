import { useCallback, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from '@umijs/max'
import { Button, Result } from 'antd'
import { decideGuard } from './decide'
import { getJson, getToken, setUnauthorizedHandler } from '@/services/api'

interface StateResp {
  completed?: boolean
}

export default function Guard() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [completed, setCompleted] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const alive = useRef(true)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await getJson<StateResp | null>('/api/onboarding/state', null)
        if (!alive.current) return
        if (res === null) throw new Error('state unavailable')
        setCompleted(Boolean(res.completed))
        setLoading(false)
        return
      } catch {
        // 一次重试，仍失败则进可读错误态（不重定向、不白屏）
      }
    }
    if (!alive.current) return
    setFailed(true)
    setLoading(false)
  }, [])

  useEffect(() => {
    alive.current = true
    void load()
    return () => { alive.current = false }
  }, [load])

  useEffect(() => {
    setUnauthorizedHandler(() => navigate('/login', { replace: true }))
  }, [navigate])

  const decision = decideGuard({ path: pathname, completed, hasToken: getToken() !== null, stateFailed: failed })

  useEffect(() => {
    if (loading) return
    if (decision === 'allow' || decision === 'error') return
    navigate(decision, { replace: true })
  }, [decision, loading, navigate])

  if (loading) return <div data-testid="guard.loading">正在读取初始化状态…</div>
  if (decision === 'error') {
    return (
      <div data-testid="guard.error">
        <Result
          status="warning"
          title="无法读取初始化状态"
          subTitle="请确认本地服务已启动，然后重试"
          extra={<Button data-testid="guard.retry" onClick={() => void load()}>重试</Button>}
        />
      </div>
    )
  }
  return <Outlet />
}
