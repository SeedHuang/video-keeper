import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DB_FILES, ensureWritableDir, resolveDataRoot } from './paths.ts'
import { CHAINS } from './migrations/index.ts'
import { CRAWLER_V3 } from './migrations/crawler.ts'

export interface EnsureResult {
  created: string[]
  skipped: string[]
}

const BACKUP_DIR = 'backup'
const BACKUP_KEEP = 3

/** 后续版本追加的可选列：老库版本号已到 2 但没这些列时，启动时补齐（幂等） */
const OPTIONAL_COLUMNS: Record<string, { table: string; column: string; ddl: string }[]> = {
  'library.db': [
    { table: 'library_file', column: 'probe_error', ddl: 'ALTER TABLE library_file ADD COLUMN probe_error TEXT' },
    { table: 'library_file', column: 'lang', ddl: 'ALTER TABLE library_file ADD COLUMN lang TEXT' },
    { table: 'library_file', column: 'origin_hash', ddl: 'ALTER TABLE library_file ADD COLUMN origin_hash TEXT' },
    {
      table: 'library_file',
      column: 'pack_state',
      ddl: "ALTER TABLE library_file ADD COLUMN pack_state TEXT NOT NULL DEFAULT 'none'",
    },
    { table: 'library_file', column: 'pack_error', ddl: 'ALTER TABLE library_file ADD COLUMN pack_error TEXT' },
  ],
}

function repairOptionalColumns(db: DatabaseSync, file: string): void {
  for (const item of OPTIONAL_COLUMNS[file] ?? []) {
    const columns = db.prepare(`PRAGMA table_info(${item.table})`).all() as { name: string }[]
    if (!columns.some((column) => column.name === item.column)) db.exec(item.ddl)
  }
}

/** library.db v5 三张同步表 + 索引的幂等补表语句（不含 UPDATE meta） */
const LIBRARY_V5_REPAIR = `
CREATE TABLE IF NOT EXISTS library_deepseek_sync (key TEXT PRIMARY KEY, ip_id TEXT, kind TEXT, status TEXT NOT NULL, synced_at INTEGER, model TEXT, schema_version INTEGER, candidates_json TEXT, error TEXT, fail_count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ldsync_ip ON library_deepseek_sync(ip_id);
CREATE TABLE IF NOT EXISTS library_sync_run (id TEXT PRIMARY KEY, mode TEXT NOT NULL, status TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, succeeded INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, ambiguous INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, cancelled INTEGER NOT NULL DEFAULT 0, error TEXT, started_at INTEGER NOT NULL, finished_at INTEGER);
CREATE TABLE IF NOT EXISTS library_sync_item (run_id TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, source_paths TEXT, kind TEXT, stage TEXT NOT NULL, status TEXT NOT NULL, candidates_json TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (run_id, key));
CREATE INDEX IF NOT EXISTS idx_lsync_item_run ON library_sync_item(run_id, status);
`

/**
 * 版本号已到目标但表缺失时补齐（幂等）。
 * 典型场景：`crawler.db` 被写成了别的库的形状，版本号停在 2，
 * sidecar 启动后 `recoverRunning` 直接报 `no such table: crawl_job` 并退出。
 */
const OPTIONAL_TABLES: Record<string, { table: string; ddl: string }[]> = {
  'crawler.db': [{ table: 'crawl_job', ddl: CRAWLER_V3 }],
  'library.db': [
    { table: 'library_deepseek_sync', ddl: LIBRARY_V5_REPAIR },
    { table: 'library_sync_run', ddl: LIBRARY_V5_REPAIR },
    { table: 'library_sync_item', ddl: LIBRARY_V5_REPAIR },
  ],
}

function repairOptionalTables(db: DatabaseSync, file: string): void {
  for (const item of OPTIONAL_TABLES[file] ?? []) {
    const exists = db
      .prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(item.table)
    if (exists === undefined) db.exec(item.ddl)
  }
}

function backupDir(root: string): string {
  return join(root, BACKUP_DIR)
}

/** 迁移前把库复制到 backup/<db>-v<旧版本>-<时间戳>.db，只留最近 3 份 */
function backupDatabase(root: string, file: string, version: number): void {
  const dir = backupDir(root)
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  copyFileSync(join(root, file), join(dir, `${file}-v${version}-${stamp}.db`))

  const mine = readdirSync(dir)
    .filter((f) => f.startsWith(`${file}-v`))
    .sort()
  for (const old of mine.slice(0, Math.max(0, mine.length - BACKUP_KEEP))) {
    unlinkSync(join(dir, old))
  }
}

export function ensureDatabases(root: string): EnsureResult {
  ensureWritableDir(root)
  const created: string[] = []
  const skipped: string[] = []

  for (const file of DB_FILES) {
    const chain = CHAINS[file]
    if (!chain) throw new Error(`缺少 ${file} 的迁移链`)
    const path = join(root, file)
    const isNew = !existsSync(path)
    let db: DatabaseSync
    try {
      db = new DatabaseSync(path)
    } catch (err) {
      throw new Error(`打开库失败：${path}（${(err as Error).message}）`)
    }
    try {
      db.exec('PRAGMA journal_mode = WAL;')
      try {
        // 版本 1 每次启动都重跑：既保证幂等，也让「库被占用 / 只读」在写操作上暴露出来
        const step1 = chain.steps[1]
        if (typeof step1 !== 'function') db.exec(step1)
        let version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
        if (version < 1) {
          db.exec('PRAGMA user_version = 1')
          version = 1
        }
        if (version > chain.target) {
          throw new Error(`库版本 ${version} 高于程序支持的 ${chain.target}，请升级程序`)
        }
        if (version < chain.target) {
          if (!isNew) backupDatabase(root, file, version)
          db.exec('BEGIN')
          try {
            while (version < chain.target) {
              const next = version + 1
              const step = chain.steps[next]
              if (!step) throw new Error(`缺少版本 ${next} 的迁移脚本`)
              if (typeof step === 'function') step(db)
              else db.exec(step)
              db.exec(`PRAGMA user_version = ${next}`)
              version = next
            }
            db.exec('COMMIT')
          } catch (err) {
            db.exec('ROLLBACK')
            throw err
          }
        }
        repairOptionalColumns(db, file)
        repairOptionalTables(db, file)
      } catch (err) {
        throw new Error(`迁移失败：${path}（${(err as Error).message}）`)
      }
    } finally {
      db.close()
    }
    if (isNew) created.push(file)
    else skipped.push(file)
  }

  return { created, skipped }
}

if (process.argv[1]?.endsWith('migrate.ts')) {
  const i = process.argv.indexOf('--root')
  const root = i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : resolveDataRoot()
  const r = ensureDatabases(root)
  console.log(`[db] root=${root} created=${r.created.join(',') || '-'} skipped=${r.skipped.length}`)
}
