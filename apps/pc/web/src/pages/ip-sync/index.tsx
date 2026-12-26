// src/pages/ip-sync/index.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from '@umijs/max'
import { Alert, Button, Card, Empty, Modal, Progress, Radio, Select, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { api } from '@/services/api'
import { usePolling } from '@/hooks/usePolling'

interface SyncRunVM {
  id: string
  mode: string
  status: string
  total: number
  done: number
  succeeded: number
  failed: number
  ambiguous: number
  skipped: number
  cancelled: number
  error: string | null
  startedAt: number
  finishedAt: number | null
}
interface Candidate {
  title: string
  foreignName: string | null
  year: number | null
  type: string
  overview: string | null
}
interface SyncItemVM {
  runId: string
  key: string
  label: string
  kind: string | null
  stage: string
  status: string
  candidates: Candidate[]
  error: string | null
  attempts: number
  updatedAt: number
}
interface PendingChoice {
  key: string
  label: string
  localTitle: string | null
  candidates: Candidate[]
}
interface SyncStateVM {
  active: SyncRunVM | null
  latest: SyncRunVM | null
  pendingChoices: PendingChoice[]
  runs: SyncRunVM[]
}
interface ItemsBlock {
  items: SyncItemVM[]
  total: number
}

const RUN_MODE_LABEL: Record<string, string> = { full: '全量', incremental: '增量', resync: '重新同步' }
const RUN_STATUS_LABEL: Record<string, string> = {
  running: '运行中',
  succeeded: '已完成',
  cancelled: '已取消',
  failed: '失败',
  interrupted: '已中断',
}
const ITEM_STATUS_LABEL: Record<string, string> = {
  pending: '待处理',
  classifying: '分类中',
  classified: '已分类',
  querying: '查询中',
  choosing: '二次查询中',
  success: '成功',
  failed: '失败',
  ambiguous: '待选择',
  skipped: '已跳过',
  cancelled: '已取消',
}
/** 明细表每页条数：服务端分页由 page/pageSize 与 total 驱动 */
const ITEM_PAGE_SIZE = 20
const STAGE_LABEL: Record<string, string> = { classify: '分类', detail: '详情', done: '完成' }
const KIND_LABEL: Record<string, string> = {
  movie: '电影',
  tvseries: '剧集',
  shortVideo: '短视频',
  music: '音乐',
  audiobook: '有声书',
  episode: '单集',
  unknown: '未知',
}
const ERROR_TEXT: Record<string, string> = {
  E_DEEPSEEK_UNAUTHORIZED: 'DeepSeek API Key 无效或无权限，已停止本轮',
  E_SHARD_BUILD_FAILED: '分片重建失败，已写入的 IP 数据保留',
  E_ROOT_UNRESOLVED: '所属作品待选择或未查到，先处理作品根后再重试单集',
  E_INTERRUPTED: '上次运行被中断，已恢复',
  E_REQUEST_LIMIT: '达到本轮请求上限，已停止',
  E_STILL_AMBIGUOUS: '二次查询仍返回多个候选',
  E_NOT_FOUND: '未找到匹配信息',
}

export default function IpSync() {
  const navigate = useNavigate()
  const aliveRef = useRef(true)
  const dismissedRef = useRef<Set<string>>(new Set())
  const choiceRef = useRef<{ pending: PendingChoice; index: number } | null>(null)
  const [state, setState] = useState<SyncStateVM>({ active: null, latest: null, pendingChoices: [], runs: [] })
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [items, setItems] = useState<SyncItemVM[]>([])
  const [itemsTotal, setItemsTotal] = useState(0)
  const [itemPage, setItemPage] = useState(1)
  const [choice, setChoice] = useState<{ pending: PendingChoice; index: number } | null>(null)
  const [busy, setBusy] = useState(false)
  choiceRef.current = choice
  // 当前正在查看的运行：历史选择优先，回退到最近一次运行
  const viewRun = state.runs.find((run) => run.id === selectedRunId) ?? state.latest

  const refreshState = useCallback(async () => {
    try {
      const res = await api('/api/library/deepseek-sync/state')
      if (!aliveRef.current) return
      if (!res.ok) {
        setLoadError('同步状态加载失败，请稍后重试')
        return
      }
      const body = (await res.json()) as SyncStateVM
      if (!aliveRef.current) return
      setLoadError('')
      setState(body)
      const nextRun = body.active?.id ?? body.latest?.id ?? null
      setSelectedRunId((prev) => (prev !== null && body.runs.some((r) => r.id === prev) ? prev : nextRun))
      const nextToAsk = body.pendingChoices.find((p) => !dismissedRef.current.has(p.key))
      if (nextToAsk && choiceRef.current === null) setChoice({ pending: nextToAsk, index: 0 })
    } catch {
      if (aliveRef.current) setLoadError('同步状态加载失败，请稍后重试')
    }
  }, [])

  const refreshItems = useCallback(async (runId: string, page: number) => {
    try {
      const res = await api(
        `/api/library/deepseek-sync/items?runId=${encodeURIComponent(runId)}&page=${page}&pageSize=${ITEM_PAGE_SIZE}`,
      )
      if (!aliveRef.current || !res.ok) return
      const body = (await res.json()) as ItemsBlock
      if (!aliveRef.current) return
      const list = Array.isArray(body.items) ? body.items : []
      setItems(list)
      setItemsTotal(typeof body.total === 'number' ? body.total : list.length)
    } catch {
      // 明细加载失败保留旧列表，下次刷新再试
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true
    void refreshState()
    const onFocus = () => {
      void refreshState()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      aliveRef.current = false
      window.removeEventListener('focus', onFocus)
    }
  }, [refreshState])

  // 切换查看的运行后回到第一页
  useEffect(() => {
    setItemPage(1)
  }, [selectedRunId])

  useEffect(() => {
    if (selectedRunId !== null) void refreshItems(selectedRunId, itemPage)
    else {
      setItems([])
      setItemsTotal(0)
    }
  }, [selectedRunId, itemPage, refreshItems, viewRun?.done, viewRun?.status, viewRun?.id])

  const polling = state.active?.status === 'running'
  usePolling(
    async () => {
      await refreshState()
    },
    2000,
    polling,
  )

  const percent = viewRun && viewRun.total > 0 ? Math.round((viewRun.done / viewRun.total) * 100) : 0
  const errorText = [loadError, actionError].filter((item) => item !== '').join('；')

  async function handleCancel() {
    const runId = state.active?.id
    if (!runId) return
    setActionError('')
    try {
      const res = await api(`/api/library/deepseek-sync/${encodeURIComponent(runId)}/cancel`, { method: 'POST', body: '{}' })
      if (!res.ok) setActionError('取消失败，任务可能已结束')
    } catch {
      setActionError('取消失败，任务可能已结束')
    }
    await refreshState()
  }

  async function handleRetry() {
    const runId = viewRun?.id
    if (!runId) return
    setActionError('')
    try {
      const res = await api(`/api/library/deepseek-sync/${encodeURIComponent(runId)}/retry`, { method: 'POST', body: '{}' })
      const body = (await res.json().catch(() => ({}))) as { runId?: string | null; count?: number; message?: string }
      if (!res.ok) {
        setActionError(body.message ?? '重试失败')
        await refreshState()
        return
      }
      if (body.runId === null || body.runId === undefined) setActionError('没有可重试的对象')
      else {
        setSelectedRunId(body.runId)
        setItemPage(1)
      }
    } catch {
      setActionError('重试失败')
    }
    await refreshState()
  }

  async function handleConfirmChoice() {
    if (choice === null) return
    const candidate = choice.pending.candidates[choice.index]
    if (!candidate) return
    setBusy(true)
    setActionError('')
    try {
      const res = await api('/api/library/deepseek-sync/choose', {
        method: 'POST',
        body: JSON.stringify({ key: choice.pending.key, candidate }),
      })
      const body = (await res.json().catch(() => ({}))) as { message?: string }
      if (!res.ok) {
        setActionError(body.message ?? '选择失败，请重试')
        return
      }
      setChoice(null)
    } catch {
      setActionError('选择失败，请重试')
    } finally {
      setBusy(false)
      await refreshState()
    }
  }

  function dismissChoice() {
    if (choice !== null) dismissedRef.current.add(choice.pending.key)
    setChoice(null)
  }

  const columns: TableColumnsType<SyncItemVM> = [
    { title: '名称', dataIndex: 'label', key: 'label', ellipsis: true },
    {
      title: '类型',
      dataIndex: 'kind',
      key: 'kind',
      width: 100,
      render: (value: string | null) => KIND_LABEL[value ?? ''] ?? (value ?? '—'),
    },
    { title: '阶段', dataIndex: 'stage', key: 'stage', width: 80, render: (value: string) => STAGE_LABEL[value] ?? value },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (value: string) => <Tag data-testid={`ip-sync.item-status.${value}`}>{ITEM_STATUS_LABEL[value] ?? value}</Tag>,
    },
    {
      title: '错误',
      dataIndex: 'error',
      key: 'error',
      width: 240,
      render: (value: string | null) => (value ? ERROR_TEXT[value] ?? value : '—'),
    },
  ]

  return (
    <div data-testid="page.ip-sync" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="main" data-testid="ip-sync.main">
        <header className="topbar">
          <div>
            <h1>IP 同步</h1>
            <div className="meta">用 DeepSeek 批量补全或覆盖 IP 信息</div>
          </div>
          <div className="top-actions">
            <Button autoInsertSpace={false} data-testid="ip-sync.back" onClick={() => navigate('/library')}>
              返回资源
            </Button>
          </div>
        </header>

        <div className="scroll">
          {errorText !== '' ? (
            <Alert type="error" showIcon message={errorText} data-testid="ip-sync.error" style={{ marginBottom: 12 }} />
          ) : null}

          <Card className="panel" data-testid="ip-sync.run" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Select
                data-testid="ip-sync.runs"
                style={{ minWidth: 280 }}
                placeholder="同步记录"
                value={selectedRunId ?? undefined}
                onChange={(value: string) => {
                  setSelectedRunId(value)
                  setItemPage(1)
                }}
                options={state.runs.map((run) => ({
                  value: run.id,
                  label: `${new Date(run.startedAt).toLocaleString()} · ${RUN_MODE_LABEL[run.mode] ?? run.mode} · ${RUN_STATUS_LABEL[run.status] ?? run.status}`,
                }))}
              />
              {viewRun ? <Tag data-testid="ip-sync.run-status">{RUN_STATUS_LABEL[viewRun.status] ?? viewRun.status}</Tag> : null}
              <span className="grow" />
              <Button
                autoInsertSpace={false}
                danger
                data-testid="ip-sync.cancel"
                disabled={state.active === null}
                onClick={() => void handleCancel()}
              >
                取消本轮
              </Button>
              <Button
                autoInsertSpace={false}
                data-testid="ip-sync.retry"
                disabled={state.active !== null || viewRun === null}
                onClick={() => void handleRetry()}
              >
                重试未完成项
              </Button>
            </div>
            {viewRun ? (
              <div data-testid="ip-sync.progress" style={{ marginTop: 12 }}>
                <Progress percent={percent} status={viewRun.status === 'failed' ? 'exception' : undefined} />
                <div className="meta">
                  已完成 {viewRun.done}/{viewRun.total} · 成功 {viewRun.succeeded} · 失败 {viewRun.failed} · 待选择 {viewRun.ambiguous} · 跳过 {viewRun.skipped} · 取消 {viewRun.cancelled}
                  {viewRun.error ? ` · 错误：${ERROR_TEXT[viewRun.error] ?? viewRun.error}` : ''}
                </div>
              </div>
            ) : (
              <Empty image={false} description="还没有同步记录，去资源页发起增量同步或重新同步" />
            )}
          </Card>

          <Card
            className="panel"
            data-testid="ip-sync.pending"
            style={{ marginBottom: 12, display: state.pendingChoices.length > 0 ? undefined : 'none' }}
          >
            <h3>待选择（{state.pendingChoices.length}）</h3>
            {state.pendingChoices.map((pending) => (
              <div className="mrow" key={pending.key} data-testid="ip-sync.pending-item">
                <span>{pending.label}</span>
                {pending.localTitle ? <span className="meta">本地：{pending.localTitle}</span> : null}
                <span className="meta" data-testid="ip-sync.pending-count">
                  候选 {pending.candidates.length} 个
                </span>
                <Button size="small" autoInsertSpace={false} onClick={() => setChoice({ pending, index: 0 })}>
                  选择
                </Button>
              </div>
            ))}
          </Card>

          <Card className="panel" data-testid="ip-sync.items">
            <Table<SyncItemVM>
              rowKey="key"
              size="small"
              columns={columns}
              dataSource={items}
              pagination={{
                current: itemPage,
                pageSize: ITEM_PAGE_SIZE,
                total: itemsTotal,
                showSizeChanger: false,
                onChange: (nextPage) => setItemPage(nextPage),
              }}
              locale={{ emptyText: '暂无同步明细' }}
            />
          </Card>
        </div>

        <Modal
          open={choice !== null}
          title={choice ? `选择要同步的 IP：${choice.pending.label}` : '选择'}
          data-testid="ip-sync.choice-modal"
          okText="确认并再次查询"
          cancelText="关闭"
          confirmLoading={busy}
          okButtonProps={{ autoInsertSpace: false, 'data-testid': 'ip-sync.choice-confirm' }}
          cancelButtonProps={{ autoInsertSpace: false }}
          onOk={() => void handleConfirmChoice()}
          onCancel={dismissChoice}
        >
          {choice ? (
            <>
              <div data-testid="ip-sync.choice-summary" style={{ marginBottom: 12 }}>
                <div>对象名称：{choice.pending.label}</div>
                <div>本地当前名称：{choice.pending.localTitle ?? '—'}</div>
                <div>候选数：{choice.pending.candidates.length}</div>
              </div>
              <Radio.Group
                value={choice.index}
                onChange={(event) => setChoice({ pending: choice.pending, index: Number(event.target.value) })}
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                {choice.pending.candidates.map((candidate, index) => (
                  <Radio key={`${candidate.title}-${index}`} value={index}>
                    <b>{candidate.title}</b>
                    {candidate.year ? ` (${candidate.year})` : ''} · {KIND_LABEL[candidate.type] ?? candidate.type}
                    {candidate.foreignName ? ` · ${candidate.foreignName}` : ''}
                    {candidate.overview ? <div className="meta">{candidate.overview}</div> : null}
                  </Radio>
                ))}
              </Radio.Group>
            </>
          ) : null}
        </Modal>
      </div>
    </div>
  )
}
