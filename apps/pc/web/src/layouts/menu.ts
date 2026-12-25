export type NavGroup = 'overview' | 'library' | 'uploads' | 'ip-sync' | 'crawler' | 'sync' | 'settings'

export interface NavGroupItem {
  key: NavGroup
  label: string
  path: string
  /** 隐藏入口：路由与页面保留，但侧栏不渲染、不高亮 */
  hidden?: boolean
}

export const NAV_GROUPS: NavGroupItem[] = [
  { key: 'overview', label: '概览', path: '/overview' },
  { key: 'library', label: '资源', path: '/library' },
  { key: 'uploads', label: '上传中心', path: '/uploads' },
  { key: 'ip-sync', label: 'IP 同步', path: '/ip-sync' },
  { key: 'crawler', label: '抓取', path: '/crawler', hidden: true },
  { key: 'sync', label: '同步', path: '/sync' },
  { key: 'settings', label: '设置', path: '/settings' },
]

/** /recipes 属「抓取」组：配方库是抓取源的配置面 */
export function navGroupOf(pathname: string): NavGroup {
  if (pathname.startsWith('/recipes')) return 'crawler'
  const hit = NAV_GROUPS.find((g) => pathname.startsWith(g.path))
  return hit ? hit.key : 'overview'
}
