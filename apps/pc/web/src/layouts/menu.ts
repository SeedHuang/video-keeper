export type NavGroup = 'overview' | 'library' | 'crawler' | 'sync'

export const NAV_GROUPS: Array<{ key: NavGroup; label: string; path: string }> = [
  { key: 'overview', label: '概览', path: '/overview' },
  { key: 'library', label: '资源', path: '/library' },
  { key: 'crawler', label: '抓取', path: '/crawler' },
  { key: 'sync', label: '同步', path: '/sync' },
]

/** /recipes 属「抓取」组：配方库是抓取源的配置面 */
export function navGroupOf(pathname: string): NavGroup {
  if (pathname.startsWith('/recipes')) return 'crawler'
  const hit = NAV_GROUPS.find((g) => pathname.startsWith(g.path))
  return hit ? hit.key : 'overview'
}
