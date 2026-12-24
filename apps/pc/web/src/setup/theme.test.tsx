import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { tokens } from '@keeper/tokens/generated'
import { TOKEN_MAP, TOKEN_WAIVERS, cyberTheme } from './theme'

const all = Object.keys(tokens)
const HEX = /#[0-9a-fA-F]{3,8}\b/
const RGBA = /\brgba?\(/
const MS = /\b\d+ms\b/

// rel 走变量传参：字面量 new URL('./x', import.meta.url) 会被 Vite 的 asset-import-meta-url
// 转换成 dev server 的 http URL，readFileSync 认不出 file scheme。语义与直接写 new URL(rel, …) 相同。
const fileUrl = (rel: string) => new URL(rel, import.meta.url)

describe('TC-010 令牌全落点', () => {
  it('72/72 accounted 且两桶相加等于键数', () => {
    const mapped = Object.keys(TOKEN_MAP).length
    const waived = Object.keys(TOKEN_WAIVERS).length
    console.log(`${mapped + waived}/${all.length} accounted`)
    expect(all.length).toBe(72)
    expect(mapped + waived).toBe(72)
  })
})

describe('TC-012 豁免清单与映射表互斥', () => {
  it('并集 72、交集 0', () => {
    const union = new Set([...Object.keys(TOKEN_MAP), ...Object.keys(TOKEN_WAIVERS)])
    expect(union.size).toBe(72)
    const both = Object.keys(TOKEN_MAP).filter((k) => k in TOKEN_WAIVERS)
    expect(both).toEqual([])
  })

  it('每个豁免项在生成的 CSS 里都有同名变量', () => {
    const css = readFileSync(fileUrl('../styles/tokens.generated.css'), 'utf8')
    const missing = Object.entries(TOKEN_WAIVERS).filter(([, v]) => !css.includes(`${v}:`))
    expect(missing).toEqual([])
  })
})

describe('TC-011 theme.tsx 无 hex 字面量', () => {
  it('源码里不出现 #RRGGBB', () => {
    const src = readFileSync(fileUrl('./theme.tsx'), 'utf8')
    expect(src).not.toMatch(HEX)
    expect(src).not.toMatch(RGBA)
  })
})

describe('TC-013 槽位等值与零圆角', () => {
  it('语义槽位逐键等于 token', () => {
    expect(cyberTheme.token?.colorPrimary).toBe(tokens['ui.cyan'])
    expect(cyberTheme.token?.colorError).toBe(tokens['ui.red'])
    expect(cyberTheme.token?.colorWarning).toBe(tokens['ui.yellow'])
    expect(cyberTheme.token?.colorSuccess).toBe(tokens['ui.green'])
    expect(cyberTheme.token?.borderRadius).toBe(0)
  })

  it('覆写层不出现 hex/rgba/ms/border-radius', () => {
    const css = readFileSync(fileUrl('../styles/components.css'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toMatch(HEX)
    expect(css).not.toMatch(RGBA)
    expect(css).not.toMatch(MS)
    expect(css).not.toContain('border-radius')
    expect(css).toContain('clip-path')
  })
})
