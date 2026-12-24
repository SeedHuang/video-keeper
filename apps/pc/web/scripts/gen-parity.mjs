// 一次性生成：从旧渲染层 index.html 抽 id，按 testid 规则派生 testid。
// 生成后 parity.json 进版本库，不再自动重跑（台账改版需人工复核 177 分母）。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const PAGES = ['crawler', 'library', 'recipes', 'overview', 'onboarding', 'sync', 'login']
const EXPECT = { crawler: 42, library: 33, recipes: 29, overview: 25, onboarding: 26, sync: 15, login: 7 }

const CONTROL = new Set(['button', 'input', 'select', 'textarea'])
const COPY = new Set(['span', 'p', 'h1', 'h2', 'h3', 'h4', 'label', 'strong', 'em', 'code'])
/** 手工例外：容器/文案混类的 id 在这里定档（人工判一次） */
const KIND_OVERRIDES = {}

function kindOf(page, id, tag) {
  const key = `${page}.${id}`
  if (KIND_OVERRIDES[key]) return KIND_OVERRIDES[key]
  if (CONTROL.has(tag)) return 'control'
  if (COPY.has(tag)) return 'copy'
  return 'container'
}

const rows = []
for (const page of PAGES) {
  const html = readFileSync(join(ROOT, 'apps/pc/src/renderer/pages', page, 'index.html'), 'utf8')
  const re = /<(\w+)[^>]*\bid="([^"]+)"[^>]*>/g
  let m
  const seen = new Set()
  while ((m = re.exec(html)) !== null) {
    const [, tag, id] = m
    if (seen.has(id)) continue
    seen.add(id)
    rows.push({
      page,
      oldId: id,
      kind: kindOf(page, id, tag.toLowerCase()),
      testid: `${page}.${id}`.toLowerCase().replace(/[^a-z0-9.-]/g, '-'),
      ...(kindOf(page, id, tag.toLowerCase()) === 'control' ? { action: 'click' } : {}),
    })
  }
  const n = seen.size
  if (n !== EXPECT[page]) throw new Error(`${page} id 数 ${n} != ${EXPECT[page]}`)
}

const total = rows.length
if (total !== 177) throw new Error(`总数 ${total} != 177`)
writeFileSync(join(ROOT, 'apps/pc/web/test/parity.json'), `${JSON.stringify(rows, null, 2)}\n`)
console.log(`parity.json: ${total} 行`)
