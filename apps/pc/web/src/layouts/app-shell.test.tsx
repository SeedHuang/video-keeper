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
          <Route path="/recipes" element={<div>配方页</div>} />
          <Route path="/sync" element={<div>同步页</div>} />
          <Route path="/login" element={<div>登录页</div>} />
        </Route>
      </Routes>
    </HashRouter>,
  )
}

describe('TC-047 壳层单例与侧栏高亮', () => {
  it('只有 1 个 app-shell，且 /recipes 归「抓取」', () => {
    renderAt('#/overview')
    expect(document.querySelectorAll('[data-testid=app-shell]').length).toBe(1)
    expect(navGroupOf('/recipes')).toBe('crawler')
    expect(navGroupOf('/overview')).toBe('overview')
  })

  it('侧栏选中项随路由变化', () => {
    renderAt('#/library')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'true')
  })

  it('/recipes 时高亮「抓取」且资源不高亮', () => {
    renderAt('#/recipes')
    expect(screen.getByTestId('nav.crawler')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('nav.library')).toHaveAttribute('aria-selected', 'false')
  })

  it('/overview 时高亮「概览」', () => {
    renderAt('#/overview')
    expect(screen.getByTestId('nav.overview')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('nav.crawler')).toHaveAttribute('aria-selected', 'false')
  })
})

/** 渲染并冲掉 antd Menu 的挂载后异步更新，避免 act(...) 警告 */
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
