// src/pages/recipes/index.tsx
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from '@umijs/max'
import { api } from '@/services/api'
import type { KeeperBridge } from '@/types/keeper'
import { parseRecipeId } from './parse'

interface RecipeRow {
  id: string
  name: string
  engine?: string
  form?: string
  enabled?: boolean
  match?: string | null
  version?: number
  updatedAt?: number
}

interface RecipeDetail {
  id?: string
  name?: string
  version?: number
  enabled?: boolean
  yaml?: string
}

interface RecipeDraft {
  id: string
  name: string
  yaml: string
}

interface RecipeFileResult {
  ok?: boolean
  reason?: string
  text?: string
}

type KeeperWithRecipe = KeeperBridge & {
  recipe?: { importFile?: () => Promise<RecipeFileResult | null> }
}

type Row = Record<string, unknown>
type Mode = 'create' | 'edit'
type Intent = 'edit' | 'copy'

interface NoticeOpts {
  title: string
  message: string
  okText?: string
  danger?: boolean
}

type ModalState =
  | { kind: 'confirm'; title: string; message: string; okText: string; danger: boolean; resolve: (ok: boolean) => void }
  | { kind: 'alert'; title: string; message: string; okText: string; resolve: () => void }

const PAGE_SIZE = 20
const PARSE_DEBOUNCE_MS = 300
const TRIAL_TIMEOUT_MS = 15000
const TRIAL_TIMEOUT_MESSAGE = '试跑超时，可换入口或降低页数'

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return fallback
  return String(value)
}

function asRow(value: unknown): Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

/** ID 字段与 YAML 里的 id 行保持同一份：保存前用字段值改写 YAML，避免两处不一致（旧 recipes.js:182） */
function applyRecipeId(text: string, id: string): string {
  if (id === '') return text
  return /^id\s*:/m.test(text) ? text.replace(/^id\s*:.*$/m, `id: ${id}`) : text
}

/** 导入时先把 id / name 从 YAML 顶部读出来填进字段（旧 recipes.js:188） */
function peekRecipeField(text: string, key: string): string {
  const match = new RegExp(`^${key}\\s*:\\s*"?([^"\\n]+)"?\\s*$`, 'm').exec(text)
  return match === null ? '' : match[1].trim()
}

/** 单个字段一行：`{count,sample}` 说条数，`{value}` 说值，`{value:null}` 说未取到（旧 recipes.js:319） */
function fieldLine(label: string, entry: unknown): string {
  if (entry === null || entry === undefined) return `${label}：未取到`
  if (typeof entry === 'object' && 'count' in (entry as object)) {
    const item = entry as { count?: unknown; sample?: unknown }
    const sample = Array.isArray(item.sample) ? item.sample.map((value) => asString(value)) : []
    return `${label}：${asString(item.count)} 条（${sample.join(' / ')}）`
  }
  const value = (entry as { value?: unknown }).value
  return `${label}：${value === null || value === undefined ? '未取到' : asString(value)}`
}

export default function Recipes() {
  const [params] = useSearchParams()

  const aliveRef = useRef(true)
  const openSeq = useRef(0)
  const parseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const trialTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const trialController = useRef<AbortController | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [items, setItems] = useState<RecipeRow[]>([])
  const [listLoaded, setListLoaded] = useState(false)
  const [listFailed, setListFailed] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [importHint, setImportHint] = useState('')
  const [toast, setToast] = useState<string | null>(null)

  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('create')
  const [editDetail, setEditDetail] = useState<RecipeDetail | null>(null)
  const [draft, setDraft] = useState<RecipeDraft>({ id: '', name: '', yaml: '' })
  const [snapshot, setSnapshot] = useState<RecipeDraft | null>(null)
  const [draftId, setDraftId] = useState<string | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [parseStatus, setParseStatus] = useState('等待输入…')
  const [parseSamples, setParseSamples] = useState('')
  const [drawerError, setDrawerError] = useState('')
  const [saving, setSaving] = useState(false)

  const [trialUrl, setTrialUrl] = useState('')
  const [trialRunning, setTrialRunning] = useState(false)
  const [trialError, setTrialError] = useState('')
  const [trialSamples, setTrialSamples] = useState<Row[]>([])
  const [runFields, setRunFields] = useState<Row | null>(null)
  const [runFieldErrors, setRunFieldErrors] = useState<string[]>([])

  const [modal, setModal] = useState<ModalState | null>(null)

  // 闭包里读最新值（Esc 监听、延时解析、异步回调不重读旧渲染的闭包）
  const draftRef = useRef(draft)
  draftRef.current = draft
  const trialUrlRef = useRef(trialUrl)
  trialUrlRef.current = trialUrl
  const modalRef = useRef(modal)
  modalRef.current = modal
  const requestCloseRef = useRef<() => void>(() => {})
  const cancelModalRef = useRef<() => void>(() => {})
  /** 已处理过的深链 id：列表重载或无关重渲染时不重复开抽屉/重复提示 */
  const deepLinkRef = useRef<string | null>(null)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      openSeq.current += 1
      if (parseTimer.current !== null) clearTimeout(parseTimer.current)
      if (trialTimer.current !== null) clearTimeout(trialTimer.current)
      if (toastTimer.current !== null) clearTimeout(toastTimer.current)
      trialController.current?.abort()
    }
  }, [])

  function showToast(text: string): void {
    setToast(text)
    if (toastTimer.current !== null) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => {
      setToast(null)
      toastTimer.current = null
    }, 2600)
  }

  // ---------- 页内对话框（替代旧页 ui.js 的 confirmDialog / alertDialog） ----------

  function confirmDialog(opts: NoticeOpts): Promise<boolean> {
    return new Promise((resolve) => {
      setModal({
        kind: 'confirm',
        title: opts.title,
        message: opts.message,
        okText: opts.okText ?? '确定',
        danger: opts.danger === true,
        resolve,
      })
    })
  }

  function alertDialog(title: string, message: string): Promise<void> {
    return new Promise((resolve) => {
      setModal({ kind: 'alert', title, message, okText: '知道了', resolve })
    })
  }

  function cancelModal(): void {
    const current = modalRef.current
    if (current === null) return
    if (current.kind === 'confirm') current.resolve(false)
    else current.resolve()
    setModal(null)
  }

  function submitModal(): void {
    const current = modalRef.current
    if (current === null) return
    if (current.kind === 'confirm') current.resolve(true)
    else current.resolve()
    setModal(null)
  }

  // ---------- 列表 ----------

  async function loadList(): Promise<void> {
    try {
      const res = await api('/api/crawler/sources')
      if (!aliveRef.current) return
      if (!res.ok) {
        setListFailed(true)
        setItems([])
        setImportHint('配方清单加载失败：抓取服务可能未启动，恢复后点刷新')
        return
      }
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current) return
      setListFailed(false)
      setListLoaded(true)
      setItems(Array.isArray(body.items) ? (body.items as RecipeRow[]) : [])
    } catch {
      if (!aliveRef.current) return
      setListFailed(true)
      setItems([])
      setImportHint('配方清单加载失败：抓取服务可能未启动，恢复后点刷新')
    }
  }

  useEffect(() => {
    void loadList()
  }, [])

  // 抓取页配方库 Tab 的「编辑」带 ?id= 进来：等列表加载成功且命中才开抽屉；未命中给可读提示，空/非法当没有目标（TC-039/TC-040）
  // 列表失败时直接返回：保留「清单加载失败」提示，不覆盖成「不存在或已被删除」，也不按空清单误开（Important-2）
  useEffect(() => {
    const id = parseRecipeId(params.get('id'))
    if (id === null) {
      deepLinkRef.current = null
      return
    }
    if (!listLoaded || listFailed || deepLinkRef.current === id) return
    deepLinkRef.current = id
    // 用户已有未保存草稿时不覆盖，只给提示
    if (hasUnsaved()) {
      setImportHint(`当前有未保存的修改，已忽略打开配方「${id}」`)
      return
    }
    if (!items.some((item) => asString(item.id) === id)) {
      setImportHint(`要编辑的配方「${id}」不存在或已被删除，请刷新列表`)
      return
    }
    void openDrawer('edit', id)
  }, [params, listLoaded, listFailed, items])

  // ---------- 校验 / 试跑辅助 ----------

  function setSaveState(nextErrors: string[]): void {
    setErrors(nextErrors)
    setParseStatus(nextErrors.length === 0 ? '结构与语法校验通过' : `有 ${nextErrors.length} 处错误`)
  }

  function resetTrial(): void {
    setRunFields(null)
    setRunFieldErrors([])
    setTrialSamples([])
  }

  /** v2 干跑回 `fields` 时走字段面板；v1 没有 `fields`，原样回落到旧样本列表（旧 recipes.js:329） */
  function renderFields(body: Row): void {
    const raw = body.fields
    if (raw === null || raw === undefined || typeof raw !== 'object') {
      setRunFields(null)
      setRunFieldErrors([])
      return
    }
    setRunFields(raw as Row)
    const list = Array.isArray(body.fieldErrors) ? body.fieldErrors : []
    setRunFieldErrors(list.map((entry) => (typeof entry === 'string' ? entry : asString(asRow(entry).message) || '校验失败')))
  }

  async function parseRecipe(values: RecipeDraft): Promise<void> {
    const seq = openSeq.current
    const sourceId = values.id
    const yaml = applyRecipeId(values.yaml, values.id)
    const nextErrors: string[] = []
    if (yaml.trim() === '') nextErrors.push('配方内容为空')
    let okBody = false
    let nextDraftId: string | null = null
    let nextSamples: string | null = null
    try {
      const res = await api('/api/crawler/validate', {
        method: 'POST',
        body: JSON.stringify({
          ...(sourceId === '' ? {} : { sourceId }),
          yaml,
          url: trialUrlRef.current || 'https://example.com/list?page=1',
        }),
      })
      if (!aliveRef.current || seq !== openSeq.current) return
      if (res.status === 422) {
        const body = asRow(await res.json().catch(() => ({})))
        nextErrors.push(asString(body.reason) || asString(body.message) || '配方结构不合法')
      } else if (res.ok) {
        okBody = true
        const body = asRow(await res.json().catch(() => ({})))
        nextDraftId = typeof body.draftId === 'string' ? body.draftId : null
        const rawErrors = [
          ...(Array.isArray(body.recipeErrors) ? body.recipeErrors : []),
          ...(Array.isArray(body.fieldErrors) ? body.fieldErrors : []),
          ...(Array.isArray(body.selectorErrors) ? body.selectorErrors : []),
        ]
        for (const entry of rawErrors) {
          nextErrors.push(typeof entry === 'string' ? entry : asString(asRow(entry).message) || '校验失败')
        }
        if (body.ok === false && nextErrors.length === 0) nextErrors.push('试跑没有抓到条目')
        nextSamples = `样本 ${(Array.isArray(body.samples) ? body.samples.length : 0)} 条`
      } else {
        nextErrors.push('校验服务不可用，请稍后重试')
      }
    } catch {
      if (!aliveRef.current || seq !== openSeq.current) return
      nextErrors.push('校验服务不可用，请稍后重试')
    }
    if (!aliveRef.current || seq !== openSeq.current) return
    if (okBody) setDraftId(nextDraftId)
    if (nextSamples !== null) setParseSamples(nextSamples)
    setSaveState(nextErrors)
  }

  function scheduleParse(next: RecipeDraft): void {
    if (parseTimer.current !== null) clearTimeout(parseTimer.current)
    parseTimer.current = setTimeout(() => {
      parseTimer.current = null
      void parseRecipe(next)
    }, PARSE_DEBOUNCE_MS)
  }

  async function runTrial(): Promise<void> {
    const url = trialUrlRef.current.trim()
    if (url === '') {
      setTrialError('先填入口地址，再试跑')
      return
    }
    setTrialError('')
    setTrialRunning(true)
    const seq = openSeq.current
    const controller = new AbortController()
    trialController.current = controller
    if (trialTimer.current !== null) clearTimeout(trialTimer.current)
    trialTimer.current = setTimeout(() => controller.abort(), TRIAL_TIMEOUT_MS)
    try {
      const res = await api('/api/crawler/validate', {
        method: 'POST',
        body: JSON.stringify({ yaml: applyRecipeId(draftRef.current.yaml, draftRef.current.id), url }),
        signal: controller.signal,
      })
      if (!aliveRef.current || seq !== openSeq.current) return
      if (!res.ok) throw new Error('trial failed')
      const body = asRow(await res.json().catch(() => ({})))
      if (!aliveRef.current || seq !== openSeq.current) return
      // 干跑失败仍不许保存：字段错逐条回显，保存按钮保持禁用
      if (body.ok === false && Array.isArray(body.fieldErrors) && body.fieldErrors.length > 0) {
        setSaveState(
          body.fieldErrors.map((entry) =>
            typeof entry === 'string' ? entry : asString(asRow(entry).message) || '校验失败',
          ),
        )
      }
      renderFields(body)
      setTrialSamples((Array.isArray(body.samples) ? body.samples : []).slice(0, 5) as Row[])
    } catch {
      if (!aliveRef.current || seq !== openSeq.current) return
      resetTrial()
      setTrialError(TRIAL_TIMEOUT_MESSAGE)
    } finally {
      if (trialTimer.current !== null) {
        clearTimeout(trialTimer.current)
        trialTimer.current = null
      }
      if (trialController.current === controller) trialController.current = null
      if (aliveRef.current) setTrialRunning(false)
    }
  }

  // ---------- 抽屉开关 ----------

  function applyOpen(nextMode: Mode, nextDraft: RecipeDraft): void {
    setMode(nextMode)
    setDraft(nextDraft)
    setSnapshot(nextDraft)
    setDraftId(null)
    setDrawerError('')
    setImportHint('')
    setParseSamples('')
    resetTrial()
    if (nextMode === 'edit') setSaveState([])
    else setSaveState(['先填写配方并试跑'])
    setOpen(true)
  }

  /** 编辑先拉详情；复制 = 新建：拉原配方详情与清单判断冲突，按 create 打开且 id 可改（旧 recipes.js:482） */
  async function openDrawer(intent: Intent, id: string): Promise<void> {
    const seq = (openSeq.current += 1)
    if (parseTimer.current !== null) {
      clearTimeout(parseTimer.current)
      parseTimer.current = null
    }
    if (intent === 'edit') {
      let detail: RecipeDetail | null = null
      try {
        const res = await api(`/api/crawler/sources/${encodeURIComponent(id)}`)
        if (res.ok) {
          const body = await res.json().catch(() => null)
          if (body !== null && typeof body === 'object' && !Array.isArray(body)) detail = body as RecipeDetail
        }
      } catch {
        detail = null
      }
      if (!aliveRef.current || seq !== openSeq.current) return
      if (detail === null) {
        void alertDialog('编辑失败', '原配方不存在或已被删除，请刷新列表。')
        return
      }
      setEditDetail(detail)
      applyOpen('edit', {
        id: asString(detail.id) || id,
        name: asString(detail.name),
        yaml: asString(detail.yaml),
      })
      return
    }

    let detail: RecipeDetail | null = null
    let exists = new Set<string>()
    try {
      const listRes = await api('/api/crawler/sources')
      if (listRes.ok) {
        const listBody = asRow(await listRes.json().catch(() => ({})))
        const rows = Array.isArray(listBody.items) ? listBody.items : []
        exists = new Set(
          rows
            .map((row) => asString(asRow(row).id).toLowerCase())
            .filter((key) => key !== ''),
        )
      }
    } catch {
      exists = new Set<string>()
    }
    try {
      const res = await api(`/api/crawler/sources/${encodeURIComponent(id)}`)
      if (res.ok) {
        const body = await res.json().catch(() => null)
        if (body !== null && typeof body === 'object' && !Array.isArray(body)) detail = body as RecipeDetail
      }
    } catch {
      detail = null
    }
    if (!aliveRef.current || seq !== openSeq.current) return
    if (detail === null) {
      void alertDialog('复制失败', '原配方不存在或已被删除，请刷新列表。')
      return
    }
    const copyId = `${id}-copy`
    const conflict = exists.has(copyId.toLowerCase())
    const nextId = conflict ? id : copyId
    const next: RecipeDraft = {
      id: nextId,
      name: `${asString(detail.name)}（副本）`,
      yaml: applyRecipeId(asString(detail.yaml), nextId),
    }
    setEditDetail(null)
    applyOpen('create', next)
    if (conflict) {
      setDrawerError('ID 已被占用，-copy 也已存在，请手动改名（E_SOURCE_EXISTS）')
      return
    }
    void parseRecipe(next)
  }

  function openNew(): void {
    openSeq.current += 1
    if (parseTimer.current !== null) {
      clearTimeout(parseTimer.current)
      parseTimer.current = null
    }
    setEditDetail(null)
    applyOpen('create', { id: '', name: '', yaml: '' })
  }

  function closeDrawer(): void {
    openSeq.current += 1
    if (parseTimer.current !== null) {
      clearTimeout(parseTimer.current)
      parseTimer.current = null
    }
    if (trialTimer.current !== null) {
      clearTimeout(trialTimer.current)
      trialTimer.current = null
    }
    trialController.current?.abort()
    trialController.current = null
    setOpen(false)
    setMode('create')
    setEditDetail(null)
    setDraftId(null)
    setSnapshot(null)
    setDrawerError('')
    setSaving(false)
    setTrialRunning(false)
  }

  function hasUnsaved(): boolean {
    if (!open || snapshot === null) return false
    return draft.id !== snapshot.id || draft.name !== snapshot.name || draft.yaml !== snapshot.yaml
  }

  /** 右上 ×、Esc 与「取消」共用同一条关闭路径：有未保存修改先确认（旧 recipes.js:204） */
  function requestClose(): void {
    if (!open) return
    if (!hasUnsaved()) {
      closeDrawer()
      return
    }
    void confirmDialog({
      title: '有未保存的修改',
      message: '关掉抽屉会丢掉这次的改动，确定关闭？',
      okText: '确定',
    }).then((ok) => {
      if (ok && aliveRef.current) closeDrawer()
    })
  }

  requestCloseRef.current = requestClose
  cancelModalRef.current = cancelModal

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (modalRef.current !== null) cancelModalRef.current()
      else requestCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  async function importRecipe(): Promise<void> {
    const picker = (window.keeper as KeeperWithRecipe | undefined)?.recipe?.importFile
    if (typeof picker !== 'function') {
      setImportHint('当前环境不支持文件导入，可直接把 YAML 粘贴到新建抽屉')
      return
    }
    let result: RecipeFileResult | null = null
    try {
      result = await picker()
    } catch {
      if (aliveRef.current) setImportHint('导入失败，请检查文件后重试')
      return
    }
    if (!aliveRef.current) return
    if (result === null || result === undefined) return
    if (result.ok !== true) {
      setImportHint(result.reason ?? '导入失败，请检查文件后重试')
      return
    }
    const text = result.text ?? ''
    const next: RecipeDraft = {
      id: peekRecipeField(text, 'id'),
      name: peekRecipeField(text, 'name'),
      yaml: text,
    }
    openSeq.current += 1
    setEditDetail(null)
    applyOpen('create', next)
    void parseRecipe(next)
  }

  // ---------- 保存 / 列表行操作 ----------

  async function saveRecipe(): Promise<void> {
    if (errors.length > 0 || saving) return
    const current = draftRef.current
    const yaml = applyRecipeId(current.yaml, current.id)
    const payload: Record<string, unknown> = { yaml, name: current.name, draftId }
    const editing = mode === 'edit' && editDetail !== null
    if (editing && editDetail !== null) payload.baseVersion = editDetail.version
    setSaving(true)
    try {
      const res =
        editing && editDetail !== null
          ? await api(`/api/crawler/sources/${encodeURIComponent(asString(editDetail.id))}`, {
              method: 'PUT',
              body: JSON.stringify(payload),
            })
          : await api('/api/crawler/sources', { method: 'POST', body: JSON.stringify(payload) })
      if (!aliveRef.current) return
      if (res.status === 409) {
        // 版本冲突：抽屉不关、YAML 不丢，只回显原因
        const body = asRow(await res.json().catch(() => ({})))
        setDrawerError(asString(body.message) || '配方已被改动，请刷新后重试')
        return
      }
      if (res.status === 404) {
        setDrawerError('配方不存在，可能已被删除；关掉抽屉后刷新列表')
        return
      }
      if (!res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        setDrawerError(asString(body.message) || '保存失败，请稍后重试')
        return
      }
      showToast(editing ? '配方已保存' : '配方已创建')
      closeDrawer()
      await loadList()
    } catch {
      if (aliveRef.current) setDrawerError('保存失败，请稍后重试')
    } finally {
      if (aliveRef.current) setSaving(false)
    }
  }

  async function toggleRecipe(item: RecipeRow): Promise<void> {
    const id = asString(item.id)
    let detail: RecipeDetail | null = null
    try {
      const res = await api(`/api/crawler/sources/${encodeURIComponent(id)}`)
      if (res.ok) {
        const body = await res.json().catch(() => null)
        if (body !== null && typeof body === 'object' && !Array.isArray(body)) detail = body as RecipeDetail
      }
    } catch {
      detail = null
    }
    if (!aliveRef.current) return
    if (detail === null) {
      await alertDialog('操作失败', '配方不存在或已被删除，请刷新列表。')
      return
    }
    try {
      const res = await api(`/api/crawler/sources/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          yaml: detail.yaml,
          name: detail.name,
          baseVersion: detail.version,
          enabled: detail.enabled !== true,
        }),
      })
      if (!aliveRef.current) return
      if (!res.ok) {
        const body = asRow(await res.json().catch(() => ({})))
        await alertDialog('操作失败', asString(body.message) || '配方可能已被改动，请刷新后重试。')
        return
      }
      showToast(detail.enabled === true ? '配方已停用' : '配方已启用')
      await loadList()
    } catch {
      if (aliveRef.current) await alertDialog('操作失败', '配方可能已被改动，请刷新后重试。')
    }
  }

  async function removeRecipe(item: RecipeRow): Promise<void> {
    const ok = await confirmDialog({
      title: '删除配方',
      message: `删除配方「${item.name}」？已建的抓取任务不受影响，但不能再新建用它的任务。`,
      okText: '删除',
      danger: true,
    })
    if (!ok || !aliveRef.current) return
    try {
      // fastify 对带 content-type: json 的空体直接 400，DELETE 也要带一个空对象体
      const res = await api(`/api/crawler/sources/${encodeURIComponent(item.id)}`, { method: 'DELETE', body: '{}' })
      if (!aliveRef.current) return
      if (!res.ok) {
        await alertDialog('删除失败', '配方可能已被删除，请刷新后重试。')
        return
      }
      showToast('配方已删除')
      await loadList()
    } catch {
      if (aliveRef.current) await alertDialog('删除失败', '配方可能已被删除，请刷新后重试。')
    }
  }

  // ---------- 渲染派生 ----------

  const keywordTrim = keyword.trim()
  const keywordLower = keywordTrim.toLowerCase()
  const filtered = items
    .filter(
      (item) =>
        keywordLower === '' ||
        asString(item.name).toLowerCase().includes(keywordLower) ||
        asString(item.id).toLowerCase().includes(keywordLower),
    )
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
  const total = filtered.length
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), pages)
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const gutterText = Array.from({ length: draft.yaml.split('\n').length }, (_, index) => String(index + 1)).join('\n')
  const fieldLines: string[] = []
  if (runFields !== null) {
    fieldLines.push(fieldLine('导演', runFields.directors), fieldLine('演员', runFields.cast))
    for (const key of Object.keys(runFields)) {
      if (key !== 'directors' && key !== 'cast') fieldLines.push(fieldLine(key, runFields[key]))
    }
  }

  return (
    <div
      className="recipes"
      data-testid="page.recipes"
      style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
    >
      <main className="main" data-testid="recipes.main">
        <header className="topbar">
          <div>
            <h1>配方库</h1>
          </div>
          <div className="top-actions">
            <button type="button" className="btn ghost" data-testid="recipes.import" onClick={() => void importRecipe()}>
              导入配方
            </button>
            <button type="button" className="btn primary" data-testid="recipes.new" onClick={openNew}>
              新建配方
            </button>
          </div>
        </header>

        <div className="toolbar">
          <label className="search">
            <input
              type="search"
              data-testid="recipes.search"
              placeholder="搜索名称或 ID"
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value)
                setPage(1)
              }}
            />
          </label>
          <span className="hintline" data-testid="recipes.import-hint" hidden={importHint === ''}>
            {importHint}
          </span>
        </div>

        <div className="tablewrap" data-testid="recipes.table-recipes">
          <table>
            <thead>
              <tr>
                <th>名称 / ID</th>
                <th>引擎</th>
                <th>匹配</th>
                <th>状态</th>
                <th>版本</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((item) => {
                const id = asString(item.id)
                return (
                  <tr key={id} data-testid={`recipes.row.${id}`}>
                    <td>
                      <div className="name">{asString(item.name)}</div>
                      <div className="meta">{id}</div>
                    </td>
                    <td>{asString(item.engine)}</td>
                    <td>{asString(item.match)}</td>
                    <td>
                      {item.enabled === true ? <span className="badge green">启用</span> : <span className="badge">停用</span>}
                    </td>
                    <td>{`${asString(item.form) || 'v1'} · 修订 ${asString(item.version)}`}</td>
                    <td>{new Date(item.updatedAt ?? 0).toLocaleString()}</td>
                    <td>
                      <div className="ops">
                        <button
                          type="button"
                          className="btn sm ghost"
                          data-testid={`recipes.edit.${id}`}
                          onClick={() => void openDrawer('edit', id)}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="btn sm ghost"
                          data-testid={`recipes.copy.${id}`}
                          onClick={() => void openDrawer('copy', id)}
                        >
                          复制
                        </button>
                        <button
                          type="button"
                          className="btn sm ghost"
                          data-testid={`recipes.toggle.${id}`}
                          onClick={() => void toggleRecipe(item)}
                        >
                          {item.enabled === true ? '停用' : '启用'}
                        </button>
                        <button
                          type="button"
                          className="btn sm danger"
                          data-testid={`recipes.delete.${id}`}
                          onClick={() => void removeRecipe(item)}
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="empty" hidden={pageItems.length > 0}>
            {keywordTrim === ''
              ? '还没有配方，先新建或导入一个'
              : `没有匹配「${keywordTrim}」的配方，换个关键词或清空搜索`}
          </p>
        </div>

        <div className="toolbar" style={{ borderBottom: 0, borderTop: '1px solid var(--line)' }}>
          <div className="pager" data-testid="recipes.pager-recipes" hidden={total <= PAGE_SIZE}>
            <button
              type="button"
              className="btn sm ghost"
              disabled={safePage <= 1}
              onClick={() => setPage(safePage - 1)}
            >
              上一页
            </button>
            <span className="pager-info">
              第 {safePage} / {pages} 页 · 共 {total} 条
            </span>
            <button
              type="button"
              className="btn sm ghost"
              disabled={safePage >= pages}
              onClick={() => setPage(safePage + 1)}
            >
              下一页
            </button>
          </div>
        </div>

        <aside
          className={`drawer${open ? ' on' : ''}`}
          data-testid="recipes.drawer"
          role="dialog"
          aria-modal="true"
          aria-hidden={!open}
          hidden={!open}
          style={{ width: 900, maxWidth: '92vw', display: open ? 'flex' : 'none' }}
        >
          <div className="drawer-head">
            <div>
              <h3>{mode === 'edit' ? asString(draft.name) || '编辑' : '新建'}</h3>
              <div className="s">YAML 源</div>
            </div>
            <button
              type="button"
              className="btn sm ghost x"
              data-testid="recipes.close"
              onClick={requestClose}
            >
              关闭
            </button>
          </div>

          <div className="drawer-body">
            <div className="row2" data-testid="recipes.fields-recipe" style={{ display: 'flex', gap: 12 }}>
              <div className="field" style={{ flex: 1 }}>
                <label htmlFor="recipe-id">ID（小写字母 / 数字 / 连字符）</label>
                <div className="inp">
                  <input
                    id="recipe-id"
                    autoComplete="off"
                    data-testid="recipes.id"
                    value={draft.id}
                    disabled={mode === 'edit'}
                    onChange={(event) => {
                      const next = { ...draft, id: event.target.value }
                      setDraft(next)
                      scheduleParse(next)
                    }}
                  />
                </div>
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label htmlFor="recipe-name">名称</label>
                <div className="inp">
                  <input
                    id="recipe-name"
                    autoComplete="off"
                    data-testid="recipes.name"
                    value={draft.name}
                    onChange={(event) => {
                      setDraft({ ...draft, name: event.target.value })
                    }}
                  />
                </div>
              </div>
            </div>

            <div
              className="editor"
              style={{ display: 'grid', gridTemplateColumns: '640px 260px', gap: 16, marginTop: 4, alignItems: 'start' }}
            >
              <div
                className="yaml-area"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '40px 1fr',
                  background: 'var(--sunken)',
                  border: '1px solid var(--line)',
                  overflow: 'hidden',
                }}
              >
                <pre
                  className="gutter"
                  data-testid="recipes.gutter"
                  style={{
                    fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace',
                    fontSize: 11.5,
                    lineHeight: '18px',
                    color: 'var(--text-3)',
                    textAlign: 'right',
                    padding: '10px 8px',
                    margin: 0,
                    userSelect: 'none',
                    overflow: 'hidden',
                  }}
                >
                  {gutterText}
                </pre>
                <textarea
                  className="yaml"
                  data-testid="recipes.yaml"
                  spellCheck={false}
                  value={draft.yaml}
                  onChange={(event) => {
                    const next = { ...draft, yaml: event.target.value }
                    setDraft(next)
                    scheduleParse(next)
                  }}
                  style={{
                    width: '100%',
                    height: 420,
                    border: 0,
                    resize: 'none',
                    background: 'transparent',
                    color: 'var(--text)',
                    fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace',
                    fontSize: 11.5,
                    lineHeight: '18px',
                    padding: '10px 12px',
                    outline: 0,
                    tabSize: 2,
                  }}
                />
              </div>

              <aside
                className="parse-panel"
                style={{
                  background: 'var(--elevated)',
                  border: '1px solid var(--line)',
                  padding: 12,
                  fontSize: 12,
                }}
              >
                <h3
                  style={{
                    fontSize: 10.5,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                    color: 'var(--text-3)',
                    fontWeight: 500,
                    margin: '0 0 8px',
                  }}
                >
                  解析结果
                </h3>
                <p className="muted" id="parse-status" data-testid="recipes.parse-status">
                  {parseStatus}
                </p>
                <ul className="muted" data-testid="recipes.parse-errors" style={{ margin: '6px 0 0 16px', padding: 0 }}>
                  {errors.map((text, index) => (
                    <li key={index} id={`parse-error-${index}`}>
                      {text}
                    </li>
                  ))}
                </ul>
                <p className="muted" data-testid="recipes.parse-samples">
                  {parseSamples}
                </p>
              </aside>
            </div>

            <details
              className="trial"
              data-testid="recipes.trial"
              style={{ marginTop: 14, border: '1px solid var(--line)', padding: '10px 12px' }}
            >
              <summary style={{ cursor: 'pointer', color: 'var(--text-2)', fontSize: 12 }}>试跑（最多 5 条样本）</summary>
              <p className="hintline" data-testid="recipes.trial-url-hint">
                入口地址
              </p>
              <div className="inp">
                <input
                  data-testid="recipes.trial-url"
                  placeholder="https://example.com/list?page=1"
                  value={trialUrl}
                  onChange={(event) => setTrialUrl(event.target.value)}
                />
              </div>
              <div className="acts" style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn sm ghost"
                  data-testid="recipes.trial-run"
                  disabled={trialRunning}
                  onClick={() => void runTrial()}
                >
                  {trialRunning ? '试跑中…' : '开始试跑'}
                </button>
              </div>
              <p className="hintline" data-testid="recipes.trial-error" hidden={trialError === ''}>
                {trialError === '' ? TRIAL_TIMEOUT_MESSAGE : trialError}
              </p>
              <section
                className="trial"
                data-testid="recipes.fields-panel"
                data-fields={runFields !== null ? '' : undefined}
                hidden={runFields === null}
                style={{ marginTop: 14, border: '1px solid var(--line)', padding: '10px 12px' }}
              >
                <p className="hintline">字段面板</p>
                <ul className="muted" data-testid="recipes.fields-body">
                  {fieldLines.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
                <p className="hintline" data-testid="recipes.fields-error" hidden={runFieldErrors.length === 0}>
                  {runFieldErrors.join('；')}
                </p>
              </section>
              <ol className="muted" data-testid="recipes.trial-samples" hidden={runFields !== null}>
                {trialSamples.map((sample, index) => (
                  <li key={index}>{`${asString(sample.title)} ${asString(sample.year)}`}</li>
                ))}
              </ol>
            </details>

            <p
              className="drawer-error"
              data-testid="recipes.drawer-error"
              hidden={drawerError === ''}
              style={{ color: 'var(--red)', fontSize: 12, marginTop: 10 }}
            >
              {drawerError}
            </p>
          </div>

          <div className="drawer-foot">
            <span className="hintline" data-testid="recipes.foot-note">
              保存前先通过校验
            </span>
            <div className="grow">
              <button
                type="button"
                className="btn primary"
                data-testid="recipes.save"
                disabled={errors.length > 0 || saving}
                aria-describedby={errors.length > 0 ? 'parse-error-0' : 'parse-status'}
                onClick={() => void saveRecipe()}
              >
                保存
              </button>
              <button type="button" className="btn ghost" data-testid="recipes.cancel" onClick={requestClose}>
                取消
              </button>
            </div>
          </div>
        </aside>

        <div
          className="modal"
          data-testid="recipes.confirm"
          hidden={modal === null}
          style={
            modal === null
              ? { display: 'none' }
              : {
                  display: 'flex',
                  position: 'absolute',
                  inset: 0,
                  zIndex: 70,
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'var(--overlay)',
                }
          }
        >
          {modal !== null ? (
            <div
              className={`dialog${modal.kind === 'confirm' && modal.danger ? ' danger' : ''}`}
              role="dialog"
              aria-modal="true"
              aria-label={modal.title}
            >
              <h3>{modal.title}</h3>
              <p>{modal.message}</p>
              <div className="btns" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
                {modal.kind === 'confirm' ? (
                  <button type="button" className="btn ghost" onClick={cancelModal}>
                    取消
                  </button>
                ) : null}
                <button
                  type="button"
                  className={modal.kind === 'confirm' && modal.danger ? 'btn danger' : 'btn primary'}
                  onClick={submitModal}
                >
                  {modal.okText}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div className={`toast${toast !== null ? ' show' : ''}`} role="status">
          {toast ?? ''}
        </div>
      </main>
    </div>
  )
}
