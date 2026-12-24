import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import Login from './pages/login'

describe('TC-001 骨架可渲染', () => {
  it('login 占位页挂载且带 testid', () => {
    // jsdom 默认 location 为 "/"，HashRouter 需先给 hash 才能匹配 /login
    window.location.hash = '#/login'
    render(
      <HashRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </HashRouter>,
    )
    expect(screen.getByTestId('page.login')).toBeInTheDocument()
  })
})
