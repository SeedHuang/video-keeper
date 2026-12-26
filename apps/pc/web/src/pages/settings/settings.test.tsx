import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter, MemoryRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import AppShell from '@/layouts/app-shell'
import { decideGuard } from '@/guards/decide'
import Settings from './index'

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status < 400, status, json: async () => body } as Response
}

type Json = Record<string, unknown>

const DEFAULT_ROOT = 'D:/media'
const DS_DEFAULTS = { model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' }
const DS_OFF = {
  configured: false,
  persisted: true,
  model: 'deepseek-flash',
  baseUrl: 'https://api.deepseek.com',
  defaults: DS_DEFAULTS,
}
const DS_ON = {
  configured: true,
  persisted: true,
  model: 'deepseek-flash',
  baseUrl: 'https://api.deepseek.com',
  defaults: DS_DEFAULTS,
}

interface StubOptions {
  order?: string[]
  config?: () => Response | Promise<Response>
  configPut?: (body: Json) => Response | Promise<Response>
  tmdb?: () => Response | Promise<Response>
  tmdbPut?: (body: Json) => Response | Promise<Response>
  tmdbDelete?: () => Response | Promise<Response>
  resourceRoot?: (body: Json) => Response | Promise<Response>
  pauseAll?: () => Response | Promise<Response>
  secretsStatus?: () => Response | Promise<Response>
  tokenPost?: (body: Json) => Response | Promise<Response>
  tokenDelete?: () => Response | Promise<Response>
  deepseek?: () => Response | Promise<Response>
  deepseekPut?: (body: Json) => Response | Promise<Response>
  deepseekClear?: () => Response | Promise<Response>
  deepseekTest?: () => Response | Promise<Response>
}

function stubApi(options: StubOptions = {}) {
  const calls: Array<{ method: string; path: string; body: Json }> = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = String(input).replace('http://127.0.0.1:7311', '')
    const path = raw.split('?')[0]
    const method = (init?.method ?? 'GET').toUpperCase()
    const parsed =
      typeof init?.body === 'string' && init.body !== '' ? (JSON.parse(init.body) as Json) : ({} as Json)
    calls.push({ method, path, body: parsed })
    if (options.order !== undefined) options.order.push(`${method} ${path}`)

    if (path === '/api/config/resource-root' && method === 'POST') {
      return options.resourceRoot ? options.resourceRoot(parsed) : jsonResponse({ ok: true, resourceRoot: parsed.path })
    }
    if (path === '/api/config' && method === 'GET') {
      return options.config
        ? options.config()
        : jsonResponse({
            resourceRoot: DEFAULT_ROOT,
            settings: { resourcePath: DEFAULT_ROOT, kugouCoverFallback: false },
            configVersion: 1,
            updatedAt: 0,
          })
    }
    if (path === '/api/config' && method === 'PUT') {
      if (options.configPut) return options.configPut(parsed)
      return jsonResponse({ settings: { resourcePath: DEFAULT_ROOT, ...parsed }, configVersion: 2 })
    }
    if (path === '/api/crawler/jobs/pause-all') {
      return options.pauseAll ? options.pauseAll() : jsonResponse({ ok: true, paused: 0 })
    }
    if (path === '/api/crawler/secrets-status') {
      return options.secretsStatus ? options.secretsStatus() : jsonResponse({ provider: 'assrt', configured: false })
    }
    if (path === '/api/crawler/subtitle-token' && method === 'POST') {
      return options.tokenPost ? options.tokenPost(parsed) : jsonResponse({ ok: true, provider: 'assrt' })
    }
    if (path === '/api/crawler/subtitle-token' && method === 'DELETE') {
      return options.tokenDelete ? options.tokenDelete() : jsonResponse({ ok: true, provider: 'assrt' })
    }
    if (path === '/api/settings/deepseek' && method === 'GET') {
      return options.deepseek ? options.deepseek() : jsonResponse(DS_OFF)
    }
    if (path === '/api/settings/deepseek' && method === 'PUT') {
      if (options.deepseekPut) return options.deepseekPut(parsed)
      return jsonResponse({
        ...DS_ON,
        model: typeof parsed.model === 'string' ? parsed.model : DS_ON.model,
        baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl.replace(/\/+$/, '') : DS_ON.baseUrl,
      })
    }
    if (path === '/api/settings/deepseek/key' && method === 'DELETE') {
      return options.deepseekClear ? options.deepseekClear() : jsonResponse(DS_OFF)
    }
    if (path === '/api/settings/deepseek/test' && method === 'POST') {
      return options.deepseekTest ? options.deepseekTest() : jsonResponse({ ok: true, latencyMs: 88 })
    }
    if (path === '/api/settings/tmdb' && method === 'GET') {
      return options.tmdb ? options.tmdb() : jsonResponse({ configured: false, persisted: false })
    }
    if (path === '/api/settings/tmdb' && method === 'PUT') {
      if (options.tmdbPut) return options.tmdbPut(parsed)
      return jsonResponse({ configured: true, persisted: true })
    }
    if (path === '/api/settings/tmdb/key' && method === 'DELETE') {
      return options.tmdbDelete ? options.tmdbDelete() : jsonResponse({ configured: false, persisted: false })
    }
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
  const callsTo = (method: string, path: string) =>
    calls.filter((call) => call.method === method && call.path === path)
  return { fetchMock, calls, callsTo }
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

/** 带壳层渲染：验侧栏高亮与壳层页级 testid */
function renderWithShell(hash = '#/settings') {
  window.location.hash = hash
  return render(
    <AntdApp>
      <HashRouter>
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Routes>
      </HashRouter>
    </AntdApp>,
  )
}

/** 只渲染页面本体：隔离壳层，便于验页面行为 */
function renderPageOnly() {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </MemoryRouter>
    </AntdApp>,
  )
}

const confirmBox = () => screen.getByTestId('settings.confirm')
const confirmButton = (name: string) => within(confirmBox()).getByRole('button', { name })

beforeEach(() => {
  localStorage.setItem('keeper.token', 't0ken')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('TC-SET-01 设置页与侧栏第五项', () => {
  it('TC-SET-01 渲染 /settings 时侧栏含 nav.settings 且高亮，其余四项不高亮', async () => {
    stubApi()
    renderWithShell()
    await settle()
    expect(screen.getByTestId('page.settings')).toBeInTheDocument()
    expect(screen.getByTestId('nav.settings')).toHaveTextContent('设置')
    expect(screen.getByTestId('nav.settings')).toHaveAttribute('aria-selected', 'true')
    for (const key of ['overview', 'library', 'uploads', 'ip-sync', 'sync']) {
      expect(screen.getByTestId(`nav.${key}`)).toHaveAttribute('aria-selected', 'false')
    }
    expect(screen.queryByTestId('nav.crawler')).toBeNull()
    expect(screen.getByTestId('settings.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('settings.topbar-meta')).toBeInTheDocument()
  })
})

describe('TC-SET-06 设置页三组结构与控件', () => {
  it('TC-SET-06 三组固定渲染、无全局保存按钮、不出现其余五组', async () => {
    stubApi({ deepseek: () => jsonResponse(DS_ON) })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.group-root')).toBeInTheDocument()
    expect(screen.getByTestId('settings.group-token')).toBeInTheDocument()
    expect(screen.getByTestId('settings.group-deepseek')).toBeInTheDocument()
    expect(screen.getByText('资源目录', { selector: 'h2' })).toBeInTheDocument()
    expect(screen.getByText('抓取与字幕', { selector: 'h2' })).toBeInTheDocument()
    expect(screen.getByText('DeepSeek', { selector: 'h2' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /保存全部|全部保存/ })).toBeNull()
    for (const title of ['网络与端口', '同步策略', '通知', '账号与安全', '关于', '导出诊断']) {
      expect(screen.queryByText(title)).toBeNull()
    }
  })

  it('TC-SET-06 DeepSeek 四行控件齐备，API Key 为密码型且占位「已配置，留空保持不变」', async () => {
    stubApi({ deepseek: () => jsonResponse(DS_ON) })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.deepseek.status')).toHaveTextContent('已配置')
    const key = screen.getByTestId('settings.deepseek.key')
    expect(key).toHaveAttribute('type', 'password')
    expect(key).toHaveAttribute('placeholder', '已配置，留空保持不变')
    expect(screen.getByTestId('settings.deepseek.model')).toHaveValue('deepseek-flash')
    expect(screen.getByTestId('settings.deepseek.baseUrl')).toHaveValue('https://api.deepseek.com')
    expect(screen.getByTestId('settings.deepseek.test')).toHaveTextContent('测试连通')
    expect(screen.getAllByRole('button', { name: '恢复默认' })).toHaveLength(2)
    expect(screen.getByTestId('settings.token.input')).toHaveAttribute('type', 'password')
  })
})

describe('TC-SET-07 设置页受守卫约束', () => {
  it('TC-SET-07 无 token 时不发业务请求，守卫仍导向引导与登录', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}))
    vi.stubGlobal('fetch', fetchMock)
    localStorage.clear()
    renderWithShell()
    await settle()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByTestId('page.settings')).toBeInTheDocument()
    expect(decideGuard({ path: '/settings', completed: false, hasToken: true, stateFailed: false })).toBe('/onboarding')
    expect(decideGuard({ path: '/settings', completed: true, hasToken: false, stateFailed: false })).toBe('/login')
  })
})

describe('TC-SET-02 资源目录展示与更改', () => {
  it('TC-SET-02 显示 GET /api/config 的当前目录，空值显示「未选择目录」', async () => {
    stubApi()
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.root')).toHaveTextContent(DEFAULT_ROOT)

    stubApi({ config: () => jsonResponse({ resourceRoot: '', settings: { resourcePath: '' } }) })
    renderPageOnly()
    await settle()
    expect(screen.getAllByTestId('settings.root')[1]).toHaveTextContent('未选择目录')
  })

  it('TC-SET-02 confirm → pickFolder → pause-all → POST resource-root → 重拉 config', async () => {
    const order: string[] = []
    let current = DEFAULT_ROOT
    const picked = 'D:/NewMedia'
    const apiStub = stubApi({
      order,
      config: () =>
        jsonResponse({
          resourceRoot: current,
          settings: { resourcePath: current },
          configVersion: 1,
          updatedAt: 0,
        }),
      resourceRoot: (body) => {
        current = String(body.path ?? '')
        return jsonResponse({ ok: true, resourceRoot: current })
      },
    })
    const pickFolder = vi.fn(async () => {
      order.push('pickFolder')
      return picked
    })
    vi.stubGlobal('keeper', { file: { pickFolder }, shell: { openPath: vi.fn(async () => true) } })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.root')).toHaveTextContent(DEFAULT_ROOT)
    const user = userEvent.setup()

    await user.click(screen.getByTestId('settings.root.change'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    order.push('confirm-dialog')
    expect(pickFolder).not.toHaveBeenCalled()
    expect(confirmBox()).toHaveTextContent('暂停抓取')
    expect(confirmBox()).toHaveTextContent('停止监听')
    expect(confirmBox()).toHaveTextContent('不迁移')
    expect(confirmBox()).toHaveTextContent('不删除')
    await user.click(confirmButton('暂停并更改'))

    await waitFor(() => expect(screen.getByTestId('settings.root')).toHaveTextContent(picked))
    expect(pickFolder).toHaveBeenCalledTimes(1)
    expect(apiStub.callsTo('POST', '/api/crawler/jobs/pause-all')).toHaveLength(1)
    const posts = apiStub.callsTo('POST', '/api/config/resource-root')
    expect(posts).toHaveLength(1)
    expect(posts[0].body).toEqual({ path: picked })
    expect(apiStub.callsTo('GET', '/api/config')).toHaveLength(2)

    const iConfirm = order.indexOf('confirm-dialog')
    const iPick = order.indexOf('pickFolder')
    const iPause = order.indexOf('POST /api/crawler/jobs/pause-all')
    const iRoot = order.indexOf('POST /api/config/resource-root')
    expect(iConfirm).toBeGreaterThanOrEqual(0)
    expect(iPick).toBeGreaterThan(iConfirm)
    expect(iPause).toBeGreaterThan(iPick)
    expect(iRoot).toBeGreaterThan(iPause)
    expect(screen.getByTestId('settings.root.error')).toBeEmptyDOMElement()
  })

  it('TC-SET-02 点「打开」调用 shell.openPath 传入当前目录', async () => {
    stubApi()
    const openPath = vi.fn(async () => true)
    vi.stubGlobal('keeper', { shell: { openPath } })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.root.open'))
    await waitFor(() => expect(openPath).toHaveBeenCalledWith(DEFAULT_ROOT))
  })

  it('TC-SET-02 切换成功后重新读取的 config 带 rootSwitchError 时行内提示且保留新根', async () => {
    let current = DEFAULT_ROOT
    let switched = false
    stubApi({
      config: () =>
        switched
          ? jsonResponse({
              resourceRoot: current,
              settings: { resourcePath: current },
              rootSwitchError: 'scan 阶段失败：EACCES',
            })
          : jsonResponse({ resourceRoot: current, settings: { resourcePath: current } }),
      resourceRoot: (body) => {
        current = String(body.path ?? '')
        switched = true
        return jsonResponse({ ok: true, resourceRoot: current })
      },
    })
    vi.stubGlobal('keeper', { file: { pickFolder: vi.fn(async () => 'D:/Locked') } })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.root.change'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    await user.click(confirmButton('暂停并更改'))
    await waitFor(() => expect(screen.getByTestId('settings.root')).toHaveTextContent('D:/Locked'))
    await waitFor(() => expect(screen.getByTestId('settings.root.switch-error')).toHaveTextContent('EACCES'))
    expect(screen.getByTestId('settings.root')).toHaveTextContent('D:/Locked')
    expect(screen.getByTestId('settings.root.error')).toBeEmptyDOMElement()
  })
})

describe('TC-SET-08 / TC-SET-10 / TC-SET-11 目录切换边界', () => {
  it('TC-SET-08 pause-all 返回失败仍继续 POST resource-root（失败忽略）', async () => {
    let current = DEFAULT_ROOT
    const order: string[] = []
    const apiStub = stubApi({
      order,
      pauseAll: () => jsonResponse({ error: 'E_SIDECAR_DOWN', message: '抓取服务未启动' }, 503),
      config: () => jsonResponse({ resourceRoot: current, settings: { resourcePath: current } }),
      resourceRoot: (body) => {
        current = String(body.path ?? '')
        return jsonResponse({ ok: true, resourceRoot: current })
      },
    })
    vi.stubGlobal('keeper', { file: { pickFolder: vi.fn(async () => 'D:/Next') } })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.root.change'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    await user.click(confirmButton('暂停并更改'))
    await waitFor(() => expect(screen.getByTestId('settings.root')).toHaveTextContent('D:/Next'))
    expect(apiStub.callsTo('POST', '/api/crawler/jobs/pause-all')).toHaveLength(1)
    expect(apiStub.callsTo('POST', '/api/config/resource-root')).toHaveLength(1)
    expect(order.indexOf('POST /api/crawler/jobs/pause-all')).toBeLessThan(
      order.indexOf('POST /api/config/resource-root'),
    )
  })

  it('TC-SET-10 confirm 写明四项要点，取消则零副作用', async () => {
    const apiStub = stubApi()
    const pickFolder = vi.fn(async () => 'D:/NewMedia')
    vi.stubGlobal('keeper', { file: { pickFolder } })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.root.change'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    const message = within(confirmBox()).getByText(/更改目录会先暂停抓取/)
    expect(message).toHaveTextContent('暂停抓取')
    expect(message).toHaveTextContent('停止监听')
    expect(message).toHaveTextContent('不迁移')
    expect(message).toHaveTextContent('不删除')
    await user.click(confirmButton('取消'))
    await waitFor(() => expect(confirmBox()).not.toBeVisible())
    await settle()
    expect(pickFolder).not.toHaveBeenCalled()
    expect(apiStub.callsTo('POST', '/api/crawler/jobs/pause-all')).toHaveLength(0)
    expect(apiStub.callsTo('POST', '/api/config/resource-root')).toHaveLength(0)
    expect(screen.getByTestId('settings.root')).toHaveTextContent(DEFAULT_ROOT)
  })

  it('TC-SET-11 选择器返回 null（取消选目录）不提交、不暂停、不报错', async () => {
    const apiStub = stubApi()
    const pickFolder = vi.fn(async () => null)
    vi.stubGlobal('keeper', { file: { pickFolder } })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.root.change'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    await user.click(confirmButton('暂停并更改'))
    await settle()
    expect(pickFolder).toHaveBeenCalledTimes(1)
    expect(apiStub.callsTo('POST', '/api/crawler/jobs/pause-all')).toHaveLength(0)
    expect(apiStub.callsTo('POST', '/api/config/resource-root')).toHaveLength(0)
    expect(screen.getByTestId('settings.root')).toHaveTextContent(DEFAULT_ROOT)
    expect(screen.getByTestId('settings.root.error')).toBeEmptyDOMElement()
  })
})

describe('TC-SET-09 校验失败保留原目录并展示原因', () => {
  it.each<[number, string, string]>([
    [400, 'E_PATH_NOT_ALLOWED', '不能直接选磁盘根目录'],
    [403, 'E_READONLY', '目录不可写'],
    [404, 'E_PATH_NOT_FOUND', '目录不存在'],
    [409, 'E_NO_RESOURCE', '资源目录未配置'],
    [507, 'E_SPACE', '磁盘空间不足'],
  ])('TC-SET-09 %i 保留原目录并显示服务端原因', async (status, code, message) => {
    const apiStub = stubApi({
      resourceRoot: () => jsonResponse({ error: code, message }, status),
    })
    vi.stubGlobal('keeper', { file: { pickFolder: vi.fn(async () => 'C:/') } })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.root.change'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    await user.click(confirmButton('暂停并更改'))
    await waitFor(() => expect(screen.getByTestId('settings.root.error')).toHaveTextContent(message))
    expect(screen.getByTestId('settings.root')).toHaveTextContent(DEFAULT_ROOT)
    expect(screen.getByTestId('settings.root')).not.toHaveTextContent('未选择目录')
    expect(apiStub.callsTo('GET', '/api/config')).toHaveLength(1)
  })
})

describe('TC-SET-03 字幕 token', () => {
  it('TC-SET-03 未配置时显示「未配置」+「设置」，保存走 POST 并清空输入、不回显明文', async () => {
    let configured = false
    const apiStub = stubApi({
      secretsStatus: () => jsonResponse({ provider: 'assrt', configured }),
      tokenPost: () => {
        configured = true
        return jsonResponse({ ok: true, provider: 'assrt' })
      },
    })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.token.status')).toHaveTextContent('未配置')
    expect(screen.getByTestId('settings.token.save')).toHaveTextContent('设置')
    expect(screen.queryByTestId('settings.token.clear')).toBeNull()
    const input = screen.getByTestId('settings.token.input')
    expect(input).toHaveAttribute('type', 'password')
    const user = userEvent.setup()
    await user.type(input, 'assrt_test_1234567890')
    await user.click(screen.getByTestId('settings.token.save'))
    await waitFor(() => expect(screen.getByTestId('settings.token.status')).toHaveTextContent('已配置'))
    const posts = apiStub.callsTo('POST', '/api/crawler/subtitle-token')
    expect(posts).toHaveLength(1)
    expect(posts[0].body).toEqual({ token: 'assrt_test_1234567890' })
    expect(screen.getByTestId('settings.token.input')).toHaveValue('')
    expect(document.body.textContent ?? '').not.toContain('assrt_test_1234567890')
    expect(apiStub.callsTo('GET', '/api/crawler/secrets-status')).toHaveLength(2)
  })

  it('TC-SET-03 已配置时显示「已配置」+「替换」+「清除」，替换走 POST', async () => {
    let configured = true
    const apiStub = stubApi({
      secretsStatus: () => jsonResponse({ provider: 'assrt', configured }),
      tokenPost: () => {
        configured = true
        return jsonResponse({ ok: true, provider: 'assrt' })
      },
    })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.token.status')).toHaveTextContent('已配置')
    expect(screen.getByTestId('settings.token.save')).toHaveTextContent('替换')
    expect(screen.getByTestId('settings.token.clear')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.type(screen.getByTestId('settings.token.input'), 'assrt_new_token')
    await user.click(screen.getByTestId('settings.token.save'))
    await waitFor(() => expect(apiStub.callsTo('POST', '/api/crawler/subtitle-token')).toHaveLength(1))
    expect(apiStub.callsTo('POST', '/api/crawler/subtitle-token')[0].body).toEqual({ token: 'assrt_new_token' })
    expect(screen.getByTestId('settings.token.input')).toHaveValue('')
    await waitFor(() => expect(apiStub.callsTo('GET', '/api/crawler/secrets-status')).toHaveLength(2))
    expect(document.body.textContent ?? '').not.toContain('assrt_new_token')
  })

  it('TC-SET-03 清除先 confirm，取消不请求；确认后走 DELETE 并刷新为未配置', async () => {
    let configured = true
    const apiStub = stubApi({
      secretsStatus: () => jsonResponse({ provider: 'assrt', configured }),
      tokenDelete: () => {
        configured = false
        return jsonResponse({ ok: true, provider: 'assrt' })
      },
    })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.token.status')).toHaveTextContent('已配置')
    const user = userEvent.setup()

    await user.click(screen.getByTestId('settings.token.clear'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    expect(confirmBox()).toHaveTextContent('清除后字幕功能整体禁用')
    await user.click(confirmButton('取消'))
    await waitFor(() => expect(confirmBox()).not.toBeVisible())
    await settle()
    expect(apiStub.callsTo('DELETE', '/api/crawler/subtitle-token')).toHaveLength(0)
    expect(screen.getByTestId('settings.token.status')).toHaveTextContent('已配置')

    await user.click(screen.getByTestId('settings.token.clear'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    await user.click(confirmButton('清除'))
    await waitFor(() => expect(screen.getByTestId('settings.token.status')).toHaveTextContent('未配置'))
    expect(apiStub.callsTo('DELETE', '/api/crawler/subtitle-token')).toHaveLength(1)
    expect(apiStub.callsTo('GET', '/api/crawler/secrets-status')).toHaveLength(2)
    expect(screen.queryByTestId('settings.token.clear')).toBeNull()
  })
})

describe('TC-SET-15 字幕 token 状态读取失败与刷新', () => {
  it('TC-SET-15 secrets-status 返回 500 时不崩溃、按未配置并给行内提示，console.error 为 0', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      stubApi({ secretsStatus: () => jsonResponse({ error: 'E_INTERNAL' }, 500) })
      renderPageOnly()
      await settle()
      expect(screen.getByTestId('settings.token.status')).toHaveTextContent('未配置')
      expect(screen.getByTestId('settings.token.error')).toHaveTextContent('读取失败')
      expect(screen.queryByTestId('settings.token.clear')).toBeNull()
      expect(errSpy).not.toHaveBeenCalled()
    } finally {
      errSpy.mockRestore()
    }
  })

  it('TC-SET-15 secrets-status 请求拒绝时不崩溃、按未配置并给行内提示', async () => {
    stubApi({
      secretsStatus: () => {
        throw new Error('offline')
      },
    })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.token.status')).toHaveTextContent('未配置')
    expect(screen.getByTestId('settings.token.error')).toHaveTextContent('读取失败')
  })

  it('TC-SET-15 两次进入页面各拉一次状态，不缓存脏状态', async () => {
    const apiStub = stubApi()
    const first = renderPageOnly()
    await settle()
    expect(apiStub.callsTo('GET', '/api/crawler/secrets-status')).toHaveLength(1)
    first.unmount()
    renderPageOnly()
    await settle()
    expect(apiStub.callsTo('GET', '/api/crawler/secrets-status')).toHaveLength(2)
  })
})

describe('TC-SET-06 DeepSeek 保存 / 清除 / 恢复默认', () => {
  it('TC-SET-06 保存 API Key 走 PUT，保存后清空输入且不回显明文', async () => {
    const apiStub = stubApi({
      deepseek: () => jsonResponse(DS_OFF),
      deepseekPut: (body) =>
        jsonResponse({
          ...DS_ON,
          model: typeof body.model === 'string' ? body.model : DS_ON.model,
          baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : DS_ON.baseUrl,
        }),
    })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.deepseek.key')).toHaveAttribute('placeholder', '输入 DeepSeek API Key')
    const user = userEvent.setup()
    await user.type(screen.getByTestId('settings.deepseek.key'), 'sk-secret-1234567890')
    await user.click(screen.getByTestId('settings.deepseek.key.save'))
    await waitFor(() => expect(screen.getByTestId('settings.deepseek.status')).toHaveTextContent('已配置'))
    const puts = apiStub.callsTo('PUT', '/api/settings/deepseek')
    expect(puts).toHaveLength(1)
    expect(puts[0].body).toEqual({ apiKey: 'sk-secret-1234567890' })
    expect(screen.getByTestId('settings.deepseek.key')).toHaveValue('')
    expect(screen.getByTestId('settings.deepseek.key')).toHaveAttribute('placeholder', '已配置，留空保持不变')
    expect(document.body.textContent ?? '').not.toContain('sk-secret-1234567890')
  })

  it('TC-SET-06 已配置时留空点保存不改 Key，不发 PUT', async () => {
    const apiStub = stubApi({ deepseek: () => jsonResponse(DS_ON) })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.deepseek.key')).toHaveAttribute('placeholder', '已配置，留空保持不变')
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.deepseek.key.save'))
    await settle()
    expect(apiStub.callsTo('PUT', '/api/settings/deepseek')).toHaveLength(0)
    expect(screen.getByTestId('settings.deepseek.status')).toHaveTextContent('已配置')
  })

  it('TC-SET-06 保存 Model 走 PUT 并回填服务端值', async () => {
    const apiStub = stubApi({
      deepseek: () => jsonResponse(DS_ON),
      deepseekPut: (body) => jsonResponse({ ...DS_ON, model: String(body.model ?? '') }),
    })
    renderPageOnly()
    await settle()
    const modelInput = screen.getByTestId('settings.deepseek.model')
    expect(modelInput).toHaveValue('deepseek-flash')
    const user = userEvent.setup()
    await user.clear(modelInput)
    await user.type(modelInput, 'deepseek-chat')
    await user.click(screen.getByTestId('settings.deepseek.model.save'))
    await waitFor(() => expect(apiStub.callsTo('PUT', '/api/settings/deepseek')).toHaveLength(1))
    expect(apiStub.callsTo('PUT', '/api/settings/deepseek')[0].body).toEqual({ model: 'deepseek-chat' })
    await waitFor(() => expect(screen.getByTestId('settings.deepseek.model')).toHaveValue('deepseek-chat'))
  })

  it('TC-SET-06 保存 Base URL 走 PUT，服务端规范化后回填', async () => {
    const apiStub = stubApi({
      deepseek: () => jsonResponse(DS_ON),
      deepseekPut: (body) =>
        jsonResponse({ ...DS_ON, baseUrl: String(body.baseUrl ?? '').replace(/\/+$/, '') }),
    })
    renderPageOnly()
    await settle()
    const baseUrlInput = screen.getByTestId('settings.deepseek.baseUrl')
    const user = userEvent.setup()
    await user.clear(baseUrlInput)
    await user.type(baseUrlInput, 'https://api.deepseek.com/')
    await user.click(screen.getByTestId('settings.deepseek.baseUrl.save'))
    await waitFor(() => expect(apiStub.callsTo('PUT', '/api/settings/deepseek')).toHaveLength(1))
    expect(apiStub.callsTo('PUT', '/api/settings/deepseek')[0].body).toEqual({
      baseUrl: 'https://api.deepseek.com/',
    })
    await waitFor(() => expect(screen.getByTestId('settings.deepseek.baseUrl')).toHaveValue('https://api.deepseek.com'))
  })

  it('TC-SET-06 保存失败回滚输入值并展示服务端原因', async () => {
    const apiStub = stubApi({
      deepseek: () => jsonResponse(DS_ON),
      deepseekPut: () => jsonResponse({ error: 'bad_request', message: 'baseUrl 只接受 http 或 https' }, 400),
    })
    renderPageOnly()
    await settle()
    const baseUrlInput = screen.getByTestId('settings.deepseek.baseUrl')
    const user = userEvent.setup()
    await user.clear(baseUrlInput)
    await user.type(baseUrlInput, 'ftp://x')
    await user.click(screen.getByTestId('settings.deepseek.baseUrl.save'))
    await waitFor(() =>
      expect(screen.getByTestId('settings.deepseek.error')).toHaveTextContent('baseUrl 只接受 http 或 https'),
    )
    expect(screen.getByTestId('settings.deepseek.baseUrl')).toHaveValue('https://api.deepseek.com')
    expect(apiStub.callsTo('PUT', '/api/settings/deepseek')).toHaveLength(1)
  })

  it('TC-SET-06 清除 API Key 需 confirm：取消不请求，确认后走 DELETE 且保留 Model / Base URL', async () => {
    let cleared = false
    const apiStub = stubApi({
      deepseek: () => jsonResponse(cleared ? DS_OFF : DS_ON),
      deepseekClear: () => {
        cleared = true
        return jsonResponse(DS_OFF)
      },
    })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.deepseek.status')).toHaveTextContent('已配置')
    const user = userEvent.setup()

    await user.click(screen.getByTestId('settings.deepseek.key.clear'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    await user.click(confirmButton('取消'))
    await waitFor(() => expect(confirmBox()).not.toBeVisible())
    await settle()
    expect(apiStub.callsTo('DELETE', '/api/settings/deepseek/key')).toHaveLength(0)
    expect(screen.getByTestId('settings.deepseek.status')).toHaveTextContent('已配置')

    await user.click(screen.getByTestId('settings.deepseek.key.clear'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    await user.click(confirmButton('清除'))
    await waitFor(() => expect(screen.getByTestId('settings.deepseek.status')).toHaveTextContent('未配置'))
    expect(apiStub.callsTo('DELETE', '/api/settings/deepseek/key')).toHaveLength(1)
    expect(screen.getByTestId('settings.deepseek.key')).toHaveAttribute('placeholder', '输入 DeepSeek API Key')
    expect(screen.getByTestId('settings.deepseek.model')).toHaveValue('deepseek-flash')
    expect(screen.getByTestId('settings.deepseek.baseUrl')).toHaveValue('https://api.deepseek.com')
    expect(screen.queryByTestId('settings.deepseek.key.clear')).toBeNull()
  })

  it('TC-SET-06 Model / Base URL 的「恢复默认」需 confirm，确认后 PUT 默认值', async () => {
    let model = 'deepseek-chat'
    let baseUrl = 'https://proxy.example.com'
    const apiStub = stubApi({
      deepseek: () => jsonResponse({ ...DS_ON, model, baseUrl }),
      deepseekPut: (body) => {
        if (typeof body.model === 'string') model = body.model
        if (typeof body.baseUrl === 'string') baseUrl = body.baseUrl
        return jsonResponse({ ...DS_ON, model, baseUrl })
      },
    })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.deepseek.model')).toHaveValue('deepseek-chat')
    const user = userEvent.setup()

    await user.click(screen.getByTestId('settings.deepseek.model.reset'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    expect(confirmBox()).toHaveTextContent('deepseek-flash')
    await user.click(confirmButton('恢复默认'))
    await waitFor(() => expect(screen.getByTestId('settings.deepseek.model')).toHaveValue('deepseek-flash'))
    expect(apiStub.callsTo('PUT', '/api/settings/deepseek')[0].body).toEqual({ model: 'deepseek-flash' })

    await user.click(screen.getByTestId('settings.deepseek.baseUrl.reset'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    expect(confirmBox()).toHaveTextContent('https://api.deepseek.com')
    await user.click(confirmButton('恢复默认'))
    await waitFor(() =>
      expect(screen.getByTestId('settings.deepseek.baseUrl')).toHaveValue('https://api.deepseek.com'),
    )
    const puts = apiStub.callsTo('PUT', '/api/settings/deepseek')
    expect(puts).toHaveLength(2)
    expect(puts[1].body).toEqual({ baseUrl: 'https://api.deepseek.com' })
  })

  it('TC-SET-06 persisted=false 时行内提示只在本次会话有效', async () => {
    stubApi({ deepseek: () => jsonResponse({ ...DS_ON, persisted: false }) })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.deepseek.persisted')).toHaveTextContent('persisted: false')
  })
})

describe('TC-SET-06 DeepSeek 测试连通结果展示', () => {
  it('TC-SET-06 测试连通成功展示耗时', async () => {
    const apiStub = stubApi({
      deepseek: () => jsonResponse(DS_ON),
      deepseekTest: () => jsonResponse({ ok: true, latencyMs: 123 }),
    })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.deepseek.test'))
    await waitFor(() => expect(screen.getByTestId('settings.deepseek.test-result')).toHaveTextContent('123 ms'))
    expect(apiStub.callsTo('POST', '/api/settings/deepseek/test')).toHaveLength(1)
  })

  it.each<[string, number | undefined, string]>([
    ['unauthorized', 401, '认证失败（unauthorized）'],
    ['http', 500, 'http 500'],
    ['timeout', undefined, 'timeout'],
    ['network', undefined, 'network'],
  ])('TC-SET-06 测试连通失败按 %s 分类提示', async (kind, status, expected) => {
    stubApi({
      deepseek: () => jsonResponse(DS_ON),
      deepseekTest: () => jsonResponse({ ok: false, kind, status, message: 'detail' }),
    })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.deepseek.test'))
    await waitFor(() => expect(screen.getByTestId('settings.deepseek.test-result')).toHaveTextContent(expected))
  })

  it('TC-SET-06 无 Key 时测试连通显示 not_configured 原因', async () => {
    stubApi({
      deepseek: () => jsonResponse(DS_OFF),
      deepseekTest: () => jsonResponse({ error: 'not_configured', message: '尚未配置 DeepSeek API Key' }, 400),
    })
    renderPageOnly()
    await settle()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings.deepseek.test'))
    await waitFor(() => expect(screen.getByTestId('settings.deepseek.test-result')).toHaveTextContent('not_configured'))
    expect(screen.getByTestId('settings.deepseek.test-result')).toHaveTextContent('尚未配置 DeepSeek API Key')
  })
})

describe('TC-COVER-UI 封面设置', () => {
  it('TC-COVER-UI 酷狗封面兜底默认关闭；打开后 PUT /api/config 保存并生效', async () => {
    const apiStub = stubApi({
      configPut: (body) =>
        jsonResponse({
          settings: { resourcePath: DEFAULT_ROOT, kugouCoverFallback: body.kugouCoverFallback === true },
          configVersion: 2,
        }),
    })
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.group-cover')).toBeInTheDocument()
    const sw = screen.getByTestId('settings.cover.kugou')
    expect(sw).toHaveAttribute('aria-checked', 'false')
    const user = userEvent.setup()
    await user.click(sw)
    await waitFor(() =>
      expect(apiStub.callsTo('PUT', '/api/config').some((c) => c.body.kugouCoverFallback === true)).toBe(true),
    )
    await waitFor(() => expect(screen.getByTestId('settings.cover.kugou')).toHaveAttribute('aria-checked', 'true'))
  })

  it('TC-COVER-UI TMDB 读访问令牌：保存走 PUT，不回显明文，状态切为已配置', async () => {
    const apiStub = stubApi()
    renderPageOnly()
    await settle()
    expect(screen.getByTestId('settings.tmdb.status')).toHaveTextContent('未配置')
    const user = userEvent.setup()
    await user.type(screen.getByTestId('settings.tmdb.input'), 'tmdb-read-token-abc')
    await user.click(screen.getByTestId('settings.tmdb.save'))
    await waitFor(() =>
      expect(apiStub.callsTo('PUT', '/api/settings/tmdb').some((c) => c.body.token === 'tmdb-read-token-abc')).toBe(true),
    )
    await waitFor(() => expect(screen.getByTestId('settings.tmdb.status')).toHaveTextContent('已配置'))
    expect(screen.getByTestId('settings.tmdb.input')).toHaveValue('')
    expect(document.body.textContent).not.toContain('tmdb-read-token-abc')
  })
})
