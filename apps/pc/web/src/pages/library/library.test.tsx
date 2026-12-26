import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Library, { resolveLibraryView } from './index'

// jsdom 对 getComputedStyle 的伪元素参数只报 not implemented（antd Table 量滚动条宽会触发），忽略第二参即可
const rawGetComputedStyle = window.getComputedStyle.bind(window)
window.getComputedStyle = ((elt: Element, pseudoElt?: string | null) =>
  pseudoElt ? rawGetComputedStyle(elt) : rawGetComputedStyle(elt, pseudoElt)) as typeof window.getComputedStyle

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderAt(entry: string) {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={[entry]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/library" element={<Library />} />
          <Route path="/uploads" element={<div data-testid="uploads.stub">上传中心</div>} />
          <Route path="/ip-sync" element={<div data-testid="ip-sync.stub">IP 同步</div>} />
        </Routes>
      </MemoryRouter>
    </AntdApp>,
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
    const activeChip = viewChips.querySelector('.ant-segmented-item-selected')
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

  it('path 含反斜杠、中文与字面 %20（encodeURIComponent）仍能定位并开抽屉', async () => {
    // 字面 `%20` 用 encodeURIComponent 编成 `%2520`，只能被 URLSearchParams 解一次码；二次 decode 会把它错解成空格
    const rawPath = 'D:\\media\\中文%20 文件.mp4'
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
    expect(await screen.findByTestId('library.file-drawer')).toHaveTextContent('中文%20 文件.mp4')
  })
})

describe('TC-041 path 优先于 view 与空 path 不误触抽屉', () => {
  // 突变说明：把 index.tsx resolveLibraryView 的 path 优先分支删掉后，本用例（及 TC-039 复跑）必红（实测 3 failed）
  it('view=byIp 但带非空 path 仍落 byFile（path 优先），文件抽屉打开且含文件名', async () => {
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
    expect(screen.getByTestId('library.file-drawer')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('library.drawer')).toHaveClass('on')
    expect(screen.getByTestId('library.drawer')).toHaveTextContent('a.mp4')
  })

  it('?path= 空串（即使 view=byFile）落 byIp，不打开抽屉且任何请求都不带 path 参数', async () => {
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 0, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      return jsonResponse({ items: [], counts: {} })
    })
    renderAt('/library?view=byFile&path=')
    await waitFor(() => expect(screen.getByTestId('library.view')).toHaveTextContent('按作品'))
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/ips').length).toBeGreaterThan(0))
    expect(fetchMock.mock.calls.some((call) => queryOf(String(call[0])).has('path'))).toBe(false)
    expect(screen.getByTestId('library.drawer')).not.toHaveClass('on')
    expect(screen.getByTestId('library.file-drawer')).toHaveAttribute('hidden')
  })
})

describe('resolveLibraryView 深链解析', () => {
  it('T16 口径：非空 path 优先 byFile；?path= 空串落 byIp；否则按合法 view，非法/空落 byIp', () => {
    expect(resolveLibraryView(new URLSearchParams('view=byFile&path=D:/media/a.mp4'))).toBe('byFile')
    expect(resolveLibraryView(new URLSearchParams('view=byIp&path=D:/media/a.mp4'))).toBe('byFile')
    // T16 判据：?path= 存在但为空串视为空值 → byIp（即使 view=byFile）
    expect(resolveLibraryView(new URLSearchParams('view=byFile&path='))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('view=byPerson&path='))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('path='))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('view=byFile'))).toBe('byFile')
    expect(resolveLibraryView(new URLSearchParams('view=byPerson'))).toBe('byPerson')
    expect(resolveLibraryView(new URLSearchParams('view=not-a-view'))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('view='))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams(''))).toBe('byIp')
    expect(
      resolveLibraryView(new URLSearchParams(`view=byIp&path=${encodeURIComponent('D:\\media\\中文%20 文件.mp4')}`)),
    ).toBe('byFile')
  })
})

describe('TC-039 深链 ?view=byFile&path= 落 byFile 并开文件抽屉（与 TC-029 同断言复跑）', () => {
  it('按文件视图、列表请求带 path、文件抽屉打开且含文件名', async () => {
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
    const activeChip = screen.getByTestId('library.view-chips').querySelector('.ant-segmented-item-selected')
    expect(activeChip).not.toBeNull()
    expect(activeChip).toHaveTextContent('按文件')

    await waitFor(() => expect(callsTo(fetchMock, '/api/library/files').length).toBeGreaterThan(0))
    expect(
      callsTo(fetchMock, '/api/library/files').some((call) => queryOf(String(call[0])).get('path') === 'D:/media/a.mp4'),
    ).toBe(true)
    expect(await screen.findByTestId('library.file-drawer')).toHaveTextContent('a.mp4')
    expect(screen.getByTestId('library.file-drawer')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('library.drawer')).toHaveClass('on')
  })
})

describe('TC-040 非法 view 落按作品，不白屏不抛错', () => {
  it('?view=not-a-view → 按作品视图、页面可见、无请求带非法 view 值、console.error 0', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 0, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      return jsonResponse({ items: [], counts: {} })
    })
    renderAt('/library?view=not-a-view')

    await waitFor(() => expect(screen.getByTestId('library.view')).toHaveTextContent('按作品'))
    expect(screen.getByTestId('page.library')).toBeInTheDocument()
    const activeChip = screen.getByTestId('library.view-chips').querySelector('.ant-segmented-item-selected')
    expect(activeChip).not.toBeNull()
    expect(activeChip).toHaveTextContent('按作品')
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/ips').length).toBeGreaterThan(0))
    // 有判别力：实际发出的 byIp 列表请求把 view 参数收敛成 byIp，非法值不进入任何请求参数
    const ipsUrls = callsTo(fetchMock, '/api/library/ips').map((call) => String(call[0]))
    expect(ipsUrls.length).toBeGreaterThan(0)
    expect(ipsUrls.every((url) => queryOf(url).get('view') === 'byIp')).toBe(true)
    expect(fetchMock.mock.calls.some((call) => queryOf(String(call[0])).get('view') === 'not-a-view')).toBe(false)
    expect(screen.getByTestId('library.drawer')).not.toHaveClass('on')
    expect(errorSpy).toHaveBeenCalledTimes(0)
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

  it('config 有 root 但 summary 返回 409 E_NO_RESOURCE 时同样落 rootLost 空态', async () => {
    stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ error: 'E_NO_RESOURCE' }, 409)
      return jsonResponse({ error: 'E_NO_RESOURCE' }, 409)
    })
    renderAt('/library?view=byFile')
    await waitFor(() =>
      expect(screen.getByTestId('library.empty')).toHaveTextContent('资源目录丢失或没有权限，请重新选择目录'),
    )
    expect(screen.getByTestId('library.empty').textContent).toBe('资源目录丢失或没有权限，请重新选择目录')
    expect(screen.getByTestId('library.reselect')).toBeInTheDocument()
    expect(screen.queryByText('没有符合条件的文件')).toBeNull()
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
    const actor = roleChips.querySelector('[data-value="actor"]') as HTMLElement
    expect(actor).not.toBeNull()
    expect(actor).not.toHaveClass('ant-tag-checkable-checked')
    fireEvent.click(actor)
    await waitFor(() =>
      expect(screen.getByTestId('library.role-chips').querySelector('[data-value="actor"]')).toHaveClass(
        'ant-tag-checkable-checked',
      ),
    )
    await waitFor(() =>
      expect(callsTo(fetchMock, '/api/library/people').some((call) => queryOf(String(call[0])).get('role') === 'actor')).toBe(
        true,
      ),
    )

    const viewChips = screen.getByTestId('library.view-chips')
    fireEvent.click(within(viewChips).getByRole('radio', { name: '按文件' }))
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

    fireEvent.click(within(viewChips).getByRole('radio', { name: '按人物' }))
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
    expect(screen.getByTestId('library.imports-list')).toHaveTextContent('上传中 1 个 · 10%')

    view.unmount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(importTasks.mock.calls.length).toBe(n)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('上传进度联动上传中心', () => {
  it('资源页顶栏显示上传数量和进度，点击跳到 /uploads', async () => {
    vi.useFakeTimers()
    const importTasks = vi.fn(async () => [
      { id: 't1', phase: 'copying', totalBytes: 200, copiedBytes: 50, files: [], scanned: 0, error: null },
      { id: 't2', phase: 'copying', totalBytes: 200, copiedBytes: 150, files: [], scanned: 0, error: null },
    ])
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks } })
    stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      return jsonResponse({ items: [], counts: {} })
    })

    renderAt('/library?view=byFile')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const indicator = screen.getByTestId('library.imports')
    expect(indicator).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('library.imports-list')).toHaveTextContent('上传中 2 个 · 50%')

    fireEvent.click(indicator)
    expect(screen.getByTestId('uploads.stub')).toBeInTheDocument()
  })

  it('重封装阶段顶栏显示「重封装中」与实时进度', async () => {
    vi.useFakeTimers()
    const importTasks = vi.fn(async () => [
      {
        id: 't1',
        phase: 'repackaging',
        totalBytes: 1000,
        copiedBytes: 1000,
        files: [],
        scanned: 1,
        error: null,
        repackPercent: 40,
        repackDone: 0,
        repackTotal: 1,
        repackPath: 'media/video/E07.mp4',
      },
    ])
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks } })
    stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      return jsonResponse({ items: [], counts: {} })
    })

    renderAt('/library?view=byFile')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(screen.getByTestId('library.imports-list')).toHaveTextContent('重封装中 1 个 · 40%')
  })
})

describe('媒体播放', () => {
  it('视频/音频有播放按钮、字幕没有；点击打开播放器且同一时间只渲染一个媒体', async () => {
    stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) {
        return jsonResponse({ usedBytes: 30, reclaimableBytes: 0, ipCount: 0, fileCount: 3 })
      }
      if (url.includes('/api/library/files')) {
        return jsonResponse({
          items: [
            {
              id: 'f1',
              path: 'media/video/a.mp4',
              name: 'a.mp4',
              kind: 'video',
              size_bytes: 10,
              duration_seconds: 125,
              state: 'usable',
            },
            {
              id: 'f2',
              path: 'media/audio/b.mp3',
              name: 'b.mp3',
              kind: 'audio',
              size_bytes: 10,
              duration_seconds: 65,
              state: 'usable',
            },
            { id: 'f3', path: 'media/subtitles/c.srt', name: 'c.srt', kind: 'subtitle', size_bytes: 10, state: 'usable' },
          ],
          total: 3,
          counts: { all: 3, video: 1, audio: 1, subtitle: 1 },
        })
      }
      return jsonResponse({ items: [], counts: {} })
    })
    renderAt('/library?view=byFile')
    await waitFor(() =>
      expect(screen.getByTestId('library.table-library').querySelectorAll('tbody tr').length).toBe(3),
    )
    const playButtons = screen.getAllByRole('button', { name: '播放' })
    expect(playButtons).toHaveLength(2)
    expect(screen.getByTestId('library.table-library')).toHaveTextContent('时长')
    expect(screen.getByTestId('library.table-library')).toHaveTextContent('02:05')
    expect(screen.getByTestId('library.table-library')).toHaveTextContent('01:05')

    fireEvent.click(playButtons[0])
    const video = await screen.findByTestId('library.player-video')
    expect(video.getAttribute('src')).toBe('/api/media/file?path=media%2Fvideo%2Fa.mp4&token=t0ken')
    expect(screen.queryByTestId('library.player-audio')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(screen.queryByTestId('library.player')).toBeNull())

    fireEvent.click(screen.getAllByRole('button', { name: '播放' })[1])
    const audio = await screen.findByTestId('library.player-audio')
    expect(audio.getAttribute('src')).toBe('/api/media/file?path=media%2Faudio%2Fb.mp3&token=t0ken')
    expect(screen.queryByTestId('library.player-video')).toBeNull()
  })

  it('播放器加载并切换绑定字幕：srt 转 VTT 挂 track，可关闭/重新打开', async () => {
    const createUrl = vi.fn(() => 'blob:subtitle-vtt')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }))
    const srt = '1\n00:00:01,000 --> 00:00:03,000\n幻视任务\n'
    const videoRow = {
      id: 'f1',
      path: 'media/video/ip1/e07.mp4',
      name: 'e07.mp4',
      kind: 'video',
      ip_id: 'ip1',
      size_bytes: 1,
      state: 'usable',
    }
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 1, fileCount: 1 })
      if (url.includes('/api/library/files')) return jsonResponse({ items: [videoRow], total: 1, counts: { all: 1, video: 1 } })
      if (url.includes('/api/library/ip/ip1')) {
        return jsonResponse({
          ip: { id: 'ip1', title: '幻视任务', kind: 'episode' },
          materials: [
            videoRow,
            {
              id: 'sub1',
              path: 'media/subtitles/ip1/chs.srt',
              kind: 'subtitle',
              lang: 'chs',
              size_bytes: 20,
              state: 'usable',
              ip_id: 'ip1',
              role: 'subtitle',
            },
          ],
        })
      }
      if (url.includes('/api/media/file') && url.includes('subtitles')) {
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new TextEncoder().encode(srt).buffer,
        } as Response
      }
      return jsonResponse({ items: [] })
    })
    renderAt('/library?view=byFile')
    await waitFor(() =>
      expect(screen.getByTestId('library.table-library').querySelectorAll('tbody tr').length).toBe(1),
    )
    fireEvent.click(screen.getByRole('button', { name: '播放' }))

    const track = await waitFor(() => {
      const el = document.querySelector('video track') as HTMLTrackElement | null
      expect(el).not.toBeNull()
      return el as HTMLTrackElement
    })
    expect(track.getAttribute('label')).toBe('简体中文')
    expect(track.getAttribute('srclang')).toBe('zh-CN')
    expect(track.getAttribute('src')).toBe('blob:subtitle-vtt')
    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(callsTo(fetchMock, '/api/media/file').some((call) => String(call[0]).includes('subtitles'))).toBe(true)

    const trackBtn = await screen.findByRole('button', { name: '简体中文' })
    expect(trackBtn).toHaveClass('on')
    fireEvent.click(screen.getByRole('button', { name: '字幕：关' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '字幕：关' })).toHaveClass('on'))
    fireEvent.click(screen.getByRole('button', { name: '简体中文' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '简体中文' })).toHaveClass('on'))
  }, 20000)

  it('默认 DTS 音轨不支持时提示并切换到 AAC：视频仍播原文件，audio 轨挂 m4a 源，可切换音轨', async () => {
    const videoRow = {
      id: 'f1',
      path: 'media/video/ip1/e29.mkv',
      name: 'e29.mkv',
      kind: 'video',
      ip_id: 'ip1',
      size_bytes: 1,
      state: 'usable',
    }
    const prepareCalls: unknown[] = []
    stubFetch((url, init) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 1 })
      if (url.includes('/api/library/files')) return jsonResponse({ items: [videoRow], total: 1, counts: { all: 1, video: 1 } })
      if (url.includes('/api/media/audio-tracks')) {
        return jsonResponse({
          mode: 'external',
          defaultTrack: 3,
          tracks: [
            { index: 1, codec: 'dts', channels: 6, language: 'chi', default: true, supported: false },
            { index: 2, codec: 'eac3', channels: 6, language: 'chi', default: false, supported: false },
            { index: 3, codec: 'aac', channels: 6, language: 'chi', default: false, supported: true },
            { index: 4, codec: 'aac', channels: 2, language: 'chi', default: false, supported: true },
          ],
        })
      }
      if (url.includes('/api/media/audio-track') && init?.method === 'POST') {
        prepareCalls.push(JSON.parse(String(init.body ?? '{}')))
        return jsonResponse({ state: 'ready', key: 'abcdefabcdefabcdefabcdef', url: '/api/media/audio-file?key=abcdefabcdefabcdefabcdef' })
      }
      if (url.includes('/api/library/ip/ip1')) return jsonResponse({ ip: { id: 'ip1' }, materials: [videoRow] })
      return jsonResponse({ items: [] })
    })
    renderAt('/library?view=byFile')
    await waitFor(() =>
      expect(screen.getByTestId('library.table-library').querySelectorAll('tbody tr').length).toBe(1),
    )
    fireEvent.click(screen.getByRole('button', { name: '播放' }))
    const video = await screen.findByTestId('library.player-video')
    expect(video.getAttribute('src')).toBe('/api/media/file?path=media%2Fvideo%2Fip1%2Fe29.mkv&token=t0ken')

    const audio = await screen.findByTestId('library.player-audio-track')
    await waitFor(() =>
      expect(audio.getAttribute('src')).toBe('/api/media/audio-file?key=abcdefabcdefabcdefabcdef&token=t0ken'),
    )
    expect(prepareCalls[0]).toEqual({ path: 'media/video/ip1/e29.mkv', track: 3 })
    const hint = await screen.findByTestId('library.player-audio-hint')
    expect(hint.textContent).toContain('默认音轨 DTS 内置播放器不支持')
    expect(hint.textContent).toContain('已切换到 AAC')

    const trackButtons = document.querySelectorAll('[data-audio-track]')
    expect(trackButtons.length).toBe(4)
    fireEvent.click(screen.getByRole('button', { name: /#4 AAC 2\.0/ }))
    await waitFor(() => expect(prepareCalls.length).toBe(2))
    expect(prepareCalls[1]).toEqual({ path: 'media/video/ip1/e29.mkv', track: 4 })
  }, 20000)
})

describe('删除确认流与 modal 键盘', () => {
  function mountWithFile() {
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 1 })
      if (url.includes('/api/library/delete')) return jsonResponse({ ok: true, failures: [] })
      if (url.includes('/api/library/files')) return jsonResponse({ items: [FILE_ROW], total: 1, counts: { all: 1, video: 1 } })
      return jsonResponse({ items: [] })
    })
    renderAt('/library?view=byFile')
    return fetchMock
  }

  async function selectFirstRow() {
    await waitFor(() =>
      expect(screen.getByTestId('library.table-library').querySelector('tbody input[type="checkbox"]')).not.toBeNull(),
    )
    fireEvent.click(screen.getByTestId('library.table-library').querySelector('tbody input[type="checkbox"]') as HTMLInputElement)
    await waitFor(() => expect(screen.getByTestId('library.selection-text')).toHaveTextContent('已选 1 项'))
  }

  it('勾选 1 行 → library.delete 打开确认 modal → 确认后 POST /api/library/delete body {paths}', async () => {
    const fetchMock = mountWithFile()
    await selectFirstRow()

    fireEvent.click(screen.getByTestId('library.delete'))
    const dialog = await screen.findByRole('dialog', { name: '删除文件' })
    expect(dialog).toHaveTextContent('会同时删除磁盘文件，不可撤销。')
    expect(callsTo(fetchMock, '/api/library/delete')).toHaveLength(0)

    fireEvent.click(within(dialog).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/delete')).toHaveLength(1))
    const call = callsTo(fetchMock, '/api/library/delete')[0]
    const init = call[1] as RequestInit | undefined
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body ?? '{}'))).toEqual({ paths: ['D:/media/a.mp4'] })
  })

  it('modal 打开时 Esc 取消且不清空勾选，Enter 确认', async () => {
    const fetchMock = mountWithFile()
    await selectFirstRow()

    fireEvent.click(screen.getByTestId('library.delete'))
    expect(await screen.findByRole('dialog', { name: '删除文件' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '删除文件' })).toBeNull())
    expect(screen.getByTestId('library.selection-text')).toHaveTextContent('已选 1 项')
    expect(callsTo(fetchMock, '/api/library/delete')).toHaveLength(0)

    fireEvent.click(screen.getByTestId('library.delete'))
    expect(await screen.findByRole('dialog', { name: '删除文件' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Enter' })
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/delete')).toHaveLength(1))
  })
})

describe('onDrop 卸载清理', () => {
  it('卸载时调用 off 一次，卸载后拖入 handler 不再调 importTasks', async () => {
    const off = vi.fn()
    let handler: ((paths: string[]) => void) | null = null
    const importTasks = vi.fn(async () => [])
    const onDrop = vi.fn((cb: (paths: string[]) => void) => {
      handler = cb
      return off
    })
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks, onDrop } })
    stubFetch((url) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 0, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      return jsonResponse({ items: [], counts: {} })
    })

    const view = renderAt('/library?view=byIp')
    await waitFor(() => expect(onDrop).toHaveBeenCalledTimes(1))
    expect(handler).not.toBeNull()
    const callsBefore = importTasks.mock.calls.length

    view.unmount()
    expect(off).toHaveBeenCalledTimes(1)

    await act(async () => {
      handler?.([])
      await Promise.resolve()
    })
    expect(importTasks.mock.calls.length).toBe(callsBefore)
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

describe('DeepSeek 同步入口与原著行', () => {
  it('未配置时两个同步按钮禁用；配置后点增量 → POST start 并跳 /ip-sync', async () => {
    const fetchMock = stubFetch((url, init) => {
      if (url.includes('/api/config/resource-root')) return jsonResponse({ ok: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: true })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      if (url.includes('/api/library/deepseek-sync/start')) return jsonResponse({ ok: true, runId: 'run_1' })
      if (url.includes('/api/library/files') || url.includes('/api/library/ips')) return jsonResponse({ items: [], total: 0, counts: {} })
      return jsonResponse({ items: [], counts: {} })
    })
    window.location.hash = ''
    render(
      <AntdApp>
        <MemoryRouter initialEntries={['/library']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Routes>
            <Route path="/library" element={<Library />} />
            <Route path="/ip-sync" element={<div data-testid="ip-sync.stub">IP 同步页</div>} />
          </Routes>
        </MemoryRouter>
      </AntdApp>,
    )
    await waitFor(() => expect(screen.getByTestId('library.deepseek-incremental')).not.toBeDisabled())
    expect(screen.getByTestId('library.deepseek-full')).not.toBeDisabled()
    fireEvent.click(screen.getByTestId('library.deepseek-incremental'))
    await waitFor(() => expect(screen.getByTestId('ip-sync.stub')).toBeInTheDocument())
    const call = callsTo(fetchMock, '/api/library/deepseek-sync/start')[0]
    expect(JSON.parse(String((call as [RequestInfo, RequestInit])[1]?.body))).toEqual({ mode: 'incremental' })
  })

  it('未配置时按钮禁用', async () => {
    stubFetch((url) => {
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: false })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    await waitFor(() => expect(screen.getByTestId('library.deepseek-incremental')).toBeDisabled())
    expect(screen.getByTestId('library.deepseek-full')).toBeDisabled()
  })

  it('全量先预览再二次确认，确认后 POST start { mode: full }', async () => {
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: true })
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 0, fileCount: 0 })
      if (url.includes('/api/library/deepseek-sync/preview')) {
        return jsonResponse({
          mode: 'full',
          roots: 3,
          episodes: 4,
          unboundFiles: 2,
          objects: 7,
          byKind: {},
          estimatedBatches: { classify: 1, detail: 2 },
          estimatedTokens: { min: 5800, max: 10500 },
        })
      }
      if (url.includes('/api/library/deepseek-sync/start')) return jsonResponse({ ok: true, runId: 'run_2' })
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    await waitFor(() => expect(screen.getByTestId('library.deepseek-full')).not.toBeDisabled())
    fireEvent.click(screen.getByTestId('library.deepseek-full'))
    expect(await screen.findByText('重新同步所有 IP 信息')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText(/对象 7 个（作品 3 · 单集 4），其中未绑定文件 2 个/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/预计请求 3 批（分类 1 · 详情 2），token 量级约 5800~10500/)).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/library/deepseek-sync/start')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '确认重新同步' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/deepseek-sync/start')).toHaveLength(1))
    const call = callsTo(fetchMock, '/api/library/deepseek-sync/start')[0]
    expect(JSON.parse(String((call as [RequestInfo, RequestInit])[1]?.body))).toEqual({ mode: 'full' })
  })

  it('每个 IP 行可单独重新同步：确认后 POST start-selected { ipIds } 并跳 /ip-sync', async () => {
    const ips = [{ id: 'ip1', kind: 'movie', title: '九门', year: 2026, updated_at: 1 }]
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: true })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 1, fileCount: 1 })
      if (url.includes('/api/library/ips')) return jsonResponse({ items: ips, total: 1, counts: { all: 1 } })
      if (url.includes('/api/library/deepseek-sync/start-selected')) return jsonResponse({ ok: true, runId: 'run_r1' })
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    const resyncBtn = await waitFor(() => {
      const el = document.querySelector('[data-resync-ip="ip1"]') as HTMLElement | null
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    fireEvent.click(resyncBtn)
    expect(await screen.findByText('重新同步「九门」')).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/library/deepseek-sync/start-selected')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '确认重新同步' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/deepseek-sync/start-selected')).toHaveLength(1))
    const call = callsTo(fetchMock, '/api/library/deepseek-sync/start-selected')[0]
    expect(JSON.parse(String((call as [RequestInfo, RequestInit])[1]?.body))).toEqual({ ipIds: ['ip1'] })
    await waitFor(() => expect(screen.getByTestId('ip-sync.stub')).toBeInTheDocument())
  })

  it('勾选多个 IP 后可批量重新同步选中', async () => {
    const ips = [
      { id: 'ip1', kind: 'movie', title: '九门', year: 2026, updated_at: 1 },
      { id: 'ip2', kind: 'movie', title: '神龙教', year: 2025, updated_at: 1 },
    ]
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: true })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 2, fileCount: 2 })
      if (url.includes('/api/library/ips')) return jsonResponse({ items: ips, total: 2, counts: { all: 2 } })
      if (url.includes('/api/library/deepseek-sync/start-selected')) return jsonResponse({ ok: true, runId: 'run_r2' })
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    const table = await waitFor(() => {
      const el = screen.getByTestId('library.table-library')
      expect(el.querySelector('tbody input[type="checkbox"]')).not.toBeNull()
      return el
    })
    const boxes = table.querySelectorAll('tbody input[type="checkbox"]')
    fireEvent.click(boxes[0] as HTMLInputElement)
    fireEvent.click(boxes[1] as HTMLInputElement)
    await waitFor(() => expect(screen.getByTestId('library.selection-text')).toHaveTextContent('已选 2 项'))

    fireEvent.click(screen.getByTestId('library.resync-selected'))
    expect(await screen.findByText('重新同步选中 IP 信息')).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/library/deepseek-sync/start-selected')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '确认重新同步' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/library/deepseek-sync/start-selected')).toHaveLength(1))
    const call = callsTo(fetchMock, '/api/library/deepseek-sync/start-selected')[0]
    expect(JSON.parse(String((call as [RequestInfo, RequestInit])[1]?.body))).toEqual({ ipIds: ['ip1', 'ip2'] })
    await waitFor(() => expect(screen.getByTestId('ip-sync.stub')).toBeInTheDocument())
  })

  it('每个 IP 行可单独下载字幕：POST subtitle-jobs { ipIds } 并提示已下载绑定', async () => {
    const ips = [{ id: 'ip1', kind: 'movie', title: '九门', year: 2026, updated_at: 1 }]
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: false })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 1, fileCount: 1 })
      if (url.includes('/api/library/ips')) return jsonResponse({ items: ips, total: 1, counts: { all: 1 } })
      if (url.includes('/api/crawler/subtitle-jobs')) {
        return jsonResponse({
          created: 1,
          skipped: 0,
          items: [{ ipId: 'ip1', state: 'queued', jobId: 'j1' }],
          outcomes: [{ jobId: 'j1', state: 'done', verdict: 'bound', score: 40 }],
          paused: null,
        })
      }
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    const btn = await waitFor(() => {
      const el = document.querySelector('[data-subtitle-ip="ip1"]') as HTMLElement | null
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    fireEvent.click(btn)
    await waitFor(() => expect(callsTo(fetchMock, '/api/crawler/subtitle-jobs')).toHaveLength(1))
    const call = callsTo(fetchMock, '/api/crawler/subtitle-jobs')[0]
    expect(JSON.parse(String((call as [RequestInfo, RequestInit])[1]?.body))).toEqual({ ipIds: ['ip1'] })
    expect(await screen.findByText('已下载并绑定 1 条字幕')).toBeInTheDocument()
  })

  it('勾选多个 IP 后可批量下载字幕：确认后 POST subtitle-jobs { ipIds }', async () => {
    const ips = [
      { id: 'ip1', kind: 'movie', title: '九门', year: 2026, updated_at: 1 },
      { id: 'ip2', kind: 'movie', title: '神龙教', year: 2025, updated_at: 1 },
    ]
    const fetchMock = stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:/media' })
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: false })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 2, fileCount: 2 })
      if (url.includes('/api/library/ips')) return jsonResponse({ items: ips, total: 2, counts: { all: 2 } })
      if (url.includes('/api/crawler/subtitle-jobs')) {
        return jsonResponse({
          created: 2,
          skipped: 0,
          items: [
            { ipId: 'ip1', state: 'queued', jobId: 'j1' },
            { ipId: 'ip2', state: 'queued', jobId: 'j2' },
          ],
          outcomes: [
            { jobId: 'j1', state: 'done', verdict: 'bound', score: 40 },
            { jobId: 'j2', state: 'done', verdict: 'bound', score: 40 },
          ],
          paused: null,
        })
      }
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    const table = await waitFor(() => {
      const el = screen.getByTestId('library.table-library')
      expect(el.querySelector('tbody input[type="checkbox"]')).not.toBeNull()
      return el
    })
    const boxes = table.querySelectorAll('tbody input[type="checkbox"]')
    fireEvent.click(boxes[0] as HTMLInputElement)
    fireEvent.click(boxes[1] as HTMLInputElement)
    await waitFor(() => expect(screen.getByTestId('library.selection-text')).toHaveTextContent('已选 2 项'))

    fireEvent.click(screen.getByTestId('library.subtitle-selected'))
    expect(await screen.findByText('下载字幕（批量）')).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/crawler/subtitle-jobs')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '开始下载' }))
    await waitFor(() => expect(callsTo(fetchMock, '/api/crawler/subtitle-jobs')).toHaveLength(1))
    const call = callsTo(fetchMock, '/api/crawler/subtitle-jobs')[0]
    expect(JSON.parse(String((call as [RequestInfo, RequestInit])[1]?.body))).toEqual({ ipIds: ['ip1', 'ip2'] })
    expect(await screen.findByText('已下载并绑定 2 条字幕')).toBeInTheDocument()
  })

  it('IP 抽屉：带原著渲染标题/作者，可打开所在目录，无原著显示暂无', async () => {
    const openPath = vi.fn(async () => true)
    ;(window as unknown as { keeper?: unknown }).keeper = { shell: { openPath } }
    const ips = [
      { id: 'ip1', kind: 'movie', title: '九门', year: 2026, updated_at: 1 },
      { id: 'ip2', kind: 'movie', title: '无原著', year: 2025, updated_at: 1 },
    ]
    stubFetch((url) => {
      if (url.includes('/api/config')) return jsonResponse({ resourceRoot: 'D:\\media' })
      if (url.includes('/api/settings/deepseek')) return jsonResponse({ configured: false })
      if (url.includes('/api/library/summary')) return jsonResponse({ usedBytes: 1, reclaimableBytes: 0, ipCount: 2, fileCount: 2 })
      if (url.includes('/api/library/ips')) return jsonResponse({ items: ips, total: 2, counts: { all: 2 } })
      if (url.includes('/api/library/ip/ip1')) {
        return jsonResponse({
          ip: {
            id: 'ip1',
            kind: 'movie',
            title: '九门',
            year: 2026,
            foreignName: 'Jiu Men',
            overview: '九门简介',
            poster: null,
            airDate: '2026-07-30',
            tags: ['剧情', '奇幻'],
          },
          origin: { id: 'o1', title: '九门原著', year: 2010, overview: '原著简介', authors: ['作者甲'] },
          materials: [
            { id: 'm1', path: 'media/video/九门.E26.mkv', size_bytes: 100, duration_seconds: 60, kind: 'video' },
          ],
          credits: [{ person_id: 'p1', name: '陈伟霆', role: 'actor', character_name: '张启山', cast_role: 'lead' }],
        })
      }
      if (url.includes('/api/library/ip/ip2')) {
        return jsonResponse({
          ip: { id: 'ip2', kind: 'movie', title: '无原著', year: 2025, foreignName: null, overview: null, poster: null, airDate: null },
          origin: null,
          materials: [],
          credits: [],
        })
      }
      return jsonResponse({ items: [], total: 0, counts: {} })
    })
    renderAt('/library')
    const open = await waitFor(() => {
      const el = document.querySelector('[data-open-ip="ip1"]') as HTMLElement | null
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    fireEvent.click(open)
    await waitFor(() => expect(screen.getByTestId('library.drawer-origin')).toHaveTextContent('九门原著'))
    expect(screen.getByTestId('library.drawer-origin')).toHaveTextContent('作者甲')
    expect(screen.getByTestId('library.sec-origin')).not.toHaveAttribute('hidden')
    // 作品详情补齐全部 IP 信息与角色
    expect(screen.getByTestId('library.drawer-ip-info')).toHaveTextContent('外文名：Jiu Men')
    expect(screen.getByTestId('library.drawer-ip-info')).toHaveTextContent('首播：2026-07-30')
    expect(screen.getByTestId('library.drawer-ip-info')).toHaveTextContent('九门简介')
    expect(screen.getByTestId('library.drawer-tags')).toHaveTextContent('剧情')
    expect(screen.getByTestId('library.drawer-credits')).toHaveTextContent('饰 张启山')
    // 作品抽屉也能打开所在目录：取物料所在目录而不是把视频文件本身交给系统打开
    expect(screen.getByTestId('library.drawer-open')).not.toBeDisabled()
    fireEvent.click(screen.getByTestId('library.drawer-open'))
    await waitFor(() => expect(openPath).toHaveBeenCalledWith('D:\\media\\media\\video'))

    fireEvent.click(document.querySelector('[data-open-ip="ip2"]') as HTMLElement)
    await waitFor(() => expect(screen.getByTestId('library.drawer-origin')).toHaveTextContent('暂无原著信息'))
    expect(screen.getByTestId('library.sec-origin')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('library.drawer-open')).toBeDisabled()
    delete (window as unknown as { keeper?: unknown }).keeper
  })
})
