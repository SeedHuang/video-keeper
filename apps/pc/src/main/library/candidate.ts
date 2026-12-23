export interface CandidateInput {
  /** 相对 `resource` 的 posix 路径 */
  relPath: string
  size: number
}

export type IgnoreReason = 'part' | 'conflict' | 'hidden' | 'temp_prefix' | 'ipinfo' | 'not_directory'

/** 忽略清单（`library/index.md:50`）：扫描与对账共用同一份判定 */
export function ignoreReason(relPath: string): IgnoreReason | null {
  const segs = relPath.split('/')
  const base = segs[segs.length - 1] ?? ''
  if (segs[0] === 'ipinfo') return 'ipinfo'
  if (base.toLowerCase().endsWith('.part')) return 'part'
  if (base.toLowerCase().includes('.conflict-')) return 'conflict'
  if (segs.some((s) => s.startsWith('.'))) return 'hidden'
  if (base.toLowerCase().startsWith('tmp-')) return 'temp_prefix'
  return null
}

export function isIgnored(relPath: string): boolean {
  return ignoreReason(relPath) !== null
}

/** 候选判定只两条：扩展名在白名单内、大小 > 0；不做内容嗅探 */
export function isCandidate(
  input: CandidateInput,
  classify: (ext: string) => unknown,
): boolean {
  if (input.size <= 0) return false
  const base = input.relPath.split('/').pop() ?? ''
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return false
  return classify(base.slice(dot)) !== null
}
