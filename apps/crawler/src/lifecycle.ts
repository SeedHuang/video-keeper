import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'
import { join } from 'node:path'

/** 退出三选一：继续跑完再退 / 暂停后退 / 立即中断 */
export type QuitChoice = 'continue' | 'pause' | 'interrupt'

export interface JobCounts {
  running: number
  queued: number
}

/** 崩溃重启上限：第 4 次不再 spawn */
export const MAX_RESTART_ATTEMPTS = 3
/** `POST /shutdown` 的收摊上限（可注入，默认 5000ms） */
export const SHUTDOWN_TIMEOUT_MS = 5000

export function shouldRestart(attempts: number): boolean {
  return attempts < MAX_RESTART_ATTEMPTS
}

/**
 * 退出决策是纯函数：
 * - `continue` 且有未完成任务 → 降级为 `pause`（不留假 `running`）
 * - 无未完成任务时 `continue` → 直接退出
 */
export function decideOnQuit(counts: JobCounts, choice: QuitChoice): QuitChoice {
  if (choice === 'interrupt') return 'interrupt'
  if (counts.running > 0 || counts.queued > 0) return 'pause'
  return 'continue'
}

/** 该选择落到的任务状态 */
export function stateForQuit(choice: QuitChoice): 'paused' | 'interrupted' | null {
  if (choice === 'pause') return 'paused'
  if (choice === 'interrupt') return 'interrupted'
  return null
}

export const LOCK_FILE = 'crawler.lock'

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * 单实例锁：`<root>/crawler.lock` 记 pid。锁文件存在且 pid 已死视为陈旧锁，清掉重试一次。
 * 返回释放函数；释放只删自己写的锁文件。
 */
export function acquireInstanceLock(root: string): () => void {
  const path = join(root, LOCK_FILE)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(path, 'wx')
      try {
        writeSync(fd, String(process.pid))
      } finally {
        closeSync(fd)
      }
      return () => {
        try {
          if (readFileSync(path, 'utf8').trim() === String(process.pid)) unlinkSync(path)
        } catch {
          /* 锁已被清掉，忽略 */
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'EEXIST') throw err
      const holder = Number(readFileSync(path, 'utf8').trim())
      if (Number.isInteger(holder) && holder > 0 && alive(holder)) {
        throw new Error(`已有 crawler 实例在运行（pid ${holder}）`)
      }
      try {
        unlinkSync(path)
      } catch {
        /* 竞争失败就下一轮再试 */
      }
    }
  }
  throw new Error('单实例锁获取失败')
}
