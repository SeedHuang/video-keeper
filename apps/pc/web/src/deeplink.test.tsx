import { describe, expect, it } from 'vitest'
import { resolveCrawlerTab } from '@/pages/crawler'
import { resolveLibraryView } from '@/pages/library'
import { parseRecipeId } from '@/pages/recipes/parse'

describe('TC-039/TC-040 深链默认值与非法兜底', () => {
  it('crawler 非法与空值都落 jobs', () => {
    expect(resolveCrawlerTab('pending')).toBe('pending')
    expect(resolveCrawlerTab('not-a-tab')).toBe('jobs')
    expect(resolveCrawlerTab('')).toBe('jobs')
    expect(resolveCrawlerTab(null)).toBe('jobs')
  })

  it('library 非法与空值都落 byIp，path 存在优先 byFile', () => {
    expect(resolveLibraryView(new URLSearchParams('view=byPerson'))).toBe('byPerson')
    expect(resolveLibraryView(new URLSearchParams('view=not-a-view'))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('view='))).toBe('byIp')
    expect(resolveLibraryView(new URLSearchParams('view=byIp&path=D:/m/a.mp4'))).toBe('byFile')
    expect(resolveLibraryView(new URLSearchParams('view=byFile&path='))).toBe('byIp')
  })

  it('recipes 空 id 当 null', () => {
    expect(parseRecipeId('r1')).toBe('r1')
    expect(parseRecipeId('  r1  ')).toBe('r1')
    expect(parseRecipeId('')).toBe(null)
    expect(parseRecipeId('   ')).toBe(null)
    expect(parseRecipeId(null)).toBe(null)
  })
})
