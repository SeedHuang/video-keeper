export interface ImportFileLike {
  source: string
  name: string
  status: string
  bytes: number
  copied: number
  relativePath: string | null
  reason: string | null
}

export interface ImportTaskLike {
  id: string
  phase: string
  totalBytes: number
  copiedBytes: number
  files: ImportFileLike[]
  scanned: number
  error: string | null
  probeError?: string | null
}

export interface RecipeImportLike {
  ok: boolean
  code?: string
  reason?: string
  text?: string
  sizeBytes?: number
}

export interface KeeperApi {
  file: { pickRecipeFile(): Promise<string | null>; pickFolder(): Promise<string | null>; pickFiles(): Promise<string[]> }
  recipe: { importFile(): Promise<RecipeImportLike | null> }
  window: { hide(): Promise<void>; show(): Promise<void> }
  notify: { send(payload: { title: string; body: string }): Promise<boolean> }
  shell: { openPath(path: string): Promise<boolean> }
  library: {
    importFiles(paths: string[]): Promise<ImportTaskLike | null>
    importTasks(): Promise<ImportTaskLike[]>
    cancelImport(id: string): Promise<boolean>
    onDrop(handler: (task: ImportTaskLike | null) => void): () => void
  }
  crawler: {
    saveToken(token: string): Promise<boolean>
    secretsStatus(): Promise<{ provider: string; configured: boolean } | null>
  }
}

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>

const dropHandlers = new Set<(task: ImportTaskLike | null) => void>()

/** preload 的 drop 监听器导入完成后调用它，回调注册在渲染页 */
export function notifyDrop(task: ImportTaskLike | null): void {
  for (const handler of dropHandlers) handler(task)
}

export function createKeeperApi(invoke: Invoke): KeeperApi {
  const safe = async <T>(fn: () => Promise<unknown>, fallback: T): Promise<T> => {
    try {
      const r = await fn()
      return (r ?? fallback) as T
    } catch {
      return fallback
    }
  }

  return {
    file: {
      pickRecipeFile: () => safe<string | null>(() => invoke('file:pickRecipeFile'), null),
      pickFolder: () => safe<string | null>(() => invoke('file:pickFolder'), null),
      pickFiles: async () => {
        const picked = await safe<unknown>(() => invoke('file:pickFiles'), [])
        return Array.isArray(picked) ? picked.filter((p): p is string => typeof p === 'string') : []
      },
    },
    recipe: {
      importFile: () => safe<RecipeImportLike | null>(() => invoke('recipe:import'), null),
    },
    window: {
      hide: () => safe<void>(() => invoke('window:hide'), undefined as void),
      show: () => safe<void>(() => invoke('window:show'), undefined as void),
    },
    notify: {
      send: (payload) => {
        if (!payload || typeof payload.title !== 'string' || typeof payload.body !== 'string') {
          return Promise.resolve(false)
        }
        return safe<boolean>(() => invoke('notify:send', payload), false)
      },
    },
    shell: {
      openPath: (path) => safe<boolean>(() => invoke('shell:openPath', path), false),
    },
    library: {
      importFiles: async (paths) => {
        if (!Array.isArray(paths)) return null
        const list = paths.filter((p): p is string => typeof p === 'string' && p !== '')
        if (list.length === 0) return null
        return safe<ImportTaskLike | null>(() => invoke('library:importFiles', list), null)
      },
      importTasks: async () => {
        const items = await safe<unknown>(() => invoke('library:importTasks'), [])
        return Array.isArray(items) ? (items as ImportTaskLike[]) : []
      },
      cancelImport: (id) => {
        if (typeof id !== 'string' || id === '') return Promise.resolve(false)
        return safe<boolean>(() => invoke('library:cancelImport', id), false)
      },
      // 拖入由 preload 统一接管（`webUtils.getPathForFile` 只在 preload 可用）
      onDrop: (handler) => {
        dropHandlers.add(handler)
        return () => {
          dropHandlers.delete(handler)
        }
      },
    },
    crawler: {
      // token 只进主进程（safeStorage），不回落 renderer
      saveToken: (token) => {
        if (typeof token !== 'string' || token === '') return Promise.resolve(false)
        return safe<boolean>(() => invoke('crawler:saveToken', token), false)
      },
      secretsStatus: () =>
        safe<{ provider: string; configured: boolean } | null>(() => invoke('crawler:secretsStatus'), null),
    },
  }
}
