import type { ThemeConfig } from 'antd'
import { theme as antdTheme } from 'antd'
import { tokens } from '@keeper/tokens/generated'

type TokenKey = keyof typeof tokens

/** antd 无对应槽位的 token：进 CSS 变量，由 components.css 使用（每条写明理由） */
export const TOKEN_WAIVERS: Record<string, string> = {
  'color.bg.base': '--color-bg-base', // 遗留键：无 ui. 前缀，antd 用 ui.bg 承接
  'color.bg.panel': '--color-bg-panel', // 遗留键
  'color.text.primary': '--color-text-primary', // 遗留键
  'color.text.secondary': '--color-text-secondary', // 遗留键
  'color.accent': '--color-accent', // 遗留键
  'duration.fast': '--duration-fast', // 遗留键：antd 用 motionDurationFast
  'duration.normal': '--duration-normal', // 遗留键
  'duration.slow': '--duration-slow', // 遗留键
  'radius.card': '--radius-card', // 遗留键：主题零圆角，不走 borderRadius
  'space.gap': '--space-gap', // 遗留键
  'ui.touch-min': '--touch-min', // antd 无可点击区最小尺寸槽位
  'ui.cut-sm': '--cut-sm', // 切角尺寸，走 clip-path 而非 borderRadius
  'ui.cut-md': '--cut-md', // 切角尺寸，走 clip-path 而非 borderRadius
  'ui.space-1': '--space-1', // 间距梯度无一一对应槽位
  'ui.space-2': '--space-2',
  'ui.space-3': '--space-3',
  'ui.space-4': '--space-4',
  'ui.space-5': '--space-5',
  'ui.dur-90': '--dur-90', // 组件级微动效，antd 只有粗粒度 motion 槽位
  'ui.dur-160': '--dur-160',
  'ui.dur-200': '--dur-200',
  'ui.dur-240': '--dur-240',
  'ui.dur-300': '--dur-300',
  'ui.dur-spin': '--dur-spin', // 旋转周期无槽位
  'ui.ease-out': '--ease-out', // 缓动曲线无槽位
  'ui.ease-in': '--ease-in',
  'ui.toast-opacity': '--toast-opacity', // 无 toast 透明度槽位
  'ui.toast-opacity-error': '--toast-opacity-error',
  'ui.toast-opacity-fallback': '--toast-opacity-fallback',
  'ui.toast-blur': '--toast-blur', // 无毛玻璃模糊槽位
  'ui.dialog-max-height': '--dialog-max-height', // 无对话框高度上限槽位
  'ui.border': '--border', // 1px 线宽用 CSS 变量承接
  'ui.mono': '--mono', // 等宽字体栈由 CSS 用
}

const waiverKeys = new Set(Object.keys(TOKEN_WAIVERS))

/** antd 有槽位的 token → 值：逐键等于 tokens，保证「等值不是近似色」 */
export const TOKEN_MAP: Record<string, string | number> = Object.fromEntries(
  (Object.keys(tokens) as TokenKey[])
    .filter((k) => !waiverKeys.has(k))
    .map((k) => [k, tokens[k]]),
)

export const cyberColors: Record<string, string> = Object.fromEntries(
  (Object.keys(tokens) as TokenKey[])
    .filter((k) => k.startsWith('ui.') && typeof tokens[k] === 'string')
    .map((k) => [k.slice(3), tokens[k] as string]),
)

export const cyberTheme: ThemeConfig = {
  algorithm: antdTheme.darkAlgorithm,
  token: {
    colorPrimary: tokens['ui.cyan'],
    colorError: tokens['ui.red'],
    colorWarning: tokens['ui.yellow'],
    colorSuccess: tokens['ui.green'],
    colorLink: tokens['ui.cyan'],
    colorText: tokens['ui.text'],
    colorTextSecondary: tokens['ui.text-2'],
    colorBgLayout: tokens['ui.bg'],
    colorBgContainer: tokens['ui.container'],
    colorBgElevated: tokens['ui.elevated'],
    colorBorder: tokens['ui.line'],
    fontFamily: tokens['ui.font'],
    borderRadius: 0,
    controlHeight: 36,
  },
  components: {
    Table: { headerBg: tokens['ui.elevated'], rowHoverBg: tokens['ui.row-hover'], borderColor: tokens['ui.line'] },
    Button: { defaultBg: 'transparent' },
    Drawer: { colorBgElevated: tokens['ui.drawer-bg'] },
    Modal: { contentBg: tokens['ui.elevated'], headerBg: tokens['ui.elevated'] },
  },
}
