import { ProviderError } from './provider.ts'
import { QuotaExceededError } from './quota.ts'

/** 失败分类：队列只按这里的结果分流，不读上游原文（S-53、S-54、S-55） */
export type FailureKind = 'no_match' | 'retryable' | 'auth' | 'quota' | 'disk' | 'fatal'

export interface ClassifiedFailure {
  kind: FailureKind
  /** 落库状态 */
  state: 'failed' | 'no_match' | 'queued'
  /** 是否整队暂停（`auth` / 磁盘写失败） */
  pauseQueue: boolean
  /** `30900` 与本地配额不记失败：`attempts` 前后相同 */
  countsAsAttempt: boolean
  message: string
  retryAfterMs: number
}

export const MAX_ATTEMPTS = 3
export const RETRY_BASE_MS = 30000
export const DISK_MESSAGE = '磁盘空间不足，字幕无法保存'
export const AUTH_MESSAGE = '字幕源 token 无效，请去设置里重新配置'

export function isDiskError(err: unknown): boolean {
  const code = (err as { code?: unknown }).code
  if (code === 'ENOSPC') return true
  const message = err instanceof Error ? err.message : String(err)
  return /ENOSPC|no space left|磁盘|空间不足/i.test(message)
}

export function retryDelayMs(attempts: number): number {
  return RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1)
}

export function classifyFailure(err: unknown): ClassifiedFailure {
  if (err instanceof QuotaExceededError) {
    return {
      kind: 'quota',
      state: 'queued',
      pauseQueue: false,
      countsAsAttempt: false,
      message: '配额已用完，稍后自动重试',
      retryAfterMs: err.retryAfterMs,
    }
  }
  if (err instanceof ProviderError) {
    if (err.kind === 'auth') {
      return { kind: 'auth', state: 'failed', pauseQueue: true, countsAsAttempt: true, message: AUTH_MESSAGE, retryAfterMs: 0 }
    }
    if (err.kind === 'quota') {
      // 上游 30900：回 queued、attempts 不变（S-48）
      return {
        kind: 'quota',
        state: 'queued',
        pauseQueue: false,
        countsAsAttempt: false,
        message: '配额已用完，稍后自动重试',
        retryAfterMs: RETRY_BASE_MS,
      }
    }
    if (err.kind === 'no_match') {
      return { kind: 'no_match', state: 'no_match', pauseQueue: false, countsAsAttempt: true, message: err.message, retryAfterMs: 0 }
    }
    return {
      kind: 'retryable',
      state: 'failed',
      pauseQueue: false,
      countsAsAttempt: true,
      message: '字幕源暂时不可用，稍后重试',
      retryAfterMs: RETRY_BASE_MS,
    }
  }
  if (isDiskError(err)) {
    return { kind: 'disk', state: 'failed', pauseQueue: true, countsAsAttempt: true, message: DISK_MESSAGE, retryAfterMs: 0 }
  }
  return {
    kind: 'fatal',
    state: 'failed',
    pauseQueue: false,
    countsAsAttempt: true,
    message: '字幕处理失败，稍后重试',
    retryAfterMs: RETRY_BASE_MS,
  }
}
