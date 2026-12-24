import { alertDialog, api, confirmDialog, el, escapeHtml, fmtBytes, getJson, setNotice, toast } from '../../ui/ui.js'
import { badge } from '../../ui/badge.js'
import { btn } from '../../ui/button.js'
import { mountPanelHead } from '../../ui/panel.js'
import { mountSidebar } from '../../ui/shell.js'
import { mountStats } from '../../ui/stat.js'
import { mountTable, nameCell } from '../../ui/table.js'

mountSidebar('sidebar', { active: 'sync', foot: '<b>端口</b><br />7311' })

mountStats('stats-sync', [
  { id: 'st-conn', label: '登录状态', value: '未登录', hint: '本机会话', tone: 'cyan' },
  { id: 'st-port', label: '服务端口', value: '7311', hint: '仅本机监听' },
  { id: 'st-devices', label: '已绑定手机', value: '0', hint: '可随时解绑' },
  { id: 'st-rejected', label: '拒收文件', value: '0', hint: '本机已删除', tone: 'yellow' },
])

mountPanelHead('head-devices', { title: '已绑定设备', countId: 'devices-count' })
mountPanelHead('head-rejected', {
  title: '拒收的文件',
  countId: 'rejected-count',
  actions: '<button class="btn sm ghost" id="rejected-toggle" hidden>查看全部</button>',
})
mountPanelHead('head-pair', { title: '添加手机' })

const devicesTable = mountTable('table-devices', {
  empty: el('devices-empty'),
  rowKey: (device) => device.device_id ?? '',
  columns: [
    {
      title: '设备',
      cell: (device) => nameCell({ title: device.device_name ?? '未命名设备', meta: device.device_id ?? '' }),
    },
    { title: '绑定时间', cell: (device) => escapeHtml(device.bound_at ? new Date(device.bound_at).toLocaleString() : '—') },
    { title: '状态', cell: (device) => (device.paused === 1 ? badge('已暂停', 'yellow') : badge('正常', 'green')) },
    { title: '操作', cell: () => btn({ label: '解绑', attrs: 'data-unbind="1"' }) },
  ],
  onRowClick: (device, event) => {
    const target = event.target
    if (!(target instanceof HTMLElement) || target.dataset.unbind === undefined) return
    void unbind(device)
  },
})

const rejectedTable = mountTable('table-rejected', {
  empty: el('rejected-empty'),
  rowKey: (row) => row.path,
  columns: [
    {
      title: '路径',
      cell: (row) => nameCell({ title: row.path.split('/').pop(), meta: row.path }),
    },
    { title: '大小', num: true, cell: (row) => fmtBytes(row.sizeBytes) },
    { title: '来源手机', cell: (row) => escapeHtml(row.originDeviceId ?? '本机') },
    { title: '时间', cell: (row) => escapeHtml(new Date(row.rejectedAt).toLocaleString()) },
    { title: '操作', cell: () => btn({ label: '解除', kind: 'danger', attrs: 'data-unreject="1"' }) },
  ],
  onRowClick: (row, event) => {
    const target = event.target
    if (!(target instanceof HTMLElement) || target.dataset.unreject === undefined) return
    void unreject(row)
  },
})

async function unbind(device) {
  const ok = await confirmDialog({
    title: '解绑设备',
    message: `解绑后，${device.device_name ?? device.device_id ?? '这台手机'}要重新输配对码才能同步。`,
    okText: '解绑',
    danger: true,
  })
  if (!ok) return
  const res = await api('/api/devices/unbind', { method: 'POST', body: JSON.stringify({ deviceId: device.device_id ?? '' }) })
  if (!res.ok) {
    await alertDialog({ title: '解绑失败', message: '设备可能已不存在，请刷新后重试。' })
    return
  }
  toast('设备已解绑')
  await loadStatus()
}

async function unreject(row) {
  const ok = await confirmDialog({
    title: '解除拒收',
    message: `解除后，手机可以重新上传这个文件。\n确定解除 ${row.path}？`,
    okText: '解除',
    danger: true,
  })
  if (!ok) return
  const res = await api(`/sync/rejected?path=${encodeURIComponent(row.path)}`, { method: 'DELETE' })
  if (!res.ok) {
    await alertDialog({ title: '解除失败', message: '这条记录可能已被处理，请刷新后重试。' })
    return
  }
  toast('已解除：手机下次同步会重新上传')
  await loadRejected()
}

let rejectedItems = []
let rejectedExpanded = false

/** 拒收清单默认只露 5 行，多出来的用「查看全部」展开，避免把下面板撑爆 */
function renderRejected() {
  const visible = rejectedExpanded ? rejectedItems : rejectedItems.slice(0, 5)
  rejectedTable.setRows(visible)
  const toggle = el('rejected-toggle')
  toggle.hidden = rejectedItems.length <= 5
  toggle.textContent = rejectedExpanded ? '收起' : `查看全部（${rejectedItems.length}）`
}

async function loadRejected() {
  const body = (await getJson('/sync/rejected', { items: [] })) ?? { items: [] }
  rejectedItems = body.items ?? []
  el('st-rejected').textContent = String(rejectedItems.length)
  el('rejected-count').textContent = String(rejectedItems.length)
  renderRejected()
}

async function loadStatus() {
  const cfg = (await getJson('/api/config', {})) ?? {}
  el('st-port').textContent = '7311'
  try {
    const session = (await getJson('/api/auth/session', {})) ?? {}
    el('st-conn').textContent = session.authenticated ? '本机已登录' : '未登录'
  } catch {
    el('st-conn').textContent = '未登录'
  }
  try {
    const body = (await getJson('/api/devices', {})) ?? {}
    // 接口回的是 { devices }，兼容 items 命名
    const items = body.devices ?? body.items ?? []
    el('st-devices').textContent = String(items.length)
    el('devices-count').textContent = String(items.length)
    devicesTable.setRows(items)
  } catch {
    el('st-devices').textContent = '0'
    devicesTable.setRows([])
  }
  if (cfg.resourceRoot) {
    setNotice('notice', '')
  } else {
    setNotice('notice', '尚未选择资源目录，同步不会启动；请先到概览页选择目录', 'warn')
  }
}

let pairTimer = null

/** 配对卡：二维码 + 2 位核对码（2 分钟）+ 6 位配对码（5 分钟），过期后按钮变「重新生成」 */
async function refreshPairing() {
  const qrRes = await api('/api/pairing/qr', { method: 'POST', body: '{}' })
  const qrBox = el('pair-qr')
  if (qrRes.ok) {
    const qr = await qrRes.json()
    qrBox.classList.remove('expired')
    if (typeof qr.qrSvg === 'string' && qr.qrSvg !== '') {
      qrBox.innerHTML = qr.qrSvg
      el('pair-check').textContent = `核对码 ${qr.checkCode}`
      startPairCountdown(qr.expiresAt)
    } else {
      qrBox.innerHTML = '<span class="placeholder">二维码生成失败</span>'
      el('pair-check').textContent = '请点「重新生成」'
    }
  } else {
    qrBox.innerHTML = '<span class="placeholder">二维码生成失败</span>'
    el('pair-check').textContent = '请点「重新生成」'
  }

  const codeRes = await api('/api/pairing/code', { method: 'POST', body: '{}' })
  const body = codeRes.ok ? await codeRes.json().catch(() => ({})) : {}
  el('pair-code').textContent = body.pairCode ?? '······'
  el('pair-result').textContent = body.pairCode
    ? `配对码 ${body.pairCode}，5 分钟内有效，输错 5 次作废`
    : (body.message ?? '生成失败，请重试')
}

function startPairCountdown(expiresAt) {
  if (pairTimer !== null) clearInterval(pairTimer)
  const tick = () => {
    const left = Number(expiresAt) - Date.now()
    if (!Number.isFinite(left) || left <= 0) {
      clearInterval(pairTimer)
      pairTimer = null
      el('pair-qr').classList.add('expired')
      el('pair-check').textContent = '二维码已过期，请重新生成'
      el('pair').textContent = '重新生成'
      return
    }
    const mm = String(Math.floor(left / 60000)).padStart(2, '0')
    const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0')
    el('pair-check').textContent = `${el('pair-check').textContent.replace(/ · .*$/, '')} · ${mm}:${ss} 后过期`
  }
  tick()
  pairTimer = setInterval(tick, 1000)
}

el('pair').addEventListener('click', async () => {
  el('pair').textContent = '生成中…'
  el('pair').disabled = true
  try {
    await refreshPairing()
  } finally {
    el('pair').disabled = false
    el('pair').textContent = '生成配对码'
  }
})

el('rejected-toggle').addEventListener('click', () => {
  rejectedExpanded = !rejectedExpanded
  renderRejected()
})

void loadStatus()
void loadRejected()
