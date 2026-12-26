import { Button, Progress } from 'antd'
import type { KeeperImportTask } from '@/types/keeper'

export const ACTIVE_PHASES = ['copying', 'indexing', 'probing', 'repackaging']

export const PHASE_LABEL: Record<string, string> = {
  copying: '复制中',
  indexing: '建立索引',
  probing: '探测元数据',
  repackaging: '重封装中',
  done: '完成',
  canceled: '已取消',
  failed: '失败',
}

function fmtImportBytes(n: number | undefined | null): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`
}

export function importPercent(task: KeeperImportTask): number {
  if (task.phase === 'repackaging') {
    const p = task.repackPercent
    if (typeof p !== 'number' || !Number.isFinite(p)) return 0
    return Math.max(0, Math.min(100, Math.round(p)))
  }
  if (task.totalBytes <= 0) return task.phase === 'done' ? 100 : 0
  return Math.min(100, Math.round((task.copiedBytes / task.totalBytes) * 100))
}

export function sameImportTasks(prev: KeeperImportTask[], next: KeeperImportTask[]): boolean {
  if (prev === next) return true
  if (prev.length !== next.length) return false
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i]
    const b = next[i]
    if (
      a.id !== b.id ||
      a.phase !== b.phase ||
      a.copiedBytes !== b.copiedBytes ||
      a.error !== b.error ||
      (a.repackPercent ?? null) !== (b.repackPercent ?? null) ||
      (a.repackDone ?? 0) !== (b.repackDone ?? 0) ||
      (a.repackTotal ?? 0) !== (b.repackTotal ?? 0) ||
      (a.repackPath ?? null) !== (b.repackPath ?? null) ||
      (a.repackError ?? null) !== (b.repackError ?? null)
    ) {
      return false
    }
  }
  return true
}

export interface ImportProgressSummary {
  hasTasks: boolean
  activeCount: number
  percent: number
  /** 活动任务是否全部处于重封装阶段（用于把文案从「上传中」切到「重封装中」） */
  onlyRepackaging: boolean
}

/** 汇总「当前上传中」任务数与整体进度：活动任务按字节加权；重封装阶段用 ffmpeg 实时进度 */
export function summarizeImportProgress(tasks: KeeperImportTask[]): ImportProgressSummary {
  const hasTasks = tasks.length > 0
  const active = tasks.filter((task) => ACTIVE_PHASES.includes(task.phase))
  if (active.length === 0) return { hasTasks, activeCount: 0, percent: 0, onlyRepackaging: false }
  let total = 0
  let copied = 0
  for (const task of active) {
    const taskTotal = Number.isFinite(task.totalBytes) && task.totalBytes > 0 ? task.totalBytes : 0
    const taskCopied =
      task.phase === 'repackaging'
        ? (taskTotal * importPercent(task)) / 100
        : Number.isFinite(task.copiedBytes) && task.copiedBytes > 0
          ? task.copiedBytes
          : 0
    total += taskTotal
    copied += Math.min(taskTotal, taskCopied)
  }
  const percent =
    total > 0
      ? Math.min(100, Math.round((copied / total) * 100))
      : Math.round(active.reduce((sum, task) => sum + importPercent(task), 0) / active.length)
  return {
    hasTasks,
    activeCount: active.length,
    percent,
    onlyRepackaging: active.every((task) => task.phase === 'repackaging'),
  }
}

export function ImportCards({ tasks, onCancel }: { tasks: KeeperImportTask[]; onCancel: (id: string) => void }) {
  return (
    <>
      {tasks.map((task) => {
        const percent = importPercent(task)
        const files = Array.isArray(task.files) ? task.files : []
        const rawProbeError = (task as { probeError?: unknown }).probeError
        const probeError = typeof rawProbeError === 'string' ? rawProbeError : ''
        const rawRepackError = (task as { repackError?: unknown }).repackError
        const repackError = typeof rawRepackError === 'string' ? rawRepackError : ''
        const errorText = task.error === null || task.error === undefined || task.error === '' ? '' : ` · ${task.error}`
        const repackTotal = typeof task.repackTotal === 'number' && task.repackTotal > 0 ? task.repackTotal : 0
        const repackDone = typeof task.repackDone === 'number' ? Math.max(0, task.repackDone) : 0
        const repackFile = typeof task.repackPath === 'string' && task.repackPath !== '' ? task.repackPath.split('/').pop() ?? '' : ''
        const mainText =
          task.phase === 'repackaging'
            ? `${PHASE_LABEL.repackaging} · ${percent}%${
                repackTotal > 0 ? `（${Math.min(repackDone, repackTotal)}/${repackTotal} 个）` : ''
              }${repackFile !== '' ? ` · ${repackFile}` : ''}`
            : `${PHASE_LABEL[task.phase] ?? task.phase} · ${percent}%（${fmtImportBytes(task.copiedBytes)} / ${fmtImportBytes(task.totalBytes)}）`
        return (
          <div className="import-card" key={task.id}>
            <div className="meta">
              {mainText}
              {errorText}
              {probeError !== '' ? ` · 探测失败：${probeError}` : ''}
              {repackError !== '' ? ` · 重封装失败：${repackError}` : ''}
            </div>
            <Progress percent={percent} showInfo={false} size={['100%', 4]} />
            <div className="import-files">
              {files.map((file, index) => {
                const cls = file.status === 'done' ? ' ok' : file.status === 'failed' ? ' bad' : ''
                const reason = file.reason === null || file.reason === undefined || file.reason === '' ? '' : ` · ${file.reason}`
                return (
                  <span className={`import-file${cls}`} key={`${file.name}-${index}`}>
                    {file.name} · {file.status}
                    {reason}
                  </span>
                )
              })}
            </div>
            {task.phase === 'copying' ? (
              <Button size="small" autoInsertSpace={false} onClick={() => onCancel(task.id)}>
                取消
              </Button>
            ) : null}
          </div>
        )
      })}
    </>
  )
}
