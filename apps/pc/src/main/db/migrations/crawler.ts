import type { DatabaseSync } from 'node:sqlite'
import { BASE_META, type MigrationChain } from './base.ts'

/**
 * crawler.db v2：六张业务表 + 四条索引（spec §3.2）。
 * 运行期只由 crawler sidecar 打开本库；主进程只在 `ensureDatabases` 里迁移。
 */
export const CRAWLER_V2 = `
CREATE TABLE IF NOT EXISTS crawl_source (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, recipe_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS crawl_job (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, source_version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','paused','done','failed','interrupted','canceled')),
  entry_url TEXT NOT NULL, total_items INTEGER, done_items INTEGER NOT NULL DEFAULT 0,
  checkpoint_json TEXT, error TEXT, created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_job_state ON crawl_job(state, created_at);
CREATE TABLE IF NOT EXISTS crawl_result (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, source_url TEXT NOT NULL, payload_json TEXT NOT NULL, confidence REAL,
  match_status TEXT NOT NULL CHECK (match_status IN ('pending','matched','confirmed','rejected')),
  matched_ip_id TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_result_job ON crawl_result(job_id, match_status);
CREATE TABLE IF NOT EXISTS subtitle_job (
  id TEXT PRIMARY KEY, ip_id TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'assrt', query TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','no_match','done','failed','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL, finished_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_sjob_state ON subtitle_job(state, created_at);
CREATE TABLE IF NOT EXISTS subtitle_result (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, provider_sub_id TEXT NOT NULL, lang TEXT, title TEXT,
  score REAL, state TEXT NOT NULL CHECK (state IN ('candidate','downloaded','bound','rejected')),
  local_path TEXT, source_url TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sres_job ON subtitle_result(job_id, state);
CREATE TABLE IF NOT EXISTS crawl_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

/** crawler.db v3：`crawl_result` 去 `confidence` 列（spec §3.2）；供缺表修复路径补表用 */
export const CRAWLER_V3 = `
CREATE TABLE IF NOT EXISTS crawl_source (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, recipe_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS crawl_job (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, source_version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','paused','done','failed','interrupted','canceled')),
  entry_url TEXT NOT NULL, total_items INTEGER, done_items INTEGER NOT NULL DEFAULT 0,
  checkpoint_json TEXT, error TEXT, created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_job_state ON crawl_job(state, created_at);
CREATE TABLE IF NOT EXISTS crawl_result (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, source_url TEXT NOT NULL, payload_json TEXT NOT NULL,
  match_status TEXT NOT NULL CHECK (match_status IN ('pending','matched','confirmed','rejected')),
  matched_ip_id TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_result_job ON crawl_result(job_id, match_status);
CREATE TABLE IF NOT EXISTS subtitle_job (
  id TEXT PRIMARY KEY, ip_id TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'assrt', query TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','no_match','done','failed','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL, finished_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_sjob_state ON subtitle_job(state, created_at);
CREATE TABLE IF NOT EXISTS subtitle_result (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, provider_sub_id TEXT NOT NULL, lang TEXT, title TEXT,
  score REAL, state TEXT NOT NULL CHECK (state IN ('candidate','downloaded','bound','rejected')),
  local_path TEXT, source_url TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sres_job ON subtitle_result(job_id, state);
CREATE TABLE IF NOT EXISTS crawl_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

/**
 * v3 步骤：先查 `PRAGMA table_info(crawl_result)`，表或列不存在直接返回
 * （兼容「version=2 但没有 crawl_* 表」的库，不抛 no such table），否则删 `confidence` 列。
 */
export const CRAWLER_V3_STEP = (db: DatabaseSync): void => {
  const columns = db.prepare('PRAGMA table_info(crawl_result)').all() as { name: string }[]
  if (!columns.some((column) => column.name === 'confidence')) return
  db.exec('ALTER TABLE crawl_result DROP COLUMN confidence')
}

/** crawler.db：P5 由抓取服务自己迁移，P3 只保证空库可建、版本可读 */
export const CRAWLER_CHAIN: MigrationChain = {
  target: 3,
  steps: { 1: BASE_META, 2: CRAWLER_V2, 3: CRAWLER_V3_STEP },
}
