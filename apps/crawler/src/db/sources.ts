import type { DatabaseSync } from 'node:sqlite'
import { isRecipeV2, type Recipe, type RecipeV2 } from '../recipe/schema.ts'

export interface CrawlSourceRow {
  id: string
  name: string
  recipe_json: string
  version: number
  enabled: number
  updated_at: number
}

export interface CrawlSourceVM {
  id: string
  name: string
  engine: string
  /** 配方结构版本：v2 带 `entry`，v1 是列表配方；与「修订号 `version`」不是一回事 */
  form: 'v1' | 'v2'
  enabled: boolean
  match: string | null
  version: number
  updatedAt: number
}

export function getSourceRow(db: DatabaseSync, id: string): CrawlSourceRow | null {
  const row = db
    .prepare('SELECT id, name, recipe_json, version, enabled, updated_at FROM crawl_source WHERE id = ?')
    .get(id) as CrawlSourceRow | undefined
  return row ?? null
}

/** 大小写归一后比较，避免 `Example-Site` 与 `example-site` 被当成两条 */
export function findSourceIdInsensitive(db: DatabaseSync, id: string): string | null {
  const row = db
    .prepare('SELECT id FROM crawl_source WHERE lower(id) = lower(?) LIMIT 1')
    .get(id) as { id: string } | undefined
  return row?.id ?? null
}

/** 库里既有 v1 也有 v2：返回联合类型，让上层按 `isRecipeV2` 收窄，而不是 `as Recipe` 硬压 */
export function parseRecipeRow(row: CrawlSourceRow): Recipe | RecipeV2 {
  return JSON.parse(row.recipe_json) as Recipe | RecipeV2
}

/** `engine` 列只放字符串：v2 的对象形态取 `type`，避免渲染层显示 `[object Object]` */
export function engineNameOf(recipe: Recipe | RecipeV2): string {
  return typeof recipe.engine === 'string' ? recipe.engine : recipe.engine.type
}

export function toSourceVM(row: CrawlSourceRow): CrawlSourceVM {
  let engine = 'http'
  let match: string | null = null
  let form: 'v1' | 'v2' = 'v1'
  try {
    const recipe = parseRecipeRow(row)
    engine = engineNameOf(recipe)
    match = recipe.match ?? null
    form = isRecipeV2(recipe) ? 'v2' : 'v1'
  } catch {
    /* 坏行按默认值展示，不阻塞清单 */
  }
  return {
    id: row.id,
    name: row.name,
    engine,
    form,
    enabled: row.enabled === 1,
    match,
    version: row.version,
    updatedAt: row.updated_at,
  }
}

export function listSources(db: DatabaseSync, opts: { enabledOnly?: boolean } = {}): CrawlSourceVM[] {
  const sql = opts.enabledOnly
    ? 'SELECT id, name, recipe_json, version, enabled, updated_at FROM crawl_source WHERE enabled = 1 ORDER BY updated_at DESC, id'
    : 'SELECT id, name, recipe_json, version, enabled, updated_at FROM crawl_source ORDER BY updated_at DESC, id'
  return (db.prepare(sql).all() as unknown as CrawlSourceRow[]).map(toSourceVM)
}

export function insertSource(
  db: DatabaseSync,
  recipe: Recipe | RecipeV2,
  recipeJson: string,
  enabled: boolean,
  now: number,
): void {
  db.prepare(
    'INSERT INTO crawl_source (id, name, recipe_json, version, enabled, updated_at) VALUES (?, ?, ?, 1, ?, ?)',
  ).run(recipe.id, recipe.name, recipeJson, enabled ? 1 : 0, now)
}

export function updateSource(
  db: DatabaseSync,
  id: string,
  recipe: Recipe | RecipeV2,
  recipeJson: string,
  enabled: boolean | undefined,
  now: number,
): number {
  const current = getSourceRow(db, id)
  if (!current) return 0
  const nextEnabled = enabled === undefined ? current.enabled : enabled ? 1 : 0
  db.prepare('UPDATE crawl_source SET name = ?, recipe_json = ?, version = ?, enabled = ?, updated_at = ? WHERE id = ?').run(
    recipe.name,
    recipeJson,
    current.version + 1,
    nextEnabled,
    now,
    id,
  )
  return current.version + 1
}

export function deleteSource(db: DatabaseSync, id: string): boolean {
  const r = db.prepare('DELETE FROM crawl_source WHERE id = ?').run(id)
  return Number(r.changes) > 0
}

export function countRows(db: DatabaseSync, table: string): number {
  const row = db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }
  return row.n
}
