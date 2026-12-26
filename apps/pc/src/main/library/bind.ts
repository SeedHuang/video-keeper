import type { DatabaseSync } from 'node:sqlite'
import { computeGroupId, computeIpId, normalizeTitle, shouldKeepOldId, type IpKind } from './identity.ts'
import { MERGE_CONFLICT_PREFIX, MERGE_OVERRIDE_PREFIX, reapplyMergeOverrides } from './merge.ts'
import { analyzeMediaPath, type ParsedMediaName } from './naming/index.ts'
import { rebuildCastPairs } from './people.ts'

interface FileRow {
  id: string
  path: string
  kind: string
  state: string
}

interface ExistingIp {
  id: string
  kind: string
  title: string
  season: number | null
  episode: number | null
}

export interface BindResult {
  primary: number
  subtitle: number
  lyric: number
  orphan: number
  rejected: number
  /** 修正的旧规则误绑数量（如中文季集文件曾被绑成 movie） */
  repaired: number
}

/** 旧标题是否残留「第X季 / S01 / Season 1」等季标记，导致旧规则把同一部剧拆成多个剧根 */
function hasResidualSeasonSuffix(oldTitle: string, newTitle: string): boolean {
  const oldNorm = normalizeTitle(oldTitle)
  const newNorm = normalizeTitle(newTitle)
  if (newNorm === '' || oldNorm === newNorm || !oldNorm.startsWith(newNorm)) return false
  const suffix = oldNorm.slice(newNorm.length)
  return /^(?:(?:19|20)\d{2})?(?:第[0-9零〇一二两三四五六七八九十百千]+季|s\d{1,2}|season\d{1,2}|series\d{1,2})$/i.test(
    suffix,
  )
}

/**
 * 旧规则误绑判定：新解析器识别为单集，但旧绑定目标不是对应季集的 episode。
 * 只修结构性错绑（视频被绑成 movie / 季集号不一致 / 旧标题残留季标记归错剧根），
 * 不因官方译名纠错等标题差异重算正常旧绑定（Q-9）。
 */
function isLegacyMisbound(old: ExistingIp, parsed: ParsedMediaName): boolean {
  if (parsed.episode === null) return false
  const targetSeason = parsed.season ?? 1
  if (old.kind !== 'episode') return true
  if ((old.season ?? 1) !== targetSeason || (old.episode ?? 0) !== parsed.episode) return true
  return hasResidualSeasonSuffix(old.title, parsed.title)
}

/** 删除一个已无绑定的旧 IP 及其附属行（边 / 人物 / 标签 / 覆盖记录 / 同步记录） */
function removeIpEverywhere(db: DatabaseSync, ipId: string): void {
  db.prepare('DELETE FROM library_binding WHERE ip_id = ?').run(ipId)
  db.prepare('DELETE FROM library_edge WHERE parent_id = ? OR child_id = ?').run(ipId, ipId)
  db.prepare('DELETE FROM library_credit WHERE ip_id = ?').run(ipId)
  db.prepare('DELETE FROM library_ip_tag WHERE ip_id = ?').run(ipId)
  db.prepare('DELETE FROM library_meta WHERE key = ? OR key = ?').run(
    `${MERGE_OVERRIDE_PREFIX}${ipId}`,
    `${MERGE_CONFLICT_PREFIX}${ipId}`,
  )
  db.prepare('DELETE FROM library_deepseek_sync WHERE ip_id = ?').run(ipId)
  db.prepare('DELETE FROM library_ip WHERE id = ?').run(ipId)
}

function isIpUnbound(db: DatabaseSync, ipId: string): boolean {
  return db.prepare('SELECT 1 AS x FROM library_binding WHERE ip_id = ? LIMIT 1').get(ipId) === undefined
}

function pruneEmptySeriesParents(db: DatabaseSync, seriesId: string | null, seasonId: string | null): void {
  if (seasonId === null && seriesId === null) return
  if (seasonId !== null && isIpUnbound(db, seasonId)) {
    const stepChildren = (
      db
        .prepare("SELECT COUNT(*) AS c FROM library_edge WHERE parent_id = ? AND relation = 'season_episode'")
        .get(seasonId) as { c: number }
    ).c
    if (stepChildren === 0) {
      removeIpEverywhere(db, seasonId)
      if (seriesId !== null && isIpUnbound(db, seriesId)) {
        const seriesChildren = (
          db
            .prepare("SELECT COUNT(*) AS c FROM library_edge WHERE parent_id = ? AND relation = 'series_season'")
            .get(seriesId) as { c: number }
        ).c
        if (seriesChildren === 0) removeIpEverywhere(db, seriesId)
      }
    }
  }
}

/** 清理被重新绑定的旧错误 IP：无剩余绑定才删，若父级季/剧容器已空也一并清理 */
function cleanupReplacedIps(db: DatabaseSync, replacedOldIps: Map<string, Set<string>>): void {
  if (replacedOldIps.size === 0) return
  const ipInfo = db.prepare('SELECT id, kind, title, season, episode FROM library_ip WHERE id = ?')
  const seasonEdge = db.prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'season_episode'")
  const seriesEdge = db.prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'series_season'")
  let removedAny = false
  for (const oldIp of replacedOldIps.keys()) {
    if (!isIpUnbound(db, oldIp)) continue
    const info = ipInfo.get(oldIp) as ExistingIp | undefined
    if (info === undefined) continue
    const seasonId =
      info.kind === 'episode'
        ? ((seasonEdge.get(oldIp) as { parent_id: string } | undefined)?.parent_id ?? null)
        : null
    const seriesId =
      seasonId !== null ? ((seriesEdge.get(seasonId) as { parent_id: string } | undefined)?.parent_id ?? null) : null
    removeIpEverywhere(db, oldIp)
    removedAny = true
    pruneEmptySeriesParents(db, seriesId, seasonId)
  }
  if (removedAny) rebuildCastPairs(db)
}

const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/'))
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const extOf = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '')

function ipKind(kind: string, episode: number | null): IpKind {
  if (kind === 'audio') return 'music'
  return episode !== null ? 'episode' : 'movie'
}

/**
 * 物料与 IP 绑定（`library/index.md:78-90`）：
 * 有集号的视频生成 `tvseries → season → episode` 层级与两条边（无季落真实第 1 季，Q-2 / Q-8）；
 * 无集号视频绑 `movie`；字幕按同目录同标题挂到视频；歌词挂到同目录音频；
 * 找不到可绑对象的标 `orphan`，同语言重名保留 `srt`、其余标 `rejected`；
 * 已有绑定的旧物料不重算 id（Q-9）；但旧规则结构性误绑（如中文季集文件曾绑成 movie）会重绑并清理旧 IP。
 */
export function bindAll(db: DatabaseSync, now: number): BindResult {
  const rows = db
    .prepare("SELECT id, path, kind, state FROM library_file WHERE state <> 'missing'")
    .all() as unknown as FileRow[]

  const upsertIp = db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, num, season, episode, shard, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       year = excluded.year,
       num = COALESCE(excluded.num, library_ip.num),
       season = COALESCE(excluded.season, library_ip.season),
       episode = COALESCE(excluded.episode, library_ip.episode),
       updated_at = excluded.updated_at`,
  )
  const insertEdge = db.prepare(
    `INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, ?, ?)`,
  )
  const bind = db.prepare(
    `INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, ?, ?)
     ON CONFLICT(material_id) DO UPDATE SET ip_id = excluded.ip_id, role = excluded.role, ord = excluded.ord`,
  )
  const setState = db.prepare('UPDATE library_file SET state = ?, updated_at = ? WHERE id = ?')
  const setLang = db.prepare('UPDATE library_file SET lang = ? WHERE id = ?')
  const dropBind = db.prepare('DELETE FROM library_binding WHERE material_id = ?')
  const ipInfo = db.prepare('SELECT id, kind, title, season, episode FROM library_ip WHERE id = ?')

  const result: BindResult = { primary: 0, subtitle: 0, lyric: 0, orphan: 0, rejected: 0, repaired: 0 }

  // 已按字幕角色绑好的物料（含 sidecar 落盘的 `media/subtitles/<ipId>/*.srt`）一律跳过，
  // 不再按「同目录同标题」判孤儿，否则抓取写入的字幕会被反复标成 orphan（S-50）。
  const boundSubtitles = new Set(
    (db.prepare("SELECT material_id FROM library_binding WHERE role = 'subtitle'").all() as unknown as {
      material_id: string
    }[]).map((row) => row.material_id),
  )
  // 旧文件保护：已有 primary 绑定的物料不重算 id
  const primaryBindings = new Map(
    (
      db.prepare("SELECT material_id, ip_id FROM library_binding WHERE role = 'primary'").all() as unknown as {
        material_id: string
        ip_id: string
      }[]
    ).map((row) => [row.material_id, row.ip_id]),
  )

  db.exec('BEGIN')
  try {
    // 1) 先立主物料的 IP，字幕与歌词要按「同目录 + 同标题（单集再带季集坐标）」找它
    const primaryByKey = new Map<string, string>()
    const videoByDir = new Map<string, { title: string; ip: string }[]>()
    const primaryKeyOf = (dir: string, titleNorm: string, parsed: ParsedMediaName, isVideo: boolean): string =>
      isVideo && parsed.episode !== null
        ? `${dir}|${titleNorm}|s${parsed.season ?? 1}e${parsed.episode}`
        : `${dir}|${titleNorm}`
    // 被修复替换掉的旧 IP → 新 IP 集合（用于迁移附属绑定与清理旧数据）
    const misboundOldIps = new Map<string, Set<string>>()
    for (const row of rows) {
      if (row.kind !== 'video' && row.kind !== 'audio') continue
      const parsed = analyzeMediaPath(row.path)
      const title = parsed.title !== '' ? parsed.title : baseOf(row.path)
      const dir = dirOf(row.path)
      const titleNorm = normalizeTitle(title)

      // 外挂音轨：同目录存在标题为其前缀的视频时，绑到该视频 IP、角色为 track
      if (row.kind === 'audio') {
        const host = (videoByDir.get(dir) ?? []).find((v) => titleNorm.startsWith(v.title))
        if (host) {
          bind.run(row.id, host.ip, 'track', 0)
          setLang.run(parsed.lang ?? 'und', row.id)
          if (row.state !== 'usable') setState.run('usable', now, row.id)
          result.primary += 1
          continue
        }
      }

      // 旧文件保护：已绑定且旧 IP 仍在库里，保留旧 id（不新建分组层级）；
      // 例外：旧规则把单集文件误绑成 movie / 错季错集 / 旧标题残留季标记，需要重绑修复
      const oldIp = primaryBindings.get(row.id)
      const oldIpRow = oldIp !== undefined && shouldKeepOldId(true) ? (ipInfo.get(oldIp) as ExistingIp | undefined) : undefined
      const misbound = oldIpRow !== undefined && row.kind === 'video' && isLegacyMisbound(oldIpRow, parsed)
      if (oldIp !== undefined && oldIpRow !== undefined && !misbound) {
        bind.run(row.id, oldIp, 'primary', 0)
        primaryByKey.set(primaryKeyOf(dir, titleNorm, parsed, row.kind === 'video'), oldIp)
        if (row.kind === 'video') {
          const list = videoByDir.get(dir) ?? []
          list.push({ title: titleNorm, ip: oldIp })
          videoByDir.set(dir, list)
        }
        if (row.state !== 'usable') setState.run('usable', now, row.id)
        result.primary += 1
        continue
      }

      const episode = row.kind === 'video' ? parsed.episode : null
      const kind = ipKind(row.kind, episode)
      let id: string
      if (kind === 'episode' && episode !== null) {
        const seasonNum = parsed.season ?? 1
        const seriesId = computeGroupId('tvseries', '', normalizeTitle(title))
        const seasonId = computeGroupId('season', seriesId, String(seasonNum))
        id = computeIpId({
          kind: 'episode',
          title,
          year: parsed.year,
          season: seasonNum,
          episode,
        })
        upsertIp.run(seriesId, 'tvseries', null, title, parsed.year, null, null, null, now)
        upsertIp.run(seasonId, 'season', null, title, parsed.year, seasonNum, seasonNum, null, now)
        upsertIp.run(id, 'episode', 'episode', title, parsed.year, episode, seasonNum, episode, now)
        insertEdge.run(seriesId, seasonId, 'series_season', seasonNum)
        insertEdge.run(seasonId, id, 'season_episode', episode)
      } else {
        id = computeIpId({
          kind,
          title,
          year: parsed.year,
          season: null,
          episode: null,
        })
        upsertIp.run(id, kind, null, title, parsed.year, null, null, null, now)
      }
      bind.run(row.id, id, 'primary', 0)
      primaryByKey.set(primaryKeyOf(dir, titleNorm, parsed, row.kind === 'video'), id)
      if (misbound && oldIp !== undefined) {
        const targets = misboundOldIps.get(oldIp) ?? new Set<string>()
        targets.add(id)
        misboundOldIps.set(oldIp, targets)
        result.repaired += 1
      }
      if (row.kind === 'video') {
        const list = videoByDir.get(dir) ?? []
        list.push({ title: titleNorm, ip: id })
        videoByDir.set(dir, list)
      }
      if (row.state !== 'usable') setState.run('usable', now, row.id)
      result.primary += 1
    }

    // 1.5) 被修复旧 IP 上原挂的字幕 / 歌词 / 音轨：一对一直接迁移到新 IP，一对多交回后续步骤重算
    if (misboundOldIps.size > 0) {
      const oldIds = [...misboundOldIps.keys()]
      const placeholders = oldIds.map(() => '?').join(',')
      const auxRows = db
        .prepare(
          `SELECT material_id, ip_id, role, ord FROM library_binding
           WHERE role <> 'primary' AND ip_id IN (${placeholders})`,
        )
        .all(...oldIds) as unknown as { material_id: string; ip_id: string; role: string; ord: number }[]
      for (const aux of auxRows) {
        const targets = misboundOldIps.get(aux.ip_id)
        if (targets !== undefined && targets.size === 1) {
          const [newIp] = [...targets]
          bind.run(aux.material_id, newIp, aux.role, aux.ord)
        } else {
          dropBind.run(aux.material_id)
          boundSubtitles.delete(aux.material_id)
        }
      }
    }

    // 2) 字幕：同语言只留一条，`.srt` 优先，其余 `rejected` 但文件不动；
    //    单集字幕带季集坐标参与分组，避免同目录多集字幕互相覆盖
    const subtitleGroups = new Map<string, FileRow[]>()
    for (const row of rows) {
      if (row.kind !== 'subtitle') continue
      if (boundSubtitles.has(row.id)) continue
      const parsed = analyzeMediaPath(row.path)
      const title = parsed.title !== '' ? parsed.title : baseOf(row.path)
      const dir = dirOf(row.path)
      const titleNorm = normalizeTitle(title)
      const parentKey =
        parsed.episode !== null
          ? `${dir}|${titleNorm}|s${parsed.season ?? 1}e${parsed.episode}`
          : `${dir}|${titleNorm}`
      const key = `${parentKey}|${parsed.lang ?? 'und'}`
      setLang.run(parsed.lang ?? 'und', row.id)
      const list = subtitleGroups.get(key) ?? []
      list.push(row)
      subtitleGroups.set(key, list)
    }

    // 字幕找不到精确季集键时，若同目录同标题只有一部视频则回退到它（如未带集号的外挂字幕）
    const lookupPrimary = (parentKey: string): string | undefined => {
      const exact = primaryByKey.get(parentKey)
      if (exact !== undefined) return exact
      if (parentKey.split('|').length !== 2) return undefined
      const prefix = `${parentKey}|s`
      const matched = new Set<string>()
      for (const [key, ip] of primaryByKey) if (key.startsWith(prefix)) matched.add(ip)
      return matched.size === 1 ? [...matched][0] : undefined
    }

    for (const [key, list] of subtitleGroups) {
      const sep = key.lastIndexOf('|')
      const parentKey = key.slice(0, sep)
      const parentIp = lookupPrimary(parentKey)
      if (!parentIp) {
        for (const row of list) {
          dropBind.run(row.id)
          setState.run('orphan', now, row.id)
          result.orphan += 1
        }
        continue
      }
      const chosen = [...list].sort((a, b) => rank(extOf(baseOf(a.path))) - rank(extOf(baseOf(b.path))))[0]
      for (const row of list) {
        if (row.id === chosen.id) {
          bind.run(row.id, parentIp, 'subtitle', 0)
          setState.run('usable', now, row.id)
          result.subtitle += 1
        } else {
          dropBind.run(row.id)
          setState.run('rejected', now, row.id)
          result.rejected += 1
        }
      }
    }

    // 3) 歌词：挂同目录音频
    for (const row of rows) {
      if (row.kind !== 'lyric') continue
      const parsed = analyzeMediaPath(row.path)
      const title = parsed.title !== '' ? parsed.title : baseOf(row.path)
      const key = `${dirOf(row.path)}|${normalizeTitle(title)}`
      const audioIp = primaryByKey.get(key)
      if (audioIp) {
        bind.run(row.id, audioIp, 'lyric', 0)
        setState.run('usable', now, row.id)
        result.lyric += 1
      } else {
        dropBind.run(row.id)
        setState.run('orphan', now, row.id)
        result.orphan += 1
      }
    }
    // 4) 清理被修复替换掉的旧错误 IP 及其附属数据
    cleanupReplacedIps(db, misboundOldIps)
    // 5) 抓取的合并覆盖值最后重放，压住上面 upsert 写回的文件名标题（S-38）
    reapplyMergeOverrides(db)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }

  return result
}

function rank(ext: string): number {
  return ext === 'srt' ? 0 : 1
}
