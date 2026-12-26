import { Outlet, useLocation, useNavigate } from '@umijs/max'
import { Layout, Menu } from 'antd'
import { NAV_GROUPS, navGroupOf } from './menu'
import type { NavGroup } from './menu'

const SHELL_PAGES = new Set(['overview', 'library', 'uploads', 'ip-sync', 'crawler', 'recipes', 'sync', 'settings'])

/** 原设计页（preview.html）侧栏图标的字形，沿用旧壳层同一套 */
const NAV_ICONS: Record<NavGroup, string> = {
  overview: '◈',
  library: '▤',
  uploads: '↑',
  'ip-sync': '⇅',
  crawler: '⌁',
  sync: '⇄',
  settings: '⚙',
}

/** R-21：旧页共有的 sidebar / topbar-meta 由壳层按当前路由输出 */
function pageOf(pathname: string): string | null {
  const seg = pathname.split('/')[1] ?? ''
  return SHELL_PAGES.has(seg) ? seg : null
}

export default function AppShell() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const active = navGroupOf(pathname)
  const page = pageOf(pathname)
  const visibleGroups = NAV_GROUPS.filter((g) => !g.hidden)
  const activeVisible = visibleGroups.some((g) => g.key === active)

  return (
    <Layout data-testid="app-shell" className="shell">
      <Layout.Sider className="sidebar" width={208} data-testid={page ? `${page}.sidebar` : undefined}>
        <div className="brand">守<b>藏</b></div>
        <Menu
          mode="inline"
          theme="dark"
          style={{ background: 'transparent' }}
          selectedKeys={activeVisible ? [active] : []}
          onClick={({ key }) => {
            const target = visibleGroups.find((g) => g.key === key)
            if (target) navigate(target.path)
          }}
          items={visibleGroups.map((g) => ({
            key: g.key,
            label: (
              <span className="nav-label">
                <span className="ic" aria-hidden="true">{NAV_ICONS[g.key]}</span>
                <span data-testid={`nav.${g.key}`} aria-selected={active === g.key}>{g.label}</span>
              </span>
            ),
          }))}
        />
      </Layout.Sider>
      <Layout>
        {/* 页面各自已有标题栏；壳层顶栏不再占用空白高度，只保留页级标记供测试与兼容 */}
        <Layout.Header className="topbar" hidden data-testid={page ? `${page}.topbar-meta` : undefined} />
        <Layout.Content className="main">
          <Outlet />
        </Layout.Content>
      </Layout>
    </Layout>
  )
}
