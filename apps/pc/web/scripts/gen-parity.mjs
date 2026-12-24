// 一次性生成：从旧渲染层 index.html 抽 id，按 testid 规则派生 testid 与 copy 文案快照。
// 生成后 parity.json / parity-copy.json 进版本库，不再自动重跑（台账改版需人工复核 177 分母）。
// 产出：
//   apps/pc/web/test/parity.json      Array<{ page, oldId, kind, testid, action? }>
//   apps/pc/web/test/parity-copy.json { [testid]: { text, hidden } }（仅 kind=copy 行）
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// 以脚本位置定位仓库根，不依赖 cwd（scripts → web → pc → apps → 仓库根）
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const PAGES = ['crawler', 'library', 'recipes', 'overview', 'onboarding', 'sync', 'login']
const EXPECT = { crawler: 42, library: 33, recipes: 29, overview: 25, onboarding: 26, sync: 15, login: 7 }

const CONTROL = new Set(['button', 'input', 'select', 'textarea'])
const COPY = new Set(['span', 'p', 'h1', 'h2', 'h3', 'h4', 'label', 'strong', 'em', 'code'])
/** 手工例外：容器/文案混类的 id 在这里定档（人工判一次） */
const KIND_OVERRIDES = {}
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

function kindOf(page, id, tag) {
  const key = `${page}.${id}`
  if (KIND_OVERRIDES[key]) return KIND_OVERRIDES[key]
  if (CONTROL.has(tag)) return 'control'
  if (COPY.has(tag)) return 'copy'
  return 'container'
}

function testidOf(page, id) {
  return `${page}.${id}`.toLowerCase().replace(/[^a-z0-9.-]/g, '-')
}

/** 从旧页静态 html 抽每个 id 元素的初始文本（去标签、解码常见实体、折叠空白、trim）与 hidden 状态 */
function extractElements(html) {
  const byId = new Map()
  const stack = []
  const tagRe = /<\/?([a-zA-Z][\w-]*)\b[^>]*>/g
  let m
  while ((m = tagRe.exec(html)) !== null) {
    const raw = m[0]
    const tag = m[1].toLowerCase()
    if (raw.startsWith('</')) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          for (let j = stack.length - 1; j >= i; j -= 1) {
            const entry = stack[j]
            if (entry.el !== null) entry.el.raw = html.slice(entry.el.contentStart, m.index)
          }
          stack.length = i
          break
        }
      }
      continue
    }
    const selfClose = raw.endsWith('/>') || VOID.has(tag)
    const ownHidden = /\shidden(?=[\s/>])/.test(raw)
    const inheritedHidden = stack.some((e) => e.hidden)
    const hidden = ownHidden || inheritedHidden
    const idm = /\bid="([^"]+)"/.exec(raw)
    let el = null
    if (idm !== null) {
      el = { id: idm[1], tag, contentStart: m.index + raw.length, hidden, raw: '' }
      byId.set(el.id, el)
    }
    if (!selfClose) stack.push({ tag, hidden, el })
  }
  return byId
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-zA-Z]+);/g, (whole, name) => (Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : whole))
}

function normalizeText(raw) {
  return decodeEntities(raw.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
}

const rows = []
const copySnapshot = {}
for (const page of PAGES) {
  const html = readFileSync(join(ROOT, 'apps/pc/src/renderer/pages', page, 'index.html'), 'utf8')
  const elements = extractElements(html)
  const seen = new Set()
  for (const [id, el] of elements) {
    if (seen.has(id)) continue
    seen.add(id)
    const kind = kindOf(page, id, el.tag)
    const testid = testidOf(page, id)
    rows.push({
      page,
      oldId: id,
      kind,
      testid,
      ...(kind === 'control' ? { action: 'click' } : {}),
    })
    if (kind === 'copy') {
      copySnapshot[testid] = { text: normalizeText(el.raw), hidden: el.hidden }
    }
  }
  const n = seen.size
  if (n !== EXPECT[page]) throw new Error(`${page} id 数 ${n} != ${EXPECT[page]}`)
}

const total = rows.length
if (total !== 177) throw new Error(`总数 ${total} != 177`)
writeFileSync(join(ROOT, 'apps/pc/web/test/parity.json'), `${JSON.stringify(rows, null, 2)}\n`)
writeFileSync(join(ROOT, 'apps/pc/web/test/parity-copy.json'), `${JSON.stringify(copySnapshot, null, 2)}\n`)
console.log(`parity.json: ${total} 行`)
console.log(`parity-copy.json: ${Object.keys(copySnapshot).length} 条`)
