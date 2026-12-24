import type { ReactNode } from 'react'
import { App as AntdApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { cyberTheme } from './setup/theme'
import './styles/index.css'

export function rootContainer(container: ReactNode) {
  return (
    <ConfigProvider locale={zhCN} theme={cyberTheme}>
      <AntdApp>{container}</AntdApp>
    </ConfigProvider>
  )
}
