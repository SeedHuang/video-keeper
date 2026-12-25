/** root 切换钩子：注入真实 watcher / 扫描 / 分片，测试用假实现记录调用序（P-5 / P-6） */
export interface RootSwitchHooks {
  stopWatcher(): void
  scanAll(root: string): void
  bindAll(root: string): void
  buildShards(): void
  probePending(root: string): void
  startWatcher(root: string): void
}

export interface RootSwitchResult {
  ok: boolean
  message?: string
}

const stageText = (stage: string, err: unknown): string => `${stage}: ${err instanceof Error ? err.message : String(err)}`

/**
 * 同步切换资源根：停旧 watcher → 新根扫描 / 绑定 / 分片 / 探测 → 重启 watcher。
 * 任一中间阶段抛错经 `onError(stage, err)` 上报并继续走到 `startWatcher`，不回滚路径、不删旧目录。
 */
export function switchLibraryRoot(
  hooks: RootSwitchHooks,
  newRoot: string,
  onError?: (stage: string, err: unknown) => void,
): RootSwitchResult {
  const failures: string[] = []
  const run = (stage: string, fn: () => void): void => {
    try {
      fn()
    } catch (err) {
      failures.push(stageText(stage, err))
      onError?.(stage, err)
    }
  }

  run('stopWatcher', () => hooks.stopWatcher())
  run('scan', () => hooks.scanAll(newRoot))
  run('bind', () => hooks.bindAll(newRoot))
  run('shards', () => hooks.buildShards())
  run('probe', () => hooks.probePending(newRoot))
  run('startWatcher', () => hooks.startWatcher(newRoot))

  if (failures.length === 0) return { ok: true }
  return { ok: false, message: `资源目录已切换，但切换流程有步骤失败（${failures.join('；')}）` }
}

/** watcher 批处理 / 对账共用：每次现读根，不闭包捕获旧根；根为空直接跳过 */
export function createRootedBatchHandler(
  getRoot: () => string | null,
  run: (root: string) => void,
): () => void {
  return () => {
    const root = getRoot()
    if (!root) return
    run(root)
  }
}
