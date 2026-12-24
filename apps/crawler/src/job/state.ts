import type { DatabaseSync } from 'node:sqlite'

export type JobAction = 'pause' | 'resume' | 'cancel' | 'retry'

export interface JobRow {
  id: string
  source_id: string
  source_version: number
  state: string
  entry_url: string
  total_items: number | null
  done_items: number
  checkpoint_json: string | null
  error: string | null
  created_at: number
  started_at: number | null
  finished_at: number | null
}

export type TransitionResult =
  | { ok: true; state: string }
  | { ok: false; status: number; error: string; message: string }

export function getJobRow(db: DatabaseSync, id: string): JobRow | null {
  const row = db.prepare('SELECT * FROM crawl_job WHERE id = ?').get(id) as JobRow | undefined
  return row ?? null
}

const ALLOWED: Record<JobAction, string[]> = {
  pause: ['running'],
  resume: ['paused'],
  cancel: ['queued', 'running', 'paused'],
  retry: ['failed', 'interrupted'],
}

const NEXT: Record<JobAction, string> = {
  pause: 'paused',
  resume: 'running',
  cancel: 'canceled',
  retry: 'running',
}

/** 四个控制动作：状态机非法迁移一律 422，`cancel` 不动已产生的结果 */
export function transition(db: DatabaseSync, id: string, action: JobAction, now: number): TransitionResult {
  const job = getJobRow(db, id)
  if (!job) return { ok: false, status: 404, error: 'E_JOB_NOT_FOUND', message: `任务不存在：${id}` }
  if (!ALLOWED[action].includes(job.state)) {
    return {
      ok: false,
      status: 422,
      error: 'bad_state',
      message: `任务当前是 ${job.state}，不能执行 ${action}`,
    }
  }
  const next = NEXT[action]
  if (action === 'cancel') {
    db.prepare("UPDATE crawl_job SET state = 'canceled', finished_at = ? WHERE id = ?").run(now, id)
  } else if (action === 'pause') {
    db.prepare("UPDATE crawl_job SET state = 'paused' WHERE id = ?").run(id)
  } else if (action === 'resume') {
    db.prepare("UPDATE crawl_job SET state = 'running', finished_at = NULL WHERE id = ?").run(id)
  } else {
    db.prepare("UPDATE crawl_job SET state = 'running', finished_at = NULL, error = NULL WHERE id = ?").run(id)
  }
  return { ok: true, state: next }
}

/** 批量暂停：running 与 queued 一并转 paused */
export function pauseAll(db: DatabaseSync): number {
  const r = db.prepare("UPDATE crawl_job SET state = 'paused' WHERE state IN ('running', 'queued')").run()
  return Number(r.changes)
}

export function jobCounts(db: DatabaseSync): Record<string, number> {
  const rows = db.prepare('SELECT state, count(*) AS n FROM crawl_job GROUP BY state').all() as { state: string; n: number }[]
  const counts: Record<string, number> = {
    queued: 0,
    running: 0,
    paused: 0,
    done: 0,
    failed: 0,
    interrupted: 0,
    canceled: 0,
  }
  for (const row of rows) counts[row.state] = row.n
  return counts
}
