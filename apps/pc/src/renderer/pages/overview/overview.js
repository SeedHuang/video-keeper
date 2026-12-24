import { api, el, escapeHtml, fmtBytes, getJson, promptDialog, setError } from '../../ui/ui.js'
import { badge } from '../../ui/badge.js'
import { mountPanelHead } from '../../ui/panel.js'
import { mountSidebar } from '../../ui/shell.js'
import { mountStats } from '../../ui/stat.js'
import { mountTable, nameCell } from '../../ui/table.js'

mountSidebar('sidebar', { active: 'overview', foot: '<b>本地库</b><br /><span id="side-root">—</span>' })

mountStats('cards', [
  { id: 'stat-ip', label: '作品', hint: '按作品归并的物料组', tone: 'cyan', goto: '../library/index.html?view=byIp' },
  { id: 'stat-file', label: '文件', hint: '视频 / 音频 / 字幕 / 歌词', goto: '../library/index.html?view=byFile' },
  { id: 'stat-used', label: '已用', value: '0 B', hint: '磁盘占用', hintId: 'stat-used-hint', goto: '../library/index.html' },
  { id: 'stat-pending', label: '待确认', hint: '抓取结果待确认', tone: 'yellow' },
])

mountPanelHead('head-recent', {
  title: '最近入库',
  countId: 'recent-count',
  actions: '<a class="btn sm ghost" href="../library/index.html">查看全部</a>',
})
mountPanelHead('head-tasks', { title: '后台任务', actions: '<a class="btn sm ghost" href="../crawler/index.html">全部</a>' })
mountPanelHead('head-sync', { title: '同步与设备', actions: '<a class="btn sm ghost" href="../sync/index.html">管理</a>' })
mountPanelHead('head-storage', { title: '存储', actions: '<a class="btn sm ghost" href="../library/index.html">资源</a>' })
mountPanelHead('head-quick', { title: '快捷动作' })

const recentTable = mountTable('table-recent', {
  // 空态带「去资源页」链接，节点写在 HTML 里，这里只交给组件控制显隐
  empty: el('recent-empty'),
  columns: [
    {
      title: '名称',
      width: '52%',
      cell: (row) => nameCell({ title: row.path.split('/').pop(), meta: row.path }),
    },
    { title: '类型', width: '14%', cell: (row) => badge(row.kind) },
    { title: '大小', width: '16%', num: true, cell: (row) => fmtBytes(row.size_bytes) },
    { title: '时间', width: '18%', cell: (row) => escapeHtml(new Date(row.updated_at).toLocaleString()) },
  ],
  onRowClick: (row) => {
    location.href = `../library/index.html?path=${encodeURIComponent(row.path)}`
  },
})

function setText(id, text) {
  const node = el(id)
  if (node !== null) node.textContent = text
}

function stamp() {
  const now = new Date()
  setText('topbar-meta', `上次刷新 ${now.toLocaleTimeString('zh-CN', { hour12: false })}`)
}

async function load() {
  const cfg = (await getJson('/api/config', {})) ?? {}
  const root = cfg.resourceRoot ?? cfg.settings?.resourcePath
  setText('side-root', root ?? '未选择目录')
  if (!root) {
    el('guide').classList.add('show')
    el('cards').hidden = true
    el('body').hidden = true
    return
  }
  el('guide').classList.remove('show')
  el('cards').hidden = false
  el('body').hidden = false
  stamp()

  try {
    const summary = (await getJson('/api/library/summary', {})) ?? {}
    setText('stat-ip', String(summary.ipCount ?? 0))
    setText('stat-file', String(summary.fileCount ?? 0))
    setText('stat-used', fmtBytes(summary.usedBytes ?? 0))
    setText('stat-pending', String(summary.pendingResults ?? 0))
    setText(
      'stat-used-hint',
      summary.diskTotalBytes ? `磁盘 ${fmtBytes(summary.diskTotalBytes)}` : '磁盘占用',
    )
    setText(
      'storage',
      `已用 ${fmtBytes(summary.usedBytes ?? 0)} · 可释放 ${fmtBytes(summary.reclaimableBytes ?? 0)}`,
    )
  } catch {
    setError('recent-err', '统计加载失败，可重试')
  }

  try {
    const list = (await getJson('/api/library/files?onlyProbed=1&sort=updated&pageSize=10', {})) ?? {}
    const items = list.items ?? []
    recentTable.setRows(items)
    setText('recent-count', String(items.length))
  } catch {
    setError('recent-err', '最近入库加载失败')
  }
}

// 从资源页导入后切回概览：聚焦即重载，不用手动刷新
window.addEventListener('focus', () => {
  void load()
})

el('refresh').addEventListener('click', () => void load())
el('add-file').addEventListener('click', () => {
  location.href = '../library/index.html'
})
// 统计卡即入口：作品 → 资源页按作品，文件 → 按文件（ui/pc/pages/overview/index.md 三、统计卡）
for (const card of document.querySelectorAll('.stat[data-goto]')) {
  card.addEventListener('click', () => {
    location.href = card.dataset.goto
  })
}
el('quick-add').addEventListener('click', () => {
  location.href = '../library/index.html'
})
el('quick-open').addEventListener('click', async () => {
  const cfg = (await getJson('/api/config', {})) ?? {}
  const root = cfg.resourceRoot ?? cfg.settings?.resourcePath
  if (!root) return
  if (window.keeper?.shell?.openPath) await window.keeper.shell.openPath(root)
})
el('pick-dir').addEventListener('click', async () => {
  // 优先系统目录选择器；没有 preload 时才退回页内输入框，不用原生 prompt
  const picked = window.keeper?.file?.pickFolder
    ? await window.keeper.file.pickFolder()
    : await promptDialog({
        title: '选择资源目录',
        message: '输入资源目录的绝对路径',
        placeholder: 'D:\\Media',
        okText: '确定',
      })
  if (typeof picked !== 'string' || picked === '') return
  const res = await api('/api/config/resource-root', {
    method: 'POST',
    body: JSON.stringify({ path: picked }),
  })
  const body = await res.json()
  if (!res.ok) {
    setError('guide-err', body.message ?? '目录不可用')
    return
  }
  location.reload()
})
el('new-dir').addEventListener('click', () => {
  setError('guide-err', '请在系统对话框里新建目录后回到这里选择')
})

void load()
