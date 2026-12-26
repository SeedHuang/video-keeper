import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../../pc/src/main/db/migrate.ts'
import type { RenderLike } from '../src/engine/browser.ts'
import type { FetchLike, FetchResponseLike } from '../src/engine/runner.ts'
import { createSidecar } from '../src/http/server.ts'

export interface Harness {
  db: DatabaseSync
  /** `library.db`：匹配候选来自这里的 `library_ip` */
  libraryDb: DatabaseSync
  root: string
  token: string
  port: number
  requests: string[]
  close: () => Promise<void>
}

export interface Reply {
  status: number
  body: Record<string, unknown>
}

export function itemHtml(title: string, year?: number): string {
  const yearHtml = year === undefined ? '' : `<span class="year">${year}</span>`
  return `<div class="item"><span class="title">${title}</span>${yearHtml}</div>`
}

export function pageHtml(items: { title: string; year?: number }[]): string {
  return `<html><body>${items.map((i) => itemHtml(i.title, i.year)).join('')}</body></html>`
}

export function manyItems(count: number, prefix = '片名'): { title: string; year: number }[] {
  return Array.from({ length: count }, (_, i) => ({ title: `${prefix}${i + 1}`, year: 2000 + i }))
}

export function ok(body: string): FetchResponseLike {
  return { status: 200, text: async () => body }
}

export interface HarnessOptions {
  handler?: FetchLike
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  dryRunTimeoutMs?: number
  /** browser 配方走 fake 桥：注入后不真打渲染桥、不真起 Electron */
  render?: RenderLike
  /** 字幕离线模拟源 */
  subtitleMock?: boolean
}

/** fetch 规范禁止访问的端口：系统分配撞上时换一个 */
const BLOCKED_PORTS = new Set<number>([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110,
  111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061,
  6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
])

export async function startHarness(opts: HarnessOptions = {}): Promise<Harness> {
  const root = mkdtempSync(join(tmpdir(), 'keeper-crawler-api-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'crawler.db'))
  db.exec('PRAGMA busy_timeout = 5000;')
  const libraryDb = new DatabaseSync(join(root, 'library.db'))
  libraryDb.exec('PRAGMA busy_timeout = 5000;')
  const requests: string[] = []
  const fetchImpl: FetchLike = async (url) => {
    requests.push(url)
    if (opts.handler) return opts.handler(url)
    return ok(pageHtml([{ title: '示例影片', year: 2001 }]))
  }
  const makeSidecar = () =>
    createSidecar({
      db,
      libraryDb,
      fetch: fetchImpl,
      now: opts.now,
      sleep: opts.sleep ?? (async () => {}),
      dryRunTimeoutMs: opts.dryRunTimeoutMs,
      render: opts.render,
      subtitleMock: opts.subtitleMock,
    })
  let sidecar = await makeSidecar()
  for (let attempt = 0; attempt < 5 && BLOCKED_PORTS.has(sidecar.port); attempt += 1) {
    await sidecar.close()
    sidecar = await makeSidecar()
  }
  return {
    db,
    libraryDb,
    root,
    token: sidecar.token,
    port: sidecar.port,
    requests,
    close: async () => {
      await sidecar.close()
      libraryDb.close()
      db.close()
    },
  }
}

export function client(h: Harness): (method: string, path: string, body?: unknown) => Promise<Reply> {
  return async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${h.port}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${h.token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>) }
  }
}

export function validRecipeYaml(over: { id?: string; name?: string; max?: number; engine?: string; delayMs?: number } = {}): string {
  return `id: ${over.id ?? 'probe-site'}
name: ${over.name ?? '探针站点'}
match: "https://example.com/item/*"
engine: ${over.engine ?? 'http'}
list:
  url: "https://example.com/list?page={page}"
  item: ".item"
  pagination: { type: "page", max: ${over.max ?? 3} }
fields:
  title: { from: "css", selector: ".title", type: "text" }
  year: { from: "css", selector: ".year", type: "number" }
normalize:
  target: "Movie"
rate: { concurrency: 2, delayMs: ${over.delayMs ?? 300} }
`
}

export function countRows(db: DatabaseSync, table: string): number {
  return (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
}

export async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return predicate()
}

export function jobById(db: DatabaseSync, id: string): Record<string, unknown> | undefined {
  return db.prepare('SELECT * FROM crawl_job WHERE id = ?').get(id) as Record<string, unknown> | undefined
}
