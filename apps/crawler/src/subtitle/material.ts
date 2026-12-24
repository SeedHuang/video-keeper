import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { extOf } from './zip.ts'

/** 同库双写靠 WAL + `busy_timeout`，`SQLITE_BUSY` 退避 3 次（100ms 起）后才判失败（S-50） */
export const BUSY_RETRIES = 3
export const BUSY_BASE_MS = 100
export const BUSY_TIMEOUT_MS = 5000

export interface MaterialInput {
  libraryDb: DatabaseSync
  ipId: string
  /** 相对路径 `media/subtitles/<ipId>/<lang>.<ext>` */
  path: string
  /** 必填：`material.lang` 不允许为空（S-51） */
  lang: string
  sizeBytes: number
  now: number
  fileId?: string
  retries?: number
  /** 可注入：单测不真等 100 / 200 / 400ms */
  sleep?: (ms: number) => Promise<void>
}

export interface MaterialResult {
  fileId: string
  created: boolean
  /** 真正退避了几次（0 表示一次写成） */
  retries: number
}

function isBusy(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /SQLITE_BUSY|database is locked/i.test(message)
}

function writeOnce(input: MaterialInput): { fileId: string; created: boolean } {
  const db = input.libraryDb
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`)
  db.exec('BEGIN IMMEDIATE')
  try {
    const existing = db.prepare('SELECT id FROM library_file WHERE path = ?').get(input.path) as
      | { id: string }
      | undefined
    const fileId = existing?.id ?? input.fileId ?? randomUUID()
    if (existing === undefined) {
      db.prepare(
        `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, probe_state, probe_json, state, created_at, updated_at, lang)
         VALUES (?, ?, 'subtitle', ?, ?, ?, 'ok', NULL, 'usable', ?, ?, ?)`,
      ).run(
        fileId,
        input.path,
        extOf(input.path) === '' ? 'srt' : extOf(input.path),
        input.sizeBytes,
        input.now,
        input.now,
        input.now,
        input.lang,
      )
    } else {
      db.prepare(
        `UPDATE library_file SET size_bytes = ?, mtime = ?, updated_at = ?, lang = ?, state = 'usable', probe_state = 'ok'
         WHERE id = ?`,
      ).run(input.sizeBytes, input.now, input.now, input.lang, fileId)
    }
    db.prepare(
      `INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'subtitle', 0)
       ON CONFLICT(material_id) DO UPDATE SET ip_id = excluded.ip_id, role = excluded.role`,
    ).run(fileId, input.ipId)
    db.exec('COMMIT')
    return { fileId, created: existing === undefined }
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

export interface BusyRetryOptions {
  retries?: number
  /** 可注入：单测不真等 100 / 200 / 400ms */
  sleep?: (ms: number) => Promise<void>
}

/** `SQLITE_BUSY` 退避重试：100ms 起、每次翻倍，默认最多 3 次 */
export async function withBusyRetry<T>(
  task: () => T,
  options: BusyRetryOptions = {},
): Promise<{ value: T; retries: number }> {
  const retries = options.retries ?? BUSY_RETRIES
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  let attempt = 0
  for (;;) {
    try {
      return { value: task(), retries: attempt }
    } catch (err) {
      if (!isBusy(err) || attempt >= retries) throw err
      await sleep(BUSY_BASE_MS * 2 ** attempt)
      attempt += 1
    }
  }
}

export async function recordSubtitleMaterial(input: MaterialInput): Promise<MaterialResult> {
  const { value, retries } = await withBusyRetry(() => writeOnce(input), {
    retries: input.retries,
    sleep: input.sleep,
  })
  return { ...value, retries }
}
