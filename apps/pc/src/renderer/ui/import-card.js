/**
 * 导入进度卡组件：复制进度、文件状态、取消按钮的卡片结构只在这里。
 *   renderImportCards('imports-list', tasks)
 * 取消按钮只带 data-cancel，点击由页面的事件委托接（library.js）。
 */

import { btn } from './button.js'
import { escapeHtml, fmtBytes } from './ui.js'

const PHASE_LABEL = {
  copying: '复制中',
  indexing: '建立索引',
  probing: '探测元数据',
  done: '完成',
  canceled: '已取消',
  failed: '失败',
}

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

function percentOf(task) {
  if (task.totalBytes <= 0) return task.phase === 'done' ? 100 : 0
  return Math.min(100, Math.round((task.copiedBytes / task.totalBytes) * 100))
}

export function renderImportCards(host, tasks = []) {
  const root = hostOf(host)
  if (root === null) throw new Error(`import cards host not found: ${host}`)
  root.innerHTML = tasks
    .slice(0, 3)
    .map((task) => {
      const percent = percentOf(task)
      const files = task.files
        .map((file) => {
          const cls = file.status === 'done' ? 'ok' : file.status === 'failed' ? 'bad' : ''
          const reason = file.reason === null ? '' : ` · ${file.reason}`
          return `<span class="import-file ${cls}">${escapeHtml(file.name)} · ${escapeHtml(file.status)}${escapeHtml(reason)}</span>`
        })
        .join('')
      const cancel =
        task.phase === 'copying' ? btn({ label: '取消', attrs: `data-cancel="${escapeHtml(task.id)}"` }) : ''
      const error = task.error === null ? '' : ` · ${escapeHtml(task.error)}`
      const probeError = task.probeError ? ` · 探测失败：${escapeHtml(task.probeError)}` : ''
      return (
        '<div class="import-card">' +
        `<div class="meta">${PHASE_LABEL[task.phase] ?? task.phase} · ${percent}%（${fmtBytes(task.copiedBytes)} / ${fmtBytes(task.totalBytes)}）${error}${probeError}</div>` +
        `<div class="import-bar"><i style="width:${percent}%"></i></div>` +
        `<div class="import-files">${files}</div>` +
        cancel +
        '</div>'
      )
    })
    .join('')
}
