import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { formatIpTitle, PLAYABLE_IP_KINDS, type ListBlock } from './query.ts'
import { resolveIpParents, resolveSeriesTitle } from './hierarchy.ts'

/** 人物身份：演员 / 角色 / 导演 / 作者 / 歌手（声优） */
export const CREDIT_ROLES = ['actor', 'character', 'director', 'author', 'voicer'] as const
export type CreditRole = (typeof CREDIT_ROLES)[number]

export const CREDIT_ROLE_LABEL: Record<CreditRole, string> = {
  actor: '演员',
  character: '角色',
  director: '导演',
  author: '作者',
  voicer: '歌手',
}

export interface PersonRow {
  id: string
  name: string
  is_character: number
  work_count: number
  roles: string
  updated_at: number
}

export interface PersonCredit {
  person_id: string
  name: string
  role: CreditRole
  is_character: number
  /** 出演角色名（role='actor' 时来自 library_credit.character_name） */
  character_name?: string | null
  /** 出演定位：lead / supporting / guest / cameo / self / narrator */
  cast_role?: string | null
}

export interface PersonWork {
  id: string
  title: string
  year: number | null
  kind: string
  roles: string
  updated_at: number
}

/** 角色与真人分开：同名角色与真人不会并成一个人 */
export function computePersonId(name: string, isCharacter: boolean): string {
  const digest = createHash('sha256').update(`${isCharacter ? 'c' : 'p'}:${name.trim()}`).digest('hex')
  return `per_${digest.slice(0, 32)}`
}

export type CreditError = 'E_IP_NOT_FOUND' | 'E_CREDIT_INVALID'

export interface AddCreditInput {
  ipId: string
  name: string
  role: string
  isCharacter?: boolean
  /** 番位，1 起；缺省按当前条数递增 */
  ord?: number
  /** 出演关系里的角色名（仅 role='actor' 时有意义） */
  characterName?: string
  /** 出演定位：lead / supporting / guest / cameo / self / narrator */
  castRole?: string
}

/** 给作品加一条人物关系；重复添加是幂等的（主键冲突只补空字段，不改已有值） */
export function addCredit(
  db: DatabaseSync,
  input: AddCreditInput,
  now: number,
): { ok: true; personId: string } | { ok: false; code: CreditError } {
  const role = input.role as CreditRole
  const name = input.name.trim()
  if (name === '' || !CREDIT_ROLES.includes(role)) return { ok: false, code: 'E_CREDIT_INVALID' }
  const ip = db.prepare('SELECT 1 AS x FROM library_ip WHERE id = ?').get(input.ipId)
  if (ip === undefined) return { ok: false, code: 'E_IP_NOT_FOUND' }

  const isCharacter = input.isCharacter ?? role === 'character'
  const personId = computePersonId(name, isCharacter)

  db.prepare(
    `INSERT INTO library_person (id, name, is_character, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
  ).run(personId, name, isCharacter ? 1 : 0, now)

  const ord =
    input.ord ??
    (db.prepare('SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ?').get(input.ipId) as { c: number }).c + 1
  db.prepare(
    `INSERT INTO library_credit (ip_id, person_id, role, ord, character_name, cast_role) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(ip_id, person_id, role) DO UPDATE SET
       character_name = COALESCE(library_credit.character_name, excluded.character_name),
       cast_role = COALESCE(library_credit.cast_role, excluded.cast_role)`,
  ).run(input.ipId, personId, role, ord, input.characterName ?? null, input.castRole ?? null)
  rebuildCastPairs(db)
  return { ok: true, personId }
}

export function removeCredit(db: DatabaseSync, ipId: string, personId: string, role: string): boolean {
  if (!CREDIT_ROLES.includes(role as CreditRole)) return false
  const result = db.prepare('DELETE FROM library_credit WHERE ip_id = ? AND person_id = ? AND role = ?').run(
    ipId,
    personId,
    role,
  )
  rebuildCastPairs(db)
  return Number(result.changes) > 0
}

/**
 * `library_cast_pair` 是 `library_credit`（唯一权威）的只读派生投影：
 * 只供分片导出，不接受独立写入；每次 credit 变化后全量重建，保证两表派生一致（TC-009 / TC-059）。
 */
export function rebuildCastPairs(db: DatabaseSync): void {
  db.prepare('DELETE FROM library_cast_pair').run()
  const rows = db
    .prepare(
      `SELECT ip_id, person_id, ord, character_name, cast_role
       FROM library_credit WHERE role = 'actor' ORDER BY ip_id, ord`,
    )
    .all() as unknown as {
    ip_id: string
    person_id: string
    ord: number
    character_name: string | null
    cast_role: string | null
  }[]
  const insert = db.prepare(
    `INSERT OR REPLACE INTO library_cast_pair (id, ip_id, character_id, actor_id, role, ord)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
  for (const row of rows) {
    const characterName = row.character_name ?? ''
    const characterId = characterName === '' ? null : computePersonId(characterName, true)
    const id =
      'cp_' +
      createHash('sha256')
        .update(`${row.ip_id}|${row.person_id}|${characterName}`)
        .digest('hex')
        .slice(0, 32)
    insert.run(id, row.ip_id, characterId, row.person_id, row.cast_role ?? 'supporting', row.ord)
  }
}

export function getIpCredits(db: DatabaseSync, ipId: string): PersonCredit[] {
  return db
    .prepare(
      `SELECT p.id AS person_id, p.name, c.role, p.is_character, c.character_name, c.cast_role
       FROM library_credit c JOIN library_person p ON p.id = c.person_id
       WHERE c.ip_id = ?
       ORDER BY c.ord, p.name`,
    )
    .all(ipId) as unknown as PersonCredit[]
}

export interface PeopleQueryInput {
  role?: string
  keyword?: string
  page?: number
  pageSize?: number
}

export interface PeoplePage extends ListBlock<PersonRow> {
  /** 每个身份下的人数，给筛选 chip 用 */
  roleCounts: Record<string, number>
}

/** 按人物维度看：一行一个人，作品数由 library_credit 按可播放 IP 去重算出 */
export function listPeople(db: DatabaseSync, q: PeopleQueryInput = {}): PeoplePage {
  const page = Math.max(1, q.page ?? 1)
  const pageSize = Math.min(500, Math.max(1, q.pageSize ?? 100))
  const kindPlaceholders = PLAYABLE_IP_KINDS.map(() => '?').join(',')
  const where: string[] = [`i.kind IN (${kindPlaceholders})`]
  const params: (string | number)[] = [...PLAYABLE_IP_KINDS]
  if (q.role && q.role !== 'all') {
    where.push('c.role = ?')
    params.push(q.role)
  }
  if (q.keyword) {
    where.push('p.name LIKE ?')
    params.push(`%${q.keyword}%`)
  }
  const whereSql = `WHERE ${where.join(' AND ')}`

  const total = (
    db
      .prepare(
        `SELECT COUNT(DISTINCT p.id) AS c
         FROM library_person p
         JOIN library_credit c ON c.person_id = p.id
         JOIN library_ip i ON i.id = c.ip_id
         ${whereSql}`,
      )
      .get(...params) as { c: number }
  ).c

  const items = db
    .prepare(
      `SELECT p.id, p.name, p.is_character, p.updated_at,
              COUNT(DISTINCT c.ip_id) AS work_count,
              GROUP_CONCAT(DISTINCT c.role) AS roles
       FROM library_person p
       JOIN library_credit c ON c.person_id = p.id
       JOIN library_ip i ON i.id = c.ip_id
       ${whereSql}
       GROUP BY p.id
       ORDER BY work_count DESC, p.name ASC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize) as unknown as PersonRow[]

  const roleCounts: Record<string, number> = {}
  for (const row of db
    .prepare(
      `SELECT c.role, COUNT(DISTINCT c.person_id) AS c
       FROM library_credit c JOIN library_ip i ON i.id = c.ip_id
       WHERE i.kind IN (${kindPlaceholders})
       GROUP BY c.role`,
    )
    .all(...PLAYABLE_IP_KINDS) as { role: string; c: number }[]) {
    roleCounts[row.role] = row.c
  }
  roleCounts.all = (
    db
      .prepare(
        `SELECT COUNT(DISTINCT c.person_id) AS c
         FROM library_credit c JOIN library_ip i ON i.id = c.ip_id
         WHERE i.kind IN (${kindPlaceholders})`,
      )
      .get(...PLAYABLE_IP_KINDS) as { c: number }
  ).c

  return { items, total, page, pageSize, counts: {}, roleCounts }
}

export function getPersonDetail(
  db: DatabaseSync,
  personId: string,
): { person: { id: string; name: string; is_character: number } | null; works: PersonWork[] } {
  const person = db
    .prepare('SELECT id, name, is_character FROM library_person WHERE id = ?')
    .get(personId) as { id: string; name: string; is_character: number } | undefined
  if (person === undefined) return { person: null, works: [] }
  const kindPlaceholders = PLAYABLE_IP_KINDS.map(() => '?').join(',')
  const rows = db
    .prepare(
      `SELECT i.id, i.title, i.year, i.season, i.episode, i.kind, i.updated_at, GROUP_CONCAT(DISTINCT c.role) AS roles
       FROM library_credit c JOIN library_ip i ON i.id = c.ip_id
       WHERE c.person_id = ? AND i.kind IN (${kindPlaceholders})
       GROUP BY i.id
       ORDER BY i.updated_at DESC`,
    )
    .all(personId, ...PLAYABLE_IP_KINDS) as unknown as (PersonWork & {
    season: number | null
    episode: number | null
  })[]
  const works: PersonWork[] = rows.map(({ season, episode, ...work }) => ({
    ...work,
    title: formatIpTitle({
      kind: work.kind,
      title: work.title,
      season,
      episode,
      seriesTitle: work.kind === 'episode' ? resolveSeriesTitle(db, work.id) : null,
    }),
  }))
  return { person, works }
}

/**
 * 查询用人物关系：Episode/Season 自身缺 director 或 actor 时回退所属季/剧集；
 * 音乐/有声书叶子自身缺 voicer / director / actor 时回退所属专辑；不写回库。
 */
export function getEffectiveCredits(db: DatabaseSync, ipId: string): PersonCredit[] {
  const row = db.prepare('SELECT kind FROM library_ip WHERE id = ?').get(ipId) as { kind: string } | undefined
  if (!row) return []
  const own = getIpCredits(db, ipId)
  const parents = resolveIpParents(db, ipId)
  const chain: string[] = []
  if (row.kind === 'episode' && parents.seasonId) chain.push(parents.seasonId)
  if ((row.kind === 'episode' || row.kind === 'season') && parents.seriesId) chain.push(parents.seriesId)
  const isAlbumLeaf = (row.kind === 'music' || row.kind === 'audiobook') && parents.albumId !== null
  const out = [...own]
  if (isAlbumLeaf && !own.some((c) => c.role === 'voicer')) {
    const inherited = getIpCredits(db, parents.albumId as string).filter((c) => c.role === 'voicer')
    if (inherited.length > 0) out.push(...inherited)
  }
  for (const role of ['director', 'actor'] as const) {
    const hasOwn = own.some((c) => (role === 'actor' ? c.role === 'actor' || c.role === 'character' : c.role === role))
    if (hasOwn) continue
    const parentIds = isAlbumLeaf ? [...chain, parents.albumId as string] : chain
    for (const parentId of parentIds) {
      const inherited = getIpCredits(db, parentId).filter((c) =>
        role === 'actor' ? c.role === 'actor' || c.role === 'character' : c.role === role,
      )
      if (inherited.length > 0) {
        out.push(...inherited)
        break
      }
    }
  }
  return out
}
