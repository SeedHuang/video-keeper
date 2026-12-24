/**
 * 抽屉内列表行组件：左侧内容 + 右侧灰字，`.mrow` 结构只在这里。
 *   listRow('<span>文件名</span>', '1.2 GB')
 */

export function listRow(left, right = '') {
  return `<div class="mrow">${left}${right === '' ? '' : `<span class="grow">${right}</span>`}</div>`
}
