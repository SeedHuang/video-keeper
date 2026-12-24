export interface Checkpoint {
  nextPage: number
  cursor: string | null
  processedUrls: string[]
}

export const INITIAL_CHECKPOINT: Checkpoint = { nextPage: 1, cursor: null, processedUrls: [] }

export function parseCheckpoint(json: string | null | undefined): Checkpoint {
  if (!json) return { ...INITIAL_CHECKPOINT, processedUrls: [] }
  try {
    const raw = JSON.parse(json) as Partial<Checkpoint>
    return {
      nextPage: typeof raw.nextPage === 'number' && raw.nextPage >= 1 ? raw.nextPage : 1,
      cursor: typeof raw.cursor === 'string' ? raw.cursor : null,
      processedUrls: Array.isArray(raw.processedUrls) ? raw.processedUrls.filter((u): u is string => typeof u === 'string') : [],
    }
  } catch {
    return { ...INITIAL_CHECKPOINT, processedUrls: [] }
  }
}

export function serializeCheckpoint(cp: Checkpoint): string {
  return JSON.stringify({ nextPage: cp.nextPage, cursor: cp.cursor, processedUrls: cp.processedUrls })
}

/** 用检查点拼下一页地址：`{page}` 按页码、`{cursor}` 按游标 */
export function pageUrl(entryUrl: string, template: string, cp: Checkpoint): string {
  const base = template
    .replace('{page}', String(cp.nextPage))
    .replace('{cursor}', cp.cursor ?? '')
  if (base === template) return entryUrl
  return base
}
