import Fastify from 'fastify'
import type { FastifyInstance } from 'fastify'
import type { Logger } from '../logging/logger.ts'
import { registerHealth } from './health.ts'

export interface StartOpts {
  port: number
  retries: number
  /** 监听地址；单测默认回环，桌面端传 `0.0.0.0` 供同一 Wi-Fi 的手机访问受限接口 */
  host?: string
  logger?: Pick<Logger, 'info' | 'error'>
  register?: (app: FastifyInstance) => void
}

export interface RunningServer {
  port: number
  close(): Promise<void>
}

export async function startServer(opts: StartOpts): Promise<RunningServer> {
  let attempt = 0
  for (;;) {
    const app = Fastify({ logger: false })
    registerHealth(app)
    opts.register?.(app)
    try {
      await app.listen({ host: opts.host ?? '127.0.0.1', port: opts.port })
      const addr = app.server.address()
      const port = typeof addr === 'object' && addr !== null ? addr.port : opts.port
      return { port, close: () => app.close() }
    } catch (err) {
      attempt += 1
      const code = (err as NodeJS.ErrnoException).code
      opts.logger?.error('启动失败', { attempt, code })
      await app.close().catch(() => {})
      if (code !== 'EADDRINUSE') throw err
      if (attempt > opts.retries) {
        throw new Error(`端口 ${opts.port} EADDRINUSE，重试 ${opts.retries} 次后失败`)
      }
    }
  }
}
