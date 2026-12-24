export interface KeeperApi {
  file: { pickRecipeFile(): Promise<string | null> }
  window: { hide(): Promise<void>; show(): Promise<void> }
  notify: { send(payload: { title: string; body: string }): Promise<boolean> }
  shell: { openPath(path: string): Promise<boolean> }
  crawler: {
    saveToken(token: string): Promise<boolean>
    secretsStatus(): Promise<{ provider: string; configured: boolean } | null>
  }
}

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>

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
