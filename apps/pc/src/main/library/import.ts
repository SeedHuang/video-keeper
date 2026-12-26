import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { RepackageProgress } from '../media/repackage.ts'
import { fileHash } from '../sync/hash.ts'
import { bindAll } from './bind.ts'
import { scanAll } from './scan.ts'
import { buildShards } from './shards.ts'

/** 拖入 / 选择导入时按扩展名分流到 media 子目录 */
export const VIDEO_EXTS = ['mp4', 'mkv', 'avi', 'mov', 'webm', 'ts', 'm2ts', 'wmv', 'flv']
export const AUDIO_EXTS = ['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus']
export const SUBTITLE_EXTS = ['srt', 'ass', 'ssa', 'vtt']

export function mediaDirFor(fileName: string): string | null {
  const ext = extname(fileName).replace(/^\./, '').toLowerCase()
  if (VIDEO_EXTS.includes(ext)) return 'media/video'
  if (AUDIO_EXTS.includes(ext)) return 'media/audio'
  if (SUBTITLE_EXTS.includes(ext)) return 'media/subtitles'
  return null
}

/** 同名不同内容：自动加 ` (2)`、` (3)`…，最多到 99 */
export function uniqueName(dir: string, fileName: string, exists: (path: string) => boolean = existsSync): string {
  if (!exists(join(dir, fileName))) return fileName
  const ext = extname(fileName)
  const stem = basename(fileName, ext)
  for (let index = 2; index <= 99; index += 1) {
    const candidate = `${stem} (${index})${ext}`
    if (!exists(join(dir, candidate))) return candidate
  }
  return `${stem} (${Date.now()})${ext}`
}

export type ImportFileStatus = 'queued' | 'copying' | 'done' | 'skipped' | 'failed' | 'canceled'

export interface ImportFileState {
  source: string
  name: string
  status: ImportFileStatus
  bytes: number
  copied: number
  relativePath: string | null
  reason: string | null
}

export type ImportPhase = 'copying' | 'indexing' | 'probing' | 'repackaging' | 'done' | 'canceled' | 'failed'

export interface ImportTaskState {
  id: string
  phase: ImportPhase
  totalBytes: number
  copiedBytes: number
  files: ImportFileState[]
  scanned: number
  error: string | null
  /** 探测阶段失败只记录在这里，不把整批导入标失败 */
  probeError: string | null
  /** 重封装阶段失败只记录在这里，文件与索引保留，下次启动/下次批次继续 */
  repackError: string | null
  /** 重封装进度 0-100；未进入该阶段为 null */
  repackPercent: number | null
  /** 已重封装完成的文件数 */
  repackDone: number
  /** 本批待重封装文件数 */
  repackTotal: number
  /** 当前正在重封装的文件（相对资源根路径） */
  repackPath: string | null
  startedAt: number
  finishedAt: number | null
}

export interface ImportServiceOptions {
  libraryDb: DatabaseSync
  /** 每次取最新资源目录：引导期可能在运行中被设置 */
  resourceRoot: () => string | null
  now?: () => number
  newId?: () => string
  deviceId?: string
  /** 导入完成后的探测；缺省不动（单测可控） */
  probe?: () => Promise<unknown>
  /** 探测后的重封装阶段（无可播音轨的视频加 AAC 轨）；缺省不动（单测可控） */
  repackage?: (onProgress?: (progress: RepackageProgress) => void) => Promise<unknown>
  /** 可注入：单测模拟慢复制 / 取消 */
  hashFile?: (absPath: string) => Promise<string>
  copyImpl?: (source: string, part: string, onChunk: (n: number) => void, isCanceled: () => boolean) => Promise<boolean>
}

export type ImportPhaseListener = (task: ImportTaskState) => void

const CHUNK = 512 * 1024

/** 流式复制到 `<目标>.part` 再 rename：中途取消/失败不留半成品 */
export async function copyFileStream(
  source: string,
  part: string,
  onChunk: (n: number) => void,
  isCanceled: () => boolean,
): Promise<boolean> {
  const read = createReadStream(source, { highWaterMark: CHUNK })
  const write = createWriteStream(part)
  // 写流必须全程挂 error 监听：磁盘满/权限失败时否则会抛未捕获 'error' 让主进程崩溃
  let writeError: Error | null = null
  const onWriteError = (err: Error): void => {
    writeError = err
  }
  write.on('error', onWriteError)
  try {
    for await (const chunk of read) {
      if (writeError !== null) throw writeError
      if (isCanceled()) {
        read.destroy()
        write.destroy()
        rmSync(part, { force: true })
        return false
      }
      const ok = write.write(chunk)
      onChunk((chunk as Buffer).length)
      if (!ok) {
        await new Promise<void>((resolve, reject) => {
          const cleanup = (): void => {
            write.off('drain', onDrain)
            write.off('error', onError)
          }
          const onDrain = (): void => {
            cleanup()
            resolve()
          }
          const onError = (err: Error): void => {
            cleanup()
            reject(err)
          }
          write.once('drain', onDrain)
          write.once('error', onError)
        })
      }
    }
    await new Promise<void>((resolve, reject) => {
      write.end(() => resolve())
      write.once('error', reject)
    })
    return true
  } catch (err) {
    read.destroy()
    write.destroy()
    rmSync(part, { force: true })
    throw err
  } finally {
    write.off('error', onWriteError)
  }
}

/**
 * 导入服务：一次只复制一个文件，按字节回报进度，可取消；
 * 批次结束统一 `scan → bind → 探测 → 重建分片`，`dataVersion` 随之 +1。
 */
export class ImportService {
  private readonly libraryDb: DatabaseSync
  private readonly resourceRoot: () => string | null
  private readonly now: () => number
  private readonly newId: () => string
  private readonly deviceId: string
  private readonly probe: (() => Promise<unknown>) | null
  private readonly repackage: ((onProgress?: (progress: RepackageProgress) => void) => Promise<unknown>) | null
  private readonly hashFile: (absPath: string) => Promise<string>
  private readonly copy: NonNullable<ImportServiceOptions['copyImpl']>
  private readonly tasks: ImportTaskState[] = []
  private readonly canceled = new Set<string>()
  private listener: ImportPhaseListener | null = null
  private running = false

  constructor(options: ImportServiceOptions) {
    this.libraryDb = options.libraryDb
    this.resourceRoot = options.resourceRoot
    this.now = options.now ?? (() => Date.now())
    this.newId = options.newId ?? (() => randomUUID())
    this.deviceId = options.deviceId ?? 'local-pc'
    this.probe = options.probe ?? null
    this.repackage = options.repackage ?? null
    this.hashFile = options.hashFile ?? ((absPath) => fileHash(absPath))
    this.copy = options.copyImpl ?? copyFileStream
  }

  onChange(listener: ImportPhaseListener): void {
    this.listener = listener
  }

  list(): ImportTaskState[] {
    return this.tasks.map((task) => ({ ...task, files: task.files.map((file) => ({ ...file })) }))
  }

  get(id: string): ImportTaskState | null {
    const task = this.tasks.find((item) => item.id === id)
    return task === undefined ? null : { ...task, files: task.files.map((file) => ({ ...file })) }
  }

  cancel(id: string): boolean {
    const task = this.tasks.find((item) => item.id === id)
    // 只有复制阶段可取消；进入索引/探测后文件已落盘，再“取消”只会让状态与事实不符
    if (task === undefined || task.phase !== 'copying') return false
    this.canceled.add(id)
    return true
  }

  /** 入队并立刻开始（串行，一次只跑一批） */
  enqueue(paths: string[]): ImportTaskState {
    const files: ImportFileState[] = paths.map((source) => ({
      source,
      name: basename(source),
      status: 'queued',
      bytes: 0,
      copied: 0,
      relativePath: null,
      reason: null,
    }))
    const task: ImportTaskState = {
      id: this.newId(),
      phase: 'copying',
      totalBytes: 0,
      copiedBytes: 0,
      files,
      scanned: 0,
      error: null,
      probeError: null,
      repackError: null,
      repackPercent: null,
      repackDone: 0,
      repackTotal: 0,
      repackPath: null,
      startedAt: this.now(),
      finishedAt: null,
    }
    this.tasks.unshift(task)
    void this.run(task)
    return this.snapshot(task)
  }

  private snapshot(task: ImportTaskState): ImportTaskState {
    return { ...task, files: task.files.map((file) => ({ ...file })) }
  }

  private emit(task: ImportTaskState): void {
    this.listener?.(this.snapshot(task))
  }

  private async run(task: ImportTaskState): Promise<void> {
    while (this.running) await new Promise((resolve) => setTimeout(resolve, 50))
    this.running = true
    const root = this.resourceRoot()
    try {
      if (root === null || root === '') {
        task.phase = 'failed'
        task.error = 'E_NO_RESOURCE'
        return
      }
      const sourceHashes = new Map<string, string>()
      for (const file of task.files) {
        if (this.canceled.has(task.id)) {
          file.status = 'canceled'
          continue
        }
        await this.importOne(task, file, root, sourceHashes)
      }

      const copied = task.files.some((file) => file.status === 'done')
      if (copied) {
        task.phase = 'indexing'
        this.emit(task)
        task.scanned = scanAll(this.libraryDb, root).files
        // 行是 scan 之后才有的：写回源文件 hash，供下次导入内容去重（重封装后其会转成 origin_hash）
        const setHash = this.libraryDb.prepare('UPDATE library_file SET hash = ? WHERE path = ?')
        for (const file of task.files) {
          if (file.status !== 'done' || file.relativePath === null) continue
          const hash = sourceHashes.get(file.relativePath)
          if (hash === undefined) continue
          setHash.run(hash, file.relativePath)
        }
        bindAll(this.libraryDb, this.now())
        buildShards(this.libraryDb, root, { deviceId: this.deviceId, now: this.now() })
        if (this.probe !== null) {
          task.phase = 'probing'
          this.emit(task)
          try {
            await this.probe()
          } catch (err) {
            // 探测失败只记录，不改整批终态：文件与索引已经成功
            task.probeError = (err as Error).message
          }
        }
        if (this.repackage !== null) {
          task.phase = 'repackaging'
          task.repackPercent = 0
          task.repackDone = 0
          task.repackTotal = 0
          task.repackPath = null
          this.emit(task)
          try {
            await this.repackage((progress) => {
              const done = progress.percent >= 100 ? progress.index : progress.index - 1
              if (
                task.repackPercent === progress.overallPercent &&
                task.repackDone === done &&
                task.repackTotal === progress.total &&
                task.repackPath === progress.path
              ) {
                return
              }
              task.repackPercent = progress.overallPercent
              task.repackDone = done
              task.repackTotal = progress.total
              task.repackPath = progress.path
              this.emit(task)
            })
          } catch (err) {
            // 重封装失败只记录，不改整批终态：原片与索引保留，下次启动续跑
            task.repackError = (err as Error).message
          }
        }
      }
      task.phase = task.files.some((file) => file.status === 'canceled') ? 'canceled' : 'done'
    } catch (err) {
      for (const file of task.files) {
        if (file.status === 'copying') {
          file.status = 'failed'
          file.reason = `导入中断：${(err as Error).message}`
        }
      }
      task.phase = 'failed'
      task.error = (err as Error).message
    } finally {
      task.finishedAt = this.now()
      this.canceled.delete(task.id)
      this.running = false
      this.emit(task)
    }
  }

  private async importOne(
    task: ImportTaskState,
    file: ImportFileState,
    root: string,
    sourceHashes: Map<string, string>,
  ): Promise<void> {
    const dir = mediaDirFor(file.source)
    if (dir === null) {
      file.status = 'skipped'
      file.reason = '不支持的文件类型'
      return
    }
    try {
      const stat = statSync(file.source)
      if (!stat.isFile()) {
        file.status = 'skipped'
        file.reason = '不是文件'
        return
      }
      file.bytes = stat.size
      task.totalBytes += stat.size
    } catch {
      file.status = 'skipped'
      file.reason = '源文件不可读'
      return
    }

    const destDir = join(root, ...dir.split('/'))
    mkdirSync(destDir, { recursive: true })
    const targetName = uniqueName(destDir, file.name)
    const target = join(destDir, targetName)

    // 源文件只算一次 hash：既用于内容去重，也写进库（重封装后转为 origin_hash，原片再次上传可识别）
    let sourceHash: string | null = null
    try {
      sourceHash = await this.hashFile(file.source)
    } catch {
      // 哈希失败就按普通导入继续，不阻断
      sourceHash = null
    }

    // 内容去重：库内当前文件 hash 或重封装前原始 hash 相同即视为已存在（文件名无关）
    if (sourceHash !== null) {
      const matches = this.libraryDb
        .prepare('SELECT path FROM library_file WHERE hash = ? OR origin_hash = ?')
        .all(sourceHash, sourceHash) as { path: string }[]
      const duplicated = matches.some((row) => existsSync(join(root, ...row.path.split('/'))))
      if (duplicated) {
        file.status = 'skipped'
        file.reason = '库里已有相同文件'
        file.copied = file.bytes
        task.copiedBytes += file.bytes
        return
      }
    }

    file.status = 'copying'
    this.emit(task)
    const part = `${target}.part`
    try {
      const ok = await this.copy(
        file.source,
        part,
        (n) => {
          file.copied += n
          task.copiedBytes += n
          this.emit(task)
        },
        () => this.canceled.has(task.id),
      )
      if (!ok) {
        file.status = 'canceled'
        file.reason = '已取消'
        return
      }
      renameSync(part, target)
      file.status = 'done'
      file.relativePath = `${dir}/${targetName}`
      if (sourceHash !== null) sourceHashes.set(file.relativePath, sourceHash)
    } catch (err) {
      rmSync(part, { force: true })
      file.status = 'failed'
      file.reason = `复制失败：${(err as Error).message}`
    }
  }
}
