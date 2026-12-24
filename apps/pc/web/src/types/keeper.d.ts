export interface KeeperImportFile {
  source: string
  name: string
  status: string
  bytes: number
  copied: number
  relativePath: string | null
  reason: string | null
}

export interface KeeperImportTask {
  id: string
  phase: string
  totalBytes: number
  copiedBytes: number
  files: KeeperImportFile[]
  scanned: number
  error: string | null
}

export interface KeeperBridge {
  file: {
    pickFolder(): Promise<string | null>
    pickFiles(): Promise<string[]>
    pickRecipeFile(): Promise<string | null>
  }
  library: {
    importFiles(paths: string[]): Promise<unknown>
    importTasks(): Promise<KeeperImportTask[]>
    cancelImport(id: string): Promise<unknown>
    onDrop(handler: (paths: string[]) => void): () => void
  }
  shell: { openPath(path: string): Promise<boolean> }
  notify: { send(payload: { title: string; body: string }): Promise<boolean> }
}

declare global {
  interface Window {
    keeper?: KeeperBridge
  }
}
