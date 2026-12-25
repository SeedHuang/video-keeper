import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, configure, getConfig, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Sync from './index'

// jsdom 对 getComputedStyle 的伪元素参数只报 not implemented（antd Table 量滚动条宽会触发），忽略第二参即可
const rawGetComputedStyle = window.getComputedStyle.bind(window)
window.getComputedStyle = ((elt: Element, pseudoElt?: string | null) =>
  pseudoElt ? rawGetComputedStyle(elt) : rawGetComputedStyle(elt, pseudoElt)) as typeof window.getComputedStyle

/** Toast 改用 antd message：key 固定 sync-toast，同一时刻至多一条通知；无通知时为 null */
function toastText(): string | null {
  const node = document.querySelector('.ant-message-notice-content')
  return node === null ? null : (node.textContent ?? '')
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderSync() {
  return render(
    <AntdApp>
      <MemoryRouter>
        <Sync />
      </MemoryRouter>
    </AntdApp>,
  )
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>

interface StubOptions {
  qr?: (calls: number) => Response | Promise<Response>
  code?: (calls: number) => Response | Promise<Response>
  devices?: Handler
  rejectedGet?: Handler
  rejectedDelete?: Handler
  config?: Handler
  session?: Handler
}

function stubSync(options: StubOptions = {}) {
  const counts = { qr: 0, code: 0 }
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    if (url.includes('/api/pairing/qr')) {
      counts.qr += 1
      if (options.qr) return options.qr(counts.qr)
      return jsonResponse({ qrSvg: '<svg data-testid="pair-svg"></svg>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    }
    if (url.includes('/api/pairing/code')) {
      counts.code += 1
      if (options.code) return options.code(counts.code)
      return jsonResponse({ pairCode: '123456', expiresAt: Date.now() + 300_000 })
    }
    if (url.includes('/api/devices/unbind')) return jsonResponse({ ok: true })
    if (url.includes('/api/devices')) {
      if (options.devices) return options.devices(url, init)
      return jsonResponse({ devices: [] })
    }
    if (url.includes('/sync/rejected') && method === 'DELETE') {
      if (options.rejectedDelete) return options.rejectedDelete(url, init)
      return jsonResponse({ ok: true, resolved: true })
    }
    if (url.includes('/sync/rejected')) {
      if (options.rejectedGet) return options.rejectedGet(url, init)
      return jsonResponse({ items: [] })
    }
    if (url.includes('/api/config')) {
      if (options.config) return options.config(url, init)
      return jsonResponse({ resourceRoot: 'D:/media' })
    }
    if (url.includes('/api/auth/session')) {
      if (options.session) return options.session(url, init)
      return jsonResponse({ authenticated: true })
    }
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, counts }
}

const DEVICE_ROW = { device_id: 'dev-1', device_name: '手机 A', bound_at: 1766550000000, paused: 0 }
const REJECT_ROW = { path: 'D:/m/a.mp4', rejectedAt: 1766550000000, sizeBytes: 2048, originDeviceId: 'dev-1' }

// RTL 默认 asyncWrapper 在 vitest 假定时器下不推进 setTimeout，userEvent/waitFor 会挂起；换成 act 包裹版本（同 login.test.tsx）
const defaultAsyncWrapper = getConfig().asyncWrapper

function useVitestFakeTimerAsyncWrapper() {
  configure({
    asyncWrapper: async (cb) => {
      let result: unknown
      await act(async () => {
        result = await cb()
      })
      return result
    },
  })
}

beforeEach(() => {
  localStorage.setItem('keeper.token', 't0ken')
})

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('TC-035 配对过期换「重新生成」，解除拒收给 Toast', () => {
  it('过期文案逐字、二维码仍在 DOM、可重新生成并恢复，卸载后 timer 归零', async () => {
    vi.useFakeTimers()
    useVitestFakeTimerAsyncWrapper()
    const { counts } = stubSync({
      qr: () => jsonResponse({ qrSvg: '<svg data-testid="pair-svg"></svg>', checkCode: '42', expiresAt: Date.now() + 1000 }),
      rejectedGet: () => jsonResponse({ items: [REJECT_ROW] }),
      rejectedDelete: () => jsonResponse({ ok: true }),
    })
    const view = renderSync()

    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByTestId('sync.pair-check').textContent).toBe('核对码 42 · 00:01 后过期')
    expect(screen.getByTestId('sync.pair-qr')).toHaveAttribute('data-expired', 'false')
    expect(screen.getByTestId('sync.pair-qr').querySelector('svg')).not.toBeNull()
    expect(screen.getByTestId('sync.pair')).toHaveTextContent('生成配对码')

    await act(async () => { await vi.advanceTimersByTimeAsync(1100) })
    expect(screen.getByTestId('sync.pair-check').textContent).toBe('二维码已过期，请重新生成')
    expect(screen.getByTestId('sync.pair-qr')).toHaveAttribute('data-expired', 'true')
    expect(screen.getByTestId('sync.pair-qr').querySelector('svg')).not.toBeNull()
    const button = screen.getByTestId('sync.pair')
    expect(button).toHaveTextContent('重新生成')
    expect(button).not.toBeDisabled()

    const before = counts.qr
    const user = userEvent.setup({ delay: null })
    await user.click(button)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(counts.qr).toBe(before + 1)
    expect(screen.getByTestId('sync.pair-check').textContent).toBe('核对码 42 · 00:01 后过期')
    expect(screen.getByTestId('sync.pair-qr')).toHaveAttribute('data-expired', 'false')
    expect(screen.getByTestId('sync.pair')).toHaveTextContent('生成配对码')

    // antd Button 的点击波纹会排一帧 rAF（16ms 级）；推进一小段假时间让它走完（不足 1s，配对倒计时不受影响），
    // 这样卸载后仍能严格断言 0 个残留 timer
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })

    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('解除拒收：确认框确定后 DELETE 带 encoded path，Toast 逐字，行从列表移除', async () => {
    const deletes: Array<{ url: string; method: string }> = []
    stubSync({
      devices: () => jsonResponse({ devices: [DEVICE_ROW] }),
      rejectedGet: () => jsonResponse({ items: [REJECT_ROW] }),
      rejectedDelete: (url, init) => {
        deletes.push({ url, method: (init?.method ?? '').toUpperCase() })
        return jsonResponse({ ok: true, resolved: true })
      },
    })
    renderSync()

    const release = await screen.findByTestId('sync.reject-release')
    expect(release.tagName).toBe('BUTTON')
    expect(screen.getByTestId(`sync.release.${REJECT_ROW.path}`)).toBeInTheDocument()

    const rejectedTable = screen.getByTestId('sync.table-rejected')
    expect(within(rejectedTable).getByText('a.mp4')).toBeInTheDocument()
    expect(within(rejectedTable).getByText(REJECT_ROW.path)).toBeInTheDocument()
    expect(within(rejectedTable).getByText('2.0 KB')).toBeInTheDocument()
    expect(within(rejectedTable).getByText('dev-1')).toBeInTheDocument()
    const devicesTable = screen.getByTestId('sync.table-devices')
    expect(within(devicesTable).getByText('手机 A')).toBeInTheDocument()
    expect(within(devicesTable).getByText('dev-1')).toBeInTheDocument()
    expect(within(devicesTable).getByText('正常')).toBeInTheDocument()
    expect(screen.getByTestId('sync.devices-empty')).not.toBeVisible()
    expect(screen.getByTestId('sync.rejected-empty')).not.toBeVisible()
    expect(screen.getByTestId('sync.stats-sync').querySelector('.stat.yellow .ant-statistic-content-value')?.textContent).toBe('1')

    const user = userEvent.setup()
    await user.click(release)
    const dialog = await screen.findByRole('dialog', { name: '解除拒收' })
    expect(dialog).toHaveTextContent('解除后，手机可以重新上传这个文件。')
    expect(dialog).toHaveTextContent(`确定解除 ${REJECT_ROW.path}？`)
    expect(within(dialog).getByRole('button', { name: '取消' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '解除' }))

    await waitFor(() => expect(toastText()).toBe('已解除：手机下次同步会重新上传'))
    expect(deletes).toHaveLength(1)
    expect(deletes[0].method).toBe('DELETE')
    expect(deletes[0].url).toContain(`/sync/rejected?path=${encodeURIComponent(REJECT_ROW.path)}`)
    expect(screen.queryByRole('dialog', { name: '解除拒收' })).toBeNull()
    expect(screen.queryByTestId(`sync.release.${REJECT_ROW.path}`)).toBeNull()
    expect(within(screen.getByTestId('sync.table-rejected')).queryByText(REJECT_ROW.path)).toBeNull()
    expect(screen.getByTestId('sync.rejected-empty')).toBeVisible()
    expect(screen.getByTestId('sync.rejected-empty')).toHaveTextContent('没有拒收记录')
    expect(screen.getByTestId('sync.stats-sync').querySelector('.stat.yellow .ant-statistic-content-value')?.textContent).toBe('0')
  })

  it('解除拒收确认框点取消不发 DELETE，行保留', async () => {
    const { fetchMock } = stubSync({
      rejectedGet: () => jsonResponse({ items: [REJECT_ROW] }),
    })
    renderSync()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('sync.reject-release'))
    const dialog = await screen.findByRole('dialog', { name: '解除拒收' })
    await user.click(within(dialog).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '解除拒收' })).toBeNull())
    const deletes = fetchMock.mock.calls.filter(
      (call) => String(call[0]).includes('/sync/rejected') && (call[1]?.method ?? '').toUpperCase() === 'DELETE',
    )
    expect(deletes).toHaveLength(0)
    expect(screen.getByTestId(`sync.release.${REJECT_ROW.path}`)).toBeInTheDocument()
    expect(toastText()).toBeNull()
  })

  it('解除失败给可读提示，不移除行也不弹成功 Toast', async () => {
    stubSync({
      rejectedGet: () => jsonResponse({ items: [REJECT_ROW] }),
      rejectedDelete: () => jsonResponse({ error: 'E_INTERNAL' }, 500),
    })
    renderSync()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('sync.reject-release'))
    const dialog = await screen.findByRole('dialog', { name: '解除拒收' })
    await user.click(within(dialog).getByRole('button', { name: '解除' }))
    const alert = await screen.findByRole('dialog', { name: '解除失败' })
    expect(alert).toHaveTextContent('这条记录可能已被处理，请刷新后重试。')
    await user.click(within(alert).getByRole('button', { name: '知道了' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '解除失败' })).toBeNull())
    expect(screen.getByTestId(`sync.release.${REJECT_ROW.path}`)).toBeInTheDocument()
    expect(toastText()).toBeNull()
  })
})

/** 旧 sync 页 15 个 id 去掉归 AppShell 的 sidebar（R-1 / R-21）：其余 14 个由本页常驻 */
const PARITY_IDS = [
  'notice',
  'stats-sync',
  'head-devices',
  'table-devices',
  'devices-empty',
  'head-rejected',
  'table-rejected',
  'rejected-empty',
  'head-pair',
  'pair-qr',
  'pair-check',
  'pair-code',
  'pair',
  'pair-result',
]

describe('本地 parity 锚点', () => {
  it('14 个本页旧 id 一次渲染全存在；sidebar / topbar-meta 不渲染；新锚点常驻', async () => {
    stubSync({
      devices: () => jsonResponse({ devices: [DEVICE_ROW] }),
      rejectedGet: () => jsonResponse({ items: [REJECT_ROW] }),
    })
    renderSync()
    await screen.findByTestId(`sync.device.${DEVICE_ROW.device_id}`)
    await screen.findByTestId(`sync.release.${REJECT_ROW.path}`)

    expect(screen.getByTestId('page.sync')).toBeInTheDocument()
    expect(PARITY_IDS).toHaveLength(14)
    for (const id of PARITY_IDS) {
      expect(screen.getByTestId(`sync.${id}`), `缺 sync.${id}`).toBeInTheDocument()
    }
    expect(screen.queryByTestId('sync.sidebar')).toBeNull()
    expect(screen.queryByTestId('sync.topbar-meta')).toBeNull()

    // Produces 新锚点
    expect(screen.getByTestId('sync.pair-qr')).toHaveAttribute('data-expired', 'false')
    expect(screen.getByTestId('sync.pair-qr').querySelector('svg')).not.toBeNull()
    expect(screen.getByTestId('sync.pair-check')).toHaveTextContent('核对码 42')
    expect(screen.getByTestId('sync.pair').tagName).toBe('BUTTON')
    expect(screen.getByTestId('sync.pair')).toHaveTextContent('生成配对码')
    expect(screen.getByTestId('sync.reject-release').tagName).toBe('BUTTON')

    // 有数据时空态仍留在 DOM（hidden），不条件卸载
    expect(screen.getByTestId('sync.devices-empty')).toBeInTheDocument()
    expect(screen.getByTestId('sync.devices-empty')).not.toBeVisible()
    expect(screen.getByTestId('sync.rejected-empty')).toBeInTheDocument()
    expect(screen.getByTestId('sync.rejected-empty')).not.toBeVisible()
  })

  it('无 token（T17 parity 渲染条件）下 14 锚点仍常驻且不抛未捕获异常', async () => {
    localStorage.removeItem('keeper.token')
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ items: [], total: 0 })))
    renderSync()
    await waitFor(() => expect(screen.getByTestId('sync.pair-check').textContent).toBe('请点「重新生成」'))
    expect(screen.getByTestId('page.sync')).toBeInTheDocument()
    for (const id of PARITY_IDS) {
      expect(screen.getByTestId(`sync.${id}`), `缺 sync.${id}`).toBeInTheDocument()
    }
    expect(screen.getByTestId('sync.pair')).not.toBeDisabled()
    expect(screen.queryByTestId('sync.sidebar')).toBeNull()
  })
})

describe('配对码、文案与接口失败可读兜底', () => {
  it('配对码生成成功后显示 6 位码与提示，再次点击按钮同时刷新二维码与配对码', async () => {
    const { counts } = stubSync()
    renderSync()
    await waitFor(() => expect(screen.getByTestId('sync.pair-result').textContent).toBe('配对码 123456，5 分钟内有效，输错 5 次作废'))
    expect(screen.getByTestId('sync.pair-code').textContent).toBe('123456')
    expect(screen.getByTestId('sync.pair-check').textContent).toMatch(/^核对码 42 · \d\d:\d\d 后过期$/)
    expect(screen.getByTestId('sync.pair-qr').querySelector('svg')).not.toBeNull()
    expect(screen.getByTestId('sync.pair')).toHaveTextContent('生成配对码')
    expect(screen.getByTestId('sync.stats-sync').querySelector('.stat.cyan .ant-statistic-content-value')?.textContent).toBe('本机已登录')
    expect(screen.getByTestId('sync.devices-empty')).toBeVisible()
    expect(screen.getByTestId('sync.rejected-empty')).toBeVisible()
    expect(screen.getByTestId('sync.table-devices')).toBeInTheDocument()
    expect(screen.getByTestId('sync.table-rejected')).toBeInTheDocument()

    const qrBefore = counts.qr
    const codeBefore = counts.code
    const user = userEvent.setup()
    await user.click(screen.getByTestId('sync.pair'))
    await waitFor(() => expect(counts.qr).toBe(qrBefore + 1))
    await waitFor(() => expect(counts.code).toBe(codeBefore + 1))
    expect(screen.getByTestId('sync.pair-result').textContent).toBe('配对码 123456，5 分钟内有效，输错 5 次作废')
  })

  it('未选择资源目录时 notice 显示旧页文案；未登录显示未登录', async () => {
    stubSync({
      config: () => jsonResponse({}),
      session: () => jsonResponse({ authenticated: false }),
    })
    renderSync()
    await waitFor(() =>
      expect(screen.getByTestId('sync.notice').textContent).toBe('尚未选择资源目录，同步不会启动；请先到概览页选择目录'),
    )
    expect(screen.getByTestId('sync.notice')).toBeVisible()
    expect(screen.getByTestId('sync.stats-sync')).toHaveTextContent('未登录')
  })

  it('配对接口失败给可读兜底（二维码失败文案 + 配对码失败提示），不抛未捕获异常', async () => {
    stubSync({
      qr: () => jsonResponse({ error: 'E_INTERNAL' }, 500),
      code: () => jsonResponse({ message: '生成失败，请稍后重试' }),
    })
    renderSync()
    await waitFor(() => expect(screen.getByTestId('sync.pair-result').textContent).toBe('生成失败，请稍后重试'))
    expect(screen.getByTestId('sync.pair-check').textContent).toBe('请点「重新生成」')
    expect(screen.getByTestId('sync.pair-qr')).toHaveAttribute('data-expired', 'false')
    expect(screen.getByTestId('sync.pair-qr')).toHaveTextContent('二维码生成失败')
    expect(screen.getByTestId('sync.pair-code').textContent).toBe('······')
    expect(screen.getByTestId('sync.pair')).toHaveTextContent('重新生成')
    expect(screen.getByTestId('sync.pair')).not.toBeDisabled()
  })

  it('网络全失败时设备/拒收给空态与可读错误提示，不产生未捕获 rejection', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('offline')
    })
    vi.stubGlobal('fetch', fetchMock)
    renderSync()
    await waitFor(() => expect(screen.getByTestId('sync.pair-result').textContent).toBe('生成失败，请重试'))
    await waitFor(() => expect(toastText() ?? '').toMatch(/加载失败/))
    expect(screen.getByTestId('sync.devices-empty')).toBeVisible()
    expect(screen.getByTestId('sync.rejected-empty')).toBeVisible()
    expect(screen.getByTestId('sync.pair-check').textContent).toBe('请点「重新生成」')
    expect(screen.getByTestId('sync.pair-qr')).toHaveTextContent('二维码生成失败')
    expect(screen.getByTestId('sync.pair-code').textContent).toBe('······')
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0)
  })
})
