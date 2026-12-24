import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { assertWhitelisted } from './targets/index.ts'

export const REPO_ROOT = resolve(import.meta.dirname, '../../..')

/** CSS 里 `//` 不是注释，会把紧跟的 `:root` 规则一起吞掉：CSS 产物必须用 `/* *\/` 头 */
export function writeGenerated(relPath: string, source: string, body: string, style: '//' | '/*' = '//'): boolean {
  assertWhitelisted(relPath)
  const abs = join(REPO_ROOT, relPath)
  const header = style === '/*' ? `/* 自动生成，勿手改（源：${source}） */` : `// 自动生成，勿手改（源：${source}）`
  const content = `${header}\n${body.replace(/\s+$/, '')}\n`
  const old = existsSync(abs) ? readFileSync(abs, 'utf8') : null
  if (old === content) return false
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content, 'utf8')
  return true
}

export function readSource(relPath: string): string {
  return readFileSync(join(REPO_ROOT, relPath), 'utf8')
}
