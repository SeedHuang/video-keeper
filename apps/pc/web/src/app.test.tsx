import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { useEffect } from 'react'
import { api, getJson, getToken, setUnauthorizedHandler, setToken } from './services/api'
import { usePolling } from './hooks/usePolling'
import Guard, { refreshGuard } from './guards/guard'
import { decideGuard } from './guards/decide'

function LibraryStub() {
  useEffect(() => { void getJson('/api/library/files', {}) }, [])
  return <div data-testid="app-shell">资源</div>
}

function renderAt(hash: string, node: React.ReactNode) {
  window.location.hash = hash
  return render(
    <HashRouter>
      <Routes>
        <Route path="/login" element={<div data-testid="page.login">登录</div>} />
        <Route path="/library" element={<LibraryStub />} />
      </Routes>
    </HashRouter>,
  )
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

beforeEach(() => { window.location.hash = '' })

describe('TC-014 401 跳登录且清 token', () => {
  it('hash 变 #/login，token 为 null，且用 replace', async () => {
    setToken('t0ken')
    // jsdom 只实现同文档 hash 变更；replace('/login') 属跨文档导航会被忽略（Not implemented），
    // 故桩里把 hash 路由目标写成 '#' + to，既保留 replace 语义（不压栈）又能断言 hash。
    const navigate = vi.fn((to: string) => { window.location.replace(`#${to}`) })
    setUnauthorizedHandler(() => navigate('/login'))
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 401)))
    renderAt('#/library', <LibraryStub />)
    // 快照必须取在进入业务页之后：jsdom 里 `location.hash = …`（renderAt 的落位）本身会压栈，
    // 取在前面会把落位记成跳转的增量。此后只有跳转能改变 history.length，push 仍会被判红。
    const before = history.length
    await waitFor(() => expect(window.location.hash).toBe('#/login'))
    expect(localStorage.getItem('keeper.token')).toBeNull()
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(history.length).toBe(before)
  })
})

describe('TC-014b 公开端点不被无 token 短路', () => {
  it('无 token 时 /api/auth/login 仍会发真实请求', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ token: 't0ken' }))
    vi.stubGlobal('fetch', fetchMock)
    localStorage.clear()
    const res = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'a', password: 'b' }) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(res.status).toBe(200)
  })

  it('无 token 时 /api/onboarding/state 仍会发真实请求', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ completed: false }))
    vi.stubGlobal('fetch', fetchMock)
    localStorage.clear()
    await api('/api/onboarding/state')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('无 token 时业务路径仍被短路（/api/library/files 不发）', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}))
    vi.stubGlobal('fetch', fetchMock)
    localStorage.clear()
    const res = await api('/api/library/files')
    expect(res.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('TC-014c 登录失败(401)不触发全局跳转', () => {
  it('公开端点 401 只清 token，不调 handler', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 401)))
    localStorage.clear()
    const res = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'a', password: 'b' }) })
    expect(res.status).toBe(401)
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('TC-015 无 token 不发业务请求', () => {
  it('业务路径调用数为 0', async () => {
    // 桩必须声明入参，否则 mock.calls 的元组类型为 []，c[0] 取不到
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => jsonResponse({}))
    vi.stubGlobal('fetch', fetchMock)
    renderAt('#/library', <LibraryStub />)
    const business = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/library'))
    expect(business).toHaveLength(0)
  })
})

describe('TC-016 并发 401 只跳一次且不再打', () => {
  it('两路并发 401 只触发一次 handler', async () => {
    setToken('t0ken')
    const navigate = vi.fn((to: string) => { window.location.replace(`#${to}`) })
    setUnauthorizedHandler(() => navigate('/login'))
    const fetchMock = vi.fn(async () => jsonResponse({}, 401))
    vi.stubGlobal('fetch', fetchMock)

    function TwinStub() {
      useEffect(() => {
        void getJson('/api/library/a', {})
        void getJson('/api/library/b', {})
      }, [])
      return <div data-testid="app-shell">资源</div>
    }

    // 直接 render 而非 renderAt：renderAt 挂的是 LibraryStub，且 hash 需先落到 /library 才匹配路由
    window.location.hash = '#/library'
    render(
      <HashRouter>
        <Routes>
          <Route path="/library" element={<TwinStub />} />
        </Routes>
      </HashRouter>,
    )

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(navigate).toHaveBeenCalledTimes(1)
    const after = fetchMock.mock.calls.length
    await new Promise((r) => setTimeout(r, 50))
    expect(fetchMock.mock.calls.length).toBe(after)
    expect(localStorage.getItem('keeper.token')).toBeNull()
  })
})

describe('TC-037a usePolling 卸载即停', () => {
  it('卸载后推进 5s 不再调用 task，timer 归零', async () => {
    vi.useFakeTimers()
    const task = vi.fn(async () => {})
    function Poller() {
      usePolling(task, 2000)
      return <div data-testid="poller" />
    }
    const view = render(<Poller />)
    await vi.advanceTimersByTimeAsync(2000)
    expect(task).toHaveBeenCalledTimes(1)
    view.unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(task).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()
  })
})

describe('TC-017a 脏 token 按未登录处理', () => {
  it.each(['null', 'undefined', ''])('token=%p 时 getToken 返回 null 并清掉', (raw) => {
    localStorage.setItem('keeper.token', raw)
    expect(getToken()).toBeNull()
    expect(localStorage.getItem('keeper.token')).toBeNull()
  })

  it('正常值原样返回', () => {
    localStorage.setItem('keeper.token', 'ok-token')
    expect(getToken()).toBe('ok-token')
  })
})

const StateStub = () => <div data-testid="app-shell">业务</div>
const OnboardingStub = () => <div data-testid="page.onboarding">引导</div>
const LoginStub = () => <div data-testid="page.login">登录</div>

function renderGuard(hash: string) {
  window.location.hash = hash
  return render(
    <HashRouter>
      <Routes>
        <Route path="/" element={<Guard />}>
          <Route path="/login" element={<LoginStub />} />
          <Route path="/onboarding" element={<OnboardingStub />} />
          <Route path="/overview" element={<StateStub />} />
          <Route path="/library" element={<StateStub />} />
        </Route>
      </Routes>
    </HashRouter>,
  )
}

function stateMock(payload: unknown, status = 200) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/onboarding/state')) return jsonResponse(payload, status)
    return jsonResponse({})
  })
}

describe('TC-017 顺序：onboarding 未完成优先于无 token', () => {
  it('两条件同时命中落 #/onboarding', () => {
    expect(decideGuard({ path: '/crawler', completed: false, hasToken: false, stateFailed: false })).toBe('/onboarding')
  })

  it('脏 token 按未登录处理并清掉', async () => {
    localStorage.setItem('keeper.token', 'null')
    vi.stubGlobal('fetch', stateMock({ completed: true }))
    renderGuard('#/library')
    await waitFor(() => expect(window.location.hash).toBe('#/login'))
    expect(localStorage.getItem('keeper.token')).toBeNull()
  })
})

describe('TC-018 未完成引导跳 #/onboarding 且裸布局', () => {
  it('重定向后不再重复拉 state', async () => {
    setToken('t0ken')
    const fetchMock = stateMock({ completed: false })
    vi.stubGlobal('fetch', fetchMock)
    renderGuard('#/overview')
    await waitFor(() => expect(window.location.hash).toBe('#/onboarding'))
    expect(screen.queryByTestId('app-shell')).toBeNull()
    const stateCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/onboarding/state'))
    expect(stateCalls).toHaveLength(1)
  })
})

describe('TC-018b 引导完成后守卫可刷新状态', () => {
  it('refreshGuard 后从 /onboarding 放到 /overview', async () => {
    setToken('t0ken')
    let completed = false
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/onboarding/state')) return jsonResponse({ completed })
      return jsonResponse({})
    }))
    renderGuard('#/onboarding')
    await waitFor(() => expect(window.location.hash).toBe('#/onboarding'))
    completed = true
    act(() => refreshGuard())
    await waitFor(() => expect(window.location.hash).toBe('#/overview'))
  })
})

describe('TC-018c 引导完成刷新守卫置 loading 防弹回（R-20）', () => {
  it('refreshGuard 后立即 navigate overview：不弹回 onboarding，最终落 #/login', async () => {
    localStorage.clear()
    let completed = false
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/onboarding/state')) return jsonResponse({ completed })
      return jsonResponse({})
    })
    vi.stubGlobal('fetch', fetchMock)

    // 记录引导页挂载次数：若守卫用旧快照把路由弹回 /onboarding，就会再挂载一次
    let onboardingMounts = 0
    function OnboardingProbe() {
      const navigate = useNavigate()
      useEffect(() => { onboardingMounts += 1 }, [])
      return (
        <button
          data-testid="probe.finish"
          onClick={() => {
            completed = true
            refreshGuard()
            navigate('/overview', { replace: true })
          }}
        >
          进入守藏
        </button>
      )
    }

    window.location.hash = '#/onboarding'
    render(
      <HashRouter>
        <Routes>
          <Route path="/" element={<Guard />}>
            <Route path="/login" element={<div data-testid="page.login">登录</div>} />
            <Route path="/onboarding" element={<OnboardingProbe />} />
            <Route path="/overview" element={<div data-testid="app-shell">业务</div>} />
          </Route>
        </Routes>
      </HashRouter>,
    )

    await screen.findByTestId('probe.finish')
    expect(onboardingMounts).toBe(1)

    await userEvent.setup().click(screen.getByTestId('probe.finish'))

    await waitFor(() => expect(window.location.hash).toBe('#/login'))
    expect(screen.getByTestId('page.login')).toBeInTheDocument()
    // 没有弹回 /onboarding 的中间态：引导页只挂载过 1 次
    expect(onboardingMounts).toBe(1)
    // state 被重拉一次（挂载 1 次 + refreshGuard 1 次）
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/onboarding/state'))).toHaveLength(2)
  })
})

describe('TC-019 已完成 + 无 token 落 #/login（不是 onboarding）', () => {
  it('引导完成不误判为未登录', async () => {
    vi.stubGlobal('fetch', stateMock({ completed: true }))
    renderGuard('#/overview')
    await waitFor(() => expect(window.location.hash).toBe('#/login'))
  })
})

describe('TC-019b state 返回 401 时去登录而不是错误页', () => {
  it('401 → #/login 且不进 guard.error', async () => {
    setToken('bad-token')
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/onboarding/state')) return jsonResponse({}, 401)
      return jsonResponse({})
    }))
    renderGuard('#/overview')
    await waitFor(() => expect(window.location.hash).toBe('#/login'))
    expect(screen.queryByTestId('guard.error')).toBeNull()
  })
})

describe('TC-020 state 失败停在可读错误态', () => {
  it('请求 ≤2 次、hash 不震荡、有重试入口', async () => {
    setToken('t0ken')
    const fetchMock = vi.fn(async () => { throw new Error('offline') })
    vi.stubGlobal('fetch', fetchMock)
    renderGuard('#/overview')
    await screen.findByTestId('guard.error')
    expect(screen.getByTestId('guard.error').textContent).toMatch(/失败|重试|不可用/)
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2))
    expect(window.location.hash).toBe('#/overview')
  })

  it('点重试后能恢复到允许态', async () => {
    setToken('t0ken')
    let fail = true
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/onboarding/state')) {
        if (fail) throw new Error('offline')
        return jsonResponse({ completed: true })
      }
      return jsonResponse({})
    }))
    renderGuard('#/overview')
    await screen.findByTestId('guard.error')
    fail = false
    const user = userEvent.setup()
    await user.click(screen.getByTestId('guard.retry'))
    await waitFor(() => expect(screen.queryByTestId('guard.error')).toBeNull())
  })
})
