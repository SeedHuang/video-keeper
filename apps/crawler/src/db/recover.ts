import type { DatabaseSync } from 'node:sqlite'

export interface RecoverResult {
  interrupted: number
}

/**
 * 启动复位：把上次崩溃残留的 `running` 一律改 `interrupted`。
 * `finished_at` 保持 NULL、`done_items` 不动、绝不写 `done`（S-08）。
 */
export function recoverRunning(db: DatabaseSync): RecoverResult {
  db.exec('BEGIN')
  try {
    const r = db.prepare("UPDATE crawl_job SET state = 'interrupted' WHERE state = 'running'").run()
    db.exec('COMMIT')
    return { interrupted: Number(r.changes) }
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
