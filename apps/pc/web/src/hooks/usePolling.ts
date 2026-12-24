import { useEffect, useRef } from 'react'

/** 自续 setTimeout：等上一次请求落地再排下一次；卸载即停 */
export function usePolling(task: () => void | Promise<unknown>, intervalMs: number, enabled = true): void {
  const saved = useRef(task)
  saved.current = task

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const tick = async () => {
      await saved.current()
      if (stopped) return
      timer = setTimeout(() => void tick(), intervalMs)
    }

    timer = setTimeout(() => void tick(), intervalMs)
    return () => {
      stopped = true
      if (timer !== null) clearTimeout(timer)
    }
  }, [intervalMs, enabled])
}
