import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { assertWhitelisted } from './targets/index.ts'

export const REPO_ROOT = resolve(import.meta.dirname, '../../..')

export function writeGenerated(relPath: string, source: string, body: string): boolean {
  assertWhitelisted(relPath)
  const abs = join(REPO_ROOT, relPath)
  const content = `// 自动生成，勿手改（源：${source}）\n${body.replace(/\s+$/, '')}\n`
  const old = existsSync(abs) ? readFileSync(abs, 'utf8') : null
  if (old === content) return false
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content, 'utf8')
  return true
}

export function readSource(relPath: string): string {
  return readFileSync(join(REPO_ROOT, relPath), 'utf8')
}
