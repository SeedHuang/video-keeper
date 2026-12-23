import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs'

/** 原子写的中间产物：与目标同目录、名字必不等于目标名 */
export function tempPathFor(path: string): string {
  return `${path}.${process.pid}.tmp`
}

/** 临时文件 → fsync → rename；任一步失败都清掉中间产物并抛出 */
export function atomicWriteJson(path: string, value: unknown): void {
  const tmp = tempPathFor(path)
  let fd: number | null = openSync(tmp, 'w')
  try {
    writeSync(fd, JSON.stringify(value, null, 2))
    fsyncSync(fd)
    closeSync(fd)
    fd = null
    renameSync(tmp, path)
  } catch (err) {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        // 已关闭或不可关闭都无所谓，下面统一清理临时文件
      }
    }
    if (existsSync(tmp)) {
      try {
        unlinkSync(tmp)
      } catch {
        // 清理失败不掩盖原始错误
      }
    }
    throw err
  }
}

export type JsonRead = { ok: true; value: unknown } | { ok: false; reason: 'missing' | 'invalid' }

export function readJsonFile(path: string): JsonRead {
  if (!existsSync(path)) return { ok: false, reason: 'missing' }
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, 'utf8')) }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}
