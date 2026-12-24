/**
 * 分页条组件：上一页 / 第 x / y 页 · 共 n 条 / 下一页。
 * 只有一页时整条隐藏；首页禁用「上一页」，末页禁用「下一页」。
 *
 *   const pager = mountPager('pager-jobs', { pageSize: 20, onChange: (page) => load(page) })
 *   state.page = pager.update(state.page, total)   // 用返回值纠正越界页
 */

import { btn } from './button.js'

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

export function mountPager(host, { pageSize = 20, onChange } = {}) {
  const root = hostOf(host)
  if (root === null) throw new Error(`pager host not found: ${host}`)
  root.classList.add('pager')
  root.innerHTML =
    btn({ label: '上一页', attrs: 'data-pager="prev"' }) +
    '<span class="pager-info">—</span>' +
    btn({ label: '下一页', attrs: 'data-pager="next"' })

  const info = root.querySelector('.pager-info')
  const prev = root.querySelector('[data-pager="prev"]')
  const next = root.querySelector('[data-pager="next"]')
  let page = 1
  let pages = 1

  const go = (target) => {
    if (target < 1 || target > pages || target === page) return
    page = target
    if (typeof onChange === 'function') onChange(target)
  }
  prev.addEventListener('click', () => go(page - 1))
  next.addEventListener('click', () => go(page + 1))

  return {
    get page() {
      return page
    },
    update(nextPage, total) {
      const count = Number(total) || 0
      pages = Math.max(1, Math.ceil(count / pageSize))
      page = Math.min(Math.max(1, Number(nextPage) || 1), pages)
      root.hidden = count <= pageSize
      info.textContent = `第 ${page} / ${pages} 页 · 共 ${count} 条`
      prev.disabled = page <= 1
      next.disabled = page >= pages
      return page
    },
  }
}
