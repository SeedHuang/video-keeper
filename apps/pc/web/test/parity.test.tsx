// TC-042 / TC-043 / TC-044：177 行 parity 清单的三类断言与分母对账
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import rows from './parity.json'
import copyRows from './parity-copy.json'
import AppShell from '@/layouts/app-shell'
import Login from '@/pages/login'
import Onboarding from '@/pages/onboarding'
import Overview from '@/pages/overview'
import Library from '@/pages/library'
import Crawler from '@/pages/crawler'
import Sync from '@/pages/sync'
import Recipes from '@/pages/recipes'

type Kind = 'control' | 'container' | 'copy'
export type Row = { page: string; oldId: string; kind: Kind; testid: string; action?: string }
type CopySnapshot = { text: string; hidden: boolean }

export type Probe = { page: string; oldId: string; kind: Kind; testid: string; ok: boolean; reason: string }
export type Summary = { total: number; passed: number; kinds: Record<Kind, number>; failed: Row[] }

const ALL = rows as Row[]
const COPY_SNAPSHOT = copyRows as Record<string, CopySnapshot>
const KINDS: Kind[] = ['control', 'container', 'copy']

const PAGE_COUNTS: Record<string, number> = {
  crawler: 42,
  library: 33,
  recipes: 29,
  overview: 25,
  onboarding: 26,
  sync: 15,
  login: 7,
}

const PAGES: Record<string, ComponentType> = {
  login: Login,
  onboarding: Onboarding,
  overview: Overview,
  library: Library,
  crawler: Crawler,
  sync: Sync,
  recipes: Recipes,
}

/** R-21：壳层页（sidebar / topbar-meta 由 AppShell 输出）与独立页分开渲染 */
const SHELL_PAGES = new Set(['overview', 'library', 'crawler', 'recipes', 'sync'])

const CONTROL_TAGS = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'])

/**
 * R-25 control 白名单：按设计在当前默认渲染态下不可见 / 被禁用的锚点（逐条给依据，不做整页豁免）。
 * 其他 control 必须：存在、是原生控件（或内含原生控件）、祖先链无 hidden/aria-hidden/aria-disabled、
 * 无 inline display:none/visibility:hidden、且未 disabled。
 */
const INACTIVE_BY_DESIGN_CONTROL: Record<string, string> = {
  // crawler：顶部批量按钮按 Tab / 选中态显隐禁用（旧页同款 hidden / disabled）
  'crawler.bulk-action': '任务 Tab 顶部「删除选中」：未选中任务时 hidden（旧 crawler 页同款）',
  'crawler.bulk-confirm': '待确认 Tab 顶部「批量确认」：未选中待确认项时 hidden 且 disabled（旧页同款）',
  'crawler.bulk-delete': '待确认 Tab 顶部「删除选中」：未选中待确认项时 hidden 且 disabled（旧页同款）',
  'crawler.subtitle-bulk': '字幕 Tab 顶部「批量补」：非字幕 Tab 或未选中时 hidden 且 disabled（旧页同款）',
  'crawler.subtitle-retry': '字幕 Tab 顶部「重试」：非字幕 Tab 或未选中时 hidden 且 disabled（旧页同款）',
  'crawler.go-settings': '字幕 blocked 区块 subtitle-blocked 按旧页标 aria-disabled="true"，内部按钮本身可点（token 缺失时显示）',
  'crawler.skip-subtitles': '字幕 blocked 区块 subtitle-blocked 按旧页标 aria-disabled="true"，内部按钮本身可点',
  'crawler.job-dry': '新建抓取抽屉 crawler.job-drawer 默认关闭 hidden',
  'crawler.job-submit': '新建抓取抽屉默认关闭 hidden；且未选源/配方时 disabled',
  'crawler.job-cancel': '新建抓取抽屉默认关闭 hidden',
  // library：选中栏与抽屉
  'library.open-dir': '选中栏「打开所在目录」：disabled={view !== \'byFile\'}，默认视图 byIp 时禁用（旧 library.js:70 同条件）',
  'library.add-credit': '抽屉内「添加人物」：未打开抽屉/未选中对象时 hidden（旧页同款）',
  'library.drawer-open': '资源抽屉 library.drawer 默认关闭 hidden',
  'library.drawer-remove': '资源抽屉默认关闭 hidden',
  // recipes：编辑抽屉默认关闭
  'recipes.yaml': '配方编辑抽屉 recipes.drawer 默认关闭 hidden',
  'recipes.trial-url': '配方编辑抽屉默认关闭 hidden',
  'recipes.trial-run': '配方编辑抽屉默认关闭 hidden',
  'recipes.save': '配方编辑抽屉默认关闭 hidden；且未通过校验时 disabled',
  'recipes.cancel': '配方编辑抽屉默认关闭 hidden',
  // overview：快捷动作区随资源目录配置显隐
  'overview.quick-add': '快捷动作区 overview.body 在未配置资源目录时 inline display:none（旧页该区 hidden）',
  'overview.quick-open': '快捷动作区 overview.body 在未配置资源目录时 inline display:none（旧页该区 hidden）',
  // onboarding：四步里只有当前步骤 section 显示；第 1 步未选目录时「下一步」禁用；二维码未过期时不显示「重新生成」
  'onboarding.next-1': '第 1 步未选目录时 disabled（R-19；旧页为点击后 showError 拦截）',
  'onboarding.back-2': '第 2 步 section：非当前步骤 inline display:none（默认第 1 步）',
  'onboarding.next-2': '第 2 步 section：非当前步骤 inline display:none（默认第 1 步）',
  'onboarding.pair-refresh': '第 3 步按钮：二维码 ready 且未过期时 inline display:none（仅过期/失败时显示）',
  'onboarding.back-3': '第 3 步 section：非当前步骤 inline display:none（默认第 1 步）',
  'onboarding.skip-3': '第 3 步 section：非当前步骤 inline display:none（默认第 1 步）',
  'onboarding.next-3': '第 3 步 section：非当前步骤 inline display:none（默认第 1 步）',
  'onboarding.back-4': '第 4 步 section：非当前步骤 inline display:none（默认第 1 步）',
  'onboarding.finish': '第 4 步 section：非当前步骤 inline display:none（默认第 1 步）',
}

/**
 * R-25 copy 豁免：仅限旧 html 初始文本为空、或旧 html 为 hidden/默认静态占位而新页按运行时状态渲染的条目。
 * 其余 copy 一律与 parity-copy.json 逐字比对（见 probeRow）。
 * 其中 onboarding.sum-*、sync.pair-check 属旧页可见静态占位「—」，运行时由旧 js 覆盖成动态文案（按 R-25 豁免）。
 */
const EXEMPT_COPY: Record<string, string> = {
  'library.notice': '旧 html 初始为空，旧 library.js:359 运行时填「尚未选择资源目录…」，新页默认态按状态渲染同一文案（动态）',
  'library.empty': '旧 html 初始为空且 hidden，旧 library.js:82 运行时按目录/列表状态填充，新页同语义（动态）',
  'onboarding.sum-root': '旧 html 静态默认「—」，旧 onboarding.js:74 进第 4 步填「已记录」或实际目录；新页同语义（动态值差异）',
  'onboarding.sum-user': '旧 html 静态默认「—」，旧 onboarding.js:75 进第 4 步填「已创建」或实际用户名；新页同语义（动态值差异）',
  'onboarding.sum-pair': '旧 html 静态默认「—」，旧 onboarding.js:76 填「已配对」/「未配对（可稍后到同步页添加）」；新页同语义（动态值差异）',
  'sync.notice': '旧 html 初始为空，旧 sync 页 js 按 resourceRoot 填 notice，新页默认态按状态渲染（动态）',
  'sync.pair-check': '旧 html 静态「核对码 —」，旧 sync.js:157/190 运行时填「核对码 xx · mm:ss 后过期」；新页同语义（动态值差异）',
  'sync.pair-result': '旧 html 初始为空，旧 sync.js:171 运行时填配对码/失败文案；新页按 /api/pairing/code 结果渲染（动态）',
  'login.check-code': '旧 html 初始为空，旧 login js 运行时按 /api/pairing/qr 填「核对码 xx」；新页同语义（动态）',
}

/** PARITY_PAGES 按批收窄分母；空/未设 = 全量 */
const SELECTED = (process.env.PARITY_PAGES ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const ACTIVE = ALL.filter((r) => SELECTED.length === 0 || SELECTED.includes(r.page))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

// ---------- 纯函数：分账与点名 ----------

export function summarize(all: Row[], okOf: (row: Row) => boolean): Summary {
  const kinds: Record<Kind, number> = { control: 0, container: 0, copy: 0 }
  const failed: Row[] = []
  for (const row of all) {
    if (okOf(row)) kinds[row.kind] += 1
    else failed.push(row)
  }
  return { total: all.length, passed: all.length - failed.length, kinds, failed }
}

export function formatSummary(summary: Summary): string {
  const { passed, total, kinds } = summary
  // 同时给出字面标签与三类分账三数字（TC-043 要 177/177 (control/container/copy)，TC-044 要三类分开统计）
  return `parity summary: ${passed}/${total} (control/container/copy) · ${passed}/${total} (${kinds.control}/${kinds.container}/${kinds.copy}) · missing=${summary.failed.length}`
}

export function missingMessage(row: Row): string {
  return `缺 ${row.testid}（oldId=${row.oldId}，page=${row.page}，kind=${row.kind}）`
}

/** 文本规范化：折叠空白为单空格并 trim。生成脚本已随旧渲染层删除（可取回本地 tag p5-2-b4-rollback），本文件规范化口径与当时脚本一致 */
export function normalizeText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

// ---------- 渲染与 stub ----------

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

const GENERIC_BODY = {
  items: [],
  total: 0,
  devices: [],
  completed: false,
  nextStep: 1,
  resourceRoot: null,
  username: null,
  jobs: {},
  pendingResults: 0,
  sidecar: 'up',
  quotas: null,
  authenticated: false,
}

function stubFetch() {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('/api/pairing/qr')) {
      return jsonResponse({ qrSvg: '<svg></svg>', checkCode: '42', expiresAt: Date.now() + 120_000 })
    }
    if (url.startsWith('/api/onboarding/state')) {
      return jsonResponse({ completed: false, nextStep: 1, resourceRoot: null, username: null })
    }
    return jsonResponse(GENERIC_BODY)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

function renderPage(page: string) {
  const Page = PAGES[page]
  if (Page === undefined) throw new Error(`未知 parity 页：${page}`)
  localStorage.setItem('keeper.token', 't0ken')
  stubFetch()
  window.location.hash = `#/${page}`
  const pageRoute = <Route path={`/${page}`} element={<Page />} />
  return render(
    <AntdApp>
      <HashRouter>
        <Routes>
          {SHELL_PAGES.has(page) ? (
            <Route path="/" element={<AppShell />}>
              {pageRoute}
            </Route>
          ) : (
            pageRoute
          )}
        </Routes>
      </HashRouter>
    </AntdApp>,
  )
}

/** 沿祖先链检查 inline display:none / visibility:hidden（jsdom 不加载外部 CSS，只认 inline） */
function inlineHiddenReason(el: HTMLElement): string | null {
  let node: HTMLElement | null = el
  while (node !== null) {
    const where = node === el ? '自身' : `祖先 <${node.tagName.toLowerCase()}>`
    if (node.style.display === 'none') return `${where} inline display:none`
    if (node.style.visibility === 'hidden') return `${where} inline visibility:hidden`
    node = node.parentElement
  }
  return null
}

function nativeControlsOf(el: HTMLElement): HTMLElement[] {
  if (CONTROL_TAGS.has(el.tagName)) return [el]
  return Array.from(el.querySelectorAll<HTMLElement>('button,input,select,textarea'))
}

/**
 * R-25 control「可交互」口径（不执行真实 click/input，交互行为由各页 RTL 覆盖）：
 * 1) 元素是 button/input/select/textarea，或是内含其一的外层容器（如 R-18 的 login.qr-refresh）；
 * 2) 列入 INACTIVE_BY_DESIGN_CONTROL 的白名单项放行第 3–5 条；
 * 3) 自身或祖先不得带 hidden / aria-hidden="true" / aria-disabled="true"；
 * 4) 祖先链不得有 inline display:none / visibility:hidden；
 * 5) 控件不得 disabled（disabled 属性或 aria-disabled="true"），并 toBeEnabled()。
 */
export function controlProblem(el: HTMLElement, testid: string): string | null {
  const controls = nativeControlsOf(el)
  if (controls.length === 0) return `既不是原生控件也不含原生控件（<${el.tagName.toLowerCase()}>）`
  if (Object.prototype.hasOwnProperty.call(INACTIVE_BY_DESIGN_CONTROL, testid)) return null

  const blocked = el.closest('[hidden],[aria-hidden="true"],[aria-disabled="true"]')
  if (blocked !== null) {
    const attr = blocked.hasAttribute('hidden')
      ? 'hidden'
      : blocked.getAttribute('aria-hidden') === 'true'
        ? 'aria-hidden="true"'
        : 'aria-disabled="true"'
    const where = blocked === el ? '自身' : `祖先 <${blocked.tagName.toLowerCase()}>`
    return `${where} 带 ${attr}`
  }
  const inline = inlineHiddenReason(el)
  if (inline !== null) return inline
  const disabled = controls.find((c) => (c as HTMLButtonElement).disabled || c.getAttribute('aria-disabled') === 'true')
  if (disabled !== undefined) return `<${disabled.tagName.toLowerCase()}> disabled`
  try {
    expect(el).toBeEnabled()
  } catch {
    return '控件处于 disabled 态'
  }
  return null
}

async function probeRow(row: Row, timeout: number): Promise<Probe> {
  const failed = (reason: string): Probe => ({
    page: row.page,
    oldId: row.oldId,
    kind: row.kind,
    testid: row.testid,
    ok: false,
    reason,
  })
  let el: HTMLElement
  try {
    el = await screen.findByTestId(row.testid, undefined, { timeout })
  } catch {
    return failed('DOM 中找不到该 testid')
  }
  if (row.kind === 'control') {
    const problem = controlProblem(el, row.testid)
    if (problem !== null) return failed(problem)
  }
  if (row.kind === 'copy' && !Object.prototype.hasOwnProperty.call(EXEMPT_COPY, row.testid)) {
    const snapshot = COPY_SNAPSHOT[row.testid]
    if (snapshot === undefined) return failed('parity-copy.json 缺该 testid 的期望文案')
    const actual = normalizeText(el.textContent ?? '')
    try {
      expect(actual, `${row.testid} 文案与旧页快照不符`).toEqual(snapshot.text)
    } catch {
      return failed(`文案不符：期望「${snapshot.text}」实际「${actual}」`)
    }
  }
  return { page: row.page, oldId: row.oldId, kind: row.kind, testid: row.testid, ok: true, reason: '' }
}

async function probeKind(kind: Kind): Promise<Probe[]> {
  const probes: Probe[] = []
  const pages = [...new Set(ACTIVE.filter((r) => r.kind === kind).map((r) => r.page))]
  for (const page of pages) {
    const view = renderPage(page)
    try {
      for (const row of ACTIVE.filter((r) => r.kind === kind && r.page === page)) {
        // 分批渲染中同一 testid 只会出现一次；缺失时只等一次短超时
        probes.push(await probeRow(row, 1000))
      }
    } finally {
      view.unmount()
    }
  }
  return probes
}

function failuresText(probes: Probe[]): string {
  return probes
    .filter((p) => !p.ok)
    .map((p) => `${missingMessage(p)}：${p.reason}`)
    .join('\n')
}

// ---------- 三类断言采集（各 describe 测试内写入，汇总测试读 keyed 结果，不跨运行累积） ----------

const PROBES: Partial<Record<Kind, Probe[]>> = {}

describe('TC-042 parity 三类存在与 control 可交互', () => {
  it('tc042 前置：PARITY_PAGES 只允许已知页，且本批每页行数 = 台账', () => {
    for (const page of SELECTED) {
      expect(Object.keys(PAGE_COUNTS), `PARITY_PAGES 含未知页 ${page}`).toContain(page)
    }
    const selected = new Set(SELECTED)
    const pages = [...new Set(ACTIVE.map((r) => r.page))]
    expect(pages.every((page) => selected.size === 0 || selected.has(page))).toBe(true)
    for (const page of pages) {
      expect(ACTIVE.filter((r) => r.page === page).length, `${page} 本批行数`).toBe(PAGE_COUNTS[page])
    }
  })

  it('control 存在且可交互（可见、未禁用；白名单项按设计放行）', async () => {
    const probes = await probeKind('control')
    PROBES.control = probes
    expect(probes.length, 'control 断言行数应 > 0').toBeGreaterThan(0)
    expect(failuresText(probes), failuresText(probes)).toBe('')
  }, 60_000)

  it('container 存在', async () => {
    const probes = await probeKind('container')
    PROBES.container = probes
    expect(probes.length, 'container 断言行数应 > 0').toBeGreaterThan(0)
    expect(failuresText(probes), failuresText(probes)).toBe('')
  }, 60_000)

  it('copy 存在，且逐字等于旧页文案快照（豁免项只验存在）', async () => {
    const probes = await probeKind('copy')
    PROBES.copy = probes
    expect(probes.length, 'copy 断言行数应 > 0').toBeGreaterThan(0)
    expect(failuresText(probes), failuresText(probes)).toBe('')
  }, 60_000)

  it('输出汇总 N/N (control/container/copy) 并三数相加 = 分母', () => {
    for (const kind of KINDS) {
      expect(PROBES[kind], `缺 ${kind} 探针（可能被 -t 过滤单独跑了汇总）`).toBeDefined()
    }
    const all = KINDS.flatMap((kind) => PROBES[kind] ?? [])
    const ok = new Set(all.filter((p) => p.ok).map((p) => `${p.page}.${p.oldId}`))
    const summary = summarize(ACTIVE, (r) => ok.has(`${r.page}.${r.oldId}`))
    console.log(formatSummary(summary))
    expect(summary.kinds.control + summary.kinds.container + summary.kinds.copy).toBe(summary.total)
    expect(summary.failed.map(missingMessage)).toEqual([])
  })
})

describe('TC-042 controlProblem 单测（可见性 / 禁用 / 白名单）', () => {
  const make = (html: string): HTMLElement => {
    const root = document.createElement('div')
    root.innerHTML = html
    document.body.appendChild(root)
    const el = root.querySelector<HTMLElement>('[data-testid]')
    if (el === null) throw new Error('测试 DOM 缺 data-testid')
    return el
  }
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('正常可见且 enabled 的按钮通过', () => {
    expect(controlProblem(make('<button data-testid="x.visible">确定</button>'), 'x.visible')).toBeNull()
  })

  it('自身 hidden 不算可交互', () => {
    const reason = controlProblem(make('<button data-testid="x.hidden" hidden>确定</button>'), 'x.hidden')
    expect(reason).toContain('hidden')
  })

  it('自身 aria-hidden="true" 不算可交互', () => {
    const reason = controlProblem(
      make('<button data-testid="x.self-aria-hidden" aria-hidden="true">确定</button>'),
      'x.self-aria-hidden',
    )
    expect(reason).toContain('自身 带 aria-hidden="true"')
  })

  it('祖先 aria-hidden="true" 不算可交互', () => {
    const reason = controlProblem(
      make('<div aria-hidden="true"><button data-testid="x.aria-hidden">确定</button></div>'),
      'x.aria-hidden',
    )
    expect(reason).toContain('aria-hidden="true"')
  })

  it('祖先 aria-disabled="true" 不算可交互', () => {
    const reason = controlProblem(
      make('<div aria-disabled="true"><button data-testid="x.aria-disabled">确定</button></div>'),
      'x.aria-disabled',
    )
    expect(reason).toContain('aria-disabled="true"')
  })

  it('祖先 inline display:none 不算可交互', () => {
    const reason = controlProblem(
      make('<section style="display: none"><button data-testid="x.display">确定</button></section>'),
      'x.display',
    )
    expect(reason).toContain('inline display:none')
  })

  it('祖先 inline visibility:hidden 不算可交互', () => {
    const reason = controlProblem(
      make('<div style="visibility: hidden"><input data-testid="x.visibility" /></div>'),
      'x.visibility',
    )
    expect(reason).toContain('inline visibility:hidden')
  })

  it('disabled 控件不算可交互', () => {
    const reason = controlProblem(make('<button data-testid="x.disabled" disabled>确定</button>'), 'x.disabled')
    expect(reason).toContain('disabled')
  })

  it('外层容器含原生控件（R-18 login.qr-refresh）按控件判定', () => {
    expect(
      controlProblem(make('<div data-testid="x.wrap"><button>重新生成</button></div>'), 'x.wrap'),
    ).toBeNull()
  })

  it('外层容器内含 disabled 按钮不算可交互', () => {
    const reason = controlProblem(
      make('<div data-testid="x.wrap-disabled"><button disabled>重新生成</button></div>'),
      'x.wrap-disabled',
    )
    expect(reason).toContain('disabled')
  })

  it('既不是原生控件也不含原生控件不通过', () => {
    const reason = controlProblem(make('<div data-testid="x.div">文字</div>'), 'x.div')
    expect(reason).toContain('既不是原生控件也不含原生控件')
  })

  it('白名单项即使 hidden + disabled 也放行', () => {
    const testids = Object.keys(INACTIVE_BY_DESIGN_CONTROL)
    expect(testids.length, '白名单不应为空').toBeGreaterThan(0)
    const testid = testids[0]
    const el = make(`<button data-testid="${testid}" hidden disabled>确定</button>`)
    expect(controlProblem(el, testid)).toBeNull()
  })
})

describe('TC-043 缺行/突变会被判红', () => {
  it('删掉一条 testid 时汇总降为 (N-1)/N 且消息点名 oldId 与 testid', () => {
    const deleted = ACTIVE.find((r) => r.kind === 'control')
    expect(deleted, '本批需至少有一条 control 行').toBeDefined()
    const row = deleted as Row
    const summary = summarize(ACTIVE, (r) => !(r.page === row.page && r.oldId === row.oldId))
    expect(summary.passed).toBe(ACTIVE.length - 1)
    expect(summary.failed).toEqual([row])
    expect(formatSummary(summary)).toContain(`${ACTIVE.length - 1}/${ACTIVE.length}`)
    const message = missingMessage(row)
    expect(message).toContain(row.testid)
    expect(message).toContain(row.oldId)
    expect(message).toContain(`缺 ${row.testid}`)
  })

  it('三类各自缺 1 条时对应类别计数各减 1（不互相掩盖）', () => {
    for (const kind of KINDS) {
      const victim = ACTIVE.find((r) => r.kind === kind)
      expect(victim, `本批需至少有一条 ${kind} 行`).toBeDefined()
      const row = victim as Row
      const summary = summarize(ACTIVE, (r) => !(r.page === row.page && r.oldId === row.oldId))
      expect(summary.kinds[kind]).toBe(ACTIVE.filter((r) => r.kind === kind).length - 1)
      expect(summary.failed).toEqual([row])
    }
  })

  it('copy 改一个字经 probeRow 走「文案不符」分支（不依赖本批数据，任意 PARITY_PAGES 都绿）', async () => {
    const row = ALL.find(
      (r) =>
        r.kind === 'copy' &&
        !Object.prototype.hasOwnProperty.call(EXEMPT_COPY, r.testid) &&
        normalizeText(COPY_SNAPSHOT[r.testid]?.text ?? '').length > 0,
    )
    expect(row, '全量清单里需至少有一条参与比对且快照非空的 copy 行').toBeDefined()
    const target = row as Row
    const expected = COPY_SNAPSHOT[target.testid].text
    const el = document.createElement('span')
    el.setAttribute('data-testid', target.testid)
    el.textContent = expected
    document.body.appendChild(el)
    try {
      const ok = await probeRow(target, 100)
      expect(ok.ok, `原文案应通过：${ok.reason}`).toBe(true)

      el.textContent = `${expected.slice(0, -1)}改`
      const bad = await probeRow(target, 100)
      expect(bad.ok).toBe(false)
      expect(bad.reason).toContain('文案不符')
      expect(missingMessage(bad)).toContain(`缺 ${target.testid}`)
      expect(missingMessage(bad)).toContain(`oldId=${target.oldId}`)
    } finally {
      el.remove()
    }
  })
})

describe('TC-044 行数、每页计数、三类分账与按批分母', () => {
  it('177 行；每页数 42/33/29/25/26/15/7；三类之和 = 177 且每类 > 0', () => {
    expect(ALL.length).toBe(177)
    const byPage = ALL.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.page]: (acc[r.page] ?? 0) + 1 }), {})
    expect(byPage).toEqual(PAGE_COUNTS)
    expect(Object.values(byPage).reduce((a, b) => a + b, 0)).toBe(177)
    const byKind = ALL.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.kind]: (acc[r.kind] ?? 0) + 1 }), {})
    expect(Object.values(byKind).reduce((a, b) => a + b, 0)).toBe(177)
    expect(byKind.control).toBeGreaterThan(0)
    expect(byKind.container).toBeGreaterThan(0)
    expect(byKind.copy).toBeGreaterThan(0)
    expect(summarize(ALL, () => true).kinds).toEqual(byKind)
  })

  it('同一页 oldId 不重复，testid 全局唯一且按 ${page}.${oldId} 规则派生', () => {
    const seenOld = new Set<string>()
    const seenTestid = new Set<string>()
    for (const r of ALL) {
      const key = `${r.page}.${r.oldId}`
      expect(seenOld.has(key), `重复 ${key}`).toBe(false)
      seenOld.add(key)
      expect(seenTestid.has(r.testid), `重复 testid ${r.testid}`).toBe(false)
      seenTestid.add(r.testid)
      expect(r.testid).toBe(`${r.page}.${r.oldId}`.toLowerCase().replace(/[^a-z0-9.-]/g, '-'))
    }
  })

  it('action 只给 control，且每条 control 都有 action', () => {
    for (const r of ALL) {
      if (r.kind === 'control') expect(r.action, `${r.testid} 缺 action`).toBe('click')
      else expect(r.action, `${r.testid} 不应带 action`).toBeUndefined()
    }
  })

  it('control 白名单与 copy 豁免只引用对应类别的行，且逐条写明依据', () => {
    const controlTestids = new Set(ALL.filter((r) => r.kind === 'control').map((r) => r.testid))
    const copyTestids = new Set(ALL.filter((r) => r.kind === 'copy').map((r) => r.testid))
    for (const [testid, reason] of Object.entries(INACTIVE_BY_DESIGN_CONTROL)) {
      expect(controlTestids.has(testid), `白名单 ${testid} 不是 control 行`).toBe(true)
      expect(reason.trim().length, `白名单 ${testid} 缺依据`).toBeGreaterThan(0)
    }
    for (const [testid, reason] of Object.entries(EXEMPT_COPY)) {
      expect(copyTestids.has(testid), `豁免 ${testid} 不是 copy 行`).toBe(true)
      expect(reason.trim().length, `豁免 ${testid} 缺依据`).toBeGreaterThan(0)
    }
  })

  it('parity-copy.json 与 parity.json 的 copy 行一一对应', () => {
    const copyRowsList = ALL.filter((r) => r.kind === 'copy')
    expect(copyRowsList.length).toBeGreaterThan(0)
    for (const r of copyRowsList) {
      expect(COPY_SNAPSHOT[r.testid], `parity-copy.json 缺 ${r.testid}`).toBeDefined()
    }
    expect(Object.keys(COPY_SNAPSHOT).sort()).toEqual(copyRowsList.map((r) => r.testid).sort())
  })

  it('PARITY_PAGES 按批收窄分母，不虚增到 177（选满 7 页时按全量算）', () => {
    const summary = summarize(ACTIVE, () => true)
    expect(summary.total).toBe(ACTIVE.length)
    const text = formatSummary(summary)
    expect(text).toContain(`${ACTIVE.length}/${ACTIVE.length}`)
    const uniqueSelected = new Set(SELECTED)
    if (uniqueSelected.size === 0 || uniqueSelected.size === Object.keys(PAGE_COUNTS).length) {
      expect(ACTIVE.length).toBe(177)
      expect(text).toContain('177/177')
    } else {
      expect(ACTIVE.every((r) => uniqueSelected.has(r.page))).toBe(true)
      expect(ACTIVE.length).toBeLessThan(177)
      expect(text).not.toContain(`/${ALL.length} `)
    }
  })
})
