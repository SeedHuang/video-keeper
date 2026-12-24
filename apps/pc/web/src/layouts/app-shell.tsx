import { Outlet, useLocation, useNavigate } from '@umijs/max'
import { Layout, Menu } from 'antd'
import { NAV_GROUPS, navGroupOf } from './menu'

export default function AppShell() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const active = navGroupOf(pathname)

  return (
    <Layout data-testid="app-shell" className="shell">
      <Layout.Sider className="sidebar" width={208}>
        <div className="brand"><b>守藏</b></div>
        <Menu
          mode="inline"
          theme="dark"
          style={{ background: 'transparent' }}
          selectedKeys={[active]}
          onClick={({ key }) => {
            const target = NAV_GROUPS.find((g) => g.key === key)
            if (target) navigate(target.path)
          }}
          items={NAV_GROUPS.map((g) => ({
            key: g.key,
            label: <span data-testid={`nav.${g.key}`} aria-selected={active === g.key}>{g.label}</span>,
          }))}
        />
      </Layout.Sider>
      <Layout>
        <Layout.Header className="topbar" />
        <Layout.Content className="main">
          <Outlet />
        </Layout.Content>
      </Layout>
    </Layout>
  )
}
