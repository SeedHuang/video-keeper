import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { useEffect } from 'react'
import { api, getJson, setUnauthorizedHandler, setToken } from './services/api'
import { usePolling } from './hooks/usePolling'

function LibraryStub() {
  useEffect(() => { void getJson('/api/library/files', {}) }, [])
  return <div data-testid="app-shell">资源</div>
}

function CrawlerStub() {
  const load = () => getJson('/api/crawler/jobs', {})
  useEffect(() => { void load() }, [])
  usePolling(load, 2000)
  return <div data-testid="app-shell">抓取</div>
}

function renderAt(hash: string, node: React.ReactNode) {
  window.location.hash = hash
  return render(
    <HashRouter>
      <Routes>
        <Route path="/login" element={<div data-testid="page.login">登录</div>} />
        <Route path="/library" element={<LibraryStub />} />
        <Route path="/crawler" element={<CrawlerStub />} />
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

describe('TC-016 轮询中 401 只跳一次且不再打', () => {
  it('第二次起 401 后请求数不再增长', async () => {
    vi.useFakeTimers()
    setToken('t0ken')
    const navigate = vi.fn((to: string) => { window.location.replace(to) })
    setUnauthorizedHandler(() => navigate('/login'))
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1
      return calls === 1 ? jsonResponse({}) : jsonResponse({}, 401)
    }))
    renderAt('#/crawler', <CrawlerStub />)
    await vi.advanceTimersByTimeAsync(2000)
    expect(navigate).toHaveBeenCalledTimes(1)
    const after401 = calls
    await vi.advanceTimersByTimeAsync(10000)
    expect(calls).toBe(after401)
    expect(localStorage.getItem('keeper.token')).toBeNull()
    vi.useRealTimers()
  })
})
