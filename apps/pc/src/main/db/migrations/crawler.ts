import { BASE_META, type MigrationChain } from './base.ts'

/** crawler.db：P5 由抓取服务自己迁移，P3 只保证空库可建、版本可读 */
export const CRAWLER_CHAIN: MigrationChain = {
  target: 1,
  steps: { 1: BASE_META },
}
