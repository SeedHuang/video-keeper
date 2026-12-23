export type ParsedRange =
  | { kind: 'full' }
  | { kind: 'partial'; start: number; end: number }
  | { kind: 'unsatisfiable' }

/**
 * 解析单个 `Range` 头，只支持 `bytes=` 的单区间：
 * `bytes=a-b`、`bytes=a-`、`bytes=-n`。语法错按无 `Range` 处理（回 200）。
 */
export function parseRange(header: string | undefined, size: number): ParsedRange {
  if (!header) return { kind: 'full' }
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m) return { kind: 'full' }

  const [, rawStart, rawEnd] = m
  if (rawStart === '' && rawEnd === '') return { kind: 'full' }

  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) return { kind: 'unsatisfiable' }
    const start = Math.max(0, size - suffix)
    return { kind: 'partial', start, end: size - 1 }
  }

  const start = Number(rawStart)
  if (!Number.isFinite(start) || start >= size) return { kind: 'unsatisfiable' }
  const end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1)
  if (!Number.isFinite(end) || end < start) return { kind: 'unsatisfiable' }
  return { kind: 'partial', start, end }
}

export function contentRange(start: number, end: number, size: number): string {
  return `bytes ${start}-${end}/${size}`
}
