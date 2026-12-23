import { SCHEMA_V2 } from '../schema-v2.ts'
import { BASE_META, type MigrationChain } from './base.ts'

/** user.db：账号与会话；版本 1 只有 meta，版本 2 是 P2 的五表 */
export const USER_CHAIN: MigrationChain = {
  target: 2,
  steps: { 1: BASE_META, 2: SCHEMA_V2 },
}
