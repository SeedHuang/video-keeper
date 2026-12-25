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
    Button: {
      defaultBg: 'transparent',
      defaultColor: tokens['ui.text'],
      defaultBorderColor: tokens['ui.line'],
      defaultHoverBg: 'transparent',
      defaultHoverColor: tokens['ui.text'],
      defaultHoverBorderColor: tokens['ui.line-cyan'],
      defaultActiveBg: 'transparent',
      defaultActiveColor: tokens['ui.text'],
      defaultActiveBorderColor: tokens['ui.cyan'],
      defaultShadow: 'none',
      primaryColor: tokens['ui.text-inverse'],
      primaryShadow: 'none',
      dangerColor: tokens['ui.red'],
      dangerShadow: 'none',
      borderColorDisabled: tokens['ui.line'],
      textTextColor: tokens['ui.text-2'],
      textTextHoverColor: tokens['ui.cyan'],
      textTextActiveColor: tokens['ui.cyan'],
      textHoverBg: tokens['ui.hover'],
      linkHoverBg: 'transparent',
      colorBgContainer: 'transparent',
      controlHeight: 32,
      controlHeightSM: 24,
      contentFontSize: 12,
      contentFontSizeSM: 11,
      iconGap: 6,
    },
    Input: {
      colorBgContainer: tokens['ui.input-bg'],
      colorBorder: tokens['ui.line'],
      colorText: tokens['ui.text'],
      colorTextPlaceholder: tokens['ui.text-3'],
      addonBg: tokens['ui.sunken'],
      hoverBorderColor: tokens['ui.line-cyan'],
      activeBorderColor: tokens['ui.cyan'],
      activeShadow: 'none',
      hoverBg: tokens['ui.input-bg'],
      activeBg: tokens['ui.input-bg'],
      paddingInline: 10,
      paddingBlock: 8,
      paddingInlineSM: 8,
      paddingBlockSM: 4,
      inputFontSize: 12.5,
      inputFontSizeSM: 11.5,
    },
    Select: {
      selectorBg: tokens['ui.input-bg'],
      optionSelectedBg: tokens['ui.cyan-soft'],
      optionSelectedColor: tokens['ui.cyan'],
      optionActiveBg: tokens['ui.hover-strong'],
      optionFontSize: 12.5,
      optionHeight: 30,
      hoverBorderColor: tokens['ui.line-cyan'],
      activeBorderColor: tokens['ui.cyan'],
      activeOutlineColor: tokens['ui.line-cyan'],
      clearBg: tokens['ui.elevated'],
      multipleItemBg: tokens['ui.sunken'],
      multipleItemBorderColor: tokens['ui.line'],
    },
    Table: {
      headerBg: tokens['ui.elevated'],
      headerColor: tokens['ui.text-3'],
      headerSortActiveBg: tokens['ui.elevated'],
      headerSortHoverBg: tokens['ui.hover-strong'],
      bodySortBg: tokens['ui.container'],
      rowHoverBg: tokens['ui.row-hover'],
      rowSelectedBg: tokens['ui.row-sel'],
      rowSelectedHoverBg: tokens['ui.cyan-soft'],
      rowExpandedBg: tokens['ui.container'],
      borderColor: tokens['ui.line'],
      headerSplitColor: tokens['ui.line'],
      footerBg: tokens['ui.container'],
      footerColor: tokens['ui.text-3'],
      fixedHeaderSortActiveBg: tokens['ui.elevated'],
      filterDropdownBg: tokens['ui.elevated'],
      filterDropdownMenuBg: tokens['ui.elevated'],
      expandIconBg: tokens['ui.elevated'],
      headerBorderRadius: 0,
      cellPaddingBlock: 9,
      cellPaddingInline: 10,
      cellFontSize: 12.5,
      cellFontSizeSM: 12,
      colorBgContainer: 'transparent',
      colorBorderSecondary: tokens['ui.line-soft'],
    },
    Menu: {
      itemBg: 'transparent',
      darkItemBg: 'transparent',
      darkSubMenuItemBg: 'transparent',
      darkItemColor: tokens['ui.text-2'],
      darkItemHoverColor: tokens['ui.text'],
      darkItemHoverBg: tokens['ui.hover'],
      darkItemSelectedColor: tokens['ui.text'],
      darkItemSelectedBg: tokens['ui.cyan-soft'],
      itemHeight: 37,
      itemMarginInline: 0,
      itemPaddingInline: 10,
      iconSize: 13,
      activeBarBorderWidth: 0,
    },
    Modal: {
      contentBg: tokens['ui.elevated'],
      headerBg: tokens['ui.elevated'],
      footerBg: tokens['ui.elevated'],
      titleColor: tokens['ui.text'],
      titleFontSize: 14,
      titleLineHeight: 1.5,
    },
    Drawer: {
      colorBgElevated: tokens['ui.drawer-bg'],
      colorText: tokens['ui.text'],
      colorBorderSecondary: tokens['ui.line'],
    },
    Tabs: {
      itemColor: tokens['ui.text-2'],
      itemHoverColor: tokens['ui.text'],
      itemActiveColor: tokens['ui.cyan'],
      itemSelectedColor: tokens['ui.cyan'],
      inkBarColor: tokens['ui.cyan'],
      cardBg: tokens['ui.container'],
      titleFontSize: 12.5,
      colorBorderSecondary: tokens['ui.line'],
    },
    Pagination: {
      itemBg: 'transparent',
      itemLinkBg: 'transparent',
      itemSize: 26,
      itemSizeSM: 22,
      itemActiveBg: tokens['ui.cyan-soft'],
      itemActiveColor: tokens['ui.cyan'],
      itemActiveColorHover: tokens['ui.cyan'],
    },
    Card: {
      headerBg: tokens['ui.elevated'],
      actionsBg: tokens['ui.elevated'],
      headerFontSize: 12.5,
      headerPadding: 12,
      bodyPadding: 14,
      extraColor: tokens['ui.text-2'],
      colorBgContainer: tokens['ui.elevated'],
      colorBorderSecondary: tokens['ui.line'],
    },
    Tag: {
      defaultBg: 'transparent',
      defaultColor: tokens['ui.text-3'],
    },
    Statistic: {
      titleFontSize: 10.5,
      contentFontSize: 22,
    },
    Steps: {
      iconSize: 22,
      iconFontSize: 10,
      titleLineHeight: 1.5,
      navArrowColor: tokens['ui.line'],
    },
    Alert: {
      defaultPadding: '9px 12px',
      withDescriptionPadding: '10px 12px',
      colorInfoBg: tokens['ui.cyan-soft'],
      colorInfoBorder: tokens['ui.line-cyan'],
      colorSuccessBg: 'transparent',
      colorSuccessBorder: tokens['ui.line-green'],
      colorWarningBg: tokens['ui.yellow-soft'],
      colorWarningBorder: tokens['ui.line-yellow'],
      colorErrorBg: tokens['ui.red-soft'],
      colorErrorBorder: tokens['ui.line-red'],
    },
    Checkbox: {
      colorPrimary: tokens['ui.cyan'],
      colorBgContainer: tokens['ui.input-bg'],
      colorBorder: tokens['ui.line'],
    },
    Empty: {
      colorTextDescription: tokens['ui.text-3'],
    },
    Message: {
      contentBg: tokens['ui.elevated'],
      contentPadding: '10px 16px',
    },
    Result: {
      titleFontSize: 18,
      subtitleFontSize: 12,
      iconFontSize: 42,
      extraMargin: '16px 0 0',
    },
    Progress: {
      defaultColor: tokens['ui.cyan'],
      remainingColor: tokens['ui.line'],
      circleTextColor: tokens['ui.text'],
      lineBorderRadius: 0,
    },
    Segmented: {
      trackBg: 'transparent',
      itemColor: tokens['ui.text-3'],
      itemHoverColor: tokens['ui.text'],
      itemHoverBg: tokens['ui.hover'],
      itemActiveBg: tokens['ui.hover-strong'],
      itemSelectedBg: tokens['ui.hover-strong'],
      itemSelectedColor: tokens['ui.text'],
    },
    Tooltip: {
      colorBgSpotlight: tokens['ui.elevated'],
      colorTextLightSolid: tokens['ui.text'],
    },
    Popover: {
      colorBgElevated: tokens['ui.elevated'],
      colorBorderSecondary: tokens['ui.line'],
    },
    Form: {
      labelColor: tokens['ui.text-3'],
      labelFontSize: 10.5,
      labelRequiredMarkColor: tokens['ui.red'],
      itemMarginBottom: 14,
      labelColonMarginInlineStart: 2,
      labelColonMarginInlineEnd: 2,
    },
  },
}
