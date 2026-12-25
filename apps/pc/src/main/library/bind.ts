import type { DatabaseSync } from 'node:sqlite'
import { computeGroupId, computeIpId, normalizeTitle, parseMediaName, shouldKeepOldId, type IpKind } from './identity.ts'
import { reapplyMergeOverrides } from './merge.ts'

interface FileRow {
  id: string
  path: string
  kind: string
  state: string
}

export interface BindResult {
  primary: number
  subtitle: number
  lyric: number
  orphan: number
  rejected: number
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
 * 已有绑定的旧物料不重算 id（Q-9）。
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
  const ipExists = db.prepare('SELECT 1 AS x FROM library_ip WHERE id = ?')

  const result: BindResult = { primary: 0, subtitle: 0, lyric: 0, orphan: 0, rejected: 0 }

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
    // 1) 先立主物料的 IP，字幕与歌词要按「同目录 + 同标题」找它
    const primaryByKey = new Map<string, string>()
    const videoByDir = new Map<string, { title: string; ip: string }[]>()
    for (const row of rows) {
      if (row.kind !== 'video' && row.kind !== 'audio') continue
      const parsed = parseMediaName(baseOf(row.path))
      const dir = dirOf(row.path)
      const titleNorm = normalizeTitle(parsed.title)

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

      // 旧文件保护：已绑定且旧 IP 仍在库里，保留旧 id（不新建分组层级）
      const oldIp = primaryBindings.get(row.id)
      if (oldIp !== undefined && shouldKeepOldId(true) && ipExists.get(oldIp) !== undefined) {
        bind.run(row.id, oldIp, 'primary', 0)
        primaryByKey.set(`${dir}|${titleNorm}`, oldIp)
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
        const seriesId = computeGroupId('tvseries', '', normalizeTitle(parsed.title))
        const seasonId = computeGroupId('season', seriesId, String(seasonNum))
        id = computeIpId({
          kind: 'episode',
          title: parsed.title,
          year: parsed.year,
          season: seasonNum,
          episode,
        })
        upsertIp.run(seriesId, 'tvseries', null, parsed.title, parsed.year, null, null, null, now)
        upsertIp.run(seasonId, 'season', null, parsed.title, parsed.year, seasonNum, seasonNum, null, now)
        upsertIp.run(id, 'episode', 'episode', parsed.title, parsed.year, episode, seasonNum, episode, now)
        insertEdge.run(seriesId, seasonId, 'series_season', seasonNum)
        insertEdge.run(seasonId, id, 'season_episode', episode)
      } else {
        id = computeIpId({
          kind,
          title: parsed.title,
          year: parsed.year,
          season: null,
          episode: null,
        })
        upsertIp.run(id, kind, null, parsed.title, parsed.year, null, null, null, now)
      }
      bind.run(row.id, id, 'primary', 0)
      primaryByKey.set(`${dir}|${titleNorm}`, id)
      if (row.kind === 'video') {
        const list = videoByDir.get(dir) ?? []
        list.push({ title: titleNorm, ip: id })
        videoByDir.set(dir, list)
      }
      if (row.state !== 'usable') setState.run('usable', now, row.id)
      result.primary += 1
    }

    // 2) 字幕：同语言只留一条，`.srt` 优先，其余 `rejected` 但文件不动
    const subtitleGroups = new Map<string, FileRow[]>()
    for (const row of rows) {
      if (row.kind !== 'subtitle') continue
      if (boundSubtitles.has(row.id)) continue
      const parsed = parseMediaName(baseOf(row.path))
      const key = `${dirOf(row.path)}|${normalizeTitle(parsed.title)}|${parsed.lang ?? 'und'}`
      setLang.run(parsed.lang ?? 'und', row.id)
      const list = subtitleGroups.get(key) ?? []
      list.push(row)
      subtitleGroups.set(key, list)
    }

    for (const [key, list] of subtitleGroups) {
      const [dir, titleNorm] = key.split('|')
      const parentIp = primaryByKey.get(`${dir}|${titleNorm}`)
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
      const parsed = parseMediaName(baseOf(row.path))
      const key = `${dirOf(row.path)}|${normalizeTitle(parsed.title)}`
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
    // 4) 抓取的合并覆盖值最后重放，压住上面 upsert 写回的文件名标题（S-38）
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
