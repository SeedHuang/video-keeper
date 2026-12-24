import { alertDialog, api, confirmDialog, el, escapeHtml, fmtBytes, getJson, setNotice } from '../../ui/ui.js'
import { btn } from '../../ui/button.js'
import { mountPanelHead } from '../../ui/panel.js'
import { mountSidebar } from '../../ui/shell.js'
import { mountStats } from '../../ui/stat.js'
import { mountTable, nameCell } from '../../ui/table.js'

mountSidebar('sidebar', { active: 'sync', foot: '<b>端口</b><br />7311' })

mountStats('stats-sync', [
  { id: 'st-conn', label: '连接状态', value: '未连接', hint: '本机会话', tone: 'cyan' },
  { id: 'st-port', label: '服务端口', value: '7311', hint: '仅本机监听' },
  { id: 'st-devices', label: '已绑定手机', value: '0', hint: '可随时解绑' },
  { id: 'st-rejected', label: '拒收文件', value: '0', hint: '本机已删除', tone: 'yellow' },
  { id: 'st-last', label: '上次同步', value: '—', hint: '来自手机' },
])

mountPanelHead('head-devices', { title: '已绑定设备', countId: 'devices-count' })
mountPanelHead('head-rejected', { title: '拒收的文件', countId: 'rejected-count' })
mountPanelHead('head-pair', { title: '添加手机' })

const devicesTable = mountTable('table-devices', {
  empty: el('devices-empty'),
  rowKey: (device) => device.deviceId ?? device.id ?? '',
  columns: [
    {
      title: '设备',
      cell: (device) => nameCell({ title: device.name ?? device.deviceId ?? '—', meta: device.deviceId ?? '' }),
    },
    { title: '平台', cell: (device) => escapeHtml(device.platform ?? 'Android') },
    { title: '绑定时间', cell: (device) => escapeHtml(device.boundAt ? new Date(device.boundAt).toLocaleString() : '—') },
    { title: '最近活跃', cell: (device) => escapeHtml(device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : '—') },
    { title: '操作', cell: (device) => btn({ label: '解绑', attrs: 'data-unbind="1"' }) },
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
    message: `解绑后，${device.name ?? device.deviceId ?? '这台手机'}要重新输配对码才能同步。`,
    okText: '解绑',
    danger: true,
  })
  if (!ok) return
  const res = await api('/api/devices/unbind', { method: 'POST', body: JSON.stringify({ deviceId: device.deviceId ?? '' }) })
  if (!res.ok) {
    await alertDialog({ title: '解绑失败', message: '设备可能已不存在，请刷新后重试。' })
    return
  }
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
  await api(`/sync/rejected?path=${encodeURIComponent(row.path)}`, { method: 'DELETE' })
  await loadRejected()
}

async function loadRejected() {
  const body = (await getJson('/sync/rejected', { items: [] })) ?? { items: [] }
  const items = body.items ?? []
  el('st-rejected').textContent = String(items.length)
  el('rejected-count').textContent = String(items.length)
  rejectedTable.setRows(items)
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

el('pair').addEventListener('click', async () => {
  const res = await api('/api/pairing/code', { method: 'POST', body: '{}' })
  const body = await res.json()
  el('pair-code').textContent = body.code ?? '······'
  el('pair-result').textContent = body.code
    ? `配对码 ${body.code}，5 分钟内有效，输错 5 次作废`
    : (body.message ?? '生成失败，请重试')
})

void loadStatus()
void loadRejected()
