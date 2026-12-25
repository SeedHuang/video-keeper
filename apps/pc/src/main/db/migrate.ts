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
  ],
}

function repairOptionalColumns(db: DatabaseSync, file: string): void {
  for (const item of OPTIONAL_COLUMNS[file] ?? []) {
    const columns = db.prepare(`PRAGMA table_info(${item.table})`).all() as { name: string }[]
    if (!columns.some((column) => column.name === item.column)) db.exec(item.ddl)
  }
}

/**
 * 版本号已到目标但表缺失时补齐（幂等）。
 * 典型场景：`crawler.db` 被写成了别的库的形状，版本号停在 2，
 * sidecar 启动后 `recoverRunning` 直接报 `no such table: crawl_job` 并退出。
 */
const OPTIONAL_TABLES: Record<string, { table: string; ddl: string }[]> = {
  'crawler.db': [{ table: 'crawl_job', ddl: CRAWLER_V3 }],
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
