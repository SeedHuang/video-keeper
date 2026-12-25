import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Overview from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderOverview() {
  window.location.hash = '#/overview'
  return render(
    <AntdApp>
      <HashRouter>
        <Routes>
          <Route path="/overview" element={<Overview />} />
          <Route path="/library" element={<div data-testid="page.library" />} />
          <Route path="/ip-sync" element={<div data-testid="page.ip-sync" />} />
          <Route path="/crawler" element={<div data-testid="page.crawler" />} />
          <Route path="/sync" element={<div data-testid="page.sync" />} />
        </Routes>
      </HashRouter>
    </AntdApp>,
  )
}

const DEFAULT_ROOT = 'D:/media'

interface FetchPlan {
  config?: () => Response
  summary?: () => Response
  files?: () => Response
  crawler?: () => Response
  session?: () => Response
  devices?: () => Response
  resourceRoot?: (body: { path?: string }) => Response
}

function makeFetch(plan: FetchPlan = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/api/config/resource-root')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { path?: string }
      return plan.resourceRoot ? plan.resourceRoot(body) : jsonResponse({ ok: true, resourceRoot: body.path ?? '' })
    }
    if (url.includes('/api/config')) {
      return plan.config
        ? plan.config()
        : jsonResponse({
            resourceRoot: DEFAULT_ROOT,
            settings: { resourcePath: DEFAULT_ROOT },
            configVersion: 1,
            updatedAt: 0,
          })
    }
    if (url.includes('/api/library/summary')) {
      return plan.summary
        ? plan.summary()
        : jsonResponse({ usedBytes: 2048, reclaimableBytes: 1024, ipCount: 3, fileCount: 5, diskTotalBytes: 1048576 })
    }
    if (url.includes('/api/library/files')) {
      return plan.files ? plan.files() : jsonResponse({ items: [] })
    }
    if (url.includes('/api/crawler/overview')) {
      return plan.crawler
        ? plan.crawler()
        : jsonResponse({ jobs: { running: 1, queued: 2, failed: 3 }, pendingResults: 4 })
    }
    if (url.includes('/api/auth/session')) {
      return plan.session ? plan.session() : jsonResponse({ authenticated: true })
    }
    if (url.includes('/api/devices')) {
      return plan.devices ? plan.devices() : jsonResponse({ devices: [{ id: 'd1' }] })
    }
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

type FetchMock = ReturnType<typeof makeFetch>

function callsTo(fetchMock: FetchMock, path: string) {
  return fetchMock.mock.calls.filter((call) => {
    const url = String(call[0])
    return url.includes(path) && !url.includes(`${path}/`)
  })
}

/** 旧 overview 页 index.html 的 25 个 id 去掉 AppShell 的 sidebar / topbar-meta（R-21） */
const PARITY_IDS = [
  'refresh',
  'add-file',
  'guide',
  'pick-dir',
  'new-dir',
  'guide-err',
  'content',
  'cards',
  'body',
  'head-recent',
  'recent-err',
  'table-recent',
  'recent-empty',
  'recent-empty-link',
  'head-tasks',
  'tasks',
  'head-sync',
  'sync',
  'head-storage',
  'storage',
  'head-quick',
  'quick-add',
  'quick-open',
]

function expectAnchors() {
  expect(PARITY_IDS).toHaveLength(23)
  expect(screen.getByTestId('page.overview')).toBeInTheDocument()
  for (const id of PARITY_IDS) {
    expect(screen.getByTestId(`overview.${id}`), `缺 overview.${id}`).toBeInTheDocument()
  }
  // R-21：sidebar / topbar-meta 由 AppShell 提供，本页不渲染
  expect(screen.queryByTestId('overview.sidebar')).toBeNull()
  expect(screen.queryByTestId('overview.topbar-meta')).toBeNull()
}

beforeEach(() => {
  localStorage.setItem('keeper.token', 't0ken')
  window.location.hash = '#/overview'
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('概览四卡深链', () => {
  it.each([
    ['overview.stat-ip', '#/library?view=byIp'],
    ['overview.stat-file', '#/library?view=byFile'],
    ['overview.stat-sync', '#/sync'],
  ])('%s → %s', async (testid, hash) => {
    makeFetch()
    renderOverview()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId(testid))
    await waitFor(() => expect(window.location.hash).toBe(hash))
  })
})

describe('R-21 parity 锚点', () => {
  it('有资源目录时 23 个本页 oldId 一次渲染全存在', async () => {
    makeFetch()
    renderOverview()
    await waitFor(() => expect(screen.getByTestId('overview.storage')).toHaveTextContent('已用 2.0 KB'))
    await waitFor(() => expect(screen.getByTestId('overview.tasks')).toHaveTextContent('运行 1'))
    await waitFor(() => expect(screen.getByTestId('overview.sync')).toHaveTextContent('1 台已绑定 · 本机已登录'))
    expectAnchors()
  })

  it('无资源目录（引导态）时 23 个锚点仍在 DOM', async () => {
    makeFetch({ config: () => jsonResponse({ items: [], total: 0 }) })
    renderOverview()
    await waitFor(() => expect(screen.getByTestId('overview.guide')).toHaveClass('show'))
    expectAnchors()
  })
})

describe('旧字段渲染与最近入库', () => {
  it('摘要 / 任务 / 同步 / 存储按真实字段渲染，行点击进资源页', async () => {
    const fetchMock = makeFetch({
      files: () =>
        jsonResponse({
          items: [
            { id: 'f1', path: 'movies/a.mp4', kind: 'video', size_bytes: 1024, updated_at: 1700000000000 },
            { id: 'f2', path: 'music/b.flac', kind: 'audio', size_bytes: 2048, updated_at: 1700000000000 },
          ],
        }),
      devices: () => jsonResponse({ devices: [{ id: 'd1' }, { id: 'd2' }] }),
    })
    renderOverview()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('overview.storage')).toHaveTextContent('已用 2.0 KB · 可释放 1.0 KB'))
    expect(screen.getByTestId('overview.stat-ip').querySelector('.ant-statistic-content-value')).toHaveTextContent('3')
    expect(screen.getByTestId('overview.stat-file').querySelector('.ant-statistic-content-value')).toHaveTextContent('5')
    expect(screen.getByTestId('overview.stat-used').querySelector('.ant-statistic-content-value')).toHaveTextContent('2.0 KB')
    expect(screen.getByTestId('overview.stat-used')).toHaveTextContent('磁盘 1.0 MB')
    expect(screen.queryByTestId('overview.stat-pending')).toBeNull()
    expect(screen.getByTestId('overview.tasks')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByTestId('overview.tasks')).toHaveTextContent('运行 1 · 排队 2 · 待确认 4 · 失败 3'),
    )
    await waitFor(() => expect(screen.getByTestId('overview.sync')).toHaveTextContent('2 台已绑定 · 本机已登录'))
    expect(screen.getByTestId('overview.recent-count')).toHaveTextContent('2')
    expect(screen.getByTestId('overview.table-recent')).toHaveTextContent('a.mp4')
    expect(screen.getByTestId('overview.recent-empty')).not.toBeVisible()

    await user.click(screen.getByText('a.mp4'))
    await waitFor(() => expect(window.location.hash).toBe('#/library?view=byFile&path=movies%2Fa.mp4'))
    expect(callsTo(fetchMock, '/api/library/files')).toHaveLength(1)
  })

  it('最近入库为空时显示空态链接', async () => {
    makeFetch({ files: () => jsonResponse({ items: [] }) })
    renderOverview()
    await waitFor(() => expect(screen.getByTestId('overview.recent-empty')).toBeVisible())
    expect(screen.getByTestId('overview.recent-empty-link')).toHaveTextContent('还没有内容 · 去资源页添加文件 →')
  })
})

describe('选目录', () => {
  it('pickFolder → POST /api/config/resource-root → 重拉 /api/config 并显示新目录', async () => {
    let root = ''
    const pickFolder = vi.fn(async () => 'D:/NewMedia')
    vi.stubGlobal('keeper', { file: { pickFolder } })
    const fetchMock = makeFetch({
      config: () => jsonResponse({ resourceRoot: root, settings: { resourcePath: root } }),
      resourceRoot: (body) => {
        root = body.path ?? ''
        return jsonResponse({ ok: true, resourceRoot: root })
      },
    })
    renderOverview()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('overview.guide')).toHaveClass('show'))
    expect(screen.getByTestId('overview.root')).toHaveTextContent('未选择目录')
    await user.click(screen.getByTestId('overview.pick-dir'))

    const post = fetchMock.mock.calls.find((call) => String(call[0]).includes('/api/config/resource-root'))
    expect(post).toBeDefined()
    const init = (post as [RequestInfo, RequestInit?])[1] ?? {}
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ path: 'D:/NewMedia' })
    expect(fetchMock.mock.calls.filter((call) => String(call[0]).includes('/api/config/resource-root'))).toHaveLength(1)
    expect(pickFolder).toHaveBeenCalledTimes(1)

    await waitFor(() => expect(callsTo(fetchMock, '/api/config')).toHaveLength(2))
    await waitFor(() => expect(screen.getByTestId('overview.root')).toHaveTextContent('D:/NewMedia'))
    await waitFor(() => expect(screen.getByTestId('overview.guide')).not.toHaveClass('show'))
    await waitFor(() => expect(screen.getByTestId('overview.storage')).toHaveTextContent('已用 2.0 KB'))
  })

  it('new-dir 走同一个选择器；目录不可用时错误落到 guide-err', async () => {
    const pickFolder = vi.fn(async () => 'C:/')
    vi.stubGlobal('keeper', { file: { pickFolder } })
    const fetchMock = makeFetch({
      config: () => jsonResponse({ resourceRoot: '', settings: { resourcePath: '' } }),
      resourceRoot: () => jsonResponse({ error: 'E_RESOURCE_INVALID', message: '目录不可用' }, 400),
    })
    renderOverview()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('overview.guide')).toHaveClass('show'))
    await user.click(screen.getByTestId('overview.new-dir'))

    await waitFor(() => expect(screen.getByTestId('overview.guide-err')).toHaveTextContent('目录不可用'))
    expect(screen.getByTestId('overview.guide-err').querySelector('.ant-alert-error')).not.toBeNull()
    expect(screen.getByTestId('overview.guide')).toHaveClass('show')
    expect(callsTo(fetchMock, '/api/config')).toHaveLength(1)
    expect(pickFolder).toHaveBeenCalledTimes(1)
  })
})

describe('接口失败兜底', () => {
  it('配置读取失败：停在引导卡并给可读错误，不产生未捕获异常', async () => {
    makeFetch({ config: () => { throw new Error('offline') } })
    renderOverview()
    await waitFor(() => expect(screen.getByTestId('overview.guide')).toHaveClass('show'))
    expect(screen.getByTestId('overview.guide-err')).toHaveTextContent('无法读取配置，可重试')
    expect(screen.getByTestId('overview.guide-err').querySelector('.ant-alert-error')).not.toBeNull()
  })

  it('统计 / 最近入库 / 抓取 / 设备失败各自落到错误位', async () => {
    const fetchMock = makeFetch({
      summary: () => jsonResponse({ error: 'E_INTERNAL' }, 500),
      files: () => { throw new Error('offline') },
      crawler: () => jsonResponse({ error: 'E_SIDECAR_DOWN', message: '抓取服务未启动' }, 503),
      session: () => { throw new Error('offline') },
      devices: () => jsonResponse({ error: 'E_INTERNAL' }, 500),
    })
    renderOverview()

    await waitFor(() => expect(screen.getByTestId('overview.recent-err')).toHaveTextContent('最近入库加载失败'))
    expect(screen.getByTestId('overview.recent-err').querySelector('.ant-alert-error')).not.toBeNull()
    await waitFor(() => expect(screen.getByTestId('overview.tasks')).toHaveTextContent('抓取服务未启动'))
    await waitFor(() => expect(screen.getByTestId('overview.sync')).toHaveTextContent('同步摘要加载失败'))
    expect(screen.getByTestId('overview.storage')).toHaveTextContent('—')
    expect(screen.getByTestId('overview.recent-empty')).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/library/files')).toHaveLength(1)
  })
})

describe('抓取入口退役 → IP 同步入口', () => {
  it('工具栏按钮跳 /ip-sync，页面上没有「开始抓取」', async () => {
    makeFetch()
    renderOverview()
    await waitFor(() => expect(screen.getByTestId('overview.tasks')).toHaveTextContent('运行 1'))
    expect(screen.queryByText('开始抓取')).toBeNull()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('overview.ip-sync'))
    await waitFor(() => expect(window.location.hash).toBe('#/ip-sync'))
  })

  it('快捷动作按钮跳 /ip-sync', async () => {
    makeFetch()
    renderOverview()
    await waitFor(() => expect(screen.getByTestId('overview.quick-ip-sync')).toBeInTheDocument())
    const user = userEvent.setup()
    await user.click(screen.getByTestId('overview.quick-ip-sync'))
    await waitFor(() => expect(window.location.hash).toBe('#/ip-sync'))
  })
})
