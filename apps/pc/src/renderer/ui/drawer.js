/**
 * 抽屉组件：抽屉外壳（标题 / 副标题 / 关闭按钮）与开关逻辑只在这里，
 * 页面只保留 `<aside class="drawer" id="…"><div class="drawer-body">…</div><div class="drawer-foot">…</div></aside>`。
 *
 *   const drawer = mountDrawer('drawer', { title: '配方', subtitle: 'YAML 源' })
 *   drawer.open({ title: '编辑配方', subtitle: 'YAML 源' })
 *   drawer.close()
 *
 * Esc 关闭；onEsc 返回 false 可拦下这一次（资源页要先清勾选再关抽屉）。
 */

import { btnNode } from './button.js'

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

export function mountDrawer(host, { title = '', subtitle = '', closeText = '关闭', onEsc, onBeforeClose, onClose } = {}) {
  const root = hostOf(host)
  if (root === null) throw new Error(`drawer host not found: ${host}`)

  let lastFocus = null
  const body = root.querySelector('.drawer-body')
  const foot = root.querySelector('.drawer-foot')

  const head = document.createElement('div')
  head.className = 'drawer-head'
  const heading = document.createElement('div')
  const titleNode = document.createElement('h3')
  const subNode = document.createElement('div')
  subNode.className = 's'
  heading.append(titleNode, subNode)
  const closeNode = btnNode({ label: closeText })
  closeNode.classList.add('x')
  head.append(heading, closeNode)

  // 正文与页脚是页面自己的节点：搬进新外壳，节点上的监听与已填内容都保留
  root.innerHTML = ''
  root.append(head)
  if (body !== null) root.append(body)
  if (foot !== null) root.append(foot)

  root.classList.add('drawer')
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-hidden', 'true')

  const setSubtitle = (text) => {
    subNode.textContent = text
    subNode.hidden = text === ''
  }
  titleNode.textContent = title
  setSubtitle(subtitle)

  const isOpen = () => root.classList.contains('on')
  const close = () => {
    if (!isOpen()) return
    root.classList.remove('on')
    root.setAttribute('aria-hidden', 'true')
    if (lastFocus instanceof HTMLElement) lastFocus.focus()
    if (typeof onClose === 'function') onClose()
  }
  /** 关闭请求：页面可先用 onBeforeClose 拦下（如「有未保存修改」），返回 false 即不关 */
  const requestClose = () => {
    if (typeof onBeforeClose === 'function' && onBeforeClose() === false) return
    close()
  }
  const open = ({ title: nextTitle, subtitle: nextSubtitle } = {}) => {
    lastFocus = document.activeElement
    if (nextTitle !== undefined) titleNode.textContent = nextTitle
    if (nextSubtitle !== undefined) setSubtitle(nextSubtitle)
    root.classList.add('on')
    root.setAttribute('aria-hidden', 'false')
    const target = root.querySelector('.drawer-body input, .drawer-body select, .drawer-body textarea, .drawer-foot button')
    if (target instanceof HTMLElement) target.focus()
  }

  closeNode.addEventListener('click', requestClose)
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return
    if (typeof onEsc === 'function' && onEsc() === false) return
    requestClose()
  })

  return { root, open, close, requestClose, isOpen, setSubtitle }
}
