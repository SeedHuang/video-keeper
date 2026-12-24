import { readFileSync, statSync } from 'node:fs'

/** 导入前置判定：大小 → 编码 → 多文档，全部在读内容之前或只读一次（S-62、S-64） */
export const MAX_RECIPE_BYTES = 256 * 1024
export const TRIAL_TIMEOUT_MS = 15000
export const TRIAL_TIMEOUT_MESSAGE = '试跑超时，可换入口或降低页数'
export const COPY_CONFLICT_REASON = 'ID 已被占用，-copy 也已存在，请手动改名'
export const RECIPE_EXTS = ['.yaml', '.yml', '.json'] as const

export type RecipeImportCode =
  | 'E_RECIPE_EXT'
  | 'E_RECIPE_TOO_LARGE'
  | 'E_RECIPE_ENCODING'
  | 'E_RECIPE_MULTI_DOC'

export interface RecipeImportResult {
  ok: boolean
  code?: RecipeImportCode
  reason?: string
  text?: string
  sizeBytes?: number
}

export interface RecipeImportOptions {
  path: string
  maxBytes?: number
  /** 可注入：单测断言「超限时根本没读内容」 */
  stat?: (path: string) => { size: number; isFile(): boolean }
  read?: (path: string) => Buffer
}

/** 导入前先看扩展名：只认 `.yaml` / `.yml` / `.json`，其余只提示不读 */
export function hasRecipeExt(path: string): boolean {
  const lower = path.toLowerCase()
  return RECIPE_EXTS.some((ext) => lower.endsWith(ext))
}

/** 只数 `---` 分隔符：开头那一行算第一份，正文中间再出现才算多文档 */
export function countRecipeDocuments(text: string): number {
  const lines = text.split(/\r?\n/)
  const separators = lines.filter((line) => /^---\s*$/.test(line)).length
  if (separators === 0) return 1
  return /^---\s*$/.test(lines[0] ?? '') ? separators : separators + 1
}

/** 严格 UTF-8 解码：GBK 会在 fatal 模式下直接抛错 */
export function decodeRecipeText(bytes: Uint8Array): { ok: boolean; text?: string; reason?: string } {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { ok: true, text }
  } catch {
    return { ok: false, reason: '不是 UTF-8（可能是 GBK），请另存为 UTF-8' }
  }
}

export function importRecipeFile(options: RecipeImportOptions): RecipeImportResult {
  if (!hasRecipeExt(options.path)) {
    return { ok: false, code: 'E_RECIPE_EXT', reason: '只支持 .yaml / .yml / .json 配方文件' }
  }
  const maxBytes = options.maxBytes ?? MAX_RECIPE_BYTES
  const stat = options.stat ?? ((path: string) => statSync(path))
  const size = stat(options.path).size
  if (size > maxBytes) {
    return { ok: false, code: 'E_RECIPE_TOO_LARGE', reason: '文件超过 256 KB，请精简后再导入', sizeBytes: size }
  }

  const read = options.read ?? ((path: string) => readFileSync(path))
  const bytes = read(options.path)
  const decoded = decodeRecipeText(bytes)
  if (!decoded.ok) {
    return { ok: false, code: 'E_RECIPE_ENCODING', reason: decoded.reason, sizeBytes: size }
  }
  const text = decoded.text ?? ''
  if (countRecipeDocuments(text) > 1) {
    return { ok: false, code: 'E_RECIPE_MULTI_DOC', reason: '只允许一个配方', sizeBytes: size }
  }
  return { ok: true, text, sizeBytes: size }
}

export interface CopyIdResult {
  id: string
  /** 试了几次：恒为 1，不再试 `-copy-2` */
  attempts: number
  conflict: boolean
}

/** `id` 冲突只试一次 `-copy`；还冲突就报 `E_SOURCE_EXISTS` 要求手改 */
export function suggestCopyId(baseId: string, exists: (id: string) => boolean): CopyIdResult {
  const candidate = `${baseId}-copy`
  if (!exists(candidate)) return { id: candidate, attempts: 1, conflict: false }
  return { id: baseId, attempts: 1, conflict: true }
}

/** 副本名称统一追加「（副本）」 */
export function copyRecipeName(name: string): string {
  return `${name}（副本）`
}

export function trialFailureReason(timedOut: boolean): string {
  return timedOut ? TRIAL_TIMEOUT_MESSAGE : '试跑失败，请检查入口与选择器'
}
