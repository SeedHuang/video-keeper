import type { DatabaseSync } from 'node:sqlite'

export interface MigrationChain {
  /** 该库支持的最终版本；`PRAGMA user_version` 不允许超过它 */
  target: number
  /** 版本号 → 该版本的 DDL 或步骤函数；版本 1 每次启动都会重跑（全是 IF NOT EXISTS） */
  steps: Record<number, string | ((db: DatabaseSync) => void)>
}

export const BASE_META = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO meta (key, value) VALUES ('schemaVersion', '1');
`
