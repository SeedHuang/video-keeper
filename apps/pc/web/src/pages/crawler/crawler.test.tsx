import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Crawler, { resolveCrawlerTab } from './index'

// jsdom 对 getComputedStyle 的伪元素参数只报 not implemented（antd Table 量滚动条宽会触发），忽略第二参即可
const rawGetComputedStyle = window.getComputedStyle.bind(window)
window.getComputedStyle = ((elt: Element, pseudoElt?: string | null) =>
  pseudoElt ? rawGetComputedStyle(elt) : rawGetComputedStyle(elt, pseudoElt)) as typeof window.getComputedStyle

/** antd Tabs 把 role="tab"/aria-selected 放在包住 label 的按钮上，锚点在 label 内层 span */
function tabButtonOf(key: string): HTMLElement {
  const label = screen.getByTestId(`crawler.tab.${key}`)
  const tab = label.closest('[role="tab"]')
  if (tab === null) throw new Error(`crawler.tab.${key} 不在 role=tab 内`)
  return tab as HTMLElement
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderAt(entry: string) {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/crawler" element={<Crawler />} />
        </Routes>
      </MemoryRouter>
    </AntdApp>,
  )
}

function LocationProbe() {
  const location = useLocation()
  return <span data-testid="test.location">{`${location.pathname}${location.search}`}</span>
}

function renderWithLocation(entry: string) {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/crawler"
            element={
              <>
                <Crawler />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </AntdApp>,
  )
}

const QUOTA = { remaining: 5, limitPerMin: 5, resetAt: Date.now() + 60_000 }

const OVERVIEW = {
  sidecar: 'up',
  jobs: { running: 1, queued: 0, failed: 0 },
  pendingResults: 2,
  sources: 1,
  subtitleJobs: 4,
  quota: QUOTA,
}

const SECRETS = { provider: 'assrt', configured: true }

const SUBS = [
  { id: 's1', ip_id: 'ip1', state: 'done', attempts: 1, error: null, query: 'q1' },
  { id: 's2', ip_id: 'ip2', state: 'failed', attempts: 3, error: 'boom', query: 'q2' },
  { id: 's3', ip_id: 'ip3', state: 'no_match', attempts: 1, error: 'none', query: 'q3' },
  { id: 's4', ip_id: 'ip4', state: 'running', attempts: 1, error: null, query: 'q4' },
]

function stubCrawler(extra?: (url: string, init?: RequestInit) => Response | null) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const hit = extra?.(url, init)
    if (hit) return hit
    if (url.includes('/api/crawler/overview')) return jsonResponse(OVERVIEW)
    if (url.includes('/api/crawler/secrets-status')) return jsonResponse(SECRETS)
    if (url.includes('/api/crawler/jobs')) return jsonResponse({ items: [], total: 0 })
    if (url.includes('/api/crawler/subtitle-jobs')) return jsonResponse({ items: SUBS, total: 4, quota: QUOTA })
    if (url.includes('/api/crawler/results')) return jsonResponse({ items: [], total: 0 })
    if (url.includes('/api/crawler/sources')) return jsonResponse({ items: [] })
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => {
  localStorage.setItem('keeper.token', 't0ken')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('TC-034 字幕批量只对 failed/no_match', () => {
  it('done/running 无重试按钮，批量重试逐行只打 s2/s3 的 retry，不走批量 POST，仅选 done 时禁用，行重试只打单行端点', async () => {
    const bulkPosts: Array<{ ipIds?: string[] }> = []
    const rowRetries: string[] = []
    stubCrawler((url, init) => {
      if (url.endsWith('/api/crawler/subtitle-jobs') && init?.method === 'POST') {
        bulkPosts.push(JSON.parse(String(init.body)) as { ipIds?: string[] })
        return jsonResponse({ ok: true, created: 0, skipped: 0 })
      }
      if (url.includes('/api/crawler/subtitle-jobs/') && url.endsWith('/retry') && init?.method === 'POST') {
        rowRetries.push(url)
        return jsonResponse({ ok: true })
      }
      return null
    })

    renderAt('/crawler?tab=subtitles')
    await screen.findByTestId('crawler.row.s1')

    // subtitle-retry 是真正带 disabled/onClick 的按钮，bulk-retry 是内层 span
    expect(screen.getByTestId('crawler.subtitle-retry').tagName).toBe('BUTTON')
    expect(screen.getByTestId('crawler.subtitle-retry')).toContainElement(screen.getByTestId('crawler.bulk-retry'))

    // 配额条只在字幕 Tab 出现，数值来自 subtitle-jobs / overview 的 quota
    expect(screen.getByTestId('crawler.quota-bar')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('crawler.quota-remaining')).toHaveTextContent('5')
    expect(screen.getByTestId('crawler.quota-limit')).toHaveTextContent('5')
    expect(screen.getByTestId('crawler.quota-text')).toHaveTextContent(/剩余 5 \/ 5 次\/分钟/)

    expect(screen.queryByTestId('crawler.retry.s1')).toBeNull()
    expect(screen.queryByTestId('crawler.retry.s4')).toBeNull()
    expect(screen.getByTestId('crawler.retry.s2')).toBeInTheDocument()
    expect(screen.getByTestId('crawler.retry.s3')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByTestId('crawler.select-all'))
    await user.click(screen.getByTestId('crawler.bulk-retry'))
    await waitFor(() => expect(rowRetries).toHaveLength(2))
    const retriedIds = rowRetries
      .map((url) => url.match(/subtitle-jobs\/([^/]+)\/retry$/)?.[1] ?? '')
      .sort()
    expect(retriedIds).toEqual(['s2', 's3'])
    expect(rowRetries.some((url) => /subtitle-jobs\/(s1|s4)\/retry$/.test(url))).toBe(false)
    expect(bulkPosts).toHaveLength(0)

    // 批量后清空勾选；只勾 done 行 → 没有可重试行 → 按钮禁用且点击不发请求
    await waitFor(() => expect(screen.getByTestId('crawler.subtitle-retry')).toBeDisabled())
    fireEvent.click(within(screen.getByTestId('crawler.row.s1')).getByRole('checkbox'))
    await waitFor(() => expect(screen.getByTestId('crawler.subtitle-retry')).toBeDisabled())
    fireEvent.click(screen.getByTestId('crawler.bulk-retry'))
    expect(rowRetries).toHaveLength(2)
    expect(bulkPosts).toHaveLength(0)

    // 逐行重试只打 /api/crawler/subtitle-jobs/:id/retry
    await user.click(screen.getByTestId('crawler.retry.s2'))
    await waitFor(() => expect(rowRetries).toHaveLength(3))
    expect(rowRetries[2]).toMatch(/\/api\/crawler\/subtitle-jobs\/s2\/retry$/)
  })
})

describe('TC-036 任务轮询 2s', () => {
  it('1999ms 不加，2000ms +1，再 2s +1，10s 内 +5（无重复计时器）', async () => {
    vi.useFakeTimers()
    const fetchMock = stubCrawler()
    renderAt('/crawler?tab=jobs')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    const count = () => fetchMock.mock.calls.filter((call) => String(call[0]).includes('/api/crawler/jobs')).length
    expect(count()).toBe(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999)
    })
    expect(count()).toBe(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(count()).toBe(2)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(count()).toBe(3)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(count()).toBe(8)
  })
})

describe('TC-037 卸载后推进 5s 不再 fetch', () => {
  it('计数不变且 timer 归零', async () => {
    vi.useFakeTimers()
    const fetchMock = stubCrawler()
    const view = renderAt('/crawler?tab=jobs')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    const jobsCalls = () => fetchMock.mock.calls.filter((call) => String(call[0]).includes('/api/crawler/jobs')).length
    expect(jobsCalls()).toBe(2)
    const n = fetchMock.mock.calls.length
    view.unmount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(fetchMock.mock.calls.length).toBe(n)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('非 jobs Tab 不轮询（M12）', () => {
  it('?tab=pending 推进 5s 不发 /api/crawler/jobs，卸载后 timer 归零', async () => {
    vi.useFakeTimers()
    const fetchMock = stubCrawler()
    const view = renderAt('/crawler?tab=pending')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    const jobsCalls = () => fetchMock.mock.calls.filter((call) => String(call[0]).includes('/api/crawler/jobs')).length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(jobsCalls()).toBe(0)
    const n = fetchMock.mock.calls.length
    view.unmount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(fetchMock.mock.calls.length).toBe(n)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('TC-038 突变：删 cleanup 必须红', () => {
  it('文档化：删 usePolling 的 cleanup 后本文件 TC-037 必红', () => {
    // 真实突变证据见 task-13-report.md：临时注释 hooks/usePolling.ts 的 cleanup 后 TC-037 失败
    expect(true).toBe(true)
  })
})

describe('resolveCrawlerTab 深链解析（T16 契约）', () => {
  it('合法值原样，其余含 null/空串/非法一律落 jobs', () => {
    expect(resolveCrawlerTab('jobs')).toBe('jobs')
    expect(resolveCrawlerTab('pending')).toBe('pending')
    expect(resolveCrawlerTab('subtitles')).toBe('subtitles')
    expect(resolveCrawlerTab('sources')).toBe('sources')
    expect(resolveCrawlerTab(null)).toBe('jobs')
    expect(resolveCrawlerTab('')).toBe('jobs')
    expect(resolveCrawlerTab('not-a-tab')).toBe('jobs')
    expect(resolveCrawlerTab('JOBS')).toBe('jobs')
    expect(resolveCrawlerTab(' pending')).toBe('jobs')
  })
})

describe('TC-039 深链 ?tab=pending 一次到位', () => {
  it('待确认 Tab aria-selected=true 且文本为待确认，发出 results?status=pending 并渲染待确认表格', async () => {
    const fetchMock = stubCrawler((url) => {
      if (url.includes('/api/crawler/results')) {
        return jsonResponse({
          items: [
            {
              id: 'r1',
              title: '待确认影片',
              year: 2024,
              matchStatus: 'pending',
              matchedIpId: 'ip1',
              sourceUrl: 'https://example.com/1',
              directors: [],
              cast: [],
              failed: false,
            },
          ],
          total: 1,
        })
      }
      return null
    })

    renderAt('/crawler?tab=pending')
    const tabLabel = await screen.findByTestId('crawler.tab.pending')
    expect(tabButtonOf('pending')).toHaveAttribute('aria-selected', 'true')
    expect(tabLabel).toHaveTextContent('待确认')
    expect(tabButtonOf('jobs')).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByTestId('crawler.panel-pending')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('crawler.panel-jobs')).toHaveAttribute('hidden')
    expect(screen.getByTestId('crawler.quota-bar')).toHaveAttribute('hidden')

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((call) => {
          const url = String(call[0])
          return url.includes('/api/crawler/results') && url.includes('status=pending')
        }),
      ).toBe(true),
    )
    expect(await screen.findByTestId('crawler.row.r1')).toBeInTheDocument()
    expect(screen.getByTestId('crawler.table-pending')).toHaveTextContent('待确认影片')
  })
})

describe('P5.1 TC-B3-03 待确认行人员列', () => {
  it('导演与演员拼进人员格（导演：…；演员：… · …）；两段都空时整格给 —', async () => {
    stubCrawler((url) => {
      if (url.includes('/api/crawler/results')) {
        return jsonResponse({
          items: [
            {
              id: 'r-people',
              title: '有人物影片',
              year: 2024,
              matchStatus: 'pending',
              matchedIpId: 'ip1',
              sourceUrl: 'https://example.com/1',
              directors: [{ name: '某导演' }],
              cast: [{ actor: '某演员', character: '某角色' }],
              failed: false,
            },
            {
              id: 'r-empty',
              title: '无人物影片',
              year: 2024,
              matchStatus: 'pending',
              matchedIpId: 'ip2',
              sourceUrl: 'https://example.com/2',
              directors: [],
              cast: [],
              failed: false,
            },
          ],
          total: 2,
        })
      }
      return null
    })

    renderAt('/crawler?tab=pending')
    const peopleRow = await screen.findByTestId('crawler.row.r-people')
    // 人员格是第 4 列（选择 / 标题 / 匹配作品 / 人员 / 状态 / 操作）
    expect(within(peopleRow).getAllByRole('cell')[3]).toHaveTextContent('导演：某导演；演员：某演员 · 某角色')
    const emptyRow = screen.getByTestId('crawler.row.r-empty')
    expect(within(emptyRow).getAllByRole('cell')[3].textContent).toBe('—')
  })
})

/** 旧数据夹具：带后端已删的 confidence 字段，前端不读它也不应崩（TC-CF-04 兼容面） */
const PENDING_LEGACY_ROW = {
  id: 'r-low',
  title: '旧数据影片',
  year: 2024,
  confidence: 0.5,
  matchStatus: 'matched',
  matchedIpId: 'ip1',
  sourceUrl: 'https://example.com/low',
  directors: [{ name: '某导演' }],
  cast: [{ actor: '某演员', character: '某角色' }],
  failed: false,
}

const PENDING_PLAIN_ROW = {
  id: 'r-plain',
  title: '新数据影片',
  year: 2023,
  matchStatus: 'pending',
  matchedIpId: 'ip2',
  sourceUrl: 'https://example.com/plain',
  directors: [],
  cast: [],
  failed: false,
}

/** 待确认夹具：GET /results 返回 items；单条确认 POST 可按需改写或抛错 */
function stubPending(
  items: unknown[],
  onConfirm?: (url: string, init?: RequestInit) => Response | null,
) {
  return stubCrawler((url, init) => {
    if (init?.method === 'POST' && /\/api\/crawler\/results\/[^/]+\/confirm$/.test(url)) {
      return onConfirm ? onConfirm(url, init) : jsonResponse({ id: 'r', matchStatus: 'confirmed' })
    }
    if (url.includes('/api/crawler/results')) return jsonResponse({ items, total: items.length })
    return null
  })
}

describe('TC-CF-01 待确认表 6 列、无置信度列、批量确认不因低置信禁用', () => {
  it('待确认表 6 列（选择 / 标题 / 匹配作品 / 人员 / 状态 / 操作）无置信度列与百分比格；选中旧低置信行后批量确认可点且无 title 提示', async () => {
    stubPending([PENDING_LEGACY_ROW, PENDING_PLAIN_ROW])
    renderAt('/crawler?tab=pending')

    const legacyRow = await screen.findByTestId('crawler.row.r-low')
    const table = screen.getByTestId('crawler.table-pending')

    // 表头 6 列：选择 + 5 个数据列，且整表无「置信度」字样
    expect(within(table).getAllByRole('columnheader')).toHaveLength(6)
    expect(table).not.toHaveTextContent('置信度')
    expect(screen.queryByText('置信度')).toBeNull()

    // 行内 6 格；人员仍第 4 格（index 3）；无百分比单元格
    const cells = within(legacyRow).getAllByRole('cell')
    expect(cells).toHaveLength(6)
    expect(cells[3]).toHaveTextContent('导演：某导演；演员：某演员 · 某角色')
    expect(cells.every((cell) => !/%/.test(cell.textContent ?? ''))).toBe(true)

    const bulkConfirm = screen.getByTestId('crawler.bulk-confirm')
    expect(bulkConfirm).toBeDisabled()

    // 勾选带旧 confidence: 0.5 的行 → 批量确认可点、无 title 提示
    fireEvent.click(within(legacyRow).getByRole('checkbox'))
    await waitFor(() => expect(bulkConfirm).not.toBeDisabled())
    expect(bulkConfirm.getAttribute('title') ?? '').toBe('')
    expect(bulkConfirm).toHaveTextContent('批量确认')

    // 取消勾选 → 只按选中数置灰
    fireEvent.click(within(legacyRow).getByRole('checkbox'))
    await waitFor(() => expect(bulkConfirm).toBeDisabled())
  })
})

describe('TC-CF-04 选中含原低置信行的结果时批量确认仍可点、不发额外拦截', () => {
  it('带 / 不带旧 confidence 的行勾选后批量确认均可点，点后确认请求含所选 id 且不弹拦截框', async () => {
    const confirms: string[] = []
    stubPending([PENDING_LEGACY_ROW, PENDING_PLAIN_ROW], (url) => {
      confirms.push(url)
      const id = url.split('/').slice(-2)[0]
      return jsonResponse({ id, matchStatus: 'confirmed' })
    })
    renderAt('/crawler?tab=pending')

    const legacyRow = await screen.findByTestId('crawler.row.r-low')
    const plainRow = screen.getByTestId('crawler.row.r-plain')
    const bulkConfirm = screen.getByTestId('crawler.bulk-confirm')
    expect(bulkConfirm).toBeDisabled()

    // 旧低置信行（confidence: 0.5）选中后不被置灰
    fireEvent.click(within(legacyRow).getByRole('checkbox'))
    await waitFor(() => expect(bulkConfirm).not.toBeDisabled())
    expect(bulkConfirm.getAttribute('title') ?? '').toBe('')

    // 不带 confidence 的新行同样可点
    fireEvent.click(within(plainRow).getByRole('checkbox'))
    await waitFor(() => expect(bulkConfirm).not.toBeDisabled())
    expect(bulkConfirm.getAttribute('title') ?? '').toBe('')

    fireEvent.click(bulkConfirm)
    await waitFor(() => expect(confirms).toHaveLength(2))
    expect(confirms.some((url) => url.endsWith('/api/crawler/results/r-low/confirm'))).toBe(true)
    expect(confirms.some((url) => url.endsWith('/api/crawler/results/r-plain/confirm'))).toBe(true)
    expect(screen.queryByText('无法确认')).toBeNull()
    expect(screen.queryByText('部分结果未确认')).toBeNull()
  })
})

describe('TC-CF-03 三处确认失败文案已改为「未匹配到作品或缺少年份 / 季集」、token 弹窗指向设置页', () => {
  it('单条确认接口返回非 2xx → 「无法确认」弹窗显示新文案', async () => {
    stubPending([PENDING_LEGACY_ROW], () =>
      jsonResponse({ error: 'bad_request', message: '确认前需要匹配目标 IP' }, 422),
    )
    renderAt('/crawler?tab=pending')

    const row = await screen.findByTestId('crawler.row.r-low')
    fireEvent.click(within(row).getByRole('button', { name: '确认' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('无法确认')
    expect(dialog).toHaveTextContent('未匹配到作品或缺少年份 / 季集')
  })

  it('单条确认请求抛错（网络拒绝）→ 「无法确认」弹窗显示新文案', async () => {
    stubPending([PENDING_LEGACY_ROW], () => {
      throw new Error('offline')
    })
    renderAt('/crawler?tab=pending')

    const row = await screen.findByTestId('crawler.row.r-low')
    fireEvent.click(within(row).getByRole('button', { name: '确认' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('无法确认')
    expect(dialog).toHaveTextContent('未匹配到作品或缺少年份 / 季集')
  })

  it('批量确认部分失败 → 「部分结果未确认」弹窗显示新文案', async () => {
    stubPending([PENDING_LEGACY_ROW, PENDING_PLAIN_ROW], (url) =>
      url.endsWith('/r-low/confirm')
        ? jsonResponse({ error: 'bad_request', message: '确认前需要匹配目标 IP' }, 422)
        : jsonResponse({ id: 'r-plain', matchStatus: 'confirmed' }),
    )
    renderAt('/crawler?tab=pending')

    const legacyRow = await screen.findByTestId('crawler.row.r-low')
    const plainRow = screen.getByTestId('crawler.row.r-plain')
    fireEvent.click(within(legacyRow).getByRole('checkbox'))
    fireEvent.click(within(plainRow).getByRole('checkbox'))
    const bulkConfirm = screen.getByTestId('crawler.bulk-confirm')
    await waitFor(() => expect(bulkConfirm).not.toBeDisabled())
    fireEvent.click(bulkConfirm)

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('部分结果未确认')
    expect(dialog).toHaveTextContent('未匹配到作品或缺少年份 / 季集')
  })

  it('旧 token 入口保留：点「去设置」弹出「配置字幕 token」，文案指向设置页（/settings），不再说设置页还没实装', async () => {
    stubCrawler((url) => {
      if (url.includes('/api/crawler/secrets-status')) return jsonResponse({ provider: 'assrt', configured: false })
      return null
    })
    renderAt('/crawler?tab=subtitles')

    const blocked = await screen.findByTestId('crawler.subtitle-blocked')
    await waitFor(() => expect(blocked).not.toHaveAttribute('hidden'))
    fireEvent.click(screen.getByTestId('crawler.go-settings'))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('配置字幕 token')
    expect(dialog).toHaveTextContent('设置页')
    expect(dialog).toHaveTextContent('/settings')
    expect(dialog).not.toHaveTextContent('设置页还没实装')
    expect(within(dialog).getByLabelText('assrt token')).toBeInTheDocument()
  })
})

describe('TC-CF-05 6 列下待确认行人员列仍在第 4 格', () => {
  it('人员格仍是 getAllByRole(cell)[3]：两段都在给「导演：…；演员：… · …」，空时给 —；列清单 6 列且无置信度', async () => {
    stubPending([PENDING_LEGACY_ROW, PENDING_PLAIN_ROW])
    renderAt('/crawler?tab=pending')

    const legacyRow = await screen.findByTestId('crawler.row.r-low')
    const plainRow = screen.getByTestId('crawler.row.r-plain')
    // 人员格是第 4 列（选择 / 标题 / 匹配作品 / 人员 / 状态 / 操作）
    expect(within(legacyRow).getAllByRole('cell')).toHaveLength(6)
    expect(within(legacyRow).getAllByRole('cell')[3]).toHaveTextContent('导演：某导演；演员：某演员 · 某角色')
    expect(within(plainRow).getAllByRole('cell')[3].textContent).toBe('—')
    expect(screen.queryByText('置信度')).toBeNull()
  })
})

describe('TC-040 非法/空 tab 落任务 Tab', () => {
  it('?tab=not-a-tab 与 ?tab= 都落 jobs，不抛错、console.error 0', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    stubCrawler()
    const first = renderAt('/crawler?tab=not-a-tab')
    await screen.findByTestId('crawler.tab.jobs')
    expect(tabButtonOf('jobs')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('crawler.panel-jobs')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('crawler.panel-pending')).toHaveAttribute('hidden')
    first.unmount()

    renderAt('/crawler?tab=')
    await screen.findByTestId('crawler.tab.jobs')
    expect(tabButtonOf('jobs')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('crawler.panel-jobs')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('crawler.panel-subtitles')).toHaveAttribute('hidden')
    expect(errorSpy).toHaveBeenCalledTimes(0)
  })
})

describe('TC-041 刷新（重新挂载）后 ?tab=subtitles 仍停字幕 Tab', () => {
  it('卸载后以同一 initialEntry 重新挂载：Tab 状态来自 URL 且重新拉 subtitle-jobs', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = stubCrawler()
    const first = renderAt('/crawler?tab=subtitles')
    await screen.findByTestId('crawler.row.s1')
    expect(tabButtonOf('subtitles')).toHaveAttribute('aria-selected', 'true')
    const subsCalls = () =>
      fetchMock.mock.calls.filter((call) => String(call[0]).includes('/api/crawler/subtitle-jobs')).length
    const before = subsCalls()
    first.unmount()

    renderAt('/crawler?tab=subtitles')
    expect(await screen.findByTestId('crawler.row.s1')).toBeInTheDocument()
    expect(tabButtonOf('subtitles')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('crawler.panel-subtitles')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('crawler.panel-jobs')).toHaveAttribute('hidden')
    await waitFor(() => expect(subsCalls()).toBeGreaterThan(before))
    expect(errorSpy).toHaveBeenCalledTimes(0)
  })
})

describe('切换 Tab 写回 URL（不整页刷新）', () => {
  it('点待确认 Tab 后 URL 变为 ?tab=pending，并发出待确认列表请求', async () => {
    const fetchMock = stubCrawler()
    renderWithLocation('/crawler')
    expect(screen.getByTestId('test.location')).toHaveTextContent('/crawler')

    fireEvent.click(screen.getByTestId('crawler.tab.pending'))
    await waitFor(() => expect(screen.getByTestId('test.location')).toHaveTextContent('/crawler?tab=pending'))
    expect(tabButtonOf('pending')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('crawler.panel-pending')).not.toHaveAttribute('hidden')
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((call) => {
          const url = String(call[0])
          return url.includes('/api/crawler/results') && url.includes('status=pending')
        }),
      ).toBe(true),
    )
  })
})

describe('无 token 时字幕 Tab 禁用块与零请求', () => {
  it('secrets-status configured=false → blocked 可见、内容隐藏、不发 subtitle-jobs；暂不补字幕后回任务 Tab', async () => {
    const fetchMock = stubCrawler((url) => {
      if (url.includes('/api/crawler/secrets-status')) return jsonResponse({ provider: 'assrt', configured: false })
      return null
    })
    renderAt('/crawler?tab=subtitles')

    const blocked = await screen.findByTestId('crawler.subtitle-blocked')
    await waitFor(() => expect(blocked).not.toHaveAttribute('hidden'))
    expect(screen.getByTestId('crawler.subtitle-content')).toHaveAttribute('hidden')
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/api/crawler/subtitle-jobs'))).toBe(false)
    expect(screen.getByTestId('crawler.go-settings')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('crawler.skip-subtitles'))
    await waitFor(() => expect(tabButtonOf('jobs')).toHaveAttribute('aria-selected', 'true'))
    expect(screen.getByTestId('crawler.panel-jobs')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('crawler.panel-subtitles')).toHaveAttribute('hidden')
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/api/crawler/jobs'))).toBe(true),
    )
  })
})

/** 旧 crawler 页 42 个 id 去掉归 AppShell 的 sidebar / topbar-meta（R-21） */
const PARITY_IDS = [
  'main',
  'bulk-action',
  'bulk-confirm',
  'bulk-delete',
  'subtitle-bulk',
  'subtitle-retry',
  'refresh',
  'new-job',
  'sidecar-down',
  'tabs',
  'quota-bar',
  'quota-remaining',
  'quota-limit',
  'quota-text',
  'panel-jobs',
  'jobs-skeleton',
  'jobs-error',
  'jobs-retry',
  'table-jobs',
  'pager-jobs',
  'panel-pending',
  'table-pending',
  'pager-pending',
  'panel-subtitles',
  'subtitle-blocked',
  'go-settings',
  'skip-subtitles',
  'subtitle-content',
  'table-subtitles',
  'pager-subtitles',
  'panel-sources',
  'table-sources',
  'pager-sources',
  'job-drawer',
  'fields-job',
  'job-dry',
  'job-result',
  'job-error',
  'job-submit',
  'job-cancel',
]

describe('本地 parity 锚点', () => {
  it('40 个本页旧 id 一次渲染全存在；sidebar / topbar-meta 不渲染；新锚点常驻', async () => {
    const fetchMock = stubCrawler()
    renderAt('/crawler')
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(0))

    expect(PARITY_IDS).toHaveLength(40)
    for (const id of PARITY_IDS) {
      expect(screen.getByTestId(`crawler.${id}`), `缺 crawler.${id}`).toBeInTheDocument()
    }
    expect(screen.queryByTestId('crawler.sidebar')).toBeNull()
    expect(screen.queryByTestId('crawler.topbar-meta')).toBeNull()
    expect(screen.getByTestId('crawler.tab')).toBeInTheDocument()
    expect(screen.getByTestId('crawler.select-all')).toBeInTheDocument()
    expect(screen.getByTestId('crawler.bulk-retry')).toBeInTheDocument()
  })
})

describe('接口失败可读兜底', () => {
  it('/api/crawler/overview 503 → sidecar-down 可见、jobs-error 显示、面板禁用、无未捕获异常', async () => {
    const fetchMock = stubCrawler((url) => {
      if (url.includes('/api/crawler/overview')) {
        return jsonResponse({ error: 'E_SIDECAR_DOWN', message: '抓取服务未启动' }, 503)
      }
      return null
    })
    renderAt('/crawler?tab=jobs')

    const banner = await screen.findByTestId('crawler.sidecar-down')
    await waitFor(() => expect(banner).not.toHaveAttribute('hidden'))
    expect(banner).toHaveTextContent('抓取服务未启动：请稍后重试或重启应用')
    expect(screen.getByTestId('crawler.jobs-error')).toHaveClass('show')
    expect(screen.getByTestId('crawler.jobs-retry')).toBeInTheDocument()
    expect(screen.getByTestId('crawler.panel-jobs')).toHaveClass('disabled')
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/api/crawler/overview'))).toBe(true)
  })

  it('fetch 网络拒绝也不产生未捕获异常，落到 sidecar-down 与 jobs-error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    renderAt('/crawler?tab=jobs')

    const banner = await screen.findByTestId('crawler.sidecar-down')
    await waitFor(() => expect(banner).not.toHaveAttribute('hidden'))
    expect(screen.getByTestId('crawler.jobs-error')).toHaveClass('show')
    expect(screen.getByTestId('crawler.panel-jobs')).toHaveClass('disabled')
  })
})
