import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { resolveIpParents } from '../hierarchy.ts'
import { computeGroupId, computeIpId, normalizeTitle } from '../identity.ts'
import { readMergeOverride, tagIdOf, writeMergeOverride, type MergeOverride } from '../merge.ts'
import { addCredit, rebuildCastPairs } from '../people.ts'
import type { AlbumRef, CastData, DetailData, DetailKind, OriginAuthor, OriginWorkData } from './prompts.ts'

/** 写入器入参：originWork.author 允许缺省（模型偶尔不返回作者），其余字段与 DetailData 一致 */
export type ApplyDetailData = Omit<DetailData, 'originWork'> & {
  originWork?: Omit<OriginWorkData, 'author'> & { author?: OriginAuthor[] }
}

export interface ApplyInput {
  ipId: string
  kind: DetailKind
  data: ApplyDetailData
  now: number
}

const clean = (v: string | null | undefined): string | null => {
  if (v === null || v === undefined) return null
  const t = v.trim()
  return t === '' ? null : t
}
const sha1 = (s: string): string => createHash('sha1').update(s).digest('hex')

export function originIdOf(zhName: string, year?: number | null): string {
  return `ip_origin_${sha1(`${normalizeTitle(zhName)}|${year ?? '0000'}`)}`
}
export function albumIdOf(zhName: string, year?: number | null): string {
  return `ip_album_${sha1(`${normalizeTitle(zhName)}|${year ?? '0000'}`)}`
}

export function ensureSeriesRoot(db: DatabaseSync, opts: { title: string; year: number | null; now: number }): string {
  const id = computeGroupId('tvseries', '', normalizeTitle(opts.title))
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'tvseries', NULL, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET
       title = CASE WHEN library_ip.title = '' THEN excluded.title ELSE library_ip.title END,
       year = COALESCE(library_ip.year, excluded.year),
       updated_at = excluded.updated_at`,
  ).run(id, opts.title, opts.year, opts.now)
  return id
}

export function ensureSeason(db: DatabaseSync, seriesId: string, season: number, now: number): string {
  const id = computeGroupId('season', seriesId, String(season))
  const series = db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(seriesId) as
    | { title: string; year: number | null }
    | undefined
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, num, season, shard, updated_at)
     VALUES (?, 'season', NULL, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET num = excluded.num, season = excluded.season, updated_at = excluded.updated_at`,
  ).run(id, series?.title ?? '', series?.year ?? null, season, season, now)
  db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'series_season', ?)").run(
    seriesId,
    id,
    season,
  )
  return id
}

export function ensureEpisodeIp(
  db: DatabaseSync,
  opts: { seriesTitle: string; seriesYear: number | null; season: number; episode: number; now: number },
): string {
  const seriesId = ensureSeriesRoot(db, { title: opts.seriesTitle, year: opts.seriesYear, now: opts.now })
  const seasonId = ensureSeason(db, seriesId, opts.season, opts.now)
  const id = computeIpId({
    kind: 'episode',
    title: opts.seriesTitle,
    year: opts.seriesYear,
    season: opts.season,
    episode: opts.episode,
  })
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, num, season, episode, shard, updated_at)
     VALUES (?, 'episode', 'episode', ?, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET num = excluded.num, season = excluded.season, episode = excluded.episode,
       content_type = 'episode', updated_at = excluded.updated_at`,
  ).run(id, opts.seriesTitle, opts.seriesYear, opts.episode, opts.season, opts.episode, opts.now)
  db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'season_episode', ?)").run(
    seasonId,
    id,
    opts.episode,
  )
  return id
}

export function ensureLeafIp(
  db: DatabaseSync,
  opts: { kind: 'movie' | 'shortVideo' | 'music' | 'audiobook'; title: string; year: number | null; now: number },
): string {
  const id = computeIpId({ kind: opts.kind, title: opts.title, year: opts.year, season: null, episode: null })
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET content_type = excluded.content_type, updated_at = excluded.updated_at`,
  ).run(id, opts.kind, opts.kind, opts.title, opts.year, opts.now)
  return id
}

export function bindMaterial(db: DatabaseSync, materialId: string, ipId: string, now: number): void {
  db.prepare(
    `INSERT INTO library_binding (material_id, ip_id, role, ord) VALUES (?, ?, 'primary', 0)
     ON CONFLICT(material_id) DO UPDATE SET ip_id = excluded.ip_id, role = excluded.role, ord = excluded.ord`,
  ).run(materialId, ipId)
  db.prepare("UPDATE library_file SET state = 'usable', updated_at = ? WHERE id = ?").run(now, materialId)
}

function replaceTags(db: DatabaseSync, ipId: string, tags: string[]): void {
  db.prepare('DELETE FROM library_ip_tag WHERE ip_id = ?').run(ipId)
  const insertTag = db.prepare('INSERT OR IGNORE INTO library_tag (id, zh_name, foreign_name) VALUES (?, ?, NULL)')
  const insertIpTag = db.prepare('INSERT OR IGNORE INTO library_ip_tag (ip_id, tag_id, ord) VALUES (?, ?, ?)')
  tags.forEach((name, index) => {
    const tagId = tagIdOf(name)
    insertTag.run(tagId, name)
    insertIpTag.run(ipId, tagId, index + 1)
  })
}

function hasTags(db: DatabaseSync, ipId: string): boolean {
  return (db.prepare('SELECT COUNT(*) AS c FROM library_ip_tag WHERE ip_id = ?').get(ipId) as { c: number }).c > 0
}

function replaceRoleCredits(
  db: DatabaseSync,
  ipId: string,
  role: 'director' | 'voicer',
  names: string[],
  now: number,
): void {
  db.prepare('DELETE FROM library_credit WHERE ip_id = ? AND role = ?').run(ipId, role)
  names.forEach((name, index) => {
    addCredit(db, { ipId, name, role, ord: index + 1 }, now)
  })
}

function replaceCastCredits(db: DatabaseSync, ipId: string, cast: CastData[], now: number): void {
  db.prepare("DELETE FROM library_credit WHERE ip_id = ? AND role IN ('actor','character')").run(ipId)
  cast.forEach((entry, index) => {
    const actor = clean(entry.actor)
    const character = clean(entry.character)
    const ord = entry.ord ?? index + 1
    if (actor !== null) {
      addCredit(
        db,
        { ipId, name: actor, role: 'actor', ord, characterName: character ?? undefined, castRole: entry.role ?? 'supporting' },
        now,
      )
    }
    if (character !== null) addCredit(db, { ipId, name: character, role: 'character', ord }, now)
  })
  rebuildCastPairs(db)
}

function cleanupOrphanOrigin(db: DatabaseSync, originId: string): void {
  const ref = db.prepare("SELECT 1 AS x FROM library_edge WHERE child_id = ? AND relation = 'ip_origin'").get(originId)
  if (ref !== undefined) return
  db.prepare('DELETE FROM library_credit WHERE ip_id = ?').run(originId)
  db.prepare("DELETE FROM library_ip WHERE id = ? AND kind = 'origin'").run(originId)
}

function replaceOrigin(
  db: DatabaseSync,
  ownerId: string,
  origin: NonNullable<ApplyDetailData['originWork']>,
  now: number,
): void {
  const old = db
    .prepare("SELECT child_id FROM library_edge WHERE parent_id = ? AND relation = 'ip_origin'")
    .all(ownerId) as { child_id: string }[]
  db.prepare("DELETE FROM library_edge WHERE parent_id = ? AND relation = 'ip_origin'").run(ownerId)
  const id = originIdOf(origin.zhName, origin.year)
  // 同一 origin id 马上会重新挂回，不参与孤儿清理，保留既有作者与简介/海报
  for (const row of old) {
    if (row.child_id !== id) cleanupOrphanOrigin(db, row.child_id)
  }

  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, overview, poster, foreign_name, shard, updated_at)
     VALUES (?, 'origin', NULL, ?, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year,
       overview = COALESCE(excluded.overview, library_ip.overview),
       poster = COALESCE(excluded.poster, library_ip.poster),
       foreign_name = COALESCE(excluded.foreign_name, library_ip.foreign_name),
       updated_at = excluded.updated_at`,
  ).run(id, origin.zhName, origin.year ?? null, clean(origin.overview), clean(origin.poster), clean(origin.foreignName), now)
  db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'ip_origin', 1)").run(
    ownerId,
    id,
  )
  // 集合非空才替换：author 为空或缺省时保留既有署名
  const authors = origin.author ?? []
  if (authors.length > 0) {
    db.prepare("DELETE FROM library_credit WHERE ip_id = ? AND role = 'author'").run(id)
    authors.forEach((author, index) => {
      addCredit(db, { ipId: id, name: author.name, role: 'author', ord: index + 1 }, now)
    })
  }
}

function ensureAlbum(db: DatabaseSync, album: AlbumRef, now: number): string {
  const id = albumIdOf(album.zhName, album.year)
  db.prepare(
    `INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES (?, 'album', NULL, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = COALESCE(excluded.year, library_ip.year), updated_at = excluded.updated_at`,
  ).run(id, album.zhName, album.year ?? null, now)
  return id
}

function seriesEpisodeIds(db: DatabaseSync, seriesId: string): string[] {
  const rows = db
    .prepare(
      `SELECT se.child_id AS episode_id
       FROM library_edge ss
       JOIN library_edge se ON se.parent_id = ss.child_id AND se.relation = 'season_episode'
       WHERE ss.parent_id = ? AND ss.relation = 'series_season'
       ORDER BY se.ord`,
    )
    .all(seriesId) as { episode_id: string }[]
  return rows.map((r) => r.episode_id)
}

/** 把一条详情结果写入 IP（调用方负责事务）：非空标量覆盖、集合非空才替换、写 mergeOverride */
export function applyDetailResult(db: DatabaseSync, input: ApplyInput): void {
  const { ipId, kind, data, now } = input
  const existing = db.prepare('SELECT title, year FROM library_ip WHERE id = ?').get(ipId) as
    | { title: string; year: number | null }
    | undefined
  if (!existing) return

  const title = clean(data.zhName) ?? existing.title
  const contentType = kind === 'tvseries' ? null : kind
  db.prepare(
    `UPDATE library_ip SET
       title = ?,
       foreign_name = COALESCE(?, foreign_name),
       year = ?,
       overview = COALESCE(?, overview),
       poster = COALESCE(?, poster),
       air_date = COALESCE(?, air_date),
       content_type = ?,
       updated_at = ?
     WHERE id = ?`,
  ).run(
    title,
    clean(data.foreignName),
    data.year ?? existing.year ?? null,
    clean(data.overview),
    clean(data.poster),
    clean(data.airDate),
    contentType,
    now,
    ipId,
  )

  const row = db
    .prepare('SELECT title, year, overview, air_date, foreign_name, poster FROM library_ip WHERE id = ?')
    .get(ipId) as {
    title: string
    year: number | null
    overview: string | null
    air_date: string | null
    foreign_name: string | null
    poster: string | null
  }
  const override: MergeOverride = {
    title: row.title,
    year: row.year,
    overview: row.overview,
    airDate: row.air_date,
    foreignName: row.foreign_name,
    poster: row.poster,
    source: 'deepseek',
    at: now,
  }
  if (kind === 'tvseries') {
    // 剧集根标签作为基线持久化到覆盖记录，供后续增量新增集回填；空值保留上次基线
    const baseline = data.tags && data.tags.length > 0 ? data.tags : readMergeOverride(db, ipId)?.tags
    if (baseline && baseline.length > 0) override.tags = baseline
  }
  writeMergeOverride(db, ipId, override)

  const directors = data.directors ?? []
  if (directors.length > 0) replaceRoleCredits(db, ipId, 'director', directors, now)

  const isAlbumKind = kind === 'music' || kind === 'audiobook'
  if (!isAlbumKind && data.cast && data.cast.length > 0) replaceCastCredits(db, ipId, data.cast, now)

  if (kind === 'tvseries') {
    if (data.tags && data.tags.length > 0) {
      // 根标签只作为基线写入尚无标签的集，已有自身标签的集不被覆盖
      for (const epId of seriesEpisodeIds(db, ipId)) {
        if (hasTags(db, epId)) continue
        replaceTags(db, epId, data.tags)
      }
    }
    if (data.originWork) replaceOrigin(db, ipId, data.originWork, now)
    return
  }
  if (kind === 'episode') {
    if (data.tags && data.tags.length > 0) {
      replaceTags(db, ipId, data.tags)
    } else if (!hasTags(db, ipId)) {
      // 增量新集自身无标签：沿用剧集根持久化的标签基线
      const seriesId = resolveIpParents(db, ipId).seriesId
      const baseline = seriesId !== null ? readMergeOverride(db, seriesId)?.tags : undefined
      if (baseline && baseline.length > 0) replaceTags(db, ipId, baseline)
    }
    return
  }
  if (data.tags && data.tags.length > 0) replaceTags(db, ipId, data.tags)

  if (isAlbumKind) {
    // 音乐 / 有声书：有专辑（含此前已挂的专辑）时歌手、出演、原著都挂在专辑上，否则挂叶子
    let holder = ipId
    const existingAlbum = db
      .prepare("SELECT parent_id FROM library_edge WHERE child_id = ? AND relation = 'album_item'")
      .get(ipId) as { parent_id: string } | undefined
    if (data.album) {
      const albumId = ensureAlbum(db, data.album, now)
      db.prepare("INSERT OR IGNORE INTO library_edge (parent_id, child_id, relation, ord) VALUES (?, ?, 'album_item', 1)").run(
        albumId,
        ipId,
      )
      holder = albumId
    } else if (existingAlbum !== undefined) {
      holder = existingAlbum.parent_id
    }
    const voicers = data.voicers ?? []
    if (voicers.length > 0) replaceRoleCredits(db, holder, 'voicer', voicers, now)
    if (data.cast && data.cast.length > 0) replaceCastCredits(db, holder, data.cast, now)
    if (data.originWork) replaceOrigin(db, holder, data.originWork, now)
    return
  }
  if (data.originWork) replaceOrigin(db, ipId, data.originWork, now)
}
