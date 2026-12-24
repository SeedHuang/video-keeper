/**
 * 筹码组组件：一组单选 chip（可带计数），选中态、点击与计数更新只在这里。
 *
 *   const chips = mountChips('role-chips', {
 *     items: [{ value: 'all', label: '全部', count: 0 }, { value: 'actor', label: '演员', count: 0 }],
 *     value: 'all',
 *     onChange: (value) => { … },
 *   })
 *   chips.setCounts({ all: 12, actor: 5 })   // 计数按 value 对齐
 */

import { escapeHtml } from './ui.js'

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

export function mountChips(host, { items = [], value, onChange } = {}) {
  const root = hostOf(host)
  if (root === null) throw new Error(`chips host not found: ${host}`)

  let list = items.map((item) => ({ ...item }))
  let current = value ?? list[0]?.value ?? ''

  const render = () => {
    root.innerHTML = list
      .map((item) => {
        const active = item.value === current ? ' active' : ''
        const count = item.count === undefined ? '' : ` <b>${Number(item.count) || 0}</b>`
        return `<button class="chip${active}" data-value="${escapeHtml(item.value)}" aria-pressed="${item.value === current}">${escapeHtml(item.label)}${count}</button>`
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
    const target = event.target instanceof HTMLElement ? event.target.closest('.chip') : null
    if (target === null || !root.contains(target)) return
    select(target.dataset.value ?? '')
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
    /** counts: { [value]: number }，缺省按 0 显示 */
    setCounts(counts) {
      list = list.map((item) => ({ ...item, count: counts[item.value] ?? 0 }))
      render()
    },
  }
}
