import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { ListBlock } from './query.ts'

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
}

/** 给作品加一条人物关系；重复添加是幂等的（主键冲突忽略） */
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

  const ord = (db.prepare('SELECT COUNT(*) AS c FROM library_credit WHERE ip_id = ?').get(input.ipId) as {
    c: number
  }).c
  db.prepare('INSERT OR IGNORE INTO library_credit (ip_id, person_id, role, ord) VALUES (?, ?, ?, ?)').run(
    input.ipId,
    personId,
    role,
    ord,
  )
  return { ok: true, personId }
}

export function removeCredit(db: DatabaseSync, ipId: string, personId: string, role: string): boolean {
  if (!CREDIT_ROLES.includes(role as CreditRole)) return false
  const result = db.prepare('DELETE FROM library_credit WHERE ip_id = ? AND person_id = ? AND role = ?').run(
    ipId,
    personId,
    role,
  )
  return Number(result.changes) > 0
}

export function getIpCredits(db: DatabaseSync, ipId: string): PersonCredit[] {
  return db
    .prepare(
      `SELECT p.id AS person_id, p.name, c.role, p.is_character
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

/** 按人物维度看：一行一个人，作品数由 library_credit 算出 */
export function listPeople(db: DatabaseSync, q: PeopleQueryInput = {}): PeoplePage {
  const page = Math.max(1, q.page ?? 1)
  const pageSize = Math.min(500, Math.max(1, q.pageSize ?? 100))
  const where: string[] = []
  const params: (string | number)[] = []
  if (q.role && q.role !== 'all') {
    where.push('c.role = ?')
    params.push(q.role)
  }
  if (q.keyword) {
    where.push('p.name LIKE ?')
    params.push(`%${q.keyword}%`)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const total = (
    db
      .prepare(
        `SELECT COUNT(DISTINCT p.id) AS c
         FROM library_person p JOIN library_credit c ON c.person_id = p.id ${whereSql}`,
      )
      .get(...params) as { c: number }
  ).c

  const items = db
    .prepare(
      `SELECT p.id, p.name, p.is_character, p.updated_at,
              COUNT(c.ip_id) AS work_count,
              GROUP_CONCAT(DISTINCT c.role) AS roles
       FROM library_person p JOIN library_credit c ON c.person_id = p.id
       ${whereSql}
       GROUP BY p.id
       ORDER BY work_count DESC, p.name ASC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize) as unknown as PersonRow[]

  const roleCounts: Record<string, number> = {}
  for (const row of db
    .prepare('SELECT role, COUNT(DISTINCT person_id) AS c FROM library_credit GROUP BY role')
    .all() as { role: string; c: number }[]) {
    roleCounts[row.role] = row.c
  }
  roleCounts.all = (
    db.prepare('SELECT COUNT(DISTINCT person_id) AS c FROM library_credit').get() as { c: number }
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
  const works = db
    .prepare(
      `SELECT i.id, i.title, i.year, i.kind, i.updated_at, GROUP_CONCAT(DISTINCT c.role) AS roles
       FROM library_credit c JOIN library_ip i ON i.id = c.ip_id
       WHERE c.person_id = ?
       GROUP BY i.id
       ORDER BY i.updated_at DESC`,
    )
    .all(personId) as unknown as PersonWork[]
  return { person, works }
}
