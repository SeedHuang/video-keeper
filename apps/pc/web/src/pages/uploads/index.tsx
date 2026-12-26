import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from '@umijs/max'
import { Button } from 'antd'
import { usePolling } from '@/hooks/usePolling'
import type { KeeperImportTask } from '@/types/keeper'
import { ImportCards, sameImportTasks, summarizeImportProgress } from './import-center'

export default function Uploads() {
  const navigate = useNavigate()
  const aliveRef = useRef(true)
  const [tasks, setTasks] = useState<KeeperImportTask[]>([])

  const refresh = useCallback(async () => {
    if (!aliveRef.current) return
    const fn = window.keeper?.library?.importTasks
    if (typeof fn !== 'function') return
    try {
      const raw = await fn()
      const next = Array.isArray(raw) ? raw : []
      if (!aliveRef.current) return
      setTasks((prev) => (sameImportTasks(prev, next) ? prev : next))
    } catch {
      // 桥调用失败不打断页面
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true
    void refresh()
    return () => {
      aliveRef.current = false
    }
  }, [refresh])

  usePolling(
    async () => {
      await refresh()
    },
    500,
    true,
  )

  useEffect(() => {
    const onDrop = window.keeper?.library?.onDrop
    if (typeof onDrop !== 'function') return
    let off: (() => void) | void
    try {
      off = onDrop(() => {
        void refresh()
      })
    } catch {
      return
    }
    return () => {
      if (typeof off === 'function') {
        try {
          off()
        } catch {
          // 卸载时注销失败不影响页面
        }
      }
    }
  }, [refresh])

  async function handleCancel(id: string) {
    const cancel = window.keeper?.library?.cancelImport
    try {
      if (typeof cancel === 'function') await cancel(id)
    } catch {
      // 取消失败时保留任务，下一次轮询刷新真实状态
    }
    await refresh()
  }

  const summary = summarizeImportProgress(tasks)

  return (
    <div data-testid="page.uploads" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="main" data-testid="uploads.main">
        <header className="topbar">
          <div>
            <h1>上传中心</h1>
            <div className="meta">
              {summary.activeCount > 0
                ? `${summary.onlyRepackaging ? '当前重封装中' : '当前上传中'} ${summary.activeCount} 个 · ${summary.percent}%`
                : '上传任务与进度'}
            </div>
          </div>
          <div className="top-actions">
            <Button
              autoInsertSpace={false}
              data-testid="uploads.back"
              onClick={() => navigate('/library')}
            >
              返回资源
            </Button>
          </div>
        </header>

        <div className="scroll">
          <section className="imports uploads-panel" data-testid="uploads.imports">
            <div className="meta">上传任务</div>
            {tasks.length === 0 ? (
              <div className="uploads-empty" data-testid="uploads.empty">
                暂无上传任务，把文件拖进窗口或回到资源页添加文件即可开始上传。
              </div>
            ) : (
              <div className="imports-list" data-testid="uploads.imports-list">
                <ImportCards tasks={tasks} onCancel={(id) => void handleCancel(id)} />
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
