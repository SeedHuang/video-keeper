import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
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
