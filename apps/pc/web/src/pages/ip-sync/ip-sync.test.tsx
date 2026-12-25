import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import IpSync from './index'

// jsdom 对 getComputedStyle 的伪元素参数只报 not implemented（antd Table / Modal 量滚动条宽会触发），忽略第二参即可
const rawGetComputedStyle = window.getComputedStyle.bind(window)
window.getComputedStyle = ((elt: Element, pseudoElt?: string | null) =>
  pseudoElt ? rawGetComputedStyle(elt) : rawGetComputedStyle(elt, pseudoElt)) as typeof window.getComputedStyle

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

const RUN = {
  id: 'run_1',
  mode: 'incremental',
  status: 'succeeded',
  total: 2,
  done: 2,
  succeeded: 2,
  failed: 0,
  ambiguous: 0,
  skipped: 0,
  cancelled: 0,
  error: null,
  startedAt: 1700000000000,
  finishedAt: 1700000005000,
}
const ITEMS = [
  { runId: 'run_1', key: 'root|九门|0000', label: '九门', kind: 'tvseries', stage: 'done', status: 'success', candidates: [], error: null, attempts: 0, updatedAt: 1 },
]
const CANDIDATES = [
  { title: '九门A', foreignName: null, year: 2026, type: 'tvseries', overview: '候选 A' },
  { title: '九门B', foreignName: null, year: 2026, type: 'tvseries', overview: '候选 B' },
]

let stateBody: Record<string, unknown>
let fetchMock: ReturnType<typeof vi.fn>

function mount() {
  window.location.hash = '#/ip-sync'
  return render(
    <AntdApp>
      <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/ip-sync" element={<IpSync />} />
          <Route path="/library" element={<div data-testid="page.library" />} />
        </Routes>
      </HashRouter>
    </AntdApp>,
  )
}

beforeEach(() => {
  localStorage.setItem('keeper.token', 't0ken')
  stateBody = { active: null, latest: RUN, pendingChoices: [], runs: [RUN] }
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/library/deepseek-sync/state')) return jsonResponse(stateBody)
    if (url.includes('/api/library/deepseek-sync/items')) return jsonResponse({ items: ITEMS, total: 1, counts: { success: 1 } })
    if (url.includes('/cancel')) return jsonResponse({ ok: true })
    if (url.includes('/retry')) return jsonResponse({ runId: 'run_2', count: 1 })
    if (url.includes('/choose')) return jsonResponse({ key: 'root|九门|0000', status: 'choosing' })
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('IP 同步页', () => {
  it('渲染进度/计数/明细；成功运行不轮询', async () => {
    mount()
    await waitFor(() => expect(screen.getByTestId('ip-sync.progress')).toHaveTextContent('已完成 2/2 · 成功 2'))
    await waitFor(() => expect(screen.getByTestId('ip-sync.items')).toHaveTextContent('九门'))
    expect(screen.getByTestId('ip-sync.run-status')).toHaveTextContent('已完成')
    const stateCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/state')).length
    expect(stateCalls).toBe(1)
  })

  it('运行中轮询 state；点取消调用 cancel；结束后停止轮询', async () => {
    vi.useFakeTimers()
    const running = { ...RUN, id: 'run_live', status: 'running', done: 1, succeeded: 1 }
    stateBody = { active: running, latest: running, pendingChoices: [], runs: [running] }
    mount()
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    const stateCount = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('/state')).length
    expect(stateCount()).toBe(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    expect(stateCount()).toBeGreaterThanOrEqual(2)

    fireEvent.click(screen.getByTestId('ip-sync.cancel'))
    await act(async () => {
      await Promise.resolve()
    })
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/cancel'))).toBe(true)

    const cancelled = { ...running, status: 'cancelled', cancelled: 1 }
    stateBody = { active: null, latest: cancelled, pendingChoices: [], runs: [cancelled] }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    const settled = stateCount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(stateCount()).toBe(settled)
  })

  it('待选择弹窗：关闭后本轮会话不再自动弹；从待选择卡片重开并确认 choose', async () => {
    const pending = { key: 'root|九门|0000', label: '九门', localTitle: '九门', candidates: CANDIDATES }
    stateBody = { active: null, latest: { ...RUN, ambiguous: 1 }, pendingChoices: [pending], runs: [{ ...RUN, ambiguous: 1 }] }
    mount()
    await waitFor(() => expect(screen.getByText('候选 A')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(screen.queryByText('候选 A')).toBeNull())

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.queryByText('候选 A')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '选择' }))
    await waitFor(() => expect(screen.getByText('候选 B')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('radio', { name: /九门B/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认并再次查询' }))
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).includes('/choose'))
      expect(call).toBeDefined()
      const init = (call as [RequestInfo, RequestInit])[1]
      const body = JSON.parse(String(init?.body ?? '{}')) as { key: string; candidate: { title: string } }
      expect(body.key).toBe('root|九门|0000')
      expect(body.candidate.title).toBe('九门B')
    })
  })

  it('取消失败后错误提示在后续 state 刷新成功后仍保留', async () => {
    vi.useFakeTimers()
    const running = { ...RUN, id: 'run_live', status: 'running', done: 1, succeeded: 1 }
    stateBody = { active: running, latest: running, pendingChoices: [], runs: [running] }
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/library/deepseek-sync/state')) return jsonResponse(stateBody)
      if (url.includes('/api/library/deepseek-sync/items')) return jsonResponse({ items: ITEMS, total: 1, counts: { success: 1 } })
      if (url.includes('/cancel')) return jsonResponse({ error: 'E_RUN_NOT_FOUND', message: '任务不在运行中' }, 409)
      return jsonResponse({})
    })
    mount()
    await act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve()
    })
    expect(screen.getByTestId('ip-sync.cancel')).not.toBeDisabled()
    fireEvent.click(screen.getByTestId('ip-sync.cancel'))
    await act(async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve()
    })
    expect(screen.getByTestId('ip-sync.error')).toHaveTextContent('取消失败，任务可能已结束')
    // 运行中轮询再成功刷新一次 state，动作错误不应被清掉
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    expect(screen.getByTestId('ip-sync.error')).toHaveTextContent('取消失败，任务可能已结束')
  })

  it('切换到历史 run 后进度/状态与 retry 目标均指向该历史 run', async () => {
    const latestRun = { ...RUN, id: 'run_new', mode: 'incremental', status: 'succeeded', total: 4, done: 4, succeeded: 4 }
    const oldRun = {
      ...RUN,
      id: 'run_old',
      mode: 'full',
      status: 'cancelled',
      total: 5,
      done: 3,
      succeeded: 2,
      failed: 1,
      cancelled: 1,
    }
    stateBody = { active: null, latest: latestRun, pendingChoices: [], runs: [latestRun, oldRun] }
    mount()
    await waitFor(() => expect(screen.getByTestId('ip-sync.progress')).toHaveTextContent('已完成 4/4 · 成功 4'))
    expect(screen.getByTestId('ip-sync.run-status')).toHaveTextContent('已完成')

    const selector = document.querySelector('[data-testid="ip-sync.runs"] .ant-select-selector')
    expect(selector).not.toBeNull()
    fireEvent.mouseDown(selector as Element)
    const option = await screen.findByText(/全量 · 已取消/)
    fireEvent.click(option)
    await waitFor(() => expect(screen.getByTestId('ip-sync.progress')).toHaveTextContent('已完成 3/5 · 成功 2 · 失败 1'))
    expect(screen.getByTestId('ip-sync.run-status')).toHaveTextContent('已取消')

    fireEvent.click(screen.getByTestId('ip-sync.retry'))
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).includes('/retry'))
      expect(call).toBeDefined()
      expect(String((call as [RequestInfo, RequestInit])[0])).toContain('/api/library/deepseek-sync/run_old/retry')
      expect((call as [RequestInfo, RequestInit])[1]?.method).toBe('POST')
    })
  })

  it('候选弹窗展示对象名称/本地当前名称/候选数，待选择卡片显示候选数', async () => {
    const pending = { key: 'root|九门|0000', label: '九门.E01.mkv', localTitle: '九门', candidates: CANDIDATES }
    stateBody = { active: null, latest: { ...RUN, ambiguous: 1 }, pendingChoices: [pending], runs: [{ ...RUN, ambiguous: 1 }] }
    mount()
    await waitFor(() => expect(screen.getByTestId('ip-sync.choice-summary')).toBeInTheDocument())
    const summary = screen.getByTestId('ip-sync.choice-summary')
    expect(summary).toHaveTextContent('对象名称：九门.E01.mkv')
    expect(summary).toHaveTextContent('本地当前名称：九门')
    expect(summary).toHaveTextContent('候选数：2')
    expect(screen.getByTestId('ip-sync.pending-count')).toHaveTextContent('候选 2 个')
  })

  it('明细分页按服务端 page/total 翻页并请求下一页', async () => {
    const pageItems = (page: number) =>
      Array.from({ length: page === 1 ? 20 : 5 }, (_, index) => ({
        ...ITEMS[0],
        key: `k-${page}-${index}`,
        label: page === 1 ? `第一页项-${index}` : `第二页项-${index}`,
      }))
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/library/deepseek-sync/state')) return jsonResponse(stateBody)
      if (url.includes('/api/library/deepseek-sync/items')) {
        const page = Number(new URLSearchParams(url.slice(url.indexOf('?') + 1)).get('page') ?? '1')
        return jsonResponse({ items: pageItems(page), total: 25, page, pageSize: 20, counts: { success: 25 } })
      }
      return jsonResponse({})
    })
    mount()
    await waitFor(() => expect(screen.getByTestId('ip-sync.items')).toHaveTextContent('第一页项-0'))
    const page2 = document.querySelector('.ant-pagination-item-2')
    expect(page2).not.toBeNull()
    fireEvent.click(page2 as Element)
    await waitFor(() => expect(screen.getByTestId('ip-sync.items')).toHaveTextContent('第二页项-0'))
    const itemCall = fetchMock.mock.calls
      .map((call) => String(call[0]))
      .filter((url) => url.includes('/api/library/deepseek-sync/items'))
      .some((url) => url.includes('page=2'))
    expect(itemCall).toBe(true)
    const firstRequest = fetchMock.mock.calls.map((c) => String(c[0])).find((u) => u.includes('/items'))
    expect(firstRequest).toContain('page=1')
    expect(firstRequest).toContain('pageSize=20')
  })
})
