import { useCallback, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from '@umijs/max'
import { Button, Result } from 'antd'
import { decideGuard } from './decide'
import { api, clearToken, getToken, setUnauthorizedHandler } from '@/services/api'

interface StateResp {
  completed?: boolean
}

let refreshHandler: (() => void) | null = null

/** 引导完成后由页面调用：让守卫重新拉一次 state（布局路由不会因 hash 变化重建） */
export function refreshGuard(): void {
  refreshHandler?.()
}

export default function Guard() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [completed, setCompleted] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const alive = useRef(true)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await api('/api/onboarding/state')
        if (!alive.current) return
        if (res.status === 401) {
          // 会话失效：按「引导已完成、需要重新登录」处理，交给判定去 /login
          clearToken()
          setCompleted(true)
          setLoading(false)
          return
        }
        if (!res.ok) throw new Error(`state ${res.status}`)
        const data = (await res.json()) as StateResp
        setCompleted(Boolean(data.completed))
        setLoading(false)
        return
      } catch {
        // 一次重试，仍失败则进可读错误态
      }
    }
    if (!alive.current) return
    setFailed(true)
    setLoading(false)
  }, [])

  useEffect(() => {
    // 置 loading 后重拉：否则同一批处理里路由更新先落地，重定向 effect 会用旧快照把页面弹回
    refreshHandler = () => {
      setLoading(true)
      setTick((t) => t + 1)
    }
    return () => { refreshHandler = null }
  }, [])

  useEffect(() => {
    alive.current = true
    void load()
    return () => { alive.current = false }
  }, [load, tick])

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
