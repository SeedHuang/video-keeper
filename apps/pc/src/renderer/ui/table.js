/**
 * 表格组件：列定义管表头，行数据管表体，空数组时显示空态。
 * 表格结构、多选列、空态位置只在这里定义，页面只提交列与行。
 *
 *   const table = mountTable('table-jobs', {
 *     columns: [{ title: '任务', cell: (row) => escapeHtml(row.id) }],
 *     empty: '还没有抓取任务',          // 也可以传页面上已有的空态节点（概览页空态带链接）
 *     selectable: true,                 // 首列复选框 + 表头全选（半选态）
 *     rowKey: (row) => row.id,          // 默认 row.id
 *     onSelectionChange(rows, keys), onRowClick(row, event), onRowDblClick(row, event)
 *   })
 *   table.setRows(items)                // 空数组即切到空态
 */

import { escapeHtml } from './ui.js'

const hostOf = (host) => (typeof host === 'string' ? document.getElementById(host) : host)

/** 双行单元格：标题（可带年份）+ 副标题（ID / 路径），列表里的名称列都走它 */
export function nameCell({ title = '', year = '', meta = '' } = {}) {
  const yearHtml = year === '' || year === null || year === undefined ? '' : `<span class="year">${escapeHtml(year)}</span>`
  const metaHtml = meta === '' || meta === null || meta === undefined ? '' : `<div class="meta">${escapeHtml(meta)}</div>`
  return `<div class="name">${escapeHtml(title)}${yearHtml}</div>${metaHtml}`
}

export function mountTable(host, options = {}) {
  const root = hostOf(host)
  if (root === null) throw new Error(`table host not found: ${host}`)

  let columns = options.columns ?? []
  let selectable = options.selectable === true
  const rowKey = options.rowKey ?? ((row) => row.id)
  const selected = new Map()
  let rows = []

  const table = document.createElement('table')
  table.innerHTML = '<thead></thead><tbody></tbody>'
  root.innerHTML = ''
  root.append(table)
  const head = table.tHead
  const body = table.tBodies[0]

  // 空态只负责显隐：文案由页面给（字符串）或页面自己写（节点，如带链接的空态）
  let emptyNode = null
  if (typeof options.empty === 'string') {
    emptyNode = document.createElement('p')
    emptyNode.className = 'empty'
    emptyNode.textContent = options.empty
    root.append(emptyNode)
  } else if (options.empty instanceof HTMLElement) {
    emptyNode = options.empty
    // 页面自己 new 出来的空态节点还没进 DOM：挂到表格容器里，否则空列表永远看不到提示
    if (emptyNode.parentElement === null) root.append(emptyNode)
  }

  function notify() {
    if (typeof options.onSelectionChange === 'function') {
      options.onSelectionChange([...selected.values()], [...selected.keys()])
    }
  }

  function syncSelectAll() {
    const all = head.querySelector('input')
    if (all === null) return
    const keys = rows.map((row) => String(rowKey(row)))
    const picked = keys.filter((key) => selected.has(key)).length
    all.checked = keys.length > 0 && picked === keys.length
    all.indeterminate = picked > 0 && picked < keys.length
  }

  function paintSelection() {
    for (const tr of body.querySelectorAll('tr')) {
      const on = selected.has(tr.dataset.rowId)
      tr.classList.toggle('sel', on)
      const box = tr.querySelector('input')
      if (box !== null) box.checked = on
    }
    syncSelectAll()
  }

  function renderHead() {
    const cells = []
    if (selectable) cells.push('<th class="sel"><input type="checkbox" aria-label="全选" /></th>')
    for (const column of columns) {
      const cls = column.num === true ? ' class="num"' : ''
      const width = typeof column.width === 'string' ? ` style="width:${escapeHtml(column.width)}"` : ''
      cells.push(`<th${cls}${width}>${escapeHtml(column.title ?? '')}</th>`)
    }
    head.innerHTML = `<tr>${cells.join('')}</tr>`
    const all = head.querySelector('input')
    if (all === null) return
    all.addEventListener('change', () => {
      for (const row of rows) {
        const key = String(rowKey(row))
        if (all.checked) selected.set(key, row)
        else selected.delete(key)
      }
      paintSelection()
      notify()
    })
  }

  function rowHtml(row) {
    const key = String(rowKey(row))
    const cells = []
    if (selectable) {
      cells.push(`<td class="sel"><input type="checkbox" aria-label="选择"${selected.has(key) ? ' checked' : ''} /></td>`)
    }
    for (const column of columns) {
      const cls = column.num === true ? ' class="num"' : ''
      const value = typeof column.cell === 'function' ? column.cell(row) : ''
      cells.push(`<td${cls}>${value ?? ''}</td>`)
    }
    return `<tr data-row-id="${escapeHtml(key)}">${cells.join('')}</tr>`
  }

  /** 行集变了就把不在当前行集里的 key 从选中里摘掉，避免翻页后批量动作带上看不见的行 */
  function pruneSelection() {
    const keys = new Set(rows.map((row) => String(rowKey(row))))
    let removed = false
    for (const key of [...selected.keys()]) {
      if (keys.has(key)) continue
      selected.delete(key)
      removed = true
    }
    if (removed) notify()
  }

  function setRows(next) {
    rows = next ?? []
    body.innerHTML = rows.map(rowHtml).join('')
    if (emptyNode !== null) emptyNode.hidden = rows.length > 0
    pruneSelection()
    syncSelectAll()
  }

  function rowOf(target) {
    const tr = target instanceof HTMLElement ? target.closest('tr') : null
    if (tr === null || tr.parentElement !== body) return null
    const key = tr.dataset.rowId
    return rows.find((row) => String(rowKey(row)) === key) ?? null
  }

  body.addEventListener('change', (event) => {
    const input = event.target
    if (!(input instanceof HTMLInputElement) || input.type !== 'checkbox') return
    const tr = input.closest('tr')
    const row = rowOf(input)
    if (row === null) return
    const key = String(rowKey(row))
    if (input.checked) selected.set(key, row)
    else selected.delete(key)
    if (tr !== null) tr.classList.toggle('sel', input.checked)
    syncSelectAll()
    notify()
  })

  body.addEventListener('click', (event) => {
    if (event.target instanceof HTMLInputElement) return
    const row = rowOf(event.target)
    if (row !== null && typeof options.onRowClick === 'function') options.onRowClick(row, event)
  })

  body.addEventListener('dblclick', (event) => {
    if (event.target instanceof HTMLInputElement) return
    const row = rowOf(event.target)
    if (row !== null && typeof options.onRowDblClick === 'function') options.onRowDblClick(row, event)
  })

  renderHead()

  function resetSelection() {
    if (selected.size === 0) return
    selected.clear()
    paintSelection()
    notify()
  }

  return {
    setRows,
    /** 换列：资源页三个视图共用一张表，列随视图切换；同时可切多选列 */
    setColumns(next, { selectable: nextSelectable } = {}) {
      columns = next ?? []
      if (nextSelectable !== undefined) selectable = nextSelectable === true
      renderHead()
      // 旧行是按旧列渲染的，不能拿新列硬套：行与选中一起清空，由页面用新数据 setRows
      setRows([])
      resetSelection()
    },
    selectedRows: () => [...selected.values()],
    selectedKeys: () => [...selected.keys()],
    clearSelection: resetSelection,
    unselect(key) {
      if (!selected.delete(String(key))) return
      paintSelection()
      notify()
    },
    get rows() {
      return rows
    },
  }
}
