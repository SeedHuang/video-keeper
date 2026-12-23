import type { MigrationChain } from './base.ts'
import { LIBRARY_CHAIN } from './library.ts'
import { USER_CHAIN } from './user.ts'
import { SYNC_CHAIN } from './sync.ts'
import { CRAWLER_CHAIN } from './crawler.ts'

export type { MigrationChain } from './base.ts'

/** 一个库一份迁移链：同一个 `user_version` 概念，各库各自递进 */
export const CHAINS: Record<string, MigrationChain> = {
  'user.db': USER_CHAIN,
  'library.db': LIBRARY_CHAIN,
  'sync.db': SYNC_CHAIN,
  'crawler.db': CRAWLER_CHAIN,
}
