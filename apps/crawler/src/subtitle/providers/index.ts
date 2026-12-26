import type { SidecarLogger } from '../../http/types.ts'
import type { ProviderFetch, SubtitleProvider } from '../provider.ts'
import { AssrtProvider } from './assrt.ts'
import { MockSubtitleProvider } from './mock.ts'

export interface ProviderFactoryOptions {
  token: string
  fetch: ProviderFetch
  logger?: SidecarLogger
  /** 离线验证模式：不访问 assrt，返回本地模拟字幕 */
  mock?: boolean
}

/** 组合根：只有这里知道具体 provider，上层只拿契约（S-45） */
export function createSubtitleProvider(options: ProviderFactoryOptions): SubtitleProvider {
  if (options.mock === true) return new MockSubtitleProvider()
  return new AssrtProvider({ token: options.token, fetch: options.fetch, logger: options.logger })
}
