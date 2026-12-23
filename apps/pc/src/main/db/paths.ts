import { homedir } from 'node:os'
import { join } from 'node:path'
import { accessSync, constants, mkdirSync, statSync } from 'node:fs'

export const DB_FILES = ['user.db', 'sync.db', 'library.db', 'crawler.db'] as const

export function resolveDataRoot(env: NodeJS.ProcessEnv = process.env): string {
  return env.KEEPER_DATA_DIR ?? join(homedir(), '.video-keeper')
}

export function ensureWritableDir(root: string): void {
  try {
    mkdirSync(root, { recursive: true })
    if (!statSync(root).isDirectory()) throw new Error('不是目录')
    accessSync(root, constants.W_OK)
  } catch (err) {
    throw new Error(`数据根不可写：${root}（${(err as Error).message}）`)
  }
}
