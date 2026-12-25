import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Onboarding from './index'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function renderOnboarding() {
  window.location.hash = '#/onboarding'
  return render(
    <AntdApp>
      <HashRouter>
        <Routes>
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/overview" element={<div data-testid="app-shell" />} />
        </Routes>
      </HashRouter>
    </AntdApp>,
  )
}

/** antd message 的轻提示内容在 body portal 里，按 notice 取文本 */
function toastNotice(): Element | null {
  return document.querySelector('.ant-message-notice-content')
}

/** 旧页 26 个 id 的 parity 锚点（R-18），四步 DOM 始终挂载 */
const PARITY_IDS = [
  'ob-title',
  'ob-lead',
  'steps',
  'step-label',
  'fields-root',
  'err-1',
  'err-1-text',
  'next-1',
  'fields-account',
  'err-2',
  'err-2-text',
  'back-2',
  'next-2',
  'fields-pair',
  'pair-qr',
  'pair-check',
  'pair-refresh',
  'back-3',
  'skip-3',
  'next-3',
  'sum-root',
  'sum-user',
  'sum-pair',
  'back-4',
  'finish',
  'toast',
]

interface StepReqBody {
  step?: number
  payload?: { resourceRoot?: string }
}

interface FetchOptions {
  state?: unknown
  step?: (body: StepReqBody) => Response | undefined
  account?: () => Response
  qr?: () => Response
  devices?: unknown[]
}

function makeFetch(opts: FetchOptions = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/api/onboarding/state')) return jsonResponse(opts.state ?? { completed: false, nextStep: 1 })
    if (url.includes('/api/onboarding/step')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as StepReqBody
      const override = opts.step?.(body)
      return override ?? jsonResponse({ ok: true })
    }
    if (url.includes('/api/account')) return opts.account ? opts.account() : jsonResponse({ ok: true }, 201)
    if (url.includes('/api/pairing/qr')) {
      return opts.qr ? opts.qr() : jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    }
    if (url.includes('/api/devices')) return jsonResponse({ devices: opts.devices ?? [] })
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

type FetchMock = ReturnType<typeof makeFetch>

function callsTo(fetchMock: FetchMock, path: string) {
  return fetchMock.mock.calls.filter((call) => String(call[0]).includes(path))
}

function stepBodies(fetchMock: FetchMock): number[] {
  return callsTo(fetchMock, '/api/onboarding/step').map((call) => {
    const body = JSON.parse(String((call[1] as RequestInit | undefined)?.body ?? '{}')) as StepReqBody
    return Number(body.step)
  })
}

async function fillAccount(user: ReturnType<typeof userEvent.setup>, username = 'owner', password = 'keeper123') {
  await user.type(screen.getByTestId('onboarding.username'), username)
  await user.type(screen.getByTestId('onboarding.password'), password)
  await user.type(screen.getByTestId('onboarding.password2'), password)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('TC-026 四步顺序提交', () => {
  it('step 序列 [1,2,3,4]，标题随步变化，完成后进 overview', async () => {
    const fetchMock = makeFetch({ state: { completed: false, nextStep: 1 }, devices: [] })
    vi.stubGlobal('keeper', { file: { pickFolder: async () => 'D:/Media' } })
    renderOnboarding()
    const user = userEvent.setup()

    // 第 1 步：选目录
    await waitFor(() => expect(screen.getByTestId('onboarding.ob-title')).toHaveTextContent('选择资源目录'))
    expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('01 / 04 · 目录')
    await user.click(screen.getByTestId('onboarding.pick-root'))
    await waitFor(() => expect(screen.getByTestId('onboarding.root')).toHaveValue('D:/Media'))
    await waitFor(() => expect(screen.getByTestId('onboarding.next-1')).not.toBeDisabled())
    await user.click(screen.getByTestId('onboarding.next-1'))

    // 第 2 步：建号
    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('02 / 04 · 账号'))
    expect(screen.getByTestId('onboarding.ob-title')).toHaveTextContent('创建本机账号')
    expect(screen.getByTestId('onboarding.ob-title').textContent).not.toBe('选择资源目录')
    await waitFor(() => expect(screen.getByTestId('onboarding.next-2')).not.toBeDisabled())
    await fillAccount(user)
    await user.click(screen.getByTestId('onboarding.next-2'))

    // 第 3 步：配对
    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('03 / 04 · 配对'))
    expect(screen.getByTestId('onboarding.ob-title')).toHaveTextContent('配对手机')
    await waitFor(() => expect(screen.getByTestId('onboarding.pair-check')).toHaveTextContent(/核对码 42/))
    await waitFor(() => expect(screen.getByTestId('onboarding.next-3')).not.toBeDisabled())
    await user.click(screen.getByTestId('onboarding.next-3'))

    // 第 4 步：完成
    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('04 / 04 · 完成'))
    expect(screen.getByTestId('onboarding.ob-title')).toHaveTextContent('完成')
    await waitFor(() => expect(screen.getByTestId('onboarding.sum-root')).toHaveTextContent('D:/Media'))
    await user.click(screen.getByTestId('onboarding.finish'))

    await waitFor(() => expect(window.location.hash).toBe('#/overview'))
    expect(screen.getByTestId('app-shell')).toBeInTheDocument()
    expect(stepBodies(fetchMock)).toEqual([1, 2, 3, 4])
    expect(callsTo(fetchMock, '/api/onboarding/state')).toHaveLength(1)
  })
})

describe('TC-027 409 续跑', () => {
  it('账号已存在给提示并可继续到第 3 步，不自动重试建号', async () => {
    let accountCalls = 0
    const fetchMock = makeFetch({
      state: { completed: false, nextStep: 2 },
      account: () => {
        accountCalls += 1
        return jsonResponse({ error: 'E_ACCOUNT_EXISTS', message: '该用户名已被占用' }, 409)
      },
    })
    renderOnboarding()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('02 / 04 · 账号'))
    await fillAccount(user)

    // 第一次点：409 提示可继续，仍停在第 2 步，不自动重试
    await user.click(screen.getByTestId('onboarding.next-2'))
    await waitFor(() => expect(screen.getByTestId('onboarding.err-2-text')).toHaveTextContent(/已存在|直接进入|继续/))
    expect(screen.getByTestId('onboarding.err-2').querySelector('.ant-alert-error')).not.toBeNull()
    expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('02 / 04 · 账号')
    expect(accountCalls).toBe(1)
    expect(screen.getByTestId('onboarding.next-2')).not.toBeDisabled()

    // 第二次点：跳过建号，进第 3 步
    await user.click(screen.getByTestId('onboarding.next-2'))
    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('03 / 04 · 配对'))
    expect(accountCalls).toBe(1)
    expect(stepBodies(fetchMock)).toEqual([2])

    // 配对步骤完成后提交 step 3，仍不再建号
    await waitFor(() => expect(screen.getByTestId('onboarding.next-3')).not.toBeDisabled())
    await user.click(screen.getByTestId('onboarding.next-3'))
    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('04 / 04 · 完成'))
    expect(stepBodies(fetchMock)).toEqual([2, 3])
    expect(accountCalls).toBe(1)
  })
})

describe('TC-028 state 续跑', () => {
  it('nextStep=3 首屏落在第 3 步，圆点 1/2 已完成，state 只请求 1 次', async () => {
    const fetchMock = makeFetch({ state: { completed: false, nextStep: 3 } })
    renderOnboarding()

    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('03 / 04 · 配对'))
    expect(screen.getByTestId('onboarding.ob-title')).toHaveTextContent('配对手机')
    const steps = screen.getByTestId('onboarding.steps')
    const items = steps.querySelectorAll('.ant-steps-item')
    expect(items).toHaveLength(4)
    expect(items[0]).toHaveClass('ant-steps-item-finish')
    expect(items[1]).toHaveClass('ant-steps-item-finish')
    expect(items[2]).toHaveClass('ant-steps-item-process')
    expect(items[3]).toHaveClass('ant-steps-item-wait')
    await waitFor(() => expect(screen.getByTestId('onboarding.pair-check')).toHaveTextContent(/核对码 42/))
    expect(callsTo(fetchMock, '/api/onboarding/state')).toHaveLength(1)
  })

  it('completed=true 直接去 #/overview', async () => {
    const fetchMock = makeFetch({ state: { completed: true, nextStep: 4 } })
    renderOnboarding()

    await waitFor(() => expect(window.location.hash).toBe('#/overview'))
    expect(screen.getByTestId('app-shell')).toBeInTheDocument()
    expect(callsTo(fetchMock, '/api/onboarding/state')).toHaveLength(1)
  })
})

describe('R-18 parity 锚点', () => {
  it('26 个旧 id 全部以 onboarding.<oldId> 挂载', async () => {
    expect(PARITY_IDS).toHaveLength(26)
    const fetchMock = makeFetch({ state: { completed: false, nextStep: 1 } })
    renderOnboarding()
    await waitFor(() => expect(callsTo(fetchMock, '/api/onboarding/state')).toHaveLength(1))
    for (const id of PARITY_IDS) {
      expect(screen.getByTestId(`onboarding.${id}`)).toBeInTheDocument()
    }
  })
})

describe('第 1 步目录', () => {
  it('空目录禁用下一步，无 preload 时可手输，失败 message 落到 err-1-text', async () => {
    const fetchMock = makeFetch({
      state: { completed: false, nextStep: 1 },
      step: () => jsonResponse({ error: 'E_RESOURCE_INVALID', reason: '不能是磁盘根', message: '目录不能是磁盘根' }, 400),
    })
    renderOnboarding()
    const user = userEvent.setup()

    await waitFor(() => expect(callsTo(fetchMock, '/api/onboarding/state')).toHaveLength(1))
    expect(screen.getByTestId('onboarding.next-1')).toBeDisabled()
    await user.type(screen.getByTestId('onboarding.root'), 'C:/')
    await waitFor(() => expect(screen.getByTestId('onboarding.next-1')).not.toBeDisabled())
    await user.click(screen.getByTestId('onboarding.next-1'))

    await waitFor(() => expect(screen.getByTestId('onboarding.err-1-text')).toHaveTextContent('目录不能是磁盘根'))
    expect(screen.getByTestId('onboarding.err-1').querySelector('.ant-alert-error')).not.toBeNull()
    expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('01 / 04 · 目录')
    expect(callsTo(fetchMock, '/api/onboarding/step')).toHaveLength(1)
  })
})

describe('第 2 步校验', () => {
  it('密码不合规时落到 err-2-text 且不发 /api/account', async () => {
    const fetchMock = makeFetch({ state: { completed: false, nextStep: 2 } })
    renderOnboarding()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('02 / 04 · 账号'))
    await user.type(screen.getByTestId('onboarding.username'), 'owner')
    await user.type(screen.getByTestId('onboarding.password'), 'short')
    await user.type(screen.getByTestId('onboarding.password2'), 'short')
    await user.click(screen.getByTestId('onboarding.next-2'))

    await waitFor(() => expect(screen.getByTestId('onboarding.err-2-text')).toHaveTextContent(/至少 8 位/))
    expect(screen.getByTestId('onboarding.err-2').querySelector('.ant-alert-error')).not.toBeNull()
    expect(callsTo(fetchMock, '/api/account')).toHaveLength(0)
    expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('02 / 04 · 账号')
  })
})

describe('第 3/4 步交互', () => {
  it('回退按钮与 Esc 回上一步，第 1 步 Esc 无效', async () => {
    makeFetch({ state: { completed: false, nextStep: 3 } })
    renderOnboarding()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('03 / 04 · 配对'))
    await user.click(screen.getByTestId('onboarding.back-3'))
    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('02 / 04 · 账号'))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('01 / 04 · 目录'))
    await user.keyboard('{Escape}')
    expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('01 / 04 · 目录')
  })

  it('skip-3 进第 4 步显示未配对摘要；finish 失败落 toast 并留在第 4 步', async () => {
    const fetchMock = makeFetch({
      state: { completed: false, nextStep: 3 },
      step: (body) => (body.step === 4 ? jsonResponse({ error: 'E_INTERNAL', message: '进入失败测试' }, 500) : undefined),
    })
    renderOnboarding()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('03 / 04 · 配对'))
    await waitFor(() => expect(screen.getByTestId('onboarding.next-3')).not.toBeDisabled())
    await user.click(screen.getByTestId('onboarding.skip-3'))

    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('04 / 04 · 完成'))
    expect(screen.getByTestId('onboarding.sum-root')).toHaveTextContent('已记录')
    expect(screen.getByTestId('onboarding.sum-user')).toHaveTextContent('已创建')
    expect(screen.getByTestId('onboarding.sum-pair')).toHaveTextContent('未配对（可稍后到同步页添加）')
    expect(callsTo(fetchMock, '/api/devices')).toHaveLength(0)
    expect(stepBodies(fetchMock)).toEqual([3])

    await user.click(screen.getByTestId('onboarding.finish'))
    await waitFor(() => expect(toastNotice()).toHaveTextContent('进入失败测试'))
    expect(toastNotice()?.querySelector('.ant-message-error')).not.toBeNull()
    const liveToast = screen.getByTestId('onboarding.toast')
    expect(liveToast).toHaveAttribute('role', 'status')
    expect(liveToast).toHaveAttribute('aria-live', 'polite')
    expect(liveToast).toHaveTextContent('进入失败测试')
    expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('04 / 04 · 完成')
    expect(screen.getByTestId('onboarding.finish')).not.toBeDisabled()
    expect(window.location.hash).toBe('#/onboarding')

    await user.click(screen.getByTestId('onboarding.back-4'))
    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('03 / 04 · 配对'))
  })

  it('next-3 查设备后进第 4 步，摘要回显已配对与 state 字段', async () => {
    const fetchMock = makeFetch({
      state: { completed: false, nextStep: 3, resourceRoot: 'D:/Media', username: 'owner' },
      devices: [{ id: 'dev-1' }],
    })
    renderOnboarding()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('03 / 04 · 配对'))
    await waitFor(() => expect(screen.getByTestId('onboarding.pair-qr').querySelector('svg')).not.toBeNull())
    expect(screen.getByTestId('onboarding.pair-check')).toHaveTextContent('核对码 42')
    await waitFor(() => expect(screen.getByTestId('onboarding.next-3')).not.toBeDisabled())
    await user.click(screen.getByTestId('onboarding.next-3'))

    await waitFor(() => expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('04 / 04 · 完成'))
    expect(screen.getByTestId('onboarding.sum-root')).toHaveTextContent('D:/Media')
    expect(screen.getByTestId('onboarding.sum-user')).toHaveTextContent('owner')
    expect(screen.getByTestId('onboarding.sum-pair')).toHaveTextContent('已配对')
    expect(callsTo(fetchMock, '/api/devices')).toHaveLength(1)
  })

  it('二维码过期显示过期文案与重新生成，点击后可恢复', async () => {
    let qrCalls = 0
    const fetchMock = makeFetch({
      state: { completed: false, nextStep: 3 },
      qr: () => {
        qrCalls += 1
        if (qrCalls === 1) return jsonResponse({ qrSvg: '<svg/>', checkCode: '42', expiresAt: Date.now() - 1 })
        return jsonResponse({ qrSvg: '<svg/>', checkCode: '77', expiresAt: Date.now() + 120_000 })
      },
    })
    renderOnboarding()
    const user = userEvent.setup()

    await waitFor(() => expect(screen.getByTestId('onboarding.pair-check')).toHaveTextContent('二维码已过期，请重新生成'))
    expect(screen.getByTestId('onboarding.pair-refresh')).toBeVisible()
    expect(qrCalls).toBe(1)

    await user.click(screen.getByTestId('onboarding.pair-refresh'))
    await waitFor(() => expect(screen.getByTestId('onboarding.pair-check')).toHaveTextContent('核对码 77'))
    expect(screen.getByTestId('onboarding.pair-check')).toHaveTextContent(/秒后过期/)
    expect(qrCalls).toBe(2)
    expect(screen.getByTestId('onboarding.pair-refresh')).not.toBeVisible()
    expect(callsTo(fetchMock, '/api/pairing/qr')).toHaveLength(2)
  })

  it('state 读取失败停在可读提示且可从第 1 步继续', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/onboarding/state')) throw new Error('offline')
      return jsonResponse({ ok: true })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderOnboarding()
    const user = userEvent.setup()

    await waitFor(() => expect(toastNotice()).toHaveTextContent(/无法读取引导进度/))
    expect(screen.getByTestId('onboarding.step-label')).toHaveTextContent('01 / 04 · 目录')
    await user.type(screen.getByTestId('onboarding.root'), 'D:/Media')
    await waitFor(() => expect(screen.getByTestId('onboarding.next-1')).not.toBeDisabled())
  })
})
