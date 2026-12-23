import { BASE_META, type MigrationChain } from './base.ts'

/**
 * sync.db：v1 只有版本表；v2（P4）建三张业务表。
 * 三表互不关联，`path` 是唯一自然键；删除事件靠 `deleted_at` 游标增量拉取。
 */
const SCHEMA_SYNC_V2 = `
CREATE TABLE IF NOT EXISTS sync_deletion (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  deleted_at INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  origin_device_id TEXT,
  size_bytes INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_del_time ON sync_deletion(deleted_at);
CREATE TABLE IF NOT EXISTS sync_rejected (
  path TEXT PRIMARY KEY,
  rejected_at INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  origin_device_id TEXT,
  resolved_at INTEGER
);
CREATE TABLE IF NOT EXISTS sync_hashcache (
  path TEXT PRIMARY KEY,
  size_bytes INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  hash TEXT NOT NULL,
  computed_at INTEGER NOT NULL
);
`

export const SYNC_CHAIN: MigrationChain = {
  target: 2,
  steps: {
    1: BASE_META,
    2: SCHEMA_SYNC_V2,
  },
}
