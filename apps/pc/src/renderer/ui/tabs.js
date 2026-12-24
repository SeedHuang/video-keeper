/**
 * 页签组件：页签 + 计数占位 + 选中态，点击切换交给 onChange。
 *
 *   const tabs = mountTabs('tabs', { items: [{ value: 'jobs', label: '任务' }, …], value: 'jobs', onChange: … })
 *   tabs.setCount('jobs', 3)   // 计数没有时传 '—'
 */

import { escapeHtml } from './ui.js'

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

export function mountTabs(host, { items = [], value, onChange } = {}) {
  const root = hostOf(host)
  if (root === null) throw new Error(`tabs host not found: ${host}`)

  let current = value ?? items[0]?.value ?? ''
  // 计数单独存：切页签重画按钮时不能把已加载的计数清回「—」
  const counts = new Map()

  const render = () => {
    root.innerHTML = items
      .map((item) => {
        const active = item.value === current ? ' active' : ''
        const count = counts.get(item.value) ?? '—'
        return `<button class="tab${active}" role="tab" aria-selected="${item.value === current}" tabindex="${item.value === current ? '0' : '-1'}" data-tab="${escapeHtml(item.value)}">${escapeHtml(item.label)} <span class="count" data-count="${escapeHtml(count)}">${escapeHtml(count)}</span></button>`
      })
      .join('')
  }

  const select = (next) => {
    if (next === current) return
    current = next
    render()
    if (typeof onChange === 'function') onChange(next)
  }

  root.addEventListener('click', (event) => {
    const target = event.target instanceof HTMLElement ? event.target.closest('.tab') : null
    if (target === null || !root.contains(target)) return
    select(target.dataset.tab ?? '')
  })

  render()

  return {
    get value() {
      return current
    },
    setValue(next) {
      if (next === current) return
      current = next
      render()
    },
    /** 计数文案：数字或 '—'；同时写回 data-count，样式与旧页面一致 */
    setCount(name, text) {
      counts.set(name, String(text))
      const button = root.querySelector(`[data-tab="${name}"]`)
      if (button === null) return
      const count = button.querySelector('.count')
      if (count === null) return
      count.textContent = String(text)
      count.dataset.count = String(text)
    },
  }
}
