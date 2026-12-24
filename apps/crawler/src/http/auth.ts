import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { SidecarLogger } from './types.ts'

/** 每次启动生成一次性 token；主进程从 stdout 握手行取走，不落盘、不下发 renderer */
export function createToken(): string {
  return randomBytes(24).toString('hex')
}

const PREFIX = 'Bearer '

/** 常量时间比较；头缺失、前缀不符、长度不符一律 false */
export function isAuthorized(header: string | undefined, token: string): boolean {
  if (!header || !header.startsWith(PREFIX)) return false
  const given = Buffer.from(header.slice(PREFIX.length), 'utf8')
  const want = Buffer.from(token, 'utf8')
  if (given.length !== want.length) return false
  return timingSafeEqual(given, want)
}

/** 默认 logger：只记方法、路径、状态码，绝不打印 Authorization */
export function createLogger(sink: (line: string) => void = (line) => console.error(line)): SidecarLogger {
  const write = (level: string, message: string, meta?: Record<string, unknown>): void => {
    const tail = meta && Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : ''
    sink(`[crawler:${level}] ${message}${tail}`)
  }
  return {
    info: (m, meta) => write('info', m, meta),
    warn: (m, meta) => write('warn', m, meta),
    error: (m, meta) => write('error', m, meta),
  }
}
