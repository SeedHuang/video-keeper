import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { redact } from './redact.ts'

function dayStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}

export interface Logger {
  info(msg: string, ctx?: unknown): void
  warn(msg: string, ctx?: unknown): void
  error(msg: string, ctx?: unknown): void
  file: string
}

export function createLogger(opts: { root: string }): Logger {
  const dir = join(opts.root, 'logs')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `keeper-${dayStamp()}.log`)

  const write = (level: string, msg: string, ctx?: unknown) => {
    let safeCtx = ''
    if (ctx !== undefined) {
      try {
        safeCtx = ` ${JSON.stringify(redact(ctx))}`
      } catch {
        safeCtx = ` ${String(redact(String(ctx)))}`
      }
    }
    const line = `${new Date().toISOString()} ${level} ${redact(msg)}${safeCtx}\n`
    appendFileSync(file, line, { encoding: 'utf8', flag: 'a' })
  }

  return {
    info: (msg, ctx) => write('INFO', msg, ctx),
    warn: (msg, ctx) => write('WARN', msg, ctx),
    error: (msg, ctx) => write('ERROR', msg, ctx),
    file,
  }
}
