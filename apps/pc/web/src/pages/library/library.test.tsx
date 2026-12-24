import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Library, { resolveLibraryView } from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>
    </MemoryRouter>,
  )
}

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

type FetchMock = ReturnType<typeof stubFetch>

function callsTo(fetchMock: FetchMock, path: string) {
  return fetchMock.mock.calls.filter((call) => String(call[0]).includes(path))
}

function queryOf(url: string): URLSearchParams {
  const index = url.indexOf('?')
  return new URLSearchParams(index < 0 ? '' : url.slice(index + 1))
}

function filesStub(items: Array<Record<string, unknown>>) {
  return (url: string) => {
    if (url.includes('/api/library/files')) return jsonResponse({ items, total: items.length, counts: { all: items.length } })
    return undefined
  }
}

beforeEach(() => {
  localStorage.setItem('keeper.token', 't0ken')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const FILE_ROW = { path: 'D:/media/a.mp4', name: 'a.mp4', size_bytes: 1, state: 'done' }

describe('TC-029 ?path= 落 byFile 并开抽屉', () => {
  it('视图为按文件且抽屉标题/内容含文件名，列表请求带 path 参数', async () => {
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 1, fileCount: 1 })
      const files = filesStub([FILE_ROW])(url)
      if (files !== undefined) return files
      return jsonResponse({ items: [] })
    })
    renderAt('/library?view=byFile&path=D:/media/a.mp4')

    await waitFor(() => expect(screen.getByTestId('library.view')).toHaveTextContent('按文件'))
    const viewChips = screen.getByTestId('library.view-chips')
    const activeChip = viewChips.querySelector('[aria-pressed="true"]')
    expect(activeChip).not.toBeNull()
    expect(activeChip).toHaveTextContent('按文件')

    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(0))
    const fileUrls = callsTo(fetchMock, '/api/library/files').map((call) => String(call[0]))
    expect(fileUrls.length).toBeGreaterThan(0)
    expect(fileUrls.some((url) => queryOf(url).get('path') === 'D:/media/a.mp4')).toBe(true)

    expect(await screen.findByTestId('library.file-drawer')).toHaveTextContent('a.mp4')
    expect(screen.getByTestId('library.file-drawer')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('library.drawer')).toHaveClass('on')
    expect(screen.getByTestId('library.drawer')).toHaveTextContent('a.mp4')
  })

  it('view=byIp 但带非空 path 仍落 byFile（path 优先）', async () => {
    stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 1, fileCount: 1 })
      const files = filesStub([FILE_ROW])(url)
      if (files !== undefined) return files
      return jsonResponse({ items: [] })
    })
    renderAt('/library?view=byIp&path=D:/media/a.mp4')
    await waitFor(() => expect(screen.getByTestId('library.view')).toHaveTextContent('按文件'))
    expect(await screen.findByTestId('library.file-drawer')).toHaveTextContent('a.mp4')
  })

  it('path 含反斜杠与中文（encodeURIComponent）仍能定位并开抽屉', async () => {
    const rawPath = 'D:\\media\\中文 文件.mp4'
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 1, fileCount: 1 })
      const files = filesStub([{ path: rawPath, size_bytes: 1, state: 'done' }])(url)
      if (files !== undefined) return files
      return jsonResponse({ items: [] })
    })
    renderAt(`/library?view=byFile&path=${encodeURIComponent(rawPath)}`)
    await waitFor(() => expect(screen.getByTestId('library.view')).toHaveTextContent('按文件'))
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/files').length).toBeGreaterThan(0))
    expect(callsTo(fetchMock, '/api/library/files').some((call) => queryOf(String(call[0])).get('path') === rawPath)).toBe(true)
    expect(await screen.findByTestId('library.file-drawer')).toHaveTextContent('中文 文件.mp4')
  })
})

describe('resolveLibraryView 深链解析', () => {
  it('非空 path 优先 byFile；空 path 看 view；非法/空值落 byIp', () => {
    expect(resolveLibraryView(new URLSearchParams('view=byFile&path=D:/media/a.mp4'))).toBe('byFile')
    expect(resolveLibraryView(new URLSearchParams('view=byIp&path=D:/media/a.mp4'))).toBe('byFile')
    expect(resolveLibraryView(new URLSearchParams('view=byFile&path='))).toBe('byFile')
    expect(resolveLibraryView(new URLSearchParams('view=byFile'))).toBe('byFile')
    expect(resolveLibraryView(new URLSearchParams('view=byPerson'))).toBe('byPerson')
    expect(resolveLibraryView(new URLSearchParams('view=not-a-view'))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('view='))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams(''))).toBe('byIp')
    expect(
      resolveLibraryView(new URLSearchParams(`view=byIp&path=${encodeURIComponent('D:\\media\\中文 文件.mp4')}`)),
    ).toBe('byFile')
  })
})

describe('TC-030 目录丢失空态', () => {
  it('文案逐字 + 重新选择目录触发 pickFolder 并 POST 新目录', async () => {
    const pickFolder = vi.fn(async () => 'D:/media')
    vi.stubGlobal('keeper', { file: { pickFolder }, library: { importTasks: async () => [] } })
    const fetchMock = stubFetch((url, init) => {
      if (url.includes('/api/config/resource-root') && init?.method === 'POST') {
        return jsonResponse({ ok: true, resourceRoot: 'D:/media' })
      }
      if (url.includes('/api/config')) return jsonResponse({})
      return jsonResponse({ error: 'E_NO_RESOURCE' }, 409)
    })
    renderAt('/library?view=byFile')

    await waitFor(() =>
      expect(screen.getByTestId('library.empty')).toHaveTextContent('资源目录丢失或没有权限，请重新选择目录'),
    )
    expect(screen.getByTestId('library.empty').textContent).toBe('资源目录丢失或没有权限，请重新选择目录')
    expect(screen.queryByText('没有符合条件的文件')).toBeNull()

    fireEvent.click(screen.getByTestId('library.reselect'))
    await waitFor(() => expect(pickFolder).toHaveBeenCalledTimes(1))
    await waitFor(() => {
      const posts = callsTo(fetchMock, '/api/config/resource-root').filter(
        (call) => (call[1] as RequestInit | undefined)?.method === 'POST',
      )
      expect(posts.length).toBeGreaterThan(0)
      const body = JSON.parse(String((posts[0][1] as RequestInit | undefined)?.body ?? '{}')) as { path?: string }
      expect(body).toEqual({ path: 'D:/media' })
    })
  })

  it('无 preload 桥时点重新选择目录给可读提示', async () => {
    vi.stubGlobal('keeper', undefined)
    stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({})
      return jsonResponse({ error: 'E_NO_RESOURCE' }, 409)
    })
    renderAt('/library?view=byFile')
    await waitFor(() =>
      expect(screen.getByTestId('library.empty')).toHaveTextContent('资源目录丢失或没有权限，请重新选择目录'),
    )
    fireEvent.click(screen.getByTestId('library.reselect'))
    await waitFor(() => expect(screen.getByTestId('library.notice')).toHaveTextContent(/不支持系统选择器/))
  })
})

describe('TC-031 byPerson 无勾选列', () => {
  it('无 bulk-bar 与首列 checkbox，角色筛选可交互；切 byFile 恢复勾选，选 1 行出现 bulk-bar，再切视图清空', async () => {
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 1 })
      if (url.includes('/api/library/people')) {
        return jsonResponse({
          items: [{ id: 'p1', name: '张三', roles: 'actor', work_count: 1, updated_at: 1 }],
          total: 1,
          roleCounts: { all: 1, actor: 1 },
        })
      }
      if (url.includes('/api/library/files')) {
        return jsonResponse({ items: [FILE_ROW], total: 1, counts: { all: 1, video: 1 } })
      }
      return jsonResponse({ items: [] })
    })
    renderAt('/library?view=byPerson')

    const roleBar = await screen.findByTestId('library.role-bar')
    await waitFor(() => expect(roleBar).not.toHaveAttribute('hidden'))
    expect(screen.getByTestId('library.kind-chips')).toHaveAttribute('hidden')
    expect(screen.queryByTestId('library.bulk-bar')).toBeNull()

    const table = screen.getByTestId('library.table-library')
    expect(table.querySelector('thead th:first-child input[type="checkbox"]')).toBeNull()
    expect(table.querySelector('thead th:first-child')?.textContent).toBe('人物')

    const roleChips = screen.getByTestId('library.role-chips')
    const actor = within(roleChips).getByRole('button', { name: /演员/ })
    expect(actor).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(actor)
    await waitFor(() =>
      expect(within(screen.getByTestId('library.role-chips')).getByRole('button', { name: /演员/ })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    await waitFor(() =>
      expect(callsTo(fetchMock, '/api/library/people').some((call) => queryOf(String(call[0])).get('role') === 'actor')).toBe(
        true,
      ),
    )

    const viewChips = screen.getByTestId('library.view-chips')
    fireEvent.click(within(viewChips).getByRole('button', { name: '按文件' }))
    await waitFor(() => expect(screen.getByTestId('library.view')).toHaveTextContent('按文件'))
    expect(screen.getByTestId('library.kind-chips')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('library.role-bar')).toHaveAttribute('hidden')

    await waitFor(() =>
      expect(screen.getByTestId('library.table-library').querySelector('tbody input[type="checkbox"]')).not.toBeNull(),
    )
    const fileTable = screen.getByTestId('library.table-library')
    expect(fileTable.querySelector('thead th:first-child input[type="checkbox"]')).not.toBeNull()

    fireEvent.click(fileTable.querySelector('tbody input[type="checkbox"]') as HTMLInputElement)
    expect(await screen.findByTestId('library.bulk-bar')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('library.selection-text')).toHaveTextContent('已选 1 项'))

    fireEvent.click(within(viewChips).getByRole('button', { name: '按人物' }))
    await waitFor(() => expect(screen.getByTestId('library.selection-text')).toHaveTextContent('已选 0 项'))
    expect(screen.queryByTestId('library.bulk-bar')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('library.role-bar')).not.toHaveAttribute('hidden'))
  })
})

describe('TC-037 导入轮询卸载即停', () => {
  it('卸载后推进 5s 不再调 importTasks，且定时器计数归零', async () => {
    vi.useFakeTimers()
    const importTasks = vi.fn(async () => [
      { id: 't1', phase: 'copying', totalBytes: 10, copiedBytes: 1, files: [], scanned: 0, error: null },
    ])
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks } })
    stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      if (url.includes('/api/library/files')) return jsonResponse({ items: [], total: 0 })
      return jsonResponse({ items: [] })
    })

    const view = renderAt('/library?view=byFile')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const n = importTasks.mock.calls.length
    expect(n).toBeGreaterThan(0)
    expect(screen.getByTestId('library.imports')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('library.imports-list')).toHaveTextContent('复制中')

    view.unmount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(importTasks.mock.calls.length).toBe(n)
    expect(vi.getTimerCount()).toBe(0)
  })
})

/** 旧 library 页 33 个 id 去掉归 AppShell 的 sidebar / topbar-meta（R-21） */
const PARITY_IDS = [
  'main',
  'rebuild',
  'add-file',
  'notice',
  'imports',
  'imports-list',
  'stats-library',
  'search',
  'kind-chips',
  'view-chips',
  'role-bar',
  'role-chips',
  'table-library',
  'empty',
  'selection',
  'selection-text',
  'open-dir',
  'delete',
  'clear',
  'drawer',
  'drawer-meta',
  'sec-credits',
  'drawer-credits',
  'add-credit',
  'sec-materials',
  'drawer-materials',
  'sec-works',
  'drawer-works',
  'sec-actions',
  'drawer-open',
  'drawer-remove',
]

describe('本地 parity 锚点', () => {
  it('31 个旧 id 一次渲染全存在；sidebar / topbar-meta 不渲染', async () => {
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 0, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      return jsonResponse({ items: [], counts: {} })
    })
    renderAt('/library?view=byIp')
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/ips')).toHaveLength(1))

    expect(PARITY_IDS).toHaveLength(31)
    for (const id of PARITY_IDS) {
      expect(screen.getByTestId(`library.${id}`)).toBeInTheDocument()
    }
    expect(screen.queryByTestId('library.sidebar')).toBeNull()
    expect(screen.queryByTestId('library.topbar-meta')).toBeNull()
    expect(screen.getByTestId('library.view')).toBeInTheDocument()
    expect(screen.getByTestId('library.file-drawer')).toBeInTheDocument()
  })
})

describe('接口失败可读兜底', () => {
  it('fetch 拒绝与桥抛错都不产生未捕获异常，页面给可读提示', async () => {
    vi.useFakeTimers()
    const importTasks = vi.fn(async () => {
      throw new Error('bridge down')
    })
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks } })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    renderAt('/library?view=byFile')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(screen.getByTestId('library.notice')).toHaveTextContent('无法读取配置，请检查服务是否启动')
    expect(screen.getByTestId('library.empty')).toBeInTheDocument()
    expect(importTasks.mock.calls.length).toBeGreaterThan(0)
  })
})
