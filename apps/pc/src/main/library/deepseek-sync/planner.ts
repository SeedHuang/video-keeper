import type { DatabaseSync } from 'node:sqlite'
import { resolveIpParents } from '../hierarchy.ts'
import { formatIpTitle, PLAYABLE_IP_KINDS } from '../query.ts'
import {
  clueFromPathDetailed,
  isGarbageTitle,
  syncEpisodeKey,
  syncRootKey,
  unescapeQueryTitle,
} from './normalize.ts'
import type { ClassifyType, RootDetailKind } from './prompts.ts'

export type SyncMode = 'incremental' | 'full'
export type PlanAction = 'sync' | 'reuse_ambiguous' | 'skip_garbage' | 'rebind'
export type DetailKindName = RootDetailKind | 'episode'

export interface PlanItem {
  key: string
  label: string
  title: string
  year: number | null
  season: number | null
  episode: number | null
  kind: ClassifyType | null
  detailKind: DetailKindName | null
  ipId: string | null
  action: PlanAction
  candidatesJson: string | null
  materialIds: string[]
  sourcePaths: string[]
}

export interface PlanSummary {
  mode: SyncMode
  items: PlanItem[]
  counts: {
    roots: number
    episodes: number
    unboundFiles: number
    objects: number
    byKind: Record<string, number>
    skipped: number
  }
  estimatedBatches: { classify: number; detail: number }
  estimatedTokens: { min: number; max: number }
}

interface SyncRow {
  key: string
  ip_id: string | null
  kind: string | null
  status: string
  candidates_json: string | null
  fail_count: number
}
interface IpRow {
  id: string
  kind: string
  title: string
  year: number | null
  season: number | null
  episode: number | null
}

export function detailKindOfKind(kind: ClassifyType): DetailKindName | null {
  return kind === 'unknown' ? null : kind
}

const isEpisodeKey = (key: string): boolean => key.startsWith('episode|')

export function buildPlan(db: DatabaseSync, mode: SyncMode): PlanSummary {
  const syncRows = db
    .prepare('SELECT key, ip_id, kind, status, candidates_json, fail_count FROM library_deepseek_sync')
    .all() as unknown as SyncRow[]
  const byKey = new Map(syncRows.map((r) => [r.key, r]))
  const byIp = new Map<string, SyncRow>()
  for (const r of syncRows) if (r.ip_id) byIp.set(r.ip_id, r)

  const ipPlaceholders = [...PLAYABLE_IP_KINDS, 'tvseries'].map(() => '?').join(',')
  const ipRows = db
    .prepare(`SELECT id, kind, title, year, season, episode FROM library_ip WHERE kind IN (${ipPlaceholders})`)
    .all(...PLAYABLE_IP_KINDS, 'tvseries') as unknown as IpRow[]
  const ipById = new Map(ipRows.map((r) => [r.id, r]))

  const items = new Map<string, PlanItem>()
  const ensure = (seed: Partial<PlanItem> & { key: string }): PlanItem => {
    const existing = items.get(seed.key)
    if (existing) return existing
    const item: PlanItem = {
      key: seed.key,
      label: seed.label ?? seed.key,
      title: seed.title ?? '',
      year: seed.year ?? null,
      season: seed.season ?? null,
      episode: seed.episode ?? null,
      kind: seed.kind ?? null,
      detailKind: seed.detailKind ?? null,
      ipId: seed.ipId ?? null,
      action: seed.action ?? 'sync',
      candidatesJson: seed.candidatesJson ?? null,
      materialIds: seed.materialIds ?? [],
      sourcePaths: seed.sourcePaths ?? [],
    }
    items.set(item.key, item)
    return item
  }

  // 1) 已绑定的非剧集叶子：movie / shortVideo / music / audiobook
  for (const row of ipRows) {
    if (row.kind === 'episode' || row.kind === 'tvseries') continue
    const mapped = byIp.get(row.id)
    const key = mapped?.key ?? syncRootKey(row.title, row.year)
    const sync = mapped ?? byKey.get(key) ?? null
    ensure({
      key,
      label: row.title,
      title: row.title,
      year: row.year,
      kind: (sync?.kind as ClassifyType | null) ?? null,
      ipId: row.id,
    })
  }

  // 2) 已绑定剧集：剧集根对象 + 每集对象
  const seriesKeyCache = new Map<string, string>()
  for (const row of ipRows) {
    if (row.kind !== 'episode') continue
    const parents = resolveIpParents(db, row.id)
    const seriesId = parents.seriesId ?? parents.seasonId
    const seriesRow = seriesId ? ipById.get(seriesId) : undefined
    const seriesTitle = seriesRow?.kind === 'tvseries' ? seriesRow.title : row.title
    const seriesYear = seriesRow?.kind === 'tvseries' ? seriesRow.year : row.year
    let rootKey: string
    if (seriesId) {
      const mappedRoot = byIp.get(seriesId)?.key
      rootKey = mappedRoot ?? seriesKeyCache.get(seriesId) ?? syncRootKey(seriesTitle, seriesYear)
      seriesKeyCache.set(seriesId, rootKey)
    } else {
      rootKey = syncRootKey(seriesTitle, seriesYear)
    }
    const rootSync = (seriesId ? byIp.get(seriesId) : undefined) ?? byKey.get(rootKey) ?? null
    ensure({
      key: rootKey,
      label: seriesTitle,
      title: seriesTitle,
      year: seriesYear,
      kind: (rootSync?.kind as ClassifyType | null) ?? null,
      ipId: seriesId ?? null,
    })
    const mappedEp = byIp.get(row.id)
    const epKey = mappedEp?.key ?? syncEpisodeKey(rootKey, row.season ?? 1, row.episode ?? 1)
    const epSync = mappedEp ?? byKey.get(epKey) ?? null
    ensure({
      key: epKey,
      label: formatIpTitle({
        kind: 'episode',
        title: row.title,
        season: row.season ?? 1,
        episode: row.episode ?? 1,
        seriesTitle,
      }),
      title: seriesTitle,
      year: seriesYear,
      season: row.season ?? 1,
      episode: row.episode ?? 1,
      kind: (epSync?.kind as ClassifyType | null) ?? null,
      detailKind: 'episode',
      ipId: row.id,
    })
  }

  // 3) 未绑定可播放文件：按文件名线索归组 / 匹配已有 IP
  const unbound = db
    .prepare(
      `SELECT f.id, f.path, f.kind FROM library_file f
       WHERE f.state = 'usable' AND f.kind IN ('video','audio')
         AND NOT EXISTS (SELECT 1 FROM library_binding b WHERE b.material_id = f.id)
       ORDER BY f.path`,
    )
    .all() as unknown as { id: string; path: string; kind: string }[]
  const isSeriesRoot = (item: PlanItem): boolean =>
    item.detailKind === 'tvseries' ||
    [...items.values()].some((i) => isEpisodeKey(i.key) && i.key.startsWith(`episode|${item.key}|`))

  for (const file of unbound) {
    const clue = clueFromPathDetailed(file.path)
    const base = file.path.slice(file.path.lastIndexOf('/') + 1)
    if (isGarbageTitle(clue.title)) {
      ensure({
        key: `skip|${file.id}`,
        label: base,
        title: '',
        action: 'skip_garbage',
        materialIds: [file.id],
        sourcePaths: [file.path],
      })
      continue
    }
    const title = unescapeQueryTitle(clue.title)
    const displayTitle = clue.displayTitle !== '' ? clue.displayTitle : title
    const episodeLabel = (season: number | null, episode: number | null): string =>
      formatIpTitle({
        kind: 'episode',
        title: displayTitle,
        season: season ?? 1,
        episode: episode ?? 1,
        seriesTitle: displayTitle,
      })
    const rootKey = syncRootKey(clue.title, clue.year)
    if (clue.isEpisode) {
      ensure({ key: rootKey, label: displayTitle, title, year: clue.year })
      const epKey = syncEpisodeKey(rootKey, clue.season, clue.episode)
      const existingEp = items.get(epKey)
      if (existingEp) {
        existingEp.sourcePaths.push(file.path)
        existingEp.materialIds.push(file.id)
        if (existingEp.ipId !== null) existingEp.action = 'rebind'
      } else {
        ensure({
          key: epKey,
          label: episodeLabel(clue.season, clue.episode),
          title,
          year: clue.year,
          season: clue.season,
          episode: clue.episode,
          detailKind: 'episode',
          materialIds: [file.id],
          sourcePaths: [file.path],
        })
      }
      continue
    }
    const existing = items.get(rootKey)
    if (existing && existing.ipId !== null && !isSeriesRoot(existing)) {
      existing.action = 'rebind'
      existing.sourcePaths.push(file.path)
      existing.materialIds.push(file.id)
      continue
    }
    if (existing && isSeriesRoot(existing)) {
      const epKey = syncEpisodeKey(rootKey, 1, 1)
      const ep = ensure({
        key: epKey,
        label: episodeLabel(1, 1),
        title,
        year: clue.year,
        season: 1,
        episode: 1,
        detailKind: 'episode',
        materialIds: [file.id],
        sourcePaths: [file.path],
      })
      if (ep.ipId !== null) ep.action = 'rebind'
      continue
    }
    const item = ensure({ key: rootKey, label: displayTitle, title, year: clue.year })
    item.sourcePaths.push(file.path)
    item.materialIds.push(file.id)
  }

  // 4) detailKind 推导 + 增量/全量过滤
  for (const item of [...items.values()]) {
    // 全量重查：已绑定 IP 收到新未绑定文件被标为 rebind 时，升回可执行 sync（保留累计物料）
    if (item.action === 'rebind' && mode === 'full') item.action = 'sync'
    if (item.action !== 'sync') continue
    if (isEpisodeKey(item.key)) item.detailKind = 'episode'
    else if (item.kind) item.detailKind = detailKindOfKind(item.kind)

    const mapped = item.ipId ? byIp.get(item.ipId) : undefined
    const sync = mapped ?? byKey.get(item.key) ?? null
    if (!sync) continue
    if (item.kind === null && sync.kind) item.kind = sync.kind as ClassifyType
    if (mode === 'incremental') {
      if (sync.status === 'success' || sync.status === 'skipped' || sync.kind === 'unknown') {
        items.delete(item.key)
        continue
      }
      if (sync.status === 'ambiguous') {
        item.action = 'reuse_ambiguous'
        item.candidatesJson = sync.candidates_json
        continue
      }
      if (sync.status === 'failed' && sync.fail_count >= 3) {
        items.delete(item.key)
      }
      continue
    }
    // 全量：上次判为 unknown 的对象重新进入分类（可用于恢复误判）；其余 skipped 仍跳过
    if (sync.kind === 'unknown') {
      item.kind = null
      if (!isEpisodeKey(item.key)) item.detailKind = null
      continue
    }
    if (sync.status === 'skipped') items.delete(item.key)
  }

  const all = [...items.values()]
  const actionable = all.filter((i) => i.action === 'sync' || i.action === 'reuse_ambiguous')
  const roots = actionable.filter((i) => !isEpisodeKey(i.key)).length
  const episodes = actionable.length - roots
  const unboundFiles = actionable.reduce((n, i) => n + (i.ipId === null ? i.materialIds.length : 0), 0)
  const byKind: Record<string, number> = {}
  for (const item of actionable) {
    const k = item.detailKind ?? item.kind ?? 'pending'
    byKind[k] = (byKind[k] ?? 0) + 1
  }
  const uncachedRoots = actionable.filter((i) => !isEpisodeKey(i.key) && i.kind === null).length
  const classifyBatches = Math.ceil(uncachedRoots / 20)
  const detailBatches = Math.ceil(roots / 5) + Math.ceil(episodes / 5)
  return {
    mode,
    items: all,
    counts: {
      roots,
      episodes,
      unboundFiles,
      objects: roots + episodes,
      byKind,
      skipped: all.filter((i) => i.action === 'skip_garbage').length,
    },
    estimatedBatches: { classify: classifyBatches, detail: detailBatches },
    estimatedTokens: {
      min: classifyBatches * 800 + detailBatches * 2500,
      max: classifyBatches * 1500 + detailBatches * 4500,
    },
  }
}
