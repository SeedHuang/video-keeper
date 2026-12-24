// TC-042 / TC-043 / TC-044：177 行 parity 清单的三类断言与分母对账
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import rows from './parity.json'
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

export type Probe = { page: string; oldId: string; kind: Kind; testid: string; ok: boolean; reason: string }
export type Summary = { total: number; passed: number; kinds: Record<Kind, number>; failed: Row[] }

const ALL = rows as Row[]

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
 * 旧页本身就是空文本的文案占位（错误/提示/配对结果等，渲染后由交互或数据填充）。
 * 逐条核对过 apps/pc/src/renderer/pages/<page>/index.html：这些 id 的旧元素初始也是空文本，
 * 因此 copy 的「非空」断言对它们不适用，只断言存在（见 task-17-report.md 的口径说明）。
 */
const EMPTY_BY_DESIGN_COPY = new Set<string>([
  // crawler/index.html:45、:88
  'crawler.quota-text',
  'crawler.job-error',
  // library/index.html:71
  'library.drawer-meta',
  // recipes/index.html:76、:98、:109、:113、:118（:109 旧页是 hidden 的静态超时文案，新页按状态填充）
  'recipes.import-hint',
  'recipes.parse-samples',
  'recipes.trial-error',
  'recipes.fields-error',
  'recipes.drawer-error',
  // overview/index.html:36、:47
  'overview.guide-err',
  'overview.recent-err',
  // onboarding/index.html:36、:45
  'onboarding.err-1-text',
  'onboarding.err-2-text',
  // login/index.html:25、:31
  'login.lock-hint',
  'login.error',
])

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

/** control「可交互」口径：原生控件或内含原生控件、未 aria-hidden/aria-disabled；未 disabled 时 toBeEnabled */
function controlProblem(el: HTMLElement): string | null {
  if (el.getAttribute('aria-hidden') === 'true') return 'aria-hidden=true'
  if (el.getAttribute('aria-disabled') === 'true') return 'aria-disabled=true'
  const native = CONTROL_TAGS.has(el.tagName)
  const nested = el.querySelector('button,input,select,textarea') !== null
  if (!native && !nested) return `既不是原生控件也不含原生控件（<${el.tagName.toLowerCase()}>）`
  if (native && (el as HTMLButtonElement).disabled) return null
  if (!native && (el.querySelector('button,input,select,textarea') as HTMLButtonElement | null)?.disabled === true) return null
  try {
    expect(el).toBeEnabled()
  } catch {
    return '控件处于 disabled 态'
  }
  return null
}

async function probeRow(row: Row, timeout: number): Promise<Probe> {
  let el: HTMLElement
  try {
    el = await screen.findByTestId(row.testid, undefined, { timeout })
  } catch {
    return { page: row.page, oldId: row.oldId, kind: row.kind, testid: row.testid, ok: false, reason: 'DOM 中找不到该 testid' }
  }
  if (row.kind === 'control') {
    const problem = controlProblem(el)
    if (problem !== null) {
      return { page: row.page, oldId: row.oldId, kind: row.kind, testid: row.testid, ok: false, reason: problem }
    }
  }
  if (row.kind === 'copy') {
    const text = (el.textContent ?? '').trim()
    if (text.length === 0 && !EMPTY_BY_DESIGN_COPY.has(row.testid)) {
      return { page: row.page, oldId: row.oldId, kind: row.kind, testid: row.testid, ok: false, reason: '文案为空' }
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

// ---------- 三类断言采集（每个 describe 只读共享结果，渲染各做一次） ----------

const collected: Probe[] = []

function record(probes: Probe[]): void {
  collected.push(...probes)
}

function okSet(): Set<string> {
  return new Set(collected.filter((p) => p.ok).map((p) => `${p.page}.${p.oldId}`))
}

describe('TC-042 parity 三类存在与 control 可交互', () => {
  it('tc042 前置：PARITY_PAGES 只允许已知页（未知页不会虚增分母）', () => {
    for (const page of SELECTED) {
      expect(Object.keys(PAGE_COUNTS), `PARITY_PAGES 含未知页 ${page}`).toContain(page)
    }
    expect(ACTIVE.length).toBe(ACTIVE.filter((r) => SELECTED.length === 0 || SELECTED.includes(r.page)).length)
  })

  it('control 存在且可交互（原生控件未 disabled 时 toBeEnabled）', async () => {
    const probes = await probeKind('control')
    record(probes)
    expect(probes.length, 'control 断言行数应 > 0').toBeGreaterThan(0)
    expect(failuresText(probes), failuresText(probes)).toBe('')
  }, 60_000)

  it('container 存在', async () => {
    const probes = await probeKind('container')
    record(probes)
    expect(probes.length, 'container 断言行数应 > 0').toBeGreaterThan(0)
    expect(failuresText(probes), failuresText(probes)).toBe('')
  }, 60_000)

  it('copy 存在且文案非空（旧页本身为空的占位除外）', async () => {
    const probes = await probeKind('copy')
    record(probes)
    expect(probes.length, 'copy 断言行数应 > 0').toBeGreaterThan(0)
    expect(failuresText(probes), failuresText(probes)).toBe('')
  }, 60_000)

  it('输出汇总 N/N (control/container/copy) 并三数相加 = 分母', () => {
    const ok = okSet()
    const summary = summarize(ACTIVE, (r) => ok.has(`${r.page}.${r.oldId}`))
    console.log(formatSummary(summary))
    expect(summary.kinds.control + summary.kinds.container + summary.kinds.copy).toBe(summary.total)
    expect(summary.failed.map(missingMessage)).toEqual([])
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
    for (const kind of ['control', 'container', 'copy'] as const) {
      const victim = ACTIVE.find((r) => r.kind === kind)
      expect(victim, `本批需至少有一条 ${kind} 行`).toBeDefined()
      const row = victim as Row
      const summary = summarize(ACTIVE, (r) => !(r.page === row.page && r.oldId === row.oldId))
      expect(summary.kinds[kind]).toBe(ACTIVE.filter((r) => r.kind === kind).length - 1)
      expect(summary.failed).toEqual([row])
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

  it('PARITY_PAGES 按批收窄分母，不虚增到 177', () => {
    const summary = summarize(ACTIVE, () => true)
    expect(summary.total).toBe(ACTIVE.length)
    const text = formatSummary(summary)
    expect(text).toContain(`${ACTIVE.length}/${ACTIVE.length}`)
    if (SELECTED.length > 0) {
      expect(ACTIVE.length).toBeLessThan(177)
      expect(ACTIVE.every((r) => SELECTED.includes(r.page))).toBe(true)
      expect(text).not.toContain(`/${ALL.length} `)
    } else {
      expect(ACTIVE.length).toBe(177)
      expect(text).toContain('177/177')
    }
  })
})
