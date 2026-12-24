import type { ThemeConfig } from 'antd'
import { tokens } from '@keeper/tokens/generated'

export const cyberTheme: ThemeConfig = {
  token: {
    colorPrimary: tokens['ui.cyan'],
    colorError: tokens['ui.red'],
    colorWarning: tokens['ui.yellow'],
    colorSuccess: tokens['ui.green'],
    borderRadius: 0,
  },
}
