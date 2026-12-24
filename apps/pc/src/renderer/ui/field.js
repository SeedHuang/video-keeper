/**
 * 表单字段组件：label + 控件 + 提示，静态表单与 formDialog 共用同一份结构。
 *
 *   mountFields('fields-login', [
 *     { id: 'username', label: '用户名', control: '<div class="inp"><input id="username" autocomplete="username" /></div>' },
 *   ])
 *
 * label / control / hint 都是页面给的 HTML 片段（静态文案可直接写 <b>）；
 * 动态文本由调用方先 escapeHtml 再传进来。
 */

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

export function field({ id = '', label = '', control = '', hint = '', hintId = '', hintHidden = false } = {}) {
  const forAttr = id === '' ? '' : ` for="${id}"`
  const hintAttr = `${hintId === '' ? '' : ` id="${hintId}"`}${hintHidden ? ' hidden' : ''}`
  return (
    `<div class="field"><label${forAttr}>${label}</label>` +
    control +
    (hint === '' ? '' : `<p class="hintline"${hintAttr}>${hint}</p>`) +
    '</div>'
  )
}

export function mountFields(host, fields = []) {
  const root = hostOf(host)
  if (root === null) throw new Error(`fields host not found: ${host}`)
  root.innerHTML = fields.map((item) => field(item)).join('')
  return {
    /** 按 id 拿控件，省得页面再写一遍 document.getElementById */
    node(id) {
      return root.querySelector(`#${id}`)
    },
  }
}
