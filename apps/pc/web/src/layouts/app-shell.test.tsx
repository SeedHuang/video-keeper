import { describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import AppShell from './app-shell'
import { navGroupOf } from './menu'

function renderAt(hash: string) {
  window.location.hash = hash
  return render(
    <HashRouter>
      <Routes>
        <Route path="/" element={<AppShell />}>
          <Route path="/overview" element={<div>概览页</div>} />
          <Route path="/library" element={<div>资源页</div>} />
          <Route path="/uploads" element={<div>上传中心页</div>} />
          <Route path="/ip-sync" element={<div>IP 同步页</div>} />
          <Route path="/crawler" element={<div>抓取页</div>} />
          <Route path="/recipes" element={<div>配方页</div>} />
          <Route path="/sync" element={<div>同步页</div>} />
          <Route path="/settings" element={<div>设置页</div>} />
          <Route path="/login" element={<div>登录页</div>} />
        </Route>
      </Routes>
    </HashRouter>,
  )
}

describe('TC-047 壳层单例与侧栏高亮', () => {
  it('只有 1 个 app-shell，且 /recipes 仍归 crawler 组（但侧栏不渲染抓取）', () => {
    renderAt('#/overview')
    expect(document.querySelectorAll('[data-testid=app-shell]').length).toBe(1)
    expect(navGroupOf('/recipes')).toBe('crawler')
    expect(navGroupOf('/uploads')).toBe('uploads')
    expect(navGroupOf('/ip-sync')).toBe('ip-sync')
    expect(screen.queryByTestId('nav.crawler')).toBeNull()
  })

  it('侧栏选中项随路由变化', () => {
    renderAt('#/library')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'true')
  })

  it('/recipes 不高亮任何项（抓取入口已隐藏）', () => {
    renderAt('#/recipes')
    expect(screen.queryByTestId('nav.crawler')).toBeNull()
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByTestId('nav.ip-sync')).toHaveAttribute('aria-selected', 'false')
  })

  it('/overview 时高亮「概览」', () => {
    renderAt('#/overview')
    expect(screen.getByTestId('nav.overview')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'false')
  })
})

async function renderSettled(hash: string) {
  renderAt(hash)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('R-21 壳层按路由输出 page.sidebar / page.topbar-meta', () => {
  it('/library 输出 library.sidebar 与 library.topbar-meta', async () => {
    await renderSettled('#/library')
    expect(screen.getByTestId('library.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('library.topbar-meta')).toBeInTheDocument()
    expect(screen.queryByTestId('overview.sidebar')).toBeNull()
  })

  it('/ip-sync 输出 ip-sync.sidebar 与 ip-sync.topbar-meta', async () => {
    await renderSettled('#/ip-sync')
    expect(screen.getByTestId('ip-sync.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('ip-sync.topbar-meta')).toBeInTheDocument()
    expect(screen.getByTestId('nav.ip-sync')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByTestId('library.sidebar')).toBeNull()
  })

  it('/sync 下前缀随路由变', async () => {
    await renderSettled('#/sync')
    expect(screen.getByTestId('sync.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('sync.topbar-meta')).toBeInTheDocument()
    expect(screen.queryByTestId('library.sidebar')).toBeNull()
  })

  it('/login 等非壳层页不输出页级 testid', async () => {
    await renderSettled('#/login')
    expect(document.querySelectorAll('.sidebar').length).toBe(1)
    expect(document.querySelector('.sidebar')?.getAttribute('data-testid')).toBeNull()
    expect(document.querySelector('.topbar')?.getAttribute('data-testid')).toBeNull()
  })
})

describe('TC-SET-01 侧栏导航项与「设置」', () => {
  it('导航六项可见（含 IP 同步）且不渲染抓取；上传中心在 IP 同步之前', () => {
    renderAt('#/overview')
    for (const key of ['overview', 'library', 'uploads', 'ip-sync', 'sync', 'settings']) {
      expect(screen.getByTestId(`nav.${key}`)).toBeInTheDocument()
    }
    expect(screen.queryByTestId('nav.crawler')).toBeNull()
    expect(screen.getByTestId('nav.uploads')).toHaveTextContent('上传中心')
    expect(screen.getByTestId('nav.ip-sync')).toHaveTextContent('IP 同步')
    expect(screen.getByTestId('nav.settings')).toHaveTextContent('设置')
    const order = ['nav.uploads', 'nav.ip-sync', 'nav.sync'].map((id) => screen.getByTestId(id))
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(navGroupOf('/settings')).toBe('settings')
  })

  it('/settings 高亮「设置」且其余项不高亮', () => {
    renderAt('#/settings')
    expect(screen.getByTestId('nav.settings')).toHaveAttribute('aria-selected', 'true')
    for (const key of ['overview', 'library', 'uploads', 'ip-sync', 'sync']) {
      expect(screen.getByTestId(`nav.${key}`)).toHaveAttribute('aria-selected', 'false')
    }
  })

  it('/uploads 高亮「上传中心」且资源不高亮', () => {
    renderAt('#/uploads')
    expect(screen.getByTestId('nav.uploads')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'false')
  })

  it.each(['/overview', '/library', '/uploads', '/ip-sync', '/crawler', '/sync', '/recipes'])(
    '%s 不高亮「设置」；隐藏路由 /crawler、/recipes 无抓取项也不误选其它项',
    (path) => {
      renderAt(`#${path}`)
      expect(screen.getByTestId('nav.settings')).toHaveAttribute('aria-selected', 'false')
      if (path === '/crawler' || path === '/recipes') {
        expect(screen.queryByTestId('nav.crawler')).toBeNull()
        expect(screen.getByTestId('nav.overview')).toHaveAttribute('aria-selected', 'false')
        expect(screen.getByTestId('nav.ip-sync')).toHaveAttribute('aria-selected', 'false')
      }
    },
  )
})

describe('TC-SET-04 /settings 输出 settings.sidebar 与 settings.topbar-meta', () => {
  it('/settings 输出页级 testid 且侧栏高亮「设置」', async () => {
    await renderSettled('#/settings')
    expect(screen.getByTestId('settings.sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('settings.topbar-meta')).toBeInTheDocument()
    expect(screen.getByTestId('nav.settings')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByTestId('overview.sidebar')).toBeNull()
  })
})
