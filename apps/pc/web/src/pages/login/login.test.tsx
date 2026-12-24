import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, configure, getConfig, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter, Route, Routes } from 'react-router-dom'
import Login from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderLogin() {
  window.location.hash = '#/login'
  return render(
    <HashRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/overview" element={<div data-testid="page.overview" />} />
      </Routes>
    </HashRouter>,
  )
}

async function fillAndSubmit() {
  const user = userEvent.setup()
  await user.type(screen.getByTestId('login.username'), 'admin')
  await user.type(screen.getByTestId('login.password'), 'secret')
  await user.click(screen.getByTestId('login.submit'))
  return user
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/pairing/qr')) return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    return jsonResponse({})
  }))
})

// RTL 默认的 asyncWrapper 用 setTimeout(0) 排空微任务，只在检测到 jest 时才推进假定时器；
// vitest 下不推进 → userEvent 在假定时器测试里永久挂起。这里换成 act 包裹的版本。
const defaultAsyncWrapper = getConfig().asyncWrapper

function useVitestFakeTimerAsyncWrapper() {
  configure({
    asyncWrapper: async (cb) => {
      let result: unknown
      await act(async () => { result = await cb() })
      return result
    },
  })
}

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
})

describe('TC-021 正常态', () => {
  it('写 token、replace 到 overview、按钮复原、只发一次', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) return jsonResponse({ token: 't0ken' })
      if (url.includes('/api/pairing/qr')) return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
      return jsonResponse({})
    })
    vi.stubGlobal('fetch', fetchMock)
    renderLogin()
    await fillAndSubmit()
    await waitFor(() => expect(window.location.hash).toBe('#/overview'))
    expect(localStorage.getItem('keeper.token')).toBe('t0ken')
    expect(screen.queryByTestId('login.submit')).toBeNull()
    const loginCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login'))
    expect(loginCalls).toHaveLength(1)
  })
})

describe('TC-022 错误态', () => {
  it('固定文案、不写 token、按钮可点', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) return jsonResponse({ error: 'E_BAD_CREDENTIALS' })
      return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    }))
    renderLogin()
    await fillAndSubmit()
    await waitFor(() => expect(screen.getByTestId('login.error').textContent).toBe('用户名或密码不正确'))
    expect(localStorage.getItem('keeper.token')).toBeNull()
    expect(window.location.hash).toBe('#/login')
    expect(screen.getByTestId('login.submit')).not.toBeDisabled()
  })
})

describe('TC-023 锁定态', () => {
  it('三控件禁用、倒计时递减、锁定期不发请求', async () => {
    vi.useFakeTimers()
    useVitestFakeTimerAsyncWrapper()
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) return jsonResponse({ error: 'E_LOCKED', remainSeconds: 61 })
      return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderLogin()
    const user = userEvent.setup({ delay: null })
    await user.type(screen.getByTestId('login.username'), 'admin')
    await user.type(screen.getByTestId('login.password'), 'secret')
    await user.click(screen.getByTestId('login.submit'))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByTestId('login.lock-hint').textContent).toBe('已锁定，还需 1 分 1 秒')
    expect(screen.getByTestId('login.username')).toBeDisabled()
    expect(screen.getByTestId('login.password')).toBeDisabled()
    expect(screen.getByTestId('login.submit')).toBeDisabled()
    const loginCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login')).length
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByTestId('login.lock-hint').textContent).toBe('已锁定，还需 0 分 58 秒')
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login')).length).toBe(loginCalls)
  })
})

describe('TC-024 二维码过期态', () => {
  it('过期文案 + 重新生成可点', async () => {
    vi.useFakeTimers()
    let qrCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/pairing/qr')) {
        qrCalls += 1
        return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 2000 })
      }
      return jsonResponse({})
    }))
    renderLogin()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2100) })
    expect(screen.getByTestId('login.qr')).toHaveAttribute('data-expired', 'true')
    expect(screen.getByText('二维码已过期，请重新生成')).toBeInTheDocument()
    expect(screen.getByTestId('login.refresh')).not.toBeDisabled()
  })
})

describe('TC-025 回车只发一次', () => {
  it('密码框与用户名框各回车一次，每次 +1', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/login')) return jsonResponse({ error: 'E_BAD_CREDENTIALS' })
      return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderLogin()
    const user = userEvent.setup()
    await user.type(screen.getByTestId('login.username'), 'admin')
    await user.type(screen.getByTestId('login.password'), 'secret{Enter}')
    await waitFor(() => expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login'))).toHaveLength(1))
    await user.type(screen.getByTestId('login.username'), '{Enter}')
    await waitFor(() => expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login'))).toHaveLength(2))
  })
})
