import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DB_FILES, ensureWritableDir, resolveDataRoot } from './paths.ts'
import { SCHEMA_V2 } from './schema-v2.ts'

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO meta (key, value) VALUES ('schemaVersion', '1');
`

const MIGRATIONS: Record<number, string> = { 2: SCHEMA_V2 }
const TARGET_VERSION = 2

export interface EnsureResult {
  created: string[]
  skipped: string[]
}

export function ensureDatabases(root: string): EnsureResult {
  ensureWritableDir(root)
  const created: string[] = []
  const skipped: string[] = []

  for (const file of DB_FILES) {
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
      db.exec('BEGIN')
      try {
        // 每次启动都跑一遍 IF NOT EXISTS / OR IGNORE：既保证幂等，也让「库被占用 / 只读」在写操作上暴露出来
        db.exec(SCHEMA_V1)
        let version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
        if (version < 1) {
          db.exec('PRAGMA user_version = 1')
          version = 1
        }
        while (version < TARGET_VERSION) {
          const next = version + 1
          const sql = MIGRATIONS[next]
          if (!sql) throw new Error(`缺少版本 ${next} 的迁移脚本`)
          db.exec(sql)
          db.exec(`PRAGMA user_version = ${next}`)
          version = next
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    } catch (err) {
      throw new Error(`迁移失败：${path}（${(err as Error).message}）`)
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
