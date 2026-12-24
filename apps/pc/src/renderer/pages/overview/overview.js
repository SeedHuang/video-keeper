import { api, el, escapeHtml, fmtBytes, getJson, promptDialog, setError, toast } from '../../ui/ui.js'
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
  { id: 'stat-pending', label: '待确认', hint: '抓取结果待确认', tone: 'yellow', goto: '../crawler/index.html?tab=pending' },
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
  // 每次刷新先清旧错误，避免上次失败的红字一直挂着
  setError('recent-err', '')

  try {
    const summary = (await getJson('/api/library/summary', {})) ?? {}
    setText('stat-ip', String(summary.ipCount ?? 0))
    setText('stat-file', String(summary.fileCount ?? 0))
    setText('stat-used', fmtBytes(summary.usedBytes ?? 0))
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

  // 任务卡与待确认卡和抓取页同源：都看 crawler overview，不再读恒为 0 的 library summary
  void loadCrawlerSummary()
  void loadSyncSummary()
}

async function loadCrawlerSummary() {
  const res = await api('/api/crawler/overview')
  if (res.status === 503) {
    setText('stat-pending', '—')
    setText('tasks', '抓取服务未启动')
    return
  }
  if (!res.ok) {
    setText('stat-pending', '—')
    setText('tasks', '抓取摘要加载失败')
    return
  }
  const body = await res.json()
  const counts = body.jobs ?? {}
  setText('stat-pending', String(body.pendingResults ?? 0))
  setText(
    'tasks',
    `运行 ${counts.running ?? 0} · 排队 ${counts.queued ?? 0} · 待确认 ${body.pendingResults ?? 0} · 失败 ${counts.failed ?? 0}`,
  )
}

async function loadSyncSummary() {
  let loggedIn = false
  try {
    const session = (await getJson('/api/auth/session', {})) ?? {}
    loggedIn = session.authenticated === true
  } catch {
    loggedIn = false
  }
  try {
    // 不能拿 getJson 的兜底 {} 当结果：接口失败会变成「0 台已绑定」
    const res = await api('/api/devices')
    if (!res.ok) {
      setText('sync', '同步摘要加载失败')
      return
    }
    const body = await res.json().catch(() => ({}))
    const devices = body.devices ?? body.items ?? []
    setText('sync', `${devices.length} 台已绑定 · ${loggedIn ? '本机已登录' : '未登录'}`)
  } catch {
    setText('sync', '同步摘要加载失败')
  }
}

// 从资源页导入后切回概览：聚焦即重载，不用手动刷新
window.addEventListener('focus', () => {
  void load()
})

el('refresh').addEventListener('click', () => void load())

/** 添加文件：有 preload 直接选文件并起导入，再跳资源页看进度；没有就退回资源页手动加 */
async function addFiles() {
  const pick = window.keeper?.file?.pickFiles
  if (!pick) {
    location.href = '../library/index.html'
    return
  }
  const paths = await pick()
  if (paths.length === 0) return
  const task = await window.keeper?.library?.importFiles(paths)
  if (task === null || task === undefined) {
    toast('导入服务没有响应，请到资源页重试', 'error')
    return
  }
  location.href = '../library/index.html'
}

el('add-file').addEventListener('click', () => void addFiles())
// 统计卡即入口：作品 → 资源页按作品，文件 → 按文件（ui/pc/pages/overview/index.md 三、统计卡）
for (const card of document.querySelectorAll('.stat[data-goto]')) {
  card.addEventListener('click', () => {
    location.href = card.dataset.goto
  })
}
el('quick-add').addEventListener('click', () => void addFiles())
el('quick-open').addEventListener('click', async () => {
  const cfg = (await getJson('/api/config', {})) ?? {}
  const root = cfg.resourceRoot ?? cfg.settings?.resourcePath
  if (!root) {
    toast('先选择资源目录', 'warn')
    return
  }
  const opened = window.keeper?.shell?.openPath ? await window.keeper.shell.openPath(root) : false
  if (!opened) toast('没能打开资源目录，请检查路径是否还存在', 'error')
})

/** 选择目录与新建目录走同一个系统选择器：pickFolder 本身就带创建目录能力 */
async function chooseRoot() {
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
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    setError('guide-err', body.message ?? '目录不可用')
    return
  }
  location.reload()
}

el('pick-dir').addEventListener('click', () => void chooseRoot())
el('new-dir').addEventListener('click', () => void chooseRoot())

// 统计卡是链接语义：键盘回车 / 空格也能进
for (const card of document.querySelectorAll('.stat[data-goto]')) {
  card.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    card.click()
  })
}

// Ctrl/Cmd+R 刷新全部块，阻止浏览器刷新语义
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'r') return
  event.preventDefault()
  void load()
})

void load()
