import type { DatabaseSync } from 'node:sqlite'
import type { RecipeV2 } from '../recipe/schema.ts'
import { countRows, getSourceRow, insertSource } from './sources.ts'

/**
 * 示例配方：只在 `crawl_source` 为空时落一条，让配方库与「新建抓取」下拉开箱有值。
 * 用户一旦自建过配方就不再插入，避免覆盖或重复。
 */
export const DEMO_SOURCE_ID = 'douban-subject'

/** 一次性标记：`crawl_meta` 里记过就不再播种，用户删掉示例后不会复活 */
const SEEDED_KEY = 'seeded:demo-source'

export const DEMO_RECIPE: RecipeV2 = {
  id: DEMO_SOURCE_ID,
  name: '豆瓣详情（示例）',
  engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 20000 } },
  entry: { detail: { url: '{{url}}' } },
  fields: {
    title: { from: 'css', selector: 'h1 span' },
    year: { from: 'css', selector: '#content h1', pattern: '(?:19|20)\\d{2}', type: 'number' },
    // 豆瓣 `#info` 的导演/主演没有稳定 class，按标签文本取同字段 `.attrs`（实测剧集与电影页同构）
    directors: { from: 'label', label: '导演', split: '/', list: true, unique: true },
    cast: { from: 'label', label: '主演', split: '/', list: true, unique: true },
  },
  normalize: { target: 'auto' },
  rate: { concurrency: 2, delayMs: 800 },
}

/** 返回是否真的插入了（幂等：已有任何配方就不动，删掉示例也不会在下次启动复活） */
export function seedDemoSource(db: DatabaseSync, now: number = Date.now()): boolean {
  const done = db.prepare('SELECT value FROM crawl_meta WHERE key = ?').get(SEEDED_KEY) as { value: string } | undefined
  if (done !== undefined) return false
  const inserted = countRows(db, 'crawl_source') === 0 && getSourceRow(db, DEMO_SOURCE_ID) === null
  if (inserted) insertSource(db, DEMO_RECIPE, JSON.stringify(DEMO_RECIPE), true, now)
  db.prepare('INSERT OR REPLACE INTO crawl_meta (key, value) VALUES (?, ?)').run(SEEDED_KEY, String(now))
  return inserted
}
