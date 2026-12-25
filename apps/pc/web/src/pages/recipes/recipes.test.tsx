import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Recipes from './index'

// jsdom 对 getComputedStyle 的伪元素参数只报 not implemented（antd Table 量滚动条宽会触发），忽略第二参即可
const rawGetComputedStyle = window.getComputedStyle.bind(window)
window.getComputedStyle = ((elt: Element, pseudoElt?: string | null) =>
  pseudoElt ? rawGetComputedStyle(elt) : rawGetComputedStyle(elt, pseudoElt)) as typeof window.getComputedStyle

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

const ITEM = {
  id: 'r1',
  name: '站点A',
  engine: 'http',
  form: 'v1',
  enabled: true,
  match: 'film',
  version: 2,
  updatedAt: 1700000000000,
}

const DETAIL = {
  id: 'r1',
  name: '站点A',
  engine: 'http',
  form: 'v1',
  enabled: true,
  match: 'film',
  version: 2,
  yaml: 'id: r1\nname: 站点A\nengine: http\nmatch: film\nlist:\n  url: https://a/{page}\nfields:\n  title: h1',
}

const VALIDATE_OK = {
  ok: true,
  itemCount: 1,
  samples: [{ title: '条目一', year: 2020 }],
  recipeErrors: [],
  fieldErrors: [],
  selectorErrors: [],
  draftId: 'd1',
}

const TRIAL_OK = {
  ...VALIDATE_OK,
  fields: {
    directors: { count: 1, sample: ['张三'] },
    cast: { value: '李四' },
  },
}

interface StubOptions {
  items?: unknown[]
  detail?: () => Response | Promise<Response>
  validate?: (body: Record<string, unknown>) => Response
  save?: (method: string, body: Record<string, unknown>, url: string) => Response
  list?: () => Response
}

function stubApi(options: StubOptions = {}) {
  const methods: string[] = []
  const bodies: Array<{ method: string; url: string; body: Record<string, unknown> }> = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input).replace('http://127.0.0.1:7311', '')
    const method = init?.method ?? 'GET'
    methods.push(`${method} ${url}`)
    const parsed =
      typeof init?.body === 'string' && init.body !== '' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    bodies.push({ method, url, body: parsed })

    if (url.includes('/api/crawler/validate')) {
      return options.validate ? options.validate(parsed) : jsonResponse(VALIDATE_OK)
    }
    if (method === 'POST' && url.endsWith('/api/crawler/sources')) {
      return options.save ? options.save(method, parsed, url) : jsonResponse({ id: 'r1-copy', version: 1 })
    }
    if (method === 'PUT' && url.includes('/api/crawler/sources/')) {
      return options.save ? options.save(method, parsed, url) : jsonResponse({ id: 'r1', version: 3 })
    }
    if (method === 'DELETE' && url.includes('/api/crawler/sources/')) {
      return options.save ? options.save(method, parsed, url) : jsonResponse({ deleted: true })
    }
    if (url.includes('/api/crawler/sources/r1')) {
      if (options.detail) return options.detail()
      return jsonResponse(DETAIL)
    }
    if (url.includes('/api/crawler/sources')) {
      if (options.list) return options.list()
      return jsonResponse({ items: options.items ?? [ITEM] })
    }
    return jsonResponse({ ok: true })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, methods, bodies }
}

function renderRecipes(entry = '/recipes') {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/recipes" element={<Recipes />} />
        </Routes>
      </MemoryRouter>
    </AntdApp>,
  )
}

const confirmBox = () => screen.getByTestId('recipes.confirm')
const confirmButton = (name: string) => within(confirmBox()).getByRole('button', { name })

beforeEach(() => {
  localStorage.setItem('keeper.token', 't0ken')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('TC-032 配方编辑先拉详情，复制走 POST 且 id 可改', () => {
  it('编辑：先 GET /api/crawler/sources/r1 再填值，id 禁用，保存走 PUT', async () => {
    let resolveDetail: (res: Response) => void = () => {}
    const detailPromise = new Promise<Response>((resolve) => {
      resolveDetail = resolve
    })
    const { methods, bodies } = stubApi({ detail: () => detailPromise })
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.edit.r1'))
    await waitFor(() => expect(methods.filter((m) => m === 'GET /api/crawler/sources/r1')).toHaveLength(1))
    // 详情未回之前不填值、抽屉不开
    expect(screen.getByTestId('recipes.name')).toHaveValue('')
    expect(screen.getByTestId('recipes.drawer')).not.toBeVisible()

    resolveDetail(jsonResponse(DETAIL))
    await waitFor(() => expect(screen.getByTestId('recipes.name')).toHaveValue('站点A'))
    expect(screen.getByTestId('recipes.drawer')).toBeVisible()
    expect(screen.getByTestId('recipes.id')).toHaveValue('r1')
    expect(screen.getByTestId('recipes.id')).toBeDisabled()
    expect(screen.getByTestId('recipes.yaml')).toHaveValue(DETAIL.yaml)
    await waitFor(() => expect(screen.getByTestId('recipes.save')).toBeEnabled())

    await user.click(screen.getByTestId('recipes.save'))
    await waitFor(() => expect(methods.filter((m) => m === 'PUT /api/crawler/sources/r1')).toHaveLength(1))
    expect(methods.filter((m) => m.startsWith('POST '))).toHaveLength(0)
    const put = bodies.find((call) => call.method === 'PUT')
    expect(put?.body.baseVersion).toBe(2)
    expect(String(put?.body.yaml)).toContain('id: r1')
    await waitFor(() => expect(screen.getByTestId('recipes.drawer')).not.toBeVisible())
  })

  it('复制 = create：标题「新建」、id=r1-copy 可改、保存走 POST', async () => {
    const { methods, bodies } = stubApi()
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.copy.r1'))
    await waitFor(() => expect(methods.filter((m) => m === 'GET /api/crawler/sources/r1')).toHaveLength(1))
    await waitFor(() => expect(screen.getByTestId('recipes.id')).toHaveValue('r1-copy'))
    expect(screen.getByTestId('recipes.drawer')).toBeVisible()
    expect(within(screen.getByTestId('recipes.drawer')).getByRole('heading', { name: '新建' })).toBeInTheDocument()
    expect(screen.getByTestId('recipes.id')).not.toBeDisabled()
    expect(screen.getByTestId('recipes.name')).toHaveValue('站点A（副本）')
    expect((screen.getByTestId('recipes.yaml') as HTMLTextAreaElement).value).toContain('id: r1-copy')
    await waitFor(() => expect(screen.getByTestId('recipes.save')).toBeEnabled())

    await user.click(screen.getByTestId('recipes.save'))
    await waitFor(() => expect(methods.filter((m) => m === 'POST /api/crawler/sources')).toHaveLength(1))
    expect(methods.some((m) => m.startsWith('PUT '))).toBe(false)
    const post = bodies.find((call) => call.method === 'POST')
    expect(String(post?.body.yaml)).toContain('id: r1-copy')
  })
})

describe('TC-033 未保存关闭先确认', () => {
  it('× / Esc / 取消三条关闭路径都出现确认框；取消保留、确定丢弃且不发保存', async () => {
    const { methods } = stubApi()
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.edit.r1'))
    await waitFor(() => expect(screen.getByTestId('recipes.name')).toHaveValue('站点A'))
    await user.type(screen.getByTestId('recipes.name'), 'X')
    expect(screen.getByTestId('recipes.name')).toHaveValue('站点AX')
    expect(confirmBox()).not.toBeVisible()

    // 路径 1：右上关闭按钮
    await user.click(screen.getByTestId('recipes.close'))
    expect(confirmBox()).toBeVisible()
    expect(within(confirmBox()).getByText('有未保存的修改')).toBeInTheDocument()
    await user.click(confirmButton('取消'))
    expect(confirmBox()).not.toBeVisible()
    expect(screen.getByTestId('recipes.drawer')).toBeVisible()
    expect(screen.getByTestId('recipes.name')).toHaveValue('站点AX')

    // 路径 2：Esc
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(confirmBox()).toBeVisible())
    expect(within(confirmBox()).getByText('有未保存的修改')).toBeInTheDocument()
    await user.click(confirmButton('取消'))
    expect(confirmBox()).not.toBeVisible()
    expect(screen.getByTestId('recipes.drawer')).toBeVisible()
    expect(screen.getByTestId('recipes.name')).toHaveValue('站点AX')

    // 路径 3：取消按钮
    await user.click(screen.getByTestId('recipes.cancel'))
    expect(confirmBox()).toBeVisible()
    expect(within(confirmBox()).getByText('有未保存的修改')).toBeInTheDocument()
    await user.click(confirmButton('确定'))
    await waitFor(() => expect(screen.getByTestId('recipes.drawer')).not.toBeVisible())
    expect(confirmBox()).not.toBeVisible()
    expect(methods.filter((m) => m.startsWith('POST ') || m.startsWith('PUT '))).toHaveLength(0)

    // 重新打开后 dirty 复位：值回到详情，不加确认即可关
    await user.click(screen.getByTestId('recipes.edit.r1'))
    await waitFor(() => expect(screen.getByTestId('recipes.name')).toHaveValue('站点A'))
    await user.click(screen.getByTestId('recipes.close'))
    await waitFor(() => expect(screen.getByTestId('recipes.drawer')).not.toBeVisible())
    expect(confirmBox()).not.toBeVisible()
    expect(methods.filter((m) => m.startsWith('POST ') || m.startsWith('PUT '))).toHaveLength(0)
  }, 15_000)

  it('无 dirty 时关闭不弹确认', async () => {
    const { methods } = stubApi()
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.edit.r1'))
    await waitFor(() => expect(screen.getByTestId('recipes.name')).toHaveValue('站点A'))

    await user.click(screen.getByTestId('recipes.close'))
    await waitFor(() => expect(screen.getByTestId('recipes.drawer')).not.toBeVisible())
    expect(confirmBox()).not.toBeVisible()

    await user.click(screen.getByTestId('recipes.edit.r1'))
    await waitFor(() => expect(screen.getByTestId('recipes.name')).toHaveValue('站点A'))
    await user.click(screen.getByTestId('recipes.cancel'))
    await waitFor(() => expect(screen.getByTestId('recipes.drawer')).not.toBeVisible())
    expect(confirmBox()).not.toBeVisible()
    expect(methods.filter((m) => m.startsWith('POST ') || m.startsWith('PUT '))).toHaveLength(0)
  })
})

describe('parity 锚点常驻', () => {
  const LOCAL_ANCHORS = [
    'main',
    'import',
    'new',
    'search',
    'import-hint',
    'table-recipes',
    'pager-recipes',
    'drawer',
    'fields-recipe',
    'gutter',
    'yaml',
    'parse-status',
    'parse-errors',
    'parse-samples',
    'trial',
    'trial-url-hint',
    'trial-url',
    'trial-run',
    'trial-error',
    'fields-panel',
    'fields-body',
    'fields-error',
    'trial-samples',
    'drawer-error',
    'foot-note',
    'save',
    'cancel',
  ]

  it('27 个本页 parity 锚点一次渲染全在 DOM（不打开抽屉），sidebar/topbar-meta 不在本页', async () => {
    stubApi()
    renderRecipes()
    await screen.findByTestId('recipes.edit.r1')
    expect(screen.getByTestId('page.recipes')).toBeInTheDocument()
    for (const oldId of LOCAL_ANCHORS) {
      expect(screen.getByTestId(`recipes.${oldId}`)).toBeInTheDocument()
    }
    for (const extra of ['id', 'name', 'close', 'confirm']) {
      expect(screen.getByTestId(`recipes.${extra}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('recipes.copy.r1')).toBeInTheDocument()
    expect(screen.queryByTestId('recipes.sidebar')).toBeNull()
    expect(screen.queryByTestId('recipes.topbar-meta')).toBeNull()
    expect(screen.getByTestId('recipes.drawer')).not.toBeVisible()
  })
})

describe('失败兜底与试跑', () => {
  it('列表失败给可读提示，详情 404 给可读提示且不开抽屉', async () => {
    stubApi({ list: () => jsonResponse({ message: 'boom' }, 500) })
    const first = renderRecipes()
    await waitFor(() => expect(screen.getByTestId('recipes.import-hint')).toBeVisible())
    expect(screen.getByTestId('recipes.import-hint')).toHaveTextContent('配方清单加载失败：抓取服务可能未启动，恢复后点刷新')
    first.unmount()

    stubApi({ detail: () => jsonResponse({ message: '配方不存在' }, 404) })
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.edit.r1'))
    await waitFor(() => expect(confirmBox()).toBeVisible())
    expect(within(confirmBox()).getByText('原配方不存在或已被删除，请刷新列表。')).toBeInTheDocument()
    expect(screen.getByTestId('recipes.drawer')).not.toBeVisible()
  })

  it('保存失败把后端 message 落到 drawer-error，抽屉不关', async () => {
    const { methods } = stubApi({ save: () => jsonResponse({ message: '同名配方已存在：r1-copy' }, 409) })
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.edit.r1'))
    await waitFor(() => expect(screen.getByTestId('recipes.name')).toHaveValue('站点A'))
    await user.type(screen.getByTestId('recipes.name'), 'X')
    await user.click(screen.getByTestId('recipes.save'))
    await waitFor(() => expect(screen.getByTestId('recipes.drawer-error')).toBeVisible())
    expect(screen.getByTestId('recipes.drawer-error')).toHaveTextContent('同名配方已存在：r1-copy')
    expect(screen.getByTestId('recipes.drawer')).toBeVisible()
    expect(methods.filter((m) => m === 'PUT /api/crawler/sources/r1')).toHaveLength(1)
  })

  it('试跑：空入口给可读错误，成功渲染字段面板与样本', async () => {
    stubApi({ validate: () => jsonResponse(TRIAL_OK) })
    renderRecipes()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('recipes.edit.r1'))
    await waitFor(() => expect(screen.getByTestId('recipes.name')).toHaveValue('站点A'))
    await user.click(within(screen.getByTestId('recipes.trial')).getByText('试跑（最多 5 条样本）'))

    await user.click(screen.getByTestId('recipes.trial-run'))
    expect(screen.getByTestId('recipes.trial-error')).toBeVisible()
    expect(screen.getByTestId('recipes.trial-error')).toHaveTextContent('先填入口地址，再试跑')

    await user.type(screen.getByTestId('recipes.trial-url'), 'https://a/list')
    await user.click(screen.getByTestId('recipes.trial-run'))
    await waitFor(() => expect(screen.getByTestId('recipes.fields-panel')).toBeVisible())
    expect(within(screen.getByTestId('recipes.fields-body')).getByText('导演：1 条（张三）')).toBeInTheDocument()
    expect(within(screen.getByTestId('recipes.fields-body')).getByText('演员：李四')).toBeInTheDocument()
    expect(within(screen.getByTestId('recipes.trial-samples')).getByText('条目一 2020')).toBeInTheDocument()
    expect(screen.getByTestId('recipes.trial-error')).not.toBeVisible()
  })
})

describe('TC-039 深链 ?id=r1 命中打开对应配方抽屉', () => {
  it('先等清单加载再按 id 命中，打开编辑抽屉且标题为配方名，详情 GET 1 次', async () => {
    const { methods } = stubApi()
    renderRecipes('/recipes?id=r1')

    await waitFor(() => expect(screen.getByTestId('recipes.name')).toHaveValue('站点A'))
    expect(screen.getByTestId('recipes.drawer')).toBeVisible()
    expect(within(screen.getByTestId('recipes.drawer')).getByRole('heading', { name: '站点A' })).toBeInTheDocument()
    expect(screen.getByTestId('recipes.id')).toHaveValue('r1')
    expect(screen.getByTestId('recipes.id')).toBeDisabled()
    expect(methods.filter((m) => m === 'GET /api/crawler/sources/r1')).toHaveLength(1)
    // 先 GET 清单再 GET 详情
    expect(methods.indexOf('GET /api/crawler/sources/r1')).toBeGreaterThan(methods.indexOf('GET /api/crawler/sources'))
    expect(screen.getByTestId('recipes.import-hint')).not.toBeVisible()
  })
})

describe('TC-040 非法/空 id 兜底，不打开抽屉且不抛错', () => {
  it('?id=does-not-exist → 不开抽屉，import-hint 可见且匹配 /不存在|已删除|刷新/，console.error 0', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { methods } = stubApi()
    renderRecipes('/recipes?id=does-not-exist')

    await screen.findByTestId('recipes.edit.r1')
    await waitFor(() => expect(screen.getByTestId('recipes.import-hint')).toBeVisible())
    expect(screen.getByTestId('recipes.import-hint')).toHaveTextContent(/不存在|已删除|刷新/)
    expect(screen.getByTestId('recipes.drawer')).not.toBeVisible()
    expect(methods.some((m) => m.startsWith('GET /api/crawler/sources/'))).toBe(false)
    expect(errorSpy).toHaveBeenCalledTimes(0)
  })

  it('空 ?id= 视为无目标（R-24）：不开抽屉、不提示、不请求详情、不抛错，console.error 0', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { methods } = stubApi()
    renderRecipes('/recipes?id=')

    await screen.findByTestId('recipes.edit.r1')
    await waitFor(() => expect(methods.filter((m) => m === 'GET /api/crawler/sources')).toHaveLength(1))
    expect(screen.getByTestId('recipes.drawer')).not.toBeVisible()
    expect(screen.getByTestId('recipes.import-hint')).not.toBeVisible()
    expect(screen.getByTestId('recipes.import-hint').textContent).toBe('')
    expect(screen.queryByText(/不存在|已被删除/)).toBeNull()
    expect(methods.some((m) => m.startsWith('GET /api/crawler/sources/'))).toBe(false)
    expect(errorSpy).toHaveBeenCalledTimes(0)
  })

  it('?id=r1 遇列表失败（500 / 网络拒绝）→ 不开抽屉，保留清单加载失败提示，不出现「不存在或已被删除」，console.error 0', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { methods } = stubApi({ list: () => jsonResponse({ message: 'boom' }, 500) })
    const first = renderRecipes('/recipes?id=r1')

    await waitFor(() => expect(screen.getByTestId('recipes.import-hint')).toBeVisible())
    expect(screen.getByTestId('recipes.import-hint')).toHaveTextContent('配方清单加载失败：抓取服务可能未启动，恢复后点刷新')
    expect(screen.getByTestId('recipes.import-hint')).toHaveTextContent(/加载失败|服务/)
    expect(screen.getByTestId('recipes.import-hint')).not.toHaveTextContent(/不存在|已被删除/)
    expect(screen.getByTestId('recipes.drawer')).not.toBeVisible()
    expect(methods.some((m) => m.startsWith('GET /api/crawler/sources/'))).toBe(false)
    first.unmount()

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    renderRecipes('/recipes?id=r1')

    await waitFor(() => expect(screen.getByTestId('recipes.import-hint')).toBeVisible())
    expect(screen.getByTestId('recipes.import-hint')).toHaveTextContent('配方清单加载失败：抓取服务可能未启动，恢复后点刷新')
    expect(screen.getByTestId('recipes.import-hint')).not.toHaveTextContent(/不存在|已被删除/)
    expect(screen.getByTestId('recipes.drawer')).not.toBeVisible()
    expect(errorSpy).toHaveBeenCalledTimes(0)
  })
})
